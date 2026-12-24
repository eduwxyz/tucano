// What follows a message, and so goes with the version of it that is shown (src/shared/message-versions.ts), and
// how the database puts one version away and brings another back.
import { beforeEach, describe, expect, it } from 'vitest'
import { Db } from '../src/core/db'
import { deeds, editable, onlyMine, tailOf } from '../src/shared/message-versions'
import type { Author, Memory, Message, Run } from '../src/shared/types'

const me: Author = { kind: 'person', id: 'ana' }
const bia: Author = { kind: 'person', id: 'bia' }
const lia: Author = { kind: 'agent', id: 'lia' }
let at = 0
const msg = (id: string, author: Author, more: Partial<Message> = {}): Message => ({ id, conversationId: 'c', author, text: id, at: ++at, ...more })
const run = (more: Partial<Run> = {}): Run => ({ status: 'done', steps: [], ...more })
const ids = (ms: Message[]): string[] => ms.map((m) => m.id)

describe('what follows a message', () => {
  it('in a conversation that goes straight on: all of it, with its threads', () => {
    const m = msg('m', me)
    const all = [m, msg('note', { kind: 'system' }), msg('r', lia, { run: run({ replyTo: 'm', job: 'm' }) }), msg('in', me, { threadId: 'r' }), msg('next', me), msg('r2', lia, { run: run({ replyTo: 'next', job: 'next' }) })]
    expect(ids(tailOf(m, all, false))).toEqual(['note', 'r', 'in', 'next', 'r2'])
  })

  it("not a routine's posts, nor the end of something asked before it", () => {
    const before = msg('before', me)
    const m = msg('m', me)
    const all = [before, m, msg('r', lia, { run: run({ replyTo: 'm' }) }), msg('ask', { kind: 'routine', id: 'x' }), msg('ran', lia, { run: run({ routineAsk: 'ask', job: 'ask' }) }), msg('under', me, { threadId: 'ran' }), msg('late', lia, { run: run({ job: 'before' }) }), msg('on', lia, { run: run({ continues: 'r', job: 'm' }) })]
    expect(ids(tailOf(m, all, false))).toEqual(['r', 'on'])
  })

  it('what an agent wrote first goes with the words it is about, and with no others', () => {
    const m = msg('m', me)
    const first = (id: string, about: string): Message => msg(id, lia, { run: run({ reach: { sources: [{ kind: 'deadline', at: 1, text: 'até sexta', messageId: about }] } }) })
    const all = [m, msg('r', lia, { run: run({ replyTo: 'm' }) }), first('mine', 'm'), first('else', 'long-ago')]
    expect(ids(tailOf(m, all, false))).toEqual(['r', 'mine'])
  })

  it('where answers go in threads: only its own', () => {
    const m = msg('m', me)
    const all = [m, msg('r', lia, { threadId: 'm', run: run({ replyTo: 'm' }) }), msg('other', bia), msg('r2', lia, { threadId: 'other', run: run({ replyTo: 'other' }) })]
    expect(ids(tailOf(m, all, true))).toEqual(['r'])
  })

  it('inside a thread: what came after it there', () => {
    const root = msg('root', me)
    const first = msg('first', lia, { threadId: 'root', run: run({ replyTo: 'root' }) })
    const m = msg('m', me, { threadId: 'root' })
    const all = [root, first, m, msg('r', lia, { threadId: 'root', run: run({ replyTo: 'm' }) }), msg('outside', me)]
    expect(ids(tailOf(m, all, true))).toEqual(['r'])
  })

  it('is mine to edit until someone writes after it; words to people alone, always', () => {
    const m = msg('m', me)
    const reply = msg('r', lia, { run: run({ replyTo: 'm' }) })
    const theirs = msg('t', bia)
    expect(editable(m, [reply], { kind: 'channel' }, true)).toBe(true)
    expect(editable(m, [reply, theirs], { kind: 'channel' }, true)).toBe(false)
    expect(editable(m, [theirs], { kind: 'channel' }, true)).toBe(true)
    expect(editable(m, [msg('mine', me)], { kind: 'dm' }, true)).toBe(false)
    expect([onlyMine('ana', [reply, msg('mine', me)]), onlyMine('ana', [reply, theirs])]).toEqual([true, false])
  })

  it('counts as done what a reply did, not what it read, thought or only proposed', () => {
    const steps = [
      { id: '1', label: 'Pensou', status: 'done', work: 'think' },
      { id: '2', label: 'Consultou', status: 'done', work: 'look' },
      { id: '3', label: 'Aprovado', detail: 'Gmail · enviar', status: 'done' },
      { id: '4', label: 'Propôs um agente', status: 'done', card: true },
      { id: '5', label: 'Agendou uma rotina', status: 'done', card: true, made: true },
      { id: '6', label: 'Executou', status: 'error' }
    ] satisfies Run['steps']
    expect(deeds({ steps }).map((s) => s.id)).toEqual(['3', '5'])
  })
})

describe('a version put away', () => {
  let db: Db
  let c = ''
  const memory = (id: string, messageIds: string[]): Memory => ({ id, scope: 'lia', text: id, state: 'active', origin: 'extraction', messageIds, createdAt: 1, confirmedAt: 1 })
  beforeEach(() => {
    db = new Db(':memory:')
    db.saveAgent({ id: 'lia', name: 'Lia', handle: 'lia', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false })
    c = 'c'
    db.createConversation({ id: c, kind: 'channel', name: 'obra', members: ['lia'] })
    for (const [id, author, t, more] of [['old', me, 1, {}], ['m', me, 10, {}], ['r', lia, 11, { run: run({ replyTo: 'm', status: 'working', steps: [{ id: 's', label: 'Executou', status: 'running' }] }) }]] as const) db.saveMessage({ id, conversationId: c, author, text: id, at: t, ...more })
    db.saveStepOutput('r', 's', 'tudo que saiu')
    db.saveMemory(memory('learned', ['m']))
  })

  it('comes back whole, with nothing still at work', () => {
    db.swapVersion('m', ['r'], ['learned'], { text: 'm2' }, 100)
    expect([db.message('r'), db.memory('learned')]).toEqual([undefined, undefined])
    expect(db.message('m')).toMatchObject({ text: 'm2', at: 10, editedAt: 100, version: { n: 2, of: 2 } })
    // What the reply still says on its way out doesn't bring it back.
    db.saveMessage({ id: 'r', conversationId: c, author: lia, text: 'tarde', at: 11 })
    expect(db.message('r')).toBeUndefined()
    db.saveMessage({ id: 'r2', conversationId: c, author: lia, text: 'r2', at: 101, run: run({ replyTo: 'm' }) })

    const out = db.swapVersion('m', ['r2'], [], { n: 1 }, 200)
    expect(ids(out.back)).toEqual(['r'])
    expect(db.message('r')!.run).toMatchObject({ status: 'stopped', endedAt: 100, steps: [{ status: 'error' }] })
    expect(db.stepOutput('r', 's')).toBe('tudo que saiu')
    expect(db.memory('learned')).toMatchObject({ messageIds: ['m'] })
    expect(db.message('m')).toMatchObject({ text: 'm', version: { n: 1, of: 2 } })
    expect(ids(db.messagesAside('m'))).toEqual(['r2'])
  })

  it('takes a summary that told of it along, and leaves one that did not', () => {
    db.setSummary(c, 'só o começo', 5)
    db.swapVersion('m', ['r'], [], { text: 'm2' }, 100)
    expect(db.conversation(c)).toMatchObject({ summary: 'só o começo', summaryUntil: 5 })
    db.setSummary(c, 'o começo e a dois', 50)
    // Back to the first: its summary was the one from before.
    expect(db.swapVersion('m', [], [], { n: 1 }, 200).startOver).toBe(false)
    expect(db.conversation(c)).toMatchObject({ summary: 'só o começo', summaryUntil: 5 })
    db.setSummary(c, 'o começo e a um', 60)
    expect(db.swapVersion('m', ['r'], [], { text: 'm3' }, 300).startOver).toBe(true)
    expect(db.conversation(c)!.summary ?? '').toBe('')
    // And the second's own comes back with it.
    db.swapVersion('m', [], [], { n: 2 }, 400)
    expect(db.message('m')).toMatchObject({ text: 'm2', version: { n: 2, of: 3 } })
  })

  it("goes with the thread's summary too", () => {
    db.saveMessage({ id: 'in', conversationId: c, author: me, text: 'in', at: 20, threadId: 'old' })
    db.setThreadSummary('old', 'fala da dois', 30)
    db.swapVersion('in', [], [], { text: 'in2' }, 100)
    expect(db.message('old')!.threadSummary).toBeUndefined()
    db.swapVersion('in', [], [], { n: 1 }, 200)
    expect(db.message('old')!.threadSummary).toMatchObject({ text: 'fala da dois' })
  })

  it('goes when its conversation does', () => {
    db.swapVersion('m', ['r'], ['learned'], { text: 'm2' }, 100)
    db.deleteConversation(c)
    expect(db.messagesAside('m')).toEqual([])
  })
})
