package sh.tucano.core

/**
 * The words the core says (an error, "sim"/"não"), in Portuguese, as the Swift's
 * String(localized:) keys: the app sets `translate` to its own strings (English, …).
 */
object L {
    @Volatile
    var translate: (String) -> String = { it }

    fun t(text: String): String = translate(text)
}
