package sh.tucano.android

import android.content.Intent
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test
import sh.tucano.android.app.Notifications
import sh.tucano.android.app.Push

class PushTests {
    @Test fun tapOpensTheRightConversationOnce() {
        val intent = Intent().putExtra("server", "my-server").putExtra("conversation", "chat")
        Notifications.take(intent)
        assertEquals(Notifications.Opening("my-server", "chat"), Notifications.opening)
        Notifications.opening = null
        Notifications.take(intent)
        assertNull(Notifications.opening)
    }

    // Explicitly enabled only on a disposable device.
    @Test fun registerTestDevice() {
        assumeTrue(InstrumentationRegistry.getArguments().getString("pushTest") == "true")
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        runBlocking {
            val token = requireNotNull(Push.token(context))
            val handle = Push.handle(token)
            assertTrue(handle.isNotEmpty() && !handle.contains(token))
        }
    }
}
