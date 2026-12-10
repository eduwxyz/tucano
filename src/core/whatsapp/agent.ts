// What agents do with WhatsApp: listing, reading and sending (the other tools are in extras.ts and
// groups.ts), the judging of every send against the number's limits, and the sending itself, one
// message at a time per number. The service in index.ts owns the numbers and hands this class what it
// needs (the host).
import { readFile } from 'node:fs/promises'
import { L } from '../../shared/lang'
import { UserError } from '../../shared/errors'
import { ALL_CHATS, accessFor, dayStart, judgeSend, phoneDigits, type SendVerdict, type WhatsAppChat, type WhatsAppNumber } from '../../shared/whatsapp'
import * as cloud from './cloud'
import { describePlan, Extras, notConnected, type Plan, type Spec } from './extras'
import { Groups } from './groups'
import type { WhatsAppMedia } from './media'
import { jidPhone, Unconfirmed, type QrDriver, type QrStatus } from './qr'
import type { NumberRow, WhatsAppStore } from './store'
import { linesOf, listOf, pick, pollOf, READ_DEFAULT, READ_MAX, refusalText, snippet, stamp, str, templateOf } from './tools'

export interface ToolOutcome {
  text: string
  isError?: boolean
  outside?: boolean // it read other people's text
  image?: { data: string; mimeType: string } // base64: what an image message looks like, shown to the agent after the text
  step: { label: string; detail: string }
  // Present when the action waits for a person: nothing was done.
  approval?: { args: Record<string, unknown>; why: string; detail: string; highRisk?: boolean }
}

// What the runner lends a call: the files of the conversation the agent is in, found by their exact name.
export interface ToolCtx {
  file(name: string): { id: string; path: string; name: string } | undefined
}

export interface Runtime {
  driver?: QrDriver
  view: QrStatus // what the QR link says about itself
  error?: string // the official API: what Meta last refused
  paused: Map<string, number> // conversation → agents stay quiet until (someone answered from the phone)
  tail: Promise<unknown> // sends of this number go one at a time
}

// What the service lends: its store, the live state of each number and the screen's refresh.
export interface Host {
  store(): WhatsAppStore
  rt(id: string): Runtime
  keys: Map<string, cloud.CloudCreds>
  cloudOk(): boolean
  view(n: NumberRow, since: number): WhatsAppNumber
  stub(id: string): WhatsAppChat
  changed(): void
  fail(e: unknown): void
  media: WhatsAppMedia // the files of messages
  artifact(id: string): { path: string; name: string } | undefined // a file of a conversation, by id
  speech(data: Buffer): Promise<string | undefined> // an audio's words, when dictation and ffmpeg are there
}

interface Target {
  id: string
  name: string
  kind: 'contact' | 'group'
  phone?: string
}

export const generic = (): string => L('core.whatsapp.agent.somethingWentWrongWithWhatsapp')

export class AgentTools {
  private extras: Extras
  private groups: Groups

  constructor(private h: Host) {
    const shared = { pickNumber: (agentId: string, query: string) => this.pickNumber(agentId, query), usable: (n: NumberRow, agentId: string) => this.usable(n, agentId) }
    this.extras = new Extras(h, shared)
    this.groups = new Groups(h, shared)
  }

  // Asks the phone for a conversation's earlier messages (the screen's button).
  history(n: NumberRow, chat: unknown): Promise<void> {
    return this.extras.history(n, chat)
  }

  // ---------- sending ----------

  private judge(n: NumberRow, agentId: string, chatId: string, text: string, template: boolean): SendVerdict {
    const now = Date.now()
    const since = dayStart(now)
    const known = this.h.store().chat(n.id, chatId)
    const until = this.h.rt(n.id).paused.get(chatId)
    return judgeSend({
      kind: n.kind,
      settings: n.settings,
      access: accessFor(this.h.store().access(n.id), agentId, chatId),
      sentToday: this.h.store().sentToday(n.id, since),
      newToday: this.h.store().newToday(n.id, since),
      text,
      template,
      chat: { ...(known?.inboundAt !== undefined ? { inboundAt: known.inboundAt } : {}), ...(until && until > now ? { pausedUntil: until } : {}), contactedToday: this.h.store().contactedToday(n.id, chatId, since) },
      now
    })
  }

  private refusal(n: NumberRow, chat: string, why: Parameters<typeof refusalText>[0]): string {
    return refusalText(why, { chat, number: n.name, daily: n.settings.dailyLimit, newChats: n.settings.newChatsLimit })
  }

  // One send at a time per number, judged again at the moment it goes (the day may have filled up while it waited).
  private deliver(n: NumberRow, agentId: string, target: Target, plan: Plan): Promise<string> {
    const r = this.h.rt(n.id)
    const run = r.tail.then(async () => {
      const v = this.judge(n, agentId, target.id, plan.judged, !!plan.tpl)
      if (!v.ok) throw new UserError(this.refusal(n, target.name, v.why))
      // Read before the send: a conversation nobody had written in yet is a new one for the day's limit, even after they answer.
      const first = this.h.store().chat(n.id, target.id)?.inboundAt === undefined
      let id: string
      try {
        if (n.kind === 'qr') {
          if (!r.driver || r.view.status !== 'connected') throw notConnected()
          id = await r.driver.send(target.id, await this.extras.outgoing(plan))
        } else {
          const keys = this.h.keys.get(n.id)
          if (!keys || !this.h.cloudOk()) throw notConnected()
          if (plan.tpl) id = await cloud.sendTemplate(keys, target.id, plan.tpl.nome, plan.tpl.idioma, plan.tpl.variaveis)
          else if (plan.file) {
            const mediaId = await cloud.upload(keys, await readFile(plan.file.path), plan.file.mime, plan.file.name)
            id = await cloud.sendMedia(keys, target.id, plan.file.kind, mediaId, plan.sent.trim() || undefined, plan.file.name, plan.reply?.id)
          } else id = await cloud.sendText(keys, target.id, plan.sent, plan.reply?.id)
        }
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
      this.h.store().upsertChat(n.id, { id: target.id, kind: target.kind, ...(known ? {} : { name: target.name }), ...(target.phone ? { phone: target.phone } : {}), lastAt: at })
      const quoted = plan.reply ? { quoted: { id: plan.reply.id, text: snippet(plan.reply.text, 120), ...(plan.reply.sender ? { sender: plan.reply.sender } : {}) } } : {}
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

  // The conversations of a number that this agent may use: its own rows, or every one when it has the "all" row.
  private usable(n: NumberRow, agentId: string): WhatsAppChat[] {
    const rows = this.h.store().access(n.id).filter((a) => a.agentId === agentId)
    if (rows.some((a) => a.chat === ALL_CHATS)) return this.h.store().chats(n.id)
    return rows.map((a) => this.h.store().chat(n.id, a.chat) ?? this.h.stub(a.chat))
  }

  private pickNumber(agentId: string, query: string): NumberRow {
    const mine = this.agentNumbers(agentId)
    if (!query && mine.length === 1) return mine[0]!
    if (!query) throw new UserError(L('core.whatsapp.agent.sayWhichNumberToUseNumero'))
    return pick(mine, query, 'number')
  }

  async call(agent: { id: string; name: string }, name: string, args: Record<string, unknown>, ctx?: ToolCtx): Promise<ToolOutcome> {
    const labels: Record<string, string> = {
      whatsapp_ler: L('core.whatsapp.agent.readOnWhatsapp'),
      whatsapp_enviar: L('core.whatsapp.agent.sendOnWhatsapp'),
      whatsapp_midia: L('core.whatsapp.agent.seeAWhatsappFile'),
      whatsapp_reagir: L('core.whatsapp.agent.reactOnWhatsapp'),
      whatsapp_corrigir: L('core.whatsapp.agent.fixOnWhatsapp'),
      whatsapp_grupo: L('core.whatsapp.agent.whatsappGroup')
    }
    const label = labels[name] ?? L('core.whatsapp.agent.seeWhatsappConversations')
    const a = args && typeof args === 'object' ? args : {}
    try {
      if (name === 'whatsapp_conversas') return this.listTool(agent.id, label)
      if (name === 'whatsapp_ler') return this.readTool(agent.id, a, label)
      if (name === 'whatsapp_enviar') return await this.sendTool(agent.id, a, label, ctx)
      if (name === 'whatsapp_midia') return await this.extras.media(agent.id, a, label)
      if (name === 'whatsapp_reagir') return await this.extras.react(agent.id, a, label)
      if (name === 'whatsapp_corrigir') return await this.extras.correct(agent.id, a, label)
      if (name === 'whatsapp_grupo') return await this.groups.call(agent.id, a, label)
      return { text: L('core.whatsapp.agent.thatWhatsappToolDoesntExist'), isError: true, step: { label, detail: name } }
    } catch (e) {
      if (!(e instanceof UserError)) this.h.fail(e)
      return { text: e instanceof UserError ? e.message : generic(), isError: true, step: { label, detail: str(a['numero']) || name } }
    }
  }

  private listTool(agentId: string, label: string): ToolOutcome {
    const since = dayStart(Date.now())
    const lines: string[] = []
    for (const n of this.agentNumbers(agentId)) {
      const v = this.h.view(n, since)
      const state = v.status === 'connected' ? L('core.whatsapp.agent.connected') : v.status === 'disconnected' ? L('core.whatsapp.agent.disconnected') : L('core.whatsapp.agent.connecting')
      const kind = n.kind === 'cloud' ? L('core.whatsapp.agent.officialApi') : L('core.whatsapp.agent.qrCode')
      lines.push(L('core.whatsapp.agent.numberNameIdIdKindState', { name: n.name, id: n.id, kind, state, hasDescription: !!n.description, description: n.description }))
      lines.push(L('core.whatsapp.agent.todaySenttodayOfDailylimit', { sentToday: v.sentToday, dailyLimit: n.settings.dailyLimit, max: Math.max(0, n.settings.dailyLimit - v.sentToday), newToday: v.newToday, newChatsLimit: n.settings.newChatsLimit }))
      if (n.settings.groupManagers.includes(agentId)) lines.push(L('core.whatsapp.agent.youMayManageGroupsOnThis'))
      const access = this.h.store().access(n.id)
      const all = access.some((x) => x.agentId === agentId && x.chat === ALL_CHATS)
      const chats = this.usable(n, agentId).slice(0, 30)
      if (all) lines.push(L('core.whatsapp.agent.everyConversationOfThisNumber'))
      for (const c of chats) {
        const level = accessFor(access, agentId, c.id)?.level === 'reply' ? L('core.whatsapp.agent.canAnswer') : L('core.whatsapp.agent.readOnly')
        lines.push(L('core.whatsapp.agent.nameIdIdContactLevel', { name: c.name, id: c.id, kind: c.kind, level, hasLastAt: !!c.lastAt, stamp: c.lastAt ? stamp(c.lastAt) : undefined }))
      }
      if (!chats.length && !all) lines.push(L('core.whatsapp.agent.noConversationOpenYet'))
    }
    return { text: lines.length ? lines.join('\n') : L('core.whatsapp.agent.noWhatsappNumberIsOpenTo'), step: { label, detail: '' } }
  }

  private readTool(agentId: string, args: Record<string, unknown>, label: string): ToolOutcome {
    const n = this.pickNumber(agentId, str(args['numero']))
    const q = str(args['conversa'])
    if (!q) throw new UserError(L('core.whatsapp.agent.sayWhichConversationToRead'))
    const chat = pick(this.usable(n, agentId), q, 'chat')
    const asked = Number(args['quantidade'])
    const count = Number.isFinite(asked) && asked >= 1 ? Math.min(READ_MAX, Math.floor(asked)) : READ_DEFAULT
    const messages = this.h.store().messages(n.id, chat.id, count)
    const text = messages.length ? linesOf(messages, chat.name) : L('core.whatsapp.agent.noMessageKeptInThisConversation')
    this.extras.markRead(n, agentId, chat, messages)
    return { text, outside: true, step: { label, detail: `${n.name} · ${chat.name}` } }
  }

  // Starting a conversation with someone new: only for an agent that may answer everyone on the number.
  private async newTarget(n: NumberRow, agentId: string, phone: string): Promise<Target> {
    const digits = phoneDigits(phone)
    if (!digits) throw new UserError(L('core.whatsapp.agent.thatPhoneDoesNotLookValid'))
    if (!this.h.store().access(n.id).some((a) => a.agentId === agentId && a.chat === ALL_CHATS && a.level === 'reply')) {
      throw new UserError(L('core.whatsapp.agent.toStartAConversationWith'))
    }
    let id = digits
    if (n.kind === 'qr') {
      const r = this.h.rt(n.id)
      if (!r.driver || r.view.status !== 'connected') throw notConnected()
      const jid = await r.driver.resolvePhone(digits)
      if (!jid) throw new UserError(L('core.whatsapp.agent.numberDigitsIsntOnWhatsapp', { digits }))
      id = jid
    }
    return this.h.store().chat(n.id, id) ?? { id, name: digits, kind: 'contact', phone: digits }
  }

  // What one send carries, from the agent's arguments: each one is read for its type, never trusted.
  private specOf(args: Record<string, unknown>, ctx: ToolCtx | undefined): Spec {
    if (args['arquivo'] !== undefined && typeof args['arquivo'] !== 'string') throw new UserError(L('core.whatsapp.agent.arquivoIsTheNameOfTheFile'))
    if (args['responder_a'] !== undefined && typeof args['responder_a'] !== 'string') throw new UserError(L('core.whatsapp.agent.responderAIsTheShortIdOf'))
    const nome = str(args['arquivo'])
    const file = nome ? ctx?.file(nome) : undefined
    if (nome && !file) throw new UserError(L('core.whatsapp.agent.iCouldntFindTheFileNomeOnly', { nome }))
    const tpl = templateOf(args['modelo'])
    const poll = pollOf(args['enquete'])
    const replyId = str(args['responder_a'])
    return { text: typeof args['texto'] === 'string' ? args['texto'] : '', ...(tpl ? { tpl } : {}), ...(replyId ? { replyId } : {}), mention: listOf(args['mencionar'], 20), ...(file ? { file } : {}), ...(poll ? { poll } : {}) }
  }

  private async sendTool(agentId: string, args: Record<string, unknown>, label: string, ctx: ToolCtx | undefined): Promise<ToolOutcome> {
    const n = this.pickNumber(agentId, str(args['numero']))
    const spec = this.specOf(args, ctx)
    if (spec.tpl && n.kind !== 'cloud') throw new UserError(L('core.whatsapp.agent.templatesOnlyExistOnTheOfficial'))
    const conversa = str(args['conversa'])
    const telefone = str(args['telefone'])
    if (!conversa && !telefone) throw new UserError(L('core.whatsapp.agent.sayWhoToSendToConversaAn'))
    const target: Target = conversa ? pick(this.usable(n, agentId), conversa, 'chat', true) : await this.newTarget(n, agentId, telefone)
    const step = { label, detail: `${n.name} · ${target.name}` }
    // A refusal that needs no looking at the file or the group comes first, so nothing is read or asked for nothing.
    const early = this.judge(n, agentId, target.id, spec.text || spec.file?.name || spec.poll?.pergunta || '', !!spec.tpl)
    if (!early.ok) return { text: this.refusal(n, target.name, early.why), isError: true, step }
    const plan = await this.extras.plan(n, target, spec)
    const v = this.judge(n, agentId, target.id, plan.judged, !!plan.tpl)
    if (!v.ok) return { text: this.refusal(n, target.name, v.why), isError: true, step }
    if (v.ask) {
      const tpl = plan.tpl
      // Who is tagged is kept as it was resolved (the name, or the phone when there is none), never as the agent typed it.
      const approval = {
        args: {
          numero_id: n.id,
          numero: n.name,
          conversa_id: target.id,
          conversa: target.name,
          texto: plan.text,
          ...(tpl ? { modelo: tpl } : {}),
          ...(v.firstContact ? { primeiro_contato: true } : {}),
          ...(plan.reply ? { responder_a: { id: plan.reply.id, texto: snippet(plan.reply.text, 120) } } : {}),
          ...(plan.mentions.length ? { mencionar: plan.mentions.map((x) => x.name ?? x.phone) } : {}),
          ...(plan.file ? { arquivo: { id: plan.file.id, nome: plan.file.name } } : {}),
          ...(plan.poll ? { enquete: plan.poll } : {})
        },
        why: v.firstContact ? L('core.whatsapp.agent.firstMessageToNameWhoNever', { name: target.name }) : L('core.whatsapp.agent.messageToNameFromTheNumber', { name: target.name, name2: n.name }),
        detail: tpl ? `${tpl.nome} (${tpl.idioma})${tpl.variaveis.length ? `: ${tpl.variaveis.join(' · ')}` : ''}` : plan.file ? `${plan.file.name}${plan.text.trim() ? `: ${plan.text}` : ''}` : plan.poll ? `${plan.poll.pergunta}: ${plan.poll.opcoes.join(' / ')}` : plan.sent
      }
      return { text: L('core.whatsapp.agent.thisMessageWaitsForAPerson'), step, approval }
    }
    return { text: await this.deliver(n, agentId, target, plan), step }
  }

  // What was approved, read back from the stored arguments (the file is found again by its id: it may be gone).
  private specOfApproval(args: Record<string, unknown>): Spec {
    const tpl = templateOf(args['modelo'])
    const poll = pollOf(args['enquete'])
    const arq = args['arquivo'] && typeof args['arquivo'] === 'object' ? (args['arquivo'] as Record<string, unknown>) : undefined
    const found = arq ? this.h.artifact(str(arq['id'])) : undefined
    if (arq && !found) throw new UserError(L('core.whatsapp.agent.fileStrNoLongerExistsNothing', { str: str(arq['nome']) }))
    const reply = args['responder_a'] && typeof args['responder_a'] === 'object' ? str((args['responder_a'] as Record<string, unknown>)['id']) : ''
    return {
      text: typeof args['texto'] === 'string' ? args['texto'] : '',
      ...(tpl ? { tpl } : {}),
      ...(reply ? { replyId: reply } : {}),
      mention: listOf(args['mencionar'], 20),
      ...(arq && found ? { file: { id: str(arq['id']), name: found.name, path: found.path } } : {}),
      ...(poll ? { poll } : {})
    }
  }

  // Does what was approved. Access, the day's limit and the connection are checked again now.
  async approved(agentId: string, args: Record<string, unknown>, tool?: string): Promise<{ ok: boolean; text: string }> {
    try {
      if (tool === 'whatsapp_corrigir') return { ok: true, text: await this.extras.approvedEdit(agentId, args) }
      if (tool === 'whatsapp_grupo') return { ok: true, text: await this.groups.approved(agentId, args) }
      const n = this.h.store().number(str(args['numero_id']))
      if (!n) return { ok: false, text: L('core.whatsapp.agent.thatWhatsappNumberNoLonger') }
      const id = str(args['conversa_id'])
      if (!id) return { ok: false, text: generic() }
      const name = this.h.store().chat(n.id, id)?.name ?? (str(args['conversa']) || id.split('@')[0] || id)
      const spec = this.specOfApproval(args)
      const early = this.judge(n, agentId, id, spec.text || spec.file?.name || spec.poll?.pergunta || '', !!spec.tpl)
      if (!early.ok) return { ok: false, text: this.refusal(n, name, early.why) }
      const target: Target = this.h.store().chat(n.id, id) ?? { id, name, kind: id.endsWith('@g.us') ? 'group' : 'contact', ...(jidPhone(id) ? { phone: jidPhone(id) } : {}) }
      const plan = await this.extras.plan(n, target, spec)
      const v = this.judge(n, agentId, id, plan.judged, !!plan.tpl)
      if (!v.ok) return { ok: false, text: this.refusal(n, name, v.why) }
      return { ok: true, text: await this.deliver(n, agentId, target, plan) }
    } catch (e) {
      if (!(e instanceof UserError)) this.h.fail(e)
      return { ok: false, text: e instanceof UserError ? e.message : generic() }
    }
  }

  // "Always allow": that conversation's sends go alone from now on.
  always(agentId: string, args: Record<string, unknown>): void {
    try {
      const n = this.h.store().number(str(args['numero_id']))
      const chat = str(args['conversa_id'])
      if (!n || !chat || accessFor(this.h.store().access(n.id), agentId, chat)?.level !== 'reply') return
      this.h.store().setSend(n.id, agentId, chat, 'reply', 'auto')
      this.h.changed()
    } catch (e) {
      this.h.fail(e)
    }
  }

  // The sentence of a decision: what is being asked to do, and where.
  what(args: Record<string, unknown>, tool?: string): string {
    const chat = str(args['conversa']) || str(args['conversa_id'])
    const number = str(args['numero']) || str(args['numero_id'])
    if (tool === 'whatsapp_grupo') return this.groups.what(args)
    if (tool === 'whatsapp_corrigir') {
      const text = typeof args['texto'] === 'string' ? snippet(args['texto'], 80) : ''
      return L('core.whatsapp.agent.fixAMessageToTextInChatFrom', { text, chat, number })
    }
    const text = typeof args['texto'] === 'string' ? args['texto'].trim() : ''
    const tpl = templateOf(args['modelo'])
    const arq = args['arquivo'] && typeof args['arquivo'] === 'object' ? str((args['arquivo'] as Record<string, unknown>)['nome']) : ''
    const poll = args['enquete'] && typeof args['enquete'] === 'object' ? str((args['enquete'] as Record<string, unknown>)['pergunta']) : ''
    if (arq) return L('core.whatsapp.agent.sendTheFileArqToChatFrom', { arq, chat, number })
    if (poll) return L('core.whatsapp.agent.sendThePollSnippetToChat', { snippet: snippet(poll, 80), chat, number })
    const shown = tpl ? tpl.nome : text.length > 80 ? `${text.slice(0, 80)}…` : text
    return tpl ? L('core.whatsapp.agent.sendTheTemplateShownToChat', { shown, chat, number }) : L('core.whatsapp.agent.sendShownToChatFromTheNumber', { shown, chat, number })
  }
}
