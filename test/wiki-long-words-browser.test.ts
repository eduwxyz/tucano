// A word no line holds, such as an address, breaks inside what waits in the wiki and what its care found: it widened the
// card past the panel. In the app itself and in a real browser (test/helpers/app-page.ts).
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { WikiChange, WikiFinding } from '../src/shared/types'
import { buildApp, openBrowser, visit } from './helpers/app-page'

// The whole app opens in each test.
vi.setConfig({ testTimeout: 60_000 })
const browser = await openBrowser()
let files: Map<string, Buffer>
beforeAll(async () => {
  if (browser) files = await buildApp()
}, 120_000)
afterAll(async () => void (await browser?.close()))

const LONG = `https://example.com/${'suppliers-and-prices/'.repeat(8)}`
const PAGE = 'suppliersandprices'.repeat(8)
const change = (id: string, more: Partial<WikiChange> = {}): WikiChange => ({ at: 0, by: 'auto', id, ops: [{ kind: 'topic', op: 'create', page: PAGE, text: LONG }], reason: `As in ${LONG}`, state: 'pending', ...more })
const findings: WikiFinding[] = [
  { at: 0, id: 'missing', kind: 'missing', name: PAGE, pages: [], text: `Nobody wrote ${LONG}` },
  { at: 0, change: change('fix'), id: 'stale', kind: 'stale', pages: [], text: `Out of date: ${LONG}` }
]
const answers = {
  wiki: { dir: '/wiki', findings: 2, graph: { edges: [], nodes: [] }, kinds: ['topic'], log: [], pages: [], pending: 1, recent: [], server: true, sources: 0 },
  wikiChanges: [change('new')],
  wikiReview: { at: 1, findings, running: false },
  wikiSources: []
}

describe.skipIf(!browser)('a long word in the wiki', () => {
  it.each([
    { ready: '.wiki-change', tab: 'pending', widths: [320, 390, 760, 1280] },
    // Narrower than this, it is the button at the top of this one that is too wide.
    { ready: '.wk-finding', tab: 'review', widths: [390, 760, 1280] }
  ])('stays inside its card, in $tab', async ({ ready, tab, widths }) => {
    await visit(browser!, files, { answers, at: `#/wiki/tab/${tab}`, ready }, async (page) => {
      for (const width of widths) {
        await page.setViewportSize({ height: 1600, width })
        const past = await page.locator('.wk-panel').evaluate((panel, card) => {
          const out = panel.scrollWidth > panel.clientWidth ? ['the panel scrolls'] : []
          for (const one of panel.querySelectorAll(card)) {
            const edge = one.getBoundingClientRect().right
            if (edge > panel.getBoundingClientRect().right) out.push(card)
            for (const inside of one.querySelectorAll('*')) if (inside.getBoundingClientRect().right > edge) out.push(inside.className || inside.tagName)
          }
          return out
        }, ready)
        expect(past, `${width}`).toEqual([])
      }
    })
  })
})
