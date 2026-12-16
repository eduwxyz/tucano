// Settings › Models › Accounts: each signed-in account gets "Set as primary", the primary one is marked
// and gets "Unset as primary". The button only changes the setting; nothing else runs.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Account, AccountEngine, Agent, Settings } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })
Object.assign(document, { oninput: null })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

let fake: State
const updateSettings = vi.fn()
const renameAccount = vi.fn(async (_id: string, _name: string) => {})
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return {
    ...real,
    useStore: <T,>(select: (s: State) => T): T => select(fake),
    updateSettings: (patch: Partial<Settings>) => updateSettings(patch),
    addAccount: vi.fn(),
    loginAccount: vi.fn(async () => ({ opened: true, command: '' })),
    renameAccount: (id: string, name: string) => renameAccount(id, name),
    removeAccount: vi.fn(async () => {})
  }
})
const { getState } = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { AccountsCard } = await import('../src/renderer/src/components/Harness')

const acc = (id: string, name: string, loggedIn: boolean, engine: AccountEngine = 'codex'): Account => ({ id, name, engine, loggedIn, detail: loggedIn ? 'Plus' : undefined })

let root: Root
const render = async (accounts: Account[], primaryAccounts: Settings['primaryAccounts'] = {}, agents: Agent[] = []): Promise<void> => {
  const base = getState()
  fake = { ...base, ready: true, platform: 'linux', agents, settings: { ...base.settings, accounts, primaryAccounts } } as State
  await act(async () => root.render(<AccountsCard />))
}
// The row of one account: the element whose text starts with its name, found by its strong label.
const row = (name: string): Element => {
  const strong = [...document.querySelectorAll('.accounts strong')].find((s) => s.textContent === name)
  return strong!.closest('.key-row') as Element
}
const button = (inRow: Element, label: string): HTMLButtonElement | undefined =>
  [...inRow.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement | undefined

beforeEach(() => {
  root = createRoot(document.getElementById('root')!)
  updateSettings.mockClear()
  renameAccount.mockClear()
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

describe('the primary login of Codex, on the accounts card', () => {
  it('offers "Set as primary" on a signed-in account and saves it as the primary of that harness', async () => {
    await render([acc('acc-work', 'Trabalho', true), acc('acc-pessoal', 'Pessoal', true)])
    const btn = button(row('Pessoal'), 'Definir como principal')
    expect(btn).toBeDefined()
    expect(btn!.disabled).toBe(false)
    await act(async () => btn!.click())
    expect(updateSettings).toHaveBeenCalledWith({ primaryAccounts: { codex: 'acc-pessoal' } })
  })

  it('marks the primary account and offers "Unset as primary" there, with no "Set as primary" on it', async () => {
    await render([acc('acc-work', 'Trabalho', true), acc('acc-pessoal', 'Pessoal', true)], { codex: 'acc-pessoal' })
    expect(row('Pessoal').textContent).toContain('Principal')
    expect(button(row('Pessoal'), 'Tirar da principal')).toBeDefined()
    expect(button(row('Pessoal'), 'Definir como principal')).toBeUndefined()
    expect(button(row('Trabalho'), 'Definir como principal')).toBeDefined()
  })

  it('unsets the primary: the setting goes back to no primary for that harness', async () => {
    await render([acc('acc-work', 'Trabalho', true), acc('acc-pessoal', 'Pessoal', true)], { codex: 'acc-pessoal' })
    await act(async () => button(row('Pessoal'), 'Tirar da principal')!.click())
    expect(updateSettings).toHaveBeenCalledWith({ primaryAccounts: {} })
  })

  it('does not offer "Set as primary" for an account that is not signed in', async () => {
    await render([acc('acc-work', 'Trabalho', true), acc('acc-novo', 'Novo', false)])
    const btn = button(row('Novo'), 'Definir como principal')
    expect(btn).toBeDefined()
    expect(btn!.disabled).toBe(true)
  })

  it('keeps the other harnesses untouched: a primary of Codex does not change Claude Code', async () => {
    await render([acc('acc-work', 'Trabalho', true), acc('acc-claude', 'Claude do trabalho', true, 'claude')], { codex: 'acc-work' })
    expect(button(row('Claude do trabalho'), 'Definir como principal')).toBeDefined()
  })

  const type = async (input: HTMLInputElement, value: string): Promise<void> => {
    let proto: object | null = Object.getPrototypeOf(input)
    let set: ((v: string) => void) | undefined
    while (proto && !set) (set = Object.getOwnPropertyDescriptor(proto, 'value')?.set), (proto = Object.getPrototypeOf(proto))
    await act(async () => {
      set!.call(input, value)
      input.dispatchEvent(new window.Event('input', { bubbles: true }))
    })
  }

  it('renames a connected account inline and trims whitespace', async () => {
    await render([acc('acc-work', 'Codex', true)])
    const r = row('Codex')
    await act(async () => button(r, 'Renomear')!.click())
    const input = r.querySelector('input.accounts__rename-input') as HTMLInputElement
    expect(input).toBeTruthy()
    expect(input.value).toBe('Codex')
    await type(input, '  Trabalho  ')
    await act(async () => button(r, 'Salvar')!.click())
    expect(renameAccount).toHaveBeenCalledWith('acc-work', 'Trabalho')
    expect(r.querySelector('input.accounts__rename-input')).toBeNull()
  })

  it('cancels renaming without calling renameAccount, and disables Save when blank', async () => {
    await render([acc('acc-work', 'Trabalho', true)])
    const r = row('Trabalho')
    await act(async () => button(r, 'Renomear')!.click())
    const input = r.querySelector('input.accounts__rename-input') as HTMLInputElement
    await type(input, '   ')
    expect(button(r, 'Salvar')!.disabled).toBe(true)
    await act(async () => button(r, 'Cancelar')!.click())
    expect(renameAccount).not.toHaveBeenCalled()
    expect(r.querySelector('input.accounts__rename-input')).toBeNull()
  })

  it('shows which non-archived agents are pinned to an account', async () => {
    const mk = (id: string, name: string, extra: Partial<Agent> = {}): Agent => ({
      id, name, handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low',
      limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, ...extra
    })
    await render(
      [acc('acc-work', 'Trabalho', true, 'claude'), acc('acc-pessoal', 'Pessoal', true, 'claude')],
      {},
      [
        mk('a1', 'Bia', { accountId: 'acc-work' }),
        mk('a2', 'Léo', { fallbackAccountId: 'acc-work' }),
        mk('a3', 'Antigo', { accountId: 'acc-work', archived: true })
      ]
    )
    expect(row('Trabalho').textContent).toContain('Usada por Bia, Léo')
    expect(row('Trabalho').textContent).not.toContain('Antigo')
    expect(row('Pessoal').textContent).not.toContain('Usada por')
  })
})
