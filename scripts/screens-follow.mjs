// Screenshots of following a conversation without an @, in a Tucano with two people: the line over the
// field saying who may reply in a thread, the person's name taking the agent out, Esc keeping it among
// people, an answer to an agent's question, and a reply that followed on its own.
// Run after `npm run build`: node scripts/screens-follow.mjs [out-dir]
import { _electron as electron } from 'playwright'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const out = process.argv[2] ?? 'screens/follow'
mkdirSync(out, { recursive: true })
const data = mkdtempSync(join(tmpdir(), 'tucano-'))
const env = { ...process.env, TUCANO_DATA: data, TUCANO_SEED: '1', TUCANO_FAKE_ENGINES: '1', TUCANO_LOCALE: process.env.TUCANO_LOCALE ?? 'pt-BR' }
const launch = async () => {
  const app = await electron.launch({ args: ['.'], env })
  const win = await app.firstWindow()
  await win.setViewportSize({ width: 1280, height: 820 })
  await win.waitForSelector('.sidebar')
  return { app, win }
}
const sql = (q) => execFileSync('sqlite3', [join(data, 'tucano.db'), q]).toString().trim()
const esc = (s) => s.replace(/'/g, "''")

// The first start makes the seed's team; then a second person, and two threads with Nina in #conteudo.
const first = await launch()
await first.app.close()
const owner = sql(`SELECT id FROM people WHERE role = 'owner'`)
const conv = sql(`SELECT id FROM conversations WHERE name = 'conteudo'`)
const nina = sql(`SELECT id FROM agents WHERE handle = 'nina'`)
const now = Date.now()
const min = 60_000
const msg = (id, kind, author, text, at, thread, run) =>
  `INSERT INTO messages (id, conversation_id, author_kind, author_id, text, at, run, thread_id) VALUES ('${id}', '${conv}', '${kind}', '${author}', '${esc(text)}', ${at}, ${run ? `'${esc(JSON.stringify(run))}'` : 'NULL'}, ${thread ? `'${thread}'` : 'NULL'});`
sql(
  [
    `INSERT OR REPLACE INTO settings (key, value) VALUES ('workspaceName', '"Ana"');`,
    `UPDATE people SET name = 'Ana' WHERE role = 'owner';`,
    `INSERT INTO people (id, name, role, about, created_at, named) VALUES ('p-bruno', 'Bruno Lima', 'member', '', ${now - 60 * min}, 1);`,
    msg('t1', 'person', owner, '@nina escreve o post de lançamento do curso de fotografia', now - 30 * min),
    msg('t1a', 'agent', nina, 'Pronto: um post curto, com três opções de título. Gostei mais da segunda.', now - 28 * min, 't1', { status: 'done', steps: [], endedAt: now - 28 * min, replyTo: 't1' }),
    msg('t1b', 'person', owner, 'deixa o título mais curto', now - 6 * min, 't1'),
    msg('t1c', 'agent', nina, 'Fiz assim: "Fotografe com o celular em 7 dias". Cabe numa linha no Instagram.', now - 5 * min, 't1', { status: 'done', steps: [], endedAt: now - 5 * min, replyTo: 't1b', followed: true }),
    msg('t2', 'person', owner, '@nina agenda o post pra amanhã', now - 3 * min),
    msg('t2a', 'agent', nina, 'Posto às 8h ou ao meio-dia?', now - 2 * min, 't2', { status: 'waiting_input', steps: [], question: 'Posto às 8h ou ao meio-dia?', replyTo: 't2' })
  ].join('\n')
)

const { app, win } = await launch()
const errors = []
win.on('pageerror', (e) => errors.push(String(e)))
win.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
const shot = async (name, wait = 500) => {
  for (const close of await win.locator('.toast__close').all()) await close.click().catch(() => {})
  await win.waitForTimeout(wait)
  await win.screenshot({ path: `${out}/${name}.png` })
}

await win.locator('.sidebar :text-is("conteudo")').first().click()
await win.waitForSelector('.thread-link')
const field = () => win.locator('.composer textarea').last()
const openThread = async (rootText) => {
  await win.locator('article, .msg').filter({ hasText: rootText }).locator('.thread-link').first().click()
  await win.waitForTimeout(600)
}

await openThread('lançamento do curso')
await field().click()
await field().fill('e coloca um emoji no fim')
await shot('01-thread-follow')
await field().fill('Bruno, você aprova esse título?')
await shot('02-person')
await field().fill('vou ver com o Bruno antes')
await field().press('Escape')
await shot('03-quiet')
await field().fill('')

await openThread('agenda o post')
await field().click()
await field().fill('às 8h')
await shot('04-question')

await app.close()
if (errors.length) console.log(errors.join('\n'))
console.log(`screens in ${out}`)
