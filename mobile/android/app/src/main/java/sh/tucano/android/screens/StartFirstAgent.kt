package sh.tucano.android.screens

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material.icons.rounded.ChatBubbleOutline
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.MonitorHeart
import androidx.compose.material.icons.rounded.MoreHoriz
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material.icons.rounded.TableChart
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import sh.tucano.android.app.LocalStore
import sh.tucano.android.app.Refusal
import sh.tucano.android.app.Route
import sh.tucano.android.app.js
import sh.tucano.android.app.jsObj
import sh.tucano.android.ui.BigButton
import sh.tucano.android.ui.Icons
import sh.tucano.android.ui.L10n
import sh.tucano.android.ui.QuietButton
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.body
import sh.tucano.android.ui.display
import sh.tucano.android.ui.t
import sh.tucano.core.Agent
import sh.tucano.core.JSON
import java.text.Normalizer
import java.text.NumberFormat
import java.util.Locale
import java.util.UUID
import kotlin.math.roundToLong

/**
 * An owner with an empty team (or anyone making one more agent): the first agent, chosen with the
 * Tuca by picking what it should take off their hands, not by filling a form. Calls `done` once the
 * agent exists (or the owner chose to do it later). (FirstAgent.swift)
 */
@Composable
fun FirstAgentFlow(done: () -> Unit) {
    val store = LocalStore.current
    var born by remember { mutableStateOf<AgentPlan?>(null) } // a template, ready: the agent being born
    var picked by remember { mutableStateOf<AgentTemplate.Kind?>(null) }
    var text by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }
    var fromScratch by remember { mutableStateOf(false) }
    var scratchFrom by remember { mutableStateOf<Set<String>?>(null) } // the agents before the editor, while it may still have made one
    val dictation = rememberDictation()

    LaunchedEffect(dictation.problem) { dictation.problem?.let { problem = it; dictation.problem = null } }
    // The editor closed: an agent it made counts as done (it may reach here a moment after).
    LaunchedEffect(scratchFrom, store.agents) {
        val before = scratchFrom ?: return@LaunchedEffect
        if (store.agents.any { it.isTeam && it.id !in before }) { scratchFrom = null; done(); return@LaunchedEffect }
        delay(3000)
        scratchFrom = null
    }

    /** What doesn't fit a template goes to the Tuca: it asks what it needs and proposes the agent there. */
    fun tellTuca(said: String) {
        if (busy) return
        busy = true
        dictation.stop()
        // On the store's scope: the rest runs after this flow is gone (a sheet closing, or the tabs taking its place).
        store.launch {
            try {
                val c = store.tuca() ?: throw Refusal(t("Não consegui falar com a Tuca."))
                store.send(said, c)
                text = ""
                busy = false
                done()
                delay(450)
                store.go(Route.Chat(c))
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                problem = e.message
                busy = false
            }
        }
    }

    // Android's back on the agent being born: back to the choices ("Ajustar com a Tuca").
    BackHandler(enabled = born != null) { born = null }

    AnimatedContent(
        targetState = born != null,
        transitionSpec = {
            if (targetState) (slideInHorizontally(spring(dampingRatio = 0.85f, stiffness = 300f)) { it } + fadeIn()) togetherWith fadeOut()
            else fadeIn() togetherWith fadeOut()
        },
        modifier = Modifier.fillMaxSize().background(Theme.bg),
        label = "first-agent",
    ) { birth ->
        val plan = born
        if (birth && plan != null) {
            AgentBirth(plan, change = { born = it }, back = { born = null }, done = done)
        } else {
            Choosing(
                picked = picked,
                text = text,
                onText = { text = it },
                busy = busy,
                problem = problem,
                dictation = dictation,
                pick = { tpl -> picked = tpl.kind; born = AgentPlan.make(tpl, store.agents) },
                tell = ::tellTuca,
                later = { dictation.stop(); done() },
                scratch = { dictation.stop(); fromScratch = true },
            )
        }
    }

    if (fromScratch) {
        val before = remember { store.agents.map { it.id }.toSet() }
        AgentEditor(existing = null, onDismiss = { fromScratch = false; scratchFrom = before })
    }
}

// MARK: what should it do

@Composable
private fun Choosing(
    picked: AgentTemplate.Kind?,
    text: String,
    onText: (String) -> Unit,
    busy: Boolean,
    problem: String?,
    dictation: Dictation,
    pick: (AgentTemplate) -> Unit,
    tell: (String) -> Unit,
    later: () -> Unit,
    scratch: () -> Unit,
) {
    val store = LocalStore.current
    val haptic = LocalHapticFeedback.current
    val focus = LocalFocusManager.current
    val first = store.me?.firstName ?: ""
    val greeting = if (store.team.isEmpty()) {
        if (first.isEmpty()) t("Oi! Seu Tucano está no ar, mas o time ainda está vazio.") else t("Oi, %@! Seu Tucano está no ar, mas o time ainda está vazio.", first)
    } else {
        if (first.isEmpty()) t("Quem mais entra no time?") else t("Oi, %@! Quem mais entra no time?", first)
    }
    val question = if (store.team.isEmpty()) t("Qual é a primeira coisa que você queria tirar das suas costas?") else t("O que mais você queria tirar das suas costas?")
    val templates = AgentTemplate.all

    Column(Modifier.fillMaxSize()) {
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).padding(top = 14.dp, bottom = 16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                ToucanTile(40.dp, 13.dp)
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                    Text(t("Tuca"), style = body(16, FontWeight.Bold), color = Theme.text)
                    Text(t("monta agentes pra você"), style = body(13), color = Theme.text2)
                }
                Box(Modifier.heightIn(min = 44.dp).widthIn(min = 44.dp).clip(RoundedCornerShape(12.dp)).clickable(role = Role.Button, onClick = later).padding(horizontal = 4.dp), contentAlignment = Alignment.Center) {
                    Text(t("Depois"), style = body(15, FontWeight.SemiBold), color = Theme.text2)
                }
            }
            Column(Modifier.padding(top = 22.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                TucaBubble(greeting)
                TucaBubble(question)
            }
            // Two by two: the templates, then "Outra coisa".
            Column(Modifier.padding(top = 20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                val tiles: List<AgentTemplate?> = templates + null
                tiles.chunked(2).forEach { row ->
                    Row(Modifier.fillMaxWidth().height(IntrinsicSize.Max), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        row.forEach { tpl ->
                            if (tpl != null) {
                                val on = picked == tpl.kind
                                Tile(
                                    tpl.icon, tpl.iconTint(), tpl.choice,
                                    fill = if (on) Theme.agentSoft(tpl.color) else Theme.panel,
                                    ring = if (on) Theme.agent(tpl.color) else null,
                                    selected = on,
                                    modifier = Modifier.weight(1f).fillMaxHeight(),
                                ) {
                                    haptic.performHapticFeedback(HapticFeedbackType.SegmentTick)
                                    focus.clearFocus()
                                    pick(tpl)
                                }
                            } else {
                                Tile(Icons.MoreHoriz, Theme.text2, t("Outra coisa"), Theme.panel, null, false, Modifier.weight(1f).fillMaxHeight(), enabled = !busy) {
                                    tell(t("Quero montar um agente pra outra coisa."))
                                }
                            }
                        }
                        if (row.size == 1) Spacer(Modifier.weight(1f))
                    }
                }
            }
            problem?.let { Text(it, style = body(13), color = Theme.danger, modifier = Modifier.padding(top = 12.dp)) }
        }
        Composer(text, onText, busy, dictation, tell, scratch)
    }
}

/** A choice: an icon, what it takes off the owner's hands. It gives a little when pressed. */
@Composable
private fun Tile(
    icon: ImageVector,
    tint: Color,
    title: String,
    fill: Color,
    ring: Color?,
    selected: Boolean,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    onClick: () -> Unit,
) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed) 0.97f else 1f, spring(), label = "press")
    val shape = RoundedCornerShape(24.dp)
    Column(
        modifier
            .scale(scale)
            .alpha(if (pressed) 0.85f else 1f)
            .heightIn(min = 96.dp)
            .clip(shape)
            .background(fill)
            .then(if (ring != null) Modifier.border(2.dp, ring, shape) else Modifier)
            .clickable(interactionSource = source, indication = null, enabled = enabled, role = Role.Button, onClick = onClick)
            .semantics { this.selected = selected }
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Icon(icon, null, tint = tint, modifier = Modifier.size(24.dp))
        Text(title, style = body(15, FontWeight.Bold, lineHeight = 19.sp), color = Theme.text)
    }
}

/** Or say it: a field (typed or dictated) that goes to the Tuca, and the form for who'd rather. */
@Composable
private fun Composer(text: String, onText: (String) -> Unit, busy: Boolean, dictation: Dictation, tell: (String) -> Unit, scratch: () -> Unit) {
    val said = text.trim()
    val send = { if (said.isNotEmpty()) tell(said) }
    val label = t("Conte pra Tuca")
    Column(Modifier.fillMaxWidth().background(Theme.bg).padding(horizontal = 20.dp).padding(top = 8.dp, bottom = 6.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 56.dp).shadow(8.dp, RoundedCornerShape(28.dp)).background(Theme.panel, RoundedCornerShape(28.dp))
                .padding(start = 18.dp, end = 6.dp, top = 6.dp, bottom = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            BasicTextField(
                value = text,
                onValueChange = onText,
                maxLines = 4,
                textStyle = body(16).copy(color = Theme.text),
                cursorBrush = SolidColor(Theme.action),
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Send),
                keyboardActions = KeyboardActions(onSend = { send() }),
                modifier = Modifier.weight(1f).semantics { contentDescription = label },
                decorationBox = { inner ->
                    Box(contentAlignment = Alignment.CenterStart) {
                        if (text.isEmpty()) Text(t("Ou conte do seu jeito…"), style = body(16), color = Theme.text3)
                        inner()
                    }
                },
            )
            if (said.isEmpty() || dictation.listening) {
                val listening = dictation.listening
                val mic = if (listening) t("Parar de ditar") else t("Ditar")
                Box(
                    Modifier.size(44.dp).clip(CircleShape).background(if (listening) Theme.action else Theme.bg)
                        .clickable(role = Role.Button) { dictation.toggle(onText) }.semantics { contentDescription = mic },
                    contentAlignment = Alignment.Center,
                ) { Icon(if (listening) Icons.Stop else Icons.Mic, null, tint = if (listening) Color.White else Theme.text, modifier = Modifier.size(22.dp)) }
            } else {
                val go = t("Mandar pra Tuca")
                Box(
                    Modifier.size(44.dp).clip(CircleShape).background(Theme.action).clickable(enabled = !busy, role = Role.Button) { send() }.semantics { contentDescription = go },
                    contentAlignment = Alignment.Center,
                ) { Icon(Icons.ArrowUpward, null, tint = Color.White, modifier = Modifier.size(22.dp)) }
            }
        }
        Box(Modifier.heightIn(min = 44.dp).padding(top = 4.dp).clip(RoundedCornerShape(12.dp)).clickable(role = Role.Button, onClick = scratch).padding(horizontal = 8.dp), contentAlignment = Alignment.Center) {
            Text(t("Prefiro configurar do zero"), style = body(14, FontWeight.SemiBold), color = Theme.actionText)
        }
    }
}

/** One of the Tuca's lines: a bubble on the paper, its tail at the bottom left. */
@Composable
private fun TucaBubble(text: String, size: Int = 16, modifier: Modifier = Modifier) {
    Text(
        text, style = body(size, lineHeight = (size + 6).sp), color = Theme.text,
        modifier = modifier.widthIn(max = 300.dp)
            .background(Theme.panel, RoundedCornerShape(topStart = 22.dp, topEnd = 22.dp, bottomEnd = 22.dp, bottomStart = 6.dp))
            .padding(horizontal = 16.dp, vertical = 13.dp),
    )
}

// MARK: the agent is born

/** The agent the owner is about to call into the team: a template, with the changes made here. */
internal data class AgentPlan(val template: AgentTemplate, val name: String, val color: String) {
    companion object {
        fun make(t: AgentTemplate, taken: List<Agent>): AgentPlan {
            val used = taken.flatMap { listOf(it.name.lowercase(), it.handle.lowercase()) }.toSet()
            val name = t.names.firstOrNull { it.lowercase() !in used && slug(it) !in used }
                ?: (2..99).asSequence().map { "${t.names[0]} $it" }.firstOrNull { it.lowercase() !in used }
                ?: t.names[0]
            return AgentPlan(t, name, t.color)
        }
    }
}

/** A handle from a name: plain letters and numbers, dashes between (AgentEditor.slug). */
internal fun slug(s: String): String {
    val plain = Normalizer.normalize(s, Normalizer.Form.NFD).replace(Regex("\\p{M}"), "").lowercase()
    val kept = plain.map { if (it.isLetterOrDigit()) it else '-' }.joinToString("")
    return kept.replace(Regex("-+"), "-").trim('-').take(32)
}

@Composable
private fun AgentBirth(plan: AgentPlan, change: (AgentPlan) -> Unit, back: () -> Unit, done: () -> Unit) {
    val store = LocalStore.current
    val haptic = LocalHapticFeedback.current
    val scope = rememberCoroutineScope()
    var naming by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }
    val nameFocus = remember { FocusRequester() }
    val tpl = plan.template
    val name = plan.name.trim()

    // The handle from the name, free among the agents (lia, lia-2…).
    val handle = run {
        val base = slug(name)
        if (base.length < 2) return@run if (base.isEmpty()) "" else "$base-1"
        val used = store.agents.map { it.handle }.toSet()
        if (base !in used) base else (2..99).asSequence().map { "${base.take(29)}-$it" }.firstOrNull { it !in used } ?: base
    }

    /** The agent, as AgentEditor makes a new one, with the template's job and the server's monthly limit. */
    fun call() {
        busy = true
        scope.launch {
            try {
                val model = store.everydayModel()
                val r: Map<String, JSON> = mapOf(
                    "id" to js(UUID.randomUUID().toString().lowercase()), "used" to js(0), "grants" to jsObj(emptyMap()), "memory" to js("auto"),
                    "maxRoutines" to js(10), "archived" to js(false),
                    "name" to js(name), "handle" to js(handle), "role" to js(tpl.role), "color" to js(plan.color),
                    "instructions" to js(tpl.instructions), "modelId" to js(model), "effort" to js("medium"),
                    "limit" to js(store.settings.defaultLimit.roundToLong()),
                    "computer" to js(false), "web" to js(true), "browser" to js(false),
                )
                store.saveAgent(r, emptyList())
                haptic.performHapticFeedback(HapticFeedbackType.Confirm)
                done()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                problem = e.message
                haptic.performHapticFeedback(HapticFeedbackType.Reject)
            }
            busy = false
        }
    }

    LaunchedEffect(naming) { if (naming) runCatching { nameFocus.requestFocus() } }

    Column(Modifier.fillMaxSize()) {
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).padding(top = 14.dp, bottom = 16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                ToucanTile(40.dp, 13.dp)
                val shown = name.ifEmpty { "…" }
                TucaBubble(if (tpl.feminine) t("Pronto! Essa é a %@. Quer mudar alguma coisa antes?", shown) else t("Pronto! Esse é o %@. Quer mudar alguma coisa antes?", shown), size = 15)
            }
            BirthCard(plan, change, naming, { naming = it }, nameFocus, Modifier.padding(top = 20.dp))
            Limit(tpl.feminine, Modifier.padding(top = 14.dp))
            problem?.let { Text(it, style = body(13), color = Theme.danger, modifier = Modifier.padding(top = 12.dp).fillMaxWidth()) }
        }
        Column(Modifier.fillMaxWidth().background(Theme.bg).padding(horizontal = 20.dp).padding(top = 8.dp, bottom = 6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            BigButton(
                if (tpl.feminine) t("Chamar a %@ pro time", name) else t("Chamar o %@ pro time", name),
                enabled = !busy && name.isNotEmpty() && handle.isNotEmpty(), busy = busy, onClick = ::call,
            )
            QuietButton(t("Ajustar com a Tuca"), enabled = !busy, onClick = back)
        }
    }
}

@Composable
private fun BirthCard(plan: AgentPlan, change: (AgentPlan) -> Unit, naming: Boolean, setNaming: (Boolean) -> Unit, nameFocus: FocusRequester, modifier: Modifier) {
    val haptic = LocalHapticFeedback.current
    val tpl = plan.template
    val swatches = listOf("violet" to t("Violeta"), "sky" to t("Azul"), "teal" to t("Verde-água"), "amber" to t("Âmbar"), "rose" to t("Rosa"))
    val soft by animateColorAsState(Theme.agentSoft(plan.color), spring(), label = "soft")
    val agentText = Theme.agentText(plan.color)
    Column(
        modifier.fillMaxWidth().background(soft, RoundedCornerShape(34.dp)).padding(horizontal = 22.dp).padding(top = 26.dp, bottom = 22.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        BigFace(plan.color)
        Row(Modifier.padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (naming) {
                BasicTextField(
                    value = plan.name,
                    onValueChange = { change(plan.copy(name = it)) },
                    singleLine = true,
                    textStyle = display(32, FontWeight.Black).copy(color = Theme.text, textAlign = TextAlign.Center),
                    cursorBrush = SolidColor(Theme.action),
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words, autoCorrectEnabled = false, imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(onDone = { setNaming(false) }),
                    modifier = Modifier.width(IntrinsicSize.Min).widthIn(min = 80.dp, max = 220.dp).focusRequester(nameFocus),
                )
            } else {
                Text(plan.name, style = display(32, FontWeight.Black), color = Theme.text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = 220.dp))
            }
            val label = if (naming) t("Pronto") else t("Mudar o nome")
            Box(
                Modifier.size(44.dp).clip(CircleShape).clickable(role = Role.Button) { setNaming(!naming) }.semantics { contentDescription = label },
                contentAlignment = Alignment.Center,
            ) {
                Box(Modifier.size(32.dp).background(Theme.panel.copy(alpha = 0.7f), CircleShape), contentAlignment = Alignment.Center) {
                    Icon(if (naming) Icons.Check else Icons.Edit, null, tint = agentText, modifier = Modifier.size(16.dp))
                }
            }
        }
        Text(tpl.role, style = body(15, FontWeight.SemiBold), color = agentText)

        val colorLabel = t("Cor")
        Row(Modifier.padding(top = 10.dp).semantics { contentDescription = colorLabel }) {
            swatches.forEach { (id, label) ->
                val on = id == plan.color
                Box(
                    Modifier.width(40.dp).height(44.dp).clickable(interactionSource = null, indication = null, role = Role.RadioButton) {
                        haptic.performHapticFeedback(HapticFeedbackType.SegmentTick)
                        change(plan.copy(color = id))
                    }.semantics { contentDescription = label; this.selected = on; role = Role.RadioButton },
                    contentAlignment = Alignment.Center,
                ) {
                    if (on) Box(Modifier.size(40.dp).border(2.dp, Theme.text, CircleShape))
                    Box(Modifier.size(30.dp).background(Theme.agent(id), CircleShape))
                }
            }
        }

        Column(Modifier.fillMaxWidth().padding(top = 18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            tpl.does.forEach { line ->
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Box(Modifier.size(24.dp).background(Theme.agent(plan.color), CircleShape).clearAndSetSemantics {}, contentAlignment = Alignment.Center) {
                        Icon(Icons.Check, null, tint = Color.White, modifier = Modifier.size(14.dp))
                    }
                    Text(line, style = body(15), color = Theme.text)
                }
            }
        }
    }
}

/** The monthly limit the agent gets, the server's default. */
@Composable
private fun Limit(feminine: Boolean, modifier: Modifier) {
    val store = LocalStore.current
    val mi = NumberFormat.getNumberInstance(if (L10n.isEnglish) Locale.ENGLISH else Locale.forLanguageTag("pt-BR"))
        .apply { maximumFractionDigits = 1; minimumFractionDigits = 0 }
        .format(store.settings.defaultLimit / 1_000_000)
    Row(
        modifier.fillMaxWidth().background(Theme.panel, RoundedCornerShape(22.dp)).padding(horizontal = 16.dp, vertical = 14.dp).semantics(mergeDescendants = true) {},
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Icon(Icons.MonitorHeart, null, tint = Theme.text2, modifier = Modifier.size(22.dp))
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(t("Até %@ mi de tokens por mês", mi), style = body(15, FontWeight.SemiBold), color = Theme.text)
            Text(if (feminine) t("Dá pra mudar depois, no perfil dela") else t("Dá pra mudar depois, no perfil dele"), style = body(13), color = Theme.text2)
        }
    }
}

/** The agent's face, big, before the agent exists: Tucano's two eyes on its color, in a dashed ring. */
@Composable
private fun BigFace(color: String) {
    val tint by animateColorAsState(Theme.agent(color), spring(), label = "face")
    Box(Modifier.size(132.dp).clearAndSetSemantics {}, contentAlignment = Alignment.Center) {
        Canvas(Modifier.size(132.dp)) {
            val w = 3.dp.toPx()
            drawRoundRect(
                tint.copy(alpha = 0.5f), topLeft = androidx.compose.ui.geometry.Offset(w / 2, w / 2),
                size = androidx.compose.ui.geometry.Size(size.width - w, size.height - w), cornerRadius = CornerRadius(46.dp.toPx() - w / 2),
                style = Stroke(w, pathEffect = PathEffect.dashPathEffect(floatArrayOf(7.dp.toPx(), 6.dp.toPx()))),
            )
        }
        Box(
            Modifier.size(108.dp).shadow(14.dp, RoundedCornerShape(36.dp), spotColor = tint).background(Brush.linearGradient(listOf(tint, tint.copy(alpha = 0.85f))), RoundedCornerShape(36.dp)),
            contentAlignment = Alignment.Center,
        ) {
            Row(Modifier.offset(y = (-3).dp), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                repeat(2) { Box(Modifier.width(15.dp).height(28.dp).background(Color.White, RoundedCornerShape(8.dp))) }
            }
        }
    }
}

// MARK: the templates

/** A ready agent for one of the jobs on the first screen: who it is, what it does, how it works. */
internal class AgentTemplate(
    val kind: Kind,
    val choice: String, // the tile: what the owner wants off their hands
    val icon: ImageVector,
    private val tint: String?, // an agent color for the icon, or null for the toucan's orange
    val names: List<String>, // the first one free is taken
    val feminine: Boolean, // "a Lia", "o Theo"
    val role: String,
    val color: String,
    val does: List<String>,
    val instructions: String,
) {
    enum class Kind { Research, Writing, Planning, Customers, Sheets }

    @Composable
    fun iconTint(): Color = if (tint == null) Theme.actionText else Theme.agentText(tint)

    override fun equals(other: Any?) = other is AgentTemplate && other.kind == kind
    override fun hashCode() = kind.hashCode()

    companion object {
        val all: List<AgentTemplate>
            get() = listOf(
                AgentTemplate(
                    Kind.Research, t("Pesquisar e resumir"), Icons.Search, "violet",
                    listOf("Lia", "Ana", "Clara", "Iris"), true, t("Pesquisadora"), "violet",
                    listOf(t("Pesquisa na web, em sites confiáveis"), t("Responde em tópicos, com as fontes"), t("Te pergunta quando tiver dúvida")),
                    t("Você pesquisa na web, em sites confiáveis, e responde com um resumo curto, em tópicos, sempre com as fontes. Quando o pedido não estiver claro, pergunte antes de começar. Diga quando não encontrar algo, em vez de inventar. Em português."),
                ),
                AgentTemplate(
                    Kind.Writing, t("Escrever e-mails e posts"), Icons.Edit, "amber",
                    listOf("Theo", "Davi", "Leo", "Gael"), false, t("Redator"), "amber",
                    listOf(t("Escreve e-mails, posts e anúncios"), t("Pergunta o tom quando não estiver claro"), t("Te mostra o texto antes de mandar")),
                    t("Você escreve textos claros e curtos: e-mails, posts, anúncios e respostas a clientes. Pergunte o tom e o público quando não estiverem claros. Mostre o texto antes; nunca envie nem publique nada sem a pessoa aprovar. Em português."),
                ),
                AgentTemplate(
                    Kind.Planning, t("Organizar minha semana"), Icons.CalendarMonth, "teal",
                    listOf("Nina", "Malu", "Lara", "Bela"), true, t("Organização e planejamento"), "teal",
                    listOf(t("Monta planos e checklists práticos"), t("Põe prazos e responsáveis em tudo"), t("Quebra o que é grande em passos pequenos")),
                    t("Você organiza tarefas, monta planos e checklists práticos, com prazos e responsáveis. Quebre o que é grande em passos pequenos e diga o que vem primeiro. Pergunte as datas e as prioridades quando faltarem. Em português."),
                ),
                AgentTemplate(
                    Kind.Customers, t("Responder clientes"), Icons.ChatBubbleOutline, null,
                    listOf("Bia", "Duda", "Sofia", "Lua"), true, t("Atendimento"), "rose",
                    listOf(t("Escreve respostas gentis e diretas"), t("Segue o jeito de falar da sua empresa"), t("Te pergunta antes de prometer algo")),
                    t("Você ajuda a responder clientes: mensagens gentis, diretas e que resolvem, no tom da empresa. Quando faltar uma informação (prazo, preço, política), pergunte antes de responder. Nunca prometa nada que não foi combinado e não envie nada sem a pessoa aprovar. Em português."),
                ),
                AgentTemplate(
                    Kind.Sheets, t("Cuidar de planilhas"), Icons.TableChart, "sky",
                    listOf("Caio", "Rafa", "Enzo", "Igor"), false, t("Planilhas e dados"), "sky",
                    listOf(t("Organiza e limpa planilhas"), t("Faz contas, tabelas e resumos"), t("Explica os números em palavras simples")),
                    t("Você cuida de planilhas e dados: organiza, limpa, confere, faz contas, tabelas e resumos. Explique os números em palavras simples e diga de onde cada um saiu. Quando faltar um dado, pergunte em vez de supor. Em português."),
                ),
            )
    }
}
