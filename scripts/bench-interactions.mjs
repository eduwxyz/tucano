// node scripts/bench-interactions.mjs [path-to-built-baseline]
// Sends use the real IPC path. Stream stress injects synthetic core events at the renderer's MessagePort.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { _electron as electron } from 'playwright'
import { runnerImport } from 'vite'

function stats(values) {
  const sorted = values.toSorted((a, b) => a - b)
  const at = (p) => +sorted[Math.ceil(sorted.length * p) - 1].toFixed(2)
  return { n: values.length, median: at(0.5), p95: at(0.95), max: at(1) }
}

async function measure(cwd) {
  const {
    module: { Db },
  } = await runnerImport(resolve(cwd, 'src/core/db.ts'), { root: cwd })
  const profile = mkdtempSync(join(tmpdir(), 'tucano-interactions-'))
  let app
  try {
    const db = new Db(join(profile, 'tucano.db'))
    const { version } = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'))
    db.setSettings({ telemetry: false, seenVersion: version, onboarding: { done: true, workspaceManagerSeen: true } })
    db.saveAgent({
      id: 'lia',
      name: 'Lia',
      handle: 'lia',
      role: '',
      color: 'sky',
      modelId: 'sonnet',
      effort: 'low',
      instructions: '',
      limit: 0,
      grants: {},
      memory: 'auto',
      archived: false,
      computer: false,
    })
    db.createConversation({ id: 'bench', kind: 'channel', name: 'bench', members: ['lia'], threads: false })
    db.close()
    const env = { ...process.env, TUCANO_DATA: profile, TUCANO_FAKE_ENGINES: '1', TUCANO_LOCALE: 'en-US' }
    delete env.ELECTRON_RUN_AS_NODE
    delete env.ELECTRON_RENDERER_URL
    app = await electron.launch({ args: ['.'], cwd, env })
    const win = await app.firstWindow()
    const errors = []
    win.on('pageerror', (e) => errors.push(e.message))
    await win.waitForSelector('.composer textarea')
    await win.addInitScript(() =>
      window.addEventListener('message', (e) => {
        if (e.data === 'core:port' && e.ports[0]) window.benchPort = e.ports[0]
      }),
    )
    await win.reload()
    await win.waitForSelector('.composer textarea')
    await win.setViewportSize({ width: 1280, height: 880 })
    const stream = await win.evaluate(async () => {
      const push = (event) => window.benchPort.dispatchEvent(new MessageEvent('message', { data: { event } }))
      const ids = Array.from({ length: 4 }, (_, i) => 'stress-' + i)
      const base = Date.now()
      const message = (id, i) => ({
        id,
        conversationId: 'bench',
        author: { kind: 'agent', id: 'lia' },
        text: '**Report** ',
        at: base + i,
        run: { status: 'working', steps: [] },
      })
      ids.forEach((id, i) => push({ type: 'message', message: message(id, i) }))
      const frame = () => new Promise((done) => requestAnimationFrame(done))
      await frame()
      await frame()
      const sent = []
      const lag = []
      const periods = []
      const last = new Map()
      const start = performance.now()
      let prior = await frame()
      const timer = setInterval(() => {
        const text = ' chunk' + sent.length + ' '
        sent.push(performance.now())
        for (const id of ids) push({ type: 'delta', id, text })
        if (sent.length === 120) clearInterval(timer)
      }, 20)
      while (performance.now() - start < 8000) {
        const now = await frame()
        periods.push(now - prior)
        prior = now
        for (const id of ids) {
          const row = document.querySelector('[data-id="' + id + '"] .md')
          const n = Number(row?.textContent.match(/chunk(\d+)\s*$/)?.[1])
          if (!Number.isFinite(n) || n === last.get(id)) continue
          lag.push(performance.now() - sent[(last.get(id) ?? -1) + 1])
          last.set(id, n)
        }
        if (ids.every((id) => last.get(id) === 119)) break
      }
      clearInterval(timer)
      if (!ids.every((id) => last.get(id) === 119)) throw Error('Missing stream tails ' + JSON.stringify([...last]))
      return { periods, lag }
    })
    // Reload to discard the simulated work before measuring real sends.
    await win.reload()
    const send = []
    for (let i = 0; i < 13; i++) {
      const text = 'bench-' + i + '-end'
      await win.fill('.composer textarea', text)
      const elapsed = await win.evaluate(async (text) => {
        const frame = () => new Promise((done) => requestAnimationFrame(done))
        await frame()
        const start = performance.now()
        document.querySelector('.composer__send').click()
        while (performance.now() - start < 5000) {
          await frame()
          const row = [...document.querySelectorAll('.messages .msg--me')].find((el) => el.textContent.includes(text))
          if (!row) continue
          const rect = row.getBoundingClientRect()
          const list = row.closest('.messages').getBoundingClientRect()
          if (rect.top < list.bottom && rect.bottom > list.top) {
            await frame()
            return performance.now() - start
          }
        }
        throw Error('Message not visible')
      }, text)
      if (i) send.push(elapsed)
      await win.waitForTimeout(350)
    }
    assert.deepEqual(errors, [])
    return {
      sendMs: stats(send),
      streamLagMs: stats(stream.lag),
      frameMs: stats(stream.periods),
      frameBudgets: [60, 120, 144].map((hz) => ({
        hz,
        ms: +(1000 / hz).toFixed(2),
        within: stream.periods.filter((t) => t <= 1000 / hz + 0.2).length,
      })),
      send,
    }
  } finally {
    await app?.close()
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
  }
}
const before = process.argv[2] ? await measure(resolve(process.argv[2])) : undefined
console.log(JSON.stringify({ platform: process.platform, before, current: await measure(process.cwd()) }))
