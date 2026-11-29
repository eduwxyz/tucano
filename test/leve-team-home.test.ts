// Início with a team (src/renderer/src/components/leve/team/home-data.ts, and what leve-data.ts gained for
// it): whose request something is, what of mine waits on someone else, who asked today, who I answer for,
// who called me in a group, and the cards a team adds to "Precisa de você".
import { describe, expect, it } from 'vitest'
import type { Agent, Approval, Conversation, Inbox, Message, Person, Routine, Run } from '../src/shared/types'
import type { InboxDoc } from '../src/shared/docs'
import { askOf, doneOf, needsOf } from '../src/renderer/src/components/leve/leve-data'
import { askedToday, callsOf, coveringFor, decidedForMe, doneForMe, forLine, isPaying, keeperOf, otherThan, sinceWords, untilWords, waitingOn, whenWords, whyMine } from '../src/renderer/src/components/leve/team/home-data'
import { groupPeople } from '../src/renderer/src/components/leve/team/talk-data'

const NOW = new Date(2026, 10, 28, 15, 0).getTime() // a Saturday
const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

const person = (id: string, name: string, role: Person['role'] = 'member', extra: Partial<Person> = {}): Person => ({ id, name, role, about: '', ...extra })
const renata = person('renata', 'Renata Costa', 'owner')
const marcos = person('marcos', 'Marcos Lima', 'admin')
const julia = person('julia', 'Júlia Souza')
const fabio = person('fabio', 'Fábio Teles')
const people = [renata, marcos, julia, fabio]
const agents = [
  { id: 'beto', owner: 'renata' },
  { id: 'ana', owner: 'julia' },
  { id: 'old' }
] as Agent[]

const run = (status: Run['status'], extra: Partial<Run> = {}): Run => ({ status, steps: [], ...extra }) as Run
const said = (id: string, by: string, at: number, text = 'Faz isso', conversationId = 'c1'): Message => ({ id, conversationId, author: { kind: 'person', id: by }, text, at })
const reply = (id: string, agent: string, status: Run['status'], at: number, extra: Partial<Run> = {}, conversationId = 'c1'): Message => ({ id, conversationId, author: { kind: 'agent', id: agent }, text: 'Feito.', at, run: run(status, { endedAt: at, ...extra }) })
const routineSaid = (id: string, routine: string, at: number): Message => ({ id, conversationId: 'c1', author: { kind: 'routine', id: routine }, text: 'Confere as contas', at })
const approval = (id: string, extra: Partial<Approval> = {}): Approval =>
  ({ id, hash: 'h', agentId: 'beto', conversationId: 'c1', messageId: 'm', connectorId: 'banco', connectorName: 'Banco', tool: 'create_payment', args: {}, why: '', highRisk: false, state: 'pending', createdAt: NOW - 20 * MIN, expiresAt: NOW + DAY, ...extra }) as Approval

describe('whose request it is', () => {
  it('names someone else, never me', () => {
    expect(otherThan('julia', 'renata')).toBe('julia')
    expect(otherThan('renata', 'renata')).toBeUndefined()
    expect(otherThan(undefined, 'renata')).toBeUndefined()
  })

  it('finds the message a reply answers: the one it names, else the last a person or a routine said before it', () => {
    const list = [said('p1', 'julia', NOW - 3 * HOUR), said('p2', 'marcos', NOW - 2 * HOUR), reply('d1', 'beto', 'done', NOW - HOUR, { replyTo: 'p1' }), reply('d2', 'beto', 'done', NOW - 30 * MIN)]
    expect(askOf(list, list[2]!)?.id).toBe('p1')
    expect(askOf(list, list[3]!)?.id).toBe('p2')
    expect(askOf([list[3]!], list[3]!)).toBeUndefined()
  })

  it('says who asked for each finished piece of work, and which routine', () => {
    const messages = { c1: [said('p1', 'julia', NOW - 5 * HOUR), said('p2', 'marcos', NOW - 4 * HOUR), reply('d1', 'beto', 'done', NOW - 3 * HOUR, { replyTo: 'p1' }), reply('d2', 'ana', 'done', NOW - 2 * HOUR), routineSaid('r', 'r1', NOW - HOUR), reply('d3', 'beto', 'done', NOW - 30 * MIN)] }
    const done = doneOf(messages, agents, NOW - DAY)
    expect(done.map((d) => [d.id, d.by, d.routineId, !!d.routine])).toEqual([
      ['d3', undefined, 'r1', true],
      ['d2', 'marcos', undefined, false],
      ['d1', 'julia', undefined, false]
    ])
  })

  it('keeps a piece of work with whoever asked for it across an ok or an answer someone else gave', () => {
    const messages = {
      // Júlia asks, Lívia writes, Renata gives the ok: what Beto does next is still Júlia's.
      c1: [said('p1', 'julia', NOW - 6 * HOUR), reply('ask', 'beto', 'done', NOW - 5 * HOUR, { replyTo: 'p1', approvalId: 'ap' }), said('p2', 'livia', NOW - 4 * HOUR), reply('did', 'beto', 'done', NOW - 3 * HOUR)],
      // Lívia asks, Beto asks Júlia, Júlia answers: what Beto says next is still Lívia's.
      c2: [said('p3', 'livia', NOW - 6 * HOUR), reply('q', 'ana', 'done', NOW - 5 * HOUR, { replyTo: 'p3', question: 'Confirmado?', answeredBy: 'julia' }), said('p4', 'julia', NOW - 4 * HOUR), reply('told', 'ana', 'done', NOW - 3 * HOUR, { replyTo: 'p4' })]
    }
    const done = doneOf(messages, agents, NOW - DAY)
    expect(Object.fromEntries(done.map((d) => [d.id, d.by]))).toEqual({ did: 'julia', told: 'livia' })
  })

  it('writes the line under what was done', () => {
    const routines = [
      { id: 'r1', scope: 'channel', conversationId: 'g1' },
      { id: 'r2', scope: 'me', owner: 'julia', conversationId: 'c1' },
      { id: 'r3', owner: 'renata', conversationId: 'c1' }
    ] as Routine[]
    const conversations = [{ id: 'g1', kind: 'channel', name: 'financeiro', label: 'Financeiro' }] as Conversation[]
    const s = { you: 'renata', routines, conversations }
    const name = (id: string): string => people.find((p) => p.id === id)!.name.split(' ')[0]!
    expect(forLine({ by: 'julia' }, s, name)).toBe('pedido de Júlia')
    expect(forLine({ by: 'renata' }, s, name)).toBe('seu pedido')
    expect(forLine({ routineId: 'r1', routine: true }, s, name)).toBe('rotina do grupo Financeiro')
    expect(forLine({ routineId: 'r2', routine: true }, s, name)).toBe('rotina de Júlia')
    expect(forLine({ routineId: 'r3', routine: true }, s, name)).toBe('rotina sua')
    expect(forLine({ routineId: 'gone', routine: true }, s, name)).toBe('rotina')
    expect(forLine({}, s, name)).toBeUndefined()
  })

  it('knows what was done for me: what I asked, my routines and the group routines I asked to hear of', () => {
    const routines = [
      { id: 'mine', owner: 'julia' },
      { id: 'theirs', owner: 'renata' },
      { id: 'watched', scope: 'channel', watchers: ['julia'] },
      { id: 'group', scope: 'channel' }
    ] as Routine[]
    expect(doneForMe({ by: 'julia' }, 'julia', routines)).toBe(true)
    expect(doneForMe({ by: 'marcos' }, 'julia', routines)).toBe(false)
    expect(['mine', 'theirs', 'watched', 'group'].map((routineId) => doneForMe({ routineId }, 'julia', routines))).toEqual([true, false, true, false])
    expect(doneForMe({}, 'julia', routines)).toBe(false)
  })
})

describe('what waits on someone else', () => {
  it('lists what I asked for that I can’t allow myself, the newest first', () => {
    const list = [approval('a1'), approval('a2', { createdAt: NOW - 5 * MIN }), approval('mine'), approval('theirs', { requestedBy: 'marcos' }), approval('over', { state: 'approved' })].map((a) => ({ requestedBy: 'julia', ...a }))
    expect(waitingOn(list, 'julia', (a) => a.id === 'mine').map((a) => a.id)).toEqual(['a2', 'a1'])
  })

  it('keeps what someone else decided today on my requests', () => {
    const list = [
      approval('ok', { requestedBy: 'julia', state: 'approved', decidedBy: 'renata', decidedAt: NOW - HOUR }),
      approval('no', { requestedBy: 'julia', state: 'refused', decidedBy: 'marcos', decidedAt: NOW - 10 * MIN }),
      approval('self', { requestedBy: 'julia', state: 'approved', decidedBy: 'julia', decidedAt: NOW - HOUR }),
      approval('old', { requestedBy: 'julia', state: 'approved', decidedBy: 'renata', decidedAt: NOW - 2 * DAY }),
      approval('late', { requestedBy: 'julia', state: 'expired' }),
      approval('other', { requestedBy: 'fabio', state: 'approved', decidedBy: 'renata', decidedAt: NOW - HOUR })
    ]
    expect(decidedForMe(list, 'julia', NOW - 15 * HOUR).map((a) => a.id)).toEqual(['no', 'ok'])
  })

  it('knows who looks after a colleague: its person, or the owner of the Tucano for one from before', () => {
    expect(keeperOf({ agents, people }, 'ana')?.id).toBe('julia')
    expect(keeperOf({ agents, people }, 'old')?.id).toBe('renata')
  })

  it('reads paying from what the approval carries', () => {
    expect(isPaying(approval('a'))).toBe(true)
    expect(isPaying(approval('a', { tool: 'send_email' }))).toBe(false)
  })

  it('says why an approval is mine to decide', () => {
    const a = approval('a', { requestedBy: 'fabio' })
    expect(whyMine({ agents, people, you: 'renata' }, a, NOW)).toEqual({ why: 'keeper' })
    expect(whyMine({ agents, people, you: 'marcos' }, a, NOW)).toEqual({ why: 'admin' })
    // an older colleague has no person of its own: whoever owns the Tucano looks after it
    expect(whyMine({ agents, people, you: 'renata' }, { agentId: 'old' }, NOW)).toEqual({ why: 'keeper' })
    expect(whyMine({ agents, people, you: 'marcos' }, { agentId: 'old' }, NOW)).toEqual({ why: 'admin' })
    expect(whyMine({ agents, people, you: 'fabio' }, a, NOW)).toEqual({ why: 'asker' })
    expect(whyMine({ agents, people, you: 'julia' }, a, NOW)).toBeUndefined()
    const away = people.map((p) => (p.id === 'renata' ? { ...p, delegateTo: 'julia', delegateUntil: NOW + DAY } : p))
    expect(whyMine({ agents, people: away, you: 'julia' }, a, NOW)).toMatchObject({ why: 'cover', of: { id: 'renata' } })
    expect(whyMine({ agents, people: away, you: 'julia' }, a, NOW + 2 * DAY)).toBeUndefined() // the time is over
  })
})

describe('who asked today', () => {
  it('counts each message a colleague took up once, per person, the one who asked the most first', () => {
    const today = NOW - 2 * HOUR
    const messages = {
      c1: [said('y', 'julia', NOW - 30 * HOUR), reply('yd', 'beto', 'done', NOW - 29 * HOUR), said('p1', 'julia', today), reply('d1', 'beto', 'done', today + MIN), reply('d1b', 'ana', 'working', today + 2 * MIN, { replyTo: 'p1' })],
      c2: [said('p2', 'julia', today, 'Outra', 'c2'), reply('d2', 'ana', 'done', today + MIN, {}, 'c2'), said('p3', 'marcos', today + 5 * MIN, 'Mais uma', 'c2'), reply('d3', 'ana', 'failed', today + 6 * MIN, {}, 'c2')],
      c3: [said('alone', 'fabio', today, 'Oi, pessoal', 'c3')]
    }
    expect(askedToday(messages, NOW)).toEqual([
      { id: 'julia', count: 2 },
      { id: 'marcos', count: 1 }
    ])
  })
})

describe('who I answer for', () => {
  it('lists who left their questions and oks with me, while it lasts', () => {
    const list = [renata, { ...fabio, delegateTo: 'julia', delegateUntil: NOW + 6 * DAY }, { ...marcos, delegateTo: 'julia', delegateUntil: NOW - HOUR }, julia]
    expect(coveringFor(list, 'julia', NOW).map((p) => p.id)).toEqual(['fabio'])
    expect(coveringFor(list, 'renata', NOW)).toEqual([])
  })

  it('never someone who sees only a part of the team: they can’t answer for anyone', () => {
    const picked = { ...julia, access: { mode: 'picked' as const, sectors: [], agents: [], channels: [] } }
    expect(coveringFor([{ ...fabio, delegateTo: 'julia', delegateUntil: NOW + DAY }, picked], 'julia', NOW)).toEqual([])
  })
})

describe('who called me in a group', () => {
  const group = (id: string, extra: Partial<Conversation> = {}): Conversation => ({ id, kind: 'channel', name: id, members: [], ...extra })
  it('finds the newest call among what I haven’t read, with what they wrote', () => {
    const messages = {
      feira: [said('old', 'marcos', NOW - 5 * HOUR, '@renata viu isso?', 'feira'), said('m1', 'marcos', NOW - HOUR, '@Renata, fechamos o estande de 9 m²?', 'feira'), said('m2', 'julia', NOW - 30 * MIN, 'Eu voto no de 12', 'feira')],
      lido: [said('m3', 'julia', NOW - HOUR, '@renata olha', 'lido')],
      par: [said('m4', 'julia', NOW - HOUR, '@renata oi', 'par')]
    }
    const conversations = [group('feira', { unread: 2 }), group('lido'), group('par', { unread: 1, pair: true }), group('guardado', { unread: 1, archived: true })]
    expect(callsOf({ conversations, messages, people, you: 'renata' })).toEqual([{ conversationId: 'feira', by: 'marcos', messageId: 'm1', text: '@Renata, fechamos o estande de 9 m²?', at: NOW - HOUR }])
    expect(callsOf({ conversations, messages, people, you: 'fabio' })).toEqual([])
  })
})

describe('what a team adds to what needs me', () => {
  const inbox = (extra: Partial<Inbox> = {}): Inbox => ({ approvals: [], questions: [], ...extra })
  const question = (id: string, extra: Partial<Inbox['questions'][number]> = {}): Inbox['questions'][number] => ({ id, agentId: 'ana', text: 'Qual desconto?', askedTo: 'marcos', requestedBy: 'julia', state: 'open', deadlineAt: NOW + 4 * HOUR, createdAt: NOW - 10 * MIN, ...extra })
  const base = { approvals: [], memories: [], you: 'marcos', now: NOW }

  it('keeps a question asked where I don’t read, with whose request it is', () => {
    const q = question('q9')
    const needs = needsOf({ ...base, messages: {}, team: true, inbox: inbox({ questions: [q] }) })
    expect(needs).toEqual([{ key: 'q:q9', kind: 'question', agentId: 'ana', at: NOW - 10 * MIN, messageId: 'q9', text: 'Qual desconto?', question: q }])
  })

  it('shows a question once when its message is here too, carrying what the inbox knows', () => {
    const q = question('q1', { conversationId: 'c1' })
    const messages = { c1: [reply('q1', 'ana', 'waiting_input', NOW - 10 * MIN, { question: 'Qual desconto?' })] }
    const needs = needsOf({ ...base, messages, team: true, inbox: inbox({ questions: [q] }) })
    expect(needs.map((n) => [n.key, n.question?.requestedBy])).toEqual([['q:q1', 'julia']])
  })

  it('adds who called me in a group and the files waiting for my yes, by when', () => {
    const file = { doc: { id: 'd1', name: 'Tabela 2027.xlsx', summary: 'Os preços', updatedAt: NOW - HOUR, updatedBy: 'agent:ana', folderId: 'f1' }, folderPath: ['Comercial'] } as InboxDoc
    const call = { conversationId: 'feira', by: 'julia', messageId: 'm1', text: '@marcos e o estande?', at: NOW - 5 * MIN }
    const needs = needsOf({ ...base, messages: {}, team: true, inbox: inbox(), calls: [call], files: [file] })
    expect(needs.map((n) => [n.kind, n.key, n.at])).toEqual([
      ['call', 'g:m1', NOW - 5 * MIN],
      ['file', 'f:d1', NOW - HOUR]
    ])
    expect(needs[0]).toMatchObject({ conversationId: 'feira', messageId: 'm1', call })
    expect(needs[1]).toMatchObject({ file, text: 'Os preços' })
  })

  it('alone, none of it', () => {
    const call = { conversationId: 'feira', by: 'julia', messageId: 'm1', text: '@marcos', at: NOW }
    expect(needsOf({ ...base, messages: {}, team: false, inbox: inbox({ questions: [question('q9')] }), calls: [call], files: [] })).toEqual([])
  })
})

describe('the words', () => {
  it('says since when something is with someone', () => {
    expect(sinceWords(NOW - 20 * MIN, NOW)).toBe('há 20 min')
    expect(sinceWords(NOW - 2 * HOUR, NOW)).toMatch(/^desde 13[:h]00$/)
    expect(sinceWords(NOW - 26 * HOUR, NOW)).toMatch(/^desde ontem, /)
  })

  it('says when something was said, and until when something lasts', () => {
    expect(whenWords(NOW - 2 * HOUR, NOW)).toMatch(/^hoje às 13[:h]00$/)
    expect(whenWords(NOW - 26 * HOUR, NOW)).toMatch(/^ontem às /)
    expect(whenWords(NOW + 20 * HOUR, NOW)).toMatch(/^amanhã às /)
    expect(whenWords(NOW - 5 * DAY, NOW)).toMatch(/^em 23\/11 às /)
    expect(untilWords(new Date(2026, 11, 4, 18, 0).getTime(), NOW)).toBe('sexta, 4/12')
    expect(untilWords(NOW + DAY, NOW)).toBe('amanhã')
  })
})

describe('who reads a group', () => {
  it('is its people when closed, and everyone who may see it when open', () => {
    const everyone = [
      { id: 'ana', role: 'owner' as const },
      { id: 'bia', role: 'member' as const },
      { id: 'dani', role: 'member' as const, access: { mode: 'picked' as const, sectors: [], agents: [], channels: ['fin'] } }
    ]
    expect(groupPeople({ id: 'vendas' }, everyone)).toEqual(['ana', 'bia'])
    expect(groupPeople({ id: 'fin' }, everyone)).toEqual(['ana', 'bia', 'dani'])
    expect(groupPeople({ id: 'g', people: [{ id: 'bia', since: 1 }] }, everyone)).toEqual(['bia'])
    expect(groupPeople({ id: 'vendas' }, everyone, 1)).toEqual(['ana'])
  })
})
