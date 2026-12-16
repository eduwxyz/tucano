package sh.tucano.core

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.net.URI
import java.net.URISyntaxException
import java.net.URLDecoder
import java.util.concurrent.TimeUnit

/**
 * A Tucano on a server, as a link gives it: where it is, and how to sign in there.
 *
 *     tucano://connect?url=https://ana.example.com&code=…    (a one-time code: Settings › Phone, `server.js pair`)
 *     tucano://connect?url=https://ana.example.com&token=…   (the server's own token)
 *     https://ana.example.com/?code=… or ?token=…             (the links that sign a browser in)
 *     https://ana.example.com/?invite=…                       (an invite: someone new joins with their name)
 *
 * A code is good once, for minutes: the app trades it at the server (`redeem`) for a key of this
 * phone's own, which is what it keeps. The server lists its devices and can take any one off.
 *
 * Made as Swift's three inits are: `Pairing(origin, token = …, pin = …)`, `Pairing(origin, code = …)`,
 * `Pairing(origin, invite = …)`.
 */
data class Pairing(
    val origin: URI, // https://ana.example.com, nothing after it
    val token: String? = null, // a key to keep as is
    val code: String? = null, // a one-time code, to trade for a key
    val pin: String? = null, // a computer at home: its certificate's fingerprint (Pin)
    val invite: String? = null, // an invite's code, to trade with a name for a key of one's own (join)
) {
    /** What the person sees for it: the address, without the scheme. */
    val name: String get() = name(origin)

    override fun toString() = "Pairing($name)" // never the token or the code, in a log

    sealed class RedeemError(message: String) : Exception(message) {
        class Refused : RedeemError("refused") // the code was used, is late, or never was
        class Unreachable : RedeemError("unreachable") // no answer the app could read
        class Said(val why: String) : RedeemError(why) // the server's own words (an invite: "that name is taken")

        override fun equals(other: Any?) = other is RedeemError && other::class == this::class && other.message == message
        override fun hashCode() = this::class.hashCode() * 31 + (message?.hashCode() ?: 0)
        override fun toString() = "Pairing.RedeemError.${this::class.simpleName}" + if (this is Said) "($why)" else ""
    }

    /** Whose Tucano an invite is for, and the name already filled in (someone invited back). */
    data class InviteInfo(val owner: String, val name: String?)

    companion object {
        fun name(of: URI): String = of.toString().replace(Regex("^https?://"), "")

        /**
         * A link from anywhere (a QR code, a message, a web page that asks the system to open
         * tucano://) is read strictly, as the desktop app does (src/shared/servers.ts): https only, or
         * http on this device's loopback (a server under test); no user or password in the address; a
         * token of the shape the server makes. Anything else is not a pairing.
         *
         * Pasted text may be a whole message ("Seu link: https://…", `<…>`, a "." after it): the first
         * link in it that is a pairing counts, the same rules applied.
         */
        fun parse(text: String): Pairing? {
            val t = text.trim()
            return parseLink(t) ?: links(t).firstNotNullOfOrNull(::parseLink)
        }

        private val LINK = Regex("""(?i)\b(tucano|https?)://[^\s<>"'“”‘’«»]+""")

        /**
         * The tucano:// and http(s):// links in a text, without the punctuation that closes a sentence
         * or wraps a link ("(…)", "<…>", "“…”").
         */
        internal fun links(text: String): List<String> =
            LINK.findAll(text).map { m -> m.value.trimEnd { it in ".,;:!?)]}*" } }.toList()

        private val INVITE = Regex("^[A-Za-z0-9_-]{16,200}$")
        private val TOKEN = Regex("^[A-Za-z0-9_-]{16,256}$")
        private val CODE = Regex("^[A-Za-z0-9_-]{16,64}$")
        private val PIN = Regex("^[A-Za-z0-9_-]{43}$")
        private val KEY = Regex("^[pd]_[A-Za-z0-9_-]{20,}$")

        private fun parseLink(text: String): Pairing? {
            val link = uri(text) ?: return null
            val query = queryItems(link.rawQuery) ?: return null
            val token = query["token"]
            val code = query["code"]
            val scheme = link.scheme?.lowercase()
            val path = link.rawPath ?: ""
            // An invite: the page someone was sent (…/?invite=<code>), on the server's own address.
            val invite = query["invite"]
            if (invite != null && token == null && code == null && (scheme == "https" || scheme == "http")) {
                if (!INVITE.matches(invite) || !(path.isEmpty() || path == "/")) return null
                return origin(link)?.let { Pairing(it, invite = invite) }
            }
            if (token != null && !TOKEN.matches(token)) return null
            if (code != null && !CODE.matches(code)) return null
            if ((token == null) == (code == null)) return null // one or the other
            val pin = query["fp"]
            if (pin != null && !PIN.matches(pin)) return null
            val make = { o: URI -> if (token != null) Pairing(o, token = token, pin = pin) else Pairing(o, code = code, pin = pin) }
            return when (scheme) {
                "tucano" -> {
                    if (link.host?.lowercase() != "connect") return null
                    val server = query["url"]?.let(::uri) ?: return null
                    origin(server)?.let(make)
                }
                "https", "http" -> {
                    // The browser's link: on the server's own address, at its root.
                    if (!(path.isEmpty() || path == "/")) return null
                    origin(link)?.let(make)
                }
                else -> null
            }
        }

        private fun uri(text: String): URI? = try { URI(text) } catch (e: URISyntaxException) { null }

        /** The query's items, decoded, the first of each name (as URLComponents.queryItems: a "+" stays a "+"). */
        private fun queryItems(raw: String?): Map<String, String>? {
            val out = LinkedHashMap<String, String>()
            if (raw == null) return out
            fun decode(s: String) = URLDecoder.decode(s.replace("+", "%2B"), "UTF-8")
            try {
                for (part in raw.split('&')) {
                    val eq = part.indexOf('=')
                    val name = decode(if (eq < 0) part else part.substring(0, eq))
                    out.putIfAbsent(name, if (eq < 0) "" else decode(part.substring(eq + 1)))
                }
            } catch (e: IllegalArgumentException) {
                return null
            }
            return out
        }

        /** scheme://host[:port], lowercased, without a default port, or null when it isn't a place this app may go. */
        internal fun origin(of: URI): URI? {
            val scheme = of.scheme?.lowercase() ?: return null
            val host = of.host?.lowercase()?.takeIf { it.isNotEmpty() } ?: return null
            if (of.rawUserInfo != null) return null
            val loopback = host == "127.0.0.1" || host == "localhost"
            if (!(scheme == "https" || (scheme == "http" && loopback))) return null
            val port = of.port.takeIf { it != -1 && !(scheme == "https" && it == 443) && !(scheme == "http" && it == 80) } ?: -1
            return URI(scheme, null, host, port, null, null, null)
        }

        /** A key the server made for this phone: a person's (p_…), or a device's from an older pairing (d_…). */
        internal fun isKey(key: String): Boolean = KEY.matches(key)

        private val plain by lazy { OkHttpClient() }
        private val JSON_TYPE = "application/json".toMediaType()

        private fun OkHttpClient.timed(seconds: Long) = newBuilder()
            .connectTimeout(seconds, TimeUnit.SECONDS).readTimeout(seconds, TimeUnit.SECONDS).writeTimeout(seconds, TimeUnit.SECONDS).build()

        private class Answer(val status: Int, val body: Map<String, JSON>?)

        /** A request's status and its body as a JSON object (null when it isn't one). Throws on no answer at all. */
        private suspend fun send(client: OkHttpClient, req: Request): Answer = withContext(Dispatchers.IO) {
            client.newCall(req).await().use { r ->
                val parsed: JSON? = try { JSON.parse(r.body.string()) } catch (e: Exception) { null }
                Answer(r.code, (parsed as? JSON.Object)?.value)
            }
        }

        private fun Map<String, JSON>.string(key: String): String? = (this[key] as? JSON.String)?.value

        /** Whose Tucano an invite is for, and the name already filled in (someone invited back). */
        suspend fun inviteInfo(origin: URI, invite: String, client: OkHttpClient? = null): InviteInfo? {
            val url = origin.toString().toHttpUrl().newBuilder().encodedPath("/").query(null).addQueryParameter("invite", invite).build()
            val req = Request.Builder().url(url).header("Accept", "application/json").build()
            val answer = try { send((client ?: plain).timed(15), req) } catch (e: CancellationException) { throw e } catch (e: Exception) { return null }
            if (answer.status != 200) return null
            val o = answer.body ?: return null
            return InviteInfo(o.string("owner") ?: "", o.string("name")?.ifEmpty { null })
        }

        /** The invite and a name, traded at the server for a key of this person's own (POST /join, as JSON). */
        suspend fun join(origin: URI, invite: String, name: String, client: OkHttpClient? = null): String {
            val body = JSON.Object(mapOf("code" to JSON.String(invite), "name" to JSON.String(name))).encode()
            val req = Request.Builder().url(join(origin, "join")).header("Accept", "application/json").post(body.toRequestBody(JSON_TYPE)).build()
            val answer = try { send((client ?: plain).timed(20), req) } catch (e: CancellationException) { throw e } catch (e: Exception) { throw RedeemError.Unreachable() }
            val key = answer.body?.string("key")
            if (answer.status == 200 && key != null && isKey(key)) return key
            val why = answer.body?.string("error")
            if (!why.isNullOrEmpty()) throw RedeemError.Said(why)
            if (answer.status == 429) throw RedeemError.Said(L.t("Tentativas demais. Espere uns minutos e tente de novo."))
            throw if (answer.status == 400 || answer.status == 410) RedeemError.Refused() else RedeemError.Unreachable()
        }

        /** The one-time code, traded at the server for this phone's own key (POST /pair). */
        suspend fun redeem(origin: URI, code: String, name: String, platform: String = "android", pin: String? = null, client: OkHttpClient? = null): String {
            val http = client ?: Pin.pinned(plain.newBuilder(), pin).build()
            val body = JSON.Object(mapOf("code" to JSON.String(code), "name" to JSON.String(name), "platform" to JSON.String(platform))).encode()
            val req = Request.Builder().url(join(origin, "pair")).post(body.toRequestBody(JSON_TYPE)).build()
            val answer = try { send(http.timed(20), req) } catch (e: CancellationException) { throw e } catch (e: Exception) { throw RedeemError.Unreachable() }
            if (answer.status == 401 || answer.status == 410) throw RedeemError.Refused()
            // Too many wrong or late codes from here: the server stops answering them for ten minutes.
            if (answer.status == 429) throw RedeemError.Said(L.t("Tentativas demais. Espere uns minutos e tente de novo."))
            val key = answer.body?.string("key")
            if (answer.status != 200 || key == null || !isKey(key)) throw RedeemError.Unreachable()
            return key
        }

        /** origin/<path>, as URL.appendingPathComponent. */
        private fun join(origin: URI, path: String) = (origin.toString().trimEnd('/') + "/" + path).toHttpUrl()
    }
}
