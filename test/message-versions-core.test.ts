// A message edited after an agent answered it, as the real core answers over its API: the answer is made anew, what
// was said before stays as another version, and the version shown is the one everything after follows, above all
// what the agents read. One core for the whole file, with every prompt its fake engines get kept.
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Conversation, Memory, Message, Person, Routine } from '../src/shared/types'
import type { Turn } from '../src/core/engines/types'
import { bootCore, type Client, type TestCore } from './helpers/core'

const turns = vi.hoisted(() => [] as Turn[])
vi.mock('../src/core/engines/fake', async (load) => {
  const real = await load<typeof import('../src/core/engines/fake')>()
  return {
    ...real,
    fakeEngine: (...[id, opts]: Parameters<typeof real.fakeEngine>) => {
      const engine = real.fakeEngine(id, { ...opts, sessions: true }) // kept sessions too: what one still holds mustn't leak either
      return { ...engine, run: (turn: Turn) => (turns.push(turn), engine.run(turn)) }
    }
  }
})

let core: TestCore
let ana: Client // the owner
let bruno: Client // a member
let dm = ''
let channel = ''
let lia: Agent
let brunoId = ''
const crashes: unknown[] = []
const onCrash = (e: unknown): void => void crashes.push(e)

type Snap = { you: string; conversations: Conversation[]; messages: Message[]; agents: Agent[]; memories: Memory[]; routines: Routine[] }
const snap = (c: Client = ana): Promise<Snap> => c.call<Snap>('snapshot')
const said = async (id: string, c: Client = ana): Promise<Message[]> => (await snap(c)).messages.filter((m) => m.conversationId === id)
const get = async (id: string): Promise<Message | undefined> => (await snap()).messages.find((m) => m.id === id)
const fails = async (p: Promise<unknown>): Promise<string> => p.then(() => '', (e: Error) => e.message || 'failed')
const until = async (ok: () => boolean | Promise<boolean>, ms = 8000): Promise<void> => {
  const end = Date.now() + ms
  while (!(await ok())) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 20))
  }
}
const quiet = async (): Promise<void> => until(async () => (await snap()).messages.every((m) => m.run?.status !== 'working' && !m.sendMode))
const send = async (c: Client, conversationId: string, text: string, more: Record<string, unknown> = {}): Promise<Message> => {
  await c.call('sendMessage', { conversationId, text, ...more })
  let found: Message | undefined
  await until(async () => !!(found = (await said(conversationId)).findLast((m) => m.author.kind === 'person' && m.text === text)))
  return found!
}
const answersTo = async (id: string): Promise<Message[]> => (await snap()).messages.filter((m) => m.author.kind === 'agent' && m.run?.replyTo === id)
const answered = async (id: string): Promise<Message> => {
  await until(async () => (await answersTo(id)).some((m) => m.run?.status !== 'working'))
  await quiet()
  return (await answersTo(id)).at(-1)!
}
// Sent, and answered.
const ask = async (conversationId: string, text: string, more: Record<string, unknown> = {}): Promise<{ m: Message; reply: Message }> => {
  const m = await send(ana, conversationId, text, more)
  return { m, reply: await answered(m.id) }
}
const edit = async (m: Message, text: string): Promise<Message> => {
  const old = new Set((await answersTo(m.id)).map((x) => x.id))
  await ana.call('editMessage', { messageId: m.id, text })
  await until(async () => (await answersTo(m.id)).some((x) => !old.has(x.id) && x.run?.status !== 'working'))
  await quiet()
  return (await answersTo(m.id)).at(-1)!
}
// Everything an agent's reply was given to read: a kept session holds what its turns before got.
const read = (from = 0): string => {
  const last = turns.slice(from).findLast((t) => !!t.mcpUrl)! // a reply's: titles, routing and memory have no tools
  return (last.session ? turns.filter((t) => t.session?.id === last.session!.id) : [last]).map((t) => t.prompt).join('\n')
}

beforeAll(async () => {
  process.on('unhandledRejection', onCrash)
  process.on('uncaughtException', onCrash)
  core = await bootCore({ server: true })
  ana = core.connect()
  await ana.call('setMyName', { name: 'Ana' })
  lia = (await snap()).agents.find((a) => a.handle === 'lia')!
  channel = await ana.call<string>('createChannel', { name: 'obra', agentIds: [lia.id] })
}, 30_000)
beforeEach(async () => {
  dm = await ana.call<string>('openDm', { agentId: lia.id })
})
afterAll(() => {
  process.off('unhandledRejection', onCrash)
  process.off('uncaughtException', onCrash)
  expect(crashes).toEqual([])
})

describe('a message edited', () => {
  it('is answered again, and the old answer leaves', async () => {
    const { m, reply } = await ask(dm, 'o pedido chega na sexta')
    const now = await edit(m, 'o pedido chega na quinta')
    expect(await get(m.id)).toMatchObject({ text: 'o pedido chega na quinta', at: m.at, version: { n: 2, of: 2 } })
    expect(await get(reply.id)).toBeUndefined()
    expect(await answersTo(m.id)).toEqual([expect.objectContaining({ id: now.id })])
    expect(read()).toContain('quinta')
    expect(read()).not.toContain('sexta')
  })

  it('goes on from the version picked: what the agent reads next is that one, and only that one', async () => {
    const { m, reply } = await ask(dm, 'a cor da parede é verdemar')
    const second = await edit(m, 'a cor da parede é ocre')
    await ana.call('showVersion', { messageId: m.id, n: 1 })
    expect(await get(m.id)).toMatchObject({ text: 'a cor da parede é verdemar', version: { n: 1, of: 2 } })
    expect(await get(reply.id)).toMatchObject({ text: reply.text })
    expect(await get(second.id)).toBeUndefined()

    let from = turns.length
    const onFirst = await ask(dm, 'e o teto?')
    expect(read(from)).toContain('verdemar')
    expect(read(from)).not.toContain('ocre')

    // The other version takes what was written on this one with it, and the next goes on from there.
    await ana.call('showVersion', { messageId: m.id, n: 2 })
    expect((await said(dm)).some((x) => x.id === onFirst.m.id || x.id === onFirst.reply.id)).toBe(false)
    expect(await get(second.id)).toBeDefined()
    from = turns.length
    const onSecond = await ask(dm, 'e o rodapé?')
    expect(read(from)).toContain('ocre')
    expect(read(from)).not.toContain('verdemar')
    expect(read(from)).not.toContain('teto')

    // And back: each version keeps its own.
    await ana.call('showVersion', { messageId: m.id, n: 1 })
    const here = (await said(dm)).map((x) => x.id)
    expect(here).toEqual(expect.arrayContaining([reply.id, onFirst.m.id, onFirst.reply.id]))
    expect(here).not.toContain(onSecond.m.id)
    from = turns.length
    await ask(dm, 'fechado')
    expect(read(from)).toContain('teto')
    expect(read(from)).not.toContain('ocre')
    expect(read(from)).not.toContain('rodapé')
    // The agents here do keep their sessions between replies: what one held is part of what was checked.
    expect(turns.some((t) => t.session?.resume)).toBe(true)
  })

  it('keeps each of several versions, and one edited inside another', async () => {
    const { m } = await ask(dm, 'versão um')
    await edit(m, 'versão dois')
    const inner = await ask(dm, 'dentro da dois')
    await edit(inner.m, 'dentro da dois, corrigida')
    await ana.call('showVersion', { messageId: m.id, n: 1 })
    await edit((await get(m.id))!, 'versão três')
    expect((await get(m.id))!.version).toEqual({ n: 3, of: 3 })
    expect(await get(inner.m.id)).toBeUndefined()
    await ana.call('showVersion', { messageId: m.id, n: 2 })
    expect(await get(inner.m.id)).toMatchObject({ text: 'dentro da dois, corrigida', version: { n: 2, of: 2 } })
    await ana.call('showVersion', { messageId: inner.m.id, n: 1 })
    expect(await get(inner.m.id)).toMatchObject({ text: 'dentro da dois' })
    expect(await get(m.id)).toMatchObject({ text: 'versão dois' })
  })

  it('stops the answer still being written, which stays, stopped, in its version', async () => {
    const m = await send(ana, dm, 'demore 1 s e fale do jacarandá')
    await until(async () => (await answersTo(m.id)).some((x) => x.run?.status === 'working'))
    const first = (await answersTo(m.id))[0]!
    expect(await fails(ana.call('showVersion', { messageId: m.id, n: 1 }))).toBe('') // only one: nothing to switch
    await edit(m, 'fale do ipê')
    await new Promise((r) => setTimeout(r, 1300)) // past the end of the first one
    expect(await get(first.id)).toBeUndefined()
    expect(await answersTo(m.id)).toHaveLength(1)
    await ana.call('showVersion', { messageId: m.id, n: 1 })
    expect((await get(first.id))!.run!.status).toBe('stopped')
  })

  it('cannot switch while an answer is being written', async () => {
    const { m } = await ask(dm, 'oi')
    await ana.call('editMessage', { messageId: m.id, text: 'demore 1 s e diga oi' })
    await until(async () => (await answersTo(m.id)).some((x) => x.run?.status === 'working'))
    expect(await fails(ana.call('showVersion', { messageId: m.id, n: 1 }))).not.toBe('')
    await quiet()
    await ana.call('showVersion', { messageId: m.id, n: 1 })
    expect((await get(m.id))!.text).toBe('oi')
  })

  it('is only the last thing I wrote there', async () => {
    const { m } = await ask(dm, 'primeira')
    await ask(dm, 'segunda')
    expect(await fails(ana.call('editMessage', { messageId: m.id, text: 'primeira, de novo' }))).not.toBe('')
    expect((await get(m.id))!.text).toBe('primeira')
  })

  it('sent again as it was, is answered again', async () => {
    const { m, reply } = await ask(dm, 'me dá uma ideia')
    const again = await edit(m, 'me dá uma ideia')
    expect(again.id).not.toBe(reply.id)
    expect((await get(m.id))!.version).toEqual({ n: 2, of: 2 })
  })

  it('takes what was learned from it along', async () => {
    const mine = async (): Promise<string[]> => (await snap()).memories.filter((x) => x.state === 'active').map((x) => x.text)
    const { m } = await ask(dm, 'lembre que meu café é sem açúcar')
    expect(await mine()).toContain('meu café é sem açúcar')
    await edit(m, 'lembre que meu café é com mel')
    expect(await mine()).toContain('meu café é com mel')
    expect(await mine()).not.toContain('meu café é sem açúcar')
    expect(read()).not.toContain('sem açúcar')
    await ana.call('showVersion', { messageId: m.id, n: 1 })
    expect(await mine()).toContain('meu café é sem açúcar')
    expect(await mine()).not.toContain('meu café é com mel')
  })

  it('tells the agent what was really done in the other version, and nothing else of it', async () => {
    const { m } = await ask(dm, 'agende `Bom dia` às 09:00: diga bom dia à Quitéria')
    const routine = (await snap()).routines.find((r) => r.name === 'Bom dia')
    expect(routine).toBeDefined()
    await edit(m, 'deixa pra lá')
    const seen = read()
    const at = seen.lastIndexOf('Já feito de verdade')
    expect(at).toBeGreaterThan(-1)
    expect(seen.slice(at, at + 700)).toContain('Bom dia')
    await ana.call('removeRoutine', { id: routine!.id })
  })

  it('takes its open question along, and asks it again when it is back', async () => {
    const { m, reply } = await ask(dm, 'pergunte o prazo')
    expect(reply.run!.status).toBe('waiting_input')
    await edit(m, 'esquece o prazo')
    const after = await ask(dm, 'tudo certo?')
    expect(after.reply.run!.status).toBe('done')
    await ana.call('showVersion', { messageId: m.id, n: 1 })
    expect((await get(reply.id))!.run!.status).toBe('waiting_input')
    const next = await ask(dm, 'até quarta')
    expect((await get(reply.id))!.run!.status).toBe('done')
    expect(next.reply.run!.status).toBe('done')
  })

  it('edited while it waits its turn, is answered once, with the words it has now', async () => {
    await ana.call('updateSettings', { patch: { repliesAtOnce: 1 } })
    const slow = await send(ana, dm, 'demore 1 s e conte até dez')
    const m = await send(ana, dm, 'depois fale da figueira')
    await until(async () => (await get(m.id))!.sendMode === 'queue')
    await ana.call('editMessage', { messageId: m.id, text: 'depois fale da pitangueira' })
    const reply = await answered(m.id)
    await ana.call('updateSettings', { patch: { repliesAtOnce: null } })
    expect(await answersTo(m.id)).toEqual([expect.objectContaining({ id: reply.id })])
    expect(await answersTo(slow.id)).toHaveLength(1)
    expect((await get(m.id))!.version).toBeUndefined()
    expect(read()).not.toContain('figueira')
  })

  it('edited while its agent finishes something elsewhere, is answered once', async () => {
    const now = (await snap()).agents.find((a) => a.id === lia.id)!
    await ana.call('saveAgent', { agent: { ...now, oneAtATime: true }, channelIds: [channel] })
    const slow = await send(ana, channel, 'demore 1 s e conte até vinte')
    await until(async () => (await answersTo(slow.id)).some((x) => x.run?.status === 'working'))
    const m = await send(ana, dm, 'fale da amoreira')
    await until(async () => (await get(m.id))!.sendMode === 'queue')
    await ana.call('editMessage', { messageId: m.id, text: 'fale da cerejeira' })
    await answered(m.id)
    await new Promise((r) => setTimeout(r, 300)) // the first one had its turn too
    await quiet()
    expect(await answersTo(m.id)).toHaveLength(1)
    await ana.call('saveAgent', { agent: now, channelIds: [channel] })
  })

  it('edited while the app picks who answers, is answered once', async () => {
    const nina = (await snap()).agents.find((a) => a.handle === 'nina')!
    const two = await ana.call<string>('createChannel', { name: 'duas', agentIds: [lia.id, nina.id] })
    const m = await send(ana, two, 'quem cuida do jardim? demore 1 s') // the pick takes the second, so the edit lands inside it
    await ana.call('editMessage', { messageId: m.id, text: '@nina cuida do jardim?' })
    await answered(m.id)
    await new Promise((r) => setTimeout(r, 1_200)) // the first pick had time to come back
    await quiet()
    expect((await said(two)).filter((x) => x.author.kind === 'agent').map((x) => x.author)).toEqual([{ kind: 'agent', id: nina.id }])
  })

  it('can edit the latest request while the clock is behind the cut', async () => {
    const other = (await snap()).agents.find((a) => a.handle === 'nina')!
    const id = await ana.call<string>('openDm', { agentId: other.id })
    const { m } = await ask(id, 'before the cut')
    const db = new DatabaseSync(join(core.dataDir, 'tucano.db'))
    const ahead = Date.now() + 120_000
    db.prepare('UPDATE messages SET at = ? WHERE id = ?').run(ahead, m.id)
    db.close()
    await ana.call('clearConversation', { id })
    const first = await ask(id, 'first request')
    const last = await ask(id, 'second request')
    await edit(last.m, 'corrected request')
    expect((await get(last.m.id))?.version).toEqual({ n: 2, of: 2 })
    expect([first.m, first.reply, last.m, last.reply].map((x) => x.at)).toEqual([1, 2, 3, 4].map((n) => ahead + n))
    expect(await fails(ana.call('editMessage', { messageId: first.m.id, text: 'too late' }))).not.toBe('')
  })

  it('deleted, goes with every version of it', async () => {
    const { m, reply } = await ask(dm, 'apague tudo: abacateiro')
    await edit(m, 'apague tudo: limoeiro')
    await ana.call('deleteMessage', { messageId: m.id })
    const db = new DatabaseSync(join(core.dataDir, 'tucano.db'), { readOnly: true })
    expect(db.prepare('SELECT count(*) AS n FROM message_versions WHERE message_id = ?').get(m.id)).toEqual({ n: 0 })
    expect(db.prepare("SELECT count(*) AS n FROM message_versions WHERE instr(body, 'abacateiro') > 0").get()).toEqual({ n: 0 })
    expect(db.prepare('SELECT count(*) AS n FROM messages WHERE id IN (?, ?)').get(m.id, reply.id)).toEqual({ n: 0 })
    db.close()
  })
})

describe('among people', () => {
  beforeAll(async () => {
    const { code } = await ana.call<{ code: string }>('createInvite', { role: 'member' })
    const joined = await core.ask<{ data: { person?: Person } }>({ type: 'join', code, name: 'Bruno' }, 'join-result')
    brunoId = joined.data.person!.id
    bruno = core.connect(brunoId)
  })

  it('in a channel, only its thread changes: what was said below stays, for everyone', async () => {
    const { m, reply } = await ask(channel, '@lia mede a sala azul')
    expect(reply.threadId).toBe(m.id)
    const below = await send(bruno, channel, 'chegou o cimento')
    const from = turns.length
    await edit(m, '@lia mede a sala verde')
    for (const c of [ana, bruno]) {
      const here = await said(channel, c)
      expect(here.some((x) => x.id === below.id)).toBe(true)
      expect(here.some((x) => x.id === reply.id)).toBe(false)
      expect(here.find((x) => x.id === m.id)).toMatchObject({ text: '@lia mede a sala verde', version: { n: 2, of: 2 } })
    }
    expect(read(from)).not.toContain('sala azul')
    expect(await fails(bruno.call('editMessage', { messageId: m.id, text: 'x' }))).not.toBe('')
    expect(await fails(bruno.call('showVersion', { messageId: m.id, n: 1 }))).not.toBe('')
  })

  it("never takes away what a colleague wrote", async () => {
    const { m } = await ask(channel, '@lia confere a nota')
    await edit(m, '@lia confere a nota fiscal')
    const theirs = await send(bruno, channel, 'a nota está comigo', { threadId: m.id })
    expect(await fails(ana.call('editMessage', { messageId: m.id, text: '@lia deixa' }))).not.toBe('')
    expect(await fails(ana.call('showVersion', { messageId: m.id, n: 1 }))).not.toBe('')
    expect(await get(theirs.id)).toBeDefined()
  })

  it('to people alone, is only corrected, however much was said since', async () => {
    const m = await send(ana, channel, 'reunião às dez')
    await send(bruno, channel, 'combinado')
    await ana.call('editMessage', { messageId: m.id, text: 'reunião às onze' })
    const now = (await get(m.id))!
    expect(now).toMatchObject({ text: 'reunião às onze' })
    expect(now.editedAt).toBeGreaterThan(0)
    expect(now.version).toBeUndefined()
    await quiet()
    expect(await answersTo(m.id)).toEqual([])
  })

  it('calls an agent the new words name', async () => {
    const m = await send(ana, channel, 'quanto falta de tinta?')
    const reply = await edit(m, '@lia quanto falta de tinta?')
    expect(reply).toMatchObject({ threadId: m.id, author: { id: lia.id } })
    expect((await get(m.id))!.version).toBeUndefined() // nothing had answered the old words
  })
})
