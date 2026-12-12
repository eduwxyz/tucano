// npm run build && node scripts/bench-desktop.mjs [launches] [path-to-built-baseline]
// Run on a visible, idle desktop. No user profile, model, or network response in the workload.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron } from 'playwright'
import { runnerImport } from 'vite'

const launches = Number(process.argv[2] ?? 7)
assert(Number.isInteger(launches) && launches > 0)
const channels = ['perf-alpha', 'perf-beta', 'perf-gamma']
const count = 10_000
const start = Date.now() - count * 60_000
const temp = mkdtempSync(join(tmpdir(), 'tucano-bench-'))

async function prepare(name, cwd) {
  const { module: { Db } } = await runnerImport(resolve(cwd, 'src/core/db.ts'), { root: cwd })
  const profile = mkdtempSync(join(temp, name))
  const db = new Db(join(profile, 'tucano.db'))
  try {
    const { version } = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'))
    db.setSettings({ telemetry: false, seenVersion: version, onboarding: { done: true, workspaceManagerSeen: true } })
    db.saveAgent({ id: 'lia', name: 'Lia', handle: 'lia', role: '', color: 'sky', modelId: 'sonnet', effort: 'low',
      instructions: '', limit: 0, grants: {}, memory: 'auto', archived: false, computer: false })
    const person = { kind: 'person', id: db.ownerId() }
    const agent = { kind: 'agent', id: 'lia' }
    for (const id of channels) {
      db.createConversation({ id, kind: 'channel', name: id, members: ['lia'], threads: true })
      db.tx(() => {
        for (let i = 0; i < count; i++) {
          const reply = i % 2 === 1
          db.saveMessage({
            id: id + '-' + i, conversationId: id, at: start + i * 60_000, author: reply ? agent : person,
            text: reply ? '## Sprint ' + i + '\n\n**Results** of the last run\n\n- All tests passed\n- Updated `report.ts`\n\nSee [the report](https://example.org/report).' : 'How did the tests go in sprint ' + (i + 1) + '?',
            threadId: i % 10 === 3 ? id + '-' + (i - 1) : undefined,
            run: reply ? { status: 'done', steps: [{ id: 'test', label: 'Run tests', status: 'done' }] } : undefined
          })
        }
      })
      db.markRead(id, person.id)
    }
    return { name, cwd, db, profile, samples: { historyMs: [], launchMs: [], switchMs: [], readBackMs: [], mountedRows: [] } }
  } catch (error) {
    db.close()
    throw error
  }
}

// The same roots, recent threads and cutoffs must survive the round trip.
function history({ db, samples }, warmup) {
  const t = performance.now()
  const result = db.openingMessages(100)
  if (!warmup) samples.historyMs.push(performance.now() - t)
  assert.equal(Object.keys(result.since).length, channels.length)
  // 100 timeline rows and 100 recent replies, 89 of them to roots outside that timeline.
  assert.equal(result.messages.length, channels.length * 289)
  return { ids: result.messages.map(m => m.id).sort(), since: result.since }
}

async function run({ cwd, profile, samples }, warmup, verify) {
  const env = { ...process.env, TUCANO_DATA: profile, TUCANO_FAKE_ENGINES: '1', TUCANO_LOCALE: 'en-US' }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.ELECTRON_RENDERER_URL
  const t = performance.now()
  const app = await electron.launch({ args: ['.'], cwd, env })
  try {
    const win = await app.firstWindow()
    win.setDefaultTimeout(15_000)
    const errors = []
    win.on('pageerror', error => errors.push(error.message))
    // Poll by animation frame so Playwright's selector retry backoff doesn't enter the timing.
    await win.waitForFunction(() => {
      const row = document.querySelector('.messages [data-id$="-9999"]')
      const box = row?.closest('.messages')
      return box && row.querySelector('.md strong') && box.scrollHeight - box.scrollTop - box.clientHeight <= 2
    })
    await win.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
    if (!warmup) samples.launchMs.push(performance.now() - t)
    assert.equal(realpathSync(await app.evaluate(({ app }) => app.getAppPath())), realpathSync(cwd))
    if (await win.locator('.modal').count()) throw Error(await win.locator('.modal').first().innerText())
    await win.setViewportSize({ width: 1280, height: 880 })
    const times = await win.evaluate(async (names) => {
      const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
      const times = []
      const current = document.querySelector('.messages [data-id$="-9999"]').dataset.id
      const first = names.findIndex(name => current === name + '-9999')
      for (let i = 1; i <= 9; i++) {
        const name = names[(first + i) % names.length]
        const button = [...document.querySelectorAll('.sidebar .nav-item')].find(el => el.textContent.includes(name))
        await frame()
        const start = performance.now()
        button.click()
        await frame()
        await frame()
        const elapsed = performance.now() - start
        const row = document.querySelector('.messages [data-id="' + name + '-9999"]')
        const box = row?.closest('.messages')
        if (!row || !box || box.scrollHeight - box.scrollTop - box.clientHeight > 2 || !row.querySelector('.md strong')) throw Error('Latest formatted reply missing or off screen: ' + name)
        if (i > 3) times.push(elapsed)
      }
      return times
    }, channels)
    if (!warmup) samples.switchMs.push(...times)
    const history = await readBack(win)
    if (!warmup) {
      samples.readBackMs.push(history.ms)
      samples.mountedRows.push(history.rows)
    }
    if (verify) await checkHistory(win)
    assert.deepEqual(errors, [])
  } finally {
    await app.close()
  }
}

// Traverse at least one core page. A virtual list removes its tail while moving up.
async function readBack(win) {
  return win.evaluate(async () => {
    const el = document.querySelector('.messages')
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
    const mounted = () => [...el.querySelectorAll(':scope > [data-id]')].map(r => Number(r.dataset.id.split('-').at(-1)))
    const t = performance.now()
    let ids = mounted()
    for (let step = 0; step < 16 && ids[0] >= 9889; step++) {
      const first = ids[0]
      el.scrollTop = 0
      while (mounted()[0] === first && performance.now() - t < 10000) await frame()
      await frame()
      ids = mounted()
      for (let i = 1; i < ids.length; i++) {
        if (ids[i] !== ids[i-1] + (ids[i-1] % 10 === 2 ? 2 : 1)) throw Error('Gap in history ' + ids)
      }
    }
    if (!(ids[0] < 9889)) throw Error('Earlier history unreachable ' + ids)
    const result = { ms: performance.now() - t, rows: ids.length }
    el.scrollTop = el.scrollHeight
    for (let i = 0; i < 60 && mounted().at(-1) !== 9999; i++) await frame()
    await frame()
    if (mounted().at(-1) !== 9999) throw Error('Could not return to the latest message')
    return result
  })
}

async function checkHistory(win) {
  const list = win.locator('.messages').first()
  const rows = list.locator(':scope > [data-id]')
  await list.locator('[data-id$="-9992"] + .thread-reply-row .thread-reply__main').click()
  await win.waitForSelector('.side-panel [data-id$="-9993"]')
  await win.keyboard.press('Escape')
  await win.keyboard.press(process.platform === 'darwin' ? 'Meta+k' : 'Control+k')
  await win.fill('.search input', 'sprint 9927')
  const current = await rows.last().getAttribute('data-id')
  const other = channels.find(name => !current.startsWith(name))
  await win.locator('.search__hit').filter({ hasText: other }).first().click()
  await win.waitForSelector('.messages .is-flash[data-id$="-9926"], .messages .is-flash[data-id$="-9927"]')
}

function report({ name, samples }) {
  const summary = {}
  for (const [metric, values] of Object.entries(samples)) {
    const sorted = values.toSorted((a, b) => a - b)
    const n = sorted.length
    const median = (sorted[Math.floor((n - 1) / 2)] + sorted[Math.floor(n / 2)]) / 2
    summary[metric] = { n, median: +median.toFixed(2), p95: +sorted[Math.ceil(n * 0.95) - 1].toFixed(2) }
  }
  return { name, summary, samples }
}

const versions = []
try {
  if (process.argv[3]) versions.push(await prepare('before', resolve(process.argv[3])))
  versions.push(await prepare('current', process.cwd()))
  // Reverse the order every pair to share CPU load and OS cache effects.
  const order = i => i % 2 ? versions.toReversed() : versions
  for (let i = 0; i < 23; i++) {
    const results = order(i).map(v => history(v, i < 2))
    if (results.length === 2) assert.deepEqual(results[0], results[1])
  }
  for (const v of versions) {
    v.db.close()
    v.db = null
  }
  for (let i = 0; i <= launches; i++) {
    for (const v of order(i)) await run(v, i === 0, i === launches && v.name === 'current')
  }
  console.log(JSON.stringify({ platform: process.platform, arch: process.arch, node: process.version, versions: versions.map(report) }))
} finally {
  for (const v of versions) v.db?.close()
  rmSync(temp, { recursive: true, force: true, maxRetries: 5 })
}
