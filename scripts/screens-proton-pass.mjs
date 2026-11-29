// Launched proof for the Proton Pass Vault source. Every window uses a temporary TUCANO_DATA folder
// and its own Electron profile, a fake CLI and a fake token. No real Proton account is used.
//   node scripts/screens.mjs proton-pass --out C:/tmp/frames/proton-pass/pr
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ROOT, close, measure, openApp, runErrors, runInfo, settle, shot, until, writeFrames } from './screens/lib.mjs'

export const size = '1280x820'
const SIZES = [
  { width: 1280, height: 820 },
  { width: 1360, height: 880 },
  { width: 420, height: 820 },
  { width: 360, height: 700 }
]
const TOKEN = 'pst_fake_proof_token_1234567890::FAKEKEY'
const SECRET = 'FAKE_SECRET_FROM_PASS_CLI_987654'
const COMMIT = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim()
const ITEM_LABEL_EN = 'Items in this vault'
const ITEM_HINT_EN = 'Listed by pass-cli. Cofre reads only the ones you grant to an agent.'
const EMPTY_EN = 'No items listed by pass-cli for this vault.'

const rows = []
const check = async (name, fn) => {
  try {
    const value = await fn()
    rows.push({ name, ok: true, value })
    console.log(`PASS ${name}: ${JSON.stringify(value)}`)
    return value
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    rows.push({ name, ok: false, error: message })
    console.error(`FAIL ${name}: ${message}`)
    throw error
  }
}

const cliCode = (observed, expired) => `
const fs = require('node:fs')
const crypto = require('node:crypto')
const token = process.env.PROTON_PASS_PERSONAL_ACCESS_TOKEN || ''
if (${expired}) {
  fs.writeFileSync(${JSON.stringify(observed)}, JSON.stringify({ mode: 'expired', argv: process.argv.slice(2), reason: process.env.PROTON_PASS_AGENT_REASON || '' }))
  console.error('fake: token expired')
  process.exit(2)
}
fs.writeFileSync(${JSON.stringify(observed)}, JSON.stringify({
  mode: 'read',
  tokenFingerprint: crypto.createHash('sha256').update(token).digest('hex').slice(0, 16),
  tokenLength: token.length,
  sessionDir: process.env.PROTON_PASS_SESSION_DIR || '',
  reason: process.env.PROTON_PASS_AGENT_REASON || '',
  keyProvider: process.env.PROTON_PASS_KEY_PROVIDER || '',
  argv: process.argv.slice(2)
}))
if (process.argv[2] === 'item' && process.argv[3] === 'list') {
  process.stdout.write(JSON.stringify({ items: [
    { title: 'DB password', folder_id: 'f1' },
    { title: 'API key', folder_id: 'f2' }
  ], folders: [] }))
  process.exit(0)
}
process.stdout.write(${JSON.stringify(SECRET)})
`

const envFor = (data, mode) => {
  if (mode === 'missing') return { TUCANO_PROTON_PASS_CLI: join(data, 'no-pass-cli-here.exe') }
  return {
    TUCANO_PROTON_PASS_CLI: process.execPath,
    TUCANO_PROTON_PASS_CLI_ARGS: JSON.stringify([join(data, mode === 'expired' ? 'pass-cli-expired.js' : 'pass-cli-fake.js')])
  }
}

const open = async (data, mode, sizeName = '1280x820') => {
  const session = await openApp({ data, locale: 'en-US', seed: 1, size: sizeName, env: envFor(data, mode) })
  await until(session.win, '.sidebar')
  await settle(session.win, 400)
  const gear = session.win.locator('.sidebar__gear, button[aria-label="Settings"], button[aria-label="Configurações"]').first()
  await gear.waitFor({ state: 'visible', timeout: 20_000 })
  await gear.click()
  await until(session.win, '.settings-groups')
  const agents = session.win.getByRole('tab', { name: /^Agents$|^Agentes$/ }).first()
  if (await agents.count()) await agents.click()
  await until(session.win, '[data-settings-section="agents-proton-pass"]')
  await settle(session.win, 500)
  return session
}

const state = async (session) => session.win.evaluate(() => {
  const proton = document.querySelector('[data-settings-section="agents-proton-pass"]')
  const addons = document.querySelector('[data-settings-section="agents-addons"]') || document.querySelector('[data-settings-section="agents-browser"]')
  const top = (el) => el ? Math.round(el.getBoundingClientRect().top) : null
  const labels = proton ? [...proton.querySelectorAll('h2,h3,strong,label,button,a,p')].map((el) => (el.textContent ?? '').trim()).filter(Boolean) : []
  const fields = proton ? [...proton.querySelectorAll('.field')].map((el) => ({
    label: (el.querySelector('.field__label')?.textContent ?? '').trim(),
    hint: (el.querySelector('.hint')?.textContent ?? '').trim(),
    placeholder: (el.querySelector('input')?.getAttribute('placeholder') ?? '').trim()
  })) : []
  const exampleLabels = fields.filter((f) => /(^|\s)(Example item|Item de exemplo)(\s|$)/i.test(f.label)).map((f) => f.label)
  const itemList = fields.find((f) => f.label === 'Items in this vault') ?? null
  const itemTitles = proton ? [...proton.querySelectorAll('.field ul li')].map((el) => (el.textContent ?? '').trim()).filter(Boolean) : []
  const approvedInput = !!proton?.querySelector('input[placeholder="DB password, API key"]')
  const commaHints = labels.filter((t) => /Separate titles with commas|Separe os títulos por vírgula/i.test(t))
  const emptyState = (proton?.textContent ?? '').includes('No items listed by pass-cli for this vault.')
  return {
    protonTop: top(proton),
    nextTop: top(addons),
    nextId: addons?.getAttribute('data-settings-section') ?? null,
    labels,
    fields,
    exampleLabels,
    itemList,
    itemTitles,
    approvedInput,
    commaHints,
    emptyState,
    text: proton?.textContent ?? '',
    installLink: !!proton?.querySelector('a[href="https://protonpass.github.io/pass-cli/"]'),
    secretVisible: (document.body.innerText ?? '').includes('FAKE_SECRET_FROM_PASS_CLI_987654'),
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    active: document.activeElement?.tagName ?? null
  }
})

const capture = async (session, name, note) => {
  await session.win.locator('[data-settings-section="agents-proton-pass"]').scrollIntoViewIfNeeded()
  await settle(session.win, 250)
  const file = await shot(session, name)
  const viewport = await session.win.viewportSize()
  const box = await measure(session, '[data-settings-section="agents-proton-pass"]')
  const s = await state(session)
  assert.equal(s.secretVisible, false, `${name}: fake secret visible in the frame`)
  assert.ok(s.protonTop !== null, `${name}: Proton Pass card missing`)
  if (s.nextTop !== null) assert.ok(s.protonTop < s.nextTop, `${name}: card is not above Browser Extensions`)
  return { selector: '[data-settings-section="agents-proton-pass"]', frame: file, props: { labels: s.labels, fields: s.fields, exampleLabels: s.exampleLabels, itemList: s.itemList, itemTitles: s.itemTitles, approvedInput: s.approvedInput, commaHints: s.commaHints, emptyState: s.emptyState }, box: box[0]?.box ?? null, data: { note, commit: COMMIT, viewport: `${viewport.width}x${viewport.height}`, cardTop: s.protonTop, nextId: s.nextId, nextTop: s.nextTop, labels: s.labels, fields: s.fields, exampleLabels: s.exampleLabels, itemList: s.itemList, itemTitles: s.itemTitles, approvedInput: s.approvedInput, commaHints: s.commaHints, emptyState: s.emptyState, text: s.text.slice(0, 500), secretVisible: s.secretVisible, overflow: s.overflow, installLink: s.installLink, active: s.active, errors: [...session.errors], fakeCli: 'fake executable in temporary data', fakeToken: 'fake token, never a real account' }, note }
}

export default async function story(t) {
  const info = runInfo()
  const data = mkdtempSync(join(tmpdir(), 'proton-pass-proof-'))
  writeFileSync(join(data, 'pass-cli-fake.js'), cliCode(join(data, 'observed.json'), false))
  writeFileSync(join(data, 'pass-cli-expired.js'), cliCode(join(data, 'observed-expired.json'), true))
  const frames = []
  const stateLog = []

  // 1. CLI absent, before any token: the card is present, explains the state and links to the docs.
  let session = await open(data, 'missing')
  stateLog.push(await check('cli-missing-before-token', async () => {
    const s = await state(session)
    assert.match(s.text, /Proton Pass not connected/i)
    assert.ok(s.installLink, 'no install action')
    return { text: s.text.slice(0, 220), installLink: s.installLink }
  }))
  frames.push(await capture(session, '01-cli-missing-empty', 'Disconnected state with the CLI absent, before a token is saved'))
  stateLog.push(await check('card-copy-cli-items', async () => {
    const s = await state(session)
    assert.deepEqual(s.exampleLabels, [])
    assert.equal(s.approvedInput, false)
    assert.deepEqual(s.commaHints, [])
    assert.ok(s.itemList, `missing ${ITEM_LABEL_EN}`)
    assert.equal(s.itemList.hint, ITEM_HINT_EN)
    assert.equal(s.emptyState, true)
    return { exampleLabels: s.exampleLabels, approvedInput: s.approvedInput, commaHints: s.commaHints, itemList: s.itemList, emptyState: s.emptyState }
  }))

  // 2. Fake CLI in place: turn the switch on, save a fake token and check the connection.
  await close(session)
  session = await open(data, 'fake')
  await check('switch-and-token-save', async () => {
    const card = session.win.locator('[data-settings-section="agents-proton-pass"]')
    const toggle = card.getByRole('switch').first()
    if ((await toggle.getAttribute('aria-checked')) !== 'true') await toggle.click()
    await card.locator('input[type="password"]').first().fill(TOKEN)
    await card.locator('input[placeholder="Personal"]').first().fill('Personal')
    await card.getByRole('button', { name: /Save token/ }).click()
    await settle(session.win, 600)
    const s = await state(session)
    assert.ok(s.text.includes('••••'), 'token is not masked')
    assert.ok(!s.text.includes(TOKEN), 'token shown in the page')
    return { masked: true, labels: s.labels.slice(0, 8) }
  })
  await check('connected-after-check', async () => {
    const card = session.win.locator('[data-settings-section="agents-proton-pass"]')
    await card.getByRole('button', { name: /Check connection/ }).click()
    await settle(session.win, 700)
    const observedPath = join(data, 'observed.json')
    for (let i = 0; i < 10 && !existsSync(observedPath); i++) await settle(session.win, 300)
    const s = await state(session)
    assert.match(s.text, /Connected/i)
    assert.ok(!s.text.includes(TOKEN), 'token shown after check')
    const observed = JSON.parse(readFileSync(observedPath, 'utf8'))
    assert.ok(observed.tokenFingerprint && observed.tokenLength === TOKEN.length, 'token was not injected into the CLI environment')
    assert.ok(observed.sessionDir.includes('check'), 'session dir is not isolated for the check')
    assert.ok(observed.reason.length > 0, 'no request reason in the CLI environment')
    assert.deepEqual(observed.argv, ['item', 'list', '--vault-name', 'Personal', '--output', 'json'])
    assert.ok(observed.argv.every((a) => !/^--show/.test(a)), 'hidden-field flag used in the item list')
    const s2 = await state(session)
    assert.deepEqual(s2.itemTitles, ['DB password', 'API key'])
    assert.equal(s2.approvedInput, false)
    assert.deepEqual(s2.commaHints, [])
    return { state: 'connected', argv: observed.argv, reason: observed.reason, itemTitles: s2.itemTitles }
  })
  frames.push(await capture(session, '02-connected-1280x820', 'Connected with a fake token and fake CLI, masked token after save'))

  // 3. A unit-loop credential read returned the fake secret to its caller. The frame must not carry it.
  stateLog.push(await check('credential-read-not-in-frame', async () => {
    const surface = info.script.includes('_driver') ? 'driver' : 'pr'
    const proofPath = `C:/tmp/proton-pass-cli-items/${surface}/credential-read.json`
    const proof = JSON.parse(readFileSync(proofPath, 'utf8'))
    const passed = (proof.testResults ?? []).some((file) => (file.assertionResults ?? []).some((t) => t.fullName?.includes('returns the secret only to the caller') && t.status === 'passed'))
    assert.ok(passed, `focused read test did not pass in ${proofPath}`)
    const s = await state(session)
    assert.equal(s.secretVisible, false)
    return { fakeSecretReturnedInUnitLoop: true, frameContainsSecret: false, proof: proofPath, note: 'Read proved by the fake CLI unit test; only masked state is drawn here' }
  }))
  frames.push(await capture(session, '03-read-no-secret', 'Credential read proof: fake secret stayed out of the frame'))

  // 4. Four viewports, plus a keyboard focus check at the narrow width.
  for (const { width, height } of SIZES.slice(1)) {
    await session.win.setViewportSize({ width, height })
    await settle(session.win, 400)
    frames.push(await capture(session, `04-connected-${width}x${height}`, `Connected state at ${width}x${height}`))
  }
  await check('keyboard-focus-and-narrow-layout', async () => {
    await session.win.locator('[data-settings-section="agents-proton-pass"] [role="switch"]').first().focus()
    await settle(session.win, 200)
    const s = await state(session)
    assert.equal(s.active, 'BUTTON')
    assert.ok(s.overflow <= 0, `horizontal overflow ${s.overflow}`)
    return { active: s.active, overflow: s.overflow, viewport: session.size }
  })
  frames.push(await capture(session, '05-keyboard-focus-360x700', 'Keyboard focus and narrow layout'))

  // 5. Expired token: the same saved token, a fake CLI that exits with an expired error.
  await close(session)
  session = await open(data, 'expired')
  await check('expired-state', async () => {
    const card = session.win.locator('[data-settings-section="agents-proton-pass"]')
    await card.getByRole('button', { name: /Check connection/ }).click()
    await settle(session.win, 700)
    const s = await state(session)
    assert.match(s.text, /Proton Pass not connected/i)
    assert.match(s.text, /expired/i)
    assert.ok(!s.text.includes(TOKEN), 'token shown in an error')
    return { text: s.text.slice(0, 220) }
  })
  frames.push(await capture(session, '06-expired-token', 'Expired token shown as disconnected with no token in the error'))

  // 6. Missing CLI after the token was saved: the same disconnected pattern and install action.
  await close(session)
  session = await open(data, 'missing')
  await check('cli-missing-with-token', async () => {
    const s = await state(session)
    assert.match(s.text, /Proton Pass not connected/i)
    assert.ok(s.installLink, 'no install action')
    return { text: s.text.slice(0, 220), installLink: s.installLink }
  })
  frames.push(await capture(session, '07-cli-missing-with-token', 'Disconnected state with a saved token and the CLI absent'))

  const errors = runErrors()
  assert.deepEqual(errors, [], `page or console errors: ${errors.join(' | ')}`)
  writeFrames(t.out, frames, {
    head: COMMIT,
    size: info.size,
    data: { commit: COMMIT, token: 'fake token, never a real account', cli: 'fake executable in temporary data', sizes: SIZES.map(({ width, height }) => `${width}x${height}`), states: stateLog },
    errors
  })
  await close(session)
}
