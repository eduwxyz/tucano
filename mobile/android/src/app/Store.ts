import { Offline, eraseOffline, type MediaDraft, type PendingSend } from './Offline'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { createContext, useContext, useSyncExternalStore } from 'react'
import { delay } from '../core/L'
import { Link } from '../core/Link'
import { MessageIndex } from '../core/MessageIndex'
import { adminCard, approvalParams, batchResult, cardKey, forwardedCards, keepSettled, mayDecide, mayRemember, mergeApprovals, pendingApprovals, replacedCards, sameCard, supported, target, wasForwarded, type BatchAction, type BatchResult, type SingleAction } from '../core/Cards'
import { pushHandle } from '../core/Push'
import { Outgoing } from '../core/Outgoing'
import {
  Agent,
  type AgentDraft,
  Approval,
  WaitingDocument,
  Artifact,
  Ask,
  AskRef,
  Author,
  BrowserView,
  ComputerInfo,
  Connector,
  Conversation,
  type DecodableLike,
  DecodingError,
  decodeWith,
  deepEqual,
  Inbox,
  type InboxProposal,
  Proposal,
  type JSON,
  Memory,
  Message,
  Person,
  Question,
  Routine,
  Settings,
  Skill,
  Snapshot,
  WikiChange,
  WikiHit,
  WikiIndex,
  WikiPage,
  arr,
  bool,
  num,
  obj,
  plain,
  str,
} from '../core/Models'
import type { Answer } from '../core/Questions'
import type { Event, Incoming } from '../core/Wire'
import { t } from '../ui/L10n'
import { Route } from './Nav'
import { Notifications } from './Notifications'
import type { Server } from './Servers'

/** What the server answered when it said no, in its own words, for a form to show. */
export class Refusal extends Error {
  constructor(readonly why: string, readonly offline: boolean = false) {
    super(why)
    this.name = 'Refusal'
  }
}

/** One message's text while it streams in: a row that shows it follows this, and nothing else redraws. */
export class LiveText {
  private _text: string
  private listeners = new Set<() => void>()
  constructor(text: string) {
    this._text = text
  }
  get text(): string {
    return this._text
  }
  set text(v: string) {
    if (v === this._text) return
    this._text = v
    for (const l of [...this.listeners]) l()
  }
  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l)
    return () => this.listeners.delete(l)
  }
  getText = (): string => this._text
}

/** The current text of a streaming message (only this component redraws as words arrive). */
export function useLive(live: LiveText): string {
  return useSyncExternalStore(live.subscribe, live.getText)
}

export type Phase = 'connecting' | 'live' | 'offline' | 'signedOut'

function upsert<T>(list: readonly T[], item: T, id: (t: T) => string): T[] {
  const i = list.findIndex((x) => id(x) === id(item))
  if (i >= 0) {
    const copy = list.slice()
    copy[i] = item
    return copy
  }
  return [...list, item]
}

function isCancel(e: unknown): boolean {
  return e instanceof Error && e.name === 'AbortError'
}

/**
 * One Tucano, live: the snapshot it sends when the line opens, kept current by its events.
 * Everything the screens show comes from here, and every action goes through here. (Store.swift)
 *
 * Observable: `useStore()` re-renders a component when anything here changes, as Compose state
 * does; a reply streaming in word by word changes only its own LiveText (`useLive`).
 */
export class Store {
  static readonly Phase = { Connecting: 'connecting', Live: 'live', Offline: 'offline', SignedOut: 'signedOut' } as const

  private readonly link: Link
  private stopIncoming: (() => void) | null = null
  private closed = false
  // Shared by the chat, Today and the inbox. Two visible copies must not send two decisions.
  private deciding = new Set<string>()
  private sentCards = new Set<string>()
  private settledInboxCards = new Set<string>()

  // MARK: observation
  private listeners = new Set<() => void>()
  private version = 0
  private notifying = false
  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l)
    return () => this.listeners.delete(l)
  }
  getVersion = (): number => this.version
  /** Something the screens read changed: they redraw (once per tick, however many changes). */
  private changed(): void {
    this.version++
    if (this.notifying) return
    this.notifying = true
    queueMicrotask(() => {
      this.notifying = false
      for (const l of [...this.listeners]) l()
    })
  }

  private s = {
    phase: 'connecting' as Phase,
    settings: new Settings({}),
    agents: [] as Agent[],
    conversations: [] as Conversation[],
    approvals: [] as Approval[],
    routines: [] as Routine[],
    memories: [] as Memory[],
    connectors: [] as Connector[],
    skills: [] as Skill[],
    artifacts: [] as Artifact[],
    computers: {} as Record<string, ComputerInfo>, // by agent
    browsers: {} as Record<string, BrowserView>, // by agent
    isolatedComputers: false,
    asks: [] as Ask[], // work handed down the tree (OrgScreen), open or just ended
    org: false, // this Tucano knows who answers to whom (an older one doesn't: nothing of it shows)
    // People: who has access, who this phone is, and what waits on them. An older server sends none of this.
    people: [] as Person[],
    former: [] as Person[],
    you: null as string | null,
    needsName: false,
    inbox: null as Inbox | null,
    route: null as Route | null, // a screen to open from anywhere; the open tab takes it
    wikiRevision: 0,
    problem: null as string | null, // an action that didn't go through, for a banner
    notice: null as string | null, // something that went well, for a moment
    page: null as string | null, // a page of the server's to open in the app
    wholeHistory: new Set<string>() as ReadonlySet<string>,
    revision: 0,
  }

  private set<K extends keyof Store['s']>(k: K, v: Store['s'][K]): void {
    if (this.s[k] === v) return
    this.s[k] = v
    this.changed()
  }

  get phase(): Phase { return this.s.phase }
  set phase(v: Phase) {
    this.set('phase', v)
    if (v === 'signedOut') {
      eraseOffline(this.server.id)
      this.offline.reset()
      this.chatPins = new Set()
      this.favorites = []
      this.muted = []
      this.pushJob?.abort()
      this.registeredToken = null
      this.s.inbox = null
      this.s.approvals = []
      this.approvalView = undefined
      this.deciding.clear()
      this.sentCards.clear()
      this.settledInboxCards.clear()
      this.s.agents = []
      this.s.conversations = []
      this.s.routines = []
      this.s.memories = []
      this.s.skills = []
      this.s.people = []
      this.s.connectors = []
      this.s.artifacts = []
      this.s.revision++
      this.loaded = false
      this.index=new MessageIndex()
      this.drafts.clear()
    }
  }
  get settings(): Settings { return this.s.settings }
  set settings(v: Settings) { this.set('settings', v) }
  get agents(): Agent[] { return this.s.agents }
  set agents(v: Agent[]) { this.set('agents', v) }
  get conversations(): Conversation[] { return this.s.conversations }
  set conversations(v: Conversation[]) { this.set('conversations', v) }
  private approvalView?: { source: Approval[]; inbox: Inbox | null; you: string | null; rows: Approval[] }
  get approvals(): Approval[] {
    const cached = this.approvalView
    if (cached && cached.source === this.s.approvals && cached.inbox === this.inbox && cached.you === this.you) return cached.rows
    const rows = mergeApprovals(this.s.approvals, this.inbox?.approvals ?? []).filter((a) => !a.account || a.account === this.you)
    this.approvalView = { source: this.s.approvals, inbox: this.inbox, you: this.you, rows }
    return rows
  }
  set approvals(v: Approval[]) { this.set('approvals', v) }
  get routines(): Routine[] { return this.s.routines }
  set routines(v: Routine[]) { this.set('routines', v) }
  get memories(): Memory[] { return this.s.memories }
  set memories(v: Memory[]) { this.set('memories', v) }
  get connectors(): Connector[] { return this.s.connectors }
  set connectors(v: Connector[]) { this.set('connectors', v) }
  get skills(): Skill[] { return this.s.skills }
  set skills(v: Skill[]) { this.set('skills', v) }
  get computers(): Record<string, ComputerInfo> { return this.s.computers }
  set computers(v: Record<string, ComputerInfo>) { this.set('computers', v) }
  get browsers(): Record<string, BrowserView> { return this.s.browsers }
  set browsers(v: Record<string, BrowserView>) { this.set('browsers', v) }
  get isolatedComputers(): boolean { return this.s.isolatedComputers }
  set isolatedComputers(v: boolean) { this.set('isolatedComputers', v) }
  get asks(): Ask[] { return this.s.asks }
  set asks(v: Ask[]) { this.set('asks', v) }
  get org(): boolean { return this.s.org }
  set org(v: boolean) { this.set('org', v) }
  get people(): Person[] { return this.s.people }
  set people(v: Person[]) { this.set('people', v) }
  get former(): Person[] { return this.s.former }
  set former(v: Person[]) { this.set('former', v) }
  get you(): string | null { return this.s.you }
  set you(v: string | null) { this.set('you', v) }
  get needsName(): boolean { return this.s.needsName }
  set needsName(v: boolean) { this.set('needsName', v) }
  get inbox(): Inbox | null { return this.s.inbox }
  set inbox(v: Inbox | null) { this.set('inbox', v) }
  get route(): Route | null { return this.s.route }
  set route(v: Route | null) { this.set('route', v) }
  get wikiRevision(): number { return this.s.wikiRevision }
  set wikiRevision(v: number) { this.set('wikiRevision', v) }
  get problem(): string | null { return this.s.problem }
  set problem(v: string | null) { this.set('problem', v) }
  get notice(): string | null { return this.s.notice }
  set notice(v: string | null) { this.set('notice', v) }
  get page(): string | null { return this.s.page }
  set page(v: string | null) { this.set('page', v) }
  /** Conversations whose whole history is here (the snapshot brings only the latest). */
  private cursors = new Map<string, number>()
  get wholeHistory(): ReadonlySet<string> { return this.s.wholeHistory }
  /** Bumped when messages change (not while one streams: that's its LiveText). */
  get revision(): number { return this.s.revision }
  private bumpRevision(): void { this.set('revision', this.s.revision + 1) }

  // The messages, read only through `revision`: a reply streaming in word by word changes its own
  // LiveText, not every screen that lists messages; the other changes come together at most ten
  // times a second (bump). The screens stay still while agents write.
  private index = new MessageIndex()
  private get stored(): ReadonlyMap<string, Message> { return this.index.messages }
  get messages(): ReadonlyMap<string, Message> { return this.stored }
  private lives = new Map<string, LiveText>()
  private pendingText = new Map<string, string>()
  private flushing = false
  private bumping = false
  private lastBump = 0
  private syncing = false // a snapshot is on its way: text chunks before it are in it
  private loaded = false

  /** The conversations on screen, the top one last: quiet notifications, read on the server. */
  private _onScreen: string[] = []
  get onScreen(): readonly string[] { return this._onScreen }
  get openConversation(): string | null { return this._onScreen[this._onScreen.length - 1] ?? null }

  private readonly prefsKey: string
  private drafts = new Map<string, string>()

  constructor(readonly server: Server, token: string) {
    this.offline = new Offline(server.id)
    this.chatPins = this.offline.chatPins()
    this.favorites = this.offline.favorites()
    this.muted = this.offline.muted()
    this.link = new Link(server.origin, token, server.pin)
    const cached = this.offline.recent()
    if (cached) {
      this.s.agents = cached.agents
      this.s.conversations = cached.conversations
      this.s.people = cached.people
      this.s.you = cached.you
      this.index = new MessageIndex(new Map(cached.messages.map(m => [m.id, m])))
    }
    this.prefsKey = `store-${server.id}`
    void this.loadDrafts()
  }

  readonly offline: Offline
  private flushingQueue = false
  enqueue(chat:string,thread:string|null,text:string,media:MediaDraft):boolean {
    if (this.phase === 'signedOut') return false
    try {
      this.offline.enqueue(chat,thread,text,media)
      this.changed()
      void this.flushQueue()
      return true
    } catch {
      this.problem=t('Não consegui guardar o envio neste aparelho.')
      return false
    }
  }
  retryPending(item:PendingSend) {
    if(item.state!=='failed') return
    try {this.offline.setState(item,'queued')} catch {this.problem=t('Não consegui guardar o envio neste aparelho.');return}
    this.changed()
    void this.flushQueue()
  }
  removePending(item:PendingSend) {
    if(item.state==='sending') return
    try {this.offline.discard(item)} catch {this.problem=t('Não consegui remover o envio.');return}
    this.changed()
  }
  private async flushQueue() {
    if(this.flushingQueue || this.closed) return
    this.flushingQueue=true
    try {
      while(this.phase==='live' && !this.closed) {
        const item=this.offline.pending.find(p=>p.state==='queued')
        if(!item) break
        if(!this.conversation(item.conversation)){
          this.offline.setState(item,'failed')
          this.changed()
          continue
        }
        this.offline.setState(item,'sending')
        this.changed()
        const ok=await this.send(item.text,item.conversation,item.thread,
          item.images.map(({name,mime,data})=>({name,mime,data})),item.docs.map(({name,data})=>({name,data})))
        if(this.closed || !this.offline.pending.includes(item)) return
        if(ok) this.offline.discard(item)
        else this.offline.setState(item,'failed')
        this.changed()
      }
    } catch {this.problem=t('Não consegui guardar o envio neste aparelho.')}
    finally {this.flushingQueue=false}
  }

  draftsLoaded = false
  private async loadDrafts(): Promise<void> {
    try {
      const text = await AsyncStorage.getItem(`${this.prefsKey}:drafts`)
      if (!text || this.closed || this.phase === 'signedOut') return
      const saved = JSON.parse(text) as Record<string, string>
      for (const [k, v] of Object.entries(saved)) if (!this.drafts.has(k)) this.drafts.set(k, v)
    } catch {} finally {
      this.draftsLoaded = true
      this.changed()
    }
  }

  draft(conversationId: string, thread: string | null): string {
    return this.drafts.get(`${conversationId}|${thread ?? ''}`) ?? ''
  }
  keepDraft(text: string, conversationId: string, thread: string | null): void {
    if (this.closed || this.phase === 'signedOut') return
    const key = `${conversationId}|${thread ?? ''}`
    const value = text.trim().length > 0 ? text : null
    if ((this.drafts.get(key) ?? null) === value) return
    const hadDraft = this.drafts.has(key)
    if (value === null) this.drafts.delete(key)
    else this.drafts.set(key, value)
    // The inbox only needs the transition, not every keystroke.
    if (thread == null && hadDraft !== (value !== null)) this.changed()
    void AsyncStorage.setItem(`${this.prefsKey}:drafts`, JSON.stringify(Object.fromEntries(this.drafts))).catch(() => {})
  }

  start(): void {
    if (this.stopIncoming !== null || this.closed) return
    this.stopTokens = Notifications.watchToken((token) => this.registerPush(token))
    this.stopIncoming = this.link.incoming((i) => this.handle(i))
  }

  stop(): void {
    this.stopTokens?.()
    this.stopTokens = null
    this.pushJob?.abort()
    this.pushJob = null
    if (Notifications.liveServer === this.server.id) Notifications.liveServer = null
    this.stopIncoming?.()
    this.stopIncoming = null
    this.link.stop()
  }

  close(): void {
    this.stop()
    this.closed = true
  }

  private foreground = true

  /** A conversation came on screen, or went: its notifications quiet, read on the server. */
  opened(conversationId: string): void {
    this._onScreen = [...this._onScreen, conversationId]
    this.tellViewing()
  }
  closedConversation(conversationId: string): void {
    const i = this._onScreen.lastIndexOf(conversationId)
    if (i >= 0) this._onScreen = [...this._onScreen.slice(0, i), ...this._onScreen.slice(i + 1)]
    this.tellViewing()
  }

  private tellViewing(): void {
    const top = this.openConversation
    if (top !== null && this.foreground) this.markRead(top)
    void this.link.viewing(this.foreground ? top : null).catch(() => {})
  }

  markRead(conversationId: string): void {
    if ((this.conversation(conversationId)?.unread ?? 0) <= 0) return
    this.conversations = this.conversations.map((c) => (c.id === conversationId ? c.copy({ unread: 0 }) : c))
    void this.link.call('markRead', { conversationId }).catch(() => {})
  }

  private pausedAt: number | null = null

  /**
   * The app came back: after more than a moment away the line is likely dead (the system froze
   * it, and a quiet line says nothing either way for up to 25 s), so a new one now. After a moment
   * only, the open conversation counts as seen again, and a server that doesn't take that has
   * lost the line too.
   */
  resume(): void {
    this.foreground = true
    const away = this.pausedAt !== null ? (Date.now() - this.pausedAt) / 1000 : 0
    this.pausedAt = null
    if (this.phase !== 'live') {
      this.launch(() => this.reload())
      return
    }
    this.registerPush()
    void (async () => {
      if (Link.stale(away, this.link.quiet())) return this.link.reconnect()
      const top = this.openConversation
      if (top !== null) this.markRead(top)
      if (!(await this.link.viewing(top, true))) this.link.reconnect()
    })()
  }

  /** The app went away: nothing is on screen for the server. */
  pause(): void {
    this.foreground = false
    if (Notifications.liveServer === this.server.id) Notifications.liveServer = null
    this.pausedAt = Date.now()
    void this.link.viewing(null).catch(() => {})
  }

  private async handle(incoming: Incoming): Promise<void> {
    switch (incoming.kind) {
      case 'hello':
        this.phase = 'connecting'
        await this.reload()
        this.tellViewing()
        break
      case 'ping':
        if (this.phase === 'offline') {
          if (this.loaded) {
            this.phase = 'live'
            this.registerPush()
            void this.flushQueue()
          } else await this.reload()
        }
        break
      case 'down':
        if (Notifications.liveServer === this.server.id) Notifications.liveServer = null
        if (this.phase !== 'signedOut') this.phase = 'offline'
        break
      case 'event':
        this.apply(incoming.event)
        break
      case 'notify':
        if (incoming.body === 'signed-out') {
          this.phase = 'signedOut'
          return
        }
        if (!this.foreground && this.registeredToken != null) return
        if (incoming.conversationId && this.muted.includes(incoming.conversationId)) return
        void Notifications.post(this.server, incoming.title, incoming.body, incoming.conversationId, this.openConversation, this.foreground)
        break
      case 'response':
        break
      case 'synced':
        this.syncing = false
        break
    }
  }

  /** The whole state again: when the line opens, and when pulled down. */
  async reload(): Promise<void> {
    // Until the snapshot's answer passes in the stream (.synced): the chunks before it are in it.
    this.syncing = true
    try {
      const snap = await this.link.call('snapshot', Snapshot)
      if (this.closed || this.phase === 'signedOut') return
      this.s.settings = snap.settings
      this.s.agents = snap.agents
      this.s.conversations = snap.conversations
      const previous = this.approvals
      // A pending inbox entry may be the only record on reconnect. Keep a known resolution
      // for that id without retaining history the server stopped showing this person.
      const incoming = new Set(snap.inbox?.approvals.map((a) => a.id))
      this.s.approvals = mergeApprovals(previous.filter((a) => !a.isPending && incoming.has(a.id)), snap.approvals, previous)
      this.s.routines = snap.routines
      this.s.memories = snap.memories
      this.s.connectors = snap.connectors
      this.s.skills = snap.skills
      this.s.isolatedComputers = snap.isolatedComputers
      this.s.artifacts = snap.artifacts
      this.s.computers = Object.fromEntries(snap.computers.map((c) => [c.agentId, c]))
      this.s.browsers = Object.fromEntries(snap.browsers.map((b) => [b.agentId, b]))
      const fresh = new Map<string, Message>()
      for (const m of snap.messages) fresh.set(m.id, keepSettled(m, this.stored.get(m.id)))
      // Only the continuous window is a cursor. Older active threads are outliers.
      const bounds = new Map(Object.entries(snap.since ?? {}))
      if (!snap.since) for (const m of snap.messages) bounds.set(m.conversationId, Math.min(bounds.get(m.conversationId) ?? Infinity, m.at))
      if (this.loaded) for (const m of this.stored.values()) if (!fresh.has(m.id) && m.at < (bounds.get(m.conversationId) ?? -Infinity)) fresh.set(m.id, m)
      const complete = new Set(snap.since ? snap.conversations.map(c => c.id).filter(id => !bounds.has(id)) : [])
      // Preserve previously loaded pages only with evidence that both continuous windows overlap.
      if (this.loaded && snap.since) for (const m of snap.messages) {
        const chat = m.conversationId
        const start = bounds.get(chat)
        if (start == null || m.at < start || !this.stored.has(m.id)) continue
        const prior = this.cursors.get(chat)
        if (this.wholeHistory.has(chat)) complete.add(chat)
        else if (prior != null && m.at >= prior) bounds.set(chat, Math.min(start,prior))
      }
      this.cursors = bounds
      this.s.wholeHistory = complete
      this.index = new MessageIndex(fresh)
      this.pendingText.clear()
      for (const [id, live] of this.lives) live.text = this.stored.get(id)?.text ?? live.text
      this.s.people = snap.people
      this.s.former = snap.former
      this.s.you = snap.you
      this.s.needsName = snap.needsName
      this.s.inbox = snap.you === null ? null : (snap.inbox ?? new Inbox({}))
      this.s.asks = snap.asks
      this.s.org = snap.org
      this.s.revision++
      this.loaded = true
      this.s.phase = 'live'
      this.changed()
      try { this.offline.cache(snap) } catch { /* The connection remains usable without disk space. */ }
      void this.flushQueue()
      this.registerPush()
    } catch (e) {
      this.syncing = false
      if (e instanceof Link.Failure.SignedOut) {
        this.phase = 'signedOut'
        return
      }
      // A key taken off stays said: the snapshot can't come without one (only a hello clears it).
      if (this.phase !== 'signedOut') this.phase = 'offline'
    }
  }

  private apply(e: Event): void {
    switch (e.kind) {
      case 'message': {
        const m = keepSettled(e.message, this.stored.get(e.message.id))
        this.pendingText.delete(m.id)
        this.index.put(m)
        const live = this.lives.get(m.id)
        if (live) live.text = m.text
        this.bump()
        break
      }
      case 'delta':
        // Before the snapshot's answer: already in it.
        if (!this.stored.has(e.id) || this.syncing) return
        this.pendingText.set(e.id, (this.pendingText.get(e.id) ?? '') + e.text)
        this.flushText()
        break
      case 'agent': this.agents = upsert(this.agents, e.agent, (x) => x.id); break
      case 'conversation': this.conversations = upsert(this.conversations, e.conversation, (x) => x.id); break
      case 'conversationRemoved': this.conversations = this.conversations.filter((c) => c.id !== e.id); break
      case 'messagesRemoved':
        for (const id of e.ids) this.pendingText.delete(id)
        this.index.remove(e.ids)
        this.bump()
        break
      case 'approval': this.approvals = mergeApprovals(this.s.approvals, [e.approval]); break
      case 'routine': this.routines = upsert(this.routines, e.routine, (x) => x.id); break
      case 'routineRemoved': this.routines = this.routines.filter((r) => r.id !== e.id); break
      case 'memory': this.memories = upsert(this.memories, e.memory, (x) => x.id); break
      case 'memoryRemoved': this.memories = this.memories.filter((m) => m.id !== e.id); break
      case 'connector': this.connectors = upsert(this.connectors, e.connector, (x) => x.id); break
      case 'connectorRemoved': this.connectors = this.connectors.filter((c) => c.id !== e.id); break
      case 'skill': this.skills = upsert(this.skills, e.skill, (x) => x.id); break
      case 'skillRemoved': this.skills = this.skills.filter((s) => s.id !== e.id); break
      case 'artifact': this.s.artifacts = upsert(this.s.artifacts, e.artifact, (x) => x.id); this.changed(); break
      case 'computer': this.computers = { ...this.computers, [e.computer.agentId]: e.computer }; break
      case 'browser': this.browsers = { ...this.browsers, [e.view.agentId]: e.view }; break
      case 'settings': this.settings = e.settings; break
      case 'wiki': this.wikiRevision = this.wikiRevision + 1; break
      case 'people':
        this.people = e.people
        if (e.former.length > 0) this.former = e.former
        if ((this.me?.name ?? '').length > 0) this.needsName = false
        break
      case 'inbox': this.inbox = e.inbox; break
      case 'asks': this.asks = e.asks; break
      case 'other': break
    }
  }

  // MARK: what the screens read

  /** The person this phone is, on a server with people. */
  get me(): Person | null { return this.person(this.you) }
  person(id: string | null | undefined): Person | null {
    if (id == null) return null
    return this.people.find((p) => p.id === id) ?? this.former.find((p) => p.id === id) ?? null
  }
  /** Several people share this Tucano: names start to matter. */
  get isShared(): boolean { return this.people.length > 1 }
  /** May change the Tucano itself: an admin, or anyone on an older server, where the one person is the owner. */
  get isAdmin(): boolean { return this.you === null || this.me?.isAdmin === true }
  get isOwner(): boolean { return this.you === null || this.me?.role === 'owner' }

  /** Written by this phone's person. */
  isMine(a: Author): boolean {
    if (a.kind === 'me') return true
    if (a.kind === 'person') return a.id === this.you
    return false
  }

  /** A person's name as a chat shows it: "Você" for me, the first name otherwise. */
  name(ofPerson: string | null | undefined): string {
    if (ofPerson == null) return t('Alguém')
    if (ofPerson === this.you) return t('Você')
    const p = this.person(ofPerson)
    if (p === null) return t('Alguém que saiu')
    return p.firstName.length > 0 ? p.firstName : t('Alguém')
  }

  get team(): Agent[] { return this.agents.filter((a) => a.isTeam) }
  agent(id: string | null | undefined): Agent | null {
    if (id == null) return null
    return this.agents.find((a) => a.id === id) ?? null
  }
  conversation(id: string): Conversation | null { return this.conversations.find((c) => c.id === id) ?? null }
  messageById(id: string): Message | null { return this.stored.get(id) ?? null }

  /** A message's text as it streams in: only the views that show it follow it (`useLive`). */
  live(m: Message): LiveText {
    let l = this.lives.get(m.id)
    if (!l) {
      l = new LiveText(this.stored.get(m.id)?.text ?? m.text)
      this.lives.set(m.id, l)
    }
    return l
  }

  /** The words that arrived, onto their messages, about ten times a second. */
  private flushText(): void {
    if (this.flushing) return
    this.flushing = true
    setTimeout(() => {
      this.flushing = false
      const pending = new Map(this.pendingText)
      this.pendingText.clear()
      for (const [id, text] of pending) {
        const m = this.stored.get(id)
        if (!m) continue
        const updated = m.copy({ text: m.text + text })
        this.index.put(updated)
        const live = this.lives.get(id)
        if (live) live.text = updated.text
      }
    }, 80)
  }

  /** The lists, told that messages changed: at once when it's been a while, else once the burst settles. */
  private bump(): void {
    const now = Date.now()
    if (!this.bumping && now - this.lastBump > 100) {
      this.lastBump = now
      this.bumpRevision()
      return
    }
    if (this.bumping) return
    this.bumping = true
    setTimeout(() => {
      this.bumping = false
      this.lastBump = Date.now()
      this.bumpRevision()
    }, 100)
  }

  /** A channel's name, or the agent's for a DM. */
  title(c: Conversation): string {
    return c.isChannel ? c.name : (this.agent(c.name)?.name ?? t('Conversa'))
  }

  /** A conversation, as it reads: a DM in one line (thread replies in place), a channel with its threads folded. */
  timeline(conversationId: string): Message[] {
    const flat = this.conversation(conversationId)?.isChannel === false
    return this.index.timeline(conversationId, flat)
  }

  /** The latest reply in a thread, for the chip that opens it. */
  lastReply(rootId: string): Message | null { return this.index.lastReply(rootId) }
  thread(rootId: string): Message[] { return this.index.thread(rootId) }
  /** Every reply of one piece of work (the message that set it off), wherever it is. */
  job(id: string): Message[] { return this.index.job(id) }
  replies(rootId: string): number { return this.index.replies(rootId) }
  last(conversationId: string): Message | null { return this.index.last(conversationId) }

  /** Conversations, the most recent first. */
  get recentConversations(): Conversation[] {
    return [...this.conversations].sort((a, b) => this.index.lastAt(b.id) - this.index.lastAt(a.id))
  }

  /** The approvals this person can decide now. */
  get pendingApprovals(): Approval[] {
    return pendingApprovals(this.approvals, this.you, this.inbox)
  }

  /**
   * Whether this person may decide it (the buttons on its card), as the core does: on a lent
   * computer only its person; elsewhere, what's in their inbox (see Approval.decidable).
   */
  canDecide(a: Approval): boolean {
    const current = this.approvals.find((x) => x.id === a.id)
    return !!current && current.agentId === a.agentId && current.tool === a.tool && current.connectorId === a.connectorId &&
      current.account === a.account && current.computerOwner === a.computerOwner && current.why === a.why &&
      current.highRisk === a.highRisk && current.canAlways === a.canAlways && deepEqual(current.args, a.args) && current.checked === a.checked &&
      deepEqual(current.sources, a.sources) && mayDecide(current, this.you, this.inbox)
  }

  // An agent may let the requester answer once. Only its keeper, an active substitute
  // or an admin may change future approvals. Former people cannot delegate decisions.
  canRemember(a: Approval): boolean {
    if (!mayRemember(a) || !this.canDecide(a)) return false
    if (this.you == null) return true // legacy single-user server
    const me = this.people.find((p) => p.id === this.you)
    if (!me) return false
    if (me.isAdmin) return true
    const ownerId = this.agent(a.agentId)?.raw.owner
    const owner = this.people.find((p) => p.id === ownerId)
    return owner?.id === me.id || (!me.restricted && owner?.covering() === me.id)
  }

  get pendingProposals(): InboxProposal[] {
    if (!this.isAdmin) return []
    return forwardedCards(this.inbox?.proposals ?? [], this.stored).filter((p) => !this.settledInboxCards.has(cardKey(p.id, p.index, p.proposal)))
  }

  /** Questions agents asked this person. */
  get asked(): Question[] {
    return (this.inbox?.questions ?? []).filter((q) => q.state === 'open').sort((a, b) => b.createdAt - a.createdAt)
  }

  /** On an older server: replies waiting for an answer of mine. */
  get questions(): Message[] {
    if (this.inbox !== null) return []
    return [...this.stored.values()].filter((m) => m.run?.status === 'waiting_input').sort((a, b) => b.at - a.at)
  }

  /** Documents waiting for this person's yes (servers from 0.2.49), oldest first: the longest waiting. */
  get waitingDocuments(): WaitingDocument[] {
    return [...(this.inbox?.documents ?? [])].sort((a, b) => a.updatedAt - b.updatedAt)
  }

  /** Everything that waits on this person. */
  get waitingCount(): number { return this.pendingApprovals.length + this.asked.length + this.questions.length + this.waitingDocuments.length + this.pendingProposals.length }

  get working(): Message[] {
    return this.index.working
  }

  /** What the team finished lately, newest first. */
  finished(limit: number): Message[] {
    return [...this.stored.values()].filter((m) => m.run?.status === 'done' && m.text.length > 0).sort((a, b) => b.at - a.at).slice(0, limit)
  }

  get upcomingRoutines(): Routine[] {
    return this.routines.filter((r) => r.enabled && r.nextAt !== null).sort((a, b) => (a.nextAt ?? 0) - (b.nextAt ?? 0))
  }

  isWorking(agentId: string): boolean {
    return this.index.isWorking(agentId)
  }

  // MARK: actions

  /**
   * True once the server has it. A line that broke mid-way may have delivered it anyway: then it
   * shows up in the conversation in a few seconds, and that counts as sent (no double).
   */
  async send(text: string, conversationId: string, thread: string | null = null, images: Record<string, JSON>[] = [], files: Record<string, JSON>[] = []): Promise<boolean> {
    const p: Record<string, JSON> = { conversationId, text }
    if (thread !== null) p.threadId = thread
    if (images.length > 0) p.images = images
    // Files that aren't photos go with the message: the server keeps them with it and reads them for the agents.
    if (files.length > 0) p.files = files
    const outgoing = new Outgoing(conversationId, thread, text, this.stored.values())
    try {
      await this.link.call('sendMessage', p)
      return true
    } catch (e) {
      if (e instanceof Link.Failure.Refused) {
        this.problem = t('Não consegui enviar a mensagem.') + ' ' + e.why
        return false
      }
      for (let i = 0; i < 20; i++) {
        for (const m of this.stored.values()) if (outgoing.matches(m) && this.isMine(m.author)) return true
        await delay(500)
      }
      this.problem = t('Envio sem confirmação. Confira a conversa antes de repetir.')
      return false
    }
  }

  /** Earlier messages of a conversation, from the server, before what's here. False when there are none. */
  async loadOlder(conversationId: string, through?: string): Promise<boolean> {
    if (this.wholeHistory.has(conversationId)) return false
    const before = this.cursors.get(conversationId) ?? Date.now()
    try {
      const o = obj(await this.link.call('olderMessages', { conversationId, before, ...(through ? { through } : {}) }))
      if (!Array.isArray(o?.messages)) throw new Error('Invalid history')
      const page = Message.list(o.messages)
      const next = num(o.since) ?? (page.length ? page.reduce((a, m) => Math.min(a, m.at), before) : 0)
      if (next === 0) this.s.wholeHistory = new Set([...this.wholeHistory, conversationId])
      else if (next < before) this.cursors.set(conversationId, next)
      else throw new Error('Invalid cursor')
      for (const m of page) if (!this.stored.has(m.id)) this.index.put(m)
      this.bumpRevision()
      return page.length > 0
    } catch (e) {
      if (isCancel(e)) throw e
      this.problem = t('Não consegui trazer as mensagens anteriores.')
      return false
    }
  }

  stopRun(message: Message): Promise<void> { return this.act('stopRun', { messageId: message.id }, t('Não consegui parar.')) }
  retry(message: Message): Promise<void> { return this.act('retryRun', { messageId: message.id }, t('Não consegui tentar de novo.')) }
  continueRun(message: Message): Promise<void> { return this.act('continueRun', { messageId: message.id }, t('Não consegui continuar.')) }

  isDeciding(key: string): boolean { return this.deciding.has(key) }

  private async once<T>(key: string, send: () => Promise<T>): Promise<T> {
    if (this.deciding.has(key)) throw new Refusal(t('Aguarde a confirmação.'))
    this.deciding.add(key)
    this.changed()
    try { return await send() }
    finally {
      this.deciding.delete(key)
      this.changed()
    }
  }

  async decide(a: Approval, approve: boolean, reason: string | null = null, always = false, askEach = false): Promise<void> {
    const params = approvalParams(a, approve, reason, always && this.canRemember(a), askEach)
    if (!params || !this.canDecide(a)) throw new Refusal(t('Este pedido não está mais disponível.'))
    await this.once('approval:' + a.id, async () => {
      await this.request('decideApproval', params)
      // The event can follow the RPC response. Do not offer the decision a second time meanwhile.
      if (this.canDecide(a)) this.approvals = mergeApprovals(this.s.approvals, [a.copy({ state: approve ? 'approved' : 'refused' })])
    })
  }

  async connectApproval(a: Approval, token?: string): Promise<string | null> {
    if (a.tool !== 'connect_account' || !a.connectorId || !this.canDecide(a)) throw new Refusal(t('Este pedido não está mais disponível.'))
    const params = { id: a.connectorId, approval: a.id }
    return this.once('approval:' + a.id, async () => {
      if (token != null) {
        if (!token.trim()) throw new Refusal(t('Cole seu token'))
        await this.request('setMyConnectorToken', { ...params, token: token.trim() })
        return null
      }
      return str(obj(await this.request('connectMyAccount', params))?.url) ?? null
    })
  }

  forwarded(id: string, index: number, card: Proposal): boolean {
    return this.sentCards.has(cardKey(id, index, card))
  }

  private markForwarded(id: string, index: number, card: Proposal): void {
    this.sentCards.add(cardKey(id, index, card))
  }

  async decideProposal(messageId: string, index: number, card: Proposal, action: SingleAction, instructions?: string): Promise<void> {
    const message = this.stored.get(messageId)
    const forwarded = this.pendingProposals.find((p) => p.id === messageId && p.index === index)
    const current = message?.run?.proposals[index] ?? forwarded?.proposal
    const undo = action === 'undoProposal'
    const forAdmin = !this.isAdmin && adminCard(card)
    if (!messageId || message?.run?.isWorking || !Number.isSafeInteger(index) || index < 0 || !current || !deepEqual(card.raw, current.raw) || !supported(current) ||
      (undo ? current.state !== 'applied' || Date.now() >= current.undoUntil || forAdmin : !!current.state ||
        this.forwarded(messageId, index, card) || (message && replacedCards(message, this.stored.values()).has(target(card)))))
      throw new Refusal(t('Esta proposta não está mais disponível.'))
    const params: Record<string, JSON> = { messageId, index }
    if (instructions !== undefined && this.isAdmin && card.kind === 'agent' && action === 'applyProposal' &&
        typeof obj(current.raw.changes)?.instructions === 'string' && instructions.trim()) params.instructions = instructions.trim()
    await this.once('proposal:' + messageId, async () => {
      try {
        await this.request(action, params)
      } catch (e) {
        if (forAdmin && action === 'applyProposal' && e instanceof Refusal && wasForwarded(e.why)) {
          this.markForwarded(messageId, index, card)
          return
        }
        throw e
      }
      if (forwarded && this.inbox) {
        this.settledInboxCards.add(cardKey(messageId, index, card))
        this.inbox = this.inbox.copy({ proposals: this.inbox.proposals.filter((p) => p.id !== messageId || p.index !== index) })
      }
      this.settleCard(messageId, index, card, undo ? 'undone' : action === 'dismissProposal' ? 'dismissed' : 'applied')
    })
  }

  private settleCard(id: string, index: number, card: Proposal, state: string): void {
    const m = this.stored.get(id)
    const current = m?.run?.proposals[index]
    if (!m?.run || !current || !sameCard(card, current) || current.state === state || current.state === 'undone') return
    const proposals = m.run.proposals.slice()
    proposals[index] = new Proposal({ ...current.raw, state })
    this.index.put(m.copy({ run: m.run.copy({ proposals }) }))
    this.bump()
  }

  async decideProposals(message: Message, action: BatchAction, draft: boolean): Promise<BatchResult | null> {
    const current = this.stored.get(message.id)
    const cards = current?.run?.proposals
    const undo = action === 'undoProposals'
    if (!message.id || !current?.run || current.run.isWorking || !cards || !deepEqual(cards, message.run?.proposals) || !deepEqual(current.run.agentDraft, message.run?.agentDraft))
      throw new Refusal(t('Esta proposta não está mais disponível.'))
    const agentDraft = current.run.agentDraft
    const appliedDraft = agentDraft?.state === 'created' && agentDraft.undoUntil > 0
    if (undo ? !appliedDraft && !cards.some(p => p.state === 'applied' && p.undoUntil > 0) :
      !(draft && agentDraft && !agentDraft.state) && !cards.some(p => !p.state))
      throw new Refusal(t('Esta proposta não está mais disponível.'))
    const replaced = replacedCards(current, this.stored.values())
    // A batch RPC acts on the whole reply. Never include unknown, superseded or invisible changes.
    if (cards.some((p, i) => !supported(p) || (!undo && !p.state && (replaced.has(target(p)) || this.forwarded(message.id, i, p))) ||
      (undo && p.state === 'applied' && p.undoUntil > 0 && (!this.isAdmin && adminCard(p) || p.undoUntil <= Date.now()))) ||
      (draft && (!agentDraft?.supported || replaced.has('draft') || !this.isAdmin && action === 'applyProposals')) ||
      (undo && appliedDraft && (!this.isAdmin || !agentDraft.supported || agentDraft.undoUntil <= Date.now()))) throw new Refusal(t('Revise cada proposta separadamente.'))
    return this.once('proposal:' + message.id, async () => {
      const raw = await this.request(action, { messageId: message.id, ...(!undo ? { draft } : {}) })
      if (action === 'dismissProposals') {
        cards.forEach((p, i) => { if (!p.state) this.settleCard(message.id, i, p, 'dismissed') })
        if (draft && agentDraft && !agentDraft.state) this.settleLocalDraft(message.id, agentDraft, 'dismissed')
        return null
      }
      const result = batchResult(raw)
      if (!result || (result.draft && !result.draft.error && !undo && !result.draft.agentId))
        throw new Refusal(t('Resposta inesperada do servidor.'))
      if (agentDraft && result.draft && !result.draft.error)
        this.settleLocalDraft(message.id, agentDraft, undo ? 'undone' : 'created', result.draft.agentId)
      for (const index of result.forwarded) if (cards[index]) this.markForwarded(message.id, index, cards[index])
      for (const index of result.applied) if (cards[index]) this.settleCard(message.id, index, cards[index], undo ? 'undone' : 'applied')
      return result
    })
  }

  /**
   * Approves a document, or sends it back with what to change (`note`, required then). The version
   * seen goes along: a newer one that arrived meanwhile is refused, never approved unseen.
   */
  async decideDocument(d: WaitingDocument, approve: boolean, note: string | null = null): Promise<void> {
    if (this.waitingDocuments.find(item => item.id === d.id)?.version !== d.version) throw new Refusal(t('Confira a versão mais recente.'))
    const p: Record<string, JSON> = { id: d.id, ok: approve, version: d.version }
    if (note != null && note.length > 0) p.note = note
    await this.request('docDecide', p)
    this.notice = approve ? t('Documento aprovado') : t('Ajustes solicitados')
    await this.reload()
  }

  setEnabled(r: Routine, on: boolean): Promise<void> {
    const routine: Record<string, JSON> = { id: r.id, name: r.name, agentId: r.agentId, conversationId: r.conversationId, prompt: r.prompt, enabled: on }
    if (r.schedule != null) routine.schedule = r.schedule
    if (r.trigger != null) routine.trigger = r.trigger
    return this.act('saveRoutine', { routine }, on ? t('Não consegui ligar a rotina.') : t('Não consegui desligar a rotina.'))
  }

  run(r: Routine): Promise<void> { return this.act('runRoutine', { id: r.id }, t('Não consegui rodar a rotina.')) }

  // people
  async answer(q: Question, text: string): Promise<void> { await this.request('answerQuestion', { id: q.id, text }) }
  async confirm(q: Question, ok: boolean): Promise<void> { await this.request('confirmQuestion', { id: q.id, ok }) }
  // A question with decisions (ask_user's options), answered on its card: each answer is kept on
  // the asking message as it's given (null clears it), and sending turns them into my message.
  answerDecision(messageId: string, index: number, answer: Answer | null): Promise<void> {
    return this.act('answerDecision', { messageId, index, answer: answer?.json ?? null }, t('Não consegui guardar a resposta.'))
  }
  submitDecisions(messageId: string): Promise<void> { return this.act('submitDecisions', { messageId }, t('Não consegui enviar as respostas.')) }
  async setMyName(name: string, about: string): Promise<void> {
    await this.request('setMyName', { name, about })
    this.needsName = false
  }
  /** Someone answers and approves for me until then; null ends it. */
  async delegate(to: string | null, until: number | null): Promise<void> {
    const p: Record<string, JSON> = { to }
    if (until !== null) p.until = until
    await this.request('setDelegation', p)
  }
  /** Leaving this Tucano for good. */
  async leave(): Promise<void> { await this.request('leave') }
  watch(r: Routine, on: boolean): Promise<void> { return this.act('watchRoutine', { id: r.id, on }, t('Não consegui mudar o aviso.')) }
  /** May change this routine: admins any; a member their own. */
  canEdit(r: Routine): boolean { return this.isAdmin || (!r.isTeams && (r.owner === null || r.owner === this.you)) }
  forget(m: Memory): Promise<void> { return this.act('forgetMemory', { id: m.id }, t('Não consegui esquecer.')) }

  async dm(agent: Agent): Promise<string | null> {
    const known = this.conversations.find((c) => !c.isChannel && c.name === agent.id)
    if (known) return known.id
    let id: string | null = null
    try { id = plain(await this.link.call('openDm', { agentId: agent.id })) ?? null } catch {}
    if (id !== null) return id
    this.problem = t('Não consegui abrir a conversa com %@.', agent.name)
    return null
  }

  wiki(): Promise<WikiIndex> { return this.request('wiki', {}, WikiIndex) }
  wikiPage(title: string): Promise<WikiPage> { return this.request('wikiPage', { title }, WikiPage) }
  wikiSearch(q: string): Promise<WikiHit[]> { return this.request('wikiSearch', { q }, WikiHit.list) }

  focusMessage: string | null = null
  openResult(m: Message): void {
    this.focusMessage = m.id
    this.go(m.threadId ? Route.Thread(m.conversationId, m.threadId) : Route.Chat(m.conversationId))
  }
  async openHit(conversationId: string, id: string): Promise<void> {
    if (!this.messages.has(id)) await this.loadOlder(conversationId, id)
    const m = this.messages.get(id)
    if (m) this.openResult(m)
    else this.problem = t('Mensagem indisponível. Atualize a conversa.')
  }
  go(r: Route): void { this.route = r }

  /** What an agent showed with a message (or, without one, all of them). */
  get artifacts(): Artifact[] { return this.s.artifacts }
  set artifacts(v: Artifact[]) { this.set('artifacts', v) }
  artifactsOf(messageId: string): Artifact[] { return this.s.artifacts.filter((a) => a.messageId === messageId) }

  /** A file of the server's, signed in; pictures are kept while the app runs. */
  private fetched = new Map<string, Uint8Array>()
  async fetch(path: string): Promise<Uint8Array> {
    const kept = this.fetched.get(path)
    if (kept) return kept
    const d = await this.link.fetch(path)
    if (d.length < 8_000_000) this.fetched.set(path, d)
    return d
  }

  async upload(data: string | Uint8Array | Blob, name: string): Promise<string> {
    try {
      return await this.link.upload(data, name, true)
    } catch (e) {
      if (e instanceof Link.Failure.Refused) throw new Refusal(e.why)
      throw new Refusal(t('Não consegui enviar o arquivo.'))
    }
  }

  /** A page an agent serves on the server (http://127.0.0.1:<port>/…), at the address the phone reaches it by. */
  reachable(url: string): string | null {
    let u: URL
    try { u = new URL(url) } catch { return null }
    const port = Number(u.port)
    if (u.protocol !== 'http:' || (u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') || !(port > 0)) return null
    let path = u.pathname.length === 0 ? '/' : u.pathname
    if (u.search.length > 0) path += u.search
    return this.server.origin.replace(/\/+$/, '') + `/preview/${port}${path}`
  }

  // MARK: what the "Tucano completo" did, now here: the same calls its page makes

  /** A call whose refusal the form shows: it throws the server's own words. */
  async request(method: string, params?: Record<string, JSON>): Promise<JSON | null>
  async request<T>(method: string, params: Record<string, JSON>, type: DecodableLike<T>): Promise<T>
  async request<T>(method: string, params: Record<string, JSON> = {}, type?: DecodableLike<T>): Promise<JSON | null | T> {
    let json: JSON | null
    try {
      json = await this.link.call(method, params)
    } catch (e) {
      if (e instanceof Link.Failure.Refused) throw new Refusal(e.why)
      throw new Refusal(t('Sem conexão com o seu Tucano.'), true)
    }
    if (type === undefined) return json
    if (json === null) throw new Refusal(t('Resposta vazia do servidor.'))
    try {
      return decodeWith(json, type)
    } catch (e) {
      if (e instanceof DecodingError) throw new Refusal(t('Resposta inesperada do servidor.'))
      throw e
    }
  }

  /** Fire and forget, with a banner when it fails. */
  perform(method: string, params: Record<string, JSON> = {}, failed: string): Promise<void> { return this.act(method, params, failed) }

  // the wiki's pending changes
  wikiChanges(state = 'pending'): Promise<WikiChange[]> { return this.request('wikiChanges', { state }, WikiChange.list) }
  applyWikiChange(id: string): Promise<WikiChange> { return this.request('wikiApplyChange', { id }, WikiChange) }
  async refuseWikiChange(id: string): Promise<void> { await this.request('wikiRefuseChange', { id }) }
  saveWikiPage(title: string, body: string, kind: string | null, expectedHash: string | null): Promise<WikiPage> {
    const p: Record<string, JSON> = { title, body }
    if (kind) p.kind = kind
    if (expectedHash) p.expectedHash = expectedHash
    return this.request('wikiSave', p, WikiPage)
  }

  // agents
  /** An agent's whole record, as the server keeps it, with the person's changes on top. */
  async saveAgent(agent: Record<string, JSON>, channels: string[]): Promise<void> {
    await this.request('saveAgent', { agent, channelIds: channels })
  }
  private channelsOf(agent: Agent): string[] {
    return this.conversations.filter((c) => c.isChannel && c.members.includes(agent.id)).map((c) => c.id)
  }
  /** Whom an agent answers to (null: no one), keeping everything else of it and its channels. */
  async setBoss(agent: Agent, boss: string | null): Promise<void> {
    const r: Record<string, JSON> = { ...agent.raw }
    if (boss === null) delete r.reportsTo
    else r.reportsTo = boss
    await this.saveAgent(r, this.channelsOf(agent))
  }
  /** Whether an agent is the person's entry point, over the sectors, keeping everything else of it. */
  async setEntry(agent: Agent, on: boolean): Promise<void> {
    await this.saveAgent({ ...agent.raw, entry: on }, this.channelsOf(agent))
  }
  /** A sector's name and what it solves, kept on its head (empty: none), with everything else of it as it was. */
  async setSector(head: Agent, name: string, does: string): Promise<void> {
    await this.saveAgent({ ...head.raw, sectorName: name, sectorDoes: does }, this.channelsOf(head))
  }
  /** The work handed down that is still out, between agents this person sees. */
  get openAsks(): Ask[] { return this.asks.filter((a) => a.isOpen && this.agent(a.from) !== null && this.agent(a.to) !== null) }
  /** Where a piece of handed work was delivered, as a list names it: "#dados", or "DM". */
  place(conversationId: string): string | null {
    const c = this.conversation(conversationId)
    if (!c) return null
    return c.isChannel ? `#${c.name}` : t('DM')
  }
  /** Opens a request where it lives: its thread in a channel, or the direct conversation it is in. */
  open(ref: AskRef | Ask): void { this.openAt(ref.conversationId, ref.workThread) }
  private openAt(conversationId: string, root: string): void {
    const c = this.conversation(conversationId)
    if (!c) return
    this.go(c.isChannel ? Route.Thread(conversationId, root) : Route.Chat(conversationId))
  }
  async archiveAgent(id: string, archived: boolean): Promise<void> { await this.request('archiveAgent', { id, archived }) }
  // Keep a successful reply closed while waiting for the server event with its undo window.
  // If that event arrived first, keep its more complete record.
  private settleLocalDraft(id: string, draft: AgentDraft, state: 'created' | 'dismissed' | 'undone', agentId?: string): void {
    const m = this.stored.get(id)
    if (!m?.run || !deepEqual(m.run.agentDraft, draft)) return
    const agentDraft = draft.copy({ state, agentId: agentId ?? draft.agentId })
    this.index.put(m.copy({ run: m.run.copy({ agentDraft }) }))
    this.bump()
  }

  async createFromDraft(messageId: string): Promise<string | null> {
    const message = this.stored.get(messageId)
    if (!messageId || !this.isAdmin || !message?.run?.agentDraft?.supported || message.run.isWorking || message.run.agentDraft.state || replacedCards(message, this.stored.values()).has('draft'))
      throw new Refusal(t('Esta proposta não está mais disponível.'))
    const draft = message.run.agentDraft
    return this.once('proposal:' + messageId, async () => {
      const created = obj(await this.request('createFromDraft', { messageId }))
      const conversationId = str(created?.conversationId)
      const agentId = str(created?.agentId)
      if (!conversationId || !agentId) throw new Refusal(t('Resposta inesperada do servidor.'))
      this.settleLocalDraft(messageId, draft, 'created', agentId)
      return conversationId
    })
  }

  async settleDraft(messageId: string, undo = false): Promise<void> {
    const run = this.stored.get(messageId)?.run
    const draft = run?.agentDraft
    if (!messageId || run?.isWorking || !draft?.supported || (undo ? !this.isAdmin || draft.state !== 'created' || draft.undoUntil <= Date.now() : !!draft.state))
      throw new Refusal(t('Esta proposta não está mais disponível.'))
    await this.once('proposal:' + messageId, async () => {
      if (undo) await this.request('undoProposal', { messageId, draft: true })
      else await this.request('settleDraft', { messageId })
      this.settleLocalDraft(messageId, draft, undo ? 'undone' : 'dismissed')
    })
  }
  /** The Tuca's conversation: where agents get made by talking. */
  async tuca(): Promise<string | null> { return plain(obj(await this.request('ensureTuca'))?.conversationId) ?? null }

  /** The model a new agent gets: Sonnet with Claude, Luna with Codex, else the first another signed-in AI lists. (FirstAgent.swift) */
  async everydayModel(): Promise<string> {
    const engines = obj(this.settings.raw.engines)
    if (!engines) return 'sonnet'
    const ready = (e: string): boolean => {
      const s = obj(engines[e])
      if (!s) return false
      return bool(s.loggedIn) === true && bool(s.soon) !== true && bool(s.off) !== true && str(s.route) !== 'gateway'
    }
    if (ready('claude')) return 'sonnet'
    if (ready('codex')) return 'gpt-5.6-luna'
    for (const e of ['opencode', 'pi', 'antigravity', 'cursor', 'grok']) {
      if (!ready(e)) continue
      let first: string | undefined
      try { first = plain(arr(obj(await this.request('engineModels', { engine: e }))?.models)?.[0]) } catch {}
      if (first) return `${e}:${first}`
    }
    return 'sonnet'
  }

  // channels
  async createChannel(name: string): Promise<string | null> { return plain(await this.request('createChannel', { name })) ?? null }
  async renameChannel(id: string, name: string): Promise<void> { await this.request('renameChannel', { id, name }) }
  async setTopic(id: string, topic: string): Promise<void> { await this.request('setTopic', { id, topic }) }
  async setMembers(id: string, agents: string[]): Promise<void> { await this.request('setChannelMembers', { id, agentIds: agents }) }
  async deleteConversation(id: string): Promise<void> { await this.request('deleteConversation', { id }) }

  // routines
  async saveRoutine(routine: Record<string, JSON>): Promise<void> { await this.request('saveRoutine', { routine }) }
  async removeRoutine(id: string): Promise<void> { await this.request('removeRoutine', { id }) }
  async checkTrigger(trigger: JSON): Promise<string> { return plain(await this.request('checkTrigger', { trigger })) ?? '' }

  // connectors
  async addConnector(input: Record<string, JSON>): Promise<string | null> { return plain(await this.request('addConnector', { input })) ?? null }
  async authorizeConnector(id: string): Promise<string | null> { return plain(obj(await this.request('authorizeConnector', { id }))?.url) ?? null }
  async setConnectorToken(id: string, token: string): Promise<void> { await this.request('setConnectorToken', { id, token }) }
  updateTool(connector: string, tool: string, patch: Record<string, JSON>): Promise<void> {
    return this.act('updateTool', { connectorId: connector, name: tool, patch }, t('Não consegui mudar a ferramenta.'))
  }

  // skills
  async saveSkill(skill: Record<string, JSON>): Promise<void> { await this.request('saveSkill', { skill }) }

  // settings
  updateSettings(patch: Record<string, JSON>): Promise<void> { return this.act('updateSettings', { patch }, t('Não consegui salvar a configuração.')) }

  private async act(method: string, params: Record<string, JSON>, failed: string): Promise<void> {
    try {
      await this.link.call(method, params)
    } catch (e) {
      if (e instanceof Link.Failure.Refused) this.problem = `${failed} ${e.why}`
      else this.problem = failed
    }
  }

  /** Launch from a click: the screens' Task { … }. Errors that escape end up in the problem banner's silence (logged). */
  launch(block: () => Promise<unknown>): void {
    void block().catch((e) => {
      if (!this.closed) console.warn('store.launch', e)
    })
  }

  chatPins: ReadonlySet<string>
  toggleChatPin(chat: string) {
    const next = new Set(this.chatPins)
    if (!next.delete(chat)) next.add(chat)
    try { this.offline.saveChatPins(next) } catch { this.problem = t('Não consegui salvar a configuração.'); return }
    this.chatPins = next
    this.changed()
  }

  favorites: [string, string][]
  isFavorite(chat: string, id: string) {
    return this.favorites.some(([c, m]) => c === chat && m === id)
  }
  toggleFavorite(chat: string, id: string) {
    const next = this.favorites.filter(([c, m]) => c !== chat || m !== id)
    if (next.length === this.favorites.length) next.unshift([chat, id])
    try { this.offline.saveFavorites(next) } catch { this.problem = t('Não consegui salvar a configuração.'); return }
    this.favorites = next
    this.changed()
  }

  muted: string[]
  toggleMute(chat: string) {
    const ids = this.muted.includes(chat) ? this.muted.filter(id => id !== chat) : [...this.muted, chat]
    if (ids.length > 10) { this.problem = t('Você pode silenciar até 10 conversas por aparelho.'); return }
    try { this.offline.saveMuted(ids) } catch { this.problem = t('Não consegui salvar a configuração.'); return }
    this.muted = ids
    this.notice = t('Filtro local salvo. Confira o registro em Notificações.')
    this.renewPush()
  }
  get pushReady() { return this.registeredToken != null }
  renewPush() {
    this.pushJob?.abort()
    this.pushJob = null
    this.registeredToken = undefined
    this.changed()
    this.registerPush()
  }
  private stopTokens: (() => void) | null = null
  private registeredToken: string | null | undefined = undefined
  private pushJob: AbortController | null = null

  registerPush(refreshed?: string): void {
    if (this.closed || this.phase !== 'live') return
    if (this.foreground) Notifications.liveServer = this.server.id
    if (this.pushJob && !refreshed) return
    this.pushJob?.abort()
    const job = new AbortController()
    this.pushJob = job
    void this.syncPush(job.signal, refreshed).finally(() => {
      if (this.pushJob === job) this.pushJob = null
    })
  }

  private async syncPush(signal: AbortSignal, refreshed?: string): Promise<void> {
    for (const wait of [0, 5000, 30000, 120000]) {
      try {
        if (wait) await delay(wait, signal)
        if (this.phase !== 'live' || signal.aborted) return
        const token = await Notifications.token(refreshed)
        if (token === this.registeredToken || signal.aborted) return
        const handle = token === null ? null : await pushHandle(token, signal, this.muted)
        if (signal.aborted) return
        const result = await this.link.call('setPush', { handle, tag: this.server.id })
        if (!signal.aborted) {
          this.registeredToken = obj(result)?.on === true ? token : null
          this.changed()
        }
        return
      } catch (e) {
        if (signal.aborted || e instanceof Link.Failure.Refused || e instanceof Link.Failure.SignedOut) return
      }
    }
  }
}

/** The store of the Tucano on screen, for any view under the Root. (LocalStore) */
export const LocalStore = createContext<Store | null>(null)

/** The store, re-rendering the component when anything in it changes. */
export function useStore(): Store {
  const store = useContext(LocalStore)
  if (!store) throw new Error('no Store')
  useSyncExternalStore(store.subscribe, store.getVersion)
  return store
}

/** The store without following its changes (an action handler, a component that shows nothing of it). */
export function useStoreRef(): Store {
  const store = useContext(LocalStore)
  if (!store) throw new Error('no Store')
  return store
}
