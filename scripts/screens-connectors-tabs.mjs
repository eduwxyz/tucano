// The frames of the Connectors page in three tabs, shot in the built app: the Marketplace a fresh Tucano
// starts on, a server added from it, "Por serviço" with who uses each connector, "Por agente" with its
// access window, and the Marketplace at phone width. Temp data folder, fake engines, the sample team.
//
//   npm run build && node scripts/screens-connectors-tabs.mjs frames/connectors-tabs
import { _electron as electron } from 'playwright'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const out = process.argv[2] ?? 'frames/connectors-tabs'
mkdirSync(out, { recursive: true })
const data = mkdtempSync(join(tmpdir(), 'tucano-'))
rmSync(join(tmpdir(), 'tucano-demo-tasks.json'), { force: true })
const app = await electron.launch({
  args: ['.'],
  env: { ...process.env, TUCANO_DATA: data, TUCANO_SEED: '1', TUCANO_FAKE_ENGINES: '1', TUCANO_LOCALE: 'pt-BR' }
})
const win = await app.firstWindow()
await win.setViewportSize({ width: 1280, height: 820 })
await win.waitForSelector('.sidebar')
const errors = []
win.on('pageerror', (e) => errors.push(String(e)))
win.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
const shot = async (name) => {
  await win.waitForTimeout(300)
  await win.screenshot({ path: `${out}/${name}.png` })
}

// The question about sharing usage, asked a while after the app opens: answered "later" whenever it shows.
await win.addLocatorHandler(win.locator('.usage-invite'), async () => win.click('.usage-invite button:has-text("Agora não")'))
await win.click('.sidebar__tool:has-text("Conectores")')
await win.waitForSelector('.market')
await shot('01-marketplace')

await win.fill('.market__search input', 'planilha')
await shot('02-marketplace-busca')
await win.fill('.market__search input', '')
await win.click('.market__cats button:has-text("Finanças")')
await shot('03-marketplace-categoria')
await win.click('.market__cats button:has-text("Todos")')

// A server added by hand, from the Marketplace: it opens, with each agent's access to set.
await win.click('button:has-text("Adicionar personalizado")')
await win.click('button[role=radio]:has-text("Local")')
await win.click('text=Preencher com o servidor de demonstração')
await win.click('.connector__actions button.btn--primary:has-text("Conectar")')
await win.waitForSelector('[role=dialog]')
await win.waitForTimeout(1500)
await shot('04-conector-aberto')
const radios = await win.$$('[role=dialog] .conn-access [role=radiogroup]')
for (const [i, g] of radios.entries()) if (i < 2) await (await g.$$('[role=radio]'))[i === 0 ? 2 : 1].click()
await shot('05-conector-acessos')
await win.keyboard.press('Escape')
await win.waitForTimeout(300)

await win.click('.conn-tabs [role=tab]:has-text("Por serviço")')
await shot('06-por-servico')
await win.click('.conn-tabs [role=tab]:has-text("Por agente")')
await shot('07-por-agente')
await win.click('.conn-grid .conn-tile >> nth=0')
await shot('08-acessos-do-agente')
await win.keyboard.press('Escape')

await win.setViewportSize({ width: 1920, height: 1080 })
await win.click('.conn-tabs [role=tab]:has-text("Por serviço")')
await shot('09-por-servico-tela-cheia')
await win.click('.conn-tabs [role=tab]:has-text("Marketplace")')
await shot('10-marketplace-tela-cheia')

await win.setViewportSize({ width: 430, height: 900 })
await shot('11-marketplace-estreito')
await win.click('.conn-tabs [role=tab]:has-text("Por serviço")')
await shot('12-por-servico-estreito')

console.log(errors.length ? `errors:\n${errors.join('\n')}` : 'no page errors')
await app.close()
rmSync(data, { recursive: true, force: true })
