// Signing in to GitHub by code, in the window: the button, the code to type, and the install step when the
// app is on no repository yet.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import { GITHUB_APP } from '../src/shared/connector-catalog'

const { window, document } = parseHTML('<html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })

const start = vi.fn(async () => ({ attempt: 'a1', userCode: 'ABCD-1234', verificationUri: 'https://github.com/login/device', expiresIn: 900, interval: 5 }))
const check = vi.fn(async (): Promise<{ done: true } | { wait: number }> => ({ done: true }))
const opened: string[] = []
vi.mock('../src/renderer/src/store', () => ({
  githubSignInStart: () => start(),
  githubSignInCheck: () => check(),
  openExternal: (url: string) => void opened.push(url)
}))
vi.mock('../src/renderer/src/components/ui', () => ({ Icon: () => null }))

const { createRoot } = await import('react-dom/client')
const { GitHubSignIn } = await import('../src/renderer/src/components/GitHubSignIn')
let root: ReturnType<typeof createRoot>

beforeEach(() => {
  setLang('pt')
  vi.useFakeTimers()
  opened.length = 0
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.useRealTimers()
})
const click = async (text: string): Promise<void> => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.includes(text))
  if (!b) throw new Error(`no button "${text}" in: ${document.body.textContent}`)
  await act(async () => void b.dispatchEvent(new window.Event('click', { bubbles: true })))
}

it('shows the code to type, opens GitHub, and finishes once it is allowed', async () => {
  const finish = vi.fn(async () => ({ installed: true }))
  const done = vi.fn()
  await act(async () => root.render(<GitHubSignIn finish={finish} onDone={done} />))
  await click('Entrar com GitHub')
  expect(document.body.textContent).toContain('ABCD-1234')
  await click('Abrir o GitHub')
  expect(opened).toEqual(['https://github.com/login/device'])
  await act(async () => void (await vi.advanceTimersByTimeAsync(5_000)))
  expect(finish).toHaveBeenCalledWith('a1')
  expect(done).toHaveBeenCalled()
})

it('goes on when saving the access takes a while, as the real call does', async () => {
  // The phase moves on from the code while the access is saved: that must not drop the answer.
  const finish = vi.fn(() => new Promise<{ installed: boolean }>((resolve) => setTimeout(() => resolve({ installed: true }), 1_500)))
  const done = vi.fn()
  await act(async () => root.render(<GitHubSignIn finish={finish} onDone={done} />))
  await click('Entrar com GitHub')
  await act(async () => void (await vi.advanceTimersByTimeAsync(5_000)))
  expect(document.body.textContent).toContain('Conectando')
  await act(async () => void (await vi.advanceTimersByTimeAsync(1_500)))
  expect(done).toHaveBeenCalledTimes(1)
})

it('can be called off while the code is shown, and asks GitHub no more', async () => {
  await act(async () => root.render(<GitHubSignIn finish={async () => ({ installed: true })} />))
  await click('Entrar com GitHub')
  check.mockClear()
  await click('Cancelar')
  await act(async () => void (await vi.advanceTimersByTimeAsync(20_000)))
  expect(check).not.toHaveBeenCalled()
  expect(document.body.textContent).toContain('Entrar com GitHub')
})

it('says to install the app when it is on no repository, before going on', async () => {
  const done = vi.fn()
  await act(async () => root.render(<GitHubSignIn finish={async () => ({ installed: false })} onDone={done} />))
  await click('Entrar com GitHub')
  await act(async () => void (await vi.advanceTimersByTimeAsync(5_000)))
  expect(document.body.textContent).toContain('instale o Tucano Agents')
  expect(done).not.toHaveBeenCalled()
  await click('Instalar no GitHub')
  expect(opened).toEqual([GITHUB_APP.install])
  await click('Pronto')
  expect(done).toHaveBeenCalled()
})
