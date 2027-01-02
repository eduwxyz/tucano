// The Board's fields wear one focus ring. The card panel's message field draws it on its box
// (.bd-composer:focus-within) and a to-do's fields draw their own, but the Board's catch-all
// `.bd :focus-visible` outline outweighed each field's `outline: none`, and a text field matches
// :focus-visible on a click too: the message field showed a second ring inside the first, and a
// to-do's fields one around theirs, with the catch-all's corners.
import { existsSync, readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { expect, it } from 'vitest'

const css = readFileSync(new URL('../src/renderer/src/styles.css', import.meta.url), 'utf8')
const board = readFileSync(new URL('../src/renderer/src/components/Board.tsx', import.meta.url), 'utf8')

const ring = (page: import('playwright').Page, sel: string) =>
  page.locator(sel).evaluate((el) => {
    const s = getComputedStyle(el)
    return { outline: s.outlineStyle, shadow: s.boxShadow, radius: s.borderRadius }
  })

it.skipIf(!existsSync(chromium.executablePath()))('draws one focus ring on the Board’s message field and on a to-do’s fields', async () => {
  // The boxes as Board.tsx names them: the one around the message field, and the to-do's form.
  const composer = /<div className="([^"]+)">\s*<textarea ref=\{area\}/.exec(board)?.[1]
  const form = /<div className="([^"]+)">\s*<input className="title-in"/.exec(board)?.[1]
  expect(composer).toBeTruthy()
  expect(form).toBeTruthy()

  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 700 } })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setContent(`
      <style>${css}</style>
      <div class="bd"><aside class="bd-side" role="dialog"><div class="bd-side-body">
        <div class="${composer}"><textarea rows="1" placeholder="Write to Lia…"></textarea><button disabled>↑</button></div>
        <button class="bd-btn ink">Open in the conversation</button>
        <div class="${form}">
          <input class="title-in" value="Write the release notes" />
          <label>Details for the agent<textarea></textarea></label>
          <label>Where<select><option>DM</option></select></label>
          <label>Due<input type="date" /></label>
        </div>
      </div></aside></div>`)

    // A click, not Tab: a text field takes the keyboard's focus style either way.
    await page.locator(`.${composer} textarea`).click()
    expect(await page.locator(`.${composer} textarea`).evaluate((el) => el.matches(':focus-visible'))).toBe(true)
    const field = await ring(page, `.${composer} textarea`)
    expect(field.outline).toBe('none')
    expect(field.shadow).toBe('none')
    // The ring is the box's.
    expect((await ring(page, `.${composer}`)).shadow).toContain('inset')

    // What has no ring of its own keeps the Board's outline on the keyboard's focus.
    await page.keyboard.press('Tab')
    expect(await page.evaluate(() => document.activeElement?.className)).toBe('bd-btn ink')
    expect((await ring(page, '.bd-btn.ink')).outline).toBe('solid')

    // A to-do's fields are their own box: the ring they draw stays, alone and in the field's own shape.
    for (const sel of [`.${form} .title-in`, `.${form} textarea`, `.${form} select`, `.${form} input[type="date"]`]) {
      const shape = (await ring(page, sel)).radius
      await page.locator(sel).focus()
      const focused = await ring(page, sel)
      expect(focused.outline, sel).toBe('none')
      expect(focused.shadow, sel).toContain('inset')
      expect(focused.radius, sel).toBe(shape)
    }
  } finally {
    await browser.close()
  }
})
