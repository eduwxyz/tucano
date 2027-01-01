// A message sent again with other words (src/shared/message-versions.ts): the pencil on mine, the field with what
// was already done said under it, the new answer, and the arrows to the version before, in both modes.
//
//   node scripts/screens.mjs message-versions
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { close, idle, openApp, settle, shot, until } from './screens/lib.mjs'

export const title = 'A message edited, and its versions'
export const size = '1280x860'

export default async function story() {
  const t = await openApp({ locale: 'pt-BR' })
  const { win } = t
  await until(win, '.sidebar')
  await settle(win, 2000)
  await win.locator('.sidebar .nav-item', { hasText: 'Lia' }).first().click()
  const write = async (text) => {
    await win.locator('.composer textarea, .composer [contenteditable=true]').first().click()
    await win.keyboard.type(text)
    await win.keyboard.press('Enter')
    await settle(win, 900)
    await idle(win)
  }
  await write('agende `Resumo da manhã` às 09:00: me manda o resumo do dia')
  await win.locator('.modal .btn', { hasText: /agora não/i }).click({ timeout: 4000 }).catch(() => {})
  await win.locator('.msg--me').last().hover()
  await shot(t, '01-pencil')
  await win.locator('.msg--me').last().getByRole('button', { name: 'Editar mensagem' }).click()
  await settle(win, 400)
  await shot(t, '02-editing')
  await win.locator('.msg-edit textarea').fill('não precisa agendar nada, me diz só o que tem pra hoje')
  await win.locator('.msg-edit .btn--primary').click()
  await settle(win, 900)
  await idle(win)
  await win.mouse.move(5, 5)
  await shot(t, '03-answered-again')
  await win.locator('.msg__versions').getByRole('button', { name: 'Versão anterior' }).click()
  await settle(win, 500)
  await win.mouse.move(5, 5)
  await shot(t, '04-version-before')
  await win.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
  await settle(win, 300)
  await shot(t, '05-dark')
  await win.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'))
  await write('e amanhã?')
  await win.mouse.move(5, 5)
  await shot(t, '06-goes-on-from-it')
  await close(t)

  const db = new DatabaseSync(join(t.data, 'tucano.db'))
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('viewMode', ?)").run(JSON.stringify('leve'))
  db.close()
  const simple = await openApp({ locale: 'pt-BR', data: t.data })
  await until(simple.win, '.lv, .leve, .app')
  await settle(simple.win, 2000)
  await simple.win.locator('button, a', { hasText: 'Lia' }).first().click()
  await settle(simple.win, 1000)
  const conversation = simple.win.locator('button, a', { hasText: /conversar|abrir conversa|mandar mensagem/i }).first()
  if (await conversation.isVisible().catch(() => false)) await conversation.click()
  await settle(simple.win, 1000)
  await shot(simple, '07-simple')
  await simple.win.locator('.lvm--me').last().hover({ timeout: 4000 }).catch(() => {})
  await shot(simple, '08-simple-pencil')
  await simple.win.locator('.lvm--me').last().getByRole('button', { name: 'Editar mensagem' }).click({ timeout: 4000 }).catch(() => {})
  await settle(simple.win, 400)
  await shot(simple, '09-simple-editing')
  await close(simple)
}
