import { describe, expect, it } from 'vitest'
import { foldBackstage, resultsIn, spokenIn, workIn } from '../src/renderer/src/backstage'
import { firstSentence, plainText } from '../src/renderer/src/plain'
import { idsOf, type Shown } from '../src/renderer/src/routine-runs'
import { asSaid, type Delegation, type Message, type Run } from '../src/shared/types'

// A thread of #dev under the person's message `root`: the lead (tl) asks dev, rev and qa, all in this thread.
const ROOT = 'root'
const reply = (id: string, who: string, at: number, end: number, run: Partial<Run> = {}, text = id): Message => ({ id, conversationId: 'dev', threadId: ROOT, author: { kind: 'agent', id: who }, text, at, run: { status: 'done', steps: [], endedAt: end, ...run } })
const person = (id: string, at: number): Message => ({ id, conversationId: 'dev', threadId: ROOT, author: { kind: 'person', id: 'edu' }, text: id, at })
const ref = (work: string, to: string) => ({ id: work, to, conversationId: 'dev', rootId: `ask-${work}`, threadId: ROOT })
const asks = (id: string, work: string, to: string, at: number): Message => reply(id, 'tl', at, at, { delegation: ref(work, to) }, `@${to}, um pedido:\n\n${id}`)
const hands = (...works: [string, string][]): Partial<Run> => ({ delegations: works.map(([w, to]) => ref(w, to)) })
const open = (id: string, to: string, over: Partial<Delegation> = {}): Delegation => ({ id, from: 'tl', to, conversationId: 'dev', rootId: `ask-${id}`, threadId: ROOT, originConversationId: 'dev', originThreadId: ROOT, originMessageId: 'x', requestedBy: 'edu', text: '', state: 'open', createdAt: 0, ...over })

const shownOf = (messages: Message[]): Shown[] => asSaid(messages).map((message) => ({ kind: 'message', message }))
const read = (messages: Message[], delegations: Delegation[] = []): string[] =>
  foldBackstage(shownOf(messages), ROOT, delegations).rows.map((r) => (r.kind === 'message' ? r.message.id : r.kind === 'backstage' ? `[${r.stretch.steps.map((s) => `${s.to}:${s.state}`).join(' ')}]` : r.key))

// The whole way a fix goes: dev, then review and QA side by side, changes, a second review, QA done, posted elsewhere.
const whole: Message[] = [
  reply('sent-dev', 'tl', 10, 14, { replyTo: 'card-answer', ...hands(['d', 'dev']) }),
  asks('fix', 'd', 'dev', 12),
  reply('pr-open', 'dev', 13, 100, { handed: 'd' }),
  reply('sent-review', 'tl', 100, 112, { continues: 'sent-dev', ...hands(['r', 'rev'], ['q', 'qa']) }),
  asks('review', 'r', 'rev', 105),
  reply('changes', 'rev', 105, 300, { handed: 'r' }),
  asks('test', 'q', 'qa', 108),
  reply('may-i-build', 'qa', 108, 140, { handed: 'q', approvalId: 'a1' }),
  reply('sent-back', 'tl', 300, 310, { continues: 'sent-review', ...hands(['d', 'dev']) }),
  asks('fix-again', 'd', 'dev', 306),
  reply('fixed', 'dev', 306, 400, { handed: 'd' }),
  reply('sent-again', 'tl', 400, 410, { continues: 'sent-back', ...hands(['r', 'rev']) }),
  asks('review-again', 'r', 'rev', 405),
  reply('approved', 'rev', 405, 600, { handed: 'r' }),
  reply('only-qa-left', 'tl', 600, 602, { continues: 'sent-again' }),
  reply('passed', 'qa', 620, 700, { handed: 'q', continues: 'may-i-build', artifactIds: ['shot'] }),
  reply('ready', 'tl', 700, 710, { continues: 'sent-review', delegations: [{ id: 'm', to: 'rev', conversationId: 'merge', rootId: 'z' }] }),
  reply('posted', 'tl', 720, 730, { continues: 'ready' })
]

describe('work between agents in a thread', () => {
  it('reads as one line, with what is said to the person after it', () => {
    expect(read(whole)).toEqual(['[dev:done rev:done qa:done dev:done rev:done]', 'ready', 'posted'])
    // The reply that gives the result stays when another goes on from it.
    expect([...foldBackstage(shownOf(whole), ROOT, []).said]).toEqual(['ready', 'posted'])
    expect(spokenIn(whole, ROOT, []).map((m) => m.id)).toEqual(['ready', 'posted'])
  })

  it('keeps every message under the line: requests, replies and what the asker said on the way', () => {
    const { rows } = foldBackstage(shownOf(whole), ROOT, [])
    expect(rows.flatMap(idsOf).sort()).toEqual(whole.map((m) => m.id).sort())
    const steps = rows[0]!.kind === 'backstage' ? rows[0]!.stretch.steps : []
    expect(steps[2]!.replies.map((m) => m.id)).toEqual(['may-i-build', 'passed'])
    expect(steps[0]!.notes.map((m) => m.id)).toEqual(['sent-dev', 'sent-review'])
  })

  it('leaves a thread with no work between agents as it is', () => {
    const talk = [person('hi', 1), reply('hello', 'tl', 2, 3, { replyTo: 'hi' })]
    expect(read(talk)).toEqual(['hi', 'hello'])
  })

  it('leaves the thread of a request made somewhere else as it is: there the work is the conversation', () => {
    const elsewhere = [reply('did', 'dev', 2, 3, { handed: 'other' }), { ...asks('again', 'other', 'dev', 4), run: { status: 'done' as const, steps: [], delegation: { id: 'other', to: 'dev', conversationId: 'dev', rootId: ROOT } } }]
    expect(read(elsewhere)).toEqual(['did', 'again'])
  })

  it('says who is at work while it goes on, and nothing else', () => {
    const now = [...whole.slice(0, 5), reply('reading', 'rev', 105, 0, { handed: 'r', status: 'working', endedAt: undefined }), asks('test', 'q', 'qa', 108)]
    expect(read(now, [open('r', 'rev'), open('q', 'qa'), open('d', 'dev', { state: 'done', told: true })])).toEqual(['[dev:done rev:live qa:live]'])
  })
})

describe('what stays out of the line', () => {
  const start = whole.slice(0, 7)
  it('a step stopped on the person', () => {
    const waiting = reply('may-i-build', 'qa', 108, 140, { handed: 'q', status: 'waiting_approval', approvalId: 'a1' })
    expect(read([...start, waiting], [open('q', 'qa')])).toEqual(['[dev:done rev:done qa:waiting]', 'may-i-build'])
  })
  it('but not a question that went up to the agent that asked', () => {
    const question = reply('which', 'qa', 108, 140, { handed: 'q', status: 'waiting_input', question: 'Which?' })
    expect(read([...start, question], [open('q', 'qa', { asking: 'which', askingTold: true })])).toEqual(['[dev:done rev:done qa:live]'])
    expect(read([...start, question], [open('q', 'qa', { asking: 'which' })])).toEqual(['[dev:done rev:done qa:waiting]', 'which'])
  })
  it('one that failed, until somebody picks it up', () => {
    const failed = reply('broke', 'qa', 108, 400, { handed: 'q', status: 'failed', error: 'x' })
    expect(read([...start, failed])).toEqual(['[dev:done rev:done qa:failed]', 'broke'])
    expect(read([...start, failed, reply('i-will', 'tl', 401, 402)])).toEqual(['[dev:done rev:done qa:failed]', 'i-will'])
  })
  it('the last answer, when whoever asked never came back with its own', () => {
    const alone = whole.slice(0, 3)
    expect(read(alone, [open('d', 'dev', { state: 'done', told: true })])).toEqual(['[dev:done]', 'pr-open'])
    // Its turn is about to come: nothing jumps in and out meanwhile.
    expect(read(alone, [open('d', 'dev', { state: 'done' })])).toEqual(['[dev:done]'])
  })
  it('a reply to something the person wrote meanwhile, even one that hands work on', () => {
    const asked = [
      reply('ack', 'tl', 1, 3, { replyTo: ROOT, ...hands(['q', 'qa']) }),
      asks('try', 'q', 'qa', 2),
      reply('moved-the-mouse', 'qa', 2, 50, { handed: 'q', status: 'stopped' }),
      person('stop that', 60),
      reply('sorry', 'tl', 60, 80, { replyTo: 'stop that', ...hands(['q', 'qa']) }),
      asks('try-without', 'q', 'qa', 76),
      reply('measured', 'qa', 76, 200, { handed: 'q' }),
      person('how is it going', 210)
    ]
    expect(read(asked, [open('q', 'qa', { state: 'done' })])).toEqual(['stop that', 'sorry', '[qa:stopped qa:done]', 'how is it going'])
  })
  it('a note that carries more than words', () => {
    const withFile = whole.map((m) => (m.id === 'sent-back' ? { ...m, run: { ...m.run!, artifactIds: ['report'] } } : m))
    expect(read(withFile)).toEqual(['sent-back', '[dev:done rev:done qa:done dev:done rev:done]', 'ready', 'posted'])
  })
})

describe('a stretch of work', () => {
  // As it was in a real thread: three requests in a row, and "how is it going?" in the middle, which everyone answered.
  const interrupted: Message[] = [
    reply('sent-dev', 'tl', 0, 35, { replyTo: ROOT, ...hands(['d', 'dev']) }),
    asks('names', 'd', 'dev', 25),
    reply('three-names', 'dev', 25, 44, { handed: 'd' }),
    reply('sent-rev', 'tl', 44, 71, { continues: 'sent-dev', ...hands(['r', 'rev']) }),
    person('how is it going', 51),
    asks('pick', 'r', 'rev', 60),
    reply('picked', 'rev', 60, 82, { handed: 'r' }),
    reply('step-two', 'tl', 68, 94, { replyTo: 'how is it going' }),
    reply('sent-qa', 'tl', 94, 124, { continues: 'sent-rev', ...hands(['q', 'qa']) }),
    reply('dev-status', 'dev', 94, 113, { replyTo: 'how is it going' }),
    asks('how-to-test', 'q', 'qa', 111),
    reply('like-this', 'qa', 111, 139, { handed: 'q' }),
    reply('qa-status', 'qa', 113, 139, { replyTo: 'how is it going' }),
    reply('result', 'tl', 139, 174, { continues: 'sent-qa' }),
    reply('docs-status', 'docs', 171, 189, { replyTo: 'how is it going' })
  ]
  it('is not cut by the person asking how it goes: one line, right above the result', () => {
    expect(read(interrupted)).toEqual(['how is it going', 'step-two', 'dev-status', 'qa-status', '[dev:done rev:done qa:done]', 'result', 'docs-status'])
  })
  it('is the last thing in the thread while it goes on', () => {
    const now = interrupted.slice(0, 11)
    expect(read(now, [open('q', 'qa')])).toEqual(['how is it going', 'step-two', 'dev-status', '[dev:done rev:done qa:live]'])
  })
  it('ends with the result or a question: what is asked after that is another one', () => {
    const asking = reply('which-way', 'tl', 100, 112, { continues: 'sent-dev', question: 'Fix it now?' })
    const more = [...whole.slice(0, 3), asking, person('yes', 120), reply('on-it', 'tl', 120, 130, { replyTo: 'yes', ...hands(['r', 'rev']) }), asks('review', 'r', 'rev', 125), reply('fine', 'rev', 125, 200, { handed: 'r' }), reply('done', 'tl', 200, 210, { continues: 'on-it' })]
    expect(read(more)).toEqual(['[dev:done]', 'which-way', 'yes', 'on-it', '[rev:done]', 'done'])
  })
  it('gives the result in the words of whoever asked, not of the last one to speak', () => {
    expect(resultsIn(interrupted, workIn(interrupted, ROOT, [])).map((m) => m.id)).toEqual(['result'])
  })
})

describe('steps', () => {
  it('counts each request, also the ones that go on with the same work', () => {
    expect(workIn(whole, ROOT, []).map((s) => s.request.id)).toEqual(['fix', 'review', 'test', 'fix-again', 'review-again'])
  })
})

describe('plain text', () => {
  it('says a link by its text and keeps names with underscores', () => {
    expect(plainText('O [PR #1001](https://github.com/x/y/pull/1001) **precisa** de `mudanças` em post_in_channel')).toBe('O PR #1001 precisa de mudanças em post_in_channel')
    expect(plainText('## Título\n- um\n- dois')).toBe('Título um dois')
  })
  it('takes the first sentence', () => {
    expect(firstSentence('Abri o PR [#1001](https://x.y/1). O CI começou.')).toBe('Abri o PR #1001.')
    expect(firstSentence('**Três nomes** para o botão:\n\n- Executar\n- Iniciar')).toBe('Três nomes para o botão')
    expect(firstSentence('a'.repeat(50), 20)).toBe(`${'a'.repeat(19)}…`)
  })
})
