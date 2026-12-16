package sh.tucano.core

import org.junit.Assert.*
import org.junit.Test

class OutgoingTests {
    @Test fun `only a new message in the same thread confirms a lost response`() {
        val old = Message("old", conversationId = "c", text = "ok", at = System.currentTimeMillis().toDouble(), threadId = "a")
        val outgoing = Outgoing("c", "a", "ok", listOf(old))
        val next = old.copy(id = "new")
        assertFalse(outgoing.matches(old))
        assertFalse(outgoing.matches(next.copy(threadId = null)))
        assertFalse(outgoing.matches(next.copy(threadId = "b")))
        assertFalse(outgoing.matches(next.copy(conversationId = "other")))
        assertTrue(outgoing.matches(next))
    }

    @Test fun `stops after one byte past the remaining inline budget`() {
        val input = ByteArray(50).inputStream()
        assertTrue(Attach.readForMessage(input, listOf(Attach.maxTotal - 2)).isEmpty())
        assertEquals(47, input.available())
        val fits = byteArrayOf(1, 2, 3)
        assertArrayEquals(fits, Attach.readForMessage(fits.inputStream(), listOf(Attach.maxTotal - 3)))
    }
}
