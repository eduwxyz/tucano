// A new channel's answer may come once its window is gone: it opened the channel's agents over whatever the person had
// opened since, and changed the page behind. In the app itself and in a real browser (test/helpers/app-page.ts).
import type { Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { buildApp, openBrowser, visit, type Visit } from './helpers/app-page'

// The whole app opens in each test.
vi.setConfig({ testTimeout: 60_000 })
const browser = await openBrowser()
let files: Map<string, Buffer>
beforeAll(async () => {
  if (browser) files = await buildApp()
}, 120_000)
afterAll(async () => void (await browser?.close()))

const SALES: Visit = { answers: { createChannel: 'harvest' }, at: '#/c/sales', held: 'createChannel', ready: '.composer textarea' }
const WINDOW = '[aria-modal="true"]'
const title = async (page: Page): Promise<string> => (await page.locator(WINDOW).getAttribute('aria-label')) ?? ''
const create = async (page: Page): Promise<void> => {
  await page.keyboard.press('Control+n')
  await page.locator(`${WINDOW} input`).fill('harvest')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => window.appPage!.asked.some(({ method }) => method === 'createChannel'))
}
// The answer comes, and the page has had the time to do something with it.
const answer = async (page: Page): Promise<void> => {
  await page.evaluate(() => window.appPage!.release!())
  await page.waitForTimeout(300)
}
const leave = async (page: Page): Promise<void> => {
  await page.keyboard.press('Escape')
  await page.locator(WINDOW).waitFor({ state: 'detached' })
}

describe.skipIf(!browser)('the answer to a new channel', () => {
  it('opens the channel and who is in it, with its window still there', async () => {
    await visit(browser!, files, SALES, async (page) => {
      await create(page)
      await page.evaluate(() => window.appPage!.release!())
      await page.locator(`${WINDOW}[aria-label*="#harvest"]`).waitFor()
      expect(page.url()).toContain('#/c/harvest')
    })
  })

  it('opens them also when that window was asked for again meanwhile', async () => {
    await visit(browser!, files, SALES, async (page) => {
      await create(page)
      await page.keyboard.press('Control+n')
      await page.evaluate(() => window.appPage!.release!())
      await page.locator(`${WINDOW}[aria-label*="#harvest"]`).waitFor()
    })
  })

  it('leaves alone the window of one more channel, with the name typed in it', async () => {
    await visit(browser!, files, SALES, async (page) => {
      await create(page)
      await leave(page)
      await page.keyboard.press('Control+n')
      await page.locator(`${WINDOW} input`).fill('suppliers')
      await answer(page)
      expect(await title(page)).toBe('New channel')
      expect(await page.locator(`${WINDOW} input`).inputValue()).toBe('suppliers')
    })
  })

  it('leaves alone the window opened since', async () => {
    await visit(browser!, files, SALES, async (page) => {
      await create(page)
      await leave(page)
      await page.keyboard.press('Control+/')
      await page.locator(WINDOW).waitFor()
      const before = await title(page)
      expect(before).toBe('Keyboard shortcuts')
      await answer(page)
      expect(await title(page)).toBe(before)
      expect(page.url()).toContain('#/c/sales')
    })
  })

  it('leaves the person where they are once its window was closed', async () => {
    await visit(browser!, files, SALES, async (page) => {
      await create(page)
      await leave(page)
      await page.locator('.composer textarea').fill('On my way')
      await answer(page)
      expect(await page.locator(WINDOW).count()).toBe(0)
      expect(page.url()).toContain('#/c/sales')
      expect(await page.locator('.composer textarea').inputValue()).toBe('On my way')
    })
  })
})
