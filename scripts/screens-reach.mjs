// A message an agent wrote first (src/core/reach.ts), where people meet it: in the conversation, with "why
// now" open and once it is muted, in light and dark, in the simple mode, and its switch in Settings.
//
//   node scripts/screens.mjs reach
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { close, openApp, settle, shot, until } from './screens/lib.mjs'

export const title = 'An agent writes first'
export const size = '1280x860'

const HOUR = 3_600_000

// The test engines answer nothing useful to a look, so what it would have left is written as it leaves it.
function seed(data) {
  const db = new DatabaseSync(join(data, 'tucano.db'))
  const owner = db.prepare("SELECT id FROM people WHERE role = 'owner'").get().id
  const agent = db.prepare("SELECT id, name FROM agents WHERE handle = 'lia'").get()
  let dm = db.prepare("SELECT id FROM conversations WHERE kind = 'dm' AND name = ?").get(agent.id)?.id
  if (!dm) {
    dm = 'reach-dm'
    db.prepare("INSERT INTO conversations (id, kind, name, created_at) VALUES (?, 'dm', ?, ?)").run(dm, agent.id, Date.now() - 96 * HOUR)
    db.prepare('INSERT INTO members (conversation_id, agent_id) VALUES (?, ?)').run(dm, agent.id)
  }
  const now = Date.now()
  const said = { at: now - 72 * HOUR, text: 'Fechei com a Padaria Sol que mando a proposta do site até quinta.' }
  const put = db.prepare('INSERT INTO messages (id, conversation_id, author_kind, author_id, text, at, run) VALUES (?, ?, ?, ?, ?, ?, ?)')
  put.run('reach-0', dm, 'person', owner, said.text, said.at, null)
  put.run('reach-1', dm, 'agent', agent.id, 'Anotado. Montei uma primeira versão com o escopo e três faixas de preço.', said.at + 60_000, JSON.stringify({ status: 'done', steps: [], endedAt: said.at + 60_000 }))
  const reach = { sources: [{ kind: 'deadline', at: said.at, text: said.text, conversationId: dm, messageId: 'reach-0' }] }
  put.run('reach-2', dm, 'agent', agent.id, 'A proposta da Padaria Sol já saiu ou ainda falta? Se faltar, ajusto a versão com as três faixas de preço e deixo pronta pra você mandar.', now - 60_000, JSON.stringify({ status: 'done', steps: [], endedAt: now - 60_000, by: owner, reach }))
  db.prepare('INSERT INTO reaches (person_id, key, state, conversation_id, message_id, at) VALUES (?, ?, ?, ?, ?, ?)').run(owner, 'deadline:reach-0', 'sent', dm, 'reach-2', now - 60_000)
  db.close()
  return agent.name
}

export default async function story() {
  const first = await openApp({ locale: 'pt-BR' })
  await until(first.win, '.sidebar')
  await settle(first.win, 1500)
  await close(first)
  const name = seed(first.data)

  const t = await openApp({ locale: 'pt-BR', data: first.data })
  const { win } = t
  const theme = (value) => win.evaluate((v) => document.documentElement.setAttribute('data-theme', v), value)
  await until(win, '.sidebar')
  await settle(win, 2000)
  await win.locator('.sidebar .nav-item', { hasText: name }).first().click()
  await until(win, '.reach')
  // The question about usage numbers comes up once there was an answer.
  await win.locator('.modal .btn', { hasText: /agora não/i }).click({ timeout: 6000 }).catch(() => {})
  await settle(win, 800)
  await shot(t, '01-message')
  await win.locator('.reach__link', { hasText: 'Por que agora?' }).click()
  await settle(win, 400)
  for (const v of ['light', 'dark']) {
    await theme(v)
    await settle(win, 400)
    await shot(t, `02-why-${v}`)
  }
  await theme('light')
  await win.locator('.reach__link', { hasText: 'Não me avise disso' }).click()
  await until(win, '.reach [role=status]')
  await settle(win, 400)
  await shot(t, '03-muted')
  await win.locator('.reach__link', { hasText: 'Desfazer' }).click()
  await win.keyboard.press('ControlOrMeta+,')
  await until(win, '#app-notifications, [data-section="app-notifications"], .settings-tabs').catch(() => {})
  await settle(win, 800)
  const row = win.locator('.key-row', { hasText: 'Agentes puxam conversa com você' })
  await row.scrollIntoViewIfNeeded()
  await settle(win, 400)
  await shot(t, '04-settings')
  await close(t)
  await simple(first.data, name)
}

// The same message in the simple mode, which has its own look for a conversation.
async function simple(data, name) {
  const db = new DatabaseSync(join(data, 'tucano.db'))
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('viewMode', ?)").run(JSON.stringify('leve'))
  db.close()
  const t = await openApp({ locale: 'pt-BR', data })
  const { win } = t
  await until(win, '.lv-row, .lv-page')
  await settle(win, 2000)
  await win.locator('button', { hasText: name }).first().click()
  await until(win, '.reach')
  await win.locator('.reach__link', { hasText: 'Por que agora?' }).click()
  for (const v of ['light', 'dark']) {
    await win.evaluate((x) => document.documentElement.setAttribute('data-theme', x), v)
    await settle(win, 400)
    await shot(t, `05-simple-${v}`)
  }
  await close(t)
}
