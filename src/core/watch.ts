// What the Apple Watch app sees and does (src/server/watch-api.ts): the person's pending approvals
// and questions in a few plain words, and the same rules the app's card and Telegram apply when one
// is decided (src/core/telegram.ts): a key or a login is pasted in the app, an account is connected
// there, a high-risk command needs a deliberate hold. Every answer is a value, never an error text.
import { L } from '../shared/lang'
import { ACCESS_REQUEST, LIGAR_CONTA, type Agent, type Approval, type Person } from '../shared/types'
import { toolLabel } from '../shared/errors'
import { COFRE } from '../shared/vault'
import type { WatchAgent, WatchAnswerResult, WatchApprovalKind, WatchDecideResult, WatchPending, WatchState } from '../shared/watch'
import { agentsFor } from './access-policy'
import type { Db } from './db'
import { NODE_BASH } from './node-server'
import type { People } from './people'
import { repliesSummary } from './watch-inbox'
import { pendingSkills } from './watch-skill'

const COMMAND_MAX = 200
const BASH_TOOLS = new Set(['bash', NODE_BASH])

// Named colors as the app draws them (--c-* in styles.css).
const COLORS: Record<Agent['color'], string> = { sky: '#3b9eea', indigo: '#5b6cf0', violet: '#8b5cf6', rose: '#e5557a', amber: '#e3a008', green: '#22a35a', teal: '#14a3a3', graphite: '#5d6470' }

export const agentHex = (a: Pick<Agent, 'color' | 'customColor'>): string => (a.customColor && /^#[0-9a-f]{6}$/i.test(a.customColor) ? a.customColor.toLowerCase() : (COLORS[a.color] ?? COLORS.sky))

// The drawn character, as the watch decodes it: every field there, or none (the watch draws its own face).
export function avatarOf(a: Pick<Agent, 'avatar'>): WatchAgent['avatar'] {
  const v = a.avatar as unknown
  if (!v || typeof v !== 'object') return null
  const d = v as { version?: unknown; id?: unknown; name?: unknown; body?: { path?: unknown }; eyes?: Record<string, unknown> }
  const num = (x: unknown): boolean => typeof x === 'number' && Number.isFinite(x)
  const ok = typeof d.version === 'number' && typeof d.id === 'string' && typeof d.name === 'string' && typeof d.body?.path === 'string' && !!d.eyes && num(d.eyes['x']) && num(d.eyes['y']) && num(d.eyes['spacing']) && num(d.eyes['scale'])
  return ok ? (a.avatar as WatchAgent['avatar']) : null
}

// What kind of ask this is, which decides how it may be answered.
export function approvalKind(a: Pick<Approval, 'connectorId' | 'tool' | 'highRisk'>): WatchApprovalKind {
  if (a.connectorId === COFRE) return 'paste'
  if (a.tool === LIGAR_CONTA) return 'account'
  return a.highRisk ? 'risk' : 'normal'
}

// A title a person reads without knowing what a connector or a tool is.
export function approvalTitle(a: Pick<Approval, 'connectorId' | 'connectorName' | 'tool' | 'args'>): string {
  if (a.connectorId === COFRE) {
    const nome = typeof a.args['nome'] === 'string' ? a.args['nome'] : ''
    return nome ? L(`Pede a chave ${nome}`, `Asks for the ${nome} key`) : L('Pede um login', 'Asks for a login')
  }
  if (a.tool === LIGAR_CONTA) return L(`Pede pra ligar a conta do ${a.connectorName}`, `Asks you to connect your ${a.connectorName} account`)
  if (a.tool === ACCESS_REQUEST) return L(`Pede acesso a ${a.connectorName}`, `Asks for access to ${a.connectorName}`)
  if (BASH_TOOLS.has(a.tool)) return L('Rodar um comando no computador', 'Run a command on the computer')
  if (a.tool === 'navegador_clicar') return L('Clicar no navegador', 'Click in the browser')
  return `${a.connectorName} · ${toolLabel(a.tool)}`
}

// The one argument that ever leaves: a shell command, cut, so the person can "see the command".
const commandOf = (a: Pick<Approval, 'tool' | 'args'>): string | undefined => {
  const c = BASH_TOOLS.has(a.tool) ? a.args['command'] : undefined
  return typeof c === 'string' && c.trim() ? c.slice(0, COMMAND_MAX) : undefined
}

// `hasVoice`: whether an agent has its own voice in Tucano; `voice`: whether the server can read aloud at all.
export function watchState(db: Db, people: People, person: Person, hasVoice: (agentId: string) => boolean = () => false, voice = false): WatchState {
  const working = new Set(db.messagesWithRun(['working']).flatMap((m) => (m.author.kind === 'agent' ? [m.author.id] : [])))
  const agents: WatchAgent[] = agentsFor(db, person, db.agents())
    .filter((a) => !a.archived && !a.deleted)
    .map((a) => ({ id: a.id, name: a.name, handle: a.handle, color: agentHex(a), avatar: avatarOf(a), working: working.has(a.id), voice: hasVoice(a.id) }))
  const inbox = people.inbox(person)
  const pending: WatchPending[] = []
  for (const a of inbox.approvals) {
    const command = commandOf(a)
    pending.push({ type: 'approval', id: a.id, agentId: a.agentId, kind: approvalKind(a), title: approvalTitle(a), why: a.why.trim() || null, ...(command ? { command } : {}), conversation: a.conversationId, at: a.createdAt })
  }
  for (const q of inbox.questions) {
    // A yes or no that a DM's person owes before an agent may ask someone else: answered with the confirm buttons, not text.
    if (q.confirm === 'pending') continue
    // Several decisions on one card are answered together: the watch shows the question and takes a spoken answer.
    const one = q.decisions?.length === 1 ? q.decisions[0] : undefined
    const options = one && one.kind !== 'text' ? (one.options ?? []).map((o) => ({ label: o.label, ...(o.recommended === true ? { recommended: true } : {}) })) : []
    pending.push({ type: 'question', id: q.id, agentId: q.agentId, question: one?.question ?? q.text, multiple: one?.kind === 'multiple', options, conversation: q.conversationId ?? '', at: q.createdAt })
  }
  pending.push(...pendingSkills(db, person))
  const rank = (p: WatchPending): number => (p.type === 'approval' && p.kind === 'risk' ? 0 : 1)
  pending.sort((x, y) => rank(x) - rank(y) || y.at - x.at)
  return { me: { name: person.name, voice }, agents, pending, replies: repliesSummary(db, people, person) }
}

// Whether this decision may go through now, and why not: the same rules the card and Telegram keep.
export function watchGate(db: Db, people: People, person: Person, id: string, decision: 'approved' | 'refused', held: boolean): WatchDecideResult {
  const a = db.approval(id)
  // Not theirs to see or decide: it looks the same as one that is gone.
  if (!a || !people.canSeeApproval(person, a) || !people.canDecide(person, a)) return { error: 'gone' }
  if (a.state !== 'pending') {
    const by = a.decidedBy ? db.people({ removed: true }).find((p) => p.id === a.decidedBy)?.name : undefined
    return { error: 'decided', ...(by ? { by } : {}), state: a.state }
  }
  if (decision === 'approved') {
    const kind = approvalKind(a)
    if (kind === 'paste' || kind === 'account') return { error: 'only-in-app' }
    if (kind === 'risk' && !held) return { error: 'hold' }
  }
  return { ok: true }
}

// Whether this question may still be answered by this person.
export function watchQuestionGate(db: Db, people: People, person: Person, id: string): WatchAnswerResult {
  const q = db.question(id)
  if (!q || !people.canAnswer(person, q)) return { error: 'gone' }
  if (q.state !== 'open') return { error: 'answered' }
  return { ok: true }
}
