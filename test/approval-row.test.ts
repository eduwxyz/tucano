// The decisions on an approval card: Approve and Refuse, the two real buttons, share one line at every
// width the card has, and "Approve and always allow" follows them as a quiet link at the end of the row
// (it reads on two lines when one doesn't fit, and past two it ends in an ellipsis). Below 560px, and
// in a card narrower than 380px, each takes the card's own line.
import { existsSync, readFileSync } from 'node:fs'
import { chromium, type Browser } from 'playwright'
import { afterAll, expect, it, vi } from 'vitest'

const css = readFileSync(new URL('../src/renderer/src/styles.css', import.meta.url), 'utf8')

// Playwright's own Chromium when this machine has it, otherwise the Chrome already installed (what
// CI runners have), and in neither case a red suite: the file is skipped rather than failing.
const launch = async (): Promise<Browser | undefined> => {
  const tries: Parameters<typeof chromium.launch>[0][] = [{ headless: true }]
  if (!existsSync(chromium.executablePath())) tries.push({ headless: true, channel: 'chrome' })
  for (const options of tries) {
    try {
      return await chromium.launch(options)
    } catch {
      // Try the next one; nothing to report, a missing browser is not a failure of the CSS.
    }
  }
  return undefined
}
const browser = await launch()
// A real browser: on a busy machine a new page alone can pass the default 5 s.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 })
afterAll(async () => {
  await browser?.close()
})

const markup = (label: string, width: number, inCard: boolean): string => `
  <style>${css}</style>
  <style>body { margin: 0 }</style>
  <div ${inCard ? 'class="approval" ' : ''}style="width: ${width}px">
    <div class="approval__actions">
      <button class="btn btn--primary approval__approve">Approve</button>
      <button class="btn approval__refuse-btn">Refuse</button>
      <span class="approval__grow"></span>
      <button class="btn approval__allow"><span class="approval__allow-label">${label}</span></button>
    </div>
  </div>`

// What the row does with a given amount of it, at a given window width. Nothing here asserts a
// font's own metrics: the numbers that matter are relations (one line, no overflow).
const room = async (label: string, width: number, viewport: number, inCard = false) => {
  const page = await browser!.newPage({ viewport: { width: viewport, height: 400 } })
  try {
    await page.setContent(markup(label, width, inCard))
    return await page.locator('.approval__actions').evaluate((actions) => {
      const buttons = [...actions.querySelectorAll('button')]
      const label = actions.querySelector('.approval__allow-label')!
      const box = (el: Element): DOMRect => el.getBoundingClientRect()
      const middle = (el: Element): number => Math.round(box(el).top + box(el).height / 2)
      return {
        // A line is where the buttons' middles sit: the two buttons and the link share one when they share it.
        rows: new Set(buttons.map(middle)).size,
        direction: getComputedStyle(actions).flexDirection,
        width: Math.round(box(actions).width),
        buttons: buttons.map((b) => ({ width: Math.round(box(b).width), height: Math.round(box(b).height) })),
        label: { lines: Math.round(box(label).height / parseFloat(getComputedStyle(label).lineHeight || '16')), wanted: label.scrollHeight, shown: Math.round(box(label).height), clamp: getComputedStyle(label).webkitLineClamp },
        overflow: actions.scrollWidth - actions.clientWidth
      }
    })
  } finally {
    await page.close()
  }
}

it.skipIf(!browser)('keeps Approve, Refuse and the always-allow link on one line', async () => {
  // 517: the card's row at a 1280px window.
  const wide = await room('Approve and always allow', 517, 1280)
  expect(wide.direction).toBe('row')
  expect(wide.rows).toBe(1)
  expect(wide.buttons[0]!.height).toBe(44)
  expect(wide.buttons[1]!.height).toBe(44)
  expect(wide.overflow).toBe(0)
  expect(wide.label.wanted).toBeLessThanOrEqual(wide.label.shown)
  expect(wide.buttons[0]!.width).toBeGreaterThanOrEqual(120)
})

it.skipIf(!browser)('reads the long label on two lines rather than pushing anything down', async () => {
  const tight = await room('Approve and always allow read_file, write_file and list_dir', 389, 1280)
  expect(tight.rows).toBe(1)
  expect(tight.overflow).toBe(0)
  expect(tight.label.clamp).toBe('2')
  expect(tight.buttons[0]!.width).toBeGreaterThanOrEqual(120)
})

it.skipIf(!browser)('ends a label past two lines in an ellipsis, the row still one line', async () => {
  const long = await room('Approve and always allow read_file, write_file, list_dir, refund, create_invoice and send_email through Composio', 517, 1280)
  expect(long.rows).toBe(1)
  expect(long.label.wanted).toBeGreaterThan(long.label.shown)
  expect(long.label.clamp).toBe('2')
  expect(long.overflow).toBe(0)
})

it.skipIf(!browser)('gives each decision the card line when the row cannot hold them', async () => {
  const narrow = await room('Approve and always allow', 275, 420)
  expect(narrow.direction).toBe('column')
  expect(narrow.rows).toBe(3)
  expect(narrow.buttons.slice(0, 2).map((b) => b.width)).toEqual([275, 275])
})

it.skipIf(!browser)('stacks in a narrow card too, in a wide window (a thread panel)', async () => {
  const panel = await room('Approve and always allow', 351, 1280, true)
  expect(panel.direction).toBe('column')
  expect(panel.rows).toBe(3)
  // With room for them, the same card keeps them on one line.
  const wide = await room('Approve and always allow', 480, 1280, true)
  expect(wide.direction).toBe('row')
  expect(wide.rows).toBe(1)
})
