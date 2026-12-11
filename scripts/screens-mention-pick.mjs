// Item 531: the @ menu picks agents outside the conversation, and Tab rotates the handle in the field.
// A throwaway seeded workspace gives us a DM with Lia alone and a channel with Lia and Maria Silva,
// so Maria and Marina Costa are outside the DM and Marina is outside the channel. Fake engines, no
// account, no network. Run after `npm run build`: node scripts/screens.mjs mention-pick
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { close, measure, openApp, setRun, settle, shot, until, writeFrames } from './screens/lib.mjs'

export const title = 'Mention picking and Tab rotation'
export const size = '1440x900'

// What the screen actually says, read in the page rather than inferred from a class.
const facts = (win) =>
  win.evaluate(() => {
    const text = document.querySelector('.composer textarea')
    const rows = [...document.querySelectorAll('.mention-menu__item')]
    return {
      text: text?.value ?? null,
      menu: document.querySelectorAll('.mention-menu').length,
      rows: rows.map((r) => ({ name: r.querySelector('strong')?.textContent?.trim() ?? '', handle: r.querySelector('.muted')?.textContent?.trim() ?? '', active: r.classList.contains('is-active'), openDm: !!r.querySelector('button.link') })),
      active: rows.find((r) => r.classList.contains('is-active'))?.querySelector('strong')?.textContent?.trim() ?? null,
      hint: document.querySelector('.mention-menu__hint')?.textContent?.trim() ?? null,
      messages: document.querySelectorAll('.msg').length,
      title: document.querySelector('.topbar__name h1')?.textContent?.trim() ?? null
    }
  })

// One frame and one measured row per state. A missing menu is a measured fact too.
const record = async (t, name, selector, note, extra = {}) => {
  const found = await measure(t, selector, ['background-color'], { optional: true })
  const before = await facts(t.win)
  const row = found[0] ?? { selector, index: 0, props: {}, box: null }
  row.frame = await shot(t, name)
  row.note = note
  row.data = { ...before, ...extra }
  return row
}

const fill = async (t, typed) => {
  await t.win.fill('.composer textarea', typed)
  await until(t.win, '.mention-menu')
  await settle(t.win, 250)
}

const press = async (t, key) => {
  await t.win.locator('.composer textarea').press(key)
  await settle(t.win, 250)
}

const waitTitle = async (t, title) => {
  await t.win.waitForFunction((wanted) => document.querySelector('.topbar__name h1')?.textContent?.trim() === wanted, title, { timeout: 20_000 })
  await until(t.win, '.composer textarea')
}

// At 420 px the sidebar is a drawer behind the phone menu; at 1440 px it is on the side.
const openNav = async (t) => {
  if (Number(t.size.split('x')[0]) > 760) return false
  await t.win.locator('.mobile-nav').click()
  await until(t.win, '.app.is-nav-open')
  return true
}
const closeNav = async (t, wasOpen) => {
  // Navigating may already have closed the drawer; clicking a hidden shade would hang.
  if (wasOpen && (await t.win.locator('.app.is-nav-open').count())) await t.win.locator('.nav-shade').click({ timeout: 3000 })
}

const openDm = async (t) => {
  const drawer = await openNav(t)
  await t.win.locator('.agent-row').filter({ hasText: 'Lia' }).locator('.nav-item').first().click()
  await closeNav(t, drawer)
  await waitTitle(t, 'Lia')
}

const openChannel = async (t) => {
  const drawer = await openNav(t)
  await t.win.locator('.nav-item').filter({ hasText: 'engineering' }).first().click()
  await closeNav(t, drawer)
  await waitTitle(t, 'engineering')
}

export default async function story(t) {
  const rows = []
  const seed = await openApp({ size: '1440x900', locale: 'en-US', seed: 1, out: t.out })
  await until(seed.win, '.sidebar')
  await close(seed)

  // The first start made the demo team. Rename two agents to names that match across word spaces,
  // and give Lia a DM whose other agents are not members. The app is closed while the DB is edited.
  const db = join(seed.data, 'tucano.db')
  const sql = `
    UPDATE agents SET name = 'Maria Silva', handle = 'maria' WHERE handle = 'theo';
    UPDATE agents SET name = 'Marina Costa', handle = 'marina' WHERE handle = 'nina';
    INSERT INTO conversations (id, kind, name, created_at, owner) VALUES ('frame-dm-lia', 'dm', 'lia', strftime('%s','now'), 'me');
    INSERT INTO members (conversation_id, agent_id) VALUES ('frame-dm-lia', (SELECT id FROM agents WHERE handle = 'lia'));
  `
  execFileSync('sqlite3', [db, sql], { stdio: 'pipe' })
  const seeded = execFileSync('sqlite3', [db, 'select name || "|" || handle from agents order by handle', '-noheader'], { encoding: 'utf8' }).trim()
  if (!seeded.includes('Maria Silva|maria') || !seeded.includes('Marina Costa|marina')) throw new Error(`bad seed: ${seeded}`)

  for (const size of ['1440x900', '420x900']) {
    // The runner pins size from the story file; set it here so both viewports really open.
    setRun({ size })
    const t2 = await openApp({ data: seed.data, size, locale: 'en-US', seed: 1, out: join(t.out, size) })
    try {
      await until(t2.win, '.sidebar')

      // DM: the outside agents are pickable rows with an Open DM action, and the hint explains it.
      await openDm(t2)
      await fill(t2, '@mar')
      const menu = await record(t2, '01-dm-menu', '.mention-menu__item', 'DM menu: both outside agents are pickable rows with Open DM actions')
      if (menu.data.rows.length !== 2 || !menu.data.rows.every((r) => r.openDm)) throw new Error('outside agents are not pickable in the DM')
      if (menu.data.hint !== 'Only Lia replies here; mentioning an outside agent opens a room with them.') throw new Error(`DM hint: ${menu.data.hint}`)
      rows.push(menu)

      await press(t2, 'Tab')
      const first = await record(t2, '02-dm-first-tab', '.mention-menu__item.is-active', 'First Tab inserts Maria and keeps the menu open')
      if (first.data.text !== '@maria ' || first.data.active !== 'Maria Silva') throw new Error(`first Tab: ${JSON.stringify(first.data)}`)
      rows.push(first)

      await press(t2, 'Tab')
      const second = await record(t2, '03-dm-second-tab', '.mention-menu__item.is-active', 'Second Tab rotates to Marina; the highlight follows')
      if (second.data.text !== '@marina ' || second.data.active !== 'Marina Costa') throw new Error(`second Tab: ${JSON.stringify(second.data)}`)
      rows.push(second)

      await press(t2, 'x')
      const committed = await record(t2, '04-dm-committed', '.composer textarea', 'Another key commits the handle, types on, and closes the menu without sending')
      if (committed.data.text !== '@marina x' || committed.data.menu !== 0) throw new Error(`commit: ${JSON.stringify(committed.data)}`)
      rows.push(committed)

      await fill(t2, '@mar')
      await press(t2, 'Tab')
      await press(t2, 'Tab')
      const beforeEnter = await facts(t2.win)
      await press(t2, 'Enter')
      const entered = await record(t2, '05-dm-enter', '.composer textarea', 'Enter commits without sending', { messagesBefore: beforeEnter.messages, messagesAfter: (await facts(t2.win)).messages })
      if (entered.data.text !== '@marina ' || entered.data.menu !== 0) throw new Error(`Enter: ${JSON.stringify(entered.data)}`)
      if (entered.data.messagesAfter !== entered.data.messagesBefore) throw new Error('Enter sent a message during rotation')
      rows.push(entered)

      // Channel: Marina is outside, Maria is a member; the hint says a mention invites.
      await openChannel(t2)
      await fill(t2, '@mar')
      const channelMenu = await record(t2, '06-channel-menu', '.mention-menu__item', 'Channel menu: member and outside agent in one pickable list')
      if (channelMenu.data.rows.map((r) => r.name).join(',') !== 'Maria Silva,Marina Costa') throw new Error(`channel rows: ${JSON.stringify(channelMenu.data.rows)}`)
      if (!channelMenu.data.rows[1].openDm) throw new Error('channel outsider lost its Open DM action')
      if (channelMenu.data.hint !== 'Mentioning an outside agent invites them here') throw new Error(`channel hint: ${channelMenu.data.hint}`)
      rows.push(channelMenu)

      await press(t2, 'Tab')
      const channelFirst = await record(t2, '07-channel-first-tab', '.mention-menu__item.is-active', 'First Tab in a channel inserts the member handle')
      if (channelFirst.data.text !== '@maria ' || channelFirst.data.active !== 'Maria Silva') throw new Error(`channel first Tab: ${JSON.stringify(channelFirst.data)}`)
      rows.push(channelFirst)

      await press(t2, 'Tab')
      const channelSecond = await record(t2, '08-channel-second-tab', '.mention-menu__item.is-active', 'Second Tab in a channel rotates to the outside agent')
      if (channelSecond.data.text !== '@marina ' || channelSecond.data.active !== 'Marina Costa') throw new Error(`channel second Tab: ${JSON.stringify(channelSecond.data)}`)
      rows.push(channelSecond)

      await press(t2, 'x')
      const channelCommitted = await record(t2, '09-channel-committed', '.composer textarea', 'Channel commit closes the rotation with the handle in the field')
      if (channelCommitted.data.text !== '@marina x' || channelCommitted.data.menu !== 0) throw new Error(`channel commit: ${JSON.stringify(channelCommitted.data)}`)
      rows.push(channelCommitted)

      writeFrames(join(t.out, size), rows.slice(-9), { size, story: 'mention-pick', data: { seed: 1, agents: seeded, database: 'throwaway TUCANO_DATA' } })
    } finally {
      await close(t2)
    }
  }
}
