// What the usage data (docs/telemetry.md) says, read into one page: the funnels, and the path of an install, step by step, in
// the words of the app's own buttons. In Portuguese: it is for the people who make Tucano. It has no dependencies and
// asks for its rows and the controls' words, so it also runs beside the database (scripts/usage-report.mjs is the
// command). It only ever asks SELECT.
import { page } from './usage-report-page.mjs'

const TZ = 'America/Sao_Paulo'
const dayOf = (at) => new Date(at).toLocaleDateString('sv', { timeZone: TZ })

// Two kinds of rows: `marks`, one event or many alike in one day (`n`), and `steps`, the path of a few installs.
export function fromEvents(lines) {
  const steps = lines.map((l) => JSON.parse(l).payload).map(({ name, properties: p }) => ({ name, at: Date.parse(p.__timestamp), p, install: p.install_id }))
  return { marks: steps.map((e) => ({ ...e, last: e.at, n: 1 })), steps }
}

// `ask`: a query, to its rows. `paths`: how many installs' paths, and `rows`, how many steps of them all.
export async function fromServer(ask, { days, without, paths = 40, rows = 60_000 }) {
  const where = `project_id = 'tucano' AND created_at > now() - INTERVAL ${days} DAY AND properties['install_id'] != ''${without.map((w) => ` AND NOT startsWith(properties['install_id'], '${w}')`).join('')}`
  const P = (k) => `properties['${k}']`
  const about = ['status', 'origin', 'kind', 'source', 'surface', 'schema', 'session', 'screen', 'engine', 'model', 'model_name', 'skin', 'theme', 'chip', 'memory_gb', 'os', 'os_version', 'arch', 'card', 'result']
  // Of a session, only what the second funnel reads: the rest would be a row a visit.
  const session = `if(name IN ('screen_opened', 'control_used', 'agent_created', 'agent_first_reply'), ${P('session')}, '')`
  const cols = about.map((k) => `${k === 'session' ? session : k === 'screen' ? `if(name IN ('screen_opened', 'control_used'), ${P('screen')}, '')` : P(k)} AS p_${k}`)
  const marks = (await ask(`SELECT name, ${P('install_id')} AS install, ${cols.join(', ')}, toDate(created_at, '${TZ}') AS day, toUnixTimestamp64Milli(min(created_at)) AS at, toUnixTimestamp64Milli(max(created_at)) AS last, toUInt32(count()) AS n FROM openpanel.events WHERE ${where} AND name IN ('onboarding_completed', 'person_action', 'turn_completed', 'agent_created', 'agent_first_reply', 'screen_opened', 'control_used', 'app_opened', 'session_started', 'computer_daily', 'display_daily', 'skin_chosen') AND (name != 'control_used' OR ${P('screen')} = 'agent_new') GROUP BY name, install, ${about.map((k) => `p_${k}`).join(', ')}, day `)).map((r) => ({ name: r.name, install: r.install, at: Number(r.at), last: Number(r.last), n: Number(r.n), p: Object.fromEntries(about.map((k) => [k, r[`p_${k}`]]).filter(([, v]) => v !== '')) }))
  // The path of whoever was here last: a few installs, their last days.
  const steps = (await ask(`SELECT name, properties AS p, toUnixTimestamp64Milli(created_at) AS at FROM openpanel.events WHERE ${where} AND created_at > now() - INTERVAL 4 DAY AND name NOT IN ('session_start', 'session_end', 'inventory_daily') AND ${P('install_id')} IN (SELECT ${P('install_id')} FROM openpanel.events WHERE ${where} AND name = 'screen_viewed' GROUP BY ${P('install_id')} ORDER BY max(${P('schema')}) DESC, max(created_at) DESC LIMIT ${paths}) ORDER BY created_at DESC LIMIT ${rows} `)).map((r) => ({ ...r, at: Number(r.at), install: r.p.install_id }))
  return { marks, steps }
}

// `names`: each control's words. `without`: installs left out, by the start of their id.
export function report({ marks: all, steps }, { days, without, names }) {
  const mine = (install) => without.some((w) => install.startsWith(w))
  const marks = all.filter((m) => !mine(m.install))

  // ---------- the funnels ----------

  const installs = Map.groupBy(marks, (m) => m.install)
  const sum = (rows, is) => rows.filter(is).reduce((n, r) => n + r.n, 0)
  const isMessage = (m) => m.name === 'person_action' && m.p.kind === 'message'
  const answered = (m) => m.name === 'turn_completed' && m.p.origin === 'person' && m.p.status === 'done'
  const fresh = [...installs.values()].filter((rows) => rows.some((r) => r.name === 'onboarding_completed' && r.p.surface === 'desktop'))
  const first = [
    ['Terminou a introdução', () => true],
    ['Recebeu resposta', (r) => r.some(answered)],
    ['Escreveu de novo', (r) => sum(r, isMessage) >= 2],
    ['Voltou outro dia', (r) => new Set(r.filter((m) => m.name === 'person_action').map((m) => dayOf(m.at))).size >= 2],
    ['Usou em 5 dias', (r) => new Set(r.filter((m) => m.name === 'person_action').map((m) => dayOf(m.at))).size >= 5]
  ]
  // Each step is among those that got to the one before: a funnel never widens.
  const funnel = (list, stages) => {
    let left = list
    return stages.map(([label, is]) => ((left = left.filter(is)), { label, n: left.length }))
  }

  // Making an agent: one try is a visit that got to the screen that makes them, and what came after it (the
  // introduction makes one too).
  const opened = (r) => Math.min(...r.filter((m) => m.name === 'screen_opened' && m.p.screen === 'agent_new').map((m) => m.at))
  const visits = [...Map.groupBy(marks.filter((m) => m.p.session), (m) => m.p.session).values()].filter((r) => r.some((m) => m.name === 'screen_opened' && m.p.screen === 'agent_new'))
  const making = [
    ['Abriu “Novo agente”', () => true],
    ['Mexeu no formulário', (r) => r.some((m) => m.name === 'control_used' && m.p.screen === 'agent_new')],
    ['Criou o agente', (r) => r.some((m) => m.name === 'agent_created' && m.last >= opened(r))],
    ['O agente respondeu', (r) => r.some((m) => m.name === 'agent_first_reply' && m.p.status === 'done' && m.last >= opened(r))]
  ]

  // ---------- who they are ----------

  // Of each install, the last one said.
  const tally = (event, of) => {
    const last = new Map()
    for (const m of [...marks].sort((a, b) => a.at - b.at)) if (event.includes(m.name) && of(m.p)) last.set(m.install, of(m.p))
    return top([...last.values()])
  }
  const top = (values) => [...Map.groupBy(values, (v) => v)].map(([label, v]) => ({ label, n: v.length })).sort((a, b) => b.n - a.n)
  const pairs = new Set(marks.filter((m) => m.name === 'turn_completed').map((m) => `${m.install} ${m.p.model_name ?? (m.p.model === 'custom' ? `${m.p.engine}: sem nome` : m.p.model)}`))
  const about = {
    model: top([...pairs].map((s) => s.slice(s.indexOf(' ') + 1))),
    skin: tally(['app_opened', 'session_started', 'skin_chosen'], (p) => p.skin),
    chip: tally(['computer_daily'], (p) => p.chip && `${p.chip} · ${p.memory_gb} GB`),
    system: tally(['app_opened', 'computer_daily'], (p) => [{ mac: 'macOS', windows: 'Windows', linux: 'Linux' }[p.os], p.os_version].filter(Boolean).join(' '))
  }

  // ---------- the path ----------

  // A control in the words it has on the screen; with none, its place in the code.
  const said = (id) => names[id]
  const paths = [...Map.groupBy(steps.filter((s) => !mine(s.install)), (s) => s.install)]
    .map(([install, rows]) => ({
      install: install.slice(0, 8),
      full: rows.some((r) => String(r.p.schema) === '2'),
      last: Math.max(...rows.map((r) => r.at)),
      about: Object.assign({}, ...rows.map(({ p }) => Object.fromEntries(['app_version', 'os', 'os_version', 'chip', 'memory_gb', 'width', 'height', 'skin', 'theme', 'client'].filter((k) => p[k] !== undefined && p[k] !== '').map((k) => [k, p[k]])))),
      steps: rows
        .sort((a, b) => a.at - b.at)
        .map((r) => {
          const { install_id, surface, app_version, os, schema, session, __timestamp, ...p } = r.p
          return { at: r.at, name: r.name, ...(session ? { session: session.slice(0, 4) } : {}), p, ...(p.control || p.of ? { control: said(p.of) ?? said(p.control), id: p.of ?? p.control } : {}) }
        })
    }))
    .sort((a, b) => Number(b.full) - Number(a.full) || b.last - a.last)

  const from = new Date(Math.min(...marks.map((m) => m.at)))
  const data = { at: Date.now(), from: from.getTime(), days, first: funnel(fresh, first), making: funnel(visits, making), about, paths }
  return { html: page(data), rows: marks.length, installs: installs.size, paths: paths.length }
}
