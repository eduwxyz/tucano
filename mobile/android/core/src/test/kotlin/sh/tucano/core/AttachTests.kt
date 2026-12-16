package sh.tucano.core

import org.junit.Assert.assertEquals
import org.junit.Test

/** A file attached to a message. */
class AttachTests {
    private val mb = 1024 * 1024

    @Test
    fun `goes with the message, so it shows as an attachment and the agents read it`() {
        assertEquals(listOf(true, true, true), Attach.withMessage(listOf(300_000, 12, 4 * mb)))
    }

    @Test
    fun `goes up to the server only when it is too big, empty, or one too many`() {
        assertEquals(listOf(true, false, false), Attach.withMessage(listOf(Attach.maxFile, Attach.maxFile + 1, 0)))
        assertEquals(listOf(true, false), Attach.withMessage(listOf(10, 10), held = listOf(1, 1, 1, 1))) // five a message
    }

    @Test
    fun `stops attaching when one request would no longer hold them, counting what is already attached`() {
        assertEquals(listOf(true, false, true, false), Attach.withMessage(listOf(19 * mb, 19 * mb, 3 * mb, 3 * mb)))
        assertEquals(listOf(false), Attach.withMessage(listOf(5 * mb), held = listOf(Attach.maxTotal - 4 * mb)))
    }
}
