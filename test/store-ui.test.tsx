// The Loja's pages (components/store): the home with its filter, an item's page, the review before
// anything is made, and the ways in (the sidebar, Leve's "Alguém novo"). Drawn from whatever the
// catalog holds, so the counts here are the data's.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CATALOG } from '../src/shared/connector-catalog'
import { setLang } from '../src/shared/lang'
import { storeItem, storeItems } from '../src/shared/store'
import { storeNeeds, type StoreAdded, type StoreReview } from '../src/shared/store-plan'
import type { Agent, Connector, Person, Settings } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
const kept = new Map<string, string>()
Object.assign(globalThis, {
  window,
  document,
  HTMLElement: window.HTMLElement,
  Node: window.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
  cancelAnimationFrame: (id: number) => clearTimeout(id),
  ResizeObserver: class { observe(): void {} unobserve(): void {} disconnect(): void {} },
  localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) }
})
Object.assign(window, { tucano: {} })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))
// The Loja over the test catalog: the one the app ships is empty while its items are chosen (test/fixtures/store.ts).
vi.mock('../src/shared/store', async (original) => ({ ...(await original<typeof import('../src/shared/store')>()), ...(await import('./fixtures/store')).fixtureStore() }))

let fake: State
const navigate = vi.fn()
const toast = vi.fn()
const makeWithTuca = vi.fn()
let answer: StoreAdded | Error
const addFromStore = vi.fn(async (_item: string, _handles?: string[], _routinesOn?: boolean): Promise<StoreAdded> => {
  if (answer instanceof Error) throw answer
  return answer
})
// The core's word on what an item would become here. Unless a test says otherwise: every @ and the
// channel's #name as the item asks them, no one refused, nothing connected.
let seen: Partial<StoreReview> = {}
const reviewFromStore = vi.fn(async (id: string): Promise<StoreReview> => {
  const item = storeItem(id)!
  return { handles: Object.fromEntries(item.agents.map((a) => [a.handle, a.handle])), refused: {}, ...(item.channel ? { channel: item.channel.name } : {}), missing: storeNeeds(item.agents).map((n) => n.service), brings: [], ...seen }
})
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return {
    ...real,
    useStore: <T,>(select: (s: State) => T): T => select(fake),
    navigate: (v: unknown) => navigate(v),
    toast: (text: string, action?: unknown) => toast(text, action),
    makeWithTuca: () => makeWithTuca(),
    addFromStore: (item: string, handles?: string[], routinesOn?: boolean) => addFromStore(item, handles, routinesOn),
    reviewFromStore: (item: string) => reviewFromStore(item),
    updateSettings: vi.fn(),
    ensureTuca: vi.fn(async () => ({ agentId: 'tuca', conversationId: 'tuca-dm' }))
  }
})
const openFeedback = vi.fn(async () => {})
vi.mock('../src/renderer/src/components/Feedback', async (original) => ({ ...(await original<typeof import('../src/renderer/src/components/Feedback')>()), openFeedback: () => openFeedback() }))
const real = await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')
const { viewToHash, hashToView } = await import('../src/renderer/src/address')
const { createRoot } = await import('react-dom/client')
const { StorePage } = await import('../src/renderer/src/components/store/Store')
const { Sidebar } = await import('../src/renderer/src/components/Sidebar')
const { SidebarParts } = await import('../src/renderer/src/components/Workspaces')
const { LeveApp } = await import('../src/renderer/src/components/leve/Leve')
const { NewColleague } = await import('../src/renderer/src/components/leve/Chat')
const { AgentPage } = await import('../src/renderer/src/components/Pages')
const { Dialogs, PAGES } = await import('../src/renderer/src/components/Dialogs')
const { composerDraft, setComposerDraft } = await import('../src/renderer/src/components/Conversation')

const SOLO = 'notas-pro-contador' // Duda
const TEAM = 'contabilidade' // Bia, Caio, Lia and Rui in #fechamento
const ana: Person = { id: 'ana', name: 'Ana', role: 'owner', about: '' }
const bento: Person = { id: 'bento', name: 'Bento', role: 'member', about: '' }
const agent = (id: string, handle: string): Agent => ({ id, name: handle, handle, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 0, used: 0, grants: {}, memory: 'auto', computer: false, archived: false })
const gmail = (): Connector => ({ id: 'gm', name: 'Gmail', kind: 'remote', url: CATALOG.find((e) => e.id === 'gmail')!.url, auth: 'oauth', status: 'connected', tools: [] })
const made = (extra: Partial<StoreAdded> = {}): StoreAdded => ({ agents: ['n1'], conversation: 'conv-new', conversations: ['conv-new'], routines: ['r1'], on: [], handles: {}, missing: [], brought: [], computers: [], ...extra })

let root: Root
const draw = async (node: React.ReactNode, s: Partial<State> = {}): Promise<void> => {
  const base = real.getState()
  fake = { ...base, ready: true, people: [ana], you: 'ana', agents: [], conversations: [], connectors: [], routines: [], messages: {}, approvals: [], memories: [], skills: [], toasts: [], ...s, settings: { ...base.settings, ...s.settings } as Settings }
  await act(async () => root.render(node))
}
const all = (sel: string): Element[] => [...document.querySelectorAll(sel)]
const one = (sel: string): Element => {
  const el = document.querySelector(sel)
  if (!el) throw new Error(`nothing matches ${sel}`)
  return el
}
const button = (has: string, within: ParentNode = document): HTMLButtonElement => {
  const b = [...within.querySelectorAll('button')].find((x) => x.textContent?.includes(has))
  if (!b) throw new Error(`no button with "${has}"`)
  return b as HTMLButtonElement
}
const click = (el: Element): Promise<void> => act(async () => void el.dispatchEvent(new window.Event('click', { bubbles: true })))
// A checkbox as a person ticks it: React hears the click on an input whose `checked` already changed.
const tick = async (box: HTMLInputElement): Promise<void> => {
  box.checked = !box.checked
  await click(box)
}
const text = (sel: string): string => one(sel).textContent ?? ''
const boxes = (): HTMLInputElement[] => all('.lj-review input[type="checkbox"]') as HTMLInputElement[]

beforeEach(() => {
  setLang('pt')
  kept.clear()
  answer = made()
  seen = {}
  setComposerDraft('conv-new', '') // nothing left in the message box by the test before
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

// ⌘K now opens on recent conversations and quick actions, and a screen far down its list shows once its name
// is typed: what it can go to is PAGES, the list it searches.
const pages = (admin = true): string[] => PAGES(admin).map((p) => p.label)

describe("the store's home", () => {
  it('opens on the agents, with each kind counted from the catalog', async () => {
    await draw(<StorePage />)
    const tabs = all('[role="tablist"] [role="tab"]')
    expect(tabs.map((t) => t.textContent)).toEqual([`Agentes${storeItems('agent').length}`, `Times${storeItems('team').length}`])
    expect(tabs.map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false'])
    expect(one('[role="tabpanel"]').getAttribute('aria-labelledby')).toBe(tabs[0]!.id)
    expect(text('.lj-hint')).toContain('Cada um chega sabendo fazer um trabalho.')
    expect(text('.lj-sub')).toBe('Agentes e times prontos, feitos pelo Tucano. Você revisa antes de criar, e o que eles mandam pra outra pessoa pede o seu ok.')
    expect(all('.lj-card')).toHaveLength(storeItems('agent').length)
    expect(all('.lj-card').every((c) => c.classList.contains('lj-card--solo'))).toBe(true)
    // The featured agent, large and dark, above the grid.
    const duda = storeItem(SOLO)!
    expect(text('.lj-feature .lj-cover__eyebrow')).toBe('Agente em destaque')
    expect(text('.lj-feature h2')).toBe(duda.headline())
    expect(text('.lj-feature .lj-tag')).toBe(`Duda${duda.agents[0]!.role()}`)
    // Its card: the routines and what it works with come from the data; everything is free.
    const card = all('.lj-card').find((c) => c.textContent?.includes('Duda'))!
    expect(card.querySelector('.lj-cover__title')!.textContent).toBe(duda.title())
    expect([...card.querySelectorAll('.lj-card__facts > span')].map((x) => x.textContent)).toEqual(['1 rotina · E-mail, Arquivos, Planilhas'])
    // The price is its own piece at the end of the line, so it never drops alone to a second one.
    expect(card.querySelector('.lj-card__meta > .lj-card__free')!.textContent).toBe('Gratuito')
    expect(card.querySelector('.lj-card__meta')!.lastElementChild!.className).toBe('lj-card__free')
  })

  it('switches to the teams, and only one kind is on screen at a time', async () => {
    await draw(<StorePage />)
    await click(button('Times'))
    expect(navigate).toHaveBeenCalledWith({ kind: 'store', tab: 'teams' })
    await draw(<StorePage tab="teams" />)
    expect(all('[role="tab"]').map((t) => t.getAttribute('aria-selected'))).toEqual(['false', 'true'])
    expect(all('[role="tab"]').map((t) => t.getAttribute('tabindex'))).toEqual(['-1', '0'])
    expect(text('.lj-hint')).toContain('Dá pra levar o time inteiro ou só um deles.')
    expect(all('.lj-card')).toHaveLength(storeItems('team').length)
    expect(all('.lj-card--solo')).toHaveLength(0)
    const team = storeItem(TEAM)!
    expect(text('.lj-feature .lj-cover__eyebrow')).toBe(`Time em destaque · ${team.title()}`)
    expect(all('.lj-feature .lj-mate')).toHaveLength(team.agents.length)
    const card = all('.lj-card').find((c) => c.textContent?.includes(team.headline()))!
    expect([...card.querySelectorAll('.lj-card__facts > span')].map((x) => x.textContent)).toEqual(['4 agentes', '4 rotinas'])
    expect(card.querySelector('.lj-card__free')!.textContent).toBe('Gratuito')
    expect(card.querySelectorAll('.lj-peek .avatar')).toHaveLength(4)
    // The arrows walk the two, as in any tab list.
    await act(async () => void one('[role="tablist"]').dispatchEvent(Object.assign(new window.Event('keydown', { bubbles: true }), { key: 'ArrowLeft' })))
    expect(navigate).toHaveBeenLastCalledWith({ kind: 'store', tab: 'agents' })
  })

  it('opens an item from its card and from the featured cover', async () => {
    await draw(<StorePage />)
    await click(button('Duda', all('.lj-card').find((c) => c.textContent?.includes('Duda'))!))
    expect(navigate).toHaveBeenLastCalledWith({ kind: 'store', item: SOLO })
    await draw(<StorePage tab="teams" />)
    await click(button('Ver o time'))
    expect(navigate).toHaveBeenLastCalledWith({ kind: 'store', item: TEAM })
  })

  it('leads to the feedback window and to making one with the Tuca', async () => {
    await draw(<StorePage />)
    await click(button('Peça um agente ou um time'))
    expect(openFeedback).toHaveBeenCalled()
    await click(button('monte o seu com o Tuca'))
    expect(makeWithTuca).toHaveBeenCalled()
  })

  it('reads in English', async () => {
    setLang('en')
    await draw(<StorePage />)
    expect(text('.lj-h1')).toBe('Store')
    expect(all('[role="tab"]').map((t) => t.textContent![0])).toEqual(['A', 'T'])
    expect(document.body.textContent).toContain('Free')
    expect(document.body.textContent).not.toContain('Gratuito')
  })

  it('has an address a reload comes back to', () => {
    for (const view of [{ kind: 'store' as const }, { kind: 'store' as const, tab: 'teams' as const }, { kind: 'store' as const, item: TEAM }]) expect(hashToView(viewToHash(view)!)).toEqual(view)
  })
})

describe("an item's page", () => {
  it("shows an agent: how it works, its instructions, what to try, what it needs and what stays with the person", async () => {
    const duda = storeItem(SOLO)!
    await draw(<StorePage item={SOLO} />, { connectors: [gmail()] })
    expect(text('.lj-hero h1')).toBe(duda.headline())
    expect(text('.lj-hero .lj-cover__eyebrow')).toBe('Agente · feito pelo Tucano')
    expect(all('.lj-h2').map((h) => h.textContent)).toEqual(expect.arrayContaining(['Como trabalha', 'As instruções', 'Pra testar no primeiro dia']))
    expect(all('.lj-num').map((x) => x.textContent)).toEqual(duda.steps.map((_, i) => String(i + 1)))
    expect(text('.lj-note')).toBe('Vem com 1 rotina, “Notas do mês”, todo dia 1 do mês às 8h. Você escolhe na revisão se ela já chega ligada, e muda o dia quando quiser.')
    expect(all('.lj-say').map((x) => x.textContent)).toEqual(duda.agents[0]!.tasks.map((t) => `@Duda, ${t()}`))
    // What it needs, by what it is for, and whether a connector here serves it.
    expect(all('.lj-cols__side .lj-svc').map((x) => [x.querySelector('b')!.textContent, x.querySelector('.tag')!.textContent])).toEqual([['E-mail', 'já ligado aqui'], ['Arquivos', 'falta ligar'], ['Planilhas', 'falta ligar']])
    expect(all('.lj-keep').map((x) => x.textContent)).toEqual(['Nenhum e-mail sai sem o seu ok.', 'Você escolhe se a rotina já chega ligada.', 'Nenhuma conta sua vem ligada.', 'Você troca nome, instruções e modelo.'])
    // Nothing on the page promises the routine arrives off: it may arrive on.
    expect(document.body.textContent).not.toMatch(/chega desligada|chegam desligadas/)
    // The instructions open with their first lines.
    const more = button('Ver tudo')
    expect(one('.lj-instr p').classList.contains('is-clamped')).toBe(true)
    expect(more.getAttribute('aria-expanded')).toBe('false')
    await click(more)
    expect(one('.lj-instr p').classList.contains('is-open')).toBe(true)
    expect(button('Ver menos').getAttribute('aria-expanded')).toBe('true')
    expect(text('.lj-instr p')).toBe(duda.agents[0]!.instructions())
    // Nowhere a wording that needs the agent's gender.
    expect(document.body.textContent).not.toMatch(/Adicionar a Duda|As instruções dela|Como ela trabalha|Ela também/)
    await click(one('.lj-crumb'))
    expect(navigate).toHaveBeenLastCalledWith({ kind: 'store' })
  })

  it('shows a team: its month, who is who, and one request of each to try', async () => {
    const team = storeItem(TEAM)!
    await draw(<StorePage item={TEAM} />)
    expect(text('.lj-hero .lj-cover__eyebrow')).toBe(`${team.title()} · time oficial do Tucano`)
    expect(all('.lj-hero .lj-tag').map((x) => x.textContent)).toEqual(team.agents.map((a) => `${a.name}${a.role()}`))
    expect(all('.lj-h2').map((h) => h.textContent)).toEqual(['Um mês com esse time', 'Quem é quem', 'Pra testar no primeiro dia'])
    expect(text('.lj-box__note')).toBe('Cada serviço entra com o seu login. O que faltar, ligue quando quiser: o acesso entra sozinho.')
    expect(all('.lj-day').map((x) => x.textContent)).toEqual(['Dia 1', 'Dia 5', 'Dia 10', 'Dia 20'])
    expect(text('.lj-note')).toBe('São 4 rotinas, uma de cada agente. Você escolhe na revisão se já chegam ligadas, e muda o dia quando quiser.')
    expect(all('.lj-keep').map((x) => x.textContent)).toContain('Você escolhe se as rotinas já chegam ligadas.')
    expect(document.body.textContent).not.toMatch(/chega desligada|chegam desligadas/)
    expect(all('.lj-who').map((w) => w.querySelector('.lj-link')!.textContent)).toEqual(['Levar só Bia', 'Levar só Caio', 'Levar só Lia', 'Levar só Rui'])
    expect(all('.lj-who .tag--warn').map((x) => x.textContent)).toEqual(['Pede o seu ok pra enviar'])
    expect(all('.lj-say')).toHaveLength(4)
    expect(document.body.textContent).not.toContain('já vêm prontos')
    await click(one('.lj-crumb'))
    expect(navigate).toHaveBeenLastCalledWith({ kind: 'store', tab: 'teams' })
  })

  it('heads a team’s steps with the stretch its item names: a week, a month, or neither', async () => {
    const heading = async (id: string): Promise<string> => {
      await draw(<StorePage item={id} />)
      return all('.lj-h2')[0]!.textContent ?? ''
    }
    for (const item of storeItems('team')) expect(await heading(item.id), item.id).toBe(item.rhythm === 'week' ? 'Uma semana com esse time' : item.rhythm === 'month' ? 'Um mês com esse time' : 'Como esse time trabalha')
    expect(await heading('advocacia')).toBe('Uma semana com esse time')
    expect(await heading('contabilidade')).toBe('Um mês com esse time')
    setLang('en')
    expect(await heading('loja-online')).toBe('A week with this team')
  })

  it('links an agent to the team it also comes in, when the store has that team', async () => {
    const also = storeItems('agent').find((i) => i.team && storeItem(i.team))
    await draw(<StorePage item={SOLO} />)
    // Duda's team isn't in this catalog until its item is: no link to nowhere.
    if (!storeItem(storeItem(SOLO)!.team!)) expect(document.body.textContent).not.toContain('Também vem num time')
    if (!also) return
    await draw(<StorePage item={also.id} />)
    expect(document.body.textContent).toContain('Também vem num time')
    await click(one('.lj-solo'))
    expect(navigate).toHaveBeenLastCalledWith({ kind: 'store', item: also.team })
  })

  it('goes back to the home for an item the catalog no longer has', async () => {
    await draw(<StorePage item="saiu-da-loja" />)
    expect(text('.lj-h1')).toBe('Loja')
  })

  it('lets only who may create agents add: a member reads the page with the buttons off', async () => {
    await draw(<StorePage item={TEAM} />, { people: [ana, bento], you: 'bento' })
    expect(all('.lj-cta').every((b) => (b as HTMLButtonElement).disabled)).toBe(true)
    expect(all('.lj-who .lj-link')).toHaveLength(0)
    expect(text('.lj-hero__act')).toContain('só um admin adiciona agentes aqui')
  })
})

describe('the review before creating', () => {
  it('opens with the whole team ticked and counts what is ticked on its button', async () => {
    await draw(<StorePage item={TEAM} />)
    expect(document.querySelector('.lj-review')).toBeNull()
    await click(button('Montar esse time'))
    const dialog = one('[role="dialog"]')
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(dialog.getAttribute('aria-label')).toBe('Montar o time de Contabilidade')
    expect(boxes().map((b) => b.checked)).toEqual([true, true, true, true])
    expect(button('Criar 4 agentes').disabled).toBe(false)
    expect(document.body.textContent).toContain('4 rotinas')
    expect(all('.lj-review .lj-line small').map((x) => x.textContent)).toEqual(expect.arrayContaining(['Pedir os documentos · Todo dia 1 do mês às 8h', 'Fechar o resumo · Todo dia 20 do mês às 8h']))
    expect(document.body.textContent).toContain('chegam desligadas')
    expect(document.body.textContent).toContain('Canal #fechamento')
    expect(document.body.textContent).toContain('Com os quatro dentro.')
    await tick(boxes()[1]!)
    expect(boxes().map((b) => b.checked)).toEqual([true, false, true, true])
    expect(button('Criar 3 agentes')).toBeTruthy()
    expect(document.body.textContent).toContain('3 rotinas')
    expect(document.body.textContent).toContain('Com os três dentro.')
    // One left: no channel, and the button names who comes.
    await tick(boxes()[2]!)
    await tick(boxes()[3]!)
    expect(button('Adicionar Bia')).toBeTruthy()
    expect(document.body.textContent).not.toContain('Canal #')
    await tick(boxes()[0]!)
    expect(button('Criar agentes').disabled).toBe(true)
    await click(button('Cancelar'))
    expect(document.querySelector('.lj-review')).toBeNull()
    expect(addFromStore).not.toHaveBeenCalled()
  })

  it('opens from "Levar só Caio" with only Caio ticked', async () => {
    await draw(<StorePage item={TEAM} />)
    await click(button('Levar só Caio'))
    expect(boxes().map((b) => b.checked)).toEqual([false, true, false, false])
    expect(one('[role="dialog"]').getAttribute('aria-label')).toBe('Adicionar Caio')
    expect(document.body.textContent).toContain('1 rotina')
    expect(document.body.textContent).toContain('chega desligada')
    expect(document.body.textContent).not.toContain('Canal #')
    await click(button('Adicionar Caio', one('.lj-review__foot')))
    expect(addFromStore).toHaveBeenCalledWith(TEAM, ['caio'], false) // nothing Caio needs is connected: no switch, nothing asked on
  })

  it('creates what is ticked, then goes to the conversation with the first request written and says what was made', async () => {
    answer = made({ agents: ['n1', 'n2', 'n3'], routines: ['r1', 'r2', 'r3'], channel: 'fechamento', missing: ['files', 'sheets'] })
    await draw(<StorePage item={TEAM} />, { connectors: [gmail()] })
    await click(button('Montar esse time'))
    await tick(boxes()[2]!) // without Lia
    await click(button('Criar 3 agentes'))
    expect(addFromStore).toHaveBeenCalledWith(TEAM, ['bia', 'caio', 'rui'], false)
    expect(document.querySelector('.lj-review')).toBeNull()
    expect(navigate).toHaveBeenLastCalledWith({ kind: 'conversation', id: 'conv-new' })
    expect(composerDraft('conv-new')).toBe(`@bia, ${storeItem(TEAM)!.agents[0]!.tasks[0]!()}`)
    expect(toast).toHaveBeenCalledTimes(1)
    expect(toast.mock.calls[0]![0]).toBe('Criei 3 agentes, o canal #fechamento e 3 rotinas (desligadas). Falta ligar Arquivos, Planilhas: aí o acesso entra sozinho.')
    expect(toast.mock.calls[0]![1]).toMatchObject({ label: 'Conectores' })
  })

  it('says under an agent the @ it will get when its own is taken, and writes the first request with the one it got', async () => {
    answer = made({ handles: { duda: 'duda-2' } })
    seen = { handles: { duda: 'duda-2' } }
    await draw(<StorePage item={SOLO} />, { agents: [agent('a1', 'duda')] })
    await click(button('Adicionar Duda'))
    expect(all('.lj-review input[type="checkbox"]')).toHaveLength(0) // one agent: nothing to untick
    expect(text('.lj-review .lj-line small')).toBe('Já existe @duda aqui. Entra como @duda-2.')
    expect(text('.lj-review .tag--warn')).toBe('o @ muda')
    await click(button('Adicionar Duda', one('.lj-review__foot')))
    expect(addFromStore).toHaveBeenCalledWith(SOLO, undefined, false)
    expect(composerDraft('conv-new')).toBe(`@duda-2, ${storeItem(SOLO)!.agents[0]!.tasks[0]!()}`)
    expect(toast.mock.calls[0]![0]).toBe('Duda entrou no time, com 1 rotina (desligada). Duda entrou como @duda-2.')
    expect(toast.mock.calls[0]![1]).toBeUndefined()
  })

  it('says the channel is another one when its #name is taken', async () => {
    // A closed channel this person doesn't even see may have the #name: only the core knows.
    seen = { channel: 'fechamento-2' }
    await draw(<StorePage item={TEAM} />)
    await click(button('Montar esse time'))
    expect(document.body.textContent).toContain('Canal #fechamento-2')
    expect(document.body.textContent).toContain('Já existe #fechamento aqui: este é outro.')
  })

  it('shows what is connected and what is left, with a way to Conectores that can wait', async () => {
    seen = { missing: ['files', 'sheets'] }
    await draw(<StorePage item={SOLO} />, { connectors: [gmail()] })
    await click(button('Adicionar Duda'))
    const rows = all('.lj-review .lj-svc')
    expect(rows.map((r) => r.querySelector('b')!.textContent)).toEqual(['E-mail', 'Arquivos', 'Planilhas'])
    expect(rows[0]!.querySelector('.tag--ok')!.textContent).toBe('já ligado aqui')
    expect(rows[0]!.querySelector('button')).toBeNull()
    expect(rows[1]!.textContent).toContain('Falta ligar. Quando você ligar, o acesso entra sozinho.')
    await click(button('Ligar agora', rows[1]!))
    expect(navigate).toHaveBeenLastCalledWith({ kind: 'connectors' })
    expect(document.querySelector('.lj-review')).toBeNull()
    expect(addFromStore).not.toHaveBeenCalled()
  })

  it('shows what the core says, not what this page could guess: a person’s @, and a name that can’t come in', async () => {
    // Bia Souza is a person here (@bia is hers) and so is Rui: the page has no way to know either.
    seen = { handles: { bia: 'bia-2', caio: 'caio', lia: 'lia', rui: 'rui' }, refused: { rui: 'Já tem uma pessoa chamada Rui aqui. Dê outro nome e outro @ ao agente.' } }
    await draw(<StorePage item={TEAM} />)
    await click(button('Montar esse time'))
    expect(reviewFromStore).toHaveBeenCalledWith(TEAM)
    const lines = all('.lj-review label.lj-line')
    expect(lines[0]!.querySelector('small')!.textContent).toBe('Já existe @bia aqui. Entra como @bia-2.')
    expect(lines[3]!.querySelector('small')!.textContent).toBe('Já tem uma pessoa chamada Rui aqui. Dê outro nome e outro @ ao agente.')
    expect(lines[3]!.querySelector('.tag')!.textContent).toBe('não entra')
    expect(boxes().map((b) => [b.checked, b.disabled])).toEqual([[true, false], [true, false], [true, false], [false, true]])
    await click(button('Criar 3 agentes'))
    expect(addFromStore).toHaveBeenCalledWith(TEAM, ['bia', 'caio', 'lia'], false)
  })

  it('creates nothing before the core has answered', async () => {
    let answerNow: (r: StoreReview) => void = () => {}
    reviewFromStore.mockImplementationOnce(() => new Promise<StoreReview>((y) => (answerNow = y)))
    await draw(<StorePage item={SOLO} />)
    await click(button('Adicionar Duda'))
    expect(button('Adicionar Duda', one('.lj-review__foot')).disabled).toBe(true)
    expect(all('.lj-review .lj-svc')).toHaveLength(0)
    await act(async () => answerNow({ handles: { duda: 'duda' }, refused: {}, missing: [], brings: [] }))
    expect(button('Adicionar Duda', one('.lj-review__foot')).disabled).toBe(false)
    expect(all('.lj-review .lj-svc .tag--ok')).toHaveLength(3)
  })

  it('names no model anywhere, and keeps the review open with the reason when the core refuses', async () => {
    answer = new Error('Já tem uma pessoa chamada Duda aqui. Dê outro nome e outro @ ao agente.')
    await draw(<StorePage item={SOLO} />, { models: [{ id: 'sonnet', label: 'Sonnet', engine: 'claude' }] as State['models'] })
    await click(button('Adicionar Duda'))
    expect(text('.lj-review__note')).toBe('Usa o modelo padrão daqui; você troca na página do agente. Nada do seu Tucano sai deste computador.')
    expect(document.body.textContent).not.toMatch(/sonnet|claude|opus|gpt/i)
    await click(button('Adicionar Duda', one('.lj-review__foot')))
    expect(text('.lj-review [role="alert"]')).toBe('Já tem uma pessoa chamada Duda aqui. Dê outro nome e outro @ ao agente.')
    expect(navigate).not.toHaveBeenCalled()
    expect(toast).not.toHaveBeenCalled()
    expect(button('Adicionar Duda', one('.lj-review__foot')).disabled).toBe(false)
  })
})

// "Já ligar as rotinas": offered only where a routine can be on, which is when its agent has
// everything it works with connected. On by default.
describe('the switch for routines that arrive on', () => {
  const toggle = (): HTMLButtonElement | null => document.querySelector('.lj-review [role="switch"]')
  const routineRows = (): [string, string][] => all('.lj-review .lj-line').filter((r) => r.querySelector('.tag') && !r.querySelector('.avatar')).map((r) => [r.querySelector('b')!.textContent ?? '', r.querySelector('.tag')!.textContent ?? ''])

  it('is there and on when what the agent needs is connected, and the routine says it arrives on', async () => {
    seen = { missing: [] }
    answer = made({ on: ['r1'] })
    await draw(<StorePage item={SOLO} />)
    await click(button('Adicionar Duda'))
    expect(toggle()!.getAttribute('aria-checked')).toBe('true')
    expect(toggle()!.getAttribute('aria-label')).toBe('Já ligar a rotina')
    expect(document.body.textContent).toContain('Roda sozinha a partir do próximo horário. O que vai pra outra pessoa continua pedindo o seu ok.')
    expect(routineRows()).toEqual([['Notas do mês', 'chega ligada']])
    expect(document.body.textContent).toContain('Todo dia 1 do mês às 8h')
    await click(button('Adicionar Duda', one('.lj-review__foot')))
    expect(addFromStore).toHaveBeenCalledWith(SOLO, undefined, true)
    expect(toast.mock.calls[0]![0]).toBe('Duda entrou no time, com 1 rotina (ligada).')
  })

  it('turned off, everything arrives off as before and the core is not asked for anything on', async () => {
    seen = { missing: [] }
    await draw(<StorePage item={SOLO} />)
    await click(button('Adicionar Duda'))
    await click(toggle()!)
    expect(toggle()!.getAttribute('aria-checked')).toBe('false')
    expect(document.body.textContent).toContain('Chega desligada: você liga quando quiser, em Rotinas.')
    expect(routineRows()).toEqual([['1 rotina', 'chega desligada']])
    await click(button('Adicionar Duda', one('.lj-review__foot')))
    expect(addFromStore).toHaveBeenCalledWith(SOLO, undefined, false)
    expect(toast.mock.calls[0]![0]).toBe('Duda entrou no time, com 1 rotina (desligada).')
  })

  it('is not offered when the agent still waits for a service: the rows read as before', async () => {
    seen = { missing: ['sheets'] } // Duda needs the spreadsheets
    await draw(<StorePage item={SOLO} />)
    await click(button('Adicionar Duda'))
    expect(toggle()).toBeNull()
    expect(routineRows()).toEqual([['1 rotina', 'chega desligada']])
    await click(button('Adicionar Duda', one('.lj-review__foot')))
    expect(addFromStore).toHaveBeenCalledWith(SOLO, undefined, false)
  })

  it('goes agent by agent in a team: on for who has everything, off with the reason for who waits', async () => {
    // Spreadsheets are connected; mail and files are not. Only Rui (who only reads the spreadsheets) has all he needs.
    seen = { missing: ['email', 'files'] }
    answer = made({ agents: ['n1', 'n2', 'n3', 'n4'], routines: ['r1', 'r2', 'r3', 'r4'], on: ['r4'], channel: 'fechamento', missing: ['email', 'files'] })
    await draw(<StorePage item={TEAM} />)
    await click(button('Montar esse time'))
    expect(toggle()!.getAttribute('aria-label')).toBe('Já ligar as rotinas')
    expect(toggle()!.getAttribute('aria-checked')).toBe('true')
    expect(routineRows()).toEqual([['Pedir os documentos', 'chega desligada'], ['Conferir o que chegou', 'chega desligada'], ['Lançar na planilha', 'chega desligada'], ['Fechar o resumo', 'chega ligada']])
    const small = (name: string): string => all('.lj-review .lj-line').find((r) => r.querySelector('b')?.textContent === name)!.querySelector('small')!.textContent ?? ''
    expect(small('Pedir os documentos')).toBe('Bia · Todo dia 1 do mês às 8h · falta ligar E-mail')
    expect(small('Conferir o que chegou')).toBe('Caio · Todo dia 5 do mês às 8h · falta ligar E-mail, Arquivos')
    expect(small('Fechar o resumo')).toBe('Rui · Todo dia 20 do mês às 8h')
    await click(button('Criar 4 agentes'))
    expect(addFromStore).toHaveBeenCalledWith(TEAM, ['bia', 'caio', 'lia', 'rui'], true)
    expect(toast.mock.calls[0]![0]).toBe('Criei 4 agentes, o canal #fechamento e 4 rotinas (1 ligada, 3 esperando). Falta ligar E-mail, Arquivos: aí o acesso entra sozinho, e as rotinas que esperam você liga depois.')
  })

  it('goes away, live, when the only agent that could have its routine on is unticked', async () => {
    seen = { missing: ['email', 'files'] }
    await draw(<StorePage item={TEAM} />)
    await click(button('Montar esse time'))
    expect(toggle()).not.toBeNull()
    await tick(boxes()[3]!) // without Rui
    expect(toggle()).toBeNull()
    expect(routineRows()).toEqual([['3 rotinas', 'chegam desligadas']])
    await click(button('Criar 3 agentes'))
    expect(addFromStore).toHaveBeenCalledWith(TEAM, ['bia', 'caio', 'lia'], false)
  })

  it('comes back, still on, when that agent is ticked again', async () => {
    seen = { missing: ['email', 'files'] }
    await draw(<StorePage item={TEAM} />)
    await click(button('Montar esse time'))
    await tick(boxes()[3]!)
    await tick(boxes()[3]!)
    expect(toggle()!.getAttribute('aria-checked')).toBe('true')
  })

  it('says in the toast when every routine is on, and reads in English', async () => {
    seen = { missing: [] }
    answer = made({ agents: ['n1', 'n2', 'n3', 'n4'], routines: ['r1', 'r2', 'r3', 'r4'], on: ['r1', 'r2', 'r3', 'r4'], channel: 'fechamento' })
    await draw(<StorePage item={TEAM} />)
    await click(button('Montar esse time'))
    expect(routineRows().map((r) => r[1])).toEqual(['chega ligada', 'chega ligada', 'chega ligada', 'chega ligada'])
    await click(button('Criar 4 agentes'))
    expect(toast.mock.calls[0]![0]).toBe('Criei 4 agentes, o canal #fechamento e 4 rotinas (ligadas).')
    setLang('en')
    await draw(<StorePage item={SOLO} />)
    await click(button('Add Duda'))
    expect(toggle()!.getAttribute('aria-label')).toBe('Turn the routine on right away')
    expect(routineRows()).toEqual([["Month's invoices", 'arrives on']])
  })
})

describe('the ways into the store', () => {
  const row = (): Element | undefined => all('.sidebar .nav-item').find((r) => r.querySelector('.nav-item__label')?.textContent === 'Loja')

  it('has a row in the sidebar after Operação that opens it, new until it is opened once', async () => {
    await draw(<Sidebar />, { agents: [agent('a1', 'lia')], conversations: [{ id: 'c1', kind: 'channel', name: 'geral', members: ['a1'] }] })
    // The Tuca's row comes apart (he heads the agents): of the others, the Loja is the last.
    const labels = all('.sidebar .top-row .nav-item__label').map((x) => x.textContent).filter((l) => l !== 'Tuca')
    expect(labels.slice(-2)).toEqual(['Operação', 'Loja'])
    expect(row()!.querySelector('.nav-item__new')!.textContent).toBe('Novo')
    await click(row()!)
    expect(navigate).toHaveBeenCalledWith({ kind: 'store' })
    await draw(<Sidebar />, { agents: [agent('a1', 'lia')], view: { kind: 'store', item: TEAM } })
    expect(row()!.className).toContain('is-active') // lit on any of its pages
    await draw(<Sidebar />, { agents: [agent('a1', 'lia')], view: { kind: 'board' } })
    expect(row()!.querySelector('.nav-item__new')).toBeNull()
  })

  it('can be taken out of the sidebar and brought back like the other top items, and is on the settings list', async () => {
    await draw(<Sidebar />, { agents: [agent('a1', 'lia')], settings: { sidebarHidden: ['store'] } as Settings })
    expect(row()).toBeUndefined()
    expect(document.body.textContent).toContain('1 escondido')
    await draw(<SidebarParts />, { agents: [agent('a1', 'lia')], settings: { sidebarHidden: ['store'] } as Settings })
    const item = all('.sidebar-parts__item').find((x) => x.textContent?.includes('Loja'))!
    expect(item.getAttribute('aria-checked')).toBe('false')
    await draw(<SidebarParts />, { agents: [agent('a1', 'lia')] })
    expect(all('.sidebar-parts__item').find((x) => x.textContent?.includes('Loja'))!.getAttribute('aria-checked')).toBe('true')
  })

  it('is among the places ⌘K goes to, for an admin', async () => {
    expect(pages(true)).toContain('Loja')
    expect(pages(false)).not.toContain('Loja') // a member's ⌘K: the admins' screens aren't there
  })

  it('is not in a member’s sidebar: only who may create agents adds from it', async () => {
    await draw(<Sidebar />, { agents: [agent('a1', 'lia')], people: [ana, bento], you: 'bento' })
    expect(row()).toBeUndefined()
    await draw(<Sidebar />, { agents: [agent('a1', 'lia')], people: [ana, bento], you: 'ana' })
    expect(row()).toBeDefined()
  })

  it('opens inside Leve, from "Alguém novo", with a way back there', async () => {
    const leve = { viewMode: 'leve' } as Settings
    await draw(<NewColleague />, { settings: leve, conversations: [{ id: 'tuca-dm', kind: 'dm', name: 'tuca', members: ['tuca'] }] })
    await click(button('veja a Loja'))
    expect(navigate).toHaveBeenLastCalledWith({ kind: 'store' })
    await draw(<LeveApp />, { settings: leve, view: { kind: 'store' } })
    expect(one('.lv-main .lj-home')).toBeTruthy()
    expect(document.querySelector('.sidebar')).toBeNull() // Leve's own frame, not Completo's
    await click(button('Alguém novo', one('.lj-home')))
    expect(navigate).toHaveBeenLastCalledWith({ kind: 'new-agent' })
    await draw(<LeveApp />, { settings: leve, view: { kind: 'store', item: TEAM } })
    expect(text('.lv-main .lj-hero h1')).toBe(storeItem(TEAM)!.headline())
  })
})

describe("an agent from the store, on its own page", () => {
  const rows = (): Element[] => all('.lrow').filter((r) => r.textContent?.includes('o acesso entra sozinho'))

  it('lists among its connectors the services it still waits for, with the way to connect them', async () => {
    const duda: Agent = { ...agent('a1', 'duda'), name: 'Duda', grants: { gm: 'read_write' }, awaits: [{ service: 'files', level: 'read_write' }, { service: 'sheets', level: 'read_write' }] }
    await draw(<AgentPage id="a1" />, { agents: [duda], connectors: [gmail()], tabs: { agent: 'ferramentas' }, computers: [], isolatedComputers: true })
    expect(rows().map((r) => r.querySelector('.lrow__name')!.textContent)).toEqual(['Arquivos', 'Planilhas'])
    expect(rows()[0]!.textContent).toContain('Falta ligar. Quando você ligar, o acesso entra sozinho.')
    expect(rows()[0]!.textContent).not.toContain('rotinas')
    await click(button('Ligar em Conectores', rows()[0]!))
    expect(navigate).toHaveBeenLastCalledWith({ kind: 'connectors' })
    // Once the access landed (the core stopped the wait), the row is gone.
    await draw(<AgentPage id="a1" />, { agents: [{ ...duda, awaits: [{ service: 'sheets', level: 'read_write' }] }], connectors: [gmail()], tabs: { agent: 'ferramentas' }, computers: [], isolatedComputers: true })
    expect(rows().map((r) => r.querySelector('.lrow__name')!.textContent)).toEqual(['Planilhas'])
  })

  it('says on the waiting row that its routines, which came off, are the person’s to turn on afterwards', async () => {
    const duda: Agent = { ...agent('a1', 'duda'), name: 'Duda', awaits: [{ service: 'files', level: 'read_write' }] }
    const off = { id: 'r1', name: 'Notas do mês', agentId: 'a1', conversationId: 'd1', prompt: 'x', schedule: { days: [1], time: '08:00' }, enabled: false, createdAt: 1 }
    await draw(<AgentPage id="a1" />, { agents: [duda], routines: [off], connectors: [gmail()], tabs: { agent: 'ferramentas' }, computers: [], isolatedComputers: true })
    expect(rows()[0]!.textContent).toContain('Falta ligar. Quando você ligar, o acesso entra sozinho; as rotinas você liga depois, em Rotinas.')
  })

  it('shows nothing of it on an agent that waits for nothing', async () => {
    await draw(<AgentPage id="a1" />, { agents: [{ ...agent('a1', 'lia'), grants: { gm: 'read' } }], connectors: [gmail()], tabs: { agent: 'ferramentas' }, computers: [], isolatedComputers: true })
    expect(rows()).toHaveLength(0)
  })
})
