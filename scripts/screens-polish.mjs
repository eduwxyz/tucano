// The frames of the polished windows, shot in the built app on a data folder that already has connectors
// and agents with access (made by the caller): the connector's window in its three tabs, a level's menu,
// an agent's access, the agent page's connectors, and Google's own-app guide one step at a time.
//
//   npm run build && node scripts/screens-polish.mjs <data folder> frames/polish
import { _electron as electron } from 'playwright'
import { mkdirSync } from 'node:fs'

const [data, out = 'frames/polish'] = process.argv.slice(2)
mkdirSync(out, { recursive: true })
const app = await electron.launch({ args: ['.'], env: { ...process.env, TUCANO_DATA: data, TUCANO_FAKE_ENGINES: '1', TUCANO_LOCALE: 'pt-BR' } })
const win = await app.firstWindow()
await win.setViewportSize({ width: 1280, height: 860 })
await win.waitForSelector('.sidebar')
await win.addLocatorHandler(win.locator('.usage-invite'), async () => win.click('.usage-invite button:has-text("Agora não")'))
const errors = []
win.on('pageerror', (e) => errors.push(String(e)))
const shot = async (name) => (await win.waitForTimeout(350), await win.screenshot({ path: `${out}/${name}.png` }))

await win.click('.sidebar__tool:has-text("Conectores")')
await win.waitForSelector('.conn-grid')
await win.waitForTimeout(1500)
await win.click('.conn-tile:has-text("GitHub")')
await shot('01-conector-agentes')
await win.click('[role=dialog] .pill-pick__btn >> nth=2')
await shot('02-conector-menu')
await win.keyboard.press('Escape')
await win.click('[role=dialog] [role=tab]:has-text("Ferramentas")')
await shot('03-conector-ferramentas')
await win.click('[role=dialog] [role=tab]:has-text("Configurações")')
await shot('04-conector-configuracoes')
await win.click('[role=dialog] .modal__actions .icon-btn')
await win.click('.conn-tabs [role=tab]:has-text("Por agente")')
await win.click('.conn-tile:has-text("Theo")')
await shot('05-agente-acessos')
await win.click('[role=dialog] .pill-pick__btn >> nth=4')
await shot('06-agente-menu')
await win.keyboard.press('Escape')
await win.click('[role=dialog] .modal__actions .icon-btn')

await win.click('.conn-tabs [role=tab]:has-text("Marketplace")')
await win.click('.market-tile:has-text("Google Calendar") button')
await win.waitForSelector('.google-setup')
await shot('07-google-passo-1')
await win.click('.google-setup button:has-text("Já fiz")')
await win.click('.google-setup button:has-text("Já fiz")')
await shot('08-google-passo-3')
await win.click('.steps-list li >> nth=5')
await shot('09-google-ultimo')
await win.click('.google-setup button:has-text("Cancelar")')

console.log(errors.length ? errors.join('\n') : 'no page errors')
await app.close()
