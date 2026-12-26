// A shimmer is a light that moves behind letters with no color of their own: the window paints them again
// at every frame. Under letters with a color nobody sees it, and it costs the same, for as long as an agent
// works. So the light moves only where it shows. Which rule wins needs a browser: linkedom has no cascade.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, type Browser } from 'playwright'
import { afterAll, expect, it, vi } from 'vitest'

const SRC = join(import.meta.dirname, '..', 'src/renderer/src')
// Every stylesheet, in the order the window loads them.
const css = [...readFileSync(join(SRC, 'main.tsx'), 'utf8').matchAll(/^import '\.\/(.+\.css)'/gm)].map((m) => readFileSync(join(SRC, m[1]!), 'utf8')).join('\n')

// Playwright's own Chromium, or the Chrome already installed (what CI runners have); with neither, skipped.
const launch = async (): Promise<Browser | undefined> => {
  for (const options of [{}, { channel: 'chrome' }]) {
    try {
      return await chromium.launch(options)
    } catch {
      // The next one.
    }
  }
  return undefined
}
const browser = await launch()
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 })
afterAll(async () => {
  await browser?.close()
})

// The lines that shimmer, as Conversation.tsx and Board.tsx build them.
const LINES = `
  <div class="steps is-working"><div class="steps__live"><span class="steps__pulse"></span><span id="step" class="steps__now shimmer">Ran a command</span></div></div>
  <span class="thread-reply__status is-live"><span id="card" class="shimmer">Replying</span></span>
  <button class="thread-link"><span id="link" class="shimmer">Ana is replying</span></button>
  <div class="thread__divider"><span id="divider" class="shimmer">Ana is replying</span></div>
  <div class="bd-bub it"><span id="board" class="bd-shimmer">Ran a command…</span></div>`

it.skipIf(!browser)('moves a light behind the letters only where the letters let it show', async () => {
  const page = await browser!.newPage()
  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    await page.emulateMedia({ reducedMotion })
    for (const place of ['conversation', 'side-panel side-panel--thread', 'bd']) {
      await page.setContent(`<style>${css}</style><div class="${place}">${LINES}</div>`)
      const lines = await page.evaluate(() =>
        Object.fromEntries(
          [...document.querySelectorAll('.shimmer, .bd-shimmer')].map((el) => {
            const moves = el.getAnimations().some((a) => a instanceof CSSAnimation && /^(shimmer|bd-shine)$/.test(a.animationName) && a.playState === 'running')
            return [el.id, { moves, shows: getComputedStyle(el).color === 'rgba(0, 0, 0, 0)' }]
          })
        )
      )
      expect(Object.keys(lines)).toHaveLength(5)
      expect(Object.entries(lines).filter(([, l]) => l.moves && !l.shows), `${place}, ${reducedMotion}`).toEqual([])
      // Where it shows, it goes on moving.
      if (reducedMotion === 'no-preference') expect([lines.card, lines.link], place).toEqual([{ moves: true, shows: true }, { moves: true, shows: true }])
    }
  }
})
