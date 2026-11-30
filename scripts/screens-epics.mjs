// Screenshots of the board's goals and epics (Quadro › Épicos): a goal measured by a number, one counted by
// accepted tasks, an epic's page with its briefing, a task that waits on another, and a delivery an agent
// handed in, a teammate reviewed and the person approves. Fresh data, fake engines.
// Run after `npm run build`: node scripts/screens-epics.mjs [out-dir]
import { _electron as electron } from 'playwright'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const out = process.argv[2] ?? 'screens/epics'
mkdirSync(out, { recursive: true })
const data = mkdtempSync(join(tmpdir(), 'tucano-'))
const env = { ...process.env, TUCANO_DATA: data, TUCANO_SEED: '1', TUCANO_FAKE_ENGINES: '1', TUCANO_LOCALE: process.env.TUCANO_LOCALE ?? 'pt-BR' }
const launch = async () => {
  const app = await electron.launch({ args: ['.'], env })
  const win = await app.firstWindow()
  await win.setViewportSize({ width: 1360, height: 900 })
  await win.waitForSelector('.sidebar')
  return { app, win }
}

// The first start makes the seed's team (Lia, Theo, Nina). Then the past is written straight into the
// database, since a chart of the last weeks can't be clicked into being: two goals, their epics, the
// readings and the tasks already accepted. What happens today is done in the window, below.
const first = await launch()
await first.app.close()

const DAY = 86_400_000
const now = Date.now()
const ago = (days, hour = 10) => Math.round(now - days * DAY + (hour - 12) * 3_600_000)
const q = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`)
const ME = "(SELECT id FROM people WHERE role = 'owner')"
const agent = (handle) => `(SELECT id FROM agents WHERE handle = '${handle}')`
const sql = []
const goal = (id, title, measure, guard, position, createdAt) =>
  sql.push(`INSERT INTO goals (id, owner, title, measure, guard, position, state, created_at) VALUES (${q(id)}, ${ME}, ${q(title)}, ${q(JSON.stringify(measure))}, ${guard ? q(JSON.stringify(guard)) : 'NULL'}, ${position}, 'active', ${createdAt})`)
const reading = (goalId, days, value, guardValue, note, by) =>
  sql.push(`INSERT INTO goal_readings (id, goal_id, at, value, note, by, guard_value) VALUES (${q(`r-${goalId}-${days}`)}, ${q(goalId)}, ${ago(days, 9)}, ${value}, ${q(note)}, ${by}, ${guardValue})`)
const epic = (e) =>
  sql.push(
    `INSERT INTO epics (id, goal_id, owner, title, why, done_when, out_of_scope, agent_id, bet, position, state, created_at, done_at) VALUES (${q(e.id)}, ${q(e.goal)}, ${ME}, ${q(e.title)}, ${q(e.why)}, ${q(e.doneWhen)}, ${q(e.out)}, ${e.agent ? agent(e.agent) : 'NULL'}, ${e.bet ?? 'NULL'}, ${e.position}, ${q(e.done ? 'done' : 'open')}, ${ago(e.created)}, ${e.done ? ago(e.done) : 'NULL'})`
  )
const note = (epicId, days, text, by) => sql.push(`INSERT INTO epic_notes (id, epic_id, at, text, by) VALUES (${q(`n-${epicId}-${days}`)}, ${q(epicId)}, ${ago(days, 15)}, ${q(text)}, ${by})`)
let position = 0
const task = (t) =>
  sql.push(
    `INSERT INTO tasks (id, owner, title, notes, agent_id, position, created_at, state, done_at, result, epic_id, blocked_by, reviewer_agent_id, person_ok, accepted_at, accepted_by) VALUES (${q(t.id)}, ${ME}, ${q(t.title)}, ${q(t.notes)}, ${t.agent ? agent(t.agent) : 'NULL'}, ${++position}, ${ago(t.created)}, ${t.accepted !== undefined ? "'done'" : 'NULL'}, ${t.accepted !== undefined ? ago(t.accepted, 16) : 'NULL'}, ${q(t.result)}, ${q(t.epic)}, ${q(t.blockedBy)}, ${t.reviewer ? agent(t.reviewer) : 'NULL'}, ${t.personOk ? 1 : 'NULL'}, ${t.accepted !== undefined ? ago(t.accepted, 16) : 'NULL'}, ${t.accepted !== undefined ? (t.by ? agent(t.by) : ME) : 'NULL'})`
  )

sql.push(`INSERT OR REPLACE INTO settings (key, value) VALUES ('workspaceName', '"Ana"')`, "UPDATE people SET name = 'Ana' WHERE role = 'owner'")

// A goal measured by a number, with what must not get worse on the way.
goal('g-nps', 'Clientes saem satisfeitos do atendimento', { how: 'number', label: 'NPS do atendimento', start: 42, target: 60 }, { label: 'Tempo da primeira resposta (min)', limit: 30, direction: 'below' }, 1, ago(30))
for (const [days, value, wait, proof] of [
  [30, 42, 27, 'Pesquisa de outubro, 212 respostas.'],
  [23, 43, 26, 'Pesquisa semanal, 48 respostas.'],
  [16, 47, 14, 'Pesquisa semanal, 51 respostas.'],
  [9, 49, 12, 'Pesquisa semanal, 55 respostas.'],
  [2, 52, 11, 'Pesquisa semanal, 60 respostas.']
])
  reading('g-nps', days, value, wait, proof, agent('theo'))

epic({ id: 'e-fast', goal: 'g-nps', title: 'Responder em menos de 15 minutos', why: 'Quem espera mais de meia hora dá nota baixa, mesmo quando o problema é resolvido.', doneWhen: 'A primeira resposta sai em até 15 minutos no horário comercial.', out: 'Atendimento de madrugada.', agent: 'lia', bet: 5, position: 1, created: 29, done: 17 })
epic({
  id: 'e-help',
  goal: 'g-nps',
  title: 'Central de ajuda que resolve sozinha',
  why: 'Metade das conversas são as mesmas dez dúvidas. Se a pessoa acha a resposta sozinha, não precisa esperar ninguém.',
  doneWhen: 'As dez dúvidas mais comuns têm uma página clara, e a tela inicial leva a elas em um clique.',
  out: 'Chat ao vivo e vídeos. Ficam para depois.',
  agent: 'nina',
  bet: 8,
  position: 2,
  created: 15
})
epic({ id: 'e-warn', goal: 'g-nps', title: 'Avisar o cliente antes do problema', why: 'Uma cobrança que falha em silêncio vira reclamação três dias depois.', doneWhen: 'Toda cobrança recusada gera um aviso no mesmo dia.', out: 'Mudar o meio de pagamento.', bet: 4, position: 3, created: 6 })

for (const [n, title, who, created, accepted, result] of [
  [1, 'Medir o tempo da primeira resposta por dia', 'theo', 29, 27, 'Painel no ar: média de 27 minutos nas duas últimas semanas.'],
  [2, 'Respostas prontas para as cinco dúvidas mais comuns', 'nina', 28, 24, 'Cinco respostas prontas, revisadas no tom da casa.'],
  [3, 'Avisar o time quando uma conversa passa de 10 minutos', 'lia', 27, 21, 'Aviso ligado no canal do atendimento.'],
  [4, 'Escala de quem responde no horário de almoço', 'theo', 25, 17, 'Escala publicada: sempre duas pessoas entre 12h e 14h.']
])
  task({ id: `t-fast-${n}`, epic: 'e-fast', title, agent: who, created, accepted, result })

for (const [n, title, who, created, accepted, result] of [
  [1, 'Levantar as dez dúvidas mais comuns', 'theo', 15, 13, 'Lista com as dez dúvidas e quantas conversas cada uma gerou no mês.'],
  [2, 'Escrever a página "Como trocar a senha"', 'nina', 14, 11, 'Página pronta, com as três telas em ordem.'],
  [3, 'Escrever a página "Onde está a minha nota fiscal"', 'nina', 14, 9, 'Página pronta, com o caminho pelo celular e pelo computador.'],
  [4, 'Escrever a página "Como cancelar ou pausar"', 'nina', 13, 6, 'Página pronta. Deixa claro o que acontece com os dados.'],
  [5, 'Busca que entende erro de digitação', 'lia', 12, 3, 'A busca acha "sena" e "nota fical". Testada com 40 buscas reais.']
])
  task({ id: `t-help-${n}`, epic: 'e-help', title, agent: who, created, accepted, result })
// Today's work: the proposal an agent hands in (its cue for the fake engine is in the notes), reviewed by a
// teammate and then by the person; and the task that waits on it.
const page =
  '<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;font-family:system-ui;background:#f6f4ef;color:#1f1d1a"><div style="max-width:720px;margin:0 auto;padding:48px 32px"><div style="font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#8a8478">Central de ajuda</div><h1 style="font-size:34px;margin:10px 0 22px">Como podemos ajudar?</h1><div style="background:#fff;border:1px solid #e3ded3;border-radius:14px;padding:16px 18px;font-size:16px;color:#8a8478">Escreva a sua dúvida, do seu jeito</div><div style="font-size:13px;color:#8a8478;margin:30px 0 12px">As mais procuradas</div><div style="display:grid;grid-template-columns:1fr 1fr;gap:12px"><div style="background:#fff;border:1px solid #e3ded3;border-radius:14px;padding:18px"><b>Trocar a senha</b><div style="color:#8a8478;font-size:14px;margin-top:6px">3 passos, 1 minuto</div></div><div style="background:#fff;border:1px solid #e3ded3;border-radius:14px;padding:18px"><b>Achar a nota fiscal</b><div style="color:#8a8478;font-size:14px;margin-top:6px">No celular ou no computador</div></div><div style="background:#fff;border:1px solid #e3ded3;border-radius:14px;padding:18px"><b>Cancelar ou pausar</b><div style="color:#8a8478;font-size:14px;margin-top:6px">E o que acontece com os seus dados</div></div><div style="background:#fff;border:1px solid #e3ded3;border-radius:14px;padding:18px"><b>Mudar a forma de pagamento</b><div style="color:#8a8478;font-size:14px;margin-top:6px">Cartão, boleto ou Pix</div></div></div><div style="margin-top:30px;font-size:14px;color:#8a8478">Não achou? <b style="color:#1f1d1a">Fale com uma pessoa</b>, respondemos em até 15 minutos.</div></div></body></html>'
task({
  id: 't-help-6',
  epic: 'e-help',
  title: 'Propor a nova tela inicial da central de ajuda',
  agent: 'nina',
  created: 14,
  reviewer: 'theo',
  personOk: true,
  notes: `Uma página só, para quem chega com pressa: a busca em cima e as dúvidas mais procuradas logo abaixo.\nentregue: Proposta da tela inicial: a busca em primeiro lugar, as quatro dúvidas mais procuradas em cartões e, no fim, o caminho para falar com uma pessoa.\narquivo tela-inicial.html: ${page}`
})
task({ id: 't-help-7', epic: 'e-help', title: 'Publicar a nova tela inicial', agent: 'lia', created: 14, blockedBy: 't-help-6', personOk: true, notes: 'Trocar a tela inicial de hoje pela proposta aprovada. Conferir no celular antes de publicar.' })
task({ id: 't-help-8', epic: 'e-help', title: 'Escrever as cinco páginas que faltam', agent: 'nina', created: 14 })
note('e-help', 13, 'As dez dúvidas saem das conversas do último mês, não de palpite. A lista está no painel do Theo.', agent('theo'))
note('e-help', 9, 'Toda página começa pela resposta em uma frase. Os passos vêm depois.', agent('nina'))
note('e-help', 3, 'A busca aceita erro de digitação. Não precisa repetir palavras-chave nas páginas.', agent('lia'))

// A goal counted by accepted work: no number to write down, the board counts.
goal('g-site', 'Novo site no ar antes do lançamento', { how: 'work' }, null, 2, ago(12))
epic({ id: 'e-pages', goal: 'g-site', title: 'Páginas do produto', why: 'O site de hoje descreve um produto que mudou.', doneWhen: 'Cada plano tem a sua página, com preço e o que inclui.', out: 'Blog.', agent: 'nina', position: 1, created: 12 })
epic({ id: 'e-launch', goal: 'g-site', title: 'Pronto para o dia do lançamento', why: 'No dia, o site recebe dez vezes mais visitas.', doneWhen: 'O site aguenta o pico e mede de onde vem cada visita.', out: 'Anúncios pagos.', agent: 'lia', position: 2, created: 11 })
for (const [n, e, title, who, created, accepted] of [
  [1, 'e-pages', 'Texto da página inicial', 'nina', 12, 10],
  [2, 'e-pages', 'Página do plano Essencial', 'nina', 12, 8],
  [3, 'e-pages', 'Página do plano Equipe', 'nina', 12, 7],
  [4, 'e-pages', 'Perguntas frequentes sobre preço', 'nina', 12, 4],
  [5, 'e-pages', 'Página de comparação dos planos', 'nina', 12, 2],
  [6, 'e-pages', 'Depoimentos de três clientes', 'nina', 12],
  [7, 'e-launch', 'Medir de onde vem cada visita', 'theo', 11, 5],
  [8, 'e-launch', 'Teste de carga com dez vezes o tráfego', 'lia', 11, 1],
  [9, 'e-launch', 'Página de fila para o pico', 'lia', 11],
  [10, 'e-launch', 'Ensaio geral do lançamento', 'lia', 7]
])
  task({ id: `t-site-${n}`, epic: e, title, agent: who, created, ...(accepted !== undefined ? { accepted, result: 'Feito e conferido.' } : {}) })

execFileSync('sqlite3', [join(data, 'tucano.db'), sql.join(';\n')])

const { app, win } = await launch()
const errors = []
win.on('pageerror', (e) => errors.push(String(e)))
win.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
const shot = async (name) => {
  // A toast from the step before would sit on top of the picture.
  for (const close of await win.locator('.toast__close').all()) await close.click().catch(() => {})
  await win.waitForTimeout(700)
  await win.screenshot({ path: `${out}/${name}.png` })
}
const epics = async () => {
  await win.click('.nav-item:has-text("Quadro")')
  await win.locator('.bd-seg button:has-text("Épicos")').first().click()
  await win.waitForSelector('.ep-grid')
  await win.waitForTimeout(500)
}
const openEpic = async (title) => {
  await epics()
  await win.locator(`.ep-row:has-text("${title}")`).first().click()
  await win.waitForSelector('.ep-grid.above')
  await win.waitForTimeout(500)
}

// The epic's briefing: behind the "⋯" of its progress card, a small card over the page.
const brief = async () => {
  // Closing a toast later would be a click outside the card, which closes it: clear them first.
  for (const close of await win.locator('.toast__close').all()) await close.click().catch(() => {})
  await win.locator('button[aria-label="Opções do épico"]').click()
  await win.locator('.ep-menu [role=menuitem]:has-text("Ver o briefing")').click()
  await win.waitForSelector('.ep-brief')
  await win.waitForTimeout(400)
}

// The goal in focus: a number on its way to the target, what must not get worse, and each epic's bet.
await epics()
await shot('01-goal-number')

// The other goal: counted by accepted tasks, with how much is left and when it should end.
await win.locator('.ep-chip:has-text("Novo site")').click()
await win.waitForTimeout(600)
await shot('02-goal-work')
await win.locator('.ep-chip:has-text("Clientes saem")').click()
await win.waitForTimeout(600)

// A new goal: one sentence, and how we will know.
await win.locator('.ep-chip.new').click()
await win.waitForSelector('.ng')
await win.fill('#ng-what', 'Nenhum cliente fica sem resposta no fim de semana')
await win.locator('.ng-opt:has-text("Quando uma condição valer")').click()
await win.fill('#ng-cond', 'Nenhuma conversa de sábado ou domingo espera mais de 2 horas')
await shot('03-new-goal')
await win.locator('.ng button:has-text("Cancelar")').click()
await win.locator('.ng button.bd-btn.quiet:text-is("Sair")').click() // "Sair sem salvar?": nothing of it is kept
await win.waitForSelector('.ng', { state: 'detached' })

// An epic's page: its progress and how much is left above the board's own columns.
await openEpic('Central de ajuda')
await shot('04-epic')
await brief()
await shot('05-epic-briefing')
await win.keyboard.press('Escape')

// A task of the epic, being written: its epic, what it waits on, and who says ok.
await win.locator('.bd-card:has-text("Publicar a nova tela inicial")').first().click()
await win.waitForSelector('.bd-side')
await shot('06-task')
await win.locator('.bd-side button[aria-label="Fechar"]').click()
await win.waitForTimeout(300)

// Started: Nina hands it in, Theo reviews it, and it comes to me.
await win.locator('.bd-card:has-text("Propor a nova tela inicial") .bd-go').first().click()
await win.waitForSelector('.ep-you:not(.clear) button', { timeout: 60_000 })
await shot('07-waits-for-me')
await win.locator('.ep-you:not(.clear) button').click()
await win.waitForSelector('.rv-view')
await win.waitForTimeout(1500)
await shot('08-delivery')
await win.emulateMedia({ colorScheme: 'dark' })
await shot('09-delivery-dark')
await win.emulateMedia({ colorScheme: 'light' })

// Approved: it counts, the task that waited on it is free, and the epic remembers.
await win.locator('.bd-side-foot button.bd-btn.go:has-text("Aprovar")').click()
await win.waitForSelector('.rv-view', { state: 'detached' })
await win.waitForTimeout(800)
await brief()
await shot('10-epic-after')
await win.keyboard.press('Escape')
await epics()
await shot('11-goal-after')
await win.emulateMedia({ colorScheme: 'dark' })
await shot('12-goal-dark')
await win.emulateMedia({ colorScheme: 'light' })

console.log(errors.length ? `errors:\n${errors.join('\n')}` : 'no console errors')
await app.close()
