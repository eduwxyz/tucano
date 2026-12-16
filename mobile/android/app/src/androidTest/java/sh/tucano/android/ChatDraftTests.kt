package sh.tucano.android

import org.junit.Assert.*
import org.junit.Test
import sh.tucano.android.app.ChatDraft
import sh.tucano.android.app.Picked

class ChatDraftTests {
    @Test fun waitsForAttachmentsAndKeepsTheDraftUntilAccepted() {
        var saved = "olá"
        val draft = ChatDraft(saved) { saved = it }
        draft.sending = "anexo"
        assertFalse(draft.beginSend())
        draft.sending = null
        draft.loadingPhotos = 1
        assertFalse(draft.beginSend())
        draft.loadingPhotos = 0
        draft.docs = listOf(Picked("anexo", "", byteArrayOf(1)))
        draft.images = listOf(Picked("foto", "image/jpeg", byteArrayOf(2)))
        assertTrue(draft.beginSend())
        assertFalse(draft.beginSend())
        draft.finishSend(false)
        assertEquals("olá", saved)
        assertEquals(saved, draft.field.text)
        assertEquals(1, draft.docs.size)
        assertEquals(1, draft.images.size)
        assertTrue(draft.beginSend())
        draft.finishSend(true)
        assertTrue(saved.isEmpty())
        assertFalse(draft.hasContent || draft.busy)
        assertFalse(draft.beginSend())
    }
}
