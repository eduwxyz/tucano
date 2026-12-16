package sh.tucano.android.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.Forum
import androidx.compose.material.icons.rounded.MoreTime
import androidx.compose.material3.Icon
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
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import sh.tucano.android.app.LocalStore
import sh.tucano.android.app.Refusal
import sh.tucano.android.ui.AgentFace
import sh.tucano.android.ui.BigButton
import sh.tucano.android.ui.Icons
import androidx.compose.material.icons.Icons as MaterialIcons
import sh.tucano.android.ui.MarkdownView
import sh.tucano.android.ui.Sheet
import sh.tucano.android.ui.SoftButton
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.body
import sh.tucano.android.ui.t
import sh.tucano.core.Question

// Questions agents ask people (People.swift): the row that shows one, the sheet that answers it.

/** One question: who asks, what, and for whom it waits. */
@Composable
fun AskedRow(question: Question) {
    val store = LocalStore.current
    val agent = store.agent(question.agentId)
    val late = question.deadlineAt > 0 && question.deadlineAt < System.currentTimeMillis()
    val headline = when {
        question.needsConfirm -> t("quer perguntar a %@", store.name(question.askedTo))
        question.askedTo == store.you -> if (question.requestedBy == store.you || question.requestedBy.isEmpty()) t("perguntou") else t("perguntou a você")
        else -> t("perguntou a %@", store.name(question.askedTo)) // someone I cover for, or late
    }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        AgentFace(agent, 40.dp)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(agent?.name ?: t("Um agente"), style = body(15, FontWeight.Bold), color = Theme.text, maxLines = 1)
                Text(headline, style = body(15), color = Theme.text2, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Text(question.text.replace("\n", " "), style = body(15), color = Theme.text3, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (late) Icon(Icons.MoreTime, null, tint = Theme.warn, modifier = Modifier.size(20.dp))
        Icon(MaterialIcons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = Theme.text3, modifier = Modifier.size(18.dp))
    }
}

/** Answering a question (or saying whether the agent may ask someone else), right here. */
@Composable
fun AnswerSheet(question: Question, openConversation: (String) -> Unit, onDismiss: () -> Unit) {
    val store = LocalStore.current
    val haptic = LocalHapticFeedback.current
    val agent = store.agent(question.agentId)
    var text by rememberSaveable { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }

    // Answered elsewhere (another phone, the page, someone covering): nothing left to do here.
    val open = store.asked.any { it.id == question.id }
    LaunchedEffect(open) { if (!open) onDismiss() }

    val context = run {
        val requester = if (question.requestedBy.isEmpty() || question.requestedBy == store.you) null else t("a pedido de %@", store.name(question.requestedBy))
        val place = question.conversationId?.let { store.conversation(it) }?.let { if (it.isChannel) t("em #%@", it.name) else t("na conversa direta") }
        listOfNotNull(requester, place).joinToString(" · ").ifEmpty { t("pergunta pra você") }
    }

    fun send() {
        busy = true
        store.launch {
            try {
                store.answer(question, text.trim())
                haptic.performHapticFeedback(HapticFeedbackType.Confirm)
                onDismiss()
            } catch (e: Refusal) { problem = e.why }
            busy = false
        }
    }

    fun decide(ok: Boolean) {
        busy = true
        store.launch {
            try { store.confirm(question, ok); onDismiss() } catch (e: Refusal) { problem = e.why }
            busy = false
        }
    }

    Sheet(onDismiss = onDismiss, cancel = t("Fechar")) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                AgentFace(agent, 36.dp)
                Column(verticalArrangement = Arrangement.spacedBy(1.dp)) {
                    Text(agent?.name ?: t("Um agente"), style = body(17, FontWeight.SemiBold), color = Theme.text)
                    Text(context, style = body(12), color = Theme.text3)
                }
            }
            MarkdownView(question.text, modifier = Modifier.fillMaxWidth().background(Theme.panel, RoundedCornerShape(16.dp)).padding(14.dp))
            if (question.needsConfirm) {
                Text(
                    t("%@ quer levar essa pergunta a %@. Ela vai ver só a pergunta, não esta conversa.", agent?.name ?: t("O agente"), store.person(question.askedTo)?.name ?: t("outra pessoa")),
                    style = body(13), color = Theme.text2,
                )
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    SoftButton(t("Não"), modifier = Modifier.weight(1f), enabled = !busy) { decide(false) }
                    BigButton(t("Pode perguntar"), modifier = Modifier.weight(1f), enabled = !busy) { decide(true) }
                }
            } else {
                val focus = remember { FocusRequester() }
                LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
                BasicTextField(
                    value = text,
                    onValueChange = { text = it },
                    textStyle = body(16).copy(color = Theme.text),
                    cursorBrush = SolidColor(Theme.action),
                    minLines = 3,
                    maxLines = 10,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                    modifier = Modifier.fillMaxWidth().focusRequester(focus),
                    decorationBox = { inner ->
                        Box(Modifier.fillMaxWidth().background(Theme.panel, RoundedCornerShape(14.dp)).border(1.dp, Theme.border, RoundedCornerShape(14.dp)).padding(12.dp)) {
                            if (text.isEmpty()) Text(t("Sua resposta"), style = body(16), color = Theme.text3)
                            inner()
                        }
                    },
                )
                BigButton(t("Responder"), enabled = !busy && text.isNotBlank(), busy = busy) { send() }
            }
            problem?.let { Text(it, style = body(13), color = Theme.danger) }
            val c = question.conversationId
            if (c != null && store.conversation(c) != null) {
                Row(
                    Modifier.heightIn(min = 44.dp).clickable(role = Role.Button) { onDismiss(); openConversation(c) },
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Icon(Icons.Forum, null, tint = Theme.actionText, modifier = Modifier.size(18.dp))
                    Text(t("Abrir a conversa"), style = body(15), color = Theme.actionText)
                }
            }
        }
    }
}
