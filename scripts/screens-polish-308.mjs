// Item 308 proof: the cropped agent row, full model names on custom tooltips, the aligned Other
// model input, the Tuca conversation delete arm, and the Grok device-code card. Run from a built
// checkout with a scratch TUCANO_DATA folder and fake engines supplied by the screen library.
//   node scripts/screens-polish-308.mjs --out C:/tmp/frames/tucano-polish-308/driver --tag after
import { createServer } from 'node:http'
import { close, measure, openApp, parseSize, runInfo, setRun, settle, shot, until, writeFrames } from './screens/lib.mjs'

const LONG = 'openrouter/deepseek/deepseek-r1-0528:extended-thinking'
const args = process.argv.slice(2)
const arg = (name, fallback) => {
  const at = args.indexOf(name)
  return at < 0 || !args[at + 1] ? fallback : args[at + 1]
}
const OUT = arg('--out', 'C:/tmp/frames/tucano-polish-308/driver')
const TAG = arg('--tag', 'after')
// One viewport per app instance: a separate run at 1440 and 420 keeps modal and menu state from
// one size out of the next. The runner's --size is the single source for this story's viewport.
const SIZES = [parseSize(runInfo().size ?? '1440x900')]
export const size = `${SIZES[0].width}x${SIZES[0].height}`

let stub
async function oauthStub() {
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += String(c)))
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json')
      if (req.url === '/device') {
        res.end(JSON.stringify({ user_code: 'ABCD-3080', device_code: 'device-308', verification_uri: 'https://auth.x.ai/oauth2/device/verify', interval: 1, expires_in: 600 }))
      } else {
        res.statusCode = 400
        res.end(JSON.stringify({ error: 'authorization_pending' }))
      }
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  stub = server
  return {
    'TUCANO_GROK_DEVICE_ENDPOINT': `http://127.0.0.1:${port}/device`,
    'TUCANO_GROK_TOKEN_ENDPOINT': `http://127.0.0.1:${port}/token`
  }
}

const box = async (win, selector) => {
  const rows = await measure(win, selector, ['font-family', 'font-size'], { optional: true })
  if (!rows.length) return null
  const row = rows[0]
  const overflow = await win.evaluate((s) => {
    const el = document.querySelector(s)
    if (!el) return null
    return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, text: (el.textContent ?? '').trim().slice(0, 120) }
  }, selector)
  return { selector, box: row.box, props: row.props, overflow }
}

const rowFor = (name, selector, frame, data, props = null) => ({ name, selector, frame, box: data?.box ?? null, props, data })

async function openSettingsModels(t) {
  await until(t.win, '.sidebar')
  await t.win.locator('.sidebar__gear, button[aria-label="Settings"], button[aria-label="Configurações"]').first().click()
  await until(t.win, '.settings-groups')
  await t.win.locator('.settings-groups__bar button', { hasText: /^Models$/ }).first().click()
  await until(t.win, '#settings-models-agents')
  await settle(t.win, 400)
}

async function pickOther(win, scope, triggerSelector = '.model-picker .select.grow .select__trigger') {
  const trigger = win.locator(`${scope} ${triggerSelector}`).first()
  if (!await trigger.count()) return false
  await trigger.scrollIntoViewIfNeeded()
  await trigger.click()
  await until(win, '.select__menu [role=listbox]', { timeout: 8_000 }).catch(() => {})
  const option = win.locator('.select__option', { hasText: 'Other model' }).first()
  if (!await option.count()) {
    await win.keyboard.press('Escape')
    return false
  }
  await option.click()
  const input = win.locator(`${scope} input.model-name.grow`).first()
  if (!await input.count()) return false
  await input.fill(LONG)
  await settle(win, 200)
  return true
}

async function pickListed(win, scope) {
  const trigger = win.locator(`${scope} .model-picker .select.grow .select__trigger`).first()
  if (!await trigger.count()) return false
  await trigger.scrollIntoViewIfNeeded()
  await trigger.click()
  await until(win, '.select__menu [role=listbox]', { timeout: 8_000 }).catch(() => {})
  const options = win.locator('.select__option')
  const labels = await options.allInnerTexts()
  const at = labels.findIndex((text) => text.trim() && !text.includes('Other model') && text.trim().length > 18)
  if (at < 0) return false
  await options.nth(at).click()
  await settle(win, 250)
  return true
}

async function tooltipState(win, scope, selector) {
  const trigger = win.locator(`${scope} ${selector}`).first()
  if (!await trigger.count()) return { found: false }
  await trigger.scrollIntoViewIfNeeded()
  // The value span keeps its box when a custom model name is typed, so ask the browser to remeasure
  // its overflow before hovering, the same way a real resize does.
  await win.evaluate(() => window.dispatchEvent(new Event('resize')))
  await settle(win, 250)
  await win.mouse.move(5, 5)
  await settle(win, 120)
  await trigger.hover()
  await trigger.evaluate((el) => el.blur())
  await trigger.focus()
  await trigger.evaluate((el) => {
    el.dispatchEvent(new window.Event('focusin', { bubbles: true }))
    el.dispatchEvent(new window.Event('mouseover', { bubbles: true }))
  })
  await settle(win, 300)
  return await win.evaluate((s) => {
    const trigger = document.querySelector(s)
    const tip = document.getElementById(trigger?.getAttribute('aria-describedby') ?? '')
    const value = trigger?.querySelector('.select__trigger__value')
    const viewport = { w: window.innerWidth, h: window.innerHeight }
    const tipBox = tip?.getBoundingClientRect()
    return {
      found: true,
      allTips: document.querySelectorAll('.select__tooltip').length,
      triggerHtml: trigger?.outerHTML?.slice(0, 500) ?? null,
      describedBy: trigger?.getAttribute('aria-describedby') ?? null,
      role: tip?.getAttribute('role') ?? null,
      visible: tip?.getAttribute('data-visible') === 'true' && !!tipBox?.width && !!tipBox?.height,
      text: tip?.textContent?.trim() ?? null,
      valueEllipsized: !!value && value.scrollWidth > value.clientWidth + 1,
      scrollWidth: value?.scrollWidth ?? null,
      clientWidth: value?.clientWidth ?? null,
      tipBox: tipBox ? { x: Math.round(tipBox.x), y: Math.round(tipBox.y), w: Math.round(tipBox.width), h: Math.round(tipBox.height) } : null,
      inViewport: tipBox ? tipBox.left >= 0 && tipBox.right <= viewport.w && tipBox.top >= 0 && tipBox.bottom <= viewport.h : false,
      nativeTitle: trigger?.getAttribute('title') ?? null
    }
  }, `${scope} ${selector}`)
}

export default async function story(t) {
  const env = await oauthStub()
  // Boot wide so the settings gear is on screen, then emulate the proof viewport before capture.
  setRun({ size: '1440x900' })
  const app = await openApp({ locale: 'en-US', seed: 1, env })
  const { win } = app
  const rows = []
  await win.setViewportSize(SIZES[0])
  await openSettingsModels(app)

  for (const size of SIZES) {
    await win.setViewportSize(size)
    await settle(win, 500)
    const wide = String(size.width)

    const agentRow = '#settings-models-agents .agent-models__row'
    const harness = await box(win, `${agentRow} .model-picker__engine .select__trigger`)
    const model = await box(win, `${agentRow} .model-picker .select.grow .select__trigger`)
    const effort = await box(win, `${agentRow} [aria-label="Reasoning effort"]`)
    const croppedFrame = await shot(app, `agent-row-${wide}`)
    rows.push(rowFor('agent row', agentRow, croppedFrame, harness, { width: size.width, harness, model, effort }))

    // The input that used to sit 8 px lower than its sibling dropdowns.
    const other = await pickOther(win, '.agent-models__bulk')
    const input = await box(win, '.agent-models__bulk input.model-name.grow')
    const sibling = await box(win, '.agent-models__bulk .model-picker .select.grow .select__trigger')
    const alignFrame = await shot(app, `other-model-${wide}`)
    const aligned = !!input && !!sibling && Math.abs(input.box.y - sibling.box.y) < 2 && Math.abs(input.box.h - sibling.box.h) < 2
    rows.push(rowFor('other model alignment', '.agent-models__bulk input.model-name.grow', alignFrame, input, { width: size.width, otherSelected: other, input, sibling, aligned }))

    const tooltips = []
    const scopes = [
      { id: 'individual', scope: '#settings-models-agents .agent-models__row' },
      { id: 'reserve', scope: '#settings-models-reserve' },
      { id: 'memory', scope: '#settings-knowledge-memory' },
      { id: 'session', scope: '#settings-models-session-names' }
    ]
    for (const item of scopes) {
      if (item.id === 'reserve') {
        const toggle = win.locator('#settings-models-reserve [role=switch]').first()
        if (await toggle.count() && await toggle.getAttribute('aria-checked') === 'false') await toggle.click()
      }
      if (item.id === 'session') {
        const toggle = win.locator('#settings-models-session-names [role=switch]').first()
        if (await toggle.count() && await toggle.getAttribute('aria-checked') === 'false') await toggle.click()
      }
      await pickListed(win, item.scope)
      const state = await tooltipState(win, item.scope, '.model-picker .select.grow .select__trigger')
      const frame = await shot(app, `tooltip-${item.id}-${wide}`)
      tooltips.push({ id: item.id, ...state, frame })
      rows.push(rowFor(`tooltip ${item.id}`, `${item.scope} .model-picker .select.grow .select__trigger`, frame, { box: state.tipBox }, { width: size.width, ...state }))
    }

    // Accounts: a Grok account starts the device grant and shows the code card in the shared modal.
    // The settings page is still open from the model work above, so only the section changes.
    await win.locator('.settings-groups__bar button', { hasText: /^Accounts$/ }).first().click().catch(() => {})
    await settle(win, 400)
    const accountTrigger = win.locator('.accounts__add .select__trigger').first()
    if (await accountTrigger.count()) {
      await accountTrigger.click()
      const grok = win.locator('.select__option', { hasText: 'Grok' }).first()
      if (await grok.count()) {
        await grok.click()
        await win.locator('.accounts__add input').fill('QA device account')
        await win.locator('.accounts__add button', { hasText: 'Add and sign in' }).click()
        await until(win, '.login-term', { timeout: 10_000 }).catch(() => {})
        await settle(win, 400)
      }
    }
    const card = await box(win, '.login-term__go')
    const code = await box(win, '.login-term__code')
    const cardFrame = await shot(app, `grok-device-card-${wide}`)
    rows.push(rowFor('grok device card', '.login-term__go', cardFrame, card, { width: size.width, card, code, tooltips }))
    // Close before the next viewport: the shared sign-in modal would cover every picker.
    const closeModal = win.locator('.login-term .modal__head button').first()
    if (await closeModal.count()) await closeModal.click().catch(() => {})
    await settle(win, 250)
    // Tuca Conversations: older rows get a two-stage x; the current one never does.
    await win.locator('.sidebar button[data-coach="tuca"]').first().click().catch(() => {})
    await until(win, '.onb-tc', { timeout: 20_000 }).catch(() => {})
    await until(win, '.onb-tc__chat textarea', { timeout: 20_000 }).catch(() => {})
    await settle(win, 1_000)
    // A second conversation makes the menu appear; both requests stay in scratch data.
    const composer = win.locator('.onb-tc__chat textarea, .onb-tc textarea').first()
    const composerCount = await composer.count()
    if (composerCount) {
      await composer.fill('Check the support queue')
      await composer.press('Enter')
      await settle(win, 3_000)
    }
    const newConversation = win.locator('.onb-tc__head button', { hasText: 'New conversation' }).first()
    const newCount = await newConversation.count()
    const newDisabled = newCount ? await newConversation.isDisabled() : null
    if (newCount && !newDisabled) {
      await newConversation.click()
      await settle(win, 1_000)
    }
    const convButton = win.locator('.onb-tc__convs > button').first()
    const hasConversations = await convButton.count()
    if (hasConversations) {
      await convButton.click()
      await settle(win, 250)
      const remove = win.locator('.onb-tc__conv-remove').first()
      const armedBefore = await remove.count() ? await remove.getAttribute('class') : null
      if (await remove.count()) await remove.click()
      const armedFrame = await shot(app, `tuca-armed-${wide}`)
      const armedState = await win.locator('.onb-tc__conv-remove.is-armed').count()
      rows.push(rowFor('tuca delete arm', '.onb-tc__conv-remove', armedFrame, await box(win, '.onb-tc__conv-remove'), { width: size.width, armedBefore, armedAfter: armedState }))
      if (await remove.count()) await remove.click()
      await settle(win, 400)
      const listFrame = await shot(app, `tuca-list-${wide}`)
      const remaining = await win.locator('.onb-tc__conv').count()
      rows.push(rowFor('tuca conversation list', '.onb-tc__conv-pop', listFrame, await box(win, '.onb-tc__conv'), { width: size.width, remaining }))
    } else {
      const frame = await shot(app, `tuca-list-${wide}`)
      rows.push(rowFor('tuca conversation list', '.onb-tc', frame, await box(win, '.onb-tc'), { width: size.width, absent: true, composerCount, newCount, newDisabled }))
    }

  }

  writeFrames(OUT, rows, { tag: TAG, size: `${SIZES[0].width}x${SIZES[0].height}`, data: { widths: SIZES.map((s) => `${s.width}x${s.height}`), stubbedOAuth: true, locales: ['en-US'], fakeEngines: true } })
  await close(app)
  stub?.close()
}
