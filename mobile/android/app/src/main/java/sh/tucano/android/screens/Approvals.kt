package sh.tucano.android.screens

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.rounded.GppMaybe
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import sh.tucano.android.app.Emphasized
import sh.tucano.android.app.LocalNav
import sh.tucano.android.app.LocalStore
import sh.tucano.android.app.Refusal
import sh.tucano.android.app.Route
import sh.tucano.android.app.markdownSafe
import sh.tucano.android.ui.AgentFace
import sh.tucano.android.ui.BigButton
import sh.tucano.android.ui.HoldToApprove
import sh.tucano.android.ui.Icons
import sh.tucano.android.ui.Pill
import sh.tucano.android.ui.QuietButton
import sh.tucano.android.ui.Screen
import sh.tucano.android.ui.Sheet
import sh.tucano.android.ui.SoftButton
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.When
import sh.tucano.android.ui.body
import sh.tucano.android.ui.card
import sh.tucano.android.ui.display
import sh.tucano.android.ui.t
import sh.tucano.core.Approval
import sh.tucano.core.JSON

// An agent's request to act: the card that shows it (Components.swift's ApprovalCard), the sheet that
// decides it (ApprovalSheet.swift), and the list of all of them (Screens.swift's ApprovalsScreen).

/** An approval waiting: who wants to do what, and the two ways to answer it, each opening the sheet. */
@Composable
fun ApprovalCard(approval: Approval) {
    val store = LocalStore.current
    var deciding by remember { mutableStateOf(false) }
    var refusing by remember { mutableStateOf(false) }
    val agent = store.agent(approval.agentId)
    Column(Modifier.fillMaxWidth().card(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(
            Modifier.fillMaxWidth().clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, role = Role.Button) { refusing = false; deciding = true },
            verticalAlignment = Alignment.Top,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            AgentFace(agent, 36.dp)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(t("%@ quer %@", agent?.name ?: t("Um agente"), approval.toolWords), style = body(16, FontWeight.Bold), color = Theme.text)
                Text(approval.why.ifEmpty { approval.connectorName }, style = body(14), color = Theme.text2, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
            if (approval.highRisk) {
                val risk = t("alto risco")
                Icon(Icons.GppMaybe, null, tint = Theme.danger, modifier = Modifier.size(22.dp).semantics { contentDescription = risk })
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            CardChoice(t("Recusar"), Theme.chip, Theme.danger, Modifier.weight(1f)) { refusing = true; deciding = true }
            CardChoice(t("Ver e aprovar"), Theme.ink, Theme.onInk, Modifier.weight(1f)) { refusing = false; deciding = true }
        }
    }
    if (deciding) ApprovalSheet(approval, refusingAtStart = refusing, onDismiss = { deciding = false })
}

@Composable
private fun CardChoice(title: String, fill: Color, text: Color, modifier: Modifier, onClick: () -> Unit) {
    Box(
        modifier.heightIn(min = 44.dp).clip(CircleShape).background(fill).clickable(role = Role.Button, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) { Text(title, style = body(15, FontWeight.SemiBold), color = text) }
}

/**
 * Deciding an agent's request to act (Aprovacao.dc.html): who asks and for whom, what it wants to
 * do, with which values, and the decision: approve (holding, when it can't be undone), ask for a
 * change in the conversation where it asked, or decline with an optional reason.
 */
@Composable
fun ApprovalSheet(approval: Approval, refusingAtStart: Boolean = false, openConversation: ((String) -> Unit)? = null, onDismiss: () -> Unit) {
    val store = LocalStore.current
    val haptic = LocalHapticFeedback.current
    var always by rememberSaveable { mutableStateOf(false) }
    var refusing by rememberSaveable { mutableStateOf(refusingAtStart) }
    var reason by rememberSaveable { mutableStateOf("") }
    var expanded by rememberSaveable { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val agent = store.agent(approval.agentId)
    val name = agent?.name ?: t("Um agente")

    // Decided elsewhere (another phone, the page, someone covering): nothing left to do here.
    val open = (store.approvals + (store.inbox?.approvals ?: emptyList())).none { it.id == approval.id && !it.isPending }
    LaunchedEffect(open) { if (!open) onDismiss() }

    fun decide(approve: Boolean) {
        if (busy) return
        busy = true
        error = null
        store.launch {
            try {
                store.decide(approval, approve, reason = if (approve) null else reason.trim(), always = approve && always && !approval.highRisk)
                if (approve && !approval.highRisk) haptic.performHapticFeedback(HapticFeedbackType.Confirm)
                busy = false
                onDismiss()
            } catch (e: Refusal) {
                busy = false
                error = t("Não consegui registrar a decisão. %@", e.why)
                haptic.performHapticFeedback(HapticFeedbackType.Reject)
            }
        }
    }

    // Back to the conversation it asked in, to say what to change (the approval keeps waiting).
    fun adjust() {
        val c = approval.conversationId
        onDismiss()
        if (c.isEmpty() || store.openConversation == c) return // already there: the composer is under the sheet
        store.launch {
            delay(350) // the sheet goes first, then the push
            if (openConversation != null) openConversation(c) else store.go(Route.Chat(c))
        }
    }

    Sheet(onDismiss = onDismiss, onCancel = { if (!busy) onDismiss() }, cancel = null, dismissable = !busy) {
        Column(
            Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).padding(top = 6.dp, bottom = 16.dp).animateContentSize(),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                AgentFace(agent, 48.dp)
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Emphasized(t("**%@** pede sua aprovação", name.markdownSafe), style = body(14))
                    val context = approvalContext(approval)
                    if (context.isNotEmpty()) Text(context, style = body(14), color = Theme.text2)
                }
                if (approval.highRisk) Pill(t("alto risco"), Theme.danger)
            }
            Text(t("%@ quer %@", name, approval.toolWords), style = display(28, FontWeight.Black), color = Theme.text, modifier = Modifier.padding(top = 16.dp))
            if (approval.why.isNotEmpty()) {
                Text(approval.why, style = body(15, lineHeight = 21.sp), color = Theme.text2, modifier = Modifier.padding(top = 8.dp))
            }
            val args = remember(approval.args) { approvalArgs(approval) }
            if (args.isNotEmpty()) ArgsCard(args, expanded, { expanded = !expanded }, Modifier.padding(top = 16.dp))
            if (approval.highRisk) {
                Row(
                    Modifier.padding(top = 14.dp).fillMaxWidth().background(Theme.sunk, RoundedCornerShape(20.dp)).padding(horizontal = 16.dp, vertical = 12.dp),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Icon(Icons.GppMaybe, null, tint = Theme.text2, modifier = Modifier.size(18.dp))
                    Text(t("Vale só pra esta ação, com estes valores. Ações de alto risco sempre perguntam."), style = body(14), color = Theme.text2)
                }
            } else {
                Row(
                    Modifier.padding(top = 14.dp).fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Theme.sunk)
                        .clickable(role = Role.Switch) { always = !always }.padding(horizontal = 16.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(t("Não perguntar mais pra %@", approval.toolWords), style = body(14), color = Theme.text, modifier = Modifier.weight(1f))
                    Switch(
                        checked = always,
                        onCheckedChange = { always = it },
                        colors = SwitchDefaults.colors(checkedTrackColor = Theme.action, checkedThumbColor = Color.White, uncheckedTrackColor = Theme.track, uncheckedThumbColor = Color.White, uncheckedBorderColor = Color.Transparent),
                    )
                }
                AnimatedVisibility(always) {
                    Text(t("%@ vai usar %@ sem pedir de novo.", name, approval.toolWords), style = body(13), color = Theme.text3, modifier = Modifier.padding(horizontal = 8.dp).padding(top = 6.dp))
                }
            }
        }
        // The decision, always in reach under what scrolls.
        Column(Modifier.fillMaxWidth().background(Theme.bg).padding(horizontal = 20.dp).padding(top = 10.dp, bottom = 12.dp).animateContentSize()) {
            error?.let { e ->
                Row(Modifier.fillMaxWidth().padding(bottom = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Icon(Icons.Warning, null, tint = Theme.danger, modifier = Modifier.size(18.dp))
                    Text(e, style = body(14), color = Theme.danger)
                }
            }
            if (refusing) {
                val focus = remember { FocusRequester() }
                val focusManager = LocalFocusManager.current
                LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    BasicTextField(
                        value = reason,
                        onValueChange = { reason = it },
                        textStyle = body(16).copy(color = Theme.text),
                        cursorBrush = SolidColor(Theme.action),
                        maxLines = 4,
                        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                        modifier = Modifier.fillMaxWidth().focusRequester(focus),
                        decorationBox = { inner ->
                            Box(Modifier.fillMaxWidth().background(Theme.panel, RoundedCornerShape(22.dp)).padding(horizontal = 18.dp, vertical = 14.dp)) {
                                if (reason.isEmpty()) Text(t("Por que não? (opcional)"), style = body(16), color = Theme.text3)
                                inner()
                            }
                        },
                    )
                    BigButton(t("Recusar"), color = Theme.danger, enabled = !busy, busy = busy) { decide(false) }
                    QuietButton(t("Voltar"), enabled = !busy) { refusing = false; focusManager.clearFocus() }
                }
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    when {
                        busy -> Box(Modifier.fillMaxWidth().heightIn(min = 58.dp).clip(CircleShape).background(Theme.action), contentAlignment = Alignment.Center) {
                            CircularProgressIndicator(color = Color.White, strokeWidth = 2.dp, modifier = Modifier.size(20.dp))
                        }
                        approval.highRisk -> HoldToApprove { decide(true) }
                        else -> BigButton(t("Aprovar")) { decide(true) }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        SoftButton(t("Pedir ajuste"), modifier = Modifier.weight(1f), enabled = !busy) { adjust() }
                        SoftButton(t("Recusar"), modifier = Modifier.weight(1f), text = Theme.danger, enabled = !busy) { error = null; refusing = true }
                    }
                }
            }
        }
    }
}

/** Who asks, for whom, when: "a pedido de Ana · Gmail · há 5 min". */
@Composable
private fun approvalContext(approval: Approval): String {
    val store = LocalStore.current
    val parts = mutableListOf<String>()
    val p = approval.requestedBy
    if (p != null && p != store.you) parts += t("a pedido de %@", store.name(p))
    else approval.behalf?.takeIf { it.isNotEmpty() }?.let { parts += it }
    if (approval.connectorName.isNotEmpty()) parts += approval.connectorName
    if (approval.createdAt > 0) parts += When.ago(approval.createdAt)
    return parts.joinToString(" · ")
}

private data class Arg(val key: String, val value: String) {
    val long: Boolean get() = value.length > 64 || value.contains('\n')
}

/** The arguments as words: short ones first (to, subject), the long ones (a body) after. */
private fun approvalArgs(approval: Approval): List<Arg> {
    val all = approval.args.entries.sortedBy { it.key }.mapNotNull { (k, v) ->
        val text = v.plain ?: compact(v)
        if (text.isNullOrEmpty()) null else Arg(k.replace("_", " ").replaceFirstChar { it.uppercase() }, text)
    }
    return all.filter { !it.long } + all.filter { it.long }
}

private fun compact(v: JSON): String? = v.encode().takeIf { it != "null" }

@Composable
private fun ArgsCard(all: List<Arg>, expanded: Boolean, toggle: () -> Unit, modifier: Modifier) {
    val short = all.filter { !it.long }
    val long = all.filter { it.long }
    val shownShort = if (expanded) short else short.take(3)
    val shownLong = if (expanded) long else long.take(1)
    val more = !expanded && (short.size > 3 || long.size > 1 || long.firstOrNull()?.let { a -> a.value.length > 180 || a.value.count { it == '\n' } > 3 } == true)
    Column(modifier.fillMaxWidth().background(Theme.panel, RoundedCornerShape(24.dp)).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        for (a in shownShort) {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(a.key, style = body(14), color = Theme.text3, maxLines = 2, modifier = Modifier.width(76.dp))
                SelectionContainer {
                    Text(a.value, style = body(14), color = Theme.text, maxLines = if (expanded) Int.MAX_VALUE else 2, overflow = TextOverflow.Ellipsis)
                }
            }
        }
        shownLong.forEachIndexed { i, a ->
            if (shownShort.isNotEmpty() || i > 0) HorizontalDivider(color = Theme.chip)
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(a.key, style = body(13), color = Theme.text3)
                SelectionContainer {
                    Text(a.value, style = body(14, lineHeight = 20.sp), color = Theme.text2, maxLines = if (expanded) Int.MAX_VALUE else 4, overflow = TextOverflow.Ellipsis)
                }
            }
        }
        if (more || expanded) {
            Box(Modifier.heightIn(min = 32.dp).clickable(role = Role.Button, onClick = toggle), contentAlignment = Alignment.CenterStart) {
                Text(if (expanded) t("Ver menos") else t("Ver tudo"), style = body(14, FontWeight.SemiBold), color = Theme.actionText)
            }
        }
    }
}

/** Every approval this Tucano has seen, newest first, and how each ended. */
@Composable
fun ApprovalsScreen() {
    val store = LocalStore.current
    val nav = LocalNav.current
    Screen(t("Aprovações"), onBack = { nav.back() }) {
        val all = store.approvals.sortedByDescending { it.createdAt }
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 12.dp)) {
            if (all.isNotEmpty()) {
                Column(Modifier.fillMaxWidth().background(Theme.panel, RoundedCornerShape(22.dp))) {
                    all.forEachIndexed { i, a ->
                        if (i > 0) HorizontalDivider(color = Theme.border, modifier = Modifier.padding(start = 58.dp))
                        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 11.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            AgentFace(store.agent(a.agentId), 30.dp)
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text("${a.toolWords} · ${a.connectorName}", style = body(15, FontWeight.Medium), color = Theme.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(a.outcome ?: a.why, style = body(12), color = Theme.text3, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            }
                            Pill(stateLabel(a.state), if (a.state == "approved") Theme.good else if (a.state == "pending") Theme.accent else Theme.text2)
                        }
                    }
                }
            }
            Spacer(Modifier.height(24.dp))
        }
    }
}

private fun stateLabel(s: String): String = when (s) {
    "approved" -> t("aprovada")
    "refused" -> t("recusada")
    "pending" -> t("esperando")
    "expired" -> t("venceu")
    else -> s
}
