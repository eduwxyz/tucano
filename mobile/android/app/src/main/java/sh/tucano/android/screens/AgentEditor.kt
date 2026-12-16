package sh.tucano.android.screens

import android.content.Context
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Brush
import androidx.compose.material.icons.rounded.Extension
import androidx.compose.material.icons.rounded.Language
import androidx.compose.material.icons.rounded.SentimentSatisfied
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import sh.tucano.android.app.LocalStore
import sh.tucano.android.app.Refusal
import sh.tucano.android.app.Route
import sh.tucano.android.app.obj
import sh.tucano.android.ui.AvatarArt
import sh.tucano.android.ui.Icons
import sh.tucano.android.ui.Confirm
import sh.tucano.android.ui.LiveAvatar
import sh.tucano.android.ui.Notice
import sh.tucano.android.ui.Pill
import sh.tucano.android.ui.Sheet
import sh.tucano.android.ui.SoftButton
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.body
import sh.tucano.android.ui.t
import sh.tucano.core.Agent
import sh.tucano.core.JSON
import sh.tucano.core.Message
import sh.tucano.core.Org
import java.text.DecimalFormat
import java.text.DecimalFormatSymbols
import java.text.Normalizer
import java.util.Locale
import java.util.UUID
import kotlin.math.roundToLong

/** The models the app lists (types.ts MODELS); an agent on another one keeps it. */
object Models {
    data class Model(val id: String, val label: String, val hint: String)

    val all: List<Model>
        get() = listOf(
            Model("sonnet", "Claude Sonnet", t("Bom pra maioria")),
            Model("opus", "Claude Opus", t("Tarefas longas e difíceis")),
            Model("haiku", "Claude Haiku", t("Rápido, gasta pouco do plano")),
            Model("gpt-5.6-luna", "GPT-5.6 Luna", t("Bom pra maioria")),
            Model("gpt-5.6-terra", "GPT-5.6 Terra", t("Problemas difíceis")),
            Model("gpt-5.6-sol", "GPT-5.6 Sol", t("O mais capaz, mais lento")),
        )

    fun label(id: String): String = all.firstOrNull { it.id == id }?.label ?: if (id.isEmpty()) t("padrão") else id.split(":").last()

    val efforts: List<Pair<String, String>>
        get() = listOf("low" to t("Baixo"), "medium" to t("Médio"), "high" to t("Alto"), "xhigh" to t("Máximo"))

    val colors = listOf("sky", "indigo", "violet", "rose", "amber", "green", "teal", "graphite")
}

/** The drawn characters an agent can take (Open Bot Avatar's starters and gallery, MIT), as the desktop offers them. */
object Characters {
    private var cache: List<JSON>? = null

    fun all(context: Context): List<JSON> = cache ?: runCatching {
        val text = context.assets.open("avatars.json").bufferedReader().use { it.readText() }
        (JSON.parse(text) as? JSON.Array)?.value ?: emptyList()
    }.getOrDefault(emptyList()).also { cache = it }

    fun id(def: JSON?): String? = def?.obj?.get("id")?.plain
    fun name(def: JSON): String = def.obj?.get("name")?.plain ?: ""
}

/** A handle from a name: "Ana Lúcia" → "ana-lucia". (AgentEditor.slug) */
fun agentSlug(s: String): String {
    val plain = Normalizer.normalize(s, Normalizer.Form.NFD).replace(Regex("\\p{M}+"), "").lowercase()
    val kept = plain.map { if (it.isLetter() || it.isDigit()) it.toString() else "-" }.joinToString("")
    return kept.replace(Regex("-+"), "-").trim('-').take(32)
}

/** Everything the form changes, to compare with how it opened. */
private data class AgentFields(
    val name: String, val handle: String, val role: String, val color: String, val instructions: String, val modelId: String,
    val effort: String, val computer: String, val limit: String, val avatar: JSON?, val web: Boolean, val browser: Boolean,
    val channels: Set<String>, val grants: Map<String, String>, val boss: String,
)

/** Making an agent, or changing one: who it is, how it looks, what it runs on, what it may use, where it talks. (AgentEditor) */
@Composable
fun AgentEditor(existing: Agent?, onDismiss: () -> Unit, created: (String) -> Unit = {}) {
    val store = LocalStore.current
    val haptics = rememberHaptics()

    var name by remember { mutableStateOf("") }
    var handle by remember { mutableStateOf("") }
    var handleTyped by remember { mutableStateOf(false) }
    var role by remember { mutableStateOf("") }
    var color by remember { mutableStateOf("teal") }
    var avatar by remember { mutableStateOf<JSON?>(null) }
    var instructions by remember { mutableStateOf("") }
    var modelId by remember { mutableStateOf("sonnet") }
    var effort by remember { mutableStateOf("medium") }
    var computer by remember { mutableStateOf("none") }
    var web by remember { mutableStateOf(true) }
    var browser by remember { mutableStateOf(false) }
    var limit by remember { mutableStateOf("20") } // millions of tokens, as typed: read on every keystroke
    var channels by remember { mutableStateOf(setOf<String>()) }
    var boss by remember { mutableStateOf("") } // the agent it answers to; empty: no one
    var grants by remember { mutableStateOf(mapOf<String, String>()) } // connector → none, read, read_write
    var picking by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var archiving by remember { mutableStateOf(false) }
    var start by remember { mutableStateOf<AgentFields?>(null) } // as it opened, to know what changed

    fun fields() = AgentFields(name, handle, role, color, instructions, modelId, effort, computer, limit, avatar, web, browser, channels, grants.filterValues { it != "none" }, boss)

    // As it opens: the agent's own values, or a new one's.
    LaunchedEffect(Unit) {
        limit = shownLimit(store.settings.defaultLimit)
        val a = existing
        if (a == null) {
            start = fields()
            // A new one runs on what this Tucano has signed in, not always Claude.
            val m = store.everydayModel()
            if (modelId == "sonnet") { modelId = m; start = fields() }
            return@LaunchedEffect
        }
        name = a.name; handle = a.handle; handleTyped = true; role = a.role; color = a.color; avatar = a.avatar
        instructions = a.raw["instructions"]?.plain ?: ""
        modelId = a.modelId.ifEmpty { "sonnet" }
        effort = a.raw["effort"]?.plain ?: "medium"
        computer = if (a.computer) (if (a.computerKind == "linux") "linux" else "mac") else "none"
        web = a.raw["web"]?.let { it != JSON.Bool(false) } ?: true
        browser = a.browser
        limit = shownLimit(a.limit)
        channels = store.conversations.filter { it.isChannel && a.id in it.members }.map { it.id }.toSet()
        grants = a.raw["grants"]?.obj?.mapNotNull { (k, v) -> v.plain?.let { k to it } }?.toMap() ?: emptyMap()
        boss = a.reportsTo ?: ""
        start = fields()
    }

    val handleError: String? = when {
        handle.isEmpty() -> null
        !Regex("^[a-z0-9][a-z0-9_-]{1,31}$").matches(handle) -> t("Use 2 a 32 letras minúsculas, números, - ou _.")
        store.agents.any { it.handle == handle && it.id != existing?.id } -> t("@%@ já existe.", handle)
        else -> null
    }
    // The monthly limit typed, in millions of tokens; null when it isn't a number above zero (0 would stop the agent).
    val limitMi: Double? = limit.trim().replace(",", ".").toDoubleOrNull()?.takeIf { it.isFinite() && it > 0 }
    // Whom it may answer to: not itself, nor anyone below it, nor the Tuca.
    val bosses: List<Agent> = if (existing != null) Org.bosses(existing.id, store.agents) else store.team
    val canSave = name.isNotBlank() && handle.isNotEmpty() && handleError == null && limitMi != null

    fun save() {
        busy = true
        store.launch {
            try {
                val r = (existing?.raw ?: mapOf(
                    "id" to JSON.String(UUID.randomUUID().toString().lowercase()), "used" to JSON.Number(0.0), "grants" to JSON.Object(emptyMap()),
                    "memory" to JSON.String("auto"), "maxRoutines" to JSON.Number(10.0), "archived" to JSON.Bool(false),
                )).toMutableMap()
                r["name"] = JSON.String(name.trim())
                r["handle"] = JSON.String(handle)
                r["role"] = JSON.String(role)
                r["color"] = JSON.String(color)
                if (existing?.color != color) r.remove("customColor") // a picked color wins over a color of one's own
                avatar.let { if (it == null) r.remove("avatar") else r["avatar"] = it }
                r["instructions"] = JSON.String(instructions)
                r["modelId"] = JSON.String(modelId)
                r["effort"] = JSON.String(effort)
                r["limit"] = JSON.Number(((limitMi ?: 0.0) * 1_000_000).roundToLong().toDouble())
                r["computer"] = JSON.Bool(computer != "none")
                if (computer != "none") r["computerKind"] = JSON.String(computer)
                r["web"] = JSON.Bool(web)
                r["browser"] = JSON.Bool(browser)
                r["grants"] = JSON.Object(grants.filterValues { it != "none" }.mapValues { JSON.String(it.value) })
                if (boss.isEmpty()) r.remove("reportsTo") else r["reportsTo"] = JSON.String(boss)
                store.saveAgent(r, channels.toList())
                haptics.success()
                busy = false
                val id = r["id"]?.plain
                onDismiss()
                if (existing == null && id != null) created(id)
            } catch (e: Refusal) {
                busy = false
                error = e.why
            }
        }
    }

    FormSheet(
        onDismiss = onDismiss,
        title = if (existing == null) t("Novo agente") else t("Editar %@", existing.name),
        dirty = start != null && fields() != start,
        busy = busy,
        confirm = if (existing == null) t("Criar") else t("Salvar"),
        confirmEnabled = canSave,
        onConfirm = { save() },
    ) {
        FormColumn {
            // How it looks: the character (tap to pick) and its color.
            Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                AgentPreview(avatar, color) { picking = true }
                Text(t("Toque pra escolher o personagem"), style = body(12), color = Theme.text3)
                Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    for (c in Models.colors) {
                        val on = c == color
                        Box(
                            Modifier.size(38.dp).clip(CircleShape)
                                .clickable(role = Role.RadioButton) { color = c; haptics.selection() }
                                .semantics { selected = on; contentDescription = c }
                                .then(if (on) Modifier.border(2.5.dp, Theme.text, CircleShape) else Modifier),
                            contentAlignment = Alignment.Center,
                        ) { Box(Modifier.size(30.dp).background(Theme.agent(c), CircleShape)) }
                    }
                }
            }
            FormSection(footer = handleError, footerColor = Theme.danger) {
                FormField(name, { name = it; if (!handleTyped && existing == null) handle = agentSlug(it) }, t("Nome"), style = body(17, FontWeight.SemiBold), capitalization = KeyboardCapitalization.Words)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("@", style = body(16), color = Theme.text3)
                    FormField(handle, { handle = it.lowercase(); handleTyped = true }, t("apelido"), capitalization = KeyboardCapitalization.None, autoCorrect = false)
                }
                FormField(role, { role = it }, t("Papel (ex.: Revisora e QA)"))
            }
            FormSection(header = t("Como trabalha")) {
                FormField(instructions, { instructions = it }, t("O que ele faz, como, o que evita…"), singleLine = false, minLines = 6)
            }
            FormSection(header = t("Modelo"), footer = if (limitMi == null) t("Use um número maior que zero.") else null, footerColor = Theme.danger) {
                val managed = store.settings.raw["managedLlm"] == JSON.Bool(true)
                val models = Models.all.filter { !managed || !it.id.startsWith("gpt") }.map { it.id to it.label }.toMutableList()
                if (Models.all.none { it.id == modelId }) models += modelId to Models.label(modelId)
                FormPicker(t("Modelo"), modelId, models, { modelId = it })
                FormPicker(t("Esforço"), effort, Models.efforts, { effort = it })
                FormRow {
                    Text(t("Limite do mês"), style = body(16), color = Theme.text, modifier = Modifier.weight(1f))
                    FormField(
                        limit, { limit = it }, "20", modifier = Modifier.width(80.dp),
                        style = body(16).copy(textAlign = TextAlign.End), keyboardType = KeyboardType.Decimal, autoCorrect = false,
                    )
                    Text(t("mi de tokens"), style = body(16), color = Theme.text3)
                }
            }
            FormSection(header = t("O que pode usar"), footer = t("Os conectores que ele pode usar e as pastas emprestadas se ajustam no Tucano completo.")) {
                val computers = mutableListOf("none" to t("Nenhum"), "mac" to t("Este computador"))
                if (store.isolatedComputers || computer == "linux") computers += "linux" to t("Linux isolado")
                FormPicker(t("Computador"), computer, computers, { computer = it })
                FormToggle(t("Pesquisa na web"), web, { web = it })
                FormToggle(t("Navegador próprio"), browser, { browser = it })
            }
            if (store.connectors.isNotEmpty()) {
                FormSection(header = t("Conectores"), footer = t("Escrever e ações sensíveis ainda pedem sua aprovação.")) {
                    val levels = listOf("none" to t("Não usa"), "read" to t("Só lê"), "read_write" to t("Lê e escreve"))
                    for (c in store.connectors) {
                        FormPicker(c.name, grants[c.id] ?: "none", levels, { grants = grants + (c.id to it) })
                    }
                }
            }
            val all = store.conversations.filter { it.isChannel }.sortedBy { it.name }
            if (all.isNotEmpty()) {
                FormSection(header = t("Canais")) {
                    for (c in all) FormToggle("# ${c.name}", c.id in channels, { on -> channels = if (on) channels + c.id else channels - c.id })
                }
            }
            if (store.org && (bosses.isNotEmpty() || boss.isNotEmpty())) {
                FormSection(header = t("Time"), footer = t("Quem está acima passa trabalho a ele e recebe a resposta de volta.")) {
                    val options = mutableListOf("" to t("Ninguém"))
                    options += bosses.map { b -> b.id to if (b.role.isEmpty()) b.name else "${b.name} · ${b.role}" }
                    if (boss.isNotEmpty() && bosses.none { it.id == boss }) options += boss to (store.agent(boss)?.name ?: t("Agente"))
                    FormPicker(t("Responde a"), boss, options, { boss = it })
                }
            }
            if (existing != null) {
                FormSection(footer = if (!existing.archived) t("Sai do time: as respostas em andamento param e as rotinas desligam. Dá pra trazer de volta.") else null) {
                    FormButton(if (existing.archived) t("Trazer de volta pro time") else t("Arquivar %@", existing.name), destructive = !existing.archived) { archiving = true }
                }
            }
        }
    }
    // Here, not at the bottom of a long form: a save that didn't go through has to be seen.
    error?.let { Notice(t("Não deu certo"), it, onDismiss = { error = null }) }
    if (picking) CharacterPicker(Theme.hex(color), avatar, { avatar = it }, onDismiss = { picking = false })
    if (archiving && existing != null) {
        val a = existing
        Confirm(
            title = if (a.archived) t("Trazer de volta pro time") else t("Arquivar %@", a.name),
            action = if (a.archived) t("Trazer de volta") else t("Arquivar"),
            destructive = !a.archived,
            onDismiss = { archiving = false },
            onConfirm = {
                store.launch {
                    try { store.archiveAgent(a.id, !a.archived); onDismiss() } catch (e: Refusal) { error = e.why }
                }
            },
        )
    }
}

private fun shownLimit(tokens: Double): String {
    val mi = Math.round(tokens / 1_000_000 * 10) / 10.0
    return DecimalFormat("0.#", DecimalFormatSymbols.getInstance(Locale.getDefault())).apply { isGroupingUsed = false }.format(mi)
}

/** The character as it'll look, alive, on a wash of its color; a brush to pick another. */
@Composable
private fun AgentPreview(avatar: JSON?, color: String, onClick: () -> Unit) {
    val tint = Theme.agent(color)
    val label = t("Toque pra escolher o personagem")
    Box(Modifier.size(130.dp)) {
        Box(Modifier.fillMaxSize().clip(CircleShape).background(Brush.verticalGradient(listOf(tint.copy(alpha = 0.35f), tint.copy(alpha = 0.1f)))), contentAlignment = Alignment.Center) {
            if (avatar != null) {
                key(Characters.id(avatar) + color) {
                    LiveAvatar(avatar.element, Theme.hex(color), modifier = Modifier.fillMaxSize().padding(14.dp))
                }
            } else {
                SimpleFace(tint, 70, 21)
            }
        }
        // Over the character: the whole circle picks (the character itself doesn't take the touch).
        Box(Modifier.fillMaxSize().clip(CircleShape).clickable(role = Role.Button, onClick = onClick).semantics { contentDescription = label })
        Box(
            Modifier.align(Alignment.BottomEnd).size(34.dp).background(Theme.bg, CircleShape).padding(3.dp).background(Theme.accent, CircleShape),
            contentAlignment = Alignment.Center,
        ) { Icon(Icons.Brush, null, tint = Color.White, modifier = Modifier.size(15.dp)) }
    }
}

/** Tucano's own face: two eyes on its color. */
@Composable
private fun SimpleFace(tint: Color, side: Int, corner: Int) {
    Box(Modifier.size(side.dp).background(tint, RoundedCornerShape(corner.dp)), contentAlignment = Alignment.Center) {
        val eyeW = side * 9 / 70
        val eyeH = side * 15 / 70
        Row(Modifier.offset(y = (-side * 3 / 70).dp), horizontalArrangement = Arrangement.spacedBy((side * 11 / 70).dp)) {
            repeat(2) { Box(Modifier.width(eyeW.dp).height(eyeH.dp).background(Color.White, RoundedCornerShape((side * 4 / 70).dp))) }
        }
    }
}

/** The characters, in the agent's color: tap one to take it. (CharacterPicker) */
@Composable
fun CharacterPicker(color: String, selected: JSON?, onSelect: (JSON?) -> Unit, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val haptics = rememberHaptics()
    val all = remember { Characters.all(context) }
    Sheet(onDismiss = onDismiss, title = t("Personagem"), cancel = null, confirm = t("Pronto"), onConfirm = onDismiss) {
        LazyVerticalGrid(
            columns = GridCells.Adaptive(92.dp),
            contentPadding = PaddingValues(16.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier.fillMaxWidth(),
        ) {
            item("none") { CharacterTile(null, color, selected) { haptics.selection(); onSelect(null) } }
            items(all, key = { Characters.id(it) ?: it.hashCode().toString() }) { def -> CharacterTile(def, color, selected) { haptics.selection(); onSelect(def) } }
        }
    }
}

@Composable
private fun CharacterTile(def: JSON?, color: String, selected: JSON?, onClick: () -> Unit) {
    val context = LocalContext.current
    val on = Characters.id(def) == Characters.id(selected)
    val shape = RoundedCornerShape(18.dp)
    val name = def?.let { Characters.name(it) } ?: t("Rosto simples")
    Column(
        Modifier.fillMaxWidth().clip(shape).background(if (on) Theme.accentSoft else Theme.panel)
            .border(if (on) 2.dp else 1.dp, if (on) Theme.accent else Theme.border, shape)
            .clickable(role = Role.RadioButton, onClick = onClick).semantics { this.selected = on }
            .padding(vertical = 10.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Box(Modifier.size(64.dp), contentAlignment = Alignment.Center) {
            if (def == null) {
                Icon(Icons.SentimentSatisfied, null, tint = Theme.text3, modifier = Modifier.size(40.dp))
            } else {
                val img = AvatarArt.image(context, def.element, color)
                if (img != null) Image(img.asImageBitmap(), null, contentScale = ContentScale.Fit, modifier = Modifier.fillMaxSize())
                else CircularProgressIndicator(color = Theme.text3, strokeWidth = 2.dp, modifier = Modifier.size(20.dp))
            }
        }
        Text(name, style = body(11), color = Theme.text2, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** An agent the Tuca proposes, as a card in its conversation: create it, or let it go. (DraftCard) */
@Composable
fun DraftCard(message: Message) {
    val draft = message.run?.agentDraft ?: return
    val store = LocalStore.current
    val haptics = rememberHaptics()
    var open by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val created = draft.agentId?.let { store.agent(it) }
    val replaced = store.timeline(message.conversationId).any { it.at > message.at && it.run?.agentDraft != null }
    val shape = RoundedCornerShape(20.dp)
    val access = draft.grants.mapNotNull { (id, level) ->
        if (level == "none") null
        else "${store.connectors.firstOrNull { it.id == id }?.name ?: t("conector")} (${if (level == "read_write") t("leitura e escrita") else t("leitura")})"
    }.joinToString(", ")

    fun create() {
        busy = true
        store.launch {
            try {
                val c = store.createFromDraft(message.id)
                if (c != null) {
                    haptics.success()
                    val task = draft.task
                    if (!task.isNullOrEmpty()) store.send(task, c)
                    store.go(Route.Chat(c))
                }
            } catch (e: Refusal) {
                error = e.why
            }
            busy = false
        }
    }

    Column(
        Modifier.fillMaxWidth().background(Theme.panel, shape).border(1.5.dp, Theme.accent.copy(alpha = 0.5f), shape).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            SimpleFace(Theme.agent(draft.color), 44, 13)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(draft.name, style = body(17, FontWeight.SemiBold), color = Theme.text)
                Text(draft.role.ifEmpty { t("Agente") }, style = body(15), color = Theme.text2)
            }
            Pill(t("proposta da Tuca"), Theme.accent)
        }
        Text(
            draft.instructions, style = body(16), color = Theme.text, maxLines = if (open) Int.MAX_VALUE else 4, overflow = TextOverflow.Ellipsis,
            modifier = Modifier.clickable { open = !open },
        )
        Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
            DraftLine(Icons.AutoAwesome, "${Models.label(draft.modelId)} · ${Models.efforts.firstOrNull { it.first == draft.effort }?.second ?: draft.effort}")
            DraftLine(Icons.Language, if (draft.web) t("Web ligada") else t("Sem web"))
            DraftLine(Icons.Extension, access.ifEmpty { t("Sem conectores") })
        }
        draft.reason?.takeIf { it.isNotEmpty() }?.let { Text(it, style = body(12), color = Theme.text3) }
        draft.task?.takeIf { it.isNotEmpty() }?.let { Text(t("Primeira tarefa: “%@”", it), style = body(12), color = Theme.text3) }
        error?.let { Text(it, style = body(12), color = Theme.danger) }
        when {
            draft.state == "created" -> Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.weight(1f)) { Pill(created?.let { t("%@ entrou no time", it.name) } ?: t("criado"), Theme.good) }
                if (created != null) {
                    Text(
                        t("Abrir conversa"), style = body(15, FontWeight.SemiBold), color = Theme.actionText,
                        modifier = Modifier.clip(CircleShape).clickable { store.launch { store.dm(created)?.let { store.go(Route.Chat(it)) } } }.padding(8.dp),
                    )
                }
            }
            draft.state == "dismissed" -> Pill(t("descartado"))
            replaced -> Text(t("Trocada por uma proposta mais nova."), style = body(12), color = Theme.text3)
            else -> Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                SoftButton(t("Descartar"), Modifier.weight(1f), enabled = !busy) { store.launch { store.dismissDraft(message.id) } }
                SoftButton(t("Criar %@", draft.name), Modifier.weight(1f), color = Theme.action, text = Color.White, enabled = !busy) { create() }
            }
        }
    }
}

@Composable
private fun DraftLine(icon: ImageVector, text: String) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Icon(icon, null, tint = Theme.text2, modifier = Modifier.size(14.dp))
        Text(text, style = body(12), color = Theme.text2)
    }
}
