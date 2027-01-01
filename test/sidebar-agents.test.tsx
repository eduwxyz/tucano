// One list of agents in the sidebar ("Agentes"): the DMs and the agents were two lists, now each agent
// is one row that opens its DM. The role sits after the name (grey, cut with an ellipsis, in full on
// hover; with a team, whose agent it is) and shows on hover; on the right only what changed: unread,
// working, waiting on me. With sectors (src/shared/org.ts) the list is grouped, each group foldable.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Conversation, Inbox, Message, Person, RunStatus } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
Object.assign(window, { tucano: {} })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))
// The Loja over the test catalog: the one the app ships is empty while its items are chosen (test/fixtures/store.ts).
vi.mock('../src/shared/store', async (original) => ({ ...(await original<typeof import('../src/shared/store')>()), ...(await import('./fixtures/store')).fixtureStore() }))

let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), navigate: vi.fn(), openDm: vi.fn(async () => {}), updateSettings: vi.fn(), makeAgent: vi.fn() }
})
const store = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { Sidebar } = await import('../src/renderer/src/components/Sidebar')

const ana: Person = { id: 'ana', name: 'Ana', role: 'owner', about: '' }
const bia: Person = { id: 'bia', name: 'Bia', role: 'member', about: '' }
const agent = (p: Partial<Agent>): Agent => ({ id: 'a1', name: 'Lia', handle: 'lia', role: 'Pesquisadora', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, ...p })
const dm = (p: Partial<Conversation>): Conversation => ({ id: 'd1', kind: 'dm', name: 'a1', members: ['a1'], ...p })
const msg = (id: string, conversationId: string, agentId: string, status: RunStatus): Message => ({ id, conversationId, author: { kind: 'agent', id: agentId }, text: '', at: 0, run: { status, steps: [] } })
// A reply with a next-steps card, but no ask or approval: it does not need the person's eye.
const steps = (id: string, conversationId: string, agentId: string): Message => ({ ...msg(id, conversationId, agentId, 'done'), run: { status: 'done', steps: [], stepsOpen: true } })

let root: Root
const render = async (s: Partial<State>): Promise<void> => {
  const base = store.getState()
  fake = { ...base, ready: true, people: [ana], you: 'ana', ...s, settings: { ...base.settings, sidebarParts: undefined, ...s.settings } } as State
  await act(async () => root.render(<Sidebar />))
}
const section = (label: string): Element => [...document.querySelectorAll('.section')].find((x) => x.querySelector('.section__head')?.textContent?.includes(label))!
const agentRows = (): Element[] => [...section('Agentes').querySelectorAll('.agent-row > .nav-item')]
const row = (name: string): Element => agentRows().find((r) => r.querySelector('.nav-item__label')?.textContent === name)!
const channelRow = (name: string): Element => [...section('Canais').querySelectorAll('.channel-row > .nav-item')].find((r) => r.querySelector('.nav-item__label')?.textContent === name)!
// The fold CSS keeps a row when it is active or marked as waiting on the person (a question or an approval).
const shown = (nav: Element): boolean => ['is-active', 'is-attention'].some((c) => nav.classList.contains(c))
const click = (el: Element): Promise<void> => act(async () => void el.dispatchEvent(new window.Event('click', { bubbles: true })))

beforeEach(() => (root = createRoot(document.getElementById('root')!)))
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

describe("an agent's row in the sidebar", () => {
  it('is one list: no "Mensagens diretas", one row per agent whether or not it has a DM', async () => {
    await render({ agents: [agent({}), agent({ id: 'a2', name: 'Theo', handle: 'theo' })], conversations: [dm({}), { id: 'c1', kind: 'channel', name: 'geral', members: ['a1'] }] })
    expect(document.body.textContent).not.toContain('ensagens diretas')
    expect(agentRows().map((r) => r.querySelector('.nav-item__label')!.textContent)).toEqual(['Lia', 'Theo'])
    expect(section('Canais').querySelector('.nav-item__role')).toBeNull()
  })

  it("shows the agent's role after its name, with its full text on hover", async () => {
    await render({ agents: [agent({})], conversations: [dm({})] })
    const role = row('Lia').querySelector('.nav-item__label + .nav-item__meta.nav-item__role')!
    expect(role.textContent).toBe('Pesquisadora')
    expect(role.getAttribute('title')).toBe('Pesquisadora')
  })

  it('says it ended until the conversation is opened, and counts nothing while it is still writing', async () => {
    // Drawn from nothing each time: a row is memoized, and the store here doesn't wake it.
    const at = async (status: RunStatus, unread: number): Promise<void> => {
      await act(async () => root.render(null))
      await render({ agents: [agent({})], conversations: [dm({ unread })], messages: { d1: [msg('m1', 'd1', 'a1', status)] } })
    }
    await at('working', 1)
    expect(row('Lia').querySelector('.nav-item__news, .badge')).toBeNull()
    expect(row('Lia').querySelector('.nav-item__role')!.textContent).toBe('Pesquisadora')
    await at('done', 1)
    expect(row('Lia').querySelector('.nav-item__ended')!.textContent).toBe('terminou')
    expect(row('Lia').querySelector('.nav-item__news')).not.toBeNull()
    await at('done', 3)
    expect(row('Lia').querySelector('.badge')!.textContent).toBe('3')
    await at('failed', 1)
    expect(row('Lia').querySelector('.nav-item__ended')).toBeNull()
    expect(row('Lia').querySelector('.badge')!.textContent).toBe('1')
    await at('done', 0)
    expect(row('Lia').querySelector('.nav-item__ended')).toBeNull()
  })

  it('opens its DM, or makes one the first time; the gear opens its page', async () => {
    await render({ agents: [agent({}), agent({ id: 'a2', name: 'Theo', handle: 'theo' })], conversations: [dm({})] })
    await click(row('Lia'))
    expect(store.navigate).toHaveBeenCalledWith({ kind: 'conversation', id: 'd1' })
    await click(row('Theo'))
    expect(store.openDm).toHaveBeenCalledWith('a2')
    await click(row('Lia').parentElement!.querySelector('.agent-row__gear')!)
    expect(store.navigate).toHaveBeenCalledWith({ kind: 'agent', id: 'a1' })
  })

  it('is lit on its DM and on its page', async () => {
    await render({ agents: [agent({})], conversations: [dm({})], view: { kind: 'conversation', id: 'd1' } })
    expect(row('Lia').className).toContain('is-active')
    await render({ agents: [agent({})], conversations: [dm({})], view: { kind: 'agent', id: 'a1' } })
    expect(row('Lia').className).toContain('is-active')
  })

  it('keeps the unread count after the role, with the name in bold', async () => {
    await render({ agents: [agent({})], conversations: [dm({ unread: 3 })] })
    const parts = [...row('Lia').children].map((x) => x.className)
    expect(parts.indexOf('nav-item__meta nav-item__role')).toBeLessThan(parts.findIndex((c) => c.includes('badge')))
    expect(row('Lia').querySelector('.badge')!.textContent).toBe('3')
    expect(row('Lia').className).toContain('is-unread')
  })

  it('says how many things wait on me in its DM, with a shield', async () => {
    const messages = { d1: [msg('m1', 'd1', 'a1', 'waiting_approval'), msg('m2', 'd1', 'a1', 'waiting_input'), msg('m3', 'd1', 'a1', 'done')] }
    await render({ agents: [agent({})], conversations: [dm({})], messages })
    const pill = row('Lia').querySelector('.waiting-pill')!
    expect(pill.textContent).toBe('2')
    expect(pill.getAttribute('title')).toContain('Lia')
  })

  it('shows three dots while the agent works in its DM', async () => {
    await render({ agents: [agent({})], conversations: [dm({})], messages: { d1: [msg('m1', 'd1', 'a1', 'working')] } })
    expect(row('Lia').querySelectorAll('.working-dots i')).toHaveLength(3)
  })

  it('shows the same while the agent works in a channel, not only in its DM', async () => {
    const ch = { id: 'c1', kind: 'channel', name: 'geral', members: ['a1'] } as Conversation
    await render({ agents: [agent({})], conversations: [dm({}), ch], messages: { c1: [msg('m1', 'c1', 'a1', 'working')] } })
    expect(row('Lia').querySelectorAll('.working-dots i')).toHaveLength(3)
    expect(row('Lia').querySelector('.avatar')!.className).toContain('is-busy')
    await act(async () => root.render(null))
    await render({ agents: [agent({})], conversations: [dm({}), ch], messages: { c1: [msg('m1', 'c1', 'a1', 'done')] } })
    expect(row('Lia').querySelector('.working-dots')).toBeNull()
    expect(row('Lia').querySelector('.avatar')!.className).not.toContain('is-busy')
  })

  it('an agent with no role shows just its name', async () => {
    await render({ agents: [agent({ role: '' })], conversations: [dm({})] })
    expect(row('Lia').querySelector('.nav-item__role')!.textContent).toBe('')
    expect(row('Lia').querySelector('.nav-item__label')!.textContent).toBe('Lia')
  })

  it("with a team, someone else's agent says whose it is on hover; mine doesn't", async () => {
    const team = { people: [ana, bia], you: 'bia' }
    await render({ ...team, agents: [agent({ owner: 'ana' })], conversations: [dm({ owner: 'bia' })] })
    expect(row('Lia').querySelector('.nav-item__role')!.getAttribute('title')).toBe('Pesquisadora · de Ana')
    await render({ ...team, agents: [agent({ owner: 'bia' })], conversations: [dm({ owner: 'bia' })] })
    expect(row('Lia').querySelector('.nav-item__role')!.getAttribute('title')).toBe('Pesquisadora')
  })

  it('puts the laptop last, so the working dots and the unread count come before it and it stays put', async () => {
    const mac = agent({ computer: true, computerKind: 'mac' })
    await render({ agents: [mac], conversations: [dm({ unread: 2 })], messages: { d1: [msg('m1', 'd1', 'a1', 'working')] } })
    const parts = [...row('Lia').children].map((x) => x.className)
    expect(parts.at(-1)).toBe('nav-item__mac')
    expect(parts.findIndex((c) => c.includes('working-dots'))).toBeLessThan(parts.indexOf('nav-item__mac'))
    expect(parts.findIndex((c) => c.includes('badge'))).toBeLessThan(parts.indexOf('nav-item__mac'))
  })

  it('has the org chart as an icon on the heading, from the first agent', async () => {
    await render({ agents: [agent({})], conversations: [] })
    expect([...document.querySelectorAll('.nav-item__label')].map((x) => x.textContent)).not.toContain('Time')
    const org = section('Agentes').querySelector('.section__head [aria-label="Organograma"]')!
    await click(org)
    expect(store.navigate).toHaveBeenCalledWith({ kind: 'org' })
    // No agent yet, no org chart.
    await render({ agents: [], conversations: [] })
    expect(section('Agentes').querySelector('.agents-org')).toBeNull()
  })

  it('heads the list with the Tuca: his role on hover, his "•••", and the "+" opens the templates', async () => {
    await render({ agents: [agent({})], conversations: [] })
    const tuca = section('Agentes').querySelector('.tuca-row')!
    expect(tuca.querySelector('.nav-item__label')!.textContent).toBe('Tuca')
    expect(tuca.querySelector('.nav-item__role')!.textContent).toBe('chama quem faz')
    expect(tuca.querySelector('[data-coach="tuca"]')).not.toBeNull()
    expect(tuca.querySelector('.top-row__more')).not.toBeNull()
    expect(document.body.textContent).not.toContain('te ajuda')
    // The Tuca comes before the agents.
    const labels = [...section('Agentes').querySelectorAll('.nav-item__label')].map((x) => x.textContent)
    expect(labels.slice(0, 2)).toEqual(['Tuca', 'Lia'])
    const plus = section('Agentes').querySelector('.section__head [aria-label="Novo agente"]')!
    expect(plus.getAttribute('title')).toBe('Novo agente')
    await click(plus)
    expect(store.makeAgent).toHaveBeenCalled()
  })

  it('has no back and forward arrows at the top: the keyboard keeps them', async () => {
    await render({ agents: [agent({})], conversations: [] })
    expect(document.querySelector('.workspace > .icon-btn')).toBeNull()
  })
})

describe('the archived agents', () => {
  // Lia is active; Duda (with a DM) and Rui (without) are archived.
  const agents = [agent({}), agent({ id: 'a2', name: 'Duda', handle: 'duda', archived: true }), agent({ id: 'a3', name: 'Rui', handle: 'rui', archived: true })]
  const conversations = [dm({}), dm({ id: 'd2', name: 'a2', members: ['a2'] })]
  const group = (): Element => [...document.querySelectorAll('.agent-sector')].find((g) => g.querySelector('.agent-sector__head')?.textContent?.includes('Arquivados'))!

  it('are a group at the end, its head first and its agents below it, never among the active ones', async () => {
    await render({ agents, conversations })
    const all = [...section('Agentes').querySelectorAll('.agent-sector__head, .agent-row')]
    expect(all.map((x) => x.querySelector('.fold-toggle, .nav-item__label')!.textContent)).toEqual(['Lia', 'Arquivados', 'Duda', 'Rui'])
    expect([...group().querySelectorAll('.agent-row')].map((r) => r.className)).toEqual(['agent-row is-archived', 'agent-row is-archived'])
  })

  it('start folded, with how many; opening is remembered like a sector', async () => {
    await render({ agents, conversations })
    expect(group().className).toContain('is-folded')
    expect(group().querySelector('.agent-sector__count')!.textContent).toBe('2')
    await click(group().querySelector('.fold-toggle')!)
    expect(store.updateSettings).toHaveBeenCalledWith({ folded: ['+sector:archived'] })
    await render({ agents, conversations, settings: { folded: ['+sector:archived'] } as State['settings'] })
    expect(group().className).not.toContain('is-folded')
    expect(group().querySelector('.agent-sector__count')).toBeNull()
    await click(group().querySelector('.fold-toggle')!)
    expect(store.updateSettings).toHaveBeenLastCalledWith({ folded: [] })
  })

  it('open the DM, or the page when there is none, and still lead to reactivating', async () => {
    await render({ agents, conversations, settings: { folded: ['+sector:archived'] } as State['settings'] })
    await click(row('Duda'))
    expect(store.navigate).toHaveBeenCalledWith({ kind: 'conversation', id: 'd2' })
    await click(row('Rui'))
    expect(store.navigate).toHaveBeenCalledWith({ kind: 'agent', id: 'a3' })
    expect(store.openDm).not.toHaveBeenCalled()
    expect(group().querySelector('.agent-sector__more')!.textContent).toBe('Reativar…')
  })

  it('no archived agent, no group', async () => {
    await render({ agents: [agent({})], conversations: [dm({})] })
    expect(section('Agentes').textContent).not.toContain('Arquivados')
  })
})

describe('the agents grouped by sector', () => {
  // Lia heads a sector (Theo answers to her); Duda answers to no one: in no sector.
  const team = [agent({ sectorName: 'Pesquisa' }), agent({ id: 'a2', name: 'Theo', handle: 'theo', reportsTo: 'a1' }), agent({ id: 'a3', name: 'Duda', handle: 'duda' })]
  const heads = (): string[] => [...document.querySelectorAll('.agent-sector__head .fold-toggle')].map((x) => x.textContent ?? '')

  it('groups them, each head first, those in no sector last', async () => {
    await render({ agents: team, conversations: [] })
    expect(heads()).toEqual(['Pesquisa', 'Sem setor'])
    const groups = [...document.querySelectorAll('.agent-sector')].map((g) => [...g.querySelectorAll('.nav-item__label')].map((x) => x.textContent))
    expect(groups).toEqual([['Lia', 'Theo'], ['Duda']])
  })

  it('folded, a sector still says how many agents, how many unread and what waits on me', async () => {
    const conversations = [dm({ unread: 2 }), dm({ id: 'd2', name: 'a2', members: ['a2'], unread: 1 })]
    await render({ agents: team, conversations, messages: { d2: [msg('m1', 'd2', 'a2', 'waiting_approval')] }, settings: { folded: ['sector:a1'] } as State['settings'] })
    const head = document.querySelector('.agent-sector.is-folded .agent-sector__head')!
    expect(head.querySelector('.agent-sector__count')!.textContent).toBe('2')
    expect(head.querySelector('.badge')!.textContent).toBe('3')
    expect(head.querySelector('.waiting-pill')!.textContent).toBe('1')
  })

  it('without sectors, a flat list', async () => {
    await render({ agents: [agent({}), agent({ id: 'a2', name: 'Theo', handle: 'theo' })], conversations: [] })
    expect(document.querySelector('.agent-sector')).toBeNull()
    expect(agentRows()).toHaveLength(2)
  })
})

// The person's own order (reorder.ts, list-order.ts): the agents within each sector, the sectors, and
// the items at the top, where one taken out of the sidebar stays out.
describe('the sidebar in the order the person left it', () => {
  const team = [agent({ sectorName: 'Pesquisa' }), agent({ id: 'a2', name: 'Theo', handle: 'theo', reportsTo: 'a1' }), agent({ id: 'a3', name: 'Duda', handle: 'duda' })]
  const keyOn = (el: Element, key: string): Promise<void> =>
    act(async () => {
      const ev = new window.Event('keydown', { bubbles: true, cancelable: true })
      Object.defineProperties(ev, { key: { value: key }, altKey: { value: true } })
      el.dispatchEvent(ev)
    })

  it('keeps each sector in its order, and the sectors in theirs', async () => {
    await render({ agents: team, conversations: [], settings: { agentOrder: ['a2', 'a1'], sectorOrder: ['none'] } as State['settings'] })
    const groups = [...document.querySelectorAll('.agent-sector')].map((g) => [...g.querySelectorAll('.nav-item__label')].map((x) => x.textContent))
    expect(groups).toEqual([['Duda'], ['Theo', 'Lia']])
  })

  it('steps an agent with Alt+arrows within its sector, never into the next one', async () => {
    await render({ agents: team, conversations: [] })
    await keyOn(row('Theo'), 'ArrowUp')
    expect(store.updateSettings).toHaveBeenLastCalledWith({ agentOrder: ['a2', 'a1', 'a3'] })
    vi.mocked(store.updateSettings).mockClear()
    await keyOn(row('Theo'), 'ArrowDown') // last in its sector: Duda is in another one
    expect(store.updateSettings).toHaveBeenLastCalledWith({ agentOrder: ['a1', 'a2', 'a3'] })
  })

  it('draws the top items in their order, and one taken out stays out', async () => {
    await render({ agents: [agent({})], conversations: [], settings: { navOrder: ['operations', 'board', 'approvals'], sidebarHidden: ['approvals'] } as State['settings'] })
    const top = [...document.querySelectorAll('.sidebar__scroll > .top-row')].map((r) => r.getAttribute('data-order-id'))
    expect(top).toEqual(['operations', 'board', 'knowledge', 'store']) // the Tuca heads the agents instead; Aprovações stays out; the Loja, which the order doesn't name, comes last
    expect(document.querySelector('.tuca-row')!.getAttribute('data-order-id')).toBeNull() // unsortable
  })
})

describe('rows that stay in a folded sidebar', () => {
  const ch = (id: string, name: string, unread = 0): Conversation => ({ id, kind: 'channel', name, members: ['a1'], unread })
  const inGroup = (channels: string[]): State['settings'] => ({ channelLayout: { loose: [], groups: [{ id: 'g1', name: 'Projetos', channels }] } }) as unknown as State['settings']
  const folder = (): Element => [...document.querySelectorAll('.channel-group.is-folded')].find((g) => g.querySelector('.fold-toggle span')?.textContent === 'Projetos')!
  const sector = (): Element => [...document.querySelectorAll('.agent-sector.is-folded')].find((g) => g.querySelector('.fold-toggle span')?.textContent === 'Pesquisa')!

  it('keeps a channel with a question in a folded group, but not a working or a quiet one', async () => {
    await render({
      conversations: [ch('c1', 'geral'), ch('c2', 'aleatorio'), ch('c3', 'pedidos')],
      messages: { c1: [msg('m1', 'c1', 'a1', 'working')], c3: [msg('m3', 'c3', 'a1', 'waiting_input')] },
      settings: { ...inGroup(['c1', 'c2', 'c3']), folded: ['group:g1'] } as State['settings']
    })
    expect(folder()).toBeDefined()
    expect(channelRow('pedidos').className).toContain('is-attention')
    expect(shown(channelRow('pedidos'))).toBe(true)
    // Work going on doesn't wait on the person: the fold keeps it out of sight.
    expect(channelRow('geral').className).not.toContain('is-attention')
    expect(shown(channelRow('geral'))).toBe(false)
    expect(shown(channelRow('aleatorio'))).toBe(false)
  })

  it('keeps a DM with a question in a folded section, but not a reply with only next steps', async () => {
    await render({
      agents: [agent({}), agent({ id: 'a2', name: 'Theo', handle: 'theo' })],
      conversations: [dm({}), dm({ id: 'd2', name: 'a2', members: ['a2'] })],
      messages: { d1: [msg('m1', 'd1', 'a1', 'waiting_input')], d2: [steps('m2', 'd2', 'a2')] },
      settings: { folded: ['section:agents'] } as State['settings']
    })
    expect(section('Agentes').className).toContain('is-folded')
    expect(row('Lia').className).toContain('is-attention')
    expect(shown(row('Lia'))).toBe(true)
    expect(row('Theo').className).not.toContain('is-attention')
    expect(shown(row('Theo'))).toBe(false)
  })

  it('keeps a DM with an approval in a folded agent sector, but not a quiet one', async () => {
    const team = [agent({ sectorName: 'Pesquisa' }), agent({ id: 'a2', name: 'Theo', handle: 'theo', reportsTo: 'a1' })]
    await render({
      agents: team,
      conversations: [dm({}), dm({ id: 'd2', name: 'a2', members: ['a2'] })],
      messages: { d2: [msg('m1', 'd2', 'a2', 'waiting_approval')] },
      settings: { folded: ['sector:a1'] } as State['settings']
    })
    expect(sector()).toBeDefined()
    expect(row('Theo').className).toContain('is-attention')
    expect(shown(row('Theo'))).toBe(true)
    expect(shown(row('Lia'))).toBe(false)
  })

  it('folds away a channel and a DM with unread only: the header badge counts them', async () => {
    await render({
      agents: [agent({})],
      conversations: [ch('c1', 'geral', 2), dm({ unread: 3 })],
      settings: { ...inGroup(['c1']), folded: ['section:channels', 'group:g1', 'section:agents'] } as State['settings']
    })
    expect(section('Canais').className).toContain('is-folded')
    expect(section('Agentes').className).toContain('is-folded')
    expect(folder()).toBeDefined()
    expect(channelRow('geral').className).toContain('is-unread')
    expect(shown(channelRow('geral'))).toBe(false)
    expect(row('Lia').className).toContain('is-unread')
    expect(shown(row('Lia'))).toBe(false)
  })

  it('a thread reply that raises the unread count does not bring the row back', async () => {
    const conversation = ch('c1', 'geral')
    const messages = { c1: [msg('m1', 'c1', 'a1', 'done'), { ...msg('m2', 'c1', 'a1', 'done'), threadId: 'm1' }] }
    const state = { conversations: [conversation], messages, settings: { ...inGroup(['c1']), folded: ['group:g1'] } as State['settings'] }
    await render(state)
    expect(shown(channelRow('geral'))).toBe(false)
    await render({ ...state, conversations: [{ ...conversation, unread: 1 }] })
    expect(channelRow('geral').className).toContain('is-unread')
    expect(shown(channelRow('geral'))).toBe(false)
  })

  it('still keeps the channel row the person is in, in a folded section and group', async () => {
    await render({
      conversations: [ch('c1', 'geral'), ch('c2', 'outro')],
      settings: { ...inGroup(['c1', 'c2']), folded: ['section:channels', 'group:g1'] } as State['settings'],
      view: { kind: 'conversation', id: 'c2' }
    })
    expect(channelRow('outro').className).toContain('is-active')
    expect(shown(channelRow('outro'))).toBe(true)
    expect(shown(channelRow('geral'))).toBe(false)
  })

  it('still keeps the DM row the person is in, in a folded section', async () => {
    await render({
      agents: [agent({}), agent({ id: 'a2', name: 'Theo', handle: 'theo' })],
      conversations: [dm({}), dm({ id: 'd2', name: 'a2', members: ['a2'] })],
      settings: { folded: ['section:agents'] } as State['settings'],
      view: { kind: 'conversation', id: 'd2' }
    })
    expect(row('Theo').className).toContain('is-active')
    expect(shown(row('Theo'))).toBe(true)
    expect(shown(row('Lia'))).toBe(false)
  })

  const team = { people: [ana, bia], you: 'ana' }
  const teamState = { ...team, agents: [agent({ id: 'a2', name: 'Theo', handle: 'theo' })], conversations: [dm({ id: 'd2', name: 'a2', members: ['a2'] })], messages: { d2: [msg('m1', 'd2', 'a2', 'waiting_input')] }, settings: { folded: ['section:agents'] } as State['settings'] }
  const inbox: Inbox = { approvals: [], questions: [{ id: 'm1', agentId: 'a2', text: 'Qual?', askedTo: 'me', requestedBy: 'me', state: 'open', deadlineAt: 0, createdAt: 0 }] }

  it('with a team, does not light a question handed to someone else', async () => {
    await render(teamState)
    expect(shown(row('Theo'))).toBe(false)
  })

  it('with a team, lights a question in my inbox', async () => {
    await render({ ...teamState, inbox })
    expect(row('Theo').className).toContain('is-attention')
    expect(shown(row('Theo'))).toBe(true)
  })
})
