// The head of a folder in the documents: on a phone its name was cut to two letters by the buttons beside it. In the app
// itself and in a real browser (test/helpers/app-page.ts).
import type { Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { DocFolder, DocsTree } from '../src/shared/docs'
import { buildApp, openBrowser, visit } from './helpers/app-page'

// The whole app opens in each test.
vi.setConfig({ testTimeout: 60_000 })
const browser = await openBrowser()
let files: Map<string, Buffer>
beforeAll(async () => {
  if (browser) files = await buildApp()
}, 120_000)
afterAll(async () => await browser?.close())

// Only the agents of one sector and their people see it, which its button says in full.
const SECTOR = { color: 'sky', grants: {}, handle: 'lia', id: 'lia', modelId: 'sonnet', name: 'Lia', role: 'Sales', sectorName: 'Relationship with the customers of service' }
const folderOf = (name: string, access: DocFolder['access'] = null): DocFolder => ({ access, createdAt: 0, createdBy: 'bia', id: 'folder', name, needsApproval: false, parentId: null, privateTo: null, rule: '' })
const treeOf = (...folder: Parameters<typeof folderOf>): DocsTree => ({ can: { folder: 'edit' }, dates: [], docs: [], folders: [folderOf(...folder)], forAll: ['folder'] }) as DocsTree

const USUAL = 'Contracts'
// How wide the letters are goes by the machine: on the narrowest phones, this one may not fit in every one.
const TWO_WORDS = 'Customer contracts'
const LONG = 'Contracts signed by the customers of service and support, by year'
const HEAD = '.dc-fhead'
interface Head {
  inside: boolean // all of it, in the page, with the line above that says where one is
  name: { oneLine: boolean; whole: boolean }
  under: boolean // the buttons, below the name
}
const headOf = async (page: Page, width: number): Promise<Head> => {
  await page.setViewportSize({ height: 800, width })
  return await page.locator(HEAD).evaluate((head) => {
    const name = head.querySelector('h3')!
    const at = name.getBoundingClientRect()
    const buttons = [...head.querySelectorAll('button')].map((button) => button.getBoundingClientRect())
    const around = head.getBoundingClientRect()
    const where = document.querySelector('.dc-crumbs')!
    return {
      inside: where.scrollWidth <= where.clientWidth && [at, ...buttons].every(({ left, right }) => left >= around.left - 0.5 && right <= around.right + 0.5),
      name: { oneLine: at.height < 2 * parseFloat(getComputedStyle(name).fontSize), whole: name.scrollWidth <= name.clientWidth },
      under: buttons.every(({ top }) => top >= at.bottom)
    }
  })
}
const open = async (name: string, check: (page: Page) => Promise<void>): Promise<void> => await visit(browser!, files, { answers: { docs: treeOf(name) }, at: '#/documents/folder', ready: `${HEAD} h3` }, check)

describe.skipIf(!browser)('the head of a folder', () => {
  it('has the whole of a usual name on a phone, over the buttons', async () => {
    await open(USUAL, async (page) => {
      for (const width of [320, 360, 390, 430]) expect(await headOf(page, width), `${width}`).toEqual({ inside: true, name: { oneLine: true, whole: true }, under: true })
    })
    await open(TWO_WORDS, async (page) => {
      for (const width of [390, 430]) expect(await headOf(page, width), `${width}`).toEqual({ inside: true, name: { oneLine: true, whole: true }, under: true })
    })
  })

  it('cuts only a name longer than the line, and keeps the buttons in the page', async () => {
    for (const name of [LONG, LONG.replaceAll(' ', '')]) {
      await open(name, async (page) => {
        for (const width of [320, 390]) expect(await headOf(page, width), `${width}`).toEqual({ inside: true, name: { oneLine: true, whole: false }, under: true })
      })
    }
  })

  it('gives who sees it more lines when it is long, with the other buttons beside it', async () => {
    const answers = { docs: treeOf(USUAL, { agents: {}, people: {}, sectors: { lia: 'read' } }) }
    await visit(browser!, files, { answers, at: '#/documents/folder', ready: `${HEAD} h3`, snapshot: { agents: [SECTOR] as never } }, async (page) => {
      for (const width of [320, 390]) {
        expect(await headOf(page, width), `${width}`).toEqual({ inside: true, name: { oneLine: true, whole: true }, under: true })
        const [who, add] = [await page.locator(`${HEAD} .btn--ghost`).boundingBox(), await page.locator(`${HEAD} .btn--primary`).boundingBox()]
        expect(await page.locator(`${HEAD} .btn--ghost`).textContent()).toContain(SECTOR.sectorName)
        expect(add!.y, `${width}`).toBeLessThan(who!.y + who!.height)
      }
    })
  })

  it('keeps the name and the buttons on one line where there is room', async () => {
    await open(USUAL, async (page) => {
      for (const width of [760, 1280]) expect(await headOf(page, width), `${width}`).toEqual({ inside: true, name: { oneLine: true, whole: true }, under: false })
    })
  })
})
