// The shortcuts of the searches, in the app itself and in a real browser: which of two listeners on the page hears a key
// first is only there what it is in the product. The page is the whole app (test/fixtures/search-shortcuts.ts). Playwright's
// Chromium when this machine has it, otherwise the Chrome installed; with neither, skipped.
import { existsSync } from 'node:fs'
import path from 'node:path'

import { chromium } from 'playwright'
import type { Browser, Page } from 'playwright'
import { build } from 'vite'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const FIXTURE = 'test/fixtures/search-shortcuts.ts'
// Nobody has it: what isn't answered here goes nowhere.
const ADDRESS = 'https://fixture.test/'
const launch = async (): Promise<Browser | undefined> => {
  try {
    return await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' })
  } catch {
    return undefined
  }
}
const browser = await launch()
vi.setConfig({
  expect: { poll: { timeout: 10_000 } },
  hookTimeout: 120_000,
  testTimeout: 120_000
})

const APP = '.search'
const WIKI = '.wk-palette'
const LIMIT = `${APP} .desk-scope`
const WIDE = '.wk-panel.is-wide'
const WINDOW = '[role="dialog"][aria-modal="true"]'
const MESSAGE = '.composer textarea'
const MAC = { key: 'Meta', platform: 'MacIntel' }
const OTHER = { key: 'Control', platform: 'Win32' }

// What the browser asks for, by its path.
const files = new Map<string, { body: string; contentType: string }>()
let page: Page
let errors: string[] = []

// Which searches are on the page, what the app's is limited to, and what is typed in the one there is.
interface Searches {
  app: number
  limit?: string
  typed?: string
  wiki: number
}
const searches = async (): Promise<Searches> =>
  await page.evaluate(
    ([app, wiki, limit]) => {
      const name = document.querySelector(limit)?.textContent
      const typed = document.querySelector<HTMLInputElement>(`:is(${app}, ${wiki}) input`)?.value
      return {
        app: document.querySelectorAll(app).length,
        ...(name === undefined ? {} : { limit: name }),
        ...(typed === undefined ? {} : { typed }),
        wiki: document.querySelectorAll(wiki).length
      }
    },
    [APP, WIKI, LIMIT] as const
  )
const NONE: Searches = { app: 0, wiki: 0 }
const APPS: Searches = { app: 1, typed: '', wiki: 0 }
const goTo = (): ReturnType<Page['locator']> => page.locator('.sidebar').getByRole('button', { name: 'Go to' })
const field = (search: string): ReturnType<Page['locator']> => page.locator(`${search} input`)
const hasFocus = async (what: string): Promise<boolean> => await page.evaluate((selector) => document.activeElement?.matches(selector) ?? false, what)

// The app comes in one piece, with no network on the way. A development server gives each of its files by itself, and
// one that is lost leaves the page blank.
beforeAll(async () => {
  const made = await build({
    build: {
      minify: false,
      modulePreload: false,
      rolldownOptions: {
        input: path.resolve(FIXTURE),
        output: { codeSplitting: false }
      },
      write: false
    },
    configFile: false,
    logLevel: 'error',
    oxc: { jsx: { runtime: 'automatic' } }
  })
  let styles = ''
  for (const one of Array.isArray(made) ? made : [made]) {
    for (const file of 'output' in one ? one.output : []) {
      if (file.type === 'chunk') {
        files.set('/app.js', {
          body: file.code,
          contentType: 'text/javascript'
        })
      } else if (file.fileName.endsWith('.css')) {
        styles += file.source.toString()
      }
    }
  }
  files.set('/app.css', { body: styles, contentType: 'text/css' })
  files.set('/', {
    body: '<!doctype html><html><head><link rel="stylesheet" href="/app.css"></head><body><div id="root"></div><script type="module" src="/app.js"></script></body></html>',
    contentType: 'text/html'
  })
})

afterEach(async () => {
  await page.close()
  if (errors.length > 0) {
    throw new Error(errors.join('\n'))
  }
})

afterAll(async () => {
  await browser?.close()
})

describe.skipIf(!browser)('the searches', () => {
  let { key, platform } = MAC
  beforeEach(() => {
    ;({ key, platform } = MAC)
  })

  // The app on this screen, and the element that says it is there.
  const open = async (screen: string, there: string): Promise<void> => {
    page = await browser!.newPage({ viewport: { height: 900, width: 1400 } })
    page.setDefaultTimeout(30_000)
    errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.addInitScript((os) => {
      Object.defineProperty(navigator, 'platform', { get: () => os })
      // Read once everyone on the page heard the key.
      addEventListener(
        'keydown',
        (event) => {
          setTimeout(() => {
            document.body.dataset.took = `${event.defaultPrevented}`
          }, 0)
        },
        true
      )
    }, platform)
    await page.route('**/*', async (route) => {
      const { pathname } = new URL(route.request().url())
      await route.fulfill(files.get(pathname) ?? { body: '', status: 404 })
    })
    await page.goto(`${ADDRESS}#/${screen}`)
    await page.locator(there).first().waitFor()
  }
  // Whether the page took the shortcut for itself. What it left is the browser's, such as finding a word in the page.
  const press = async (letter: string): Promise<boolean> => {
    await page.keyboard.press(`${key}+${letter}`)
    await page.waitForTimeout(150)
    return await page.evaluate(() => document.body.dataset.took === 'true')
  }
  // Held down a little longer than a press: the browser says it again and again.
  const holdOn = async (letter: string): Promise<void> => {
    await page.keyboard.down(key)
    for (let times = 0; times < 5; times += 1) {
      await page.keyboard.down(letter)
      await page.waitForTimeout(40)
    }
    await page.keyboard.up(letter)
    await page.keyboard.up(key)
  }

  describe('the one of a conversation', () => {
    it.each([
      { how: 'empty', set: async (): Promise<void> => {} },
      {
        how: 'with something typed',
        set: async (): Promise<void> => {
          await field(APP).fill('proposal')
        }
      },
      {
        how: 'limited to it already, with something typed',
        set: async (): Promise<void> => {
          await press('f')
          await field(APP).fill('proposal')
        }
      },
      {
        how: 'with its limit taken off by the x',
        set: async (): Promise<void> => {
          await press('f')
          await page.locator(`${LIMIT} button`).click()
        }
      },
      {
        how: 'with its limit taken off by Backspace',
        set: async (): Promise<void> => {
          await press('f')
          await page.keyboard.press('Backspace')
        }
      }
    ])('starts over there, empty and with the keyboard in it, over Go to $how', async ({ set }) => {
      await open('c/sales', MESSAGE)
      await page.locator(MESSAGE).focus()
      await press('k')
      await field(APP).waitFor()
      await set()
      await expect(press('f')).resolves.toBeTruthy()
      await expect.poll(searches).toStrictEqual({
        app: 1,
        limit: '#sales',
        typed: '',
        wiki: 0
      })
      await expect(hasFocus(`${APP} input`)).resolves.toBeTruthy()
      await page.keyboard.press('Escape')
      await expect.poll(searches).toStrictEqual(NONE)
      await expect(hasFocus(MESSAGE)).resolves.toBeTruthy()
    })

    it('keeps what is typed while the shortcut is still held down', async () => {
      await open('c/sales', MESSAGE)
      await press('k')
      await page.keyboard.down(key)
      await page.keyboard.down('f')
      await expect.poll(searches).toMatchObject({ limit: '#sales' })
      await field(APP).fill('proposal')
      await page.keyboard.down('f')
      await page.keyboard.down('f')
      await page.waitForTimeout(150)
      await expect(searches()).resolves.toStrictEqual({
        app: 1,
        limit: '#sales',
        typed: 'proposal',
        wiki: 0
      })
    })

    it('opens over no other window, nor where there is no conversation', async () => {
      await open('c/sales', MESSAGE)
      await page.locator('.topbar__name').click()
      await page.locator(WINDOW).waitFor()
      await expect(press('f')).resolves.toBeFalsy()
      await expect.poll(searches).toStrictEqual(NONE)
      await expect(page.locator(WINDOW).count()).resolves.toBe(1)
      await page.keyboard.press('Escape')
      await page.locator(WINDOW).waitFor({ state: 'detached' })
      await page.locator('.channel-row').click({ button: 'right' })
      await page.getByText('Delete channel').click()
      await page.locator(WINDOW).waitFor()
      await expect(press('f')).resolves.toBeFalsy()
      await expect.poll(searches).toStrictEqual(NONE)
      await page.close()
      await open('board', '.bd-wrap')
      await press('k')
      await field(APP).fill('proposal')
      await expect(press('f')).resolves.toBeFalsy()
      await expect(searches()).resolves.toStrictEqual({
        app: 1,
        typed: 'proposal',
        wiki: 0
      })
    })
  })

  describe('the one of the page', () => {
    it.each([
      {
        go: async (): Promise<void> => {
          await open('wiki', '.wk-stage')
        },
        where: 'on the map'
      },
      {
        go: async (): Promise<void> => {
          await open('wiki/page/Prices', '.wk-page')
        },
        where: 'on a page'
      },
      {
        go: async (): Promise<void> => {
          await open('wiki/page/Prices', '.wk-page')
          await page.locator('.wk-panel').getByTitle('Expand').click()
          await page.locator(WIDE).waitFor()
        },
        where: 'on a page in the whole width'
      },
      {
        go: async (): Promise<void> => {
          await open('c/sales', MESSAGE)
          await page.locator('.sidebar .nav-item', { hasText: 'Knowledge' }).click()
          await page.getByRole('tab', { name: 'Wiki' }).or(page.getByRole('button', { name: 'Wiki', exact: true })).first().click()
          await page.locator('.wk-stage').waitFor()
        },
        where: 'coming from a conversation'
      }
    ])("is the wiki's alone $where", async ({ go }) => {
      await go()
      await expect(press('k')).resolves.toBeTruthy()
      await expect.poll(searches).toStrictEqual({ app: 0, typed: '', wiki: 1 })
      await field(WIKI).fill('seeds')
      await press('k')
      await holdOn('k')
      await expect(searches()).resolves.toStrictEqual({
        app: 0,
        typed: 'seeds',
        wiki: 1
      })
      await page.keyboard.press('Escape')
      await expect.poll(searches).toStrictEqual(NONE)
    })

    it.each([
      {
        go: async (): Promise<void> => {
          await open('c/sales', MESSAGE)
        },
        where: 'in a conversation'
      },
      {
        go: async (): Promise<void> => {
          await open('board', '.bd-wrap')
        },
        where: 'on the board'
      },
      {
        go: async (): Promise<void> => {
          await open('wiki', '.wk-stage')
          await page.keyboard.press('n')
          await page.locator('.wiki-editor').waitFor()
        },
        where: 'writing a page of the wiki'
      }
    ])("is the app's $where", async ({ go }) => {
      await go()
      await expect(press('k')).resolves.toBeTruthy()
      await expect.poll(searches).toStrictEqual(APPS)
      await press('k')
      await expect.poll(searches).toStrictEqual(NONE)
    })

    it("closes the app's over the wiki, and held down opens no other", async () => {
      await open('wiki', '.wk-stage')
      await goTo().click()
      await expect.poll(searches).toStrictEqual(APPS)
      await press('k')
      await expect.poll(searches).toStrictEqual(NONE)
      await goTo().click()
      await field(APP).waitFor()
      await holdOn('k')
      await expect.poll(searches).toStrictEqual(NONE)
    })

    it("is one, the app's, with a window over the wiki", async () => {
      await open('wiki/page/Prices', '.wk-page')
      await page.locator('.wk-page__tools').getByTitle('Delete').click()
      await page.locator(WINDOW).waitFor()
      await press('k')
      await expect.poll(searches).toStrictEqual(APPS)
      await page.keyboard.press('Escape')
      await page.locator(WINDOW).waitFor({ state: 'detached' })
      await page.keyboard.press('Escape')
      await expect.poll(searches).toStrictEqual(NONE)
      await page.getByTitle('Wiki settings').click()
      await page.locator('.wk-settings').waitFor()
      await press('k')
      await expect.poll(searches).toStrictEqual(APPS)
    })

    it("is one with a window over the wiki's own search", async () => {
      await open('wiki', '.wk-stage')
      await press('k')
      await press('/')
      await page.locator(WINDOW).waitFor()
      await press('k')
      await expect.poll(searches).toStrictEqual(APPS)
      await page.keyboard.press('Escape')
      await expect.poll(searches).toStrictEqual(NONE)
    })
  })

  it('open with Ctrl off a Mac, as they do with ⌘ on one', async () => {
    ;({ key, platform } = OTHER)
    await open('c/sales', MESSAGE)
    await press('k')
    await field(APP).fill('proposal')
    await expect(press('f')).resolves.toBeTruthy()
    await expect.poll(searches).toStrictEqual({ app: 1, limit: '#sales', typed: '', wiki: 0 })
    await page.close()
    await open('wiki', '.wk-stage')
    await expect(press('k')).resolves.toBeTruthy()
    await expect.poll(searches).toStrictEqual({ app: 0, typed: '', wiki: 1 })
  })
})
