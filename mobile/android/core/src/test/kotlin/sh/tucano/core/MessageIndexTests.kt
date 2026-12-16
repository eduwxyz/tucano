package sh.tucano.core

import org.junit.Assert.*
import org.junit.Test

class MessageIndexTests {
    @Test fun snapshotHistoryAndStreaming() {
        val root = Message("r", conversationId = "c", at = 2.0)
        var reply = Message("a", conversationId = "c", at = 4.0, threadId = "r", author = Author.Agent("bot"), run = Run("working"))
        val index = MessageIndex(hashMapOf(root.id to root, reply.id to reply))
        index.put(Message("b", conversationId = "c", at = 3.0, threadId = "r"))
        index.put(Message("old", conversationId = "c", at = 1.0))
        assertEquals(listOf("old", "r"), index.timeline("c", flat = false).map { it.id })
        assertEquals(listOf("old", "r", "b", "a"), index.timeline("c", flat = true).map { it.id })
        assertEquals(listOf("b", "a"), index.thread("r").map { it.id })
        assertTrue(index.isWorking("bot"))
        reply = reply.copy(text = "stream")
        index.put(reply)
        assertEquals(listOf(reply), index.working)
        assertEquals(reply, index.last("c"))
        assertEquals(reply, index.lastReply("r"))
        reply = reply.copy(run = Run("done"))
        index.put(reply)
        assertFalse(index.isWorking("bot"))
        assertEquals(2, index.replies("r"))
        reply = reply.copy(at = 2.5)
        index.put(reply)
        assertEquals(3.0, index.lastAt("c"), 0.0)
        assertEquals("b", index.lastReply("r")?.id)
        reply = reply.copy(conversationId = "next", threadId = null)
        index.put(reply)
        assertEquals(1, index.replies("r"))
        assertEquals(reply, index.last("next"))
        assertEquals(listOf("old", "r", "b"), index.timeline("c", flat = true).map { it.id })
        assertNull(index.last("missing"))
    }
}
