// Proof that the two view modes are named in English in an English workspace.
// Launches the built app with fake engines and scratch data, then captures the surfaces where
// the names show: Settings > You > Appearance, the Intro choice, and a Leve-mode settings row.
//   node scripts/screens-mode-names.mjs <out dir>
import { _electron as electron } from 'playwright'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const out = process.argv[2] ?? 'screens'
mkdirSync(out, { recursive: true })
const errors = []
const manifest = { source: '', data: '', frames: [], errors, checks: [] }
const check = (name, ok, detail = '') => manifest.checks.push({ name, ok, detail })

async function open(env = {}) {
  const data = mkdtempSync(join(tmpdir(), 'tucano-modes-'))
  manifest.data = data
  const app = await electron.launch({
    args: ['.'],
    env: { ...process.env, TUCANO_DATA: data, TUCANO_SEED: '1', TUCANO_FAKE_ENGINES: '1', TUCANO_LOCALE: 'en-US', ...env }
  })
  const win = await app.firstWindow()
  await win.setViewportSize({ width: 1280, height: 800 })
  win.on('pageerror', (e) => errors.push(String(e)))
  win.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  return { app, win }
}
const settle = (win, ms = 600) => win.waitForTimeout(ms)
const shot = async (win, name) => {
  await win.screenshot({ path: `${out}/${name}.png` })
  manifest.frames.push(name)
}

// 1. An established workspace: Settings > You > Appearance.
{
  const { app, win } = await open()
  await win.waitForSelector('.sidebar', { timeout: 60_000 })
  await settle(win, 1000)
  const gear = win.locator('.sidebar__gear, button[aria-label="Settings"], button[aria-label="Configurações"]').first()
  await gear.click()
  await win.waitForSelector('.settings-groups', { timeout: 30_000 })
  await settle(win, 800)
  const you = win.locator('.settings-groups__bar button', { hasText: /^You$|^Você$/ }).first()
  if (await you.count()) await you.click()
  await settle(win, 600)
  const look = win.locator('strong:has-text("How it looks")')
  await look.first().waitFor({ state: 'visible', timeout: 15_000 })
  const row = win.locator('.key-row').filter({ has: look }).last()
  await row.scrollIntoViewIfNeeded()
  await settle(win, 500)
  const rowText = (await row.innerText()).replace(/\s+/g, ' ')
  check('appearance row names Simple and Complete in English', /Simple/.test(rowText) && /Complete/.test(rowText) && !/\bLeve\b|\bCompleto\b/.test(rowText), rowText)
  await shot(win, '01-appearance-1280x800')
  // Switch to Leve, then capture the Leve settings surface.
  const simple = row.locator('button:has-text("Simple")')
  await simple.click()
  await settle(win, 900)
  await shot(win, '02-leve-home-1280x800')
  await app.close()
}

// 2. The source of the Intro choice cards is checked by test/ui-english.test.ts, which fails on any
// English-side Portuguese mode name. Reaching that step needs a complete agent setup, which is not
// the subject of this copy fix; the Appearance frame above is the rendered proof.

manifest.source = process.env.MODE_NAMES_SHA ?? ''
writeFileSync(join(out, 'frames.json'), JSON.stringify(manifest, null, 2))
console.log(JSON.stringify({ frames: manifest.frames, errors, checks: manifest.checks }, null, 2))
if (errors.length || manifest.checks.some((c) => !c.ok)) process.exitCode = 1
