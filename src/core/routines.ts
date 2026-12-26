// Routines (spec §14): a request scheduled for an agent, posted in a
// conversation at a day and time. A tick every 30 s runs whatever is due, so
// it also catches up after the Mac wakes or the app opens again.
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { L, locale } from '../shared/lang'
import { firstSentence } from '../shared/errors'
import { noteText, resultNote, cardText } from '../shared/result'
import type { CoreEvent } from '../shared/rpc'
import { cleanTimes, dateAt, describeSchedule, isoDay, MAX_AGENT_ROUTINES, MAX_TIMES, nextRun, QUIET_DAY_MAX, QUIET_IDLE_STOP, QUIET_MAX, QUIET_MIN, routineCap, validDate, validTime, type Schedule, type Agent, type Connector, type Conversation, type Message, type Routine, type RoutineInput, type RunStatus, type Trigger } from '../shared/types'
import type { Db } from './db'
import { routineCut } from './access-policy'
import { nodeOf } from '../shared/node-link'
import { errorReason } from './connectors'
import type { ToolDef } from './gateway'
import type { RoutineEvent } from './runs'
import { questionHeadline, questionsOf } from '../shared/questions'
import { progressOf } from './jobs'

export { MAX_AGENT_ROUTINES } // the default; each agent's own is agent.maxRoutines

export const TICK_MS = 30_000
export const LATE_GRACE_MS = 12 * 3_600_000 // a run missed by more than this is skipped
const LATE_AFTER_MS = 2 * 60_000 // later than this is "atrasada" in the conversation
export const CONNECTORS_WAIT_MS = 60_000 // a run waits this long, at most, for connectors still connecting
// A reply that fails is tried again in place, after these waits; then it stays failed.
export const RETRY_WAITS_MS = [60_000, 5 * 60_000]

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const DAY_KEYS_PT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'] // the old keys, also understood

export const SCHEDULE_ROUTINE: ToolDef = {
  name: 'schedule_routine',
  get description() {
    return L('core.routines.schedulesARoutineForYourself')
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: {
        name: { type: 'string', description: L('core.routines.shortNameEGLinearIssues') },
        request: {
          type: 'string',
          description: L('core.routines.whatToDoWhenItRunsWritten')
        },
        time: { type: 'string', description: L('core.routines.hhMm24HInLocalTimeTheSame') },
        times: {
          type: 'array',
          items: { type: 'string' },
          description: L('core.routines.severalTimesOnTheSameDay', { maxTimes: MAX_TIMES })
        },
        date: {
          type: 'string',
          description: L('core.routines.specificDateIso20261117With')
        },
        day_of_month: { type: 'number', description: L('core.routines.n1To31RunsEveryMonthOnThat') },
        days: {
          type: 'array',
          items: { type: 'string', enum: DAY_KEYS },
          description: L('core.routines.daysOfTheWeekItRunsDomSunday')
        },
        once: { type: 'boolean', description: L('core.routines.trueToRunOnlyOnceAtTheNext') },
        replaces: { type: 'string', description: L('core.routines.idOfOneOfYourRoutinesThat') }
      },
      required: ['name', 'request']
    }
  }
}

export const CANCEL_ROUTINE: ToolDef = {
  name: 'cancel_routine',
  get description() {
    return L('core.routines.deletesOneOfYourRoutines')
  },
  get inputSchema() {
    return { type: 'object' as const, properties: { id: { type: 'string', description: L('core.routines.routinesId') } }, required: ['id'] }
  }
}

export const ROUTINE_TOOL_NAMES = new Set([SCHEDULE_ROUTINE.name, CANCEL_ROUTINE.name])

// An agent's date: "2026-11-17", "2026-11-17T09:00" or with a zone ("…T12:00Z", "…T09:00-03:00"),
// which is turned into this computer's day and time. null: not a date.
export function dateArg(v: string): { date: string; time?: string } | null {
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{1,2}:\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/i.exec(v.trim())
  if (!m || !validDate(m[1]!)) return null
  if (!m[2]) return { date: m[1]! }
  const time = m[2].padStart(5, '0')
  if (!validTime(time)) return null
  if (!m[3]) return { date: m[1]!, time }
  const at = new Date(`${m[1]}T${time}:00${m[3].toUpperCase() === 'Z' ? 'Z' : m[3].replace(/^([+-]\d{2})(\d{2})$/, '$1:$2')}`).getTime()
  if (!Number.isFinite(at)) return null
  const d = new Date(at)
  return { date: isoDay(at), time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
}

// "sáb, 18/10, 13:15"
export const whenText = (at: number): string =>
  new Date(at).toLocaleString(locale(), { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace('.', '')

type ToolOutcome = { routine?: Routine; reply: string; error?: boolean }

const MAX_SEEN = 500 // item ids remembered per connector trigger
// A lent computer (shared/node-link.ts) is reached only by an agent working for its person; a check that
// runs on its own, for whoever made the routine, would read it for someone else.
const NOT_A_TRIGGER = (): string => L('core.routines.lentComputerCantBeATrigger')
export const MAX_EVENT_CHARS = 6_000
// Runs of ONE webhook routine at once (TUCANO_ROUTINE_PARALLEL; 1, the default, is one at a time).
export const routineParallel = (): number => Math.max(1, Math.floor(Number(process.env['TUCANO_ROUTINE_PARALLEL'])) || 1)
const MAX_QUEUED = routineParallel() > 1 ? 10_000 : 20 // calls from outside waiting for a routine's run to end

// Learning a service name or recording a poll is bookkeeping, not a new trigger.
function triggerConfig(t?: Trigger): unknown {
  if (t?.kind === 'webhook') return [t.kind, t.token, t.outside?.id, t.outside?.check, t.outside?.pausedAt]
  if (t?.kind === 'quiet') return [t.kind, t.minutes]
  return t && [t.kind, t.connectorId, t.tool, t.args, t.everyMinutes]
}

type Firing = { scheduledAt: number; late: boolean; event?: RoutineEvent; askId?: string; current?: () => boolean }

export interface RoutineDeps {
  db: Db
  runner: {
    runRoutine(r: Routine, when: Firing): Promise<Message | undefined>
    retryRoutine?(r: Routine, when: Firing, messageId: string): Promise<Message | undefined>
    quietSince?(conversationId: string): number | undefined // since when nothing happens there; undefined: something does
    planBack?(agentId: string): Promise<number | undefined> // when the agent's plan is back, if every login it could use is out
  }
  connectors?: { call(id: string, tool: string, args: Record<string, unknown>): Promise<CallToolResult>; list(): Connector[] }
  connectorsReady?: () => Promise<void> | undefined // settles when the connectors connecting have finished (or failed); undefined when none is
  connectorsWaitMs?: number // how long a run waits for that (tests shorten it)
  blocked?: () => boolean // paused, or quiet hours: nothing is due until it ends (then it runs late)
  paused?: () => boolean // paused: a call from outside says so instead of starting a run
  emit: (e: CoreEvent) => void
  notify?: (title: string, shortText: string, conversationId: string, fullText?: string, to?: string[]) => void // to: the people it's for
  now?: () => number
  wait?: (ms: number) => Promise<void> // between tries (tests skip it)
  ran?: (run: RoutineRunReport) => void // each run that ended, for the usage data: how it started, how it ended, how long
}

// What set a run off: the clock, a call from outside, "Rodar agora", a connector's new item, or its conversation going quiet.
export type RoutineStart = 'schedule' | 'webhook' | 'manual' | 'event' | 'quiet'
export interface RoutineRunReport {
  trigger: RoutineStart
  status: RunStatus | 'none' // 'none': it didn't start (no reply)
  ms: number
}

export class Routines {
  private running = new Set<string>()
  private beside = new Map<string, Set<string>>() // by webhook routine: the calls its runs took (routineParallel)
  private revisions = new Map<string, symbol>()
  private checking = new Map<string, symbol>()
  private waking = new Set<string>() // quiet triggers being looked at (quiet)

  private invalidate(id: string): void {
    this.revisions.set(id, Symbol())
    this.checking.delete(id)
  }
  private runs = new Set<Promise<void>>()
  private timer: NodeJS.Timeout | null = null
  private awake = true

  constructor(private deps: RoutineDeps) {}

  private now(): number {
    return this.deps.now?.() ?? Date.now()
  }

  start(): void {
    this.tick()
    this.timer ??= setInterval(() => this.tick(), TICK_MS)
    this.timer.unref()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  // Between the Mac going to sleep and really waking up, nothing is due: the
  // wake catches up, with what was missed marked late.
  setAwake(awake: boolean): void {
    this.awake = awake
    if (awake) this.tick()
  }

  // Runs what is due once, at most, and moves each due routine to its next time.
  tick(): void {
    if (!this.awake || this.deps.blocked?.()) return
    const now = this.now()
    for (const r of this.deps.db.routines()) {
      if (r.enabled && r.trigger?.kind === 'webhook') this.drain(r.id)
      if (r.enabled && r.trigger?.kind === 'poll' && now - (r.trigger.checkedAt ?? 0) >= r.trigger.everyMinutes * 60_000) void this.check(r)
      if (r.enabled && r.trigger?.kind === 'quiet') void this.quiet(r, now)
      if (!r.enabled || r.trigger || r.nextAt === undefined || r.nextAt > now) continue
      // Of the times it missed (asleep, closed), the latest within LATE_GRACE_MS runs, once.
      const scheduledAt = lastMissed(r.schedule, r.nextAt, now)
      // A one-off with no date that missed its time by too much waits for its next matching day.
      const later = r.schedule.once && scheduledAt === undefined && r.schedule.date === undefined ? nextRun(r.schedule, now) : undefined
      this.store(r.schedule.once && later === undefined ? { ...r, enabled: false, nextAt: undefined } : { ...r, nextAt: later ?? nextRun(r.schedule, now) })
      if (scheduledAt === undefined) continue
      this.fire(r.id, { scheduledAt, late: now - scheduledAt > LATE_AFTER_MS })
    }
  }

  // `owner`: the person a new one is for (unset: the Tucano's owner). A 'channel' routine is the
  // team's: it posts in a channel and tells only who watches it.
  save(input: RoutineInput, owner?: string): Routine {
    const { db } = this.deps
    const name = input.name.trim()
    const prompt = input.prompt.trim()
    const agent = db.agent(input.agentId)
    const conv = db.conversation(input.conversationId)
    const days = [...new Set(input.schedule.days)].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort()
    if (!name) throw new Error(L('core.routines.giveTheRoutineAName'))
    if (!prompt) throw new Error(L('core.routines.writeWhatTheAgentShouldDo'))
    if (!agent || agent.archived) throw new Error(L('core.routines.pickAnAgent'))
    if (!conv || !(conv.kind === 'dm' ? conv.name === agent.id : conv.members.includes(agent.id)))
      throw new Error(L('core.routines.pickTheDmWithNameOrAChannel', { name: agent.name }))
    const prev = input.id ? db.routine(input.id) : undefined
    const trigger = input.trigger && this.cleanTrigger(input.trigger, prev?.trigger)
    const date = input.schedule.date
    const monthDay = input.schedule.monthDay
    if (!trigger && date !== undefined && !validDate(date)) throw new Error(L('core.routines.invalidDateUseYyyyMmDd'))
    if (!trigger && date === undefined && monthDay !== undefined && !(Number.isInteger(monthDay) && monthDay >= 1 && monthDay <= 31)) throw new Error(L('core.routines.dayOfTheMonthGoesFrom1To'))
    if (!trigger && date === undefined && monthDay === undefined && days.length === 0) throw new Error(L('core.routines.pickAtLeastOneDay'))
    // Several times a day repeat (a week's days, a day of the month); a date or "once" runs at the first.
    // A client that knows of one time (an older phone app) keeps the others while it keeps the first.
    const given = input.schedule.times ?? (prev?.schedule.times && prev.schedule.time === input.schedule.time ? prev.schedule.times : [input.schedule.time])
    if (!trigger && given.some((t) => !validTime(t.trim()))) throw new Error(L('core.routines.invalidTime'))
    const times = cleanTimes(date !== undefined || input.schedule.once ? given.slice(0, 1) : given)
    if (!trigger && !times.length) throw new Error(L('core.routines.invalidTime'))
    if (times.length > MAX_TIMES) throw new Error(L('core.routines.routineRunsAtUpToMaxtimes', { maxTimes: MAX_TIMES }))
    const time = times[0] ?? input.schedule.time
    const many = times.length > 1 ? { times } : {}
    const scope = input.scope ?? prev?.scope
    if (scope === 'channel' && conv.kind !== 'channel') throw new Error(L('core.routines.channelRoutinePostsInAChannel'))

    // A date runs once, on its weekday; a day of the month repeats.
    const schedule: Schedule =
      date !== undefined
        ? { days: [new Date(dateAt(date, '12:00')).getDay()], time, once: true, date }
        : monthDay !== undefined
          ? { days: [0, 1, 2, 3, 4, 5, 6], time, ...many, monthDay }
          : { days, time, ...many, ...(input.schedule.once ? { once: true } : {}) }
    // A date that's past is refused when it's turned on (an old one that already ran can still be edited, off).
    if (!trigger && date !== undefined && input.enabled && nextRun(schedule, this.now()) === undefined)
      throw new Error(L('core.routines.thatDateHasAlreadyPassed', { describeSchedule: describeSchedule(schedule).replace(/^Uma vez, /, ''), describeSchedule2: describeSchedule(schedule).replace(/^Once, /, '') }))
    const r: Routine = {
      ...prev,
      id: prev?.id ?? randomUUID(),
      name,
      agentId: agent.id,
      conversationId: conv.id,
      prompt,
      schedule,
      trigger,
      enabled: input.enabled,
      nextAt: input.enabled && !trigger ? nextRun(schedule, this.now()) : undefined,
      createdBy: prev ? prev.createdBy : input.createdBy,
      createdAt: prev?.createdAt ?? this.now(),
      ...(scope === 'channel' ? { scope } : { scope: undefined }),
      ...((prev?.owner ?? owner) ? { owner: prev?.owner ?? owner } : {})
    }
    this.invalidate(r.id)
    this.store(r)
    if (r.enabled && trigger?.kind === 'poll' && trigger.seen === undefined) void this.check(r) // what's there now doesn't fire
    return r
  }

  // A connector trigger keeps what it has seen while the same check is kept;
  // a webhook keeps its address.
  private cleanTrigger(t: Trigger, prev?: Trigger): Trigger {
    // Its address from outside (hooks-outside.ts) is turned on, off and changed there, never by the form.
    if (t.kind === 'webhook') return prev?.kind === 'webhook' ? { kind: 'webhook', token: prev.token, ...(prev.outside ? { outside: prev.outside } : {}) } : { kind: 'webhook', token: randomBytes(18).toString('base64url') }
    // Saved again, it starts over on what moved nothing; what it ran today still counts.
    if (t.kind === 'quiet') {
      const minutes = Math.round(Number(t.minutes))
      if (!Number.isFinite(minutes)) throw new Error(L('core.routines.quietPickHowLong'))
      return { kind: 'quiet', minutes: Math.min(QUIET_MAX, Math.max(QUIET_MIN, minutes)), ...(prev?.kind === 'quiet' && prev.fired?.length ? { fired: prev.fired } : {}) }
    }
    const tool = this.deps.db.tools(t.connectorId).find((x) => x.name === t.tool)
    const c = this.deps.connectors?.list().find((x) => x.id === t.connectorId)
    if (!c) throw new Error(L('core.routines.pickAConnector'))
    if (nodeOf(c.url)) throw new Error(NOT_A_TRIGGER())
    if (!tool || !tool.enabled || tool.cls !== 'read') throw new Error(L('core.routines.pickOneOfTheConnectorsRead'))
    const everyMinutes = Math.max(1, Math.round(t.everyMinutes))
    const same = prev?.kind === 'poll' && prev.connectorId === t.connectorId && prev.tool === t.tool && JSON.stringify(prev.args) === JSON.stringify(t.args)
    return { kind: 'poll', connectorId: t.connectorId, tool: t.tool, args: t.args, everyMinutes, ...(same ? { seen: prev.seen, checkedAt: prev.checkedAt } : {}) }
  }

  // What the check finds right now, for the form ("Testar").
  async preview(t: Trigger): Promise<string> {
    if (t.kind !== 'poll') return ''
    const { items } = await this.look(t)
    if (items.length === 1 && items[0]!.whole) return L('core.routines.answerIsntAListTheRoutine')
    const some = items.length ? `: ${items.slice(0, 3).map((i) => i.title).join('; ')}${items.length > 3 ? '…' : ''}` : ''
    return L('core.routines.foundItemscountItemsNowSome', { itemsCount: items.length, some })
  }

  private async look(t: Extract<Trigger, { kind: 'poll' }>): Promise<{ items: EventItem[]; source: string }> {
    const connector = this.deps.connectors?.list().find((c) => c.id === t.connectorId)
    if (!this.deps.connectors || !connector) throw new Error(L('core.routines.connectorNoLongerExists'))
    if (nodeOf(connector.url)) throw new Error(NOT_A_TRIGGER())
    const tool = this.deps.db.tools(t.connectorId).find((x) => x.name === t.tool)
    if (!tool || !tool.enabled || tool.cls !== 'read') throw new Error(L('core.routines.toolToolIsntEnabledForReading', { tool: t.tool }))
    const r = await this.deps.connectors.call(t.connectorId, t.tool, t.args)
    const text = r.content.map((c) => (c.type === 'text' ? c.text : '')).join('\n')
    if (r.isError) throw new Error(errorReason(r).slice(0, 200))
    return { items: eventItems(text), source: `${connector.name} · ${t.tool}` }
  }

  // One check of a connector trigger. The first one only learns what's there;
  // after that, the first new item runs the routine (one run at a time), and
  // the rest wait for the next check, which comes right after that run.
  private async check(r: Routine): Promise<void> {
    if (!r.enabled || r.trigger?.kind !== 'poll' || this.checking.has(r.id) || this.running.has(r.id)) return
    if (this.deps.blocked?.()) return
    const check = Symbol()
    this.checking.set(r.id, check)
    const t = r.trigger
    const current = (): Routine | undefined => {
      const latest = this.deps.db.routine(r.id)
      const trigger = latest?.trigger
      return this.checking.get(r.id) === check && latest?.enabled && trigger?.kind === 'poll' &&
        trigger.connectorId === t.connectorId && trigger.tool === t.tool && JSON.stringify(trigger.args) === JSON.stringify(t.args) ? latest : undefined
    }
    try {
      const { items, source } = await this.look(t)
      const latest = current()
      if (latest?.trigger?.kind !== 'poll') return
      const seen = latest.trigger.seen
      const known = new Set(seen ?? items.map((i) => i.key))
      const fresh = seen ? items.filter((i) => !known.has(i.key)) : []
      const next = fresh[0]
      // Everything in the answer that's been seen stays remembered, however long the list: dropping
      // one would make it new again, and fire again. Room left goes to the latest of those gone from it.
      const listed = new Set(items.map((i) => i.key))
      const here = [...listed].filter((k) => known.has(k) || k === next?.key)
      const gone = [...known].filter((k) => !listed.has(k))
      const keep = [...here, ...gone.slice(Math.max(0, gone.length - Math.max(0, MAX_SEEN - here.length)))]
      this.store({ ...latest, trigger: { ...latest.trigger, seen: keep, checkedAt: this.now(), error: undefined } })
      if (next && latest.enabled) this.fire(r.id, { scheduledAt: this.now(), late: false, event: { source, title: next.title, body: next.body } }, fresh.length > 1)
    } catch (e) {
      const latest = current()
      if (latest?.trigger?.kind === 'poll') this.store({ ...latest, trigger: { ...latest.trigger, checkedAt: this.now(), error: e instanceof Error ? e.message : String(e) } })
    } finally {
      if (this.checking.get(r.id) === check) this.checking.delete(r.id)
    }
  }

  // A call to http://127.0.0.1:WEBHOOK_PORT/gatilho/<token>, from something on this Mac.
  webhook(token: string, body: string): 'ok' | 'unknown' | 'busy' | 'paused' {
    if (this.deps.paused?.()) return 'paused'
    const r = this.deps.db.routines().find((x) => x.trigger?.kind === 'webhook' && x.trigger.token === token)
    if (!r || !r.enabled) return 'unknown'
    if (this.running.has(r.id)) return 'busy'
    const text = body.trim()
    this.fire(r.id, { scheduledAt: this.now(), late: false, event: { source: L('core.routines.localCall'), title: text.split('\n')[0]!.slice(0, 120) || L('core.routines.callWithNoContent'), body: text.slice(0, MAX_EVENT_CHARS) || L('core.routines.empty') } })
    return 'ok'
  }

  // A call from outside (hooks-outside.ts), already checked. A routine with no room for another run
  // (routineParallel) keeps it for when one ends, in order: a service sends each event once, and the relay hands over at once the
  // calls that waited for this computer. A few at most; past that, the call is refused.
  fromOutside(id: string, event: RoutineEvent): 'ok' | 'off' | 'paused' | 'busy' {
    if (this.deps.paused?.()) return 'paused'
    const r = this.deps.db.routine(id)
    if (!r?.enabled || r.trigger?.kind !== 'webhook') return 'off'
    if (!this.deps.db.enqueueRoutineEvent(id, event, this.now(), MAX_QUEUED + 1)) return 'busy'
    // Let the transaction that owns the deduplication ids commit before invoking the runner.
    queueMicrotask(() => this.drain(id))
    return 'ok'
  }

  private drain(id: string): void {
    while (this.next(id)); // every call waiting, each beside the others (routineParallel)
  }

  // Starts the oldest call waiting; true when another may start beside it.
  private next(id: string): boolean {
    if (this.deps.paused?.()) return false
    const taken = this.beside.get(id) ?? new Set<string>()
    if (routineParallel() > 1 ? taken.size >= routineParallel() : this.running.has(id)) return false
    const next = this.deps.db.freeRoutineEvent(id, taken)
    if (!next) return false
    const r = this.deps.db.routine(id)
    if (!r?.enabled || r.trigger?.kind !== 'webhook' || r.trigger.outside?.pausedAt) return false
    this.fire(id, { ...next, late: this.now() - next.scheduledAt > LATE_AFTER_MS })
    return routineParallel() > 1 && !!this.beside.get(id)?.has(next.askId)
  }

  // The agent's own routines, for its prompt.
  forAgent(agentId: string): Routine[] {
    return this.deps.db.routines().filter((r) => r.agentId === agentId && r.enabled)
  }

  // `schedule_routine`: an agent schedules (or changes) a routine for itself, posted where it was asked.
  // `owner`: whom the agent was working for: the routine is theirs.
  // `visible`: whether the person it works for sees a conversation (a routine in someone else's DM isn't theirs to change).
  schedule(agent: Agent, conv: Conversation, args: Record<string, unknown>, owner?: string, visible: (conversationId: string) => boolean = () => true): ToolOutcome {
    const text = (k: string): string => (typeof args[k] === 'string' ? (args[k] as string).trim() : '')
    const fail = (reply: string): ToolOutcome => ({ reply, error: true })
    const replaces = text('replaces')
    const prev = replaces ? this.deps.db.routine(replaces) : undefined
    if (replaces && (prev?.agentId !== agent.id || !visible(prev.conversationId))) return fail(L('core.routines.iCouldntFindARoutineOfYours', { replaces }))
    // Changed only for whom it is (mayChange): asked by someone else in a shared channel, the change would run as its person.
    if (prev && !this.mayChange(prev, owner)) return fail(notTheirs(prev))
    const max = routineCap(agent.maxRoutines)
    if (!prev && this.forAgent(agent.id).length >= max) return fail(L('core.routines.youAlreadyHaveMaxRoutines', { max }))

    const keys = Array.isArray(args['days']) ? (args['days'] as unknown[]).map((d) => {
          const k = String(d).toLowerCase().normalize('NFD').replace(/[^a-z]/g, '').slice(0, 3)
          return DAY_KEYS.includes(k) ? DAY_KEYS.indexOf(k) : DAY_KEYS_PT.indexOf(k)
        }) : []
    if (keys.includes(-1)) return fail(L('core.routines.invalidDaysUseDaykeys', { dayKeys: DAY_KEYS.join(', ') }))
    const when = text('date') ? dateArg(text('date')) : undefined
    if (when === null) return fail(L('core.routines.invalidDateTextUse202611', { text: text('date') }))
    const several = Array.isArray(args['times']) ? (args['times'] as unknown[]).map((t) => String(t).trim().padStart(5, '0')) : []
    const time = (several[0] || text('time') || when?.time || '').padStart(5, '0')
    if (!time.trim() || time === '00000') return fail(L('core.routines.missingHorarioHhMm'))
    // Always the whole list, even of one: with `replaces`, a time left out is a time taken off.
    const times = { times: several.length && !when ? several : [time] }
    const monthDay = typeof args['day_of_month'] === 'number' || (typeof args['day_of_month'] === 'string' && args['day_of_month'] !== '') ? Number(args['day_of_month']) : undefined
    try {
      const routine = this.save({
        id: prev?.id,
        name: text('name'),
        prompt: text('request'),
        agentId: agent.id,
        conversationId: prev?.conversationId ?? conv.id,
        schedule: when ? { days: [], time, once: true, date: when.date } : monthDay !== undefined ? { days: [], time, ...times, monthDay } : { days: keys.length ? keys : [0, 1, 2, 3, 4, 5, 6], time, ...times, once: args['once'] === true },
        enabled: true,
        createdBy: agent.id
      }, owner)
      return {
        routine,
        reply: L('core.routines.routineScheduledIdIdDescribeschedule', { hasPrev: !!prev, id: routine.id, describeSchedule: describeSchedule(routine.schedule).toLowerCase(), whenText: whenText(routine.nextAt!) })
      }
    } catch (e) {
      return fail(e instanceof Error ? e.message : String(e))
    }
  }

  // `cancel_routine`
  cancel(agent: Agent, id: string, visible: (conversationId: string) => boolean = () => true, owner?: string): ToolOutcome {
    const r = this.deps.db.routine(id)
    if (r?.agentId !== agent.id || !visible(r.conversationId)) return { reply: L('core.routines.iCouldntFindARoutineOfYours2', { id }), error: true }
    if (!this.mayChange(r, owner)) return { reply: notTheirs(r), error: true }
    this.remove(id)
    return { routine: r, reply: L('core.routines.routineNameDeleted', { name: r.name }) }
  }

  // Whether the person an agent works for (`owner`, unset: the Tucano's owner) may change a routine through it:
  // someone's own routine by them, the team's (a channel's) by an admin.
  private mayChange(r: Routine, owner?: string): boolean {
    const asker = this.deps.db.person(owner ?? this.deps.db.ownerId())
    return r.scope === 'channel' ? asker?.role === 'owner' || asker?.role === 'admin' : (r.owner ?? this.deps.db.ownerId()) === asker?.id
  }

  remove(id: string): void {
    this.invalidate(id)
    const { db } = this.deps
    // One in a DM: only its person hears it went.
    const c = db.conversationOwner(db.routine(id)?.conversationId ?? '')
    const only = c?.kind === 'dm' ? (c.owner ?? db.ownerId()) : undefined
    db.removeRoutine(id)
    this.deps.emit({ type: 'routine_removed', id, ...(only ? { for: only } : {}) })
  }

  runNow(id: string): void {
    this.fire(id, { scheduledAt: this.now(), late: false }, false, 'manual')
  }

  // Resolves when no routine is running (tests).
  async idle(): Promise<void> {
    while (this.runs.size) await Promise.all(this.runs)
  }

  // An archived agent's routines stop; turning one back on is up to me.
  pauseAgent(agentId: string): void {
    for (const r of this.deps.db.routines()) if (r.agentId === agentId && r.enabled) this.store({ ...r, enabled: false, nextAt: undefined })
  }

  // A routine put back exactly as it was (a Tuca card taken back with Desfazer: one it deleted, edited or
  // turned on or off), with its id, so its runs and its address from outside are its own again. Only when
  // it runs next is worked out again; a date that passed meanwhile comes back off, and so does one whose
  // agent is archived (or gone) now: an archived agent's routines stay off until it comes back.
  restore(r: Routine): Routine {
    const agent = this.deps.db.agent(r.agentId)
    const on = r.enabled && !!agent && !agent.archived && !agent.deleted
    const nextAt = on && !r.trigger ? nextRun(r.schedule, this.now()) : undefined
    const back: Routine = !on || (!r.trigger && nextAt === undefined && r.schedule.date) ? { ...r, enabled: false, nextAt: undefined } : { ...r, nextAt }
    this.invalidate(r.id)
    this.store(back)
    for (const p of r.watchers ?? []) this.deps.db.watchRoutine(r.id, p, true)
    return back
  }

  // Only its request changed (an agent's @handle renamed in it): when it runs next stays as it was, so a
  // run that is due and not taken yet still happens.
  setPrompt(id: string, prompt: string): Routine | undefined {
    const r = this.deps.db.routine(id)
    if (!r || r.prompt === prompt) return r
    const next = { ...r, prompt }
    this.invalidate(id)
    this.store(next)
    return next
  }

  // Turned on or off as it is (a Tuca card): on, from its next time; off, not until turned on again.
  setEnabled(id: string, on: boolean): Routine | undefined {
    const r = this.deps.db.routine(id)
    if (!r) return undefined
    // A quiet one turned back on starts over on what moved nothing.
    const trigger = on && r.trigger?.kind === 'quiet' ? { ...r.trigger, idle: 0 } : r.trigger
    return this.restore({ ...r, enabled: on, ...(trigger ? { trigger } : {}) })
  }

  // A quiet trigger: once nothing has happened in its conversation for its minutes, its agent is woken
  // to keep the work going there. Not while something runs or waits to try again in it (quietSince),
  // not while every login the agent could use is out of its plan, at most QUIET_DAY_MAX times a day.
  // Each run is judged when the next one is due: QUIET_IDLE_STOP in a row whose work moved nothing
  // (src/core/jobs.ts, progressOf), and it turns itself off and says so where it runs.
  private async quiet(r: Routine, now: number): Promise<void> {
    const t = r.trigger
    if (t?.kind !== 'quiet' || this.running.has(r.id) || this.waking.has(r.id)) return
    const since = this.deps.runner.quietSince?.(r.conversationId)
    if (since === undefined) return
    const fired = (t.fired ?? []).filter((at) => now - at < 86_400_000)
    const lastActivity = Math.max(since, r.lastAt ?? 0, fired.at(-1) ?? 0)
    if (now - lastActivity < t.minutes * 60_000) return
    if (fired.length >= QUIET_DAY_MAX) return
    this.waking.add(r.id)
    let back: number | undefined
    try {
      back = await this.deps.runner.planBack?.(r.agentId)
    } finally {
      this.waking.delete(r.id)
    }
    if (back !== undefined && back > now) return
    // Re-check after awaiting planBack: a message or reply may have started in the meantime.
    const sinceAfter = this.deps.runner.quietSince?.(r.conversationId)
    if (sinceAfter === undefined) return
    const latest = this.deps.db.routine(r.id)
    if (!latest?.enabled || latest.trigger?.kind !== 'quiet' || this.running.has(r.id)) return
    const lt = latest.trigger
    const firedLatest = (lt.fired ?? []).filter((at) => now - at < 86_400_000)
    const afterActivity = Math.max(sinceAfter, latest.lastAt ?? 0, firedLatest.at(-1) ?? 0)
    if (now - afterActivity < lt.minutes * 60_000 || firedLatest.length >= QUIET_DAY_MAX) return
    const last = latest.lastMessageId
    const judged = !last || last === lt.judged
    // A person who wrote here or decided an approval since the last run starts the count over, that
    // run included: the agent gets QUIET_IDLE_STOP runs from there. Only a person: the teammates the run
    // called in, and the note of a job that stopped, are that run's own work, and counting them would
    // keep a run that moves nothing from ever stopping.
    const lastAt = last ? (this.deps.db.message(last)?.at ?? 0) : 0
    const personActed = !!last && this.deps.db.personActedSince(r.conversationId, lastAt)
    const idle = personActed ? 0 : judged ? (lt.idle ?? 0) : this.movedNothing(last) ? (lt.idle ?? 0) + 1 : 0
    const trigger = { ...lt, fired: [...firedLatest, now], idle, ...(last ? { judged: last } : {}) }
    if (idle >= QUIET_IDLE_STOP) {
      // While approvals or questions still wait on a person here, hold off without turning the routine off:
      // it stays quiet until a person answers or writes here, then resumes on its own.
      // Kept only when it changes: held, it's looked at every tick, and each save goes to every screen.
      if (this.hasWaiting(r.conversationId, now)) {
        const held = { ...trigger, fired: firedLatest }
        if (JSON.stringify(held) !== JSON.stringify(lt)) this.store({ ...latest, trigger: held })
        return
      }
      return this.tired({ ...latest, trigger: { ...trigger, fired: firedLatest } })
    }
    this.store({ ...latest, trigger })
    this.fire(r.id, { scheduledAt: now, late: false }, false, 'quiet')
  }

  private hasWaiting(conversationId: string, now: number): boolean {
    const { db } = this.deps
    if (db.pendingApprovalsIn(conversationId).some((a) => a.expiresAt > now)) return true
    return db.openQuestions().some((q) => q.conversationId === conversationId)
  }

  // Whether the work a run set off moved nothing: its job got nothing done, nor did the reply itself.
  private movedNothing(replyId: string): boolean {
    const reply = this.deps.db.message(replyId)
    if (!reply?.run) return false
    const job = reply.run.job ? this.deps.db.job(reply.run.job) : undefined
    return !job?.done.length && progressOf(reply.run).length === 0
  }

  // Woken for nothing too many times in a row: off, with a note where it runs and a notice.
  private tired(r: Routine): void {
    const { db, emit } = this.deps
    this.store({ ...r, enabled: false, nextAt: undefined })
    const text = L('core.routines.quietTurnedItselfOff', { name: r.name, n: QUIET_IDLE_STOP })
    const note: Message = { id: randomUUID(), conversationId: r.conversationId, author: { kind: 'system' }, text, at: this.now() }
    db.saveMessage(note)
    emit({ type: 'message', message: note })
    // Unlike a run, going off is something to act on: a team's routine nobody watches tells the owner.
    const to = r.scope === 'channel' ? (r.watchers?.length ? r.watchers : [db.ownerId()]) : r.owner ? [r.owner] : undefined
    this.deps.notify?.(`${agentName(db, r.agentId)} · ${r.name}`, text, r.conversationId, undefined, to)
  }

  // Routines on again (their person came back): each from its next time.
  resume(ids: string[]): void {
    for (const id of ids) {
      const r = this.deps.db.routine(id)
      if (!r?.enabled) continue
      const nextAt = r.trigger ? undefined : nextRun(r.schedule, this.now())
      // A date that passed meanwhile doesn't come back on.
      this.store(!r.trigger && nextAt === undefined && r.schedule.date ? { ...r, enabled: false, nextAt } : { ...r, nextAt })
    }
  }

  private store(r: Routine): void {
    this.deps.db.saveRoutine(r)
    this.deps.emit({ type: 'routine', routine: r })
  }

  private runWithRetries(r: Routine, when: Firing): Promise<Message | undefined> {
    const { runner, db, emit } = this.deps
    return retrying(
      () => runner.runRoutine(r, when),
      runner.retryRoutine && ((messageId) => runner.retryRoutine!(db.routine(r.id) ?? r, when, messageId)),
      {
        db,
        emit,
        wait: this.deps.wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms).unref())),
        // Turning the routine off (or deleting it) stops the tries. One that was already
        // off when it fired (a one-off, or "Rodar agora") still gets them.
        enabled: () => {
          const now = db.routine(r.id)
          return !!now && (!r.enabled || now.enabled) && (when.current?.() ?? true)
        }
      }
    )
  }

  private connectorsSettled(): Promise<void> | undefined {
    const pending = this.deps.connectorsReady?.()
    return pending && this.waitFor(pending)
  }

  private async waitFor(pending: Promise<void>): Promise<void> {
    const ms = this.deps.connectorsWaitMs ?? CONNECTORS_WAIT_MS
    let timer: NodeJS.Timeout | undefined
    const timedOut = new Promise<'timeout'>((resolve) => (timer = setTimeout(() => resolve('timeout'), ms)))
    timer?.unref()
    try {
      const done = await Promise.race([pending.then(() => 'ready' as const, () => 'ready' as const), timedOut])
      if (done === 'timeout') console.warn(`[routines] connectors still connecting after ${Math.round(ms / 1000)}s: running the routine without waiting`)
    } finally {
      clearTimeout(timer)
    }
  }

  // One run of a routine at a time: if the last one is still going, this one skips. Calls from outside
  // may run beside each other instead (routineParallel), each told apart by its askId.
  // `more`: a connector check left new items, so check again when this run ends.
  private fire(id: string, when: Firing, more = false, how?: RoutineStart): void {
    const r = this.deps.db.routine(id)
    const beside = routineParallel() > 1 && when.askId ? when.askId : undefined
    if (!r || (!beside && this.running.has(id))) return
    if (routineCut(this.deps.db, r)) return // its person can no longer see its agent: it doesn't run (until they can)
    this.running.add(id)
    if (beside) this.beside.set(id, (this.beside.get(id) ?? new Set()).add(beside))
    // The first tick comes before the connectors have connected, with what was missed while the
    // app was closed and what is due right then: a run waits for them (a little), or the agent
    // starts without its tools. With none connecting, it starts right now, as before.
    const wait = this.connectorsSettled()
    const began = this.now()
    const trigger: RoutineStart = how ?? (!when.event ? 'schedule' : r.trigger?.kind === 'poll' ? 'event' : 'webhook')
    const revision = this.revisions.get(id)
    const current = (): boolean => {
      const latest = this.deps.db.routine(id)
      if (!latest || this.revisions.get(id) !== revision || this.deps.paused?.() || routineCut(this.deps.db, latest)) return false
      // Compare against the state at dispatch, including already-disabled one-offs and manual runs.
      return latest.enabled === r.enabled && latest.agentId === r.agentId && latest.conversationId === r.conversationId &&
        latest.prompt === r.prompt && latest.createdAt === r.createdAt && JSON.stringify(triggerConfig(latest.trigger)) === JSON.stringify(triggerConfig(r.trigger)) &&
        JSON.stringify(latest.schedule) === JSON.stringify(r.schedule)
    }
    const start = () => {
      if (!current() || (when.askId && !this.deps.db.routineEventWaits(when.askId))) return Promise.resolve(undefined)
      return this.runWithRetries(r, { ...when, current })
    }
    const run = (wait ? wait.then(start) : start())
      .then((reply) => {
        try {
          this.deps.ran?.({ trigger, status: reply?.run?.status ?? 'none', ms: Math.max(0, this.now() - began) })
        } catch {}
        if (!reply) return
        const latest = this.deps.db.routine(id)
        if (latest) this.store({ ...latest, lastAt: this.now(), lastMessageId: reply.id })
        const title = `${agentName(this.deps.db, r.agentId)} · ${r.name}`
        const card = reply.run?.status === 'done' ? reply.run.result : undefined
        const fullText = reply.run?.status === 'done' ? [reply.text.trim(), card && cardText(card)].filter(Boolean).join('\n\n') : ''
        // A person's routine tells them; the team's, only who asked to be told.
        const to = (latest ?? r).scope === 'channel' ? ((latest ?? r).watchers ?? []) : (latest ?? r).owner ? [(latest ?? r).owner!] : undefined
        if (!to || to.length) this.deps.notify?.(title, card ? `${card.title}. ${outcome(reply)}` : outcome(reply), r.conversationId, fullText || undefined, to)
      })
      .catch((e: unknown) => console.error('[routines]', e))
      .finally(() => {
        if (beside) this.beside.get(id)?.delete(beside)
        if (!this.beside.get(id)?.size) {
          this.beside.delete(id)
          this.running.delete(id)
        }
        this.runs.delete(run)
        const latest = this.deps.db.routine(id)
        if (latest?.trigger?.kind === 'poll' && (more || latest.trigger.seen === undefined)) void this.check(latest)
        // A runner that could not start leaves the same event for a later tick, without spinning.
        if (!when.askId || !this.deps.db.routineEventWaits(when.askId)) this.drain(id)
      })
    this.runs.add(run)
  }
}

// The latest time a schedule was due at, from `due` (its nextAt, already past) up to `now`, no
// older than LATE_GRACE_MS. undefined: all of them are older (or it isn't due).
export function lastMissed(s: Schedule, due: number, now: number): number | undefined {
  if (due > now) return undefined
  const from = Math.max(due, now - LATE_GRACE_MS)
  let at = from === due ? due : nextRun(s, from - 1)
  if (at === undefined || at > now) return undefined
  // A one-off runs at its one time; a repeating one, at the latest it reached.
  for (let next = s.once ? undefined : nextRun(s, at); next !== undefined && next <= now; next = nextRun(s, at)) at = next
  return at
}

// Runs a routine, and a reply that failed again in place up to RETRY_WAITS_MS.length times.
// Waiting, the reply says when the next try is; after the last one it says how many there were.
// It stops trying when the person already did something about it: retried it, or turned the routine off.
export async function retrying(
  first: () => Promise<Message | undefined>,
  again: ((messageId: string) => Promise<Message | undefined>) | undefined,
  deps: { db: Db; emit: (e: CoreEvent) => void; wait: (ms: number) => Promise<void>; enabled: () => boolean }
): Promise<Message | undefined> {
  let reply = await first()
  if (!again) return reply
  const tries = RETRY_WAITS_MS.length + 1
  const note = (m: Message, error: string): Message => {
    const saved: Message = { ...m, run: { ...m.run!, error } }
    deps.db.saveMessage(saved)
    deps.emit({ type: 'message', message: saved })
    return saved
  }
  const plain = (e: string | undefined): string => (e ?? L('core.routines.failed')).replace(/[.\s]+$/, '')
  // One the runner already waits to try again by itself (a plan's window, the network) is left to it.
  for (let i = 0; i < RETRY_WAITS_MS.length && reply?.run?.status === 'failed' && !reply.run.retryAt; i++) {
    const wait = RETRY_WAITS_MS[i]!
    const base = reply.run.error ?? ''
    const min = Math.round(wait / 60_000)
    // The headline only: the rest of the error says "try again later", and this is the later.
    note(reply, `${firstSentence(plain(base))} ${L('core.routines.tryingAgainInMinMinTryIOf', { min, i: i + 2, tries })}`)
    await deps.wait(wait)
    const now = deps.db.message(reply.id)
    if (now?.run?.status !== 'failed' || !deps.enabled()) {
      // Someone acted on it meanwhile: the note about the next try goes.
      return now?.run?.status === 'failed' ? note(now, base) : (now ?? reply)
    }
    const next = await again(reply.id)
    if (!next) return deps.db.message(reply.id) ?? reply
    reply = next
    if (reply.run?.status === 'failed' && i === RETRY_WAITS_MS.length - 1)
      reply = note(reply, `${plain(reply.run.error)}. ${L('core.routines.triedTriesTimes', { tries })}`)
  }
  return reply
}

const notTheirs = (r: Routine): string =>
  L('core.routines.routineNameIsntTheAskers', { name: r.name, scope: r.scope })

const agentName = (db: Db, id: string): string => db.agent(id)?.name ?? L('core.routines.agent')

// The notification's body: how the run ended, or the start of the reply.
export function outcome(reply: Message): string {
  switch (reply.run?.status) {
    case 'waiting_approval':
      return L('core.routines.askedForApprovalToGoOn')
    case 'waiting_input':
      return `${L('core.routines.asked')}: ${questionHeadline(questionsOf(reply.run))}`.trim()
    case 'limit_reached':
      return L('core.routines.stoppedHitTheMonthsToken')
    case 'paused':
      return L('core.routines.pausedAtTheReplysCapOpen')
    case 'failed':
      // The headline only (what happened); the rest is in the conversation.
      return `${reply.run.error ? firstSentence(reply.run.error) : L('core.routines.failed2')} ${L('core.routines.openItToFixIt')}`
    case 'stopped':
      return L('core.routines.wasInterrupted')
  }
  // Handed over as a card: what's left for the person, or what came of it.
  const plain = reply.run?.result ? resultNote(reply.run.result) : noteText(reply.text)
  return plain.length > 140 ? `${plain.slice(0, 139)}…` : plain || L('core.routines.done')
}

interface EventItem {
  key: string
  title: string
  body: string
  whole?: boolean // the result isn't a list: the item is the whole result, new when it changes
}

const hash = (s: string): string => createHash('sha1').update(s).digest('hex').slice(0, 16)

// The items in a read tool's result: the first list of objects in its JSON
// (Linear's issues, GitHub's runs, Gmail's messages…), each keyed by its id.
export function eventItems(text: string): EventItem[] {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return [{ key: hash(text), title: L('core.routines.answerChanged'), body: text.slice(0, MAX_EVENT_CHARS), whole: true }]
  }
  const list = findList(data, 0)
  if (!list) return [{ key: hash(text), title: L('core.routines.answerChanged'), body: text.slice(0, MAX_EVENT_CHARS), whole: true }]
  return list.map((o) => {
    const pick = (...keys: string[]): string | undefined => keys.map((k) => o[k]).find((v): v is string | number => typeof v === 'string' || typeof v === 'number')?.toString()
    const json = JSON.stringify(o, null, 1)
    const id = pick('id', 'identifier', 'number', 'url', 'key')
    const title = pick('title', 'name', 'subject', 'summary') ?? id ?? json.slice(0, 80)
    // Linear's id is already the readable one (OAB-65); a uuid isn't.
    const ref = pick('identifier', 'number', 'key') ?? (id && id.length <= 20 && !/^[0-9a-f-]+$/i.test(id) ? id : undefined)
    return { key: id ?? hash(json), title: ref && ref !== title ? `${ref} · ${title}` : title, body: json.slice(0, MAX_EVENT_CHARS) }
  })
}

function findList(v: unknown, depth: number): Record<string, unknown>[] | undefined {
  if (Array.isArray(v)) return v.length === 0 || v.every((x) => x && typeof x === 'object' && !Array.isArray(x)) ? (v as Record<string, unknown>[]) : undefined
  if (!v || typeof v !== 'object' || depth > 3) return undefined
  for (const x of Object.values(v)) {
    const found = findList(x, depth + 1)
    if (found) return found
  }
  return undefined
}
