package sh.tucano.android.screens

import android.Manifest
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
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
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.app.NotificationManagerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.launch
import sh.tucano.android.app.LocalNav
import sh.tucano.android.app.LocalStore
import sh.tucano.android.app.Notifications
import sh.tucano.android.app.Refusal
import sh.tucano.android.app.Route
import sh.tucano.android.app.Store
import sh.tucano.android.app.emphasized
import sh.tucano.android.app.markdownSafe
import sh.tucano.android.ui.Activity
import sh.tucano.android.ui.AgentFace
import sh.tucano.android.ui.IconTile
import sh.tucano.android.ui.Icons
import sh.tucano.android.ui.L10n
import sh.tucano.android.ui.Pill
import sh.tucano.android.ui.Screen
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.When
import sh.tucano.android.ui.activeRun
import sh.tucano.android.ui.body
import sh.tucano.android.ui.card
import sh.tucano.android.ui.display
import sh.tucano.android.ui.t
import sh.tucano.core.Agent
import sh.tucano.core.Approval
import sh.tucano.core.Message
import sh.tucano.core.Question
import sh.tucano.core.Routine
import java.time.LocalDate
import java.time.LocalTime
import java.time.format.DateTimeFormatter
import java.util.Locale

// The first tab, quiet on purpose (Hoje.dc.html, Today.swift): a greeting, the team at work in one
// line, the first steps while they matter, what needs you one card at a time, and a field to ask
// the team.

/** Something that waits on this person, as a card on Hoje. */
private sealed class Need {
    data class Ask(val q: Question) : Need()
    data class Approve(val a: Approval) : Need()
    data class Legacy(val m: Message) : Need()

    val id: String
        get() = when (this) {
            is Approve -> "a" + a.id
            is Legacy -> "q" + m.id
            is Ask -> "k" + q.id
        }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TodayScreen(openConversation: (String) -> Unit) {
    val store = LocalStore.current
    val scope = rememberCoroutineScope()
    var deciding by remember { mutableStateOf<Approval?>(null) }
    var refusingAtStart by remember { mutableStateOf(false) }
    var answering by remember { mutableStateOf<Question?>(null) }
    var refreshing by remember { mutableStateOf(false) }
    val dictation = rememberDictation()

    // Dictation that couldn't start says why (a permission, the microphone in a call).
    LaunchedEffect(dictation.problem) { dictation.problem?.let { store.problem = it; dictation.problem = null } }

    // Questions first: an agent is paused until someone answers.
    val needs: List<Need> = store.asked.map { Need.Ask(it) } + store.pendingApprovals.map { Need.Approve(it) } + store.questions.map { Need.Legacy(it) }
    val anyoneWorking = store.team.any { store.isWorking(it.id) }

    Column(Modifier.fillMaxSize().background(Theme.bg).windowInsetsPadding(WindowInsets.ime)) {
        PullToRefreshBox(
            isRefreshing = refreshing,
            onRefresh = { scope.launch { refreshing = true; store.reload(); refreshing = false } },
            modifier = Modifier.weight(1f).fillMaxWidth(),
        ) {
            Column(
                Modifier.fillMaxSize().verticalScroll(rememberScrollState()).windowInsetsPadding(WindowInsets.statusBars).padding(top = 8.dp, bottom = 24.dp).animateContentSize(),
                verticalArrangement = Arrangement.spacedBy(22.dp),
            ) {
                Column(Modifier.padding(horizontal = 20.dp), verticalArrangement = Arrangement.spacedBy(22.dp)) {
                    Hello()
                    if (store.team.isNotEmpty()) TeamLine(openConversation)
                }
                // The owner's first steps (FirstSteps.swift): notifications are one of them. Someone
                // who isn't an admin doesn't get those steps, so the notifications card is theirs.
                Box(Modifier.padding(horizontal = 20.dp)) { FirstSteps() }
                if (!store.isAdmin) AlertsCard(Modifier.padding(horizontal = 20.dp))
                if (needs.isNotEmpty()) {
                    NeedsYou(
                        needs,
                        Modifier.padding(top = 8.dp),
                        openConversation = openConversation,
                        decide = { a, refusing -> refusingAtStart = refusing; deciding = a },
                        answer = { answering = it },
                    )
                } else if (!anyoneWorking) {
                    AllClear(Modifier.padding(horizontal = 20.dp))
                }
            }
        }
        AskBar(dictation, openConversation)
    }
    deciding?.let { a -> ApprovalSheet(a, refusingAtStart = refusingAtStart, openConversation = openConversation, onDismiss = { deciding = null }) }
    answering?.let { q -> AnswerSheet(q, openConversation = openConversation, onDismiss = { answering = null }) }
}

// MARK: the greeting

@Composable
private fun Hello() {
    val store = LocalStore.current
    val locale = if (L10n.isEnglish) Locale.US else Locale.forLanguageTag("pt-BR")
    val date = LocalDate.now().format(DateTimeFormatter.ofPattern(if (L10n.isEnglish) "EEEE, MMMM d" else "EEEE, d 'de' MMMM", locale)).replaceFirstChar { it.uppercase() }
    val h = LocalTime.now().hour
    val name = store.me?.firstName
    val greeting = if (name.isNullOrEmpty()) {
        if (h < 12) t("Bom dia") else if (h < 18) t("Boa tarde") else t("Boa noite")
    } else {
        if (h < 12) t("Bom dia, %@", name) else if (h < 18) t("Boa tarde, %@", name) else t("Boa noite, %@", name)
    }
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(date, style = body(14, FontWeight.SemiBold), color = Theme.text3)
        Text(greeting, style = display(34, FontWeight.Black), color = Theme.text, modifier = Modifier.semantics { heading() })
    }
}

// MARK: the team, in one line

@Composable
private fun TeamLine(openConversation: (String) -> Unit) {
    val store = LocalStore.current
    // Who's working first: they're the news.
    val team = store.team.sortedByDescending { store.isWorking(it.id) }
    val busy = store.team.filter { store.isWorking(it.id) }
    val sentence = teamSentence(store, busy)
    val spoken = emphasized(sentence, Theme.text).text

    // Into whoever's working (where they're working), or the first one's conversation.
    fun open() {
        val a = busy.firstOrNull()
        val m = a?.let { w -> store.working.firstOrNull { it.author.agentId == w.id } }
        if (m != null) { openConversation(m.conversationId); return }
        val first = team.firstOrNull() ?: return
        store.launch { store.dm(first)?.let(openConversation) }
    }

    Row(
        Modifier.fillMaxWidth().clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) { open() }
            .clearAndSetSemantics { contentDescription = spoken; role = Role.Button }.padding(vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Row(Modifier.padding(start = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) { // the working ring
            for (a in team.take(4)) {
                val working = store.isWorking(a.id)
                AgentFace(a, 44.dp, working = working, modifier = Modifier.alpha(if (working) 1f else 0.55f))
            }
            if (team.size > 4) {
                Box(Modifier.size(44.dp).background(Theme.chip, RoundedCornerShape(15.dp)), contentAlignment = Alignment.Center) {
                    Text("+${team.size - 4}", style = body(14, FontWeight.Bold), color = Theme.text2)
                }
            }
        }
        AnimatedContent(sentence, transitionSpec = { fadeIn() togetherWith fadeOut() }, modifier = Modifier.weight(1f), label = "team") { s ->
            Text(emphasized(s, Theme.text), style = body(14, lineHeight = 19.sp), color = Theme.text2)
        }
    }
}

/** One sentence: who's working on what, or that the team is free. */
private fun teamSentence(store: Store, busy: List<Agent>): String {
    val names = busy.map { it.name.markdownSafe }
    return when (busy.size) {
        0 -> t("Seu time está livre")
        1 -> {
            if (Activity.searching(store.activeRun(busy[0].id))) return t("**%@** está pesquisando na web", names[0])
            currentStep(store, busy[0])?.let { return t("**%@** está trabalhando · %@", names[0], it) }
            t("**%@** está trabalhando", names[0])
        }
        2 -> t("**%@** e **%@** estão trabalhando", names[0], names[1])
        else -> t("**%@**, **%@** e mais %lld estão trabalhando", names[0], names[1], busy.size - 2)
    }
}

/** What it's doing now, as its reply's steps say it ("leu relatorio.md"), when it says something. */
private fun currentStep(store: Store, agent: Agent): String? {
    val run = store.working.firstOrNull { it.author.agentId == agent.id }?.run ?: return null
    val s = run.steps.lastOrNull { it.status == "running" } ?: run.steps.lastOrNull() ?: return null
    if (s.label.isEmpty() || s.label.contains("_") || s.label == "Pensando" || s.label == "Thinking") return null
    val label = s.label.take(1).lowercase() + s.label.drop(1)
    val detail = s.detail?.replace("\n", " ")
    if (detail.isNullOrEmpty() || detail.length > 40) return label.markdownSafe
    return "$label $detail".markdownSafe
}

// MARK: notifications

/** Notifications are on for this app: allowed (Android 13+ asks) and not switched off in Settings. */
private fun notificationsOn(context: Context): Boolean =
    Notifications.allowed(context) && NotificationManagerCompat.from(context).areNotificationsEnabled()

/**
 * Knowing when an agent finishes: the card that asks for Android's notification permission (13+),
 * or opens the app's notification settings when it was said no or switched off. It goes once
 * they're on, or when hidden. (The "alerts" step of FirstSteps.swift.)
 */
@Composable
private fun AlertsCard(modifier: Modifier = Modifier) {
    val store = LocalStore.current
    val context = LocalContext.current
    val prefs = remember { context.getSharedPreferences("app", Context.MODE_PRIVATE) }
    val hiddenKey = "alerts-hidden-${store.server.id}"
    var hidden by remember { mutableStateOf(prefs.getBoolean(hiddenKey, false)) }
    var on by remember { mutableStateOf(notificationsOn(context)) }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { on = notificationsOn(context); store.registerPush() }
    // Back from Settings: read again.
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle) {
        val observer = LifecycleEventObserver { _, e -> if (e == Lifecycle.Event.ON_RESUME) on = notificationsOn(context) }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }
    if (hidden || on) return

    fun go() {
        val activity = context.activity()
        val asked = prefs.getBoolean("alerts-asked", false)
        val again = activity != null && Build.VERSION.SDK_INT >= 33 && activity.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)
        if (Build.VERSION.SDK_INT >= 33 && !Notifications.allowed(context) && (!asked || again)) {
            prefs.edit().putBoolean("alerts-asked", true).apply()
            ask.launch(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            // Said no before, or switched off: only Settings can change it now.
            val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            runCatching { context.startActivity(intent) }
        }
    }

    Row(
        modifier.fillMaxWidth().clip(RoundedCornerShape(28.dp)).background(Theme.panel).clickable(role = Role.Button) { go() }.padding(start = 18.dp, top = 14.dp, bottom = 14.dp, end = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        IconTile(Icons.NotificationsActive, size = 40.dp)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
            Text(t("Saber quando um agente terminar"), style = body(15, FontWeight.Bold), color = Theme.text)
            Text(t("Um aviso no celular quando a resposta chegar"), style = body(13), color = Theme.text2)
        }
        val hide = t("Esconder")
        Box(
            Modifier.size(44.dp).clickable { hidden = true; prefs.edit().putBoolean(hiddenKey, true).apply() }.semantics { contentDescription = hide },
            contentAlignment = Alignment.Center,
        ) {
            Box(Modifier.size(28.dp).background(Theme.chip, CircleShape), contentAlignment = Alignment.Center) {
                Icon(Icons.Close, null, tint = Theme.text3, modifier = Modifier.size(14.dp))
            }
        }
    }
}

// MARK: what needs you, one card at a time

@Composable
private fun NeedsYou(
    all: List<Need>,
    modifier: Modifier,
    openConversation: (String) -> Unit,
    decide: (Approval, Boolean) -> Unit,
    answer: (Question) -> Unit,
) {
    val scope = rememberCoroutineScope()
    val density = LocalDensity.current
    var current by rememberSaveable { mutableStateOf<String?>(null) } // the card on screen, by its need's id
    val ids = all.map { it.id }
    val pager = rememberPagerState(initialPage = ids.indexOf(current).coerceAtLeast(0)) { all.size }
    // The card on screen gone (answered, decided): the first one.
    LaunchedEffect(ids) {
        if (current == null || current !in ids) current = ids.firstOrNull()
        val i = ids.indexOf(current)
        if (i >= 0 && i != pager.currentPage) pager.animateScrollToPage(i)
    }
    LaunchedEffect(pager.settledPage) { all.getOrNull(pager.settledPage)?.let { current = it.id } }
    val index = ids.indexOf(current).coerceAtLeast(0)
    var tallest by remember(ids) { mutableIntStateOf(0) } // every card as tall as the tallest, as the iPhone's

    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(t("Precisa de você"), style = display(22, FontWeight.Black), color = Theme.text, modifier = Modifier.weight(1f).semantics { heading() })
            if (all.size > 1) {
                val label = t("%lld de %lld, ver a próxima", index + 1, all.size)
                Box(
                    Modifier.heightIn(min = 44.dp).clickable { scope.launch { pager.animateScrollToPage((index + 1) % all.size) } }
                        .clearAndSetSemantics { contentDescription = label; role = Role.Button },
                    contentAlignment = Alignment.Center,
                ) {
                    Text(t("%lld de %lld", index + 1, all.size), style = body(14, FontWeight.SemiBold).copy(fontFeatureSettings = "tnum"), color = Theme.text3)
                }
            }
        }
        HorizontalPager(pager, beyondViewportPageCount = all.size, verticalAlignment = Alignment.Top, key = { all.getOrNull(it)?.id ?: it }) { page ->
            val n = all.getOrNull(page) ?: return@HorizontalPager
            Box(Modifier.padding(horizontal = 20.dp).padding(bottom = 16.dp)) {
                Column(
                    Modifier.fillMaxWidth()
                        .heightIn(min = with(density) { tallest.toDp() })
                        .onSizeChanged { if (it.height > tallest) tallest = it.height }
                        .shadow(12.dp, RoundedCornerShape(30.dp), ambientColor = Color.Black.copy(alpha = 0.08f), spotColor = Color.Black.copy(alpha = 0.10f))
                        .background(Theme.panel, RoundedCornerShape(30.dp))
                        .padding(20.dp),
                ) {
                    when (n) {
                        is Need.Ask -> QuestionCard(n.q, openConversation, answer)
                        is Need.Legacy -> LegacyQuestionCard(n.m, openConversation)
                        is Need.Approve -> ApprovalNeedCard(n.a, decide)
                    }
                }
            }
        }
        if (all.size > 1) {
            Text(
                t("Arraste pro lado pra ver a próxima"), style = body(13), color = Theme.text3, textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth().padding(top = 2.dp).clearAndSetSemantics { },
            )
        }
    }
}

@Composable
private fun Who(agentId: String?, sentence: String, modifier: Modifier = Modifier) {
    val store = LocalStore.current
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        AgentFace(store.agent(agentId), 34.dp)
        Text(emphasized(sentence, Theme.text), style = body(14), color = Theme.text2, maxLines = 2, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun agentName(id: String?): String = (LocalStore.current.agent(id)?.name ?: t("Um agente")).markdownSafe

@Composable
private fun Big(text: String) {
    Text(text, style = display(22, FontWeight.ExtraBold).copy(lineHeight = 28.sp), color = Theme.text, maxLines = 7, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 14.dp))
}

@Composable
private fun InkButton(title: String, disabled: Boolean = false, onClick: () -> Unit) {
    Box(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).alpha(if (disabled) 0.6f else 1f).clip(CircleShape).background(Theme.ink)
            .clickable(enabled = !disabled, role = Role.Button, onClick = onClick).padding(horizontal = 16.dp),
        contentAlignment = Alignment.Center,
    ) { Text(title, style = body(15, FontWeight.SemiBold), color = Theme.onInk, textAlign = TextAlign.Center) }
}

@Composable
private fun SoftChoice(title: String, color: Color = Theme.text, disabled: Boolean = false, onClick: () -> Unit) {
    Box(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(CircleShape).background(Theme.chip)
            .clickable(enabled = !disabled, role = Role.Button, onClick = onClick).padding(horizontal = 16.dp),
        contentAlignment = Alignment.Center,
    ) { Text(title, style = body(15, FontWeight.SemiBold), color = color) }
}

@Composable
private fun QuestionCard(q: Question, openConversation: (String) -> Unit, answer: (Question) -> Unit) {
    val store = LocalStore.current
    val haptic = LocalHapticFeedback.current
    var busy by remember { mutableStateOf(false) } // answered with one tap, on its way
    val name = agentName(q.agentId)
    val parts = remember(q.text) { QuickAnswers.split(q.text) }

    fun reply(text: String) {
        busy = true
        store.launch {
            try { store.answer(q, text); haptic.performHapticFeedback(HapticFeedbackType.Confirm) } catch (e: Refusal) { store.problem = e.why }
            busy = false
        }
    }

    fun confirm(ok: Boolean) {
        busy = true
        store.launch {
            try { store.confirm(q, ok) } catch (e: Refusal) { store.problem = e.why }
            busy = false
        }
    }

    Who(q.agentId, if (q.needsConfirm) t("**%@** quer perguntar a %@", name, store.name(q.askedTo)) else t("**%@** pergunta", name))
    // With decisions (ask_user's options): the conversation's card, answered right here.
    if (q.decisions.isNotEmpty() && !q.needsConfirm) {
        Box(Modifier.padding(top = 14.dp)) { StoreAskCard(q.id, q.decisions, q.answers, AskMode.Answer, badge = null, fill = Color.Transparent, padding = 0.dp) }
        return
    }
    Big(plain(parts.first))
    Column(Modifier.padding(top = 18.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        when {
            q.needsConfirm -> {
                InkButton(t("Pode perguntar"), disabled = busy) { confirm(true) }
                SoftChoice(t("Não"), disabled = busy) { confirm(false) }
            }
            parts.second.isNotEmpty() -> {
                for (o in parts.second) InkButton(o, disabled = busy) { reply(o) }
                SoftChoice(t("Responder do meu jeito")) { answer(q) }
            }
            else -> {
                InkButton(t("Responder")) { answer(q) }
                val c = q.conversationId
                if (c != null && store.conversation(c) != null) SoftChoice(t("Abrir a conversa")) { openConversation(c) }
            }
        }
    }
}

@Composable
private fun LegacyQuestionCard(m: Message, openConversation: (String) -> Unit) {
    Who(m.author.agentId, t("**%@** pergunta", agentName(m.author.agentId)))
    Big(plain(m.run?.question ?: m.text))
    Box(Modifier.padding(top = 18.dp)) { InkButton(t("Responder")) { openConversation(m.conversationId) } }
}

@Composable
private fun ApprovalNeedCard(a: Approval, decide: (Approval, Boolean) -> Unit) {
    val store = LocalStore.current
    val name = store.agent(a.agentId)?.name ?: t("Um agente")
    Row(verticalAlignment = Alignment.CenterVertically) {
        Who(a.agentId, t("**%@** pede sua aprovação", name.markdownSafe), Modifier.weight(1f))
        Spacer(Modifier.size(4.dp))
        if (a.highRisk) Pill(t("alto risco"), Theme.danger)
    }
    Big(t("%@ quer %@", name, a.toolWords))
    if (a.why.isNotEmpty()) Text(a.why, style = body(15), color = Theme.text2, maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 6.dp))
    Column(Modifier.padding(top = 18.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        InkButton(t("Ver e aprovar")) { decide(a, false) }
        SoftChoice(t("Recusar"), color = Theme.danger) { decide(a, true) }
    }
}

/** Markdown read as plain words, on one line: a question in a card. */
private fun plain(md: String): String =
    md.replace(Regex("""[*_`#>\[\]]"""), "").replace(Regex("""\(https?://[^)]+\)"""), "")
        .replace(Regex("""\s*\n+\s*"""), " ").trim()

// MARK: nothing to do

@Composable
private fun AllClear(modifier: Modifier) {
    Row(modifier.fillMaxWidth().padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Box(Modifier.size(28.dp).background(Theme.good.copy(alpha = 0.14f), CircleShape), contentAlignment = Alignment.Center) {
            Icon(Icons.Check, null, tint = Theme.good, modifier = Modifier.size(16.dp))
        }
        Text(t("Nada precisa de você agora"), style = body(15, FontWeight.SemiBold), color = Theme.text2)
    }
}

// MARK: asking the team

@Composable
private fun AskBar(dictation: Dictation, openConversation: (String) -> Unit) {
    val store = LocalStore.current
    val focusManager = LocalFocusManager.current
    var ask by rememberSaveable { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var focused by remember { mutableStateOf(false) }
    val empty = ask.isBlank()
    val placeholder = if (store.team.size == 1) t("Peça algo pra %@…", store.team[0].name) else t("Peça algo ao time…")

    fun send() {
        val text = ask.trim()
        if (text.isEmpty() || sending) return
        if (dictation.listening) dictation.stop()
        sending = true
        store.launch {
            val id = destination(store, text)
            if (id != null) {
                if (store.send(text, id)) {
                    ask = ""
                    focusManager.clearFocus()
                    openConversation(id)
                }
            } else {
                store.problem = t("Não achei uma conversa pra mandar o pedido.")
            }
            sending = false
        }
    }

    Box(
        Modifier.fillMaxWidth().background(Brush.verticalGradient(0f to Theme.bg.copy(alpha = 0f), 0.5f to Theme.bg))
            .padding(horizontal = 16.dp).padding(top = 8.dp, bottom = if (focused) 8.dp else 0.dp),
    ) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 54.dp)
                .shadow(10.dp, CircleShape, ambientColor = Color.Black.copy(alpha = 0.08f), spotColor = Color.Black.copy(alpha = 0.12f))
                .background(Theme.panel, CircleShape).padding(start = 18.dp, end = 7.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            BasicTextField(
                value = ask,
                onValueChange = { ask = it },
                singleLine = true,
                textStyle = body(16).copy(color = Theme.text),
                cursorBrush = SolidColor(Theme.action),
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Send),
                keyboardActions = KeyboardActions(onSend = { send() }),
                modifier = Modifier.weight(1f).heightIn(min = 40.dp).onFocusChanged { focused = it.isFocused },
                decorationBox = { inner ->
                    Box(contentAlignment = Alignment.CenterStart) {
                        if (ask.isEmpty()) Text(if (dictation.listening) t("Ouvindo…") else placeholder, style = body(16), color = Theme.text3, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        inner()
                    }
                },
            )
            AnimatedContent(empty, transitionSpec = { (scaleIn() + fadeIn()) togetherWith (scaleOut() + fadeOut()) }, label = "ask") { isEmpty ->
                if (isEmpty) {
                    val label = if (dictation.listening) t("Parar de ditar") else t("Ditar")
                    Box(
                        Modifier.size(40.dp).clip(CircleShape).background(if (dictation.listening) Theme.danger else Theme.action)
                            .clickable { dictation.toggle { ask = it } }.semantics { contentDescription = label },
                        contentAlignment = Alignment.Center,
                    ) { Icon(if (dictation.listening) Icons.Stop else Icons.Mic, null, tint = Color.White, modifier = Modifier.size(20.dp).alpha(pulse(dictation.listening))) }
                } else {
                    val label = t("Enviar")
                    Box(
                        Modifier.size(40.dp).clip(CircleShape).background(Theme.action).clickable(enabled = !sending) { send() }.semantics { contentDescription = label },
                        contentAlignment = Alignment.Center,
                    ) {
                        if (sending) CircularProgressIndicator(strokeWidth = 2.dp, color = Color.White, modifier = Modifier.size(18.dp))
                        else Icon(Icons.ArrowUpward, null, tint = Color.White, modifier = Modifier.size(20.dp))
                    }
                }
            }
        }
    }
}

/**
 * Where a request goes: @someone's conversation; the one agent's; the team's channel (#geral
 * first); the first agent's; with no team yet, the Tuca's (who makes agents).
 */
private suspend fun destination(store: Store, text: String): String? {
    val team = store.team
    if (text.startsWith("@")) {
        val handle = text.drop(1).takeWhile { it.isLetterOrDigit() || it == '_' || it == '-' || it == '.' }.lowercase()
        val a = team.firstOrNull { it.handle.lowercase() == handle } ?: team.firstOrNull { it.name.lowercase() == handle }
        if (a != null) return store.dm(a)
    }
    if (team.size == 1) return store.dm(team[0])
    val channels = store.conversations.filter { c -> c.isChannel && c.members.any { id -> team.any { it.id == id } } }
    (channels.firstOrNull { it.name.lowercase() in listOf("geral", "general") } ?: channels.firstOrNull())?.let { return it.id }
    team.firstOrNull()?.let { return store.dm(it) }
    return runCatching { store.tuca() }.getOrNull()
}

/**
 * A question that ends in a short list of choices ("- Lançar o app / - Contratar"): the choices
 * become one-tap answers, the rest is the question.
 */
object QuickAnswers {
    private val marker = Regex("""^([-*•]|\d{1,2}[.)]|[a-dA-D]\))\s+""")

    fun split(text: String): Pair<String, List<String>> {
        val lines = text.split("\n").toMutableList()
        while (lines.isNotEmpty() && lines.last().isBlank()) lines.removeAt(lines.lastIndex)
        val options = mutableListOf<String>()
        while (lines.isNotEmpty()) {
            val o = option(lines.last()) ?: break
            options.add(0, o)
            lines.removeAt(lines.lastIndex)
        }
        val question = lines.joinToString("\n").trim()
        if (options.size !in 2..4 || question.isEmpty() || options.any { it.length > 48 }) return text to emptyList()
        return question to options
    }

    /** "- x", "* x", "• x", "1. x", "1) x", "a) x" → "x". */
    private fun option(line: String): String? {
        val t = line.trim()
        val m = marker.find(t) ?: return null
        val o = t.substring(m.range.last + 1).replace(Regex("[*_`]"), "").trim()
        return o.ifEmpty { null }
    }
}

/** Everything that needs you, in full: each approval to decide here, each question to answer in its conversation. */
@Composable
fun InboxScreen() {
    val store = LocalStore.current
    val nav = LocalNav.current
    var answering by remember { mutableStateOf<Question?>(null) }
    Screen(t("Precisa de você"), onBack = { nav.back() }) {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp).animateContentSize(), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            for (q in store.asked) {
                Box(Modifier.fillMaxWidth().clip(RoundedCornerShape(26.dp)).clickable(role = Role.Button) { answering = q }.card()) { AskedRow(q) }
            }
            for (a in store.pendingApprovals) androidx.compose.runtime.key(a.id) { ApprovalCard(a) }
            for (m in store.questions) {
                val a = store.agent(m.author.agentId)
                Row(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(26.dp)).clickable(role = Role.Button) { nav.open(Route.Chat(m.conversationId)) }.card(),
                    verticalAlignment = Alignment.Top,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    AgentFace(a, 32.dp)
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(t("%@ perguntou", a?.name ?: t("Um agente")), style = body(15, FontWeight.SemiBold), color = Theme.text)
                        Text(m.run?.question ?: m.text, style = body(16), color = Theme.text, maxLines = 5, overflow = TextOverflow.Ellipsis)
                        Text(t("Responder"), style = body(12, FontWeight.SemiBold), color = Theme.accent)
                    }
                }
            }
            Spacer(Modifier.height(12.dp))
        }
    }
    answering?.let { q -> AnswerSheet(q, openConversation = { store.go(Route.Chat(it)) }, onDismiss = { answering = null }) }
}

/** A routine in a line: whose, its name, when it runs next. */
@Composable
fun RoutineLine(routine: Routine) {
    val store = LocalStore.current
    Row(Modifier.fillMaxWidth().padding(12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        AgentFace(store.agent(routine.agentId), 32.dp)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(routine.name, style = body(15, FontWeight.SemiBold), color = Theme.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(routine.nextAt?.let { When.ahead(it) } ?: if (routine.trigger != null) t("quando acontecer") else t("desligada"), style = body(12), color = Theme.text3)
        }
    }
}
