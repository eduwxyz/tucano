// "Receber de fora" on a routine started by a call (RoutineOutside.tsx): off, it offers the switch;
// on, the address to copy, "Trocar endereço", where the calls come from with its secret (the address
// takes none until one is saved), and the last calls with what came of each. Someone who may not change the routine only sees it.
// The core is a stand-in.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Routine, RoutineCalls } from '../src/shared/types'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: true }) })
Object.assign(document, { oninput: null }) // React checks for it before it listens for typing

let calls: RoutineCalls = { calls: [], waited: 0 }
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return {
    ...real,
    routineCalls: vi.fn(async () => calls),
    routineOutside: vi.fn(async (id: string) => ({ id })),
    routineNewAddress: vi.fn(async (id: string) => ({ id })),
    routineHookSecret: vi.fn(async () => ({ secret: 'gerada-aqui', routine: {} })),
    toast: vi.fn()
  }
})
const store = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { RoutineOutside } = await import('../src/renderer/src/components/RoutineOutside')

const AT = new Date(2026, 11, 3, 14, 5).getTime()
const routine = (outside?: object): Routine => ({ id: 'r1', name: 'Deploys', agentId: 'a1', conversationId: 'd1', prompt: 'x', schedule: { days: [], time: '' }, trigger: { kind: 'webhook', token: 'local-token', ...(outside ? { outside } : {}) } as Routine['trigger'], enabled: true, createdAt: 0 })

let root: Root
beforeEach(() => {
  calls = { calls: [], waited: 0 }
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})
const text = (): string => document.body.textContent ?? ''
const show = async (r: Routine, mayChange = true): Promise<void> => {
  await act(async () => root.render(<RoutineOutside r={r} mayChange={mayChange} />))
  await act(async () => {})
}
const click = async (label: string): Promise<void> => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent === label)
  if (!b) throw new Error(`no button ${label}`)
  await act(async () => b.dispatchEvent(new window.Event('click', { bubbles: true })))
  await act(async () => {})
}

describe('Receber de fora', () => {
  it('off: the switch and what it does, and no address', async () => {
    await show(routine())
    expect(text()).toContain('Receber de fora')
    expect(text()).toContain('Dá à rotina um endereço na internet')
    expect(document.querySelector('code')).toBeNull()
    expect(store.routineCalls).not.toHaveBeenCalled()
  })

  it('on: the address, the step left (where the calls come from, the service it saw picked), and the last calls', async () => {
    calls = {
      calls: [
        { at: AT, result: 'unset', from: 'GitHub · push', ip: '203.0.113.9' },
        { at: AT - 60_000, result: 'fired', from: 'GitHub · ping', waited: true }
      ],
      waited: 1,
      online: false
    }
    await show(routine({ id: 'x'.repeat(24), url: `https://tucano.sh/api/gatilho/${'x'.repeat(24)}`, via: 'relay', service: 'github' }))
    expect(document.querySelector('code')?.textContent).toBe(`https://tucano.sh/api/gatilho/${'x'.repeat(24)}`)
    expect(text()).not.toContain('local-token')
    expect(text()).toContain('até salvar o segredo, o endereço não aceita nenhuma chamada. A última chamada veio do GitHub.')
    expect(text()).toContain('De onde vêm as chamadas?')
    expect(document.querySelector('[role=radio][aria-checked=true]')?.textContent).toBe('GitHub')
    expect(text()).toContain('cole o endereço em Payload URL e um segredo em Secret')
    expect(text()).not.toContain('as chamadas esperam até 24 h') // without a secret it isn't on the relay: not "offline"
    expect(text()).toContain('1 chamada esperou o computador voltar.')
    expect(text()).toContain('Recusada: falta salvar o segredo')
    expect(text()).toContain('GitHub · ping · esperou o computador')
    await click('Trocar endereço')
    expect(text()).toContain('O endereço atual para de funcionar na hora. Trocar?')
    await click('Trocar')
    expect(store.routineNewAddress).toHaveBeenCalledWith('r1')
  })

  it('a password in the header for Zapier, n8n or a script, shown once to copy', async () => {
    const o = { id: 'y'.repeat(24), url: 'https://ana.example.com/gatilho/yyy', via: 'server' }
    await show(routine(o))
    expect(document.querySelector('[role=radio][aria-checked=true]')).toBeNull()
    await click('Zapier, n8n ou script')
    await click('Gerar senha')
    expect(store.routineHookSecret).toHaveBeenCalledWith('r1', 'bearer')
    calls = { calls: [], waited: 0, online: false }
    await show(routine({ ...o, check: 'bearer' })) // the core's update
    expect(text()).toContain('Authorization: Bearer gerada-aqui')
    expect(text()).toContain('as chamadas esperam até 24 h') // on the relay now, and this computer's line is down
    expect(text()).toContain('Só aceita chamadas com a senha no cabeçalho.')
    expect(text()).not.toContain('Falta um passo')
    await click('Trocar o segredo')
    expect(store.routineHookSecret).toHaveBeenLastCalledWith('r1', null)
  })

  it('Stripe: paste its signing secret; GitHub: paste one or make one here', async () => {
    const o = { id: 'v'.repeat(24), url: 'https://ana.example.com/gatilho/vvv', via: 'server' }
    await show(routine(o))
    await click('Stripe')
    const input = document.querySelector('input')!
    let proto = Object.getPrototypeOf(input)
    let set: ((v: string) => void) | undefined
    while (proto && !set) (set = Object.getOwnPropertyDescriptor(proto, 'value')?.set), (proto = Object.getPrototypeOf(proto))
    await act(async () => {
      set!.call(input, 'whsec_abc')
      input.dispatchEvent(new window.Event('input', { bubbles: true }))
    })
    await click('Salvar')
    expect(store.routineHookSecret).toHaveBeenCalledWith('r1', 'stripe', 'whsec_abc')
    await click('GitHub')
    await click('Gerar um')
    expect(store.routineHookSecret).toHaveBeenLastCalledWith('r1', 'github')
    await show(routine({ ...o, check: 'github' }))
    expect(text()).toContain('Cole no campo Secret do GitHub. Ele aparece só agora:')
    expect(text()).toContain('gerada-aqui')
  })

  it('paused: says why, and turns back on', async () => {
    await show(routine({ id: 'z'.repeat(24), url: 'https://ana.example.com/gatilho/zzz', via: 'server', pausedAt: AT }))
    expect(text()).toContain('chegaram chamadas demais de uma vez')
    await click('Ligar de novo')
    expect(store.routineOutside).toHaveBeenCalledWith('r1', true)
  })

  it('someone who may not change it sees the address, and nothing to change', async () => {
    await show(routine({ id: 'w'.repeat(24), url: 'https://ana.example.com/gatilho/www', via: 'server', service: 'stripe' }), false)
    expect(document.querySelector('code')).not.toBeNull()
    expect(text()).not.toContain('Trocar endereço')
    expect(document.querySelector('input')).toBeNull()
  })
})
