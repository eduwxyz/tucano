// Launched proof for source-mode Markdown in the editable composer and the work drawer.
// Usage: node scripts/screens-composer-markdown.mjs C:/tmp/frames/composer-markdown-driver driver
import { _electron as electron } from 'playwright'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const out = process.argv[2] ?? 'C:/tmp/frames/composer-markdown'
const surface = process.argv[3] ?? 'driver'
mkdirSync(out, { recursive: true })
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
const data = mkdtempSync(join(tmpdir(), `tucano-composer-md-${surface}-`))
const env = {
  ...process.env,
  TUCANO_DATA: data,
  TUCANO_SEED: '1',
  TUCANO_FAKE_ENGINES: '1',
  TUCANO_FAKE_THINKING: '1',
  TUCANO_LOCALE: 'en-US'
}
delete env.ELECTRON_RUN_AS_NODE
delete env.ELECTRON_RENDERER_URL
const profile = `--user-data-dir=${join(data, 'electron')}`
const errors = []

const launch = async () => {
  const app = await electron.launch({ args: ['.', profile], env })
  const win = await app.firstWindow()
  win.on('pageerror', (e) => errors.push(`pageerror: ${String(e)}`))
  win.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`))
  await win.setViewportSize({ width: 1360, height: 880 })
  await win.waitForSelector('.sidebar', { timeout: 60_000 })
  await win.click('.section:has-text("Agents") .nav-item:has-text("Lia")')
  const open = win.locator('button:has-text("Open DM"), button:has-text("Abrir DM")')
  if (await open.count()) await open.first().click()
  await win.waitForSelector('.composer textarea', { timeout: 30_000 })
  await win.waitForTimeout(500)
  return { app, win }
}

// A prompt and its reply give the drawer a row whose first line carries Markdown. Its source stays
// raw in the database; the row's drawing is what the frame proves.
const boot = await launch()
await boot.app.close()
const db = new DatabaseSync(join(data, 'tucano.db'))
const dm = db.prepare("SELECT id FROM conversations WHERE kind='dm' LIMIT 1").get()?.id
const lia = db.prepare("SELECT id FROM agents WHERE handle='lia' LIMIT 1").get()?.id
const me = db.prepare("SELECT id FROM people WHERE role='owner' LIMIT 1").get()?.id
if (!dm || !lia || !me) throw new Error('seeded workspace lacks a DM, Lia or the owner')
const origin = `composer-md-origin-${Date.now()}`
const reply = `composer-md-reply-${Date.now()}`
const insert = db.prepare('INSERT INTO messages (id, conversation_id, author_kind, author_id, text, at, run, thread_id, send_mode) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
insert.run(origin, dm, 'person', me, '**Drawer bold** from the first line\nsecond line is not in the row', Date.now() - 60_000, null, null, null)
insert.run(reply, dm, 'agent', lia, 'Reading the first line.', Date.now(), JSON.stringify({ status: 'working', replyTo: origin, steps: [{ id: 'drawer-step', label: 'read the first line', status: 'working', ms: 10 }] }), null, null)
db.close()

const { app, win } = await launch()
const settle = () => win.waitForTimeout(350)
const source = () => win.locator('.composer textarea').inputValue()
const measure = () => win.evaluate(() => {
  const box = (selector) => {
    const el = document.querySelector(selector)
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { width: Math.round(r.width), height: Math.round(r.height) }
  }
  const composer = document.querySelector('.composer')
  const mirror = document.querySelector('.composer__mirror')
  return {
    mirror: box('.composer__mirror'),
    composer: box('.composer'),
    toolbar: null,
    overflow: {
      document: document.documentElement.scrollWidth > window.innerWidth,
      composer: !!composer && composer.scrollWidth > composer.clientWidth + 1,
      mirror: !!mirror && mirror.scrollWidth > mirror.clientWidth + 1
    }
  }
})

const report = { commit, surface, data, design: 'source-mode Markdown rendered in the editable composer mirror and the drawer first line', viewports: {}, errors }
const viewports = [
  { name: '1280x820', width: 1280, height: 820 },
  { name: '1360x880', width: 1360, height: 880 },
  { name: '420x820', width: 420, height: 820 },
  { name: '360x700', width: 360, height: 700 }
]

try {
  for (const view of viewports) {
    await win.setViewportSize({ width: view.width, height: view.height })
    await win.fill('.composer textarea', '')
    await settle()
    const folder = join(out, view.name)
    mkdirSync(folder, { recursive: true })
    const shots = []
    const shot = async (name) => {
      await settle()
      await win.screenshot({ path: join(folder, name) })
      shots.push({ frame: name, source: await source() })
    }

    await shot('01-empty.png')

    await win.fill('.composer textarea', 'bold')
    await shot('02-bold-before.png')
    await win.fill('.composer textarea', '**bold**')
    await win.locator('.composer__mirror strong').first().waitFor({ timeout: 10_000 })
    await shot('03-bold-after.png')

    await win.fill('.composer textarea', 'italic')
    await shot('04-italic-before.png')
    await win.fill('.composer textarea', '*italic*')
    await win.locator('.composer__mirror em').first().waitFor({ timeout: 10_000 })
    await shot('05-italic-after.png')

    for (const [name, text, selector] of [
      ['06-h1.png', '# Heading one', '.composer__mirror .md-preview--h1'],
      ['07-h2.png', '## Heading two', '.composer__mirror .md-preview--h2'],
      ['08-h3.png', '### Heading three', '.composer__mirror .md-preview--h3'],
      ['09-backtick-fence.png', '```\nbacktick code\n```', '.composer__mirror'],
      ['10-tilde-fence.png', '~~~\ntilde code\n~~~', '.composer__mirror'],
      ['11-indented-block.png', '    indented code', '.composer__mirror']
    ]) {
      await win.fill('.composer textarea', text)
      await win.locator(selector).first().waitFor({ timeout: 10_000 })
      await shot(name)
    }

    await win.fill('.composer textarea', '# Focused source')
    await win.locator('.composer textarea').focus()
    await shot('12-keyboard-focus.png')

    const head = win.locator('.work-drawer__head')
    if (await head.count() && (await head.getAttribute('aria-expanded')) === 'false') await head.click()
    await shot('13-drawer-before-send.png')

    const measured = await measure()
    await win.fill('.composer textarea', '**bold** *italic*\n\n# Heading one\n\n```\nbacktick code\n```\n\n~~~\ntilde code\n~~~\n\n    indented code')
    await win.keyboard.press('Enter')
    await win.locator('.msg__text strong, .msg__body .md strong').first().waitFor({ timeout: 30_000 })
    await win.locator('.messages').evaluate((el) => { el.scrollTop = el.scrollHeight }).catch(() => {})
    await shot('14-sent-rendered.png')

    await win.locator('.work-row__text strong').first().waitFor({ timeout: 30_000 }).catch(() => {})
    if (await head.count() && (await head.getAttribute('aria-expanded')) === 'false') await head.click()
    const drawerText = await win.locator('.work-row__text').first().textContent().catch(() => '')
    await shot('15-drawer-after-send.png')

    report.viewports[view.name] = {
      viewport: { width: view.width, height: view.height },
      measured,
      drawerText,
      shots,
      pageErrors: errors.filter((e) => e.startsWith('pageerror:')),
      consoleErrors: errors.filter((e) => e.startsWith('console:'))
    }
  }
  writeFileSync(join(out, 'frames.json'), `${JSON.stringify(report, null, 2)}\n`)
  console.log(JSON.stringify({ commit, surface, out, errors: errors.length, viewports: Object.keys(report.viewports) }))
  if (errors.length) process.exitCode = 1
} finally {
  await app.close()
  rmSync(data, { recursive: true, force: true })
}
