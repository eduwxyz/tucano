package sh.tucano.android.screens

import android.content.Context
import android.content.Intent
import android.graphics.BitmapFactory
import android.util.LruCache
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.rememberTransformableState
import androidx.compose.foundation.gestures.transformable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.automirrored.rounded.Article
import androidx.compose.material.icons.automirrored.rounded.TextSnippet
import androidx.compose.material.icons.automirrored.rounded.InsertDriveFile
import androidx.compose.material.icons.automirrored.rounded.OpenInNew
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.Image
import androidx.compose.material.icons.rounded.Language
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.SmartDisplay
import androidx.compose.material.icons.rounded.TableChart
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import sh.tucano.android.app.LocalStore
import sh.tucano.android.app.Secrets
import sh.tucano.android.app.Store
import sh.tucano.android.app.js
import sh.tucano.android.app.obj
import sh.tucano.android.ui.IconTile
import sh.tucano.android.ui.Icons
import androidx.compose.material.icons.Icons as MaterialIcons
import sh.tucano.android.ui.LocalDark
import sh.tucano.android.ui.Sheet
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.body
import sh.tucano.android.ui.t
import sh.tucano.core.Artifact
import sh.tucano.core.Message
import java.io.File
import java.net.URI
import java.net.URLDecoder

// What an agent showed with a reply: pictures inline, the rest as cards that open the file; a
// page of the server's in the app; the files a reply cites. (Artifacts.swift)

/** What an agent showed with a reply: pictures inline, the rest as cards that open the file. */
@Composable
fun ArtifactStrip(artifacts: List<Artifact>) {
    val store = LocalStore.current
    var viewing by remember { mutableStateOf<Artifact?>(null) }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        for (a in artifacts) {
            if (a.kind == "image") {
                Box(Modifier.widthIn(max = 280.dp).heightIn(max = 280.dp).clip(RoundedCornerShape(16.dp)).clickable { viewing = a }) {
                    RemoteImage(a.path)
                }
            } else {
                ArtifactCard(a) { store.page = store.absolute(a.path) }
            }
        }
    }
    viewing?.let { a -> ImageViewer(path = a.path, title = a.title ?: a.name, onDismiss = { viewing = null }) }
}

@Composable
private fun ArtifactCard(a: Artifact, open: () -> Unit) {
    val context = LocalContext.current
    Row(
        Modifier.widthIn(max = 300.dp).fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Theme.panel).clickable(onClick = open).padding(12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        IconTile(ArtifactKinds.icon(a.kind), size = 40.dp)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(a.title?.takeIf { it.isNotEmpty() } ?: a.name, style = body(15, FontWeight.SemiBold), color = Theme.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
            val size = a.size?.let { android.text.format.Formatter.formatShortFileSize(context, it.toLong()) }
            Text(listOfNotNull(ArtifactKinds.word(a.kind), size).joinToString(" · "), style = body(12), color = Theme.text3)
        }
        Icon(MaterialIcons.AutoMirrored.Rounded.OpenInNew, null, tint = Theme.text3, modifier = Modifier.size(20.dp))
    }
}

/** An artifact's kind as an icon and a word. */
internal object ArtifactKinds {
    fun icon(kind: String?): ImageVector = when (kind) {
        "video" -> Icons.SmartDisplay
        "markdown" -> MaterialIcons.AutoMirrored.Rounded.Article
        "html" -> Icons.Language
        "pdf" -> Icons.Description
        "csv" -> Icons.TableChart
        "text" -> MaterialIcons.AutoMirrored.Rounded.TextSnippet
        else -> MaterialIcons.AutoMirrored.Rounded.InsertDriveFile
    }

    fun word(kind: String?): String? = when (kind) {
        "video" -> t("Vídeo")
        "markdown" -> t("Documento")
        "html" -> t("Página")
        "pdf" -> "PDF"
        "csv" -> t("Planilha")
        "text" -> t("Texto")
        else -> null
    }
}

/** A link of the server's (relative, like `artifact/…`), as a whole address. */
internal fun Store.absolute(link: String): String =
    runCatching { URI(server.origin.toString().trimEnd('/') + "/").resolve(link).toString() }.getOrDefault(link)

/** The pictures already drawn, while the app runs: scrolling back doesn't decode them again. */
private object Pictures {
    val cache = object : LruCache<String, ImageBitmap>(48 * 1024 * 1024) {
        override fun sizeOf(key: String, value: ImageBitmap) = value.width * value.height * 4
    }
}

/** A picture of the server's, fetched signed in (Store.fetch), and kept. */
@Composable
fun RemoteImage(path: String, modifier: Modifier = Modifier, contentScale: ContentScale = ContentScale.Fit) {
    val store = LocalStore.current
    val key = "${store.server.id}|$path"
    var image by remember(key) { mutableStateOf(Pictures.cache.get(key)) }
    var failed by remember(key) { mutableStateOf(false) }
    LaunchedEffect(key) {
        if (image != null) return@LaunchedEffect
        val bitmap = runCatching {
            val data = store.fetch(path)
            withContext(Dispatchers.Default) { BitmapFactory.decodeByteArray(data, 0, data.size)?.asImageBitmap() }
        }.getOrNull()
        if (bitmap != null) { Pictures.cache.put(key, bitmap); image = bitmap } else failed = true
    }
    val shown = image
    when {
        shown != null -> Image(shown, null, contentScale = contentScale, modifier = modifier)
        failed -> Box(modifier.size(120.dp, 90.dp).background(Theme.panel), contentAlignment = Alignment.Center) {
            Icon(Icons.Image, null, tint = Theme.text3, modifier = Modifier.size(32.dp))
        }
        else -> Box(modifier.size(160.dp, 120.dp).background(Theme.panel), contentAlignment = Alignment.Center) {
            CircularProgressIndicator(strokeWidth = 2.dp, color = Theme.text3, modifier = Modifier.size(20.dp))
        }
    }
}

/** A picture, full screen: pinch to zoom, share. Always dark, as the iPhone's. */
@Composable
fun ImageViewer(path: String, title: String, onDismiss: () -> Unit) {
    val store = LocalStore.current
    val context = LocalContext.current
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        CompositionLocalProvider(LocalDark provides true) {
            var scale by remember { mutableStateOf(1f) }
            var offset by remember { mutableStateOf(androidx.compose.ui.geometry.Offset.Zero) }
            val zoom = rememberTransformableState { _: androidx.compose.ui.geometry.Offset, change: Float, pan: androidx.compose.ui.geometry.Offset, _: Float ->
                scale = (scale * change).coerceIn(1f, 5f)
                offset = if (scale == 1f) androidx.compose.ui.geometry.Offset.Zero else offset + pan
            }
            Box(Modifier.fillMaxSize().background(Color.Black)) {
                Box(Modifier.fillMaxSize().transformable(zoom), contentAlignment = Alignment.Center) {
                    RemoteImage(
                        path,
                        modifier = Modifier.fillMaxWidth().graphicsLayer { scaleX = scale; scaleY = scale; translationX = offset.x; translationY = offset.y },
                    )
                }
                Row(
                    Modifier.fillMaxWidth().background(Theme.bg.copy(alpha = 0.85f)).windowInsetsPadding(WindowInsets.statusBars).heightIn(min = 52.dp).padding(horizontal = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    TextButton(onClick = onDismiss) { Text(t("Fechar"), style = body(16, FontWeight.SemiBold), color = Theme.actionText) }
                    Text(title, style = body(17, FontWeight.Bold), color = Theme.text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f), textAlign = androidx.compose.ui.text.style.TextAlign.Center)
                    val share = t("Compartilhar")
                    Box(
                        Modifier.size(48.dp).clip(CircleShape).clickable {
                            store.launch {
                                val data = runCatching { store.fetch(path) }.getOrNull() ?: return@launch
                                val name = path.substringAfterLast('/').let { runCatching { URLDecoder.decode(it, "UTF-8") }.getOrDefault(it) }.ifEmpty { "imagem.jpg" }
                                shareFile(context, withContext(Dispatchers.IO) { sharedCopy(context, name) { it.writeBytes(data) } })
                            }
                        }.semantics { contentDescription = share },
                        contentAlignment = Alignment.Center,
                    ) { Icon(Icons.Share, null, tint = Theme.actionText, modifier = Modifier.size(22.dp)) }
                }
            }
        }
    }
}

/** A file in the app's shared folder (cache/shared), for another app to take. */
private fun sharedCopy(context: Context, name: String, write: (File) -> Unit): File {
    val dir = File(context.cacheDir, "shared").apply { mkdirs() }
    val file = File(dir, name.replace('/', '_'))
    write(file)
    return file
}

/** Android's share sheet, with a file of ours. */
internal fun shareFile(context: Context, file: File) {
    runCatching {
        val uri = FileProvider.getUriForFile(context, context.packageName + ".files", file)
        val type = context.contentResolver.getType(uri) ?: "application/octet-stream"
        val send = Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        context.startActivity(Intent.createChooser(send, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
}

/** A page of the server's in the app, signed in: a file an agent made, a site it's running. */
@Composable
fun ServerPage(url: String, onDismiss: () -> Unit) {
    val store = LocalStore.current
    val context = LocalContext.current
    val token = remember(store.server.id) { Secrets.get(context, store.server.id) }
    var opened by remember(url) { mutableStateOf<String?>(null) } // a link the page opened in a new window: here, in its place
    val u = remember(url) { runCatching { URI(url) }.getOrNull() }
    val title = when {
        u == null -> ""
        u.host?.startsWith((if (u.port < 0) 0 else u.port).toString()) == true -> t("Prévia")
        else -> u.path.orEmpty().trimEnd('/').substringAfterLast('/').let { runCatching { URLDecoder.decode(it, "UTF-8") }.getOrDefault(it) }
    }
    Sheet(onDismiss = onDismiss, title = title, cancel = t("Fechar")) {
        if (token != null) {
            androidx.compose.runtime.key(opened ?: url) {
                ServerWebView(
                    server = store.server,
                    token = token,
                    start = opened ?: url,
                    onOpenWindow = { opened = it },
                    onDownloaded = { file ->
                        // What it downloaded, to keep or send on: Android's share sheet.
                        store.launch { shareFile(context, withContext(Dispatchers.IO) { sharedCopy(context, file.name) { out -> file.copyTo(out, overwrite = true) } }) }
                    },
                    modifier = Modifier.fillMaxSize(),
                )
            }
        }
    }
}

/**
 * Files a message cites by path (`/home/…/relatorio.pdf`): the server says what each can do (show,
 * download), and a tap opens it.
 */
@Composable
fun CitedFiles(message: Message) {
    val store = LocalStore.current
    var files by remember(message.id) { mutableStateOf(listOf<Cited>()) }
    LaunchedEffect(message.id, message.text.length, message.run?.isWorking) {
        if (message.run?.isWorking == true) return@LaunchedEffect
        val paths = citedPaths(message.text)
        if (paths.isEmpty()) return@LaunchedEffect
        val found = mutableListOf<Cited>()
        for (p in paths.take(6)) {
            val o = runCatching { store.request("localPath", mapOf("messageId" to js(message.id), "path" to js(p)))?.obj }.getOrNull() ?: continue
            val link = o["url"]?.plain ?: o["download"]?.plain ?: continue
            found += Cited(p, store.absolute(link), o["kind"]?.plain ?: "file")
        }
        files = found
    }
    if (files.isEmpty()) return
    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        for (f in files) {
            Row(
                Modifier.heightIn(min = 30.dp).clip(CircleShape).background(Theme.panel).clickable { store.page = f.url }.padding(horizontal = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Icon(ArtifactKinds.icon(if (f.kind == "image") "image" else if (f.kind == "folder") "file" else f.kind), null, tint = Theme.text2, modifier = Modifier.size(14.dp))
                Text(f.path.substringAfterLast('/'), style = body(12, FontWeight.SemiBold), color = Theme.text2, maxLines = 1)
            }
        }
    }
}

internal data class Cited(val path: String, val url: String, val kind: String)

private val citedPath = Regex("`(/[^`\\n]+\\.[A-Za-z0-9]{1,6})`")

/** Absolute paths in code spans: how agents cite a file. */
internal fun citedPaths(text: String): List<String> = citedPath.findAll(text).map { it.groupValues[1] }.distinct().toList()
