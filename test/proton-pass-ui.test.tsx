// Red contract for the Settings › Agents card: a switch, a masked token and an honest state.
import { parseHTML } from 'linkedom'
import { act, type ReactNode } from 'react'
import { beforeEach, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
const { window, document } = parseHTML('<html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })

let state = 'connected'
let enabled = true
const save = vi.fn(async (_input: unknown) => ({ hint: '••••89ab' }))
const updateSettings = vi.fn()
vi.mock('../src/renderer/src/store', () => ({
  useStore: (select: (s: unknown) => unknown) => select({ settings: { protonPass: enabled } }),
  updateSettings: (patch: unknown) => updateSettings(patch),
  protonPass: async () => ({ id: 'c1', enabled, vault: 'Personal', items: ['DB password'], hint: '••••89ab', state, updatedAt: 1 }),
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

beforeEach(() => { state = 'connected'; enabled = true; save.mockClear(); updateSettings.mockClear(); setLang('en') })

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

it('removes the dead example field and names granted titles in English', async () => {
  setLang('en')
  await render()
  await act(async () => {})
  const page = text()
  expect(page).not.toContain('Example item')
  expect(page).not.toContain('Each item granted in the Vault becomes a separate entry.')
  expect(page).toContain('Items granted to the token')
  expect(page).toContain('Use the exact titles you allowed in Proton Pass. Separate titles with commas. Anything outside this list is not read.')
  expect([...document.querySelectorAll('label')].some((el) => (el.textContent ?? '').includes('Items granted to the token'))).toBe(true)
  await act(async () => root.unmount())
})

it('writes the granted-title label and hint in Portuguese', async () => {
  setLang('pt')
  await render()
  await act(async () => {})
  const page = text()
  expect(page).not.toContain('Item de exemplo')
  expect(page).toContain('Itens liberados para o token')
  expect(page).toContain('Use os títulos exatos que você liberou no Proton Pass. Separe os títulos por vírgula. Fora dessa lista, nada é lido.')
  await act(async () => root.unmount())
})
