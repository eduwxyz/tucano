// The Agent models card's refresh control: its working state, cache invalidation and toast copy.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import { afterEach, beforeEach, expect, it, vi, type Mock } from 'vitest'
import type { Agent } from '../src/shared/types'
import type { ModelRefreshResult } from '../src/shared/rpc'
import { setLang } from '../src/shared/lang'

const { window, document } = parseHTML('<html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })
Object.assign(document, { oninput: null })

let refresh: Mock<(...args: unknown[]) => Promise<ModelRefreshResult>>
let toasts: Mock<(...args: unknown[]) => void>
let forget: Mock<() => void>
vi.mock('../src/renderer/src/store', () => ({
  useStore: (select: (s: unknown) => unknown) => select({ agents: [agent] }),
  amAdmin: () => true,
  setAgentModels: vi.fn(async () => 1),
  refreshModels: (...args: unknown[]) => refresh(...args),
  toast: (...args: unknown[]) => toasts(...args)
}))
vi.mock('../src/renderer/src/components/Harness', () => ({
  ModelPicker: () => <div className="model-picker"><select aria-label="Modelo" /></div>,
  EffortSelect: () => <select aria-label="Esforço" />,
  forgetEngineModels: () => forget()
}))
vi.mock('../src/renderer/src/components/ui', () => ({ AgentAvatar: () => null, Icon: () => null }))

const { createRoot } = await import('react-dom/client')
const { AgentModelsPanel } = await import('../src/renderer/src/components/AgentModelsPanel')
const agent = { id: 'a', name: 'Lia', handle: 'lia', modelId: 'sonnet' } as Agent
let root: ReturnType<typeof createRoot>
let release: (value: ModelRefreshResult) => void

beforeEach(async () => {
  setLang('en')
  refresh = vi.fn((...args: unknown[]) => { void args; return new Promise<ModelRefreshResult>((resolve) => { release = resolve }) })
  toasts = vi.fn((...args: unknown[]) => { void args })
  forget = vi.fn(() => {})
  root = createRoot(document.getElementById('root')!)
  await act(async () => root.render(<AgentModelsPanel />))
})
afterEach(async () => {
  setLang('pt')
  await act(async () => root.unmount())
})
const click = async (el: Element) => act(async () => { el.dispatchEvent(new window.Event('click', { bubbles: true })) })
const button = () => [...document.querySelectorAll('button')].find((b) => /Refresh Models|Atualizar modelos|Refreshing|Atualizando/.test(b.textContent ?? ''))!

it('puts a Refresh Models button at the top without changing the other page words', () => {
  const btn = button()
  expect(btn.textContent).toBe('Refresh Models')
  expect(btn.closest('.agent-models__top')).not.toBeNull()
  expect(btn.getAttribute('aria-busy')).toBe('false')
  expect(document.body.textContent).toContain('Change each agent’s model')
})

it('disables the button, sets aria-busy and changes the label while refreshing', async () => {
  const btn = button()
  await click(btn)
  expect(refresh).toHaveBeenCalledOnce()
  expect(btn.disabled).toBe(true)
  expect(btn.getAttribute('aria-busy')).toBe('true')
  expect(btn.textContent).toBe('Refreshing…')
  const again = button()
  await click(again)
  expect(refresh).toHaveBeenCalledOnce()
  await act(async () => release({ added: [], removed: [], errors: [] }))
  expect(btn.disabled).toBe(false)
  expect(btn.textContent).toBe('Refresh Models')
})

it('invalidates the model cache and sends one toast per group and kind', async () => {
  await click(button())
  await act(async () => release({
    added: [
      { engine: 'pi', prefix: 'anthropic', names: ['HungerG-free', 'claude-sonnet-4-5'] },
      { engine: 'pi', names: ['standalone'] }
    ],
    removed: [{ engine: 'pi', prefix: 'anthropic', names: ['claude-haiku-4-5'] }],
    errors: []
  }))
  expect(forget).toHaveBeenCalledOnce()
  expect(toasts.mock.calls.map((call) => call[0])).toEqual([
    'Pi · Anthropic new models: HungerG-free, claude-sonnet-4-5',
    'Pi new models: standalone',
    'Pi · Anthropic removed models: claude-haiku-4-5'
  ])
})

it('shows at most three short names and a count of the rest', async () => {
  await click(button())
  await act(async () => release({
    added: [{ engine: 'pi', prefix: 'anthropic', names: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }],
    removed: [],
    errors: []
  }))
  expect(toasts.mock.calls[0]![0]).toBe('Pi · Anthropic new models: a, b, c, +4 more')
})

it('makes one error toast naming the harness and keeps the success toasts', async () => {
  await click(button())
  await act(async () => release({
    added: [{ engine: 'pi', prefix: 'anthropic', names: ['HungerG-free'] }],
    removed: [],
    errors: [{ engine: 'opencode', message: 'list failed' }]
  }))
  expect(toasts.mock.calls.map((call) => call[0])).toEqual([
    'Pi · Anthropic new models: HungerG-free',
    'Couldn’t refresh models from OpenCode: list failed'
  ])
})

it('shows no toast when nothing changed', async () => {
  await click(button())
  await act(async () => release({ added: [], removed: [], errors: [] }))
  expect(toasts).not.toHaveBeenCalled()
  expect(forget).toHaveBeenCalledOnce()
})

it('uses the Portuguese labels and copy in pt-BR', async () => {
  setLang('pt')
  await act(async () => root.render(<AgentModelsPanel />))
  const btn = button()
  expect(btn.textContent).toBe('Atualizar modelos')
  await click(btn)
  expect(btn.textContent).toBe('Atualizando…')
  await act(async () => release({
    added: [{ engine: 'pi', prefix: 'anthropic', names: ['HungerG-free'] }],
    removed: [],
    errors: [{ engine: 'opencode', message: 'falhou' }]
  }))
  expect(toasts.mock.calls.map((call) => call[0])).toEqual([
    'Pi · Anthropic novos modelos: HungerG-free',
    'Não consegui atualizar os modelos do OpenCode: falhou'
  ])
})
