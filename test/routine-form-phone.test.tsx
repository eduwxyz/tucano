// Whether the choices of a routine's form fit a phone is up to the stylesheets, so it needs a browser. The form is the
// page's own, drawn here with nothing behind it, in the languages the app has.
import { existsSync, readFileSync } from 'node:fs'
import { parseHTML } from 'linkedom'
import { chromium, type Browser, type Page } from 'playwright'
import { act } from 'react'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { State } from '../src/renderer/src/store'
import { L, setLang, type Lang } from '../src/shared/lang'
import type { Agent } from '../src/shared/types'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: true }) })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))
let fake: State
vi.mock('../src/renderer/src/store', async (original) => ({
  ...(await original<typeof import('../src/renderer/src/store')>()),
  useStore: <T,>(select: (s: State) => T): T => select(fake)
}))
const { getState } = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { RoutinesPage } = await import('../src/renderer/src/components/Routines')

const lia: Agent = {
  id: 'a1',
  name: 'Lia',
  handle: 'lia',
  role: '',
  color: 'sky',
  instructions: '',
  modelId: 'sonnet',
  effort: 'low',
  limit: 1_000_000,
  used: 0,
  grants: {},
  memory: 'auto',
  computer: false,
  archived: false
}
const person = (id: string, name: string, role: 'owner' | 'member') => ({ id, name, role, about: '' })

const read = (path: string): Buffer => readFileSync(new URL(`../${path}`, import.meta.url))
// In the order main.tsx loads them. The app's own font, so the machine's decide nothing.
const css = ['styles', 'skins', 'desktop', 'completo'].map((name) => read(`src/renderer/src/${name}.css`).toString('utf8')).join('\n')
const font = ['latin', 'latin-ext']
  .map(
    (set) =>
      `@font-face { font-family: Inter-${set}; font-weight: 100 900; src: url(data:font/woff2;base64,${read(`node_modules/@fontsource-variable/inter/files/inter-${set}-opsz-normal.woff2`).toString('base64')}) }`
  )
  .join('\n')

// The form of a new routine, all of it open.
async function drawn(lang: Lang): Promise<string> {
  setLang(lang)
  fake = { ...getState(), ready: true, agents: [lia], you: 'ana', people: [person('ana', 'Ana', 'owner'), person('bia', 'Bia', 'member')] } as State
  const root = createRoot(document.getElementById('root')!)
  const press = (el: Element): Promise<void> => act(async () => void el.dispatchEvent(new window.Event('click', { bubbles: true })))
  await act(async () => root.render(<RoutinesPage />))
  await press(document.querySelector('.phead__actions .btn--primary')!)
  const html = document.getElementById('root')!.innerHTML
  await act(async () => root.unmount())
  return html
}

// Playwright's own Chromium, or the Chrome that the CI's machines have. With neither there is nothing to measure with.
const chrome = existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' }
const browser: Browser | undefined = await chromium.launch(chrome).catch(() => undefined)
let page: Page
beforeAll(async () => {
  if (browser) page = await browser.newPage()
}, 30_000)
afterAll(() => browser?.close())

async function rows(width: number, lang: Lang, owner?: string) {
  await page.setViewportSize({ width, height: 860 })
  await page.setContent(
    `<!doctype html><html data-skin="desktop"><style>${font} ${css} * { animation: none !important; transition: none !important } body, button { font-family: Inter-latin, Inter-latin-ext !important }</style><div id="root"><div class="app"><aside class="sidebar"></aside><main class="main">${await drawn(lang)}</main></div></div></html>`
  )
  await page.locator('.routine-form details').evaluateAll((all) => all.forEach((box) => box.setAttribute('open', '')))
  // Someone else's routine says whose it is, in the last row.
  if (owner)
    await page
      .locator('.routine-form .segmented')
      .last()
      .locator('button', { hasText: L('ui.routines.justForMe') })
      .evaluate((b, name) => void (b.textContent = name), L('ui.routines.onlyForOwnername', { ownerName: owner }))
  await page.evaluate(async () => void (await document.fonts.ready))
  return page.locator('.routine-form .segmented').evaluateAll((all) =>
    all.map((group) => {
      const form = group.closest('.field, .routine-when')!.getBoundingClientRect()
      const boxes = [...group.children].map((b) => b.getBoundingClientRect())
      return {
        name: group.getAttribute('aria-label'),
        out: [...group.children].filter((b, i) => b.scrollWidth > b.clientWidth || boxes[i]!.left < form.left || boxes[i]!.right > form.right).map((b) => b.textContent),
        lines: new Set(boxes.map((b) => Math.round(b.top))).size,
        lowest: Math.round(Math.min(...boxes.map((b) => b.height)))
      }
    })
  )
}
const names = (): string[] => [L('ui.routines.whenItRuns'), L('ui.routines.repeat'), L('ui.routines.whoseItIs')]

describe.skipIf(!browser).each(['en', 'pt', 'tr'] as const)("a routine's form, in %s", (lang) => {
  it.each([320, 390, 760])(
    'keeps every choice inside it at %d pixels, as tall as a finger needs',
    async (width) => {
      const seen = await rows(width, lang)
      expect(seen.map((r) => r.name)).toEqual(names())
      expect(seen.map((r) => r.out)).toEqual([[], [], []])
      expect(seen.map((r) => r.lines)).toEqual([2, 2, 1])
      for (const r of seen) expect(r.lowest, r.name!).toBeGreaterThanOrEqual(44)
    },
    30_000
  )

  it.each([320, 390])(
    'breaks a name with no spaces instead of letting it out at %d pixels',
    async (width) => {
      const seen = await rows(width, lang, 'mariana.albuquerque.cavalcanti@example.com')
      expect(seen.map((r) => r.out)).toEqual([[], [], []])
    },
    30_000
  )

  it('leaves a wider window as it was, one low line each', async () => {
    const seen = await rows(1280, lang)
    expect(seen.map((r) => r.out)).toEqual([[], [], []])
    expect(seen.map((r) => r.lines)).toEqual([1, 1, 1])
    for (const r of seen) expect(r.lowest, r.name!).toBeLessThan(32)
  }, 30_000)
})
