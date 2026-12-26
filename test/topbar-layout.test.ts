// How much of a conversation's name its header shows is the stylesheets' alone, so it needs a browser.
import { existsSync, readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { expect, it } from 'vitest'

// In the order main.tsx loads them: desktop.css and completo.css both change this header.
const css = ['styles', 'skins', 'desktop', 'completo'].map((name) => readFileSync(new URL(`../src/renderer/src/${name}.css`, import.meta.url), 'utf8')).join('\n')
const NAME = 'sales-in-second-half'
const TOPIC = `<span class="topbar__topic">${'What we settle this quarter '.repeat(20)}</span>`
const ROLE = '<span class="tag topbar__role">Support</span>'
const PAIR = '<span class="tag">Only the two of you read it</span>'
const PEOPLE = '<button class="tag">3 people</button>'

// Every letter as wide as the next, so the machine's fonts decide nothing.
const header = (name: string, beside: string, app = ''): string => `<!doctype html><html data-skin="desktop"><style>${css} .topbar { font-family: monospace }</style>
  <div class="app ${app}"><aside class="sidebar"></aside><main class="main"><div class="split"><section class="conversation"><header class="topbar">
    <div class="topbar__title"><button class="topbar__name"><svg width="16" height="16"></svg><h1>${name}</h1></button>${beside}</div>
    <div class="topbar__actions"><button class="icon-btn"></button></div>
  </header></section></div></main></div></html>`

it.skipIf(!existsSync(chromium.executablePath()))("cuts a conversation's name only for what is beside it", async () => {
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage()
    // How much of the name shows, from 0 to 1, and whether the title stays off the actions.
    const measure = async (width: number, name: string, beside: string, app?: string) => {
      await page.setViewportSize({ width, height: 600 })
      await page.setContent(header(name, beside, app))
      return page.locator('.topbar').evaluate((bar) => {
        const h1 = bar.querySelector('h1')!
        const right = (el: Element) => el.getBoundingClientRect().right
        return { shown: h1.clientWidth / h1.scrollWidth, apart: right(bar.querySelector('.topbar__title')!.lastElementChild!) <= bar.querySelector('.topbar__actions')!.getBoundingClientRect().left }
      })
    }
    for (const width of [390, 900, 1280]) expect(await measure(width, NAME, ''), `alone at ${width}`).toEqual({ shown: 1, apart: true })
    // A narrow chat hides the topic and the role, and focus mode everything beside the name.
    const months = 'planning-for-the-second-half-of-the-year'
    for (const beside of [TOPIC, ROLE]) expect(await measure(900, months, beside), `narrow, ${beside}`).toMatchObject({ shown: 1 })
    expect(await measure(840, 'their-first-and-last-name', PAIR, '" style="--sidebar-w: 400px')).toMatchObject({ shown: 1 })
    expect(await measure(900, months, PEOPLE + TOPIC, 'is-focused')).toMatchObject({ shown: 1 })
    // A name longer than the line still ends before the actions.
    const long = await measure(390, 'a-very-long-name-'.repeat(20), '')
    expect(long.apart).toBe(true)
    expect(long.shown).toBeLessThan(1)
    // With a topic beside it, a long name still leaves room for that.
    const both = await measure(1280, 'a-very-long-name-'.repeat(20), TOPIC)
    expect(both.apart).toBe(true)
    expect(both.shown).toBeLessThan(0.5)
  } finally { await browser.close() }
})
