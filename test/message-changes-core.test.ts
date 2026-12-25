// A message changed after it was sent, as the real core answers each person over its API (fake engines): corrected,
// deleted with its thread, and a thread set aside. One core for the whole file: the tests build on each other.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Agent, Artifact, Conversation, Message, Person } from '../src/shared/types'
import { bootCore, type Client, type TestCore } from './helpers/core'

let core: TestCore
let ana: Client // the owner
let bruno: Client // a member
let channel = ''
let dm = ''
let lia: Agent
let anaId = ''
let brunoId = ''
const crashes: unknown[] = []
const onCrash = (e: unknown): void => void crashes.push(e)

type Snap = { you: string; conversations: Conversation[]; messages: Message[]; agents: Agent[]; artifacts: Artifact[] }
const snap = (c: Client = ana): Promise<Snap> => c.call<Snap>('snapshot')
const said = async (id: string, c: Client = ana): Promise<Message[]> => (await snap(c)).messages.filter((m) => m.conversationId === id)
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
const threadOf = async (root: string): Promise<Message[]> => (await snap()).messages.filter((m) => m.threadId === root)

beforeAll(async () => {
  process.on('unhandledRejection', onCrash)
  process.on('uncaughtException', onCrash)
  core = await bootCore({ server: true })
  ana = core.connect()
  await ana.call('setMyName', { name: 'Ana' })
  const { code } = await ana.call<{ code: string }>('createInvite', { role: 'member' })
  const joined = await core.ask<{ data: { person?: Person } }>({ type: 'join', code, name: 'Bruno' }, 'join-result')
  brunoId = joined.data.person!.id
  bruno = core.connect(brunoId)
  const s = await snap()
  anaId = s.you
  lia = s.agents.find((a) => a.handle === 'lia')!
  channel = await ana.call<string>('createChannel', { name: 'obra', agentIds: [lia.id] })
  dm = await ana.call<string>('openDm', { agentId: lia.id })
}, 30_000)
afterAll(() => {
  process.off('unhandledRejection', onCrash)
  process.off('uncaughtException', onCrash)
  expect(crashes).toEqual([])
})

describe('a message corrected', () => {
  // One an agent answered is sent again: test/message-versions-core.test.ts.
  it('says the new words, marked as edited, and calls no one when it was for people', async () => {
    const m = await send(ana, channel, 'o prazo é sexta')
    await ana.call('editMessage', { messageId: m.id, text: '  o prazo é quinta ' })
    const now = (await said(channel)).find((x) => x.id === m.id)!
    expect(now).toMatchObject({ text: 'o prazo é quinta', at: m.at })
    expect(now.editedAt).toBeGreaterThanOrEqual(m.at)
    await quiet()
    expect((await said(channel)).filter((x) => x.author.kind === 'agent')).toEqual([])
  })

  it("is its writer's alone to correct, and never left empty", async () => {
    const m = await send(bruno, channel, 'eu levo o café')
    expect(await fails(ana.call('editMessage', { messageId: m.id, text: 'eu não levo' }))).not.toBe('')
    expect(await fails(bruno.call('editMessage', { messageId: m.id, text: '   ' }))).not.toBe('')
    expect((await said(channel)).find((x) => x.id === m.id)!).toMatchObject({ text: 'eu levo o café' })
  })
})

describe('a message deleted', () => {
  it('goes with its whole thread, for everyone, and stays gone', async () => {
    const m = await send(ana, channel, '@lia monta a lista do que falta')
    await until(async () => (await threadOf(m.id)).some((x) => x.run?.status === 'done'))
    await send(bruno, channel, 'faltou a tinta', { threadId: m.id })
    const gone = [m.id, ...(await threadOf(m.id)).map((x) => x.id)]
    expect(gone.length).toBeGreaterThan(2)
    await ana.call('deleteMessage', { messageId: m.id })
    for (const c of [ana, bruno]) {
      expect((await said(channel, c)).filter((x) => gone.includes(x.id))).toEqual([])
      const heard = c.events.findLast((e) => e.type === 'messages_removed')
      expect(heard && 'ids' in heard ? [...heard.ids].sort() : []).toEqual([...gone].sort())
    }
    expect(await fails(ana.call('editMessage', { messageId: m.id, text: 'voltei' }))).not.toBe('')
  })

  it('stops the reply still being written to it, which does not come back when it ends', async () => {
    const m = await send(ana, dm, 'demore 1 s e me conte uma história')
    await until(async () => (await said(dm)).some((x) => x.run?.status === 'working' && x.run.replyTo === m.id))
    const reply = (await said(dm)).find((x) => x.run?.replyTo === m.id)!
    await ana.call('deleteMessage', { messageId: m.id })
    const from = ana.events.length
    await new Promise((r) => setTimeout(r, 1500))
    expect((await said(dm)).filter((x) => x.id === m.id || x.id === reply.id)).toEqual([])
    expect(ana.events.slice(from).filter((e) => e.type === 'message' && (e.message.id === reply.id || e.message.id === m.id))).toEqual([])
    // The conversation goes on as if nothing had been asked.
    const next = await send(ana, dm, 'e agora, tudo bem?')
    await until(async () => (await said(dm)).some((x) => x.run?.replyTo === next.id && x.run.status === 'done'))
  })

  it('leaves the answers below it in a conversation without threads, each deleted on its own', async () => {
    const m = await send(ana, dm, 'me diga oi')
    await until(async () => (await said(dm)).some((x) => x.run?.replyTo === m.id && x.run.status === 'done'))
    const reply = (await said(dm)).find((x) => x.run?.replyTo === m.id)!
    await ana.call('deleteMessage', { messageId: m.id })
    expect((await said(dm)).some((x) => x.id === reply.id)).toBe(true)
    await ana.call('deleteMessage', { messageId: reply.id })
    expect((await said(dm)).some((x) => x.id === reply.id)).toBe(false)
  })

  it('takes its files off the disk', async () => {
    const m = await send(ana, channel, 'a planta em anexo', { files: [{ name: 'planta.txt', data: Buffer.from('sala 3x4').toString('base64') }] })
    await until(async () => (await snap()).artifacts.some((a) => a.messageId === m.id))
    const file = (await snap()).artifacts.find((a) => a.messageId === m.id)!
    const folder = join(core.dataDir, 'artifacts', file.id)
    if (!existsSync(folder)) (mkdirSync(folder, { recursive: true }), writeFileSync(join(folder, file.name), 'x'))
    await ana.call('deleteMessage', { messageId: m.id })
    expect((await snap()).artifacts.some((a) => a.id === file.id)).toBe(false)
    expect(existsSync(folder)).toBe(false)
  })

  it("a member deletes their own and the answers to it, never a colleague's", async () => {
    const hers = await send(ana, channel, 'reunião às dez')
    expect(await fails(bruno.call('deleteMessage', { messageId: hers.id }))).not.toBe('')
    const his = await send(bruno, channel, '@lia quantos somos?')
    await until(async () => (await threadOf(his.id)).some((x) => x.run?.status === 'done'))
    const answer = (await threadOf(his.id)).find((x) => x.author.kind === 'agent')!
    await bruno.call('deleteMessage', { messageId: answer.id })
    await bruno.call('deleteMessage', { messageId: his.id })
    expect((await said(channel)).some((x) => x.id === his.id || x.id === answer.id)).toBe(false)
    // An open channel's admin may delete what is in it, as they may delete it whole.
    const other = await send(bruno, channel, 'mensagem errada')
    await ana.call('deleteMessage', { messageId: other.id })
    expect((await said(channel)).some((x) => x.id === other.id)).toBe(false)
    expect((await said(channel)).some((x) => x.id === hers.id)).toBe(true)
  })

  it('between two people, each deletes only their own', async () => {
    const pair = await ana.call<string>('openPair', { personId: brunoId })
    const m = await send(bruno, pair, 'oi, Ana')
    expect(await fails(ana.call('deleteMessage', { messageId: m.id }))).not.toBe('')
    await bruno.call('deleteMessage', { messageId: m.id })
    expect(await said(pair)).toEqual([])
    expect(anaId).not.toBe(brunoId)
  })
})

describe('a thread set aside', () => {
  let root: Message

  it('is marked on its first message, for everyone', async () => {
    root = await send(ana, channel, '@lia confere o orçamento')
    await until(async () => (await threadOf(root.id)).some((x) => x.run?.status === 'done'))
    await quiet()
    await ana.call('archiveThread', { rootId: root.id, archived: true })
    for (const c of [ana, bruno]) expect((await said(channel, c)).find((x) => x.id === root.id)!.threadArchivedAt).toBeGreaterThan(0)
    expect((await threadOf(root.id)).length).toBeGreaterThan(0)
  })

  it('comes back by hand, or when something new is said in it', async () => {
    await bruno.call('archiveThread', { rootId: root.id, archived: false })
    expect((await said(channel)).find((x) => x.id === root.id)!.threadArchivedAt).toBeUndefined()
    await ana.call('archiveThread', { rootId: root.id, archived: true })
    await new Promise((r) => setTimeout(r, 5))
    await send(bruno, channel, 'mudou o preço do cimento', { threadId: root.id })
    await until(async () => !(await said(channel)).find((x) => x.id === root.id)!.threadArchivedAt)
  })

  it('is a whole thread: a reply inside one is not', async () => {
    const reply = (await threadOf(root.id))[0]!
    expect(await fails(ana.call('archiveThread', { rootId: reply.id, archived: true }))).not.toBe('')
  })
})

describe('on a server', () => {
  // The counts for the desktop's workspace switcher (test/workspace-rename-core.test.ts) read every conversation,
  // up to four times a second while a reply works.
  it('nothing is counted for a workspace switcher that is not there', async () => {
    await send(ana, channel, '@lia fecha a lista')
    await quiet()
    await new Promise((r) => setTimeout(r, 400))
    expect(core.toMain.filter((m) => m['type'] === 'workspace-summary')).toEqual([])
  })
})
