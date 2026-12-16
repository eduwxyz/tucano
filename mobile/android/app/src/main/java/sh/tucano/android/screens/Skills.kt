package sh.tucano.android.screens

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Archive
import androidx.compose.material.icons.rounded.AutoFixHigh
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.EditNote
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material.icons.rounded.MoreHoriz
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import sh.tucano.android.app.LocalNav
import sh.tucano.android.app.LocalStore
import sh.tucano.android.app.Route
import sh.tucano.android.app.js
import sh.tucano.android.app.jsArr
import sh.tucano.android.ui.AgentFace
import sh.tucano.android.ui.Confirm
import sh.tucano.android.ui.Icons
import sh.tucano.android.ui.MarkdownView
import sh.tucano.android.ui.Screen
import sh.tucano.android.ui.Sheet
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.When
import sh.tucano.android.ui.body
import sh.tucano.android.ui.card
import sh.tucano.android.ui.t
import sh.tucano.core.JSON
import sh.tucano.core.Skill
import sh.tucano.core.SkillVersion
import sh.tucano.core.list

private val Mono = FontFamily.Monospace

/** The skills: recipes the team follows. The ones an agent proposed wait here for a yes. (SkillScreens.swift) */
@Composable
fun SkillsScreen() {
    val store = LocalStore.current
    val nav = LocalNav.current
    var adding by remember { mutableStateOf(false) }
    var linking by remember { mutableStateOf(false) }
    val pending = store.skills.filter { it.state == "pending" }
    val active = store.skills.filter { it.state == "active" }.sortedBy { it.name }
    val archived = store.skills.filter { it.state == "archived" }.sortedBy { it.name }

    fun who(s: Skill): String = if (s.agents.isEmpty()) t("Todo o time") else s.agents.mapNotNull { store.agent(it)?.name }.joinToString(", ")

    @Composable
    fun SkillRow(s: Skill) {
        YouRow(onClick = { nav.open(Route.Skill(s.id)) }) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(s.name, style = body(16, FontWeight.SemiBold).copy(fontFamily = Mono), color = Theme.text)
                    if (s.source != null) Icon(Icons.Link, t("Ligada"), tint = Theme.text3, modifier = Modifier.size(14.dp))
                }
                Text(s.description, style = body(12), color = Theme.text2, maxLines = 2)
                Text(who(s), style = body(11), color = Theme.text3)
            }
            Icon(Icons.ChevronRight, null, tint = Theme.text3, modifier = Modifier.size(18.dp))
        }
    }

    Screen(t("Skills"), onBack = { nav.back() }, actions = {
        YouBarMenu(
            Icons.Add, t("Nova skill"),
            listOf(
                YouMenuItem(t("Escrever uma"), Icons.EditNote) { adding = true },
                YouMenuItem(t("Ligar do Claude Code ou Codex"), Icons.Link) { linking = true },
            ),
        )
    }) {
        YouList {
            if (pending.isNotEmpty()) youSection(header = t("Propostas pelos agentes")) {
                YouRows(pending) { s -> ProposedSkill(s) }
            }
            if (active.isNotEmpty()) youSection(header = t("Em uso")) { YouRows(active) { SkillRow(it) } }
            if (active.isEmpty() && pending.isEmpty()) item {
                YouUnavailable(
                    t("Nenhuma skill"), Icons.AutoFixHigh,
                    t("Uma skill é uma receita pra um tipo de tarefa (\"como rodar os testes\"). Os agentes leem quando precisam."),
                    modifier = Modifier.padding(top = 40.dp),
                )
            }
            if (archived.isNotEmpty()) youSection(header = t("Arquivadas")) { YouRows(archived) { SkillRow(it) } }
        }
    }
    if (adding) SkillEditor(existing = null, onDismiss = { adding = false })
    if (linking) LocalSkillsSheet(onDismiss = { linking = false })
}

/** A skill an agent wrote or changed: what, why, and the decision. */
@Composable
fun ProposedSkill(skill: Skill) {
    val store = LocalStore.current
    val success = rememberYouSuccess()
    var open by remember { mutableStateOf(false) }
    val by = store.agent(skill.proposedBy)
    val old = skill.replaces?.let { id -> store.skills.firstOrNull { it.id == id } }
    val name = by?.name ?: t("Um agente")
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            AgentFace(by, size = 26.dp)
            Text(if (old == null) t("%@ propôs", name) else t("%@ quer mudar", name), style = body(15, FontWeight.SemiBold), color = Theme.text)
        }
        Text(skill.name, style = body(17, FontWeight.SemiBold).copy(fontFamily = Mono), color = Theme.text)
        skill.reason?.takeIf { it.isNotEmpty() }?.let { Text(it, style = body(15), color = Theme.text2) }
        Row(
            Modifier.clickable { open = !open }.heightIn(min = 32.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Text(t("Ver a receita"), style = body(12, FontWeight.SemiBold), color = Theme.actionText)
            Icon(if (open) Icons.ExpandLess else Icons.ExpandMore, null, tint = Theme.actionText, modifier = Modifier.size(16.dp))
        }
        AnimatedVisibility(open) {
            Column(Modifier.padding(top = 6.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (old != null && old.body != skill.body) {
                    Text(t("Antes"), style = body(12, FontWeight.SemiBold), color = Theme.danger)
                    Text(old.body, style = body(12).copy(fontFamily = Mono), color = Theme.text2, modifier = Modifier.fillMaxWidth().background(Theme.danger.copy(alpha = 0.07f), RoundedCornerShape(8.dp)).padding(8.dp))
                    Text(t("Depois"), style = body(12, FontWeight.SemiBold), color = Theme.good)
                }
                Text(skill.body, style = body(12).copy(fontFamily = Mono), color = Theme.text, modifier = Modifier.fillMaxWidth().background(Theme.good.copy(alpha = 0.07f), RoundedCornerShape(8.dp)).padding(8.dp))
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            YouHalfButton(t("Recusar"), prominent = false, modifier = Modifier.weight(1f)) {
                store.launch { store.perform("decideSkill", mapOf("id" to js(skill.id), "approve" to js(false)), failed = t("Não consegui recusar.")) }
            }
            YouHalfButton(t("Aprovar"), prominent = true, modifier = Modifier.weight(1f)) {
                success()
                store.launch { store.perform("decideSkill", mapOf("id" to js(skill.id), "approve" to js(true)), failed = t("Não consegui aprovar.")) }
            }
        }
    }
}

/** One skill: when to use it, who uses it, the recipe; its versions. */
@Composable
fun SkillScreen(id: String) {
    val store = LocalStore.current
    val nav = LocalNav.current
    var editing by remember { mutableStateOf(false) }
    var versions by remember { mutableStateOf<List<SkillVersion>>(emptyList()) }
    var removing by remember { mutableStateOf(false) }
    val s = store.skills.firstOrNull { it.id == id }

    LaunchedEffect(s?.updatedAt) {
        if (s == null) return@LaunchedEffect
        versions = runCatching { store.request("skillVersions", mapOf("skillId" to js(s.id)), SkillVersion.list) }.getOrNull()?.sortedByDescending { it.at } ?: emptyList()
    }

    Screen("", onBack = { nav.back() }, actions = {
        if (s != null) {
            val items = buildList {
                if (s.source == null) add(YouMenuItem(t("Editar"), Icons.Edit) { editing = true })
                add(YouMenuItem(if (s.state == "archived") t("Desarquivar") else t("Arquivar"), Icons.Archive) {
                    store.launch { store.perform("archiveSkill", mapOf("id" to js(s.id), "archived" to js(s.state != "archived")), failed = t("Não consegui arquivar.")) }
                })
                add(YouMenuItem(t("Apagar"), Icons.Delete, destructive = true) { removing = true })
            }
            YouBarMenu(Icons.MoreHoriz, t("Mais"), items)
        }
    }) {
        if (s == null) return@Screen
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(s.name, style = body(22, FontWeight.Bold).copy(fontFamily = Mono), color = Theme.text)
                Text(s.description, style = body(17), color = Theme.text2)
                Text(
                    if (s.agents.isEmpty()) t("Todo o time usa") else t("Usam: %@", s.agents.mapNotNull { store.agent(it)?.name }.joinToString(", ")),
                    style = body(12), color = Theme.text3,
                )
                if (s.source != null) {
                    Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Link, null, tint = Theme.text3, modifier = Modifier.size(14.dp))
                        Text(t("Ligada a uma skill do Claude Code ou do Codex: muda lá, não aqui."), style = body(12), color = Theme.text3)
                    }
                }
            }
            Column(Modifier.fillMaxWidth().card()) { MarkdownView(s.body, size = 15) }
            if (versions.isNotEmpty()) {
                Column(Modifier.fillMaxWidth().card(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(t("Versões"), style = body(17, FontWeight.SemiBold), color = Theme.text)
                    for (v in versions) {
                        Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(When.ago(v.at), style = body(15, FontWeight.Medium), color = Theme.text)
                                Text(if (v.by == "me") t("Você") else store.agent(v.by)?.name ?: t("Um agente"), style = body(12), color = Theme.text3)
                            }
                            if (v.body != s.body) {
                                YouSmallButton(t("Voltar a esta")) {
                                    store.launch { store.perform("restoreSkill", mapOf("skillId" to js(s.id), "versionId" to js(v.id)), failed = t("Não consegui voltar.")) }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    if (editing && s != null) SkillEditor(existing = s, onDismiss = { editing = false })
    if (removing && s != null) {
        Confirm(
            title = t("Apagar %@?", s.name),
            action = t("Apagar"),
            destructive = true,
            onDismiss = { removing = false },
            onConfirm = {
                store.launch { store.perform("removeSkill", mapOf("id" to js(s.id)), failed = t("Não consegui apagar.")) }
                nav.back()
            },
        )
    }
}

/** A skill, written: its name, when to use it, the recipe, and who follows it. */
@Composable
fun SkillEditor(existing: Skill?, onDismiss: () -> Unit) {
    val store = LocalStore.current
    var name by remember { mutableStateOf(existing?.name ?: "") }
    var description by remember { mutableStateOf(existing?.description ?: "") }
    var recipe by remember { mutableStateOf(existing?.body ?: "") }
    var agents by remember { mutableStateOf(existing?.agents?.toSet() ?: emptySet()) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var asking by remember { mutableStateOf(false) }

    // Changed since it opened: Cancel asks, and the swipe down waits.
    val dirty = name != (existing?.name ?: "") || description != (existing?.description ?: "") || recipe != (existing?.body ?: "") || agents != (existing?.agents?.toSet() ?: emptySet<String>())

    Sheet(
        onDismiss = onDismiss,
        title = if (existing == null) t("Nova skill") else t("Editar skill"),
        confirm = t("Salvar"),
        confirmEnabled = name.isNotBlank() && description.isNotBlank() && recipe.isNotBlank(),
        busy = busy,
        dismissable = !dirty && !busy,
        onCancel = { if (!busy) { if (dirty) asking = true else onDismiss() } },
        onConfirm = {
            busy = true
            error = null
            val skill = mutableMapOf<String, JSON>(
                "name" to js(name.trim()), "description" to js(description), "body" to js(recipe),
                "agents" to jsArr(agents.sorted().map { js(it) }),
            )
            existing?.id?.let { skill["id"] = js(it) }
            store.launch {
                try { store.saveSkill(skill); onDismiss() } catch (e: Exception) { error = e.youWords } finally { busy = false }
            }
        },
    ) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(bottom = 24.dp)) {
            YouSection {
                YouField(t("nome-curto"), name, { name = it }, mono = true, capitalization = KeyboardCapitalization.None, autocorrect = false)
                YouDivider()
                YouField(t("Quando usar, numa linha"), description, { description = it }, singleLine = false)
            }
            YouSection(header = t("A receita (Markdown)")) {
                YouField("", recipe, { recipe = it }, singleLine = false, minLines = 10, mono = true, size = 15, modifier = Modifier.heightIn(min = 220.dp))
            }
            YouSection(header = t("Quem usa"), footer = t("Ninguém marcado: o time todo.")) {
                YouRows(store.team) { a ->
                    YouToggle(a.name, checked = a.id in agents, onChange = { on -> agents = if (on) agents + a.id else agents - a.id })
                }
            }
            error?.let { YouSection { YouText(it, color = Theme.danger) } }
        }
    }
    if (asking) YouDiscardAsk(onDiscard = onDismiss, onDismiss = { asking = false })
}
