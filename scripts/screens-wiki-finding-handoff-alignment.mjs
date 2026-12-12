// Alignment proof for the Ask agent button against the dropdown, on a launched test build.
//   node scripts/screens-wiki-finding-handoff-alignment.mjs before|after|report [out-dir]
// A scratch TUCANO_DATA, the seed, fake engines and telemetry off leave the live profile alone.
// Every number is read from the rendered boxes: top, height, bottom, vertical centre and overflow.
import { _electron as electron } from 'playwright'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const mode = process.argv[2] ?? 'before'
const out = process.argv[3] ?? 'C:/tmp/frames/wiki-finding-handoff-alignment'
mkdirSync(out, { recursive: true })
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: process.cwd(), encoding: 'utf8' }).trim()

if (mode === 'report') {
  const before = JSON.parse(readFileSync(join(out, 'measure-before.json'), 'utf8'))
  const after = JSON.parse(readFileSync(join(out, 'measure-after.json'), 'utf8'))
  const rows = ['1440x900', '420x900'].map((viewport) => ({
    viewport,
    selector: {
      select: '.wk-finding[data-kind="stale"] .wk-handoff select',
      button: '.wk-finding[data-kind="stale"] .wk-handoff .btn--primary'
    },
    expected: 'The dropdown and Ask agent button have equal rendered height and equal vertical centre, with no overflow.',
    computed: { before: before.result[viewport], after: after.result[viewport] }
  }))
  writeFileSync(join(out, 'frames.json'), JSON.stringify({ story: 'wiki-finding-handoff-alignment', commit, rows }, null, 2) + '\n')
  console.log(JSON.stringify({ commit, rows }, null, 2))
  process.exit(0)
}

const data = mkdtempSync(join(tmpdir(), 'tucano-handoff-align-'))
const env = { ...process.env, TUCANO_DATA: data, TUCANO_SEED: '1', TUCANO_FAKE_ENGINES: '1', TUCANO_TELEMETRY: 'off', TUCANO_LOCALE: 'en-US' }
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
const first = await launch(1440, 900)
await first.app.close()

const pagesDir = join(data, 'wiki', 'pages')
mkdirSync(pagesDir, { recursive: true })
for (const [file, title] of [['release-discipline', 'Release discipline'], ['settings-by-task', 'Settings by task'], ['the-wiki-graph', 'The wiki graph']]) {
  writeFileSync(join(pagesDir, `${file}.md`), `---\ntipo: Topic\n---\n\n# ${title}\n\nA short page for the alignment proof.\n`)
}
const main = new DatabaseSync(join(data, 'tucano.db'))
const lia = main.prepare("SELECT id FROM agents WHERE handle = 'lia'").get()?.id
main.prepare("UPDATE agents SET wiki = 'read_write' WHERE handle IN ('lia', 'theo')").run()
main.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('wikiManager', ?)").run(JSON.stringify(lia))
main.close()
const wiki = new DatabaseSync(join(data, 'wiki.db'))
wiki.prepare('INSERT OR REPLACE INTO findings (id, key, at, kind, pages, text, name, change_id, state) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?)')
  .run('align-finding', 'stale:release-discipline', Date.now(), 'stale', JSON.stringify(['Release discipline']), 'The date on this page is out of date.', 'open')
wiki.close()

const { app, win } = await launch(1440, 900)
await win.locator('.sidebar button[data-hub="knowledge"]').first().click()
await win.waitForSelector('.hub__tabs', { timeout: 20000 })
await win.locator('.hub__tab[data-tab="wiki"]').click()
await win.waitForSelector('.wk-stage', { timeout: 20000 })
await win.waitForTimeout(1000)
await win.locator('.hub__tab-count').first().click()
await win.waitForSelector('.wk-panel .wk-handoff select', { timeout: 20000 })
await win.waitForTimeout(700)

const measure = () => win.evaluate(() => {
  const box = (el) => {
    if (!el) return null
    const r = el.getBoundingClientRect()
    const top = Math.round(r.top * 100) / 100
    const height = Math.round(r.height * 100) / 100
    const bottom = Math.round(r.bottom * 100) / 100
    return { top, height, bottom, centre: Math.round((top + height / 2) * 100) / 100 }
  }
  const card = document.querySelector('.wk-finding[data-kind="stale"] .wk-handoff')
  const select = card?.querySelector('select')
  const button = [...(card?.querySelectorAll('button') ?? [])].find((b) => (b.textContent ?? '').includes('Ask agent'))
  const pane = document.querySelector('.wk-panel')
  return {
    select: { selector: '.wk-finding[data-kind="stale"] .wk-handoff select', ...box(select) },
    button: { selector: '.wk-finding[data-kind="stale"] .wk-handoff .btn--primary', ...box(button) },
    labelVisible: !!card?.querySelector('.wk-handoff__pick span') && getComputedStyle(card.querySelector('.wk-handoff__pick span')).display !== 'none',
    overflow: {
      page: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
      pane: pane ? Math.max(0, pane.scrollWidth - pane.clientWidth) : null,
      card: card ? Math.max(0, card.scrollWidth - card.clientWidth) : null
    },
    aligned: !!select && !!button && Math.abs(box(select).height - box(button).height) < 0.01 && Math.abs(box(select).centre - box(button).centre) < 0.01
  }
})

const result = {}
for (const [width, height, key] of [[1440, 900, '1440x900'], [420, 900, '420x900']]) {
  await win.setViewportSize({ width, height })
  await win.waitForTimeout(700)
  result[key] = await measure()
  await win.screenshot({ path: join(out, `${mode}-${width}-pane.png`), animations: 'disabled' })
  await win.locator('.wk-finding[data-kind="stale"] .wk-handoff').screenshot({ path: join(out, `${mode}-${width}-handoff.png`), animations: 'disabled' })
}
writeFileSync(join(out, `measure-${mode}.json`), JSON.stringify({ commit, data, result, errors }, null, 2) + '\n')
console.log(JSON.stringify({ mode, commit, result, errors }, null, 2))
await app.close()
