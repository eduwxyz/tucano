package sh.tucano.android.app

import android.graphics.BitmapFactory
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue

internal class Picked(val name: String, val mime: String, val data: ByteArray) {
    val thumbnail: ImageBitmap? by lazy {
        val o = BitmapFactory.Options().apply { inSampleSize = 8 }
        BitmapFactory.decodeByteArray(data, 0, data.size, o)?.asImageBitmap()
    }
}

/** Owned by the store so reopening a thread sees the same pending upload or send. */
internal class ChatDraft(text: String, private val save: (String) -> Unit) {
    private var value by mutableStateOf(TextFieldValue(text, TextRange(text.length)))
    var field: TextFieldValue
        get() = value
        set(next) {
            if (next.text != value.text) save(next.text)
            value = next
        }
    var images by mutableStateOf(listOf<Picked>())
    var docs by mutableStateOf(listOf<Picked>())
    var loadingPhotos by mutableIntStateOf(0)
    var sending by mutableStateOf<String?>(null)
    var posting by mutableStateOf(false)
        private set
    val busy get() = posting || loadingPhotos > 0 || sending != null
    val hasContent get() = field.text.isNotBlank() || images.isNotEmpty() || docs.isNotEmpty()

    fun beginSend(): Boolean {
        if (!hasContent || busy) return false
        posting = true
        return true
    }

    fun finishSend(accepted: Boolean) {
        if (accepted) {
            field = TextFieldValue()
            images = emptyList()
            docs = emptyList()
        }
        posting = false
    }
}
