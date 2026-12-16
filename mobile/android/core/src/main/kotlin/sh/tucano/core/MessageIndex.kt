package sh.tucano.core

/** Keep ids, not copies of the text: streaming updates replace a message in one place. */
class MessageIndex(private val byId: HashMap<String, Message> = HashMap()) {
    private class Group {
        val ids = ArrayList<String>()
        var latest: String? = null
        var at = Double.NEGATIVE_INFINITY

        fun append(m: Message) {
            ids.add(m.id)
            if (m.at > at) { latest = m.id; at = m.at }
        }
    }

    val messages: Map<String, Message> get() = byId
    private val conversations = HashMap<String, Group>()
    private val threads = HashMap<String, Group>()
    private val active = HashSet<String>()

    init { for (m in byId.values) append(m) }

    private fun append(m: Message) {
        conversations.getOrPut(m.conversationId) { Group() }.append(m)
        m.threadId?.let { threads.getOrPut(it) { Group() }.append(m) }
        if (m.run?.isWorking == true) active.add(m.id)
    }

    fun put(m: Message) {
        val old = byId.put(m.id, m)
        if (old == null) { append(m); return }
        // A correction can move a reply or change which message is newest.
        if (old.conversationId != m.conversationId || old.threadId != m.threadId || old.at != m.at) {
            conversations.clear()
            threads.clear()
            active.clear()
            for (item in byId.values) append(item)
        } else if (m.run?.isWorking == true) active.add(m.id) else active.remove(m.id)
    }

    fun last(id: String): Message? = conversations[id]?.latest?.let { byId[it] }
    fun lastAt(id: String): Double = conversations[id]?.at ?: 0.0
    fun replies(root: String): Int = threads[root]?.ids?.size ?: 0
    fun lastReply(root: String): Message? = threads[root]?.latest?.let { byId[it] }

    fun timeline(id: String, flat: Boolean): List<Message> =
        conversations[id]?.ids.orEmpty().mapNotNull { key -> byId[key]?.takeIf { flat || it.threadId == null } }.sortedBy { it.at }

    fun thread(root: String): List<Message> = threads[root]?.ids.orEmpty().mapNotNull { byId[it] }.sortedBy { it.at }

    val working: List<Message> get() = active.mapNotNull { byId[it] }.sortedByDescending { it.at }
    fun isWorking(agent: String): Boolean = active.any { byId[it]?.author?.agentId == agent }
}
