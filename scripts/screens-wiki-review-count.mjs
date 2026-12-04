// Frames and numbers for the Wiki findings count in the Knowledge tab strip. Adapted from
// scripts/screens-wiki-tools.mjs. Run after a build:
//   node scripts/screens-wiki-review-count.mjs <out-dir> [before|after]
// A throwaway TUCANO_DATA, the seed and fake engines keep the installed profile and accounts alone.
// Everything reported here is read from the rendered window: boxes, computed styles, focus and errors.
import { _electron as electron } from 'playwright'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const out = process.argv[2] ?? 'C:/tmp/frames/wiki-tab-count'
const tag = process.argv[3] === 'before' ? 'before' : 'after'
mkdirSync(out, { recursive: true })
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: process.cwd(), encoding: 'utf8' }).trim()
const data = mkdtempSync(join(tmpdir(), 'tucano-wiki-count-'))
const env = { ...process.env, TUCANO_DATA: data, TUCANO_SEED: '1', TUCANO_FAKE_ENGINES: '1', TUCANO_LOCALE: 'en-US' }
delete env.ELECTRON_RUN_AS_NODE
delete env.ELECTRON_RENDERER_URL

const errors = []
const launch = async (width, height) => {
  const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env })
  const win = await app.firstWindow()
  win.on('pageerror', (e) => errors.push(String(e)))
  win.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await win.setViewportSize({ width, height })
  await win.waitForSelector('.sidebar', { timeout: 30000 })
  await win.waitForTimeout(900)
  return { app, win }
}

// The first run makes the workspace, the wiki folder and its index. Then the wiki gets two pages
// and one open finding, written the way the curator would leave them.
const first = await launch(1440, 900)
await first.app.close()
const pagesDir = join(data, 'wiki', 'pages')
mkdirSync(pagesDir, { recursive: true })
for (const [file, title, body] of [
  ['release-discipline', 'Release discipline', 'A build reaches the person through one gate.'],
  ['wiki-graph', 'The wiki graph', 'Pages are nodes and links are edges.']
]) writeFileSync(join(pagesDir, `${file}.md`), `---\ntipo: Topic\n---\n\n# ${title}\n\n${body}\n\nIt links to [[${file === 'release-discipline' ? 'wiki-graph' : 'release-discipline'}]].\n`)
const index = join(data, 'wiki.db')
if (!existsSync(index)) throw new Error(`no scratch wiki index at ${index}`)
{
  const db = new DatabaseSync(index)
  db.prepare('INSERT OR REPLACE INTO findings (id, key, at, kind, pages, text, name, change_id, state) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    'scratch-finding', 'scratch-finding', Date.now(), 'stale', JSON.stringify(['Release discipline']), 'A date on this page is out of date.', 'Finding', null, 'open'
  )
  db.close()
}

const { app, win } = await launch(1440, 900)
await win.locator('.sidebar button[data-hub="knowledge"]').first().click()
await win.waitForSelector('.hub__tabs', { timeout: 20000 })
await win.locator('.hub__tab[data-tab="wiki"]').click()
await win.waitForSelector('.wk-stage', { timeout: 20000 })
await win.waitForTimeout(1400)

const measure = () => win.evaluate(() => {
  const box = (el) => {
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right), bottom: Math.round(r.bottom) }
  }
  const tab = document.querySelector('.hub__tab[data-tab="wiki"]')
  const count = document.querySelector('.hub__tab-count')
  const wrap = tab?.closest('.hub__tab-wrap')
  const row = document.querySelector('.hub__tabs')
  const hub = document.querySelector('.hub')
  const panel = document.querySelector('.wk-panel')
  const watch = document.querySelector('.wk-watch')
  const text = (el) => (el?.textContent ?? '').trim()
  const style = (el) => el ? { display: getComputedStyle(el).display, outlineStyle: getComputedStyle(el).outlineStyle, outlineWidth: getComputedStyle(el).outlineWidth, outlineColor: getComputedStyle(el).outlineColor, boxShadow: getComputedStyle(el).boxShadow, color: getComputedStyle(el).color, background: getComputedStyle(el).backgroundColor } : null
  return {
    visibleLabels: {
      tabs: [...document.querySelectorAll('.hub__tab')].map((el) => text(el)),
      wikiTab: text(tab),
      count: count ? text(count) : null,
      countName: count?.getAttribute('aria-label') ?? null,
      watchChips: [...(watch?.querySelectorAll('button') ?? [])].map((b) => text(b)),
      reviewTitle: panel ? text(panel.querySelector('.pane-head__title, .phead__title, h2, h3')) : null,
      reviewOpen: !!panel
    },
    boxes: { wrapper: box(wrap), tab: box(tab), count: box(count), row: box(row), hub: box(hub), panel: box(panel) },
    styles: { wrapper: style(wrap), tab: style(tab), count: style(count) },
    structure: {
      countIsButton: count?.tagName === 'BUTTON',
      countOutsideTab: !!(count && tab && !tab.contains(count) && count.parentElement === tab.parentElement),
      countTabStop: count ? count.tabIndex >= 0 : null,
      tabRole: tab?.getAttribute('role') ?? null,
      tabSelected: tab?.getAttribute('aria-selected') ?? null,
      rowOverflow: row ? row.scrollWidth - row.clientWidth : null,
      rowOverflowX: row ? getComputedStyle(row).overflowX : null,
      pageOverflow: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
      hubOverflow: hub ? Math.max(0, hub.scrollWidth - hub.clientWidth) : null
    }
  }
})

// Keyboard proof: Tab from the active tab button must stop on the count button; Shift+Tab must
// come back to the tab button. Both must show a focus ring that is actually painted.
const focusProof = async () => {
  await win.evaluate(() => document.activeElement?.blur?.())
  const describe = () => win.evaluate(() => {
    const el = document.activeElement
    if (!el) return null
    const s = getComputedStyle(el)
    return {
      role: el.getAttribute('role') ?? null,
      cls: el.className ?? '',
      name: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 80),
      isWikiTab: el.matches?.('.hub__tab[data-tab="wiki"]') ?? false,
      isCount: el.matches?.('.hub__tab-count') ?? false,
      focusVisible: el.matches?.(':focus-visible') ?? false,
      outline: `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor}`,
      boxShadow: s.boxShadow,
      ringPainted: el.matches?.(':focus-visible') === true && s.boxShadow !== 'none'
    }
  })
  await win.locator('.hub__tab[data-tab="wiki"]').focus()
  await win.keyboard.press('Tab')
  await win.keyboard.press('Shift+Tab')
  await win.waitForTimeout(300) // let the focus ring's transition settle before measuring it
  const first = await describe()
  await win.keyboard.press('Tab')
  await win.waitForTimeout(300)
  const second = await describe()
  return { tab: first, count: second }
}

const shot = async (name) => {
  const frame = `${tag}-${name}.png`
  await win.screenshot({ path: join(out, frame), animations: 'disabled' })
  return frame
}

const rows = []
for (const [width, height, name] of [[1440, 900, '1440'], [420, 900, '420']]) {
  await win.setViewportSize({ width, height })
  await win.waitForTimeout(900)
  const wiki = await measure()
  const wikiFrame = await shot(`${name}-wiki`)
  const focus = await focusProof()
  const focusFrame = await shot(`${name}-focus-count`)
  const states = [{ name: `${name}-wiki`, frame: wikiFrame, ...wiki, focus }]

  if (wiki.structure.countOutsideTab) {
    await win.locator('.hub__tab-count').click()
    await win.waitForSelector('.wk-panel', { timeout: 20000 })
    await win.waitForTimeout(700)
    const review = await measure()
    states.push({ name: `${name}-review`, frame: await shot(`${name}-review`), ...review, focus: null })
    await win.locator('.wk-panel__btn[title*="Close"], .wk-panel__btn[title*="Fechar"]').first().click()
    await win.waitForTimeout(400)
  }

  for (const tab of ['memory', 'skills', 'documents']) {
    await win.locator(`.hub__tab[data-tab="${tab}"]`).click()
    await win.waitForTimeout(450)
    const other = await measure()
    states.push({ name: `${name}-${tab}`, frame: await shot(`${name}-${tab}`), ...other, focus: null })
  }
  await win.locator('.hub__tab[data-tab="wiki"]').click()
  await win.waitForTimeout(500)
  rows.push({ viewport: `${width}x${height}`, states })
}

writeFileSync(join(out, 'frames.json'), JSON.stringify({
  story: 'wiki-review-count',
  script: 'scripts/screens-wiki-review-count.mjs',
  tag,
  commit,
  tool: 'bounding boxes, computed styles, keyboard focus and page errors from the launched test build',
  data: { scratch: data, seed: true, fakeEngines: true, locale: 'en-US' },
  rows,
  errors: errors.slice(0, 10)
}, null, 2) + '\n')
console.log(JSON.stringify({
  tag, commit,
  rows: rows.map((r) => ({ viewport: r.viewport, states: r.states.map((s) => ({ name: s.name, frame: s.frame, labels: s.visibleLabels, countOutsideTab: s.structure.countOutsideTab, rowOverflow: s.structure.rowOverflow, pageOverflow: s.structure.pageOverflow, focus: s.focus })) })),
  errors: errors.slice(0, 5)
}, null, 2))
await app.close()
