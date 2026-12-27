// The router picks who answers a channel message nobody was mentioned in. It
// only chooses speakers: it grants nothing and never sees tools, just which
// connectors each agent may use, so a question about Linear goes to whoever
// can read Linear. It also screens an agent's reply that mentions others, so a
// "thanks, @bia" doesn't wake her up.
import { L } from '../shared/lang'
import { MENTION } from '../shared/mention-text'
import { CODE_SPANS, type Agent, type Connector, type Message, type Person } from '../shared/types'
import type { Engine, TurnShape, Usage } from './engines/types'
import type { ThreadDigest } from './memory'

export const ROUTER_HISTORY = 10
export const MAX_ROUTED = 2

// A request with no suitable assignee must not be mistaken for a deliberate silence.
export type RoutingDecision =
  | { kind: 'picked'; agents: Agent[]; reason: string }
  | { kind: 'silent' | 'unassigned' | 'inconclusive'; agents: []; reason: string }

export const routerSystem = (): string =>
  L('core.router.youDecideWhichAgentsInAWork', { maxRouted: MAX_ROUTED })

const grantLabel = (g: 'read' | 'read_write'): string => (g === 'read' ? L('core.router.readOnly') : L('core.router.readAndWrite'))

// "Lia, Engenharia: Ajuda com código. · acessa: Linear (só leitura)"
export function describeAgent(a: Agent, connectors: Connector[] = []): string {
  const about = a.instructions.split('\n')[0]?.slice(0, 140)
  const access = connectors.flatMap((c) => {
    const g = a.grants[c.id]
    return g === 'read' || g === 'read_write' ? [`${c.name} (${grantLabel(g)})`] : []
  })
  return `${a.name}${a.role ? `, ${a.role}` : ''}${about ? `: ${about}` : ''} · ${L('core.router.uses')}: ${access.join(', ') || L('core.router.noExternalSystem')}`
}

export const REPLY_JSON = (): string => L('core.router.replyWithTheJsonOnly')

const said = (m: Message): boolean => !!m.text.trim() && m.author.kind !== 'system'

// A long message as its opening and its end: a question or a request is usually at the end of a
// long reply ("…posso disparar agora?"), and the router needs it to know who is waiting for an answer.
export const opensAndEnds = (text: string, max: number): string => {
  const t = text.replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  const half = Math.floor((max - 5) / 2)
  return `${t.slice(0, half).trimEnd()} […] ${t.slice(-half).trimStart()}`
}

// Who wrote a message, as the router reads it.
// A person's message reads with their name (one not in `people`, as `me`).
type People = Pick<Person, 'id' | 'name'>[]
const speaker =
  (agents: Agent[], me: string, people?: People) =>
  (m: Message): string =>
    m.author.kind === 'person'
      ? (people?.find((p) => m.author.kind === 'person' && p.id === m.author.id)?.name ?? me)
      : m.author.kind === 'routine'
        ? L('core.router.meSRoutine', { me })
        : (agents.find((a) => m.author.kind === 'agent' && a.id === m.author.id)?.name ?? L('core.router.agent'))

// `thread`: the message that started the thread the last message is in; `messages` are then
// that thread, and `threads` the conversation's other threads, a line each (who took what).
// `team`: more than one person talks here; what they say to each other isn't for the agents.
export function routerPrompt(opts: { messages: Message[]; agents: Agent[]; me: string; people?: People; connectors?: Connector[]; thread?: Message; threads?: ThreadDigest[]; team?: boolean }): string {
  const { messages, agents, me, people, connectors = [], thread, threads = [], team } = opts
  const roster = agents.map((a) => `- ${a.handle}: ${describeAgent(a, connectors)}`)
  const name = speaker(agents, me, people)
  const recent = messages.filter((m) => said(m) && m.id !== thread?.id).slice(-ROUTER_HISTORY)
  const lines = [...(thread && said(thread) ? [thread] : []), ...recent].map((m) => `[${name(m)}] ${opensAndEnds(m.text, 800)}`)
  // Who answered what elsewhere, so a follow-up goes to whoever handled the subject, and how an
  // agent's last word there ended: a question there may be what this message answers.
  const others = threads
    .filter((t) => t.root && said(t.root))
    .map((t) => {
      const who = t.agents.map((id) => agents.find((a) => a.id === id)?.name ?? L('core.router.agent')).join(', ')
      const last = t.last && t.last.id !== t.root!.id && t.last.author.kind === 'agent' ? ` · ${L('core.router.last')} [${name(t.last)}] ${opensAndEnds(t.last.text, 300)}` : ''
      return `- [${name(t.root!)}] ${opensAndEnds(t.root!.text, 300)} → ${who || L('core.router.noReply')}${last}`
    })
  return [
    L('core.router.agentsInTheChannel'),
    ...roster,
    '',
    ...(others.length ? [L('core.router.earlierInTheChannelOther'), ...others, ''] : []),
    thread
      ? L('core.router.threadTheFirstMessageStarted')
      : L('core.router.conversationTheLastOneIs'),
    ...lines,
    '',
    ...(team
      ? [
          L('core.router.severalPeopleTalkHereAGreeting'),
          ''
        ]
      : []),
    REPLY_JSON()
  ].join('\n')
}

export const handoffSystem = (): string =>
  L('core.router.agentInAWorkChatWroteAReply')

// A long reply goes to the hand-off screen as its opening plus the lines around each mention
// of a candidate, so an ask written at the end of a long plan ("@rafa, I need two decisions")
// is what gets judged. What's left out shows as "[…]". A short reply goes in whole.
const REPLY_MAX = 3000
const OPENING = 1000
const BEFORE = 600
const AFTER = 1200
// A cut moves to the nearest line break when one is this close, so lines arrive whole.
const SNAP = 200

const lineStart = (t: string, i: number): number => {
  const n = t.lastIndexOf('\n', i)
  return n >= 0 && i - n <= SNAP ? n + 1 : i
}
const lineEnd = (t: string, i: number): number => {
  const n = t.indexOf('\n', i)
  return n >= 0 && n - i <= SNAP ? n : i
}

export function replyExcerpt(reply: string, handles: string[]): string {
  const text = reply.trim()
  if (text.length <= REPLY_MAX) return text
  const wanted = new Set(handles.map((h) => h.toLowerCase()))
  // Same rule as `mentioned`: a handle inside code doesn't count. Blanking keeps the offsets.
  const plain = text.replace(CODE_SPANS, (s) => ' '.repeat(s.length))
  // The first and the last mention of each candidate: the ask is usually one of them, and a reply
  // that names someone on every line still goes in bounded.
  const at = new Map<string, number[]>()
  for (const m of plain.matchAll(MENTION)) {
    const h = m[2]!.toLowerCase()
    if (!wanted.has(h)) continue
    const i = m.index + m[1]!.length
    const seen = at.get(h)
    if (!seen) at.set(h, [i])
    else seen[1] = i
  }
  const spans: [number, number][] = [[0, lineEnd(text, OPENING)]]
  for (const i of [...at.values()].flat()) spans.push([lineStart(text, Math.max(0, i - BEFORE)), lineEnd(text, Math.min(text.length, i + AFTER))])
  spans.sort((a, b) => a[0] - b[0])
  const merged: [number, number][] = []
  for (const [from, to] of spans) {
    const last = merged[merged.length - 1]
    if (last && from <= last[1] + 1) last[1] = Math.max(last[1], to)
    else merged.push([from, to])
  }
  const parts = merged.map(([from, to]) => text.slice(from, to).trim())
  const end = merged[merged.length - 1]![1]
  return parts.join('\n[…]\n') + (end < text.length ? '\n[…]' : '')
}

// The reply sits between <reply> tags so it can't be confused with the roster or the history.
export function handoffPrompt(opts: { reply: string; author: Agent; candidates: Agent[]; messages: Message[]; members: Agent[]; me: string; people?: People; connectors?: Connector[]; busy?: Agent[] }): string {
  const { reply, author, candidates, messages, members, me, people, connectors = [], busy = [] } = opts
  const name = speaker(members, me, people)
  const excerpt = replyExcerpt(reply, candidates.map((a) => a.handle))
  const cut = excerpt !== reply.trim()
  return [
    L('core.router.mentionedAgents'),
    ...candidates.map((a) => `- ${a.handle}: ${describeAgent(a, connectors)}`),
    ...(busy.length
      ? [
          L('core.router.alreadyReplyingHereBusyOnly', { busy: busy.map((a) => a.name).join(', ') })
        ]
      : []),
    '',
    L('core.router.recentConversation'),
    ...messages.filter(said).slice(-ROUTER_HISTORY).map((m) => `[${name(m)}] ${m.text.trim().slice(0, 600)}`),
    '',
    cut
      ? L('core.router.nameSReplyYouAreJudgingLong', { name: author.name })
      : L('core.router.nameSReplyYouAreJudging', { name: author.name }),
    '<reply>',
    excerpt,
    '</reply>',
    '',
    REPLY_JSON()
  ].join('\n')
}

// Lenient: models sometimes wrap JSON in a code fence or add a line around it.
export function parseRoute(text: string, agents: Agent[], max = MAX_ROUTED): RoutingDecision | null {
  const json = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)
  if (!json) return null
  let data: unknown
  try {
    data = JSON.parse(json)
  } catch {
    return null
  }
  if (!data || typeof data !== 'object') return null
  const { handles, reason, todos, everyone, unassigned } = data as Record<string, unknown>
  const why = typeof reason === 'string' ? reason.trim() : ''
  // A message for the whole group: every agent in the channel answers.
  if (todos === true || everyone === true) return { kind: 'picked', agents: [...agents], reason: why }
  if (!Array.isArray(handles) || (unassigned !== undefined && typeof unassigned !== 'boolean')) return null
  const picked: Agent[] = []
  for (const h of handles) {
    if (typeof h !== 'string') continue
    const a = agents.find((x) => x.handle.toLowerCase() === h.replace(/^@/, '').toLowerCase())
    if (a && !picked.includes(a)) picked.push(a)
  }
  if (picked.length) return { kind: 'picked', agents: picked.slice(0, max), reason: why }
  // An empty list still means “no reply” for older routers. A list of unknown handles never does.
  return { kind: unassigned ? 'unassigned' : handles.length ? 'inconclusive' : 'silent', agents: [], reason: why }
}

// The router's turn without its prompt: the same for every message, so its process can start ahead.
export const routerTurn = (model: string, cwd: string): TurnShape => ({ model, effort: 'low', system: routerSystem(), cwd })

export async function route(opts: {
  engine: Engine
  model: string
  messages: Message[]
  agents: Agent[]
  me: string
  people?: People
  connectors?: Connector[]
  thread?: Message
  threads?: ThreadDigest[]
  team?: boolean
  cwd: string
  account?: string // the folder of the login it runs on (unset: the harness's usual one)
}): Promise<(RoutingDecision | { error: string }) & { usage?: Usage; ms: number }> {
  const started = Date.now()
  let text = ''
  let usage: Usage | undefined
  let error: string | undefined
  for await (const ev of opts.engine.run({ ...routerTurn(opts.model, opts.cwd), ...(opts.account ? { account: opts.account } : {}), prompt: routerPrompt(opts), signal: AbortSignal.timeout(60_000) })) {
    if (ev.type === 'text') text += ev.delta
    else if (ev.type === 'done') {
      text = ev.text || text
      usage = ev.usage
    } else if (ev.type === 'error') error = ev.message
  }
  const ms = Date.now() - started
  if (error) return { error, usage, ms }
  const parsed = parseRoute(text, opts.agents)
  return parsed ? { ...parsed, usage, ms } : { error: L('core.router.routersAnswerWasntInTheFormat'), usage, ms }
}

// Which of the agents an agent's reply mentions need to act on it. Same engine loop as route().
export async function screenHandoff(opts: {
  engine: Engine
  model: string
  reply: string
  author: Agent
  candidates: Agent[]
  messages: Message[]
  members: Agent[]
  me: string
  people?: People
  connectors?: Connector[]
  busy?: Agent[]
  cwd: string
}): Promise<{ agents: Agent[]; reason: string; usage?: Usage; ms: number } | { error: string; usage?: Usage; ms: number }> {
  const started = Date.now()
  let text = ''
  let usage: Usage | undefined
  let error: string | undefined
  for await (const ev of opts.engine.run({
    model: opts.model,
    effort: 'low',
    system: handoffSystem(),
    prompt: handoffPrompt(opts),
    cwd: opts.cwd,
    signal: AbortSignal.timeout(60_000)
  })) {
    if (ev.type === 'text') text += ev.delta
    else if (ev.type === 'done') {
      text = ev.text || text
      usage = ev.usage
    } else if (ev.type === 'error') error = ev.message
  }
  const ms = Date.now() - started
  if (error) return { error, usage, ms }
  // A reply may mention up to three agents, and each one asked needs the turn.
  const parsed = parseRoute(text, opts.candidates, opts.candidates.length)
  return parsed ? { ...parsed, usage, ms } : { error: L('core.router.routersAnswerWasntInTheFormat'), usage, ms }
}

// ---------- calling someone in (proactive) ----------

// After an agent's reply that passes the turn to no one, in a channel with others: whether one of them has
// something concrete to do now, in their own area, because of it. Never to comment or agree: to act.
export const chimeSystem = (): string =>
  L('core.router.inAWorkChatAnAgentJustReplied')

export function chimePrompt(opts: { reply: string; author: Agent; candidates: Agent[]; messages: Message[]; members: Agent[]; me: string; people?: People; connectors?: Connector[]; asked?: string }): string {
  const { reply, author, candidates, messages, members, me, people, connectors = [], asked } = opts
  const name = speaker(members, me, people)
  return [
    L('core.router.candidates'),
    ...candidates.map((a) => `- ${a.handle}: ${describeAgent(a, connectors)}`),
    '',
    ...(asked ? [L('core.router.whatMeAskedOpensandends', { me, opensAndEnds: opensAndEnds(asked, 600) }), ''] : []),
    L('core.router.recentConversation'),
    ...messages.filter(said).slice(-ROUTER_HISTORY).map((m) => `[${name(m)}] ${opensAndEnds(m.text, 500)}`),
    '',
    L('core.router.nameSReplyThatJustEnded', { name: author.name }),
    '<reply>',
    opensAndEnds(reply, REPLY_MAX),
    '</reply>',
    '',
    REPLY_JSON()
  ].join('\n')
}

export function parseChime(text: string, candidates: Agent[]): { agent?: Agent; reason: string } | null {
  const json = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)
  if (!json) return null
  let data: unknown
  try {
    data = JSON.parse(json)
  } catch {
    return null
  }
  if (!data || typeof data !== 'object') return null
  const { handle, reason } = data as { handle?: unknown; reason?: unknown }
  const why = typeof reason === 'string' ? reason.trim().slice(0, 120) : ''
  const h = typeof handle === 'string' ? handle.replace(/^@/, '').toLowerCase() : ''
  const agent = h ? candidates.find((a) => a.handle.toLowerCase() === h) : undefined
  return { ...(agent ? { agent } : {}), reason: why }
}

export async function chimeIn(opts: {
  engine: Engine
  model: string
  reply: string
  author: Agent
  candidates: Agent[]
  messages: Message[]
  members: Agent[]
  me: string
  people?: People
  connectors?: Connector[]
  asked?: string
  cwd: string
}): Promise<{ agent?: Agent; reason: string; usage?: Usage; ms: number } | { error: string; usage?: Usage; ms: number }> {
  const started = Date.now()
  let text = ''
  let usage: Usage | undefined
  let error: string | undefined
  for await (const ev of opts.engine.run({ model: opts.model, effort: 'low', system: chimeSystem(), prompt: chimePrompt(opts), cwd: opts.cwd, signal: AbortSignal.timeout(60_000) })) {
    if (ev.type === 'text') text += ev.delta
    else if (ev.type === 'done') {
      text = ev.text || text
      usage = ev.usage
    } else if (ev.type === 'error') error = ev.message
  }
  const ms = Date.now() - started
  if (error) return { error, usage, ms }
  const parsed = parseChime(text, opts.candidates)
  return parsed ? { ...parsed, usage, ms } : { error: L('core.router.routersAnswerWasntInTheFormat'), usage, ms }
}
