// With the sidebar hidden, a page that isn't a conversation has one button to bring it back, over the
// page's top. macOS builds the window's drag area from the page's regions in document order, the last
// one winning: a drag strip that comes after the button takes its clicks, whatever the z-index says.
// So the button comes after the page, and so after any strip a page has.
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

it('draws the button that brings the sidebar back after the page, and its drag strip', () => {
  const app = readFileSync(new URL('../src/renderer/src/App.tsx', import.meta.url), 'utf8')
  const main = app.slice(app.indexOf('<main className="main">'), app.indexOf('</main>'))
  const button = main.indexOf('<DesktopCornerControls />')
  expect(button).toBeGreaterThan(-1)
  expect(button).toBeGreaterThan(main.lastIndexOf('</Suspense>'))
})
