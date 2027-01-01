// The window of a new channel, opened by its shortcut over the settings of a channel: it starts with nothing of theirs,
// has the keyboard, and stays when what they saved is answered late. In the app itself and in a real browser, since only
// there does what has the keyboard lose it as it leaves the page (test/helpers/app-page.ts).
import type { Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { buildApp, openBrowser, visit } from './helpers/app-page'

// The whole app opens in each test.
vi.setConfig({ testTimeout: 60_000 })
const browser = await openBrowser()
let files: Map<string, Buffer>
beforeAll(async () => {
  if (browser) files = await buildApp()
}, 120_000)
afterAll(async () => await browser?.close())

const SALES = { at: '#/c/sales', ready: '.composer textarea' }
const windowOf = (page: Page, name: string) => page.getByRole('dialog', { exact: true, name })
const settingsOf = async (page: Page, name: string): Promise<void> => {
  await page.locator('.topbar__name').click()
  await windowOf(page, `#${name} settings`).waitFor()
}
const newChannel = async (page: Page): Promise<void> => {
  await page.keyboard.press('Control+n')
  await windowOf(page, 'New channel').waitFor()
}
const typed = async (page: Page): Promise<string[]> => await page.locator('[aria-modal="true"] input').evaluateAll((all) => all.map((one) => (one as HTMLInputElement).value))
// What a press of the keys writes in, once all that opening a window sets off is done.
const type = async (page: Page, text: string): Promise<void> => {
  await page.waitForTimeout(200)
  await page.keyboard.type(text)
}

describe.skipIf(!browser)('a new channel over the settings of one', () => {
  it('starts empty, with the keyboard in its name', async () => {
    await visit(browser!, files, SALES, async (page) => {
      await settingsOf(page, 'sales')
      expect(await typed(page)).toContain('sales')
      await page.locator('[aria-modal="true"] input').first().fill('sales-2')

      await newChannel(page)
      expect((await typed(page)).filter(Boolean)).toEqual([])
      await type(page, 'grain')
      expect((await typed(page))[0]).toBe('grain')
    })
  })

  it('stays, with what was typed, when what the settings saved is answered', async () => {
    await visit(browser!, files, { ...SALES, held: 'renameChannel' }, async (page) => {
      await settingsOf(page, 'sales')
      await page.locator('[aria-modal="true"] input').first().fill('sales-2')
      await page.keyboard.press('Enter')
      await page.waitForFunction(() => !!window.appPage?.release)

      await newChannel(page)
      await type(page, 'grain')
      await page.evaluate(() => window.appPage?.release?.())
      await page.waitForTimeout(200)
      expect((await typed(page))[0]).toBe('grain')
    })
  })
})

describe.skipIf(!browser)('the settings of a channel', () => {
  it('close once saved', async () => {
    await visit(browser!, files, SALES, async (page) => {
      await settingsOf(page, 'sales')
      await page.locator('[aria-modal="true"] input').first().fill('sales-2')
      await page.keyboard.press('Enter')
      await page.locator('[aria-modal="true"]').waitFor({ state: 'detached' })
      expect(await page.evaluate(() => window.appPage?.asked.filter((one) => one.method === 'renameChannel').length)).toBe(1)
    })
  })

  // Another window of the same channel, the same window of another, and the same one opened again.
  it.each([
    ['sales', 'Add or remove agents'],
    ['harvest', 'Channel settings'],
    ['sales', 'Channel settings']
  ])('do not close the window opened since, of #%s, when what they saved is answered', async (channel, item) => {
    await visit(browser!, files, { ...SALES, held: 'renameChannel' }, async (page) => {
      await settingsOf(page, 'sales')
      await page.locator('[aria-modal="true"] input').first().fill('sales-2')
      await page.keyboard.press('Enter')
      await page.waitForFunction(() => !!window.appPage?.release)
      await page.keyboard.press('Escape')
      await page.locator('[aria-modal="true"]').waitFor({ state: 'detached' })

      await page.locator('.channel-row', { hasText: channel }).click({ button: 'right' })
      await page.getByRole('menuitem', { name: item }).click()
      await page.locator('[aria-modal="true"]').waitFor()
      await page.evaluate(() => window.appPage?.release?.())
      await page.waitForTimeout(200)
      expect(await page.locator('[aria-modal="true"]').count()).toBe(1)
    })
  })
})
