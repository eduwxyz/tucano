package sh.tucano.android.screens

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.BarChart
import androidx.compose.material.icons.rounded.ChatBubbleOutline
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Psychology
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.SwipeToDismissBoxValue
import androidx.compose.material3.Text
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import sh.tucano.android.app.LocalNav
import sh.tucano.android.app.LocalStore
import sh.tucano.android.app.Refusal
import sh.tucano.android.app.Store
import sh.tucano.android.app.js
import sh.tucano.android.ui.AgentFace
import sh.tucano.android.ui.Confirm
import sh.tucano.android.ui.Empty
import sh.tucano.android.ui.Icons
import sh.tucano.android.ui.Screen
import sh.tucano.android.ui.SoftButton
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.When
import sh.tucano.android.ui.body
import sh.tucano.android.ui.card
import sh.tucano.android.ui.display
import sh.tucano.android.ui.t
import sh.tucano.android.ui.tp
import sh.tucano.core.Memory
import sh.tucano.core.UsageReport
import java.text.NumberFormat

/** What the team remembers: what waits for a yes, what's in use (edit, "still valid", forget), and adding one. (MemoryScreen) */
@Composable
fun MemoryScreen() {
    val store = LocalStore.current
    val nav = LocalNav.current
    val haptics = rememberHaptics()
    var editing by remember { mutableStateOf<Memory?>(null) }
    var adding by remember { mutableStateOf(false) }
    var purging by remember { mutableStateOf<Memory?>(null) } // "Apagar de vez", asked first: it can't be undone

    val pending = store.memories.filter { it.state == "pending" }.sortedByDescending { it.createdAt }
    val active = store.memories.filter { it.state == "active" }.sortedByDescending { it.createdAt }
    val forgotten = store.memories.filter { it.state == "forgotten" }.sortedByDescending { it.createdAt }

    // One's own memories are theirs alone; an agent's notes are the admins' (src/core/policy-people.ts).
    fun mayChange(m: Memory) = m.person != null || m.privateTo != null || store.isAdmin
    fun confirm(m: Memory) = store.launch { store.perform("confirmMemory", mapOf("id" to js(m.id)), failed = t("Não consegui confirmar.")) }

    val add = t("Adicionar")
    Screen(t("Memória"), onBack = { nav.back() }, actions = {
        Box(Modifier.size(44.dp).clip(CircleShape).clickable { adding = true }.semantics { contentDescription = add }, contentAlignment = Alignment.Center) {
            Icon(Icons.Add, null, tint = Theme.actionText, modifier = Modifier.size(24.dp))
        }
    }) {
        FormColumn(Modifier.weight(1f)) {
            if (pending.isNotEmpty()) {
                FormSection(header = t("Querem guardar")) {
                    for (m in pending) {
                        Column(Modifier.padding(vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            MemoryLine(store, m)
                            if (mayChange(m)) Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                SoftButton(t("Não guardar"), Modifier.weight(1f)) {
                                    store.launch { store.perform("decideMemory", mapOf("id" to js(m.id), "accept" to js(false)), failed = t("Não consegui recusar.")) }
                                }
                                SoftButton(t("Guardar"), Modifier.weight(1f), color = Theme.action, text = Color.White) {
                                    haptics.success()
                                    store.launch { store.perform("decideMemory", mapOf("id" to js(m.id), "accept" to js(true)), failed = t("Não consegui guardar.")) }
                                }
                            }
                        }
                    }
                }
            }
            if (active.isNotEmpty()) {
                FormSection(header = t("Em uso")) {
                    for (m in active) {
                        val may = mayChange(m)
                        Swiped(
                            key = m.id,
                            enabled = may,
                            leading = SwipeAction(t("Ainda vale"), Icons.Check, Theme.good) { confirm(m) },
                            trailing = SwipeAction(t("Esquecer"), Icons.Delete, Theme.danger) { store.launch { store.forget(m) } },
                        ) {
                            Box(Modifier.fillMaxWidth().background(Theme.panel).clickable(enabled = may) { editing = m }.padding(vertical = 10.dp)) { MemoryLine(store, m) }
                        }
                    }
                }
            }
            if (active.isEmpty() && pending.isEmpty()) {
                Empty(t("Nada guardado ainda"), Icons.Psychology, t("O que o time aprende sobre você e o trabalho aparece aqui."), Modifier.padding(top = 40.dp))
            }
            if (forgotten.isNotEmpty()) {
                FormSection(header = t("Esquecidas"), footer = t("Arraste pra apagar até o registro de que existiu.")) {
                    for (m in forgotten) {
                        Swiped(key = m.id, trailing = SwipeAction(t("Apagar de vez"), Icons.Delete, Theme.danger) { purging = m }) {
                            Text(
                                m.text, style = body(15).copy(textDecoration = TextDecoration.LineThrough), color = Theme.text3,
                                modifier = Modifier.fillMaxWidth().background(Theme.panel).padding(vertical = 12.dp),
                            )
                        }
                    }
                }
            }
        }
    }
    editing?.let { m -> MemoryEditor(m, onDismiss = { editing = null }) }
    if (adding) MemoryEditor(null, onDismiss = { adding = false })
    purging?.let { m ->
        Confirm(
            title = t("Apagar de vez?"),
            message = t("Some até o registro de que existiu. Não dá pra desfazer."),
            action = t("Apagar de vez"), destructive = true,
            onDismiss = { purging = null },
            onConfirm = { store.launch { store.perform("purgeMemory", mapOf("id" to js(m.id)), failed = t("Não consegui apagar.")) } },
        )
    }
}

private class SwipeAction(val title: String, val icon: ImageVector, val color: Color, val run: () -> Unit)

/**
 * A row with the iPhone's swipe actions: dragged far enough, it does the action and comes back.
 * The same actions are offered to TalkBack.
 */
@Composable
private fun Swiped(key: String, enabled: Boolean = true, leading: SwipeAction? = null, trailing: SwipeAction? = null, content: @Composable () -> Unit) {
    androidx.compose.runtime.key(key) {
        val state = rememberSwipeToDismissBoxState()
        val scope = rememberCoroutineScope()
        val actions = listOfNotNull(leading, trailing).map { a -> CustomAccessibilityAction(a.title) { a.run(); true } }
        SwipeToDismissBox(
            state = state,
            enableDismissFromStartToEnd = enabled && leading != null,
            enableDismissFromEndToStart = enabled && trailing != null,
            modifier = Modifier.semantics { if (enabled) customActions = actions },
            onDismiss = { value ->
                when (value) {
                    SwipeToDismissBoxValue.StartToEnd -> leading?.run?.invoke()
                    SwipeToDismissBoxValue.EndToStart -> trailing?.run?.invoke()
                    else -> {}
                }
                scope.launch { state.reset() }
            },
            backgroundContent = {
                val a = when (state.dismissDirection) {
                    SwipeToDismissBoxValue.StartToEnd -> leading
                    SwipeToDismissBoxValue.EndToStart -> trailing
                    else -> null
                }
                if (a != null) {
                    Row(
                        Modifier.fillMaxSize().background(a.color).padding(horizontal = 16.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = if (a === leading) Arrangement.Start else Arrangement.End,
                    ) {
                        Icon(a.icon, null, tint = Color.White, modifier = Modifier.size(18.dp))
                        Text(a.title, style = body(14, FontWeight.SemiBold), color = Color.White, modifier = Modifier.padding(start = 6.dp))
                    }
                }
            },
        ) { content() }
    }
}

@Composable
private fun MemoryLine(store: Store, m: Memory) {
    val whose = when {
        m.person != null -> t("Sobre você")
        store.agent(m.scope) != null -> t("De %@", store.agent(m.scope)!!.name)
        m.privateTo != null -> t("Só sua")
        else -> null
    }
    val by = m.agentId?.let { store.agent(it)?.name }?.let { t("guardado por %@", it) } ?: if (m.origin == "me") t("você guardou") else t("aprendido nas conversas")
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(m.text, style = body(15), color = Theme.text)
        Text(listOfNotNull(whose, by).joinToString(" · "), style = body(12), color = Theme.text3)
    }
}

/** A memory, written by hand: about you (the whole team knows) or for one agent only. (MemoryEditor) */
@Composable
fun MemoryEditor(memory: Memory?, onDismiss: () -> Unit) {
    val store = LocalStore.current
    val haptics = rememberHaptics()
    var text by remember { mutableStateOf(memory?.text ?: "") }
    var scope by remember { mutableStateOf("me") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    // Closes once the server kept it; a refusal or no connection shows here, with the text still typed.
    fun save() {
        busy = true
        error = null
        store.launch {
            try {
                if (memory != null) store.request("editMemory", mapOf("id" to js(memory.id), "text" to js(text)))
                else store.request("addMemory", mapOf("scope" to js(scope), "text" to js(text)))
                haptics.success()
                busy = false
                onDismiss()
            } catch (e: Refusal) {
                busy = false
                error = e.why
            }
        }
    }

    FormSheet(
        onDismiss = onDismiss,
        title = if (memory == null) t("Nova memória") else t("Editar memória"),
        dirty = text != (memory?.text ?: ""),
        busy = busy,
        confirm = t("Salvar"),
        confirmEnabled = text.isNotBlank(),
        onConfirm = { save() },
    ) {
        FormColumn {
            FormSection {
                FormField(text, { text = it }, t("Ex.: Prefiro respostas curtas, em português."), singleLine = false, minLines = 3, maxLines = 8)
            }
            if (memory == null) {
                FormSection {
                    val options = listOf("me" to (if (store.isShared) t("Sobre você") else t("O time todo (sobre você)"))) +
                        (if (store.isAdmin) store.team.map { it.id to it.name } else emptyList())
                    FormPicker(t("Pra quem"), scope, options, { scope = it })
                }
            }
            error?.let { FormError(it) }
        }
    }
}

/** How much the team spent this month: in all, by day, by agent, by model. (UsageScreen) */
@Composable
fun UsageScreen() {
    val store = LocalStore.current
    val nav = LocalNav.current
    var report by remember { mutableStateOf<UsageReport?>(null) }
    var failed by remember { mutableStateOf<String?>(null) }

    suspend fun load() {
        try { report = store.request("usage", emptyMap(), UsageReport) } catch (e: Refusal) { failed = e.why }
    }
    val live = store.phase == Store.Phase.Live
    LaunchedEffect(live) { if (live) load() }

    fun color(who: String): Color? = store.agent(who)?.let { Theme.agent(it.color, it.customColor) }

    Screen(t("Uso"), onBack = { nav.back() }) {
        Refreshable(onRefresh = { load() }, modifier = Modifier.weight(1f)) {
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
                val r = report
                when {
                    r != null -> Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(18.dp)) {
                        Column(Modifier.fillMaxWidth().card(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(t("Este mês"), style = body(15, FontWeight.SemiBold), color = Theme.text3)
                            Text(t("%@ tokens", usageTokens(r.total ?: 0.0)), style = display(34, FontWeight.ExtraBold), color = Theme.text)
                            Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                                UsageLabel(Icons.ChatBubbleOutline, tp("%lld respostas", (r.replies ?: 0.0).toLong()))
                                r.avgMs?.takeIf { it > 0 }?.let { UsageLabel(Icons.Schedule, t("%@ em média", When.duration(it))) }
                            }
                            r.apiUsd?.takeIf { it > 0 }?.let { usd ->
                                val money = NumberFormat.getNumberInstance(LocalConfiguration.current.locales[0]).apply { minimumFractionDigits = 2; maximumFractionDigits = 2 }.format(usd)
                                Text(t(API_COST, money), style = body(12), color = Theme.text3)
                            }
                            val last = r.lastMonth
                            val total = r.total
                            if (last != null && last > 0 && total != null) {
                                val change = (total - last) / last * 100
                                Text(
                                    t("%@%lld%% em relação ao mesmo período do mês passado", if (change >= 0) "+" else "", change.toInt()),
                                    style = body(12), color = if (change > 0) Theme.warn else Theme.good,
                                )
                            }
                        }
                        r.days?.takeIf { it.isNotEmpty() }?.let { days ->
                            Column(Modifier.fillMaxWidth().card(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                Text(t("Por dia"), style = body(17, FontWeight.SemiBold), color = Theme.text)
                                DayChart(days, { color(it) ?: Theme.text3 })
                            }
                        }
                        r.who?.takeIf { it.isNotEmpty() }?.let { who ->
                            Column(Modifier.fillMaxWidth().card(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                                Text(t("Por agente"), style = body(17, FontWeight.SemiBold), color = Theme.text)
                                val top = who.maxOf { it.tokens }
                                for (w in who) {
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                        AgentFace(store.agent(w.id), size = 28.dp)
                                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                            Row(verticalAlignment = Alignment.CenterVertically) {
                                                Text(store.agent(w.id)?.name ?: t("Outro"), style = body(15, FontWeight.Medium), color = Theme.text, modifier = Modifier.weight(1f))
                                                Text(usageTokens(w.tokens), style = body(12), color = Theme.text2)
                                            }
                                            Box(Modifier.fillMaxWidth().height(6.dp)) {
                                                Box(
                                                    Modifier.fillMaxHeight().fillMaxWidth((w.tokens / maxOf(top, 1.0)).toFloat().coerceIn(0f, 1f)).heightIn(min = 6.dp)
                                                        .background(color(w.id) ?: Theme.text3, CircleShape),
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        r.models?.takeIf { it.isNotEmpty() }?.let { models ->
                            Column(Modifier.fillMaxWidth().card(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text(t("Por modelo"), style = body(17, FontWeight.SemiBold), color = Theme.text)
                                for (m in models) {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Text(Models.label(m.model), style = body(15), color = Theme.text, modifier = Modifier.weight(1f))
                                        Text(usageTokens(m.tokens), style = body(12), color = Theme.text2)
                                    }
                                }
                            }
                        }
                    }
                    failed != null -> Empty(t("Não consegui abrir"), Icons.BarChart, failed, Modifier.padding(top = 60.dp))
                    else -> Column(Modifier.fillMaxWidth().padding(top = 80.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        CircularProgressIndicator(color = Theme.text3, strokeWidth = 2.dp, modifier = Modifier.size(24.dp))
                        Text(t("Calculando o uso do mês…"), style = body(15), color = Theme.text3)
                        Text(t("Pode levar meio minuto."), style = body(12), color = Theme.text3)
                    }
                }
            }
        }
    }
}

@Composable
private fun UsageLabel(icon: ImageVector, text: String) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        Icon(icon, null, tint = Theme.text2, modifier = Modifier.size(13.dp))
        Text(text, style = body(12), color = Theme.text2)
    }
}

/** The month by day: a bar per day, stacked by who spent it, with the tokens on the side. (The iPhone's Chart.) */
@Composable
private fun DayChart(days: List<Map<String, Double>>, color: @Composable (String) -> Color) {
    val totals = days.map { it.values.sum() }
    val top = maxOf(totals.maxOrNull() ?: 0.0, 1.0)
    val stacks = days.map { day -> day.entries.sortedBy { it.key }.map { it.value to color(it.key) } }
    val grid = Theme.border
    Row(Modifier.fillMaxWidth().height(170.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Canvas(Modifier.weight(1f).fillMaxHeight()) {
            val slot = size.width / days.size
            val bar = (slot * 0.7f).coerceAtLeast(1f)
            for (k in 0..2) {
                val y = size.height * k / 2f
                drawLine(grid, Offset(0f, y), Offset(size.width, y), strokeWidth = 1f)
            }
            stacks.forEachIndexed { i, stack ->
                var y = size.height
                val x = i * slot + (slot - bar) / 2
                for ((tokens, c) in stack) {
                    val h = (tokens / top * size.height).toFloat()
                    if (h <= 0f) continue
                    drawRoundRect(c, Offset(x, y - h), Size(bar, h), CornerRadius(minOf(bar / 4, 3f)))
                    y -= h
                }
            }
        }
        Column(Modifier.fillMaxHeight(), verticalArrangement = Arrangement.SpaceBetween) {
            Text(usageTokens(top), style = body(10), color = Theme.text3)
            Text(usageTokens(top / 2), style = body(10), color = Theme.text3)
            Text("0", style = body(10), color = Theme.text3)
        }
    }
}

// The iPhone's key, with English in its catalog; kept out of a t("…") literal because
// scripts/strings.py reads the "$" of "US$" as a Kotlin template.
private const val API_COST = "Pela API custaria uns US" + "$ %@"
