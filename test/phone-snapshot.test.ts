// The phone apps already installed can't be changed: what they get with less in it must read exactly as what
// they got before. The Android app's own decoder reads both here, and the iPhone's fields come from its source.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { transformWithOxc } from 'vite'
import { beforeEach, describe, expect, it } from 'vitest'
import { Db } from '../src/core/db'
import { People } from '../src/core/people'
import { ANDROID_LINE, ANDROID_PAGE, ANDROID_ROOM, phoneSnapshot, phoneSteps } from '../src/core/phone-snapshot'
import type { Snapshot } from '../src/shared/rpc'
import { briefSteps } from '../src/shared/run-brief'
import type { Approval, Message, Run, Settings, Step } from '../src/shared/types'

// mobile/ has its own dependencies and its own TypeScript settings, so vite can't load the app's code from here:
// the three files of the decoder, which import nothing else, are turned into JavaScript on their own.
type Read = { messages: { run: { steps: { id: string }[] } | null }[] }
async function androidDecoder(): Promise<(snapshot: unknown) => Read> {
  const dir = mkdtempSync(join(tmpdir(), 'tucano-android-'))
  for (const f of ['L', 'Questions', 'Models']) {
    const code = readFileSync(join(__dirname, `../mobile/android/src/core/${f}.ts`), 'utf8')
    const js = await transformWithOxc(code, join(dir, `${f}.ts`))
    writeFileSync(join(dir, `${f}.mjs`), js.code.replace(/from '(\.\/\w+)'/g, "from '$1.mjs'"))
  }
  const models = (await import(/* @vite-ignore */ pathToFileURL(join(dir, 'Models.mjs')).href)) as { Snapshot: { decode(json: unknown): Read } }
  return (json) => models.Snapshot.decode(json)
}
const decode = await androidDecoder()

const steps: Step[] = [
  { id: 'toolu_01AbCdEf', label: 'Pensou', status: 'done', note: 'Vou olhar os PRs', work: 'think' },
  { id: 'toolu_02AbCdEf', label: 'Rodou', tool: 'bash', status: 'error', input: 'gh pr list', detail: 'gh pr list', error: 'gh: not logged in', what: 'Listar os PRs', ms: 0 },
  { id: 'toolu_03AbCdEf', label: 'Leu uma página', tool: 'web_fetch', status: 'done', detail: `https://example.com/${'a'.repeat(400)}`, ms: 1234.5, work: 'look' },
  { id: 'toolu_04AbCdEf', label: 'Pediu aprovação', status: 'done', approvalId: 'ap1', detail: '' }
]
const everything: Omit<Run, 'status' | 'steps'> = {
  receipt: { model: 'sonnet', inputTokens: 3000, cacheReadTokens: 2000, outputTokens: 400, ms: 20_000, apiCostUsd: 0.12 },
  approvalId: 'ap1', error: 'Parou.', question: '1. Qual?', questions: [{ question: 'Qual?', options: [{ label: 'A' }, { label: 'B' }] }] as Run['questions'], answers: [null],
  answeredInText: true, answerMessage: 'm9', answerTyped: 'e rápido', askedTo: 'p2', replyTo: 'm0', answeredBy: 'p2', by: 'p1', startedAt: 1, endedAt: 2,
  delegation: { id: 'd1', to: 'a2', conversationId: 'c1', rootId: 'm0', back: 'result' }, delegations: [{ id: 'd2', to: 'a2', conversationId: 'c1', rootId: 'm0', threadId: 't1' }],
  agentDraft: { name: 'Lia', role: 'Dados', color: 'teal', instructions: 'x', modelId: 'sonnet', effort: 'low', web: true, grants: { crm: 'read' }, task: 't' } as unknown as Run['agentDraft']
}
const reply = (id: string, status: Run['status']): Message => ({ id, conversationId: 'c1', author: { kind: 'agent', id: 'a1' }, text: 'Pronto.', at: 1000, threadId: 'm0', threadSummary: { text: 'O começo', until: 1, at: 1 }, run: { status, steps, ...everything } })
const approval = (id: string, state: Approval['state'], createdAt: number, decidedAt = createdAt): Approval =>
  ({ id, hash: 'h', agentId: 'a1', conversationId: 'c1', messageId: 'm1', connectorId: 'x', connectorName: 'CRM', tool: 'send', args: { to: 'ana@example.com', body: 'Oi' }, why: 'Porque pediram', highRisk: true, state, outcome: 'Enviado', createdAt, ...(state === 'pending' ? {} : { decidedAt }), expiresAt: 9, requestedBy: 'p1', decidedBy: 'p2', behalf: 'rotina do #vendas', canAlways: false })

// The snapshot as index.ts makes it for a window: finished replies in brief.
const snapshot = (o: Partial<Snapshot>): Snapshot => {
  const messages = o.messages ?? []
  return {
    storeCatalog: [], miniApps: [], leaves: [], settings: { workspaceName: 'Tucano', theme: 'dark' } as Settings, agents: [], conversations: [], connectors: [], approvals: [], memories: [], artifacts: [], computers: [], browsers: [], routines: [], skills: [],
    platform: 'linux', packaged: true, isolatedComputers: true, people: [], you: 'p1', zone: '', inbox: { approvals: [], questions: [], proposals: [], documents: [] } as unknown as Snapshot['inbox'], delegations: [], ...o, messages: messages.map(briefSteps)
  }
}
// As it goes down the line, read by the Android app; its steps numbered, since that is all their ids are for.
const wire = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T
const read = (s: Snapshot): Read => {
  const seen = wire(decode(wire(s)))
  for (const m of seen.messages) m.run?.steps.forEach((step, i) => (step.id = String(i)))
  return seen
}

describe('what a phone app reads of the snapshot made for it', () => {
  const statuses: Run['status'][] = ['done', 'failed', 'stopped', 'interrupted', 'paused', 'limit_reached', 'waiting_input', 'waiting_approval', 'working']
  const whole = snapshot({
    since: { c1: 900 },
    conversations: [{ id: 'c1', kind: 'channel', name: 'geral', members: ['a1'], unread: 2 }],
    messages: [{ id: 'm0', conversationId: 'c1', author: { kind: 'person', id: 'p1' }, text: 'Oi', at: 900 }, ...statuses.map((s) => reply(`m-${s}`, s))],
    approvals: [approval('ap1', 'approved', 1), approval('ap2', 'pending', 2), approval('ap3', 'expired', 3)]
  })

  it.each(['android', 'ios'] as const)('is the same as before, field by field (%s)', (phone) => {
    const sent = phoneSnapshot(whole, phone)
    expect(read(sent)).toEqual(read(whole))
    expect(JSON.stringify(sent).length).toBeLessThan(JSON.stringify(whole).length)
  })

  it("has every field the iPhone's source names, as it was", () => {
    const source = readFileSync(join(__dirname, '../mobile/ios/Core/Sources/TucanoCore/Models.swift'), 'utf8')
    // public struct Step … enum K: String, CodingKey { case id, label, asks = "delegations" } → the names on the wire
    const fields = (struct: string): string[] => {
      const cases = new RegExp(`public struct ${struct}:[\\s\\S]*?enum K: String, CodingKey \\{ case ([^}]+)\\}`).exec(source)![1]!
      return cases.split(',').map((c) => (/= "(\w+)"/.exec(c)?.[1] ?? c.trim()))
    }
    expect(fields('Step')).toContain('label')
    expect(fields('Snapshot')).toContain('delegations')
    const sent = wire(phoneSnapshot(whole, 'ios')) as unknown as Record<string, unknown>
    const before = wire(whole) as unknown as Record<string, unknown>
    for (const f of fields('Snapshot')) if (f !== 'messages') expect([f, sent[f]]).toEqual([f, before[f]])
    const rows = (s: Record<string, unknown>): Message[] => s['messages'] as Message[]
    rows(before).forEach((m, i) => {
      const { steps: were, ...run } = m.run ?? { steps: [] }
      const { steps: are, ...sentRun } = rows(sent)[i]!.run ?? { steps: [] }
      expect({ ...rows(sent)[i]!, run: sentRun }).toEqual({ ...m, run })
      expect(are.length).toBe(were.length)
      for (const f of fields('Step')) if (f !== 'id') expect([f, are.map((s) => s[f as keyof Step])]).toEqual([f, were.map((s) => s[f as keyof Step])])
      expect(new Set(are.map((s) => s.id)).size).toBe(are.length) // SwiftUI tells a reply's rows apart by it
    })
  })

  it('leaves a reply still working whole', () => {
    const working = reply('m1', 'working')
    expect(phoneSteps(briefSteps(working))).toBe(working)
  })
})

// Nothing else fails without it: the phones would get the window's snapshot, and Android stop opening on a large
// team. The server's file can't be loaded by a test (it starts one), so its line is read.
it('the server says which phone it is when it opens a line to the core, to the owner and to anyone else', () => {
  const server = readFileSync(join(__dirname, '../src/server/index.ts'), 'utf8')
  const opens = /toCore\(who\.owner \? \{([^}]*)\} : \{([^}]*)/.exec(server)!
  expect(server).toContain("const phone = phoneApp(req.headers['user-agent'])")
  for (const sent of opens.slice(1)) expect(sent.split(',').map((s) => s.trim())).toContain('phone')
})

describe('a workspace longer than the Android app takes', () => {
  let db: Db
  let clock: number
  const say = (conversationId: string, size: number, o: Partial<Message> = {}): Message => {
    const m: Message = { id: `m${clock}`, conversationId, author: { kind: 'person', id: 'p1' }, text: 'x'.repeat(size), at: clock++, ...o }
    db.saveMessage(m)
    return m
  }
  const opening = (page: number, approvals: Approval[] = []): Snapshot => snapshot({ ...db.openingMessages(page), approvals })
  const ids = (list: { id: string }[]): string[] => list.map((m) => m.id).sort()

  beforeEach(() => {
    db = new Db(':memory:')
    clock = 1000
    db.saveAgent({ id: 'a1', name: 'lia', handle: 'lia', role: '', color: 'teal', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1, used: 0, grants: {}, memory: 'auto', computer: false, archived: false })
    for (const id of ['busy', 'calm', 'short']) db.createConversation({ id, kind: 'channel', name: id, members: ['a1'] })
    db.saveRoutine({ id: 'r1', name: 'Resumo', agentId: 'a1', conversationId: 'busy', prompt: 'resuma', schedule: { days: [1], time: '09:00' }, enabled: true, createdAt: 0 })
  })
  const fill = (size = 70_000): void => {
    const old = say('busy', 10)
    say('busy', 10, { author: { kind: 'routine', id: 'r1' } })
    say('busy', 10, { author: { kind: 'agent', id: 'a1' } })
    for (const id of ['busy', 'calm']) for (let i = 0; i < 130; i++) say(id, size)
    const tied = say('calm', 10)
    db.saveMessage({ ...tied, id: 'tied' })
    for (let i = 0; i < 49; i++) say('calm', 10)
    for (let i = 0; i < 30; i++) say('short', 10)
    say('busy', 10, { threadId: old.id }) // a thread from long ago, still going
  }

  it("goes by the app's own numbers: where a line ends, and from how many messages it offers the earlier ones", () => {
    const source = (path: string): string => readFileSync(join(__dirname, '../mobile/android/src', path), 'utf8')
    expect(source('core/Http.ts')).toContain('const STREAM_LIMIT = 8 * 1024 * 1024')
    expect(ANDROID_LINE).toBe(8 * 1024 * 1024)
    expect(source('screens/Chat.tsx')).toContain(`!store.wholeHistory.has(conversationId) && all.length >= ${ANDROID_PAGE})`)
  })

  it('fits, keeps what waits for a yes, and gives up no message that asking for the earlier ones does not bring', () => {
    fill()
    const whole = opening(100, Array.from({ length: 80 }, (_, i) => approval(`ap${i}`, i % 40 === 0 ? 'pending' : 'approved', i, i === 1 ? 1000 : i)))
    expect(JSON.stringify(phoneSnapshot(whole, 'ios')).length).toBeGreaterThan(ANDROID_LINE)
    const sent = phoneSnapshot(whole, 'android')
    expect(JSON.stringify(sent).length).toBeLessThanOrEqual(ANDROID_ROOM)

    // The same rows as asking the database for shorter pages, but for the routine's old run.
    const page = db.openingMessages(50)
    const [ask, answer] = db.messages().filter((m) => m.conversationId === 'busy').slice(1, 3)
    expect(ids(sent.messages)).toEqual(ids(page.messages.filter((m) => m.id !== ask!.id && m.id !== answer!.id)))
    expect(sent.since).toEqual(page.since)

    // The app offers the earlier ones wherever there are any.
    for (const id of Object.keys(sent.since!)) expect(sent.messages.filter((m) => m.conversationId === id && !m.threadId).length).toBeGreaterThanOrEqual(ANDROID_PAGE)
    // Asked page by page from where each conversation is whole, they make up all of it.
    for (const id of ['busy', 'calm', 'short']) {
      const here = new Set(sent.messages.filter((m) => m.conversationId === id).map((m) => m.id))
      for (let before = sent.since![id] ?? 0; before; ) {
        const older = db.messagesBefore(id, before, 100)
        for (const m of older.messages) here.add(m.id)
        before = older.since
      }
      expect([...here].sort()).toEqual(ids(db.messages().filter((m) => m.conversationId === id)))
    }
    // Asked: the two that wait. Decided: the 50 decided last, the old one decided just now among them.
    expect(sent.approvals.filter((a) => a.state === 'pending').map((a) => a.id)).toEqual(['ap0', 'ap40'])
    expect(sent.approvals.filter((a) => a.state !== 'pending').map((a) => a.id)).toEqual(['ap1', ...Array.from({ length: 50 }, (_, i) => `ap${30 + i}`)].filter((id) => id !== 'ap40'))
  })

  // A question's answers go to the agent as a message of the person's, which the app doesn't show or count: the card
  // has them (`shown` in Chat.tsx). Fifty with one of those are 49 to it, and it wouldn't offer the ones before.
  it("counts the messages the app shows, not the ones that only sent a card's answers", () => {
    expect(readFileSync(join(__dirname, '../mobile/android/src/screens/Chat.tsx'), 'utf8')).toContain('(run.answerTyped == null || run.answerTyped.trim().length === 0) && run.answerMessage != null) bare.add(run.answerMessage)')
    fill()
    const asked = (o: Partial<Run>): Message => {
      const answer = `m${clock + 1}`
      say('busy', 10, { author: { kind: 'agent', id: 'a1' }, run: { status: 'done', steps: [], question: 'Qual?', answers: [{ pick: ['A'] }], answerMessage: answer, ...o } })
      return say('busy', 10)
    }
    const hidden = [asked({}), asked({ answerTyped: ' ' }), asked({})]
    const typed = asked({ answerTyped: 'e rápido' }) // it said more than the card: shown, and counted
    const sent = phoneSnapshot(opening(100), 'android')
    const here = sent.messages.filter((m) => m.conversationId === 'busy' && !m.threadId && m.at >= sent.since!['busy']!)
    expect(ids(here)).toEqual(expect.arrayContaining(ids([...hidden, typed])))
    expect(here.length - hidden.length).toBe(ANDROID_PAGE)
  })

  it('leaves out the steps of older replies when shorter pages are not enough, never of one that was cut', () => {
    const heavy = Array.from({ length: 200 }, (_, i): Step => ({ id: `toolu_${i}`, label: 'Rodou', status: 'done', detail: 'y'.repeat(240), ms: i }))
    for (const id of ['busy', 'calm', 'short']) for (let i = 0; i < 110; i++) say(id, 10_000, { author: { kind: 'agent', id: 'a1' }, run: { status: i === 70 ? 'failed' : 'done', steps: heavy } })
    const whole = opening(100)
    const sent = phoneSnapshot(whole, 'android')
    expect(JSON.stringify(sent).length).toBeLessThanOrEqual(ANDROID_ROOM)
    expect(ids(sent.messages)).toEqual(ids(db.openingMessages(50).messages))
    for (const id of ['busy', 'calm', 'short']) {
      const replies = sent.messages.filter((m) => m.conversationId === id).sort((a, b) => b.at - a.at)
      const had = replies.map((m) => m.run!.steps.length > 0)
      const kept = had.indexOf(false)
      expect(kept).toBeGreaterThan(0) // the newest ones have theirs
      expect(replies.slice(kept).filter((m) => m.run!.steps.length).map((m) => m.run!.status)).toEqual(['failed'])
    }
    expect(sent.messages.map((m) => m.text)).toEqual(whole.messages.filter((m) => sent.messages.some((s) => s.id === m.id)).map((m) => m.text))
  })

  it('goes whole to the iPhone, which has no such limit, and to an Android that opened with it before', () => {
    fill()
    const long = opening(100)
    expect(ids(phoneSnapshot(long, 'ios').messages)).toEqual(ids(long.messages))
    db = new Db(':memory:')
    db.createConversation({ id: 'busy', kind: 'channel', name: 'busy', members: [] })
    for (let i = 0; i < 90; i++) say('busy', 80_000) // 7.2 MB: over what is left free, under what it takes
    const close = opening(100)
    expect(JSON.stringify(close).length).toBeGreaterThan(ANDROID_ROOM)
    expect(ids(phoneSnapshot(close, 'android').messages)).toEqual(ids(close.messages))
  })

  // From just under what the app takes to just over it: whoever's app opened with all of it gets every row and every step.
  it('cuts nothing from a workspace the app opened before', () => {
    const work = Array.from({ length: 100 }, (_, i): Step => ({ id: `toolu_${i}${'0'.repeat(20)}`, label: 'Rodou', tool: 'bash', status: 'done', input: 'y'.repeat(200), detail: 'y'.repeat(200), ms: i }))
    for (let i = 0; i < 95; i++) say('busy', 27_000, { author: { kind: 'agent', id: 'a1' }, run: { status: 'done', steps: work } })
    const cut: boolean[] = []
    for (const more of [0, 500_000, 1_000_000, 1_200_000, 1_400_000, 1_600_000]) {
      const base = opening(100, Array.from({ length: 80 }, (_, i) => approval(`ap${i}`, 'approved', i)))
      const whole = { ...base, messages: base.messages.map((m, i) => (i ? m : { ...m, text: 'x'.repeat(more) })) }
      const sent = phoneSnapshot(whole, 'android')
      cut.push(sent.messages.length < whole.messages.length)
      if (JSON.stringify(whole).length > ANDROID_LINE) continue
      expect(read(sent)).toEqual(read(whole))
    }
    expect([cut[0], cut.at(-1)]).toEqual([false, true])
  })

  it("brings back a member's line at the heritage when it left it behind", () => {
    fill()
    const people = new People(db)
    const joined = people.join(people.createInvite(db.owner(), { role: 'member', about: '' }).code, 'Bia')
    if (!('person' in joined)) throw new Error(joined.error)
    db.setMeta('heritageAt', '1040')
    const whole = snapshot({ ...people.snapshotFor(joined.person, { ...snapshot({}), ...db.openingMessages(100) }) })
    const sent = phoneSnapshot(whole, 'android')
    expect(whole.messages.map((m) => m.id)).toContain('heritage:busy')
    expect(sent.messages.map((m) => m.id)).not.toContain('heritage:busy')
    for (const id of ['busy', 'calm', 'short']) {
      const here = new Set(sent.messages.filter((m) => m.conversationId === id).map((m) => m.id))
      for (let before = sent.since![id] ?? 0; before; ) {
        const older = db.messagesBefore(id, before, 100)
        const seen = people.pageFor(joined.person, older.messages)
        for (const m of seen) here.add(m.id)
        before = seen.length < older.messages.length ? 0 : older.since
      }
      expect([...here].sort()).toEqual(ids(people.pageFor(joined.person, db.messages().filter((m) => m.conversationId === id))))
    }
  })
})
