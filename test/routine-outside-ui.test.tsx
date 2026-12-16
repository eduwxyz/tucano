// A routine started by a call, and who calls it (RoutineOutside.tsx): in its card, the address, what it
// takes, changing the secret or the address, and the last calls; "Receber da internet" when it only
// takes calls from this machine, which asks where they come from first; and the step left in the
// service ("Falta um passo no GitHub"), with the secret made here shown once or the field for the one
// the service gives, until the first call arrives. Someone who may not change the routine only sees
// it. The core is a stand-in that keeps the routine as the real one would.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HookOutside, Routine, RoutineCalls } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: true }) })
Object.assign(document, { oninput: null }) // React checks for it before it listens for typing

const URL_ = 'https://ana.example.com/gatilho/xxxxxxxxxxxxxxxxxxxxxxxx'
let fake: State
let calls: RoutineCalls = { calls: [], waited: 0 }
const outside = (): HookOutside | undefined => {
  const t = fake.routines[0]!.trigger
  return t?.kind === 'webhook' ? t.outside : undefined
}
const setOutside = (o: HookOutside | undefined): void => {
  const r = fake.routines[0]!
  fake = { ...fake, routines: [{ ...r, trigger: { kind: 'webhook', token: 'local-token', ...(o ? { outside: o } : {}) } }] }
}
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return {
    ...real,
    useStore: <T,>(select: (s: State) => T): T => select(fake),
    routineCalls: vi.fn(async () => calls),
    routineOutside: vi.fn(async (_id: string, on: boolean, service?: HookOutside['service']) => {
      const o = outside()
      setOutside(on ? { ...(o ?? { id: 'x'.repeat(24), url: URL_, via: 'server' }), pausedAt: undefined, ...(service ? { service } : {}) } : undefined)
      return fake.routines[0]
    }),
    routineNewAddress: vi.fn(async () => fake.routines[0]),
    routineHookSecret: vi.fn(async (_id: string, check: HookOutside['check'] | null, secret?: string) => {
      setOutside({ ...outside()!, check: check ?? undefined })
      return { routine: fake.routines[0], ...(check && !secret && (check === 'github' || check === 'bearer') ? { secret: 'gerada-aqui' } : {}) }
    }),
    toast: vi.fn()
  }
})
const store = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { RoutineOutside, OutsideSetup, applySource } = await import('../src/renderer/src/components/RoutineOutside')

const AT = new Date(2026, 11, 3, 14, 5).getTime()
const routine = (o?: Partial<HookOutside>): Routine => ({
  id: 'r1',
  name: 'GitHub ao vivo',
  agentId: 'a1',
  conversationId: 'd1',
  prompt: 'x',
  schedule: { days: [], time: '' },
  trigger: { kind: 'webhook', token: 'local-token', ...(o ? { outside: { id: 'x'.repeat(24), url: URL_, via: 'server', ...o } } : {}) } as Routine['trigger'],
  enabled: true,
  createdAt: 0
})

let root: Root
beforeEach(() => {
  calls = { calls: [], waited: 0 }
  fake = { ...store.getState(), routines: [routine()] } as State
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.useRealTimers()
  vi.clearAllMocks()
})
const text = (): string => document.body.textContent ?? ''
const card = async (o?: Partial<HookOutside>, mayChange = true): Promise<void> => {
  fake = { ...fake, routines: [routine(o)] }
  await act(async () => root.render(<RoutineOutside r={fake.routines[0]!} mayChange={mayChange} />))
  await act(async () => {})
}
const click = async (label: string): Promise<void> => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === label || x.querySelector('strong')?.textContent === label)
  if (!b) throw new Error(`no button ${label}`)
  await act(async () => b.dispatchEvent(new window.Event('click', { bubbles: true })))
  await act(async () => {})
}
const type = async (value: string): Promise<void> => {
  const input = document.querySelector('input')!
  let proto = Object.getPrototypeOf(input)
  let set: ((v: string) => void) | undefined
  while (proto && !set) (set = Object.getOwnPropertyDescriptor(proto, 'value')?.set), (proto = Object.getPrototypeOf(proto))
  await act(async () => {
    set!.call(input, value)
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}

describe('a routine called from outside', () => {
  it('only from this machine: says so, and "Receber da internet" asks where from, then shows the step in GitHub', async () => {
    await card()
    expect(text()).toContain('Só recebe chamadas deste computador.')
    expect(document.querySelector('code')).toBeNull()
    expect(store.routineCalls).not.toHaveBeenCalled()
    await click('Receber da internet')
    expect(text()).toContain('De onde vem a chamada?')
    expect(text()).not.toContain('Só deste computador') // it's that already
    expect((document.querySelector('.btn--primary') as HTMLButtonElement).disabled).toBe(true)
    await click('GitHub')
    expect(text()).toContain('o endereço e o segredo pra colar no GitHub')
    await click('Continuar')
    expect(store.routineOutside).toHaveBeenCalledWith('r1', true, undefined)
    expect(store.routineHookSecret).toHaveBeenCalledWith('r1', 'github')
    expect(text()).toContain('Falta um passo no GitHub')
    expect(text()).toContain('Settings › Webhooks › Add webhook')
    expect(text()).toContain(URL_)
    expect(text()).toContain('gerada-aqui')
    expect(text()).toContain('O Tucano gerou esse segredo. Ele só aparece agora.')
    expect(text()).toContain('Esperando a primeira chamada do GitHub…')
  })

  it('GitHub, set: what it takes, the address, the last calls, and changing the address', async () => {
    calls = {
      calls: [
        { at: AT, result: 'fired', from: 'GitHub · issues', ip: '203.0.113.9' },
        { at: AT - 60_000, result: 'refused', from: 'GitHub · ping', waited: true }
      ],
      waited: 1,
      online: false
    }
    await card({ check: 'github' })
    expect(text()).toContain('Só aceita chamadas assinadas pelo GitHub.')
    expect(document.querySelector('code')?.textContent).toBe(URL_)
    expect(text()).not.toContain('local-token')
    expect(text()).toContain('as chamadas esperam até 24 h') // its line is down
    expect(text()).toContain('1 chamada esperou o computador voltar.')
    expect(text()).toContain('Recusada: sem o segredo certo')
    expect(text()).toContain('GitHub · ping · esperou o computador')
    expect(text()).toContain('Ver o passo no GitHub')
    await click('Trocar endereço')
    expect(text()).toContain('O endereço atual para de funcionar na hora. Trocar?')
    await click('Trocar')
    expect(store.routineNewAddress).toHaveBeenCalledWith('r1')
  })

  it('a new GitHub secret is asked first, then made here and shown in the step', async () => {
    await card({ check: 'github' })
    await click('Trocar o segredo')
    expect(text()).toContain('O segredo atual para de valer na hora')
    expect(store.routineHookSecret).not.toHaveBeenCalled()
    await click('Trocar')
    expect(store.routineHookSecret).toHaveBeenCalledWith('r1', 'github')
    expect(text()).toContain('Falta um passo no GitHub')
    expect(text()).toContain('gerada-aqui')
    await click('Já tem um segredo? Usar o seu')
    await type('o-meu-segredo')
    await click('Salvar')
    expect(store.routineHookSecret).toHaveBeenLastCalledWith('r1', 'github', 'o-meu-segredo')
  })

  it('Stripe before its secret: one step left, and the step asks to paste what Stripe gives', async () => {
    await card({ service: 'stripe' })
    expect(text()).toContain('Falta um passo: até salvar o segredo, o endereço não aceita nenhuma chamada.')
    expect(text()).not.toContain('Trocar o segredo')
    await click('Terminar')
    expect(text()).toContain('Falta um passo no Stripe')
    expect(text()).toContain('Endpoint URL')
    expect(text()).toContain('Até salvar o segredo, o endereço não aceita nenhuma chamada.')
    expect(text()).not.toContain('Esperando a primeira chamada')
    await type('whsec_abc')
    await click('Salvar')
    expect(store.routineHookSecret).toHaveBeenCalledWith('r1', 'stripe', 'whsec_abc')
  })

  it('Linear before its secret: one step left in Linear, its own steps, and the signing secret pasted', async () => {
    await card({ service: 'linear' })
    await click('Terminar')
    expect(text()).toContain('Falta um passo no Linear')
    expect(text()).toContain('Settings › API')
    expect(text()).toContain('Signing secret da página do webhook')
    expect(text()).not.toContain('Endpoint URL')
    await type('lin_wh_abc12345')
    await click('Salvar')
    expect(store.routineHookSecret).toHaveBeenCalledWith('r1', 'linear', 'lin_wh_abc12345')
    expect(text()).toContain('Crie ou mude uma issue no Linear pra testar')
  })

  it('stops receiving from the internet, after asking', async () => {
    await card({ check: 'bearer' })
    expect(text()).toContain('Só aceita chamadas com a senha no cabeçalho.')
    await click('Parar de receber da internet')
    expect(text()).toContain('O endereço some na hora, com o segredo.')
    await click('Parar')
    expect(store.routineOutside).toHaveBeenCalledWith('r1', false)
  })

  it('paused: says why, and turns back on', async () => {
    await card({ check: 'github', pausedAt: AT })
    expect(text()).toContain('chegaram chamadas demais de uma vez')
    await click('Ligar de novo')
    expect(store.routineOutside).toHaveBeenCalledWith('r1', true)
  })

  it('someone who may not change it sees the address and the calls, nothing to change', async () => {
    await card({ service: 'stripe' }, false)
    expect(document.querySelector('code')).not.toBeNull()
    expect(text()).not.toContain('Trocar endereço')
    expect(text()).not.toContain('Terminar')
    await card(undefined, false)
    expect(text()).toBe('')
  })
})

describe('the step left in the service', () => {
  const step = async (o: Partial<HookOutside>, made?: string): Promise<void> => {
    fake = { ...fake, routines: [routine(o)] }
    await act(async () => root.render(<OutsideSetup id="r1" made={made} created onDone={() => undefined} />))
    await act(async () => {})
  }

  it('a password for Zapier, n8n or a script: the header to copy, and how each one takes it', async () => {
    await step({ check: 'bearer' }, 'gerada-aqui')
    expect(text()).toContain('Rotina criada · GitHub ao vivo')
    expect(text()).toContain('Falta um passo no Zapier, n8n ou script')
    expect(text()).toContain('Authorization: Bearer gerada-aqui')
    expect(text()).toContain('Webhooks by Zapier › POST')
    await click('Script')
    expect(text()).toContain(`curl -H "Authorization: Bearer gerada-aqui" -d "o que aconteceu" ${URL_}`)
  })

  it('opened again later: the secret isn’t shown, and a new one can be made', async () => {
    await step({ check: 'github' })
    expect(text()).toContain('O segredo já está salvo no Tucano.')
    await click('Perdeu? Gerar outro')
    expect(store.routineHookSecret).toHaveBeenCalledWith('r1', 'github')
    expect(text()).toContain('gerada-aqui')
  })

  it('says so when the first call arrives, and when one comes without the right secret', async () => {
    vi.useFakeTimers()
    calls = { calls: [{ at: AT - 1000, result: 'fired', from: 'GitHub · push' }], waited: 0 } // from before: doesn't count
    await step({ check: 'github' }, 'gerada-aqui')
    expect(text()).toContain('Esperando a primeira chamada do GitHub…')
    calls = { calls: [{ at: AT, result: 'refused', from: 'GitHub · ping' }, ...calls.calls], waited: 0 }
    await act(async () => void vi.advanceTimersByTime(3000))
    await act(async () => {})
    expect(text()).toContain('Chegou uma chamada, mas sem o segredo certo.')
    expect(text()).toContain('Confira o Secret e o Content type (application/json).')
    calls = { calls: [{ at: AT + 1000, result: 'fired', from: 'GitHub · ping' }, ...calls.calls], waited: 0 }
    await act(async () => void vi.advanceTimersByTime(3000))
    await act(async () => {})
    expect(text()).toContain('O GitHub chamou e a assinatura bateu.')
    expect(text()).toContain('Concluir')
    expect(text()).not.toContain('Fazer depois')
  })
})

describe('applying where the calls come from', () => {
  it('turns the address on with the secret each kind needs, off for this machine, and leaves one that already fits', async () => {
    expect(await applySource(routine(), 'github')).toEqual({ made: 'gerada-aqui' })
    expect(store.routineOutside).toHaveBeenLastCalledWith('r1', true, undefined)
    vi.clearAllMocks()
    setOutside(undefined)
    expect(await applySource(routine(), 'stripe')).toEqual({})
    expect(store.routineOutside).toHaveBeenLastCalledWith('r1', true, 'stripe')
    expect(store.routineHookSecret).not.toHaveBeenCalled()
    vi.clearAllMocks()
    expect(await applySource(routine({ check: 'github' }), 'github')).toBeNull()
    expect(await applySource(routine({ service: 'stripe' }), 'stripe')).toBeNull()
    expect(store.routineOutside).not.toHaveBeenCalled()
    fake = { ...fake, routines: [routine({ check: 'github' })] }
    expect(await applySource(routine({ check: 'github' }), 'stripe')).toEqual({})
    expect(store.routineHookSecret).toHaveBeenCalledWith('r1', null) // the old secret goes
    expect(store.routineOutside).toHaveBeenLastCalledWith('r1', true, 'stripe')
    vi.clearAllMocks()
    setOutside(undefined)
    expect(await applySource(routine(), 'linear')).toEqual({})
    expect(store.routineOutside).toHaveBeenLastCalledWith('r1', true, 'linear')
    expect(store.routineHookSecret).not.toHaveBeenCalled() // pasted later, like Stripe's
    expect(await applySource(routine({ service: 'linear' }), 'linear')).toBeNull()
    expect(await applySource(routine({ check: 'github' }), 'local')).toBeNull()
    expect(store.routineOutside).toHaveBeenLastCalledWith('r1', false)
  })
})
