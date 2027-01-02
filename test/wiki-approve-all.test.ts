// "Approve all", at the top of the wiki's panel, is clear of the two buttons in the panel's corner: they were over a part
// of it, so on a phone a press there closed the panel. In the app itself and in a real browser (test/helpers/app-page.ts).
import type { Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { setLang, L } from '../src/shared/lang'
import type { WikiChange } from '../src/shared/types'
import { buildApp, openBrowser, visit } from './helpers/app-page'

// The whole app opens in each test.
vi.setConfig({ testTimeout: 60_000 })
const browser = await openBrowser()
let files: Map<string, Buffer>
beforeAll(async () => {
  if (browser) files = await buildApp()
}, 120_000)
afterAll(async () => {
  setLang('en')
  await browser?.close()
})

const change = (id: number): WikiChange => ({ at: 0, by: 'auto', id: `c${id}`, ops: [{ kind: 'topic', op: 'create', page: `Page ${id}`, text: 'What each thing costs.' }], reason: 'Worth keeping', state: 'pending' })
const waiting = [1, 2, 3, 4].map(change)
const answers = {
  wiki: { dir: '/wiki', findings: 0, graph: { edges: [], nodes: [] }, kinds: ['topic'], log: [], pages: [], pending: 4, recent: [], server: true, sources: 0 },
  wikiChanges: waiting,
  wikiSources: []
}
const HEAD = '.wk-pane-head'
// What is on top of a part of it, looked for all over it, and whether it is all in the panel. Of the title, its words.
const covered = async (page: Page, what: string): Promise<string[]> =>
  await page.locator(`${HEAD} ${what}`).evaluate((one) => {
    const words = document.createRange()
    words.selectNodeContents(one)
    const { bottom, left, right, top } = one.matches('button') ? one.getBoundingClientRect() : words.getBoundingClientRect()
    const panel = one.closest('.wk-panel')!.getBoundingClientRect()
    const found = new Set<string>()
    if (left < panel.left || right > panel.right) found.add('out of the panel')
    for (let y = top + 1; y < bottom; y += 2) {
      for (let x = left + 1; x < right; x += 2) {
        const met = document.elementFromPoint(x, y)
        // Round its corners there is what it is in.
        if (met && !one.contains(met) && !met.contains(one)) found.add(met.closest('button')?.title ?? met.className)
      }
    }
    return [...found]
  })

describe.skipIf(!browser)('the top of what waits in the wiki', () => {
  it.each(['en', 'pt', 'tr'])('is clear of the corner in any window, in %s', async (language) => {
    setLang(language)
    await visit(browser!, files, { answers, at: '#/wiki/tab/pending', ready: `${HEAD} .btn--primary`, snapshot: { settings: { language } as never } }, async (page) => {
      expect(await page.locator(`${HEAD} .btn--primary`).textContent()).toContain('4')
      for (const title of ['', L('ui.wiki.expand')]) {
        if (title) await page.getByTitle(title, { exact: true }).click()
        for (const width of [320, 390, 480, 760, 1280]) {
          // Tall enough to see it all without scrolling, however wide the letters of this machine are.
          await page.setViewportSize({ height: 1600, width })
          expect(await covered(page, '.btn--primary'), `${title} ${width}`).toEqual([])
          expect(await covered(page, 'h2'), `${title} ${width}`).toEqual([])
          // Nor is the room it takes that of the words beside it.
          expect((await page.locator(`${HEAD} > div`).first().boundingBox())!.width, `${title} ${width}`).toBeGreaterThan(100)
        }
      }
    })
  })
})
