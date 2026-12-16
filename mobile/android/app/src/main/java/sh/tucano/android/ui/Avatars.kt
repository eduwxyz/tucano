package sh.tucano.android.ui

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color as AndroidColor
import android.util.Base64
import android.view.View
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import org.json.JSONObject
import sh.tucano.core.Agent
import java.io.File
import java.security.MessageDigest

/**
 * The drawn characters (open-bot-avatar, MIT), the same the desktop and the iPhone draw. The
 * library is JavaScript, so it runs in a WebView: a still one is drawn once, off screen, into a
 * picture kept on disk; a live one (blinking, thinking, happy) is a small transparent page. (Avatars.swift)
 */
object AvatarArt {
    const val SIDE = 240 // px: sharp up to the biggest still one

    val images = mutableStateMapOf<String, android.graphics.Bitmap>()
    private val pending = HashSet<String>()
    private var web: WebView? = null
    private var loaded: CompletableDeferred<Unit>? = null
    private val scope = MainScope()

    fun script(context: Context): String = context.assets.open("avatar.js").bufferedReader().use { it.readText() }

    /** The picture, if drawn; otherwise it gets drawn and the views that asked redraw. */
    fun image(context: Context, definition: JsonElement, color: String): android.graphics.Bitmap? {
        val source = source(definition)
        val key = key(source, color)
        images[key]?.let { return it }
        if (pending.add(key)) scope.launch { draw(context.applicationContext, source, color, key) }
        return null
    }

    private suspend fun draw(context: Context, source: String, color: String, key: String) {
        val file = File(File(context.cacheDir, "avatars").apply { mkdirs() }, "$key.png")
        withContext(Dispatchers.IO) { if (file.exists()) BitmapFactory.decodeFile(file.path) else null }?.let { images[key] = it; return }
        val w = ready(context)
        val js = """
            (async () => {
              const svg = OBA.renderAvatarSvg(JSON.parse(${JSONObject.quote(source)}), { color: ${JSONObject.quote(safeColor(color))}, size: $SIDE });
              const img = new Image();
              img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
              await img.decode();
              const c = document.createElement('canvas');
              c.width = $SIDE; c.height = $SIDE;
              c.getContext('2d').drawImage(img, 0, 0, $SIDE, $SIDE);
              window.__done(${JSONObject.quote(key)}, c.toDataURL('image/png'));
            })();
        """.trimIndent()
        val done = CompletableDeferred<String?>()
        waiting[key] = done
        w.evaluateJavascript(js, null)
        val url = done.await() ?: run { pending.remove(key); return }
        val bytes = Base64.decode(url.substringAfter(','), Base64.DEFAULT)
        val bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: run { pending.remove(key); return }
        withContext(Dispatchers.IO) { runCatching { file.writeBytes(bytes) } }
        images[key] = bmp
    }

    private val waiting = HashMap<String, CompletableDeferred<String?>>()

    @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
    private suspend fun ready(context: Context): WebView {
        web?.let { w -> loaded?.await(); return w }
        val ready = CompletableDeferred<Unit>()
        loaded = ready
        val w = WebView(context)
        w.settings.javaScriptEnabled = true
        w.addJavascriptInterface(object {
            @android.webkit.JavascriptInterface
            fun done(key: String, url: String) { scope.launch { waiting.remove(key)?.complete(url) } }
        }, "__bridge")
        w.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView?, url: String?) { ready.complete(Unit) }
        }
        val page = "<!doctype html><meta charset=utf-8><script>${script(context)}</script><script>window.__done=(k,u)=>__bridge.done(k,u)</script>"
        w.loadDataWithBaseURL("https://avatar.local/", page, "text/html", "utf-8", null)
        web = w
        ready.await()
        return w
    }

    /** The definition as JSON text with sorted keys: the same character is the same text, the same picture on disk. */
    fun source(definition: JsonElement): String = sorted(definition).toString()

    private fun sorted(e: JsonElement): JsonElement = when (e) {
        is JsonObject -> JsonObject(e.toSortedMap().mapValues { sorted(it.value) })
        is JsonArray -> JsonArray(e.map { sorted(it) })
        else -> e
    }

    private fun key(source: String, color: String): String =
        MessageDigest.getInstance("SHA-256").digest((source + color).toByteArray()).take(12).joinToString("") { "%02x".format(it) }

    /** Only #rgb / #rrggbb goes into a page. */
    fun safeColor(c: String): String = if (Regex("^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$").matches(c)) c else "#5d6470"
}

/**
 * A character that's alive: it blinks, its eyes wander, it reads while thinking, it squints happy
 * when touched. `follow`: its eyes follow the finger.
 */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun LiveAvatar(definition: JsonElement, color: String, mood: String = "idle", follow: Boolean = false, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val page = remember(definition, color, follow) {
        val def = AvatarArt.source(definition).replace("</", "<\\/")
        """
        <!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1,user-scalable=no">
        <style>html,body{margin:0;height:100%;background:transparent;overflow:hidden;-webkit-user-select:none;-webkit-tap-highlight-color:transparent}#a{position:absolute;inset:0}</style>
        <div id=a></div><script>${AvatarArt.script(context)}</script>
        <script>
        let mood = '$mood', joy = 0, av = null;
        // Mounted once the page has a size: a view made during a screen's slide starts at 0 wide,
        // and the character, measured then, would never show.
        function mount() {
          if (av) return;
          if (innerWidth < 8 || innerHeight < 8) { requestAnimationFrame(mount); return; }
          av = OBA.mountAvatar(document.getElementById('a'), { definition: $def, color: '${AvatarArt.safeColor(color)}', mood, followPointer: $follow, label: '' });
        }
        addEventListener('resize', mount);
        mount();
        window.setMood = m => { mood = m; if (av && !joy) av.update({ mood: m }) };
        document.addEventListener('pointerdown', () => { if (!av) return; clearTimeout(joy); av.update({ mood: 'happy' }); joy = setTimeout(() => { joy = 0; av.update({ mood }) }, 1100) });
        </script>
        """.trimIndent()
    }
    AndroidView(
        modifier = modifier,
        factory = { ctx ->
            WebView(ctx).apply {
                // The page fills the view (its 100% is the view's height; wrap content would be 0).
                layoutParams = android.view.ViewGroup.LayoutParams(android.view.ViewGroup.LayoutParams.MATCH_PARENT, android.view.ViewGroup.LayoutParams.MATCH_PARENT)
                settings.javaScriptEnabled = true
                setBackgroundColor(AndroidColor.TRANSPARENT)
                isVerticalScrollBarEnabled = false
                isHorizontalScrollBarEnabled = false
                importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
                if (!follow) setOnTouchListener { _, _ -> false }
                isClickable = follow
                tag = mood
                loadDataWithBaseURL("https://avatar.local/", page, "text/html", "utf-8", null)
            }
        },
        update = { web ->
            if (web.tag != mood && mood in listOf("idle", "thinking", "happy")) {
                web.tag = mood
                web.evaluateJavascript("window.setMood && setMood('$mood')", null)
            }
        },
    )
}

/** An agent's drawn character with nothing around it: still, or alive when `live`. */
@Composable
fun DrawnAgent(agent: Agent, live: Boolean = false, mood: String = "idle", follow: Boolean = false, modifier: Modifier = Modifier) {
    val def = agent.avatar?.element ?: return
    if (live) {
        LiveAvatar(def, agent.hex, mood, follow, modifier)
    } else {
        val context = LocalContext.current
        val img = AvatarArt.image(context, def, agent.hex)
        if (img != null) Image(img.asImageBitmap(), null, contentScale = ContentScale.Fit, modifier = modifier) else Box(modifier)
    }
}
