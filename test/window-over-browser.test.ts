// The keys of the routines', the report's and the wiki's screens, heard anywhere on them, with something over the page and
// with nothing: a window, the list of notifications or a menu takes only some keys for itself, and the others went on to
// the page behind it. In the app itself and in a real browser (test/helpers/app-page.ts).
import type { Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Routine } from '../src/shared/types'
import { buildApp, openBrowser, visit, type Visit } from './helpers/app-page'

const browser = await openBrowser()
let files: Map<string, Buffer>
beforeAll(async () => {
  if (browser) files = await buildApp()
}, 120_000)
afterAll(async () => await browser?.close())

const routineOf = (id: string, agentId: string): Routine => ({ agentId, conversationId: 'sales', createdAt: 0, enabled: true, id, name: `Routine of ${agentId}`, prompt: 'Look at the sales', schedule: { days: [0, 1, 2, 3, 4, 5, 6], time: '09:00' } })
const PRICES = { kind: 'topic', summary: 'What each thing costs', title: 'Prices', updatedAt: 0, updatedBy: 'me' }

interface Screen {
  keys: string[] // what it hears, in an order where each one changes what is there
  visit: Visit
}
const ROUTINES: Screen = { keys: ['ArrowRight', 't', 'ArrowLeft', 'n'], visit: { at: '#/routines', ready: '.cal__day', snapshot: { routines: [routineOf('one', 'lia'), routineOf('two', 'caio')] } } }
const REPORT: Screen = { keys: ['ArrowLeft', 'ArrowRight', 'ArrowLeft', 't'], visit: { answers: { report: { agents: [], since: 0, skills: [], tools: [], until: 0, work: [] } }, at: '#/report', ready: '.cal-nav' } }
const wiki = (key: string): Screen => ({
  keys: [key],
  visit: {
    answers: {
      wiki: { dir: '/wiki', findings: 0, graph: { edges: [], nodes: [{ kind: 'topic', links: 0, title: 'Prices' }] }, kinds: ['topic'], log: [], pages: [PRICES], pending: 0, recent: [], server: true, sources: 0 },
      wikiChanges: [],
      wikiPage: { ...PRICES, backlinks: [], body: 'What each thing costs.', file: 'Prices.md', hash: '1', links: [], meta: {}, missing: [] },
      wikiSources: []
    },
    at: '#/wiki/page/Prices',
    ready: '.wk-page__title'
  }
})
const SCREENS: [string, Screen][] = [
  ['the routines', ROUTINES],
  ['the report', REPORT],
  ['the wiki (E)', wiki('e')],
  ['the wiki (N)', wiki('n')],
  ['the wiki (/)', wiki('/')]
]

interface Over {
  close: (page: Page) => Promise<void>
  open: (page: Page) => Promise<void> // with the keyboard out of any field, where a letter would only be typed
  what: string
}
const OVER: [string, Over][] = [
  [
    'a window',
    {
      close: async (page) => await page.getByRole('button', { name: 'Cancel' }).click(),
      open: async (page) => {
        await page.keyboard.press('Control+n')
        await page.getByRole('button', { name: 'Cancel' }).focus()
      },
      what: '[role="dialog"][aria-modal="true"]'
    }
  ],
  [
    // Put there by hand: the ones like it come up on their own, or from what is in a page.
    'what is a window only by its role, as an open image is',
    {
      close: async (page) => await page.evaluate(() => document.querySelector('#over')?.remove()),
      open: async (page) => await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<div id="over" role="dialog" aria-modal="true">An image</div>')),
      what: '#over'
    }
  ],
  [
    'the search',
    {
      close: async (page) => await page.mouse.click(5, 5),
      open: async (page) => {
        await page.keyboard.press('Control+k')
        await page.locator('.search kbd').first().click()
      },
      what: '.search'
    }
  ],
  ['the notifications', { close: async (page) => await page.keyboard.press('Escape'), open: async (page) => await page.evaluate(() => void window.dispatchEvent(new CustomEvent('tucano:open-notices'))), what: '.notices' }],
  ['a menu', { close: async (page) => await page.mouse.click(5, 5), open: async (page) => await page.getByText('harvest').first().click({ button: 'right' }), what: '[role="menu"]' }]
]

// Where the page is, what it says and how many windows and searches there are.
const shown = async (page: Page): Promise<string> =>
  await page.evaluate(() => [location.hash, document.querySelectorAll('.modal, [role="dialog"], input[type="search"], .wk-search').length, document.querySelector('.cal__days')?.textContent, document.querySelector('main')?.textContent].join('|'))
const press = async (page: Page, key: string): Promise<string> => {
  await page.keyboard.press(key)
  await page.waitForTimeout(100)
  return await shown(page)
}

describe.skipIf(!browser).each(SCREENS)('the keys of %s', (_, { keys, visit: at }) => {
  // The wiki has a search of its own, which Ctrl+K opens too.
  it.each(OVER.filter(([over]) => over !== 'the search' || !at.at.startsWith('#/wiki')))('do nothing behind %s, and work once it is closed', async (_name, { close, open, what }) => {
    await visit(browser!, files, at, async (page) => {
      await open(page)
      await page.locator(what).first().waitFor()
      const before = await shown(page)
      for (const key of keys) expect(await press(page, key), key).toBe(before)

      await close(page)
      await page.locator(what).waitFor({ state: 'detached' })
      let last = await shown(page)
      for (const key of keys) {
        const now = await press(page, key)
        expect(now, key).not.toBe(last)
        last = now
      }
    })
  }, 60_000)
})

describe.skipIf(!browser)('a key that a list of choices took', () => {
  it('opens the list and nothing behind it', async () => {
    await visit(browser!, files, ROUTINES.visit, async (page) => {
      await page.locator('.rt-agent [role=combobox]').focus()
      const week = await page.locator('.cal__days').textContent()
      await page.keyboard.press('n')
      await page.locator('.select__menu').waitFor()
      await page.keyboard.press('t')
      await page.waitForTimeout(100)
      expect(await page.locator('.form-modal').count()).toBe(0)
      expect(await page.locator('.cal__days').textContent()).toBe(week)
    })
  }, 60_000)
})
