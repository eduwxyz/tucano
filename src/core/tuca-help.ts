// What the Tuca has besides building agents: a look at how the workspace is doing (workspace_state),
// and proposals for what already exists (an agent's change, a routine, a channel). A proposal is a
// card, like his new agents: applied when his reply ends, with Desfazer, unless it grants access or
// that's turned off (src/core/tuca-apply.ts); then nothing changes until the person applies it.
// With workspace_state he sees settings, statuses and error messages, never what was said in a conversation
// (of the conversations he reads only what comes back from the requests he made: src/core/delegations.ts).
import { L } from '../shared/lang'
import { safeLimit } from '../shared/limits'
import { usedShare } from '../shared/limits'
import { RECOMMENDED_INSTRUCTION_LENGTH } from '../shared/instructions'
import { channelName, describeSchedule, reservesOf, cleanTimes, dateAt, ENGINES, MAX_TIMES, modelInfo, nextRun, timesOf, validTime, skillAgentsFor, lastFollower, lastFollowerError, type RoutinesAction, type Schedule, type Agent, type AgentChanges, type AgentColor, type Approval, type Connector, type Conversation, type Effort, type GrantLevel, type LentFolder, type MembersChange, type Routine, type RoutineInput, type Settings, type Skill, type SkillAssignment, type Proposal, type AgentDraft, proposalsOf } from '../shared/types'
import type { ToolDef } from './gateway'
import { channelEditError } from './people'
import { dateArg } from './routines'

const EFFORTS: Effort[] = ['low', 'medium', 'high', 'xhigh']
const AGENT_COLORS: AgentColor[] = ['sky', 'indigo', 'violet', 'rose', 'amber', 'green', 'teal', 'graphite']
const DAY = 24 * 3_600_000

// ---------- workspace_state ----------

// The areas workspace_state can be asked for, in English: the enum is in the model's prompt, and a
// Portuguese enum in an English workspace teaches the model Portuguese words for the app. The names
// that came before them keep working, so a memory or a prompt that already says "agentes" resolves.
const AREAS = ['all', 'harnesses', 'connectors', 'agents', 'routines', 'failures'] as const
type Area = (typeof AREAS)[number]
const AREA_ALIASES: Record<string, Area> = {
  tudo: 'all',
  motores: 'harnesses',
  conectores: 'connectors',
  agentes: 'agents',
  rotinas: 'routines',
  falhas: 'failures'
}

export const WORKSPACE_STATE: ToolDef = {
  name: 'workspace_state',
  get description() {
    return L('core.tucaHelp.showsHowThisWorkspaceIsDoing')
  },
  get inputSchema() {
    return { type: 'object' as const, properties: { area: { type: 'string', enum: [...AREAS] } } }
  }
}

// ---------- propose_feedback ----------

export const FEEDBACK_MAX = 5_000 // what the "Enviar feedback" window takes (core/feedback.ts)

export const PROPOSE_FEEDBACK: ToolDef = {
  name: 'propose_feedback',
  get description() {
    return L('core.tucaHelp.writesFeedbackForThePeople')
  },
  get inputSchema() {
    return { type: 'object' as const, properties: { kind: { type: 'string', enum: ['bug', 'idea', 'other'] }, text: { type: 'string' } }, required: ['kind', 'text'] }
  }
}

export function feedbackFrom(args: Record<string, unknown>): { draft?: { kind: 'bug' | 'idea' | 'other'; message: string }; error?: string } {
  const kind = args['kind'] === 'idea' || args['kind'] === 'other' ? args['kind'] : 'bug'
  const message = typeof args['text'] === 'string' ? args['text'].trim() : ''
  if (!message) return { error: L('core.tucaHelp.writeTheFeedbackInTexto') }
  return { draft: { kind, message: message.slice(0, FEEDBACK_MAX) } }
}

export interface StateInput {
  settings: Settings
  connectors: Connector[]
  agents: Agent[] // the team, archived ones too (said so)
  conversations: Conversation[]
  routines: Routine[]
  approvals: Approval[]
  failures: { agentId: string; conversationId: string; at: number; status: string; error?: string }[]
  lastRun: (r: Routine) => { status?: string; error?: string } | undefined // the routine's last reply, how it ended
  now: number
}

const when = (at: number | undefined, now: number): string => {
  if (!at) return L('core.tucaHelp.never')
  const d = new Date(at)
  const ago = now - at
  const rel = ago >= 0 ? (ago < 3_600_000 ? L('core.tucaHelp.maxMinAgo', { max: Math.max(1, Math.round(ago / 60_000)) }) : ago < DAY ? L('core.tucaHelp.roundHAgo', { round: Math.round(ago / 3_600_000) }) : L('core.tucaHelp.roundDaysAgo', { round: Math.round(ago / DAY) })) : ''
  return `${d.toISOString().slice(0, 16).replace('T', ' ')}${rel ? ` (${rel})` : ''}`
}

export function workspaceState(area: unknown, x: StateInput): string {
  const asked = String(area ?? '')
  const want = (AREAS as readonly string[]).includes(asked) ? (asked as Area) : (AREA_ALIASES[asked] ?? 'all')
  const show = (a: Area): boolean => want === 'all' || want === a
  const s = x.settings
  const agentName = (id: string): string => x.agents.find((a) => a.id === id)?.name ?? (id === 'router' ? 'router' : L('core.tucaHelp.removedAgent'))
  const where = (id: string): string => {
    const c = x.conversations.find((c) => c.id === id)
    return !c ? L('core.tucaHelp.removedConversation') : c.kind === 'dm' ? L('core.tucaHelp.dmWithAgentname', { agentName: agentName(c.name) }) : `#${c.name}`
  }
  const out: string[] = [
    `${L('core.tucaHelp.workspace')}: ${s.workspaceLabel || s.workspaceName}${s.paused ? L('core.tucaHelp.pausedNoAgentStartsWorking') : ''}${s.quietHours ? L('core.tucaHelp.quietHoursFromTo', { from: s.quietHours.from, to: s.quietHours.to }) : ''}`
  ]
  if (show('harnesses')) {
    const lines = (Object.keys(s.engines) as (keyof typeof ENGINES)[]).map((e) => {
      const st = s.engines[e]
      const state = st.off ? L('core.tucaHelp.turnedOffInTheIntroduction') : !st.installed ? L('core.tucaHelp.notInstalled') : st.loggedIn ? L('core.tucaHelp.ready', { hasAccount: !!st.account, account: st.account }) : L('core.tucaHelp.installedNotSignedIn')
      return `- ${ENGINES[e].label}: ${state}${st.version ? ` · v${st.version}` : ''}${st.route === 'gateway' ? L('core.tucaHelp.throughGatewayGateway', { gateway: st.gateway ?? '' }) : ''}${st.warning ? ` · ${st.warning}` : ''}`
    })
    const accounts = (s.accounts ?? []).map((a) => `- ${a.name} (${ENGINES[a.engine].label}): ${a.loggedIn ? L('core.tucaHelp.signedIn') : L('core.tucaHelp.notSignedIn')}`)
    out.push(`## ${L('core.tucaHelp.harnesses')}\n${lines.join('\n')}${accounts.length ? `\n${L('core.tucaHelp.extraAccounts')}:\n${accounts.join('\n')}` : ''}\n${L('core.tucaHelp.router')}: ${s.routerModel} · ${L('core.tucaHelp.memory')}: ${s.memoryModel} (${s.memoryLearning}) · ${L('core.tucaHelp.agentsDefaultReserve')}: ${s.defaultFallbackModel ? reserveName(s.defaultFallbackModel) : L('core.tucaHelp.noneSettingsModels')}`)
  }
  if (show('connectors')) {
    const status: Record<Connector['status'], string> = { connected: L('core.tucaHelp.connected'), connecting: L('core.tucaHelp.connecting'), needs_auth: L('core.tucaHelp.needsSignIn'), error: L('core.tucaHelp.error'), disconnected: L('core.tucaHelp.disconnected') }
    const lines = x.connectors.map((c) => `- ${c.name}: ${status[c.status]}${c.error ? ` · ${c.error}` : ''}`)
    out.push(`## ${L('core.tucaHelp.connectors')}\n${lines.join('\n') || L('core.tucaHelp.noneAdded')}`)
  }
  if (show('agents')) {
    const lines = x.agents.filter((a) => !a.deleted).map((a) => {
      const m = modelInfo(a.modelId)
      const grants = Object.entries(a.grants).map(([id, g]) => `${x.connectors.find((c) => c.id === id)?.name ?? id} (${g === 'read_write' ? L('core.tucaHelp.write') : g === 'read' ? L('core.tucaHelp.read') : g})`)
      // With no monthly limit (0) there is no month to be a percentage of: say so, rather than "0%".
      const share = usedShare(a.used, a.limit)
      const pct = share === undefined ? undefined : Math.round(share * 100)
      const pending = x.approvals.filter((p) => p.agentId === a.id && p.state === 'pending').length
      return `- ${a.name} (@${a.handle}${a.role ? `, ${a.role}` : ''})${a.archived ? L('core.tucaHelp.archived') : ''}: ${m ? `${ENGINES[m.engine].label} · ${m.label}` : a.modelId} · ${L('core.tucaHelp.effort')} ${a.effort} · ${pct === undefined ? L('core.tucaHelp.noMonthlyLimit') : L('core.tucaHelp.pctOfTheMonthsLimit', { pct })}${pct !== undefined && pct >= 100 ? L('core.tucaHelp.usedUp') : ''} · ${grants.length ? grants.join(', ') : L('core.tucaHelp.noConnectors')} · ${a.web !== false ? 'web' : L('core.tucaHelp.noWeb')}${a.computer ? ` · ${a.computerKind === 'mac' ? L('core.tucaHelp.thisComputer') : 'Docker'}` : ''}${a.browser ? L('core.tucaHelp.browser') : ''}${a.fallbackModelId ? ` · ${L('core.tucaHelp.reserve')} ${reservesOf(a).map((r) => reserveName(r.modelId)).join(' → ')}` : ''}${pending ? L('core.tucaHelp.pendingApprovalSWaiting', { pending }) : ''}`
    })
    out.push(`## ${L('core.tucaHelp.agents')}\n${lines.join('\n') || L('core.tucaHelp.noneYet')}`)
  }
  if (show('routines')) {
    const lines = x.routines.map((r) => {
      const last = x.lastRun(r)
      const t = r.trigger
      const kind = t?.kind === 'webhook' ? (t.outside ? L('core.tucaHelp.callWebhookOnThisComputer') : L('core.tucaHelp.localCallWebhook')) : t?.kind === 'quiet' ? L('core.tucaHelp.whenQuietForMinutes', { minutes: t.minutes }) : t?.kind === 'poll' ? L('core.tucaHelp.whenSomethingNewShowsInName', { name: x.connectors.find((c) => c.id === t.connectorId)?.name ?? t.connectorId, tool: t.tool, everyMinutes: t.everyMinutes }) : `${r.schedule.date ?? (r.schedule.monthDay !== undefined ? L('core.tucaHelp.dayMonthdayOfEveryMonth', { monthDay: r.schedule.monthDay }) : r.schedule.days.join(','))} ${(r.schedule.date === undefined && !r.schedule.once ? timesOf(r.schedule) : [r.schedule.time]).join(', ')}${r.schedule.once ? L('core.tucaHelp.once') : ''}`
      return `- ${r.name} (${agentName(r.agentId)}, ${where(r.conversationId)}): ${r.enabled ? L('core.tucaHelp.on') : L('core.tucaHelp.off')} · ${kind} · ${L('core.tucaHelp.next')} ${r.enabled && r.nextAt ? when(r.nextAt, x.now) : '—'} · ${L('core.tucaHelp.last')} ${when(r.lastAt, x.now)}${last?.status ? ` (${last.status}${last.error ? `: ${last.error}` : ''})` : ''}${t?.kind === 'poll' && t.error ? L('core.tucaHelp.checkErrorError', { error: t.error }) : ''}`
    })
    out.push(`## ${L('core.tucaHelp.routines')}\n${lines.join('\n') || L('core.tucaHelp.none')}`)
  }
  if (show('failures')) {
    const lines = x.failures.map((f) => `- ${when(f.at, x.now)} · ${agentName(f.agentId)} · ${where(f.conversationId)} · ${f.status}${f.error ? `: ${f.error}` : ''}`)
    out.push(`## ${L('core.tucaHelp.repliesThatFailed7Days')}\n${lines.join('\n') || L('core.tucaHelp.none')}`)
  }
  return out.join('\n\n')
}

// ---------- proposals ----------

const reasonProp = () => ({ reason: { type: 'string', description: L('core.tucaHelp.whyInOneSentenceItShowsOn') } })
const agentProp = () => ({ agent: { type: 'string', description: L('core.tucaHelp.agentsHandle') } })
// propose_routine and propose_channel may also name an agent proposed just before, in the same reply.
const agentOrNewProp = () => ({ agent: { type: 'string', description: L('core.tucaHelp.agentsHandleOrTheNameOfAn') } })

export const PROPOSE_AGENT_CHANGE: ToolDef = {
  name: 'propose_agent_change',
  get description() {
    return L('core.tucaHelp.proposesChangingAnAgentThat')
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: {
        ...agentProp(),
        name: { type: 'string' },
        handle: { type: 'string', description: L('core.tucaHelp.newFreeHandleNotAnArchived') },
        role: { type: 'string' },
        color: { type: 'string', enum: AGENT_COLORS, description: L('core.tucaHelp.itsColorInTheList') },
        instructions: { type: 'string', description: L('core.tucaHelp.newInstructionsWhole', { recommendedInstructionLength: RECOMMENDED_INSTRUCTION_LENGTH.toLocaleString('pt-BR'), recommendedInstructionLength2: RECOMMENDED_INSTRUCTION_LENGTH.toLocaleString('en-US') }) },
        model: { type: 'string', description: L('core.tucaHelp.idOfAModelFromTheModelsYou') },
        effort: { type: 'string', enum: EFFORTS },
        reserve_model: { type: 'string', description: L('core.tucaHelp.reserveModelWhenTheMainOne') },
        web: { type: 'boolean' },
        connectors: {
          type: 'array',
          description: L('core.tucaHelp.wholeListOfConnectorsItGets'),
          items: { type: 'object', properties: { connector: { type: 'string' }, level: { type: 'string', enum: ['read', 'write'] } }, required: ['connector'] }
        },
        limit: { type: 'number', description: L('core.tucaHelp.monthsLimitInTokens') },
        computer: {
          type: 'string',
          enum: ['none', 'linux', 'mac'],
          description: L('core.tucaHelp.computerGivesAShellTerminal')
        },
        browser: { type: 'boolean', description: L('core.tucaHelp.browserOfItsOwnThatOpens') },
        folders: {
          type: 'array',
          description: L('core.tucaHelp.foldersOfThePersonsComputer'),
          items: { type: 'object', properties: { path: { type: 'string' }, write: { type: 'boolean' } }, required: ['path'] }
        },
        skills: {
          type: 'array',
          description: L('core.tucaHelp.skillsItStartsOnTrueOrStops'),
          items: { type: 'object', properties: { skill: { type: 'string' }, on: { type: 'boolean' } }, required: ['skill', 'on'] }
        },
        ...reasonProp()
      },
      required: ['agent']
    }
  }
}

export const PROPOSE_ROUTINE: ToolDef = {
  name: 'propose_routine',
  get description() {
    return L('core.tucaHelp.makesAScheduledRoutineFor')
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: {
        replaces: { type: 'string', description: L('core.tucaHelp.idOfARoutineThatExistsChanges') },
        ...agentOrNewProp(),
        name: { type: 'string', description: L('core.tucaHelp.shortEGDailySummary') },
        request: { type: 'string', description: L('core.tucaHelp.whatTheAgentDoesEachTime') },
        where: { type: 'string', description: L('core.tucaHelp.dmTheDmWithTheAgentTheDefault') },
        days: { type: 'array', items: { type: 'number' }, description: L('core.tucaHelp.n0Sunday6SaturdayNotNeeded') },
        time: { type: 'string', description: L('core.tucaHelp.hhMmThisComputersTimeMay') },
        times: { type: 'array', items: { type: 'string' }, description: L('core.tucaHelp.severalTimesOnTheSameDay') },
        date: { type: 'string', description: L('core.tucaHelp.specificDateIso20261117Or') },
        day_of_month: { type: 'number', description: L('core.tucaHelp.n1To31EveryMonthOnThatDay') },
        once: { type: 'boolean', description: L('core.tucaHelp.runsNextTimeThenTurnsOff') },
        off: { type: 'boolean', description: L('core.tucaHelp.trueMadeOrKeptOffWithSubstitui') },
        ...reasonProp()
      }
    }
  }
}

// What exists, read before changing it: the routines (each whole, with its id) and one agent.
export const READ_ROUTINES: ToolDef = {
  name: 'read_routines',
  get description() {
    return L('core.tucaHelp.listsTheRoutinesForEveryone')
  },
  get inputSchema() {
    return { type: 'object' as const, properties: { agent: { type: 'string', description: L('core.tucaHelp.optionalOnlyThisHandles') } } }
  }
}

export const READ_AGENT: ToolDef = {
  name: 'read_agent',
  get description() {
    return L('core.tucaHelp.showsAnAgentAsItIsWholeInstructions')
  },
  get inputSchema() {
    return { type: 'object' as const, properties: { ...agentProp() }, required: ['agent'] }
  }
}

// Routines that exist, deleted or turned on or off at once; agents archived at once.
export const PROPOSE_ROUTINE_ACTION: ToolDef = {
  name: 'propose_routine_action',
  get description() {
    return L('core.tucaHelp.deletesTurnsOnOrOffRoutines')
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: {
        action: { type: 'string', enum: ['delete', 'enable', 'disable'] },
        routines: { type: 'array', items: { type: 'string' }, description: L('core.tucaHelp.ids') },
        ...reasonProp()
      },
      required: ['action', 'routines']
    }
  }
}

export const PROPOSE_ARCHIVE: ToolDef = {
  name: 'propose_archive',
  get description() {
    return L('core.tucaHelp.archivesAgentsSeveralAtOnce')
  },
  get inputSchema() {
    return { type: 'object' as const, properties: { agents: { type: 'array', items: { type: 'string' }, description: L('core.tucaHelp.agentsHandles') }, ...reasonProp() }, required: ['agents'] }
  }
}

export const PROPOSE_CHANNEL: ToolDef = {
  name: 'propose_channel',
  get description() {
    return L('core.tucaHelp.proposesANewChannelWithThe')
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: {
        name: { type: 'string' },
        topic: { type: 'string', description: L('core.tucaHelp.oneLineSayingWhatItIsFor') },
        agents: { type: 'array', items: { type: 'string' }, description: L('core.tucaHelp.agentsHandlesOrTheNameOf') },
        threads: { type: 'boolean', description: L('core.tucaHelp.whetherEachMessageOpensA') },
        ...reasonProp()
      },
      required: ['name', 'agents']
    }
  }
}

// Who is in channels that exist. A delta per channel: the whole member list is never sent.
export const PROPOSE_CHANNEL_MEMBERS: ToolDef = {
  name: 'propose_channel_members',
  get description() {
    return L('core.tucaHelp.addsAndRemovesAgentsInChannels')
  },
  get inputSchema() {
    const handles = { type: 'array', items: { type: 'string' } }
    return {
      type: 'object' as const,
      properties: {
        channels: {
          type: 'array',
          items: { type: 'object', properties: { channel: { type: 'string' }, add: handles, remove: handles }, required: ['channel'] }
        },
        ...reasonProp()
      },
      required: ['channels']
    }
  }
}

// Where the app runs: whether an isolated Linux can be had (Docker is there), and what "mac", right on
// the machine, is there: this Mac, this computer (Windows, Linux), or the server (Tucano Pro, no Docker).
export interface Machine {
  linux: boolean
  here: 'mac' | 'computer' | 'server'
}

export interface ProposalCtx {
  agents: Agent[] // the team, not archived
  conversations: Conversation[]
  // What the person may do with a channel: change who is in it, only read it, or nothing at all (they
  // don't see it). Unset: nothing, so no channel is reached by leaving it out.
  channelAccess?: (c: Conversation) => 'edit' | 'view' | undefined
  connectors: Connector[]
  skills?: Skill[] // active and pending, to resolve a skill asked for by name
  usable: (modelId: string) => boolean
  folder?: (path: string) => { path?: string; error?: string } // a folder asked for, checked as lending it: its real path
  machine?: Machine // which computers exist where the app runs; without it, both kinds can be asked for
  pending?: string[] // names of the agents proposed earlier in this same reply (a new-agent card, a team): not made yet
  routines?: Routine[] // the routines the person sees: what replaces and propose_routine_action name, and what a new one would repeat
  everyone?: Pick<Agent, 'id' | 'handle' | 'archived'>[] // every agent there is (archived, deleted and the Tuca too): whose @handle is taken
  renames?: { agentId: string; to: string }[] // the @handle changes proposed earlier in this same reply, in order: they go in before this one
}

// ---------- reading what exists ----------

export interface ReadCtx {
  agents: Agent[] // the agents the person sees: archived ones and the Tuca too
  routines: Routine[] // the routines the person sees
  conversations: Conversation[]
  connectors: Connector[]
  skills: Skill[]
}

const byHandle = (agents: Agent[], raw: unknown): Agent | undefined => {
  const h = String(raw ?? '').trim().replace(/^@/, '').toLowerCase()
  return h ? (agents.find((a) => a.handle.toLowerCase() === h) ?? agents.find((a) => a.name.toLowerCase() === h)) : undefined
}

// One routine as read_routines shows it: the same words propose_routine takes, and the request whole.
function routineView(r: Routine, x: ReadCtx): Record<string, unknown> {
  const a = x.agents.find((y) => y.id === r.agentId)
  const c = x.conversations.find((y) => y.id === r.conversationId)
  const t = r.trigger
  const times = timesOf(r.schedule)
  const at = times.length > 1 ? { times } : { time: r.schedule.time }
  const rule: Record<string, unknown> = t
    ? { gatilho: t.kind === 'webhook' ? 'webhook' : t.kind === 'quiet' ? L('core.tucaHelp.whenQuietForMinutes', { minutes: t.minutes }) : `${x.connectors.find((k) => k.id === t.connectorId)?.name ?? t.connectorId} · ${t.tool}, ${L('core.tucaHelp.everyEveryminutesMin', { everyMinutes: t.everyMinutes })}` }
    : r.schedule.date !== undefined
      ? { date: r.schedule.date, time: r.schedule.time }
      : r.schedule.monthDay !== undefined
        ? { day_of_month: r.schedule.monthDay, ...at }
        : { days: r.schedule.days, ...at, ...(r.schedule.once ? { once: true } : {}) }
  return {
    id: r.id,
    name: r.name,
    agent: a ? `@${a.handle}` : null,
    ...(a ? { agent_name: a.name } : {}),
    ...(a?.archived ? { agent_archived: true } : {}),
    where: c?.kind === 'channel' ? `#${c.name}` : 'dm',
    enabled: r.enabled,
    ...rule,
    ...(t ? {} : { when: describeSchedule(r.schedule) }),
    ...(r.enabled && r.nextAt ? { next_run: new Date(r.nextAt).toISOString().slice(0, 16).replace('T', ' ') } : {}),
    request: r.prompt
  }
}

// read_routines: every routine the person sees, or one agent's, each whole.
export function readRoutines(args: Record<string, unknown>, x: ReadCtx): { text: string; error?: boolean } {
  const asked = typeof args['agent'] === 'string' && args['agent'].trim() ? args['agent'] : undefined
  const agent = asked ? byHandle(x.agents, asked) : undefined
  if (asked && !agent) return { text: unknownAgent(asked), error: true }
  const list = x.routines.filter((r) => !agent || r.agentId === agent.id).sort((a, b) => a.agentId.localeCompare(b.agentId) || a.name.localeCompare(b.name) || a.createdAt - b.createdAt)
  if (!list.length) return { text: agent ? L('core.tucaHelp.nameHasNoRoutines', { name: agent.name }) : L('core.tucaHelp.thereAreNoRoutines') }
  const head = L('core.tucaHelp.listcountRoutinesToChange', { listCount: list.length, hasAgent: !!agent, name: agent ? agent.name : undefined })
  return { text: `${head}
${JSON.stringify(list.map((r) => routineView(r, x)), null, 2)}` }
}

// read_agent: one agent as it is now, its instructions whole.
export function readAgent(args: Record<string, unknown>, x: ReadCtx): { text: string; error?: boolean } {
  const a = byHandle(x.agents, args['agent'])
  if (!a || a.deleted) return { text: unknownAgent(args['agent']), error: true }
  const mine = x.skills.filter((k) => k.state === 'active' && k.agents.includes(a.id)).map((k) => k.name)
  const all = x.skills.filter((k) => k.state === 'active' && k.agents.length === 0).map((k) => k.name)
  const boss = a.reportsTo ? x.agents.find((y) => y.id === a.reportsTo) : undefined
  const view = {
    id: a.id,
    name: a.name,
    handle: `@${a.handle}`,
    role: a.role,
    color: a.color,
    archived: a.archived,
    ...(a.kind === 'tuca' ? { tuca: true } : {}),
    model: a.modelId,
    reserve_model: reservesOf(a).map((r) => r.modelId)[0] ?? null,
    ...(reservesOf(a).length > 1 ? { more_reserves: reservesOf(a).slice(1).map((r) => r.modelId) } : {}),
    effort: a.effort,
    limit: a.limit,
    web: a.web !== false,
    computer: !a.computer ? 'none' : a.computerKind === 'mac' ? 'mac' : 'linux',
    browser: !!a.browser,
    folders: (a.folders ?? []).map((f) => ({ path: f.path, write: !f.readOnly })),
    connectors: Object.entries(a.grants).map(([id, g]) => ({ connector: x.connectors.find((c) => c.id === id)?.name ?? id, level: g === 'read_write' ? 'write' : 'read' })),
    skills: mine,
    ...(all.length ? { team_wide_skills: all } : {}),
    channels: x.conversations.filter((c) => c.kind === 'channel' && c.members.includes(a.id)).map((c) => `#${c.name}`),
    ...(boss ? { reports_to: `@${boss.handle}` } : {}),
    routines: x.routines.filter((r) => r.agentId === a.id).length,
    instructions: a.instructions
  }
  return {
    text: `${L('core.tucaHelp.toChangeTheInstructionsStart')}
${JSON.stringify(view, null, 2)}`
  }
}

// An @handle as the agent page takes it: lowercase letters, numbers, - and _ (accents and spaces turned into those).
export const HANDLE = /^[a-z0-9][a-z0-9_-]{1,31}$/
export const cleanHandle = (raw: string): string =>
  raw
    .trim()
    .replace(/^@/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '')

const text = (args: Record<string, unknown>, k: string, max: number): string => (typeof args[k] === 'string' ? (args[k] as string).trim().slice(0, max) : '')
const instructionsText = (args: Record<string, unknown>): string => (typeof args['instructions'] === 'string' ? (args['instructions'] as string) : '')
const findAgent = (ctx: ProposalCtx, raw: unknown): Agent | undefined => {
  const h = String(raw ?? '').trim().replace(/^@/, '').toLowerCase()
  return ctx.agents.find((a) => a.handle.toLowerCase() === h) ?? ctx.agents.find((a) => a.name.toLowerCase() === h)
}
// An agent proposed earlier in this reply, by name: it exists once its card is applied.
const pendingAgent = (ctx: ProposalCtx, raw: unknown): string | undefined => {
  const h = String(raw ?? '').trim().replace(/^@/, '').toLowerCase()
  return ctx.pending?.find((n) => n.toLowerCase() === h || n.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '-') === h)
}
const unknownAgent = (raw: unknown): string => L('core.tucaHelp.theresNoAgentRawUseAHandle', { raw: String(raw ?? '') })

function grantsFrom(raw: unknown, connectors: Connector[]): { grants?: Record<string, GrantLevel>; error?: string } {
  const grants: Record<string, GrantLevel> = {}
  const unknown: string[] = []
  for (const c of Array.isArray(raw) ? (raw as unknown[]) : []) {
    const r = (c ?? {}) as Record<string, unknown>
    const wanted = String(r['connector'] ?? '').trim()
    const found = connectors.find((x) => x.name.toLowerCase() === wanted.toLowerCase())
    if (!found) unknown.push(wanted)
    else grants[found.id] = r['level'] === 'write' ? 'read_write' : 'read'
  }
  if (unknown.length) return { error: L('core.tucaHelp.theresNoConnectorUnknown', { unknown: unknown.map((u) => `"${u}"`).join(', ') }) }
  return { grants }
}

// The agents a reply proposed so far that don't exist yet: its new-agent card, and its teams'.
export function pendingAgents(run: { agentDraft?: AgentDraft; proposal?: Proposal; proposals?: Proposal[] } | undefined): string[] {
  const teams = proposalsOf(run).flatMap((p) => (p.kind === 'team' && !p.state ? p.agents.map((a) => a.name) : []))
  return [...(run?.agentDraft && !run.agentDraft.state ? [run.agentDraft.name] : []), ...teams]
}

// The computer, browser and folders asked for on propose_agent_change: only what differs from now.
function accessFrom(agent: Agent, args: Record<string, unknown>, ctx: ProposalCtx): { changes: AgentChanges; error?: string } {
  const changes: AgentChanges = {}
  const pc = text(args, 'computer', 10).toLowerCase()
  if (pc && !['none', 'linux', 'mac'].includes(pc)) return { changes, error: L('core.tucaHelp.computadorNenhumLinuxOrMac') }
  const wantKind = pc === 'linux' || pc === 'mac' ? pc : undefined
  const noLinux = ctx.machine && !ctx.machine.linux
  if (wantKind === 'linux' && noLinux)
    return {
      changes,
      error:
        ctx.machine!.here === 'server'
          ? L('core.tucaHelp.thereIsNoIsolatedLinuxHere')
          : L('core.tucaHelp.thereIsNoIsolatedLinuxHere2')
    }
  if (pc === 'none' && agent.computer) changes.computer = false
  if (wantKind) {
    if (!agent.computer) changes.computer = true
    if (wantKind !== (agent.computerKind === 'mac' ? 'mac' : 'linux')) changes.computerKind = wantKind
  }
  if (typeof args['browser'] === 'boolean' && args['browser'] !== !!agent.browser) changes.browser = args['browser']
  if (Array.isArray(args['folders']) && args['folders'].length) {
    // Folders are lent to the isolated Linux (they show in /projetos): right on the machine, the agent already reaches them.
    if (noLinux) return { changes, error: L('core.tucaHelp.foldersCantBeLentHereThey') }
    if ((wantKind ?? (agent.computerKind === 'mac' ? 'mac' : 'linux')) === 'mac') return { changes, error: L('core.tucaHelp.foldersAreLentToTheIsolated') }
    const hasComputer = changes.computer ?? agent.computer
    if (!hasComputer) return { changes, error: L('core.tucaHelp.foldersAreLentToTheAgents') }
    if (!ctx.folder) return { changes, error: L('core.tucaHelp.foldersCantBeAskedForFrom') }
    let next: LentFolder[] = [...(agent.folders ?? [])]
    for (const item of (args['folders'] as unknown[]).slice(0, 10)) {
      const o = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
      const raw = typeof o['path'] === 'string' ? o['path'] : ''
      if (!raw.trim()) return { changes, error: L('core.tucaHelp.eachFolderNeedsItsCaminho') }
      const r = ctx.folder(raw)
      if (!r.path) return { changes, error: r.error ?? L('core.tucaHelp.thatFolderCantBeLent') }
      const readOnly = o['write'] !== true
      const had = next.find((f) => f.path === r.path)
      next = had ? next.map((f) => (f === had ? { ...f, readOnly } : f)) : [...next, { name: folderNameFor(r.path, next.map((f) => f.name)), path: r.path, readOnly }]
    }
    if (JSON.stringify(next) !== JSON.stringify(agent.folders ?? [])) changes.folders = next
  }
  return { changes }
}

// /projetos/<name>, as computer.ts names a lent folder (kept here: this file stays free of node:fs).
function folderNameFor(path: string, taken: string[]): string {
  const base = (path.split(/[\\/]/).filter(Boolean).at(-1) ?? '').toLowerCase().normalize('NFD').replace(/[^a-z0-9._-]+/g, '-').replace(/^[-.]+|-+$/g, '') || 'pasta'
  let name = base
  for (let i = 2; taken.includes(name); i++) name = `${base}-${i}`
  return name
}

// The skills asked for on propose_agent_change: which active skills the agent starts or stops following,
// only those that actually change (the same tick the agent page makes).
function skillsFrom(agent: Agent, args: Record<string, unknown>, ctx: ProposalCtx): { assignments: SkillAssignment[]; error?: string } {
  if (args['skills'] === undefined) return { assignments: [] }
  const everyone = ctx.agents.map((a) => a.id)
  const assignments: SkillAssignment[] = []
  for (const item of (Array.isArray(args['skills']) ? (args['skills'] as unknown[]) : []).slice(0, 50)) {
    const o = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
    const raw = typeof o['skill'] === 'string' ? o['skill'].trim() : ''
    if (!raw) return { assignments, error: L('core.tucaHelp.eachSkillNeedsItsNameInSkill') }
    if (typeof o['on'] !== 'boolean') return { assignments, error: L('core.tucaHelp.eachSkillNeedsOnTrueToFollow') }
    const k = (ctx.skills ?? []).find((s) => s.state === 'active' && (s.name.toLowerCase() === raw.toLowerCase() || s.id === raw))
    if (!k) return { assignments, error: L('core.tucaHelp.theresNoActiveSkillRawUse', { raw }) }
    if (!o['on'] && lastFollower(k, agent.id, everyone)) return { assignments, error: lastFollowerError(agent.name, k.name) }
    const next = skillAgentsFor(k, agent.id, o['on'] as boolean, everyone)
    if (JSON.stringify(next) !== JSON.stringify(k.agents)) assignments.push({ skillId: k.id, on: o['on'] as boolean })
  }
  return { assignments }
}

// A reserve model as the state shows it: its harness and name, and its id to propose with.
const reserveName = (id: string): string => {
  const m = modelInfo(id)
  return m ? `${ENGINES[m.engine].label} · ${m.label} (${id})` : id
}

// A routine by its id, or by its name when only one has it.
function findRoutine(ctx: ProposalCtx, raw: string): Routine | undefined {
  const list = ctx.routines ?? []
  const byId = list.find((r) => r.id === raw)
  if (byId) return byId
  const named = list.filter((r) => r.name.trim().toLowerCase() === raw.trim().toLowerCase())
  return named.length === 1 ? named[0] : undefined
}

// The schedule a propose_routine asks for. With `base` (a routine being changed), what isn't said stays as it was:
// a new time keeps the days, new days keep the times, and a date or a day of the month keeps its time.
function scheduleFrom(args: Record<string, unknown>, base?: Schedule): { schedule?: Schedule; error?: string } {
  const given = (k: string): boolean => args[k] !== undefined && args[k] !== ''
  const rawDays = Array.isArray(args['days']) ? (args['days'] as unknown[]) : []
  const days = [...new Set(rawDays.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort()
  const on = text(args, 'date', 40) ? dateArg(text(args, 'date', 40)) : undefined
  if (on === null) return { error: L('core.tucaHelp.dateGoesAs20261117Or2026') }
  const askedMonthDay = given('day_of_month') ? Number(args['day_of_month']) : undefined
  if (askedMonthDay !== undefined && !(Number.isInteger(askedMonthDay) && askedMonthDay >= 1 && askedMonthDay <= 31)) return { error: L('core.tucaHelp.dayOfTheMonthGoesFrom1To') }
  // What it keeps from the routine it changes: a date only when no other rule is asked, the same for a day of the month.
  const keep = base && !on && askedMonthDay === undefined && !days.length
  const date = on ?? (keep && base!.date !== undefined ? { date: base!.date } : undefined)
  const monthDay = askedMonthDay ?? (keep && base!.date === undefined ? base!.monthDay : undefined)
  const weekDays = days.length ? days : base && !on && askedMonthDay === undefined && base.date === undefined && base.monthDay === undefined ? base.days : []
  if (!date && monthDay === undefined && !weekDays.length) return { error: L('core.tucaHelp.pickAtLeastOneDay0Sunday') }
  const once = typeof args['once'] === 'boolean' ? args['once'] : !!base?.once && !date && monthDay === undefined
  const several = Array.isArray(args['times']) ? (args['times'] as unknown[]).map((t) => String(t).trim().padStart(5, '0')) : []
  if (several.some((t) => !validTime(t))) return { error: L('core.tucaHelp.eachTimeGoesAsHhMm') }
  const hour = text(args, 'time', 5)
  // The times it had, when no new one is asked (a date's own time wins).
  const kept = !several.length && !hour && !on?.time && base ? timesOf(base) : []
  const times = date || once ? [] : cleanTimes(several.length ? several : kept)
  if (times.length > MAX_TIMES) return { error: L('core.tucaHelp.routineRunsAtUpToMaxtimes', { maxTimes: MAX_TIMES }) }
  const time = (times[0] || several[0] || hour || on?.time || kept[0] || '').padStart(5, '0')
  if (!validTime(time)) return { error: L('core.tucaHelp.timeGoesAsHhMm') }
  const many = times.length > 1 ? { times } : {}
  return {
    schedule: date
      ? { days: [new Date(dateAt(date.date, '12:00')).getDay()], time, once: true, date: date.date }
      : monthDay !== undefined
        ? { days: [0, 1, 2, 3, 4, 5, 6], time, ...many, monthDay }
        : { days: weekDays, time, ...many, ...(once ? { once: true } : {}) }
  }
}

// A routine as a card proposes it (what saving it takes), and whether two say the same.
const routineInput = (r: Routine): RoutineInput => ({ id: r.id, name: r.name, agentId: r.agentId, conversationId: r.conversationId, prompt: r.prompt, schedule: r.schedule, enabled: r.enabled, ...(r.trigger ? { trigger: r.trigger } : {}), ...(r.scope ? { scope: r.scope } : {}) })
const sameRoutine = (a: RoutineInput, b: RoutineInput): boolean => JSON.stringify([a.name, a.agentId, a.conversationId, a.prompt, a.schedule, a.enabled]) === JSON.stringify([b.name, b.agentId, b.conversationId, b.prompt, b.schedule, b.enabled])

// The members a propose_channel_members call asks to change, checked whole: one channel or agent that
// can't be used refuses the call. What already is as asked is left out and said in `note`.
function membersFrom(args: Record<string, unknown>, ctx: ProposalCtx): { channels?: MembersChange[]; note?: string; error?: string } {
  const listed = (v: unknown): unknown[] => (v === undefined || v === null || v === '' ? [] : Array.isArray(v) ? v : [v])
  // A channel listed twice is one channel with both asks.
  const asked = new Map<Conversation, { add: Map<string, Agent>; remove: Map<string, Agent> }>()
  for (const item of listed(args['channels'])) {
    const o = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
    const raw = String(o['channel'] ?? '').trim().replace(/^#/, '')
    const name = channelName(raw)
    const conv = ctx.conversations.find((c) => c.kind === 'channel' && !c.pair && c.name === name)
    const access = conv && ctx.channelAccess?.(conv)
    // One they don't see is answered exactly as one that doesn't exist.
    if (!conv || !access) return { error: L('core.tucaHelp.theresNoWhereChannel', { where: raw }) }
    if (access !== 'edit') return { error: L('core.tucaHelp.nameReason', { name: conv.name, reason: channelEditError() }) }
    const entry = asked.get(conv) ?? { add: new Map<string, Agent>(), remove: new Map<string, Agent>() }
    asked.set(conv, entry)
    for (const [list, into] of [[o['add'], entry.add], [o['remove'], entry.remove]] as const) {
      for (const who of listed(list)) {
        const a = findAgent(ctx, who)
        const pending = a ? undefined : pendingAgent(ctx, who)
        if (pending) return { error: L('core.tucaHelp.pendingDoesntExistYetAddIt', { pending }) }
        if (!a) return { error: unknownAgent(who) }
        into.set(a.id, a)
      }
    }
    if (!entry.add.size && !entry.remove.size) return { error: L('core.tucaHelp.sayWhoToAddOrRemove', { name: conv.name }) }
  }
  if (!asked.size) return { error: L('core.tucaHelp.sayWhichChannels') }
  const channels: MembersChange[] = []
  const already: string[] = []
  const ref = (a: Agent): { id: string; name: string } => ({ id: a.id, name: a.name })
  for (const [conv, { add, remove }] of asked) {
    const both = [...add.values()].find((a) => remove.has(a.id))
    if (both) return { error: L('core.tucaHelp.agentIsBothAddedAndRemoved', { agent: both.name, name: conv.name }) }
    const has = new Set(conv.members)
    for (const a of add.values()) if (has.has(a.id)) already.push(L('core.tucaHelp.agentIsAlreadyInName', { agent: a.name, name: conv.name }))
    for (const a of remove.values()) if (!has.has(a.id)) already.push(L('core.tucaHelp.agentIsntInName', { agent: a.name, name: conv.name }))
    const change = { channelId: conv.id, name: conv.name, add: [...add.values()].filter((a) => !has.has(a.id)).map(ref), remove: [...remove.values()].filter((a) => has.has(a.id)).map(ref) }
    if (change.add.length || change.remove.length) channels.push(change)
  }
  const said = already.join(' ')
  if (!channels.length) return { error: L('core.tucaHelp.nothingWouldChangeInChannels', { already: said }) }
  return { channels, ...(said ? { note: L('core.tucaHelp.leftOutOfTheCard', { already: said }) } : {}) }
}

// `note`: what the model should know about a proposal that was made (what was left out of it).
export function proposalFrom(tool: string, args: Record<string, unknown>, ctx: ProposalCtx): { proposal?: Proposal; error?: string; note?: string } {
  const reason = text(args, 'reason', 300) || undefined
  if (tool === PROPOSE_AGENT_CHANGE.name) {
    const agent = findAgent(ctx, args['agent'])
    const pending = agent ? undefined : pendingAgent(ctx, args['agent'])
    if (pending) return { error: L('core.tucaHelp.pendingDoesntExistYetIts', { pending }) }
    if (!agent) return { error: unknownAgent(args['agent']) }
    const changes: AgentChanges = {}
    const name = text(args, 'name', 40)
    if (name && name !== agent.name) changes.name = name
    if (typeof args['handle'] === 'string' && args['handle'].trim()) {
      const handle = cleanHandle(args['handle'])
      if (!HANDLE.test(handle)) return { error: L('core.tucaHelp.handleCantBeAnHandle2To32', { handle: args['handle'] }) }
      if (handle !== agent.handle) {
        // One handle per agent, and an archived one keeps its own (its history is written under it). Taken as
        // the earlier cards of this reply leave them, since they go in first: one they free is free, one they take is taken.
        const earlier = (ctx.renames ?? []).filter((r) => r.agentId !== agent.id)
        const now = (x: Pick<Agent, 'id' | 'handle'>): string => (earlier.findLast((r) => r.agentId === x.id)?.to ?? x.handle).toLowerCase()
        const other = (ctx.everyone ?? ctx.agents).find((x) => x.id !== agent.id && now(x) === handle)
        if (other) {
          // Two agents trading their @s (a cycle) can't go in card by card: one goes through a temporary @ first.
          return {
            error: L('core.tucaHelp.theresAlreadyAnAgentWith', { handle, hasArchived: !!other.archived })
          }
        }
        changes.handle = handle
      }
    }
    const role = text(args, 'role', 40)
    if (role && role !== agent.role) changes.role = role
    const color = text(args, 'color', 20)
    if (AGENT_COLORS.includes(color as AgentColor) && color !== agent.color) changes.color = color as AgentColor
    const instructions = instructionsText(args)
    if (instructions && instructions !== agent.instructions) changes.instructions = instructions
    const model = text(args, 'model', 200)
    if (model && model !== agent.modelId) {
      if (!modelInfo(model) || !ctx.usable(model)) return { error: L('core.tucaHelp.modelModelCantBeUsedNowUse', { model }) }
      changes.modelId = model
    }
    if (EFFORTS.includes(args['effort'] as Effort) && args['effort'] !== agent.effort) changes.effort = args['effort'] as Effort
    const reserve = text(args, 'reserve_model', 200)
    if (reserve) {
      // '' clears it (a key left undefined would be lost when the card is saved).
      const next = /^(nenhum|none|-)$/i.test(reserve) ? '' : reserve
      if (next && (!modelInfo(next) || !ctx.usable(next))) return { error: L('core.tucaHelp.modelReserveCantBeUsedNow', { reserve }) }
      if (next !== (agent.fallbackModelId ?? '')) changes.fallbackModelId = next
    }
    if (typeof args['web'] === 'boolean' && args['web'] !== (agent.web !== false)) changes.web = args['web']
    if (args['connectors'] !== undefined) {
      const g = grantsFrom(args['connectors'], ctx.connectors)
      if (g.error) return { error: g.error }
      if (JSON.stringify(g.grants) !== JSON.stringify(agent.grants)) changes.grants = g.grants!
    }
    if (args['limit'] !== undefined) {
      const asked = Math.round(Number(args['limit']))
      // A number too large to be a limit is someone asking for none: 0 (safeLimit).
      const n = safeLimit(asked)
      if (!Number.isFinite(asked) || asked < 0 || (n > 0 && n < 1000)) return { error: L('core.tucaHelp.limitIsInTokensAtLeast1000') }
      if (n !== agent.limit) changes.limit = n
    }
    const machine = accessFrom(agent, args, ctx)
    if (machine.error) return { error: machine.error }
    Object.assign(changes, machine.changes)
    const skills = skillsFrom(agent, args, ctx)
    if (skills.error) return { error: skills.error }
    if (!Object.keys(changes).length && !skills.assignments.length) return { error: L('core.tucaHelp.nothingWouldChangeSendOnly') }
    const before = Object.fromEntries(Object.keys(changes).map((k) => [k, agent[k as keyof AgentChanges]])) as AgentChanges
    return { proposal: { kind: 'agent', agentId: agent.id, changes, before, ...(skills.assignments.length ? { skills: skills.assignments } : {}), ...(reason ? { reason } : {}) } }
  }
  if (tool === PROPOSE_ROUTINE.name) {
    // Changing one that exists: it, found by its id (or its name, when only one has it).
    const asked = text(args, 'replaces', 200)
    const replacing = asked ? findRoutine(ctx, asked) : undefined
    if (asked && !replacing) return { error: L('core.tucaHelp.theresNoRoutineAskedSeeThe', { asked }) }
    const named = args['agent'] !== undefined && String(args['agent']).trim() !== ''
    const agent = named ? findAgent(ctx, args['agent']) : replacing ? ctx.agents.find((a) => a.id === replacing.agentId) : undefined
    const pending = agent || !named ? undefined : pendingAgent(ctx, args['agent'])
    if (replacing && !agent) {
      if (pending) return { error: L('core.tucaHelp.pendingDoesntExistYetARoutine', { pending }) }
      return { error: named ? unknownAgent(args['agent']) : L('core.tucaHelp.agentOfTheRoutineNameIsArchived', { name: replacing.name }) }
    }
    if (!agent && !pending) return { error: unknownAgent(args['agent']) }
    const name = text(args, 'name', 80) || replacing?.name || ''
    const prompt = text(args, 'request', 20_000) || replacing?.prompt || ''
    if (!name || !prompt) return { error: L('core.tucaHelp.missingNomeOrPedido') }
    // A second routine for the same agent with the same name: almost always the one there is, asked to change.
    const twin = !replacing && agent ? ctx.routines?.find((r) => r.agentId === agent.id && r.name.trim().toLowerCase() === name.toLowerCase()) : undefined
    if (twin) return { error: L('core.tucaHelp.nameAlreadyHasTheRoutine', { name: agent!.name, name2: twin.name, id: twin.id }) }
    const asksTime = ['days', 'time', 'times', 'date', 'day_of_month', 'once'].some((k) => args[k] !== undefined && args[k] !== '' && !(Array.isArray(args[k]) && !(args[k] as unknown[]).length))
    if (replacing?.trigger && asksTime) return { error: L('core.tucaHelp.routineNameStartsFromATrigger', { name: replacing.name, kind: replacing.trigger.kind }) }
    const sched = replacing && (replacing.trigger || !asksTime) ? { schedule: replacing.schedule } : scheduleFrom(args, replacing?.schedule)
    if (!sched.schedule) return { error: sched.error! }
    const schedule = sched.schedule
    const enabled = typeof args['off'] === 'boolean' ? !args['off'] : (replacing?.enabled ?? true)
    if (enabled && !replacing?.trigger && schedule.date !== undefined && nextRun(schedule, Date.now()) === undefined) return { error: L('core.tucaHelp.thatDateHasAlreadyPassed', { date: schedule.date, time: schedule.time }) }
    const where = text(args, 'where', 80).replace(/^#/, '')
    // For an agent proposed in this reply: in its DM, opened once it's made (it's in no channel yet).
    if (!agent) {
      if (where && where.toLowerCase() !== 'dm') return { error: L('core.tucaHelp.pendingDoesntExistYetSoIts', { pending }) }
      return { proposal: { kind: 'routine', routine: { name, agentId: '', conversationId: '', prompt, schedule, enabled }, needs: [pending!], ...(reason ? { reason } : {}) } }
    }
    let conversationId = '' // the agent's DM: opened when the routine is applied, if it isn't yet
    if (where && where.toLowerCase() !== 'dm') {
      const c = ctx.conversations.find((c) => c.kind === 'channel' && c.name === channelName(where))
      if (!c) return { error: L('core.tucaHelp.theresNoWhereChannel', { where }) }
      if (!c.members.includes(agent.id)) return { error: L('core.tucaHelp.nameIsntInName2UseTheDmOr', { name: agent.name, name2: c.name }) }
      conversationId = c.id
    } else if (!where && replacing && replacing.agentId === agent.id) conversationId = replacing.conversationId
    else conversationId = ctx.conversations.find((c) => c.kind === 'dm' && c.name === agent.id)?.id ?? ''
    if (!replacing) return { proposal: { kind: 'routine', routine: { name, agentId: agent.id, conversationId, prompt, schedule, enabled }, ...(reason ? { reason } : {}) } }
    const was = routineInput(replacing)
    const routine = { ...was, name, agentId: agent.id, conversationId, prompt, schedule, enabled }
    if (sameRoutine(was, routine)) return { error: L('core.tucaHelp.nothingWouldChangeSendOnly2') }
    return { proposal: { kind: 'routine', routine, replaces: replacing.id, was, ...(reason ? { reason } : {}) } }
  }
  if (tool === PROPOSE_ROUTINE_ACTION.name) {
    const verb = text(args, 'action', 20).toLowerCase()
    const action: RoutinesAction | undefined = ({ delete: 'delete', enable: 'enable', disable: 'disable' } as Record<string, RoutinesAction>)[verb]
    if (!action) return { error: L('core.tucaHelp.acaoApagarLigarOrDesligar') }
    const found: Routine[] = []
    for (const raw of (Array.isArray(args['routines']) ? (args['routines'] as unknown[]) : []).slice(0, 100)) {
      const r = findRoutine(ctx, String(raw ?? '').trim())
      if (!r) return { error: L('core.tucaHelp.theresNoRoutineRawSeeThe', { raw: String(raw ?? '') }) }
      if (!found.includes(r)) found.push(r)
    }
    if (!found.length) return { error: L('core.tucaHelp.sayWhichRoutinesByTheirIds') }
    const change = action === 'delete' ? found : found.filter((r) => r.enabled !== (action === 'enable'))
    if (!change.length) return { error: L('core.tucaHelp.nothingWouldChangeTheyAre', { foundCount: found.length, action }) }
    if (action === 'enable') {
      const off = change.find((r) => !ctx.agents.some((a) => a.id === r.agentId))
      if (off) return { error: L('core.tucaHelp.agentOfTheRoutineNameIsArchived2', { name: off.name }) }
      const past = change.find((r) => !r.trigger && r.schedule.date !== undefined && nextRun(r.schedule, Date.now()) === undefined)
      if (past) return { error: L('core.tucaHelp.dateOfTheRoutineNameHasPassed', { name: past.name }) }
    }
    return { proposal: { kind: 'routines', action, ids: change.map((r) => r.id), names: change.map((r) => r.name), ...(reason ? { reason } : {}) } }
  }
  if (tool === PROPOSE_ARCHIVE.name) {
    const ids: string[] = []
    const names: string[] = []
    for (const raw of (Array.isArray(args['agents']) ? (args['agents'] as unknown[]) : []).slice(0, 50)) {
      const a = findAgent(ctx, raw)
      const pending = a ? undefined : pendingAgent(ctx, raw)
      if (pending) return { error: L('core.tucaHelp.pendingDoesntExistYetIts2', { pending }) }
      if (!a) return { error: unknownAgent(raw) }
      if (!ids.includes(a.id)) {
        ids.push(a.id)
        names.push(a.name)
      }
    }
    if (!ids.length) return { error: L('core.tucaHelp.sayWhichAgentsToArchiveBy') }
    return { proposal: { kind: 'archive', agentIds: ids, names, ...(reason ? { reason } : {}) } }
  }
  if (tool === PROPOSE_CHANNEL_MEMBERS.name) {
    const r = membersFrom(args, ctx)
    if (!r.channels) return { error: r.error! }
    return { proposal: { kind: 'members', channels: r.channels, ...(reason ? { reason } : {}) }, ...(r.note ? { note: r.note } : {}) }
  }
  if (tool === PROPOSE_CHANNEL.name) {
    const name = channelName(text(args, 'name', 80))
    if (!name) return { error: L('core.tucaHelp.giveTheChannelAName') }
    if (ctx.conversations.some((c) => c.kind === 'channel' && c.name === name)) return { error: L('core.tucaHelp.theresAlreadyANameChannel', { name }) }
    const members: string[] = []
    const needs: string[] = [] // proposed in this reply: they join once made
    for (const raw of Array.isArray(args['agents']) ? (args['agents'] as unknown[]) : []) {
      const a = findAgent(ctx, raw)
      const pending = a ? undefined : pendingAgent(ctx, raw)
      if (!a && !pending) return { error: unknownAgent(raw) }
      if (a && !members.includes(a.id)) members.push(a.id)
      if (pending && !needs.includes(pending)) needs.push(pending)
    }
    if (!members.length && !needs.length) return { error: L('core.tucaHelp.sayWhichAgentsAreInTheChannel') }
    const topic = text(args, 'topic', 200)
    return { proposal: { kind: 'channel', name, members, ...(topic ? { topic } : {}), ...(args['threads'] === true ? { threads: true } : {}), ...(needs.length ? { needs } : {}), ...(reason ? { reason } : {}) } }
  }
  return { error: 'unknown proposal' }
}

export const PROPOSAL_TOOLS = (): ToolDef[] => [PROPOSE_AGENT_CHANGE, PROPOSE_ROUTINE, PROPOSE_CHANNEL]
// The Tuca's own: reading what exists, and changing it in bulk (deleting or turning routines on and off, archiving agents, who is in channels).
export const READ_TOOLS = (): ToolDef[] => [READ_ROUTINES, READ_AGENT]
export const TUCA_PROPOSAL_TOOLS = (): ToolDef[] => [PROPOSE_ROUTINE_ACTION, PROPOSE_ARCHIVE, PROPOSE_CHANNEL_MEMBERS]
