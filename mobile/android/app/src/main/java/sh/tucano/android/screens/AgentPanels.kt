package sh.tucano.android.screens

import android.graphics.BitmapFactory
import android.util.Base64
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.automirrored.rounded.KeyboardReturn
import androidx.compose.material.icons.automirrored.rounded.KeyboardTab
import androidx.compose.material.icons.rounded.ArrowDownward
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.DesktopWindows
import androidx.compose.material.icons.rounded.Explore
import androidx.compose.material.icons.rounded.MoreHoriz
import androidx.compose.material.icons.rounded.PowerSettingsNew
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.TouchApp
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import sh.tucano.android.app.LocalNav
import sh.tucano.android.app.LocalStore
import sh.tucano.android.app.Refusal
import sh.tucano.android.app.js
import sh.tucano.android.app.jsObj
import sh.tucano.android.ui.BarAction
import sh.tucano.android.ui.Confirm
import sh.tucano.android.ui.Empty
import sh.tucano.android.ui.Icons
import sh.tucano.android.ui.Pill
import sh.tucano.android.ui.Screen
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.body
import sh.tucano.android.ui.card
import sh.tucano.android.ui.t
import sh.tucano.core.Agent
import sh.tucano.core.JSON
import sh.tucano.core.Message

/** An agent's computer: on or off, starting again, erasing it; the sites and apps it runs, to open or stop. (ComputerCard) */
@Composable
fun ComputerCard(agent: Agent) {
    val store = LocalStore.current
    var erasing by remember { mutableStateOf(false) }
    val info = store.computers[agent.id]
    fun action(id: String) = store.launch {
        store.perform("computerAction", mapOf("agentId" to js(agent.id), "action" to js(id)), failed = t("Não consegui."))
    }
    Column(Modifier.fillMaxWidth().card(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.DesktopWindows, null, tint = Theme.accent, modifier = Modifier.size(20.dp))
            Text(t("Computador"), style = body(17, FontWeight.SemiBold), color = Theme.text, modifier = Modifier.padding(start = 8.dp).weight(1f))
            Pill(computerWord(info?.state), when (info?.state) { "running" -> Theme.good; "error" -> Theme.danger; else -> Theme.text3 })
        }
        info?.detail?.takeIf { it.isNotEmpty() }?.let { Text(it, style = body(12), color = Theme.text3) }
        val services = info?.services ?: emptyList()
        if (services.isNotEmpty()) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                for (s in services) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Box(Modifier.size(8.dp).background(if (s.running == false) Theme.text3 else Theme.good, CircleShape))
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                            Text(s.name, style = body(15, FontWeight.Medium), color = Theme.text)
                            Text(t("porta %lld", s.port), style = body(12), color = Theme.text3)
                        }
                        if (s.running != false) {
                            SmallButton(t("Abrir"), prominent = true) { store.page = store.reachable(s.url ?: "http://127.0.0.1:${s.port}/") }
                            SmallButton(t("Parar")) {
                                store.launch { store.perform("stopService", mapOf("agentId" to js(agent.id), "name" to js(s.name)), failed = t("Não consegui parar.")) }
                            }
                        }
                    }
                }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (info?.state != "running") SmallButton(t("Ligar"), Icons.PowerSettingsNew) { action("start") }
            SmallButton(t("Reiniciar"), Icons.Refresh) { action("restart") }
            if (agent.computerKind != "mac") SmallButton(t("Apagar"), Icons.Delete, destructive = true) { erasing = true }
        }
    }
    if (erasing) {
        Confirm(
            title = t("Apagar o computador de %@?", agent.name),
            message = t("Tudo o que está nele some; ele começa do zero na próxima vez."),
            action = t("Apagar"), destructive = true,
            onDismiss = { erasing = false },
            onConfirm = { action("erase") },
        )
    }
}

private fun computerWord(s: String?): String = when (s) {
    "running" -> t("ligado")
    "starting" -> t("ligando")
    "stopped", "off" -> t("desligado")
    "error" -> t("com erro")
    "no_docker" -> t("sem Docker")
    null -> t("desligado")
    else -> s
}

/** An agent's browser: what it's looking at now, live; taking it over. (BrowserCard) */
@Composable
fun BrowserCard(agent: Agent) {
    val store = LocalStore.current
    val nav = LocalNav.current
    val b = store.browsers[agent.id] ?: return
    val drive = { nav.open(sh.tucano.android.app.Route.Browser(agent.id)) }
    Column(Modifier.fillMaxWidth().card(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Explore, null, tint = Theme.accent, modifier = Modifier.size(20.dp))
            Text(t("Navegador"), style = body(17, FontWeight.SemiBold), color = Theme.text, modifier = Modifier.padding(start = 8.dp).weight(1f))
            if (b.shown == true) Pill(t("com você"), Theme.accent)
        }
        val img = rememberFrame(b.frame)
        if (img != null) {
            val shape = RoundedCornerShape(12.dp)
            Image(
                img, null, contentScale = ContentScale.FillWidth,
                modifier = Modifier.fillMaxWidth().clip(shape).border(1.dp, Theme.border, shape).clickable { drive() },
            )
        }
        Text(
            b.doing?.let { listOfNotNull(it.label, it.detail).joinToString(" ") } ?: b.title ?: b.url ?: "",
            style = body(12), color = Theme.text2, maxLines = 2, overflow = TextOverflow.Ellipsis,
        )
        SmallButton(t("Assumir o navegador"), Icons.TouchApp) { drive() }
    }
}

/** A data: URL's picture, decoded once per frame. */
@Composable
private fun rememberFrame(dataUrl: String?): ImageBitmap? = remember(dataUrl) {
    val s = dataUrl ?: return@remember null
    val comma = s.indexOf(',')
    if (comma < 0) return@remember null
    runCatching {
        val bytes = Base64.decode(s.substring(comma + 1), Base64.DEFAULT)
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
    }.getOrNull()
}

/** Driving the agent's browser from its picture: tap where to click, type, scroll; give it back. (BrowserScreen) */
@Composable
fun BrowserScreen(agentId: String) {
    val store = LocalStore.current
    val nav = LocalNav.current
    val haptics = rememberHaptics()
    val agent = store.agent(agentId)
    val b = store.browsers[agentId]
    var text by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) } // shown here, by the page
    var clearing by remember { mutableStateOf(false) }
    var menu by remember { mutableStateOf(false) }

    fun input(i: Map<String, JSON>) = store.launch {
        try { store.request("browserInput", mapOf("agentId" to js(agentId), "input" to jsObj(i))); error = null } catch (e: Refusal) { error = t("O navegador não recebeu. %@", e.why) }
    }
    fun act(action: String, failed: String) = store.launch {
        try { store.request("browserAction", mapOf("agentId" to js(agentId), "action" to js(action))); error = null } catch (e: Refusal) { error = "$failed ${e.why}" }
    }
    fun send() {
        if (text.isEmpty()) { input(mapOf("kind" to js("key"), "key" to js("Enter"))); return }
        input(mapOf("kind" to js("text"), "text" to js(text)))
        text = ""
    }

    // Taken over while on screen; given back when it goes.
    LaunchedEffect(agentId) { act("show", t("Não consegui assumir o navegador.")) }
    DisposableEffect(agentId) {
        onDispose {
            store.launch { store.perform("browserAction", mapOf("agentId" to js(agentId), "action" to js("hide")), failed = t("Não consegui devolver o navegador.")) }
        }
    }

    Screen(t("Navegador de %@", agent?.name ?: ""), onBack = { nav.back() }, actions = { BarAction(t("Devolver")) { nav.back() } }) {
        Column(Modifier.fillMaxSize().imePadding().padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            val img = rememberFrame(b?.frame)
            if (img != null) {
                var box by remember { mutableStateOf(androidx.compose.ui.unit.IntSize.Zero) }
                Image(
                    img, null, contentScale = ContentScale.Fit,
                    modifier = Modifier.weight(1f).fillMaxWidth()
                        .onSizeChanged { box = it }
                        .pointerInput(img) {
                            detectTapGestures { tap ->
                                // Where the picture lands when fit in the box, and where in it the tap was.
                                val k = minOf(box.width / maxOf(img.width, 1).toFloat(), box.height / maxOf(img.height, 1).toFloat())
                                val w = img.width * k
                                val h = img.height * k
                                val x = (tap.x - (box.width - w) / 2) / w
                                val y = (tap.y - (box.height - h) / 2) / h
                                if (x !in 0f..1f || y !in 0f..1f) return@detectTapGestures
                                haptics.impact()
                                input(mapOf("kind" to js("click"), "x" to js(x.toDouble()), "y" to js(y.toDouble())))
                            }
                        },
                )
            } else {
                Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) { Empty(t("Sem imagem da página ainda"), Icons.Explore) }
            }
            Text(b?.title ?: b?.url ?: "", style = body(12), color = Theme.text3, maxLines = 1, overflow = TextOverflow.Ellipsis)
            error?.let { e ->
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                    Icon(Icons.Warning, null, tint = Theme.danger, modifier = Modifier.size(14.dp))
                    Text(e, style = body(12), color = Theme.danger)
                }
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Box(Modifier.weight(1f).heightIn(min = 40.dp).background(Theme.panel, RoundedCornerShape(10.dp)).border(1.dp, Theme.border, RoundedCornerShape(10.dp)).padding(horizontal = 10.dp)) {
                    FormField(
                        text, { text = it }, t("Digitar na página"),
                        capitalization = KeyboardCapitalization.None, autoCorrect = false, imeAction = ImeAction.Send, onSubmit = { send() },
                    )
                }
                val sendLabel = t("Enviar")
                Box(
                    Modifier.size(40.dp).clip(CircleShape).background(Theme.action).clickable { send() }.semantics { contentDescription = sendLabel },
                    contentAlignment = Alignment.Center,
                ) { Icon(androidx.compose.material.icons.Icons.AutoMirrored.Rounded.KeyboardReturn, null, tint = androidx.compose.ui.graphics.Color.White, modifier = Modifier.size(20.dp)) }
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                SmallButton(t("Subir"), Icons.ArrowUpward) { input(mapOf("kind" to js("scroll"), "dy" to js(-500))) }
                SmallButton(t("Descer"), Icons.ArrowDownward) { input(mapOf("kind" to js("scroll"), "dy" to js(500))) }
                SmallButton(t("Tab"), androidx.compose.material.icons.Icons.AutoMirrored.Rounded.KeyboardTab) { input(mapOf("kind" to js("key"), "key" to js("Tab"))) }
                Spacer(Modifier.weight(1f))
                Box {
                    val more = t("Mais")
                    Box(Modifier.size(36.dp).clip(CircleShape).background(Theme.chip).clickable { menu = true }.semantics { contentDescription = more }, contentAlignment = Alignment.Center) {
                        Icon(Icons.MoreHoriz, null, tint = Theme.actionText, modifier = Modifier.size(20.dp))
                    }
                    DropdownMenu(expanded = menu, onDismissRequest = { menu = false }, containerColor = Theme.panel) {
                        MenuChoice(t("Apagar logins e histórico"), Icons.Delete, destructive = true) { menu = false; clearing = true }
                    }
                }
            }
        }
    }
    if (clearing) {
        Confirm(
            title = t("Apagar os logins e o histórico do navegador de %@?", agent?.name ?: ""),
            message = t("Ele sai de todos os sites em que entrou e vai precisar entrar de novo."),
            action = t("Apagar"), destructive = true,
            onDismiss = { clearing = false },
            onConfirm = { act("clear", t("Não consegui apagar.")) },
        )
    }
}

/**
 * A conversation's (or a thread's) summary: what the agents remember of the older part. Edit it, or
 * have it redone now. (SummarySheet)
 */
@Composable
fun SummarySheet(conversationId: String, threadRoot: Message?, onDismiss: () -> Unit) {
    val store = LocalStore.current
    val original = remember {
        threadRoot?.let { store.messageById(it.id)?.threadSummary ?: it.threadSummary ?: "" } ?: store.conversation(conversationId)?.summary ?: ""
    }
    var text by remember { mutableStateOf(original) }
    var busy by remember { mutableStateOf(false) }
    var summarizing by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    // Closes once the server kept it; a refusal or no connection shows here, with the text still typed.
    fun save() {
        busy = true
        error = null
        store.launch {
            try {
                if (threadRoot != null) store.request("editThreadSummary", mapOf("rootId" to js(threadRoot.id), "text" to js(text)))
                else store.request("editSummary", mapOf("conversationId" to js(conversationId), "text" to js(text)))
                busy = false
                onDismiss()
            } catch (e: Refusal) {
                busy = false
                error = t("Não consegui salvar. %@", e.why)
            }
        }
    }

    fun summarize() {
        summarizing = true
        error = null
        store.launch {
            try {
                if (threadRoot != null) store.request("summarizeThreadNow", mapOf("rootId" to js(threadRoot.id)))
                else store.request("summarizeNow", mapOf("conversationId" to js(conversationId)))
                summarizing = false
                store.notice = t("Resumindo… o novo resumo aparece aqui")
                onDismiss()
            } catch (e: Refusal) {
                summarizing = false
                error = t("Não consegui resumir. %@", e.why)
            }
        }
    }

    FormSheet(
        onDismiss = onDismiss,
        title = if (threadRoot == null) t("Resumo da conversa") else t("Resumo da thread"),
        dirty = text != original,
        busy = busy || summarizing,
        confirm = t("Salvar"),
        confirmEnabled = !summarizing,
        onConfirm = { save() },
    ) {
        FormColumn {
            FormSection(footer = t("É o que os agentes lembram da parte mais antiga da conversa. Corrigir aqui muda o que eles sabem.")) {
                FormField(text, { text = it }, t("Ainda não tem resumo"), singleLine = false, minLines = 6, maxLines = 20)
            }
            FormSection {
                FormButton(t("Resumir agora"), icon = Icons.AutoAwesome, enabled = !busy && !summarizing, busy = summarizing) { summarize() }
            }
            error?.let { FormError(it) }
        }
    }
}
