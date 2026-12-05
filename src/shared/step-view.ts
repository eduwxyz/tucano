// What a reply's steps read as on screen. The run keeps every step the engine and the app recorded;
// the screen shows what the agent did in the world: no row for each time the model thought or for the
// reply itself, no row for what already has a card on the reply, an approval inside the step it was
// for, a call the agent got right on its next try as one row, and what it said about its work as a
// line of its own between the actions. Old runs, saved with all of that, read the same way.
import { L } from './lang'
import { WORKLESS_LABELS } from './run-progress'
import type { Step, StepStatus } from './types'

// The row every reply ended with: the reply is right under it.
const REPLIED = ['Respondeu', 'Replied']
// The rule that let a call through, once part of its name ("Executou (sempre permitido)").
const UNASKED: [RegExp, 'always' | 'autonomy'][] = [
  [/\s*\((?:sempre permitido|always allowed)\)$/, 'always'],
  [/\s*\((?:sem pedir: autonomia|no ask: autonomy)\)$/, 'autonomy']
]
// Steps that only say a card on the reply exists (a question, a memory, a routine, a request to a
// colleague): the card says it. New ones carry `card`; these are the old ones, by name.
const CARDED = [/^Perguntou a você$/, /^Asked you$/, /^Guardou na memória$/, /^Saved to memory$/, /^Agendou rotina$/, /^Scheduled a routine$/, /^Pediu a /, /^Continuou com /, /^Propôs os próximos passos$/, /^Proposed the next steps$/, /^Propôs um agente$/, /^Proposed an agent$/, /^Escreveu um feedback$/, /^Wrote feedback$/, /^Entregou o resultado$/, /^Handed over the result$/]
// An approval asked, and how it was decided: the decision is the second row today.
const ASKED = ['Pediu aprovação', 'Asked for approval']
const DECIDED: Record<string, Decision['state']> = {
  Aprovado: 'approved',
  Approved: 'approved',
  'Conta ligada': 'approved',
  'Account connected': 'approved',
  Recusado: 'refused',
  Refused: 'refused',
  'Agora não': 'refused',
  'Not now': 'refused',
  Expirou: 'expired',
  Expired: 'expired'
}
// Commands on the agent's computer, by the name they had before they carried a description.
const COMMAND_LABELS = ['Rodou', 'Ran', 'Rodou SQL', 'Ran SQL']

export interface Decision {
  state: 'approved' | 'refused' | 'expired' | 'pending'
  outcome?: string // what came of the call, in the app's words ("Executou.")
  approvalId?: string
}

export type StepView =
  | { kind: 'say'; id: string; text: string }
  | {
      kind: 'step'
      id: string
      step: Step
      label: string // what it did, in words: the agent's description of a command, or the step's name
      tag?: string // the program a command ran ("gh pr list"), or the connector of a call
      retried: number // calls of the same tool that failed before this one worked
      unasked?: 'always' | 'autonomy' // a change made without asking, and the rule that let it
      decision?: Decision // the approval this step waited on
      status: StepStatus
    }

export type StepRowView = Extract<StepView, { kind: 'step' }>

// What it said, as a line of text: its Markdown's marks ("**cancelado**", "`gh`") left out.
const plainText = (t: string): string => t.trim().replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1')

const isCommand = (s: Step): boolean => s.tool === 'bash' || COMMAND_LABELS.includes(s.label)
const isCarded = (s: Step): boolean => !!s.card || CARDED.some((re) => re.test(s.label))
const baseTool = (t: string): string => t.split('__').pop() ?? t

// "cd /tmp; for n in 1 2; do gh pr view $n …" → "gh pr view": the program a command ran, and its
// subcommand when it has one, skipping the moves around it (cd, export, for, a VAR=value) and the
// housekeeping before the work ("mkdir -p x; D=$(mktemp -d); gh pr list …" is gh's).
const SKIP = new Set(['cd', 'export', 'set', 'unset', 'for', 'do', 'done', 'then', 'fi', 'if', 'else', 'while', 'echo', 'printf', 'sudo', 'time', 'env', 'source', '.', 'true', 'local', 'mkdir', 'mktemp', 'rm', 'touch', 'trap', 'chmod', 'sleep'])
export function programOf(command: string | undefined): string | undefined {
  if (!command) return undefined
  for (const part of command.split(/&&|\|\||[;|\n]|\$\(/)) {
    const words = part.trim().split(/\s+/).filter(Boolean)
    while (words.length && (/^\w+=/.test(words[0]!) || words[0] === 'do' || words[0] === 'then')) words.shift()
    const first = words[0]
    if (!first || SKIP.has(first) || !/^[a-z][\w.+-]*$/i.test(first)) continue
    const out = [first]
    for (const w of words.slice(1, 3)) {
      if (!/^[a-z][a-z0-9-]*$/.test(w)) break
      out.push(w)
    }
    return out.join(' ')
  }
  return undefined
}

// "Supabase · list_tables" → "Supabase": who a connector call went to.
const connectorOf = (s: Step): string | undefined => (s.tool && s.detail && s.detail.includes(' · ') ? s.detail.split(' · ')[0] : undefined)

function rowOf(s: Step): StepRowView {
  let label = s.label
  let unasked = s.unasked
  for (const [re, why] of UNASKED)
    if (re.test(label)) {
      label = label.replace(re, '')
      unasked ??= why
    }
  const command = isCommand(s)
  if (s.what) label = s.what
  // Beside the name: the program a command ran, or what the step was about (the connector and its tool, the page).
  const tag = command ? programOf(s.input ?? s.detail) : s.detail?.trim() || undefined
  return { kind: 'step', id: s.id, step: s, label, ...(tag ? { tag } : {}), retried: 0, ...(unasked ? { unasked } : {}), status: s.status }
}

// The steps of a run as the screen reads them, in order.
export function stepViews(steps: Step[]): StepView[] {
  const out: StepView[] = []
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i]!
    if (s.kind === 'steer') {
      out.push({ kind: 'step', id: s.id, step: s, label: s.label, retried: 0, status: s.status })
      continue
    }
    if (WORKLESS_LABELS.includes(s.label)) {
      // What it said while it thought is the one thing of that row worth reading.
      if (s.note?.trim()) out.push({ kind: 'say', id: s.id, text: plainText(s.note) })
      continue
    }
    if (REPLIED.includes(s.label) || isCarded(s)) continue
    // How an approval was decided goes on the step that asked it. One with no ask before it reads on its own.
    const decided = DECIDED[s.label]
    if (decided) {
      const asked = [...out].reverse().find((v): v is StepRowView => v.kind === 'step' && v.decision?.state === 'pending' && (!s.approvalId || !v.decision.approvalId || v.decision.approvalId === s.approvalId))
      if (asked) {
        asked.decision = { ...asked.decision!, state: decided, ...(s.detail ? { outcome: s.detail } : {}) }
        if (s.status === 'error' && decided === 'approved') asked.status = 'error'
        continue
      }
    }
    const row = rowOf(s)
    if (ASKED.includes(s.label)) {
      row.decision = { state: 'pending', ...(s.approvalId ? { approvalId: s.approvalId } : {}) }
      // "usa STRIPE_API_KEY · curl …": the action, named by the agent when it said what it was.
      const command = s.detail?.split(' · ').slice(1).join(' · ')
      const program = s.tool ? undefined : programOf(command)
      if (program) row.tag = program
    }
    // A call that failed and then worked on the same tool (a command: the same program): the agent got
    // past it, so it's one row.
    if (row.status === 'done' && s.tool) {
      const tool = baseTool(s.tool)
      const command = isCommand(s)
      for (let j = out.length - 1; j >= 0; j--) {
        const v = out[j]!
        if (v.kind !== 'step' || v.status !== 'error' || !v.step.tool || baseTool(v.step.tool) !== tool || (command && v.tag !== row.tag)) continue
        row.retried += 1 + v.retried
        out.splice(j, 1)
      }
    }
    out.push(row)
  }
  return out
}

const sameRow = (a: StepRowView, b: StepRowView): boolean => a.label === b.label && a.tag === b.tag && a.status === b.status && !a.decision && !b.decision

// The last few things it did, one line each, a run of the same one as one line with how many.
export function recentRows(views: StepView[], count = 3): { row: StepRowView; times: number }[] {
  const rows: { row: StepRowView; times: number }[] = []
  for (const v of views) {
    if (v.kind !== 'step' || v.status === 'running') continue
    const last = rows.at(-1)
    if (last && sameRow(last.row, v)) last.times++
    else rows.push({ row: v, times: 1 })
  }
  return rows.slice(-count)
}

// The last thing it said about its work, when it said anything.
export const lastSaid = (views: StepView[]): string | undefined => [...views].reverse().find((v): v is Extract<StepView, { kind: 'say' }> => v.kind === 'say')?.text

// Failures nobody got past: what the summary counts in red.
export const failedRows = (views: StepView[]): number => views.filter((v) => v.kind === 'step' && v.status === 'error').length

const lower = (t: string): string => t.charAt(0).toLowerCase() + t.slice(1)
const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

// What a finished reply touched, in a line: what it changed first, then the commands, the lookups and
// the rest, grouped by tool ("14 comandos gh · 5 consultas no Supabase · leu a skill").
export function stepsSummary(views: StepView[]): string {
  const rows = views.filter((v): v is StepRowView => v.kind === 'step' && v.step.kind !== 'steer')
  const writes = new Map<string, number>()
  const reads = new Map<string, number>()
  const others = new Map<string, number>()
  const programs = new Set<string>()
  let commands = 0
  let approvals = 0
  for (const r of rows) {
    const s = r.step
    if (r.decision) approvals++
    else if (isCommand(s)) {
      commands++
      programs.add((r.tag ?? '').split(' ')[0] ?? '')
    } else if (connectorOf(s) && (s.label === 'Consultou' || s.label === 'Looked up')) reads.set(connectorOf(s)!, (reads.get(connectorOf(s)!) ?? 0) + 1)
    else if (connectorOf(s)) writes.set(connectorOf(s)!, (writes.get(connectorOf(s)!) ?? 0) + 1)
    else others.set(r.label, (others.get(r.label) ?? 0) + 1)
  }
  const parts: string[] = []
  for (const [c, n] of writes) parts.push(L(`${plural(n, 'ação', 'ações')} no ${c}`, `${plural(n, 'action', 'actions')} in ${c}`))
  if (approvals) parts.push(L(plural(approvals, 'aprovação', 'aprovações'), plural(approvals, 'approval', 'approvals')))
  if (commands) {
    const one = programs.size === 1 ? [...programs][0] : ''
    parts.push(L(plural(commands, 'comando', 'comandos'), plural(commands, 'command', 'commands')) + (one ? ` ${one}` : ''))
  }
  for (const [c, n] of reads) parts.push(L(`${plural(n, 'consulta', 'consultas')} no ${c}`, `${plural(n, 'lookup', 'lookups')} in ${c}`))
  for (const [label, n] of others) parts.push(n > 1 ? `${lower(label)} (${n}×)` : lower(label))
  if (parts.length > 3) return `${parts.slice(0, 3).join(' · ')} · …`
  return parts.join(' · ')
}

// What it is doing right now, for the line that says it while it works: the step running, in words, or
// nothing while the model is only thinking.
export function doingNow(steps: Step[]): StepRowView | undefined {
  const s = [...steps].reverse().find((x) => x.status === 'running' && x.kind !== 'steer')
  if (!s || WORKLESS_LABELS.includes(s.label) || REPLIED.includes(s.label)) return undefined
  return rowOf(s)
}

// The same, as words ("Listar os PRs abertos", "Rodou gh pr list"): for a line elsewhere (a request's chip, the board).
export function doingNowText(steps: Step[]): string | undefined {
  const row = doingNow(steps)
  if (!row) return undefined
  return row.step.what || !row.tag || !isCommand(row.step) ? row.label : `${row.label} ${row.tag}`
}

// A result that says something at a glance ("120 linhas", "3 itens"): the rest waits behind a click.
export const countedOutput = (output: string | undefined): boolean =>
  !!output && /^\d[\d.,]*\s(linhas?|itens|item|rows?|items?|páginas?|pages?|achadas?|found)( \((cortado|cut)\))?$/.test(output.trim())
