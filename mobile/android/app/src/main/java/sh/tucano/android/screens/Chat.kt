package sh.tucano.android.screens

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.rounded.Notes
import androidx.compose.material.icons.automirrored.rounded.LibraryBooks
import androidx.compose.material.icons.rounded.AccountCircle
import androidx.compose.material.icons.rounded.ArrowCircleUp
import androidx.compose.material.icons.rounded.Cancel
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.Flag
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.MoreHoriz
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.PriorityHigh
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material.icons.rounded.TripOrigin
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MenuDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedback
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onLongClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import sh.tucano.android.app.Help
import sh.tucano.android.app.LocalNav
import sh.tucano.android.app.LocalStore
import sh.tucano.android.app.Refusal
import sh.tucano.android.app.Route
import sh.tucano.android.app.Store
import sh.tucano.android.app.js
import sh.tucano.android.ui.AgentFace
import sh.tucano.android.ui.Activity
import sh.tucano.android.ui.BubbleShape
import sh.tucano.android.ui.Flow
import sh.tucano.android.ui.Greeting
import sh.tucano.android.ui.GroupFace
import sh.tucano.android.ui.Icons
import androidx.compose.material.icons.Icons as MaterialIcons
import sh.tucano.android.ui.LocalOpenUrl
import sh.tucano.android.ui.PersonFace
import sh.tucano.android.ui.PillButton
import sh.tucano.android.ui.Sources
import sh.tucano.android.ui.Suggestions
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.TopBar
import sh.tucano.android.ui.TypingBubble
import sh.tucano.android.ui.When
import sh.tucano.android.ui.WorkingDots
import sh.tucano.android.ui.activeRun
import sh.tucano.android.ui.body
import sh.tucano.android.ui.inline
import sh.tucano.android.ui.t
import sh.tucano.android.ui.tp
import sh.tucano.core.Agent
import sh.tucano.core.Author
import sh.tucano.core.Conversation
import sh.tucano.core.Message
import sh.tucano.core.Routine
import sh.tucano.core.Run

// A conversation (Chat.swift): its messages, live as the agents write, and the field to talk to
// them. The field is in TalkComposer.kt, the dictation in TalkDictation.kt.

/** A conversation: its messages, live as the agents write, and the field to talk to them. A thread: its first message on top, its replies below. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChatScreen(conversationId: String, threadRootId: String?) {
    val store = LocalStore.current
    val nav = LocalNav.current
    var channelSettings by remember { mutableStateOf(false) }
    var summary by remember { mutableStateOf(false) }

    // The thread's first message as it is now (its run goes on while the thread is open).
    val threadRoot = threadRootId?.let { store.messageById(it) }
    val all = shown(if (threadRoot != null) listOf(threadRoot) + store.thread(threadRoot.id) else store.timeline(conversationId))
    val conversation = store.conversation(conversationId)

    // On screen: its notifications quiet, read on the server. (Only the tab shown is composed.)
    DisposableEffect(conversationId) {
        store.opened(conversationId)
        onDispose { store.closed(conversationId) }
    }
    LaunchedEffect(all.size) { if (store.openConversation == conversationId) store.markRead(conversationId) }
    // Deleted (here or elsewhere): back out of it.
    var existed by remember { mutableStateOf(conversation != null) }
    LaunchedEffect(conversation == null) {
        if (existed && conversation == null) nav.back()
        existed = conversation != null
    }

    // A soft tap when a message arrives, a success one when a reply is done.
    val haptic = LocalHapticFeedback.current
    val lastStatus = all.lastOrNull()?.run?.status
    var seenStatus by remember { mutableStateOf(lastStatus) }
    LaunchedEffect(lastStatus) {
        if (seenStatus != null && seenStatus != "done" && lastStatus == "done") haptic.performHapticFeedback(HapticFeedbackType.Confirm)
        seenStatus = lastStatus
    }
    var seenCount by remember { mutableIntStateOf(all.size) }
    LaunchedEffect(all.size) {
        if (all.size > seenCount) haptic.performHapticFeedback(HapticFeedbackType.ContextClick)
        seenCount = all.size
    }

    // The bar's color: a DM's agent's, soft; a channel's, the panel.
    val dmAgent = conversation?.takeIf { !it.isChannel }?.let { store.agent(it.name) }
    val headerTint = when {
        threadRootId != null || conversation == null -> Theme.bg
        dmAgent != null -> Theme.agentSoft(dmAgent.color, dmAgent.customColor)
        else -> Theme.panel
    }

    Column(Modifier.fillMaxSize().background(Theme.bg).windowInsetsPadding(WindowInsets.navigationBars.union(WindowInsets.ime))) {
        TopBar(
            title = if (threadRootId == null) conversation?.let { store.title(it) } ?: "" else t("Thread"),
            onBack = { nav.back() },
            background = headerTint,
            center = if (threadRootId == null && conversation != null) ({ ChatHeader(conversation) { channelSettings = true } }) else null,
            actions = {
                if (threadRootId == null && conversation != null) {
                    MoreMenu(conversation, dmAgent, openChannel = { channelSettings = true }, openSummary = { summary = true })
                }
                if (threadRootId != null) {
                    val label = t("Resumo")
                    Box(Modifier.size(44.dp).clip(CircleShape).clickable { summary = true }.semantics { contentDescription = label }, contentAlignment = Alignment.Center) {
                        Icon(MaterialIcons.AutoMirrored.Rounded.Notes, null, tint = Theme.actionText, modifier = Modifier.size(22.dp))
                    }
                }
            },
        )
        Box(Modifier.weight(1f).fillMaxWidth()) {
            MessageList(conversationId, threadRootId, all)
        }
        Composer(conversationId = conversationId, thread = threadRootId)
    }
    if (channelSettings) ChannelSettings(id = conversationId, onDismiss = { channelSettings = false })
    if (summary) SummarySheet(conversationId = conversationId, threadRoot = threadRoot, onDismiss = { summary = false })
}

/**
 * The message that sent a question card's answers says nothing the card doesn't: it's left out
 * here, unless something was written in the field beyond them (then it stays, whole). Found by the
 * link the card keeps (run.answerMessage), never by the text. Everywhere else it stays.
 */
private fun shown(messages: List<Message>): List<Message> {
    val bare = messages.mapNotNull { m -> m.run?.takeIf { it.answerTyped.isNullOrBlank() }?.answerMessage }.toSet()
    return if (bare.isEmpty()) messages else messages.filter { it.id !in bare || !it.author.isHuman }
}

/** The messages: a plain column in a scroll, the latest 50 (more on demand), opened at the end and following it while the person is there. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun MessageList(conversationId: String, threadRootId: String?, all: List<Message>) {
    val store = LocalStore.current
    val scope = rememberCoroutineScope()
    val density = LocalDensity.current
    val keyboard = LocalSoftwareKeyboardController.current
    val scroll = rememberScrollState()
    var shown by rememberSaveable(conversationId, threadRootId) { mutableIntStateOf(50) } // the latest ones; earlier ones on demand
    var atBottom by rememberSaveable(conversationId, threadRootId) { mutableStateOf(true) } // the end of the conversation is on screen
    var placed by remember { mutableStateOf(false) } // opened at the end: shown only once it's there
    var loadingOlder by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }

    // A plain column, not a lazy one (as the iPhone's 1.1.1): with rows of unknown height a lazy list
    // anchored at the end guesses wrong. What's shown is a window (the latest 50), so this stays light.
    val messages = all.takeLast(shown)
    val more = all.size > messages.size || (threadRootId == null && conversationId !in store.wholeHistory && all.size >= 50)

    FollowsEnd(scroll, atBottom = { atBottom }, setAtBottom = { atBottom = it }, placed = { placed = true }, threshold = with(density) { 60.dp.toPx() })
    // A new last message: down to it when the person is at the end, or when they sent it.
    val last = all.lastOrNull()
    var seenLast by remember { mutableStateOf(last?.id) }
    LaunchedEffect(last?.id) {
        if (last == null || last.id == seenLast) return@LaunchedEffect
        seenLast = last.id
        if (atBottom || store.isMine(last.author)) {
            withFrameNanos { }
            scroll.animateScrollTo(scroll.maxValue)
        }
    }
    (all.lastOrNull { it.run?.isWorking == true } ?: last)?.let { FollowTail(store.live(it), atBottom = { atBottom }, scroll) }

    /** Fifty more from what's here, or from the server once what's here is all shown; the view keeps its place. */
    fun earlier() {
        fun grow() {
            val before = scroll.maxValue
            val at = scroll.value
            atBottom = false
            shown += 50
            scope.launch {
                withTimeoutOrNull(1000) { snapshotFlow { scroll.maxValue }.first { it != before } }
                scroll.scrollTo(at + (scroll.maxValue - before))
            }
        }
        if (all.size > messages.size) { grow(); return }
        loadingOlder = true
        scope.launch {
            if (store.loadOlder(conversationId)) grow()
            loadingOlder = false
        }
    }

    // Dragging the list down puts the keyboard away, as the iPhone's does.
    val dismissKeyboard = remember(keyboard) {
        object : NestedScrollConnection {
            override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset {
                if (source == NestedScrollSource.UserInput && available.y > 6f) keyboard?.hide()
                return Offset.Zero
            }
        }
    }

    PullToRefreshBox(
        isRefreshing = refreshing,
        onRefresh = { scope.launch { refreshing = true; store.reload(); refreshing = false } },
        modifier = Modifier.fillMaxSize(),
    ) {
        Column(
            Modifier.fillMaxSize().nestedScroll(dismissKeyboard).verticalScroll(scroll).padding(vertical = 8.dp).graphicsLayer { alpha = if (placed) 1f else 0f },
        ) {
            val conversation = store.conversation(conversationId)
            if (more) {
                Box(Modifier.fillMaxWidth().padding(vertical = 12.dp), contentAlignment = Alignment.Center) {
                    Row(
                        Modifier.heightIn(min = 34.dp).clip(CircleShape).background(Theme.accent.copy(alpha = 0.14f))
                            .clickable(enabled = !loadingOlder, role = Role.Button) { earlier() }.padding(horizontal = 14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        if (loadingOlder) {
                            CircularProgressIndicator(strokeWidth = 2.dp, color = Theme.accent, modifier = Modifier.size(16.dp))
                        } else {
                            Icon(Icons.ArrowCircleUp, null, tint = Theme.accent, modifier = Modifier.size(16.dp))
                            Text(t("Mostrar anteriores"), style = body(13, FontWeight.SemiBold), color = Theme.accent)
                        }
                    }
                }
            } else if (threadRootId == null && !conversation?.topic.isNullOrEmpty()) {
                Text(conversation.topic.orEmpty(), style = body(13), color = Theme.text2, modifier = Modifier.padding(horizontal = 20.dp, vertical = 12.dp))
            }
            if (all.isEmpty() && threadRootId == null && conversation != null && !conversation.isChannel) {
                store.agent(conversation.name)?.let { Hello(it, conversationId) }
            }
            messages.forEachIndexed { i, m ->
                val grouped = i > 0 && together(messages[i - 1], m)
                val tail = i + 1 >= messages.size || !together(m, messages[i + 1])
                androidx.compose.runtime.key(m.id) {
                    MessageRow(m, grouped = grouped, tail = tail, inThread = threadRootId != null) { store.go(Route.Thread(conversationId, m.id)) }
                }
                if (threadRootId != null && i == 0 && all.size > 1) {
                    Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Box(Modifier.weight(1f).height(1.dp).background(Theme.border))
                        Text(if (all.size == 2) t("1 resposta") else tp("%lld respostas", all.size - 1), style = body(12), color = Theme.text3)
                        Box(Modifier.weight(1f).height(1.dp).background(Theme.border))
                    }
                }
            }
            Spacer(Modifier.height(8.dp))
        }
    }
}

/** One after the other from the same author, close in time: one group, one name over it. */
private fun together(a: Message, b: Message): Boolean = a.author == b.author && b.at - a.at < 5 * 60_000 && a.run?.isWorking != true

/**
 * Whether the end of the conversation is on screen, from where the scroll is, and the view kept
 * there while what's below grows (a reply, a picture that loads). The first time, it goes to the end.
 */
@Composable
private fun FollowsEnd(scroll: androidx.compose.foundation.ScrollState, atBottom: () -> Boolean, setAtBottom: (Boolean) -> Unit, placed: () -> Unit, threshold: Float) {
    LaunchedEffect(scroll) {
        snapshotFlow { scroll.maxValue }.collect { max ->
            if (max == Int.MAX_VALUE) return@collect // not laid out yet
            if (atBottom() && scroll.value != max) scroll.scrollTo(max)
            placed()
        }
    }
    LaunchedEffect(scroll) {
        snapshotFlow { scroll.value }.collect { v ->
            val max = scroll.maxValue
            if (max == Int.MAX_VALUE) return@collect
            val end = v >= max - threshold
            if (end != atBottom()) setAtBottom(end)
        }
    }
}

/** Takes the view along while the reply being written grows, only when the person is at the end. Only this follows the words. */
@Composable
private fun FollowTail(live: sh.tucano.android.app.LiveText, atBottom: () -> Boolean, scroll: androidx.compose.foundation.ScrollState) {
    LaunchedEffect(live) {
        snapshotFlow { live.text }.collect {
            if (atBottom()) {
                withFrameNanos { }
                scroll.scrollTo(scroll.maxValue)
            }
        }
    }
}

/** Who you're talking to, in the bar: a channel's faces and who's working, or the agent and what it's doing. */
@Composable
private fun ChatHeader(c: Conversation, openChannel: () -> Unit) {
    val store = LocalStore.current
    val nav = LocalNav.current
    if (c.isChannel) {
        val members = c.members.mapNotNull { store.agent(it) }
        val busy = members.filter { store.isWorking(it.id) }
        val hint = t("Abre o canal")
        Row(
            Modifier.fillMaxWidth().clickable(onClickLabel = hint, role = Role.Button, onClick = openChannel),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            GroupFace(members, 40.dp, working = busy.isNotEmpty(), ring = Theme.panel)
            Column {
                Text("# ${c.name}", style = body(17, FontWeight.Bold), color = Theme.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(
                    when {
                        busy.isEmpty() -> tp("%lld agentes", c.members.size)
                        busy.size == 1 -> t("%@ está trabalhando…", busy[0].name)
                        else -> t("%lld trabalhando…", busy.size)
                    },
                    style = body(13), color = if (busy.isEmpty()) Theme.text3 else Theme.actionText, maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
            }
        }
    } else {
        val a = store.agent(c.name) ?: return
        val working = store.isWorking(a.id)
        val hint = t("Abre a página de %@", a.name)
        Row(
            Modifier.fillMaxWidth().clickable(onClickLabel = hint, role = Role.Button) { nav.open(Route.Agent(a.id)) },
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            AgentFace(a, 40.dp, working = working)
            Column {
                Text(a.name, style = body(17, FontWeight.Bold), color = Theme.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(
                    if (working) Activity.word(store.activeRun(a.id)) else a.role,
                    style = body(13, if (working) FontWeight.SemiBold else FontWeight.Normal),
                    color = if (working) Theme.actionText else Theme.agentText(a.color, a.customColor),
                    maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

/** The "⋯" menu: the channel, the agent's page, the summary. */
@Composable
private fun MoreMenu(c: Conversation, agent: Agent?, openChannel: () -> Unit, openSummary: () -> Unit) {
    val nav = LocalNav.current
    var open by remember { mutableStateOf(false) }
    val label = t("Mais opções")
    Box {
        Box(Modifier.size(44.dp).clip(CircleShape).clickable { open = true }.semantics { contentDescription = label }, contentAlignment = Alignment.Center) {
            Icon(Icons.MoreHoriz, null, tint = Theme.text, modifier = Modifier.size(24.dp))
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }, containerColor = Theme.panel, shape = RoundedCornerShape(16.dp)) {
            if (c.isChannel) MenuItem(t("Canal"), Icons.Info) { open = false; openChannel() }
            if (!c.isChannel && agent != null) MenuItem(t("Ver %@", agent.name), Icons.AccountCircle) { open = false; nav.open(Route.Agent(agent.id)) }
            MenuItem(t("Resumo da conversa"), MaterialIcons.AutoMirrored.Rounded.Notes) { open = false; openSummary() }
        }
    }
}

@Composable
internal fun MenuItem(title: String, icon: ImageVector, color: Color = Theme.text, onClick: () -> Unit) {
    DropdownMenuItem(
        text = { Text(title, style = body(16), color = color) },
        leadingIcon = { Icon(icon, null, tint = color, modifier = Modifier.size(20.dp)) },
        onClick = onClick,
        colors = MenuDefaults.itemColors(textColor = color),
    )
}

/** A conversation with an agent that hasn't started: its hello, and a few things to ask it, a tap away. */
@Composable
private fun Hello(agent: Agent, conversationId: String) {
    val store = LocalStore.current
    val haptic = LocalHapticFeedback.current
    var sending by remember { mutableStateOf<String?>(null) } // the example on its way: one tap, one message
    val examples = if (agent.kind == "tuca") emptyList() else Suggestions.examples(agent)
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(top = 10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(
            Greeting.line(agent, store.me?.firstName),
            style = body(16, lineHeight = 22.sp), color = Theme.text,
            modifier = Modifier.widthIn(max = 300.dp).background(Theme.panel, BubbleShape(mine = false)).padding(horizontal = 16.dp, vertical = 13.dp),
        )
        if (examples.isNotEmpty()) {
            val hint = t("Envia esta mensagem")
            Flow(spacing = 8.dp) {
                for (e in examples) {
                    Text(
                        e,
                        style = body(14, FontWeight.SemiBold), color = Theme.agentText(agent.color, agent.customColor),
                        modifier = Modifier.heightIn(min = 36.dp).clip(CircleShape).background(Theme.agentSoft(agent.color, agent.customColor))
                            .clickable(onClickLabel = hint, role = Role.Button) {
                                if (sending != null) return@clickable
                                haptic.performHapticFeedback(HapticFeedbackType.ContextClick)
                                sending = e
                                store.launch { store.send(e, conversationId); sending = null }
                            }
                            .padding(horizontal = 14.dp, vertical = 9.dp),
                    )
                }
            }
        }
    }
}

/** One message: who, when, what, and for an agent's reply, how it's going. A long press: copy it, keep it in the wiki, report it. */
@Composable
private fun MessageRow(message: Message, grouped: Boolean, tail: Boolean, inThread: Boolean, openThread: () -> Unit) {
    val store = LocalStore.current
    val context = LocalContext.current
    val haptic = LocalHapticFeedback.current
    val density = LocalDensity.current
    // The text as it streams in (Store.live): only this row redraws while an agent writes. A request
    // written before what counts as finished left the conversation still carries that line: not shown.
    val text = shownText(message, store.live(message).text)
    val mine = store.isMine(message.author)
    // Who said it, when it's someone else's words: an agent's reply or a teammate's message.
    val reportable: String? = when {
        mine -> null
        message.author.agentId != null -> store.agent(message.author.agentId)?.name ?: t("Agente")
        message.author.personId != null -> store.name(message.author.personId)
        else -> null
    }
    val hasMenu = text.isNotEmpty() || reportable != null
    var menu by remember { mutableStateOf(false) }
    var at by remember { mutableStateOf(DpOffset.Zero) }
    var height by remember { mutableIntStateOf(0) }
    val copy = t("Copiar")
    val more = t("Mais opções")
    Box(
        Modifier.fillMaxWidth().onSizeChanged { height = it.height }
            .then(
                if (hasMenu) Modifier.pointerInput(message.id) {
                    detectTapGestures(onLongPress = { p ->
                        haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                        at = with(density) { DpOffset(p.x.toDp(), (p.y - height).toDp()) }
                        menu = true
                    })
                }.semantics { onLongClick(label = more) { menu = true; true } } else Modifier,
            ),
    ) {
        when (val author = message.author) {
            is Author.Person -> if (mine) Mine(message, text, grouped, tail, inThread, openThread) else Someone(message, author.id, text, grouped, tail, inThread, openThread)
            Author.Me -> Mine(message, text, grouped, tail, inThread, openThread)
            Author.System -> SystemLine(text)
            else -> cameBack(message)?.let { ReturnedLine(it, text) } ?: Theirs(message, text, grouped, tail, inThread, openThread)
        }
        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }, offset = at, containerColor = Theme.panel, shape = RoundedCornerShape(16.dp)) {
            if (text.isNotEmpty()) {
                MenuItem(copy, Icons.ContentCopy) {
                    menu = false
                    context.getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText("Tucano", text))
                }
                MenuItem(t("Guardar na wiki"), MaterialIcons.AutoMirrored.Rounded.LibraryBooks) { menu = false; keepInWiki(message, store, haptic) }
            }
            // Something an agent or someone else said that shouldn't be there: an e-mail to us.
            if (reportable != null) {
                MenuItem(t("Denunciar"), Icons.Flag, color = Theme.danger) {
                    menu = false
                    runCatching { context.startActivity(Intent(Intent.ACTION_SENDTO, Help.report(message, reportable, store.server.name)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                }
            }
        }
    }
}

/** Hands a message to the wiki's curator, and says what came of it. */
internal fun keepInWiki(message: Message, store: Store, haptic: HapticFeedback) {
    store.launch {
        try {
            val n = store.request("wikiKeepMessage", mapOf("messageId" to js(message.id)))?.plain?.toDoubleOrNull()?.toInt() ?: 0
            haptic.performHapticFeedback(HapticFeedbackType.Confirm)
            store.notice = when (n) {
                0 -> t("O curador não achou nada novo pra guardar")
                1 -> t("1 mudança na wiki esperando você")
                else -> tp("%lld mudanças na wiki esperando você", n)
            }
        } catch (e: Refusal) {
            store.problem = e.why
        }
    }
}

@Composable
private fun Mine(message: Message, text: String, grouped: Boolean, tail: Boolean, inThread: Boolean, openThread: () -> Unit) {
    val store = LocalStore.current
    val made = store.artifacts(message.id)
    Row(Modifier.fillMaxWidth().padding(start = 16.dp + 56.dp, end = 16.dp).padding(top = if (grouped) 3.dp else 12.dp), horizontalArrangement = Arrangement.End) {
        Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
            if (made.isNotEmpty()) ArtifactStrip(made)
            if (text.isNotEmpty() || made.isEmpty()) {
                TalkText(
                    text, size = 16, color = Color.White, links = Color.White, quote = Color.White.copy(alpha = 0.85f),
                    modifier = Modifier.background(Theme.action, BubbleShape(mine = true, tail = tail)).padding(horizontal = 16.dp, vertical = 12.dp),
                )
            }
            ThreadChip(message, inThread, openThread)
        }
    }
}

/** Someone else of the team: their initials, their name, their words on the left. */
@Composable
private fun Someone(message: Message, id: String, text: String, grouped: Boolean, tail: Boolean, inThread: Boolean, openThread: () -> Unit) {
    val store = LocalStore.current
    val p = store.person(id)
    Row(Modifier.fillMaxWidth().padding(start = 14.dp, end = 14.dp + 28.dp).padding(top = if (grouped) 3.dp else 14.dp), verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        if (!tail) Spacer(Modifier.width(34.dp)) else PersonFace(p, 34.dp)
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            if (!grouped) {
                Row(Modifier.padding(start = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(p?.name ?: t("Alguém que saiu"), style = body(15, FontWeight.Bold), color = Theme.text)
                    Text(When.ago(message.at), style = body(12), color = Theme.text3)
                }
            }
            if (text.isNotEmpty()) {
                TalkText(text, modifier = Modifier.background(Theme.accentSoft, BubbleShape(mine = false, tail = tail)).padding(horizontal = 16.dp, vertical = 12.dp))
            }
            val made = store.artifacts(message.id)
            if (made.isNotEmpty()) ArtifactStrip(made)
            ThreadChip(message, inThread, openThread)
        }
    }
}

@Composable
private fun SystemLine(text: String) {
    val open = LocalOpenUrl.current
    Box(Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 8.dp), contentAlignment = Alignment.Center) {
        Text(
            inline(text, Theme.accent, open), style = body(13), color = Theme.text3, textAlign = TextAlign.Center,
            modifier = Modifier.background(Theme.sunk.copy(alpha = 0.7f), RoundedCornerShape(50)).padding(horizontal = 12.dp, vertical = 6.dp),
        )
    }
}

/** An agent's reply. In a channel, its face and name over it; in a DM the header already says who. */
@Composable
private fun Theirs(message: Message, text: String, grouped: Boolean, tail: Boolean, inThread: Boolean, openThread: () -> Unit) {
    val store = LocalStore.current
    val agent = store.agent(message.author.agentId)
    // The routine that posted it, when one did.
    val routine: Routine? = (message.author as? Author.Routine)?.let { r -> store.routines.firstOrNull { it.id == r.id } }
    val working = message.run?.isWorking == true
    val color = if (routine == null) Theme.agentText(agent?.color ?: "graphite", agent?.customColor) else Theme.actionText
    val inChannel = store.conversation(message.conversationId)?.isChannel == true
    val named = inChannel || routine != null
    Row(
        Modifier.fillMaxWidth().padding(start = if (named) 14.dp else 16.dp, end = (if (named) 14.dp else 16.dp) + 28.dp).padding(top = if (grouped) 3.dp else 14.dp),
        verticalAlignment = Alignment.Bottom,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        if (named) {
            when {
                !tail -> Spacer(Modifier.width(34.dp))
                routine != null -> Box(Modifier.size(34.dp).background(Theme.accentSoft, RoundedCornerShape(10.dp)), contentAlignment = Alignment.Center) {
                    Icon(Icons.History, null, tint = Theme.actionText, modifier = Modifier.size(18.dp))
                }
                else -> AgentFace(agent, 34.dp, working = working)
            }
        }
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (named && !grouped) {
                Row(Modifier.padding(start = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(routine?.let { t("Rotina · %@", it.name) } ?: agent?.name ?: t("Agente"), style = body(15, FontWeight.Bold), color = color)
                    Text(When.ago(message.at), style = body(12), color = Theme.text3)
                }
            }
            if (text.isEmpty() && working) {
                TypingBubble(currentStep(message.run))
            } else {
                message.run?.let { run -> if (run.isWorking || run.steps.isNotEmpty()) RunHeader(run) }
                // A reply that only handed work on (Tucano 0.2.34): the chip under it says what's going on, and
                // whatever it wrote anyway waits behind a link; the agent speaks when the work comes back.
                val run = message.run
                val quiet = run != null && run.asks.isNotEmpty() && run.status == "done" && run.question == null && run.questions.isEmpty()
                var showSaid by remember(message.id) { mutableStateOf(false) }
                if (text.isNotEmpty() && quiet && !showSaid) {
                    Text(t("Ver o que escreveu"), style = body(12, FontWeight.SemiBold), color = Theme.actionText, modifier = Modifier.padding(start = 4.dp).clickable(role = Role.Button) { showSaid = true })
                } else if (text.isNotEmpty()) {
                    Column(
                        Modifier.background(Theme.panel, BubbleShape(mine = false, tail = tail)).padding(horizontal = 16.dp, vertical = 13.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        TalkText(text, size = 16)
                        if (!working) SourceChips(text)
                    }
                }
            }
            val made = store.artifacts(message.id)
            if (made.isNotEmpty()) ArtifactStrip(made)
            if (text.contains("`/")) CitedFiles(message)
            message.run?.let { RunFooter(message, it) }
            message.run?.let { run -> if (run.ask != null || run.asks.isNotEmpty()) AskNotes(message, run) }
            if (message.run?.agentDraft != null) DraftCard(message)
            ThreadChip(message, inThread, openThread)
        }
    }
}

/** What it's doing now, for the typing bubble: "Leu · relatorio.md". */
private fun currentStep(run: Run?): String {
    val s = run?.steps?.lastOrNull { it.status == "running" } ?: run?.steps?.lastOrNull() ?: return t("pensando…")
    return listOfNotNull(s.label, s.detail).filter { it.isNotEmpty() }.joinToString(" · ")
}

/** The sites the reply cites, as small chips: two, and how many more (a tap shows them all). */
@Composable
private fun SourceChips(text: String) {
    val links = remember(text) { Sources.links(text) }
    if (links.isEmpty()) return
    val open = LocalOpenUrl.current
    var all by remember { mutableStateOf(false) }
    val shown = if (all || links.size <= 3) links else links.take(2)
    Flow(spacing = 6.dp) {
        for (u in shown) {
            val label = t("Abrir %@", Sources.site(u))
            Row(
                Modifier.heightIn(min = 28.dp).clip(CircleShape).background(Theme.bg).clickable(role = Role.Button) { open(u.toString()) }
                    .semantics { contentDescription = label }.padding(horizontal = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Box(Modifier.size(14.dp).background(Sources.color(u), CircleShape))
                Text(Sources.site(u), style = body(12, FontWeight.SemiBold), color = Theme.text2, maxLines = 1)
            }
        }
        if (shown.size < links.size) {
            val label = t("Mostrar mais %lld fontes", links.size - shown.size)
            Box(
                Modifier.heightIn(min = 28.dp).clip(CircleShape).background(Theme.bg).clickable(role = Role.Button) { all = true }
                    .semantics { contentDescription = label }.padding(horizontal = 10.dp),
                contentAlignment = Alignment.Center,
            ) { Text("+${links.size - shown.size}", style = body(12, FontWeight.SemiBold), color = Theme.text2) }
        }
    }
}

/** A channel message's replies: how many, the latest, a tap into the thread. Or a way to start one. */
@Composable
private fun ThreadChip(message: Message, inThread: Boolean, openThread: () -> Unit) {
    val store = LocalStore.current
    // Threads are a channel's thing: in a direct conversation the replies are already in line.
    val inChannel = store.conversation(message.conversationId)?.isChannel == true
    val n = if (inThread || !inChannel) 0 else store.replies(message.id)
    val last = if (n > 0) store.lastReply(message.id) else null
    if (last != null) {
        val who = store.agent(last.author.agentId)
        Row(
            Modifier.widthIn(max = 300.dp).clip(RoundedCornerShape(16.dp)).background(Theme.panel).clickable(role = Role.Button, onClick = openThread).padding(horizontal = 12.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            val personId = last.author.personId
            when {
                personId != null && !store.isMine(last.author) -> PersonFace(store.person(personId), 18.dp)
                last.author.isHuman -> Icon(Icons.Person, null, tint = Theme.text2, modifier = Modifier.size(14.dp))
                else -> AgentFace(who, 18.dp, working = last.run?.isWorking == true)
            }
            Column(Modifier.weight(1f, fill = false), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                Text(if (n == 1) t("1 resposta · %@", When.ago(last.at)) else t("%lld respostas · %@", n, When.ago(last.at)), style = body(11, FontWeight.SemiBold), color = Theme.actionText)
                val line = if (last.run?.isWorking == true) {
                    t("%@ está respondendo…", who?.name ?: t("Agente"))
                } else {
                    val name = if (last.author.isHuman) store.name(last.author.personId ?: store.you) else who?.name ?: t("Agente")
                    "$name: " + last.text.replace(Regex("[*_`#>]"), "")
                }
                Text(line, style = body(12), color = Theme.text2, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Icon(MaterialIcons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = Theme.text3, modifier = Modifier.size(14.dp))
        }
    } else if (!inThread && inChannel && (message.author.agentId != null || (message.author.personId != null && !store.isMine(message.author))) && message.run?.isWorking != true) {
        Box(Modifier.heightIn(min = 28.dp).clickable(role = Role.Button, onClick = openThread), contentAlignment = Alignment.CenterStart) {
            Text(t("Responder em thread"), style = body(12), color = Theme.text3)
        }
    }
}

/** While it works: what it's doing now. After: what it did, in a pill ("Leu 12 sites em 48 s"); a tap opens the steps it took. */
@Composable
private fun RunHeader(run: Run) {
    val haptic = LocalHapticFeedback.current
    var open by remember { mutableStateOf(false) }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (run.isWorking) {
            val s = run.steps.lastOrNull { it.status == "running" } ?: run.steps.lastOrNull()
            val current = s?.let { listOfNotNull(it.label, it.detail).filter { x -> x.isNotEmpty() }.joinToString(" · ") } ?: t("Pensando…")
            Row(Modifier.padding(start = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                WorkingDots()
                androidx.compose.animation.Crossfade(current, label = "step") { c -> Text(c, style = body(15), color = Theme.text2, maxLines = 1, overflow = TextOverflow.Ellipsis) }
            }
        }
        if (run.steps.isNotEmpty()) {
            val hint = if (open) t("Esconde os passos") else t("Mostra os passos")
            val turn by animateFloatAsState(if (open) 90f else 0f, label = "chevron")
            Row(
                Modifier.heightIn(min = 34.dp).clip(CircleShape).background(Theme.sunk)
                    .clickable(onClickLabel = hint, role = Role.Button) { haptic.performHapticFeedback(HapticFeedbackType.SegmentTick); open = !open }
                    .padding(horizontal = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                val icon = when {
                    run.isWorking -> Icons.MoreHoriz
                    run.steps.any { it.status == "error" } -> Icons.PriorityHigh
                    else -> Icons.Check
                }
                Icon(icon, null, tint = Theme.text2, modifier = Modifier.size(14.dp))
                Text(
                    if (run.isWorking) (if (run.steps.size == 1) t("1 passo") else t("%lld passos", run.steps.size)) else Activity.summary(run),
                    style = body(13, FontWeight.SemiBold), color = Theme.text2, maxLines = 1,
                )
                Icon(MaterialIcons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = Theme.text2, modifier = Modifier.size(14.dp).rotate(turn))
            }
            AnimatedVisibility(open, enter = fadeIn() + expandVertically(), exit = fadeOut() + shrinkVertically()) {
                Column(
                    Modifier.widthIn(max = 330.dp).background(Theme.panel.copy(alpha = 0.7f), RoundedCornerShape(18.dp)).padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    for (s in run.steps) {
                        Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            val (icon, tint) = when (s.status) {
                                "error" -> Icons.Cancel to Theme.danger
                                "running" -> Icons.TripOrigin to Theme.actionText
                                else -> Icons.CheckCircle to Theme.good
                            }
                            Icon(icon, null, tint = tint, modifier = Modifier.size(16.dp).padding(top = 1.dp))
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(s.label, style = body(13, FontWeight.Medium), color = Theme.text)
                                s.detail?.takeIf { it.isNotEmpty() }?.let { Text(it, style = body(12), color = Theme.text3, maxLines = 2, overflow = TextOverflow.Ellipsis) }
                            }
                            s.ms?.let { Text(When.duration(it), style = body(11).copy(fontFeatureSettings = "tnum"), color = Theme.text3) }
                        }
                    }
                }
            }
        }
    }
}

/** How it ended, when it needs something: a question (and what was answered), a failure, a stop. */
@Composable
private fun RunFooter(message: Message, run: Run) {
    val store = LocalStore.current
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (run.isWorking) {
            PillButton(t("Parar"), Icons.Stop, Theme.chip, Theme.text) { store.launch { store.stop(message) } }
        }
        // The question it asked (ask_user), as a card: answered there, or what was answered.
        ReplyQuestionCard(message, run)
        val approval = run.approvalId?.let { id -> store.approvals.firstOrNull { it.id == id } }
        if (run.status == "waiting_approval" && approval != null && approval.isPending) ApprovalCard(approval)
        if (run.status in listOf("failed", "interrupted", "stopped", "limit_reached")) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                run.error?.let { Text(it, style = body(16), color = Theme.danger) }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    // A cut reply that got work done goes on from there first; Try again starts over.
                    if (run.canContinue) {
                        PillButton(t("Continuar"), Icons.PlayArrow, Theme.action, Color.White) { store.launch { store.continueRun(message) } }
                    }
                    PillButton(t("Tentar de novo"), Icons.Refresh, Theme.accentSoft, Theme.actionText) { store.launch { store.retry(message) } }
                }
            }
        }
        if (run.status == "paused") {
            PillButton(t("Continuar"), Icons.PlayArrow, Theme.action, Color.White) { store.launch { store.continueRun(message) } }
        }
    }
}
