// Idempotency for sendMessage via optional clientMessageId (DB + core RPC).
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Db } from '../src/core/db'
import type { Agent, Conversation, Message, Person } from '../src/shared/types'
import { bootCore, type Client, type TestCore } from './helpers/core'

type Snap = { you: string; conversations: Conversation[]; messages: Message[]; agents: Agent[] }
type SendResult = { messageId: string; deduplicated: boolean } | undefined

let core: TestCore
let ana: Client
let bruno: Client
let lia: Agent
let channelA = ''
let channelB = ''
let closedChannel = ''
let dm = ''
let anaId = ''
let brunoId = ''
const crashes: unknown[] = []
const onCrash = (e: unknown): void => void crashes.push(e)

const snap = (c: Client = ana): Promise<Snap> => c.call<Snap>('snapshot')
const said = async (conversationId: string, c: Client = ana): Promise<Message[]> =>
  (await snap(c)).messages.filter((m) => m.conversationId === conversationId)
const until = async (ok: () => boolean | Promise<boolean>, ms = 8000): Promise<void> => {
  const end = Date.now() + ms
  while (!(await ok())) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 20))
  }
}
const quiet = async (): Promise<void> =>
  until(async () => (await snap()).messages.every((m) => m.run?.status !== 'working' && !m.sendMode))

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
  channelA = await ana.call<string>('createChannel', { name: 'idem-a', agentIds: [lia.id] })
  channelB = await ana.call<string>('createChannel', { name: 'idem-b', agentIds: [lia.id] })
  closedChannel = await ana.call<string>('createChannel', { name: 'idem-privado', people: [anaId] })
  dm = await ana.call<string>('openDm', { agentId: lia.id })
}, 30_000)

afterAll(() => {
  process.off('unhandledRejection', onCrash)
  process.off('uncaughtException', onCrash)
  expect(crashes).toEqual([])
})

describe('sendMessage idempotency', () => {
  it('keeps legacy behavior when clientMessageId is omitted', async () => {
    const text = 'mensagem repetida sem chave'
    const r1 = await ana.call<SendResult>('sendMessage', { conversationId: channelA, text })
    const r2 = await ana.call<SendResult>('sendMessage', { conversationId: channelA, text })
    expect(r1).toBeUndefined()
    expect(r2).toBeUndefined()

    await until(async () => (await said(channelA)).filter((m) => m.text === text).length === 2)
    const matches = (await said(channelA)).filter((m) => m.text === text)
    expect(matches).toHaveLength(2)
    expect(matches[0]!.id).not.toBe(matches[1]!.id)
  })

  it('deduplicates concurrent retries and post-persistence retries without duplicating agent runs', async () => {
    const key = 'voice-dm-001'
    const text = 'oi lia, resumo rapido de idempotencia'

    // Concurrent dispatch: exactly one call claims the key.
    const [first, second] = await Promise.all([
      ana.call<SendResult>('sendMessage', { conversationId: dm, text, clientMessageId: key }),
      ana.call<SendResult>('sendMessage', { conversationId: dm, text, clientMessageId: key }),
    ])
    expect(first).toBeDefined()
    expect(second).toBeDefined()
    expect(first!.messageId).toBe(second!.messageId)
    expect([first!.deduplicated, second!.deduplicated].sort()).toEqual([false, true])

    await until(async () => (await said(dm)).some((m) => m.id === first!.messageId))
    await quiet()

    // Retry after persistence returns the exact same messageId with deduplicated: true.
    const third = await ana.call<SendResult>('sendMessage', { conversationId: dm, text, clientMessageId: key })
    expect(third).toEqual({ messageId: first!.messageId, deduplicated: true })
    await quiet()

    const msgs = await said(dm)
    const humanMatches = msgs.filter((m) => m.author.kind === 'person' && m.text === text)
    expect(humanMatches).toHaveLength(1)
    expect(humanMatches[0]!.id).toBe(first!.messageId)

    // Only one agent reply should have been triggered for the single human message.
    const agentReplies = msgs.filter((m) => m.author.kind === 'agent' && (m.run?.replyTo === first!.messageId || m.threadId === first!.messageId))
    expect(agentReplies.length).toBeLessThanOrEqual(1)
  })

  it('scopes idempotency keys by conversation and author', async () => {
    const sharedKey = 'shared-scope-key:1'
    const text = 'mesma chave em escopos diferentes'

    const aByAna = await ana.call<SendResult>('sendMessage', { conversationId: channelA, text, clientMessageId: sharedKey })
    const bByAna = await ana.call<SendResult>('sendMessage', { conversationId: channelB, text, clientMessageId: sharedKey })
    const aByBruno = await bruno.call<SendResult>('sendMessage', { conversationId: channelA, text, clientMessageId: sharedKey })

    expect(aByAna?.deduplicated).toBe(false)
    expect(bByAna?.deduplicated).toBe(false)
    expect(aByBruno?.deduplicated).toBe(false)
    expect(new Set([aByAna!.messageId, bByAna!.messageId, aByBruno!.messageId]).size).toBe(3)

    await until(
      async () =>
        (await said(channelA)).some((m) => m.id === aByAna!.messageId) &&
        (await said(channelB)).some((m) => m.id === bByAna!.messageId) &&
        (await said(channelA)).some((m) => m.id === aByBruno!.messageId),
    )
    expect((await said(channelA)).find((m) => m.id === aByBruno!.messageId)?.author).toEqual({ kind: 'person', id: brunoId })
    expect((await said(channelA)).find((m) => m.id === aByAna!.messageId)?.author).toEqual({ kind: 'person', id: anaId })
  })

  it('checks conversation authorization before validating clientMessageId', async () => {
    await expect(
      bruno.call('sendMessage', { conversationId: closedChannel, text: 'tentativa', clientMessageId: 'id invalido/' }),
    ).rejects.toThrow()
    const msg = await bruno
      .call('sendMessage', { conversationId: closedChannel, text: 'tentativa', clientMessageId: 'id invalido/' })
      .then(() => '', (e: Error) => e.message)
    expect(msg).not.toMatch(/clientMessageId inválido/)
  })

  it('rejects malformed clientMessageId values without persisting messages', async () => {
    const invalid = [
      '',
      '   ',
      'a'.repeat(129),
      'id com espaco',
      'a/b',
      'id\ninjection',
      null,
    ]
    const before = (await said(channelA)).length
    for (const bad of invalid) {
      await expect(
        ana.call('sendMessage', { conversationId: channelA, text: 'nao deve salvar', clientMessageId: bad }),
      ).rejects.toThrow(/clientMessageId inválido/)
    }
    expect((await said(channelA)).length).toBe(before)
  })

  it('does not reserve a key for empty messages or steer mode, and releases keys on non-persisted sends', async () => {
    const emptyKey = 'empty-msg-key'
    const resEmpty = await ana.call<SendResult>('sendMessage', { conversationId: channelA, text: '   ', clientMessageId: emptyKey })
    expect(resEmpty).toBeUndefined()

    // Reusing the same key with real content must succeed as a fresh message.
    const resReal = await ana.call<SendResult>('sendMessage', { conversationId: channelA, text: 'agora com conteudo', clientMessageId: emptyKey })
    expect(resReal?.deduplicated).toBe(false)
    await until(async () => (await said(channelA)).some((m) => m.id === resReal!.messageId))

    // Non-persisted send (e.g. only "/objetivo" which strips to empty in runner.send) rolls back cleanly.
    const goalKey = 'stripped-goal-key'
    const resGoal = await ana.call<SendResult>('sendMessage', { conversationId: channelA, text: '/objetivo   ', clientMessageId: goalKey })
    expect(resGoal?.deduplicated).toBe(false)
    await new Promise((r) => setTimeout(r, 150))
    const retryGoal = await ana.call<SendResult>('sendMessage', { conversationId: channelA, text: 'reuso apos rollback', clientMessageId: goalKey })
    expect(retryGoal?.deduplicated).toBe(false)
    expect(retryGoal?.messageId).not.toBe(resGoal!.messageId)
    await until(async () => (await said(channelA)).some((m) => m.id === retryGoal!.messageId))

    // Steer mode ignores deduplication table cleanly without leaving orphan keys.
    const steerKey = 'steer-key-1'
    const resSteer = await ana.call<SendResult>('sendMessage', { conversationId: channelA, text: 'direcao', mode: 'steer', clientMessageId: steerKey })
    expect(resSteer).toBeUndefined()
    const afterSteer = await ana.call<SendResult>('sendMessage', { conversationId: channelA, text: 'mensagem normal', clientMessageId: steerKey })
    expect(afterSteer?.deduplicated).toBe(false)
    await until(async () => (await said(channelA)).some((m) => m.id === afterSteer!.messageId))
  })

  it('persists idempotency keys across DB restarts and cleans them when deleting a conversation', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'tucano-idem-db-')), 'tucano.db')
    const db1 = new Db(file)
    db1.createConversation({ id: 'conv-1', kind: 'channel', name: 'c1', members: [] })
    const first = db1.claimClientMessageId('conv-1', 'p1', 'persist-key-1', 'msg-1')
    expect(first).toEqual({ messageId: 'msg-1', deduplicated: false })
    db1.close()

    const db2 = new Db(file)
    const afterRestart = db2.claimClientMessageId('conv-1', 'p1', 'persist-key-1', 'msg-2')
    expect(afterRestart).toEqual({ messageId: 'msg-1', deduplicated: true })

    // Releasing only removes if messageId matches.
    db2.releaseClientMessageId('conv-1', 'p1', 'persist-key-1', 'wrong-id')
    expect(db2.claimClientMessageId('conv-1', 'p1', 'persist-key-1', 'msg-3')).toEqual({
      messageId: 'msg-1',
      deduplicated: true,
    })

    // Deleting the conversation clears its idempotency keys.
    db2.deleteConversation('conv-1')
    db2.createConversation({ id: 'conv-1', kind: 'channel', name: 'c1', members: [] })
    expect(db2.claimClientMessageId('conv-1', 'p1', 'persist-key-1', 'msg-4')).toEqual({
      messageId: 'msg-4',
      deduplicated: false,
    })
    db2.close()
  })
})
