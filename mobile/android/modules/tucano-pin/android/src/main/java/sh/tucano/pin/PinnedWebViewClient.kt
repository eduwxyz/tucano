package sh.tucano.pin

import android.annotation.SuppressLint
import android.net.http.SslError
import android.webkit.SslErrorHandler
import android.webkit.WebView
import com.reactnativecommunity.webview.RNCWebViewClient

/** react-native-webview's client, with a computer at home: its own certificate, the one whose fingerprint came in the QR code (Pin). */
class PinnedWebViewClient : RNCWebViewClient() {
    @SuppressLint("WebViewClientOnReceivedSslError")
    override fun onReceivedSslError(webView: WebView, handler: SslErrorHandler, error: SslError) {
        val pin = Pin.of(error.url)
        if (pin != null) {
            if (Pin.answer(Pin.certificate(error.certificate), pin)) handler.proceed() else super.onReceivedSslError(webView, handler, error)
            return
        }
        super.onReceivedSslError(webView, handler, error)
    }
}
