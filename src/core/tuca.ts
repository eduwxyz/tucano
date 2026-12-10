// The Tuca: the one the person talks to. He takes a request and passes it to whoever on the team does it
// (delegate, src/core/delegations.ts), follows it and brings back the result; and he looks after the app
// itself: he builds the agents (propose_agent, a card in the chat: made when his reply ends, with
// Desfazer, src/core/tuca-apply.ts, or waiting for a click when that's turned off), changes them and
// says why something isn't working. What no one on the team does he does himself, with the web, a computer of
// his own and reading the services; writing to one he asks leave for (src/core/tuca-leave.ts).
import { createHash, randomUUID } from 'node:crypto'
import { L, locale } from '../shared/lang'
import { channelName, codexValue, ENGINES, MAX_AGENT_ROUTINES, MODELS, routineCap, modelInfo, UNDO_HOURS, type Proposal, type Agent, type AgentColor, type AgentDraft, type Connector, type Effort, type GrantLevel, type Settings } from '../shared/types'
import type { ToolDef } from './gateway'
import { guideIndex } from './guide'
import { SCREENS } from '../shared/screens'

const COLORS: AgentColor[] = ['sky', 'indigo', 'violet', 'rose', 'amber', 'green', 'teal', 'graphite']
const EFFORTS: Effort[] = ['low', 'medium', 'high']

// In the app's language when the Tuca is made (saved with him, like any agent's; brought up to date on start).
export const tucaInstructions = (): string =>
  L('core.tuca.youAreTucaTheOneWhoTakes')

// What the Tuca's role and instructions used to be, so a Tuca made before can be brought up to date
// on start (one whose instructions someone changed by hand keeps them).
export const OLD_TUCA_ROLES = ['Monta agentes', 'Builds agents', 'Te ajuda com o Tucano', 'Helps you with Tucano']
const OLD_TUCA_OPENINGS = ['Você é o Tuca, quem monta os agentes deste time.', "You are Tuca, the one who builds this team's agents."]

// Instructions a Tuca was made with, word for word (sha256, base64url), that came out since: one
// still on them gets the ones of now. The first four: the screen links, which taught a Portuguese id
// (#abrir/conectores) in an English workspace. The next two: before the rule on several new agents in
// one reply (one propose_team, never two propose_agent). The next two: when every card waited for a
// click, before his changes inside the app went in at once, with Desfazer. The last two: before he
// could write feedback for the people who make Tucano (propose_feedback). The two after those: when he only
// helped with the app, before the person's requests came to him to pass on to the team. The two after
// those: before he read what exists (read_routines, read_agent) and changed a routine in place (replaces).
// The last two: when the tools and their arguments still had Portuguese names (pedir, substitui, instrucoes).
const OLD_TUCA_INSTRUCTIONS = [
  'GUQOHWTJPFOww7DdkjL8e5ZByImAPztOP77_ReCXisY',
  't-gSl2uWpzYHaqrQ9nAglK29SdKWf27_j-P_0JXDr8c',
  'zOZsXlGeX6l-k6i5rOsHmmyszmPv3eiLXfUbCpcLKIk',
  'aLarfQqst-0nlbaRsEOj74KpMyK7c1Sz6U0yLl8Ca1w',
  'BX29T9SVUHvdO_enbL9UwgWyIb0nAng8cy4-fkcU34I',
  'UiTBaE-bHpjZmJNa-klIjxUdSyEJi63YLU07EMeuA5s',
  'mSSoMbN3ASUDZPz5xVyTExbnAy-uU7zYnvlTZ43rE_M',
  'OGc6ET18nng7NvpxtZ77XmDclbOm7fShxhyGtC6sWxk',
  'HXDpJv5Ataxdf8OiNNv0T0Tu30mCw_Cx-2swmHoTIHg',
  'X6w_Gxhrm4j66YtKOwBhDasegImSW9Y85Pih-IcaNLE',
  'rKSl2hgGTXGO_PX8Cw2CwdhcfY_EGIA6q4hvC_ZQbVk',
  'wiWM5wabO7HpXiicx8S93jOBqnbKgoqjr6oezXQt3Pk',
  'wZnhvpxL1bt3moLNVA4dW23sNyx_EAqBNHB3ynnme8o',
  'GSW7UVIBXoSHQ3CQ0W1vyme1dTPIovWgmOTpZEFyQ3U',
  'sEZq13UN0bfOBFcY8Jh7DfgnSIpHC8yAulM8wekmN7s',
  'McBd1tCmX-eSDz3mXDsGLsqNjZZ2vKAxLNA6YJ4wiWw',
  'Qv2qIcP6qGgdDtPjJhmO8NfKwEhgjySzroPq1Ml2YEI',
  'np_GwoOxUEgectw95GnXi-WXN5Y_Vy2_S4My2-HZqmo'
]

// A Tuca made before he helped with the app (or since): its role and instructions, as they come now.
export function tucaUpToDate(tuca: Agent): Agent | undefined {
  const role = OLD_TUCA_ROLES.includes(tuca.role)
  const instructions = OLD_TUCA_OPENINGS.some((o) => tuca.instructions.startsWith(o)) || OLD_TUCA_INSTRUCTIONS.includes(createHash('sha256').update(tuca.instructions).digest('base64url'))
  if (!role && !instructions) return undefined
  return { ...tuca, ...(role ? { role: tucaRole() } : {}), ...(instructions ? { instructions: tucaInstructions() } : {}) }
}
export const tucaRole = (): string => L('core.tuca.takesYourRequestsAndLooks')

// What the Tuca sees besides the team: the guide's pages and the screens he can link to. Someone on
// Leve (settings.viewMode) has fewer screens and none of the technical words: he's told which ones,
// and that Google and Microsoft connect from one button there.
export function helperSection(leve = false): string {
  const screens = leve
    ? [
        `- [${L('core.tuca.openConnectedServices')}](#abrir/connectors)`,
        `- [${L('core.tuca.openSettings')}](#abrir/settings)`,
        `- [${L('core.tuca.openWhatGotDone')}](#abrir/report)`,
        `- [${L('core.tuca.openRoutines')}](#abrir/routines)`,
        `- [${L('core.tuca.openWhatTheTeamKnows')}](#abrir/memory)`
      ]
    : Object.entries(SCREENS).map(([slug, s]) => `- [${L('core.tuca.open')} ${s.label()}](#abrir/${slug})`)
  return [
    `${L('core.tuca.tucanosGuideReadWithLerGuia')}\n${guideIndex()}`,
    leve && leveSection(),
    `${L('core.tuca.screensYouCanOpenWithALink')}\n${screens.join('\n')}\n- [${L('core.tuca.openSomeonesProfile')}](#abrir/agent/<handle>)`
  ]
    .filter(Boolean)
    .join('\n\n')
}

const leveSection = (): string =>
  L('core.tuca.personSeesTucanoInLeveMode')

export const PROPOSE_AGENT: ToolDef = {
  name: 'propose_agent',
  get description() {
    return L('core.tuca.proposesANewAgentAsACard')
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: {
        name: { type: 'string', description: L('core.tuca.shortHumanNameEGRafa') },
        role: { type: 'string', description: L('core.tuca.inOneOrTwoWordsEGSupport') },
        color: { type: 'string', enum: COLORS },
        instructions: { type: 'string', description: L('core.tuca.whatItDoesHowItDeliversWhat') },
        model: { type: 'string', description: L('core.tuca.idOfAModelFromTheModelsYou') },
        effort: { type: 'string', enum: EFFORTS },
        web: { type: 'boolean', description: L('core.tuca.whetherItSearchesAndReads') },
        connectors: {
          type: 'array',
          description: L('core.tuca.systemsItUsesFromTheConnectors'),
          items: { type: 'object', properties: { connector: { type: 'string' }, level: { type: 'string', enum: ['read', 'write'] } }, required: ['connector'] }
        },
        first_task: { type: 'string', description: L('core.tuca.shortRequestToTestTheAgent') },
        rehearsal: { type: 'string', description: L('core.tuca.ifTheConversationHasAReal') },
        reason: { type: 'string', description: L('core.tuca.whyThisDesignInOneSentence') }
      },
      required: ['name', 'role', 'instructions']
    }
  }
}

// A team: several agents proposed at once, each like propose_agent, and the channel they share.
export const PROPOSE_TEAM: ToolDef = {
  name: 'propose_team',
  get description() {
    return L('core.tuca.proposesATeam2To8AgentsAt')
  },
  get inputSchema() {
    const one = PROPOSE_AGENT.inputSchema
    const { first_task: _task, reason: _why, ...each } = (one.properties ?? {}) as Record<string, unknown>
    return {
      type: 'object' as const,
      properties: {
        agents: { type: 'array', items: { type: 'object', properties: each, required: one.required } },
        channel: { type: 'object', description: L('core.tuca.teamsChannelOptional'), properties: { name: { type: 'string' }, topic: { type: 'string' }, threads: { type: 'boolean' } }, required: ['name'] },
        reason: { type: 'string', description: L('core.tuca.whyThisTeamInOneSentence') }
      },
      required: ['agents']
    }
  }
}

export function teamFrom(args: Record<string, unknown>, ctx: Parameters<typeof draftFrom>[1] & { channels: string[] }): { proposal?: Proposal; error?: string } {
  const list = Array.isArray(args['agents']) ? (args['agents'] as unknown[]) : []
  if (list.length < 2 || list.length > 8) return { error: L('core.tuca.teamHas2To8AgentsForOneUse') }
  const agents: AgentDraft[] = []
  for (const [i, raw] of list.entries()) {
    const r = draftFrom((raw ?? {}) as Record<string, unknown>, ctx)
    if (!r.draft) return { error: L('core.tuca.agentIError', { i: i + 1, error: r.error }) }
    if (agents.some((a) => a.name.toLowerCase() === r.draft!.name.toLowerCase())) return { error: L('core.tuca.twoAgentsNamedName', { name: r.draft.name }) }
    const { task: _task, reason: _reason, ...draft } = r.draft
    agents.push(draft)
  }
  const raw = (args['channel'] ?? undefined) as Record<string, unknown> | undefined
  let channel: { name: string; topic?: string; threads?: boolean } | undefined
  if (raw && typeof raw === 'object') {
    const name = channelName(String(raw['name'] ?? ''))
    if (!name) return { error: L('core.tuca.channelNeedsAName') }
    if (ctx.channels.includes(name)) return { error: L('core.tuca.theresAlreadyANameChannel', { name }) }
    const topic = typeof raw['topic'] === 'string' ? raw['topic'].trim().slice(0, 200) : ''
    channel = { name, ...(topic ? { topic } : {}), ...(raw['threads'] === true ? { threads: true } : {}) }
  }
  const reason = typeof args['reason'] === 'string' ? args['reason'].trim().slice(0, 300) : ''
  return { proposal: { kind: 'team', agents, ...(channel ? { channel } : {}), ...(reason ? { reason } : {}) } }
}

// The models agents can run on now: the listed ones of a ready plan, and what OpenCode, Pi, Antigravity, Cursor, Grok and Cline list.
export function availableModels(s: Pick<Settings, 'engines'>, listed: Partial<Record<string, string[]>> = {}): { id: string; label: string }[] {
  // Codex's own catalog when there is one (newest first); the app's list otherwise.
  const codex = listed['codex']?.length ? listed['codex'].map((slug) => modelInfo(codexValue(slug)) ?? { id: slug, engine: 'codex' as const, label: slug, hint: '' }) : undefined
  const plan = [...MODELS.filter((m) => m.engine !== 'codex' || !codex), ...(codex ?? []).map((m) => ({ ...m, id: codexValue(m.id) }))]
    .filter((m) => s.engines[m.engine].loggedIn && s.engines[m.engine].route !== 'gateway')
    .map((m) => ({ id: m.id, label: `${ENGINES[m.engine].label} · ${m.label}` }))
  const own = (['opencode', 'pi', 'antigravity', 'cursor', 'grok', 'cline', 'hermes', 'endpoint', 'copilot'] as const).flatMap((e) => (s.engines[e]?.loggedIn ? (listed[e] ?? []).slice(0, 12).map((name) => ({ id: `${e}:${name}`, label: `${ENGINES[e].label} · ${name}` })) : []))
  return [...plan, ...own]
}

// What the Tuca sees of the workspace in his prompt.
// `tuca`: him, whose instructions already say how; any other agent gets the short version, and when to propose.
// How to propose: the same in every reply, so it goes in the system prompt. What there is to propose
// with (models, connectors, the team) changes, and goes in the live context: builderSection.
// For him, how his proposals go in: by themselves when his reply ends (`applyNow`, Settings.tucaApplyNow),
// with what only an admin applies left as cards when he works for a member (`admin` false).
export function builderGuide(ctx: { tuca?: boolean; me?: string; applyNow?: boolean; admin?: boolean }): string {
  const me = ctx.me ?? L('core.tuca.person')
  const how = !ctx.applyNow
    ? L('core.tuca.howYourProposalsGoInEach', { me })
    : [
        L('core.tuca.howYourProposalsGoInWhat', { undoHours: UNDO_HOURS, me }),
        ctx.admin === false && L('core.tuca.personYoureHelpingIsntAn')
      ]
        .filter(Boolean)
        .join(' ')
  return ctx.tuca
    ? `${L('core.tuca.forBuildingAgents')}\n${how}`
    : L('core.tuca.forProposingAgentsTeamsRoutines', { me })
}

export function builderSection(s: Pick<Settings, 'engines'>, ctx: { models: { id: string; label: string }[]; connectors: Connector[]; team: Agent[]; own: string }): string {
  const gateway = (Object.keys(s.engines) as (keyof Settings['engines'])[]).filter((e) => s.engines[e].loggedIn && s.engines[e].route === 'gateway')
  return [
    L('core.tuca.forProposingWhatThereIsNow'),
    `${L('core.tuca.modelsYouCanUsePassTheId')}:\n${ctx.models.map((m) => `- ${m.id}: ${m.label}`).join('\n') || `- ${ctx.own}: ${L('core.tuca.yours')}`}`,
    gateway.length > 0 &&
      L('core.tuca.throughTheCompanyGateway', { gateway: gateway[0], own: ctx.own }),
    `${L('core.tuca.connectorsForConectores')}: ${ctx.connectors.map((c) => c.name).join(', ') || L('core.tuca.noneYetIfTheTaskNeedsASystem')}`,
    `${L('core.tuca.teamToday')}: ${ctx.team.map((a) => `${a.name} (@${a.handle}${a.role ? `, ${a.role}` : ''})`).join(', ') || L('core.tuca.noOneYetThisIsTheFirstAgent')} ${L('core.tuca.dontProposeSomeoneWhoRepeats')}`
  ]
    .filter(Boolean)
    .join('\n\n')
}

// A propose_agent call as a draft, or what to fix.
export function draftFrom(args: Record<string, unknown>, ctx: { usable: (modelId: string) => boolean; fallbackModel: string; connectors: Connector[] }): { draft?: AgentDraft; error?: string } {
  const text = (k: string, max: number): string => (typeof args[k] === 'string' ? (args[k] as string).trim().slice(0, max) : '')
  const name = text('name', 40)
  const instructions = typeof args['instructions'] === 'string' ? (args['instructions'] as string) : ''
  if (!name || !instructions.trim()) return { error: L('core.tuca.missingNomeOrInstrucoes') }
  const grants: Record<string, GrantLevel> = {}
  const unknown: string[] = []
  for (const c of Array.isArray(args['connectors']) ? (args['connectors'] as unknown[]) : []) {
    const r = (c ?? {}) as Record<string, unknown>
    const wanted = String(r['connector'] ?? '').trim()
    const found = ctx.connectors.find((x) => x.name.toLowerCase() === wanted.toLowerCase())
    if (!found) unknown.push(wanted)
    else grants[found.id] = r['level'] === 'write' ? 'read_write' : 'read'
  }
  if (unknown.length) {
    const names = unknown.map((u) => `"${u}"`).join(', ')
    return { error: L('core.tuca.theresNoConnectorNamesUse', { names }) }
  }
  const model = text('model', 200)
  const effort = EFFORTS.includes(args['effort'] as Effort) ? (args['effort'] as Effort) : 'medium'
  return {
    draft: {
      name,
      role: text('role', 40),
      color: COLORS.includes(args['color'] as AgentColor) ? (args['color'] as AgentColor) : 'teal',
      instructions,
      modelId: model && modelInfo(model) && ctx.usable(model) ? model : ctx.fallbackModel,
      effort,
      web: args['web'] === true,
      grants,
      ...(text('first_task', 500) ? { task: text('first_task', 500) } : {}),
      ...(text('rehearsal', 2000) ? { rehearsal: text('rehearsal', 2000) } : {}),
      ...(text('reason', 300) ? { reason: text('reason', 300) } : {})
    }
  }
}

// "Rafa" → "rafa", or "rafa-2" when taken.
export function freeHandle(name: string, taken: string[]): string {
  const base =
    name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '')
      .slice(0, 28) || 'agente'
  const start = base.length >= 2 ? base : `${base}-agente`
  if (!taken.includes(start)) return start
  for (let i = 2; ; i++) if (!taken.includes(`${start}-${i}`)) return `${start}-${i}`
}

export function agentFromDraft(d: AgentDraft, taken: string[], limit: number): Agent {
  return {
    id: randomUUID(),
    name: d.name,
    handle: freeHandle(d.name, taken),
    role: d.role,
    color: d.color,
    instructions: d.instructions,
    modelId: d.modelId,
    effort: d.effort,
    maxRoutines: routineCap(d.maxRoutines),
    limit,
    used: 0,
    grants: d.grants,
    memory: 'auto',
    computer: false,
    web: d.web,
    archived: false
  }
}

// No monthly limit of his own: with every request going through him, a Tuca out of tokens is a Tucano
// nobody can ask anything of, and he has no page to raise it on. (The per-reply brake still holds.)
// `_limit`: what the callers used to give him, the workspace's default.
export function tucaAgent(modelId: string, taken: string[], _limit?: number): Agent {
  return {
    id: randomUUID(),
    name: 'Tuca',
    handle: freeHandle('tuca', taken),
    role: tucaRole(),
    color: 'amber',
    instructions: tucaInstructions(),
    modelId,
    effort: 'medium',
    maxRoutines: MAX_AGENT_ROUTINES,
    limit: 0,
    used: 0,
    grants: {},
    memory: 'auto',
    // Born able to look things up and to work on a computer of his own (an isolated container, none of the
    // person's: their Mac is a leave away), so what no one on the team does he just does.
    computer: true,
    computerKind: 'linux',
    web: true,
    archived: false,
    kind: 'tuca'
  }
}

export const tucaHello = (): string =>
  L('core.tuca.hiImTucaTellMeWhatYouNeed')

// The first message someone invited finds from the Tuca, in their own DM with him: who invited them and what
// they do, what he does, then where to begin (here; the channels, or the groups in the Leve, with the @ rule;
// who is here). Written once, when they come in, in their language; the lists come already cut short.
export function tucaWelcome(o: { name: string; team?: string; by?: string; about?: string; channels: string[]; people: string[]; leve?: boolean }): string {
  const list = (xs: string[]): string => new Intl.ListFormat(locale(), { type: 'conjunction' }).format(xs)
  const team = o.team?.trim() ?? ''
  const about = o.about?.trim().replace(/[.!\s]+$/, '') ?? ''
  const opening = [
    L('core.tuca.welcomeHi', { name: o.name, team, hasTeam: !!team }),
    o.by ? L('core.tuca.welcomeBy', { by: o.by }) : '',
    about ? L('core.tuca.welcomeAbout', { about }) : '',
    L('core.tuca.welcomeWhatIDo')
  ]
  const start = [
    L('core.tuca.welcomeAskHere'),
    o.channels.length ? (o.leve ? L('core.tuca.welcomeGroups', { channels: list(o.channels) }) : L('core.tuca.welcomeChannels', { channels: list(o.channels) })) : '',
    o.people.length ? L('core.tuca.welcomePeople', { people: list(o.people) }) : ''
  ]
  return [opening.filter(Boolean).join(' '), L('core.tuca.welcomeWhereToStart'), start.filter(Boolean).join('\n')].join('\n\n')
}
