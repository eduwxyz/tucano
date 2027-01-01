// The usage data as one page to open and read (scripts/lib/usage-report.mjs says what is on it).
//
//   node scripts/usage-report.mjs --file events.ndjson --out funil.html    what a capture server kept, one event a line
//   TUCANO_USAGE_SQL='<command>' node scripts/usage-report.mjs --out funil.html
//   node scripts/usage-report.mjs --names names.json    only the controls' words, for a page made somewhere else
//
// The command takes a ClickHouse query on its stdin and answers on its stdout (an ssh to the server, say). --days 30: how
// far back. --without a,b: installs left out, by the start of their id (one's own).
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { allControls } from './lib/usage-controls.mjs'
import { fromEvents, fromServer, report } from './lib/usage-report.mjs'

const text = { type: 'string' }
const { values: args } = parseArgs({ options: { file: text, out: { ...text, default: 'usage-report.html' }, days: { ...text, default: '30' }, without: { ...text, default: '' }, names: text } })

// Each control in the words it has on the screen, from the catalog, and the few with none that every path goes through.
const pt = JSON.parse(readFileSync(join(import.meta.dirname, '../locales/pt.json'), 'utf8'))
const PLAIN = { 'Onboarding.Nav.onNext': 'Continuar', 'Intro.AskGoal.onPick': 'Um dos exemplos', 'Onboarding.MakeAgentByJob.setJob': 'Um dos exemplos', 'Pages.Popover.setOpen': 'Abrir as opções', 'Onboarding.EditableAgentCard.patch_modelId': 'Modelo', 'Workspaces.SidebarAccount.settings_gear': 'Configurações', 'SkinPicker.SkinGrid.onPick': 'Um tema', 'Conversation.Composer.setText': 'Mensagem', 'Sidebar.AgentRow.navigate_kind': 'Um agente', 'Sidebar.ChannelItem.navigate_kind': 'Um canal' }
const names = { ...Object.fromEntries(allControls().flatMap(({ id, message }) => (message && pt[message] ? [[id, pt[message].replace(/\{[^}]*\}/g, '…').slice(0, 60)]] : []))), ...PLAIN }

function ask(sql) {
  const r = spawnSync(process.env.TUCANO_USAGE_SQL, { shell: true, input: `${sql} FORMAT JSONEachRow`, encoding: 'utf8', maxBuffer: 1 << 30 })
  if (r.status !== 0) throw new Error(`the query failed: ${r.stderr.slice(-600)}`)
  return r.stdout.split('\n').filter(Boolean).map((l) => JSON.parse(l))
}

if (args.names) writeFileSync(args.names, JSON.stringify(names))
else {
  if (!args.file && !process.env.TUCANO_USAGE_SQL) throw new Error('say where the events are: --file <ndjson>, or a command in TUCANO_USAGE_SQL')
  const about = { days: Math.min(Math.max(Number(args.days) || 30, 1), 730), without: args.without.split(',').map((s) => s.trim()).filter((s) => /^[0-9a-f-]{6,36}$/.test(s)), names }
  const events = args.file ? fromEvents(readFileSync(args.file, 'utf8').split('\n').filter(Boolean)) : await fromServer(ask, about)
  const made = report(events, about)
  writeFileSync(args.out, made.html)
  console.log(`${args.out}: ${made.rows} rows, ${made.installs} installs, ${made.paths} paths`)
}
