// Asking a team agent to resolve a wiki finding. The pages stay in the wiki and the finding stays
// on the card until the next review sees that the pages actually changed. An agent's word alone
// never closes a finding.
import { L } from '../shared/lang'
import { isTeam, wikiAccess, type Agent, type Settings, type WikiFinding } from '../shared/types'
import { pageKey, type Wiki } from './wiki'

// git findings are sync failures with credentials, host keys or repository setup. A person handles
// those; the eight others can be handed to an agent who can write the wiki.
export const HANDOFF_KINDS = ['broken', 'missing', 'orphan', 'contradiction', 'stale', 'duplicate', 'link', 'log'] as const
export type HandoffKind = (typeof HANDOFF_KINDS)[number]
export const canHandoff = (kind: WikiFinding['kind']): boolean => (HANDOFF_KINDS as readonly string[]).includes(kind)

// The exact English names, as the agent's tool list names them (Portuguese aliases stay in
// src/shared/tool-aliases.ts).
export const HANDOFF_TOOLS = { index: 'wiki_index', search: 'wiki_search', read: 'wiki_read', write: 'wiki_write', edit: 'wiki_edit', done: 'wiki_finding_done' } as const

export function findingPages(f: WikiFinding): string[] {
  return [...new Set([...f.pages, ...(f.name ? [f.name] : [])].filter((p) => !!p && p.trim()))]
}

export interface WriterCandidate {
  agentId: string
  name: string
  handle: string
  ok: boolean
  reason?: string
  manager?: boolean // the Settings > Wiki default pick
  last?: boolean // the last agent used for any handoff in this workspace
}

const held = (pages: string[], hidden: (agentId: string) => Set<string>, agentId: string): boolean => {
  const keys = hidden(agentId)
  return pages.some((p) => keys.has(pageKey(p)))
}

// Who can take it, in the order the picker shows them: the manager's default, then the last used,
// then everyone else. A refusal names the reason on the card instead of leaving a dead button.
export function writerCandidates(
  agents: readonly Agent[],
  pages: string[],
  hidden: (agentId: string) => Set<string>,
  managerId?: string | null,
  lastId?: string | null
): WriterCandidate[] {
  return agents
    .map((a) => {
      const reason = a.kind === 'tuca'
        ? L('core.wikiHandoff.notATeamAgent')
        : a.archived
          ? L('core.wikiHandoff.agentIsArchived')
          : wikiAccess(a) !== 'read_write'
            ? L('core.wikiHandoff.agentCannotWrite')
            : held(pages, hidden, a.id)
              ? L('core.wikiHandoff.pageIsHeld')
              : undefined
      return { agentId: a.id, name: a.name, handle: a.handle, ok: !reason, ...(reason ? { reason } : {}) }
    })
    .sort((a, b) => rank(a, managerId, lastId) - rank(b, managerId, lastId) || a.name.localeCompare(b.name))
    .map((c) => ({ ...c, ...(managerId === c.agentId ? { manager: true } : {}), ...(lastId === c.agentId && managerId !== c.agentId ? { last: true } : {}) }))
}

const rank = (c: WriterCandidate, managerId?: string | null, lastId?: string | null): number =>
  c.agentId === managerId ? 0 : c.agentId === lastId ? 1 : c.ok ? 2 : 3

export function defaultWriterId(agents: readonly Agent[], settings: Pick<Settings, 'wikiManager'>, lastId?: string | null): string | undefined {
  const chosen = settings.wikiManager ?? lastId
  const agent = agents.find((a) => a.id === chosen)
  return agent && isTeam(agent) && wikiAccess(agent) === 'read_write' ? agent.id : undefined
}

export interface TaskOptions {
  handle: string
  change?: boolean
}

const KIND_LABEL: Record<HandoffKind, () => string> = {
  broken: () => L('core.wikiHandoff.kind.broken'),
  missing: () => L('core.wikiHandoff.kind.missing'),
  orphan: () => L('core.wikiHandoff.kind.orphan'),
  contradiction: () => L('core.wikiHandoff.kind.contradiction'),
  stale: () => L('core.wikiHandoff.kind.stale'),
  duplicate: () => L('core.wikiHandoff.kind.duplicate'),
  link: () => L('core.wikiHandoff.kind.link'),
  log: () => L('core.wikiHandoff.kind.log')
}

const instruction: Record<HandoffKind, (tools: string) => string> = {
  broken: (t) => L('core.wikiHandoff.doBroken', { tools: t }),
  missing: (t) => L('core.wikiHandoff.doMissing', { tools: t }),
  orphan: (t) => L('core.wikiHandoff.doOrphan', { tools: t }),
  contradiction: (t) => L('core.wikiHandoff.doContradiction', { tools: t }),
  stale: (t) => L('core.wikiHandoff.doStale', { tools: t }),
  duplicate: (t) => L('core.wikiHandoff.doDuplicate', { tools: t }),
  link: (t) => L('core.wikiHandoff.doLink', { tools: t }),
  log: (t) => L('core.wikiHandoff.doLog', { tools: t })
}

// The message the agent receives. The finding and its pages are named, the tool names are English,
// and the last two lines are the same for every kind: one line of report, and no claim of resolution.
export function buildHandoffTask(f: WikiFinding, o: TaskOptions): string {
  const t = `${HANDOFF_TOOLS.index}, ${HANDOFF_TOOLS.search}, ${HANDOFF_TOOLS.read}, ${HANDOFF_TOOLS.write}, ${HANDOFF_TOOLS.edit}`
  const pages = findingPages(f)
  return [
    L('core.wikiHandoff.askedToResolve', { handle: o.handle }),
    L('core.wikiHandoff.findingId', { id: f.id }),
    L('core.wikiHandoff.finding', { kind: KIND_LABEL[f.kind as HandoffKind](), text: f.text, pages: pages.join(', ') }),
    instruction[f.kind as HandoffKind](t),
    ...(o.change && f.change ? [L('core.wikiHandoff.changeWaiting', { ops: JSON.stringify(f.change.ops) })] : []),
    L('core.wikiHandoff.reportLine'),
    L('core.wikiHandoff.notResolved'),
    L('core.wikiHandoff.callWhenDone', { tool: HANDOFF_TOOLS.done, id: f.id })
  ].join('\n\n')
}

// The agent's own way to close a finding it was asked to resolve. The person's admin RPC is not
// used here: this checks the assignment and the agent's rights again at the moment of the call.
export function resolveFindingHandoff(
  wiki: Pick<Wiki, 'finding' | 'findingKey' | 'findingState' | 'asked' | 'resolveFinding'>,
  agent: Agent,
  id: string | undefined
): { text: string; error?: boolean; step: { label: string; detail: string } } {
  const step = { label: L('core.wikiHandoff.markingFindingDone'), detail: id ?? '' }
  if (!id) return { text: L('core.wikiHandoff.missingFindingId'), error: true, step }
  const key = wiki.findingKey(id)
  if (!key) return { text: L('core.wikiHandoff.findingNotAvailable'), error: true, step }
  if (wiki.findingState(id) !== 'open') return { text: L('core.wikiHandoff.findingNotOpen'), error: true, step }
  const f = wiki.finding(id)
  if (!f || !canHandoff(f.kind)) return { text: L('core.wikiHandoff.findingNotAvailable'), error: true, step }
  const asked = wiki.asked(key)
  if (!asked) return { text: L('core.wikiHandoff.findingNotAssigned'), error: true, step }
  if (asked.agentId !== agent.id) return { text: L('core.wikiHandoff.findingNotYours'), error: true, step }
  if (!isTeam(agent) || agent.archived || agent.kind === 'tuca' || wikiAccess(agent) !== 'read_write') return { text: L('core.wikiHandoff.agentCannotWrite'), error: true, step }
  if (f.change && (f.change.state === 'pending' || f.change.state === 'conflict')) return { text: L('core.wikiHandoff.changeBlocksDone'), error: true, step }
  wiki.resolveFinding(id)
  return { text: L('core.wikiHandoff.findingDone', { id }), step }
}
