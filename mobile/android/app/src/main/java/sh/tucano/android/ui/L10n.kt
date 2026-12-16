package sh.tucano.android.ui

import android.content.Context
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.util.Locale

/**
 * The app's words, the iPhone's: the text in the code is the Portuguese, and it's the key of the
 * iPhone's catalog (Tucano/Localizable.xcstrings, linked into the assets), whose English is the
 * translation. What only Android says is in assets/android-strings.json ({"português": "English"}).
 *
 * A key is written exactly as the catalog has it, with Swift's placeholders: `%@` for a text,
 * `%lld` for a whole number (`t("há %lld min", n)`). `scripts/strings.py` lists the keys used here
 * that have no English yet.
 */
object L10n {
    private class Entry(val one: String?, val other: String)

    private var english: Map<String, Entry> = emptyMap()
    private var portuguesePlurals: Map<String, Entry> = emptyMap()

    /** English, unless the phone (or the app's own language, Android 13+) is in Portuguese. */
    val isEnglish: Boolean get() = !Locale.getDefault().language.equals("pt", ignoreCase = true)

    fun load(context: Context) {
        val json = Json { ignoreUnknownKeys = true }
        val en = HashMap<String, Entry>()
        val ptPlurals = HashMap<String, Entry>()
        runCatching {
            val catalog = json.parseToJsonElement(context.assets.open("Localizable.xcstrings").bufferedReader().use { it.readText() }).jsonObject
            val strings = catalog["strings"]?.jsonObject ?: JsonObject(emptyMap())
            for ((key, value) in strings) {
                val locs = value.jsonObject["localizations"]?.jsonObject ?: continue
                locs["en"]?.jsonObject?.let { entry(it) }?.let { en[key] = it }
                locs["pt-BR"]?.jsonObject?.let { entry(it) }?.takeIf { it.one != null }?.let { ptPlurals[key] = it }
            }
        }
        // What only Android says: assets/android-strings.json, and one file per part of the app in assets/strings/.
        val extras = listOf("android-strings.json") + (context.assets.list("strings")?.map { "strings/$it" } ?: emptyList())
        for (file in extras) runCatching {
            val extra = json.parseToJsonElement(context.assets.open(file).bufferedReader().use { it.readText() }).jsonObject
            for ((key, value) in extra) en[key] = Entry(null, value.jsonPrimitive.content)
        }
        english = en
        portuguesePlurals = ptPlurals
    }

    private fun entry(loc: JsonObject): Entry? {
        loc["stringUnit"]?.jsonObject?.get("value")?.jsonPrimitive?.content?.let { return Entry(null, it) }
        val plural = loc["variations"]?.jsonObject?.get("plural")?.jsonObject ?: return null
        fun form(name: String) = plural[name]?.jsonObject?.get("stringUnit")?.jsonObject?.get("value")?.jsonPrimitive?.content
        return Entry(form("one"), form("other") ?: return null)
    }

    /** The key's words in the app's language, with its placeholders filled. */
    fun text(key: String, args: Array<out Any?>): String {
        val template = if (isEnglish) english[key]?.other ?: key else key
        return format(template, args)
    }

    /** A sentence with a count, in its singular or plural form ("1 reply", "3 replies"). */
    fun plural(key: String, count: Long, args: Array<out Any?>): String {
        val entry = if (isEnglish) english[key] else portuguesePlurals[key]
        val template = when {
            entry == null -> key
            count == 1L && entry.one != null -> entry.one
            else -> entry.other
        }
        return format(template, arrayOf<Any?>(count, *args))
    }

    /** The form picked by `count`, filled with `args` as given (the count among them, where the sentence has it). */
    fun pluralWith(key: String, count: Long, args: Array<out Any?>): String {
        val entry = if (isEnglish) english[key] else portuguesePlurals[key]
        val template = when {
            entry == null -> key
            count == 1L && entry.one != null -> entry.one
            else -> entry.other
        }
        return format(template, args)
    }

    /** Swift's placeholders as Java's: %@ → %s, %lld/%ld/%d → %d, %lf → %f, positions kept. */
    private val spec = Regex("%(\\d+\\$)?(lld|ld|lu|llu|@|lf|d|f|\\.\\d+f|%)")

    private fun format(template: String, args: Array<out Any?>): String {
        if (args.isEmpty()) return template.replace("%%", "%")
        val java = spec.replace(template) { m ->
            val pos = m.groupValues[1]
            when (val kind = m.groupValues[2]) {
                "%" -> "%%"
                "@" -> "%${pos}s"
                "lld", "ld", "d", "lu", "llu" -> "%${pos}d"
                "lf", "f" -> "%${pos}f"
                else -> "%$pos$kind"
            }
        }
        val fixed = args.map { if (it is Int) it.toLong() else it }.toTypedArray()
        return runCatching { String.format(Locale.getDefault(), java, *fixed) }.getOrDefault(template)
    }
}

/** The app's words: `t("Conversas")`, `t("há %lld min", n)`, `t("Conversar com %@", a.name)`. */
fun t(key: String, vararg args: Any?): String = L10n.text(key, args)

/** With a count that picks the form: `tp("%lld respostas", n)` (the count is the first placeholder). */
fun tp(key: String, count: Number, vararg args: Any?): String = L10n.plural(key, count.toLong(), args)

/** The count somewhere else in the sentence: `tpAt("%@ · %lld ferramentas", n, word, n)`, the args in order. */
fun tpAt(key: String, count: Number, vararg args: Any?): String = L10n.pluralWith(key, count.toLong(), args)
