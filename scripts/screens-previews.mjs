// The two pictures on the introduction's last step (Intro.tsx, PickView): the app in Simple and in
// Complete, in Portuguese and English, light and dark. Run it again when the sidebar or the faces change:
// it writes the frames and replaces src/renderer/src/assets/preview.
//
//   npm run build && node scripts/screens.mjs previews
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { close, openApp, ROOT, settle, shot, until } from './screens/lib.mjs'

export const title = "The introduction's previews"
export const size = '860x566'

const WORDS = {
  pt: {
    locale: 'pt-BR',
    ask: '@nina escreve um post curto sobre o lançamento de sexta',
    reply: 'Pronto! Fiz duas versões do post, uma mais direta e uma mais leve. Quer que eu agende a que você preferir pra sexta às 10h?'
  },
  en: {
    locale: 'en-US',
    ask: "@nina write a short post about Friday's launch",
    reply: 'Done! I wrote two versions of the post, one more direct and one lighter. Want me to schedule the one you like for Friday at 10am?'
  }
}

// At this width the header cuts the channel's name down to its first letter.
const TIDY = '.topbar__title > .topbar__name { max-width: none; }'

// This morning, whatever time it is run.
const at = (minute) => new Date().setHours(9, minute, 0, 0)

function fill(data, words) {
  const db = new DatabaseSync(join(data, 'tucano.db'))
  const nina = db.prepare("SELECT id FROM agents WHERE handle = 'nina'").get().id
  const me = db.prepare("SELECT id FROM people WHERE role = 'owner'").get().id
  const channel = db.prepare("SELECT c.id FROM conversations c JOIN members m ON m.conversation_id = c.id WHERE m.agent_id = ? AND c.kind = 'channel'").get(nina).id
  const say = db.prepare('INSERT INTO messages (id, conversation_id, author_kind, author_id, text, at, run) VALUES (?, ?, ?, ?, ?, ?, ?)')
  say.run('preview-1', channel, 'user', me, words.ask, at(11), null)
  say.run('preview-2', channel, 'agent', nina, words.reply, at(12), JSON.stringify({ status: 'done', steps: [], startedAt: at(11), endedAt: at(12) }))
  const set = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)')
  set.run('workspaceName', JSON.stringify('Ana'))
  set.run('holidayDecor', 'false') // good for any month
  set.run('telemetryAsked', 'true') // its question would cover the picture
  db.prepare('UPDATE people SET name = ? WHERE id = ?').run('Ana', me)
  db.close()
}

function view(data, mode) {
  const db = new DatabaseSync(join(data, 'tucano.db'))
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('viewMode', ?)").run(JSON.stringify(mode))
  db.close()
}

export default async function story() {
  for (const [language, words] of Object.entries(WORDS)) {
    const data = mkdtempSync(join(tmpdir(), 'tucano-previews-'))
    const open = () => openApp({ data, locale: words.locale })
    const first = await open()
    await until(first, '.sidebar')
    await first.win.evaluate(() => localStorage.setItem('tucano.store-seen', '1')) // no "new" tag on the store
    await close(first)
    fill(data, words)
    for (const mode of ['completo', 'leve']) {
      view(data, mode)
      const t = await open()
      await until(t, mode === 'leve' ? '.lv-nav' : '.sidebar')
      await t.win.clock.setFixedTime(at(20)) // "good morning", from the first render on
      await t.win.reload()
      await until(t, mode === 'leve' ? '.lv-nav' : '.sidebar')
      await t.win.addStyleTag({ content: TIDY })
      await settle(t, 1500)
      if (mode === 'completo') await t.win.locator('.sidebar .nav-item', { hasText: /conte(udo|nt)/i }).first().click()
      else await t.win.locator('.lv-nav').first().click()
      for (const theme of ['light', 'dark']) {
        await t.win.evaluate((v) => (document.documentElement.dataset.theme = v), theme)
        await settle(t, 1500)
        const name = `${mode}-${language}-${theme}`
        const png = readFileSync(await shot(t, name)).toString('base64')
        const webp = await t.win.evaluate(async (src) => {
          const image = new Image()
          image.src = src
          await image.decode()
          const canvas = document.createElement('canvas')
          canvas.width = image.width
          canvas.height = image.height
          canvas.getContext('2d').drawImage(image, 0, 0)
          return canvas.toDataURL('image/webp', 0.9).split(',')[1]
        }, `data:image/png;base64,${png}`)
        writeFileSync(join(ROOT, `src/renderer/src/assets/preview/${name}.webp`), Buffer.from(webp, 'base64'))
      }
      await close(t)
    }
  }
}
