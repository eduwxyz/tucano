// A server's page covers the app's window (src/main/servers.ts), but this computer's page stays drawn
// under it, and the window takes drag strips from both, this page's first: its top bar swallowed the
// clicks on the server page's "‹ Chat with…" link (#970). While a server is shown, the page says so on
// <html>, and then nothing in it drags but the app's bar over an older server's page.
import { existsSync, readFileSync } from 'node:fs'
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { chromium, type Browser } from 'playwright'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })

const { createRoot } = await import('react-dom/client')
const { ServerBar } = await import('../src/renderer/src/components/Servers')

type Server = { id: string; name: string; origin: string; open: boolean; node: boolean; own?: boolean }
let list: Server[] = []
let changed: () => void = () => {}
const servers = { list: vi.fn(async () => list), onChanged: vi.fn((f: () => void) => ((changed = f), () => {})), open: vi.fn(), local: vi.fn() }
const server = (over: Partial<Server>): Server => ({ id: 's1', name: 'kobi.example.com', origin: 'https://kobi.example.com', open: false, node: false, ...over })

let root: Root
const settle = (): Promise<void> => act(async () => new Promise((r) => setTimeout(r, 5)))
const marked = (): boolean => document.documentElement.hasAttribute('data-server')

describe('the page under a server’s page', () => {
  beforeEach(() => {
    Object.assign(window, { tucano: { servers } })
    root = createRoot(document.getElementById('root')!)
  })
  afterEach(async () => {
    await act(async () => root.unmount())
    list = []
  })

  it('says a server is shown while its page fills the window, and stops when it goes back', async () => {
    list = [server({ open: true, own: true })]
    await act(async () => root.render(<ServerBar />))
    await settle()
    expect(marked()).toBe(true)
    expect(document.querySelector('.server-bar')).toBeNull()

    list = [server({ open: false, own: true })]
    await act(async () => changed())
    await settle()
    expect(marked()).toBe(false)
  })

  it('says so too under an older server’s page, with the bar over it', async () => {
    list = [server({ open: true, own: false })]
    await act(async () => root.render(<ServerBar />))
    await settle()
    expect(marked()).toBe(true)
    expect(document.querySelector('.server-bar')).not.toBeNull()
  })

  it('says nothing with no server shown', async () => {
    list = [server({ open: false })]
    await act(async () => root.render(<ServerBar />))
    await settle()
    expect(marked()).toBe(false)
  })
})

// The CSS itself, in a real browser: Playwright's Chromium when this machine has it, otherwise the
// Chrome already installed (what CI runners have); with neither, skipped rather than red.
const launch = async (): Promise<Browser | undefined> => {
  const tries: Parameters<typeof chromium.launch>[0][] = [{ headless: true }]
  if (!existsSync(chromium.executablePath())) tries.push({ headless: true, channel: 'chrome' })
  for (const options of tries) {
    try {
      return await chromium.launch(options)
    } catch {
      // Try the next one: a missing browser is not a failure of the CSS.
    }
  }
  return undefined
}
const browser = await launch()
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 })
afterAll(async () => {
  await browser?.close()
})

const css = ['styles.css', 'desktop.css'].map((f) => readFileSync(new URL(`../src/renderer/src/${f}`, import.meta.url), 'utf8')).join('\n')

it.skipIf(!browser)('drags the window from nothing in the page under a server’s, but the bar over it', async () => {
  const page = await browser!.newPage()
  try {
    await page.setContent(`<style>${css}</style>
      <div class="topbar" id="topbar"><button id="topbar-button">Search</button></div>
      <div class="page__drag" id="strip"></div>
      <div class="server-bar" id="bar"><svg id="icon"></svg><span class="server-bar__name" id="name">Tucano at <strong id="host">kobi</strong></span><button id="back"><svg id="back-icon"></svg> Back</button></div>`)
    const ids = ['topbar', 'strip', 'bar', 'icon', 'name', 'host', 'back', 'back-icon']
    const regions = (): Promise<Record<string, string>> =>
      page.evaluate((ids) => Object.fromEntries(ids.map((id) => [id, getComputedStyle(document.getElementById(id)!).getPropertyValue('-webkit-app-region')])), ids)

    const before = await regions()
    expect(before.topbar).toBe('drag')
    expect(before.strip).toBe('drag')

    // The bar's name and icon drag with it (nothing on them says otherwise); only its buttons don't.
    await page.evaluate(() => document.documentElement.setAttribute('data-server', ''))
    expect(await regions()).toEqual({ ...before, topbar: 'no-drag', strip: 'no-drag' })
    expect(before.back).toBe('no-drag')
    expect(before.name).not.toBe('no-drag')
  } finally {
    await page.close()
  }
})
