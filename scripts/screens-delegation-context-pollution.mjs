import assert from 'node:assert/strict'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { close, idle, measure, openApp, parseSize, shot, until, writeFrames } from './screens/lib.mjs'

export const title = 'Closing delegation requests in a flat conversation'
export const size = '1440x900'

const label = { done: 'Mark done', cancel: 'Cancel request' }
const dbName = 'tucano.db'

function withDb(data, work) {
  const db = new DatabaseSync(join(data, dbName))
  try { return work(db) } finally { db.close() }
}

async function waitFor(read) {
  const end = Date.now() + 30_000
  for (;;) {
    const value = read()
    if (value) return value
    assert.ok(Date.now() < end, 'the isolated database reached the expected state')
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

export default async function story(t) {
  const options = { size: t.size, seed: 1, locale: 'en-US', fake: true }
  const alignment = t.args?.includes('--alignment')
  const before = t.tag === 'before' && !alignment
  let app = await openApp(options)
  const data = app.data
  const rows = []
  const query = (sql, ...args) => withDb(data, (db) => db.prepare(sql).all(...args))
  const delegations = (task) => query('SELECT id, state, result, origin_conversation_id, origin_thread_id FROM delegations WHERE text LIKE ?', `%${task}%`)
  const worker = (id) => query("SELECT id, json_extract(run, '$.status') AS status FROM messages WHERE json_extract(run, '$.handed') = ? ORDER BY at DESC LIMIT 1", id)[0]
  const button = (text) => app.win.getByRole('button', { name: text, exact: true })
  const nav = async (item) => {
    const toggle = app.win.locator('.mobile-nav')
    if (await toggle.isVisible()) await toggle.click()
    if (item === 'Board') await app.win.getByRole('button', { name: 'Board', exact: true }).click()
    else await app.win.locator('.agent-row').filter({ hasText: 'Lia' }).locator('button.nav-item').first().click()
  }
  const send = async (text) => {
    const composer = await until(app.win, '.composer textarea')
    await idle(app)
    await composer.fill(text)
    const sendButton = app.win.locator('.composer__send')
    try {
      await sendButton.click({ timeout: 2_000 })
    } catch (error) {
      // Restoring the conversation can replace the composer after the draft was entered.
      if (query("SELECT id FROM messages WHERE author_kind = 'person' AND text = ?", text).length) return
      if (await composer.inputValue()) throw error
      await composer.fill(text)
      await sendButton.click()
    }
  }
  const frame = async (name, selector, data) => {
    const matches = await measure(app, selector, ['border-radius', 'font-size', 'gap', 'flex-wrap'], { optional: true })
    rows.push({ frame: await shot(app, name), selector, props: matches[0]?.props, box: matches[0]?.box, data: { ...data, matches } })
  }

  try {
    await until(app.win, '.sidebar')
    await close(app)
    withDb(data, (db) => {
      assert.equal(db.prepare("UPDATE agents SET reports_to = (SELECT id FROM agents WHERE handle = 'lia') WHERE handle = 'theo'").run().changes, 1)
      db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('telemetryInvited', 'true')").run()
      const lia = db.prepare("SELECT id FROM agents WHERE handle = 'lia'").get().id
      const owner = db.prepare("SELECT id FROM people WHERE role = 'owner'").get().id
      db.prepare("INSERT INTO conversations (id, kind, name, created_at, owner) VALUES ('proof-dm', 'dm', ?, ?, ?)").run(lia, Date.now(), owner)
      db.prepare("INSERT INTO members (conversation_id, agent_id, mode) VALUES ('proof-dm', ?, 'answer')").run(lia)
    })
    app = await openApp({ ...options, data })
    await until(app.win, '.sidebar')
    const window = await app.win.evaluate(() => ({ url: location.href, width: innerWidth, height: innerHeight }))
    assert.deepEqual({ width: window.width, height: window.height }, parseSize(t.size ?? size))
    assert.match(window.url, /^(file|http):/)
    await nav('Lia')
    await send('hand to theo: Draw an RPG torch')
    const item = await waitFor(() => delegations('RPG torch').find((d) => d.state === 'done' && worker(d.id)?.status === 'done'))
    assert.equal(query('SELECT kind, threads FROM conversations WHERE id = ?', item.origin_conversation_id)[0].kind, 'dm')
    assert.notEqual(query('SELECT threads FROM conversations WHERE id = ?', item.origin_conversation_id)[0].threads, 1)
    await frame('01-item-delivered', '.composer', { item, worker: worker(item.id), window })

    // Reproduce an old record that stayed open after its worker reply had already reached the DM.
    await close(app)
    withDb(data, (db) => {
      db.prepare("UPDATE delegations SET state = 'open', ended_at = NULL, result = NULL, told = 0 WHERE id = ?").run(item.id)
    })
    app = await openApp({ ...options, data })
    await until(app.win, '.sidebar')
    await nav('Lia')
    await send('hand to theo: Draw the unrelated map, demore 20 s')
    const map = await waitFor(() => delegations('unrelated map').find((d) => d.state === 'open' && worker(d.id)?.status === 'working'))
    assert.equal(map.origin_conversation_id, item.origin_conversation_id)
    assert.notEqual(map.origin_thread_id, item.origin_thread_id)
    assert.equal(delegations('RPG torch').length, 1)
    const closeOnLine = app.win.locator('.delegation-actions').filter({ hasText: label.cancel })
    if (before) assert.equal(await button(label.done).count(), 0)
    else await closeOnLine.last().waitFor({ state: 'visible' })
    let centers
    if (alignment) {
      const actions = app.win.locator('.thread-reply__del + .delegation-actions').last()
      centers = await actions.evaluate((group) => {
        const box = (el) => {
          const { left, right, top, bottom } = el.getBoundingClientRect()
          return { left, right, top, bottom, centerY: (top + bottom) / 2 }
        }
        const pill = box(group.previousElementSibling)
        const buttons = [...group.querySelectorAll('button')].map((el) => ({ label: el.textContent, ...box(el) }))
        return { pill, buttons, wrapped: buttons[0].top >= pill.bottom || buttons[1].top >= buttons[0].bottom }
      })
      assert.deepEqual(centers.buttons.map((b) => b.label), [label.done, label.cancel])
      if (t.tag === 'after') {
        assert.equal(centers.wrapped, window.width === 320)
        const elements = [centers.pill, ...centers.buttons]
        for (const [i, first] of elements.entries()) {
          assert.ok(first.left >= 0 && first.right <= window.width)
          for (const second of elements.slice(i + 1)) {
            if (Math.min(first.bottom, second.bottom) > Math.max(first.top, second.top)) {
              assert.ok(Math.abs(first.centerY - second.centerY) < 0.5, 'items sharing a line have the same vertical center')
            }
          }
        }
      }
    }
    await frame('02-conversation-map-open', before ? '.composer' : '.delegation-actions', { item: delegations('RPG torch'), map, worker: worker(map.id), centers })
    if (alignment && (t.tag === 'before' || window.width === 320)) return

    await nav('Board')
    await until(app.win, '.bd-head')
    const card = app.win.locator('.bd-card').filter({ hasText: 'unrelated map' }).first()
    await card.evaluate((element) => element.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'instant' }))
    if (before) assert.equal(await card.getByRole('button', { name: label.done, exact: true }).count(), 0)
    else await card.getByRole('button', { name: label.done, exact: true }).waitFor({ state: 'visible' })
    await frame('03-board-map-open', '.bd-card', { card: await card.innerText(), worker: worker(map.id) })
    if (before) return

    await card.getByRole('button', { name: label.done, exact: true }).click()
    await app.win.locator('.toast').filter({ hasText: 'This request is still active. Use Cancel request to stop the work.' }).waitFor()
    assert.equal(delegations('unrelated map')[0].state, 'open')
    await frame('04-active-mark-done-refused', '.toast', { state: 'open', worker: worker(map.id) })
    await card.getByRole('button', { name: label.cancel, exact: true }).click()
    const stopped = await waitFor(() => delegations('unrelated map')[0].state === 'cancelled' && worker(map.id)?.status === 'stopped' && worker(map.id))
    await card.getByRole('button', { name: label.cancel, exact: true }).waitFor({ state: 'hidden' })
    assert.equal(delegations('RPG torch').length, 1)
    await card.evaluate((element) => element.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'instant' }))
    const result = await card.innerText()
    assert.match(result, /Stopped before finishing/)
    await frame('05-cancel-stopped-worker', '.bd-card', { card: result, map: delegations('unrelated map')[0], worker: stopped })
  } catch (error) {
    await frame('failure', '.composer', { recent: query("SELECT author_kind, text, json_extract(run, '$.status') AS status FROM messages ORDER BY at DESC LIMIT 10"), errors: app.errors })
    throw error
  } finally {
    writeFrames(app.out, rows, { story: 'delegation-context-pollution', size: t.size ?? size, tag: t.tag })
    await close(app)
  }
}
