// A page's line of events, which outlives its connection. When the connection drops (the computer slept, another
// Wi-Fi, a proxy that cut it), what the core sends meanwhile is kept here, numbered, and the page that comes back with
// the last number it heard gets only what it missed, instead of starting over with the whole workspace.
//
// Never a gap: a page that missed something no longer kept starts over, as every page did before this. The same after
// a restart of the server: this is memory only.
import { StepsOut } from '../shared/live-steps'
import type { CoreEvent } from '../shared/rpc'
import { messageJson, type EventStream } from './event-stream'
import type { Who } from './people'

export const LIMITS = {
  away: 10 * 60_000, // how long a dropped line waits for its page (and how old what is kept can be)
  line: 2_000_000, // bytes kept for one line
  all: 64_000_000, // bytes kept for every line together
  perPerson: 10 // dropped lines one person can have waiting: a tab closed for good looks like a drop at first
}

// Whose a line is: the person, as whom they came in, and with which of their keys (by its hash). Another person, another
// device or another role never takes it up, even with its id in hand.
export type Holder = { who: Who; device?: string }
export const sameHolder = (a: Holder, b: Holder): boolean =>
  a.who.person === b.who.person && !!a.who.owner === !!b.who.owner && a.who.role === b.who.role && a.device === b.device

// The last thing a page heard: "<the line's id>:<number>", as each event carries it.
export function heardUpTo(cursor: string): { id: string; n: number } | undefined {
  const m = /^([0-9a-f-]{36}):(\d{1,15})$/.exec(cursor)
  return m ? { id: m[1]!, n: Number(m[2]) } : undefined
}

// An event that is the whole of what it is about: a later one of the same takes its place, so only the last is kept. A
// reply at work sends its message again, with every step so far, at each step. One that starts an attempt also clears
// what came before it, so it always stays. So does the first of something in a list (`listed`): the window puts what is
// new to it at the end, and hearing only the last would put it after what came in between.
function whole(e: CoreEvent | undefined): string | undefined {
  if (e?.type === 'message') return e.attemptStart ? undefined : `message:${e.message.id}`
  if (e?.type === 'connector') return `connector:${e.connector.id}`
  if (e?.type === 'browser') return `browser:${e.view.lane}`
  if (e?.type === 'browser_frame') return `frame:${e.lane}`
  return undefined
}

const listed = (e: CoreEvent | undefined): boolean => e?.type === 'message' || e?.type === 'connector'

// Something left this person's sight (a message deleted, a channel they are no longer in, someone's role or access):
// what was kept from before it could still show it, so none of that is sent again.
const takesAway = (e: CoreEvent | undefined): boolean => !!e && (e.type.endsWith('_removed') || e.type === 'people')

// A text kept once for all the lines it went to: what is said in a channel goes to everyone who reads it.
type Text = { text: string; in: Set<Kept> }
type Kept = { line: HeldLine; n: number; at: number; of: Text; whole?: string; first?: boolean }
// What one more thing in a line costs in memory, and a text: two bytes a character, as one with an emoji takes.
const ENTRY = 200
const weight = (text: string): number => text.length * 2 + ENTRY

// The lines of every page, and what is kept for all of them.
export class HeldLines {
  readonly lines = new Set<HeldLine>()
  private texts = new Map<string, Text>() // the one sent the longest ago first
  size = 0

  constructor(readonly limits = LIMITS) {}

  hold(text: string, k: Omit<Kept, 'of'>): Kept {
    const had = this.texts.get(text)
    const of = had ?? { text, in: new Set() }
    if (had) this.texts.delete(text)
    else this.size += weight(text)
    this.texts.set(text, of)
    const kept = { ...k, of }
    of.in.add(kept)
    this.size += ENTRY
    return kept
  }

  release(k: Kept): void {
    if (!k.of.in.delete(k)) return
    this.size -= ENTRY
    if (k.of.in.size) return
    this.texts.delete(k.of.text)
    this.size -= weight(k.of.text)
  }

  // Too much in all: the oldest goes, from every line that keeps it. The pages away the longest are the ones to start over.
  fit(): void {
    while (this.size > this.limits.all) for (const k of this.texts.values().next().value!.in) k.line.forget(k.n)
  }

  // One more line waiting for this person's page: past the limit, the one that waits the longest is let go.
  waiting(holder: Holder): void {
    const theirs = [...this.lines].filter((l) => l.away && l.holder.who.person === holder.who.person && !!l.holder.who.owner === !!holder.who.owner)
    if (theirs.length > this.limits.perPerson) theirs.reduce((a, b) => (b.away!.since < a.away!.since ? b : a)).letGo()
  }
}

export class HeldLine {
  private kept = new Map<number, Kept>() // by number, oldest first
  private last = new Map<string, number>() // the number of the last of each whole thing
  private n = 0 // the last event's
  private floor = 0 // the last number that can't be sent again
  size = 0
  away: { since: number; n: number } | undefined // no connection: since when, and the last number sent on it
  private over = false
  private steps: StepsOut | undefined // what this connection was sent of each reply at work

  // `keeps`: the page counts what it hears and can take the line up again. One that doesn't (a phone app, a page from
  // before this) gets its events as always, and its line ends with the connection.
  // `changes`: the page takes only what changed in a reply at work (shared/live-steps.ts).
  // `ended`: the line was let go, for the caller to close the core's end.
  constructor(
    readonly id: string,
    readonly holder: Holder,
    private line: EventStream | undefined,
    private readonly all: HeldLines,
    private readonly keeps: boolean,
    private readonly changes: boolean,
    private readonly ended: () => void
  ) {
    all.lines.add(this)
    if (changes) this.steps = new StepsOut()
  }

  send(msg: unknown): void {
    if (this.over) return
    const { event, notify } = msg as { event?: CoreEvent; notify?: unknown }
    // Kept whole, always: what changed goes only down the connection it was worked out for.
    const text = messageJson(msg)
    const now = (): string => (this.steps ? this.steps.json(msg, messageJson) : text)
    // A notification is for the moment it happens: a page that is away doesn't show it later.
    if (!this.keeps || notify) return this.line?.write(`data: ${now()}\n\n`)
    if (takesAway(event)) this.forget()
    if (this.over) return
    const n = ++this.n
    this.line?.write(this.wire(n, now()))
    const is = whole(event)
    const before = is === undefined ? undefined : this.kept.get(this.last.get(is) ?? 0)
    if (before && !before.first) this.drop(before.n)
    if (is !== undefined) this.last.set(is, n)
    this.kept.set(n, this.all.hold(text, { line: this, n, at: Date.now(), ...(is !== undefined ? { whole: is, first: !before && listed(event) } : {}) }))
    this.size += weight(text) + ENTRY
    while (this.size > this.all.limits.line) this.forget(this.kept.keys().next().value)
    this.all.fit()
  }

  // Every 25 s: heard by the page (it tells a dead line from a quiet one), and the time for what waited too long to go.
  beat(): void {
    this.line?.write('event: ping\ndata: \n\n')
    const before = Date.now() - this.all.limits.away
    if (this.away && this.away.since <= before) return this.letGo()
    for (const [n, k] of this.kept) {
      if (k.at > before) break
      this.forget(n)
    }
  }

  // A connection closed. True when it was the one in use: another may have taken its place already.
  dropped(line: EventStream): boolean {
    if (this.over || this.line !== line) return false
    this.line = undefined
    this.away = { since: Date.now(), n: this.n }
    // One that never carried anything (a page that gave up on it) has no place to go on from: no one comes back for it.
    if (this.keeps && this.n) this.all.waiting(this.holder)
    else this.letGo()
    return true
  }

  // The page is back on another connection, having heard up to `from`. False when this isn't theirs to take up, or when
  // something after `from` is no longer kept: the page starts over.
  resume(by: Holder, line: EventStream, from: number): boolean {
    if (this.over || !this.keeps || !sameHolder(by, this.holder) || from < this.floor || from > this.n) return false
    this.line?.end() // the connection it had: dead, and not noticed yet
    this.line = line
    if (this.changes) this.steps = new StepsOut() // another connection: each reply goes whole once again
    this.away = undefined
    this.forget(from)
    line.write(`event: resumed\ndata: \n\n${[...this.kept].map(([n, k]) => this.wire(n, k.of.text)).join('')}`)
    return true
  }

  // Nothing up to this number goes out again. A page that is away and missed some of it has nothing left to wait for.
  forget(upTo = this.n): void {
    for (const n of this.kept.keys()) {
      if (n > upTo) break
      this.drop(n)
    }
    this.floor = Math.max(this.floor, upTo)
    if (this.away && this.floor > this.away.n) this.letGo()
  }

  letGo(): void {
    if (this.over) return
    this.end()
    this.ended()
  }

  end(): void {
    if (this.over) return
    this.over = true
    this.line?.end()
    this.line = undefined
    for (const n of this.kept.keys()) this.drop(n)
    this.all.lines.delete(this)
  }

  private wire(n: number, text: string): string {
    return `id: ${this.id}:${n}\ndata: ${text}\n\n`
  }

  private drop(n: number): void {
    const k = this.kept.get(n)
    if (!k) return
    this.kept.delete(k.n)
    if (k.whole !== undefined && this.last.get(k.whole) === k.n) this.last.delete(k.whole)
    this.size -= weight(k.of.text) + ENTRY
    this.all.release(k)
  }
}
