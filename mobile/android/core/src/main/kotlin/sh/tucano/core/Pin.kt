package sh.tucano.core

import okhttp3.OkHttpClient
import java.net.Socket
import java.security.MessageDigest
import java.security.cert.Certificate
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.util.Base64
import javax.net.ssl.HostnameVerifier
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLEngine
import javax.net.ssl.X509ExtendedTrustManager

/**
 * A Tucano on a computer at home (the desktop app's phone link) has a certificate of its own that
 * no authority vouches for: the QR code carries its fingerprint, and the app talks to that
 * certificate and no other, so someone else on the same Wi-Fi can't stand in for the computer.
 */
object Pin {
    /** sha256 of the server's certificate (DER), base64url: what the QR code's `fp` holds. */
    fun fingerprint(cert: Certificate): String =
        Base64.getUrlEncoder().withoutPadding().encodeToString(MessageDigest.getInstance("SHA-256").digest(cert.encoded))

    /** The fingerprint of a chain's leaf (the server's own certificate). */
    fun fingerprint(chain: Array<out Certificate>?): String? = chain?.firstOrNull()?.let(::fingerprint)

    /**
     * Whether to go on with this certificate: only when it's the pinned one (a WebView's
     * onReceivedSslError, as Swift's Pin.answer). Without a pin the system decides, and this says no.
     */
    fun answer(cert: Certificate?, pin: String?): Boolean = pin != null && cert != null && fingerprint(cert) == pin

    /** A trust manager that accepts exactly the certificate whose fingerprint is the pin. */
    fun trustManager(pin: String): X509ExtendedTrustManager = Pinned(pin)

    /** The pinned certificate stands for the computer, whatever name or address it's reached by. */
    fun hostnameVerifier(pin: String): HostnameVerifier =
        HostnameVerifier { _, session -> runCatching { fingerprint(session.peerCertificates) == pin }.getOrDefault(false) }

    /** A client's builder that holds to a pin; without one, the system decides as usual (a server with a real certificate). */
    fun pinned(builder: OkHttpClient.Builder, pin: String?): OkHttpClient.Builder {
        if (pin == null) return builder
        val trust = trustManager(pin)
        val tls = SSLContext.getInstance("TLS").apply { init(null, arrayOf(trust), null) }
        return builder.sslSocketFactory(tls.socketFactory, trust).hostnameVerifier(hostnameVerifier(pin))
    }
}

/** The trust manager that holds to a pin, for every way TLS may ask. */
internal class Pinned(val pin: String) : X509ExtendedTrustManager() {
    private fun check(chain: Array<out X509Certificate>?) {
        if (Pin.fingerprint(chain) != pin) throw CertificateException("not the pinned certificate")
    }

    override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) = check(chain)
    override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?, socket: Socket?) = check(chain)
    override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?, engine: SSLEngine?) = check(chain)

    // Only ever a client: no one's certificate is trusted as a client's.
    override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) = throw CertificateException("a client")
    override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?, socket: Socket?) = throw CertificateException("a client")
    override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?, engine: SSLEngine?) = throw CertificateException("a client")

    override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
}
