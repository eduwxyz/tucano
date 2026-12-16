package sh.tucano.android.screens

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Cancel
import androidx.compose.material.icons.rounded.ChatBubbleOutline
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Tag
import androidx.compose.material3.DropdownMenu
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
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import sh.tucano.android.app.LocalNav
import sh.tucano.android.app.LocalStore
import sh.tucano.android.app.Route
import sh.tucano.android.app.Store
import sh.tucano.android.ui.Activity
import sh.tucano.android.ui.AgentFace
import sh.tucano.android.ui.Chip
import sh.tucano.android.ui.GroupFace
import sh.tucano.android.ui.Icons
import sh.tucano.android.ui.PersonFace
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.When
import sh.tucano.android.ui.body
import sh.tucano.android.ui.display
import sh.tucano.android.ui.t
import sh.tucano.core.Agent
import sh.tucano.core.Conversation
import sh.tucano.core.Message

/** Channels and direct messages, the latest first: who's working shows it, what's new is counted. (ChatsScreen) */
@Composable
fun ChatsScreen() {
    val store = LocalStore.current
    val nav = LocalNav.current
    val haptics = rememberHaptics()
    val focus = LocalFocusManager.current
    var search by rememberSaveable { mutableStateOf("") }
    var filterName by rememberSaveable { mutableStateOf(ChatFilter.All.name) }
    val filter = ChatFilter.valueOf(filterName)
    var searching by remember { mutableStateOf(false) }
    var menu by remember { mutableStateOf(false) }
    var newChannel by remember { mutableStateOf(false) }
    var newConversation by remember { mutableStateOf(false) }

    val people = if (filter == ChatFilter.People) withPeople(store) else emptySet()
    val shown = store.recentConversations.filter { c ->
        (search.isEmpty() || store.title(c).contains(search, ignoreCase = true)) && kept(store, filter, c, people)
    }
    // People only on a Tucano with people.
    val filters = if (store.isShared) ChatFilter.entries else listOf(ChatFilter.All, ChatFilter.Agents, ChatFilter.Channels)

    Refreshable(onRefresh = { store.reload() }, modifier = Modifier.fillMaxSize().background(Theme.bg).windowInsetsPadding(WindowInsets.statusBars)) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 16.dp)) {
            item("head") {
                Column {
                    Row(Modifier.padding(top = 8.dp).padding(horizontal = 20.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(t("Conversas"), style = display(34, FontWeight.Black), color = Theme.text, modifier = Modifier.weight(1f))
                        Box {
                            RoundInkButton(Icons.Add, t("Nova conversa")) { menu = true }
                            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }, containerColor = Theme.panel) {
                                MenuChoice(t("Nova conversa"), Icons.ChatBubbleOutline) { menu = false; newConversation = true }
                                MenuChoice(t("Novo canal"), Icons.Tag) { menu = false; newChannel = true }
                            }
                        }
                    }
                    Row(
                        // Edge to edge: the chips scroll under the screen's sides.
                        Modifier.padding(top = 16.dp).fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 20.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        for (f in filters) {
                            Chip(f.title(), selected = filter == f) {
                                if (filter != f) haptics.selection()
                                filterName = f.name
                            }
                        }
                    }
                    SearchField(
                        search = search,
                        onSearch = { search = it },
                        searching = searching,
                        onFocus = { searching = it },
                        cancel = { search = ""; focus.clearFocus() },
                        modifier = Modifier.padding(horizontal = 20.dp).padding(top = 12.dp, bottom = 14.dp),
                    )
                }
            }
            items(shown, key = { it.id }) { c ->
                Box(Modifier.padding(horizontal = 10.dp).padding(bottom = 4.dp)) { ChatRow(store, c) { nav.open(Route.Chat(c.id)) } }
            }
            if (shown.isEmpty()) {
                item("empty") {
                    Text(
                        if (search.isEmpty()) t("Nenhuma conversa aqui ainda.") else t("Nenhuma conversa com esse nome."),
                        style = body(15), color = Theme.text3, textAlign = TextAlign.Center,
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp).padding(top = 40.dp),
                    )
                }
            }
        }
    }
    if (newChannel) NewChannelSheet(created = { store.go(Route.Chat(it)) }, onDismiss = { newChannel = false })
    if (newConversation) NewConversationSheet(opened = { store.go(Route.Chat(it)) }, onDismiss = { newConversation = false })
}

private enum class ChatFilter {
    All, Agents, Channels, People;

    fun title(): String = when (this) {
        All -> t("Tudo")
        Agents -> t("Agentes")
        Channels -> t("Canais")
        People -> t("Pessoas")
    }
}

private fun kept(store: Store, filter: ChatFilter, c: Conversation, withPeople: Set<String>): Boolean = when (filter) {
    ChatFilter.All -> true
    ChatFilter.Agents -> !c.isChannel && store.agent(c.name) != null
    ChatFilter.Channels -> c.isChannel
    ChatFilter.People -> (!c.isChannel && store.agent(c.name) == null && store.person(c.name) != null) || c.id in withPeople
}

/** The conversations someone else of the team wrote in. */
private fun withPeople(store: Store): Set<String> =
    store.messages.values.filter { it.author.personId != null && !store.isMine(it.author) }.map { it.conversationId }.toSet()

/** The search, on a sunk capsule; while typing, Cancelar gets out of it (the tab bar steps aside for the keyboard). */
@Composable
private fun SearchField(search: String, onSearch: (String) -> Unit, searching: Boolean, onFocus: (Boolean) -> Unit, cancel: () -> Unit, modifier: Modifier = Modifier) {
    Row(modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Row(
            Modifier.weight(1f).heightIn(min = 44.dp).background(Theme.sunk, CircleShape).padding(start = 14.dp, end = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Icon(Icons.Search, null, tint = Theme.text3, modifier = Modifier.size(18.dp))
            BasicTextField(
                value = search,
                onValueChange = onSearch,
                singleLine = true,
                textStyle = body(16).copy(color = Theme.text),
                cursorBrush = SolidColor(Theme.accent),
                keyboardOptions = KeyboardOptions(autoCorrectEnabled = false, imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = { }),
                modifier = Modifier.weight(1f).onFocusChanged { onFocus(it.isFocused) },
                decorationBox = { inner ->
                    Box {
                        if (search.isEmpty()) Text(t("Buscar conversas"), style = body(16), color = Theme.text3)
                        inner()
                    }
                },
            )
            if (search.isNotEmpty()) {
                val clear = t("Limpar a busca")
                Box(Modifier.size(32.dp).clip(CircleShape).clickable { onSearch("") }.semantics { contentDescription = clear }, contentAlignment = Alignment.Center) {
                    Icon(Icons.Cancel, null, tint = Theme.text3, modifier = Modifier.size(18.dp))
                }
            }
        }
        AnimatedVisibility(searching, enter = slideInHorizontally { it } + fadeIn(), exit = slideOutHorizontally { it } + fadeOut()) {
            Text(
                t("Cancelar"), style = body(16, FontWeight.Medium), color = Theme.actionText,
                modifier = Modifier.padding(start = 8.dp).heightIn(min = 44.dp).clickable(onClick = cancel).padding(horizontal = 4.dp, vertical = 11.dp),
            )
        }
    }
}

/** Who's writing in a channel: "Lia", or "Lia e mais 2". */
private fun writer(store: Store, c: Conversation): String? {
    if (!c.isChannel) return store.agent(c.name)?.name
    val busy = c.members.filter { store.isWorking(it) }.mapNotNull { store.agent(it)?.name }
    return if (busy.size > 1) t("%@ e mais %lld", busy[0], busy.size - 1) else busy.firstOrNull()
}

@Composable
private fun ChatRow(store: Store, c: Conversation, open: () -> Unit) {
    val last = store.last(c.id)
    val author = last?.let { store.agent(it.author.agentId) }
    val busy = if (c.isChannel) c.members.any { store.isWorking(it) } else store.isWorking(c.name)
    val run = store.working.firstOrNull { it.conversationId == c.id }?.run
    val shape = RoundedCornerShape(22.dp)
    Row(
        Modifier.fillMaxWidth().clip(shape).background(if (busy) Theme.panel else Color.Transparent).clickable(onClick = open)
            .padding(vertical = 12.dp, horizontal = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        ChatFace(store, c, busy)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    if (c.isChannel) "# ${c.name}" else store.title(c), style = body(16, FontWeight.Bold), color = Theme.text,
                    maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
                )
                if (last != null) Text(When.ago(last.at), style = body(13), color = if (c.unread > 0) Theme.actionText else Theme.text3)
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (busy) {
                    val word = Activity.word(run)
                    Text(
                        if (c.isChannel) writer(store, c)?.let { "$it · $word" } ?: word else word,
                        style = body(15, FontWeight.SemiBold), color = Theme.actionText, maxLines = 1, overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                } else {
                    Text(
                        preview(store, last, author), style = body(15), color = if (c.unread > 0) Theme.text else Theme.text2,
                        maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
                    )
                }
                if (c.unread > 0) {
                    val label = t("%lld novas", c.unread)
                    Box(
                        Modifier.heightIn(min = 22.dp).widthIn(min = 22.dp).background(Theme.action, CircleShape).padding(horizontal = 6.dp)
                            .semantics { contentDescription = label },
                        contentAlignment = Alignment.Center,
                    ) { Text("${c.unread}", style = body(12, FontWeight.Bold), color = Color.White) }
                }
            }
        }
    }
}

@Composable
private fun ChatFace(store: Store, c: Conversation, busy: Boolean) {
    when {
        c.isChannel -> GroupFace(c.members.mapNotNull { store.agent(it) }, size = 52.dp, working = busy, ring = if (busy) Theme.panel else Theme.bg)
        store.agent(c.name) != null -> AgentFace(store.agent(c.name), size = 52.dp, working = busy)
        store.person(c.name) != null -> PersonFace(store.person(c.name), size = 52.dp)
        else -> AgentFace(null, size = 52.dp)
    }
}

/** The last message, short: who wrote it (in bold, in a channel), then what. */
@Composable
private fun preview(store: Store, m: Message?, author: Agent?): AnnotatedString {
    if (m == null) return AnnotatedString(t("Nenhuma mensagem ainda"))
    // In a DM the name is already the title.
    val inChannel = store.conversation(m.conversationId)?.isChannel == true
    val who = if (store.isMine(m.author)) t("Você") else m.author.personId?.let { store.name(it) } ?: (if (inChannel) author?.name else null)
    val text = m.text.replace(Regex("[*_`#>]"), "").replace("\n", " ").trim()
    val shown = if (text.isEmpty()) (if (m.run?.isWorking == true) t("trabalhando…") else "…") else text
    if (who == null) return AnnotatedString(shown)
    val ink = Theme.text
    return buildAnnotatedString {
        withStyle(SpanStyle(fontWeight = FontWeight.SemiBold, color = ink)) { append("$who: ") }
        append(shown)
    }
}
