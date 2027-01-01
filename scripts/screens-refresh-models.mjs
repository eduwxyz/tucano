// Proof for Refresh Models: the new footer action, its working label, the three grouped toasts and
// the 420 px layout. Fake harness lists change while the app is open, in a temporary data folder.
//   node scripts/screens.mjs refresh-models --out C:/tmp/frames/refresh-models/driver/before --tag before --app C:/tmp/refresh-models-baseline
//   node scripts/screens.mjs refresh-models --out C:/tmp/frames/refresh-models/driver/after --tag after
// Environment: TUCANO_FAKE_ENGINES=1 TUCANO_SEED=1 TUCANO_LOCALE=en-US, window 1440x900 then 420x900.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { close, measure, openApp, runInfo, settle, shot, until, writeFrames } from './screens/lib.mjs'

export const title = 'Refresh Models on the Agent models card'
export const size = '1440x900'

const info = runInfo()
const tag = info.tag ?? 'after'
const fakeFile = join(tmpdir(), `refresh-models-fake-${tag}-${process.pid}.json`)
const ADDED = ['GPT-6-Sol', 'GPT-6-Sol Fash', 'GPT-6-Sol Smart', 'GPT-6-Sol Pro', 'GPT-6-Sol Max', 'GPT-6-Sol Mini', 'GPT-6-Sol Nano']
const initial = {
  statuses: {
    opencode: { installed: true, loggedIn: true, path: 'fake', version: '0', route: 'providers', account: 'Fake providers' },
    pi: { installed: true, loggedIn: true, path: 'fake', version: '0', route: 'providers', account: 'Fake Anthropic' }
  },
  listed: {
    opencode: ['openai/gpt-5.5', 'HungerG-free'],
    pi: ['anthropic/claude-haiku-4-5']
  },
  delayMs: 2500
}
const changed = {
  ...initial,
  listed: {
    opencode: ['openai/gpt-5.5', ...ADDED.map((name) => `anthropic/${name}`)],
    pi: ['anthropic/claude-haiku-4-5']
  },
  errors: { codex: 'fake list error' }
}

const CONTROLS = ['.agent-models', '.agent-models__bulk-foot', '.agent-models__bulk-foot .agent-models__refresh', '.agent-models [role="status"]', '.toasts .toast__text']

// The ink is the count of pixels that differ from the element screenshot's corner background.
// The style and the box come from the harness's measure(), which calls getComputedStyle in the page.
async function ink(page, selector) {
  const shot = await page.locator(selector).first().screenshot({ animations: 'disabled' })
  return page.evaluate(async (base64) => {
    const image = new Image()
    image.src = `data:image/png;base64,${base64}`
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, 0, 0)
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
    const bg = [pixels[0], pixels[1], pixels[2]]
    let count = 0
    for (let i = 0; i < pixels.length; i += 4) {
      if (Math.abs(pixels[i] - bg[0]) + Math.abs(pixels[i + 1] - bg[1]) + Math.abs(pixels[i + 2] - bg[2]) > 60) count++
    }
    return count
  }, shot.toString('base64'))
}

async function measured(t, selector, state) {
  const [found] = await measure(t, selector, [], { optional: true })
  if (!found) return null
  return {
    selector,
    props: { opacity: found.props.opacity, visibility: found.props.visibility, display: found.props.display },
    box: found.box,
    ink: found.box.w && found.box.h ? await ink(t.win, selector) : 0,
    data: { state }
  }
}

async function record(t, state) {
  const rows = []
  for (const selector of CONTROLS) {
    const row = await measured(t, selector, state)
    if (row) rows.push(row)
  }
  return rows
}

async function settings(t) {
  const { win } = t
  await until(win, '.sidebar')
  await win.locator('.sidebar__gear, button[aria-label="Settings"], button[aria-label="Configurações"]').first().click()
  await until(win, '.set-menu')
  await win.locator('.set-menu__pages button', { hasText: 'AI models' }).click()
  await win.locator('.set-line', { hasText: 'Change several agents at once' }).click()
  await until(win, '.agent-models')
  await win.locator('.agent-models__bulk-foot .agent-models__refresh, .agent-models [role="status"]').first().scrollIntoViewIfNeeded()
  await settle(win, 600)
}

const flat = (row) => row && {
  opacity: row.props.opacity,
  visibility: row.props.visibility,
  display: row.props.display,
  box: row.box,
  ink: row.ink
}
const at = (rows, selector, state) => rows.find((r) => r.selector === selector && r.data?.state === state)

function combine(before, after, out) {
  let earlier = []
  try {
    earlier = JSON.parse(readFileSync(resolve(out, '..', 'before', 'frames.json'), 'utf8')).rows ?? []
  } catch {
    return
  }
  const pairs = CONTROLS.map((selector) => ({
    selector,
    before: flat(at(earlier, selector, 'idle')) ?? null,
    after: flat(at(after, selector, selector === '.agent-models__bulk-foot .agent-models__refresh' ? 'working' : selector === '.toasts .toast__text' ? 'toast' : 'idle')) ?? null
  }))
  writeFileSync(resolve(out, '..', 'frames.json'), JSON.stringify({ script: info.script, env: 'fake harness lists from a file in the OS temp folder', pairs }, null, 2) + '\n')
}

export default async function story(t) {
  writeFileSync(fakeFile, JSON.stringify(initial))
  const app = await openApp({
    locale: 'en-US', seed: 1,
    app: info.app || undefined,
    env: { TUCANO_FAKE_MODELS_FILE: fakeFile }
  })
  const { win } = app
  const rows = []
  try {
    await settings(app)
    const hasButton = await win.locator('.agent-models__bulk-foot .agent-models__refresh').count() > 0
    rows.push(...await record(app, 'idle'))
    await shot(app, '01-agent-models-footer')

    if (tag === 'before') {
      assert.equal(hasButton, false, 'the parent build must not have the Refresh Models button')
      await shot(app, '02-no-action')
      writeFrames(app.out, rows, { tag })
      return
    }

    assert.equal(hasButton, true, 'the Refresh Models button is missing')
    const button = win.locator('.agent-models__bulk-foot .agent-models__refresh').first()
    assert.equal((await button.innerText()).trim(), 'Refresh Models')
    assert.equal(await button.getAttribute('aria-busy'), 'false')

    await win.setViewportSize({ width: 420, height: 900 })
    await settle(win, 400)
    rows.push(...await record(app, 'narrow-idle'))
    await shot(app, '03-narrow-button')

    writeFileSync(fakeFile, JSON.stringify(changed))
    await button.click()
    await win.locator('.agent-models__bulk-foot .agent-models__refresh[aria-busy="true"]').waitFor()
    assert.equal((await button.innerText()).trim(), 'Refreshing…')
    assert.equal(await button.isDisabled(), true)
    await shot(app, '04-narrow-working')
    const working = await measured(app, '.agent-models__bulk-foot .agent-models__refresh', 'working')
    if (working) rows.push(working)

    await until(win, '.toasts .toast__text')
    await win.locator('.toasts').hover() // hold the timers while the frames are taken
    const texts = (await win.locator('.toasts .toast__text').allInnerTexts()).map((s) => s.trim())
    assert.equal(texts.length, 3, 'the toast stack still holds at most three')
    assert.ok(texts[0].includes('OpenCode · Anthropic new models: GPT-6-Sol, GPT-6-Sol Fash, GPT-6-Sol Smart, +4 more'), texts.join(' | '))
    assert.ok(texts[1].includes('OpenCode removed models: HungerG-free'), texts.join(' | '))
    assert.ok(texts[2].includes("Couldn’t refresh models from Codex: fake list error"), texts.join(' | '))
    rows.push(...await record(app, 'toast'))
    await shot(app, '05-narrow-short-name-toast')

    await win.setViewportSize({ width: 1440, height: 900 })
    await settle(win, 300)
    await shot(app, '02-after-refresh')

    await win.setViewportSize({ width: 420, height: 900 })
    await settle(win, 300)
    await shot(app, '06-narrow-plus-four-toast')
    await shot(app, '07-narrow-error-toast')
    const page = await win.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }))
    assert.ok(page.scrollWidth <= page.innerWidth + 1, `420 px overflow: ${JSON.stringify(page)}`)
    await shot(app, '08-narrow-no-overflow')

    writeFrames(app.out, rows, { tag })
    combine(rows, rows, app.out)
  } finally {
    await close(app)
  }
}
