// The plush finish (shared/felt.ts) where people meet it: a team in the sidebar and in a channel, one at
// work, the profile card, and the look picker of a new agent, with the plush first.
//
//   node scripts/screens.mjs felt
import { close, openApp, settle, shot, until } from './screens/lib.mjs'

export const title = 'Agents in plush'
export const size = '1280x860'

export default async function story() {
  const t = await openApp({ locale: 'pt-BR' })
  const { win } = t
  const theme = (value) => win.evaluate((v) => document.documentElement.setAttribute('data-theme', v), value)
  await until(win, '.sidebar')
  await settle(win, 2500)
  await win.locator('.nav-item', { hasText: /^#?\s*(engenharia|engineering)/i }).first().click()
  await settle(win, 600)
  const say = async (text) => {
    await win.fill('.composer textarea', text)
    await win.keyboard.press('Enter')
  }
  await say('@lia @theo o que vocês acham de revisar o checkout hoje?')
  await settle(win, 9000)
  // The question about usage numbers comes up once there was an answer.
  await win.locator('.modal .btn', { hasText: /agora não/i }).click({ timeout: 2000 }).catch(() => {})
  await say('@lia @theo fechado, podem começar')
  await win.locator('.felt.is-working').first().waitFor({ timeout: 5000 })
  await win.waitForTimeout(400)
  await shot(t, '01-working')
  await settle(win, 9000)
  for (const v of ['light', 'dark']) {
    await theme(v)
    await settle(win, 500)
    await shot(t, `02-channel-${v}`)
  }
  await win.locator('.msg--agent .msg__face').last().click()
  await until(win, '.agent-card')
  await settle(win, 700)
  await shot(t, '03-card-dark')
  await win.keyboard.press('Escape')
  await theme('light')
  // The form is reached by "go to anywhere" (the agents' "+" opens the Tuca instead).
  await win.keyboard.press('ControlOrMeta+k')
  await settle(win, 400)
  await win.keyboard.type('novo agente')
  await settle(win, 600)
  await win.locator('[role="option"], .search-hit, button', { hasText: /novo agente \(|formul/i }).first().click()
  await (await until(win, '.look-sum')).scrollIntoViewIfNeeded()
  await win.locator('*:has(> .look-sum) .text-btn').first().click()
  await until(win, '.looks')
  await win.locator('.looks').first().scrollIntoViewIfNeeded()
  await settle(win, 1500)
  await shot(t, '04-new-agent-light')
  await theme('dark')
  await settle(win, 500)
  await shot(t, '05-new-agent-dark')
  await close(t)
}
