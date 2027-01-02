// In the list of the wiki's sources, a status leaves room for the title and covers nothing under it, however narrow the
// window is. In the app itself and in a real browser (test/helpers/app-page.ts).
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { WikiSource } from '../src/shared/types'
import { buildApp, openBrowser, visit } from './helpers/app-page'

// The whole app opens in each test.
vi.setConfig({ testTimeout: 60_000 })
const browser = await openBrowser()
let files: Map<string, Buffer>
beforeAll(async () => {
  if (browser) files = await buildApp()
}, 120_000)
afterAll(async () => void (await browser?.close()))

const source = (id: string, kind: WikiSource['kind'], status: WikiSource['status'], more: Partial<WikiSource> = {}): WikiSource => ({ addedAt: Date.now() - 50 * 60_000, addedBy: 'bia', file: `fontes/${id}`, id, kind, origin: {}, status, title: 'Prices of the season', ...more }) as WikiSource
const wikiSources = [
  source('note', 'note', 'reading'),
  source('talk', 'conversation', 'reading'),
  source('file', 'file', 'done', { changes: 12, title: 'Contract with the supplier.pdf' }),
  source('lost', 'file', 'failed', { error: 'No text in it', title: 'Scan.pdf' }),
  source('plain', 'note', 'done')
]
const answers = { wiki: { dir: '/wiki', findings: 0, graph: { edges: [], nodes: [] }, kinds: ['topic'], log: [], pages: [], pending: 0, recent: [], server: true, sources: wikiSources.length }, wikiChanges: [], wikiSources }

describe.skipIf(!browser)('the sources of the wiki', () => {
  // The letters are not as wide in every system: a status can be wider than its row.
  it.each([
    { language: 'en', wider: 0 },
    { language: 'pt', wider: 0 },
    { language: 'tr', wider: 0 },
    { language: 'en', wider: 4 }
  ])('keep the title and what is under it clear of the status, in $language with letters $wider px wider', async ({ language, wider }) => {
    await visit(browser!, files, { answers, at: '#/wiki/tab/sources', ready: '.wk-source', snapshot: { settings: { language } as never } }, async (page) => {
      await page.addStyleTag({ content: `.wk-status { letter-spacing: ${wider}px; }` })
      for (const width of [320, 360, 390, 480, 760, 1280]) {
        await page.setViewportSize({ height: 1600, width })
        const rows = await page.locator('.wk-source').evaluateAll((all) =>
          all.map((row) => {
            const [badge, main, status] = [...row.children] as HTMLElement[]
            const [name, under] = [...main!.children] as HTMLElement[]
            const words = document.createRange()
            words.selectNodeContents(under!)
            const at = status?.getBoundingClientRect()
            const edge = row.getBoundingClientRect()
            return {
              badge: Math.round(badge!.getBoundingClientRect().left - edge.left),
              beside: !!at && at.top < main!.getBoundingClientRect().bottom,
              covers: !!at && [...words.getClientRects()].some((line) => line.right > at.left && line.left < at.right && line.bottom > at.top && line.top < at.bottom),
              inside: !at || (at.left >= edge.left && at.right <= edge.right),
              title: name!.clientWidth
            }
          })
        )
        expect(rows).toHaveLength(wikiSources.length)
        for (const [i, row] of rows.entries()) {
          const which = `${wikiSources[i]!.id} at ${width}`
          expect(row.covers, which).toBe(false)
          expect(row.inside, which).toBe(true)
          expect(row.title, which).toBeGreaterThanOrEqual(52)
          expect(row.badge, which).toBe(14)
          // With the room for it, a status is still beside the title.
          if (width === 1280 && wikiSources[i]!.status !== 'done') expect(row.beside, which).toBe(true)
        }
      }
    })
  })
})
