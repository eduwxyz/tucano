// The whole app in a real browser, over a core that answers from a list (test/fixtures/app-page.ts), for what only a
// browser knows: where things end up on the screen, what is on top, what has the keyboard. Playwright's Chromium when this
// machine has it, otherwise the Chrome installed; with neither, `browser` is undefined and the test skips itself.
import { existsSync } from 'node:fs'
import { extname, resolve } from 'node:path'

import { chromium, type Browser, type Page } from 'playwright'
import { build } from 'vite'

import type { AppPage } from '../fixtures/app-page'

// Nobody has this address, and whatever isn't answered here goes nowhere. https, so the browser takes the page as safe.
const ADDRESS = 'https://app.test/'
const TYPES: Record<string, string> = { '.css': 'text/css', '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' }

export const openBrowser = async (): Promise<Browser | undefined> => {
  try {
    return await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' })
  } catch {
    return undefined
  }
}

// The app's files, by address. In one piece and with the React people get: the one of development runs each effect twice
// as something opens, and the second time may put right what the first left wrong.
export const buildApp = async (): Promise<Map<string, Buffer>> => {
  const made = await build({
    build: { minify: false, modulePreload: false, rolldownOptions: { input: resolve('test/fixtures/app-page.ts'), output: { codeSplitting: false } }, write: false },
    configFile: false,
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    logLevel: 'error',
    oxc: { jsx: { development: false, runtime: 'automatic' } }
  })
  const files = new Map<string, Buffer>()
  let tags = ''
  for (const one of Array.isArray(made) ? made : [made]) {
    for (const file of 'output' in one ? one.output : []) {
      files.set(`/${file.fileName}`, Buffer.from(file.type === 'chunk' ? file.code : file.source))
      if (file.type === 'chunk') tags += `<script type="module" src="/${file.fileName}"></script>`
      else if (file.fileName.endsWith('.css')) tags += `<link rel="stylesheet" href="/${file.fileName}">`
    }
  }
  files.set('/', Buffer.from(`<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div>${tags}</body></html>`))
  return files
}

export interface Visit extends Omit<AppPage, 'asked' | 'release'> {
  at: string // the address in the app, such as '#/routines'
  height?: number
  ready: string // what is on the screen once the page is there
  width?: number
}
// Opens the app, hands it to `use` and closes it. An error of the page's own fails the test.
export const visit = async (browser: Browser, files: Map<string, Buffer>, { at, height = 800, ready, width = 1280, ...page }: Visit, use: (page: Page) => Promise<void>): Promise<void> => {
  const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { height, width } })
  try {
    await context.route('**/*', async (route) => {
      const { pathname } = new URL(route.request().url())
      const body = files.get(pathname)
      await route.fulfill(body ? { body, contentType: TYPES[pathname === '/' ? '.html' : extname(pathname)] ?? 'application/octet-stream' } : { body: '', status: 404 })
    })
    const opened = await context.newPage()
    opened.setDefaultTimeout(15_000)
    const errors: string[] = []
    opened.on('pageerror', (error) => errors.push(error.message))
    await opened.addInitScript((test) => {
      // The app's shortcuts are with Ctrl, wherever this runs.
      Object.defineProperty(navigator, 'platform', { get: () => 'Win32' })
      window.appPage = { ...test, asked: [] }
    }, page)
    await opened.goto(ADDRESS + at)
    await opened
      .locator(ready)
      .first()
      .waitFor()
      .catch((error: Error) => {
        // What the page has to say about it comes first.
        throw errors.length ? new Error(errors.join('\n')) : error
      })
    await opened.evaluate(async () => void (await document.fonts.ready))
    await use(opened)
    if (errors.length) throw new Error(errors.join('\n'))
  } finally {
    await context.close()
  }
}
