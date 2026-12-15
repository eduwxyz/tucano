// The Loja with the catalog the app ships (one agent, for now): the home with it alone, its page, and
// its review, where a connector with no sign-in and the agent's own computer are said in a line each.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import { STORE, storeItems } from '../src/shared/store'
import type { StoreAdded, StoreReview } from '../src/shared/store-plan'
import type { Person, Settings } from '../src/shared/types'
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

let fake: State
const navigate = vi.fn()
const toast = vi.fn()
const NO_DOCKER = 'O Docker não está instalado neste computador. Instale o Docker (docs.docker.com/get-docker).'
// The core's word on what Otto would become here: GitHub to connect, cve.now brought, the computer on.
let seen: Partial<StoreReview> = {}
const reviewFromStore = vi.fn(async (): Promise<StoreReview> => ({ handles: { otto: 'otto' }, refused: {}, missing: ['code'], brings: [{ service: 'vulnerabilities', name: 'cve.now' }], computer: { runs: true }, ...seen }))
let answer: Partial<StoreAdded> = {}
const addFromStore = vi.fn(async (): Promise<StoreAdded> => ({ agents: ['o1'], conversation: 'dm-o1', conversations: ['dm-o1'], routines: ['r1', 'r2'], on: [], handles: {}, missing: ['code'], brought: ['cve.now'], computers: ['o1'], ...answer }))
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return {
    ...real,
    useStore: <T,>(select: (s: State) => T): T => select(fake),
    navigate: (v: unknown) => navigate(v),
    toast: (text: string, action?: unknown) => toast(text, action),
    reviewFromStore: () => reviewFromStore(),
    addFromStore: (...a: unknown[]) => (addFromStore as (...x: unknown[]) => Promise<StoreAdded>)(...a),
    updateSettings: vi.fn()
  }
})
const real = await vi.importActual<typeof import('../src/renderer/src/store')>('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { StorePage } = await import('../src/renderer/src/components/store/Store')

const OTTO = 'seguranca-das-dependencias'
const ana: Person = { id: 'ana', name: 'Ana', role: 'owner', about: '' }
let root: Root
const draw = async (node: React.ReactNode): Promise<void> => {
  const base = real.getState()
  fake = { ...base, ready: true, people: [ana], you: 'ana', agents: [], conversations: [], connectors: [], routines: [], messages: {}, approvals: [], memories: [], skills: [], toasts: [], settings: { ...base.settings } as Settings }
  await act(async () => root.render(node))
}
const all = (sel: string): Element[] => [...document.querySelectorAll(sel)]
const button = (has: string, within: ParentNode = document): HTMLButtonElement => {
  const b = [...within.querySelectorAll('button')].find((x) => x.textContent?.includes(has))
  if (!b) throw new Error(`no button with "${has}"`)
  return b as HTMLButtonElement
}
const click = (el: Element): Promise<void> => act(async () => void el.dispatchEvent(new window.Event('click', { bubbles: true })))
// "Pra funcionar" in the review: each row's name, what it says and its tag.
const needRows = (): [string, string, string][] => all('.lj-review .lj-svc').map((r) => [r.querySelector('b')!.textContent ?? '', r.querySelector('small')!.textContent ?? '', r.querySelector('.tag')?.textContent ?? r.querySelector('button')?.textContent ?? ''])
const routineRows = (): [string, string, string][] => all('.lj-review .lj-line').filter((r) => r.querySelector('.tag') && !r.querySelector('.avatar')).map((r) => [r.querySelector('b')!.textContent ?? '', r.querySelector('small')?.textContent ?? '', r.querySelector('.tag')!.textContent ?? ''])
const toggle = (): Element | null => document.querySelector('.lj-review [role="switch"]')

beforeEach(() => {
  setLang('pt')
  seen = {}
  answer = {}
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

describe('the Loja the app ships', () => {
  it('has one agent and no team: no filter, and the agent shown once, large', async () => {
    expect(STORE.map((i) => i.id)).toEqual([OTTO])
    expect(storeItems('team')).toEqual([])
    await draw(<StorePage />)
    expect(document.querySelector('[role="tablist"]')).toBeNull()
    expect(document.querySelector('[role="tabpanel"]')).toBeNull()
    expect(document.querySelector('.lj-hint')!.textContent).toBe('Cada um chega sabendo fazer um trabalho. Bom pra começar pequeno.')
    expect(document.querySelector('.lj-feature h2')!.textContent).toBe('Falha grave nas dependências vira pull request no mesmo dia.')
    expect(all('.lj-card')).toHaveLength(0) // not again as a card under its own cover
    expect(document.body.textContent).not.toContain('Nada por aqui ainda.')
    // An address that asks for the teams gets the agents: there are no teams to show.
    await draw(<StorePage tab="teams" />)
    expect(document.querySelector('.lj-feature h2')!.textContent).toBe('Falha grave nas dependências vira pull request no mesmo dia.')
  })

  it('says on the agent’s page what it needs, which one needs no sign-in, and that it brings its computer', async () => {
    await draw(<StorePage item={OTTO} />)
    const side = all('.lj-cols__side .lj-svc').map((r) => [r.querySelector('b')!.textContent, r.querySelector('.tag')?.textContent ?? '', r.querySelector('small')!.textContent])
    expect(side).toEqual([
      ['GitHub ou GitLab', 'falta ligar', 'Onde estão os repositórios: ler o código e abrir os pull requests'],
      ['Falhas de segurança', 'sem login', 'A base pública de falhas do cve.now'],
      ['Computador próprio', '', 'Liga sozinho: um Linux isolado do seu computador. Na primeira vez, baixa o sistema.']
    ])
  })
})

describe('Otto’s review', () => {
  it('says the connector with no sign-in comes along and the computer turns on by itself', async () => {
    await draw(<StorePage item={OTTO} />)
    await click(button('Adicionar Otto'))
    expect(needRows()).toEqual([
      ['GitHub ou GitLab', 'Falta ligar. Quando você ligar, o acesso entra sozinho.', 'Ligar agora'],
      ['Falhas de segurança', 'Adiciona o cve.now: não precisa de login.', 'sem login'],
      ['Computador', 'Liga sozinho. Na primeira vez, baixa o sistema.', 'liga sozinho']
    ])
    // GitHub isn't connected: its routines can't be on, so there's no switch.
    expect(toggle()).toBeNull()
    await click(button('Adicionar Otto', document.querySelector('.lj-review__foot')!))
    expect(toast.mock.calls[0]![0]).toBe('Otto entrou no time, com 2 rotinas (desligadas). Adicionei o cve.now: não precisa de login. O computador está ligando: na primeira vez, baixa o sistema. Falta ligar GitHub ou GitLab: aí o acesso entra sozinho.')
  })

  it('offers the switch once GitHub is here and the computer can run, and each routine arrives on', async () => {
    seen = { missing: [] }
    answer = { missing: [], on: ['r1', 'r2'] }
    await draw(<StorePage item={OTTO} />)
    await click(button('Adicionar Otto'))
    expect(toggle()!.getAttribute('aria-checked')).toBe('true')
    expect(routineRows().map((r) => [r[0], r[2]])).toEqual([['Conferir as dependências', 'chega ligada'], ['Resumo da semana', 'chega ligada']])
    await click(button('Adicionar Otto', document.querySelector('.lj-review__foot')!))
    expect(addFromStore.mock.calls[0]).toEqual([OTTO, undefined, true])
  })

  it('says why when this machine can’t run the computer, and its routines wait for it', async () => {
    seen = { missing: [], computer: { runs: false, why: NO_DOCKER } }
    answer = { missing: [], computers: [], noComputer: NO_DOCKER }
    await draw(<StorePage item={OTTO} />)
    await click(button('Adicionar Otto'))
    expect(needRows().at(-1)).toEqual(['Computador', `${NO_DOCKER} Chega desligado: dá pra ligar depois, na página do agente.`, 'fica desligado'])
    // Everything else is here, but without its computer nothing of it can be on.
    expect(toggle()).toBeNull()
    expect(routineRows().map((r) => [r[0], r[2]])).toEqual([['2 rotinas', 'chegam desligadas']])
    expect(all('.lj-review .lj-line small').map((x) => x.textContent)).toEqual(expect.arrayContaining(['Conferir as dependências · Seg a sex às 9h', 'Resumo da semana · Toda sexta às 16h']))
    await click(button('Adicionar Otto', document.querySelector('.lj-review__foot')!))
    expect(addFromStore.mock.calls[0]).toEqual([OTTO, undefined, false])
    expect(toast.mock.calls[0]![0]).toBe(`Otto entrou no time, com 2 rotinas (desligadas). Adicionei o cve.now: não precisa de login. O computador ficou desligado: ${NO_DOCKER}`)
  })

  it('reads in English', async () => {
    setLang('en')
    await draw(<StorePage item={OTTO} />)
    await click(button('Add Otto'))
    expect(needRows()).toEqual([
      ['GitHub or GitLab', 'Not connected yet. When you connect it, the access comes in by itself.', 'Connect now'],
      ['Security vulnerabilities', 'Adds cve.now: it needs no sign-in.', 'no sign-in'],
      ['Computer', 'Turns on by itself. The first time, it downloads the system.', 'turns on']
    ])
  })
})
