// Before and after frames for agent-assisted wiki finding resolution, on a launched test build.
//   node scripts/screens-wiki-finding-handoff.mjs [out-dir]
// A scratch TUCANO_DATA, the seed and fake engines keep the installed profile alone. Every number
// in frames.json is read from the rendered window: text, selected values, boxes, focus, overflow.
import { _electron as electron } from 'playwright'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const out = process.argv[2] ?? 'C:/tmp/frames/wiki-finding-handoff'
mkdirSync(out, { recursive: true })
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: process.cwd(), encoding: 'utf8' }).trim()
const data = mkdtempSync(join(tmpdir(), 'tucano-wiki-handoff-'))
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
  // 0.4.0 asks about anonymous usage data on a fresh workspace; answer no so it never covers a frame.
  const later = win.locator('.modal button').filter({ hasText: 'Not now' }).first()
  if (await later.count().catch(() => 0)) await later.click({ timeout: 5000 }).catch(() => {})
  await win.waitForTimeout(900)
  return { app, win }
}

const first = await launch(1440, 900)
await first.app.close()

const pages = [
  ['release-discipline', 'Release discipline', 'Project', 'A build reaches the person through one gate.'],
  ['settings-by-task', 'Settings by task', 'Decision', 'Settings are arranged by what a person is doing.'],
  ['the-wiki-graph', 'The wiki graph', 'Topic', 'Pages are nodes and links are edges.'],
  ['lia-engineering', 'Lia', 'Person', 'Engineering and code architecture.'],
  ['theo-data', 'Theo', 'Person', 'Data and the numbers behind a decision.'],
  ['nina-content', 'Nina', 'Person', 'Content, the words that leave the workspace.']
]
const pagesDir = join(data, 'wiki', 'pages')
mkdirSync(pagesDir, { recursive: true })
for (const [file, title, kind, body] of pages) {
  const links = file === 'release-discipline' ? '[[settings-by-task]]' : file === 'the-wiki-graph' ? '[[release-discipline]]' : ''
  writeFileSync(join(pagesDir, `${file}.md`), `---\ntipo: ${kind}\n---\n\n# ${title}\n\n${body}${links ? `\n\nSee ${links}.` : ''}\n`)
}

const main = new DatabaseSync(join(data, 'tucano.db'))
const owner = main.prepare("SELECT id FROM people WHERE role = 'owner' LIMIT 1").get()?.id
const lia = main.prepare("SELECT id FROM agents WHERE handle = 'lia'").get()?.id
main.prepare("UPDATE agents SET wiki = 'read_write' WHERE handle IN ('lia', 'theo')").run()
main.prepare("UPDATE agents SET wiki = 'read' WHERE handle = 'nina'").run()
main.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('wikiManager', ?)").run(JSON.stringify(lia))
main.close()

const wiki = new DatabaseSync(join(data, 'wiki.db'))
const findings = [
  ['contradiction', 'contradiction:release-discipline', ['Release discipline'], 'One page says the build is waiting and another says it shipped.', null],
  ['stale', 'stale:settings-by-task', ['Settings by task'], 'The date on this page is out of date.', null],
  ['duplicate', 'duplicate:lia-engineering', ['Lia', 'Nina'], 'Two pages describe the same person.', null],
  ['link', 'link:the-wiki-graph', ['The wiki graph'], 'A page that should point here does not.', null],
  ['broken', 'broken:missing-handbook', ['Release discipline'], 'A link points to [[Missing handbook]], which nobody wrote.', 'Missing handbook'],
  ['missing', 'missing:the-install-lock', ['Release discipline', 'Settings by task'], 'The install lock is mentioned but has no page.', 'The install lock'],
  ['orphan', 'orphan:theo-data', ['Theo'], 'No page links to [[Theo]].', null],
  ['log', 'log:nina-content', ['Nina'], 'This page reads like a log of what was done.', null],
  ['git', 'git:remote', ['Release discipline'], 'The push was refused by the repository host.', null]
]
const insertFinding = wiki.prepare('INSERT OR REPLACE INTO findings (id, key, at, kind, pages, text, name, change_id, state) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
for (const [kind, key, pages, text, name] of findings) {
  insertFinding.run(`seed-${kind}`, key, Date.now(), kind, JSON.stringify(pages), text, name ?? null, null, 'open')
}
// One finding carries a proposed change: its ChangeCard stays beside the handoff.
wiki.prepare('INSERT OR REPLACE INTO changes (id, source_id, at, by, state, ops, base, before, reason, decided_at) VALUES (?, NULL, ?, ?, ?, ?, ?, NULL, ?, NULL)')
  .run('seed-change', Date.now(), 'review', 'pending', JSON.stringify([{ op: 'replace', page: 'Settings by task', old: 'waiting', new: 'signed' }]), '{}', 'A small correction')
wiki.prepare("UPDATE findings SET change_id = 'seed-change' WHERE id = 'seed-stale'").run()
// Held from the chosen agent, but not from the requester: the refusal shows on the card.
if (owner) wiki.prepare('INSERT OR REPLACE INTO held (title, person, at) VALUES (?, ?, ?)').run('The wiki graph', owner, Date.now())
wiki.close()

const { app, win } = await launch(1440, 900)
await win.locator('.sidebar button[data-hub="knowledge"]').first().click()
await win.waitForSelector('.hub__tabs', { timeout: 20000 })
await win.locator('.hub__tab[data-tab="wiki"]').click()
await win.waitForSelector('.wk-stage', { timeout: 20000 })
await win.waitForTimeout(1200)
await win.locator('.hub__tab-count').first().click()
await win.waitForSelector('.wk-panel .wk-finding', { timeout: 20000 })
await win.waitForTimeout(900)

const measure = () => win.evaluate(() => {
  const box = (el) => {
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right), bottom: Math.round(r.bottom) }
  }
  const cards = [...document.querySelectorAll('.wk-finding')].map((el) => ({
    kind: el.getAttribute('data-kind'),
    label: el.querySelector('.wk-finding__kind')?.textContent?.trim() ?? null,
    text: el.querySelector('.wk-finding__text')?.textContent?.trim() ?? null,
    box: box(el),
    overflow: Math.max(0, el.scrollWidth - el.clientWidth),
    picker: el.querySelector('select')?.getAttribute('aria-label') ?? null,
    selected: el.querySelector('select')?.selectedOptions[0]?.textContent?.trim() ?? null,
    options: [...(el.querySelector('select')?.options ?? [])].map((o) => o.textContent?.trim()),
    asked: el.querySelector('.wk-handoff__asked')?.textContent?.trim() ?? null,
    askedAgent: el.querySelector('.wk-handoff__asked')?.getAttribute('data-agent') ?? null,
    reason: [...el.querySelectorAll('.wk-handoff__reason')].map((n) => n.textContent?.trim()),
    empty: el.querySelector('.wk-handoff__empty')?.textContent?.trim() ?? null,
    left: el.querySelector('.wk-handoff__left')?.textContent?.trim() ?? null,
    note: el.querySelector('.wk-handoff__note')?.textContent?.trim() ?? null,
    buttons: [...el.querySelectorAll('.wk-handoff button')].map((b) => ({ label: b.textContent?.trim(), tabIndex: b.tabIndex, disabled: b.disabled })),
    changeCard: !!el.querySelector('.wiki-change')
  }))
  const pane = document.querySelector('.wk-panel')
  return {
    cards,
    pageOverflow: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
    paneOverflow: pane ? Math.max(0, pane.scrollWidth - pane.clientWidth) : null,
    title: document.querySelector('.wk-panel .pane-head__title, .wk-panel h2, .wk-panel h3')?.textContent?.trim() ?? null
  }
})

const shot = async (name, selector) => {
  const file = `${name}.png`
  if (selector) await win.locator(selector).first().screenshot({ path: join(out, file), animations: 'disabled' })
  else await win.screenshot({ path: join(out, file), animations: 'disabled' })
  return file
}

const states = {}
const shotSet = async (tag, width, height, kinds = true) => {
  await win.setViewportSize({ width, height })
  await win.waitForTimeout(700)
  const measured = await measure()
  const cards = {}
  for (const k of kinds ? ['contradiction', 'stale', 'duplicate', 'link', 'broken', 'missing', 'orphan', 'log', 'git'] : []) {
    cards[k] = await shot(`${tag}-${width}-${k}`, `.wk-finding[data-kind="${k}"]`)
  }
  states[`${tag}-${width}`] = {
    measured,
    frames: {
      pane: await shot(`${tag}-${width}-pane`),
      picker: await shot(`${tag}-${width}-picker`, '.wk-finding[data-kind="stale"] .wk-handoff'),
      cards
    }
  }
}

// Before: finding cards with the picker, the default manager and the held-page refusal.
await shotSet('before', 1440, 900)
await shotSet('before', 420, 900)

// The manager picker in Settings > Wiki.
await win.setViewportSize({ width: 1440, height: 900 })
await win.locator('button[aria-label="Wiki settings"]').first().click()
await win.waitForSelector('.wk-settings', { timeout: 10000 })
await win.waitForTimeout(400)
const manager = await win.evaluate(() => {
  const label = [...document.querySelectorAll('.wk-setting')].find((n) => n.querySelector('select'))
  return { label: label?.querySelector('b')?.textContent?.trim() ?? null, selected: label?.querySelector('select')?.selectedOptions[0]?.textContent?.trim() ?? null }
})
const managerFrame = await shot('before-1440-settings-manager', '.wk-settings')
await win.locator('.wk-settings header button').first().click()

// After: asking a finding puts @handle, Reassign and Cancel on the card.
await win.setViewportSize({ width: 1440, height: 900 })
await win.locator('.wk-finding[data-kind="stale"] .wk-handoff button').first().click()
await win.waitForTimeout(900)
await shotSet('after', 1440, 900, false)
await shotSet('after', 420, 900, false)
await win.setViewportSize({ width: 1440, height: 900 })
await win.waitForTimeout(500)
await win.locator('.wk-finding[data-kind="stale"] .wk-handoff button').first().click()
await win.waitForTimeout(500)
const reassign = await measure()
const reassignFrame = await shot('after-1440-reassign', '.wk-finding[data-kind="stale"] .wk-handoff')
await win.locator('.wk-finding[data-kind="stale"] .wk-handoff button').last().click()

// Empty state: with no writer left, the card names Settings > Tools instead of a dead button.
const main2 = new DatabaseSync(join(data, 'tucano.db'))
main2.prepare("UPDATE agents SET wiki = 'read' WHERE handle IN ('lia', 'theo')").run()
main2.close()
await win.reload()
await win.waitForSelector('.sidebar', { timeout: 30000 })
await win.locator('.sidebar button[data-hub="knowledge"]').first().click()
await win.waitForSelector('.hub__tabs', { timeout: 20000 })
await win.locator('.hub__tab[data-tab="wiki"]').click()
await win.waitForSelector('.wk-stage', { timeout: 20000 })
await win.waitForTimeout(900)
await win.locator('.hub__tab-count').first().click()
await win.waitForSelector('.wk-panel .wk-finding', { timeout: 20000 })
await win.waitForTimeout(600)
const empty = await measure()
const emptyFrames = {
  wide: await shot('after-1440-empty', '.wk-finding[data-kind="contradiction"] .wk-handoff')
}
await win.setViewportSize({ width: 420, height: 900 })
await win.waitForTimeout(600)
emptyFrames.narrow = await shot('after-420-empty', '.wk-finding[data-kind="contradiction"] .wk-handoff')
const emptyNarrow = await measure()

const row = (selector, expected, read) => ({
  selector,
  expected,
  computed: {
    before: read(states['before-1440'].measured, states['before-420'].measured),
    after: read(states['after-1440'].measured, states['after-420'].measured, empty, emptyNarrow)
  }
})
const stale = (m) => m.cards.find((c) => c.kind === 'stale')
const link = (m) => m.cards.find((c) => c.kind === 'link')
const rows = [
  row('.wk-finding[data-kind="stale"] .wk-handoff select', 'Labelled picker with the manager picked first', (w) => ({ label: stale(w)?.picker, selected: stale(w)?.selected, options: stale(w)?.options })),
  row('.wk-finding[data-kind="stale"] .wk-handoff__asked', 'After asking, @lia and Reassign and Cancel are on the card', (w) => ({ asked: stale(w)?.asked, agent: stale(w)?.askedAgent, buttons: stale(w)?.buttons.map((b) => b.label) })),
  row('.wk-finding[data-kind="link"] .wk-handoff__reason', 'A held page is a reason on the card, not a dead button', (w) => ({ reasons: link(w)?.reason, buttons: link(w)?.buttons.map((b) => b.label) })),
  row('.wk-finding[data-kind="contradiction"] .wk-handoff__empty', 'With no eligible writer, the card names Settings > Tools', (w, n, e, ne) => ({ empty: e?.cards?.find((c) => c.kind === 'contradiction')?.empty ?? null, narrow: ne?.cards?.find((c) => c.kind === 'contradiction')?.empty ?? null })),
  row('.wk-finding[data-kind="stale"] .wiki-change', 'A proposed change stays beside the handoff', (w) => ({ changeCard: stale(w)?.changeCard, note: stale(w)?.note })),
  row('.wk-finding[data-kind="git"] .wk-handoff__left', 'A git finding stays with the person', (w) => ({ left: w.cards.find((c) => c.kind === 'git')?.left })),
  row('.wk-panel', 'No horizontal overflow at either viewport', (w, n) => ({ wide: { page: w.pageOverflow, pane: w.paneOverflow }, narrow: { page: n.pageOverflow, pane: n.paneOverflow } }))
]

writeFileSync(join(out, 'frames.json'), JSON.stringify({
  story: 'wiki-finding-handoff',
  script: 'scripts/screens-wiki-finding-handoff.mjs',
  commit,
  data: { scratch: data, seed: true, fakeEngines: true, locale: 'en-US' },
  tool: 'text, selected values, keyboard attributes, bounding boxes and overflow from the launched test build',
  manager,
  reassign: { measured: reassign, frame: reassignFrame },
  states,
  empty: { measured: empty, measuredNarrow: emptyNarrow, frames: emptyFrames },
  rows,
  errors: errors.slice(0, 10)
}, null, 2) + '\n')
console.log(JSON.stringify({ commit, out, states: Object.keys(states), rows: rows.map((r) => ({ selector: r.selector, expected: r.expected, computed: r.computed })), errors: errors.slice(0, 5) }, null, 2))
await app.close()
