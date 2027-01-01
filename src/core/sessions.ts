// A session kept per agent, conversation and thread, so a reply goes on from the agent's last one
// with only what's new since (other people's and agents' messages, then the task), instead of the
// whole transcript again: the history is read back from the prompt cache, not written to it again.
//
// What the session saw is what decides whether it can go on. It starts over when anything it saw
// changed: the system prompt or the tools (Claude Code keeps the first system prompt on resume, so a
// new one needs a new session), a message it saw was edited or deleted, a message turns up in
// between, or its last reply didn't end well (one the person stopped ended well, where its engine kept
// what it had done). The live context (memories, the wiki, routines…) is the exception: changed, it
// goes again with what's new.
//
// Where its engine can compact it (the harness sums up its own history and goes on, with what it
// learned from the tools it called), a session goes on up to SESSION_COMPACT_AT and is compacted past
// it: right after the reply that took it there, while the cache is warm and before anyone waits on
// it, or at the start of the next reply when that didn't happen. Where it can't, it starts over from
// the app's summary and window once it grows past what a fresh start would cost.
//
// Kept in the database too (`store`), so the app starting again goes on with the sessions that still
// can instead of sending every conversation whole once more.
import { createHash, randomBytes, randomUUID } from 'node:crypto'

export const SESSION_TTL_MS = 55 * 60_000 // the prompt cache lasts an hour: past it, a big session costs more to resume than to start over
// Past the cache, a session no bigger than SESSION_MAX_CONTEXT still goes on, for this long: resuming it
// costs about what a fresh start does, and it knows what the agent read and did, not only what was said.
export const SESSION_KEEP_MS = 7 * 24 * 60 * 60_000
export const SESSION_MAX_CONTEXT = 60_000 // tokens; past it, a session its engine can't compact starts over from the summary and the window
// Tokens; past it, a session its engine can compact is. Each reply reads the session again on every
// model call (often 20 of them), so it is kept well under the window; and each compaction loses some
// detail, so not much lower either (Claude Code itself compacts on its own no lower than 100k).
export const SESSION_COMPACT_AT = 150_000
export const MAX_SESSIONS = 100

// A message as the transcript shows it: its id and its block.
export interface Shown {
  id: string
  block: string
  late?: true // it takes its place where it started, and may have come after what follows it: another reply of the same agent's
}

export interface SessionPlan {
  id: string // the engine's session id
  token: string // the gateway's, for as long as the session lives: a process kept open keeps its URL
  resume: boolean
  send: string[] // the messages to send, of those shown: all of them when it starts, the new ones when it resumes
  live: boolean // resuming: the live context changed since, so it goes again before the new messages
  compact?: true // resuming, it grew too big: the engine compacts it before this reply
  cut?: string[] // resuming from a reply the person stopped: the calls that were under way then
}

// A session as the database keeps it, to go on with after the app starts again.
export interface StoredSession {
  key: string
  id: string
  token: string
  config: string
  seen: [string, string][]
  usedAt: number
  context: number
  live: string
  engine?: string // the engine it runs on
  state?: unknown // what that engine needs to go on with it (Engine.saved)
  cut?: string[]
}

export interface SessionStore {
  load(): StoredSession[]
  put(s: StoredSession): void
  remove(key: string): void
}

interface Entry {
  id: string
  token: string
  config: string
  seen: Map<string, string> // message id → its block's hash; '*' for its own replies, whose text it wrote
  usedAt: number
  context: number
  live: string // the hash of the live context it last got
  engine?: string
  state?: unknown
  cut?: string[] // calls under way when its last reply was stopped: they may have happened all the same
}

const OWN = '*'
const hash = (text: string): string => createHash('sha256').update(text).digest('base64url')

// Everything a session is tied to: a change in any of these starts a new one.
export const sessionConfig = (parts: Record<string, unknown>): string => hash(JSON.stringify(parts))

export class Sessions {
  private entries = new Map<string, Entry>()
  private busy = new Set<string>()
  private doomed = new Set<string>() // to go when their running reply ends
  private readonly now: () => number

  constructor(
    private readonly opts: {
      exists(messageId: string): boolean // still in the database: a deleted message ends the session that saw it
      forget(s: { id: string; token: string }): void // the engine's process and file, and the gateway's token
      now?: () => number
      ttlMs?: number
      maxContext?: number
      compactAt?: number
      store?: SessionStore
    }
  ) {
    this.now = opts.now ?? Date.now
  }

  // Undefined when a reply for the same key is already running: that one goes without a session.
  // `restart`: start over regardless ("try again" redoes a reply the session already holds).
  // `task`: the turn ends with a task block, so it has something to send even with no new message.
  // `live`: the live context this reply would show. `compacts`: its engine can compact a session in place.
  begin(key: string, input: { config: string; shown: Shown[]; live?: string; restart?: boolean; task?: boolean; compacts?: boolean }): SessionPlan | undefined {
    if (this.busy.has(key)) return undefined
    this.busy.add(key)
    const e = this.entries.get(key)
    if (e && !input.restart) {
      const go = this.since(e, input)
      if (go && (go.send.length || input.task)) return { id: e.id, token: e.token, resume: true, send: go.send, live: e.live !== hash(input.live ?? ''), ...(go.compact ? { compact: true as const } : {}), ...(e.cut?.length ? { cut: e.cut } : {}) }
    }
    if (e) this.drop(key)
    return { id: randomUUID(), token: randomBytes(24).toString('hex'), resume: false, send: input.shown.map((s) => s.id), live: false }
  }

  // The reply ended. `ok`: it finished on its own (not cut or failed), or the person stopped it and its
  // engine says the session holds what it did, so it can go on; `reply`: the agent's own message; `context`: its size now, in tokens;
  // `engine` and `state`: where it runs and what that engine needs to go on with it after a restart.
  // `unread`: stopped before the session got anything of this reply, so it stays as it was. `cut`: the
  // calls under way at the stop.
  end(key: string, plan: SessionPlan, out: { ok: boolean; unread?: boolean; cut?: string[]; config: string; shown: Shown[]; live?: string; reply?: string; context?: number; engine?: string; state?: unknown }): void {
    this.busy.delete(key)
    const e = this.entries.get(key)
    if (out.unread && e?.id === plan.id && !this.doomed.has(key)) return
    if (!out.ok || this.doomed.delete(key)) {
      if (e?.id === plan.id) this.drop(key)
      else this.opts.forget(plan)
      return
    }
    const entry: Entry = e?.id === plan.id ? e : { id: plan.id, token: plan.token, config: out.config, seen: new Map(), usedAt: 0, context: 0, live: '' }
    for (const s of out.shown) entry.seen.set(s.id, hash(s.block))
    if (out.reply) entry.seen.set(out.reply, OWN)
    entry.config = out.config
    entry.live = hash(out.live ?? '')
    entry.usedAt = this.now()
    entry.context = out.context ?? entry.context
    entry.cut = out.cut?.length ? out.cut : undefined
    if (out.engine !== undefined) entry.engine = out.engine
    if (out.state !== undefined) entry.state = out.state
    this.entries.set(key, entry)
    this.save(key, entry)
    if (this.entries.size > MAX_SESSIONS) {
      const oldest = [...this.entries].filter(([k]) => !this.busy.has(k)).sort((a, b) => a[1].usedAt - b[1].usedAt)[0]
      if (oldest) this.drop(oldest[0])
    }
  }

  // Sessions that can't go on: their agent was archived or their conversation deleted. Keys are
  // agent:conversation:thread. One with a reply running goes when that reply ends.
  dropWhere(match: (key: string) => boolean): void {
    for (const k of new Set([...this.entries.keys(), ...this.busy]))
      if (!match(k)) continue
      else if (this.busy.has(k)) this.doomed.add(k)
      else this.drop(k)
  }

  // The sessions the database kept from the app's last run that can still go on, and whose engine
  // takes them back (`accept`); the rest go from the database. Their files on disk go with
  // the engines' clean, which leaves alone the sessions they took back.
  restore(accept: (s: StoredSession) => boolean): void {
    const store = this.opts.store
    if (!store) return
    let kept: StoredSession[]
    try {
      kept = store.load()
    } catch (e) {
      console.error('[sessions] load', e)
      return
    }
    for (const s of kept) {
      let ok = false
      try {
        ok = !this.stale(s) && !this.entries.has(s.key) && accept(s)
      } catch (e) {
        console.error('[sessions] restore', e)
      }
      if (ok) this.entries.set(s.key, { id: s.id, token: s.token, config: s.config, seen: new Map(s.seen), usedAt: s.usedAt, context: s.context, live: s.live, engine: s.engine, state: s.state, cut: s.cut })
      else this.unsave(s.key)
    }
  }

  // Sessions left too long to go on.
  sweep(): void {
    for (const [k, e] of [...this.entries]) if (!this.busy.has(k) && this.stale(e)) this.drop(k)
  }

  // Its cache is gone, and it is too big to pay for whole again (or its size isn't known), or too old.
  private stale(e: { usedAt: number; context: number }): boolean {
    const idle = this.now() - e.usedAt
    if (idle <= (this.opts.ttlMs ?? SESSION_TTL_MS)) return false
    return idle > SESSION_KEEP_MS || !e.context || e.context > (this.opts.maxContext ?? SESSION_MAX_CONTEXT)
  }

  has(key: string): boolean {
    return this.entries.has(key)
  }

  // A session that grew past SESSION_COMPACT_AT in the reply that just ended: to compact now.
  needsCompact(key: string, id: string): boolean {
    const e = this.entries.get(key)
    return !!e && e.id === id && !this.busy.has(key) && e.context > (this.opts.compactAt ?? SESSION_COMPACT_AT)
  }

  // Compacted outside a reply: its size now (unknown: as small as it gets, so it isn't compacted again).
  compacted(key: string, id: string, context?: number): void {
    const e = this.entries.get(key)
    if (!e || e.id !== id) return
    e.context = context ?? 0
    this.save(key, e)
  }

  // The session a reply here would go on from, if it's still good for that (as far as time goes).
  idOf(key: string): string | undefined {
    const e = this.entries.get(key)
    return e && !this.stale(e) ? e.id : undefined
  }

  // What's new since the session's last reply, or undefined when it can't go on. Grown too big, it
  // goes on only where it can be compacted first.
  private since(e: Entry, input: { config: string; shown: Shown[]; compacts?: boolean }): { send: string[]; compact: boolean } | undefined {
    if (e.config !== input.config) return undefined
    if (this.stale(e)) return undefined
    if (!input.compacts && e.context > (this.opts.maxContext ?? SESSION_MAX_CONTEXT)) return undefined
    const compact = !!input.compacts && e.context > (this.opts.compactAt ?? SESSION_COMPACT_AT)
    const send: string[] = []
    let gap = false
    const shownIds = new Set<string>()
    for (const s of input.shown) {
      shownIds.add(s.id)
      const was = e.seen.get(s.id)
      if (was === undefined) {
        send.push(s.id)
        if (!s.late) gap = true
        continue
      }
      if (gap) return undefined // a message it saw comes after one it didn't: something turned up in between
      if (was !== OWN && was !== hash(s.block)) return undefined // edited since
    }
    // Out of the window now, or deleted.
    for (const id of e.seen.keys()) if (!shownIds.has(id) && !this.opts.exists(id)) return undefined
    return { send, compact }
  }

  private drop(key: string): void {
    const e = this.entries.get(key)
    if (!e) return
    this.entries.delete(key)
    this.unsave(key)
    this.opts.forget(e)
  }

  // Failing to write it down only costs the next start a fresh session: the reply goes on.
  private save(key: string, e: Entry): void {
    try {
      this.opts.store?.put({ key, id: e.id, token: e.token, config: e.config, seen: [...e.seen], usedAt: e.usedAt, context: e.context, live: e.live, ...(e.engine !== undefined ? { engine: e.engine } : {}), ...(e.state !== undefined ? { state: e.state } : {}), ...(e.cut ? { cut: e.cut } : {}) })
    } catch (err) {
      console.error('[sessions] save', err)
    }
  }

  private unsave(key: string): void {
    try {
      this.opts.store?.remove(key)
    } catch (err) {
      console.error('[sessions] remove', err)
    }
  }
}
