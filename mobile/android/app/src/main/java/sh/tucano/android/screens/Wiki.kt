package sh.tucano.android.screens

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.automirrored.rounded.ListAlt
import androidx.compose.material.icons.automirrored.rounded.Undo
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.ChatBubble
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.CollectionsBookmark
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.EditNote
import androidx.compose.material.icons.rounded.FormatQuote
import androidx.compose.material.icons.rounded.Forum
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.Inbox
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material.icons.automirrored.rounded.ManageSearch
import androidx.compose.material.icons.rounded.MoreHoriz
import androidx.compose.material.icons.rounded.QuestionMark
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Verified
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material.icons.rounded.WifiOff
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import sh.tucano.android.app.LocalNav
import sh.tucano.android.app.LocalStore
import sh.tucano.android.app.Refusal
import sh.tucano.android.app.Route
import sh.tucano.android.app.Store
import sh.tucano.android.app.js
import sh.tucano.android.app.obj
import sh.tucano.android.ui.BarAction
import sh.tucano.android.ui.Confirm
import sh.tucano.android.ui.GroupLabel
import sh.tucano.android.ui.IconTile
import sh.tucano.android.ui.Icons
import sh.tucano.android.ui.MarkdownView
import sh.tucano.android.ui.Pill
import sh.tucano.android.ui.PillButton
import sh.tucano.android.ui.Screen
import sh.tucano.android.ui.Sheet
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.When
import sh.tucano.android.ui.body
import sh.tucano.android.ui.card
import sh.tucano.android.ui.inline
import sh.tucano.android.ui.t
import sh.tucano.android.ui.tp
import sh.tucano.core.WikiChange
import sh.tucano.core.WikiIndex
import sh.tucano.core.WikiOp
import sh.tucano.core.WikiPage
import sh.tucano.core.WikiPageInfo
import sh.tucano.core.WikiReview
import sh.tucano.core.WikiSource
import sh.tucano.core.WikiVersion
import sh.tucano.core.list

// MARK: the wiki (WikiScreens.swift)

/**
 * The team's wiki: what it knows, searchable, by kind. On its own (a pushed screen with its bar), or
 * inside the Time tab (`embedded`: its own search field, and the add button lives by the tab's title,
 * as `WikiAddMenu`).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun WikiScreen(embedded: Boolean = false) {
    val store = LocalStore.current
    val nav = LocalNav.current
    var index by remember { mutableStateOf<WikiIndex?>(null) }
    var hits by remember { mutableStateOf<List<sh.tucano.core.WikiHit>>(emptyList()) }
    var query by remember { mutableStateOf("") }
    var failed by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    suspend fun load() {
        try { index = store.wiki(); failed = false } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            failed = index == null
        }
    }
    LaunchedEffect(query) {
        if (query.isEmpty()) return@LaunchedEffect
        delay(250)
        hits = runCatching { store.wikiSearch(query) }.getOrNull() ?: emptyList()
    }
    LaunchedEffect(store.wikiRevision) { load() }

    val content = @Composable {
        PullToRefreshBox(
            isRefreshing = refreshing,
            onRefresh = { scope.launch { refreshing = true; try { load() } finally { refreshing = false } } },
            modifier = Modifier.fillMaxSize().background(Theme.bg),
        ) {
            LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(start = 20.dp, end = 20.dp, top = if (embedded) 8.dp else 4.dp, bottom = 20.dp)) {
                item { YouSearchField(t("Buscar na wiki"), query, { query = it }, Modifier.padding(bottom = 16.dp)) }
                val i = index
                when {
                    query.isNotEmpty() -> {
                        if (hits.isEmpty()) item {
                            Text(t("Nada na wiki com isso."), style = body(15), color = Theme.text3, modifier = Modifier.fillMaxWidth().padding(top = 30.dp), textAlign = androidx.compose.ui.text.style.TextAlign.Center)
                        } else item { WikiRows(hits.map { it.title to it.snippet }, markdown = true) { nav.open(Route.Wiki(it)) } }
                    }
                    i != null -> {
                        if (i.pending > 0) item {
                            Row(
                                Modifier.fillMaxWidth().padding(bottom = 22.dp).background(Theme.accentSoft, RoundedCornerShape(22.dp)).clickable { nav.open(Route.WikiChanges) }.padding(14.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(12.dp),
                            ) {
                                IconTile(Icons.Inbox, size = 36.dp)
                                Text(tp("%lld mudanças esperando sua aprovação", i.pending), style = body(15, FontWeight.SemiBold), color = Theme.actionText, modifier = Modifier.weight(1f))
                                Icon(Icons.ChevronRight, null, tint = Theme.actionText, modifier = Modifier.size(18.dp))
                            }
                        }
                        for ((kind, pages) in groups(i)) item(key = "kind:$kind") {
                            Column(Modifier.padding(bottom = 22.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                GroupLabel(kind.ifEmpty { t("Páginas") })
                                WikiRows(pages.map { it.title to it.summary }, markdown = false) { nav.open(Route.Wiki(it)) }
                            }
                        }
                        if (i.pages.isEmpty()) item {
                            YouUnavailable(t("A wiki está vazia"), Icons.CollectionsBookmark, t("Conforme você conversa com o time, o que vale guardar vira página aqui."), modifier = Modifier.padding(top = 20.dp))
                        }
                    }
                    failed -> item { YouUnavailable(t("Não consegui abrir a wiki"), Icons.WifiOff, modifier = Modifier.padding(top = 20.dp)) }
                    else -> item { YouLoading(Modifier.padding(top = 40.dp).heightIn(min = 60.dp)) }
                }
            }
        }
    }
    if (embedded) content() else Screen(t("Wiki"), onBack = { nav.back() }, actions = { WikiAddMenu() }) { content() }
}

private fun groups(i: WikiIndex): List<Pair<String, List<WikiPageInfo>>> =
    i.pages.groupBy { it.kind }.map { (k, v) -> k to v.sortedWith(compareBy(String.CASE_INSENSITIVE_ORDER) { it.title }) }.sortedBy { it.first }

/** Pages in a soft card, one under the other: the title, a line of what it says. */
@Composable
private fun WikiRows(pages: List<Pair<String, String>>, markdown: Boolean, open: (String) -> Unit) {
    Column(Modifier.fillMaxWidth().background(Theme.panel, RoundedCornerShape(22.dp)).padding(horizontal = 16.dp, vertical = 4.dp)) {
        pages.forEachIndexed { k, (title, line) ->
            if (k > 0) HorizontalDivider(thickness = 0.5.dp, color = Theme.border)
            Row(Modifier.fillMaxWidth().heightIn(min = 52.dp).clickable { open(title) }.padding(vertical = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    Text(title, style = body(16, FontWeight.SemiBold), color = Theme.text)
                    if (line.isNotEmpty()) {
                        val shown = if (markdown) inline(line, Theme.text2) {} else AnnotatedString(line)
                        Text(shown, style = body(14), color = Theme.text2, maxLines = 2)
                    }
                }
                Icon(Icons.ChevronRight, null, tint = Theme.text3, modifier = Modifier.size(18.dp))
            }
        }
    }
}

/**
 * What to add to the wiki, and its other places: a note, a link or a file for the curator, the
 * changes waiting, the review, the sources, the wiki's model. The "+" round button, or an anchor of
 * the caller's (`anchor` gets the way to open the menu).
 */
@Composable
fun WikiAddMenu(anchor: (@Composable (open: () -> Unit) -> Unit)? = null) {
    val store = LocalStore.current
    val nav = LocalNav.current
    val context = LocalContext.current
    val success = rememberYouSuccess()
    var open by remember { mutableStateOf(false) }
    var adding by remember { mutableStateOf<String?>(null) } // note, link
    val file = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        uri ?: return@rememberLauncherForActivityResult
        val (name, data) = youReadPicked(context, uri) ?: return@rememberLauncherForActivityResult
        store.launch {
            try {
                store.request("wikiAddFile", mapOf("name" to js(name), "data" to js(android.util.Base64.encodeToString(data, android.util.Base64.NO_WRAP))))
                success()
            } catch (e: Exception) { store.problem = e.youWords }
        }
    }
    Box {
        if (anchor != null) anchor { open = true } else YouBarIcon(Icons.Add, t("Adicionar à wiki")) { open = true }
        DropdownMenu(open, onDismissRequest = { open = false }, containerColor = Theme.raised) {
            Text(t("Mandar pro curador"), style = body(12, FontWeight.SemiBold), color = Theme.text3, modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp))
            MenuEntry(t("Nota"), Icons.EditNote) { open = false; adding = "note" }
            MenuEntry(t("Link"), Icons.Link) { open = false; adding = "link" }
            MenuEntry(t("Arquivo"), Icons.Description) { open = false; file.launch(arrayOf("*/*")) }
            HorizontalDivider(color = Theme.border)
            MenuEntry(t("Mudanças"), Icons.Inbox) { open = false; nav.open(Route.WikiChanges) }
            MenuEntry(t("Revisão"), androidx.compose.material.icons.Icons.AutoMirrored.Rounded.ManageSearch) { open = false; nav.open(Route.WikiReview) }
            MenuEntry(t("Fontes"), Icons.FormatQuote) { open = false; nav.open(Route.WikiSources) }
            MenuEntry(t("Modelo da wiki"), androidx.compose.material.icons.Icons.AutoMirrored.Rounded.ListAlt) { open = false; nav.open(Route.WikiSchema) }
        }
    }
    adding?.let { k -> WikiAddSheet(kind = k, onDismiss = { adding = null }) }
}

@Composable
private fun MenuEntry(title: String, icon: androidx.compose.ui.graphics.vector.ImageVector, onClick: () -> Unit) {
    DropdownMenuItem(text = { Text(title, style = body(16), color = Theme.text) }, leadingIcon = { Icon(icon, null, tint = Theme.text) }, onClick = onClick)
}

/** A page, to read: its links go to their pages, and who cites it is at the end. */
@Composable
fun WikiPageScreen(title: String) {
    val store = LocalStore.current
    val nav = LocalNav.current
    var page by remember { mutableStateOf<WikiPage?>(null) }
    var missing by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf<String?>(null) } // couldn't ask, or the server said no: not the same as a page that doesn't exist
    var editing by remember { mutableStateOf(false) }
    var removing by remember { mutableStateOf(false) }
    var attempt by remember { mutableStateOf(0) }

    LaunchedEffect(store.wikiRevision, store.phase == Store.Phase.Live, attempt) {
        try {
            page = store.wikiPage(title)
            missing = false
            failed = null
        } catch (e: Refusal) {
            val empty = e.why == t("Resposta vazia do servidor.") || e.why == t("Resposta inesperada do servidor.") || e.why == t("vazio")
            when {
                e.offline -> if (page == null) failed = t("Sem conexão com o seu Tucano.")
                empty -> missing = true // the server answered null: no page by that title
                page == null -> failed = e.why
            }
        }
    }

    val p = page
    Screen("", onBack = { nav.back() }, actions = {
        if (p != null) {
            YouBarMenu(
                Icons.MoreHoriz, t("Mais"),
                listOf(
                    YouMenuItem(t("Editar"), Icons.Edit) { editing = true },
                    YouMenuItem(t("Histórico"), Icons.History) { nav.open(Route.WikiHistory(p.title)) },
                    YouMenuItem(t("Apagar página"), Icons.Delete, destructive = true) { removing = true },
                ),
            )
        }
    }) {
        when {
            p != null -> Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    if (p.kind.isNotEmpty()) Pill(p.kind, Theme.accent)
                    Text(p.title, style = body(32, FontWeight.Bold), color = Theme.text)
                    Text(t("Atualizada %@", When.ago(p.updatedAt)), style = body(12), color = Theme.text3)
                }
                MarkdownView(p.body, size = 17)
                if (p.backlinks.isNotEmpty()) {
                    Column(Modifier.fillMaxWidth().card(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(t("Citada em"), style = body(17, FontWeight.SemiBold), color = Theme.text)
                        FlowLinks(p.backlinks)
                    }
                }
            }
            missing -> YouUnavailable(t("Essa página ainda não existe"), Icons.QuestionMark, t("Ela é citada, mas ninguém escreveu ainda."), modifier = Modifier.padding(top = 40.dp))
            failed != null -> YouUnavailable(t("Não consegui abrir"), Icons.WifiOff, failed, t("Tentar de novo"), { attempt++ }, Modifier.padding(top = 40.dp))
            else -> Box(Modifier.fillMaxWidth().padding(top = 80.dp), contentAlignment = Alignment.TopCenter) { YouSpinner() }
        }
    }
    if (removing) {
        Confirm(
            title = t("Apagar %@?", title),
            message = t("Fica no histórico; dá pra voltar."),
            action = t("Apagar"),
            destructive = true,
            onDismiss = { removing = false },
            onConfirm = {
                store.launch {
                    store.perform("wikiRemove", mapOf("title" to js(title)), failed = t("Não consegui apagar."))
                    store.wikiRevision++
                }
                nav.back()
            },
        )
    }
    if (editing && p != null) WikiEditor(p, saved = { page = it }, onDismiss = { editing = false })
}

/** Pages that cite this one, each a link to it. */
@Composable
fun FlowLinks(titles: List<String>) {
    val nav = LocalNav.current
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        for (title in titles) {
            Row(Modifier.clickable { nav.open(Route.Wiki(title)) }.padding(vertical = 2.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Icon(Icons.Link, null, tint = Theme.accent, modifier = Modifier.size(16.dp))
                Text(title, style = body(15), color = Theme.accent)
            }
        }
    }
}

// MARK: more of the wiki (WikiMore.swift)

/** Giving the curator something to read: a note or a link. It turns them into changes to approve. */
@Composable
fun WikiAddSheet(kind: String, onDismiss: () -> Unit) {
    val store = LocalStore.current
    val success = rememberYouSuccess()
    var title by remember { mutableStateOf("") }
    var text by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    val note = kind == "note"
    Sheet(
        onDismiss = onDismiss,
        title = if (note) t("Nota pra wiki") else t("Link pra wiki"),
        confirm = t("Mandar"),
        confirmEnabled = !busy && text.isNotBlank(),
        busy = busy,
        onConfirm = {
            busy = true
            store.launch {
                try {
                    if (note) {
                        val p = mutableMapOf("text" to js(text))
                        if (title.isNotEmpty()) p["title"] = js(title)
                        store.request("wikiAddNote", p)
                    } else {
                        store.request("wikiAddLink", mapOf("url" to js(text.trim())))
                    }
                    success()
                    store.problem = null
                    onDismiss()
                } catch (e: Exception) { error = e.youWords } finally { busy = false }
            }
        },
    ) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(bottom = 24.dp)) {
            YouSection {
                if (note) {
                    YouField(t("Título (opcional)"), title, { title = it })
                    YouDivider()
                    YouField(t("O que vale guardar"), text, { text = it }, singleLine = false, minLines = 5)
                } else {
                    YouField("https://", text, { text = it }, keyboard = KeyboardType.Uri, capitalization = KeyboardCapitalization.None, autocorrect = false)
                }
            }
            error?.let { YouErrorLine(it) }
        }
    }
}

/** What the curator read: conversations, notes, links, files, and how many changes each became. */
@Composable
fun WikiSourcesScreen() {
    val store = LocalStore.current
    val nav = LocalNav.current
    var sources by remember { mutableStateOf<List<WikiSource>?>(null) }
    var reading by remember { mutableStateOf<Pair<String, String>?>(null) }

    LaunchedEffect(store.wikiRevision, store.phase == Store.Phase.Live) {
        if (store.phase != Store.Phase.Live) return@LaunchedEffect
        sources = (runCatching { store.request("wikiSources", emptyMap(), WikiSource.list) }.getOrNull() ?: emptyList()).sortedByDescending { it.addedAt ?: 0.0 }
    }

    fun status(s: WikiSource): String = when (s.status) {
        "reading" -> t("Lendo…")
        "failed" -> s.error ?: t("Falhou")
        else -> listOfNotNull(s.addedAt?.let { When.ago(it) }, s.changes?.let { if (it == 1) t("%lld mudança", it) else t("%lld mudanças", it) }).joinToString(" · ")
    }

    Screen(t("Fontes"), onBack = { nav.back() }) {
        Box(Modifier.fillMaxSize()) {
            YouList {
                val list = sources ?: emptyList()
                if (list.isNotEmpty()) youSection {
                    YouRows(list) { s ->
                        YouSwipeRow(end = YouSwipe(t("Ler de novo"), Icons.Refresh, Theme.accent) {
                            store.launch { store.perform("wikiIngestAgain", mapOf("id" to js(s.id)), failed = t("Não consegui.")) }
                        }) {
                            YouRow(onClick = {
                                store.launch {
                                    val o = runCatching { store.request("wikiSource", mapOf("id" to js(s.id))) }.getOrNull()?.obj ?: return@launch
                                    reading = (s.title ?: "") to (o["text"]?.plain ?: "")
                                }
                            }) {
                                val icon = when (s.kind) {
                                    "conversation" -> Icons.Forum
                                    "message" -> Icons.ChatBubble
                                    "note" -> Icons.EditNote
                                    "link" -> Icons.Link
                                    else -> Icons.Description
                                }
                                Icon(icon, null, tint = Theme.accent, modifier = Modifier.size(22.dp))
                                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text(s.title ?: t("Fonte"), style = body(15, FontWeight.Medium), color = Theme.text, maxLines = 2)
                                    Text(status(s), style = body(12), color = if (s.status == "failed") Theme.danger else Theme.text3)
                                }
                            }
                        }
                    }
                }
                if (sources?.isEmpty() == true) item { YouUnavailable(t("Nenhuma fonte ainda"), Icons.Inbox, modifier = Modifier.padding(top = 40.dp)) }
            }
            if (sources == null) YouLoading()
        }
    }
    reading?.let { (title, text) ->
        Sheet(onDismiss = { reading = null }, title = title, cancel = t("Fechar")) {
            Column(Modifier.verticalScroll(rememberScrollState()).padding(20.dp)) { MarkdownView(text, size = 15) }
        }
    }
}

/** The wiki's review: what it found broken, missing or not adding up, each with a fix to approve. */
@Composable
fun WikiReviewScreen() {
    val store = LocalStore.current
    val nav = LocalNav.current
    var review by remember { mutableStateOf<WikiReview?>(null) }
    suspend fun load() { runCatching { store.request("wikiReview", emptyMap(), WikiReview) }.getOrNull()?.let { review = it } }
    LaunchedEffect(store.wikiRevision, store.phase == Store.Phase.Live) { if (store.phase == Store.Phase.Live) load() }

    fun word(k: String?): String = when (k) {
        "broken" -> t("link quebrado")
        "missing" -> t("página faltando")
        "orphan" -> t("página solta")
        "contradiction" -> t("contradição")
        "stale" -> t("desatualizada")
        "duplicate" -> t("repetida")
        "link" -> t("falta um link")
        "log" -> t("parece um registro")
        else -> k ?: ""
    }

    Screen(t("Revisão da wiki"), onBack = { nav.back() }) {
        YouList(refresh = { load() }) {
            youSection {
                val running = review?.running == true
                YouAction(if (running) t("Revisando…") else t("Revisar agora"), androidx.compose.material.icons.Icons.AutoMirrored.Rounded.ManageSearch, enabled = !running) {
                    store.launch { store.perform("wikiRunReview", failed = t("Não consegui começar a revisão.")); load() }
                }
                review?.at?.let { YouText(t("Última revisão: %@", When.ago(it)), color = Theme.text3, size = 12) }
                review?.error?.let { YouText(it, color = Theme.danger, size = 12) }
            }
            val findings = review?.findings
            if (!findings.isNullOrEmpty()) youSection(header = t("O que achou")) {
                YouRows(findings) { f ->
                    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Pill(word(f.kind), Theme.warn)
                        MarkdownView(f.text ?: "", size = 15)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            YouSmallButton(t("Ignorar")) {
                                store.launch { store.perform("wikiDismissFinding", mapOf("id" to js(f.id)), failed = t("Não consegui.")); load() }
                            }
                            f.change?.let { c -> PillButton(t("Ver o conserto"), null, fill = Theme.action, text = androidx.compose.ui.graphics.Color.White) { nav.open(Route.WikiChange(c.id)) } }
                        }
                    }
                }
            }
            if (findings?.isEmpty() == true) item { Text(t("Nada pendente."), style = body(16), color = Theme.text3, modifier = Modifier.padding(horizontal = 24.dp, vertical = 12.dp)) }
        }
    }
}

/** The wiki's model: the rules the curator follows (what each kind of page has, how it's named). */
@Composable
fun WikiSchemaScreen() {
    val store = LocalStore.current
    val nav = LocalNav.current
    var text by remember { mutableStateOf("") }
    var original by remember { mutableStateOf<String?>(null) } // null until it loaded: an editor over nothing would save nothing over the model
    var failed by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var attempt by remember { mutableStateOf(0) }

    LaunchedEffect(attempt) {
        failed = null
        try {
            val v = store.request("wikiSchema")?.plain ?: ""
            original = v
            text = v
        } catch (e: Refusal) { failed = e.why }
    }

    Screen(t("Modelo da wiki"), onBack = { nav.back() }, actions = {
        val o = original
        if (o != null) {
            BarAction(t("Salvar"), enabled = text != o, busy = busy) {
                // Back to the wiki once the server kept it; a refusal or no connection shows here, with the text still there.
                busy = true
                error = null
                store.launch {
                    try {
                        store.request("wikiSaveSchema", mapOf("text" to js(text)))
                        original = text
                        nav.back()
                    } catch (e: Exception) { error = t("Não consegui salvar. %@", e.youWords) } finally { busy = false }
                }
            }
        }
    }) {
        when {
            original != null -> Column(Modifier.fillMaxSize()) {
                error?.let { Text(it, style = body(13), color = Theme.danger, modifier = Modifier.padding(8.dp)) }
                Box(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
                    YouField("", text, { text = it }, singleLine = false, mono = true, size = 15, capitalization = KeyboardCapitalization.None, autocorrect = false, padding = PaddingValues(horizontal = 16.dp, vertical = 8.dp))
                }
            }
            failed != null -> YouUnavailable(t("Não consegui abrir"), Icons.WifiOff, failed, t("Tentar de novo"), { attempt++ }, Modifier.padding(top = 40.dp))
            else -> YouLoading()
        }
    }
}

/** A page's history: who changed it when, and going back to a version. */
@Composable
fun WikiHistoryScreen(title: String) {
    val store = LocalStore.current
    val nav = LocalNav.current
    var versions by remember { mutableStateOf<List<WikiVersion>>(emptyList()) }
    var open by remember { mutableStateOf<WikiVersion?>(null) }
    LaunchedEffect(title) {
        versions = (runCatching { store.request("wikiHistory", mapOf("title" to js(title)), WikiVersion.list) }.getOrNull() ?: emptyList()).sortedByDescending { it.at }
    }
    fun by(who: String?): String = when (who) {
        "me" -> t("Você")
        "outside" -> t("Em outro app")
        "auto" -> t("O curador")
        null -> ""
        else -> store.agent(who)?.name ?: t("Um agente")
    }
    Screen(t("Histórico"), onBack = { nav.back() }) {
        YouList {
            if (versions.isNotEmpty()) youSection {
                YouRows(versions) { v ->
                    YouRow(onClick = { open = v }) {
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            val action = when (v.action) { "create" -> t("Criada"); "edit" -> t("Editada"); "delete" -> t("Apagada"); else -> t("Mudou") }
                            Text("$action ${When.ago(v.at)}", style = body(15, FontWeight.Medium), color = Theme.text)
                            Text(by(v.by) + (v.reason?.let { " · $it" } ?: ""), style = body(12), color = Theme.text3, maxLines = 2)
                        }
                    }
                }
            }
        }
    }
    open?.let { v ->
        WikiVersionSheet(v, onDismiss = { open = null }) {
            store.wikiRevision++
            open = null
            nav.back()
        }
    }
}

/** One version of a page, to read and go back to. A refusal shows here, inside the sheet. */
@Composable
fun WikiVersionSheet(version: WikiVersion, onDismiss: () -> Unit, restored: () -> Unit) {
    val store = LocalStore.current
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    Sheet(
        onDismiss = onDismiss,
        title = When.ago(version.at),
        cancel = null,
        confirm = if (version.after != null) t("Voltar a esta") else null,
        busy = busy,
        dismissable = !busy,
        onCancel = { if (!busy) onDismiss() },
        onConfirm = {
            busy = true
            error = null
            store.launch {
                try {
                    store.request("wikiRestore", mapOf("id" to js(version.id)))
                    restored()
                } catch (e: Exception) { error = t("Não consegui voltar a esta versão. %@", e.youWords) } finally { busy = false }
            }
        },
    ) {
        error?.let { Text(it, style = body(13), color = Theme.danger, modifier = Modifier.fillMaxWidth().padding(8.dp)) }
        Column(Modifier.verticalScroll(rememberScrollState()).padding(20.dp)) { MarkdownView(version.after ?: t("(apagada)"), size = 15) }
    }
}

// MARK: the changes waiting (WikiReview.swift)

/** What the curator wants to put in the wiki, waiting for a yes: swipe right to apply, left to discard. */
@Composable
fun WikiChangesScreen() {
    val store = LocalStore.current
    val nav = LocalNav.current
    val success = rememberYouSuccess()
    var changes by remember { mutableStateOf<List<WikiChange>?>(null) }
    var failed by remember { mutableStateOf<String?>(null) }
    var state by remember { mutableStateOf("pending") }

    /** A tab's list. A load that ends after its tab was left is dropped, so a tab never shows another tab's changes. */
    suspend fun load() {
        val asked = state
        try {
            val list = store.wikiChanges(asked).sortedByDescending { it.at }
            if (asked != state) return
            changes = list
            failed = null
        } catch (e: Refusal) {
            if (asked != state) return
            failed = e.why
        }
    }
    LaunchedEffect(state, store.wikiRevision) { load() }

    fun apply(c: WikiChange) {
        store.launch {
            try {
                val done = store.applyWikiChange(c.id)
                if (done.state == "conflict") store.problem = t("A página mudou desde que o curador escreveu essa mudança. Abra pra ver.")
                else { success(); changes = changes?.filter { it.id != c.id } }
            } catch (e: Exception) { store.problem = e.youWords }
        }
    }
    fun refuse(c: WikiChange) {
        store.launch {
            try { store.refuseWikiChange(c.id); changes = changes?.filter { it.id != c.id } } catch (e: Exception) { store.problem = e.youWords }
        }
    }

    Screen(t("Mudanças na wiki"), onBack = { nav.back() }) {
        Box(Modifier.fillMaxSize()) {
            YouList(refresh = { load() }) {
                item {
                    YouSegmented(
                        listOf("pending" to t("Esperando"), "applied" to t("Aplicadas"), "conflict" to t("Em conflito")),
                        state,
                        Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
                    ) { changes = null; failed = null; state = it }
                }
                val list = changes
                when {
                    state != "pending" && list != null -> {
                        if (list.isNotEmpty()) youSection {
                            YouRows(list) { c ->
                                val swipe = if (state == "applied") {
                                    YouSwipe(t("Desfazer"), androidx.compose.material.icons.Icons.AutoMirrored.Rounded.Undo, Theme.warn) {
                                        store.launch { store.perform("wikiUndoChange", mapOf("id" to js(c.id)), failed = t("Não consegui desfazer.")); load() }
                                    }
                                } else {
                                    YouSwipe(t("Refazer"), Icons.Refresh, Theme.accent) {
                                        store.launch {
                                            try { store.request("wikiRedoChange", mapOf("id" to js(c.id))); load() } catch (e: Exception) { store.problem = e.youWords }
                                        }
                                    }
                                }
                                YouSwipeRow(end = swipe) { WikiChangeRow(c) { nav.open(Route.WikiChange(c.id)) } }
                            }
                        } else item { Text(t("Nada aqui."), style = body(16), color = Theme.text3, modifier = Modifier.padding(horizontal = 24.dp, vertical = 12.dp)) }
                    }
                    list != null -> {
                        if (list.isEmpty()) item {
                            YouUnavailable(t("Nada esperando"), Icons.Verified, t("Quando o curador quiser guardar algo novo na wiki, aparece aqui pra você aprovar."), modifier = Modifier.padding(top = 30.dp))
                        } else youSection(footer = t("Arraste pra direita pra aplicar, pra esquerda pra descartar. Toque pra ver o que muda.")) {
                            YouRows(list) { c ->
                                YouSwipeRow(
                                    start = YouSwipe(t("Aplicar"), Icons.Check, Theme.good) { apply(c) },
                                    end = YouSwipe(t("Descartar"), Icons.Close, Theme.danger) { refuse(c) },
                                ) { WikiChangeRow(c) { nav.open(Route.WikiChange(c.id)) } }
                            }
                        }
                    }
                    failed != null -> item { YouUnavailable(t("Não consegui abrir"), Icons.WifiOff, failed, modifier = Modifier.padding(top = 30.dp)) }
                    else -> item { Box(Modifier.fillMaxWidth().padding(top = 30.dp), contentAlignment = Alignment.Center) { YouSpinner() } }
                }
            }
        }
    }
}

/** One change in a list: what it does, to which pages, why, from where. */
@Composable
fun WikiChangeRow(change: WikiChange, onClick: () -> Unit) {
    Column(Modifier.fillMaxWidth().background(Theme.panel).clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            for (op in change.ops.map { it.op }.toSet().sorted()) Pill(opWord(op), opColor(op))
            Box(Modifier.weight(1f))
            Text(When.ago(change.at), style = body(12), color = Theme.text3)
        }
        Text(change.pages.joinToString(", "), style = body(17, FontWeight.SemiBold), color = Theme.text, maxLines = 2)
        change.reason?.takeIf { it.isNotEmpty() }?.let { Text(it, style = body(15), color = Theme.text2, maxLines = 3) }
        change.sourceTitle?.let { s ->
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                Icon(Icons.FormatQuote, null, tint = Theme.text3, modifier = Modifier.size(14.dp))
                Text(s, style = body(12), color = Theme.text3, maxLines = 1)
            }
        }
    }
}

private fun opWord(op: String): String = when (op) {
    "create" -> t("nova página")
    "append" -> t("acrescenta")
    "replace" -> t("troca")
    else -> op
}

@Composable
private fun opColor(op: String) = if (op == "replace") Theme.warn else if (op == "create") Theme.good else Theme.accent

/** One change, in full: each page it writes, what it adds, what it swaps (before and after). */
@Composable
fun WikiChangeScreen(id: String) {
    val store = LocalStore.current
    val nav = LocalNav.current
    val success = rememberYouSuccess()
    var change by remember { mutableStateOf<WikiChange?>(null) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(id) {
        try { change = store.request("wikiChange", mapOf("id" to js(id)), WikiChange) } catch (e: Refusal) { error = e.why }
    }

    fun decide(apply: Boolean) {
        busy = true
        store.launch {
            try {
                if (apply) {
                    val done = store.applyWikiChange(id)
                    change = done
                    if (done.state == "conflict") return@launch
                    success()
                } else {
                    store.refuseWikiChange(id)
                }
                store.wikiRevision++
                nav.back()
            } catch (e: Exception) { error = e.youWords } finally { busy = false }
        }
    }

    val c = change
    Screen(c?.pages?.firstOrNull() ?: t("Mudança"), onBack = { nav.back() }) {
        Box(Modifier.weight(1f).fillMaxWidth()) {
            when {
                c != null -> Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(if (c.by == "me") t("Você") else t("O curador"), style = body(12, FontWeight.SemiBold), color = Theme.text3)
                        c.reason?.takeIf { it.isNotEmpty() }?.let { Text(it, style = body(17), color = Theme.text) }
                        c.sourceTitle?.let { s ->
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                Icon(Icons.FormatQuote, null, tint = Theme.text2, modifier = Modifier.size(16.dp))
                                Text(t("De: %@", s), style = body(13), color = Theme.text2)
                            }
                        }
                    }
                    for (op in c.ops) OpView(op)
                    error?.let { Text(it, style = body(15), color = Theme.danger) }
                    if (c.state == "conflict") {
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Icon(Icons.Warning, null, tint = Theme.warn, modifier = Modifier.size(18.dp))
                            Text(t("A página mudou desde que essa mudança foi escrita: ela não se aplica mais do jeito que está."), style = body(15), color = Theme.warn)
                        }
                    }
                }
                error != null -> YouUnavailable(t("Não consegui abrir"), Icons.QuestionMark, error, modifier = Modifier.padding(top = 40.dp))
                else -> Box(Modifier.fillMaxWidth().padding(top = 80.dp), contentAlignment = Alignment.TopCenter) { YouSpinner() }
            }
        }
        if (c?.state == "pending") {
            Row(Modifier.fillMaxWidth().background(Theme.panel).padding(horizontal = 20.dp, vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                YouHalfButton(t("Descartar"), prominent = false, modifier = Modifier.weight(1f), enabled = !busy) { decide(false) }
                YouHalfButton(t("Aplicar"), prominent = true, modifier = Modifier.weight(1f), enabled = !busy) { decide(true) }
            }
        }
    }
}

@Composable
private fun OpView(op: WikiOp) {
    Column(Modifier.fillMaxWidth().card(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Pill(opWord(op.op), opColor(op.op))
            Text(op.page, style = body(17, FontWeight.SemiBold), color = Theme.text)
        }
        when (op.op) {
            "replace" -> {
                Text(t("Sai"), style = body(12, FontWeight.SemiBold), color = Theme.danger)
                Text(
                    op.old ?: "",
                    style = body(15).copy(textDecoration = TextDecoration.LineThrough),
                    color = Theme.text,
                    modifier = Modifier.fillMaxWidth().background(Theme.danger.copy(alpha = 0.08f), RoundedCornerShape(10.dp)).padding(10.dp),
                )
                Text(t("Entra"), style = body(12, FontWeight.SemiBold), color = Theme.good)
                Added(op.new ?: "")
            }
            "append" -> {
                op.section?.let { Text(t("Em ## %@", it), style = body(12, FontWeight.SemiBold), color = Theme.text2) }
                Added(op.text ?: "")
            }
            else -> {
                op.kind?.takeIf { it.isNotEmpty() }?.let { Text(t("Nova página · %@", it), style = body(12, FontWeight.SemiBold), color = Theme.text2) }
                Added(op.text ?: "")
            }
        }
    }
}

@Composable
private fun Added(text: String) {
    Column(Modifier.fillMaxWidth().background(Theme.good.copy(alpha = 0.08f), RoundedCornerShape(10.dp)).padding(10.dp)) { MarkdownView(text, size = 15) }
}

/** A page, to write: the whole Markdown. A save on an older copy is refused (someone changed it meanwhile). */
@Composable
fun WikiEditor(page: WikiPage, saved: (WikiPage) -> Unit, onDismiss: () -> Unit) {
    val store = LocalStore.current
    var text by remember { mutableStateOf(page.body) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var asking by remember { mutableStateOf(false) }
    val dirty = text != page.body
    Sheet(
        onDismiss = onDismiss,
        title = page.title,
        confirm = t("Salvar"),
        confirmEnabled = dirty,
        busy = busy,
        dismissable = !dirty && !busy,
        onCancel = { if (!busy) { if (dirty) asking = true else onDismiss() } },
        onConfirm = {
            busy = true
            store.launch {
                try {
                    val p = store.saveWikiPage(page.title, text, page.kind, page.hash)
                    saved(p)
                    onDismiss()
                } catch (e: Exception) { error = e.youWords } finally { busy = false }
            }
        },
    ) {
        error?.let { Text(it, style = body(13), color = Theme.danger, modifier = Modifier.padding(8.dp)) }
        Box(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
            YouField("", text, { text = it }, singleLine = false, mono = true, size = 16, padding = PaddingValues(horizontal = 16.dp, vertical = 8.dp))
        }
    }
    if (asking) YouDiscardAsk(onDiscard = onDismiss, onDismiss = { asking = false })
}
