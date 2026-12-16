package sh.tucano.core

/** If the RPC answer was lost, only a new message in this thread can confirm delivery. */
class Outgoing(
    private val conversation: String,
    private val thread: String?,
    private val text: String,
    existing: Collection<Message>,
) {
    private val since = System.currentTimeMillis() - 60_000.0
    private val previous = existing.asSequence().filter { it.conversationId == conversation && it.text == text }.map { it.id }.toSet()

    fun matches(message: Message): Boolean =
        message.conversationId == conversation && message.threadId == thread && message.text == text &&
            message.at >= since && message.id !in previous
}
