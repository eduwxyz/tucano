package sh.tucano.android.screens

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings as AndroidSettings
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.automirrored.rounded.Help
import androidx.compose.material.icons.automirrored.rounded.OpenInNew
import androidx.compose.material.icons.rounded.BarChart
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Contrast
import androidx.compose.material.icons.rounded.Extension
import androidx.compose.material.icons.rounded.Flag
import androidx.compose.material.icons.rounded.Group
import androidx.compose.material.icons.rounded.Inbox
import androidx.compose.material.icons.rounded.Key
import androidx.compose.material.icons.rounded.Language
import androidx.compose.material.icons.rounded.Layers
import androidx.compose.material.icons.rounded.PanTool
import androidx.compose.material.icons.rounded.Psychology
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.UnfoldMore
import androidx.compose.material.icons.rounded.Update
import androidx.compose.material.icons.rounded.VerifiedUser
import androidx.compose.material.icons.rounded.Web
import androidx.compose.material.icons.rounded.AutoFixHigh
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import sh.tucano.android.R
import sh.tucano.android.app.Help
import sh.tucano.android.app.Links
import sh.tucano.android.app.LocalNav
import sh.tucano.android.app.LocalStore
import sh.tucano.android.app.Route
import sh.tucano.android.app.Secrets
import sh.tucano.android.app.Server
import sh.tucano.android.app.Store
import sh.tucano.android.ui.BarAction
import sh.tucano.android.ui.GroupLabel
import sh.tucano.android.ui.IconTile
import sh.tucano.android.ui.Icons
import sh.tucano.android.ui.PersonFace
import sh.tucano.android.ui.Sheet
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.body
import sh.tucano.android.ui.display
import sh.tucano.android.ui.t
import java.util.Locale

/**
 * You: who you are on this Tucano, and the rest of it (people, routines, memory, approvals, the
 * admins' connectors, skills and settings, this phone's look and language, help, the servers).
 * (MoreScreen, Root.swift)
 */
@Composable
fun MoreScreen(switchServer: () -> Unit) {
    val store = LocalStore.current
    val nav = LocalNav.current
    val context = LocalContext.current
    var full by rememberSaveable { mutableStateOf(false) }

    Column(
        Modifier
            .fillMaxSize()
            .background(Theme.bg)
            .verticalScroll(rememberScrollState())
            .windowInsetsPadding(WindowInsets.statusBars)
            .padding(start = 20.dp, end = 20.dp, top = 8.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(22.dp),
    ) {
        Box(Modifier.heightIn(min = 44.dp), contentAlignment = Alignment.CenterStart) {
            Text(t("Você"), style = display(34, FontWeight.Black), color = Theme.text, modifier = Modifier.semantics { heading() })
        }
        Header(store)
        if (store.you != null) {
            Group {
                Link(t("Pessoas"), Icons.Group, if (store.isShared) "${store.people.size}" else t("só você")) { nav.open(Route.People) }
            }
        }
        Group {
            Link(t("Rotinas"), Icons.Update, t("%lld ligadas", store.routines.count { it.enabled })) { nav.open(Route.Routines) }
            val pending = store.memories.count { it.state == "pending" }
            Link(t("Memória"), Icons.Psychology, if (pending > 0) t("%lld esperando", pending) else "${store.memories.count { it.state == "active" }}") { nav.open(Route.Memory) }
            val approvals = store.pendingApprovals.size
            Link(t("Aprovações"), Icons.VerifiedUser, if (approvals == 0) "" else t("%lld esperando", approvals)) { nav.open(Route.Approvals) }
        }
        // The Tucano itself (its connectors, skills, settings, the wiki's decisions) is the admins'.
        if (store.isAdmin) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                GroupLabel(t("O Tucano"), Modifier.padding(horizontal = 6.dp))
                Group {
                    Link(t("Conectores"), Icons.Extension, "${store.connectors.count { it.status == "connected" }}/${store.connectors.size}") { nav.open(Route.Connectors) }
                    val skillsPending = store.skills.count { it.state == "pending" }
                    Link(t("Skills"), Icons.AutoFixHigh, if (skillsPending > 0) t("%lld esperando", skillsPending) else "${store.skills.count { it.state == "active" }}") { nav.open(Route.Skills) }
                    Link(t("Mudanças na wiki"), Icons.Inbox, "") { nav.open(Route.WikiChanges) }
                    Link(t("Uso"), Icons.BarChart, "") { nav.open(Route.Usage) }
                    Link(t("Configurações"), Icons.Settings, "") { nav.open(Route.Settings) }
                    Link(t("Contas e integrações"), Icons.Key, "") { nav.open(Route.Advanced) }
                }
            }
        }
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            GroupLabel(t("Este celular"), Modifier.padding(horizontal = 6.dp))
            Group {
                AppearanceRow()
                // English or Portuguese: Android 13+ keeps each app's language in the system's settings.
                Line(t("Idioma do app"), Icons.Language, appLanguage(), trailing = androidx.compose.material.icons.Icons.AutoMirrored.Rounded.OpenInNew) {
                    val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                        Intent(AndroidSettings.ACTION_APP_LOCALE_SETTINGS, Uri.fromParts("package", context.packageName, null))
                    } else {
                        Intent(AndroidSettings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))
                    }
                    runCatching { context.startActivity(intent) }
                }
            }
            Footnote(t("O idioma muda nas configurações do Android, na página do Tucano. Os agentes respondem no idioma do Tucano."))
        }
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Group {
                val out = androidx.compose.material.icons.Icons.AutoMirrored.Rounded.OpenInNew
                Line(t("Ajuda e suporte"), androidx.compose.material.icons.Icons.AutoMirrored.Rounded.Help, "", trailing = out) { youOpenOutside(context, Help.support) }
                Line(t("Política de privacidade"), Icons.PanTool, "", trailing = out) { youOpenOutside(context, Help.privacy) }
                Line(t("Denunciar um problema"), Icons.Flag, "", trailing = out) {
                    runCatching { context.startActivity(Intent(Intent.ACTION_SENDTO, Help.contact)) }
                }
            }
            Footnote(t("Pra denunciar uma resposta ou mensagem, toque e segure nela. A gente responde em até 24 horas."))
        }
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Group {
                Line(t("Tucano completo"), Icons.Web, "", trailing = Icons.ChevronRight) { full = true }
                Line(t("Trocar de servidor"), Icons.Layers, "", trailing = Icons.ChevronRight, onClick = switchServer)
            }
            Footnote(t("O Tucano completo é a tela do seu Tucano, como no computador."))
        }
        // Room for the tab bar, drawn by the Root under this.
        Spacer(Modifier.heightIn(min = 8.dp))
    }

    if (full) FullTucano(store.server, onClose = { full = false })
}

/** Who you are here: your face, your name, your role, and which Tucano (live or not). */
@Composable
private fun Header(store: Store) {
    val me = store.me
    Row(
        Modifier.fillMaxWidth().background(Theme.panel, RoundedCornerShape(30.dp)).padding(18.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        if (me != null) {
            PersonFace(me, size = 64.dp)
        } else {
            Image(painterResource(R.drawable.toucan), null, Modifier.size(64.dp).clip(RoundedCornerShape(20.dp)))
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            val workspace = store.settings.workspaceName.ifEmpty { "Tucano" }
            Text(me?.name?.ifEmpty { t("Você") } ?: workspace, style = display(24, FontWeight.Black), color = Theme.text, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (me != null) {
                val line = listOfNotNull(role(me.role), me.about.ifEmpty { null }).joinToString(" · ")
                if (line.isNotEmpty()) Text(line, style = body(15), color = Theme.text2, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.semantics(mergeDescendants = true) {}) {
                Box(Modifier.size(8.dp).background(if (store.phase == Store.Phase.Live) Theme.good else Theme.warn, CircleShape))
                Text(tucanoLine(store), style = body(14, FontWeight.SemiBold), color = Theme.text3, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

/** The Tucano's name, and the server's when it says something else. */
private fun tucanoLine(store: Store): String {
    val name = store.settings.workspaceName.ifEmpty { "Tucano" }
    if (store.me == null) return store.server.name.ifEmpty { name } // the title already says the Tucano's name
    return if (name == store.server.name || store.server.name.isEmpty()) name else "$name · ${store.server.name}"
}

private fun role(r: String): String? = when (r) {
    "owner" -> t("dono")
    "admin" -> t("admin")
    "member" -> t("membro")
    "" -> null
    else -> r
}

/** The language the app is in, in its own words: "Português", "English". */
private fun appLanguage(): String {
    val l = Locale.getDefault()
    return l.getDisplayLanguage(l).replaceFirstChar { it.titlecase(l) }
}

/** Light, dark, or as the phone: this phone's, not the Tucano's. */
@Composable
private fun AppearanceRow() {
    var open by remember { mutableStateOf(false) }
    val options = listOf("system" to t("Igual ao celular"), "light" to t("Claro"), "dark" to t("Escuro"))
    val chosen = Links.appearance
    Box {
        Line(t("Aparência"), Icons.Contrast, options.firstOrNull { it.first == chosen }?.second ?: options[0].second, trailing = Icons.UnfoldMore) { open = true }
        DropdownMenu(open, onDismissRequest = { open = false }, containerColor = Theme.raised, modifier = Modifier.align(Alignment.CenterEnd)) {
            for ((value, label) in options) {
                DropdownMenuItem(
                    text = { Text(label, style = body(16), color = Theme.text) },
                    trailingIcon = if (value == chosen) ({ Icon(Icons.Check, null, tint = Theme.actionText) }) else null,
                    onClick = { open = false; Links.setAppearance(value) },
                )
            }
        }
    }
}

/** A soft group of rows, on the panel. */
@Composable
private fun Group(content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(26.dp)).background(Theme.panel).padding(vertical = 6.dp), content = content)
}

@Composable
private fun Footnote(text: String) {
    Text(text, style = body(13), color = Theme.text3, modifier = Modifier.padding(horizontal = 8.dp))
}

@Composable
private fun Link(title: String, icon: ImageVector, detail: String, onClick: () -> Unit) =
    Line(title, icon, detail, trailing = Icons.ChevronRight, onClick = onClick)

@Composable
private fun Line(title: String, icon: ImageVector, detail: String, trailing: ImageVector, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 54.dp).clickable(onClick = onClick).padding(horizontal = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        IconTile(icon, tint = Theme.actionText, fill = Theme.accentSoft, size = 34.dp)
        Text(title, style = body(16, FontWeight.Medium), color = Theme.text, modifier = Modifier.weight(1f))
        if (detail.isNotEmpty()) Text(detail, style = body(15), color = Theme.text3, maxLines = 1)
        Icon(trailing, null, tint = Theme.text3, modifier = Modifier.size(16.dp))
    }
}

/**
 * The server's own page, for what the app doesn't draw (ServerWebView: no bridge of the app's),
 * over the whole screen with Fechar on top. A preview it opens comes up in a sheet of its own; a
 * file it downloads, in the share sheet. (FullTucano, Root.swift)
 */
@Composable
fun FullTucano(server: Server, onClose: () -> Unit) {
    val context = LocalContext.current
    val token = remember(server.id) { Secrets.get(context, server.id) }
    var preview by remember { mutableStateOf<String?>(null) }
    Dialog(onDismissRequest = onClose, properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        Column(Modifier.fillMaxSize().background(Theme.bg)) {
            CoverBar(server.name, onClose)
            if (token != null) {
                ServerWebView(
                    server = server,
                    token = token,
                    onOpenWindow = { preview = it },
                    onDownloaded = { shareFiles(context, listOf(it)) },
                    modifier = Modifier.weight(1f).fillMaxWidth().windowInsetsPadding(WindowInsets.navigationBars).imePadding(),
                )
            }
        }
        preview?.let { url ->
            if (token != null) {
                Sheet(onDismiss = { preview = null }, cancel = t("Fechar")) {
                    ServerWebView(server = server, token = token, start = url, modifier = Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.navigationBars))
                }
            }
        }
    }
}

/** A cover's bar: Fechar on the left, the title in the middle. */
@Composable
private fun CoverBar(title: String, close: () -> Unit) {
    Box(Modifier.fillMaxWidth().background(Theme.bg).windowInsetsPadding(WindowInsets.statusBars).heightIn(min = 52.dp).padding(horizontal = 4.dp)) {
        Box(Modifier.align(Alignment.CenterStart)) { BarAction(t("Fechar"), onClick = close) }
        Text(
            title,
            style = body(17, FontWeight.Bold),
            color = Theme.text,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            textAlign = TextAlign.Center,
            modifier = Modifier.align(Alignment.Center).padding(horizontal = 96.dp).semantics { heading() },
        )
    }
}
