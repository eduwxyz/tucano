// A reply at work sends its message again at each start and end of a tool call: whole, with every step so far, two
// hundred calls come to tens of megabytes for each open page. A page that asks for it (/events?steps=1) gets the message
// whole once, and from there only the steps that changed.
//
// Both ends of a line are here. The server works out the change from what that same line was last sent, once the core
// has decided the message is for its person; the page puts the message back together before anything else sees it. The
// first version goes whole, and so do the last one, a new attempt, and one that has nothing in common with the version
// before. A line that didn't ask (a phone app, a page from before this) gets every version whole, as always, and so
// does the desktop's own window, which has no network in between.
import type { CoreEvent } from './rpc'
import type { Message, Step } from './types'

// `message` is all of it but its steps. They are the first `from` of the version before, and then `steps`.
// `n` numbers the versions of a reply on this line, the whole ones too: a page that missed any of them can tell.
export type StepsChange = { n: number; from: number; message: Message; steps: Step[] }
export type LineWire = { event: CoreEvent; n?: number } | { steps: StepsChange }

// What an end of a line knows of a reply at work: its steps in the version that went last, and that one's number.
type Known<S> = { steps: readonly S[]; n: number; conversationId: string }

// What leaves the page's sight takes this with it (a reply deleted while it worked never says it ended).
function forget(replies: Map<string, { conversationId: string }>, e: CoreEvent): void {
  if (e.type === 'messages_removed') for (const id of e.ids) replies.delete(id)
  if (e.type === 'conversation_removed') for (const [id, r] of replies) if (r.conversationId === e.id) replies.delete(id)
}

// ---------- the server's end ----------

// The version going out now, worked out once for all the lines it goes to. Steps are compared as they are written, not
// as objects: the core can change a list it has already sent (runs.ts, an approval decided while the reply works).
class Version {
  readonly steps: string[]
  private rest: string | undefined
  private changes = new Map<readonly string[], string | undefined>() // by the version they start from

  constructor(readonly sent: unknown, private message: Message) {
    this.steps = message.run!.steps.map((s) => JSON.stringify(s))
  }

  // What changed since then, as JSON without its braces (each line adds its own number); undefined when nothing stayed.
  since(before: readonly string[]): string | undefined {
    if (this.changes.has(before)) return this.changes.get(before)
    let from = 0
    for (; from < before.length && from < this.steps.length && before[from] === this.steps[from]; from++) this.steps[from] = before[from]! // one text kept for both
    this.rest ??= JSON.stringify({ ...this.message, run: { ...this.message.run, steps: [] } })
    const change = from ? `"from":${from},"message":${this.rest},"steps":[${this.steps.slice(from).join(',')}]` : undefined
    this.changes.set(before, change)
    return change
  }
}
let now: Version | undefined

export class StepsOut {
  private known = new Map<string, Known<string>>()

  // What this line gets for something the core sent, as JSON: the change, or what `whole` writes.
  json(sent: unknown, whole: (sent: unknown) => string): string {
    const e = (sent as { event?: CoreEvent }).event
    if (e?.type !== 'message') {
      if (e) forget(this.known, e)
      return whole(sent)
    }
    const { id, conversationId, run } = e.message
    if (run?.status !== 'working') {
      this.known.delete(id)
      return whole(sent)
    }
    if (!now || now.sent !== sent) now = new Version(sent, e.message)
    const before = this.known.get(id)
    const n = before ? before.n + 1 : 0
    this.known.set(id, { steps: now.steps, n, conversationId })
    const change = before && !e.attemptStart && now.since(before.steps)
    return change ? `{"steps":{"n":${n},${change}}}` : `${whole(sent).slice(0, -1)},"n":${n}}`
  }
}

// ---------- the page's end ----------

export class StepsIn {
  private known = new Map<string, Known<Step>>()
  // Changes that couldn't be put together, while their steps are read: the newest message, and its steps from `from` on.
  private asked = new Map<string, StepsChange & { conversationId: string }>()

  // `out`: where every event goes, whole. `read`: a message's steps as they are now, from the core.
  constructor(private out: (e: CoreEvent) => void, private read: (id: string) => Promise<Step[] | undefined>) {}

  // `n`: the number of a whole version changes can start from. Without it none will (the desktop's window).
  event(e: CoreEvent, n?: number): void {
    if (e.type === 'message') {
      const { id, conversationId, run } = e.message
      this.asked.delete(id)
      if (run && n !== undefined) this.known.set(id, { steps: run.steps, n, conversationId })
      else this.known.delete(id)
    } else if (e.type === 'delta') {
      const asked = this.asked.get(e.id)
      if (asked) asked.message = { ...asked.message, text: asked.message.text + e.text }
    } else {
      forget(this.known, e)
      forget(this.asked, e)
    }
    this.out(e)
  }

  change({ n, from, message, steps }: StepsChange): void {
    const before = this.known.get(message.id)
    if (before?.n === n - 1 && before.steps.length >= from) return this.put(message, n, [...before.steps.slice(0, from), ...steps])
    // Not the version this change starts from. The line keeps the order and loses nothing, so it shouldn't happen: the
    // page goes on showing what it has, reads the steps again and takes the changes from there. The changes that come
    // while they are read are put on top of this one. The answer is needed only for the steps before the first one that
    // changed since, and those are the same in every version it could be of: it's right however late it comes.
    this.known.delete(message.id)
    const waits = this.asked.get(message.id)
    if (waits?.n === n - 1) {
      const kept = waits.steps.slice(0, Math.max(0, from - waits.from))
      return void Object.assign(waits, { n, message, steps: [...kept, ...steps], from: Math.min(waits.from, from) })
    }
    const asked = { n, from, message, steps, conversationId: message.conversationId }
    this.asked.set(message.id, asked)
    const answer = (read?: Step[]): void => {
      if (this.asked.get(message.id) !== asked) return
      this.asked.delete(message.id)
      if (read && read.length >= asked.from) this.put(asked.message, asked.n, [...read.slice(0, asked.from), ...asked.steps])
    }
    this.read(message.id).then(answer, () => answer())
  }

  private put(message: Message, n: number, steps: Step[]): void {
    this.known.set(message.id, { steps, n, conversationId: message.conversationId })
    this.out({ type: 'message', message: { ...message, run: { ...message.run!, steps } } })
  }
}
