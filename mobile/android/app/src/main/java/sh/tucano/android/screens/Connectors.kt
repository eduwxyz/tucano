package sh.tucano.android.screens

import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Apps
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.ContentPaste
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.Extension
import androidx.compose.material.icons.rounded.GppMaybe
import androidx.compose.material.icons.rounded.Language
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.VpnKey
import androidx.compose.material.icons.rounded.WifiOff
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import sh.tucano.android.app.LocalNav
import sh.tucano.android.app.LocalStore
import sh.tucano.android.app.Refusal
import sh.tucano.android.app.Store
import sh.tucano.android.app.arr
import sh.tucano.android.app.bool
import sh.tucano.android.app.js
import sh.tucano.android.app.jsArr
import sh.tucano.android.app.jsObj
import sh.tucano.android.app.obj
import sh.tucano.android.app.str
import sh.tucano.android.ui.Confirm
import sh.tucano.android.ui.Icons
import sh.tucano.android.ui.Pill
import sh.tucano.android.ui.PillButton
import sh.tucano.android.ui.Screen
import sh.tucano.android.ui.Sheet
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.body
import sh.tucano.android.ui.display
import sh.tucano.android.ui.t
import sh.tucano.android.ui.tpAt
import sh.tucano.core.Connector
import sh.tucano.core.ConnectorTool
import sh.tucano.core.JSON
import java.net.URI
import java.text.Normalizer

/** The connectors: what each can reach, and whether it's on. (ConnectorScreens.swift) */
@Composable
fun ConnectorsScreen() {
    val store = LocalStore.current
    val nav = LocalNav.current
    var adding by remember { mutableStateOf(false) }
    var importing by remember { mutableStateOf(false) }
    var shopping by remember { mutableStateOf(false) }

    Screen(t("Conectores"), onBack = { nav.back() }, actions = {
        YouBarMenu(
            Icons.Add, t("Conectar um serviço"),
            listOf(
                YouMenuItem(t("Conectar um serviço"), Icons.Apps) { shopping = true },
                YouMenuItem(t("Pelo endereço"), Icons.Link) { adding = true },
                YouMenuItem(t("Trazer do Claude Code ou Codex"), Icons.Download) { importing = true },
            ),
            onTap = { shopping = true },
        )
    }) {
        val list = store.connectors.sortedWith(compareBy(String.CASE_INSENSITIVE_ORDER) { it.name })
        YouList {
            if (list.isNotEmpty()) youSection {
                YouRows(list) { c ->
                    YouRow(onClick = { nav.open(sh.tucano.android.app.Route.Connector(c.id)) }) {
                        val color = connectorColor(c.status)
                        Box(Modifier.size(36.dp).background(color.copy(alpha = 0.12f), RoundedCornerShape(10.dp)), contentAlignment = Alignment.Center) {
                            Icon(Icons.Extension, null, tint = color, modifier = Modifier.size(19.dp))
                        }
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(c.name, style = body(16, FontWeight.Medium), color = Theme.text)
                            Text(
                                if (c.tools.isEmpty()) connectorWord(c.status) else c.tools.count { it.enabled }.let { n -> tpAt("%@ · %lld ferramentas", n, connectorWord(c.status), n) },
                                style = body(12), color = Theme.text3,
                            )
                        }
                        val fresh = c.tools.count { it.isNew }
                        if (fresh > 0) Pill(t("%lld novas", fresh), Theme.accent)
                        Icon(Icons.ChevronRight, null, tint = Theme.text3, modifier = Modifier.size(18.dp))
                    }
                }
            }
            if (list.isEmpty()) item {
                YouUnavailable(
                    t("Nenhum conector"), Icons.Extension,
                    t("Conectores dão ao time acesso a outros serviços: Gmail, Agenda, Notion, GitHub…"),
                    action = t("Conectar um serviço"), onAction = { shopping = true },
                    modifier = Modifier.padding(top = 40.dp),
                )
            }
        }
    }
    if (adding) AddConnectorSheet(onDismiss = { adding = false })
    if (shopping) ConnectorStoreSheet(onDismiss = { shopping = false })
    if (importing) HarnessMcpsSheet(onDismiss = { importing = false })
}

/** The words for a connector's state. */
private fun connectorWord(s: String): String = when (s) {
    "connected" -> t("Conectado")
    "connecting" -> t("Conectando…")
    "needs_auth" -> t("Precisa entrar")
    "error" -> t("Com erro")
    "disconnected" -> t("Desconectado")
    else -> s
}

@Composable
private fun connectorColor(s: String): Color = if (s == "connected") Theme.good else if (s == "error") Theme.danger else Theme.warn

/** One connector: its state, signing in again, its token, its tools (on or off, which ones are risky). */
@Composable
fun ConnectorScreen(id: String) {
    val store = LocalStore.current
    val nav = LocalNav.current
    val success = rememberYouSuccess()
    var token by remember { mutableStateOf("") }
    var signingIn by remember { mutableStateOf<ConnectorSignIn?>(null) }
    var removing by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var info by remember { mutableStateOf<String?>(null) }
    var authorizingNow by remember { mutableStateOf(false) }
    val c = store.connectors.firstOrNull { it.id == id }

    Screen(c?.name ?: "", onBack = { nav.back() }) {
        if (c == null) return@Screen
        YouList {
            youSection {
                YouRow {
                    Box(Modifier.size(10.dp).background(connectorColor(c.status), CircleShape))
                    Text(connectorWord(c.status), style = body(17, FontWeight.SemiBold), color = Theme.text, modifier = Modifier.weight(1f))
                    Text(if (c.kind == "stdio") t("comando") else t("remoto"), style = body(12), color = Theme.text3)
                }
                (c.url ?: c.command)?.let { addr -> SelectionContainer { YouText(addr, size = 12, mono = true) } }
                c.error?.let { YouText(it, color = Theme.danger) }
                if (c.auth == "oauth") {
                    YouDivider()
                    YouAction(if (c.status == "needs_auth") t("Entrar") else t("Entrar de novo"), Icons.VpnKey, enabled = !authorizingNow) {
                        authorizingNow = true
                        error = null
                        info = null
                        store.launch {
                            try {
                                val url = store.authorizeConnector(c.id)
                                if (url != null) signingIn = ConnectorSignIn(c.id, url) else info = ConnectorSignIn.noPage(store, c.id)
                            } catch (e: Exception) { error = e.youWords } finally { authorizingNow = false }
                        }
                    }
                    info?.let { YouText(it) }
                }
                YouDivider()
                YouAction(t("Reconectar"), Icons.Refresh) {
                    store.launch { store.perform("reconnectConnector", mapOf("id" to js(c.id)), failed = t("Não consegui reconectar.")) }
                }
            }
            if (c.auth == "token") {
                youSection(header = t("Token"), footer = t("O token fica guardado no seu Tucano; o app não mostra o atual.")) {
                    YouField(t("Novo token"), token, { token = it }, secret = true)
                    YouDivider()
                    YouAction(t("Trocar token"), enabled = token.isNotEmpty()) {
                        store.launch {
                            try { store.setConnectorToken(c.id, token); token = ""; success() } catch (e: Exception) { error = e.youWords }
                        }
                    }
                }
            }
            error?.let { e -> youSection { YouText(e, color = Theme.danger) } }
            if (c.tools.isNotEmpty()) {
                youSection(header = t("Ferramentas"), footer = t("Desligada, nenhum agente usa. Arriscada: pede pra você segurar o botão pra aprovar, toda vez.")) {
                    YouRows(c.tools) { tool -> ToolRow(store, c, tool) }
                }
            }
            youSection { YouAction(t("Remover conector"), color = Theme.danger) { removing = true } }
        }
    }
    signingIn?.let { s -> ConnectorSignInSheet(s, onDismiss = { signingIn = null }) }
    if (removing && c != null) {
        Confirm(
            title = t("Remover %@?", c.name),
            message = t("Os agentes perdem o acesso ao que ele alcança."),
            action = t("Remover"),
            destructive = true,
            onDismiss = { removing = false },
            onConfirm = {
                store.launch { store.perform("removeConnector", mapOf("id" to js(c.id)), failed = t("Não consegui remover.")) }
                nav.back()
            },
        )
    }
}

@Composable
private fun ToolRow(store: Store, c: Connector, tool: ConnectorTool) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(
            Modifier.fillMaxWidth().clickable { store.launch { store.updateTool(c.id, tool.name, mapOf("enabled" to js(!tool.enabled))) } },
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Text(tool.name, style = body(15, FontWeight.Medium).copy(fontFamily = FontFamily.Monospace), color = Theme.text, modifier = Modifier.weight(1f, fill = false))
            if (tool.isNew) Pill(t("nova"), Theme.accent)
            Box(Modifier.weight(1f))
            YouSwitch(tool.enabled, { on -> store.launch { store.updateTool(c.id, tool.name, mapOf("enabled" to js(on))) } })
        }
        if (tool.description.isNotEmpty()) Text(tool.description, style = body(12), color = Theme.text3, maxLines = 3)
        Row(verticalAlignment = Alignment.CenterVertically) {
            val cls = when (tool.cls) { "read" -> t("lê"); "write" -> t("escreve"); "sensitive" -> t("sensível"); else -> tool.cls }
            Pill(cls, if (tool.cls == "read") Theme.good else if (tool.cls == "sensitive") Theme.danger else Theme.warn)
            Box(Modifier.weight(1f))
            if (tool.cls != "read") {
                PillButton(
                    if (tool.highRisk) t("Arriscada") else t("Marcar arriscada"),
                    if (tool.highRisk) Icons.GppMaybe else Icons.Shield,
                    fill = Theme.chip,
                    text = if (tool.highRisk) Theme.danger else Theme.text3,
                ) { store.launch { store.updateTool(c.id, tool.name, mapOf("highRisk" to js(!tool.highRisk))) } }
            }
        }
    }
}

/** A new connector: an address (or a command on the server), and how it signs in. */
@Composable
fun AddConnectorSheet(onDismiss: () -> Unit) {
    val store = LocalStore.current
    val success = rememberYouSuccess()
    var name by remember { mutableStateOf("") }
    var kind by remember { mutableStateOf("remote") }
    var url by remember { mutableStateOf("") }
    var command by remember { mutableStateOf("") }
    var auth by remember { mutableStateOf("none") }
    var token by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var info by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var added by remember { mutableStateOf<String?>(null) } // already on the server: a retry only signs in, it doesn't add a second one
    var signingIn by remember { mutableStateOf<ConnectorSignIn?>(null) }

    val canAdd = name.isNotBlank() && if (kind == "remote") {
        (runCatching { URI(url.trim()).scheme }.getOrNull()?.startsWith("http") == true) && (auth != "token" || token.isNotEmpty())
    } else command.isNotBlank()

    fun add() {
        busy = true
        val input = mutableMapOf("name" to js(name.trim()), "kind" to js(kind))
        if (kind == "remote") {
            input["url"] = js(url.trim())
            input["auth"] = js(auth)
            if (auth == "token") input["token"] = js(token)
        } else {
            val parts = command.split(" ").filter { it.isNotEmpty() }
            input["command"] = js(parts.firstOrNull() ?: "")
            input["args"] = jsArr(parts.drop(1).map { js(it) })
        }
        error = null
        store.launch {
            try {
                if (added == null) {
                    added = store.addConnector(input) ?: ""
                    success()
                }
                val id = added
                if (auth != "oauth" || kind != "remote" || id.isNullOrEmpty()) { onDismiss(); return@launch }
                val page = store.authorizeConnector(id)
                val words = if (page == null) ConnectorSignIn.noPage(store, id) else null
                when {
                    page != null -> signingIn = ConnectorSignIn(id, page)
                    words != null -> info = words
                    else -> onDismiss()
                }
            } catch (e: Exception) {
                error = if (added == null) e.youWords else t("O conector foi adicionado, mas não consegui abrir a página pra entrar. %@", e.youWords)
            } finally { busy = false }
        }
    }

    val isNew = added == null
    Sheet(
        onDismiss = onDismiss,
        title = t("Novo conector"),
        cancel = if (isNew) t("Cancelar") else t("Fechar"),
        confirm = if (isNew) t("Adicionar") else if (info == null) t("Entrar") else null,
        confirmEnabled = if (isNew) canAdd else true,
        busy = busy,
        dismissable = !busy,
        onCancel = { if (!busy) onDismiss() },
        onConfirm = { add() },
    ) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(bottom = 24.dp)) {
            YouSection {
                YouField(t("Nome (ex.: Linear)"), name, { name = it }, enabled = isNew, capitalization = KeyboardCapitalization.Words)
                YouDivider()
                YouPicker(t("Tipo"), listOf("remote" to t("Endereço (remoto)"), "stdio" to t("Comando no servidor")), kind, enabled = isNew) { kind = it }
            }
            if (kind == "remote") {
                YouSection(header = t("Endereço"), footer = if (auth == "oauth") t("Depois de adicionar, abre a página do serviço pra você entrar.") else null) {
                    YouField("https://mcp.exemplo.com/mcp", url, { url = it }, enabled = isNew, keyboard = KeyboardType.Uri, capitalization = KeyboardCapitalization.None, autocorrect = false)
                    YouDivider()
                    YouPicker(t("Login"), listOf("none" to t("Nenhum"), "token" to t("Token"), "oauth" to t("Entrar com a conta (OAuth)")), auth, enabled = isNew) { auth = it }
                    if (auth == "token") { YouDivider(); YouField(t("Token"), token, { token = it }, secret = true, enabled = isNew) }
                }
            } else {
                YouSection(header = t("Comando"), footer = t("Roda no seu servidor. Variáveis com segredos se ajustam no Tucano completo.")) {
                    YouField("npx -y @exemplo/mcp", command, { command = it }, mono = true, size = 15, capitalization = KeyboardCapitalization.None, autocorrect = false)
                }
            }
            info?.let { YouSection { YouText(it) } }
            error?.let { YouSection { YouText(it, color = Theme.danger) } }
        }
    }
    signingIn?.let { s -> ConnectorSignInSheet(s, onDismiss = { signingIn = null; onDismiss() }) }
}

/** A connector to sign in, and the service's page for it. */
data class ConnectorSignIn(val id: String, val url: String) {
    companion object {
        /**
         * What to say when authorizeConnector brought no page: a Tucano on a computer opens it there,
         * in that computer's browser; a connector that renewed its sign-in needs nothing. Null: it's on.
         */
        fun noPage(store: Store, id: String): String? {
            val c = store.connectors.firstOrNull { it.id == id }
            if (c?.status == "connected") return null
            if (c?.status == "error" && !c.error.isNullOrEmpty()) return c.error
            return t("A página pra entrar abriu no computador onde o Tucano está. Entre por lá: o conector liga sozinho.")
        }
    }
}

/**
 * Signing a connector in from the phone (as the web page's OAuthDialog). On a server with its https
 * address, the service sends the person back to the server, and this closes once the connector is on.
 * Otherwise the service ends on the server's own 127.0.0.1, which the phone can't open: that address
 * is copied from the browser and pasted here (finishConnectorAuth).
 */
@Composable
fun ConnectorSignInSheet(signIn: ConnectorSignIn, onDismiss: () -> Unit) {
    val store = LocalStore.current
    val context = LocalContext.current
    val success = rememberYouSuccess()
    var pasted by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val c = store.connectors.firstOrNull { it.id == signIn.id }
    val panel = Theme.panel

    // The service sends the person back to the server itself: its https address, not 127.0.0.1.
    val automatic = remember(signIn.url) {
        val redirect = runCatching { Uri.parse(signIn.url).getQueryParameter("redirect_uri") }.getOrNull()
        val host = redirect?.let { runCatching { Uri.parse(it).host }.getOrNull() }
        host != null && host !in listOf("127.0.0.1", "localhost", "::1", "[::1]")
    }

    // Connected some other way (the server got the answer itself): nothing left to paste.
    var lastStatus by remember { mutableStateOf(c?.status) }
    LaunchedEffect(c?.status) {
        val now = c?.status
        if (now == lastStatus) return@LaunchedEffect
        lastStatus = now
        if (now == "connected") { success(); onDismiss() }
    }

    fun finish() {
        busy = true
        error = null
        store.launch {
            try {
                if (store.request("finishConnectorAuth", mapOf("url" to js(pasted.trim()))) == JSON.Bool(true)) {
                    success()
                    onDismiss()
                } else {
                    error = t("Esse pedido de autorização expirou. Feche e toque em Entrar de novo.")
                }
            } catch (e: Exception) { error = e.youWords } finally { busy = false }
        }
    }

    Sheet(
        onDismiss = onDismiss,
        title = t("Conectar %@", c?.name ?: t("o conector")),
        confirm = if (automatic) null else t("Concluir"),
        confirmEnabled = pasted.isNotBlank(),
        busy = busy,
        dismissable = !busy,
        onCancel = { if (!busy) onDismiss() },
        onConfirm = { finish() },
    ) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(bottom = 24.dp)) {
            YouSection {
                YouText(t("1. Abra a página de autorização e permita o acesso."), color = Theme.text)
                YouDivider()
                YouAction(t("Abrir a página de autorização"), Icons.Language) {
                    // The browser itself when the address has to be copied: its bar shows it whole.
                    if (automatic) youOpenInApp(context, signIn.url, panel) else youOpenOutside(context, signIn.url)
                }
            }
            if (automatic) {
                YouSection { YouText(t("2. Depois de permitir, volte pra cá: o Tucano conecta sozinho e esta tela fecha."), color = Theme.text) }
            } else {
                YouSection(
                    header = t("2. Cole aqui o endereço em que ela terminou"),
                    footer = t("Depois de permitir, o navegador vai pra um endereço que começa com http://127.0.0.1 e diz que não consegue abrir a página. É normal: o Tucano está no servidor. Toque na barra de endereço, copie o endereço inteiro e cole aqui."),
                ) {
                    YouField(
                        "http://127.0.0.1:…/oauth/callback?code=…", pasted, { pasted = it },
                        mono = true, size = 15, singleLine = false, minLines = 2,
                        keyboard = KeyboardType.Uri, capitalization = KeyboardCapitalization.None, autocorrect = false,
                    )
                    YouDivider()
                    YouAction(t("Colar"), Icons.ContentPaste) { youPaste(context)?.let { pasted = it } }
                }
            }
            error?.let { YouSection { YouText(it, color = Theme.danger) } }
        }
    }
}

// MARK: the store

/** The connector store's list, as the Tucano sends it (connectorCatalog). */
private class Catalog(val categories: List<Pair<String, String>>, val entries: List<CatalogItem>, val added: List<String>) {
    companion object {
        fun decode(json: JSON): Catalog {
            val o = json.obj ?: throw IllegalArgumentException("catalog")
            val cats = o["categories"]?.arr?.mapNotNull { c -> c.obj?.let { (it["id"]?.str ?: return@mapNotNull null) to (it["name"]?.str ?: "") } } ?: throw IllegalArgumentException("categories")
            val entries = o["entries"]?.arr?.map { CatalogItem.decode(it) } ?: throw IllegalArgumentException("entries")
            val added = o["added"]?.arr?.mapNotNull { it.str } ?: emptyList()
            return Catalog(cats, entries, added)
        }
    }
}

private data class CatalogField(val id: String, val label: String, val placeholder: String, val hint: String?, val secret: Boolean?)

private data class CatalogItem(
    val id: String,
    val name: String,
    val category: String,
    val about: String,
    val auth: String,
    val fields: List<CatalogField>?,
    val app: String?,
    val warning: String?,
    val runs: String?,
) {
    companion object {
        fun decode(json: JSON): CatalogItem {
            val o = json.obj ?: throw IllegalArgumentException("entry")
            fun need(k: String) = o[k]?.str ?: throw IllegalArgumentException(k)
            return CatalogItem(
                id = need("id"), name = need("name"), category = need("category"), about = need("about"), auth = need("auth"),
                fields = o["fields"]?.arr?.map { f ->
                    val fo = f.obj ?: throw IllegalArgumentException("field")
                    CatalogField(fo["id"]?.str ?: "", fo["label"]?.str ?: "", fo["placeholder"]?.str ?: "", fo["hint"]?.str, fo["secret"]?.bool)
                },
                app = o["app"]?.str, warning = o["warning"]?.str, runs = o["runs"]?.str,
            )
        }
    }
}

private class OwnAppGuide(
    val title: String,
    val lead: String,
    val steps: List<Triple<String, String?, String?>>, // text, link, linkText
    val idLabel: String,
    val idPlaceholder: String,
    val secretLabel: String,
    val secretPlaceholder: String,
    val notes: List<String>,
) {
    companion object {
        fun decode(json: JSON): OwnAppGuide {
            val o = json.obj ?: throw IllegalArgumentException("guide")
            fun s(k: String) = o[k]?.str ?: ""
            return OwnAppGuide(
                s("title"), s("lead"),
                o["steps"]?.arr?.map { st -> st.obj.let { Triple(it?.get("text")?.str ?: "", it?.get("link")?.str, it?.get("linkText")?.str) } } ?: emptyList(),
                s("idLabel"), s("idPlaceholder"), s("secretLabel"), s("secretPlaceholder"),
                o["notes"]?.arr?.mapNotNull { it.str } ?: emptyList(),
            )
        }
    }
}

private fun fold(s: String): String = Normalizer.normalize(s, Normalizer.Form.NFD).replace(Regex("\\p{Mn}+"), "").lowercase()

/**
 * The connector store, as on the computer: Gmail, Agenda, Notion, Linear… found by name or by what
 * they do, and connected with a tap: the service's own sign-in opens here (in a Custom Tab). The
 * list comes from the Tucano (connectorCatalog), so it's always the one it can connect. (ConnectorStore.swift)
 */
@Composable
fun ConnectorStoreSheet(onDismiss: () -> Unit) {
    val store = LocalStore.current
    val success = rememberYouSuccess()
    var catalog by remember { mutableStateOf<Catalog?>(null) }
    var failed by remember { mutableStateOf(false) } // an older Tucano, without the store
    var offline by remember { mutableStateOf<String?>(null) } // the store wasn't reached: not the same as no store
    var query by remember { mutableStateOf("") }
    var setup by remember { mutableStateOf<CatalogItem?>(null) } // asks something (or says something) first
    var ownApp by remember { mutableStateOf<CatalogItem?>(null) } // needs the person's Google or Slack app first
    var busy by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var info by remember { mutableStateOf<String?>(null) }
    var signingIn by remember { mutableStateOf<ConnectorSignIn?>(null) }
    var byAddress by remember { mutableStateOf(false) }

    suspend fun load() {
        offline = null
        try {
            val r = store.request("connectorCatalog")
            if (r == null || r == JSON.Null) { failed = true; return }
            catalog = Catalog.decode(r)
        } catch (e: Refusal) {
            if (e.offline) { if (catalog == null) offline = e.why } else failed = true
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            failed = true
        }
    }

    /** The service's page to sign in, here; on a Tucano on a computer it opens there instead. True when the page is up. */
    suspend fun signIn(id: String): Boolean {
        error = null
        info = null
        busy = id
        try {
            val page = store.authorizeConnector(id)
            if (page != null) { signingIn = ConnectorSignIn(id, page); return true }
            info = ConnectorSignIn.noPage(store, id)
        } catch (e: Exception) {
            error = t("Não consegui abrir a página pra entrar. %@", e.youWords)
        } finally { busy = null }
        return false
    }

    /** Added: a service that signs in with its account opens its page here. */
    suspend fun connected(item: CatalogItem, id: String?) {
        success()
        if (item.auth == "oauth" && id != null && signIn(id)) return
        load()
    }

    /** Straight in when nothing is asked; else the person's app first (Google, Slack), or the form. */
    suspend fun connect(item: CatalogItem, skipApp: Boolean = false) {
        error = null
        info = null
        val provider = item.app
        if (provider != null && !skipApp) {
            val has = runCatching { store.request("ownApp", mapOf("provider" to js(provider))) }.getOrNull()?.obj?.get("clientId")?.plain
            if (has == null) { ownApp = item; return }
        }
        if (!item.fields.isNullOrEmpty() || item.warning != null || item.runs != null) { setup = item; return }
        busy = item.id
        try {
            val id = store.request("addCatalogConnector", mapOf("id" to js(item.id)))?.plain
            busy = null
            connected(item, id)
        } catch (e: Exception) { error = e.youWords } finally { busy = null }
    }

    LaunchedEffect(Unit) { load() }

    Sheet(onDismiss = onDismiss, title = t("Conectar um serviço"), cancel = null, confirm = "OK", onConfirm = onDismiss) {
        YouSearchField(t("Buscar: Gmail, agenda, tarefas…"), query, { query = it }, Modifier.padding(horizontal = 16.dp, vertical = 6.dp))
        Box(Modifier.fillMaxSize()) {
            val cat = catalog
            YouList {
                error?.let { e -> youSection { YouText(e, color = Theme.danger) } }
                info?.let { i -> youSection { YouText(i) } }
                if (cat != null) {
                    val words = fold(query).split(" ").filter { it.isNotEmpty() }
                    val found = if (words.isEmpty()) cat.entries else cat.entries.filter { e ->
                        val catName = cat.categories.firstOrNull { it.first == e.category }?.second ?: ""
                        val text = fold("${e.name} ${e.about} $catName")
                        words.all { text.contains(it) }
                    }
                    for ((catId, catName) in cat.categories) {
                        val items = found.filter { it.category == catId }
                        if (items.isNotEmpty()) youSection(header = catName, key = "cat:$catId") {
                            YouRows(items) { item ->
                                CatalogRow(store, item, cat.added.contains(item.id), busy) { mine, unsigned ->
                                    store.launch { if (mine != null && unsigned) signIn(mine.id) else connect(item) }
                                }
                            }
                        }
                    }
                    if (found.isEmpty()) item {
                        YouUnavailable(t("Nada encontrado pra “%@”.", query), Icons.Search, modifier = Modifier.padding(top = 20.dp))
                    }
                    youSection(footer = t("Um servidor MCP que não está na loja: o endereço dele e como entra.")) {
                        YouAction(t("Outro serviço, pelo endereço"), Icons.Link) { byAddress = true }
                    }
                }
            }
            if (cat == null) {
                val off = offline
                when {
                    off != null -> YouUnavailable(t("Não consegui abrir a loja"), Icons.WifiOff, off, t("Tentar de novo"), { store.launch { load() } }, Modifier.align(Alignment.Center))
                    failed -> YouUnavailable(t("Sem loja neste Tucano"), Icons.Extension, t("Ele é de uma versão anterior. Dá pra adicionar pelo endereço."), t("Adicionar pelo endereço"), { byAddress = true }, Modifier.align(Alignment.Center))
                    else -> YouLoading()
                }
            }
        }
    }

    setup?.let { item ->
        CatalogSetupSheet(item, onDismiss = { setup = null }) { id ->
            setup = null
            store.launch { connected(item, id) }
        }
    }
    ownApp?.let { item ->
        OwnAppSheet(item.app ?: "google", onDismiss = { ownApp = null }) {
            ownApp = null
            store.launch { connect(item, skipApp = true) }
        }
    }
    signingIn?.let { s -> ConnectorSignInSheet(s, onDismiss = { signingIn = null; store.launch { load() } }) }
    if (byAddress) AddConnectorSheet(onDismiss = { byAddress = false })
}

@Composable
private fun CatalogRow(store: Store, item: CatalogItem, added: Boolean, busy: String?, tap: (Connector?, Boolean) -> Unit) {
    // Added, but not signed in yet (the sign-in was left halfway): it says so, and a tap signs in.
    val mine = if (added) store.connectors.firstOrNull { it.name == item.name } else null
    val unsigned = mine?.status == "needs_auth"
    val hint = if (unsigned) t("Precisa entrar") else if (added) t("Já conectado") else item.about
    YouRow(
        onClick = { tap(mine, unsigned) },
        enabled = !(added && !unsigned) && busy == null,
        modifier = Modifier.semantics { stateDescription = hint },
    ) {
        CatalogMark(item.name, item.category)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(item.name, style = body(16, FontWeight.Medium), color = Theme.text)
            Text(item.about, style = body(12), color = Theme.text3, maxLines = 2)
        }
        when {
            busy == item.id || (mine != null && busy == mine.id) -> YouSpinner(size = 18)
            unsigned -> Text(t("Entrar"), style = body(12, FontWeight.SemiBold), color = Theme.warn)
            added -> Icon(Icons.CheckCircle, t("Conectado"), tint = Theme.good)
            else -> Text(t("Conectar"), style = body(12, FontWeight.SemiBold), color = Theme.actionText)
        }
    }
}

/** A service's mark: its initial, in a color of its kind. */
@Composable
private fun CatalogMark(name: String, category: String) {
    val color = when (category) {
        "google" -> Theme.agent("sky")
        "dev" -> Theme.agent("indigo")
        "work" -> Theme.agent("amber")
        "business" -> Theme.agent("teal")
        "design" -> Theme.agent("rose")
        "research" -> Theme.agent("violet")
        "finance" -> Theme.agent("green")
        else -> Theme.accent
    }
    Box(Modifier.size(36.dp).background(color.copy(alpha = 0.13f), RoundedCornerShape(10.dp)).clearAndSetSemantics { }, contentAlignment = Alignment.Center) {
        Text(name.take(1), style = display(17, FontWeight.Bold), color = color)
    }
}

/** A search field on its soft capsule, with a way to clear it. */
@Composable
internal fun YouSearchField(placeholder: String, value: String, onChange: (String) -> Unit, modifier: Modifier = Modifier) {
    val clear = t("Limpar a busca")
    Row(
        modifier.fillMaxWidth().heightIn(min = 44.dp).clip(CircleShape).background(Theme.sunk).padding(start = 14.dp, end = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Icon(Icons.Search, null, tint = Theme.text3, modifier = Modifier.size(18.dp))
        BasicTextField(
            value = value,
            onValueChange = onChange,
            singleLine = true,
            textStyle = body(16).copy(color = Theme.text),
            cursorBrush = androidx.compose.ui.graphics.SolidColor(Theme.action),
            keyboardOptions = KeyboardOptions(autoCorrectEnabled = false, imeAction = ImeAction.Search),
            modifier = Modifier.weight(1f),
            decorationBox = { inner ->
                Box(contentAlignment = Alignment.CenterStart) {
                    if (value.isEmpty()) Text(placeholder, style = body(16), color = Theme.text3, maxLines = 1)
                    inner()
                }
            },
        )
        if (value.isNotEmpty()) {
            Box(Modifier.size(32.dp).clip(CircleShape).clickable { onChange("") }.semantics { contentDescription = clear; onClick { onChange(""); true } }, contentAlignment = Alignment.Center) {
                Icon(Icons.Close, null, tint = Theme.text3, modifier = Modifier.size(18.dp))
            }
        }
    }
}

/** What a service asks before connecting (the address of your own instance, a token, an account), and what it warns about. */
@Composable
private fun CatalogSetupSheet(item: CatalogItem, onDismiss: () -> Unit, done: (String?) -> Unit) {
    val store = LocalStore.current
    val values = remember { mutableStateMapOf<String, String>() }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val fields = item.fields ?: emptyList()
    Sheet(
        onDismiss = onDismiss,
        title = item.name,
        confirm = if (item.warning != null) t("Entendi, conectar") else t("Conectar"),
        confirmEnabled = !busy && fields.none { (values[it.id] ?: "").isBlank() },
        busy = busy,
        onConfirm = {
            busy = true
            store.launch {
                try {
                    val id = store.request("addCatalogConnector", mapOf("id" to js(item.id), "values" to jsObj(values.mapValues { js(it.value) })))?.plain
                    done(id)
                } catch (e: Exception) { error = e.youWords } finally { busy = false }
            }
        },
    ) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(bottom = 24.dp)) {
            YouSection { YouText(item.about) }
            item.warning?.let { w ->
                YouSection(header = t("Seus dados passam por terceiros")) {
                    YouRow {
                        Icon(Icons.Language, null, tint = Theme.accent, modifier = Modifier.size(20.dp))
                        Text(w, style = body(15), color = Theme.text, modifier = Modifier.weight(1f))
                    }
                }
            }
            item.runs?.let { r -> YouSection(footer = t("Roda o servidor oficial do serviço no seu Tucano.")) { YouText(r, color = Theme.text, mono = true) } }
            for (f in fields) {
                YouSection(header = f.label, footer = f.hint) {
                    YouField(f.placeholder, values[f.id] ?: "", { values[f.id] = it }, secret = f.secret == true, capitalization = KeyboardCapitalization.None, autocorrect = false)
                }
            }
            error?.let { YouSection { YouText(it, color = Theme.danger) } }
        }
    }
}

/**
 * The person's own Google or Slack app, step by step (the Tucano's ownAppGuide): Google and Slack
 * sign in only apps registered with them. Made once, it serves all of that provider's connectors.
 */
@Composable
private fun OwnAppSheet(provider: String, onDismiss: () -> Unit, saved: () -> Unit) {
    val store = LocalStore.current
    val context = LocalContext.current
    var guide by remember { mutableStateOf<OwnAppGuide?>(null) }
    var clientId by remember { mutableStateOf("") }
    var secret by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val panel = Theme.panel
    LaunchedEffect(provider) {
        try {
            val o = store.request("ownAppGuide", mapOf("provider" to js(provider)))?.obj ?: return@LaunchedEffect
            guide = o["guide"]?.let { OwnAppGuide.decode(it) }
            clientId = o["clientId"]?.plain ?: ""
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            error = e.youWords
        }
    }
    Sheet(
        onDismiss = onDismiss,
        title = guide?.title ?: "",
        confirm = t("Salvar e conectar"),
        confirmEnabled = !busy && clientId.isNotBlank() && secret.isNotBlank(),
        busy = busy,
        onConfirm = {
            busy = true
            store.launch {
                try {
                    store.request("setOwnApp", mapOf("provider" to js(provider), "clientId" to js(clientId), "clientSecret" to js(secret)))
                    saved()
                } catch (e: Exception) { error = e.youWords } finally { busy = false }
            }
        },
    ) {
        val g = guide
        if (g == null) {
            if (error == null) YouLoading(Modifier.heightIn(min = 200.dp)) else error?.let { YouErrorLine(it) }
            return@Sheet
        }
        Column(Modifier.verticalScroll(rememberScrollState()).padding(bottom = 24.dp)) {
            YouSection { YouText(g.lead) }
            YouSection {
                g.steps.forEachIndexed { i, (text, link, linkText) ->
                    if (i > 0) YouDivider()
                    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("${i + 1}", style = body(12, FontWeight.Bold), color = Theme.actionText, modifier = Modifier.width(18.dp).padding(top = 2.dp))
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            if (link != null && linkText != null) {
                                Text(linkText, style = body(15, FontWeight.SemiBold), color = Theme.actionText, modifier = Modifier.clickable { youOpenInApp(context, link, panel) })
                            }
                            Text(text.trim(':', ',', ' ').replaceFirstChar { it.uppercase() }, style = body(15), color = Theme.text)
                        }
                    }
                }
            }
            YouSection(header = g.idLabel) {
                YouField(g.idPlaceholder, clientId, { clientId = it }, capitalization = KeyboardCapitalization.None, autocorrect = false)
            }
            YouSection(header = g.secretLabel) {
                YouField(g.secretPlaceholder.ifEmpty { g.secretLabel }, secret, { secret = it }, secret = true)
            }
            for (n in g.notes) Text(n, style = body(13), color = Theme.text3, modifier = Modifier.padding(horizontal = 24.dp, vertical = 4.dp))
            error?.let { YouSection { YouText(it, color = Theme.danger) } }
        }
    }
}
