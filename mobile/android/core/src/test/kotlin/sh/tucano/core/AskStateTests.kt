package sh.tucano.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** A request as Tucano 0.2.34 sends it: the approval its work stopped on, and the thread it's worked in. */
class AskStateTests {
    @Test
    fun `reads the approval and the thread it's worked in, and opens there`() {
        val ask = JSON.parse("""{"id":"d1","from":"orion","to":"vera","conversationId":"eng","rootId":"m9","threadId":"t1","state":"open","approval":"ap1","createdAt":1}""").decode(Ask)
        assertEquals("ap1", ask.approval)
        assertEquals("t1", ask.workThread)
        val ref = JSON.parse("""{"id":"d1","to":"vera","conversationId":"eng","rootId":"m9","threadId":"t1"}""").decode(AskRef)
        assertEquals("t1", ref.workThread)
    }

    @Test
    fun `an older server's request works in its own thread`() {
        val ask = JSON.parse("""{"id":"d1","to":"bento","conversationId":"eng","rootId":"r1","state":"done","createdAt":1}""").decode(Ask)
        assertNull(ask.approval)
        assertEquals("r1", ask.workThread)
        assertEquals("r1", JSON.parse("""{"id":"d1","to":"bento","conversationId":"eng","rootId":"r1"}""").decode(AskRef).workThread)
    }
}
