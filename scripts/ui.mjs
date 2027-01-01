#!/usr/bin/env node
// Keeps the built app open between commands, so looking at a screen costs what the click costs.
//
//   npm run build
//   node scripts/ui.mjs run <<'E'
//   await page.getByText('Lia').first().click()
//   await shot('lia')
//   E
//
// The first command starts a server of its own (temporary data, fake engines, no account) and a
// headless Chromium signed in to it; the next ones find both open. A new build is picked up by itself:
// the page loads again, and the server too when its side changed. Nothing here touches an installed
// Tucano. It closes itself after 15 minutes without a command. docs/ui-driver.md has the rest.
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { createServer as createSocket } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ACTION_MS, buildOf, IDLE_MS, parseArgs, places, refreshFor, runCode, UsageError } from './ui/core.ts'

const FILE = fileURLToPath(import.meta.url)
const ROOT = resolve(dirname(FILE), '..')
const OUT = join(ROOT, 'out')
const at = places(ROOT)
const nap = (ms) => new Promise((done) => setTimeout(done, ms))

// ---- the command: hands the work to the open app, opening it first when needed

const ask = (path, body = {}) =>
  new Promise((done, fail) => {
    const req = request({ socketPath: at.socket, path, method: 'POST' }, (res) => {
      let all = ''
      res.setEncoding('utf8').on('data', (part) => (all += part))
      res.on('end', () => done(JSON.parse(all)))
      res.on('error', fail)
    })
    req.on('error', fail).end(JSON.stringify(body))
  })

const isOpen = () => ask('/ping').then(() => true, () => false)

async function open(args) {
  if (await isOpen()) return
  if (!existsSync(join(OUT, 'main', 'server.js'))) throw new UsageError('there is no build in out/: run `npm run build` first')
  mkdirSync(at.dir, { recursive: true, mode: 0o700 })
  // On a shared /tmp the folder could be someone else's, and so would what answers in it.
  if (process.getuid && statSync(at.dir).uid !== process.getuid()) throw new Error(`${at.dir} belongs to someone else`)
  if (process.platform !== 'win32') rmSync(at.socket, { force: true })
  const log = openSync(at.log, 'w')
  const child = spawn(process.execPath, [FILE, 'serve', '--size', args.size, '--locale', args.locale, '--seed', args.seed], { cwd: ROOT, detached: true, stdio: ['ignore', log, log], windowsHide: true })
  closeSync(log)
  let gone = false
  child.once('exit', () => (gone = true)).unref()
  while (!(await isOpen())) {
    if (gone) throw new Error(`the app did not open:\n${readFileSync(at.log, 'utf8').trim().split('\n').slice(-15).join('\n')}`)
    await nap(25)
  }
}

const stdin = async () => {
  let all = ''
  for await (const part of process.stdin.setEncoding('utf8')) all += part
  return all
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.command === 'serve') return serve(args)
  if (args.command === 'stop') return void console.log((await isOpen()) ? (await ask('/stop')).text : 'it was not open')
  if (args.command === 'run' && !args.file && process.stdin.isTTY) throw new UsageError('run takes a file, or the code on stdin')
  const code = args.command === 'see' ? 'return await see()' : args.file ? readFileSync(args.file, 'utf8') : await stdin()
  await open(args)
  const out = args.out ? resolve(args.out) : null
  const r = await ask('/run', { code, out, ms: Number(args.timeout) * 1000 })
  if (r.lines.length) console.log(r.lines.join('\n'))
  if (r.ok) return
  console.error(`\n${r.error}\n\nscreen: ${r.frame}\n${r.screen}`)
  process.exitCode = 1
}

// ---- the open app: one server, one browser, one command at a time

const freePort = () =>
  new Promise((done, fail) => {
    const probe = createSocket()
    probe.once('error', fail).listen(0, '127.0.0.1', () => {
      const { port } = probe.address()
      probe.close(() => done(port))
    })
  })

// What is at work on the app's screens (the same set as `idle` in scripts/screens/lib.mjs).
const BUSY = '.steps.is-working, .shimmer, .typing, .system-line.is-pending'

// In the page: resolves once nothing has changed for `quiet` ms, no animation that ends is running and
// nobody is answering.
const quietPage = ({ busy, quiet, most }) =>
  new Promise((done) => {
    const start = performance.now()
    let last = start
    const seen = new MutationObserver(() => (last = performance.now()))
    seen.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true })
    const moving = () => document.getAnimations().some((a) => a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity)
    const look = () => {
      const now = performance.now()
      const over = now - start > most
      if (!over && (now - last < quiet || moving() || document.querySelector(busy))) return void setTimeout(look, 16)
      seen.disconnect()
      done(!over)
    }
    look()
  })

// In the page: its visible text, then each control by the name a script would find it with.
const describePage = () => {
  const shown = (el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && el.getBoundingClientRect().width > 0
  const name = (el) => (el.getAttribute('aria-label') || el.innerText || el.getAttribute('placeholder') || el.getAttribute('title') || '').trim().replace(/\s+/g, ' ').slice(0, 60)
  const kind = (el) => el.getAttribute('role') || { A: 'link', BUTTON: 'button', SELECT: 'combobox', TEXTAREA: 'textbox', INPUT: el.type === 'checkbox' ? 'checkbox' : 'textbox' }[el.tagName] || el.tagName.toLowerCase()
  const controls = [...document.querySelectorAll('button, a[href], input, textarea, select, [role=button], [role=tab], [role=menuitem], [role=switch], [role=option]')].filter(shown)
  const named = [...new Set(controls.map((el) => `${kind(el)} "${name(el)}"`))]
  return `${document.body.innerText.replace(/\n{2,}/g, '\n').slice(0, 2500)}\n\ncontrols: ${named.slice(0, 80).join(' · ')}`
}

async function serve(args) {
  const { chromium } = await import('playwright')
  const [width, height] = args.size.split('x').map(Number)
  const data = mkdtempSync(join(tmpdir(), 'tucano-ui-data-'))
  const token = randomBytes(12).toString('base64url')
  const port = await freePort()
  const url = `http://127.0.0.1:${port}`
  const errors = []
  let server, browser, context, page, build, idle
  let closing = false

  async function startServer() {
    server = spawn(process.execPath, ['--no-warnings', join(OUT, 'main', 'server.js')], {
      cwd: ROOT,
      stdio: 'inherit',
      env: {
        ...process.env,
        TUCANO_DATA: data,
        TUCANO_HOST: '127.0.0.1',
        TUCANO_PORT: String(port),
        TUCANO_TOKEN: token,
        TUCANO_FAKE_ENGINES: '1',
        TUCANO_SEED: args.seed,
        TUCANO_LOCALE: args.locale,
        // Usage data goes nowhere, unless a capture server on this computer was given to look at it (docs/telemetry.md).
        TUCANO_TELEMETRY: process.env.TUCANO_TELEMETRY_URL ? 'on' : 'off',
        TUCANO_PUSH_URL: 'off'
      }
    })
    const mine = server
    while (!(await fetch(url).then(() => true, () => false))) {
      if (mine.exitCode !== null) throw new Error(`the server stopped (exit ${mine.exitCode})`)
      await nap(25)
    }
  }
  const stopServer = () =>
    new Promise((done) => {
      if (!server || server.exitCode !== null || server.signalCode) return done()
      const hard = setTimeout(() => server.kill('SIGKILL'), 3_000)
      server.once('exit', () => (clearTimeout(hard), done()))
      server.kill()
    })
  async function openBrowser() {
    browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }))
    context = await browser.newContext({ viewport: { width, height }, locale: args.locale })
  }
  async function openPage() {
    await page?.close().catch(() => {})
    errors.length = 0 // what the old page said while its server went away
    page = await context.newPage()
    page.setDefaultTimeout(ACTION_MS)
    page.on('pageerror', (error) => errors.push(String(error)))
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
    await load()
  }
  async function load() {
    await page.goto(`${url}/?token=${token}`)
    // The app has drawn something of its own over the boot screen.
    await page.waitForFunction(() => document.body.innerText.trim().length > 40, undefined, { timeout: 30_000 })
    // A server asks its owner's name on the first access, in a dialog that takes every click. The sample
    // team has an owner with a name; an empty start keeps the question, which is part of that screen.
    await still()
    const question = page.locator('.modal input[maxlength="60"]')
    if (args.seed !== '0' && (await question.count())) {
      await question.press('Enter')
      await question.waitFor({ state: 'detached' })
    }
  }
  const still = (most = 30_000) => page.evaluate(quietPage, { busy: BUSY, quiet: 120, most }).then((ok) => {
    if (!ok) throw new Error(`still: the app was still busy after ${most / 1000} s`)
  })
  const see = () => page.evaluate(describePage)
  const shotIn = (dir, lines) => async (name, selector) => {
    const path = join(dir, `${name}.png`)
    mkdirSync(dirname(path), { recursive: true })
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    await (selector ? page.locator(selector).first() : page).screenshot({ path, animations: 'disabled', caret: 'hide' })
    lines.push(path)
    return path
  }

  // Before each command: what is on disk is what the page runs.
  async function fresh() {
    const now = buildOf(OUT)
    const died = server.exitCode !== null || server.signalCode
    const crashed = !browser.isConnected()
    const step = died ? 'server' : refreshFor(build, now)
    if (!step && !crashed && !page.isClosed()) return []
    if (crashed) await openBrowser()
    if (step === 'server') {
      await stopServer()
      await startServer()
    }
    await openPage()
    build = now
    return [died ? '(the server had stopped: started again)' : step === 'server' ? '(new build: server and page loaded again)' : '(page loaded again)']
  }

  async function run({ code, out, ms }) {
    const notes = await fresh()
    const frames = []
    const dir = out ?? join(at.dir, 'frames')
    const app = { url, token, data, browser }
    const r = await runCode(code, { page, context, app, see, still, shot: shotIn(dir, frames) }, ms)
    const lines = [...notes, ...r.lines, ...frames]
    if (errors.length) lines.push(...['page errors:', ...errors.splice(0).slice(0, 10)])
    if (r.ok) return { ok: true, lines }
    const frame = await shotIn(join(at.dir, 'frames'), [])('failed').catch(() => 'no picture')
    const screen = await see().catch(() => '')
    // A run that never ended may still be clicking: it loses the page, and the next one gets a new one.
    if (r.late) await page.close().catch(() => {})
    return { ok: false, lines, error: r.error, frame, screen }
  }

  async function stop() {
    if (closing) return
    closing = true
    clearTimeout(idle)
    await browser?.close().catch(() => {})
    await stopServer()
    rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
  const leave = () => void stop().finally(() => process.exit(0))
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, leave)

  try {
    // The browser and the server start together: neither waits for the other.
    await Promise.all([openBrowser(), startServer()])
    build = buildOf(OUT)
    await openPage()
  } catch (error) {
    await stop()
    throw error
  }

  let turn = Promise.resolve()
  const wake = () => {
    clearTimeout(idle)
    idle = setTimeout(leave, IDLE_MS)
  }
  const http = createServer((req, res) => {
    let body = ''
    req.setEncoding('utf8').on('data', (part) => (body += part))
    req.on('end', () => {
      const answer = (value) => res.end(JSON.stringify(value))
      if (req.url === '/ping') return answer({})
      if (req.url === '/stop') return void stop().then(() => (answer({ text: 'closed' }), res.once('close', () => process.exit(0)), http.close()))
      clearTimeout(idle)
      turn = turn.then(() => run(JSON.parse(body))).then(answer, (error) => answer({ ok: false, lines: [], error: String(error?.message ?? error), frame: 'no picture', screen: '' })).finally(wake)
    })
  })
  // Another command opened it at the same moment and got here first: that one stays.
  http.once('error', leave)
  http.listen(at.socket, wake)
}

main().catch((error) => {
  console.error(`ui: ${error instanceof UsageError ? error.message : (error?.stack ?? error)}`)
  process.exit(1)
})
