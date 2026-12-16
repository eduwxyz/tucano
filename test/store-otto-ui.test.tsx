// The Loja with the catalog the app ships (one agent, for now): the home with it alone, its page, and
// its review, where a connector with no sign-in and the agent's own computer are said in a line each.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import { fromData, type StoreEntry } from '../src/shared/store-data'
import { setStore, STORE, storeItems } from '../src/shared/store'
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
Object.assign(document, { oninput: null })
Object.assign(window, { tucano: {}, innerWidth: 1000, innerHeight: 700 })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

const rpc = vi.hoisted(() => vi.fn())
// Whether someone is signed in here is asked apart (the Loja's "Minhas"), so the other calls keep their order.
const signedIn = vi.hoisted(() => ({ now: false }))
vi.mock('../src/renderer/src/rpc', async (original) => ({ ...(await original<typeof import('../src/renderer/src/rpc')>()), call: (method: string, ...a: unknown[]) => (method === 'accountSignedIn' ? Promise.resolve(signedIn.now) : method === 'storeFreshen' ? Promise.resolve() : rpc(method, ...a)) }))

let fake: State
const navigate = vi.fn()
const toast = vi.fn()
const NO_DOCKER = 'O Docker não está instalado neste computador. Instale o Docker (docs.docker.com/get-docker).'
// The core's word on what Otto would become here: GitHub to connect, cve.now brought, the computer on.
let seen: Partial<StoreReview> = {}
const reviewFromStore = vi.fn(async (): Promise<StoreReview> => ({ handles: { otto: 'otto' }, refused: {}, missing: ['code'], brings: [{ service: 'vulnerabilities', name: 'cve.now' }], computer: { runs: true, own: true }, ...seen }))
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
  setStore([])
  rpc.mockReset()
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
      ['O seu computador', '', 'Roda os comandos no seu computador, como você, com os programas e os logins que você já tem.']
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
      ['Computador', 'Usa o seu computador, como você: os comandos rodam aqui, com os programas e os logins que você já tem.', 'o seu']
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
      ['Computer', 'Uses your computer, as you: its commands run here, with the programs and sign-ins you already have.', 'yours']
    ])
  })
})

const community: StoreEntry = {
  slug: 'agenda', kind: 'agent', lang: 'pt', category: 'geral', version: 1, author: 'Mari', official: false, verified: true, featured: true, installs: 17,
  data: {
    kind: 'agent', title: 'Agenda', headline: 'Comece bem o dia', pitch: 'Hoje', about: 'Tudo em ordem.', steps: [], tint: 'green',
    agents: [{
      name: 'Bia', handle: 'bia', role: 'Agenda', does: 'Lembra compromissos.', keeps: '', color: 'green', instructions: 'Confira a agenda inteira.', needs: [], tasks: [],
      routines: [{ name: 'Hoje', prompt: 'Liste os compromissos de hoje.', schedule: { time: '08:00', days: [1] } }]
    }]
  }
}
const typeIn = async (input: HTMLInputElement | HTMLTextAreaElement, text: string): Promise<void> => {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!
  await act(async () => {
    setter.call(input, text)
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}
const submit = (): Promise<void> => act(async () => void document.querySelector('form')!.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })))
const options = (): Promise<void> => click(document.querySelector('.lj-head-actions .icon-btn')!)

describe('the community Loja', () => {
  it('names the author on both pages, and turns the initially off routines on in one click', async () => {
    setStore([fromData(community)])
    seen = { missing: [], handles: { bia: 'bia' } }
    await draw(<StorePage />)
    expect(document.querySelector('.lj-card .lj-badges')?.textContent).toContain('Comunidade VerificadoDestaque17 instalações')
    expect(document.querySelector('.lj-card .lj-byline')?.textContent).toBe('Por Mari') // the author on a line of their own
    await draw(<StorePage item="agenda" />)
    expect(document.querySelector('.lj-hero')!.textContent).not.toContain('feito pelo Tucano')
    expect(document.querySelector('.lj-hero .lj-byline')?.textContent).toContain('Por Mari')
    await click(button('Adicionar Bia'))
    expect(toggle()?.getAttribute('aria-checked')).toBe('false')
    await click(toggle()!)
    expect(toggle()?.getAttribute('aria-checked')).toBe('true')
    await click(button('Adicionar Bia', document.querySelector('.lj-review__foot')!))
    expect(addFromStore).toHaveBeenCalledWith('agenda', undefined, true)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('shows the author’s networks on the item’s page only, by handle', async () => {
    setStore([fromData({ ...community, authorLinks: { instagram: 'mari.faz', github: 'mari' } })])
    await draw(<StorePage />)
    expect(document.querySelector('.lj-card .lj-social')).toBeNull() // the card opens the item: no links inside it
    await draw(<StorePage item="agenda" />)
    expect(all('.lj-hero .lj-social').map((b) => b.getAttribute('aria-label'))).toEqual(['Mari no Instagram', 'Mari no GitHub'])
  })

  it('reports an item without signing in', async () => {
    setStore([fromData(community)])
    rpc.mockResolvedValue(undefined)
    await draw(<StorePage item="agenda" />)
    await click(button('Denunciar'))
    expect(button('Enviar denúncia').disabled).toBe(true)
    await typeIn(document.querySelector('textarea')!, 'Confira o texto.')
    await click(button('Enviar denúncia'))
    expect(rpc).toHaveBeenCalledExactlyOnceWith('storeReport', { slug: 'agenda', reason: 'Confira o texto.' })
    expect(document.querySelector('[role=dialog]')).toBeNull()
  })

  it('starts with only my own agents and catches secrets before a new submission leaves', async () => {
    rpc.mockResolvedValueOnce({ account: { email: 'ana@example.org', name: 'Ana', admin: false }, tucanos: [], linked: true })
    await draw(<StorePage />)
    const a = { id: 'local', handle: 'bia', name: 'Bia', color: 'sky', role: 'Agenda', instructions: 'password=123456789', grants: {}, archived: false, owner: 'ana' } as State['agents'][number]
    fake.agents = [a, { ...a, id: 'other', owner: 'other' }, { ...a, id: 'archived', archived: true }]
    // Publishing is in sight, by the title: no menu to open.
    await click(button('Publicar na Loja'))
    const boxes = all('input[type=checkbox]') as HTMLInputElement[]
    expect(boxes).toHaveLength(1)
    boxes[0]!.checked = true
    await click(boxes[0]!)
    await click(button('Continuar'))
    const fill = async (label: string, value: string): Promise<void> => {
      const field = all('label').find((el) => el.textContent?.includes(label))!
      await typeIn(field.querySelector<HTMLInputElement | HTMLTextAreaElement>('input,textarea')!, value)
    }
    await fill('Chamada', 'Organize o dia')
    await fill('Resumo', 'Sua agenda.')
    await fill('Como funciona', 'Reúne compromissos.')
    await fill('O que faz', 'Lembra compromissos.')
    await click(document.querySelector('.lj-swatches .lj-t-rose')!)
    expect(document.querySelector('.lj-live .lj-card .lj-t-rose')).toBeTruthy()
    expect(document.querySelector('.lj-live .lj-card h3')?.textContent).toBe('Bia') // an agent's card is named by the agent
    expect(document.querySelector('.lj-live .lj-card p')?.textContent).toBeTruthy()
    expect(document.querySelector('.lj-live .lj-byline')?.textContent).toContain('Por Ana')
    expect(document.querySelector('.lj-live .lj-hero .lj-cover__text')?.textContent).toBe('Reúne compromissos.')
    expect(document.querySelector('.lj-live button')).toBeNull()
    await submit()
    expect(document.querySelector('[role=alert]')?.textContent).toContain('senha')
    expect(button('Enviar pra revisão').disabled).toBe(true)
    expect(rpc).toHaveBeenCalledTimes(1)
  })

  it('signs in with a leading zero before publishing', async () => {
    signedIn.now = false
    rpc.mockResolvedValueOnce(null).mockResolvedValueOnce(undefined).mockResolvedValueOnce({ email: 'ana@example.org', name: 'Ana', admin: false })
    await draw(<StorePage />)
    await click(button('Publicar na Loja'))
    await typeIn(document.querySelector('input')!, 'ana@example.org')
    await submit()
    expect(rpc).toHaveBeenCalledWith('accountCode', { email: 'ana@example.org', lang: 'pt' })
    await typeIn(document.querySelector('input')!, '001234')
    expect(all('.lj-code span').map((box) => box.textContent)).toEqual(['0', '0', '1', '2', '3', '4'])
    await typeIn(document.querySelectorAll('input')[1]!, 'Ana')
    await submit()
    expect(rpc).toHaveBeenCalledWith('accountEnter', { email: 'ana@example.org', code: '001234', name: 'Ana', lang: 'pt' })
    expect(document.querySelector('.lj-publish')).not.toBeNull()
  })

  it('shows "Minhas" as the Loja itself: the rejection, then a replacement under the same slug, agreed to the rules', async () => {
    const { slug, data, category, lang, kind } = community
    const previous = { slug, data, category, lang, kind }
    const mine = [{ slug, kind, installs: 0, removed_at: null, approved_version: null, previous, versions: [{ version: 1, title: 'Agenda', id: 'v1', status: 'rejected', note: 'Detalhe a rotina.' }] }]
    signedIn.now = true
    rpc.mockResolvedValueOnce(mine)
    await draw(<StorePage tab="mine" />)
    expect(all('[role="tab"]').map((t) => t.textContent)).toContain('Minhas1')
    expect(document.body.textContent).toContain('RecusadoDetalhe a rotina.')
    rpc.mockResolvedValueOnce({ account: { email: 'ana@example.org', name: 'Ana', admin: false }, tucanos: [], linked: true })
      .mockResolvedValueOnce({ slug, status: 'pending', version: 2 })
      .mockResolvedValueOnce(mine)
    await click(button('Enviar nova versão'))
    expect(document.querySelector('input')!.value).toBe('Agenda')
    await submit()
    expect(document.querySelector('.lj-preview')!.textContent).toContain('Confira a agenda inteira.')
    expect(document.querySelector('.lj-preview')!.textContent).toContain('Liste os compromissos de hoje.')
    expect(document.querySelector('.lj-official')).toBeNull() // only a reviewer may publish as Tucano
    // Nothing goes before the rules are agreed to; they open right there.
    expect(button('Enviar pra revisão').disabled).toBe(true)
    await click(button('Ler as regras'))
    expect(document.querySelector('.lj-agree .lj-rules')!.textContent).toContain('O agente faz o que a página dele diz.')
    const agree = document.querySelector<HTMLInputElement>('.lj-agree input[type=checkbox]')!
    agree.checked = true
    await click(agree)
    await click(button('Enviar pra revisão'))
    expect(rpc).toHaveBeenCalledWith('storePublish', { submission: previous })
    expect(document.body.textContent).toContain('A versão 2 foi pra revisão.')
    await click(button('Minhas publicações'))
    expect(navigate).toHaveBeenLastCalledWith({ kind: 'store', tab: 'mine' })
    expect(rpc).toHaveBeenLastCalledWith('storeMine') // the shelf asks again, with the new version in review
  })
})
