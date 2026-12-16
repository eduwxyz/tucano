package sh.tucano.core

import java.net.URI
import java.net.URISyntaxException

/**
 * Where a server's page may take the app. The window only ever shows that server: its own pages,
 * and the pages its agents serve (https://5173-ana.example.com for https://ana.example.com, see the
 * server's preview.ts). Web and mail links leave for the browser and mail; anything else goes nowhere.
 */
enum class Navigation {
    Stay, // load it here
    Outside, // hand it to the system (the browser, mail)
    Refuse; // nowhere

    companion object {
        fun decide(url: URI, server: URI): Navigation {
            if (sameOrigin(url, server) || isPreview(url, server)) return Stay
            return when (url.scheme?.lowercase()) {
                "https", "http", "mailto" -> Outside
                else -> Refuse
            }
        }

        /** The same, for an address as a WebView gives it: one that isn't a URI goes nowhere. */
        fun decide(url: String, server: URI): Navigation =
            try { decide(URI(url), server) } catch (e: URISyntaxException) { Refuse }

        fun sameOrigin(url: URI, origin: URI): Boolean = Pairing.origin(url)?.let { it == origin } ?: false

        /** One of the server's preview addresses: <port>-<its host>, over https. */
        fun isPreview(url: URI, of: URI): Boolean {
            if (url.scheme?.lowercase() != "https") return false
            val host = url.host?.lowercase() ?: return false
            val server = of.host?.lowercase() ?: return false
            if (!host.endsWith("-$server")) return false
            val port = host.dropLast(server.length + 1)
            return port.length in 2..5 && port.all { it in '0'..'9' }
        }
    }
}
