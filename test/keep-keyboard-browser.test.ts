// What is beside a conversation closes with the keyboard in it, and what is typed next goes to the conversation's own field:
// it went nowhere. In the app itself and in a real browser (test/helpers/app-page.ts).
import type { Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Artifact, Message, Run, Step } from '../src/shared/types'
import { buildApp, openBrowser, visit, type Visit } from './helpers/app-page'

// The whole app opens in each test.
vi.setConfig({ testTimeout: 60_000 })
const browser = await openBrowser()
let files: Map<string, Buffer>
beforeAll(async () => {
  if (browser) files = await buildApp()
}, 120_000)
afterAll(async () => void (await browser?.close()))

const says = (id: string, text: string, more: Partial<Message> = {}): Message => ({ at: 1, author: { id: 'bia', kind: 'person' }, conversationId: 'sales', id, text, ...more })
const file: Artifact = { agentId: 'lia', conversationId: 'sales', createdAt: 2, id: 'prices', kind: 'text', messageId: 'reply', name: 'prices.txt', size: 12, source: '/prices.txt', title: 'Prices' }
// Long enough for its work to be shown as one.
const step = (id: string): Step => ({ at: 1, id, label: `Read ${id}`, ms: 60_000, status: 'done', tool: 'read_file' })
const run: Run = { artifactIds: ['prices'], endedAt: 600_000, job: 'offer', startedAt: 1, status: 'done', steps: ['prices.txt', 'costs.txt', 'sales.txt', 'march.txt'].map(step) }
const SALES: Visit = {
  at: '#/c/sales',
  ready: '.thread-reply__main',
  snapshot: {
    artifacts: [file],
    messages: [
      says('offer', 'Which prices are ours?'),
      says('answer', 'The ones of March', { threadId: 'offer' }),
      says('reply', 'They are in the file', { at: 2, author: { id: 'lia', kind: 'agent' }, run })
    ]
  },
  // No room here for the column of who is in it to open by itself.
  width: 1000
}
const BESIDE = '.side-panel, .in-room'
const FIELD = '.split > .conversation .composer textarea'
const THREAD = '.side-panel--thread .composer textarea'
const openThread = async (page: Page): Promise<void> => {
  await page.locator('.thread-reply__main').click()
  await page.locator(THREAD).waitFor()
}
const openFile = async (page: Page): Promise<void> => {
  await page.locator('.artifact-card__open', { hasText: 'Open' }).click()
  await page.locator('.side-panel--artifact').waitFor()
}
const openWork = async (page: Page): Promise<void> => {
  await page.locator('[data-use="work_how"]').click()
  await page.locator('.side-panel--work').waitFor()
}
const openWho = async (page: Page): Promise<void> => {
  await page.locator('.topbar__who').click()
  await page.locator('.in-room').waitFor()
}
const PANELS = [
  { close: '.side-panel [aria-label="Close the thread"]', open: openThread, what: 'a thread' },
  { close: '.side-panel__head > button:last-child', open: openFile, what: 'a file' },
  { close: '.work-panel__head > button:last-child', open: openWork, what: 'a piece of work' },
  { close: '.in-room__head [aria-label="Close"]', open: openWho, what: 'who is in it' }
]
const closed = async (page: Page): Promise<void> => await page.locator(BESIDE).first().waitFor({ state: 'detached' })
// What the conversation's own field has once the person goes on typing.
const written = async (page: Page): Promise<string> => {
  await closed(page)
  await page.keyboard.type('Hi')
  return await page.locator(FIELD).inputValue()
}

describe.skipIf(!browser)('the keyboard, as what is beside a conversation closes', () => {
  it('goes on in the conversation after Esc in the field of a thread, which keeps its draft', async () => {
    await visit(browser!, files, SALES, async (page) => {
      await openThread(page)
      await page.locator(THREAD).focus()
      await page.keyboard.type('Later')
      await page.keyboard.press('Escape')
      expect(await written(page)).toBe('Hi')
      await openThread(page)
      expect(await page.locator(THREAD).inputValue()).toBe('Later')
    })
  })

  it.each(PANELS)('goes on there from the button that closes $what', async ({ close, open }) => {
    await visit(browser!, files, SALES, async (page) => {
      await open(page)
      await page.locator(close).focus()
      await page.keyboard.press('Enter')
      expect(await written(page)).toBe('Hi')
    })
  })

  it('sends nothing while the Enter that closed it is still down, and sends with the next one', async () => {
    await visit(browser!, files, SALES, async (page) => {
      const sent = async (): Promise<number> => await page.evaluate(() => window.appPage!.asked.filter(({ method }) => method === 'sendMessage').length)
      await page.locator(FIELD).fill('Not yet')
      await openThread(page)
      await page.locator(PANELS[0]!.close).focus()
      // Down again without going up: what a key held down says.
      for (let i = 0; i < 4; i++) await page.keyboard.down('Enter')
      await closed(page)
      expect(await page.locator(FIELD).evaluate((one) => one === document.activeElement)).toBe(true)
      expect(await page.locator(FIELD).inputValue()).toBe('Not yet')
      expect(await sent()).toBe(0)
      await page.keyboard.up('Enter')
      await page.keyboard.press('Enter')
      await expect.poll(sent).toBe(1)
    })
  })

  it('goes on there from a thread over the whole page', async () => {
    await visit(browser!, files, SALES, async (page) => {
      await openThread(page)
      await page.locator('.side-panel [aria-label="Expand"]').click()
      await page.locator(FIELD).waitFor({ state: 'hidden' })
      await page.locator(PANELS[0]!.close).focus()
      await page.keyboard.press('Enter')
      expect(await written(page)).toBe('Hi')
    })
  })

  it('goes to the thread under a file, not to the conversation', async () => {
    await visit(browser!, files, SALES, async (page) => {
      await openThread(page)
      await openFile(page)
      await page.locator(PANELS[1]!.close).focus()
      await page.keyboard.press('Enter')
      await page.locator(THREAD).waitFor()
      await page.keyboard.type('Hi')
      expect(await page.locator(THREAD).inputValue()).toBe('Hi')
      expect(await page.locator(FIELD).inputValue()).toBe('')
    })
  })

  it('stays where it was, when that is out of what Esc closes', async () => {
    await visit(browser!, files, SALES, async (page) => {
      await openThread(page)
      await page.locator('.topbar__who').focus()
      await page.keyboard.press('Escape')
      await closed(page)
      expect(await page.locator('.topbar__who').evaluate((one) => one === document.activeElement)).toBe(true)
    })
  })

  it('stays nowhere after Esc, for whoever had only the mouse in the page', async () => {
    await visit(browser!, files, SALES, async (page) => {
      await openThread(page)
      await page.evaluate(() => (document.activeElement as HTMLElement).blur())
      await page.keyboard.press('Escape')
      expect(await written(page)).toBe('')
    })
  })

  it.each(PANELS)('is left as it was by a click that closes $what', async ({ close, open }) => {
    await visit(browser!, files, SALES, async (page) => {
      await open(page)
      await page.locator(close).click()
      expect(await written(page)).toBe('')
    })
  })

  it('brings out no keyboard on the screen of a tablet', async () => {
    await visit(browser!, files, SALES, async (page) => {
      await page.evaluate(() => {
        const real = window.matchMedia.bind(window)
        window.matchMedia = (query) => (query === '(hover: none) and (pointer: coarse)' ? ({ matches: true } as MediaQueryList) : real(query))
      })
      await openThread(page)
      await page.locator(THREAD).focus()
      await page.keyboard.press('Escape')
      expect(await written(page)).toBe('')
    })
  })
})
