package sh.tucano.android.screens

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.automirrored.rounded.KeyboardReturn
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.ArrowDownward
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.AutoFixHigh
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.Extension
import androidx.compose.material.icons.rounded.FolderZip
import androidx.compose.material.icons.rounded.Language
import androidx.compose.material.icons.rounded.LinkOff
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Save
import androidx.compose.material.icons.rounded.Upload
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import sh.tucano.android.app.LocalNav
import sh.tucano.android.app.LocalStore
import sh.tucano.android.app.js
import sh.tucano.android.app.jsArr
import sh.tucano.android.app.jsNull
import sh.tucano.android.app.obj
import sh.tucano.android.ui.BigButton
import sh.tucano.android.ui.Confirm
import sh.tucano.android.ui.Icons
import sh.tucano.android.ui.LocalDark
import sh.tucano.android.ui.Pill
import sh.tucano.android.ui.PillButton
import sh.tucano.android.ui.Screen
import sh.tucano.android.ui.Sheet
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.body
import sh.tucano.android.ui.t
import sh.tucano.core.Account
import sh.tucano.core.EngineStatus
import sh.tucano.core.HarnessMcp
import sh.tucano.core.JSON
import sh.tucano.core.LocalSkill
import sh.tucano.core.LoginScreen
import sh.tucano.core.list

private val engineNames = mapOf("claude" to "Claude Code", "codex" to "Codex", "opencode" to "OpenCode", "pi" to "Pi", "gemini" to "Gemini", "cursor" to "Cursor", "grok" to "Grok", "antigravity" to "Antigravity CLI", "cline" to "Cline CLI", "hermes" to "Hermes")
private val testModel = mapOf("claude" to "sonnet", "codex" to "gpt-5.6-luna")

/**
 * What the agents run on (Claude Code, Codex…), their logins, and the services the Tucano talks to:
 * GitHub, Telegram, Jev. Plus the team as a file, and a backup. (Advanced.swift)
 */
@Composable
fun AdvancedScreen() {
    val store = LocalStore.current
    val nav = LocalNav.current
    val context = LocalContext.current
    var command by remember { mutableStateOf<String?>(null) } // a command to run on the server, shown to copy
    var signingIn by remember { mutableStateOf<LoginScreen?>(null) } // a sign-in in the server's own terminal, shown here
    var testing by remember { mutableStateOf<String?>(null) }
    val tested = remember { mutableStateMapOf<String, String>() }
    var addingAccount by remember { mutableStateOf(false) }
    var token by remember { mutableStateOf<String?>(null) } // the kind whose token is asked
    var removingAccount by remember { mutableStateOf<Account?>(null) } // asked first
    var disconnecting by remember { mutableStateOf<Pair<String, String>?>(null) } // kind, name: asked first

    fun load(data: ByteArray, send: suspend (ByteArray) -> String?) {
        store.launch {
            try { store.notice = send(data) ?: t("Importado") } catch (e: Exception) { store.problem = e.youWords }
        }
    }
    val importing = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        uri ?: return@rememberLauncherForActivityResult
        val picked = youReadPicked(context, uri) ?: run { store.problem = t("Não consegui ler o arquivo."); return@rememberLauncherForActivityResult }
        load(picked.second) { data -> store.request("importTeam", mapOf("text" to js(data.decodeToString())))?.plain }
    }
    val importingZip = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        uri ?: return@rememberLauncherForActivityResult
        val picked = youReadPicked(context, uri) ?: run { store.problem = t("Não consegui ler o arquivo."); return@rememberLauncherForActivityResult }
        load(picked.second) { data -> store.request("importAgents", mapOf("data" to js(android.util.Base64.encodeToString(data, android.util.Base64.NO_WRAP))))?.plain }
    }

    /** A sign-in: on a server it runs in its own terminal and shows here (LoginSheet); else a command to run there. */
    fun signIn(method: String, params: Map<String, JSON>) {
        store.launch {
            try {
                val o = store.request(method, params)?.obj ?: return@launch
                val s = o["screen"]?.let { runCatching { it.decode(LoginScreen) }.getOrNull() }
                if (s != null) { signingIn = s; return@launch }
                if (o["opened"] != JSON.Bool(true)) command = o["command"]?.plain
            } catch (e: Exception) { store.problem = e.youWords }
        }
    }

    fun test(id: String, model: String) {
        testing = id
        store.launch {
            try {
                val o = store.request("testEngine", mapOf("model" to js(model)))?.obj ?: return@launch
                val message = o["message"]?.plain ?: ""
                tested[id] = if (o["ok"] == JSON.Bool(true)) t("Funcionou: %@", message) else t("Falhou: %@", message)
            } catch (e: Exception) {
                tested[id] = e.youWords
            } finally { testing = null }
        }
    }

    fun disconnect(kind: String) {
        store.launch {
            try {
                when (kind) {
                    "github" -> store.request("setGithubToken", mapOf("token" to jsNull))
                    "telegram" -> { store.request("unpairTelegram"); store.request("setTelegramToken", mapOf("token" to jsNull)) }
                    else -> store.request("setJevKey", mapOf("key" to jsNull))
                }
            } catch (e: Exception) { store.problem = t("Não consegui desconectar. %@", e.youWords) }
        }
    }

    val s = store.settings.raw
    Screen(t("Contas e integrações"), onBack = { nav.back() }) {
        YouList {
            if (s["managedLlm"] == JSON.Bool(true)) {
                youSection(header = t("Inteligência artificial")) {
                    YouRow {
                        Icon(Icons.AutoAwesome, null, tint = Theme.accent, modifier = Modifier.size(20.dp))
                        Text(t("A IA já vem com este Tucano: sem login, sem chave e nada pra instalar."), style = body(15), color = Theme.text, modifier = Modifier.weight(1f))
                    }
                }
            } else {
                youSection(header = t("Onde os agentes rodam")) {
                    YouRows(engines(s)) { (id, e) ->
                        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(if (id == "endpoint") t("Endpoint próprio") else engineNames[id] ?: id, style = body(16, FontWeight.SemiBold), color = Theme.text, modifier = Modifier.weight(1f))
                                val ok = e.installed == true && e.loggedIn == true
                                // An endpoint is set up, not installed (an address and a key, in Settings on the computer or in the browser).
                                Pill(if (e.installed != true) (if (id == "endpoint") t("não configurado") else t("não instalado")) else if (e.loggedIn == true) t("conectado") else t("sem login"), if (ok) Theme.good else Theme.warn)
                            }
                            e.account?.let { Text(it, style = body(12), color = Theme.text2) }
                            e.warning?.let { Text(it, style = body(12), color = Theme.warn) }
                            e.version?.let { Text(t("versão %@", it), style = body(11), color = Theme.text3) }
                            tested[id]?.let { Text(it, style = body(12), color = Theme.text2) }
                            if (id == "endpoint" && e.loggedIn != true) Text(t("OpenRouter, OmniRoute, Ollama… sem instalar nada. Configure em Configurações › Modelos, no computador ou no navegador."), style = body(12), color = Theme.text3)
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                if (id == "endpoint") Unit
                                else if (e.installed != true) YouSmallButton(t("Instalar")) { signIn("installEngine", mapOf("engine" to js(id))) }
                                else if (e.loggedIn != true) YouSmallButton(t("Entrar")) { signIn("loginEngine", mapOf("engine" to js(id), "screen" to js(true))) }
                                val m = testModel[id]
                                if (e.installed == true && m != null) YouSmallButton(if (testing == id) t("Testando…") else t("Testar"), enabled = testing == null) { test(id, m) }
                            }
                        }
                    }
                    YouDivider()
                    YouAction(t("Verificar de novo"), Icons.Refresh) { store.launch { store.perform("refreshEngines", failed = t("Não consegui verificar.")) } }
                }
                youSection(header = t("Contas"), footer = t("Outro login do Claude Code ou do Codex (o do trabalho, por exemplo), pra um agente usar.")) {
                    YouRows(accounts(s)) { a ->
                        YouSwipeRow(end = YouSwipe(t("Remover"), Icons.Delete, Theme.danger) { removingAccount = a }) {
                            YouRow {
                                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text(a.name, style = body(15, FontWeight.Medium), color = Theme.text)
                                    Text("${engineNames[a.engine] ?: a.engine} · ${if (a.loggedIn == true) (a.detail ?: t("conectada")) else t("sem login")}", style = body(12), color = Theme.text3)
                                }
                                if (a.loggedIn != true) YouSmallButton(t("Entrar")) { signIn("loginAccount", mapOf("id" to js(a.id), "screen" to js(true))) }
                            }
                        }
                    }
                    if (accounts(s).isNotEmpty()) YouDivider()
                    YouAction(t("Adicionar conta"), Icons.Add) { addingAccount = true }
                }
            }
            youSection(header = t("Integrações")) {
                IntegrationRow("GitHub", github(s), onConnect = { token = "github" }, onDisconnect = { disconnecting = "github" to "GitHub" })
                YouDivider()
                IntegrationRow("Telegram", telegram(s), onConnect = { token = "telegram" }, onDisconnect = { disconnecting = "telegram" to "Telegram" })
                s["telegram"]?.obj?.get("code")?.plain?.let { code ->
                    SelectionContainer { YouText(t("Pra parear, mande /start %@ pro bot.", code), size = 12) }
                }
                YouDivider()
                IntegrationRow("Jev (TypeSafe)", if (s["jevKey"] == JSON.Bool(true)) t("chave salva") else null, onConnect = { token = "jev" }, onDisconnect = { disconnecting = "jev" to "Jev (TypeSafe)" })
            }
            youSection(header = t("Time e backup")) {
                YouAction(t("Exportar o time"), Icons.Upload) {
                    store.launch {
                        try {
                            val text = store.request("exportTeam")?.plain ?: ""
                            shareFiles(context, listOf(youSharedFile(context, t("time-tucano.md"), text)))
                        } catch (e: Exception) { store.problem = e.youWords }
                    }
                }
                YouDivider()
                YouAction(t("Importar um time (Markdown)"), Icons.Download) { importing.launch(arrayOf("text/markdown", "text/plain", "text/*", "application/octet-stream")) }
                YouDivider()
                YouAction(t("Importar agentes de outro app (.zip)"), Icons.FolderZip) { importingZip.launch(arrayOf("application/zip", "application/x-zip-compressed")) }
                YouDivider()
                YouAction(t("Fazer backup agora"), Icons.Save) {
                    store.launch {
                        try {
                            val at = store.request("backupNow")?.plain ?: ""
                            store.notice = if (at.isEmpty()) t("Backup feito") else t("Backup feito em %@", at)
                        } catch (e: Exception) { store.problem = e.youWords }
                    }
                }
            }
        }
    }

    command?.let { c ->
        Confirm(
            title = t("Rode no servidor"),
            message = t("O servidor não tem tela: rode este comando no terminal dele (ssh) e volte aqui.\n\n%@", c),
            action = t("Copiar comando"),
            cancel = "OK",
            onDismiss = { command = null },
            onConfirm = { youCopy(context, c) },
        )
    }
    removingAccount?.let { a ->
        Confirm(
            title = t("Remover a conta %@?", a.name),
            message = t("Os agentes que usam essa conta voltam pra conta principal."),
            action = t("Remover"),
            destructive = true,
            onDismiss = { removingAccount = null },
            onConfirm = { store.launch { store.perform("removeAccount", mapOf("id" to js(a.id)), failed = t("Não consegui remover.")) } },
        )
    }
    disconnecting?.let { (kind, name) ->
        Confirm(
            title = t("Desconectar %@?", name),
            message = t("O token salvo é apagado. Pra conectar de novo, cole outro."),
            action = t("Desconectar"),
            destructive = true,
            onDismiss = { disconnecting = null },
            onConfirm = { disconnect(kind) },
        )
    }
    if (addingAccount) AddAccountSheet(onDismiss = { addingAccount = false })
    signingIn?.let { sc -> LoginSheet(screen = sc, name = engineNames[sc.engine] ?: sc.engine, onDismiss = { signingIn = null }) }
    token?.let { k -> TokenSheet(kind = k, onDismiss = { token = null }) }
}

/** A service the Tucano talks to: its state, connect or change; swiped, disconnect. */
@Composable
private fun IntegrationRow(name: String, state: String?, onConnect: () -> Unit, onDisconnect: () -> Unit) {
    YouSwipeRow(end = if (state != null) YouSwipe(t("Desconectar"), Icons.LinkOff, Theme.danger, onDisconnect) else null) {
        YouRow {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(name, style = body(15, FontWeight.Medium), color = Theme.text)
                Text(state ?: t("não conectado"), style = body(12), color = if (state == null) Theme.text3 else Theme.text2)
            }
            YouSmallButton(if (state == null) t("Conectar") else t("Trocar"), onClick = onConnect)
        }
    }
}

private fun github(s: Map<String, JSON>): String? {
    val o = s["github"]?.obj ?: return null
    return o["user"]?.plain?.let { "@$it" } ?: o["error"]?.plain
}

private fun telegram(s: Map<String, JSON>): String? {
    val o = s["telegram"]?.obj ?: return null
    return o["chat"]?.plain?.let { t("com %@", it) } ?: o["bot"]?.plain?.let { t("%@, falta parear", it) }
}

private fun engines(s: Map<String, JSON>): List<Pair<String, EngineStatus>> {
    val o = s["engines"]?.obj ?: return emptyList()
    val order = listOf("claude", "codex", "opencode", "pi", "gemini", "cursor", "grok")
    return o.mapNotNull { (k, v) -> runCatching { v.decode(EngineStatus) }.getOrNull()?.let { k to it } }
        .sortedBy { order.indexOf(it.first).let { i -> if (i < 0) 9 else i } }
}

private fun accounts(s: Map<String, JSON>): List<Account> = s["accounts"]?.let { runCatching { it.decode(Account.list) }.getOrNull() } ?: emptyList()

/** Another login of Claude Code or Codex. Closes once the server added it; a refusal or no connection shows here. */
@Composable
fun AddAccountSheet(onDismiss: () -> Unit) {
    val store = LocalStore.current
    var engine by remember { mutableStateOf("claude") }
    var name by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    Sheet(
        onDismiss = onDismiss,
        title = t("Nova conta"),
        confirm = t("Adicionar"),
        confirmEnabled = name.isNotBlank(),
        busy = busy,
        dismissable = !busy,
        onCancel = { if (!busy) onDismiss() },
        onConfirm = {
            busy = true
            error = null
            store.launch {
                try {
                    store.request("addAccount", mapOf("engine" to js(engine), "name" to js(name)))
                    onDismiss()
                } catch (e: Exception) {
                    error = t("Não consegui adicionar. %@", e.youWords)
                } finally { busy = false }
            }
        },
    ) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(bottom = 24.dp)) {
            YouSection {
                YouPicker(t("De"), listOf("claude" to "Claude Code", "codex" to "Codex"), engine) { engine = it }
                YouDivider()
                YouField(t("Nome (ex.: Trabalho)"), name, { name = it }, capitalization = KeyboardCapitalization.Words)
            }
            error?.let { YouErrorLine(it) }
        }
    }
}

/** A token for GitHub, Telegram's bot or Jev: checked by the service before it's kept. */
@Composable
fun TokenSheet(kind: String, onDismiss: () -> Unit) {
    val store = LocalStore.current
    val success = rememberYouSuccess()
    var value by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    val help = when (kind) {
        "github" -> t("Com ele o Tucano faz push e abre PRs. Use um token com acesso aos repositórios que o time mexe.")
        "telegram" -> t("Crie um bot com o @BotFather e cole o token. Depois mande /start com o código que aparece.")
        else -> t("A chave da TypeSafe, pro Jev rotear e achar o que clicar.")
    }
    Sheet(
        onDismiss = onDismiss,
        title = if (kind == "github") "GitHub" else if (kind == "telegram") "Telegram" else "Jev",
        confirm = t("Salvar"),
        confirmEnabled = value.isNotEmpty() && !busy,
        busy = busy,
        onConfirm = {
            busy = true
            store.launch {
                try {
                    when (kind) {
                        "github" -> store.request("setGithubToken", mapOf("token" to js(value)))
                        "telegram" -> store.request("setTelegramToken", mapOf("token" to js(value)))
                        else -> store.request("setJevKey", mapOf("key" to js(value)))
                    }
                    success()
                    onDismiss()
                } catch (e: Exception) { error = e.youWords } finally { busy = false }
            }
        },
    ) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(bottom = 24.dp)) {
            YouSection(footer = help) {
                YouField(
                    if (kind == "telegram") t("Token do bot (do @BotFather)") else if (kind == "github") t("Token do GitHub") else t("Chave da TypeSafe"),
                    value, { value = it }, secret = true,
                )
            }
            error?.let { YouErrorLine(it) }
        }
    }
}

/** The server's own Claude Code and Codex skills, to link: the agents read them from there. */
@Composable
fun LocalSkillsSheet(onDismiss: () -> Unit) {
    val store = LocalStore.current
    var list by remember { mutableStateOf<List<LocalSkill>?>(null) }
    var linking by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) } // shown here, inside the sheet
    suspend fun load() {
        try { list = store.request("localSkills", emptyMap(), LocalSkill.list); error = null } catch (e: Exception) { error = e.youWords }
    }
    LaunchedEffect(Unit) { load() }
    Sheet(onDismiss = onDismiss, title = t("Do Claude Code e Codex"), cancel = null, confirm = t("Pronto"), onConfirm = onDismiss) {
        Box(Modifier.fillMaxSize()) {
            YouList(refresh = { load() }) {
                error?.let { e -> youSection { YouErrorLine(e) } }
                val items = list ?: emptyList()
                if (items.isNotEmpty()) youSection {
                    YouRows(items) { sk ->
                        val linked = store.skills.any { it.source == sk.source }
                        YouRow {
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(sk.name, style = body(15, FontWeight.SemiBold).copy(fontFamily = FontFamily.Monospace), color = Theme.text)
                                Text(sk.description ?: "", style = body(12), color = Theme.text2, maxLines = 2)
                                Text(sk.origin ?: "", style = body(11), color = Theme.text3)
                            }
                            when {
                                linked -> Icon(Icons.Check, t("Ligada"), tint = Theme.good)
                                linking == sk.source -> YouSpinner(size = 18)
                                else -> YouSmallButton(t("Ligar"), enabled = linking == null) {
                                    linking = sk.source
                                    store.launch {
                                        try {
                                            store.request("linkSkill", mapOf("source" to js(sk.source), "agents" to jsArr(emptyList())))
                                            error = null
                                        } catch (e: Exception) {
                                            error = t("Não consegui ligar %@. %@", sk.name, e.youWords)
                                        } finally { linking = null }
                                    }
                                }
                            }
                        }
                    }
                }
            }
            if (list == null && error == null) YouLoading()
            else if (list?.isEmpty() == true) YouUnavailable(t("Nenhuma skill no servidor"), Icons.AutoFixHigh, modifier = Modifier.align(Alignment.Center))
        }
    }
}

/** The MCP servers set up in the server's Claude Code, Codex or OpenCode, to bring in as connectors. */
@Composable
fun HarnessMcpsSheet(onDismiss: () -> Unit) {
    val store = LocalStore.current
    var list by remember { mutableStateOf<List<HarnessMcp>?>(null) }
    var bringing by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) } // shown here, inside the sheet
    suspend fun load() {
        try { list = store.request("harnessMcps", emptyMap(), HarnessMcp.list); error = null } catch (e: Exception) { error = e.youWords }
    }
    LaunchedEffect(Unit) { load() }
    Sheet(onDismiss = onDismiss, title = t("Do Claude Code e Codex"), cancel = null, confirm = t("Pronto"), onConfirm = onDismiss) {
        Box(Modifier.fillMaxSize()) {
            YouList(refresh = { load() }) {
                error?.let { e -> youSection { YouErrorLine(e) } }
                val items = list ?: emptyList()
                if (items.isNotEmpty()) youSection {
                    YouRows(items) { m ->
                        YouRow {
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(m.name, style = body(15, FontWeight.SemiBold), color = Theme.text)
                                Text(m.address ?: "", style = body(12).copy(fontFamily = FontFamily.Monospace), color = Theme.text3, maxLines = 1)
                                m.missing?.takeIf { it.isNotEmpty() }?.let { Text(t("Precisa de: %@", it.joinToString(", ")), style = body(11), color = Theme.warn) }
                            }
                            when {
                                m.added == true -> Icon(Icons.Check, t("Trazido"), tint = Theme.good)
                                bringing == m.key -> YouSpinner(size = 18)
                                else -> YouSmallButton(t("Trazer"), enabled = bringing == null) {
                                    bringing = m.key
                                    store.launch {
                                        try {
                                            store.request("importHarnessMcp", mapOf("key" to js(m.key)))
                                            error = null
                                            load()
                                        } catch (e: Exception) {
                                            error = t("Não consegui trazer %@. %@", m.name, e.youWords)
                                        } finally { bringing = null }
                                    }
                                }
                            }
                        }
                    }
                }
            }
            if (list == null && error == null) YouLoading()
            else if (list?.isEmpty() == true) YouUnavailable(t("Nada configurado no servidor"), Icons.Extension, modifier = Modifier.align(Alignment.Center))
        }
    }
}

/**
 * A harness's sign-in on a Tucano server (Claude Code, Codex, Gemini…): the server runs the CLI's
 * own login in a terminal of its own, and this shows its screen, the page to open and the code to
 * type there, and sends back what the person types. (LoginSheet.swift)
 */
@Composable
fun LoginSheet(screen: LoginScreen, name: String, onDismiss: () -> Unit) {
    val store = LocalStore.current
    val context = LocalContext.current
    var sc by remember(screen.id) { mutableStateOf(screen) }
    var text by remember { mutableStateOf("") }
    var copied by remember { mutableStateOf(false) }
    val running = sc.state == "running"
    val accent = Theme.panel

    fun input(p: Map<String, JSON>) {
        val params = p + ("id" to js(sc.id))
        store.launch {
            try {
                store.request("loginInput", params)?.let { now -> runCatching { now.decode(LoginScreen) }.getOrNull()?.let { sc = it } }
            } catch (e: Exception) { store.problem = e.youWords }
        }
    }
    fun send(value: String) {
        val v = value.trim()
        text = ""
        input(if (v.isEmpty()) mapOf("enter" to js(true)) else mapOf("text" to js(v), "enter" to js(true)))
    }
    fun again() {
        val method = if (sc.account == null) "loginEngine" else "loginAccount"
        val params = sc.account?.let { mapOf("id" to js(it), "screen" to js(true)) } ?: mapOf("engine" to js(sc.engine), "screen" to js(true))
        store.launch {
            try {
                val o = store.request(method, params)?.obj ?: return@launch
                val s = o["screen"]?.let { runCatching { it.decode(LoginScreen) }.getOrNull() } ?: return@launch
                copied = false
                sc = s
            } catch (e: Exception) { store.problem = e.youWords }
        }
    }

    // How it goes, every second while it runs; once in, the harnesses are checked again.
    LaunchedEffect(sc.id) {
        while (isActive && sc.state == "running") {
            delay(1000)
            val now = runCatching { store.request("loginScreen")?.decode(LoginScreen) }.getOrNull() ?: continue
            // Another sign-in started (one at a time): this one is over.
            if (now.id != sc.id) { sc = sc.copy(state = "cancelled", error = t("Outro login começou no lugar deste.")); break }
            sc = now
        }
        if (sc.state == "done") store.perform("refreshEngines", failed = t("Não consegui verificar."))
    }

    Sheet(
        onDismiss = onDismiss,
        title = t("Entrar no %@", name),
        cancel = null,
        confirm = if (running) t("Cancelar") else t("Fechar"),
        onConfirm = {
            if (running) store.launch { runCatching { store.request("stopLogin", mapOf("id" to js(sc.id))) } }
            onDismiss()
        },
        dismissable = !running,
        onCancel = { if (!running) onDismiss() },
    ) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp).padding(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            if (sc.state == "done") {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Icon(Icons.CheckCircle, null, tint = Theme.good)
                    Text(t("Pronto: o %@ está conectado.", name), style = body(17, FontWeight.SemiBold), color = Theme.good)
                }
            } else if (running) {
                Text(
                    sc.hint ?: if (sc.code != null) t("Abra a página, entre na sua conta e digite o código abaixo.") else t("Abra a página e entre na sua conta. Se ela mostrar um código no fim, copie e cole aqui embaixo."),
                    style = body(15), color = Theme.text2,
                )
                sc.url?.let { url -> BigButton(t("Abrir a página de login"), icon = Icons.Language) { youOpenInApp(context, url, accent) } }
                sc.code?.let { code ->
                    val label = t("Código %@. Toque para copiar.", code)
                    Row(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Theme.panel)
                            .clickable { youCopy(context, code); copied = true }
                            .semantics(mergeDescendants = true) { contentDescription = label }
                            .padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(code, style = body(22, FontWeight.SemiBold).copy(fontFamily = FontFamily.Monospace), color = Theme.text, modifier = Modifier.weight(1f))
                        Icon(if (copied) Icons.Check else Icons.ContentCopy, null, tint = Theme.actionText, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.size(6.dp))
                        Text(if (copied) t("Copiado") else t("Copiar"), style = body(15), color = Theme.actionText)
                    }
                }
            }

            // The terminal: dark in both looks, as a terminal is.
            val dark = LocalDark.current
            val terminal = if (dark) Theme.raised else Theme.ink
            val ink = if (dark) Theme.text else Theme.onInk
            val screenLabel = t("A tela do login")
            SelectionContainer(Modifier.semantics { contentDescription = screenLabel }) {
                Text(
                    if (sc.lines.isEmpty()) t("Abrindo…") else sc.lines.joinToString("\n"),
                    style = body(11).copy(fontFamily = FontFamily.Monospace),
                    color = ink,
                    modifier = Modifier.fillMaxWidth().background(terminal, RoundedCornerShape(10.dp)).padding(10.dp),
                )
            }

            if (running) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Box(Modifier.weight(1f).clip(RoundedCornerShape(10.dp)).background(Theme.panel)) {
                        YouField(
                            t("Cole o código ou digite aqui"), text, { text = it },
                            mono = true, capitalization = KeyboardCapitalization.None, autocorrect = false,
                            imeAction = ImeAction.Send, onDone = { send(text) },
                        )
                    }
                    YouSmallButton(t("Enviar")) { send(text) }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    KeyButton(Icons.ArrowUpward, t("Para cima"), Modifier.weight(1f)) { input(mapOf("key" to js("up"))) }
                    KeyButton(Icons.ArrowDownward, t("Para baixo"), Modifier.weight(1f)) { input(mapOf("key" to js("down"))) }
                    KeyButton(androidx.compose.material.icons.Icons.AutoMirrored.Rounded.KeyboardReturn, "Enter", Modifier.weight(1f)) { input(mapOf("key" to js("enter"))) }
                    KeyButton(null, "Esc", Modifier.weight(1f)) { input(mapOf("key" to js("esc"))) }
                }
            }

            if (sc.state == "failed" || sc.state == "cancelled") {
                Text(sc.error ?: t("O login foi interrompido."), style = body(15), color = Theme.warn)
                PillButton(t("Tentar de novo"), Icons.Refresh, fill = Theme.action, text = androidx.compose.ui.graphics.Color.White) { again() }
            }
        }
    }
}

/** A key of the terminal's (↑, ↓, Enter, Esc). */
@Composable
private fun KeyButton(icon: androidx.compose.ui.graphics.vector.ImageVector?, label: String, modifier: Modifier, onClick: () -> Unit) {
    Box(
        modifier.heightIn(min = 34.dp).clip(RoundedCornerShape(50)).background(Theme.chip).clickable(onClick = onClick).semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) {
        if (icon != null) Icon(icon, null, tint = Theme.actionText, modifier = Modifier.size(16.dp))
        else Text(label, style = body(13, FontWeight.SemiBold), color = Theme.actionText)
    }
}
