// Frames for the Trajetória page, taken from replies the app really recorded: two messages sent in a
// channel, the fake engine answering each one through the app's own gateway (a tool call per reply,
// no computer needed: "lembre que …"), and the page read back from `trajectory.db` over the RPC.
//
//   npm run build
//   node scripts/screens.mjs trajectory --out out/trajectory
//
// Two ways in, because both have to work: the button next to Resumo in the conversation, and the
// tab in the Operação hub. The story fails when the tree comes back empty, when no payload can be
// read, when the database does not hold what the page shows, or (through the runner) when either
// window logs a page or console error.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { close, idle, measure, openApp, settle, shot, until, writeFrames } from './screens/lib.mjs'

export const title = 'A reply, step by step, read back from what was kept'
export const size = '1280x900'

const NOTE = 'This is the call that saved the memory: checked and noted from the page.'

export default async function story() {
  const t = await openApp({ size })
  const { win } = t
  await until(win, '.sidebar')
  await settle(win, 800)

  // 0. Fresh install: the Trajectory is off by default. Settings › Workspace › Trajectory shows only
  // the switch, no trajectory.db was created, and turning it on shows the retention days, the size
  // and the export and delete actions.
  const dbFile = join(t.data, 'trajectory.db')
  const openTrajectorySettings = async () => {
    const gear = win.locator('.sidebar__gear, button[aria-label="Settings"]').first()
    await gear.waitFor({ state: 'visible' })
    await gear.click()
    await until(win, '.settings-groups')
    await win.locator('.settings-groups__bar button', { hasText: 'Workspace' }).first().click()
    const section = await until(win, '#settings-trajectory-settings')
    await section.scrollIntoViewIfNeeded()
    await settle(win, 500)
  }
  const settingsState = () =>
    win.evaluate(() => {
      const section = document.querySelector('#settings-trajectory-settings')
      if (!section) return null
      const sw = section.querySelector('[role="switch"]')
      const days = section.querySelector('input[type="number"]')
      const size = section.querySelector('[data-trajectory-size]')
      const buttons = [...section.querySelectorAll('button')].map((b) => (b.textContent ?? '').trim())
      return {
        enabled: sw?.getAttribute('aria-checked') === 'true',
        hasDays: !!days,
        days: days instanceof HTMLInputElement ? days.value : null,
        size: size?.textContent?.trim() ?? null,
        sizeBytes: size?.getAttribute('data-trajectory-size') ?? null,
        export: buttons.includes('Export as JSON'),
        remove: buttons.includes('Delete trajectory data')
      }
    })

  await openTrajectorySettings()
  const offSettings = { ...(await settingsState()), dbCreated: existsSync(dbFile) }
  if (offSettings.enabled || offSettings.hasDays || offSettings.export || offSettings.remove) throw new Error(`trajectory: the settings section is not off by default (${JSON.stringify(offSettings)})`)
  if (offSettings.dbCreated) throw new Error('trajectory: a fresh install with the switch off already created trajectory.db')
  const settingsOffRow = { ...(await measure(win, '#settings-trajectory-settings'))[0], data: { part: 'settings-off', ...offSettings } }
  settingsOffRow.frame = await shot(t, '04-settings-off', '#settings-trajectory-settings')

  await win.locator('#settings-trajectory-settings [role="switch"]').click()
  await until(win, '#settings-trajectory-settings input[type="number"]')
  await until(win, '#settings-trajectory-settings [data-trajectory-size]')
  await settle(win, 600)
  const onSettings = await settingsState()
  if (!onSettings.enabled || !onSettings.hasDays || !onSettings.export || !onSettings.remove) throw new Error(`trajectory: the settings section did not show its controls (${JSON.stringify(onSettings)})`)
  if (onSettings.days !== '30') throw new Error(`trajectory: retention days started at ${onSettings.days}, expected 30`)
  const settingsOnRow = { ...(await measure(win, '#settings-trajectory-settings'))[0], data: { part: 'settings-on', ...onSettings } }
  settingsOnRow.frame = await shot(t, '05-settings-on', '#settings-trajectory-settings')

  // 1. A channel, and replies that really use tools. "lembre que …" makes the fake engine call
  // `remember` through the gateway the Trajectory records from, and it needs no borrowed computer, so
  // it works on any host the app runs on. Two messages, one call each: the tree has to show both
  // replies, not only the last one. (`lembre e procure:` is not used here: its `search_memories` only
  // exists in the gateway's list once there are memories past the prompt's own budget, so on a fresh
  // install that second call never reaches the app — see src/core/runs.ts, `canSearch`.)
  await win.locator('.sidebar').getByText('engineering', { exact: false }).first().click()
  await settle(win, 500)
  await win.locator('.topbar__actions button', { hasText: 'Trajectory' }).first().waitFor({ state: 'visible' })
  const send = async (text, replies) => {
    await win.fill('.composer textarea', text)
    await win.keyboard.press('Enter')
    await until(win, '.composer button:has-text("Stop")', { timeout: 30_000 })
    await idle(t)
    await until(win, '.msg--agent', { nth: replies - 1 })
    await settle(win, 500)
  }
  await send('lembre que a trajetória guarda cada passo de uma resposta', 1)
  await send('lembre que os comentários da trajetória ficam salvos para sempre', 2)

  // A fresh install asks once whether it may send usage numbers, over the channel. "Not now" is what
  // the story says: the ask is not what is being photographed, and it stays away after that.
  if (await win.locator('.usage-ask__later').count()) {
    await win.locator('.usage-ask__later').click()
    await settle(win, 400)
  }

  // What the page came back with, read from the document rather than from a class name.
  const treeOf = () =>
    win.evaluate(() => {
      const kinds = {}
      for (const node of document.querySelectorAll('[data-trajectory-node]')) {
        for (const kind of node.className.matchAll(/traj-node--(\w+)/g)) kinds[kind[1]] = (kinds[kind[1]] ?? 0) + 1
      }
      return {
        nodes: document.querySelectorAll('[data-trajectory-node]').length,
        kinds,
        calls: document.querySelectorAll('.traj-node--call').length,
        replies: document.querySelectorAll('.traj-node--reply').length,
        payloads: document.querySelectorAll('.traj-payload pre').length,
        payloadText: document.querySelector('.traj-payload pre')?.textContent?.trim().slice(0, 200) ?? null,
        counts: document.querySelector('.traj__counts')?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
        failed: !!document.querySelector('.traj .read-empty')
      }
    })

  // What the database itself holds, so the frame is proof of capture and not only of rendering.
  const fromDb = () => {
    const db = new DatabaseSync(join(t.data, 'trajectory.db'), { readOnly: true })
    try {
      const kinds = Object.fromEntries(
        db
          .prepare('select kind, count(*) as n from trajectory_nodes group by kind')
          .all()
          .map((row) => [row.kind, row.n])
      )
      const notes = db.prepare('select count(*) as n from trajectory_notes').get().n
      const checked = db.prepare('select count(*) as n from trajectory_nodes where checked_by is not null').get().n
      return { kinds, notes, checked }
    } finally {
      db.close()
    }
  }

  // What a person does to read it: open the reply, the attempt, the calls and the payloads. The
  // `request` node stays closed on purpose: the whole prompt is 11 KB and would push the call off the
  // frame. Opened by node id, because the list of closed nodes grows as each one opens.
  const openFolds = async (rounds = 5) => {
    for (let round = 0; round < rounds; round += 1) {
      const ids = await win.evaluate(() =>
        [...document.querySelectorAll('.traj-node:not(.traj-node--request)')]
          .filter((node) => node.querySelector(':scope > .traj-node__head .traj-node__fold[aria-expanded="false"]:not([disabled])'))
          .map((node) => node.getAttribute('data-trajectory-node'))
      )
      if (!ids.length) return
      for (const id of ids) {
        await win.locator(`.traj-node[data-trajectory-node="${id}"] > .traj-node__head .traj-node__fold`).first().click()
        await settle(win, 120)
      }
      await settle(win, 400)
    }
  }

  // The page keeps its own scroll: bring it back to the header before the photo.
  const toTop = async () => {
    await win.evaluate(() => document.querySelectorAll('.page__scroll').forEach((el) => el.scrollTo(0, 0)))
    await settle(win, 400)
  }

  // 2. In from the conversation: the button beside Resumo, on that channel's own trajectory.
  await until(win, '.topbar__actions')
  await win.locator('.topbar__actions button', { hasText: 'Trajectory' }).first().click()
  await until(win, '.traj .traj__tree')
  await settle(win, 600)
  await openFolds()

  // Marking a step and leaving a comment on it: both are what the page is for, and both must come
  // back from the database on the next visit.
  await win.locator('.traj-node--call .traj-node__check').first().check()
  await win.locator('.traj-node--call .traj-node__note-btn').first().click()
  await until(win, '.traj-node--call .traj-note__compose textarea')
  await win.locator('.traj-node--call .traj-note__compose textarea').fill(NOTE)
  await win.locator('.traj-node--call .traj-note__compose .btn--primary').click()
  await until(win, '.traj-node--call .traj-note__text')
  await settle(win, 500)
  await toTop()

  const db = fromDb()
  const inChannel = { ...(await treeOf()), db }
  if (inChannel.nodes === 0) throw new Error('trajectory: the page came back with no nodes on a channel that just got a reply')
  if (inChannel.calls === 0) throw new Error('trajectory: no tool call in the tree of a reply that used tools')
  if (inChannel.replies < 2) throw new Error(`trajectory: the tree shows ${inChannel.replies} repl(y/ies), expected the channel's two`)
  if (inChannel.payloads === 0) throw new Error('trajectory: no payload could be read from the core')
  if (!(db.kinds.call >= 2)) throw new Error(`trajectory: the database kept ${db.kinds.call ?? 0} tool call(s), expected one in each of the two replies`)
  if (!(db.kinds.reply >= 2)) throw new Error(`trajectory: the database kept ${db.kinds.reply ?? 0} repl(y/ies), expected the two the channel got`)
  if (db.notes !== 1 || db.checked !== 1) throw new Error(`trajectory: the note or the mark did not reach the database (notes ${db.notes}, checked ${db.checked})`)

  const channelRows = [
    { ...(await measure(win, '.traj'))[0], data: { part: 'page', from: 'conversation', ...inChannel } },
    ...(await measure(win, '.traj-node--call', ['display'], { optional: true })).map((row) => ({ ...row, data: { part: 'call' } }))
  ]
  channelRows[0].frame = await shot(t, '01-from-the-conversation')

  // 3. In from the hub: Operação › Trajetória, with no conversation around it. The same reply, the
  // same mark and the same comment come back from the database.
  await win.locator('.nav-item[data-hub="operations"]').click()
  await settle(win, 500)
  await until(win, '.hub__tab[data-tab="trajectory"]')
  await win.locator('.hub__tab[data-tab="trajectory"]').click()
  await until(win, '.hub__body .traj')
  await settle(win, 700)
  await openFolds(3)
  await toTop()
  const inHub = await treeOf()
  if (inHub.nodes === 0) throw new Error('trajectory: the hub tab came back with no nodes for the whole operation')
  if (!/\b1 comments?\b/.test(inHub.counts ?? '')) throw new Error(`trajectory: the comment written on the page did not come back from the core (${inHub.counts})`)
  const hubRow = { ...(await measure(win, '.hub .traj'))[0], data: { part: 'page', from: 'hub', ...inHub } }
  hubRow.frame = await shot(t, '02-from-the-hub')

  // 4. The comments tab: the one written on the call, with the filters that find it later.
  await win.locator('.traj__tab').nth(1).click()
  await until(win, '.traj-notes')
  await settle(win, 600)
  const notes = {
    ...(await win.evaluate((text) => ({
      empty: !!document.querySelector('.traj-notes .read-empty'),
      filters: document.querySelectorAll('.traj-notes__filters select').length,
      shown: [...document.querySelectorAll('.traj-notes .traj-note__text')].some((el) => el.textContent?.includes(text)),
      onNode: document.querySelectorAll('.traj-notes a, .traj-notes button').length > 0
    }), NOTE))
  }
  if (notes.empty || !notes.shown) throw new Error('trajectory: the comment is not listed in the comments tab')
  const notesRow = { ...(await measure(win, '.traj-notes'))[0], data: { part: 'comments', ...notes } }
  notesRow.frame = await shot(t, '03-comments')

  // 5. The kept database shows its real size on the same section, then off again: the conversation
  // button and the hub tab disappear, and the kept data stays.
  await openTrajectorySettings()
  await until(win, '#settings-trajectory-settings [data-trajectory-size]')
  await settle(win, 500)
  const withData = await settingsState()
  if (!withData.sizeBytes || Number(withData.sizeBytes) <= 0) throw new Error(`trajectory: the settings section reports ${withData.sizeBytes} bytes after replies were recorded`)
  const settingsDataRow = { ...(await measure(win, '#settings-trajectory-settings'))[0], data: { part: 'settings-data', ...withData } }
  settingsDataRow.frame = await shot(t, '06-settings-data', '#settings-trajectory-settings')

  await win.locator('#settings-trajectory-settings [role="switch"]').click()
  await until(win, '#settings-trajectory-settings [role="switch"][aria-checked="false"]')
  await settle(win, 500)
  const offAgain = await settingsState()
  if (offAgain.enabled || offAgain.hasDays) throw new Error('trajectory: turning the switch off did not close the section')
  const settingsOffAgainRow = { ...(await measure(win, '#settings-trajectory-settings'))[0], data: { part: 'settings-off-again', ...offAgain } }
  settingsOffAgainRow.frame = await shot(t, '07-settings-off-again', '#settings-trajectory-settings')

  await win.locator('.sidebar').getByText('engineering', { exact: false }).first().click()
  await until(win, '.topbar__actions')
  await settle(win, 500)
  const conversationButtons = await win.locator('.topbar__actions button', { hasText: 'Trajectory' }).count()
  if (conversationButtons !== 0) throw new Error(`trajectory: the conversation still shows the Trajectory button while off (${conversationButtons})`)
  const offConvRow = { ...(await measure(win, '.topbar__actions'))[0], data: { part: 'off-conversation', trajectoryButtons: conversationButtons } }
  offConvRow.frame = await shot(t, '08-off-conversation')

  await win.locator('.nav-item[data-hub="operations"]').click()
  await until(win, '.hub__tabs')
  await settle(win, 500)
  const hubTabsOff = await win.evaluate(() => ({
    trajectory: document.querySelectorAll('.hub__tab[data-tab="trajectory"]').length,
    tabs: [...document.querySelectorAll('.hub__tab')].map((tab) => tab.textContent ?? '')
  }))
  if (hubTabsOff.trajectory !== 0) throw new Error('trajectory: the hub still shows the Trajectory tab while off')
  const offHubRow = { ...(await measure(win, '.hub__tabs'))[0], data: { part: 'off-hub', ...hubTabsOff } }
  offHubRow.frame = await shot(t, '09-off-hub')
  const kept = fromDb()
  if (kept.notes !== 1 || kept.checked !== 1) throw new Error(`trajectory: turning it off lost the kept notes or marks (notes ${kept.notes}, checked ${kept.checked})`)

  writeFrames(
    t.out,
    [...channelRows, hubRow, notesRow, settingsOffRow, settingsOnRow, settingsDataRow, settingsOffAgainRow, offConvRow, offHubRow],
    { data: { inChannel, inHub, notes, offSettings, onSettings, withData, offAgain, hubTabsOff, kept } }
  )
  await close(t)
}
