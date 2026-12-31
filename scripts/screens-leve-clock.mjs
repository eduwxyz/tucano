// Proof for the Leve clock: the same seeded workspace, built app, fake engines and temporary data
// before and after the change, photographed at 1440 and 420 px with both clock settings. Every row
// of frames.json is a measurement from the built page; the captioned PNG repeats the frame with its
// claim written on it, so a reader never has to guess what a picture is meant to show.
//
//   npm run build
//   node scripts/screens.mjs leve-clock --out C:/tmp/frames/leve-clock/driver/after --tag after
//
// Environment: TUCANO_FAKE_ENGINES=1 TUCANO_SEED=1 TUCANO_LOCALE=en-US, clock 24 then 12,
// window sizes 1440x900 and 420x900. TUCANO_DATA is a fresh temporary folder owned by this run.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { close, measure, openApp, settle, shot, until, writeFrames } from './screens/lib.mjs'

export const title = 'Leve times follow the app clock, at wide and narrow widths'
export const size = '1440x900'

const WIDE = { width: 1440, height: 900 }
const NARROW = { width: 420, height: 900 }
const SETTINGS = ['24', '12']
const LONG = 'Separei os e-mails da semana, organizei a pasta de documentos e deixei tudo pronto para a reunião de amanhã de manhã.'
const ENV = 'TUCANO_FAKE_ENGINES=1 TUCANO_SEED=1 TUCANO_LOCALE=en-US'

/** In the page: the painted extent of a label's own text, not the width of its flex box. */
const inkInPage = ({ selector }) => {
  const out = []
  for (const [index, el] of [...document.querySelectorAll(selector)].entries()) {
    const range = document.createRange()
    range.selectNodeContents(el)
    const rects = [...range.getClientRects()]
    out.push({
      index,
      ink: {
        lines: rects.length,
        w: Math.round(Math.max(0, ...rects.map((r) => r.width)) * 100) / 100,
        h: Math.round(rects.reduce((sum, r) => sum + r.height, 0) * 100) / 100
      }
    })
  }
  return out
}

const ink = async (win, selector) => await win.evaluate(inkInPage, { selector })

/** Timestamp at 15:05 today, so the app's own clock reads 15:05 or 3:05 PM in the same session. */
const todayAt = (hour, minute) => {
  const d = new Date()
  d.setHours(hour, minute, 0, 0)
  return d.getTime()
}

export default async function story(context) {
  const data = mkdtempSync(join(tmpdir(), 'tucano-leve-clock-'))
  const { out, tag } = context

  // The first boot makes the demo workspace and its database. Everything after this writes into
  // that temporary database; no live profile or installed app is ever opened.
  const first = await openApp({ data, out, tag })
  await until(first.win, '.sidebar')
  await settle(first.win, 700)
  await close(first)

  const db = new DatabaseSync(join(data, 'tucano.db'))
  const agent = db.prepare('SELECT id FROM agents ORDER BY rowid LIMIT 1').get()
  const person = db.prepare("SELECT id FROM people WHERE role = 'owner' LIMIT 1").get()
  const conversation = db.prepare("SELECT id FROM conversations ORDER BY rowid LIMIT 1").get()
  const put = (key, value) => db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value))
  const say = (id, authorKind, authorId, text, at, run) =>
    db.prepare('INSERT INTO messages (id, conversation_id, author_kind, author_id, text, at, run) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, conversation.id, authorKind, authorId, text, at, run ? JSON.stringify(run) : null)

  // Three finished replies: 15:05, 09:05 and 11:15. In a 12-hour clock the first is 3:05 PM and
  // the third is 11:15 AM, the widest label in these lists.
  for (const [id, hour, minute] of [['clock-1', 15, 5], ['clock-2', 9, 5], ['clock-3', 11, 15]]) {
    const at = todayAt(hour, minute)
    say(`ask-${id}`, 'person', person.id, 'Pode organizar isso pra mim?', at - 60_000, null)
    say(id, 'agent', agent.id, LONG, at, { status: 'done', steps: [], endedAt: at })
  }
  put('viewMode', 'leve')
  put('language', 'en')

  const rows = []
  const capture = async (t, name, surface, selector, claim, width) => {
    const measured = await measure(t.win, selector)
    const painted = await ink(t.win, selector)
    const frame = await shot(t, name)
    for (const [i, row] of measured.entries()) {
      rows.push({ ...row, ink: painted[i]?.ink ?? null, frame, data: { surface, claim, clock: currentClock, width, env: ENV, tag } })
    }
    // The captioned copy carries the claim on the frame itself, away from the time column.
    await t.win.evaluate((text) => {
      const el = document.createElement('div')
      el.id = 'leve-clock-caption'
      el.textContent = text
      Object.assign(el.style, { position: 'fixed', right: '0', bottom: '0', zIndex: '2147483647', background: '#121212', color: '#ffffff', font: '12px sans-serif', padding: '8px 12px', maxWidth: '90vw' })
      document.body.appendChild(el)
    }, `${tag} · ${surface} · ${width}px · ${currentClock}h · ${claim}`)
    await shot(t, `${name}-caption`)
    await t.win.evaluate(() => document.getElementById('leve-clock-caption')?.remove())
  }

  let currentClock = '24'
  for (const setting of SETTINGS) {
    currentClock = setting
    const clockDb = new DatabaseSync(join(data, 'tucano.db'))
    clockDb.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run('clock', JSON.stringify(setting))
    clockDb.close()
    const t = await openApp({ data, out, tag })
    const { win } = t
    await until(win, '.lv-today .lv-done__at')
    await settle(win, 700)

    await capture(t, `home-1440-${setting}`, 'Done today', '.lv-today .lv-done__at', 'the time column in Done today', 1440)
    await capture(t, `home-1440-text-${setting}`, 'Done today', '.lv-today .lv-done__text', 'the text beside the time', 1440)
    await win.setViewportSize(NARROW)
    await settle(win, 500)
    await capture(t, `home-420-${setting}`, 'Done today', '.lv-today .lv-done__at', '3:05 PM whole at 420 px', 420)
    await capture(t, `home-420-text-${setting}`, 'Done today', '.lv-today .lv-done__text', 'the text wraps beside a whole time', 420)

    // Navigate while the sidebar is wide; a 420 px sidebar hides the nav buttons.
    await win.setViewportSize(WIDE)
    await settle(win, 400)
    await win.locator('button.lv-nav', { hasText: 'What was done' }).first().click()
    await until(win, '.lv-day .lv-done__at')
    await settle(win, 600)
    await capture(t, `done-1440-${setting}`, 'What was done', '.lv-day .lv-done__at', 'the time column in What was done', 1440)
    await capture(t, `done-1440-text-${setting}`, 'What was done', '.lv-day .lv-done__text', 'the text beside the time', 1440)
    await win.setViewportSize(NARROW)
    await settle(win, 500)
    await capture(t, `done-420-${setting}`, 'What was done', '.lv-day .lv-done__at', '3:05 PM whole at 420 px', 420)
    await capture(t, `done-420-text-${setting}`, 'What was done', '.lv-day .lv-done__text', 'the text wraps beside a whole time', 420)
    await close(t)
  }

  writeFrames(out, rows, { tag, data: { env: ENV, data, width: [1440, 420], clock: SETTINGS, frames: 'raw and captioned copies of each state' } })
}
