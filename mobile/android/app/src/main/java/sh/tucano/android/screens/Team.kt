package sh.tucano.android.screens

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Bolt
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material.icons.rounded.ChatBubble
import androidx.compose.material.icons.rounded.ChatBubbleOutline
import androidx.compose.material.icons.rounded.Code
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.DesktopWindows
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.EditNote
import androidx.compose.material.icons.rounded.Explore
import androidx.compose.material.icons.rounded.Extension
import androidx.compose.material.icons.rounded.Forum
import androidx.compose.material.icons.rounded.Language
import androidx.compose.material.icons.rounded.MailOutline
import androidx.compose.material.icons.rounded.Notifications
import androidx.compose.material.icons.rounded.NotificationsNone
import androidx.compose.material.icons.rounded.PanTool
import androidx.compose.material.icons.rounded.PersonAdd
import androidx.compose.material.icons.rounded.PersonOff
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.TableChart
import androidx.compose.material.icons.rounded.Tag
import androidx.compose.material.icons.rounded.Update
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.Icon
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import sh.tucano.android.R
import sh.tucano.android.app.LocalNav
import sh.tucano.android.app.LocalStore
import sh.tucano.android.app.Refusal
import sh.tucano.android.app.Route
import sh.tucano.android.app.Store
import sh.tucano.android.app.obj
import sh.tucano.android.ui.AgentFace
import sh.tucano.android.ui.DrawnAgent
import sh.tucano.android.ui.Empty
import sh.tucano.android.ui.GroupLabel
import sh.tucano.android.ui.IconTile
import sh.tucano.android.ui.Icons
import sh.tucano.android.ui.Presence
import sh.tucano.android.ui.Screen
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.TopBar
import sh.tucano.android.ui.When
import sh.tucano.android.ui.WorkingRing
import sh.tucano.android.ui.body
import sh.tucano.android.ui.display
import sh.tucano.android.ui.feminine
import sh.tucano.android.ui.presence
import sh.tucano.android.ui.t
import sh.tucano.android.ui.tp
import sh.tucano.core.Agent
import sh.tucano.core.Connector
import sh.tucano.core.JSON
import sh.tucano.core.Routine
import java.text.DecimalFormat
import java.text.DecimalFormatSymbols
import java.time.LocalDate
import java.time.ZoneId
import java.util.Locale
import kotlin.math.roundToInt

/** The team: its agents as cards of their color, the people, and what the team knows (the wiki). (TeamScreen) */
@Composable
fun TeamScreen() {
    val store = LocalStore.current
    val haptics = rememberHaptics()
    var part by rememberSaveable { mutableStateOf(0) } // 0 Agentes, 1 Pessoas, 2 Wiki
    var creating by remember { mutableStateOf(false) }
    var meeting by remember { mutableStateOf(false) } // the Tuca making a new agent with you
    var inviting by remember { mutableStateOf(false) }
    var menu by remember { mutableStateOf(false) }

    Column(Modifier.fillMaxSize().background(Theme.bg).windowInsetsPadding(WindowInsets.statusBars)) {
        Column(
            Modifier.padding(horizontal = 20.dp).padding(top = 8.dp, bottom = if (part == 0) 0.dp else 10.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Row(Modifier.heightIn(min = 44.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(t("Time"), style = display(34, FontWeight.Black), color = Theme.text, modifier = Modifier.weight(1f))
                // The round button by the title: what to add in the part you're in.
                when (part) {
                    1 -> if (store.isAdmin) RoundInkButton(Icons.PersonAdd, t("Convidar")) { inviting = true }
                    2 -> TeamWikiAdd()
                    else -> Box {
                        RoundInkButton(Icons.Add, t("Novo agente")) { menu = true }
                        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }, containerColor = Theme.panel) {
                            if (store.isAdmin) MenuChoice(t("Novo agente com a Tuca"), Icons.AutoAwesome) { menu = false; meeting = true }
                            MenuChoice(t("Criar conversando com a Tuca"), Icons.Forum) {
                                menu = false
                                store.launch {
                                    try { store.tuca()?.let { store.go(Route.Chat(it)) } } catch (e: Refusal) { store.problem = e.why }
                                }
                            }
                            if (store.isAdmin) MenuChoice(t("Criar do zero"), Icons.EditNote) { menu = false; creating = true }
                        }
                    }
                }
            }
            SegmentedTrack(listOf(t("Agentes"), t("Pessoas"), t("Wiki")), part, onSelect = { i ->
                if (part != i) { haptics.selection(); part = i }
            })
        }
        when (part) {
            1 -> Refreshable(onRefresh = { store.reload() }, modifier = Modifier.weight(1f)) {
                Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).padding(top = 8.dp, bottom = 32.dp)) {
                    PeopleContent(inviting = inviting, onInviting = { inviting = it })
                }
            }
            2 -> Box(Modifier.weight(1f)) { TeamWikiPart() }
            else -> Refreshable(onRefresh = { store.reload() }, modifier = Modifier.weight(1f)) {
                LazyVerticalGrid(
                    columns = GridCells.Fixed(2),
                    contentPadding = PaddingValues(start = 20.dp, end = 20.dp, top = 18.dp, bottom = 20.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                    modifier = Modifier.fillMaxSize(),
                ) {
                    // Who answers to whom, on top of the cards, once there are two to arrange.
                    if (store.org && store.team.size > 1) item("org", span = { GridItemSpan(maxLineSpan) }) { OrgEntry() }
                    items(store.team, key = { it.id }) { a -> AgentCard(store, a) }
                    if (store.isAdmin) item("new") { NewAgentCard { meeting = true } }
                }
            }
        }
    }
    if (creating) AgentEditor(existing = null, created = { store.go(Route.Agent(it)) }, onDismiss = { creating = false })
    if (meeting) TeamMeeting(done = { meeting = false })
}

@Composable
private fun AgentCard(store: Store, a: Agent) {
    val nav = LocalNav.current
    val presence = store.presence(a.id)
    val shape = RoundedCornerShape(28.dp)
    Column(
        Modifier.fillMaxWidth().heightIn(min = 196.dp).clip(shape).background(Theme.agentSoft(a.color, a.customColor))
            .clickable { nav.open(Route.Agent(a.id)) }.semantics(mergeDescendants = true) {}.padding(16.dp),
        verticalArrangement = Arrangement.SpaceBetween,
    ) {
        Column {
            AgentFace(a, size = 64.dp, working = presence.isWorking)
            Text(a.name, style = display(22, FontWeight.Black), color = Theme.text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 14.dp))
            Text(a.role, style = body(13, FontWeight.SemiBold), color = Theme.agentText(a.color, a.customColor), maxLines = 2, overflow = TextOverflow.Ellipsis)
            Spacer(Modifier.height(8.dp))
        }
        Text(
            presence.line, style = body(13, if (presence == Presence.Waiting) FontWeight.SemiBold else FontWeight.Normal),
            color = if (presence == Presence.Waiting) Theme.actionText else Theme.text2, maxLines = 1,
        )
    }
}

/** A new one, made with the Tuca. */
@Composable
private fun NewAgentCard(onClick: () -> Unit) {
    val track = Theme.track
    val shape = RoundedCornerShape(28.dp)
    Column(
        Modifier.fillMaxWidth().heightIn(min = 196.dp)
            .drawBehind {
                val w = 2.dp.toPx()
                drawRoundRect(
                    track, topLeft = androidx.compose.ui.geometry.Offset(w / 2, w / 2),
                    size = androidx.compose.ui.geometry.Size(size.width - w, size.height - w),
                    cornerRadius = CornerRadius(28.dp.toPx() - w / 2),
                    style = Stroke(w, pathEffect = PathEffect.dashPathEffect(floatArrayOf(7.dp.toPx(), 5.dp.toPx()))),
                )
            }
            .clip(shape).clickable(onClick = onClick).semantics(mergeDescendants = true) {}.padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterVertically),
    ) {
        Image(painterResource(R.drawable.toucan), null, contentScale = ContentScale.Crop, modifier = Modifier.size(52.dp).clip(RoundedCornerShape(17.dp)))
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(t("Novo agente"), style = body(15, FontWeight.Bold), color = Theme.text)
            Text(t("A Tuca monta com você"), style = body(13), color = Theme.text2, textAlign = TextAlign.Center)
        }
    }
}

/** A month's use as a bar: how much of the limit, and the words under it. (UsageBar) */
@Composable
fun UsageBar(used: Double, limit: Double, modifier: Modifier = Modifier) {
    val share = if (limit > 0) minOf(used / limit, 1.0).toFloat() else 0f
    Column(modifier, verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Box(Modifier.fillMaxWidth().height(5.dp).background(Theme.border, CircleShape)) {
            Box(Modifier.fillMaxHeight().fillMaxWidth(share).heightIn(min = 5.dp).background(if (share > 0.85f) Theme.danger else Theme.accent, CircleShape))
        }
        Text(t("%@ de %@ no mês", usageTokens(used), usageTokens(limit)), style = body(11), color = Theme.text3)
    }
}

/** 190k, 20,2 mi, 20 bi: the way the desktop says it (20.2M in English). (UsageBar.tokens) */
fun usageTokens(n: Double): String {
    fun one(v: Double) = DecimalFormat("0.#", DecimalFormatSymbols.getInstance(Locale.getDefault())).format(v)
    if (n >= 1_000_000_000) return t("%@ bi", one(n / 1_000_000_000))
    if (n >= 1_000_000) return t("%@ mi", one(n / 1_000_000))
    if (n >= 1000) return "${(n / 1000).toInt()}k"
    return "${n.toInt()}"
}

/**
 * One agent: who it is and what it's doing, a conversation a tap away; what it did this month, what
 * it may use, what it does on its own; its computer and browser. (AgentScreen)
 */
@Composable
fun AgentScreen(agentId: String) {
    val store = LocalStore.current
    val nav = LocalNav.current
    var editing by remember { mutableStateOf(false) }
    var routine by remember { mutableStateOf<Routine?>(null) }
    // Its own autonomy, pushed over this page (Route.Autonomy has no agent: see the report).
    var autonomy by rememberSaveable { mutableStateOf(false) }
    val a = store.agent(agentId)

    if (a == null) {
        // Removed while its page was open: said, and back.
        Screen("", onBack = { nav.back() }) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Empty(t("Esse agente não está mais no time"), Icons.PersonOff) }
        }
        LaunchedEffect(Unit) { delay(1200); nav.back() }
        return
    }
    if (autonomy) {
        BackHandler { autonomy = false }
        AutonomyScreen(agentId = a.id, onBack = { autonomy = false })
        return
    }
    Box(Modifier.fillMaxSize().background(Theme.bg)) {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
            AgentHero(store, a)
            Column(Modifier.padding(horizontal = 20.dp).padding(top = 20.dp, bottom = 28.dp), verticalArrangement = Arrangement.spacedBy(22.dp)) {
                AgentMonth(store, a)
                AgentTools(store, a, give = { editing = true })
                if (a.kind != "tuca") AgentAutonomy(store, a) { autonomy = true }
                AgentRoutines(store, a) { r -> if (store.canEdit(r)) routine = r }
                if (a.computer || store.browsers[a.id] != null) {
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        GroupLabel(t("Computador e navegador"))
                        if (a.computer) ComputerCard(a)
                        BrowserCard(a)
                    }
                }
                AgentDetails(a)
            }
        }
        TopBar(onBack = { nav.back() }, background = Color.Transparent) {
            if (a.kind != "tuca" && store.isAdmin) {
                val label = t("Editar %@", a.name)
                Box(
                    Modifier.size(44.dp).clip(CircleShape).background(Theme.panel.copy(alpha = 0.9f)).clickable { editing = true }.semantics { contentDescription = label },
                    contentAlignment = Alignment.Center,
                ) { Icon(Icons.Edit, null, tint = Theme.text, modifier = Modifier.size(20.dp)) }
            }
        }
    }
    if (editing) AgentEditor(existing = a, onDismiss = { editing = false })
    routine?.let { r -> RoutineEditor(existing = r, onDismiss = { routine = null }) }
}

/** The agent, big, on a light of its color: alive (a drawn one follows your finger), what it's doing, and the conversation. */
@Composable
private fun AgentHero(store: Store, a: Agent) {
    val haptics = rememberHaptics()
    var opening by remember { mutableStateOf(false) }
    val presence = store.presence(a.id)
    val working = presence.isWorking
    val tint = Theme.agent(a.color, a.customColor)
    val status = if (presence == Presence.Free) a.role else listOf(a.role, presence.line.lowercase()).filter { it.isNotEmpty() }.joinToString(" · ")
    Column(
        Modifier.fillMaxWidth()
            .background(Theme.agentSoft(a.color, a.customColor), RoundedCornerShape(bottomStart = 36.dp, bottomEnd = 36.dp))
            .windowInsetsPadding(WindowInsets.statusBars)
            .padding(horizontal = 20.dp).padding(top = 60.dp, bottom = 22.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        val shape = RoundedCornerShape(34.dp)
        Box(contentAlignment = Alignment.Center) {
            if (a.avatar != null && a.picture == null && a.kind != "tuca") {
                Box(Modifier.size(100.dp).shadow(14.dp, shape, ambientColor = tint.copy(alpha = 0.3f), spotColor = tint.copy(alpha = 0.3f)).clip(shape).background(Theme.panel)) {
                    Box(Modifier.fillMaxSize().background(Brush.linearGradient(listOf(tint.copy(alpha = 0.30f), tint.copy(alpha = 0.12f)))))
                    DrawnAgent(a, live = true, mood = if (working) "thinking" else "idle", follow = true, modifier = Modifier.fillMaxSize().padding(9.dp))
                }
            } else {
                Box(Modifier.shadow(14.dp, shape, ambientColor = tint.copy(alpha = 0.3f), spotColor = tint.copy(alpha = 0.3f))) { AgentFace(a, size = 100.dp) }
            }
            if (working) WorkingRing(color = tint, corner = 40.dp, width = 3.dp, modifier = Modifier.requiredSize(112.dp))
        }
        Text(a.name, style = display(30, FontWeight.Black), color = Theme.text, modifier = Modifier.padding(top = 14.dp))
        if (status.isNotEmpty()) {
            Text(status, style = body(15, FontWeight.SemiBold), color = Theme.agentText(a.color, a.customColor), textAlign = TextAlign.Center, modifier = Modifier.padding(top = 2.dp))
        }
        val label = t("Conversar com %@", a.name)
        Row(
            Modifier.padding(top = 16.dp).heightIn(min = 50.dp).clip(CircleShape).background(Theme.ink)
                .clickable {
                    haptics.impact()
                    if (opening) return@clickable
                    opening = true
                    store.launch {
                        store.dm(a)?.let { store.go(Route.Chat(it)) }
                        opening = false
                    }
                }
                .semantics(mergeDescendants = true) { contentDescription = label }
                .padding(horizontal = 26.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Icon(Icons.ChatBubble, null, tint = Theme.onInk, modifier = Modifier.size(18.dp))
            Text(t("Conversar"), style = body(16, FontWeight.Bold), color = Theme.onInk)
        }
    }
}

/** Este mês: the requests it took, and how much of its limit it used. */
@Composable
private fun AgentMonth(store: Store, a: Agent) {
    val start = LocalDate.now().withDayOfMonth(1).atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli().toDouble()
    val replies = store.messages.values.count { it.author.agentId == a.id && it.run != null && it.at >= start }
    val share = if (a.limit > 0) minOf(a.used / a.limit, 1.0) else 0.0
    val panel = RoundedCornerShape(20.dp)
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        GroupLabel(t("Este mês"))
        Row(Modifier.height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Column(Modifier.weight(1f).fillMaxHeight().background(Theme.panel, panel).semantics(mergeDescendants = true) {}.padding(14.dp)) {
                Text("$replies", style = display(26, FontWeight.Black), color = Theme.text)
                Text(if (replies == 1) t("pedido feito") else t("pedidos feitos"), style = body(13), color = Theme.text2)
            }
            Column(Modifier.weight(1f).fillMaxHeight().background(Theme.panel, panel).semantics(mergeDescendants = true) {}.padding(14.dp)) {
                if (a.limit > 0) {
                    Text(t("%lld%%", (share * 100).roundToInt()), style = display(26, FontWeight.Black), color = Theme.text)
                    Text(t("do limite de %@", usageTokens(a.limit)), style = body(13), color = Theme.text2, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Box(Modifier.padding(top = 8.dp).fillMaxWidth().height(6.dp).background(Theme.sunk, CircleShape)) {
                        Box(
                            Modifier.fillMaxHeight().fillMaxWidth(share.toFloat()).heightIn(min = 6.dp)
                                .background(if (share > 0.85) Theme.danger else Theme.agent(a.color, a.customColor), CircleShape),
                        )
                    }
                } else {
                    Text(usageTokens(a.used), style = display(26, FontWeight.Black), color = Theme.text)
                    Text(t("tokens, sem limite"), style = body(13), color = Theme.text2)
                }
            }
        }
    }
}

/** Pode usar: the web, its computer and browser, the connectors it was given and how. */
@Composable
private fun AgentTools(store: Store, a: Agent, give: () -> Unit) {
    val web = a.raw["web"]?.let { it != JSON.Bool(false) } ?: true
    val grants: List<Pair<Connector, String>> = (a.raw["grants"]?.obj ?: emptyMap()).mapNotNull { (id, level) ->
        val l = level.plain ?: return@mapNotNull null
        if (l == "none") return@mapNotNull null
        val c = store.connectors.firstOrNull { it.id == id } ?: return@mapNotNull null
        c to l
    }.sortedWith(compareBy(String.CASE_INSENSITIVE_ORDER) { it.first.name })
    val teal = Theme.agentText("teal")
    val tealSoft = Theme.agentSoft("teal")
    val canGive = store.isAdmin && a.kind != "tuca"
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        GroupLabel(t("Pode usar"))
        Column(Modifier.fillMaxWidth().background(Theme.panel, RoundedCornerShape(22.dp)).padding(horizontal = 16.dp, vertical = 4.dp)) {
            if (web) ToolRow(Icons.Language, teal, tealSoft, t("Web"), t("Liberado"), teal)
            if (a.browser) ToolRow(Icons.Explore, teal, tealSoft, t("Navegador próprio"), t("Liberado"), teal)
            if (a.computer) ToolRow(Icons.DesktopWindows, teal, tealSoft, t("Computador"), if (a.computerKind == "mac") t("Este computador") else t("Linux isolado"), teal)
            for ((c, level) in grants) {
                val asks = level == "read_write"
                ToolRow(connectorIcon(c.name), Theme.actionText, Theme.accentSoft, c.name, if (asks) t("Pergunta antes") else t("Só lê"), if (asks) Theme.actionText else teal)
            }
            if (canGive) {
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 54.dp).clickable(onClick = give),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    IconTile(Icons.Add, tint = Theme.text2, fill = Theme.chip, size = 32.dp)
                    Text(t("Dar acesso a outra ferramenta"), style = body(15, FontWeight.SemiBold), color = Theme.text2)
                }
            }
            if (!web && !a.browser && !a.computer && grants.isEmpty() && !canGive) {
                Box(Modifier.fillMaxWidth().heightIn(min = 54.dp), contentAlignment = Alignment.CenterStart) {
                    Text(t("Só conversa: não usa ferramentas."), style = body(15), color = Theme.text3)
                }
            }
        }
    }
}

@Composable
private fun ToolRow(icon: ImageVector, tint: Color, fill: Color, name: String, access: String, accessColor: Color) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 54.dp).semantics(mergeDescendants = true) {},
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        IconTile(icon, tint = tint, fill = fill, size = 32.dp)
        Text(name, style = body(15, FontWeight.SemiBold), color = Theme.text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        Text(access, style = body(14, FontWeight.SemiBold), color = accessColor, maxLines = 1)
    }
}

/** A connector's picture, from its name: mail, calendar, files… */
internal fun connectorIcon(name: String): ImageVector {
    val n = name.lowercase()
    return when {
        n.contains("mail") -> Icons.MailOutline
        n.contains("calend") || n.contains("agenda") -> Icons.CalendarMonth
        n.contains("drive") || n.contains("doc") || n.contains("notion") -> Icons.Description
        n.contains("sheet") || n.contains("planilha") -> Icons.TableChart
        n.contains("github") || n.contains("gitlab") -> Icons.Code
        n.contains("slack") || n.contains("discord") -> Icons.Tag
        n.contains("whatsapp") || n.contains("telegram") -> Icons.ChatBubbleOutline
        else -> Icons.Extension
    }
}

/** How far it goes on its own (AutonomyScreen): its level, or Settings' when it follows them. */
@Composable
private fun AgentAutonomy(store: Store, a: Agent, open: () -> Unit) {
    val own = a.raw["autonomy"]?.plain
    val level = own ?: store.settings.raw["autonomy"]?.plain ?: "normal"
    val always = (a.raw["autoApprove"] as? JSON.Array)?.value?.size ?: 0
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        GroupLabel(t("Autonomia"))
        Row(
            Modifier.fillMaxWidth().heightIn(min = 54.dp).clickable(onClick = open),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            IconTile(if (level == "free") Icons.Bolt else if (level == "careful") Icons.PanTool else Icons.Shield, tint = Theme.actionText, fill = Theme.accentSoft, size = 32.dp)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(if (own == null) t("%@ (padrão)", Autonomy.label(level)) else Autonomy.label(level), style = body(15, FontWeight.SemiBold), color = Theme.text)
                Text(if (always > 0) t("%@ · %lld sempre permitidas", Autonomy.short(level), always) else Autonomy.short(level), style = body(13), color = Theme.text3)
            }
            Icon(androidx.compose.material.icons.Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = Theme.text3, modifier = Modifier.size(20.dp))
        }
    }
}

/** Faz sozinha: its routines, and when each runs next. */
@Composable
private fun AgentRoutines(store: Store, a: Agent, edit: (Routine) -> Unit) {
    val mine = store.routines.filter { it.agentId == a.id }.sortedBy { it.nextAt ?: Double.POSITIVE_INFINITY }
    if (mine.isEmpty()) return
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        GroupLabel(if (a.feminine) t("Faz sozinha") else t("Faz sozinho"))
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for (r in mine) {
                val whenText = if (!r.enabled) t("Desligada") else r.nextAt?.let { When.ahead(it) } ?: t("Quando acontecer")
                val place = store.conversation(r.conversationId)?.let { if (it.isChannel) t("%@ · no #%@", whenText, it.name) else t("%@ · na conversa", whenText) } ?: whenText
                val shape = RoundedCornerShape(22.dp)
                Row(
                    Modifier.fillMaxWidth().clip(shape).background(Theme.panel).clickable { edit(r) }.semantics(mergeDescendants = true) {}
                        .padding(horizontal = 16.dp, vertical = 14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    IconTile(Icons.Schedule, tint = Theme.agentText(a.color, a.customColor), fill = Theme.agentSoft(a.color, a.customColor), size = 32.dp)
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                        Text(r.name, style = body(15, FontWeight.SemiBold), color = if (r.enabled) Theme.text else Theme.text3, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(place, style = body(13), color = Theme.text3, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
        }
    }
}

/** The rest: how it's called, which model thinks for it. */
@Composable
private fun AgentDetails(a: Agent) {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        GroupLabel(t("Detalhes"))
        Column(Modifier.fillMaxWidth().background(Theme.panel, RoundedCornerShape(22.dp)).padding(horizontal = 16.dp, vertical = 4.dp)) {
            InfoRow(t("Nome pra chamar"), "@${a.handle}")
            InfoRow(t("Modelo"), if (a.modelId.isEmpty()) t("padrão") else Models.label(a.modelId))
        }
    }
}

@Composable
private fun InfoRow(k: String, v: String) {
    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).semantics(mergeDescendants = true) {}, verticalAlignment = Alignment.CenterVertically) {
        Text(k, style = body(15), color = Theme.text2, modifier = Modifier.weight(1f))
        Text(v, style = body(15, FontWeight.SemiBold), color = Theme.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** The routines: on and off, and running one now. (RoutinesScreen) */
@Composable
fun RoutinesScreen() {
    val store = LocalStore.current
    val nav = LocalNav.current
    var editing by remember { mutableStateOf<Routine?>(null) }
    var adding by remember { mutableStateOf(false) }
    val newLabel = t("Nova")
    Screen(t("Rotinas"), onBack = { nav.back() }, actions = {
        Box(Modifier.size(44.dp).clip(CircleShape).clickable { adding = true }.semantics { contentDescription = newLabel }, contentAlignment = Alignment.Center) {
            Icon(Icons.Add, null, tint = Theme.actionText, modifier = Modifier.size(24.dp))
        }
    }) {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(top = 8.dp, bottom = 32.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            for (r in store.routines.sortedBy { it.name }) RoutineCard(store, r) { if (store.canEdit(r)) editing = r }
            if (store.routines.isEmpty()) {
                Empty(t("Nenhuma rotina"), Icons.Update, t("Uma rotina pede algo a um agente em horários certos, ou quando algo novo aparece num conector."), Modifier.padding(top = 40.dp))
            }
        }
    }
    editing?.let { r -> RoutineEditor(existing = r, onDismiss = { editing = null }) }
    if (adding) RoutineEditor(existing = null, onDismiss = { adding = false })
}

@Composable
private fun RoutineCard(store: Store, r: Routine, tap: () -> Unit) {
    val shape = RoundedCornerShape(22.dp)
    Column(
        Modifier.fillMaxWidth().clip(shape).background(Theme.panel).clickable(onClick = tap).padding(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            AgentFace(store.agent(r.agentId), size = 28.dp)
            Column(Modifier.weight(1f)) {
                Text(r.name, style = body(17, FontWeight.SemiBold), color = Theme.text)
                if (store.isShared) {
                    val whose = when {
                        r.isTeams -> t("do canal")
                        r.owner == null || r.owner == store.you -> t("sua")
                        else -> t("de %@", store.name(r.owner))
                    }
                    Text(whose, style = body(11), color = Theme.text3)
                }
            }
            if (store.canEdit(r)) {
                Switch(
                    checked = r.enabled,
                    onCheckedChange = { on -> store.launch { store.setEnabled(r, on) } },
                    colors = SwitchDefaults.colors(checkedTrackColor = Theme.accent, checkedThumbColor = Color.White, uncheckedTrackColor = Theme.track, uncheckedThumbColor = Color.White, uncheckedBorderColor = Color.Transparent),
                )
            }
        }
        Text(r.prompt, style = body(15), color = Theme.text2, maxLines = 3, overflow = TextOverflow.Ellipsis)
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                if (r.enabled) (r.nextAt?.let { t("Próxima: %@", When.ahead(it)) } ?: t("Quando acontecer")) else t("Desligada"),
                style = body(12), color = Theme.text3, modifier = Modifier.weight(1f),
            )
            val you = store.you
            if (r.isTeams && you != null) {
                val on = you in r.watchers
                SmallButton(if (on) t("Avisando você") else t("Me avise"), if (on) Icons.Notifications else Icons.NotificationsNone, tint = if (on) Theme.actionText else Theme.text2) {
                    store.launch { store.watch(r, !on) }
                }
            }
            if (store.canEdit(r)) SmallButton(t("Rodar agora"), Icons.PlayArrow) { store.launch { store.run(r) } }
        }
    }
}
