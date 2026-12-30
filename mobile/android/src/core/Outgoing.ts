import type { Message } from './Models'

/** A recent message already on screen cannot confirm a new send after a lost RPC answer. */
export class Outgoing {
  private readonly since = Date.now() - 60_000
  private readonly previous = new Set<string>()

  constructor(
    private readonly conversation: string,
    private readonly thread: string | null,
    private readonly text: string,
    existing: Iterable<Message>,
  ) {
    for (const message of existing) {
      if (message.conversationId === conversation && message.text === text) this.previous.add(message.id)
    }
  }

  matches(message: Message): boolean {
    return message.conversationId === this.conversation && message.threadId === this.thread &&
      message.text === this.text && message.at >= this.since && !this.previous.has(message.id)
  }
}
