// Red contract for the Settings › Agents card: a switch, a masked token and an honest state.
import { readFileSync } from 'node:fs'
import { parseHTML } from 'linkedom'
import { act, type ReactNode } from 'react'
import { beforeEach, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import { settingsStructure, settingsTabStructure } from '../src/renderer/src/settings-structure'
const { window, document } = parseHTML('<html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })

let state = 'connected'
let enabled: boolean | undefined = true
let availableItems = ['DB password', 'API key']
const save = vi.fn(async (_input: unknown) => ({ hint: '••••89ab' }))
const check = vi.fn(async () => ({ id: 'c1', enabled: true, vault: 'Personal', hint: '••••89ab', state, updatedAt: 1 }))
const updateSettings = vi.fn()
vi.mock('../src/renderer/src/store', () => ({
  amAdmin: () => true,
  useStore: (select: (s: unknown) => unknown) => select({ settings: { protonPass: enabled }, people: [{ id: 'owner', role: 'owner' }], you: 'owner' }),
  updateSettings: (patch: unknown) => updateSettings(patch),
  protonPass: async () => ({ id: 'c1', enabled, vault: 'Personal', hint: '••••89ab', state, updatedAt: 1 }),
  checkProtonPass: () => check(),
  saveProtonPass: (input: unknown) => save(input)
}))
vi.mock('../src/renderer/src/components/Pages', () => ({
  Card: ({ title, children }: { title: string; children: ReactNode }) => <section><h2>{title}</h2>{children}</section>,
  Field: ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => <label>{label}{hint}<span>{hint}</span>{children}</label>,
  Toggle: ({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) => <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
}))
vi.mock('../src/renderer/src/components/ui', () => ({ Icon: () => null }))

const { createRoot } = await import('react-dom/client')
const { ProtonPassCard } = await import('../src/renderer/src/components/ProtonPassCard')
let root: ReturnType<typeof createRoot>
const render = async () => { root = createRoot(document.getElementById('root')!); await act(async () => root.render(<ProtonPassCard />)) }
const text = () => document.body.textContent ?? ''
const type = async (input: Element, value: string): Promise<void> => {
  if (input.tagName === 'INPUT' && !input.getAttribute('type')) input.setAttribute('type', 'text')
  let proto: object | null = Object.getPrototypeOf(input)
  let setter: ((v: string) => void) | undefined
  while (proto && !setter) (setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set), (proto = Object.getPrototypeOf(proto))
  await act(async () => { setter!.call(input, value); input.dispatchEvent(new window.Event('input', { bubbles: true })) })
}

beforeEach(() => { state = 'connected'; enabled = true; availableItems = ['DB password', 'API key']; save.mockClear(); check.mockClear(); updateSettings.mockClear(); setLang('en') })

it('shows the switch, the masked token and the connection state in English', async () => {
  await render()
  await act(async () => {})
  expect(text()).toContain('Proton Pass')
  expect(text()).toContain('Connected')
  expect(text()).toContain('••••89ab')
  expect(text()).not.toContain('pst_fake')
  expect(document.querySelector('input[type="checkbox"]')).not.toBeNull()
  await act(async () => root.unmount())
})

it('a missing CLI shows the disconnected state and a way to install it', async () => {
  state = 'cli-missing'
  await render()
  await act(async () => {})
  expect(text()).toContain('Proton Pass not connected')
  expect(text()).toContain('Install pass-cli')
  expect(document.querySelector('a[href="https://protonpass.github.io/pass-cli/"]')).not.toBeNull()
  await act(async () => root.unmount())
})

it('saving a replacement token goes to the encrypted store, not into the page', async () => {
  await render()
  await act(async () => {})
  const password = document.querySelector('input[type="password"]')!
  await type(password, 'pst_new_fake_token_abcdefgh::KEY')
  await act(async () => { document.querySelector('form')!.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })) })
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ token: 'pst_new_fake_token_abcdefgh::KEY' }))
  expect(text()).not.toContain('pst_new_fake_token_abcdefgh')
  await act(async () => root.unmount())
})

it('writes the Portuguese state text too', async () => {
  setLang('pt')
  state = 'cli-missing'
  await render()
  await act(async () => {})
  expect(text()).toContain('Proton Pass não conectado')
  await act(async () => root.unmount())
})

it('has no approved-items input or comma hint in English', async () => {
  setLang('en')
  await render()
  await act(async () => {})
  const page = text()
  expect(page).not.toContain('Items granted to the token')
  expect(page).not.toContain('Itens liberados para o token')
  expect(page).not.toContain('Separate titles with commas')
  expect(document.querySelector('input[placeholder="DB password, API key"]')).toBeNull()
  await act(async () => root.unmount())
})

it('has no approved-items input or comma hint in Portuguese', async () => {
  setLang('pt')
  await render()
  await act(async () => {})
  const page = text()
  expect(page).not.toContain('Itens liberados para o token')
  expect(page).not.toContain('Separe os títulos por vírgula')
  expect(document.querySelector('input[placeholder="DB password, API key"]')).toBeNull()
  await act(async () => root.unmount())
})

it('renders no item list or titles in English even with more than 1000 CLI items', async () => {
  availableItems = Array.from({ length: 1200 }, (_, i) => `Bulk item ${i}`)
  setLang('en')
  await render()
  await act(async () => {})
  const page = text()
  expect(page).not.toContain('Items in this vault')
  expect(page).not.toContain('Itens neste cofre')
  expect(page).not.toContain('Itens disponíveis para o Cofre')
  expect(page).not.toContain('Listed by pass-cli')
  expect(page).not.toContain('No items listed by pass-cli')
  expect(page).not.toContain('Bulk item 0')
  expect(page).not.toContain('Bulk item 1199')
  expect(document.querySelector('ul')).toBeNull()
  expect(document.querySelector('input[placeholder="DB password, API key"]')).toBeNull()
  await act(async () => root.unmount())
})

it('renders no item list or titles in Portuguese with a large CLI list', async () => {
  availableItems = Array.from({ length: 1200 }, (_, i) => `Bulk item ${i}`)
  setLang('pt')
  await render()
  await act(async () => {})
  const page = text()
  expect(page).not.toContain('Itens neste cofre')
  expect(page).not.toContain('Itens disponíveis para o Cofre')
  expect(page).not.toContain('Listados pelo pass-cli')
  expect(page).not.toContain('Nenhum item listado pelo pass-cli')
  expect(page).not.toContain('Bulk item 1199')
  expect(document.querySelector('ul')).toBeNull()
  await act(async () => root.unmount())
})

it('turns the switch on when the setting is unset, like the core', async () => {
  enabled = undefined
  await render()
  await act(async () => {})
  expect((document.querySelector('input[type="checkbox"]') as HTMLInputElement).checked).toBe(true)
  await act(async () => root.unmount())
})

it('checks the CLI on load instead of believing a saved token', async () => {
  await render()
  await act(async () => {})
  expect(check).toHaveBeenCalledTimes(1)
  await act(async () => root.unmount())
})

it('names a refused token without calling it connected or blaming the CLI', async () => {
  state = 'expired'
  await render()
  await act(async () => {})
  expect(text()).toContain('the token was refused or expired')
  expect(text()).not.toContain('Connected')
  expect(text()).not.toContain('pass-cli is not installed')
  await act(async () => root.unmount())
})

it('renders the Proton Pass section after Browser, matching the Agents heading order', () => {
  const access = { admin: true, owner: true, team: true, servers: true, protonPass: true } as never
  const expected = settingsTabStructure('agentes', settingsStructure(access))
    .map(section => section.id as string)
    .filter(id => ['agents-browser', 'agents-proton-pass'].includes(id))
  expect(expected).toEqual(['agents-browser', 'agents-proton-pass'])
  const source = readFileSync(new URL('../src/renderer/src/components/Pages.tsx', import.meta.url), 'utf8')
  const anchors = [...source.matchAll(/<SectionAnchor id="(agents-[^"]+)"/g)].map(match => match[1]!)
  expect(anchors.filter(id => expected.includes(id))).toEqual(expected)
})
