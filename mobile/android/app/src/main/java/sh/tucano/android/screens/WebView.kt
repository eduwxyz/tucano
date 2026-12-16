package sh.tucano.android.screens

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import android.net.http.SslCertificate
import android.net.http.SslError
import android.os.Build
import android.os.Message
import android.util.Base64
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.SslErrorHandler
import android.webkit.URLUtil
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import sh.tucano.android.BuildConfig
import sh.tucano.android.app.Server
import sh.tucano.core.Navigation
import sh.tucano.core.Pin
import java.io.ByteArrayInputStream
import java.io.File
import java.net.URI
import java.security.cert.Certificate
import java.security.cert.CertificateFactory
import java.util.UUID

/**
 * The server's own page, which brings its own bridge to its core over HTTP. This app gives it
 * nothing of its own (no JavaScript interface): a server, even one taken over, reaches nothing on
 * the phone through it. Signed in with its `tucano` cookie, held to that server; the web and mail
 * leave for the browser. A computer at home is trusted by its pinned certificate only. (WebView.swift)
 */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun ServerWebView(server: Server, token: String, start: String? = null, onOpenWindow: (String) -> Unit = {}, onDownloaded: (java.io.File) -> Unit = {}, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val openWindow by rememberUpdatedState(onOpenWindow)
    val downloaded by rememberUpdatedState(onDownloaded)
    var canGoBack by remember { mutableStateOf(false) }
    var web by remember { mutableStateOf<WebView?>(null) }
    val scope = remember { MainScope() }
    DisposableEffect(Unit) { onDispose { scope.cancel() } }

    // The microphone, for dictation: asked of the person the first time, for this server's page only.
    var pendingMic by remember { mutableStateOf<PermissionRequest?>(null) }
    val askMic = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        val r = pendingMic ?: return@rememberLauncherForActivityResult
        pendingMic = null
        if (granted) r.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) else r.deny()
    }
    LaunchedEffect(pendingMic) { if (pendingMic != null) askMic.launch(Manifest.permission.RECORD_AUDIO) }

    // Back inside the page while it can go back; past its first page, back leaves it.
    BackHandler(enabled = canGoBack) { web?.goBack() }

    AndroidView(
        modifier = modifier,
        factory = { ctx ->
            WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
            WebView(ctx).apply {
                web = this
                // The page's 100% is the view's height: with the default (wrap content) a page that
                // fills the screen measured 0 high and showed nothing.
                layoutParams = android.view.ViewGroup.LayoutParams(android.view.ViewGroup.LayoutParams.MATCH_PARENT, android.view.ViewGroup.LayoutParams.MATCH_PARENT)
                settings.javaScriptEnabled = true
                settings.domStorageEnabled = true
                settings.mediaPlaybackRequiresUserGesture = false
                settings.setSupportMultipleWindows(true)
                settings.javaScriptCanOpenWindowsAutomatically = true
                settings.allowFileAccess = false
                settings.allowContentAccess = false

                webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                        // Frames inside the page (an agent's page in the panel) follow the page's own policy.
                        if (!request.isForMainFrame) return false
                        val url = request.url.toString()
                        return when (Navigation.decide(url, server.origin)) {
                            Navigation.Stay -> false
                            Navigation.Outside -> { youOpenOutside(ctx, url); true }
                            Navigation.Refuse -> true
                        }
                    }

                    override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
                        canGoBack = view.canGoBack()
                    }

                    // A computer at home: its own certificate, the one whose fingerprint came in the QR code (Pin).
                    @SuppressLint("WebViewClientOnReceivedSslError")
                    override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
                        if (Pin.answer(certificate(error.certificate), server.pin)) handler.proceed() else handler.cancel()
                    }
                }

                webChromeClient = object : WebChromeClient() {
                    // The page's own errors, in a debug build's log (adb logcat -s TucanoWeb).
                    override fun onConsoleMessage(m: android.webkit.ConsoleMessage): Boolean {
                        if (BuildConfig.DEBUG) android.util.Log.d("TucanoWeb", "${m.messageLevel()} ${m.message()} @${m.sourceId()}:${m.lineNumber()}")
                        return true
                    }
                    // window.open: the server's previews in a sheet of their own (same sign-in); the web, outside.
                    override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message): Boolean {
                        val transport = resultMsg.obj as? WebView.WebViewTransport ?: return false
                        val catcher = WebView(view.context)
                        var taken = false
                        fun take(url: String) {
                            if (taken) return
                            taken = true
                            when (Navigation.decide(url, server.origin)) {
                                Navigation.Stay -> openWindow(url)
                                Navigation.Outside -> youOpenOutside(ctx, url)
                                Navigation.Refuse -> {}
                            }
                            catcher.post { catcher.stopLoading(); catcher.destroy() }
                        }
                        catcher.webViewClient = object : WebViewClient() {
                            override fun shouldOverrideUrlLoading(v: WebView, request: WebResourceRequest): Boolean { take(request.url.toString()); return true }
                            override fun onPageStarted(v: WebView, url: String?, favicon: Bitmap?) { if (url != null && url != "about:blank") take(url) }
                        }
                        transport.webView = catcher
                        resultMsg.sendToTarget()
                        return true
                    }

                    // The microphone, for dictation: audio only, and only for this server's own page.
                    override fun onPermissionRequest(request: PermissionRequest) {
                        val o = server.origin
                        val mine = request.origin.host == o.host && request.origin.scheme == o.scheme
                        val audioOnly = request.resources.all { it == PermissionRequest.RESOURCE_AUDIO_CAPTURE }
                        if (!mine || !audioOnly) { request.deny(); return }
                        if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                            request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
                        } else {
                            pendingMic?.deny()
                            pendingMic = request
                        }
                    }
                }

                // Downloads: a file an agent made, fetched signed in, then offered to share or save.
                setDownloadListener { url, _, disposition, mime, _ ->
                    scope.launch {
                        val file = download(ctx, server, token, url, disposition, mime)
                        if (file != null) downloaded(file)
                    }
                }

                signInAndLoad(this, server, token, start)
            }
        },
        onRelease = { w ->
            w.stopLoading()
            w.destroy()
            if (web === w) web = null
        },
    )
}

/** Signed in the way the server's own link would: its cookie, so the token is in no address. */
private fun signInAndLoad(web: WebView, server: Server, token: String, start: String?) {
    val origin = server.origin
    val base = origin.toString().trimEnd('/') + "/"
    val cookies = CookieManager.getInstance()
    cookies.setAcceptCookie(true)
    cookies.setAcceptThirdPartyCookies(web, false)
    var cookie = "tucano=$token; Path=/; Max-Age=${365 * 86400}; HttpOnly"
    if (origin.scheme == "https") cookie += "; Secure"
    cookies.setCookie(base, cookie) {
        cookies.flush()
        web.loadUrl(start ?: base)
    }
}

/** Forgetting a server: its page's sign-in. (ServerWebView.forget) */
fun forgetServerPage(server: Server) {
    val base = server.origin.toString().trimEnd('/') + "/"
    val cookies = CookieManager.getInstance()
    cookies.setCookie(base, "tucano=; Path=/; Max-Age=0") { cookies.flush() }
}

/** The certificate a WebView was shown, as Java's (what Pin fingerprints). */
private fun certificate(ssl: SslCertificate?): Certificate? {
    ssl ?: return null
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) return ssl.x509Certificate
    val bytes = SslCertificate.saveState(ssl)?.getByteArray("x509-certificate") ?: return null
    return runCatching { CertificateFactory.getInstance("X.509").generateCertificate(ByteArrayInputStream(bytes)) }.getOrNull()
}

/** A file of the page's, fetched with the page's sign-in into the shared cache. Null when it couldn't be. */
private suspend fun download(context: Context, server: Server, token: String, url: String, disposition: String?, mime: String?): File? = withContext(Dispatchers.IO) {
    runCatching {
        val name = URLUtil.guessFileName(url, disposition, mime).ifEmpty { "file" }
        val dir = File(context.cacheDir, "shared/${UUID.randomUUID()}").apply { mkdirs() }
        val file = File(dir, name)
        if (url.startsWith("data:")) {
            val comma = url.indexOf(',')
            val meta = url.substring(5, maxOf(comma, 5))
            val payload = url.substring(comma + 1)
            file.writeBytes(if (meta.endsWith(";base64")) Base64.decode(payload, Base64.DEFAULT) else Uri.decode(payload).toByteArray())
            return@runCatching file
        }
        val target = URI(url)
        // Only the server's own files get its sign-in.
        val mine = Navigation.decide(url, server.origin) == Navigation.Stay
        val client = Pin.pinned(OkHttpClient.Builder(), if (mine) server.pin else null).build()
        val request = Request.Builder().url(target.toString()).apply {
            if (mine) header("Cookie", "tucano=$token")
            CookieManager.getInstance().getCookie(url)?.takeIf { !mine && it.isNotEmpty() }?.let { header("Cookie", it) }
        }.build()
        client.newCall(request).execute().use { r ->
            if (!r.isSuccessful) return@runCatching null
            file.outputStream().use { out -> r.body.byteStream().copyTo(out) }
        }
        file
    }.getOrNull()
}

/** Offering files to share or save (the iPhone's share sheet): the system's chooser. (ShareSheet) */
fun shareFiles(context: Context, files: List<File>) {
    if (files.isEmpty()) return
    val authority = context.packageName + ".files"
    val uris = files.mapNotNull { f -> runCatching { FileProvider.getUriForFile(context, authority, f) }.getOrNull() }
    if (uris.isEmpty()) return
    val mime = files.singleOrNull()?.let { android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(it.extension.lowercase()) } ?: "*/*"
    val send = if (uris.size == 1) {
        Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, uris[0])
    } else {
        Intent(Intent.ACTION_SEND_MULTIPLE).putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList(uris))
    }
    send.type = mime
    send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    runCatching { context.startActivity(Intent.createChooser(send, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
}

/** The share sheet, as a view: it opens the chooser once, then says it's done. (ShareSheet.swift) */
@Composable
fun ShareSheet(items: List<File>, onDismiss: () -> Unit) {
    val context = LocalContext.current
    LaunchedEffect(items) {
        shareFiles(context, items)
        onDismiss()
    }
}

/** Text to share or save as a file in the shared cache (an exported team). */
internal fun youSharedFile(context: Context, name: String, text: String): File {
    val dir = File(context.cacheDir, "shared/${UUID.randomUUID()}").apply { mkdirs() }
    return File(dir, name).apply { writeText(text) }
}
