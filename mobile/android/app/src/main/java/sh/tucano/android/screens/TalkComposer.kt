package sh.tucano.android.screens

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.automirrored.rounded.InsertDriveFile
import androidx.compose.material.icons.automirrored.rounded.LibraryBooks
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material.icons.rounded.Cancel
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.MicOff
import androidx.compose.material.icons.rounded.PhotoLibrary
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import sh.tucano.android.app.LocalStore
import sh.tucano.android.app.Picked
import sh.tucano.android.app.Refusal
import sh.tucano.android.app.js
import sh.tucano.android.ui.AgentFace
import sh.tucano.android.ui.Icons
import androidx.compose.material.icons.Icons as MaterialIcons
import sh.tucano.android.ui.PersonFace
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.body
import sh.tucano.android.ui.t
import sh.tucano.core.Attach
import java.io.ByteArrayOutputStream
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** The field: what you type (or say), photos and files, and who you're calling with @. (Composer in Chat.swift) */
@Composable
internal fun Composer(conversationId: String, thread: String?) {
    val store = LocalStore.current
    val context = LocalContext.current.applicationContext
    val haptic = LocalHapticFeedback.current
    val focus = remember { FocusRequester() }
    val draft = remember(store, conversationId, thread) { store.draft(conversationId, thread) }
    val text = draft.field.text
    fun setText(s: String) { draft.field = TextFieldValue(s, TextRange(s.length)) }
    val dictation = rememberDictation()
    var attach by remember { mutableStateOf(false) }
    var kept by remember { mutableStateOf(setOf<String>()) }
    val canSend = draft.hasContent
    // Photos from Android's photo picker (no permission needed), at most four, as the iPhone's.
    val pickPhotos = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(Attach.maxPhotos)) { uris ->
        if (uris.isEmpty()) return@rememberLauncherForActivityResult
        if (uris.size > Attach.maxPhotos - draft.images.size) {
            store.problem = t("Você pode anexar até 4 fotos por mensagem.")
            return@rememberLauncherForActivityResult
        }
        draft.loadingPhotos += uris.size
        store.launch {
            var failed = 0
            for (u in uris) {
                val jpeg = withContext(Dispatchers.IO) { photoJpeg(context, u) }
                draft.loadingPhotos -= 1
                if (jpeg == null) failed++ else draft.images = draft.images + Picked("foto.jpg", "image/jpeg", jpeg)
            }
            if (failed > 0) store.problem = if (failed == 1) t("Não consegui abrir uma das fotos.") else t("Não consegui abrir %lld fotos.", failed)
        }
    }
    // A file that isn't a photo goes with the message, as on the desktop: it shows as an attachment
    // and the agents read what it says. Only one too big for that (the core's Attach) goes up to the
    // server (~/Enviados) and the message says where: an agent with a computer opens it there.
    val pickFiles = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        if (uris.isEmpty()) return@rememberLauncherForActivityResult
        draft.sending = "…"
        store.launch {
            try {
                for (u in uris) {
                    val name = withContext(Dispatchers.IO) { displayName(context, u) }
                    draft.sending = name
                    val held = draft.docs.map { it.data.size }
                    val data = try {
                        withContext(Dispatchers.IO) {
                            context.contentResolver.openInputStream(u)?.use { Attach.readForMessage(it, held) }
                                ?: throw java.io.IOException()
                        }
                    } catch (e: Exception) {
                        if (e is kotlinx.coroutines.CancellationException) throw e
                        store.problem = t("Não consegui ler %@.", name)
                        continue
                    }
                    if (data.isNotEmpty()) {
                        draft.docs = draft.docs + Picked(name, "", data)
                        continue
                    }
                    try {
                        val path = store.upload(u, name)
                        val before = draft.field.text.trim()
                        setText((if (before.isEmpty()) "" else before + "\n") + t("Arquivo enviado: `%@`", path))
                    } catch (e: Refusal) {
                        store.problem = e.why
                    }
                }
            } finally {
                draft.sending = null
            }
            runCatching { focus.requestFocus() }
        }
    }

    fun send() {
        if (!draft.beginSend()) return
        dictation.stop()
        val body = draft.field.text.trim()
        haptic.performHapticFeedback(HapticFeedbackType.ContextClick)
        store.launch {
            var accepted = false
            try {
                val upload = withContext(Dispatchers.Default) {
                    draft.images.map { mapOf("name" to js(it.name), "mime" to js(it.mime), "data" to js(Base64.encodeToString(it.data, Base64.NO_WRAP))) }
                }
                val files = withContext(Dispatchers.Default) {
                    draft.docs.map { mapOf("name" to js(it.name), "data" to js(Base64.encodeToString(it.data, Base64.NO_WRAP))) }
                }
                accepted = store.send(body, conversationId, thread, upload, files)
            } finally {
                draft.finishSend(accepted)
            }
        }
    }

    // The conversation's last word, when it's an agent's finished reply nobody kept yet.
    val keepable = if (thread == null && text.isEmpty() && draft.images.isEmpty() && draft.docs.isEmpty()) {
        store.last(conversationId)?.takeIf { m -> m.author.agentId != null && m.run?.status == "done" && m.text.isNotEmpty() && m.id !in kept }
    } else null

    // What's typed after the last @, while it's being typed.
    val mentionQuery: String? = run {
        val at = text.lastIndexOf('@')
        if (at < 0) return@run null
        val after = text.substring(at + 1)
        if (after.contains(' ') || (at > 0 && !text[at - 1].isWhitespace())) null else after.lowercase()
    }
    fun mention(handle: String) {
        val at = text.lastIndexOf('@')
        if (at >= 0) setText(text.substring(0, at) + "@$handle ")
    }

    val placeholder = run {
        val c = store.conversation(conversationId) ?: return@run t("Mensagem")
        when {
            thread != null -> t("Responder na thread")
            c.isChannel -> t("Mensagem em #%@", c.name)
            else -> t("Mensagem para %@", store.title(c))
        }
    }

    Column(Modifier.fillMaxWidth().background(Theme.bg).padding(top = 10.dp).animateContentSize(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if (mentionQuery != null && !draft.posting) {
            val q = mentionQuery
            val options = store.team.filter { q.isEmpty() || it.name.lowercase().startsWith(q) || it.handle.lowercase().startsWith(q) }.take(6)
            // Someone of the team too, with a server shared by several people: @ana asks Ana.
            val people = store.people.filter { it.id != store.you && it.handle.isNotEmpty() && (q.isEmpty() || it.handle.startsWith(q) || it.name.lowercase().startsWith(q)) }.take(4)
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (a in options) MentionChip(a.name, { AgentFace(a, 24.dp) }) { mention(a.handle) }
                for (p in people) MentionChip(p.name, { PersonFace(p, 24.dp) }) { mention(p.handle) }
            }
        } else if (keepable != null) {
            // What to do with the reply that just came: hand it to the wiki.
            Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp)) {
                Row(
                    Modifier.heightIn(min = 36.dp).clip(CircleShape).background(Theme.panel)
                        .clickable(role = Role.Button) { kept = kept + keepable.id; keepInWiki(keepable, store, haptic) }.padding(horizontal = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Icon(MaterialIcons.AutoMirrored.Rounded.LibraryBooks, null, tint = Theme.text, modifier = Modifier.size(16.dp))
                    Text(t("Guardar na wiki"), style = body(13, FontWeight.SemiBold), color = Theme.text)
                }
            }
        }
        draft.sending?.let { name ->
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                CircularProgressIndicator(strokeWidth = 2.dp, color = Theme.text2, modifier = Modifier.size(14.dp))
                Text(t("Enviando %@…", name), style = body(12), color = Theme.text2)
            }
        }
        DictationProblem(dictation, Modifier.padding(horizontal = 16.dp))
        if (draft.images.isNotEmpty() || draft.loadingPhotos > 0) {
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                repeat(draft.loadingPhotos) {
                    Box(Modifier.size(56.dp).background(Theme.panel, RoundedCornerShape(14.dp)), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator(strokeWidth = 2.dp, color = Theme.text3, modifier = Modifier.size(18.dp))
                    }
                }
                draft.images.forEachIndexed { i, img ->
                    Box(Modifier.size(62.dp)) {
                        img.thumbnail?.let { Image(it, null, contentScale = ContentScale.Crop, modifier = Modifier.align(Alignment.BottomStart).size(56.dp).clip(RoundedCornerShape(14.dp))) }
                        val remove = t("Tirar a foto")
                        Box(
                            Modifier.align(Alignment.TopEnd).size(22.dp).clip(CircleShape).background(Color.Black.copy(alpha = 0.6f))
                                .clickable(enabled = !draft.posting) { draft.images = draft.images.filterIndexed { j, _ -> j != i } }.semantics { contentDescription = remove },
                            contentAlignment = Alignment.Center,
                        ) { Icon(Icons.Close, null, tint = Color.White, modifier = Modifier.size(14.dp)) }
                    }
                }
            }
        }
        if (draft.docs.isNotEmpty()) {
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                draft.docs.forEachIndexed { i, doc ->
                    Row(
                        Modifier.height(36.dp).background(Theme.panel, CircleShape).padding(start = 11.dp, end = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Icon(MaterialIcons.AutoMirrored.Rounded.InsertDriveFile, null, tint = Theme.text3, modifier = Modifier.size(16.dp))
                        Text(doc.name, style = body(13, FontWeight.SemiBold), color = Theme.text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = 180.dp))
                        val remove = t("Tirar o arquivo")
                        Icon(
                            MaterialIcons.Rounded.Cancel, remove, tint = Theme.text3,
                            modifier = Modifier.size(20.dp).clip(CircleShape).clickable(role = Role.Button, enabled = !draft.posting) { draft.docs = draft.docs.filterIndexed { j, _ -> j != i } },
                        )
                    }
                }
            }
        }
        Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp).padding(bottom = 8.dp), verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Box(Modifier.padding(bottom = 2.dp)) {
                val label = t("Anexar")
                Box(
                    Modifier.size(44.dp).clip(CircleShape).background(Theme.panel).clickable(enabled = !draft.busy) { attach = true }.semantics { contentDescription = label },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(if (draft.sending == null) Icons.Add else Icons.ArrowUpward, null, tint = Theme.text, modifier = Modifier.size(22.dp).alpha(pulse(draft.sending != null)))
                }
                DropdownMenu(expanded = attach, onDismissRequest = { attach = false }, containerColor = Theme.panel, shape = RoundedCornerShape(16.dp)) {
                    MenuItem(t("Fotos"), Icons.PhotoLibrary) {
                        attach = false
                        pickPhotos.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                    }
                    MenuItem(t("Arquivo"), MaterialIcons.AutoMirrored.Rounded.InsertDriveFile) {
                        attach = false
                        pickFiles.launch(arrayOf("*/*"))
                    }
                }
            }
            Row(
                Modifier.weight(1f).heightIn(min = 48.dp).background(Theme.panel, RoundedCornerShape(24.dp))
                    .border(2.dp, if (dictation.listening) Theme.action else Color.Transparent, RoundedCornerShape(24.dp)),
                verticalAlignment = Alignment.Bottom,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                BasicTextField(
                    value = draft.field,
                    readOnly = draft.posting,
                    onValueChange = { draft.field = it },
                    textStyle = body(16).copy(color = Theme.text),
                    cursorBrush = SolidColor(Theme.action),
                    maxLines = 6,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                    modifier = Modifier.weight(1f).align(Alignment.CenterVertically).focusRequester(focus).testTag("composer").padding(start = 16.dp, top = 13.dp, bottom = 13.dp),
                    decorationBox = { inner ->
                        Box {
                            if (text.isEmpty()) Text(if (dictation.listening) t("Ouvindo…") else placeholder, style = body(16), color = Theme.text3, maxLines = 1)
                            inner()
                        }
                    },
                )
                if (dictation.listening || (text.isBlank() && draft.images.isEmpty() && draft.docs.isEmpty())) {
                    val label = if (dictation.listening) t("Parar de ditar") else t("Ditar")
                    Box(
                        Modifier.padding(5.dp).size(38.dp).clip(CircleShape).background(if (dictation.listening) Theme.danger else Theme.action)
                            .clickable { dictation.toggle { said -> setText(said) } }.semantics { contentDescription = label },
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(if (dictation.listening) Icons.Stop else Icons.Mic, null, tint = Color.White, modifier = Modifier.size(20.dp).alpha(pulse(dictation.listening)))
                    }
                }
                AnimatedVisibility(canSend, enter = scaleIn() + fadeIn(), exit = scaleOut() + fadeOut()) {
                    val label = t("Enviar")
                    val busy = draft.busy
                    Box(
                        Modifier.padding(5.dp).size(38.dp).clip(CircleShape).background(Theme.action)
                            .clickable(enabled = !busy) { send() }.semantics { contentDescription = label },
                        contentAlignment = Alignment.Center,
                    ) {
                        if (busy) CircularProgressIndicator(strokeWidth = 2.dp, color = Color.White, modifier = Modifier.size(18.dp))
                        else Icon(Icons.ArrowUpward, null, tint = Color.White, modifier = Modifier.size(20.dp))
                    }
                }
            }
        }
    }
}

/** A teammate to call with @: their face and name. */
@Composable
private fun MentionChip(name: String, face: @Composable () -> Unit, onClick: () -> Unit) {
    Row(
        Modifier.heightIn(min = 36.dp).clip(CircleShape).background(Theme.panel).clickable(role = Role.Button, onClick = onClick).padding(start = 6.dp, end = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        face()
        Text(name, style = body(14, FontWeight.SemiBold), color = Theme.text)
    }
}

/** Why the dictation didn't start, and the way to Settings when only they can fix it. */
@Composable
internal fun DictationProblem(dictation: Dictation, modifier: Modifier = Modifier) {
    val p = dictation.problem ?: return
    Row(modifier.fillMaxWidth(), verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Icon(Icons.MicOff, null, tint = Theme.danger, modifier = Modifier.size(18.dp))
        Text(p, style = body(12), color = Theme.text2, modifier = Modifier.weight(1f))
        if (dictation.needsSettings) {
            Text(
                t("Abrir as Configurações"), style = body(12, FontWeight.SemiBold), color = Theme.actionText,
                modifier = Modifier.clickable(role = Role.Button) { dictation.openSettings() },
            )
        }
        val close = t("Fechar")
        Box(Modifier.size(20.dp).clickable { dictation.problem = null }.semantics { contentDescription = close }, contentAlignment = Alignment.Center) {
            Icon(Icons.Cancel, null, tint = Theme.text3, modifier = Modifier.size(14.dp))
        }
    }
}

/** A gentle pulse while something goes on (the iPhone's symbol pulse). */
@Composable
internal fun pulse(on: Boolean): Float {
    if (!on) return 1f
    val t = rememberInfiniteTransition(label = "pulse")
    val a by t.animateFloat(1f, 0.35f, infiniteRepeatable(tween(700), RepeatMode.Reverse), label = "alpha")
    return a
}

/** A file's name, as the picker shows it. */
private fun displayName(context: Context, uri: Uri): String =
    runCatching {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c -> if (c.moveToFirst()) c.getString(0) else null }
    }.getOrNull() ?: uri.lastPathSegment?.substringAfterLast('/') ?: "arquivo"

/**
 * A photo as the agents get it: at most 1600 px on its longest side (pixels, at scale 1), a JPEG
 * under the server's 5 MB. Turned the way it was taken (ImageDecoder reads the EXIF, Android 9+).
 */
internal fun photoJpeg(context: Context, uri: Uri): ByteArray? = runCatching {
    val bitmap = if (Build.VERSION.SDK_INT >= 28) {
        ImageDecoder.decodeBitmap(ImageDecoder.createSource(context.contentResolver, uri)) { decoder, info, _ ->
            decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
            val w = info.size.width
            val h = info.size.height
            val scale = min(1f, 1600f / max(w, h))
            if (scale < 1f) decoder.setTargetSize((w * scale).roundToInt().coerceAtLeast(1), (h * scale).roundToInt().coerceAtLeast(1))
        }
    } else {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
        var sample = 1
        while (max(bounds.outWidth, bounds.outHeight) / (sample * 2) >= 1600) sample *= 2
        val decoded = context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sample }) } ?: return null
        val scale = min(1f, 1600f / max(decoded.width, decoded.height))
        if (scale < 1f) Bitmap.createScaledBitmap(decoded, (decoded.width * scale).roundToInt(), (decoded.height * scale).roundToInt(), true) else decoded
    }
    for (quality in listOf(82, 65, 50, 35)) {
        val out = ByteArrayOutputStream()
        bitmap.compress(Bitmap.CompressFormat.JPEG, quality, out)
        if (out.size() < 4_500_000) return out.toByteArray()
    }
    null
}.getOrNull()
