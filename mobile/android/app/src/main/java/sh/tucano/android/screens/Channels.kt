package sh.tucano.android.screens

import androidx.compose.animation.Crossfade
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.RadioButtonUnchecked
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import sh.tucano.android.app.LocalStore
import sh.tucano.android.app.Refusal
import sh.tucano.android.ui.AgentFace
import sh.tucano.android.ui.Confirm
import sh.tucano.android.ui.Icons
import sh.tucano.android.ui.Sheet
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.body
import sh.tucano.android.ui.t
import sh.tucano.core.Agent

/** A new channel: a name and who's in it. (NewChannelSheet) */
@Composable
fun NewChannelSheet(created: (String) -> Unit, onDismiss: () -> Unit) {
    val store = LocalStore.current
    val haptics = rememberHaptics()
    var name by remember { mutableStateOf("") }
    var members by remember { mutableStateOf(setOf<String>()) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var made by remember { mutableStateOf<String?>(null) } // the channel, once created: a retry only sets who's in it

    fun create() {
        busy = true
        error = null
        store.launch {
            try {
                if (made == null) made = store.createChannel(name.trim())
                val id = made
                if (id != null) {
                    if (members.isNotEmpty()) store.setMembers(id, members.toList())
                    haptics.success()
                    busy = false
                    onDismiss()
                    created(id)
                }
            } catch (e: Refusal) {
                error = if (made == null) e.why else t("O canal foi criado, mas não consegui pôr quem participa. %@", e.why)
            }
            busy = false
        }
    }

    Sheet(
        onDismiss = onDismiss, title = t("Novo canal"),
        onCancel = { if (!busy) onDismiss() },
        confirm = t("Criar"), confirmEnabled = name.isNotBlank(), busy = busy, onConfirm = { create() },
        dismissable = !busy,
    ) {
        FormColumn {
            FormSection(footer = t("Um lugar pra um assunto, com quem do time trabalha nele.")) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("#", style = body(20, FontWeight.Bold), color = Theme.text3)
                    FormField(name, { name = it }, t("nome-do-canal"), style = body(20), capitalization = KeyboardCapitalization.None, autoCorrect = false, enabled = made == null)
                }
            }
            MemberPicker(members) { members = it }
            error?.let { FormError(it) }
        }
    }
}

/** Who's in a channel: the team, each with a toggle. (MemberPicker) */
@Composable
fun MemberPicker(selected: Set<String>, onChange: (Set<String>) -> Unit) {
    val store = LocalStore.current
    val haptics = rememberHaptics()
    FormSection(header = t("Quem participa")) {
        for (a in store.team) {
            val on = a.id in selected
            Row(
                Modifier.fillMaxWidth().heightIn(min = 52.dp)
                    .clickable(role = Role.Checkbox) { haptics.selection(); onChange(if (on) selected - a.id else selected + a.id) }
                    .semantics(mergeDescendants = true) { this.selected = on },
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                AgentFace(a, size = 34.dp)
                Column(Modifier.weight(1f).padding(vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                    Text(a.name, style = body(16, FontWeight.Medium), color = Theme.text)
                    Text(a.role, style = body(12), color = Theme.text3, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                Crossfade(on, label = "member") { checked ->
                    Icon(if (checked) Icons.CheckCircle else Icons.RadioButtonUnchecked, null, tint = if (checked) Theme.accent else Theme.text3, modifier = Modifier.size(24.dp))
                }
            }
        }
    }
}

/** A channel's settings: its name, its topic, who's in it; deleting it. (ChannelSettings) */
@Composable
fun ChannelSettings(id: String, onDismiss: () -> Unit) {
    val store = LocalStore.current
    val c0 = remember { store.conversation(id) }
    var name by remember { mutableStateOf(c0?.name ?: "") }
    var topic by remember { mutableStateOf(c0?.topic ?: "") }
    var members by remember { mutableStateOf(c0?.members?.toSet() ?: emptySet()) }
    var error by remember { mutableStateOf<String?>(null) }
    var deleting by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }

    fun save() {
        val c = store.conversation(id) ?: return
        busy = true
        store.launch {
            try {
                val n = name.trim()
                if (n != c.name) store.renameChannel(id, n)
                if (topic != (c.topic ?: "")) store.setTopic(id, topic)
                if (members != c.members.toSet()) store.setMembers(id, members.toList())
                busy = false
                onDismiss()
            } catch (e: Refusal) {
                busy = false
                error = e.why
            }
        }
    }

    Sheet(
        onDismiss = onDismiss, title = t("Canal"),
        onCancel = { if (!busy) onDismiss() },
        confirm = t("Salvar"), confirmEnabled = name.isNotBlank(), busy = busy, onConfirm = { save() },
    ) {
        FormColumn {
            FormSection(header = t("Nome")) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("#", style = body(16), color = Theme.text3)
                    FormField(name, { name = it }, t("nome"), capitalization = KeyboardCapitalization.None, autoCorrect = false)
                }
            }
            FormSection(header = t("Assunto")) {
                FormField(topic, { topic = it }, t("Do que se fala aqui"), singleLine = false, maxLines = 4)
            }
            MemberPicker(members) { members = it }
            error?.let { FormError(it) }
            FormSection(footer = t("Apaga as mensagens e as rotinas que postam nele. Não dá pra desfazer.")) {
                FormButton(t("Apagar canal"), destructive = true) { deleting = true }
            }
        }
    }
    if (deleting) {
        Confirm(
            title = t("Apagar #%@?", name),
            action = t("Apagar"), destructive = true,
            onDismiss = { deleting = false },
            onConfirm = {
                store.launch {
                    try { store.deleteConversation(id); onDismiss() } catch (e: Refusal) { error = e.why }
                }
            },
        )
    }
}

/** Talking to someone new: pick from the team. (NewConversationSheet) */
@Composable
fun NewConversationSheet(opened: (String) -> Unit, onDismiss: () -> Unit) {
    val store = LocalStore.current
    var opening by remember { mutableStateOf<String?>(null) } // the agent whose DM is opening: one tap, one DM
    var error by remember { mutableStateOf<String?>(null) }

    fun open(a: Agent) {
        opening = a.id
        error = null
        store.conversations.firstOrNull { !it.isChannel && it.name == a.id }?.let { c -> opening = null; onDismiss(); opened(c.id); return }
        store.launch {
            try {
                val c = store.request("openDm", mapOf("agentId" to sh.tucano.android.app.js(a.id)))?.plain ?: throw Refusal(t("Resposta vazia do servidor."))
                opening = null
                onDismiss()
                opened(c)
            } catch (e: Refusal) {
                opening = null
                error = t("Não consegui abrir a conversa com %@. %@", a.name, e.why)
            }
        }
    }

    Sheet(onDismiss = onDismiss, title = t("Conversar com")) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(top = 8.dp, bottom = 32.dp), verticalArrangement = Arrangement.spacedBy(18.dp)) {
            error?.let { FormError(it) }
            FormSection {
                for (a in store.team) {
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = 60.dp).clickable(enabled = opening == null) { open(a) },
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        AgentFace(a, size = 40.dp, working = store.isWorking(a.id))
                        Column(Modifier.weight(1f).padding(vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                            Text(a.name, style = body(17, FontWeight.SemiBold), color = Theme.text)
                            Text(a.role, style = body(12), color = Theme.text3, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                        if (opening == a.id) CircularProgressIndicator(color = Theme.text3, strokeWidth = 2.dp, modifier = Modifier.size(18.dp))
                    }
                }
            }
        }
    }
}
