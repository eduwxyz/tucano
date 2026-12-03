// The Grok device sign-in window: the page opens the system browser and the code is one copy button,
// both inside the dark panel and reachable from the keyboard. Nothing here signs into a live account.
import { parseHTML } from 'linkedom'
import { act, type ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { LoginScreen } from '../src/shared/types'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, {
  window, document, HTMLElement: window.HTMLElement, Node: window.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
})
Object.assign(window, { innerWidth: 1280, innerHeight: 800, tucano: {} })

const state = vi.hoisted(() => ({
  shown: null as LoginScreen | null,
  opened: [] as string[],
  written: [] as string[],
  toasts: [] as string[],
  closed: [] as string[],
  retried: [] as string[]
}))

Object.defineProperty(globalThis.navigator, 'clipboard', {
  configurable: true,
  value: { writeText: (text: string) => { state.written.push(text); return Promise.resolve() } }
})

vi.mock('../src/renderer/src/components/Modal', () => ({
  Modal: ({ children, className }: { children: ReactNode; className?: string }) => (
    <div className={`modal__card ${className ?? ''}`}>{children}</div>
  )
}))
vi.mock('../src/renderer/src/components/ui', () => ({ Icon: ({ name }: { name: string }) => <svg data-icon={name} /> }))
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return {
    ...real,
    ENGINES: { grok: { label: 'Grok' } },
    useLoginShown: () => state.shown,
    openExternal: (url: string) => { state.opened.push(url) },
    toast: (message: string) => { state.toasts.push(message) },
    showLogin: (s: LoginScreen | null) => { state.closed.push(s === null ? 'null' : s.id) },
    stopLogin: () => {},
    loginAccount: async (id: string) => { state.retried.push(id); return {} },
    loginEngine: () => {},
    loginInput: async () => null,
    loginScreen: async () => null,
    refreshEngines: () => {}
  }
})

const { createRoot } = await import('react-dom/client')
const { LoginHost } = await import('../src/renderer/src/components/LoginTerminal')

const PAGE = 'https://accounts.x.ai/oauth2/device/activate?user_code=ABCD-1234'
const device = (extra: Partial<LoginScreen> = {}): LoginScreen => ({
  id: 'grok-device:acc1', engine: 'grok', account: 'acc1', kind: 'device',
  lines: ['Waiting for authorization at xAI…', `Page: ${PAGE}`, 'Code: ABCD-1234'],
  url: PAGE, code: 'ABCD-1234', state: 'running', ...extra
})

let root: Root
beforeEach(() => {
  setLang('en')
  state.shown = null
  for (const key of ['opened', 'written', 'toasts', 'closed', 'retried'] as const) state[key].length = 0
  root = createRoot(document.getElementById('root')!)
})
afterEach(() => {
  act(() => root.unmount())
  setLang('pt')
})

const draw = async (screen: LoginScreen): Promise<void> => {
  state.shown = screen
  await act(async () => root.render(<LoginHost />))
}
const find = (selector: string): HTMLElement | null => document.querySelector(selector)
const all = (selector: string): HTMLElement[] => [...document.querySelectorAll(selector)] as HTMLElement[]
const click = async (element: Element): Promise<void> => {
  await act(async () => {
    ;(element as HTMLElement).click()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

describe('Grok device controls in the sign-in window', () => {
  it('draws the page and one copy button inside the dark panel, with names and keys', async () => {
    await draw(device())
    const panel = find('.login-term__screen')!
    expect(panel.className).toContain('login-term__screen--device')
    const url = find('.login-term__url')!
    const code = find('.login-term__code')!
    expect(panel.contains(url)).toBe(true) // inside the dark panel, not a row above it
    expect(panel.contains(code)).toBe(true)
    expect(url.tagName).toBe('BUTTON') // Tab finds both controls
    expect(code.tagName).toBe('BUTTON')
    // linkedom gives every element tabIndex -1; no explicit tabindex means the browser keeps
    // these buttons in the natural tab order.
    expect(url.getAttribute('tabindex')).toBeNull()
    expect(code.getAttribute('tabindex')).toBeNull()
    expect(find('.login-term__url-text')!.textContent).toContain(PAGE) // where it goes, in the open
    expect(find('.login-term__open')!.querySelector('svg')!.getAttribute('data-icon')).toBe('globe')
    expect(find('.login-term__open')!.getAttribute('aria-hidden')).toBe('true')
    expect(url.getAttribute('aria-label')).toBe(`Open the verification page: ${PAGE}`)
    expect(find('.login-term__code--device .mono')!.textContent).toBe('ABCD-1234')
    expect(find('.login-term__clip')!.querySelector('svg')!.getAttribute('data-icon')).toBe('copy')
    expect(find('.login-term__clip')!.getAttribute('aria-hidden')).toBe('true')
    expect(code.getAttribute('aria-label')).toBe('Copy the device code ABCD-1234')
    expect(url.getAttribute('title')).toBeNull() // the name is not a tooltip alone
    expect(code.getAttribute('title')).toBeNull()
    // The two plain lines are now the controls; the terminal keeps only the waiting line.
    expect(find('.login-term__lines')!.textContent).not.toContain('Page: ')
    expect(find('.login-term__lines')!.textContent).not.toContain('Code: ')
    expect(find('.login-term__lines')!.textContent).toContain('Waiting for authorization at xAI…')
    expect(find('.login-term__go')).toBeNull()
    expect(all('.login-term__code')).toHaveLength(1) // one control for the whole code
  })

  it('opens the verification page in the browser from the URL control', async () => {
    await draw(device())
    await click(find('.login-term__url')!)
    expect(state.opened).toEqual([PAGE])
  })

  it('copies the code from its text or its glyph and shows the app\'s Copied toast', async () => {
    await draw(device())
    await click(find('.login-term__code--device .mono')!)
    expect(state.written).toEqual(['ABCD-1234'])
    expect(state.toasts).toEqual(['Copied'])
    await click(find('.login-term__clip')!)
    expect(state.written).toEqual(['ABCD-1234', 'ABCD-1234'])
    expect(state.toasts).toEqual(['Copied', 'Copied'])
  })

  it('keeps waiting, done, failure, retry and close working', async () => {
    await draw(device())
    expect(find('.login-term [role="status"]')!.textContent).toContain('Waiting for authorization')
    await draw(device({ id: 'grok-device:done', state: 'done' }))
    expect(find('.note--ok')!.textContent).toContain('Done: Grok is connected.')
    expect(find('.login-term__url')).not.toBeNull() // the page stays visible after success
    await draw(device({ id: 'grok-device:failed', state: 'failed', error: 'Declined' }))
    expect(document.body.textContent).toContain('Declined')
    const again = all('button').find((b) => b.textContent?.trim() === 'Try again')!
    await click(again)
    expect(state.retried).toEqual(['acc1'])
    const close = all('button').find((b) => b.textContent?.trim() === 'Close')!
    await click(close)
    expect(state.closed).toEqual(['null'])
  })

  it('leaves a terminal sign-in unchanged', async () => {
    await draw(device({ id: 'cursor:term', kind: 'terminal', url: 'https://cursor.com/login?x=1', code: '123456', lines: ['Open https://cursor.com/login?x=1'] }))
    expect(find('.login-term__screen--device')).toBeNull()
    expect(find('.login-term__go')).not.toBeNull()
    expect(find('.login-term__go .btn--primary')!.textContent).toContain('Open the sign-in page')
    expect(find('.login-term__go .login-term__code')).not.toBeNull()
  })
})
