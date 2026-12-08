// Routines (spec §14): a request scheduled for an agent, posted in a
// conversation at a day and time. A tick every 30 s runs whatever is due, so
// it also catches up after the Mac wakes or the app opens again.
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { L, locale } from '../shared/lang'
import { firstSentence } from '../shared/errors'
import type { CoreEvent } from '../shared/rpc'
import { cleanTimes, dateAt, describeSchedule, isoDay, MAX_AGENT_ROUTINES, MAX_TIMES, nextRun, routineCap, validDate, validTime, type Schedule, type Agent, type Connector, type Conversation, type Message, type Routine, type RoutineInput, type Trigger } from '../shared/types'
import type { Db } from './db'
import { routineCut } from './access-policy'
import { nodeOf } from '../shared/node-link'
import { errorReason } from './connectors'
import type { ToolDef } from './gateway'
import type { RoutineEvent } from './runs'
import { questionHeadline, questionsOf } from '../shared/questions'

export { MAX_AGENT_ROUTINES } // the default; each agent's own is agent.maxRoutines

export const TICK_MS = 30_000
export const LATE_GRACE_MS = 12 * 3_600_000 // a run missed by more than this is skipped
const LATE_AFTER_MS = 2 * 60_000 // later than this is "atrasada" in the conversation
export const CONNECTORS_WAIT_MS = 60_000 // a run waits this long, at most, for connectors still connecting
// A reply that fails is tried again in place, after these waits; then it stays failed.
export const RETRY_WAITS_MS = [60_000, 5 * 60_000]

const DAY_KEYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab']
const DAY_KEYS_EN = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] // also understood

export const AGENDAR: ToolDef = {
  name: 'agendar_rotina',
  get description() {
    return L(
      'Agenda uma rotina pra você mesmo: no horário, o app posta o pedido nesta conversa e você roda sozinho, sem ninguém pedir. Use quando pedirem algo pra depois ("daqui a 10 minutos", "toda segunda às 9h", "amanhã cedo", "dia 17 às 9h", "todo dia 5"). Uma data específica, mesmo daqui a semanas ou meses, vai em data (roda uma vez só, naquele dia); todo mês num dia, em dia_do_mes. Mais de um horário no mesmo dia ("às 9h e às 15h") é uma rotina só, com horarios. Também muda uma rotina sua, com substitui.',
      'Schedules a routine for yourself: at the time, the app posts the request in this conversation and you run on your own, without anyone asking. Use it when someone asks for something later ("in 10 minutes", "every Monday at 9am", "tomorrow morning", "on the 17th at 9am", "on the 5th of every month"). A specific date, even weeks or months ahead, goes in data (it runs once, on that day); every month on a day, in dia_do_mes. More than one time on the same day ("at 9am and 3pm") is one routine, with horarios. It also changes one of your routines, with substitui.'
    )
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: {
        nome: { type: 'string', description: L('Nome curto (ex.: "Issues do Linear").', 'Short name (e.g. "Linear issues").') },
        pedido: {
          type: 'string',
          description: L(
            'O que fazer quando rodar, escrito como um pedido completo pra você mesmo. Inclua o contexto que precisar: quando rodar, você vê só as mensagens recentes desta conversa.',
            "What to do when it runs, written as a complete request to yourself. Include the context you'll need: when it runs, you only see this conversation's recent messages."
          )
        },
        horario: { type: 'string', description: L('HH:MM, 24 h, no horário local (o mesmo das mensagens). Pode faltar se data já traz a hora.', 'HH:MM, 24 h, in local time (the same as the messages). May be left out when data has the time.') },
        horarios: {
          type: 'array',
          items: { type: 'string' },
          description: L(
            `Vários horários no mesmo dia, cada um HH:MM (ex.: ["09:00", "13:00", "17:00"]), até ${MAX_TIMES}: uma rotina só, que roda em cada um. Vale com dias ou dia_do_mes; no lugar de horario. Com substitui, mande todos os horários que ela deve ter: o que ficar de fora sai.`,
            `Several times on the same day, each HH:MM (e.g. ["09:00", "13:00", "17:00"]), up to ${MAX_TIMES}: one routine, which runs at each. Goes with dias or dia_do_mes; instead of horario. With substitui, send every time it should have: one left out is taken off.`
          )
        },
        data: {
          type: 'string',
          description: L(
            'Uma data específica, ISO: "2026-11-17" (com horario) ou "2026-11-17T09:00", no horário local. Roda uma vez só, nesse dia, e desliga; ignora dias e uma_vez. Uma data que já passou é recusada.',
            'A specific date, ISO: "2026-11-17" (with horario) or "2026-11-17T09:00", in local time. Runs once, on that day, then turns off; dias and uma_vez are ignored. A date already past is refused.'
          )
        },
        dia_do_mes: { type: 'number', description: L('1 a 31: roda todo mês nesse dia (num mês mais curto, no último dia). Ignora dias.', '1 to 31: runs every month on that day (in a shorter month, on its last day). dias is ignored.') },
        dias: {
          type: 'array',
          items: { type: 'string', enum: DAY_KEYS },
          description: L('Dias da semana em que roda. Sem dias: todos.', 'Days of the week it runs (dom = Sunday … sab = Saturday). No days: every day.')
        },
        uma_vez: { type: 'boolean', description: L('true pra rodar uma vez só (no próximo horário que bate com os dias) e depois desligar.', 'true to run only once (at the next time that matches the days) and then turn off.') },
        substitui: { type: 'string', description: L('Id de uma rotina sua que esta muda.', 'Id of one of your routines that this one changes.') }
      },
      required: ['nome', 'pedido']
    }
  }
}

export const CANCELAR: ToolDef = {
  name: 'cancelar_rotina',
  get description() {
    return L('Apaga uma rotina sua.', 'Deletes one of your routines.')
  },
  get inputSchema() {
    return { type: 'object' as const, properties: { id: { type: 'string', description: L('O id da rotina.', "The routine's id.") } }, required: ['id'] }
  }
}

export const ROUTINE_TOOL_NAMES = new Set([AGENDAR.name, CANCELAR.name])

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
const NOT_A_TRIGGER = (): string => L('Um computador emprestado não serve de gatilho: escolha outro conector.', "A lent computer can't be a trigger: pick another connector.")
export const MAX_EVENT_CHARS = 6_000
const MAX_QUEUED = 20 // calls from outside waiting for a routine's run to end

export interface RoutineDeps {
  db: Db
  runner: {
    runRoutine(r: Routine, when: { scheduledAt: number; late: boolean; event?: RoutineEvent }): Promise<Message | undefined>
    retryRoutine?(r: Routine, when: { scheduledAt: number; late: boolean; event?: RoutineEvent }, messageId: string): Promise<Message | undefined>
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
}

export class Routines {
  private running = new Set<string>()
  private queued = new Map<string, RoutineEvent[]>() // calls from outside waiting for the run before them
  private checking = new Set<string>()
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
      if (r.enabled && r.trigger?.kind === 'poll' && now - (r.trigger.checkedAt ?? 0) >= r.trigger.everyMinutes * 60_000) void this.check(r)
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
    if (!name) throw new Error(L('Dê um nome pra rotina.', 'Give the routine a name.'))
    if (!prompt) throw new Error(L('Escreva o que o agente deve fazer.', 'Write what the agent should do.'))
    if (!agent || agent.archived) throw new Error(L('Escolha um agente.', 'Pick an agent.'))
    if (!conv || !(conv.kind === 'dm' ? conv.name === agent.id : conv.members.includes(agent.id)))
      throw new Error(L(`Escolha a DM com ${agent.name} ou um canal de que ele participa.`, `Pick the DM with ${agent.name} or a channel they're in.`))
    const prev = input.id ? db.routine(input.id) : undefined
    const trigger = input.trigger && this.cleanTrigger(input.trigger, prev?.trigger)
    const date = input.schedule.date
    const monthDay = input.schedule.monthDay
    if (!trigger && date !== undefined && !validDate(date)) throw new Error(L('Data inválida: use AAAA-MM-DD.', 'Invalid date: use YYYY-MM-DD.'))
    if (!trigger && date === undefined && monthDay !== undefined && !(Number.isInteger(monthDay) && monthDay >= 1 && monthDay <= 31)) throw new Error(L('O dia do mês vai de 1 a 31.', 'The day of the month goes from 1 to 31.'))
    if (!trigger && date === undefined && monthDay === undefined && days.length === 0) throw new Error(L('Escolha pelo menos um dia.', 'Pick at least one day.'))
    // Several times a day repeat (a week's days, a day of the month); a date or "once" runs at the first.
    // A client that knows of one time (an older phone app) keeps the others while it keeps the first.
    const given = input.schedule.times ?? (prev?.schedule.times && prev.schedule.time === input.schedule.time ? prev.schedule.times : [input.schedule.time])
    if (!trigger && given.some((t) => !validTime(t.trim()))) throw new Error(L('Horário inválido.', 'Invalid time.'))
    const times = cleanTimes(date !== undefined || input.schedule.once ? given.slice(0, 1) : given)
    if (!trigger && !times.length) throw new Error(L('Horário inválido.', 'Invalid time.'))
    if (times.length > MAX_TIMES) throw new Error(L(`Uma rotina roda em até ${MAX_TIMES} horários por dia.`, `A routine runs at up to ${MAX_TIMES} times a day.`))
    const time = times[0] ?? input.schedule.time
    const many = times.length > 1 ? { times } : {}
    const scope = input.scope ?? prev?.scope
    if (scope === 'channel' && conv.kind !== 'channel') throw new Error(L('Uma rotina do canal posta num canal.', 'A channel routine posts in a channel.'))

    // A date runs once, on its weekday; a day of the month repeats.
    const schedule: Schedule =
      date !== undefined
        ? { days: [new Date(dateAt(date, '12:00')).getDay()], time, once: true, date }
        : monthDay !== undefined
          ? { days: [0, 1, 2, 3, 4, 5, 6], time, ...many, monthDay }
          : { days, time, ...many, ...(input.schedule.once ? { once: true } : {}) }
    // A date that's past is refused when it's turned on (an old one that already ran can still be edited, off).
    if (!trigger && date !== undefined && input.enabled && nextRun(schedule, this.now()) === undefined)
      throw new Error(L(`Essa data já passou (${describeSchedule(schedule).replace(/^Uma vez, /, '')}). Escolha um dia e horário que ainda vão chegar.`, `That date has already passed (${describeSchedule(schedule).replace(/^Once, /, '')}). Pick a day and time still to come.`))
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
    this.store(r)
    if (r.enabled && trigger?.kind === 'poll' && trigger.seen === undefined) void this.check(r) // what's there now doesn't fire
    return r
  }

  // A connector trigger keeps what it has seen while the same check is kept;
  // a webhook keeps its address.
  private cleanTrigger(t: Trigger, prev?: Trigger): Trigger {
    // Its address from outside (hooks-outside.ts) is turned on, off and changed there, never by the form.
    if (t.kind === 'webhook') return prev?.kind === 'webhook' ? { kind: 'webhook', token: prev.token, ...(prev.outside ? { outside: prev.outside } : {}) } : { kind: 'webhook', token: randomBytes(18).toString('base64url') }
    const tool = this.deps.db.tools(t.connectorId).find((x) => x.name === t.tool)
    const c = this.deps.connectors?.list().find((x) => x.id === t.connectorId)
    if (!c) throw new Error(L('Escolha um conector.', 'Pick a connector.'))
    if (nodeOf(c.url)) throw new Error(NOT_A_TRIGGER())
    if (!tool || !tool.enabled || tool.cls !== 'read') throw new Error(L('Escolha uma ferramenta de leitura do conector.', "Pick one of the connector's read tools."))
    const everyMinutes = Math.max(1, Math.round(t.everyMinutes))
    const same = prev?.kind === 'poll' && prev.connectorId === t.connectorId && prev.tool === t.tool && JSON.stringify(prev.args) === JSON.stringify(t.args)
    return { kind: 'poll', connectorId: t.connectorId, tool: t.tool, args: t.args, everyMinutes, ...(same ? { seen: prev.seen, checkedAt: prev.checkedAt } : {}) }
  }

  // What the check finds right now, for the form ("Testar").
  async preview(t: Trigger): Promise<string> {
    if (t.kind !== 'poll') return ''
    const { items } = await this.look(t)
    if (items.length === 1 && items[0]!.whole) return L('A resposta não é uma lista: a rotina vai rodar quando ela mudar.', "The answer isn't a list: the routine will run when it changes.")
    const some = items.length ? `: ${items.slice(0, 3).map((i) => i.title).join('; ')}${items.length > 3 ? '…' : ''}` : ''
    return L(
      `Achei ${items.length} ${items.length === 1 ? 'item' : 'itens'} agora${some}. Eles não disparam: a rotina roda pros que aparecerem depois.`,
      `Found ${items.length} ${items.length === 1 ? 'item' : 'items'} now${some}. They don't fire: the routine runs for the ones that show up later.`
    )
  }

  private async look(t: Extract<Trigger, { kind: 'poll' }>): Promise<{ items: EventItem[]; source: string }> {
    const connector = this.deps.connectors?.list().find((c) => c.id === t.connectorId)
    if (!this.deps.connectors || !connector) throw new Error(L('o conector não existe mais', 'the connector no longer exists'))
    if (nodeOf(connector.url)) throw new Error(NOT_A_TRIGGER())
    const tool = this.deps.db.tools(t.connectorId).find((x) => x.name === t.tool)
    if (!tool || !tool.enabled || tool.cls !== 'read') throw new Error(L(`a ferramenta ${t.tool} não está liberada como leitura`, `the tool ${t.tool} isn't enabled for reading`))
    const r = await this.deps.connectors.call(t.connectorId, t.tool, t.args)
    const text = r.content.map((c) => (c.type === 'text' ? c.text : '')).join('\n')
    if (r.isError) throw new Error(errorReason(r).slice(0, 200))
    return { items: eventItems(text), source: `${connector.name} · ${t.tool}` }
  }

  // One check of a connector trigger. The first one only learns what's there;
  // after that, the first new item runs the routine (one run at a time), and
  // the rest wait for the next check, which comes right after that run.
  private async check(r: Routine): Promise<void> {
    if (r.trigger?.kind !== 'poll' || this.checking.has(r.id) || this.running.has(r.id)) return
    if (this.deps.blocked?.()) return
    this.checking.add(r.id)
    const t = r.trigger
    try {
      const { items, source } = await this.look(t)
      const latest = this.deps.db.routine(r.id)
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
      const latest = this.deps.db.routine(r.id)
      if (latest?.trigger?.kind === 'poll') this.store({ ...latest, trigger: { ...latest.trigger, checkedAt: this.now(), error: e instanceof Error ? e.message : String(e) } })
    } finally {
      this.checking.delete(r.id)
    }
  }

  // A call to http://127.0.0.1:WEBHOOK_PORT/gatilho/<token>, from something on this Mac.
  webhook(token: string, body: string): 'ok' | 'unknown' | 'busy' | 'paused' {
    if (this.deps.paused?.()) return 'paused'
    const r = this.deps.db.routines().find((x) => x.trigger?.kind === 'webhook' && x.trigger.token === token)
    if (!r || !r.enabled) return 'unknown'
    if (this.running.has(r.id)) return 'busy'
    const text = body.trim()
    this.fire(r.id, { scheduledAt: this.now(), late: false, event: { source: L('chamada local', 'local call'), title: text.split('\n')[0]!.slice(0, 120) || L('chamada sem conteúdo', 'call with no content'), body: text.slice(0, MAX_EVENT_CHARS) || L('(vazio)', '(empty)') } })
    return 'ok'
  }

  // A call from outside (hooks-outside.ts), already checked. A routine still running keeps it for when
  // that run ends, in order: a service sends each event once, and the relay hands over at once the
  // calls that waited for this computer. A few at most; past that, the call is refused.
  fromOutside(id: string, event: RoutineEvent): 'ok' | 'off' | 'paused' | 'busy' {
    if (this.deps.paused?.()) return 'paused'
    const r = this.deps.db.routine(id)
    if (!r?.enabled || r.trigger?.kind !== 'webhook') return 'off'
    if (this.running.has(id)) {
      const queue = this.queued.get(id) ?? []
      if (queue.length >= MAX_QUEUED) return 'busy'
      this.queued.set(id, [...queue, event])
      return 'ok'
    }
    this.fire(id, { scheduledAt: this.now(), late: false, event })
    return 'ok'
  }

  // The agent's own routines, for its prompt.
  forAgent(agentId: string): Routine[] {
    return this.deps.db.routines().filter((r) => r.agentId === agentId && r.enabled)
  }

  // `agendar_rotina`: an agent schedules (or changes) a routine for itself, posted where it was asked.
  // `owner`: whom the agent was working for: the routine is theirs.
  // `visible`: whether the person it works for sees a conversation (a routine in someone else's DM isn't theirs to change).
  schedule(agent: Agent, conv: Conversation, args: Record<string, unknown>, owner?: string, visible: (conversationId: string) => boolean = () => true): ToolOutcome {
    const text = (k: string): string => (typeof args[k] === 'string' ? (args[k] as string).trim() : '')
    const fail = (reply: string): ToolOutcome => ({ reply, error: true })
    const replaces = text('substitui')
    const prev = replaces ? this.deps.db.routine(replaces) : undefined
    if (replaces && (prev?.agentId !== agent.id || !visible(prev.conversationId))) return fail(L(`Não achei uma rotina sua com id ${replaces}.`, `I couldn't find a routine of yours with id ${replaces}.`))
    // Changed only for whom it is (mayChange): asked by someone else in a shared channel, the change would run as its person.
    if (prev && !this.mayChange(prev, owner)) return fail(notTheirs(prev))
    const max = routineCap(agent.maxRoutines)
    if (!prev && this.forAgent(agent.id).length >= max) return fail(L(`Você já tem ${max} rotinas ligadas. Cancele uma antes.`, `You already have ${max} routines on. Cancel one first.`))

    const keys = Array.isArray(args['dias']) ? (args['dias'] as unknown[]).map((d) => {
          const k = String(d).toLowerCase().normalize('NFD').replace(/[^a-z]/g, '').slice(0, 3)
          return DAY_KEYS.includes(k) ? DAY_KEYS.indexOf(k) : DAY_KEYS_EN.indexOf(k)
        }) : []
    if (keys.includes(-1)) return fail(L(`Dias inválidos: use ${DAY_KEYS.join(', ')}.`, `Invalid days: use ${DAY_KEYS.join(', ')}.`))
    const when = text('data') ? dateArg(text('data')) : undefined
    if (when === null) return fail(L(`Data inválida: "${text('data')}". Use "2026-11-17" ou "2026-11-17T09:00".`, `Invalid date: "${text('data')}". Use "2026-11-17" or "2026-11-17T09:00".`))
    const several = Array.isArray(args['horarios']) ? (args['horarios'] as unknown[]).map((t) => String(t).trim().padStart(5, '0')) : []
    const time = (several[0] || text('horario') || when?.time || '').padStart(5, '0')
    if (!time.trim() || time === '00000') return fail(L('Falta o horario (HH:MM).', 'Missing horario (HH:MM).'))
    // Always the whole list, even of one: with `substitui`, a time left out is a time taken off.
    const times = { times: several.length && !when ? several : [time] }
    const monthDay = typeof args['dia_do_mes'] === 'number' || (typeof args['dia_do_mes'] === 'string' && args['dia_do_mes'] !== '') ? Number(args['dia_do_mes']) : undefined
    try {
      const routine = this.save({
        id: prev?.id,
        name: text('nome'),
        prompt: text('pedido'),
        agentId: agent.id,
        conversationId: prev?.conversationId ?? conv.id,
        schedule: when ? { days: [], time, once: true, date: when.date } : monthDay !== undefined ? { days: [], time, ...times, monthDay } : { days: keys.length ? keys : [0, 1, 2, 3, 4, 5, 6], time, ...times, once: args['uma_vez'] === true },
        enabled: true,
        createdBy: agent.id
      }, owner)
      return {
        routine,
        reply: L(
          `Rotina ${prev ? 'atualizada' : 'agendada'} (id ${routine.id}): ${describeSchedule(routine.schedule).toLowerCase()}. Próxima vez: ${whenText(routine.nextAt!)}. Ela aparece na tela de Rotinas, onde dá pra mudar ou apagar.`,
          `Routine ${prev ? 'updated' : 'scheduled'} (id ${routine.id}): ${describeSchedule(routine.schedule).toLowerCase()}. Next time: ${whenText(routine.nextAt!)}. It shows up on the Routines screen, where it can be changed or deleted.`
        )
      }
    } catch (e) {
      return fail(e instanceof Error ? e.message : String(e))
    }
  }

  // `cancelar_rotina`
  cancel(agent: Agent, id: string, visible: (conversationId: string) => boolean = () => true, owner?: string): ToolOutcome {
    const r = this.deps.db.routine(id)
    if (r?.agentId !== agent.id || !visible(r.conversationId)) return { reply: L(`Não achei uma rotina sua com id ${id}.`, `I couldn't find a routine of yours with id ${id}.`), error: true }
    if (!this.mayChange(r, owner)) return { reply: notTheirs(r), error: true }
    this.remove(id)
    return { routine: r, reply: L(`Rotina "${r.name}" apagada.`, `Routine "${r.name}" deleted.`) }
  }

  // Whether the person an agent works for (`owner`, unset: the Tucano's owner) may change a routine through it:
  // someone's own routine by them, the team's (a channel's) by an admin.
  private mayChange(r: Routine, owner?: string): boolean {
    const asker = this.deps.db.person(owner ?? this.deps.db.ownerId())
    return r.scope === 'channel' ? asker?.role === 'owner' || asker?.role === 'admin' : (r.owner ?? this.deps.db.ownerId()) === asker?.id
  }

  remove(id: string): void {
    const { db } = this.deps
    // One in a DM: only its person hears it went.
    const c = db.conversationOwner(db.routine(id)?.conversationId ?? '')
    const only = c?.kind === 'dm' ? (c.owner ?? db.ownerId()) : undefined
    db.removeRoutine(id)
    this.deps.emit({ type: 'routine_removed', id, ...(only ? { for: only } : {}) })
  }

  runNow(id: string): void {
    this.fire(id, { scheduledAt: this.now(), late: false })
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
    this.store(next)
    return next
  }

  // Turned on or off as it is (a Tuca card): on, from its next time; off, not until turned on again.
  setEnabled(id: string, on: boolean): Routine | undefined {
    const r = this.deps.db.routine(id)
    if (!r) return undefined
    return this.restore({ ...r, enabled: on })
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

  private runWithRetries(r: Routine, when: { scheduledAt: number; late: boolean; event?: RoutineEvent }): Promise<Message | undefined> {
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
          return !!now && (!r.enabled || now.enabled)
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

  // One run of a routine at a time: if the last one is still going, this one skips.
  // `more`: a connector check left new items, so check again when this run ends.
  private fire(id: string, when: { scheduledAt: number; late: boolean; event?: RoutineEvent }, more = false): void {
    const r = this.deps.db.routine(id)
    if (!r || this.running.has(id)) return
    if (routineCut(this.deps.db, r)) return // its person can no longer see its agent: it doesn't run (until they can)
    this.running.add(id)
    // The first tick comes before the connectors have connected, with what was missed while the
    // app was closed and what is due right then: a run waits for them (a little), or the agent
    // starts without its tools. With none connecting, it starts right now, as before.
    const wait = this.connectorsSettled()
    const run = (wait ? wait.then(() => this.runWithRetries(r, when)) : this.runWithRetries(r, when))
      .then((reply) => {
        if (!reply) return
        const latest = this.deps.db.routine(id)
        if (latest) this.store({ ...latest, lastAt: this.now(), lastMessageId: reply.id })
        const title = `${agentName(this.deps.db, r.agentId)} · ${r.name}`
        const fullText = reply.run?.status === 'done' ? reply.text.trim() : ''
        // A person's routine tells them; the team's, only who asked to be told.
        const to = (latest ?? r).scope === 'channel' ? ((latest ?? r).watchers ?? []) : (latest ?? r).owner ? [(latest ?? r).owner!] : undefined
        if (!to || to.length) this.deps.notify?.(title, outcome(reply), r.conversationId, fullText || undefined, to)
      })
      .catch((e: unknown) => console.error('[routines]', e))
      .finally(() => {
        this.running.delete(id)
        this.runs.delete(run)
        const latest = this.deps.db.routine(id)
        if (more && latest?.trigger?.kind === 'poll') void this.check(latest)
        const queue = this.queued.get(id)
        const next = queue?.shift()
        if (!queue?.length) this.queued.delete(id)
        if (next && latest?.enabled && latest.trigger?.kind === 'webhook') this.fire(id, { scheduledAt: this.now(), late: false, event: next })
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
  const plain = (e: string | undefined): string => (e ?? L('Falhou', 'Failed')).replace(/[.\s]+$/, '')
  for (let i = 0; i < RETRY_WAITS_MS.length && reply?.run?.status === 'failed'; i++) {
    const wait = RETRY_WAITS_MS[i]!
    const base = reply.run.error ?? ''
    const min = Math.round(wait / 60_000)
    // The headline only: the rest of the error says "try again later", and this is the later.
    note(reply, `${firstSentence(plain(base))} ${L(`Tento de novo em ${min} min (tentativa ${i + 2} de ${tries}).`, `Trying again in ${min} min (try ${i + 2} of ${tries}).`)}`)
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
      reply = note(reply, `${plain(reply.run.error)}. ${L(`Tentei ${tries} vezes.`, `Tried ${tries} times.`)}`)
  }
  return reply
}

const notTheirs = (r: Routine): string =>
  L(`A rotina ${r.name} não é de quem pediu: só ${r.scope === 'channel' ? 'um admin' : 'a pessoa dela'} muda.`, `The routine ${r.name} isn't the asker's: only ${r.scope === 'channel' ? 'an admin' : 'its person'} changes it.`)

const agentName = (db: Db, id: string): string => db.agent(id)?.name ?? L('Agente', 'Agent')

// The notification's body: how the run ended, or the start of the reply.
export function outcome(reply: Message): string {
  switch (reply.run?.status) {
    case 'waiting_approval':
      return L('Pediu aprovação pra continuar.', 'Asked for approval to go on.')
    case 'waiting_input':
      return `${L('Perguntou', 'Asked')}: ${questionHeadline(questionsOf(reply.run))}`.trim()
    case 'limit_reached':
      return L('Parou: chegou no limite de tokens do mês.', "Stopped: hit the month's token limit.")
    case 'paused':
      return L('Pausou no teto da resposta. Abra pra continuar.', "Paused at the reply's cap. Open it to go on.")
    case 'failed':
      // The headline only (what happened); the rest is in the conversation.
      return `${reply.run.error ? firstSentence(reply.run.error) : L('Falhou.', 'Failed.')} ${L('Abra pra resolver.', 'Open it to fix it.')}`
    case 'stopped':
      return L('Foi interrompida.', 'Was interrupted.')
  }
  const plain = reply.text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#*_`>[\]]|\(https?:[^)]*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return plain.length > 140 ? `${plain.slice(0, 139)}…` : plain || L('Terminou.', 'Done.')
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
    return [{ key: hash(text), title: L('a resposta mudou', 'the answer changed'), body: text.slice(0, MAX_EVENT_CHARS), whole: true }]
  }
  const list = findList(data, 0)
  if (!list) return [{ key: hash(text), title: L('a resposta mudou', 'the answer changed'), body: text.slice(0, MAX_EVENT_CHARS), whole: true }]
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
