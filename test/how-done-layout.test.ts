// CSS/DOM proof of the "How it was done" row: it takes the full width of the reply's text instead
// of stopping at 560px, has 12px of top padding, and does not overflow wide or narrow viewports.
import { existsSync, readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { expect, it } from 'vitest'

const styles = readFileSync(new URL('../src/renderer/src/styles.css', import.meta.url), 'utf8')
const work = readFileSync(new URL('../src/renderer/src/work.css', import.meta.url), 'utf8')
const css = `${styles}\n${work}`

const BAR = '<span class="work-bar" aria-hidden="true"><span><i></i></span></span>'
const ROW = `<button type="button" class="how-done" data-use="work_how"><span class="how-done__main"><span class="how-done__title"><b>How it was done</b></span>${BAR}</span><span class="how-done__time">4 min</span></button>`
const REPLY = `
  <article class="msg msg--agent">
    <div class="msg__gutter"><span class="avatar" style="width:34px;height:34px"></span></div>
    <div class="msg__body">
      <div class="md msg__text"><p>All 20 tests passed and the suite is green now.</p></div>
      <div class="msg__record">${ROW}</div>
    </div>
  </article>`
const RESULT = `<section class="rcard">${ROW}</section>`
const PAGE = `<main class="main"><div class="messages">${REPLY}${RESULT}</div></main>`

const cases = [
  { name: 'wide 1440x900', width: 1440, height: 900 },
  { name: 'narrow 420x900', width: 420, height: 900 }
]

for (const c of cases) {
  it.skipIf(!existsSync(chromium.executablePath()))(`spans the reply text at 12px top padding without overflow: ${c.name}`, async () => {
    const browser = await chromium.launch({ headless: true })
    try {
      const page = await browser.newPage({ viewport: { width: c.width, height: c.height } })
      await page.setContent(`<style>${css}</style>${PAGE}`)
      await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important }' })
      await page.waitForTimeout(50)
      const m = await page.evaluate(() => {
        const round = (r: DOMRect): number => Math.round(r.width * 10) / 10
        const text = document.querySelector('.msg__text')!
        const row = document.querySelector('.msg__record > .how-done')!
        const card = document.querySelector('.rcard')!
        const cardRow = document.querySelector('.rcard > .how-done')!
        const msg = document.querySelector('.msg')!
        return {
          textWidth: round(text.getBoundingClientRect()),
          rowWidth: round(row.getBoundingClientRect()),
          rowLeft: Math.round(row.getBoundingClientRect().left),
          rowRight: Math.round(row.getBoundingClientRect().right),
          paddingTop: getComputedStyle(row).paddingTop,
          maxWidth: getComputedStyle(row).maxWidth,
          rowHover: [...document.styleSheets].flatMap((s) => [...s.cssRules]).some((r) => r.cssText.includes('.how-done:hover') && r.cssText.includes('var(--hover)')),
          cardWidth: round(card.getBoundingClientRect()),
          cardClientWidth: card.clientWidth,
          cardRowWidth: round(cardRow.getBoundingClientRect()),
          cardPaddingTop: getComputedStyle(cardRow).paddingTop,
          docOverflow: document.documentElement.scrollWidth - window.innerWidth,
          msgOverflow: msg.scrollWidth - msg.clientWidth,
          rowOverflow: row.scrollWidth - row.clientWidth
        }
      })
      expect(m.maxWidth).toBe('none')
      expect(m.paddingTop).toBe('12px')
      expect(m.rowHover).toBe(true)
      expect(Math.abs(m.rowWidth - m.textWidth)).toBeLessThanOrEqual(1)
      if (c.width > 560) expect(m.rowWidth).toBeGreaterThan(560)
      expect(m.rowLeft).toBeGreaterThanOrEqual(0)
      expect(m.rowRight).toBeLessThanOrEqual(c.width)
      expect(m.docOverflow).toBeLessThanOrEqual(0)
      expect(m.msgOverflow).toBeLessThanOrEqual(0)
      expect(m.rowOverflow).toBeLessThanOrEqual(0)
      expect(m.cardPaddingTop).toBe('12px')
      expect(Math.abs(m.cardRowWidth - m.cardClientWidth)).toBeLessThanOrEqual(1)
    } finally {
      await browser.close()
    }
  })
}
