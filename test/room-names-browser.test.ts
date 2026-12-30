// Long names in the column of who is in a channel, laid out in a real browser and in the app itself
// (test/fixtures/room-names.ts): they end in an ellipsis inside the column, and what is said beside them, an agent's role
// or that this is you, is still there. Playwright's Chromium when this machine has it, otherwise the Chrome installed;
// with neither, skipped.
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { chromium } from 'playwright'
import type { Browser, Page } from 'playwright'
import { createServer } from 'vite'
import type { ViteDevServer } from 'vite'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const FIXTURE = 'test/fixtures/room-names.ts'
const launch = async (): Promise<Browser | undefined> => {
  try {
    return await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' })
  } catch {
    return undefined
  }
}
const browser = await launch()
vi.setConfig({ hookTimeout: 120_000, testTimeout: 120_000 })

let server: ViteDevServer
let address = ''

interface Words {
  // Whether they don't fit, and so end in an ellipsis.
  cut: boolean
  left: number
  right: number
  // What the mouse resting on them says.
  title: string | null
  width: number
}
interface Row {
  beside?: Words
  // Where what the row holds begins, after its picture, and ends.
  from: number
  name: Words
  to: number
}
// The rows of the column, by the name in each.
const rowsOf = async (page: Page): Promise<Map<string, Row>> => {
  const rows = await page.locator('.in-room__row').evaluateAll((all) => {
    const wordsOf = (el: Element, words = el): Words => {
      const { left, right, width } = el.getBoundingClientRect()
      return {
        cut: words.scrollWidth > words.clientWidth && getComputedStyle(words).textOverflow === 'ellipsis',
        left,
        right,
        title: el.getAttribute('title'),
        width
      }
    }
    return all.map((el): [string, Row] => {
      const name = el.querySelector('.in-room__name')!
      const beside = el.querySelector('.in-room__role')
      const { columnGap, paddingRight } = getComputedStyle(el)
      return [
        name.textContent,
        {
          ...(beside ? { beside: wordsOf(beside, beside.firstElementChild!) } : {}),
          from: el.firstElementChild!.getBoundingClientRect().right + Number(columnGap.replace('px', '')),
          name: wordsOf(name),
          to: el.getBoundingClientRect().right - Number(paddingRight.replace('px', ''))
        }
      ]
    })
  })
  return new Map(rows)
}
// The channel in a window this wide, as `you` sees it, with the column open.
const visit = async (width: number, you: string, check: (rows: Map<string, Row>, page: Page) => Promise<void> | void): Promise<void> => {
  const page = await browser!.newPage({ viewport: { height: 900, width } })
  page.setDefaultTimeout(60_000)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  try {
    await page.goto(`${address}?you=${you}#/c/vendas`)
    const button = page.locator('.topbar__who')
    await button.waitFor()
    // A narrow window opens it only when asked.
    if ((await button.getAttribute('aria-pressed')) === 'false') {
      await button.click()
    }
    await page.locator('.in-room').waitFor()
    await page.evaluate(async () => {
      await document.fonts.ready
    })
    await check(await rowsOf(page), page)
    expect(errors).toStrictEqual([])
  } finally {
    await page.close()
  }
}

const ME = 'Bia Exemplo de Sobrenome Muito Mais Comprido'
const LONG = 'Assistente de Contratos, Licitações e Convênios'
const BOTH = 'Assistente de Suporte e Relações Internacionais'
const ALONE = 'Assistente de Pesquisas e Relatórios'
const PEOPLE = ['Maria Fictícia de Albuquerque Cavalcanti', 'Joaquimfictíciodealbuquerquecavalcanti']

describe.skipIf(!browser)('the names of who is in a channel', () => {
  beforeAll(async () => {
    server = await createServer({
      appType: 'custom',
      cacheDir: path.join(tmpdir(), 'room-names-vite'),
      configFile: false,
      optimizeDeps: {
        entries: [FIXTURE],
        include: ['react/jsx-runtime', 'react/jsx-dev-runtime']
      },
      oxc: { jsx: { runtime: 'automatic' } },
      resolve: { dedupe: ['react', 'react-dom'] },
      server: { hmr: false, host: '127.0.0.1', port: 0 }
    })
    server.middlewares.use((request, response, next) => {
      if (!/^\/(?:\?.*)?$/u.test(request.url ?? '')) {
        next()
        return
      }
      response.setHeader('Content-Type', 'text/html')
      response.end(
        `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="/${FIXTURE}"></script></body></html>`
      )
    })
    await server.listen()
    address = server.resolvedUrls?.local[0] ?? ''
  })

  afterAll(async () => {
    await browser?.close()
    await server.close()
  })

  it.each([1280, 390, 320])('end inside the column, with what is beside them in sight, at %i', async (width) => {
    await visit(width, 'bia', (rows) => {
      const out = [...rows].filter(([, { beside, name, to }]) => name.right > to + 1 || (beside !== undefined && (beside.right > to + 1 || beside.left < name.right)))
      expect(out).toStrictEqual([])
      // These don't fit in any of the three windows, whatever the system's own font is.
      expect(rows.get(BOTH)).toMatchObject({
        beside: { cut: true },
        name: { cut: true }
      })
      expect(rows.get(BOTH)!.beside!.width).toBeGreaterThan(50)
      expect(rows.get(BOTH)!.name.width).toBeGreaterThan(50)
      expect(rows.get(ME)).toMatchObject({
        beside: { cut: false },
        name: { cut: true }
      })
      expect(rows.get(LONG)).toMatchObject({
        beside: { cut: false },
        name: { cut: true }
      })
    })
  })

  it('end in an ellipsis with nothing beside them too', async () => {
    await visit(1280, 'bia', (rows) => {
      const names = [ALONE, ...PEOPLE].map((name) => rows.get(name)!)
      expect(names.map(({ name }) => name.cut)).toStrictEqual([true, true, true])
      // As far as the row goes. The browser measures in fractions of a pixel.
      expect(names.map(({ name, to }) => Math.round(to - name.right))).toStrictEqual([0, 0, 0])
    })
  })

  it('are whole when they fit, and the role takes the rest of the row', async () => {
    await visit(1280, 'davi', (rows) => {
      const short = ['Caio', 'Davi', 'Lia'].map((name) => rows.get(name)!)
      expect(short.map(({ beside, name }) => [name.cut, beside?.cut])).toStrictEqual([
        [false, false],
        [false, false],
        [false, true]
      ])
      // The name right after the picture, then the row's own gap, and the role to the end of the row.
      expect(short.map(({ beside, from, name, to }) => [name.left - from, beside!.left - name.right, to - beside!.right].map(Math.round))).toStrictEqual([
        [0, 11, 0],
        [0, 11, 0],
        [0, 11, 0]
      ])
    })
  })

  it('are said whole by the mouse resting on them', async () => {
    await visit(1280, 'bia', async (rows, page) => {
      expect(rows.get(ME)!.name.title).toBe(ME)
      expect(rows.get(LONG)!.name.title).toBe(LONG)
      // Whoever opens a conversation when pressed says so, with the whole name.
      expect(PEOPLE.map((name) => rows.get(name)!.name.title)).toStrictEqual([null, null])
      for (const name of PEOPLE) {
        await page.getByTitle(`Message ${name}`, { exact: true }).waitFor()
      }
    })
  })
})
