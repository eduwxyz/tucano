import { Author, Message } from './Models'

class Group {
  readonly ids: string[] = []
  latest: string | null = null
  at = Number.NEGATIVE_INFINITY

  append(m: Message): void {
    this.ids.push(m.id)
    if (m.at > this.at) { this.latest = m.id; this.at = m.at }
  }
}

/** Keep ids, not copies of the text: streaming updates replace a message in one place. */
export class MessageIndex {
  private readonly conversations = new Map<string, Group>()
  private readonly threads = new Map<string, Group>()
  /** The replies of each piece of work, wherever they are. */
  private readonly jobs = new Map<string, Set<string>>()
  private readonly active = new Set<string>()

  constructor(private readonly byId = new Map<string, Message>()) {
    for (const m of byId.values()) this.append(m)
  }

  get messages(): ReadonlyMap<string, Message> { return this.byId }

  private append(m: Message): void {
    let conversation = this.conversations.get(m.conversationId)
    if (!conversation) this.conversations.set(m.conversationId, conversation = new Group())
    conversation.append(m)
    if (m.threadId !== null) {
      let thread = this.threads.get(m.threadId)
      if (!thread) this.threads.set(m.threadId, thread = new Group())
      thread.append(m)
    }
    if (m.run?.job) {
      let job = this.jobs.get(m.run.job)
      if (!job) this.jobs.set(m.run.job, job = new Set())
      job.add(m.id)
    }
    if (m.run?.isWorking) this.active.add(m.id)
  }

  put(m: Message): void {
    const old = this.byId.get(m.id)
    this.byId.set(m.id, m)
    if (!old) { this.append(m); return }
    // A correction can move a reply or change which message is newest.
    if (old.conversationId !== m.conversationId || old.threadId !== m.threadId || old.at !== m.at || (old.run?.job ?? null) !== (m.run?.job ?? null)) {
      this.conversations.clear()
      this.threads.clear()
      this.jobs.clear()
      this.active.clear()
      for (const item of this.byId.values()) this.append(item)
    } else if (m.run?.isWorking) this.active.add(m.id)
    else this.active.delete(m.id)
  }

  /** Deleted for good, with whatever else went with them. */
  remove(ids: readonly string[]): void {
    let had = false
    for (const id of ids) had = this.byId.delete(id) || had
    if (!had) return
    this.conversations.clear()
    this.threads.clear()
    this.jobs.clear()
    this.active.clear()
    for (const item of this.byId.values()) this.append(item)
  }

  private latest(group: Group | undefined): Message | null {
    return group?.latest != null ? this.byId.get(group.latest) ?? null : null
  }

  last(id: string): Message | null { return this.latest(this.conversations.get(id)) }
  lastAt(id: string): number { return this.conversations.get(id)?.at ?? 0 }
  replies(root: string): number { return this.threads.get(root)?.ids.length ?? 0 }
  lastReply(root: string): Message | null { return this.latest(this.threads.get(root)) }

  private ordered(group: Group | undefined, flat: boolean): Message[] {
    const result: Message[] = []
    for (const id of group?.ids ?? []) {
      const m = this.byId.get(id)
      if (m && (flat || m.threadId === null)) result.push(m)
    }
    return result.sort((a, b) => a.at - b.at)
  }

  timeline(id: string, flat: boolean): Message[] { return this.ordered(this.conversations.get(id), flat) }
  thread(root: string): Message[] { return this.ordered(this.threads.get(root), true) }

  /** Every reply of one piece of work, oldest first: the lead's where it was asked, and each colleague's. */
  job(id: string): Message[] {
    return Array.from(this.jobs.get(id) ?? [], (x) => this.byId.get(x)).filter((m): m is Message => m != null).sort((a, b) => a.at - b.at)
  }

  get working(): Message[] {
    return Array.from(this.active, (id) => this.byId.get(id)!).sort((a, b) => b.at - a.at)
  }

  isWorking(agent: string): boolean {
    for (const id of this.active) if (Author.agentId(this.byId.get(id)!.author) === agent) return true
    return false
  }
}
