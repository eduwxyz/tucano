// The board's title, in focus and with the sidebar hidden: the two buttons that come up in the corner were over a part of
// it, and on a Mac so are the window's own. In the app itself and in a real browser (test/helpers/app-page.ts).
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

const TITLE = '.bd-head h1'
const CORNER = '.desk-corner'
const topOf = async (page: Page, what: string): Promise<number> => (await page.locator(what).boundingBox())!.y
// The page rises a little as it comes in.
const settled = async (page: Page): Promise<void> =>
  await page.evaluate(async () => {
    const ending = document.getAnimations().filter((one) => one.effect?.getComputedTiming().endTime !== Infinity)
    await Promise.allSettled(ending.map((one) => one.finished))
  })
// How far under the corner's buttons the title is.
const below = async (page: Page): Promise<number> => {
  const corner = (await page.locator(CORNER).boundingBox())!
  return (await topOf(page, TITLE)) - (corner.y + corner.height)
}
const open = async (platform: 'linux' | 'mac', check: (page: Page) => Promise<void>): Promise<void> => await visit(browser!, files, { answers: { tasks: [] }, at: '#/board', ready: TITLE, snapshot: { platform } as never }, async (page) => {
    await settled(page)
    await check(page)
  })

describe.skipIf(!browser).each(['linux', 'mac'] as const)('the title of the board on %s', (platform) => {
  it.each([
    ['in focus', 'F', 2],
    ['with the sidebar hidden', 'B', 1]
  ])('is below the buttons in the corner %s, and back in its place after', async (_, key, buttons) => {
    const keys = `${platform === 'mac' ? 'Meta' : 'Control'}+Shift+${key}`
    await open(platform, async (page) => {
      const before = await topOf(page, TITLE)
      await page.keyboard.press(keys)
      await page.locator(CORNER).waitFor()
      await settled(page)
      expect(await page.locator(`${CORNER} button`).count()).toBe(buttons)
      for (const width of [761, 900, 1280]) {
        await page.setViewportSize({ height: 800, width })
        expect(await below(page), `${width}`).toBeGreaterThanOrEqual(0)
      }

      await page.keyboard.press(keys)
      await page.locator(CORNER).waitFor({ state: 'detached' })
      await settled(page)
      expect(await topOf(page, TITLE)).toBe(before)
    })
  })
})

describe.skipIf(!browser)('the title of the board on a phone', () => {
  it('stays where it is in focus, with no buttons in the corner', async () => {
    await open('linux', async (page) => {
      await page.setViewportSize({ height: 800, width: 390 })
      const before = await topOf(page, TITLE)
      await page.setViewportSize({ height: 800, width: 1280 })
      await page.keyboard.press('Control+Shift+F')
      await page.locator(CORNER).waitFor()
      await page.setViewportSize({ height: 800, width: 390 })
      expect(await page.locator(CORNER).isVisible()).toBe(false)
      expect(await topOf(page, TITLE)).toBe(before)
    })
  })
})
