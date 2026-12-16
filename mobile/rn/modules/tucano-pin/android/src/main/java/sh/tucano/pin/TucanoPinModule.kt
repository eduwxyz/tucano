package sh.tucano.pin

import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import expo.modules.kotlin.Promise
import com.reactnativecommunity.webview.RNCWebView
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** What JS asks of the pins: which places have one, and a WebView that takes them. */
class TucanoPinModule : Module() {
    override fun definition() = ModuleDefinition {
        Name("TucanoPin")

        /** A download a WebView handed over (see takeDownloads): its view's tag, address, disposition, type. */
        Events("onDownload")

        /** Every place with a pin, "host:port" → fingerprint (base64url sha256 of the certificate). Replaces the ones before. */
        Function("setPins") { pins: Map<String, String> ->
            Pin.set(pins)
        }

        /**
         * A cookie for an address, in the CookieManager the WebView (and RN's networking) read: the
         * server page's sign-in, `tucano=<key>; …; HttpOnly`, as the Kotlin's signInAndLoad set it.
         * Resolves once it's kept (flushed).
         */
        AsyncFunction("setCookie") { url: String, cookie: String, promise: Promise ->
            val cookies = CookieManager.getInstance()
            cookies.setAcceptCookie(true)
            cookies.setCookie(url, cookie) { ok ->
                cookies.flush()
                promise.resolve(ok)
            }
        }.runOnQueue(Queues.MAIN)

        /**
         * A react-native-webview (its native tag) told to take a pinned certificate: its client is
         * swapped for one that goes on when the certificate shown is the pinned one for that place.
         * Resolves whether there was a WebView there. (On the main thread, where views are.)
         */
        AsyncFunction("pinWebView") { tag: Int ->
            val view = appContext.findView<View>(tag) ?: return@AsyncFunction false
            val web = find(view) ?: return@AsyncFunction false
            if (web.webViewClient !is PinnedWebViewClient) web.webViewClient = PinnedWebViewClient()
            true
        }.runOnQueue(Queues.MAIN)

        /**
         * A react-native-webview (its native tag) whose downloads come to JS instead of the phone's
         * Downloads folder (the library's own listener): as the Kotlin's, the app fetches the file
         * signed in and offers it to share or save. Resolves whether there was a WebView there.
         */
        AsyncFunction("takeDownloads") { tag: Int ->
            val view = appContext.findView<View>(tag) ?: return@AsyncFunction false
            val web = find(view) ?: return@AsyncFunction false
            web.setDownloadListener { url, _, disposition, mime, _ ->
                sendEvent("onDownload", mapOf("tag" to tag, "url" to url, "disposition" to disposition, "mime" to mime))
            }
            true
        }.runOnQueue(Queues.MAIN)
    }

    private fun find(view: View): RNCWebView? {
        if (view is RNCWebView) return view
        if (view is ViewGroup) for (i in 0 until view.childCount) find(view.getChildAt(i))?.let { return it }
        return null
    }
}
