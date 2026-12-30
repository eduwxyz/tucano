// What agents do with WhatsApp: listing, reading and sending (the other tools are in extras.ts), the
// judging of every send against the number's limits, and the sending itself, one message at a time
// per number. The service in index.ts owns the numbers and hands this class what it needs (the host).
import { cut } from '../../shared/cut'
import { L } from '../../shared/lang'
import { UserError } from '../../shared/errors'
import { ALL_CHATS, accessFor, dayStart, isGroupChat, judgeSend, MAX_TEXT, phoneChat, phoneDigits, windowOpen, type SendVerdict, type WhatsAppChat, type WhatsAppNumber, type WhatsAppTemplate } from '../../shared/whatsapp'
import { fill, preview } from './cloud'
import { describePlan, Extras, notConnected, type Plan, type Spec, type TemplatePick } from './extras'
import type { WhatsAppMedia } from './media'
import type { CloudNumber } from './cloud-number'
import { jidPhone, Unconfirmed, type QrDriver, type QrStatus } from './qr'
import type { NumberRow, WhatsAppStore } from './store'
import { chatKey, fold, linesOf, listOf, neverSends, OutsideError, pick, pollOf, READ_DEFAULT, READ_MAX, refusalText, snippet, stamp, str } from './tools'

const TEMPLATE_VAR_MAX = 1_000
const TEMPLATES_LISTED = 12

export interface ToolOutcome {
  text: string
  isError?: boolean
  outside?: boolean // it read other people's text (or their names)
  seen?: string[] // with `outside`: the conversations it came from (chatKey); none: from no one conversation in particular
  image?: { data: string; mimeType: string } // base64: what an image message looks like, shown to the agent after the text
  step: { label: string; detail: string }
  // Present when the action waits for a person: nothing was done.
  approval?: { args: Record<string, unknown>; why: string; detail: string }
}

// What the runner lends a call: the files of the conversation the agent is in, found by their exact name,
// and how far the run's own rules let something go out alone in a conversation: 'auto' leaves it to the
// number's rule, 'ask' makes it wait for a person, 'off' refuses it (left out: the number's rule alone).
export interface ToolCtx {
  file(name: string): { id: string; path: string; name: string } | undefined
  hold?(numberId: string, chatId: string): Hold
}
export type Hold = 'auto' | 'ask' | 'off'

// The conversation a call is about, once it is known: its words (a name, a message) are in what the call says.
export interface Scope {
  chat?: string // chatKey
}

export interface Runtime {
  driver?: QrDriver
  cloud?: CloudNumber // a number on Meta's official API, with its keys open
  view: QrStatus // what the link says about itself
  paused: Map<string, number> // conversation → agents stay quiet until (someone answered from the phone)
  tail: Promise<unknown> // sends of this number go one at a time
  linking?: Promise<unknown> // a link being swapped: the next waits, so two programs never open the same session
}

// What the service lends: its store, the live state of each number and the screen's refresh.
export interface Host {
  store(): WhatsAppStore
  rt(id: string): Runtime
  view(n: NumberRow, since: number): WhatsAppNumber
  stub(id: string): WhatsAppChat
  changed(): void
  fail(e: unknown): void
  media: WhatsAppMedia // the files of messages
  artifact(id: string): { path: string; name: string } | undefined // a file of a conversation, by id
  speech(data: Buffer): Promise<string | undefined> // an audio's words, when dictation and ffmpeg are there
  templates(n: NumberRow, fresh?: boolean): Promise<WhatsAppTemplate[]> // a cloud number's approved templates (`fresh`: asked of Meta now)
}

interface Target {
  id: string
  name: string
  phone?: string
}

export const generic = (): string => L('core.whatsapp.agent.somethingWentWrongWithWhatsapp')

export class AgentTools {
  private extras: Extras

  constructor(private h: Host) {
    this.extras = new Extras(h, { pickNumber: (agentId: string, query: string) => this.pickNumber(agentId, query), usable: (n: NumberRow, agentId: string) => this.usable(n, agentId) })
  }

  // Asks the phone for a conversation's earlier messages (the screen's button).
  history(n: NumberRow, chat: unknown): Promise<void> {
    return this.extras.history(n, chat)
  }

  // ---------- sending ----------

  // Read from the store each time: the number's limits may have changed since the call began.
  private judge(n: NumberRow, agentId: string, chatId: string, text: string, template = false): SendVerdict {
    const now = Date.now()
    const since = dayStart(now)
    const known = this.h.store().chat(n.id, chatId)
    const until = this.h.rt(n.id).paused.get(chatId)
    const settings = this.h.store().number(n.id)?.settings ?? n.settings
    return judgeSend({
      settings,
      access: accessFor(this.h.store().access(n.id), agentId, chatId),
      sentToday: this.h.store().sentToday(n.id, since),
      newToday: this.h.store().newToday(n.id, since),
      text,
      chat: { ...(known?.inboundAt !== undefined ? { inboundAt: known.inboundAt } : {}), ...(until && until > now ? { pausedUntil: until } : {}), contactedToday: this.h.store().contactedToday(n.id, chatId, since), group: isGroupChat(chatId) },
      now,
      ...(n.kind === 'cloud' ? { cloud: { template } } : {})
    })
  }

  // ---------- Meta's templates (cloud numbers) ----------

  // The approved templates in a line the agent can use; never throws (Meta may be unreachable).
  private async templateList(n: NumberRow): Promise<string> {
    let list: WhatsAppTemplate[]
    try {
      list = await this.h.templates(n)
    } catch (e) {
      return e instanceof UserError ? e.message : generic()
    }
    const usable = list.filter((t) => !t.unsupported)
    // The ones agents can't fill here are named with why, so none is asked for in vain.
    const others = list.filter((t) => t.unsupported).slice(0, TEMPLATES_LISTED).map((t) => `${t.name} (${t.unsupported})`)
    const not = others.length ? ` ${L('core.whatsapp.agent.cantBeSentFromHereOthers', { others: others.join('; ') })}` : ''
    if (!usable.length) return `${L('core.whatsapp.agent.thisNumberHasNoApprovedTemplate')}${not}`
    const shown = usable.slice(0, TEMPLATES_LISTED).map((t) => `${t.name} (${t.language}${t.variables.length ? `, ${t.variables.length} var.` : ''})`)
    return `${L('core.whatsapp.agent.approvedTemplatesShown', { shown: shown.join('; ') })}${not}`
  }

  // A refusal, with what to do next: past the 24 h window, the approved templates.
  private async refusalFor(n: NumberRow, chat: string, why: Parameters<typeof refusalText>[0]): Promise<string> {
    const text = this.refusal(n, chat, why)
    return why === 'needs_template' ? `${text} ${await this.templateList(n)}` : text
  }

  // The template the agent named, found among the approved ones, with its variables in place.
  private async templateOf(n: NumberRow, raw: { name: string; language: string; variables: string[] }, fresh = false): Promise<TemplatePick> {
    if (n.kind !== 'cloud') throw new UserError(L('core.whatsapp.agent.templatesOnlyExistOnNumbers'))
    const list = await this.h.templates(n, fresh)
    const named = list.filter((t) => fold(t.name) === fold(raw.name))
    if (!named.length) throw new UserError(`${L('core.whatsapp.agent.thereIsNoApprovedTemplate', { name: raw.name })} ${await this.templateList(n)}`)
    const lang = (v: string): string => v.toLowerCase().replace('-', '_')
    const t = raw.language ? named.find((x) => lang(x.language) === lang(raw.language)) : named.length === 1 ? named[0] : undefined
    if (!t) throw new UserError(L('core.whatsapp.agent.sayTheTemplatesLanguageNamed', { named: named.map((x) => x.language).join(', ') }))
    if (t.unsupported) throw new UserError(L('core.whatsapp.agent.templateNameCantBeSentFrom', { name: t.name, unsupported: t.unsupported }))
    // Meta refuses a variable with line breaks or tabs: they become spaces.
    const values = raw.variables.map((v) => v.replace(/[\r\n\t]+/g, ' ').replace(/ {4,}/g, '   ').trim())
    if (values.length !== t.variables.length || values.some((v) => !v || v.length > TEMPLATE_VAR_MAX))
      throw new UserError(L('core.whatsapp.agent.templateNameHasVariablescount', { name: t.name, variablesCount: t.variables.length, variables: t.variables.map((v) => `{{${v}}}`).join(', '), hasVariables: !!t.variables.map((v) => `{{${v}}}`).join(', '), snippet: snippet(t.body, 300) }))
    const body = fill(t, values)
    const text = preview(t, body)
    if (text.length > MAX_TEXT) throw new UserError(refusalText('too_long', { chat: '', number: n.name, daily: 0, newChats: 0 }))
    return { name: t.name, language: t.language, variables: values, names: t.variables, text, body, ...(t.header ? { header: t.header } : {}), ...(t.footer ? { footer: t.footer } : {}), ...(t.buttons?.length ? { buttons: t.buttons } : {}), ...(t.hash ? { hash: t.hash } : {}) }
  }

  private refusal(n: NumberRow, chat: string, why: Parameters<typeof refusalText>[0]): string {
    return refusalText(why, { chat, number: n.name, daily: n.settings.dailyLimit, newChats: n.settings.newChatsLimit })
  }

  private isPaused(numberId: string, chatId: string): boolean {
    return (this.h.rt(numberId).paused.get(chatId) ?? 0) > Date.now()
  }

  // One send at a time per number, judged again when its turn comes and once more right before it leaves, after
  // the pause and the "typing…": the day may have filled up, the access changed, or the owner answered from the
  // phone meanwhile. `approved`: a person said yes to it, so a conversation that asks first lets it go (one the
  // owner took over still doesn't).
  private deliver(n: NumberRow, agentId: string, target: Target, plan: Plan, approved: boolean): Promise<string> {
    const r = this.h.rt(n.id)
    const still = (): void => {
      const fresh = this.h.store().number(n.id)
      if (!fresh) throw new UserError(L('core.whatsapp.agent.thatWhatsappNumberNoLonger'))
      const v = this.judge(fresh, agentId, target.id, plan.judged, !!plan.template)
      if (!v.ok) throw new UserError(this.refusal(fresh, target.name, v.why))
      if (this.isPaused(n.id, target.id)) throw new UserError(this.refusal(fresh, target.name, 'paused'))
      if (v.ask && !approved) throw new UserError(L('core.whatsapp.agent.messageToNameNowNeedsApproval', { name: target.name }))
    }
    const run = r.tail.then(async () => {
      still()
      // Read before the send: a conversation nobody had written in yet is a new one for the day's limit, even after they answer.
      const first = !isGroupChat(target.id) && this.h.store().chat(n.id, target.id)?.inboundAt === undefined
      let id: string
      try {
        if (r.cloud && r.view.status === 'connected') id = await r.cloud.send(target.id, this.extras.outgoing(plan), still)
        else if (!r.driver || r.view.status !== 'connected') throw notConnected()
        else id = await r.driver.send(target.id, this.extras.outgoing(plan), still)
      } catch (e) {
        // Not confirmed in time: it may have left, so it is kept (it counts toward the limits) and the agent is still told not to resend.
        if (e instanceof Unconfirmed) this.record(n, agentId, target, e.id, plan, first)
        throw e
      }
      // The message has left: from here on, a failure is logged, never reported to the agent as a failed send.
      this.record(n, agentId, target, id, plan, first)
      return this.reply(n, target)
    })
    r.tail = run.catch(() => undefined)
    return run
  }

  // Writes the sent message down as the agent's. A failure here is logged: the message has already gone.
  private record(n: NumberRow, agentId: string, target: Target, id: string, plan: Plan, first: boolean): void {
    try {
      const known = this.h.store().chat(n.id, target.id)
      const at = Date.now()
      this.h.store().upsertChat(n.id, { id: target.id, ...(known ? {} : { name: target.name }), ...(target.phone ? { phone: target.phone } : {}), lastAt: at })
      const quoted = plan.reply ? { quoted: { id: plan.reply.id, text: snippet(plan.reply.text, 120) } } : {}
      this.h.store().addMessage(n.id, { id, chat: target.id, fromMe: true, at, agentId, first, ...describePlan(plan), ...quoted })
      this.h.changed()
    } catch (e) {
      this.h.fail(e)
    }
  }

  // What the agent reads back after a send: it went, and how many messages the number can still send today.
  private reply(n: NumberRow, target: Target): string {
    try {
      const left = Math.max(0, n.settings.dailyLimit - this.h.store().sentToday(n.id, dayStart(Date.now())))
      return L('core.whatsapp.agent.sentToNameFromTheNumberName2', { name: target.name, name2: n.name, left })
    } catch (e) {
      this.h.fail(e)
      return L('core.whatsapp.agent.sentToNameFromTheNumberName22', { name: target.name, name2: n.name })
    }
  }

  // ---------- what an agent does ----------

  private agentNumbers(agentId: string): NumberRow[] {
    return this.h.store().numbers().filter((n) => this.h.store().access(n.id).some((a) => a.agentId === agentId))
  }

  // The conversations of a number that this agent may use: its own rows, and every contact's when it has the "all" row.
  private usable(n: NumberRow, agentId: string): WhatsAppChat[] {
    const rows = this.h.store().access(n.id).filter((a) => a.agentId === agentId)
    if (rows.some((a) => a.chat === ALL_CHATS)) return this.h.store().chats(n.id).filter((c) => !isGroupChat(c.id) || rows.some((a) => a.chat === c.id))
    return rows.map((a) => this.h.store().chat(n.id, a.chat) ?? this.h.stub(a.chat))
  }

  private pickNumber(agentId: string, query: string): NumberRow {
    const mine = this.agentNumbers(agentId)
    if (!query && mine.length === 1) return mine[0]!
    if (!query) throw new UserError(L('core.whatsapp.agent.sayWhichNumberToUseNumber'))
    return pick(mine, query, 'number')
  }

  async call(agent: { id: string; name: string }, name: string, args: Record<string, unknown>, ctx?: ToolCtx): Promise<ToolOutcome> {
    const labels: Record<string, string> = {
      whatsapp_read: L('core.whatsapp.agent.readOnWhatsapp'),
      whatsapp_send: L('core.whatsapp.agent.sendOnWhatsapp'),
      whatsapp_media: L('core.whatsapp.agent.seeAWhatsappFile'),
      whatsapp_react: L('core.whatsapp.agent.reactOnWhatsapp'),
      whatsapp_edit: L('core.whatsapp.agent.fixOnWhatsapp')
    }
    const label = labels[name] ?? L('core.whatsapp.agent.seeWhatsappConversations')
    const a = args && typeof args === 'object' ? args : {}
    // Once a call has found its conversation, what it says (its contact's name, its messages) came from there.
    const scope: Scope = {}
    const from = (out: ToolOutcome): ToolOutcome => (scope.chat && !out.seen ? { ...out, outside: true, seen: [scope.chat] } : out)
    try {
      if (name === 'whatsapp_chats') return this.listTool(agent.id, label)
      if (name === 'whatsapp_read') return from(this.readTool(agent.id, a, label, scope))
      if (name === 'whatsapp_send') return from(await this.sendTool(agent.id, a, label, ctx, scope))
      if (name === 'whatsapp_media') return from(await this.extras.media(agent.id, a, label, scope))
      if (name === 'whatsapp_react') return from(await this.extras.react(agent.id, a, label, scope, ctx?.hold))
      if (name === 'whatsapp_edit') return from(await this.extras.correct(agent.id, a, label, scope, ctx?.hold))
      return { text: L('core.whatsapp.agent.thatWhatsappToolDoesntExist'), isError: true, step: { label, detail: name } }
    } catch (e) {
      if (!(e instanceof UserError)) this.h.fail(e)
      const out: ToolOutcome = { text: e instanceof UserError ? e.message : generic(), isError: true, step: { label, detail: str(a['number']) || name } }
      // A refusal that lists conversations names their contacts: outside, from none in particular.
      return e instanceof OutsideError ? { ...out, outside: true } : from(out)
    }
  }

  private listTool(agentId: string, label: string): ToolOutcome {
    const since = dayStart(Date.now())
    const lines: string[] = []
    const seen: string[] = [] // the conversations whose names it lists
    for (const n of this.agentNumbers(agentId)) {
      const v = this.h.view(n, since)
      const state = v.status === 'connected' ? L('core.whatsapp.agent.connected') : v.status === 'disconnected' ? L('core.whatsapp.agent.disconnected') : L('core.whatsapp.agent.connecting')
      lines.push(L('core.whatsapp.agent.numberNameIdIdState', { name: n.name, id: n.id, state, hasDescription: !!n.description, description: n.description }))
      lines.push(L('core.whatsapp.agent.todaySenttodayOfDailylimit', { sentToday: v.sentToday, dailyLimit: n.settings.dailyLimit, max: Math.max(0, n.settings.dailyLimit - v.sentToday), newToday: v.newToday, newChatsLimit: n.settings.newChatsLimit }))
      const access = this.h.store().access(n.id)
      const all = access.some((x) => x.agentId === agentId && x.chat === ALL_CHATS)
      const chats = this.usable(n, agentId).slice(0, 30)
      if (n.kind === 'cloud') lines.push(L('core.whatsapp.agent.metasOfficialApiFreeText'))
      if (all) lines.push(L('core.whatsapp.agent.everyConversationOfThisNumber'))
      const now = Date.now()
      for (const c of chats) {
        seen.push(chatKey(n.id, c.id))
        const level = accessFor(access, agentId, c.id)?.level === 'reply' ? L('core.whatsapp.agent.canAnswer') : L('core.whatsapp.agent.readOnly')
        const line = L('core.whatsapp.agent.nameIdIdLevel', { name: c.name, id: c.id, isGroup: isGroupChat(c.id), level, hasLastAt: !!c.lastAt, stamp: c.lastAt ? stamp(c.lastAt) : undefined })
        lines.push(n.kind === 'cloud' && !windowOpen(c.inboundAt, now) ? `${line} ${L('core.whatsapp.agent.templateOnly')}` : line)
      }
      if (!chats.length && !all) lines.push(L('core.whatsapp.agent.noConversationOpenYet'))
    }
    // The names are their contacts' own (a profile name): text from outside, from each conversation listed.
    return { text: lines.length ? lines.join('\n') : L('core.whatsapp.agent.noWhatsappNumberIsOpenTo'), ...(seen.length ? { outside: true, seen } : {}), step: { label, detail: '' } }
  }

  private readTool(agentId: string, args: Record<string, unknown>, label: string, scope: Scope): ToolOutcome {
    const n = this.pickNumber(agentId, str(args['number']))
    const q = str(args['chat'])
    if (!q) throw new UserError(L('core.whatsapp.agent.sayWhichConversationToRead'))
    const chat = pick(this.usable(n, agentId), q, 'chat')
    scope.chat = chatKey(n.id, chat.id)
    const asked = Number(args['count'])
    const count = Number.isFinite(asked) && asked >= 1 ? Math.min(READ_MAX, Math.floor(asked)) : READ_DEFAULT
    const messages = this.h.store().messages(n.id, chat.id, count)
    const text = messages.length ? linesOf(messages, chat.name) : L('core.whatsapp.agent.noMessageKeptInThisConversation')
    this.extras.markRead(n, agentId, chat, messages)
    return { text, outside: true, seen: [scope.chat], step: { label, detail: `${n.name} · ${chat.name}` } }
  }

  // Starting a conversation with someone new: only for an agent that may answer everyone on the number.
  private async newTarget(n: NumberRow, agentId: string, phone: string): Promise<Target> {
    const digits = phoneDigits(phone)
    if (!digits) throw new UserError(L('core.whatsapp.agent.thatPhoneDoesNotLookValid'))
    if (!this.h.store().access(n.id).some((a) => a.agentId === agentId && a.chat === ALL_CHATS && a.level === 'reply')) {
      throw new UserError(L('core.whatsapp.agent.toStartAConversationWith'))
    }
    const r = this.h.rt(n.id)
    // Meta's API can't ask whether a number is on WhatsApp: a send that can't arrive comes back as a failed status.
    if (n.kind === 'cloud') {
      const id = phoneChat(digits)
      return this.h.store().chat(n.id, id) ?? { id, name: digits, phone: digits }
    }
    if (!r.driver || r.view.status !== 'connected') throw notConnected()
    const id = await r.driver.resolvePhone(digits)
    if (!id) throw new UserError(L('core.whatsapp.agent.numberDigitsIsntOnWhatsapp', { digits }))
    return this.h.store().chat(n.id, id) ?? { id, name: digits, phone: digits }
  }

  // What one send carries, from the agent's arguments: each one is read for its type, never trusted.
  private specOf(args: Record<string, unknown>, ctx: ToolCtx | undefined): Spec {
    if (args['file'] !== undefined && typeof args['file'] !== 'string') throw new UserError(L('core.whatsapp.agent.fileIsTheNameOfTheFile'))
    if (args['reply_to'] !== undefined && typeof args['reply_to'] !== 'string') throw new UserError(L('core.whatsapp.agent.replyToIsTheShortIdOf'))
    const fileName = str(args['file'])
    const file = fileName ? ctx?.file(fileName) : undefined
    if (fileName && !file) throw new UserError(L('core.whatsapp.agent.iCouldntFindTheFileNameOnly', { fileName }))
    const poll = pollOf(args['poll'])
    const replyId = str(args['reply_to'])
    return { text: typeof args['text'] === 'string' ? args['text'] : '', ...(replyId ? { replyId } : {}), ...(file ? { file } : {}), ...(poll ? { poll } : {}) }
  }

  // The `template` argument, read for its type: undefined when there is none.
  private rawTemplate(v: unknown): { name: string; language: string; variables: string[] } | undefined {
    if (v === undefined || v === null) return undefined
    const o = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined
    const name = str(o?.['name'])
    if (!o || !name) throw new UserError(L('core.whatsapp.agent.templateIsAnObjectNameLanguage'))
    return { name, language: str(o['language']), variables: Array.isArray(o['variables']) ? o['variables'].slice(0, 30).map((x) => (typeof x === 'string' ? x : typeof x === 'number' ? String(x) : '')) : listOf(o['variables'], 30) }
  }

  // A template goes alone: no text, file, poll or reply with it.
  private async withTemplate(n: NumberRow, spec: Spec, raw: ReturnType<AgentTools['rawTemplate']>, fresh = false): Promise<Spec> {
    if (!raw) return spec
    if (spec.text.trim() || spec.file || spec.poll || spec.replyId) throw new UserError(L('core.whatsapp.agent.templateGoesAloneLeaveOut'))
    return { ...spec, template: await this.templateOf(n, raw, fresh) }
  }

  private async sendTool(agentId: string, args: Record<string, unknown>, label: string, ctx: ToolCtx | undefined, scope: Scope): Promise<ToolOutcome> {
    const n = this.pickNumber(agentId, str(args['number']))
    const raw = this.rawTemplate(args['template'])
    if (raw && n.kind !== 'cloud') throw new UserError(L('core.whatsapp.agent.templatesOnlyExistOnNumbers'))
    let spec = this.specOf(args, ctx)
    const chat = str(args['chat'])
    const phone = str(args['phone'])
    if (!chat && !phone) throw new UserError(L('core.whatsapp.agent.sayWhoToSendToChatAn'))
    const target: Target = chat ? pick(this.usable(n, agentId), chat, 'chat', true) : await this.newTarget(n, agentId, phone)
    scope.chat = chatKey(n.id, target.id)
    const step = { label, detail: `${n.name} · ${target.name}` }
    // A refusal that needs no looking at the file comes first, so nothing is read or asked for nothing.
    const early = this.judge(n, agentId, target.id, spec.text || spec.file?.name || spec.poll?.question || raw?.name || '', !!raw)
    if (!early.ok) return { text: await this.refusalFor(n, target.name, early.why), isError: true, step }
    spec = await this.withTemplate(n, spec, raw)
    const plan = this.extras.plan(n, target, spec)
    const v = this.judge(n, agentId, target.id, plan.judged, !!plan.template)
    if (!v.ok) return { text: await this.refusalFor(n, target.name, v.why), isError: true, step }
    // The agent's own rules for sending, and what it read before, have their say too.
    const held = ctx?.hold?.(n.id, target.id) ?? 'auto'
    if (held === 'off') return { text: neverSends(), isError: true, step }
    if (v.ask || held === 'ask') {
      // Which row lets it answer here: "always" changes that one (the number's whole row, when it answers everyone).
      const own = this.h.store().access(n.id).some((x) => x.agentId === agentId && x.chat === target.id)
      const approval = {
        args: {
          number_id: n.id,
          number: n.name,
          chat_id: target.id,
          chat: target.name,
          text: plan.text,
          ...(v.firstContact ? { first_contact: true } : {}),
          ...(own ? {} : { every_chat: true }),
          ...(plan.reply ? { reply_to: { id: plan.reply.id, text: snippet(plan.reply.text, 120) } } : {}),
          ...(plan.file ? { file: { id: plan.file.id, name: plan.file.name } } : {}),
          ...(plan.poll ? { poll: plan.poll } : {}),
          // What the card shows of a template, and what it was at Meta then: the yes sends only that.
          ...(plan.template
            ? { template: { name: plan.template.name, language: plan.template.language, variables: plan.template.variables, body: plan.template.body, ...(plan.template.header ? { header: plan.template.header } : {}), ...(plan.template.footer ? { footer: plan.template.footer } : {}), ...(plan.template.buttons ? { buttons: plan.template.buttons } : {}), ...(plan.template.hash ? { hash: plan.template.hash } : {}) } }
            : {})
        },
        why: v.firstContact ? L('core.whatsapp.agent.firstMessageToNameWhoNever', { name: target.name }) : L('core.whatsapp.agent.messageToNameFromTheNumber', { name: target.name, name2: n.name }),
        detail: plan.file ? `${plan.file.name}${plan.text.trim() ? `: ${plan.text}` : ''}` : plan.poll ? `${plan.poll.question}: ${plan.poll.options.join(' / ')}` : plan.text
      }
      return { text: L('core.whatsapp.agent.thisMessageWaitsForAPerson'), step, approval }
    }
    return { text: await this.deliver(n, agentId, target, plan, false), step }
  }

  // What was approved, read back from the stored arguments (the file is found again by its id: it may be gone).
  private specOfApproval(args: Record<string, unknown>): Spec {
    const poll = pollOf(args['poll'])
    const file = args['file'] && typeof args['file'] === 'object' ? (args['file'] as Record<string, unknown>) : undefined
    const found = file ? this.h.artifact(str(file['id'])) : undefined
    if (file && !found) throw new UserError(L('core.whatsapp.agent.fileStrNoLongerExistsNothing', { str: str(file['name']) }))
    const reply = args['reply_to'] && typeof args['reply_to'] === 'object' ? str((args['reply_to'] as Record<string, unknown>)['id']) : ''
    return {
      text: typeof args['text'] === 'string' ? args['text'] : '',
      ...(reply ? { replyId: reply } : {}),
      ...(file && found ? { file: { id: str(file['id']), name: found.name, path: found.path } } : {}),
      ...(poll ? { poll } : {})
    }
  }

  // Does what was approved. Access, the day's limit and the connection are checked again now.
  async approved(agentId: string, args: Record<string, unknown>, tool?: string): Promise<{ ok: boolean; text: string }> {
    try {
      if (tool === 'whatsapp_edit') return { ok: true, text: await this.extras.approvedEdit(agentId, args) }
      if (tool === 'whatsapp_react') return { ok: true, text: await this.extras.approvedReact(agentId, args) }
      const n = this.h.store().number(str(args['number_id']))
      if (!n) return { ok: false, text: L('core.whatsapp.agent.thatWhatsappNumberNoLonger') }
      const id = str(args['chat_id'])
      if (!id) return { ok: false, text: generic() }
      const name = this.h.store().chat(n.id, id)?.name ?? (str(args['chat']) || id.split('@')[0] || id)
      const raw = this.rawTemplate(args['template'])
      const spec0 = this.specOfApproval(args)
      // A template was approved with its text filled in: only the variables and the name are sent again.
      let spec: Spec = raw ? { text: '' } : spec0
      const early = this.judge(n, agentId, id, spec.text || spec.file?.name || spec.poll?.question || raw?.name || '', !!raw)
      if (!early.ok) return { ok: false, text: this.refusal(n, name, early.why) }
      // The template is read from Meta now: what goes is what the card showed, or nothing.
      spec = await this.withTemplate(n, spec, raw, true)
      if (spec.template) {
        const was = args['template'] && typeof args['template'] === 'object' ? str((args['template'] as Record<string, unknown>)['hash']) : ''
        const shown = typeof args['text'] === 'string' ? args['text'] : ''
        if (was ? spec.template.hash !== was : spec.template.text !== shown) return { ok: false, text: L('core.whatsapp.agent.templateNameChangedAtMeta', { name: spec.template.name }) }
      }
      const target: Target = this.h.store().chat(n.id, id) ?? { id, name, ...(jidPhone(id) ? { phone: jidPhone(id) } : {}) }
      const plan = this.extras.plan(n, target, spec)
      const v = this.judge(n, agentId, id, plan.judged, !!plan.template)
      if (!v.ok) return { ok: false, text: this.refusal(n, name, v.why) }
      // The owner answered from the phone after the request was made: the yes was for a conversation no one had taken over.
      if (this.isPaused(n.id, id)) return { ok: false, text: this.refusal(n, name, 'paused') }
      return { ok: true, text: await this.deliver(n, agentId, target, plan, true) }
    } catch (e) {
      if (!(e instanceof UserError)) this.h.fail(e)
      return { ok: false, text: e instanceof UserError ? e.message : generic() }
    }
  }

  // "Always allow": the row that lets the agent answer there now sends alone. That is the conversation's own row,
  // or the number's "every conversation" row when the agent answers everyone: no row is made, so none outlives
  // a later change of the number's rules.
  always(agentId: string, args: Record<string, unknown>): void {
    try {
      const n = this.h.store().number(str(args['number_id']))
      const chat = str(args['chat_id'])
      const access = n ? this.h.store().access(n.id) : []
      if (!n || !chat || accessFor(access, agentId, chat)?.level !== 'reply') return
      const mine = access.filter((a) => a.agentId === agentId)
      const row = mine.find((a) => a.chat === chat) ?? mine.find((a) => a.chat === ALL_CHATS)
      if (!row || row.level !== 'reply') return
      this.h.store().setSend(n.id, agentId, row.chat, 'auto')
      this.h.changed()
    } catch (e) {
      this.h.fail(e)
    }
  }

  // The sentence of a decision: what is being asked to do, and where.
  what(args: Record<string, unknown>, tool?: string): string {
    const chat = str(args['chat']) || str(args['chat_id'])
    const number = str(args['number']) || str(args['number_id'])
    if (tool === 'whatsapp_edit') {
      const text = typeof args['text'] === 'string' ? snippet(args['text'], 80) : ''
      return L('core.whatsapp.agent.fixAMessageToTextInChatFrom', { text, chat, number })
    }
    if (tool === 'whatsapp_react') {
      const emoji = str(args['emoji'])
      return emoji ? L('core.whatsapp.agent.reactWithEmojiToAMessage', { emoji, chat, number }) : L('core.whatsapp.agent.takeBackTheReactionToAMessage', { chat, number })
    }
    const text = typeof args['text'] === 'string' ? args['text'].trim() : ''
    const file = args['file'] && typeof args['file'] === 'object' ? str((args['file'] as Record<string, unknown>)['name']) : ''
    const poll = args['poll'] && typeof args['poll'] === 'object' ? str((args['poll'] as Record<string, unknown>)['question']) : ''
    const template = args['template'] && typeof args['template'] === 'object' ? str((args['template'] as Record<string, unknown>)['name']) : ''
    if (template) return L('core.whatsapp.agent.sendTheTemplateTemplateSnippet', { template, snippet: snippet(text, 80), chat, number })
    if (file) return L('core.whatsapp.agent.sendTheFileToChatFrom', { file, chat, number })
    if (poll) return L('core.whatsapp.agent.sendThePollSnippetToChat', { snippet: snippet(poll, 80), chat, number })
    const shown = text.length > 80 ? `${cut(text, 80).text}…` : text
    return L('core.whatsapp.agent.sendShownToChatFromTheNumber', { shown, chat, number })
  }
}
