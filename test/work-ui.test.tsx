// A longer piece of work on screen: when it gets its card, what the card and the panel say, and the result that closes it.
import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import { newestOf, marksOf, pictureVersions } from '../src/shared/picture-versions'
import { resultFigure } from '../src/shared/result'
import type { Agent, Approval, Artifact, Conversation, Delegation, Message, ResultCard as Card, Run } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

let fake: State
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))
vi.mock('../src/renderer/src/components/AgentCard', async (original) => ({ ...(await original<object>()), AgentCardButton: ({ children }: { children?: ReactNode }) => createElement('span', null, children) }))
vi.mock('../src/renderer/src/skin', () => ({ useSkin: () => 'mata', useDark: () => false }))
vi.mock('../src/renderer/src/visible-clock', () => ({ useVisibleClock: () => now }))
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), useLiveText: (m: Message) => m.text, useLiveThoughtState: () => ({ text: '', done: true }) }
})
// The panel reads its width from localStorage, which only some versions of Node have by themselves.
const kept = new Map<string, string>()
Object.assign(globalThis, { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) } })
const { getState } = await import('../src/renderer/src/store')
const { MessageRow } = await import('../src/renderer/src/components/Conversation')
const { WorkPanel } = await import('../src/renderer/src/components/WorkPanel')
const { pieces } = await import('../src/renderer/src/highlight')

const MIN = 60_000
const start = new Date(2026, 11, 26, 10, 0).getTime()
let now = start + 5 * MIN
const at = (m: number): number => start + m * MIN
const agent = (id: string): Agent => ({ id, name: id[0]!.toUpperCase() + id.slice(1), handle: id, role: '', color: 'sky', instructions: '', modelId: 'opus', effort: 'low', limit: 0, used: 0, grants: {}, memory: 'read', computer: false, archived: false })
const asked: Message = { id: 'p', conversationId: 'dm', author: { kind: 'person', id: 'ana' }, text: 'atualiza a base', title: 'Atualizar a base', at: at(0) }
const reply = (id: string, by: string, from: number, to: number | undefined, run: Partial<Run> = {}, m: Partial<Message> = {}): Message => ({ id, conversationId: 'dm', author: { kind: 'agent', id: by }, text: '', at: at(from), ...m, run: { status: to === undefined ? 'working' : 'done', steps: [{ id: `${id}s`, label: 'Rodou', tool: 'bash', what: 'Rodar no Airflow', input: 'airflow run', status: to === undefined ? 'running' : 'done', at: at(from) }], job: 'p', replyTo: 'p', ...(to === undefined ? {} : { endedAt: at(to) }), ...run } })
const request = (id: string, to: string, by: string, d: Partial<Delegation> = {}): Delegation => ({ id, from: 'theo', to, conversationId: `dm-${to}`, rootId: `r-${id}`, originConversationId: 'dm', originMessageId: by, requestedBy: 'ana', text: 'ajuste o código', state: 'open', createdAt: at(1), ...d })
const put = (messages: Message[], more: Partial<State> = {}): void => {
  const by: Record<string, Message[]> = {}
  for (const m of [asked, ...messages]) (by[m.conversationId] ??= []).push(m)
  fake = { ...getState(), ready: true, you: 'ana', agents: ['theo', 'lia'].map(agent), messages: by, conversations: ['dm', 'dm-lia'].map((id) => ({ id, kind: 'dm', name: 'theo', members: [id === 'dm' ? 'theo' : 'lia'] }) as Conversation), delegations: [], approvals: [], artifacts: [], ...more }
}
const html = (node: ReactNode): string => renderToStaticMarkup(node).replace(/<svg[\s\S]*?<\/svg>/g, '')
const row = (m: Message): string => html(createElement(MessageRow, { message: m, grouped: false }))
const words = (h: string): string => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

beforeEach(() => {
  setLang('pt')
  now = at(5)
})

describe('the card of a piece of work', () => {
  it('a short reply of one agent keeps its own line; past two minutes it is followed on a card, once', () => {
    const m = reply('m1', 'theo', 0, undefined)
    put([m])
    now = at(1)
    expect(row(m)).not.toContain('work-card')
    now = at(3)
    const drawn = row(m)
    expect(drawn.match(/<section class="work-card/g)).toHaveLength(1)
    expect(words(drawn)).toContain('Atualizar a base')
    expect(drawn).not.toContain('steps__live') // the card stands for the reply's live line
  })

  it('says who is on it, and takes the place of the requests it handed on', () => {
    const ref = { id: 'd1', to: 'lia', conversationId: 'dm-lia', rootId: 'r-d1' }
    const m = reply('m1', 'theo', 0, 1, { delegations: [ref] }, { text: 'A Lia ajusta.' })
    put([m, reply('m2', 'lia', 1, undefined, { handed: 'd1', replyTo: undefined }, { conversationId: 'dm-lia' })], { delegations: [request('d1', 'lia', 'm1')] })
    const drawn = row(m)
    expect(words(drawn)).toMatch(/A Lia ajusta\..*Lia: ajuste o código/)
    expect(drawn).not.toContain('delegation-chip')
    // The colleague's own reply, where it works, stays as it was.
    expect(row(fake.messages['dm-lia']![0]!)).not.toContain('work-card')
  })

  it('an approval a colleague stopped on is decided under the card', () => {
    const ref = { id: 'd1', to: 'lia', conversationId: 'dm-lia', rootId: 'r-d1' }
    const m = reply('m1', 'theo', 0, 1, { delegations: [ref] })
    const approval = { id: 'a1', agentId: 'lia', conversationId: 'dm-lia', messageId: 'm2', connectorId: 'c', connectorName: 'Banco', tool: 'trocar', args: {}, why: 'trocar a base', state: 'pending', createdAt: at(3), expiresAt: at(999) } as unknown as Approval
    put([m, reply('m2', 'lia', 1, 3, { handed: 'd1', replyTo: undefined, status: 'waiting_approval', approvalId: 'a1' }, { conversationId: 'dm-lia' })], { delegations: [request('d1', 'lia', 'm1', { approval: 'a1' })], approvals: [approval] })
    const drawn = row(m)
    expect(drawn).toContain('is-you')
    expect(drawn.indexOf('approval')).toBeGreaterThan(drawn.indexOf('work-card'))
  })
})

describe('several things asked at once', () => {
  const ref = (id: string, subject: string, piece: string) => ({ id, to: 'lia', conversationId: 'dm', rootId: `r-${id}`, threadId: 'p', subject, piece })
  const lead = reply('m1', 'theo', 0, 1, { delegations: [ref('d1', 'Café amargo', 'Pesquisa'), ref('d2', 'Gelo na airfryer', 'Pesquisa')] })
  const did = (id: string, d: string, from: number, to: number | undefined, text = ''): Message => reply(id, 'lia', from, to, { handed: d, replyTo: undefined }, { text })

  it('the card has a line for each, with its parts, and says how many are done', () => {
    put([lead, did('m2', 'd1', 1, 2, 'Achei três fatos.'), did('m3', 'd2', 1, undefined), reply('m4', 'theo', 2, 3)], { delegations: [request('d2', 'lia', 'm1', { originConversationId: 'dm' })] })
    const drawn = row(fake.messages['dm']!.at(-1)!)
    expect(drawn.match(/class="subject is-/g)).toHaveLength(2)
    expect(words(drawn)).toMatch(/Pronto: 1 de 2.*Café amargo.*Pesquisa.*Gelo na airfryer.*Pesquisa/)
    expect(drawn).toMatch(/subject is-done[\s\S]*subject is-now/)
    expect(drawn).not.toContain('work-bar')
  })

  it('one of them opens on what was made for it, with the others a step away', () => {
    put([lead, did('m2', 'd1', 1, 2, 'Achei três fatos.'), did('m3', 'd2', 1, 2, 'Não achei teste nenhum.'), reply('m4', 'theo', 2, 3)])
    const panel = html(createElement(WorkPanel, { job: 'p', at: { view: 'subject', key: 'Gelo na airfryer' } }))
    expect(words(panel)).toMatch(/Gelo na airfryer.*Pesquisa.*2 de 2.*Não achei teste nenhum/)
    expect(panel).not.toContain('Achei três fatos')
    // The panel itself lists them, over each agent's time and not every reply of the way.
    const all = html(createElement(WorkPanel, { job: 'p' }))
    expect(all.match(/class="subject is-done/g)).toHaveLength(2)
    expect(all).not.toContain('class="stage ')
  })
})

describe('once it is over', () => {
  const card: Card = { title: 'A base nova está no ar', state: 'done', rows: [{ label: 'Entraram', value: '214 documentos' }, { label: 'Antiga', value: 'fica 7 dias' }], proof: { step: { messageId: 'm1', id: 'x', what: 'testar' }, before: '18 de 20 certas', now: '19 de 20 certas' }, needs: 'avisar o time' }
  it('its result has who did it, the number drawn once, and the way back into how it was done', () => {
    const m = reply('m1', 'theo', 0, 4, { result: card })
    put([m])
    const drawn = row(m)
    expect(drawn).toContain('rcard__scene')
    expect(drawn.match(/figure__dots[\s\S]*?<\/span>/)![0].match(/<i /g)).toHaveLength(20)
    expect(words(drawn).match(/19 de 20/g)).toHaveLength(1)
    expect(words(drawn)).toMatch(/Falta você|Falta/)
    expect(drawn.match(/how-done/g)!.length).toBeGreaterThan(0)
    expect(drawn).not.toContain('activity__toggle')
  })
  it('a quick one keeps the plain card, with no scene', () => {
    const m = reply('m1', 'theo', 0, 1, { result: card })
    put([m])
    expect(row(m)).not.toContain('rcard__scene')
    expect(row(m)).not.toContain('how-done')
  })
  it('with no result card, how it was done takes the place of the activity', () => {
    const m = reply('m1', 'theo', 0, 4, {}, { text: 'Pronto.' })
    put([m])
    expect(row(m)).toContain('how-done')
    expect(row(m)).not.toContain('activity__toggle')
  })
})

describe('the panel', () => {
  it('tells the stages, what came of them and what is running', () => {
    const m = reply('m1', 'theo', 0, undefined, { steps: [{ id: 'a', label: 'Rodou', tool: 'bash', input: 'cat > dags/separar.py', status: 'done', at: at(0), ms: 1, stage: 'Rodar no Airflow' }, { id: 'b', label: 'Rodou', tool: 'bash', what: 'Fazer 20 perguntas', input: 'x', status: 'running', at: at(2), stage: 'Testar' }], changes: [{ id: 'c', name: 'dags', whole: true, files: [{ path: 'dags/separar.py', adds: 2, dels: 1, state: 'changed' }] }] })
    put([m])
    const said = words(html(createElement(WorkPanel, { job: 'p' })))
    expect(said).toMatch(/5 min até agora/)
    expect(said).toMatch(/Rodar no Airflow.*separar\.py \+2 −1/)
    expect(said).toMatch(/Testar.*Fazer 20 perguntas/)
  })
  it('a work that is gone says so', () => {
    put([])
    expect(words(html(createElement(WorkPanel, { job: 'x' })))).toContain('não está mais aqui')
  })
})

describe('the number a result comes down to', () => {
  const r = (o: Partial<Card>): Card => ({ title: 'x', state: 'done', rows: [], ...o })
  const step = { messageId: 'm', id: 's', what: 't' }
  it('so many out of so many, from the proof or from a line', () => {
    expect(resultFigure(r({ proof: { step, now: 'lembrou em 3 de 3', before: 'lembrou em 0 de 3 testes' } }))).toMatchObject({ kind: 'share', ok: 3, of: 3, figure: '3 de 3', words: 'lembrou em', before: '0' })
    expect(resultFigure(r({ rows: [{ label: 'Tests', value: '18/18 passed' }] }))).toMatchObject({ ok: 18, of: 18, words: 'Tests: passed', row: 0 })
  })
  it('an amount before and now, in either way of writing it', () => {
    expect(resultFigure(r({ proof: { step, before: 'R$ 1.042,50', now: 'R$ 980' } }))).toMatchObject({ kind: 'change', before: 1042.5, now: 980 })
    expect(resultFigure(r({ proof: { step, before: '1,200 ms', now: '340 ms' } }))).toMatchObject({ before: 1200, now: 340 })
  })
  it('nothing from a date, a version, words, two different units, or work that stopped halfway', () => {
    for (const value of ['quinta, 3/12, às 14h', '26/12/2026', 'versão 2 de teste', 'só neste computador', '9 de 5']) expect(resultFigure(r({ rows: [{ label: 'Quando', value }] }))).toBeUndefined()
    expect(resultFigure(r({ proof: { step, before: 'R$ 10', now: '10 min' } }))).toBeUndefined()
    expect(resultFigure(r({ state: 'stopped', proof: { step, now: '3 de 3' } }))).toBeUndefined()
  })
})

describe('the versions of a picture', () => {
  const pic = (id: string, m: number, o: Partial<Artifact> = {}): Artifact => ({ id, agentId: 'lia', conversationId: 'c', messageId: 'm', kind: 'image', name: `${id}.png`, title: id, source: `/w/${id}.png`, size: 1, createdAt: at(m), ...o })
  it('the same file shown again, or what answers the person’s marks on it', () => {
    const all = [pic('a', 1, { source: '/w/kit.png' }), pic('other', 1), pic('b', 2, { source: '/w/kit.png' }), pic('mark', 3, { agentId: '', source: marksOf('b') }), pic('c', 4, { source: '/w/kit-v3.png' }), pic('new', 5)]
    expect(pictureVersions('a', all)).toEqual(['a', 'b', 'c'])
    expect(pictureVersions('c', all)).toEqual(['a', 'b', 'c'])
    // A picture from someone's computer says only which computer: two of them are two pictures, unless they have one name.
    const mac = [pic('m1', 1, { title: 'Antes', source: 'MacBook da Ana' }), pic('m2', 2, { title: 'Depois', source: 'MacBook da Ana' }), pic('m3', 3, { title: 'depois', source: 'MacBook da Ana' })]
    expect(newestOf(['m1', 'm2', 'm3'], mac)).toEqual(['m1', 'm3'])
    expect(pictureVersions('new', all)).toEqual(['new'])
    expect(newestOf(['a', 'other', 'b'], all)).toEqual(['other', 'b'])
  })
  it('never of another agent’s, nor from another conversation', () => {
    const all = [pic('a', 1, { source: '/w/kit.png' }), pic('b', 2, { source: '/w/kit.png', agentId: 'theo' }), pic('d', 3, { source: '/w/kit.png', conversationId: 'z' })]
    expect(pictureVersions('a', all)).toEqual(['a'])
  })
})

describe('the colors of a line of code', () => {
  const marks = (t: string): (string | undefined)[][] => pieces(t).filter((p) => p.mark).map((p) => [p.text, p.mark])
  it('strings, comments, numbers, words and calls, and nothing is lost', () => {
    const line = "  const n = await read('a // b', 12) // why"
    expect(pieces(line).map((p) => p.text).join('')).toBe(line)
    expect(marks(line)).toEqual([['const', 'word'], ['await', 'word'], ['read', 'call'], ["'a // b'", 'string'], ['12', 'number'], ['// why', 'comment']])
    expect(marks('color: #ff962e;')).toEqual([])
    expect(marks('# a note')).toEqual([['# a note', 'comment']])
  })
})
