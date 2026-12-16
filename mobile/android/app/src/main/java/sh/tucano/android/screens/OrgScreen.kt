package sh.tucano.android.screens

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.AccountTree
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material.icons.rounded.Group
import androidx.compose.material.icons.rounded.Groups
import androidx.compose.material.icons.rounded.Remove
import androidx.compose.material.icons.rounded.UnfoldMore
import androidx.compose.material.icons.rounded.ZoomOutMap
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import sh.tucano.android.app.LocalNav
import sh.tucano.android.app.LocalStore
import sh.tucano.android.app.Refusal
import sh.tucano.android.app.Route
import sh.tucano.android.app.Store
import sh.tucano.android.ui.AgentFace
import sh.tucano.android.ui.BigButton
import sh.tucano.android.ui.BubbleShape
import sh.tucano.android.ui.Flow
import sh.tucano.android.ui.Icons
import sh.tucano.android.ui.Sheet
import sh.tucano.android.ui.SoftButton
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.TopBar
import sh.tucano.android.ui.When
import sh.tucano.android.ui.activeRun
import sh.tucano.android.ui.body
import sh.tucano.android.ui.display
import sh.tucano.android.ui.t
import sh.tucano.core.Agent
import sh.tucano.core.Ask
import sh.tucano.core.AskRef
import sh.tucano.core.Author
import sh.tucano.core.Message
import sh.tucano.core.Org
import sh.tucano.core.Run
import kotlin.math.roundToInt
import androidx.compose.material.icons.Icons as MaterialIcons

// Who answers to whom (the core's Org), and what is under way: a board that zooms and moves, me at
// the top, each agent's face over those who answer to it, a line for each, lit while work travels it.
// Each tree is a sector, tinted behind its branch under its name: a tap on the name says what the
// sector solves, and a request between two sectors is a dashed line between their heads.
// A face held and carried onto another changes whom it answers to. A tap on an agent opens
// what there is to know and change about it; the field at the bottom asks whoever is at the top (or
// the agent picked) something without leaving. Around a conversation, the marks of handed work: what
// a reply asked of whom, where a request's answer goes, and the answer that came back, folded.
// (OrgScreen.swift)

/** The way in, on top of the team's cards. */
@Composable
fun OrgEntry() {
    val store = LocalStore.current
    val nav = LocalNav.current
    val open = store.openAsks.size
    val shape = RoundedCornerShape(24.dp)
    Row(
        Modifier.fillMaxWidth().clip(shape).background(Theme.panel).clickable(role = Role.Button) { nav.open(Route.Org) }
            .semantics(mergeDescendants = true) {}.padding(14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Box(Modifier.size(46.dp).background(Theme.ink, RoundedCornerShape(15.dp)), contentAlignment = Alignment.Center) {
            Icon(Icons.AccountTree, null, tint = Theme.onInk, modifier = Modifier.size(22.dp))
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(t("Organograma"), style = display(18, FontWeight.Black), color = Theme.text)
            Text(
                when (open) {
                    0 -> t("Quem responde a quem")
                    1 -> t("1 pedido em andamento")
                    else -> t("%lld pedidos em andamento", open)
                },
                style = body(13, if (open == 0) FontWeight.Normal else FontWeight.SemiBold), color = if (open == 0) Theme.text2 else Theme.actionText,
            )
        }
        Icon(MaterialIcons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = Theme.text3, modifier = Modifier.size(18.dp))
    }
}

/** The last change to who answers to whom: what it was, in words, and how each one stood before. */
private data class Undo(val text: String, val was: List<Was>, val at: Long = System.nanoTime()) {
    data class Was(val id: String, val boss: String?)
}

@Composable
fun OrgScreen() {
    val store = LocalStore.current
    val nav = LocalNav.current
    val haptics = rememberHaptics()
    val focus = LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current
    val field = remember { FocusRequester() }
    var picked by remember { mutableStateOf<String?>(null) }
    var sector by remember { mutableStateOf<String?>(null) } // the head of the sector whose name was tapped
    var target by remember { mutableStateOf<String?>(null) } // the agent the field at the bottom talks to; unset: whoever is at the top
    var text by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var undo by remember { mutableStateOf<Undo?>(null) }
    var banner by remember { mutableStateOf<Undo?>(null) } // the last change's words, kept while its banner leaves
    var typing by remember { mutableStateOf(false) }

    val agents = store.agents
    val b = remember(agents) { Org.board(agents) }
    // Whoever the field at the bottom asks: the agent picked, or the entry point, or whoever is at the top.
    val asked: Agent? = store.agent(target)?.takeIf { it.isTeam } ?: Org.entries(agents).firstOrNull() ?: store.team.firstOrNull { a -> b.lines.any { it.from == Org.me && it.to == a.id } }
    val openAsks = store.openAsks

    /** One change (several agents at once, from the start's pick), which can be taken back for a moment. */
    fun move(ids: List<String>, boss: String?, said: String? = null) {
        store.launch {
            val was = mutableListOf<Undo.Was>()
            for (id in ids) {
                val a = store.agent(id) ?: continue
                if (a.reportsTo == boss) continue
                try {
                    store.setBoss(a, boss)
                    was.add(Undo.Was(id, a.reportsTo))
                } catch (e: Refusal) {
                    store.problem = e.why
                }
            }
            val who = was.firstOrNull()?.let { store.agent(it.id)?.name } ?: return@launch
            haptics.success()
            val line = said ?: store.agent(boss)?.let { t("%@ agora responde a %@.", who, it.name) } ?: t("%@ não responde mais a ninguém.", who)
            Undo(line, was).let { banner = it; undo = it }
        }
    }

    fun takeBack(u: Undo) {
        undo = null
        store.launch {
            // Latest first, so a line that depended on another is undone before it.
            for (w in u.was.reversed()) {
                val a = store.agent(w.id) ?: continue
                try { store.setBoss(a, w.boss) } catch (e: Refusal) { store.problem = e.why }
            }
        }
    }

    fun send(a: Agent) {
        val what = text.trim()
        if (what.isEmpty() || sending) return
        sending = true
        store.launch {
            try {
                val dm = store.dm(a) ?: return@launch
                if (store.send(what, dm)) {
                    text = ""
                    focus.clearFocus()
                    haptics.success()
                    store.notice = t("Enviado a %@", a.name)
                }
            } finally {
                sending = false
            }
        }
    }

    // A change can be taken back for a moment, then its banner goes.
    LaunchedEffect(undo) { if (undo != null) { delay(9000); undo = null } }

    Column(Modifier.fillMaxSize().background(Theme.bg).windowInsetsPadding(WindowInsets.ime)) {
        TopBar("", onBack = { nav.back() })
        Box(Modifier.weight(1f).fillMaxWidth()) {
            Column(Modifier.fillMaxSize()) {
                Column(Modifier.padding(horizontal = 20.dp).padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(t("Organograma"), style = display(34, FontWeight.Black), color = Theme.text)
                    Text(lede(b, agents), style = body(15), color = Theme.text2)
                }
                if (openAsks.isNotEmpty()) NowChips(openAsks, Modifier.padding(top = 14.dp))
                if (b.lines.isEmpty()) {
                    StartCard(Modifier.padding(horizontal = 20.dp).padding(top = 16.dp)) { a ->
                        move(store.team.filter { it.id != a.id && it.reportsTo == null }.map { it.id }, a.id, t("Todos respondem a %@ agora.", a.name))
                    }
                }
                OrgBoard(
                    b, target = target, modifier = Modifier.weight(1f).fillMaxWidth(),
                    pick = { picked = it },
                    sector = { sector = it },
                    move = { id, boss -> move(listOf(id), boss) },
                )
            }
            Box(Modifier.align(Alignment.TopCenter)) {
                androidx.compose.animation.AnimatedVisibility(undo != null, enter = slideInVertically { -it } + fadeIn(), exit = slideOutVertically { -it } + fadeOut()) {
                    banner?.let { u -> UndoBanner(u.text) { takeBack(u) } }
                }
            }
        }
        if (asked != null) {
            AskBar(asked, text, { text = it }, typing, { typing = it }, field, canSend = !sending && text.isNotBlank()) { send(asked) }
        }
    }

    picked?.let { id ->
        OrgSheet(
            agentId = id,
            change = { boss -> move(listOf(id), boss) },
            ask = {
                target = id
                picked = null
                store.launch {
                    delay(250) // the sheet is on its way out: the field takes the keyboard once it's gone
                    runCatching { field.requestFocus() }
                    keyboard?.show()
                }
            },
            onDismiss = { picked = null },
        )
    }
    sector?.let { id -> SectorSheet(headId = id, onDismiss = { sector = null }) }
}

private fun lede(b: Org.Board, all: List<Agent>): String {
    if (b.lines.isEmpty()) return t("Quem responde a quem, e o que está andando agora.")
    val inTree = b.lines.map { it.to }.toSet().size
    val levels = (b.lines.mapNotNull { b.spots[it.to]?.y }.maxOrNull() ?: 1.0).toInt()
    val agents = if (inTree == 1) t("1 agente") else t("%lld agentes", inTree)
    val deep = if (levels == 1) t("1 nível") else t("%lld níveis", levels)
    val heads = Org.heads(all).size
    val sectors = if (heads == 1) t("1 setor") else t("%lld setores", heads)
    return "$agents · $deep · $sectors"
}

// MARK: the board

/** The board's measures, in pixels: a cell for each one, a face, a name and a line of what it's up to. */
private class BoardMetrics(d: Density) {
    val cellW = with(d) { 98.dp.toPx() }
    val cellH = with(d) { 134.dp.toPx() }
    val face = with(d) { 54.dp.toPx() }
    val pad = with(d) { 30.dp.toPx() }
    val foot = with(d) { 62.dp.toPx() }
    val nodeW = with(d) { 94.dp.toPx() }
    val nodeH = with(d) { 94.dp.toPx() }
    val reach = with(d) { 46.dp.toPx() } // how near a carried face has to come to land on someone
    val tag = with(d) { 20.dp.toPx() } // how far over its head's face a sector's box starts: its name sits on that edge
    val dp = d.density

    fun size(b: Org.Board): Size = Size((b.width * cellW).toFloat() + pad * 2, b.rows * cellH + pad * 2 - (cellH - nodeH))

    /** The middle of someone's face, in the board's own pixels. */
    fun center(s: Org.Spot): Offset = Offset(pad + (s.x * cellW).toFloat(), pad + (s.y * cellH).toFloat() + face / 2)

    /** Where a node's box starts, for a face whose middle is at `c`. */
    fun corner(c: Offset): IntOffset = IntOffset((c.x - nodeW / 2).roundToInt(), (c.y - face / 2).roundToInt())
}

private val NodeWidth = 94.dp
private val NodeHeight = 94.dp
private val FaceSize = 54.dp

/** The lines an open request travels, and which way: down while it's being done, up while a question waits. */
private fun flows(open: List<Ask>, agents: List<Agent>): Map<Org.Board.Line, Boolean> {
    val out = HashMap<Org.Board.Line, Boolean>()
    for (ask in open) {
        // Passed up: every line between the two, upward (straight to the sector's head it skips whoever is between).
        if (Org.way(ask.from, ask.to, agents) == Org.Way.Up) {
            val up = Org.path(ask.to, ask.from, agents)
            for ((a, z) in up.zip(up.drop(1))) out[Org.Board.Line(a, z)] = true
            continue
        }
        val way = Org.path(ask.from, ask.to, agents)
        for ((a, z) in way.zip(way.drop(1))) {
            val line = Org.Board.Line(a, z)
            out[line] = ask.asking != null || (out[line] ?: false)
        }
        // Between colleagues: up to the agent both answer to, and down the other side.
        val shared = if (way.isEmpty()) Org.shared(ask.from, ask.to, agents) else null
        if (shared != null) {
            val up = Org.Board.Line(shared, if (ask.asking == null) ask.from else ask.to)
            val down = Org.Board.Line(shared, if (ask.asking == null) ask.to else ask.from)
            out[up] = true
            out[down] = out[down] ?: false
        }
    }
    return out
}

/** The box behind a sector's whole branch, in the board's own pixels; null while its head has no spot. */
private fun zone(head: Agent, b: Org.Board, agents: List<Agent>, m: BoardMetrics): Rect? {
    val top = b.spots[head.id] ?: return null
    val spots = (listOf(head) + Org.below(head.id, agents)).mapNotNull { b.spots[it.id] }
    val left = m.pad + ((spots.minOf { it.x } - 0.5) * m.cellW).toFloat() + 3 * m.dp
    val right = m.pad + ((spots.maxOf { it.x } + 0.5) * m.cellW).toFloat() - 3 * m.dp
    val up = m.center(top).y - m.face / 2 - m.tag
    val down = m.pad + (spots.maxOf { it.y } * m.cellH).toFloat() + m.nodeH + 4 * m.dp
    return Rect(left, up, right, down)
}

/** A sector on the board: its head, the box behind its branch, and its head's color as the box and the name take it. */
private class Zone(val head: Agent, val box: Rect, val soft: Color, val tint: Color, val text: Color)

/** The open requests between two sectors, each between two heads on the board. */
private fun crossings(open: List<Ask>, b: Org.Board, agents: List<Agent>): List<Ask> =
    // From an entry point to a head right below it, the request travels the line already there, lit.
    open.filter { ask ->
        Org.way(ask.from, ask.to, agents) == Org.Way.Sector && b.spots[ask.from] != null && b.spots[ask.to] != null &&
            agents.firstOrNull { it.id == ask.to }?.let { Org.boss(it, agents) }?.id != ask.from
    }

/** Whether `id`, let go over `target`, comes to answer to it (over me: to no one). */
private fun lands(id: String, target: String, agents: List<Agent>): Boolean {
    val a = agents.firstOrNull { it.id == id } ?: return false
    if (target == Org.me) return a.reportsTo != null
    return a.reportsTo != target && Org.bosses(id, agents).any { it.id == target }
}

@Composable
private fun OrgBoard(b: Org.Board, target: String?, modifier: Modifier, pick: (String) -> Unit, sector: (String) -> Unit, move: (String, String?) -> Unit) {
    val store = LocalStore.current
    val haptics = rememberHaptics()
    val haptic = LocalHapticFeedback.current
    val density = LocalDensity.current
    val m = remember(density) { BoardMetrics(density) }
    val scope = rememberCoroutineScope()
    // How the board is seen: zoomed and moved.
    var zoom by remember { mutableFloatStateOf(1f) }
    var pan by remember { mutableStateOf(Offset.Zero) }
    var room by remember { mutableStateOf(IntSize.Zero) }
    var mine by remember { mutableStateOf(false) } // I zoomed or moved it: it stays as I left it
    var fitted by remember { mutableStateOf(false) }
    var gliding by remember { mutableStateOf<Job?>(null) }
    // A face held and carried to whoever it will answer to.
    var carried by remember { mutableStateOf<String?>(null) }
    var carriedAt by remember { mutableStateOf(Offset.Zero) }
    var over by remember { mutableStateOf<String?>(null) }
    var letGo by remember { mutableStateOf(0L) } // when a carried face was last let go: that lift of the finger is no tap

    val agents = store.agents
    val admin = store.isAdmin
    val size = m.size(b)
    val board by rememberUpdatedState(b)
    val everyone by rememberUpdatedState(agents)

    /** The zoom and the place it's seen from, taken there smoothly (or at once). */
    fun glide(toZoom: Float, toPan: Offset = pan, animated: Boolean = true) {
        gliding?.cancel()
        if (!animated) { zoom = toZoom; pan = toPan; return }
        val z0 = zoom
        val p0 = pan
        gliding = scope.launch {
            animate(0f, 1f, animationSpec = tween(320)) { v, _ ->
                zoom = z0 + (toZoom - z0) * v
                pan = p0 + (toPan - p0) * v
            }
        }
    }

    /** Everything in sight, never larger than life. */
    fun fit(animated: Boolean = true) {
        if (room.width <= 0) return
        // The bottom of the board holds the zoom and a word on how to rearrange: the faces stay clear of it.
        val z = minOf(1f, room.width / size.width, (room.height - m.foot) / size.height).coerceAtLeast(0.1f)
        glide(z, Offset(0f, -m.foot / 2), animated)
        mine = false
    }
    val fitNow by rememberUpdatedState({ fit() })

    LaunchedEffect(room, b.width, b.rows) {
        if (room.width <= 0) return@LaunchedEffect
        if (!fitted || !mine) fit(animated = fitted)
        fitted = true
    }

    val flows = flows(store.openAsks, agents)
    // The seconds the lit lines run on; still while nothing travels.
    var time by remember { mutableFloatStateOf(0f) }
    val zones = Org.heads(agents).mapNotNull { h ->
        zone(h, b, agents, m)?.let { Zone(h, it, Theme.agentSoft(h.color, h.customColor), Theme.agent(h.color, h.customColor), Theme.agentText(h.color, h.customColor)) }
    }
    val crossings = crossings(store.openAsks, b, agents)
    val running = flows.isNotEmpty() || crossings.isNotEmpty()
    LaunchedEffect(running) {
        if (!running) return@LaunchedEffect
        val t0 = withFrameNanos { it }
        while (true) withFrameNanos { time = (it - t0) / 1_000_000_000f }
    }
    // Where the carried one may land.
    val targets = remember(carried, agents, b) { carried?.let { id -> b.spots.keys.filter { it != id && lands(id, it, agents) }.toSet() } ?: emptySet() }

    val track = Theme.track
    val warn = Theme.warn
    val action = Theme.action

    Box(modifier) {
        Box(
            Modifier.fillMaxSize().clipToBounds().onSizeChanged { room = it }
                .pointerInput(Unit) { detectTapGestures(onDoubleTap = { fitNow() }) }
                .pointerInput(Unit) {
                    detectTransformGestures { centroid, panBy, zoomBy, _ ->
                        gliding?.cancel()
                        // The point between the fingers stays under them.
                        val z = (zoom * zoomBy).coerceIn(0.35f, 2.2f)
                        val r = z / zoom
                        val c = centroid - Offset(room.width / 2f, room.height / 2f)
                        pan = c * (1 - r) + pan * r + panBy
                        zoom = z
                        mine = true
                    }
                },
            contentAlignment = Alignment.Center,
        ) {
            Box(
                Modifier.requiredSize(with(density) { size.width.toDp() }, with(density) { size.height.toDp() })
                    .graphicsLayer { scaleX = zoom; scaleY = zoom; translationX = pan.x; translationY = pan.y },
            ) {
                Canvas(Modifier.matchParentSize()) {
                    val t = time
                    // Each sector, tinted behind its branch in its head's color.
                    for (zone in zones) {
                        val r = zone.box
                        drawRoundRect(zone.soft.copy(alpha = 0.6f), r.topLeft, r.size, CornerRadius(22 * m.dp))
                        drawRoundRect(zone.tint.copy(alpha = 0.3f), r.topLeft, r.size, CornerRadius(22 * m.dp), style = Stroke(1 * m.dp))
                    }
                    // A request between sectors: a dashed arc from one head to the other, over their names.
                    for (ask in crossings) {
                        val from = b.spots[ask.from] ?: continue
                        val to = b.spots[ask.to] ?: continue
                        val a = m.center(from)
                        val z = m.center(to)
                        val right = if (z.x >= a.x) 1f else -1f
                        val start = Offset(a.x + right * (m.face / 2 + 5 * m.dp), a.y - 6 * m.dp)
                        val end = Offset(z.x - right * (m.face / 2 + 5 * m.dp), z.y - 6 * m.dp)
                        val c = Offset((start.x + end.x) / 2, minOf(start.y, end.y) - 58 * m.dp)
                        val p = Path().apply { moveTo(start.x, start.y); quadraticTo(c.x, c.y, end.x, end.y) }
                        val up = ask.asking != null
                        val tint = if (up) warn else action
                        drawPath(
                            p, tint,
                            style = Stroke(2.5f * m.dp, cap = StrokeCap.Round, pathEffect = PathEffect.dashPathEffect(floatArrayOf(6 * m.dp, 7 * m.dp), t * (if (up) 11 else -11) * m.dp)),
                        )
                        var u = (t / 1.5f) % 1f
                        if (up) u = 1 - u
                        val v = 1 - u
                        drawCircle(tint, 5 * m.dp, Offset(v * v * start.x + 2 * v * u * c.x + u * u * end.x, v * v * start.y + 2 * v * u * c.y + u * u * end.y))
                    }
                    for (line in b.lines) {
                        val from = b.spots[line.from] ?: continue
                        val to = b.spots[line.to] ?: continue
                        val a = m.center(from)
                        val z = m.center(to)
                        val start = Offset(a.x, a.y + m.nodeH - m.face / 2 - 2 * m.dp)
                        val end = Offset(z.x, z.y - m.face / 2 - 7 * m.dp)
                        val bend = maxOf(14 * m.dp, (end.y - start.y) / 2)
                        val c1 = Offset(start.x, start.y + bend)
                        val c2 = Offset(end.x, end.y - bend)
                        val p = Path().apply { moveTo(start.x, start.y); cubicTo(c1.x, c1.y, c2.x, c2.y, end.x, end.y) }
                        val up = flows[line]
                        if (up != null) {
                            val tint = if (up) warn else action
                            drawPath(
                                p, tint,
                                style = Stroke(2.5f * m.dp, cap = StrokeCap.Round, pathEffect = PathEffect.dashPathEffect(floatArrayOf(2 * m.dp, 8 * m.dp), t * (if (up) 11 else -11) * m.dp)),
                            )
                            // A dot running the way the work goes.
                            var u = (t / 1.5f) % 1f
                            if (up) u = 1 - u
                            val v = 1 - u
                            val x = v * v * v * start.x + 3 * v * v * u * c1.x + 3 * v * u * u * c2.x + u * u * u * end.x
                            val y = v * v * v * start.y + 3 * v * v * u * c1.y + 3 * v * u * u * c2.y + u * u * u * end.y
                            drawCircle(tint, 5 * m.dp, Offset(x, y))
                        } else {
                            drawPath(
                                p, track,
                                style = Stroke(2 * m.dp, cap = StrokeCap.Round, pathEffect = if (line.from == Org.me) PathEffect.dashPathEffect(floatArrayOf(1 * m.dp, 6 * m.dp)) else null),
                            )
                        }
                    }
                }

                // A sector's name, on the edge of its box over its head: the line from above runs into it.
                for (zone in zones) {
                    key(zone.head.id) {
                        val h = zone.head
                        val name = Sector.name(h)
                        val label = name
                        val hint = t("Ver o setor")
                        val wide = maxOf(zone.box.width - 8 * m.dp, 60 * m.dp)
                        Box(
                            Modifier.offset { IntOffset((zone.box.center.x - wide / 2).roundToInt(), (zone.box.top - 10.5f * m.dp).roundToInt()) }
                                .width(with(density) { wide.toDp() }).height(21.dp).alpha(if (carried == null) 1f else 0.4f),
                            contentAlignment = Alignment.Center,
                        ) {
                            Box(
                                Modifier.height(21.dp).clip(CircleShape).background(zone.soft).border(1.dp, zone.tint.copy(alpha = 0.45f), CircleShape)
                                    .clickable(onClickLabel = hint, role = Role.Button) { sector(h.id) }
                                    .semantics { contentDescription = label }.padding(horizontal = 9.dp),
                                contentAlignment = Alignment.Center,
                            ) { Text(name, style = body(11, FontWeight.ExtraBold), color = zone.text, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                        }
                    }
                }
                b.spots[Org.me]?.let { s ->
                    val goes = Org.me in targets
                    MeNode(
                        over = over == Org.me, goes = goes,
                        modifier = Modifier.offset { m.corner(m.center(s)) }.alpha(if (carried != null && !goes) 0.4f else 1f),
                    )
                }
                for (a in store.team) {
                    val s = b.spots[a.id]
                    if (s != null) key(a.id) {
                        val held = carried == a.id
                        val goes = a.id in targets
                        val grow by animateFloatAsState(if (held) 1.14f else 1f, label = "held")
                        Box(
                            Modifier.zIndex(if (held) 2f else 1f)
                                .offset { m.corner(if (carried == a.id) carriedAt else m.center(s)) }
                                .alpha(if (carried != null && !held && !goes) 0.4f else 1f)
                                .semantics(mergeDescendants = true) { role = Role.Button; onClick { pick(a.id); true } }
                                .pointerInput(a.id) { detectTapGestures(onTap = { if (carried == null && System.currentTimeMillis() - letGo > 300) pick(a.id) }) }
                                .then(
                                    if (!admin) Modifier else Modifier.pointerInput(a.id) {
                                        // Held for a moment, a face comes off the board and goes wherever the finger does.
                                        detectDragGesturesAfterLongPress(
                                            onDragStart = { at ->
                                                gliding?.cancel()
                                                haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                                                val c = board.spots[a.id]?.let { m.center(it) } ?: Offset.Zero
                                                carriedAt = Offset(c.x - m.nodeW / 2 + at.x, c.y - m.face / 2 + at.y)
                                                carried = a.id
                                            },
                                            onDrag = { change, by ->
                                                change.consume()
                                                carriedAt += by
                                                val near = board.spots.entries.filter { it.key != a.id }.minByOrNull { (m.center(it.value) - carriedAt).getDistance() }
                                                val hit = near?.takeIf { (m.center(it.value) - carriedAt).getDistance() < m.reach && lands(a.id, it.key, everyone) }?.key
                                                if (hit != over) {
                                                    if (hit != null) haptics.selection()
                                                    over = hit
                                                }
                                            },
                                            onDragEnd = {
                                                val to = over
                                                carried = null
                                                over = null
                                                letGo = System.currentTimeMillis()
                                                if (to != null) move(a.id, if (to == Org.me) null else to)
                                            },
                                            onDragCancel = { carried = null; over = null; letGo = System.currentTimeMillis() },
                                        )
                                    },
                                )
                                .graphicsLayer { scaleX = grow; scaleY = grow },
                        ) {
                            AgentNode(a, held = held, over = over == a.id, goes = goes, asked = target == a.id && carried == null)
                        }
                    }
                }
            }
        }
        if (admin && b.spots.size > 2) {
            Text(
                if (carried == null) t("Segure um agente e leve até outro pra mudar a quem ele responde") else t("Solte sobre quem ele vai responder (em você: ninguém)"),
                style = body(11, if (carried == null) FontWeight.Normal else FontWeight.SemiBold), color = if (carried == null) Theme.text3 else Theme.actionText,
                modifier = Modifier.align(Alignment.BottomStart).padding(start = 16.dp, bottom = 14.dp).widthIn(max = 190.dp),
            )
        }
        BoardTools(
            percent = (zoom * 100).roundToInt(),
            smaller = { glide(maxOf(zoom / 1.25f, 0.35f)); mine = true },
            larger = { glide(minOf(zoom * 1.25f, 2.2f)); mine = true },
            all = { fit() },
            modifier = Modifier.align(Alignment.BottomEnd).padding(12.dp),
        )
    }
}

/** A dashed outline around a face: this is where the carried one may land. */
private fun Modifier.outlined(color: Color, corner: Dp, out: Dp, dashed: Boolean, width: Dp = 2.dp): Modifier = drawBehind {
    val o = out.toPx()
    drawRoundRect(
        color, topLeft = Offset(-o, -o), size = Size(size.width + o * 2, size.height + o * 2), cornerRadius = CornerRadius(corner.toPx()),
        style = Stroke(width.toPx(), pathEffect = if (dashed) PathEffect.dashPathEffect(floatArrayOf(5.dp.toPx(), 4.dp.toPx())) else null),
    )
}

/** Me, on top of everyone: my initials, my name. Letting an agent go here: it answers to no one. */
@Composable
private fun MeNode(over: Boolean, goes: Boolean, modifier: Modifier) {
    val store = LocalStore.current
    val name = (store.me?.name ?: store.settings.workspaceName).let { if (it.isBlank()) t("Você") else it }
    val initials = name.split(" ").filter { it.isNotEmpty() }.take(2).mapNotNull { it.firstOrNull()?.toString() }.joinToString("").uppercase()
    Column(
        modifier.size(NodeWidth, NodeHeight).semantics(mergeDescendants = true) {},
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        Box(
            Modifier.size(FaceSize)
                .then(if (goes) Modifier.outlined(Theme.action, corner = FaceSize, out = 6.dp, dashed = true) else Modifier)
                .background(if (over) Theme.action else Theme.ink, CircleShape),
            contentAlignment = Alignment.Center,
        ) { Text(initials, style = display(19, FontWeight.ExtraBold), color = Theme.onInk) }
        Text(name, style = display(14, FontWeight.Black), color = Theme.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** An agent on the board: its face, its name, a word on what it's up to. */
@Composable
private fun AgentNode(a: Agent, held: Boolean, over: Boolean, goes: Boolean, asked: Boolean) {
    val store = LocalStore.current
    val state = orgState(a, store)
    val entry = Org.entries(store.agents).any { it.id == a.id } // said under its name while it is idle
    val lift by animateFloatAsState(if (held) 12f else 0f, label = "lift")
    val soft = Theme.accentSoft
    Column(Modifier.size(NodeWidth, NodeHeight), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(5.dp)) {
        Box(
            Modifier
                .then(if (over) Modifier.drawBehind {
                    val o = 9.dp.toPx()
                    drawRoundRect(soft, topLeft = Offset(-o, -o), size = Size(size.width + o * 2, size.height + o * 2), cornerRadius = CornerRadius(22.dp.toPx()))
                } else Modifier)
                .then(if (goes) Modifier.outlined(Theme.action, corner = 22.dp, out = 7.dp, dashed = true) else Modifier)
                .then(if (asked) Modifier.outlined(Theme.ink, corner = 20.dp, out = 5.dp, dashed = false) else Modifier)
                .then(if (lift > 0f) Modifier.shadow(lift.dp, RoundedCornerShape(FaceSize * 0.3f)) else Modifier),
        ) { AgentFace(a, FaceSize, working = state.working && !held) }
        Text(a.name, style = display(14, FontWeight.Black), color = Theme.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text(
            if (entry && !state.live) t("porta de entrada") else state.brief, style = body(10, if (state.live) FontWeight.SemiBold else FontWeight.Normal), color = if (state.live) state.tint else Theme.text3,
            maxLines = 1, overflow = TextOverflow.Ellipsis,
        )
    }
}

/** Closer, farther, everything in sight. */
@Composable
private fun BoardTools(percent: Int, smaller: () -> Unit, larger: () -> Unit, all: () -> Unit, modifier: Modifier) {
    Row(
        modifier.background(Theme.panel, CircleShape).border(1.dp, Theme.border, CircleShape).padding(horizontal = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        ToolButton(Icons.Remove, t("Diminuir o zoom"), smaller)
        Text("$percent%", style = body(12, FontWeight.Bold), color = Theme.text2, textAlign = TextAlign.Center, modifier = Modifier.widthIn(min = 40.dp))
        ToolButton(Icons.Add, t("Aumentar o zoom"), larger)
        ToolButton(Icons.ZoomOutMap, t("Ver tudo"), all)
    }
}

@Composable
private fun ToolButton(icon: ImageVector, label: String, onClick: () -> Unit) {
    Box(
        Modifier.size(34.dp).clip(CircleShape).clickable(role = Role.Button, onClick = onClick).semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) { Icon(icon, null, tint = Theme.text2, modifier = Modifier.size(17.dp)) }
}

// MARK: what is under way

@Composable
private fun NowChips(open: List<Ask>, modifier: Modifier = Modifier) {
    val store = LocalStore.current
    Row(
        modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 20.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(t("Agora"), style = body(13, FontWeight.Bold), color = Theme.text3)
        for (ask in open) {
            key(ask.id) {
                Row(
                    Modifier.height(38.dp).clip(CircleShape).background(Theme.panel).clickable(role = Role.Button) { store.open(ask) }
                        .semantics(mergeDescendants = true) {}.padding(horizontal = 11.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Box(Modifier.size(7.dp).background(if (ask.asking == null) Theme.good else Theme.warn, CircleShape))
                    AgentFace(store.agent(ask.from), 20.dp)
                    Icon(MaterialIcons.AutoMirrored.Rounded.ArrowForward, null, tint = Theme.text3, modifier = Modifier.size(12.dp))
                    AgentFace(store.agent(ask.to), 20.dp)
                    when (Org.way(ask.from, ask.to, store.agents)) {
                        Org.Way.Sector -> store.agent(ask.to)?.let { Text(Sector.name(it), style = body(12, FontWeight.ExtraBold), color = Theme.actionText, maxLines = 1) }
                        Org.Way.Up -> Text(t("(chefe)"), style = body(12), color = Theme.text3, maxLines = 1)
                        else -> {}
                    }
                    Text(snip(ask.text, 34), style = body(13, FontWeight.SemiBold), color = Theme.text, maxLines = 1)
                    Text(if (ask.asking == null) When.ago(ask.createdAt) else t("pergunta esperando"), style = body(12), color = Theme.text3, maxLines = 1)
                }
            }
        }
    }
}

// MARK: no line yet

@Composable
private fun StartCard(modifier: Modifier = Modifier, pick: (Agent) -> Unit) {
    val store = LocalStore.current
    val agents = store.team
    Column(modifier.fillMaxWidth().background(Theme.panel, RoundedCornerShape(26.dp)).padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(t("Fale com um só. Ele divide o trabalho."), style = display(21, FontWeight.Black), color = Theme.text)
        Text(
            t("Escolha quem fica no topo. Você pede a ele, ele passa a parte de cada um, junta as respostas e te devolve pronto."),
            style = body(14), color = Theme.text2,
        )
        if (!store.isAdmin) {
            Text(t("Só um admin monta o organograma."), style = body(13), color = Theme.text3)
        } else if (agents.size > 1) {
            Text(t("Quem fica no topo?"), style = body(13, FontWeight.Bold), color = Theme.text, modifier = Modifier.padding(top = 2.dp))
            Flow(spacing = 8.dp) {
                for (a in agents) {
                    val hint = t("Os outros passam a responder a %@", a.name)
                    Row(
                        Modifier.height(40.dp).clip(CircleShape).background(Theme.chip).clickable(onClickLabel = hint, role = Role.Button) { pick(a) }
                            .semantics(mergeDescendants = true) {}.padding(start = 7.dp, end = 13.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        AgentFace(a, 24.dp)
                        Text(a.name, style = body(14, FontWeight.Bold), color = Theme.text)
                    }
                }
            }
        }
    }
}

// MARK: asking, changing, taking back

@Composable
private fun AskBar(a: Agent, text: String, onText: (String) -> Unit, typing: Boolean, onTyping: (Boolean) -> Unit, field: FocusRequester, canSend: Boolean, send: () -> Unit) {
    val store = LocalStore.current
    val shape = RoundedCornerShape(24.dp)
    val label = t("Enviar na conversa com %@", a.name)
    Box(Modifier.fillMaxWidth().background(Theme.bg).padding(horizontal = 16.dp, vertical = 8.dp)) {
        Row(
            Modifier.fillMaxWidth().background(Theme.panel, shape).border(if (typing) 1.5.dp else 1.dp, if (typing) Theme.ink else Theme.border, shape)
                .padding(start = 10.dp, end = 8.dp, top = 8.dp, bottom = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            AgentFace(a, 30.dp, working = store.isWorking(a.id))
            BasicTextField(
                value = text,
                onValueChange = onText,
                maxLines = 4,
                textStyle = body(16).copy(color = Theme.text),
                cursorBrush = SolidColor(Theme.accent),
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                modifier = Modifier.weight(1f).focusRequester(field).onFocusChanged { onTyping(it.isFocused) },
                decorationBox = { inner ->
                    Box(contentAlignment = Alignment.CenterStart) {
                        if (text.isEmpty()) Text(t("Pedir algo a %@…", a.name), style = body(16), color = Theme.text3, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        inner()
                    }
                },
            )
            Box(
                Modifier.size(34.dp).clip(CircleShape).background(if (canSend) Theme.action else Theme.track)
                    .clickable(enabled = canSend, role = Role.Button, onClick = send).semantics { contentDescription = label },
                contentAlignment = Alignment.Center,
            ) { Icon(Icons.ArrowUpward, null, tint = Color.White, modifier = Modifier.size(18.dp)) }
        }
    }
}

@Composable
private fun UndoBanner(text: String, takeBack: () -> Unit) {
    Row(
        Modifier.padding(top = 6.dp, start = 20.dp, end = 20.dp).background(Theme.ink, CircleShape).padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(text, style = body(13, FontWeight.SemiBold), color = Theme.onInk, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
        Text(
            t("Desfazer"), style = body(13, FontWeight.ExtraBold).copy(textDecoration = TextDecoration.Underline), color = Theme.onInk,
            modifier = Modifier.clickable(role = Role.Button, onClick = takeBack),
        )
    }
}

/**
 * One line of what an agent is up to: waiting on an answer, what it is doing this second, what it
 * has to do, what it asked for, or where its work arrives.
 */
internal class OrgState(
    val line: String,
    val brief: String, // the same in a word or two, for under a face on the board
    val tint: Color,
    val live: Boolean,
    val working: Boolean,
)

@Composable
internal fun orgState(a: Agent, store: Store): OrgState {
    val open = store.openAsks
    val doing = open.filter { it.to == a.id }
    val asked = open.count { it.from == a.id }
    val run = store.activeRun(a.id)
    val boss = Org.boss(a, store.agents)?.name
    val working = run != null
    return when {
        doing.any { it.asking != null } ->
            OrgState(boss?.let { t("esperando %@", it) } ?: t("esperando resposta"), t("esperando"), Theme.warn, live = true, working = working)
        run != null -> {
            val step = run.steps.lastOrNull { it.status == "running" } ?: run.steps.lastOrNull()
            val said = step?.let { s -> listOfNotNull(s.label, s.detail).filter { it.isNotEmpty() }.joinToString(": ") } ?: ""
            OrgState(if (said.isEmpty()) t("trabalhando agora") else snip(said, 44), step?.let { snip(it.label, 14) } ?: t("trabalhando"), Theme.actionText, live = true, working = true)
        }
        doing.isNotEmpty() -> OrgState(snip(doing.first().text, 44), t("tem um pedido"), Theme.actionText, live = true, working = false)
        asked > 0 -> OrgState(
            if (asked == 1) t("1 pedido com o time") else t("%lld pedidos com o time", asked),
            if (asked == 1) t("1 pedido") else t("%lld pedidos", asked),
            Theme.actionText, live = true, working = false,
        )
        else -> {
            val channels = store.conversations.filter { it.isChannel && a.id in it.members }
            val first = channels.firstOrNull()
            OrgState(
                first?.let { "#${it.name}" + if (channels.size > 1) " +${channels.size - 1}" else "" } ?: t("disponível"),
                first?.let { snip("#${it.name}", 13) } ?: t("disponível"),
                Theme.track, live = false, working = false,
            )
        }
    }
}

/** A text in one line, cut where it gets long. */
internal fun snip(text: String, max: Int): String {
    val one = text.replace(Regex("\\s+"), " ").trim()
    return if (one.length > max) one.take(max - 1) + "…" else one
}

/** What there is to know and change about one agent of the tree. */
@Composable
private fun OrgSheet(agentId: String, change: (String?) -> Unit, ask: () -> Unit, onDismiss: () -> Unit) {
    val store = LocalStore.current
    val a = store.agent(agentId)
    if (a == null) { LaunchedEffect(Unit) { onDismiss() }; return }
    val state = orgState(a, store)
    val below = Org.direct(a.id, store.agents)
    val reach = Org.below(a.id, store.agents).size
    val channels = store.conversations.filter { it.isChannel && a.id in it.members }
    val open = store.openAsks.filter { it.to == a.id || it.from == a.id }
    val boss = store.agent(a.reportsTo)?.name ?: t("Ninguém")
    Sheet(onDismiss = onDismiss, cancel = t("Fechar")) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(18.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                AgentFace(a, 60.dp, working = state.working)
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(a.name, style = display(26, FontWeight.Black), color = Theme.text)
                    Text(a.role.ifEmpty { "@${a.handle}" }, style = body(14, FontWeight.SemiBold), color = Theme.agentText(a.color, a.customColor))
                }
            }
            if (state.live) {
                Row(
                    Modifier.fillMaxWidth().background(Theme.accentSoft, RoundedCornerShape(16.dp)).padding(horizontal = 14.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Box(Modifier.size(7.dp).background(state.tint, CircleShape))
                    Text(state.line, style = body(14, FontWeight.SemiBold), color = state.tint, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
            }

            Column(Modifier.fillMaxWidth().background(Theme.panel, RoundedCornerShape(20.dp)).padding(horizontal = 16.dp)) {
                Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(t("Responde a"), style = body(16), color = Theme.text, modifier = Modifier.weight(1f))
                    if (store.isAdmin) {
                        var menu by remember { mutableStateOf(false) }
                        Box {
                            Row(
                                Modifier.heightIn(min = 44.dp).clip(CircleShape).clickable(role = Role.Button) { menu = true }.padding(start = 8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                            ) {
                                Text(boss, style = body(16), color = Theme.actionText, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Icon(Icons.UnfoldMore, null, tint = Theme.actionText, modifier = Modifier.size(18.dp))
                            }
                            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }, containerColor = Theme.panel) {
                                MenuChoice(t("Ninguém"), null) { menu = false; change(null) }
                                for (b in Org.bosses(a.id, store.agents)) {
                                    MenuChoice(if (b.role.isEmpty()) b.name else "${b.name} · ${b.role}", null) { menu = false; change(b.id) }
                                }
                            }
                        }
                    } else {
                        Text(boss, style = body(16), color = Theme.text2)
                    }
                }
                // Only for one that answers to no agent: an entry point is over the sectors, in none.
                if (a.reportsTo == null && (store.isAdmin || a.entry)) {
                    HorizontalDivider(color = Theme.border)
                    val set = { on: Boolean -> store.launch { try { store.setEntry(a, on) } catch (e: Refusal) { store.problem = e.why } }; Unit }
                    Row(
                        Modifier.fillMaxWidth().toggleable(a.entry, enabled = store.isAdmin, role = Role.Switch, onValueChange = set).padding(vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(t("Porta de entrada"), style = body(16), color = Theme.text)
                            Text(t("Você fala com ele, e ele passa cada parte ao setor certo. Os times abaixo dele são os setores."), style = body(13), color = Theme.text3)
                        }
                        Switch(
                            checked = a.entry,
                            onCheckedChange = null, // the row takes the tap
                            enabled = store.isAdmin,
                            colors = SwitchDefaults.colors(checkedTrackColor = Theme.action, checkedThumbColor = Color.White, uncheckedTrackColor = Theme.track, uncheckedThumbColor = Color.White, uncheckedBorderColor = Color.Transparent),
                        )
                    }
                }
                HorizontalDivider(color = Theme.border)
                Fact(
                    t("Canais"),
                    if (channels.isEmpty()) (if (a.reportsTo == null) t("Nenhum") else t("Nenhum: os pedidos chegam na DM dele")) else channels.joinToString(", ") { "#${it.name}" },
                )
                if (below.isNotEmpty()) {
                    HorizontalDivider(color = Theme.border)
                    Fact(t("Time"), below.joinToString(", ") { it.name } + if (reach > below.size) t(" e mais %lld abaixo", reach - below.size) else "")
                }
            }

            if (open.isNotEmpty()) {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (ask in open) {
                        key(ask.id) {
                            val shape = RoundedCornerShape(16.dp)
                            Column(
                                Modifier.fillMaxWidth().clip(shape).background(Theme.chip).clickable(role = Role.Button) { onDismiss(); store.open(ask) }
                                    .semantics(mergeDescendants = true) {}.padding(horizontal = 14.dp, vertical = 11.dp),
                                verticalArrangement = Arrangement.spacedBy(3.dp),
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    Box(Modifier.size(6.dp).background(if (ask.asking == null) Theme.good else Theme.warn, CircleShape))
                                    Text(head(ask, a, store), style = body(12), color = Theme.text3, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                }
                                Text(snip(ask.text, 110), style = body(15), color = Theme.text)
                            }
                        }
                    }
                }
            }

            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                BigButton(t("Pedir algo a %@", a.name), onClick = ask)
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    SoftButton(t("Abrir conversa"), Modifier.weight(1f)) {
                        store.launch {
                            val dm = store.dm(a) ?: return@launch
                            onDismiss()
                            store.go(Route.Chat(dm))
                        }
                    }
                    SoftButton(t("Página do agente"), Modifier.weight(1f)) { onDismiss(); store.go(Route.Agent(a.id)) }
                }
            }
        }
    }
}

@Composable
private fun Fact(label: String, value: String) {
    Row(Modifier.fillMaxWidth().padding(vertical = 13.dp), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        Text(label, style = body(16), color = Theme.text)
        Text(value, style = body(16), color = Theme.text2, textAlign = TextAlign.End, modifier = Modifier.weight(1f))
    }
}

private fun head(ask: Ask, a: Agent, store: Store): String {
    val other = store.agent(if (ask.to == a.id) ask.from else ask.to)?.name ?: t("um agente")
    val who = if (ask.to == a.id) t("Pedido de %@", other) else t("Pediu a %@", other)
    val at = if (ask.asking == null) When.ago(ask.createdAt) else t("pergunta esperando")
    return listOfNotNull(who, store.place(ask.conversationId), at).joinToString(" · ")
}

// MARK: sectors

internal object Sector {
    /** A sector's name as people read it: the one given on its head, or "Setor de" and the head's name. */
    fun name(head: Agent): String = Org.sectorName(head, t("Setor de"))
}

/**
 * One sector: its name and what it solves (an admin writes them; the other heads read the second to
 * know when to send something its way), who takes requests from outside, and those that came.
 */
@Composable
private fun SectorSheet(headId: String, onDismiss: () -> Unit) {
    val store = LocalStore.current
    val haptics = rememberHaptics()
    val h = store.agent(headId)
    if (h == null) { LaunchedEffect(Unit) { onDismiss() }; return }
    var name by remember { mutableStateOf(h.sectorName ?: "") }
    var does by remember { mutableStateOf(h.sectorDoes ?: "") }
    var saved by remember { mutableStateOf(false) }

    fun clean(s: String): String = s.replace(Regex("\\s+"), " ").trim()
    fun changed(h: Agent): Boolean = clean(name) != clean(h.sectorName ?: "") || clean(does) != clean(h.sectorDoes ?: "")
    fun save(h: Agent) {
        if (!store.isAdmin || !changed(h)) return
        val n = clean(name)
        val d = clean(does)
        store.launch {
            try {
                store.setSector(h, n, d)
                saved = true
                haptics.success()
            } catch (e: Refusal) {
                store.problem = e.why
            }
        }
    }
    // Closing saves what is still unsaved, as leaving the field does on the computer.
    val close by rememberUpdatedState({ store.agent(headId)?.let { save(it) } })
    DisposableEffect(Unit) { onDispose { close() } }

    val members = Org.below(h.id, store.agents).size + 1
    val asks = store.openAsks.filter { it.to == h.id && Org.way(it.from, it.to, store.agents) == Org.Way.Sector }
    // The head as it would be with the name being typed, for the title.
    val shown = Sector.name(if (store.isAdmin) h.copy(sectorName = name) else h)
    val field = RoundedCornerShape(16.dp)
    Sheet(onDismiss = onDismiss, cancel = t("Fechar")) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(18.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                Box(Modifier.size(60.dp).background(Theme.agentSoft(h.color, h.customColor), RoundedCornerShape(20.dp)), contentAlignment = Alignment.Center) {
                    Icon(Icons.Groups, null, tint = Theme.agentText(h.color, h.customColor), modifier = Modifier.size(28.dp))
                }
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(shown, style = display(26, FontWeight.Black), color = Theme.text, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Text(t("%lld agentes · chefe: %@", members, h.name), style = body(14, FontWeight.SemiBold), color = Theme.text2)
                }
            }

            if (store.isAdmin) {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    SectorLabel(t("Nome do setor"))
                    Box(Modifier.fillMaxWidth().heightIn(min = 46.dp).background(Theme.panel, field).padding(horizontal = 14.dp), contentAlignment = Alignment.CenterStart) {
                        FormField(name, { name = it.take(40) }, placeholder = Org.sectorName(Agent(id = h.id, name = h.name), t("Setor de")), onSubmit = { save(h) })
                    }
                    SectorLabel(t("O que este setor resolve"), Modifier.padding(top = 6.dp))
                    Box(Modifier.fillMaxWidth().background(Theme.panel, field).padding(horizontal = 14.dp)) {
                        FormField(does, { does = it.take(200) }, placeholder = t("Ex.: Bugs, erros no sistema e integrações"), singleLine = false, minLines = 2, maxLines = 5)
                    }
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(t("Os outros chefes leem isto pra saber quando mandar algo pra cá."), style = body(13), color = Theme.text3, modifier = Modifier.weight(1f))
                        if (saved) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                Icon(Icons.Check, null, tint = Theme.good, modifier = Modifier.size(15.dp))
                                Text(t("Salvo"), style = body(13, FontWeight.SemiBold), color = Theme.good, maxLines = 1)
                            }
                        }
                    }
                    if (changed(h)) BigButton(t("Salvar"), Modifier.padding(top = 4.dp)) { save(h) }
                }
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    SectorLabel(t("O que este setor resolve"))
                    Text(
                        h.sectorDoes?.takeIf { it.isNotBlank() } ?: t("Ainda não foi escrito."), style = body(16), color = Theme.text,
                        modifier = Modifier.fillMaxWidth().background(Theme.panel, field).padding(14.dp),
                    )
                }
            }

            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                SectorLabel(t("Quem recebe os pedidos de fora"))
                Row(
                    Modifier.fillMaxWidth().background(Theme.panel, field).padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    AgentFace(h, 34.dp)
                    Column(verticalArrangement = Arrangement.spacedBy(1.dp)) {
                        Text(h.name, style = body(16, FontWeight.Bold), color = Theme.text)
                        if (h.role.isNotEmpty()) Text(h.role, style = body(13), color = Theme.text2, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
                Text(t("É quem fica no topo do time. Ele decide quem do setor faz."), style = body(13), color = Theme.text3)
            }

            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                SectorLabel(t("Pedidos de outros setores"))
                if (asks.isEmpty()) {
                    Text(t("Nenhum agora."), style = body(15), color = Theme.text3)
                } else {
                    for (ask in asks) {
                        key(ask.id) {
                            val shape = RoundedCornerShape(16.dp)
                            Column(
                                Modifier.fillMaxWidth().clip(shape).background(Theme.chip).clickable(role = Role.Button) { onDismiss(); store.open(ask) }
                                    .semantics(mergeDescendants = true) {}.padding(horizontal = 14.dp, vertical = 11.dp),
                                verticalArrangement = Arrangement.spacedBy(3.dp),
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    Box(Modifier.size(6.dp).background(if (ask.asking == null) Theme.good else Theme.warn, CircleShape))
                                    Text(cameFrom(ask, store), style = body(12), color = Theme.text3, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                }
                                Text(snip(ask.text, 110), style = body(15), color = Theme.text)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SectorLabel(text: String, modifier: Modifier = Modifier) {
    Text(text, style = body(13, FontWeight.Bold), color = Theme.text2, modifier = modifier)
}

/** A request from another sector, in a line: which one asked, where, and when. */
private fun cameFrom(ask: Ask, store: Store): String {
    val who = Org.sector(ask.from, store.agents)?.let { Sector.name(it) } ?: store.agent(ask.from)?.name ?: t("um agente")
    val at = if (ask.asking == null) When.ago(ask.createdAt) else t("pergunta esperando")
    return listOfNotNull(t("Pedido de %@", who), store.place(ask.conversationId), at).joinToString(" · ")
}

// MARK: around a conversation

/**
 * Under a reply: what it asked of the agents below (each opens its thread), where a request's answer
 * goes and how it stands, and where an answer that came back was worked on.
 */
@Composable
internal fun AskNotes(message: Message, run: Run) {
    val ref = run.ask
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        for (r in run.asks) key(r.id) {
            AskChip(asked = true, message, r)
            // The approval its work waits on, decided right here (Tucano 0.2.34 keeps it on the request).
            val store = LocalStore.current
            val id = store.asks.firstOrNull { it.id == r.id && it.isOpen }?.approval
            val approval = id?.let { a -> store.approvals.firstOrNull { it.id == a && it.isPending } }
            if (approval != null) ApprovalCard(approval)
        }
        if (ref != null) {
            if (ref.rootId == message.id) AskNote(message, ref) else if (ref.conversationId != message.conversationId) AskChip(asked = false, message, ref)
        }
    }
}

/** What the chip says, by how the request went: to someone below or beside, up to a boss, or to another sector. */
private fun askWords(asked: Boolean, message: Message, ref: AskRef, store: Store): Pair<String, String> {
    val to = store.agent(ref.to)
    val name = to?.name ?: t("um agente")
    val way = message.author.agentId?.let { Org.way(it, ref.to, store.agents) }
    if (way == Org.Way.Up) return (if (asked) t("Passou ao chefe") else t("Do pedido ao chefe")) to name
    if (way == Org.Way.Sector && to != null) return (if (asked) t("Pediu para") else t("Do pedido para")) to Sector.name(to)
    return (if (asked) t("Pediu a") else t("Do pedido a")) to name
}

@Composable
private fun AskChip(asked: Boolean, message: Message, ref: AskRef) {
    val store = LocalStore.current
    val place = store.place(ref.conversationId)
    val (label, name) = askWords(asked, message, ref, store)
    // Under the reply that asked: how it stands now, as on the computer.
    val ask = if (asked) store.asks.firstOrNull { it.id == ref.id } else null
    val waiting = ask?.approval?.let { a -> ask.isOpen && store.approvals.any { it.id == a && it.isPending } } == true
    Row(
        Modifier.heightIn(min = 34.dp).clip(CircleShape).background(Theme.panel).clickable(enabled = place != null, role = Role.Button) { store.open(ref) }
            .semantics(mergeDescendants = true) {}.padding(horizontal = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Icon(Icons.Group, null, tint = Theme.text3, modifier = Modifier.size(14.dp))
        Text(label, style = body(12, FontWeight.SemiBold), color = Theme.text2, maxLines = 1)
        Text(name, style = body(12, FontWeight.Bold), color = Theme.text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
        if (place != null) {
            Text(place, style = body(12), color = Theme.text3, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
        }
        if (ask != null) {
            val (words, tint) = askState(ask, waiting)
            Box(Modifier.size(6.dp).background(tint, CircleShape))
            Text(words, style = body(12, FontWeight.SemiBold), color = Theme.text2, maxLines = 1)
        }
        if (place != null) Icon(MaterialIcons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = Theme.actionText, modifier = Modifier.size(14.dp))
    }
}

/** The request itself, where it was delivered: how it stands, and where its answer goes. */
@Composable
private fun AskNote(message: Message, ref: AskRef) {
    val store = LocalStore.current
    val ask = store.asks.firstOrNull { it.id == ref.id }
    val from = store.agent(message.author.agentId)?.name
    Flow(spacing = 6.dp, modifier = Modifier.padding(start = 4.dp)) {
        Box(Modifier.height(22.dp), contentAlignment = Alignment.Center) { Icon(Icons.Group, null, tint = Theme.text3, modifier = Modifier.size(14.dp)) }
        Box(Modifier.height(22.dp), contentAlignment = Alignment.Center) { Text(t("Pedido"), style = body(12, FontWeight.Bold), color = Theme.text2) }
        if (ask != null) {
            val (words, tint) = askState(ask)
            Row(
                Modifier.height(22.dp).background(Theme.chip, CircleShape).padding(horizontal = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                Box(Modifier.size(6.dp).background(tint, CircleShape))
                Text(words, style = body(12, FontWeight.SemiBold), color = Theme.text2, maxLines = 1)
            }
        }
        Box(Modifier.heightIn(min = 22.dp), contentAlignment = Alignment.Center) {
            Text(from?.let { t("a resposta volta pra %@", it) } ?: t("a resposta volta pra quem pediu"), style = body(12), color = Theme.text3)
        }
    }
}

/** How a request stands, in a word, and its color. */
@Composable
private fun askState(ask: Ask, waiting: Boolean = false): Pair<String, Color> = when (ask.state) {
    "open" -> if (ask.asking != null) t("com uma dúvida") to Theme.warn else if (waiting) t("esperando sua aprovação") to Theme.warn else t("trabalhando") to Theme.action
    "done" -> t("concluído") to Theme.good
    "cancelled" -> t("cancelado") to Theme.text3
    else -> t("não terminou") to Theme.warn
}

/** A request written before what counts as finished left the conversation still carries that line: not shown. */
private val legacyDone = Regex("\\n\\n\\*\\*(Pronto quando|Done when):\\*\\* [^\\n]*")

/** A message's words as a conversation shows them: a request's opening message, without the old "Pronto quando" line. */
internal fun shownText(message: Message, said: String): String =
    if (message.run?.ask?.rootId == message.id) said.replace(legacyDone, "") else said

/**
 * What came back from handed work, where it was asked (an answer, a question): a line, not a voice.
 * Whoever did it speaks in its own channel; here only whoever was asked does.
 */
internal fun cameBack(message: Message): AskRef? {
    val ref = message.run?.ask ?: return null
    val by = (message.author as? Author.Agent)?.id ?: return null
    return if (ref.to == by && ref.conversationId != message.conversationId) ref else null
}

/**
 * The line itself: who answered (or asks), with the whole of it one tap away and a way to its thread.
 * Whoever was asked says what came of it right after.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun ReturnedLine(ref: AskRef, text: String) {
    val store = LocalStore.current
    var open by remember { mutableStateOf(false) }
    // Without the line that says which request it is about ("Sobre o pedido em #canal:").
    val said = remember(text) { text.indexOf(":\n\n").let { if (it < 0) text else text.substring(it + 3) } }
    val agent = store.agent(ref.to)
    val name = agent?.name ?: t("um agente")
    val answer = ref.back == "result"
    Column(Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                AgentFace(agent, 18.dp)
                Text(if (answer) t("%@ respondeu", name) else t("%@ tem uma pergunta", name), style = body(13, FontWeight.SemiBold), color = Theme.text2)
            }
            Text(
                if (open) t("Recolher") else if (answer) t("Ver resposta") else t("Ver pergunta"),
                style = body(13, FontWeight.SemiBold), color = Theme.actionText,
                modifier = Modifier.clickable(role = Role.Button) { open = !open },
            )
            if (store.conversation(ref.conversationId) != null) {
                Text(t("Abrir a thread"), style = body(13, FontWeight.SemiBold), color = Theme.actionText, modifier = Modifier.clickable(role = Role.Button) { store.open(ref) })
            }
        }
        AnimatedVisibility(open) {
            Box(Modifier.fillMaxWidth().background(Theme.panel, RoundedCornerShape(18.dp)).padding(horizontal = 16.dp, vertical = 12.dp)) { TalkText(said, size = 16) }
        }
    }
}
