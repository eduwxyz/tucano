package sh.tucano.pin

import android.net.http.SslCertificate
import android.os.Build
import java.io.ByteArrayInputStream
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URI
import java.security.KeyStore
import java.security.MessageDigest
import java.security.cert.Certificate
import java.security.cert.CertificateException
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import java.util.Base64
import javax.net.ssl.HostnameVerifier
import javax.net.ssl.SSLEngine
import javax.net.ssl.SSLSession
import javax.net.ssl.SSLSocket
import javax.net.ssl.TrustManagerFactory
import javax.net.ssl.X509ExtendedTrustManager
import javax.net.ssl.X509TrustManager

/**
 * A Tucano on a computer at home (the desktop app's phone link) has a certificate of its own that
 * no authority vouches for: the QR code carries its fingerprint, and the app talks to that
 * certificate and no other, so someone else on the same Wi-Fi can't stand in for the computer.
 *
 * (android/core Pin.kt, for the whole app at once: RN's networking has one OkHttp client, so the
 * pins are kept here by host:port, and every other place is left to the system as usual.)
 */
object Pin {
    /** host:port → the fingerprint its certificate must have. Replaced whole by setPins. */
    @Volatile
    private var pins: Map<String, String> = emptyMap()

    fun set(next: Map<String, String>) {
        pins = next.mapNotNull { (k, v) -> key(k)?.let { it to v } }.toMap()
    }

    /** The pin for a place, when it has one. */
    fun of(host: String?, port: Int): String? {
        if (host.isNullOrEmpty()) return null
        return pins[place(host, port)]
    }

    /** The pin for an address (a WebView's failing URL), when its place has one. */
    fun of(url: String?): String? {
        val u = runCatching { URI(url) }.getOrNull() ?: return null
        val port = if (u.port != -1) u.port else if (u.scheme.equals("http", true)) 80 else 443
        return of(u.host, port)
    }

    /** "host:port" (or "host", meaning 443; "[::1]:8443" or "::1:8443" for an IPv6 address), as the key it's kept by. */
    private fun key(text: String): String? {
        val t = text.trim().lowercase()
        if (t.isEmpty()) return null
        val (host, port) = if (t.startsWith("[")) {
            val end = t.indexOf(']')
            if (end < 0) return null
            t.substring(1, end) to t.substring(end + 1).removePrefix(":").toIntOrNull()
        } else {
            val colon = t.lastIndexOf(':')
            val port = if (colon < 0) null else t.substring(colon + 1).toIntOrNull()
            if (port == null) t to null else t.substring(0, colon) to port
        }
        return place(host, port ?: 443)
    }

    private fun place(host: String, port: Int) = host.trim('[', ']').lowercase() + ":" + port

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

    /** The certificate a WebView was shown, as Java's (what Pin fingerprints). */
    fun certificate(ssl: SslCertificate?): Certificate? {
        ssl ?: return null
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) return ssl.x509Certificate
        val bytes = SslCertificate.saveState(ssl)?.getByteArray("x509-certificate") ?: return null
        return runCatching { CertificateFactory.getInstance("X.509").generateCertificate(ByteArrayInputStream(bytes)) }.getOrNull()
    }

    /** The system's own trust manager (the network security config, the authorities the phone trusts). */
    fun systemTrust(): X509TrustManager {
        val factory = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm())
        factory.init(null as KeyStore?)
        return factory.trustManagers.filterIsInstance<X509TrustManager>().first()
    }
}

/**
 * The trust manager of the app's one client: for a place with a pin, exactly the certificate whose
 * fingerprint is the pin; for every other place, the system's answer.
 */
internal class Pinned(private val system: X509TrustManager) : X509ExtendedTrustManager() {
    private fun check(chain: Array<out X509Certificate>?, pin: String) {
        if (Pin.fingerprint(chain) != pin) throw CertificateException("not the pinned certificate")
    }

    private fun place(socket: Socket?): Pair<String?, Int> {
        val session = (socket as? SSLSocket)?.handshakeSession
        val address = socket?.remoteSocketAddress as? InetSocketAddress
        val host = session?.peerHost ?: address?.hostString
        val port = session?.peerPort?.takeIf { it > 0 } ?: socket?.port ?: -1
        return host to port
    }

    override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?, socket: Socket?) {
        val (host, port) = place(socket)
        val pin = Pin.of(host, port)
        when {
            pin != null -> check(chain, pin)
            system is X509ExtendedTrustManager -> system.checkServerTrusted(chain, authType, socket)
            else -> system.checkServerTrusted(chain, authType)
        }
    }

    override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?, engine: SSLEngine?) {
        val pin = Pin.of(engine?.peerHost, engine?.peerPort ?: -1)
        when {
            pin != null -> check(chain, pin)
            system is X509ExtendedTrustManager -> system.checkServerTrusted(chain, authType, engine)
            else -> system.checkServerTrusted(chain, authType)
        }
    }

    // Without the place it's for, only the system can answer.
    override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) = system.checkServerTrusted(chain, authType)

    // Only ever a client: no one's certificate is trusted as a client's.
    override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) = throw CertificateException("a client")
    override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?, socket: Socket?) = throw CertificateException("a client")
    override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?, engine: SSLEngine?) = throw CertificateException("a client")

    override fun getAcceptedIssuers(): Array<X509Certificate> = system.acceptedIssuers
}

/** The pinned certificate stands for the computer, whatever name or address it's reached by; elsewhere, the usual check. */
internal class PinnedNames(private val system: HostnameVerifier) : HostnameVerifier {
    override fun verify(hostname: String?, session: SSLSession?): Boolean {
        val pin = Pin.of(session?.peerHost ?: hostname, session?.peerPort ?: -1)
            ?: return system.verify(hostname, session)
        return runCatching { Pin.fingerprint(session?.peerCertificates) == pin }.getOrDefault(false)
    }
}
