// The routine form for one started by a call: "Quando um serviço chamar" asks where the calls come
// from, and creating it with a service on the internet turns the same window into the step left in
// that service (the address and the secret made here); with "Só deste computador" it just closes.
// The core is a stand-in that keeps the routine as the real one would.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, HookOutside, Routine } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: true }) })
Object.assign(document, { oninput: null })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

const URL_ = 'https://ana.example.com/gatilho/xxxxxxxxxxxxxxxxxxxxxxxx'
let fake: State
const keep = (r: Routine): Routine => ((fake = { ...fake, routines: [r] }), r)
const withOutside = (o: HookOutside | undefined): Routine => {
  const r = fake.routines[0]!
  return keep({ ...r, trigger: { kind: 'webhook', token: 'tok', ...(o ? { outside: o } : {}) } })
}
const outside = (): HookOutside | undefined => {
  const t = fake.routines[0]?.trigger
  return t?.kind === 'webhook' ? t.outside : undefined
}
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return {
    ...real,
    useStore: <T,>(select: (s: State) => T): T => select(fake),
    saveRoutine: vi.fn(async (r: Routine) => keep({ ...r, id: 'r1', createdAt: 1, trigger: r.trigger?.kind === 'webhook' ? { kind: 'webhook', token: 'tok' } : r.trigger })),
    dmWith: vi.fn(async () => 'd1'),
    navigate: vi.fn(),
    routineCalls: vi.fn(async () => ({ calls: [], waited: 0 })),
    routineOutside: vi.fn(async (_id: string, on: boolean, service?: HookOutside['service']) => withOutside(on ? { id: 'x'.repeat(24), url: URL_, via: 'server', ...(service ? { service } : {}) } : undefined)),
    routineHookSecret: vi.fn(async (_id: string, check: HookOutside['check'] | null) => ({ routine: withOutside({ ...outside()!, check: check ?? undefined }), ...(check === 'github' || check === 'bearer' ? { secret: 'gerado-aqui' } : {}) }))
  }
})
const store = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { RoutinesPage } = await import('../src/renderer/src/components/Routines')

const lia: Agent = { id: 'a1', name: 'Lia', handle: 'lia', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false }

let root: Root
beforeEach(() => {
  fake = { ...store.getState(), ready: true, agents: [lia], conversations: [{ id: 'd1', kind: 'dm', name: 'a1', members: ['a1'] }], routines: [], messages: {}, connectors: [] } as State
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

const text = (): string => document.body.textContent ?? ''
const button = (name: RegExp): HTMLButtonElement => {
  const b = [...document.querySelectorAll('button')].find((x) => name.test((x.textContent ?? '').trim()) || name.test(x.querySelector('strong')?.textContent ?? ''))
  if (!b) throw new Error(`no button ${name}: ${[...document.querySelectorAll('button')].map((x) => x.textContent).join(' | ')}`)
  return b as HTMLButtonElement
}
const click = async (b: Element): Promise<void> => {
  await act(async () => void b.dispatchEvent(new window.Event('click', { bubbles: true })))
  await act(async () => new Promise((r) => setTimeout(r, 10)))
}
const type = async (input: Element, value: string): Promise<void> => {
  if (input.tagName === 'INPUT' && !input.getAttribute('type')) input.setAttribute('type', 'text')
  let proto: object | null = Object.getPrototypeOf(input)
  let set: ((v: string) => void) | undefined
  while (proto && !set) (set = Object.getOwnPropertyDescriptor(proto, 'value')?.set), (proto = Object.getPrototypeOf(proto))
  await act(async () => {
    set!.call(input, value)
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}
const startCalled = async (): Promise<void> => {
  await act(async () => root.render(<RoutinesPage />))
  await click(button(/Nova rotina/))
  await type(document.querySelector('.routine-form input')!, 'GitHub ao vivo')
  await type(document.querySelector('.routine-form textarea')!, 'Faça a triagem.')
  await click(button(/^Quando um serviço chamar$/))
}

describe('a new routine started by a call', () => {
  it('asks where the calls come from before it can be created', async () => {
    await startCalled()
    expect(text()).toContain('De onde vem a chamada?')
    for (const s of ['GitHub', 'Stripe', 'Zapier, n8n ou um script', 'Outro serviço', 'Só deste computador']) expect(text()).toContain(s)
    expect(button(/^Criar rotina$/).disabled).toBe(true)
    await click(button(/^GitHub$/))
    expect(text()).toContain('Depois de criar, o Tucano mostra o endereço e o segredo pra colar no GitHub.')
    expect(button(/^Criar rotina$/).disabled).toBe(false)
  })

  it('from GitHub: created with its address and a secret made here, then the step left in GitHub', async () => {
    await startCalled()
    await click(button(/^GitHub$/))
    await click(button(/^Criar rotina$/))
    expect(store.saveRoutine).toHaveBeenCalledWith(expect.objectContaining({ name: 'GitHub ao vivo', trigger: { kind: 'webhook', token: '', includeHistory: false } }))
    expect(store.routineOutside).toHaveBeenCalledWith('r1', true, undefined)
    expect(store.routineHookSecret).toHaveBeenCalledWith('r1', 'github')
    expect(text()).toContain('Rotina criada · GitHub ao vivo')
    expect(text()).toContain('Falta um passo no GitHub')
    expect(text()).toContain(URL_)
    expect(text()).toContain('gerado-aqui')
    expect(text()).not.toContain('De onde vem a chamada?')
  })

  it('from Stripe: the address on, its secret to paste in the step', async () => {
    await startCalled()
    await click(button(/^Stripe$/))
    expect(text()).toContain('você cola aqui o segredo que ele der')
    await click(button(/^Criar rotina$/))
    expect(store.routineOutside).toHaveBeenCalledWith('r1', true, 'stripe')
    expect(store.routineHookSecret).not.toHaveBeenCalled()
    expect(text()).toContain('Falta um passo no Stripe')
    expect(document.querySelector('.hook-set input')).not.toBeNull()
  })

  it('only from this computer: the local address, nothing on the internet, and it closes', async () => {
    await startCalled()
    await click(button(/^Só deste computador$/))
    expect(text()).toContain('curl -d')
    const history = document.querySelector('[role="switch"][aria-label="Incluir histórico da conversa"]')!
    expect(history.getAttribute('aria-checked')).toBe('false')
    await click(history)
    await click(button(/^Criar rotina$/))
    expect(store.saveRoutine).toHaveBeenCalledWith(expect.objectContaining({ trigger: { kind: 'webhook', token: '', includeHistory: true } }))
    expect(store.routineOutside).not.toHaveBeenCalled()
    expect(document.querySelector('.routine-form')).toBeNull()
  })
})

describe('a new routine that runs when its conversation goes quiet', () => {
  it('asks for how long, says its brakes, and is created with no schedule to fill', async () => {
    await act(async () => root.render(<RoutinesPage />))
    await click(button(/Nova rotina/))
    await type(document.querySelector('.routine-form input')!, 'Seguir a missão')
    await type(document.querySelector('.routine-form textarea')!, 'Continue a missão.')
    const history = () => document.querySelector('[role="switch"][aria-label="Incluir histórico da conversa"]')
    expect(history()).toBeNull()
    await click(button(/^Quando aparece algo novo$/))
    expect(history()?.getAttribute('aria-checked')).toBe('false')
    await click(button(/^Quando a conversa parar$/))
    expect(history()).toBeNull()
    expect(text()).toContain('Parada por')
    expect(text()).toContain('Ela para depois de 3 rodadas seguidas sem nada andar, e roda no máximo 48 vezes por dia.')
    expect(text()).toContain('Ela olha a conversa onde posta.')
    expect(text()).not.toContain('Dias')
    await click(button(/^Criar rotina$/))
    expect(store.saveRoutine).toHaveBeenCalledWith(expect.objectContaining({ name: 'Seguir a missão', trigger: { kind: 'quiet', minutes: 30 } }))
    expect(document.querySelector('.routine-form')).toBeNull()
  })
})
