// A decision can arrive with the message, the inbox or a live event. The same id always
// denotes the same approval. An older snapshot must never reopen a settled request.
import { AgentDraft, Approval, type Inbox, type InboxProposal, type JSON, Message, Proposal, arr, num, obj, str } from './Models'

export function mergeApprovals(current: Approval[], incoming: Approval[], previous: Approval[] = []): Approval[] {
  const seen = new Map<string, Approval>()
  const settled = new Map(previous.filter((a) => !a.isPending).map((a) => [a.id, a]))
  for (const a of [...current, ...incoming]) {
    if (!a.id) continue
    const old = seen.get(a.id) ?? settled.get(a.id)
    if (old && old.account === a.account && !old.isPending && (a.isPending || (old.result && !a.result))) {
      seen.set(a.id, old)
      continue
    }
    seen.set(a.id, a)
  }
  return [...seen.values()]
}

export function isOpen(a: Approval, now = Date.now()): boolean {
  return !!a.id && a.isPending && (a.expiresAt === 0 || a.expiresAt > now)
}

export function approvalsFor(message: Message, all: Approval[]): Approval[] {
  return all.filter((a) =>
    (!a.conversationId || a.conversationId === message.conversationId) &&
    (a.messageId ? a.messageId === message.id : a.id === message.run?.approvalId))
}

export function mayDecide(a: Approval, you: string | null, inbox: Inbox | null): boolean {
  if (!isOpen(a) || !a.decidable(you, inbox)) return false
  // A server with people decides who may act. Losing the inbox entry revokes the buttons.
  return inbox ? inbox.approvals.some((x) => x.id === a.id && isOpen(x)) : you == null
}

export function pendingApprovals(all: Approval[], you: string | null, inbox: Inbox | null): Approval[] {
  return all.filter((a) => mayDecide(a, you, inbox)).sort((a, b) => b.createdAt - a.createdAt)
}

export function needsFullApp(a: Approval): boolean {
  return !a.tool || a.tool === 'request_key' || a.connectorId === 'cofre' ||
    ((a.tool === 'request_access' || a.tool === 'connect_account') && !a.connectorId)
}

// Which tools can be allowed for good is the server's to say (src/shared/always.ts): a list here
// would hide the ones it learns to allow, like a site's captchas or a WhatsApp conversation.
export function mayRemember(a: Approval): boolean {
  return a.canAlways && !a.highRisk && !a.account && !['request_access', 'connect_account'].includes(a.tool) && !needsFullApp(a)
}

export type AccessChoice = 'ask' | 'allow' | 'read' | 'refuse'
export function accessChoices(a: Approval): AccessChoice[] {
  if (a.tool !== 'request_access') return []
  if (a.args.level === 'read_write') return ['ask', 'allow', 'refuse']
  return a.args.level === 'read' && !a.args.noReadOnly ? ['read', 'refuse'] : ['refuse']
}

export function approvalParams(a: Approval, approve: boolean, reason?: string | null, always = false, askEach = false): Record<string, JSON> | null {
  if (!isOpen(a) || (approve && (a.tool === 'connect_account' || needsFullApp(a)))) return null
  const access = a.tool === 'request_access'
  if (approve && askEach && !access) return null
  if (approve && access && !accessChoices(a).includes(askEach ? 'ask' : a.args.level === 'read' ? 'read' : 'allow')) return null
  const params: Record<string, JSON> = { id: a.id, decision: approve ? 'approved' : 'refused' }
  if (approve && access && askEach) params.askEach = true
  if (approve && always && mayRemember(a)) params.always = true
  if (!approve && reason?.trim()) params.reason = reason.trim()
  return params
}

const kinds = ['team', 'agent', 'channel', 'routine', 'routines', 'archive']
export function orderedIndexes(cards: Proposal[]): number[] {
  const rank = (p: Proposal) => kinds.includes(p.kind) ? kinds.indexOf(p.kind) : kinds.length
  return cards.map((_, i) => i).sort((a, b) => rank(cards[a]) - rank(cards[b]) || a - b)
}

export function strings(value: JSON | undefined): string[] {
  return (arr(value) ?? []).filter((x): x is string => typeof x === 'string')
}

// Triggered routines keep a dormant schedule. Compare the actual start condition
// on each side of an edit, including a switch between a trigger and the clock.
export function routineReview(input: JSON | undefined): Record<string, JSON> | undefined {
  const routine = obj(input)
  if (!routine) return
  const { schedule, trigger, ...fields } = routine
  const start = obj(trigger)
  if (start?.kind === 'webhook') {
    // Keep the scope in the review, never the local token or the public URL.
    const when: Record<string, JSON> = { kind: 'webhook' }
    if (obj(start.outside)) when.outside = true
    if (typeof start.includeHistory === 'boolean') when.includeHistory = start.includeHistory
    return { ...fields, when }
  }
  return { ...fields, when: trigger ?? schedule ?? null }
}

const text = (v: JSON | undefined) => !!str(v)?.trim()
const list = (v: JSON | undefined) => Array.isArray(v) && v.every(text)

// Unknown cards stay visible but inert, including in a batch. Never compact the wire list.
export function supported(p: Proposal): boolean {
  const o = p.raw
  if (p.state != null && !['applied', 'undone', 'dismissed'].includes(p.state)) return false
  if (o.needs != null && !list(o.needs)) return false
  switch (p.kind) {
    case 'agent': {
      const changes = obj(o.changes)
      if (!changes || !text(o.agentId) || (!Object.keys(changes).length && !arr(o.skills)?.length)) return false
      if (changes.grants !== undefined && !AgentDraft.knownGrants(changes.grants)) return false
      if (changes.folders !== undefined && !arr(changes.folders)?.every((f) => text(obj(f)?.path) && typeof obj(f)?.readOnly === 'boolean')) return false
      return o.skills === undefined || !!arr(o.skills)?.every((s) => text(obj(s)?.skillId) && typeof obj(s)?.on === 'boolean')
    }
    case 'routine': {
      const r = obj(o.routine)
      if (!r || !text(r.name) || !text(r.prompt) || typeof r.conversationId !== 'string' || (!text(r.agentId) && !p.needs.length)) return false
      // An empty conversation id is the agent's DM. A webhook's secret must never be shown.
      const trigger = obj(r.trigger)
      return trigger ? ['poll', 'webhook', 'quiet'].includes(str(trigger.kind) ?? '') : r.trigger === undefined && !!obj(r.schedule)
    }
    case 'routines': return ['enable', 'disable', 'delete'].includes(str(o.action) ?? '') && list(o.ids) && !!arr(o.ids)?.length && list(o.names) && arr(o.names)?.length === arr(o.ids)?.length
    case 'archive': return list(o.agentIds) && !!arr(o.agentIds)?.length && list(o.names) && arr(o.names)?.length === arr(o.agentIds)?.length
    case 'channel': return text(o.name) && list(o.members)
    case 'team': return !!arr(o.agents)?.length && !!arr(o.agents)?.every(AgentDraft.supports) && (!o.channel || text(obj(o.channel)?.name))
    default: return false
  }
}

export function adminCard(p: Proposal): boolean {
  return ['agent', 'team', 'archive'].includes(p.kind)
}

export function target(p: Proposal): string {
  const o = p.raw
  const routine = obj(o.routine)
  switch (p.kind) {
    case 'agent': return 'agent:' + o.agentId
    case 'routine': return 'routine:' + (o.replaces || ((routine?.agentId || p.needs[0] || '') + ':' + str(routine?.name)?.toLowerCase()))
    case 'routines': return 'routines:' + o.action + ':' + strings(o.ids).sort().join(',')
    case 'archive': return 'archive:' + strings(o.agentIds).sort().join(',')
    case 'channel': return 'channel:' + o.name
    case 'team': return 'team:' + (obj(o.channel)?.name ?? arr(o.agents)?.map((a) => str(obj(a)?.name)?.toLowerCase()).sort().join(','))
    default: return ''
  }
}

export function replacedCards(message: Message, others: Iterable<Message>): Set<string> {
  const targets = new Set<string>()
  for (const m of others) {
    if (m.conversationId !== message.conversationId || m.at <= message.at || !m.run) continue
    if (m.run.agentDraft) targets.add('draft')
    for (const p of m.run.proposals) if (supported(p)) targets.add(target(p))
  }
  return targets
}

export function sameCard(p: Proposal, other: Proposal | undefined): boolean {
  return !!other && (p.id || other.id ? p.id === other.id : !!target(p) && target(p) === target(other))
}

export function keepSettled(message: Message, prior: Message | undefined): Message {
  const run = message.run
  if (!run || !prior?.run || prior.conversationId !== message.conversationId) return message
  const previous = prior.run
  const proposals = run.proposals.map((p, i) => {
    const old = previous.proposals[i]
    return old?.state && (!p.state || old.state === 'undone') && sameCard(p, old) ? old : p
  })
  const old = previous.agentDraft
  const draft = run.agentDraft
  const keep = old?.state && draft && (!draft.state || old.state === 'undone') &&
    (old.id || draft.id ? old.id === draft.id : old.name === draft.name)
  if (!keep && proposals.every((p, i) => p === run.proposals[i])) return message
  return message.copy({ run: run.copy({ proposals, agentDraft: keep ? old : draft }) })
}

export function cardKey(id: string, index: number, card: Proposal): string {
  return JSON.stringify([id, index, card.id ?? target(card)])
}

export function forwardedCards(items: InboxProposal[], messages: ReadonlyMap<string, Message>): InboxProposal[] {
  const seen = new Set<string>()
  return items.filter((item) => {
    const key = item.id + ':' + item.index
    if (seen.has(key) || item.proposal.state) return false
    seen.add(key)
    const current = messages.get(item.id)?.run?.proposals[item.index]
    return !current || (!current.state && sameCard(current, item.proposal))
  })
}

export type SingleAction = 'applyProposal' | 'dismissProposal' | 'undoProposal'
export type BatchAction = 'applyProposals' | 'dismissProposals' | 'undoProposals'
export type BatchResult = {
  applied: number[]
  failed: { index: number; error: string }[]
  forwarded: number[]
  draft?: { agentId?: string; error?: string }
}

export function batchResult(value: JSON): BatchResult | null {
  const o = obj(value)
  if (!o || !Array.isArray(o.applied) || !Array.isArray(o.failed) || !Array.isArray(o.forwarded)) return null
  const indexOf = (item: JSON): number => num(obj(item)?.index) ?? -1
  const valid = (i: number): boolean => Number.isSafeInteger(i) && i >= 0
  const applied = o.applied.map(indexOf)
  const failed = o.failed.map((f) => ({ index: indexOf(f), error: str(obj(f)?.error) ?? '' }))
  const forwarded = o.forwarded.map((v) => num(v) ?? -1)
  if (!applied.every(valid) || !forwarded.every(valid) || failed.some((f) => !valid(f.index) || !f.error)) return null
  const draft = obj(o.draft)
  if (o.draft != null && (!draft || (draft.error != null && !str(draft.error)) || (draft.agentId != null && !str(draft.agentId)))) return null
  return { applied, failed, forwarded, ...(draft ? { draft: { agentId: str(draft.agentId), error: str(draft.error) } } : {}) }
}

// applyProposal reports a successful forward through its error channel. Other refusals,
// including transport failures, must stay visible as errors and leave the card retryable.
export function wasForwarded(why: string): boolean {
  return ['Só um admin aplica isso: os admins foram avisados.', 'Only an admin can apply this: the admins were told.',
    'Bunu yalnızca bir yönetici uygulayabilir: yöneticilere haber verildi.'].includes(why.trim())
}

export function requirements(p: Proposal, message: Message, names: string[]): { wait: string[]; missing: string[] } {
  const wait: string[] = []
  const missing: string[] = []
  const draft = message.run?.agentDraft
  const teams = message.run?.proposals.filter((q) => q.kind === 'team') ?? []
  for (const wanted of p.needs) {
    const same = (name: string | undefined) => name?.toLowerCase() === wanted.toLowerCase()
    const matches = teams.filter((q) => arr(q.raw.agents)?.some((a) => same(str(obj(a)?.name))))
    const own = draft && same(draft.name)
    if ((own && draft.state === 'created' && draft.agentId) || matches.some((q) => q.state === 'applied')) continue
    if ((own && !draft.state) || matches.some((q) => !q.state)) wait.push(wanted)
    else if (names.filter(same).length !== 1) missing.push(wanted)
  }
  return { wait, missing }
}
