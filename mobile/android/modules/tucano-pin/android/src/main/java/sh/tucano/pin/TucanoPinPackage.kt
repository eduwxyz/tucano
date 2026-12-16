package sh.tucano.pin

import android.app.Application
import android.content.Context
import com.facebook.react.modules.network.OkHttpClientFactory
import com.facebook.react.modules.network.OkHttpClientProvider
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package
import javax.net.ssl.SSLContext
import okhttp3.Interceptor

/**
 * At the app's start, before RN makes its networking: the one OkHttp client that fetch,
 * XMLHttpRequest and WebSocket share is made as RN's own (its cookie jar, its cache), with a trust
 * manager that holds the places with a pin (Pin) to their certificate and leaves the rest to the system.
 */
class TucanoPinPackage : Package {
    override fun createApplicationLifecycleListeners(context: Context): List<ApplicationLifecycleListener> =
        listOf(object : ApplicationLifecycleListener {
            override fun onCreate(application: Application) {
                install(application.applicationContext)
            }
        })

    companion object {
        private const val OWN_COOKIE = "X-Tucano-Own-Cookie"

        fun install(context: Context) {
            OkHttpClientProvider.setOkHttpClientFactory(OkHttpClientFactory {
                val builder = OkHttpClientProvider.createClientBuilder(context)
                val system = Pin.systemTrust()
                val trust = Pinned(system)
                val tls = SSLContext.getInstance("TLS").apply { init(null, arrayOf(trust), null) }
                // OkHttp's own check of names, for everyone without a pin.
                val names = builder.build().hostnameVerifier
                builder.sslSocketFactory(tls.socketFactory, trust).hostnameVerifier(PinnedNames(names))
                    // A request that says its own Cookie (the Link's `tucano=<key>`) keeps it: OkHttp's
                    // bridge would put the cookie jar's in its place (the WebView's, which can be
                    // another key's after pairing again), so it's set aside before and put back after.
                    .addInterceptor(Interceptor { chain ->
                        val r = chain.request()
                        val own = r.header("Cookie")
                        chain.proceed(if (own == null) r else r.newBuilder().header(OWN_COOKIE, own).build())
                    })
                    .addNetworkInterceptor(Interceptor { chain ->
                        val r = chain.request()
                        val own = r.header(OWN_COOKIE)
                        chain.proceed(if (own == null) r else r.newBuilder().removeHeader(OWN_COOKIE).header("Cookie", own).build())
                    })
                    .build()
            })
        }
    }
}
