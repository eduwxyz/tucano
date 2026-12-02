// Proof for the Grok device sign-in controls: a local stub answers both xAI endpoints, a temporary
// account is added in Settings > Models > Accounts, and the sign-in window is captured at 1440x900
// and 420x900. No live Grok or xAI account is touched. Run after `npm run build`:
//   node scripts/screens-grok-device-controls.mjs <out-dir> <surface> <before|after>
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron } from 'playwright'

const out = process.argv[2]
const surface = process.argv[3] ?? 'driver'
const tag = process.argv[4] ?? 'after'
if (!out) throw new Error('usage: node scripts/screens-grok-device-controls.mjs <out-dir> <surface> <before|after>')
mkdirSync(out, { recursive: true })

const CODE = 'ABCD-1234'
const PAGE = `https://accounts.x.ai/oauth2/device/activate?user_code=${CODE}`
const requests = []

// The device grant returns a page on auth.x.ai that the core rewrites to accounts.x.ai. The token
// endpoint never grants access, so the window stays in its waiting state for the whole capture.
const stub = createServer((req, res) => {
  let body = ''
  req.on('data', (c) => (body += String(c)))
  req.on('end', () => {
    requests.push({ url: req.url, body })
    res.setHeader('Content-Type', 'application/json')
    if (req.url === '/device') {
      res.end(JSON.stringify({ user_code: CODE, device_code: 'dev-proof', verification_uri: 'https://auth.x.ai/oauth2/device/activate?user_code=' + CODE, interval: 2, expires_in: 600 }))
      return
    }
    res.statusCode = 400
    res.end(JSON.stringify({ error: 'authorization_pending' }))
  })
})
await new Promise((resolve) => stub.listen(0, '127.0.0.1', resolve))
const address = stub.address()
if (!address || typeof address === 'string') throw new Error('the stub has no port')
const base = `http://127.0.0.1:${address.port}`

const data = mkdtempSync(join(tmpdir(), 'tucano-grok-device-'))
const env = {
  ...process.env,
  TUCANO_DATA: data,
  TUCANO_SEED: '1',
  TUCANO_FAKE_ENGINES: '1',
  TUCANO_LOCALE: 'en-US',
  TUCANO_GROK_DEVICE_ENDPOINT: `${base}/device`,
  TUCANO_GROK_TOKEN_ENDPOINT: `${base}/token`
}
const pageErrors = []
const consoleErrors = []
const app = await electron.launch({ args: ['.'], env })
const win = await app.firstWindow()
win.on('pageerror', (e) => pageErrors.push(String(e)))
win.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()))
const shot = (name) => win.screenshot({ path: join(out, name) })

const measure = (selectors) => win.evaluate((list) => {
  const out = {}
  for (const [name, selector] of Object.entries(list)) {
    const el = document.querySelector(selector)
    if (!el) { out[name] = null; continue }
    const r = el.getBoundingClientRect()
    const cs = getComputedStyle(el)
    out[name] = {
      tag: el.tagName.toLowerCase(),
      box: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
      text: (el.textContent ?? '').trim().slice(0, 240),
      ariaLabel: el.getAttribute('aria-label'),
      tabIndex: el.tabIndex,
      background: cs.backgroundColor,
      color: cs.color,
      fontFamily: cs.fontFamily,
      overflow: el.scrollWidth - el.clientWidth
    }
  }
  out.__focus = document.activeElement ? { tag: document.activeElement.tagName.toLowerCase(), className: document.activeElement.className } : null
  return out
}, selectors)

try {
  await win.setViewportSize({ width: 1440, height: 900 })
  await win.waitForSelector('.sidebar', { timeout: 60_000 })
  await win.waitForTimeout(700)

  // Settings > Models > Accounts. A Grok account is added with a name only; the device grant is
  // answered by the local stub, so no model provider is contacted.
  await win.locator('.sidebar__gear, button[aria-label="Settings"], button[aria-label="Configurações"]').first().click()
  await win.waitForSelector('.settings-groups', { timeout: 30_000 })
  const models = win.locator('.settings-groups__bar button', { hasText: /^Models$|^Modelos$/ }).first()
  console.log('models tab count', await models.count())
  if (await models.count()) await models.click()
  const card = win.locator('[data-settings-section="models-accounts"]')
  await card.waitFor({ state: 'visible', timeout: 30_000 })
  await card.scrollIntoViewIfNeeded()
  await win.waitForTimeout(300)
  console.log('accounts card text', (await card.innerText()).slice(0, 300))

  const add = card.locator('.accounts__add')
  await add.locator('.select__trigger').click()
  const grokOptions = win.locator('.select__option', { hasText: /Grok/ })
  console.log('grok options', await grokOptions.count(), await grokOptions.allTextContents())
  await grokOptions.first().click()
  await add.locator('input').fill('QA Grok Device')
  console.log('add button enabled', await add.locator('button', { hasText: /Add and sign in|Adicionar e entrar/ }).isEnabled())
  await add.locator('button', { hasText: /Add and sign in|Adicionar e entrar/ }).click()
  await win.waitForTimeout(1500)
  console.log('after add: modal', await win.locator('.modal').count(), 'login-term', await win.locator('.modal__card.login-term').count(), 'errors', pageErrors, consoleErrors.slice(-5))
  await shot('debug-after-add.png')

  await win.waitForSelector('.modal__card.login-term', { timeout: 30_000 })
  await win.waitForFunction((code) => document.querySelector('.login-term__screen')?.textContent?.includes(code), CODE, { timeout: 30_000 })
  await win.waitForTimeout(600)

  const selectors = {
    dialog: '.modal [role="dialog"], .modal__card.login-term',
    panel: '.login-term__screen',
    urlControl: '.login-term__url, .login-term__screen button:has(.login-term__url-text)',
    urlText: '.login-term__url-text, .login-term__url .mono',
    codeControl: '.login-term__code--device, .login-term__screen .login-term__code',
    codeText: '.login-term__code--device .mono, .login-term__screen .login-term__code .mono',
    emoji: '.login-term__clip',
    waiting: '.login-term [role="status"]',
    toast: '.toasts .toast__text'
  }
  const frames = {}
  const wide = await measure(selectors)
  frames['1440x900'] = { measured: wide, frame: '01-device-panel-1440.png' }
  await shot('01-device-panel-1440.png')

  // Keyboard reachability: both controls are buttons in the tab order; focus the code control and
  // read it back from the page. The global button:focus-visible ring supplies the visible focus.
  const keyboard = await win.evaluate(() => {
    const buttons = [...document.querySelectorAll('.login-term__screen button')]
    return buttons.map((el) => ({ tag: el.tagName.toLowerCase(), label: el.getAttribute('aria-label'), tabIndex: el.tabIndex }))
  })
  const codeButton = win.locator('.login-term__screen .login-term__code').first()
  if (await codeButton.count()) {
    await codeButton.focus()
    frames['1440x900'].measured.__focusedCode = (await measure(selectors)).__focus
    await shot('02-code-focused-1440.png')
    frames['1440x900'].focusFrame = '02-code-focused-1440.png'
    await codeButton.click()
    await win.waitForTimeout(500)
    const copied = await measure(selectors)
    frames['1440x900'].copied = copied.toast
    frames['1440x900'].copiedFrame = '03-copied-1440.png'
    await shot('03-copied-1440.png')
  }

  await win.setViewportSize({ width: 420, height: 900 })
  await win.waitForTimeout(500)
  const narrow = await measure(selectors)
  frames['420x900'] = { measured: narrow, frame: '04-device-panel-420.png' }
  await shot('04-device-panel-420.png')

  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: process.cwd(), encoding: 'utf8' }).trim()
  const dirty = execFileSync('git', ['status', '--short', '--untracked-files=no'], { cwd: process.cwd(), encoding: 'utf8' }).trim()
  const report = {
    story: 'grok-device-controls',
    surface,
    tag,
    script: 'scripts/screens-grok-device-controls.mjs',
    head,
    dirty: dirty.length > 0,
    app: '.',
    data,
    account: 'QA Grok Device',
    code: CODE,
    page: PAGE,
    stub: { deviceUrl: `${base}/device`, tokenUrl: `${base}/token`, requests: requests.length },
    keyboard,
    viewports: frames,
    pageErrors,
    consoleErrors,
    zeroPageErrors: pageErrors.length === 0,
    at: new Date().toISOString()
  }
  writeFileSync(join(out, 'frames.json'), `${JSON.stringify(report, null, 2)}\n`)
  console.log(JSON.stringify({ head, surface, tag, pageErrors: pageErrors.length, controls: keyboard.map((b) => `${b.tag}:${b.label ?? ''}`) }))
  if (pageErrors.length) process.exitCode = 1
} finally {
  await app.close()
  await new Promise((resolve) => stub.close(resolve))
}
