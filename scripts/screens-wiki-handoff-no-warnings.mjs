// Before/after frames for the wiki finding handoff warning lines, on a launched test build.
//   node scripts/screens-wiki-handoff-no-warnings.mjs before|after|report [out-dir]
// A scratch TUCANO_DATA, the seed, fake engines, telemetry off and English locale keep the
// installed profile alone. Every count in frames.json is read from the rendered window.
import { _electron as electron } from 'playwright'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const mode = process.argv[2] ?? 'before'
const out = process.argv[3] ?? 'C:/tmp/frames/wiki-handoff-no-warnings'
mkdirSync(out, { recursive: true })
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: process.cwd(), encoding: 'utf8' }).trim()
const VIEWPORTS = [[1440, 900], [420, 900]]

if (mode === 'report') {
  const before = JSON.parse(readFileSync(join(out, 'measure-before.json'), 'utf8'))
  const after = JSON.parse(readFileSync(join(out, 'measure-after.json'), 'utf8'))
  const count = (m, key) => m?.counts?.[key] ?? null
  const card = (m, kind) => m?.cards?.find((c) => c.kind === kind) ?? null
  const read = (key, expected, fn) => ({ selector: key, expected, computed: { before: fn(before), after: fn(after) } })
  const rows = [
    read('.wk-handoff__reason', 'No per-agent warning line appears at either width', (m) => ({
      '1440x900': count(m.states?.['1440x900'], 'reasonCount'),
      '420x900': count(m.states?.['420x900'], 'reasonCount'),
      samples: m.states?.['1440x900']?.cards?.flatMap((c) => c.reasons).slice(0, 8) ?? []
    })),
    read('.wk-handoff select', 'The picker appears only when an eligible writer exists, at both widths', (m) => ({
      eligible: { '1440x900': card(m.states?.['1440x900'], 'stale')?.selectCount ?? null, '420x900': card(m.states?.['420x900'], 'stale')?.selectCount ?? null },
      options: card(m.states?.['1440x900'], 'stale')?.options ?? [],
      noRights: { '1440x900': card(m.noRights?.['1440x900'], 'stale')?.selectCount ?? null, '420x900': card(m.noRights?.['420x900'], 'stale')?.selectCount ?? null }
    })),
    read('.wk-handoff .btn--primary', 'Ask agent appears with an eligible writer and disappears without one', (m) => ({
      eligible: card(m.states?.['1440x900'], 'stale')?.buttons ?? [],
      noRights: { '1440x900': card(m.noRights?.['1440x900'], 'stale')?.buttons ?? [], '420x900': card(m.noRights?.['420x900'], 'stale')?.buttons ?? [] }
    })),
    read('.wk-handoff__empty', 'No noWriter paragraph is rendered', (m) => ({
      eligible: count(m.states?.['1440x900'], 'emptyCount'),
      noRights: count(m.noRights?.['1440x900'], 'emptyCount')
    })),
    read('.wk-handoff', 'When nobody can write and no ask is pending, no handoff block is rendered', (m) => ({
      noRights: {
        orphan: { '1440x900': card(m.noRights?.['1440x900'], 'orphan')?.handoff ?? null, '420x900': card(m.noRights?.['420x900'], 'orphan')?.handoff ?? null },
        reasonCounts: { '1440x900': count(m.noRights?.['1440x900'], 'reasonCount'), '420x900': count(m.noRights?.['420x900'], 'reasonCount') },
        selectCounts: { '1440x900': count(m.noRights?.['1440x900'], 'selectCount'), '420x900': count(m.noRights?.['420x900'], 'selectCount') }
      }
    })),
    read('.wk-handoff__asked with eligible writer', 'An asked finding offers Reassign and Cancel while a writer exists', (m) => ({
      buttons: m.askedBeforeRightsRemoved?.cards?.find((c) => c.kind === 'stale')?.buttons ?? []
    })),
    read('.wk-handoff__asked', 'An asked finding keeps @handle; with no eligible writer only Cancel remains', (m) => ({
      asked: card(m.askedNoWriter?.['1440x900'], 'stale')?.asked ?? null,
      buttonsNarrow: card(m.askedNoWriter?.['420x900'], 'stale')?.buttons ?? [],
      reasonCount: count(m.askedNoWriter?.['1440x900'], 'reasonCount'),
      selectCount: count(m.askedNoWriter?.['420x900'], 'selectCount')
    })),
    read('.wk-panel', 'No horizontal overflow at either width', (m) => ({
      '1440x900': { page: m.states?.['1440x900']?.pageOverflow, pane: m.states?.['1440x900']?.paneOverflow },
      '420x900': { page: m.states?.['420x900']?.pageOverflow, pane: m.states?.['420x900']?.paneOverflow }
    }))
  ]
  writeFileSync(join(out, 'frames.json'), JSON.stringify({
    story: 'wiki-handoff-no-warnings',
    script: 'scripts/screens-wiki-handoff-no-warnings.mjs',
    beforeCommit: before.commit,
    afterCommit: after.commit,
    data: { scratch: true, seed: true, fakeEngines: true, locale: 'en-US', telemetry: 'off' },
    tool: 'Counts, labels, selected values, bounding boxes and overflow read from the launched test build',
    rows,
    errors: [...(before.errors ?? []), ...(after.errors ?? [])].slice(0, 10)
  }, null, 2) + '\n')
  const readme = `# Wiki finding handoff: no per-agent warnings

Test build launched from the driver worktree with scratch TUCANO_DATA, seeded workspace,
fake engines, TUCANO_TELEMETRY=off and English locale. Before commit ${before.commit}, after
commit ${after.commit}. Frames are at 1440x900 and 420x900; counts are in frames.json.

- before-1440-pane.png / before-420-pane.png: the shipped fault, a finding list carrying a
  line for every agent without wiki write rights.
- before-1440-handoff.png / before-420-handoff.png: the same card close up, with the long
  .wk-handoff__reason list below the picker.
- after-1440-pane.png / after-420-pane.png: the corrected list, no per-agent warning lines.
- after-1440-handoff.png / after-420-handoff.png: the corrected card, picker limited to the
  one agent with wiki Read and write access and the Ask agent button beside it.
- no-writer-1440-handoff.png / no-writer-420-handoff.png: every agent demoted to read-only;
  no select, no Ask agent button, no reason line and no handoff block at all.
- asked-no-writer-1440-handoff.png / asked-no-writer-420-handoff.png: finding asked before
  rights were removed; @handle stays, Cancel stays, Reassign and the picker are gone.

frames.json records the selector, expected value and computed value for each rule, including
counts of .wk-handoff__reason and .wk-handoff select at both widths.
`
  writeFileSync(join(out, 'README.md'), readme)
  console.log(JSON.stringify({ beforeCommit: before.commit, afterCommit: after.commit, rows }, null, 2))
  process.exit(0)
}

const data = mkdtempSync(join(tmpdir(), 'tucano-handoff-no-warnings-'))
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
  const later = win.locator('.modal button').filter({ hasText: 'Not now' }).first()
  if (await later.count().catch(() => 0)) await later.click({ timeout: 5000 }).catch(() => {})
  await win.waitForTimeout(900)
  return { app, win }
}

const first = await launch(1440, 900)
await first.app.close()

const pagesDir = join(data, 'wiki', 'pages')
mkdirSync(pagesDir, { recursive: true })
for (const [file, title] of [['release-discipline', 'Release discipline'], ['settings-by-task', 'Settings by task'], ['the-wiki-graph', 'The wiki graph']]) {
  writeFileSync(join(pagesDir, `${file}.md`), `---\ntipo: Topic\n---\n\n# ${title}\n\nA short page for the handoff proof.\n`)
}

const main = new DatabaseSync(join(data, 'tucano.db'))
const lia = main.prepare("SELECT id FROM agents WHERE handle = 'lia'").get()?.id
main.prepare("UPDATE agents SET wiki = 'read_write' WHERE handle = 'lia'").run()
main.prepare("UPDATE agents SET wiki = 'read' WHERE handle IN ('theo', 'nina')").run()
// Extra agents without rights make the shipped per-agent warning list unmistakably long.
const add = main.prepare('INSERT INTO agents (id, name, handle, role, color, instructions, model, effort, limit_tokens, grants, archived, wiki, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
for (const [handle, name] of [['omar', 'Omar'], ['pavel', 'Pavel'], ['quinn', 'Quinn'], ['rita', 'Rita'], ['sami', 'Sami']]) {
  add.run(`extra-${handle}`, name, handle, 'Reviewer', 'sky', '', 'sonnet', 'low', 100000, '{}', 0, 'read', Date.now())
}
main.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('wikiManager', JSON.stringify(lia))
main.close()

const wiki = new DatabaseSync(join(data, 'wiki.db'))
const findings = [
  ['stale', 'stale:release-discipline', ['Release discipline'], 'The date on this page is out of date.'],
  ['missing', 'missing:the-install-lock', ['Release discipline'], 'The install lock is mentioned but has no page.', 'The install lock'],
  ['orphan', 'orphan:the-wiki-graph', ['The wiki graph'], 'No page links to [[The wiki graph]].'],
  ['git', 'git:remote', ['Release discipline'], 'The push was refused by the repository host.']
]
const insertFinding = wiki.prepare('INSERT OR REPLACE INTO findings (id, key, at, kind, pages, text, name, change_id, state) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)')
for (const [kind, key, pages, text, name] of findings) {
  insertFinding.run(`seed-${kind}`, key, Date.now(), kind, JSON.stringify(pages), text, name ?? null, 'open')
}
wiki.close()

const openWiki = async (win) => {
  await win.locator('.sidebar button[data-hub="knowledge"]').first().click()
  await win.waitForSelector('.hub__tabs', { timeout: 20000 })
  await win.locator('.hub__tab[data-tab="wiki"]').click()
  await win.waitForSelector('.wk-stage', { timeout: 20000 })
  await win.waitForTimeout(900)
  await win.locator('.hub__tab-count').first().click()
  await win.waitForSelector('.wk-panel .wk-finding', { timeout: 20000 })
  await win.waitForTimeout(700)
}

const measure = () => ({
  cards: [...document.querySelectorAll('.wk-finding')].map((el) => ({
    kind: el.getAttribute('data-kind'),
    handoff: !!el.querySelector('.wk-handoff'),
    reasonCount: el.querySelectorAll('.wk-handoff__reason').length,
    reasons: [...el.querySelectorAll('.wk-handoff__reason')].map((n) => n.textContent?.trim()),
    selectCount: el.querySelectorAll('select').length,
    options: [...(el.querySelector('select')?.options ?? [])].map((o) => o.textContent?.trim()),
    selected: el.querySelector('select')?.selectedOptions[0]?.textContent?.trim() ?? null,
    buttons: [...el.querySelectorAll('.wk-handoff button')].map((b) => b.textContent?.trim()),
    asked: el.querySelector('.wk-handoff__asked')?.textContent?.trim() ?? null,
    empty: el.querySelector('.wk-handoff__empty')?.textContent?.trim() ?? null,
    left: el.querySelector('.wk-handoff__left')?.textContent?.trim() ?? null
  })),
  counts: {
    handoffCount: document.querySelectorAll('.wk-handoff').length,
    reasonCount: document.querySelectorAll('.wk-handoff__reason').length,
    selectCount: document.querySelectorAll('.wk-handoff select').length,
    emptyCount: document.querySelectorAll('.wk-handoff__empty').length,
    askButtonCount: [...document.querySelectorAll('.wk-handoff button')].filter((b) => (b.textContent ?? '').includes('Ask agent')).length
  },
  pageOverflow: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
  paneOverflow: (() => { const p = document.querySelector('.wk-panel'); return p ? Math.max(0, p.scrollWidth - p.clientWidth) : null })()
})

const shot = async (win, name, selector) => {
  const file = `${name}.png`
  if (selector) await win.locator(selector).first().screenshot({ path: join(out, file), animations: 'disabled' })
  else await win.screenshot({ path: join(out, file), animations: 'disabled' })
  return file
}

const { app, win } = await launch(1440, 900)
await openWiki(win)
const result = { commit, data, mode, states: {}, frames: {}, errors }

const captureStates = async (tag) => {
  for (const [width, height] of VIEWPORTS) {
    await win.setViewportSize({ width, height })
    await win.waitForTimeout(600)
    const key = `${width}x${height}`
    result.states[key] = await win.evaluate(measure)
    result.frames[`${tag}-${width}-pane`] = await shot(win, `${tag}-${width}-pane`, null)
    result.frames[`${tag}-${width}-handoff`] = await shot(win, `${tag}-${width}-handoff`, '.wk-finding[data-kind="stale"] .wk-handoff')
  }
  await win.setViewportSize({ width: 1440, height: 900 })
  await win.waitForTimeout(300)
}

await captureStates(mode === 'before' ? 'before' : 'after')

if (mode === 'after') {
  // Ask while an eligible writer exists, then remove rights without touching the pending ask.
  await win.locator('.wk-finding[data-kind="stale"] .wk-handoff .btn--primary').first().click()
  await win.waitForTimeout(900)
  const asked = await win.evaluate(measure)
  const main2 = new DatabaseSync(join(data, 'tucano.db'))
  main2.prepare("UPDATE agents SET wiki = 'read' WHERE handle = 'lia'").run()
  main2.close()
  await win.reload()
  await win.waitForSelector('.sidebar', { timeout: 30000 })
  await openWiki(win)
  result.noRights = {}
  result.askedNoWriter = {}
  for (const [width, height] of VIEWPORTS) {
    await win.setViewportSize({ width, height })
    await win.waitForTimeout(600)
    const key = `${width}x${height}`
    result.noRights[key] = await win.evaluate(measure)
    result.frames[`no-writer-${width}-handoff`] = await shot(win, `no-writer-${width}-handoff`, '.wk-finding[data-kind="orphan"]')
    result.askedNoWriter[key] = await win.evaluate(measure)
    result.frames[`asked-no-writer-${width}-handoff`] = await shot(win, `asked-no-writer-${width}-handoff`, '.wk-finding[data-kind="stale"]')
  }
  result.askedBeforeRightsRemoved = asked
}

writeFileSync(join(out, `measure-${mode}.json`), JSON.stringify(result, null, 2) + '\n')
console.log(JSON.stringify({ mode, commit, states: Object.keys(result.states), counts: Object.fromEntries(Object.entries(result.states).map(([k, v]) => [k, v.counts])), noRights: result.noRights && Object.fromEntries(Object.entries(result.noRights).map(([k, v]) => [k, v.counts])), errors: errors.slice(0, 5) }, null, 2))
await app.close()
