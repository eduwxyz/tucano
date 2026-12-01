// A Tucano with more than one person: in a group, an agent does something only when someone calls it
// with @, and it answers in the thread of the message that called it. Alone, nothing changes: the
// router still picks who answers, in the conversation. A DM is always its agent's.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { JEV_CLASSIFIER } from '../src/shared/classifiers'
import type { CoreEvent } from '../src/shared/rpc'
import type { Agent, EngineId, Message, Person, Settings } from '../src/shared/types'
import { Db } from '../src/core/db'
import { fakeEngine } from '../src/core/engines/fake'
import type { Engine, Turn } from '../src/core/engines/types'
import { People } from '../src/core/people'
import { chimeSystem, handoffSystem, routerSystem } from '../src/core/router'
import { memorySystem } from '../src/core/memory'
import { Runner } from '../src/core/runs'

const dir = (): string => mkdtempSync(join(tmpdir(), 'tucano-mentions-'))
const agent = (id: string, handle: string): Agent => ({ id, name: handle[0]!.toUpperCase() + handle.slice(1), handle, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false })
const ready = { installed: true, loggedIn: true }
const settings = (): Settings => ({ workspaceName: 'Ana', context: '', engines: { claude: ready, codex: ready, opencode: ready, pi: ready, antigravity: ready, cursor: ready, grok: ready, cline: ready, hermes: ready, endpoint: ready }, routerModel: 'haiku', memoryModel: 'haiku', memoryLearning: 'auto', defaultLimit: 1000, approvalTtlHours: 24, theme: 'system', language: 'pt' })

// Ana (owner) alone, or with Bruno; Leo and Nico in #geral, Leo alone in #leo.
function place(withBruno: boolean): { db: Db; ana: Person; bruno?: Person } {
  const db = new Db(':memory:')
  db.renamePerson(db.ownerId(), 'Ana')
  const ana = db.owner()
  db.saveAgent(agent('a1', 'leo'))
  db.saveAgent(agent('a2', 'nico'))
  db.createConversation({ id: 'ch', kind: 'channel', name: 'geral', members: ['a1', 'a2'] })
  db.createConversation({ id: 'solo', kind: 'channel', name: 'leo', members: ['a1'] })
  db.createConversation({ id: 'empty', kind: 'channel', name: 'vazio', members: [] })
  db.createConversation({ id: 'dm', kind: 'dm', name: 'a1', members: ['a1'], owner: ana.id })
  if (!withBruno) return { db, ana }
  const people = new People(db)
  const r = people.join(people.createInvite(ana, { role: 'member' }).code, 'Bruno')
  if (!('person' in r)) throw new Error(r.error)
  return { db, ana, bruno: r.person }
}

// The router answers "leo"; every agent says who it is.
// `classifier`: Settings › Classifiers has one chosen for "who replies", answering the follow question with `chance.p`.
function rig(db: Db, opts: { classifier?: boolean } = {}) {
  const events: CoreEvent[] = []
  const chance = { p: 0.9 }
  let fetched = 0
  const replied: string[] = []
  const prompts: string[] = []
  let routed = 0
  let chimed = 0
  const claude: Engine = {
    id: 'claude',
    async *run(t: Turn) {
      if (t.system === routerSystem()) {
        routed++
        yield { type: 'done', text: JSON.stringify({ handles: ['leo'], reason: 'teste' }), usage: { inputTokens: 1, cacheReadTokens: 0, outputTokens: 1 } }
        return
      }
      if (t.system === chimeSystem()) chimed++
      if (t.system === handoffSystem() || t.system === chimeSystem() || t.system === memorySystem()) {
        yield { type: 'done', text: '{"handles":[],"reason":"x","summary":"x","memories":[]}', usage: { inputTokens: 1, cacheReadTokens: 0, outputTokens: 1 } }
        return
      }
      const who = /Você é (\w+)/.exec(t.system)?.[1] ?? '?'
      replied.push(who)
      prompts.push(t.prompt ?? '')
      yield { type: 'done', text: `${who} aqui`, usage: { inputTokens: 1, cacheReadTokens: 0, outputTokens: 1 } }
    }
  }
  const engines = { claude, codex: fakeEngine('codex'), opencode: fakeEngine('opencode'), pi: fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline'), hermes: fakeEngine('hermes'), endpoint: fakeEngine('endpoint') } as Record<EngineId, Engine>
  const answer = async (): Promise<Response> => {
    fetched++
    return new Response(JSON.stringify({ answers: { follow: { choice: chance.p >= 0.5 ? 'continua' : 'novo', probabilities: { continua: chance.p, novo: 1 - chance.p } } } }))
  }
  const chosen = (): Settings => ({ ...settings(), classifiers: [JEV_CLASSIFIER], classifierJobs: { routing: JEV_CLASSIFIER.id } })
  const runner = new Runner({ db, engines, settings: async () => (opts.classifier ? chosen() : settings()), emit: (e) => void events.push(e), workDir: dir(), jev: { key: async () => 'k', target: () => JEV_CLASSIFIER, fetch: answer as typeof fetch } })
  return { runner, replied, prompts, events, chance, routed: () => routed, chimes: () => chimed, fetched: () => fetched }
}

const after = (db: Db, conversationId: string, text: string): Message[] => {
  const all = db.recentMessages(conversationId, 100)
  const mine = all.find((m) => m.text === text)!
  return all.filter((m) => m.at >= mine.at && m.id !== mine.id)
}

describe('with more than one person, in a group', () => {
  it('a message with no @ wakes no agent, calls no router and says nothing', async () => {
    const { db, ana, bruno } = place(true)
    const { runner, replied, routed } = rig(db)
    await runner.send('ch', 'leo, confere os boletos de amanhã?', [], undefined, ana.id)
    await runner.send('solo', 'alguém viu o relatório?', [], undefined, bruno!.id)
    await runner.send('empty', 'bom dia, pessoal', [], undefined, ana.id)
    await runner.idle()
    expect(routed()).toBe(0)
    expect(replied).toEqual([])
    for (const [c, t] of [['ch', 'leo, confere os boletos de amanhã?'], ['solo', 'alguém viu o relatório?'], ['empty', 'bom dia, pessoal']] as const) expect(after(db, c, t)).toEqual([])
  })

  it('an agent called with @ answers in the thread of the message that called it', async () => {
    const { db, ana } = place(true)
    const { runner, replied, routed } = rig(db)
    await runner.send('ch', '@leo confere os boletos de amanhã?', [], undefined, ana.id)
    await runner.idle()
    expect(routed()).toBe(0)
    expect(replied).toEqual(['Leo'])
    const mine = db.recentMessages('ch', 100).find((m) => m.text === '@leo confere os boletos de amanhã?')!
    const reply = db.recentMessages('ch', 100).find((m) => m.author.kind === 'agent')!
    expect(reply.threadId).toBe(mine.id)
  })

  it('inside a thread, only an @ calls an agent, and it answers in that thread', async () => {
    const { db, ana, bruno } = place(true)
    const { runner, replied } = rig(db)
    await runner.send('ch', '@leo confere os boletos de amanhã?', [], undefined, ana.id)
    await runner.idle()
    const root = db.recentMessages('ch', 100).find((m) => m.text === '@leo confere os boletos de amanhã?')!
    replied.length = 0
    await runner.send('ch', 'Ana, o da gráfica eu já paguei', [], root.id, bruno!.id)
    await runner.idle()
    expect(replied).toEqual([])
    await runner.send('ch', '@nico e as notas desses dois?', [], root.id, bruno!.id)
    await runner.idle()
    expect(replied).toEqual(['Nico'])
    const nico = db.recentMessages('ch', 100).findLast((m) => m.author.kind === 'agent')!
    expect(nico.threadId).toBe(root.id)
  })

  it("answering an agent's question in its thread needs no @ from whoever called it, and one from anyone else; its card never does", async () => {
    const { db, ana, bruno } = place(true)
    const { runner, replied } = rig(db)
    const root: Message = { id: 'root', conversationId: 'ch', author: { kind: 'person', id: ana.id }, text: '@leo paga a gráfica', at: 1 }
    db.saveMessage(root)
    const asking: Message = { id: 'q1', conversationId: 'ch', author: { kind: 'agent', id: 'a1' }, text: 'Pago hoje ou na sexta?', at: 2, threadId: 'root', run: { status: 'waiting_input', steps: [], question: 'Pago hoje ou na sexta?' } as unknown as Message['run'] }
    db.saveMessage(asking)
    // Answering in the thread where the agent asked is going on with it: no @ needed there.
    await runner.send('ch', 'hoje', [], 'root', ana.id)
    await runner.idle()
    expect(replied).toEqual(['Leo'])
    expect(db.message('q1')!.run!.status).toBe('done')
    // Someone who didn't call it and can't answer it doesn't take its question without an @.
    db.saveMessage({ ...asking, id: 'q3', text: 'E o vencimento?', at: Date.now() + 500 })
    await runner.send('ch', 'sexta', [], 'root', bruno!.id)
    await runner.idle()
    expect(replied).toEqual(['Leo'])
    expect(db.message('q3')!.run!.status).toBe('waiting_input')
    // On the card (or the question's page), the answer says which question it is: no @ needed.
    db.saveMessage({ ...asking, id: 'q2', text: 'E a nota, mando pra quem?', at: Date.now() + 1000 })
    await runner.send('ch', 'pro financeiro', [], 'root', ana.id, { answers: 'q2' })
    await runner.idle()
    expect(replied).toEqual(['Leo', 'Leo'])
    expect(db.message('q2')!.run!.status).toBe('done')
  })

  it('the agent called reads what the group said before, not only the last lines on screen', async () => {
    const { db, ana, bruno } = place(true)
    const { runner, prompts } = rig(db)
    const long = Date.now() - 2 * 86_400_000 // two days ago: past what a thread reads as "on screen"
    for (let i = 0; i < 6; i++) db.saveMessage({ id: `old${i}`, conversationId: 'ch', author: { kind: 'person', id: i % 2 ? bruno!.id : ana.id }, text: `CONVERSA-${i} sobre o orçamento`, at: long + i })
    await runner.send('ch', '@leo me resume o que foi dito', [], undefined, ana.id)
    await runner.idle()
    for (let i = 0; i < 6; i++) expect(prompts[0]).toContain(`CONVERSA-${i}`)
  })

  it("a question left outside threads, to someone else, isn't answered by a message with no @ either", async () => {
    const { db, ana, bruno } = place(true)
    const { runner, replied } = rig(db)
    db.saveMessage({ id: 'p0', conversationId: 'ch', author: { kind: 'person', id: ana.id }, text: '@leo pergunte ao Bruno', at: 1 })
    db.saveMessage({ id: 'q0', conversationId: 'ch', author: { kind: 'agent', id: 'a1' }, text: 'Mandei a pergunta.', at: 2, run: { status: 'waiting_input', steps: [], question: 'Qual o prazo?', askedTo: bruno!.id } as unknown as Message['run'] })
    db.saveQuestion({ id: 'q0', conversationId: 'ch', agentId: 'a1', text: 'Qual o prazo?', askedTo: bruno!.id, requestedBy: ana.id, state: 'open', deadlineAt: Date.now() + 3_600_000, createdAt: Date.now() })
    await runner.send('ch', 'Nico, você manda a proposta hoje?', [], undefined, ana.id)
    await runner.idle()
    expect(replied).toEqual([])
    expect(db.question('q0')?.state).toBe('open')
  })

  it('no agent comes in on its own after another finishes', async () => {
    const { db, ana } = place(true)
    const { runner, replied, chimes } = rig(db)
    await runner.send('ch', '@leo publica o post de sexta', [], undefined, ana.id)
    await runner.idle()
    expect(chimes()).toBe(0)
    expect(replied).toEqual(['Leo'])
  })

  it('between two people, an agent called with @ answers in the conversation, as a chat', async () => {
    const { db, ana, bruno } = place(true)
    db.createConversation({ id: 'pair', kind: 'channel', name: `pair-${ana.id}-${bruno!.id}`, members: [], people: [{ id: ana.id, since: 1 }, { id: bruno!.id, since: 1 }], pair: true })
    const { runner, replied } = rig(db)
    await runner.send('pair', 'Bruno, fechou com a gráfica?', [], undefined, ana.id)
    await runner.send('pair', '@leo confere a nota da gráfica', [], undefined, ana.id)
    await runner.idle()
    expect(replied).toEqual(['Leo'])
    expect(db.recentMessages('pair', 100).find((m) => m.author.kind === 'agent')?.threadId).toBeUndefined()
  })

  it('a DM is still its agent’s: it answers with no @', async () => {
    const { db, ana } = place(true)
    const { runner, replied } = rig(db)
    await runner.send('dm', 'confere os boletos de amanhã?', [], undefined, ana.id)
    await runner.idle()
    expect(replied).toEqual(['Leo'])
  })
})

describe('following without @, with more than one person', () => {
  const call = '@leo faz as capas do lançamento'
  async function called(db: Db, ana: Person, r: ReturnType<typeof rig>): Promise<Message> {
    await r.runner.send('ch', call, [], undefined, ana.id)
    await r.runner.idle()
    return db.recentMessages('ch', 100).find((m) => m.text === call)!
  }

  it('in the thread where the agent answered, a message with no @ it is likely for goes on with it', async () => {
    const { db, ana } = place(true)
    const r = rig(db, { classifier: true })
    const root = await called(db, ana, r)
    await r.runner.send('ch', 'deixa o título mais forte', [], root.id, ana.id)
    await r.runner.idle()
    expect(r.replied).toEqual(['Leo', 'Leo'])
    const again = db.recentMessages('ch', 100).findLast((m) => m.author.kind === 'agent')!
    expect(again.threadId).toBe(root.id)
    expect(again.run?.followed).toBe(true)
    expect(db.message(root.id)!.run?.followed).toBeUndefined()
    expect(db.recentMessages('ch', 100).some((m) => m.author.kind === 'system')).toBe(false)
  })

  it('a doubtful one is offered to the writer only, and nothing is said in the channel', async () => {
    const { db, ana } = place(true)
    const r = rig(db, { classifier: true })
    const root = await called(db, ana, r)
    r.chance.p = 0.5
    await r.runner.send('ch', 'deixa o título mais forte', [], root.id, ana.id)
    await r.runner.idle()
    expect(r.replied).toEqual(['Leo'])
    const offers = r.events.filter((e) => e.type === 'follow_offer')
    expect(offers).toHaveLength(1)
    expect(offers[0]).toMatchObject({ for: ana.id, conversationId: 'ch', agentId: 'a1' })
    expect(db.recentMessages('ch', 100).some((m) => m.author.kind === 'system')).toBe(false)
    // Accepting it is an @: the agent answers there, as called.
    const mine = db.recentMessages('ch', 100).find((m) => m.text === 'deixa o título mais forte')!
    await r.runner.followAccept(mine.id, 'a1', ana.id)
    await r.runner.idle()
    expect(r.replied).toEqual(['Leo', 'Leo'])
    expect(db.recentMessages('ch', 100).findLast((m) => m.author.kind === 'agent')!.run?.followed).toBeUndefined()
  })

  it('a message that talks to a person, written quietly, or with no classifier chosen asks no one', async () => {
    const { db, ana } = place(true)
    const r = rig(db, { classifier: true })
    const root = await called(db, ana, r)
    await r.runner.send('ch', 'Bruno, você viu o título?', [], root.id, ana.id)
    await r.runner.send('ch', 'deixa o título mais forte', [], root.id, ana.id, { quiet: true })
    await r.runner.idle()
    expect(r.fetched()).toBe(0)
    expect(r.replied).toEqual(['Leo'])
    const off = place(true)
    const none = rig(off.db)
    const top = await called(off.db, off.ana, none)
    await none.runner.send('ch', 'deixa o título mais forte', [], top.id, off.ana.id)
    await none.runner.idle()
    expect(none.fetched()).toBe(0)
    expect(none.replied).toEqual(['Leo'])
  })

  it('declining a follow stops asking about that person there for a while', async () => {
    const { db, ana } = place(true)
    const r = rig(db, { classifier: true })
    const root = await called(db, ana, r)
    await r.runner.send('ch', 'deixa o título mais forte', [], root.id, ana.id)
    await r.runner.idle()
    const again = db.recentMessages('ch', 100).findLast((m) => m.author.kind === 'agent')!
    r.runner.followDecline(again.id, ana.id)
    const before = r.fetched()
    await r.runner.send('ch', 'e a cor também', [], root.id, ana.id)
    await r.runner.idle()
    expect(r.fetched()).toBe(before)
    expect(r.replied).toEqual(['Leo', 'Leo'])
  })

  const seed = (db: Db, ana: Person, bruno: Person, minutes: number, between: boolean): void => {
    const at = Date.now() - minutes * 60_000
    db.saveMessage({ id: 'c0', conversationId: 'ch', author: { kind: 'person', id: ana.id }, text: call, at })
    if (between) db.saveMessage({ id: 'b0', conversationId: 'ch', author: { kind: 'person', id: bruno.id }, text: 'alguém tem o logo?', at: at + 1000 })
  }

  it('outside threads, only right after the call and with no one else in between', async () => {
    for (const [minutes, between] of [[11, false], [2, true]] as const) {
      const { db, ana, bruno } = place(true)
      const r = rig(db, { classifier: true })
      seed(db, ana, bruno!, minutes, between)
      await r.runner.send('ch', 'deixa o título mais forte', [], undefined, ana.id)
      await r.runner.idle()
      expect(r.fetched()).toBe(0)
      expect(r.replied).toEqual([])
    }
  })

  it('outside threads, within the window, it goes on in the thread of the new message', async () => {
    const { db, ana, bruno } = place(true)
    const r = rig(db, { classifier: true })
    seed(db, ana, bruno!, 2, false)
    await r.runner.send('ch', 'deixa o título mais forte', [], undefined, ana.id)
    await r.runner.idle()
    expect(r.replied).toEqual(['Leo'])
    const mine = db.recentMessages('ch', 100).find((m) => m.text === 'deixa o título mais forte')!
    const reply = db.recentMessages('ch', 100).findLast((m) => m.author.kind === 'agent')!
    expect(reply.threadId).toBe(mine.id)
    expect(reply.run?.followed).toBe(true)
  })

  it('declining a follow outside threads mutes the next message in that reply’s thread', async () => {
    const { db, ana, bruno } = place(true)
    const r = rig(db, { classifier: true })
    seed(db, ana, bruno!, 2, false)
    await r.runner.send('ch', 'deixa o título mais forte', [], undefined, ana.id)
    await r.runner.idle()
    const mine = db.recentMessages('ch', 100).find((m) => m.text === 'deixa o título mais forte')!
    const reply = db.recentMessages('ch', 100).findLast((m) => m.author.kind === 'agent')!
    r.runner.followDecline(reply.id, ana.id)
    const before = r.fetched()
    await r.runner.send('ch', 'e a cor também', [], mine.id, ana.id)
    await r.runner.idle()
    expect(r.fetched()).toBe(before)
    expect(r.replied).toEqual(['Leo'])
  })

  it('two follow-ups in a row, outside threads, within the window: both get the agent’s reply', async () => {
    const { db, ana, bruno } = place(true)
    const r = rig(db, { classifier: true })
    seed(db, ana, bruno!, 2, false)
    await r.runner.send('ch', 'deixa o título mais forte', [], undefined, ana.id)
    await r.runner.idle()
    await r.runner.send('ch', 'e a cor também', [], undefined, ana.id)
    await r.runner.idle()
    expect(r.fetched()).toBe(2)
    expect(r.replied).toEqual(['Leo', 'Leo'])
  })
})

describe('alone, as before', () => {
  it('a message with no @ goes to the router, and the only agent of a group answers it, in the conversation', async () => {
    const { db, ana } = place(false)
    const { runner, replied, routed } = rig(db)
    await runner.send('ch', 'confere os boletos de amanhã?', [], undefined, ana.id)
    await runner.send('solo', 'e o relatório?', [], undefined, ana.id)
    await runner.idle()
    expect(routed()).toBe(1)
    expect(replied.sort()).toEqual(['Leo', 'Leo'])
    for (const m of db.recentMessages('ch', 100).filter((x) => x.author.kind === 'agent')) expect(m.threadId).toBeUndefined()
  })

  // An invite never taken, or someone who came and left, leaves a Tucano that was once a team's (its
  // privacy stays), but one person: the screen says nothing of @, and the groups answer as they did.
  for (const [how, leave] of [
    ['with an invite sent that no one took', (db: Db, ana: Person) => void new People(db).createInvite(ana, { role: 'member' })],
    ['once the other person left', (db: Db, ana: Person) => {
      const people = new People(db)
      const r = people.join(people.createInvite(ana, { role: 'member' }).code, 'Bruno')
      if (!('person' in r)) throw new Error(r.error)
      people.remove(ana, r.person.id)
    }]
  ] as const)
    it(`${how}, a message with no @ is still answered in the conversation`, async () => {
      const { db, ana } = place(false)
      db.setMeta('heritageAt', String(Date.now())) // what the first invite does (inherit, in index.ts)
      leave(db, ana)
      expect(db.teamMode()).toBe(true)
      const { runner, replied, routed } = rig(db)
      await runner.send('ch', 'confere os boletos de amanhã?', [], undefined, ana.id)
      await runner.idle()
      expect(routed()).toBe(1)
      expect(replied).toEqual(['Leo'])
      for (const m of db.recentMessages('ch', 100).filter((x) => x.author.kind === 'agent')) expect(m.threadId).toBeUndefined()
    })
})
