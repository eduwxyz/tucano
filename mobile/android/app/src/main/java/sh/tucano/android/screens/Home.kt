package sh.tucano.android.screens

import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.os.Build
import android.view.textclassifier.TextClassifier
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Computer
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.KeyOff
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material.icons.rounded.MailOutline
import androidx.compose.material.icons.rounded.NorthEast
import androidx.compose.material.icons.rounded.QrCodeScanner
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.SwipeToDismissBoxValue
import androidx.compose.material3.Text
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import sh.tucano.android.app.Help
import sh.tucano.android.app.Links
import sh.tucano.android.app.Notifications
import sh.tucano.android.app.RootView
import sh.tucano.android.app.Server
import sh.tucano.android.app.Servers
import sh.tucano.android.app.words
import sh.tucano.android.ui.AgentFace
import sh.tucano.android.ui.BarAction
import sh.tucano.android.ui.BigButton
import sh.tucano.android.ui.Confirm
import sh.tucano.android.ui.Headline
import sh.tucano.android.ui.IconTile
import sh.tucano.android.ui.Icons
import sh.tucano.android.ui.Notice
import sh.tucano.android.ui.QuietButton
import sh.tucano.android.ui.Sheet
import sh.tucano.android.ui.SoftButton
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.TopBar
import sh.tucano.android.ui.body
import sh.tucano.android.ui.display
import sh.tucano.android.ui.t
import sh.tucano.core.Agent
import sh.tucano.core.Pairing

/** The servers on this phone, for the screens under Home that forget one (AccessGoneBanner, "Não é esse"). */
internal val LocalServers = staticCompositionLocalOf<Servers?> { null }

/** The phone's servers, for code that runs in a click (a screen leaving its Tucano): the same Home holds. */
internal object LocalServersHolder { var servers: Servers? = null }

/** What went wrong, for the alert. */
private data class HomeProblem(val title: String = t("Não deu pra conectar"), val text: String)

/**
 * The first screen: the Tucano (its tabs), the list to pick one, or how to connect one. Every way
 * in arrives here (the QR code, a paste, a tucano:// link from outside), so one connect runs at a
 * time, with a wait on screen, and a link from outside finds a screen to ask on. (Home.swift)
 */
@Composable
fun Home(servers: Servers) {
    LocalServersHolder.servers = servers
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val prefs = remember { context.getSharedPreferences("app", Context.MODE_PRIVATE) }
    // The Tucano open now, kept across launches (the iPhone's @AppStorage("current")).
    var current by remember { mutableStateOf(prefs.getString("current", "") ?: "") }
    fun open(id: String) { current = id; prefs.edit().putString("current", id).apply() }

    var picking by rememberSaveable { mutableStateOf(false) }
    var scanning by rememberSaveable { mutableStateOf(false) }
    var scanned by remember { mutableStateOf<String?>(null) } // what the scanner read, connected once it's closed
    var pasteAfterScan by remember { mutableStateOf(false) } // or "Colar um link" there
    var problem by remember { mutableStateOf<HomeProblem?>(null) }
    var inviting by remember { mutableStateOf<Pairing?>(null) } // an invite: a name first, then in
    var pending by remember { mutableStateOf<Pairing?>(null) } // a link that came from outside: asked about first
    var arrived by remember { mutableStateOf<String?>(null) } // a link from outside while a cover was up: read once it's closed
    var busy by remember { mutableStateOf(false) } // a code being traded at the server

    val active = servers.list.firstOrNull { it.id == current } ?: servers.list.singleOrNull()

    /** The code traded for this phone's key, once at a time: a second scan of the same code would be refused as used. */
    fun pair(p: Pairing) {
        if (busy) return
        busy = true
        scope.launch {
            try {
                open(servers.add(p).id)
                picking = false
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                problem = HomeProblem(text = (e as? Pairing.RedeemError)?.words ?: e.message ?: "")
            } finally {
                busy = false
            }
        }
    }

    // Here the person chose to connect (read the code, pasted the link), with the warning on screen.
    fun connect(text: String) {
        val p = Pairing.parse(text)
        if (p == null) {
            problem = HomeProblem(text = t("Esse não é um link do Tucano. Leia o QR que o seu Tucano mostra, ou cole o link de convite que te mandaram.") + "\n\n" + Help.whereToConnect)
            return
        }
        if (p.invite != null) { inviting = p; return }
        pair(p)
    }

    fun paste() {
        val board = context.getSystemService(ClipboardManager::class.java)
        // Nothing copied: say what to copy, without reading it.
        if (board == null || !board.hasPrimaryClip()) {
            problem = HomeProblem(text = t("Copie o link do convite que te mandaram (ou o de conexão do seu Tucano) e toque aqui de novo."))
            return
        }
        val item = board.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)
        connect(item?.uri?.toString() ?: item?.coerceToText(context)?.toString() ?: "")
    }

    /** A link from outside. Over the camera or an invite, that closes first, and the link is read after. */
    fun opened(url: String) {
        if (busy) return
        if (scanning || inviting != null) {
            arrived = url
            scanning = false
            inviting = null
            return
        }
        problem = null
        val p = Pairing.parse(url)
        if (p == null) {
            problem = HomeProblem(title = t("Esse não é um link de conexão do Tucano"), text = Help.whereToConnect)
            return
        }
        if (p.invite != null) inviting = p else pending = p
    }

    fun openArrived() {
        val url = arrived ?: return
        arrived = null
        opened(url)
    }

    fun forget(s: Server) {
        servers.forget(s)
        forgetServerPage(s)
    }

    // Development only (a debug build, an extra at launch): paired without asking; an invite shows its screen.
    LaunchedEffect(Unit) {
        val link = Links.debugPair ?: return@LaunchedEffect
        Links.debugPair = null
        val p = Pairing.parse(link) ?: return@LaunchedEffect
        if (p.invite != null) { picking = true; inviting = p; return@LaunchedEffect }
        runCatching { servers.add(p) }.onSuccess { open(it.id); picking = false }
    }
    // tucano://connect…, from a message, a QR code read by the camera app, a web page. Any page can
    // ask the system to open one, so it's never paired without asking.
    LaunchedEffect(Links.arrived) {
        val url = Links.arrived ?: return@LaunchedEffect
        Links.arrived = null
        opened(url)
    }
    // The scanner closed: what it read is connected now, so an alert or the invite has a screen to come up on.
    LaunchedEffect(scanning) {
        if (scanning) return@LaunchedEffect
        scanned?.let { scanned = null; connect(it) }
        if (pasteAfterScan) { pasteAfterScan = false; paste() }
        openArrived()
    }
    LaunchedEffect(inviting) { if (inviting == null) openArrived() }
    // A server added or forgotten: with none open, the newest opens.
    var seen by remember { mutableStateOf(servers.list) }
    LaunchedEffect(servers.list) {
        if (servers.list == seen) return@LaunchedEffect
        seen = servers.list
        if (active == null) servers.list.lastOrNull()?.let { open(it.id); picking = false }
    }
    // A tapped notification of another Tucano on this phone: that one opens.
    LaunchedEffect(Notifications.opening?.server) {
        val id = Notifications.opening?.server ?: return@LaunchedEffect
        if (servers.list.any { it.id == id } && id != current) { open(id); picking = false }
    }

    CompositionLocalProvider(LocalServers provides servers) {
        Box(Modifier.fillMaxSize().background(Theme.bg)) {
            val s = active
            val token = s?.let { servers.token(it) }
            when {
                // A new key for the same Tucano (connected again) starts it over, with the new key.
                s != null && token != null && !picking -> key(s.id, s.originText, token) { RootView(s, token) { picking = true } }
                servers.list.isEmpty() -> Welcome(scan = { scanning = true }, paste = ::paste)
                else -> Picker(servers, active, choose = { open(it.id); picking = false }, close = { picking = false }, scan = { scanning = true }, paste = ::paste, forget = ::forget)
            }
            // Full screen, the camera; what it read is connected after it closes.
            AnimatedVisibility(scanning, enter = slideInVertically { it } + fadeIn(), exit = slideOutVertically { it } + fadeOut()) {
                StartScanner(found = { scanned = it; scanning = false }, paste = { pasteAfterScan = true; scanning = false }, close = { scanning = false })
            }
            inviting?.let { p ->
                key(p) {
                    InviteSheet(p, servers, joined = { j -> open(j.id); picking = false }, onDismiss = { inviting = null })
                }
            }
            AnimatedVisibility(busy, enter = fadeIn(tween(200)), exit = fadeOut(tween(200))) { Connecting() }
        }
    }

    pending?.let { p ->
        Confirm(
            title = t("Conectar ao Tucano em %@?", p.name),
            message = t("Esse link dá acesso a um Tucano num servidor: quem tem o link controla os agentes de lá. Conecte só se foi você quem criou esse servidor ou se confia em quem mandou."),
            action = t("Conectar"),
            onDismiss = { pending = null },
            onConfirm = { pair(p) },
        )
    }
    problem?.let { p -> Notice(p.title, p.text, onDismiss = { problem = null }) }
}

/** While a code is traded (up to 20 s, more for a computer at home): a wait, and nothing to tap under it. */
@Composable
private fun Connecting() {
    val label = t("Conectando ao seu Tucano…")
    Box(
        Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.28f)).clickable(interactionSource = null, indication = null) {}
            .semantics { liveRegion = LiveRegionMode.Polite },
        contentAlignment = Alignment.Center,
    ) {
        Column(
            Modifier.shadow(18.dp, RoundedCornerShape(26.dp)).background(Theme.panel, RoundedCornerShape(26.dp)).padding(horizontal = 28.dp, vertical = 24.dp)
                .clearAndSetSemantics { contentDescription = label },
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            CircularProgressIndicator(color = Theme.text2, strokeWidth = 3.dp, modifier = Modifier.size(36.dp))
            Text(label, style = body(16, FontWeight.SemiBold), color = Theme.text)
        }
    }
}

/** Several Tucanos on this phone: which one. Swipe one away to forget it here. */
@Composable
private fun Picker(
    servers: Servers,
    active: Server?,
    choose: (Server) -> Unit,
    close: () -> Unit,
    scan: () -> Unit,
    paste: () -> Unit,
    forget: (Server) -> Unit,
) {
    BackHandler(enabled = active != null, onBack = close)
    Column(Modifier.fillMaxSize().background(Theme.bg)) {
        TopBar(onBack = null, actions = { if (active != null) BarAction(t("Fechar"), onClick = close) })
        LazyColumn(Modifier.fillMaxSize(), contentPadding = androidx.compose.foundation.layout.PaddingValues(start = 16.dp, end = 16.dp, bottom = 24.dp)) {
            item {
                Text(t("Seus Tucanos"), style = display(34, FontWeight.Black), color = Theme.text, modifier = Modifier.padding(start = 4.dp, bottom = 14.dp))
            }
            item {
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(Theme.panel)) {
                    servers.list.forEach { s ->
                        key(s.id) { PickerRow(s, open = s.id == active?.id, choose = { choose(s) }, forget = { forget(s) }) }
                    }
                }
            }
            item {
                Text(
                    t("Deslize pra esquerda pra esquecer um servidor neste celular. O Tucano dele continua lá, com tudo."),
                    style = body(13), color = Theme.text3, modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
                )
            }
            item {
                Column(Modifier.padding(top = 18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    SoftButton(t("Ler QR code"), Modifier.fillMaxWidth(), icon = Icons.QrCodeScanner, onClick = scan)
                    SoftButton(t("Colar link"), Modifier.fillMaxWidth(), icon = Icons.Link, onClick = paste)
                }
            }
        }
    }
}

@Composable
private fun PickerRow(s: Server, open: Boolean, choose: () -> Unit, forget: () -> Unit) {
    val state = rememberSwipeToDismissBoxState()
    SwipeToDismissBox(
        state = state,
        enableDismissFromStartToEnd = false,
        onDismiss = { if (it == SwipeToDismissBoxValue.EndToStart) forget() },
        backgroundContent = {
            Box(Modifier.fillMaxSize().background(Theme.danger).padding(horizontal = 22.dp), contentAlignment = Alignment.CenterEnd) {
                Icon(Icons.DeleteOutline, t("Esquecer"), tint = Color.White)
            }
        },
    ) {
        Row(
            Modifier.fillMaxWidth().background(Theme.panel).clickable(role = Role.Button, onClick = choose).padding(horizontal = 16.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            ToucanTile(44.dp, 14.dp)
            Text(s.name, style = body(16, FontWeight.SemiBold), color = Theme.text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            if (open) Icon(Icons.CheckCircle, t("Aberto agora"), tint = Theme.actionText, modifier = Modifier.size(22.dp))
        }
    }
}

// MARK: the very first screen

/** The very first screen: the toucan and its team, and the ways in (a QR code, an invite, a link already copied). */
@Composable
private fun Welcome(scan: () -> Unit, paste: () -> Unit) {
    val context = LocalContext.current
    var copiedLink by remember { mutableStateOf(false) } // the clipboard seems to hold a link (seen without reading it)
    var noTucano by remember { mutableStateOf(false) }

    // Looked at when it shows, when the app comes back, and when something is copied.
    LaunchedEffect(Unit) { copiedLink = clipboardLooksLikeLink(context) }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle) {
        val board = context.getSystemService(ClipboardManager::class.java)
        val changed = ClipboardManager.OnPrimaryClipChangedListener { copiedLink = clipboardLooksLikeLink(context) }
        board?.addPrimaryClipChangedListener(changed)
        val observer = LifecycleEventObserver { _, e -> if (e == Lifecycle.Event.ON_RESUME) copiedLink = clipboardLooksLikeLink(context) }
        lifecycle.addObserver(observer)
        onDispose {
            board?.removePrimaryClipChangedListener(changed)
            lifecycle.removeObserver(observer)
        }
    }

    BoxWithConstraints(Modifier.fillMaxSize().background(Theme.bg).windowInsetsPadding(WindowInsets.safeDrawing)) {
        val scale = minOf(1f, (maxWidth.value - 48) / 342f, maxOf(0.6f, (maxHeight.value - (if (copiedLink) 474 else 400)) / 330f))
        Column(Modifier.fillMaxSize().padding(horizontal = 24.dp).padding(top = 10.dp, bottom = 8.dp)) {
            Row(Modifier.fillMaxWidth()) {
                Spacer(Modifier.weight(1f))
                val label = t("Ler o QR code do seu Tucano")
                Row(
                    Modifier.height(44.dp).shadow(6.dp, CircleShape).clip(CircleShape).background(Theme.panel).clickable(role = Role.Button, onClick = scan)
                        .padding(horizontal = 16.dp).clearAndSetSemantics { contentDescription = label },
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Icon(Icons.QrCodeScanner, null, tint = Theme.text, modifier = Modifier.size(18.dp))
                    Text(t("Ler QR"), style = body(15, FontWeight.SemiBold), color = Theme.text)
                }
            }
            Box(Modifier.fillMaxWidth().padding(top = 6.dp).height(330.dp * scale), contentAlignment = Alignment.Center) {
                WelcomeHero(Modifier.graphicsLayer { scaleX = scale; scaleY = scale })
            }
            Text(
                t("Seu time de IA,\nno seu bolso."),
                style = display(38, FontWeight.Black).copy(letterSpacing = (-0.5).sp, lineHeight = 42.sp),
                color = Theme.text, modifier = Modifier.padding(top = 8.dp),
            )
            Text(
                t("Agentes que pesquisam, escrevem e organizam por você. Você só diz o que precisa."),
                style = body(17, lineHeight = 24.sp), color = Theme.text2, modifier = Modifier.padding(top = 12.dp),
            )
            Spacer(Modifier.weight(1f).heightIn(min = 16.dp))
            AnimatedVisibility(
                copiedLink,
                enter = slideInVertically(spring()) { it } + fadeIn(),
                exit = slideOutVertically(spring()) { it } + fadeOut(),
            ) {
                ClipboardCard(paste, Modifier.padding(bottom = 14.dp))
            }
            BigButton(t("Tenho um convite"), onClick = paste)
            QuietButton(t("Ainda não tenho um Tucano"), Modifier.heightIn(min = 52.dp).padding(top = 6.dp), color = Theme.text) { noTucano = true }
        }
    }
    if (noTucano) NoTucanoSheet { noTucano = false }
}

/**
 * Does the clipboard look like it holds a link? Looking doesn't read it where reading would show
 * the system's "pasted" note (Android 12+: the system's own guess); it's read only on a tap.
 */
private fun clipboardLooksLikeLink(c: Context): Boolean = runCatching {
    val board = c.getSystemService(ClipboardManager::class.java) ?: return false
    if (!board.hasPrimaryClip()) return false
    val d = board.primaryClipDescription ?: return false
    if (d.hasMimeType(ClipDescription.MIMETYPE_TEXT_URILIST)) return true
    if (Build.VERSION.SDK_INT >= 31) {
        return d.classificationStatus == ClipDescription.CLASSIFICATION_COMPLETE && d.getConfidenceScore(TextClassifier.TYPE_URL) > 0.5f
    }
    val text = board.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(c)?.toString() ?: return false
    Regex("""(?i)\b(tucano|https?)://""").containsMatchIn(text)
}.getOrDefault(false)

/** "Link do Tucano copiado": shown when the clipboard looks like it holds a link. */
@Composable
private fun ClipboardCard(paste: () -> Unit, modifier: Modifier = Modifier) {
    Row(
        modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Theme.panel).clickable(role = Role.Button, onClick = paste)
            .padding(horizontal = 14.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        IconTile(Icons.Link, size = 36.dp)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
            Text(t("Link do Tucano copiado"), style = body(15, FontWeight.SemiBold), color = Theme.text)
            Text(t("Toque pra conectar com ele"), style = body(13), color = Theme.text3)
        }
        Text(t("Conectar"), style = body(15, FontWeight.Bold), color = Theme.actionText)
    }
}

/** The toucan on the blob, and three of the team floating around it. Drawn at 342×330, the mockup's size. */
@Composable
private fun WelcomeHero(modifier: Modifier = Modifier) {
    val still = reduceMotion()
    val float = rememberInfiniteTransition(label = "float")
    val f by float.animateFloat(0f, 1f, infiniteRepeatable(tween(2600, easing = androidx.compose.animation.core.FastOutSlowInEasing), RepeatMode.Reverse), label = "f")
    val k = if (still) 0f else f
    fun lerp(a: Float, b: Float) = (a + (b - a) * k).dp
    Box(modifier.requiredSize(342.dp, 330.dp).clearAndSetSemantics {}) {
        ToucanOnBlob(250.dp, 196.dp, modifier = Modifier.offset(46.dp, 40.dp))
        HeroFace("violet", 62.dp, -9f, Modifier.offset(22.dp, 36.dp + lerp(3f, -5f)))
        HeroFace("amber", 54.dp, 8f, Modifier.offset(272.dp, 18.dp + lerp(-4f, 4f)))
        HeroFace("teal", 66.dp, -5f, Modifier.offset(246.dp, 238.dp + lerp(4f, -4f)))
        Row(
            Modifier.align(Alignment.BottomStart).offset(40.dp, lerp(-42f, -38f))
                .shadow(6.dp, heroBubble).background(Theme.panel, heroBubble).padding(horizontal = 12.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(5.dp),
        ) {
            Text(t("Pesquisei 12 fontes"), style = body(13, FontWeight.SemiBold), color = Theme.text)
            Icon(Icons.Check, null, tint = Theme.good, modifier = Modifier.size(13.dp))
        }
    }
}

private val heroBubble = RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp, bottomEnd = 16.dp, bottomStart = 4.dp)

@Composable
private fun HeroFace(color: String, size: Dp, rotation: Float, modifier: Modifier) {
    Box(modifier.rotate(rotation).shadow(10.dp, RoundedCornerShape(size * 0.3f))) {
        AgentFace(Agent(id = color, name = "", color = color), size)
    }
}

/** "Ainda não tenho um Tucano": where one comes from. What each way is, and the site. */
@Composable
private fun NoTucanoSheet(onDismiss: () -> Unit) {
    val context = LocalContext.current
    Sheet(onDismiss = onDismiss, cancel = null) {
        // Its own ×, up in the sheet's empty bar.
        Column(Modifier.fillMaxWidth().pullUp(44.dp).padding(horizontal = 24.dp).padding(bottom = 20.dp)) {
            Row(Modifier.fillMaxWidth()) {
                Spacer(Modifier.weight(1f))
                val close = t("Fechar")
                Box(
                    Modifier.size(44.dp).clip(CircleShape).background(Theme.chip).clickable(role = Role.Button, onClick = onDismiss).semantics { contentDescription = close },
                    contentAlignment = Alignment.Center,
                ) { Icon(Icons.Close, null, tint = Theme.text2, modifier = Modifier.size(18.dp)) }
            }
            Headline(t("Ainda não tem um Tucano?"), t("O app conecta num Tucano que já existe. Ele pode vir de dois lugares."), size = 30, modifier = Modifier.padding(top = 4.dp))
            Column(Modifier.padding(top = 26.dp), verticalArrangement = Arrangement.spacedBy(18.dp)) {
                WayRow(
                    Icons.MailOutline, Theme.actionText, Theme.accentSoft, t("Tucano Pro"),
                    t("A gente hospeda o seu Tucano. Entre nele pelo link do e-mail de boas-vindas, no navegador, e abra Configurações › Pessoas › Conectar um celular. Aí é só ler o QR."),
                )
                WayRow(
                    Icons.Computer, Theme.text2, Theme.sunk, t("No seu computador ou servidor"),
                    t("Instale o Tucano e abra Configurações › Celular › Seu iPhone › Conectar meu iPhone. Num servidor, é em Configurações › Pessoas › Conectar um celular. Aí é só ler o QR."),
                )
            }
            Spacer(Modifier.height(32.dp))
            SoftButton(t("Conhecer o Tucano em tucano.sh"), Modifier.fillMaxWidth(), icon = Icons.NorthEast) {
                runCatching { context.startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse("https://tucano.sh"))) }
            }
        }
    }
}

@Composable
private fun WayRow(icon: ImageVector, tint: Color, fill: Color, title: String, text: String) {
    Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        IconTile(icon, tint = tint, fill = fill, size = 44.dp)
        Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(title, style = body(17, FontWeight.Bold), color = Theme.text)
            Text(text, style = body(15, lineHeight = 21.sp), color = Theme.text2)
        }
    }
}

// MARK: the key taken off

/**
 * The banner when this phone's key was taken off (RootView, signed out): connect again (the
 * servers, with the QR code and the paste) or forget this Tucano on this phone.
 */
@Composable
fun AccessGoneBanner(server: Server, reconnect: () -> Unit) {
    val servers = LocalServers.current
    var asking by remember { mutableStateOf(false) }
    Column(
        Modifier.padding(top = 4.dp).background(Theme.panel.copy(alpha = 0.96f), RoundedCornerShape(22.dp)).padding(horizontal = 16.dp, vertical = 10.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Icon(Icons.KeyOff, null, tint = Theme.danger, modifier = Modifier.size(16.dp))
            Text(t("O acesso a este Tucano não vale mais"), style = body(13, FontWeight.SemiBold), color = Theme.danger)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            SmallBordered(t("Conectar de novo"), Theme.actionText, reconnect)
            SmallBordered(t("Esquecer"), Theme.danger) { asking = true }
        }
    }
    if (asking) {
        Confirm(
            title = t("Esquecer %@ neste celular?", server.name),
            message = t("O Tucano dele continua lá, com tudo."),
            action = t("Esquecer"),
            destructive = true,
            onDismiss = { asking = false },
            onConfirm = {
                servers?.forget(server)
                forgetServerPage(server)
            },
        )
    }
}

/** The iPhone's small bordered button: a tinted capsule. */
@Composable
private fun SmallBordered(title: String, tint: Color, onClick: () -> Unit) {
    Box(
        Modifier.heightIn(min = 32.dp).clip(CircleShape).background(tint.copy(alpha = 0.14f)).clickable(role = Role.Button, onClick = onClick).padding(horizontal = 12.dp),
        contentAlignment = Alignment.Center,
    ) { Text(title, style = body(13, FontWeight.SemiBold), color = tint) }
}
