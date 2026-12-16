package sh.tucano.android.app

import android.content.Intent
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.SignalWifiStatusbarConnectedNoInternet4
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material.icons.rounded.WifiTethering
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupProperties
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.delay
import sh.tucano.android.screens.AccessGoneBanner
import sh.tucano.android.screens.ActionRulesScreen
import sh.tucano.android.screens.AdvancedScreen
import sh.tucano.android.screens.AgentScreen
import sh.tucano.android.screens.ApprovalsScreen
import sh.tucano.android.screens.AutonomyScreen
import sh.tucano.android.screens.BrowserScreen
import sh.tucano.android.screens.ChatScreen
import sh.tucano.android.screens.ChatsScreen
import sh.tucano.android.screens.ConnectorScreen
import sh.tucano.android.screens.OrgScreen
import sh.tucano.android.screens.ConnectorsScreen
import sh.tucano.android.screens.InboxScreen
import sh.tucano.android.screens.MemoryScreen
import sh.tucano.android.screens.MoreScreen
import sh.tucano.android.screens.NameSheet
import sh.tucano.android.screens.OnboardingFlow
import sh.tucano.android.screens.PeopleScreen
import sh.tucano.android.screens.RoutinesScreen
import sh.tucano.android.screens.ServerPage
import sh.tucano.android.screens.SettingsScreen
import sh.tucano.android.screens.SkillScreen
import sh.tucano.android.screens.SkillsScreen
import sh.tucano.android.screens.TeamScreen
import sh.tucano.android.screens.TodayScreen
import sh.tucano.android.screens.UsageScreen
import sh.tucano.android.screens.WikiChangeScreen
import sh.tucano.android.screens.WikiChangesScreen
import sh.tucano.android.screens.WikiHistoryScreen
import sh.tucano.android.screens.WikiPageScreen
import sh.tucano.android.screens.WikiReviewScreen
import sh.tucano.android.screens.WikiSchemaScreen
import sh.tucano.android.screens.WikiSourcesScreen
import sh.tucano.android.ui.Icons
import sh.tucano.android.ui.LocalOpenUrl
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.body
import sh.tucano.android.ui.t

/** The store of the Tucano on screen, for any view under the Root. */
val LocalStore = androidx.compose.runtime.staticCompositionLocalOf<Store> { error("no Store") }

/**
 * The app, once paired: four tabs on one Tucano, live (Hoje, Conversas, Time, Você). Before
 * anything, once per Tucano, the first minutes with what goes to the AI providers and a yes.
 * (Root.swift)
 */
@Composable
fun RootView(server: Server, token: String, switchServer: () -> Unit) {
    val context = LocalContext.current
    val store = remember(server.id, token) { Store(server, token, context.applicationContext) }
    DisposableEffect(store) {
        store.start()
        onDispose { store.close() }
    }
    val prefs = remember { context.getSharedPreferences("app", android.content.Context.MODE_PRIVATE) }
    var aiConsent by remember { mutableStateOf(prefs.getBoolean("ai-consent-${server.id}", false)) }
    CompositionLocalProvider(LocalStore provides store) {
        if (aiConsent) {
            Tabs(store, switchServer)
        } else {
            // The first minutes (Onboarding.kt): ends with the agreement given, then the tabs.
            OnboardingFlow(done = {
                prefs.edit().putBoolean("ai-consent-${server.id}", true).apply()
                aiConsent = true
            }, leave = switchServer)
        }
    }
}

@Composable
private fun Tabs(store: Store, switchServer: () -> Unit) {
    val nav = remember { Nav() }
    val context = LocalContext.current
    val keyboard = WindowInsets.ime.getBottom(LocalDensity.current) > 0
    var askName by remember { mutableStateOf(false) }
    var askedName by remember { mutableStateOf(false) }

    // A route asked for from anywhere (a card that made an agent, a reply's header): the open tab takes it.
    LaunchedEffect(store.route) {
        val r = store.route ?: return@LaunchedEffect
        store.route = null
        nav.open(r)
    }
    // A tapped notification of this Tucano: its conversation, on Conversas, once the team is in.
    LaunchedEffect(Notifications.opening, store.phase) {
        val o = Notifications.opening ?: return@LaunchedEffect
        if (o.server != store.server.id || store.phase != Store.Phase.Live) return@LaunchedEffect
        val c = o.conversation
        if (c != null && store.conversation(c) == null) store.reload()
        Notifications.opening = null
        nav.tab = 1
        if (c != null && store.conversation(c) != null) nav.only(Route.Chat(c), 1)
    }
    if (sh.tucano.android.BuildConfig.DEBUG) LaunchedEffect(Unit) {
        Links.debugProblem?.let { p -> Links.debugProblem = null; delay(4000); store.problem = p }
        Links.debugNotify?.let { name ->
            Links.debugNotify = null
            delay(6000)
            store.conversations.firstOrNull { store.title(it).contains(name, ignoreCase = true) }?.let { Notifications.opening = Notifications.Opening(store.server.id, it.id) }
        }
    }
    // A server's owner, the first time: their name, before the team needs it.
    LaunchedEffect(store.needsName) { if (store.needsName && !askedName) { askedName = true; askName = true } }
    // The app away and back: the line checked, the conversation on screen read again.
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle) {
        val observer = LifecycleEventObserver { _, e ->
            when (e) {
                Lifecycle.Event.ON_RESUME -> store.resume()
                Lifecycle.Event.ON_STOP -> store.pause()
                else -> {}
            }
        }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }

    BackHandler(enabled = nav.current.isNotEmpty()) { nav.back() }
    BackHandler(enabled = nav.current.isEmpty() && nav.tab != 0) { nav.tab = 0 }

    val openUrl: (String) -> Unit = { url ->
        val reach = store.reachable(url)
        when {
            reach != null -> store.page = reach
            Uri.parse(url).host == store.server.origin.host -> store.page = url
            url.startsWith("tucano-wiki:") -> nav.open(Route.Wiki(Uri.decode(url.removePrefix("tucano-wiki:"))))
            else -> runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
        }
    }

    CompositionLocalProvider(LocalNav provides nav, LocalOpenUrl provides openUrl) {
        val holder = rememberSaveableStateHolder()
        Box(Modifier.fillMaxSize().background(Theme.bg)) {
            Column(Modifier.fillMaxSize()) {
                Box(Modifier.weight(1f).fillMaxWidth()) {
                    val stack = nav.stacks[nav.tab]
                    val top = stack.lastOrNull()
                    val key = "${nav.tab}:${top?.id ?: 0}"
                    AnimatedContent(
                        targetState = key to top,
                        transitionSpec = {
                            val pushing = (targetState.second?.id ?: 0) > (initialState.second?.id ?: 0) && targetState.first.substringBefore(':') == initialState.first.substringBefore(':')
                            val popping = (targetState.second?.id ?: 0) < (initialState.second?.id ?: 0) && targetState.first.substringBefore(':') == initialState.first.substringBefore(':')
                            when {
                                pushing -> slideInHorizontally(tween(260)) { it } togetherWith slideOutHorizontally(tween(260)) { -it / 4 }
                                popping -> slideInHorizontally(tween(260)) { -it / 4 } togetherWith slideOutHorizontally(tween(260)) { it }
                                else -> fadeIn(tween(150)) togetherWith fadeOut(tween(150))
                            }
                        },
                        label = "stack",
                    ) { (k, entry) ->
                        holder.SaveableStateProvider(k) {
                            if (entry == null) {
                                when (k.substringBefore(':').toInt()) {
                                    0 -> TodayScreen(openConversation = { c -> nav.tab = 0; nav.open(Route.Chat(c), 0) })
                                    1 -> ChatsScreen()
                                    2 -> TeamScreen()
                                    else -> MoreScreen(switchServer)
                                }
                            } else {
                                Destination(entry.route)
                            }
                        }
                    }
                }
                // The app's own bar: on every screen but a conversation (its composer sits there), and away while typing.
                val showBar = !keyboard && nav.current.lastOrNull()?.route?.isConversation != true
                if (showBar) {
                    Box(
                        Modifier.fillMaxWidth().background(Brush.verticalGradient(listOf(Theme.bg.copy(alpha = 0f), Theme.bg.copy(alpha = 0.92f))))
                            .windowInsetsPadding(WindowInsets.navigationBars).padding(top = 6.dp, bottom = 6.dp),
                    ) {
                        TabBar(store, nav.tab, select = { nav.tab = it }, reselect = { nav.top(it) })
                    }
                }
            }
            Box(Modifier.align(Alignment.TopCenter).windowInsetsPadding(WindowInsets.statusBars)) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Status(store, switchServer)
                    store.notice?.let { n ->
                        LaunchedEffect(n) { delay(3000); if (store.notice == n) store.notice = null }
                        Banner(n, Icons.CheckCircle, Theme.good)
                    }
                }
            }
        }
        // Above everything, sheets included (they're windows of their own): a popup made after them.
        ProblemBanner(store)
        store.page?.let { url -> ServerPage(url = url, onDismiss = { store.page = null }) }
        if (askName) NameSheet(onDismiss = { askName = false })
    }
}

/** The screen a route opens, in a tab's stack. */
@Composable
private fun Destination(route: Route) {
    when (route) {
        is Route.Chat -> ChatScreen(conversationId = route.id, threadRootId = null)
        is Route.Thread -> ChatScreen(conversationId = route.conversationId, threadRootId = route.rootId)
        is Route.Agent -> AgentScreen(agentId = route.id)
        is Route.Wiki -> WikiPageScreen(title = route.title)
        Route.Org -> OrgScreen()
        Route.Routines -> RoutinesScreen()
        Route.Memory -> MemoryScreen()
        Route.Approvals -> ApprovalsScreen()
        Route.Connectors -> ConnectorsScreen()
        is Route.Connector -> ConnectorScreen(id = route.id)
        Route.WikiChanges -> WikiChangesScreen()
        is Route.WikiChange -> WikiChangeScreen(id = route.id)
        Route.Skills -> SkillsScreen()
        is Route.Skill -> SkillScreen(id = route.id)
        Route.Settings -> SettingsScreen()
        Route.Inbox -> InboxScreen()
        Route.Usage -> UsageScreen()
        Route.WikiReview -> WikiReviewScreen()
        Route.Advanced -> AdvancedScreen()
        Route.People -> PeopleScreen()
        Route.WikiSources -> WikiSourcesScreen()
        Route.WikiSchema -> WikiSchemaScreen()
        is Route.WikiHistory -> WikiHistoryScreen(title = route.title)
        Route.Autonomy -> AutonomyScreen()
        is Route.ActionRules -> ActionRulesScreen(agentId = route.agentId)
        is Route.Browser -> BrowserScreen(agentId = route.agentId)
    }
}

/** How the line is: connecting, away from the computer, offline, the key taken off. */
@Composable
private fun Status(store: Store, switchServer: () -> Unit) {
    when {
        store.phase == Store.Phase.Connecting && store.agents.isEmpty() -> Banner(t("Conectando ao seu Tucano…"), Icons.WifiTethering, Theme.text2)
        store.phase == Store.Phase.Offline && store.server.pin != null ->
            Banner(t("Longe do computador: só no Wi-Fi de casa. Se ele mudou de rede, leia o QR de novo."), Icons.SignalWifiStatusbarConnectedNoInternet4, Theme.warn)
        store.phase == Store.Phase.Offline -> Banner(t("Sem conexão: tentando de novo"), Icons.SignalWifiStatusbarConnectedNoInternet4, Theme.warn)
        store.phase == Store.Phase.SignedOut -> AccessGoneBanner(server = store.server, reconnect = switchServer)
        else -> {}
    }
}

/** A line on a soft pill, on top: how the line is, something that went well. */
@Composable
fun Banner(text: String, icon: androidx.compose.ui.graphics.vector.ImageVector, color: Color) {
    Row(
        Modifier.padding(top = 4.dp, start = 16.dp, end = 16.dp).background(Theme.panel.copy(alpha = 0.96f), CircleShape).padding(horizontal = 14.dp, vertical = 8.dp)
            .semantics { liveRegion = LiveRegionMode.Polite },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Icon(icon, null, tint = color, modifier = Modifier.size(16.dp))
        Text(text, style = body(13, FontWeight.SemiBold), color = color)
    }
}

/** What didn't go through, said above everything, sheets included; it goes by itself or with its ×. */
@Composable
private fun ProblemBanner(store: Store) {
    val p = store.problem ?: return
    LaunchedEffect(p) { delay(7000); if (store.problem == p) store.problem = null }
    // A new popup for each problem: made after any sheet that's up, so it's above it.
    androidx.compose.runtime.key(p) {
        Popup(alignment = Alignment.TopCenter, properties = PopupProperties(focusable = false)) {
            val close = t("Fechar")
            Row(
                Modifier.windowInsetsPadding(WindowInsets.statusBars).padding(horizontal = 12.dp, vertical = 4.dp).fillMaxWidth()
                    .background(Theme.panel, RoundedCornerShape(18.dp)).padding(start = 14.dp, end = 4.dp, top = 10.dp, bottom = 10.dp)
                    .semantics { liveRegion = LiveRegionMode.Assertive },
                verticalAlignment = Alignment.Top,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Icon(Icons.Warning, null, tint = Theme.danger, modifier = Modifier.size(20.dp))
                Text(p, style = body(15), color = Theme.text, modifier = Modifier.weight(1f))
                Box(Modifier.size(28.dp).clickable { store.problem = null }.semantics { contentDescription = close }, contentAlignment = Alignment.Center) {
                    Icon(Icons.Close, null, tint = Theme.text3, modifier = Modifier.size(16.dp))
                }
            }
        }
    }
}
