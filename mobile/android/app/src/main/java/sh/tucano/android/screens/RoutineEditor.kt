package sh.tucano.android.screens

import android.app.TimePickerDialog
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import sh.tucano.android.app.LocalStore
import sh.tucano.android.app.Refusal
import sh.tucano.android.app.obj
import sh.tucano.android.ui.Confirm
import sh.tucano.android.ui.Icons
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.body
import sh.tucano.android.ui.t
import sh.tucano.core.JSON
import sh.tucano.core.Routine
import sh.tucano.core.RoutineClock
import java.text.DateFormat
import java.time.DayOfWeek
import java.time.format.TextStyle
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone

/** Everything the form changes, to compare with how it opened. */
private data class RoutineFields(
    val name: String, val agentId: String, val place: String, val prompt: String, val whenKind: String, val connectorId: String,
    val tool: String, val args: String, val enabled: Boolean, val once: Boolean, val time: Int, val days: Set<Int>, val every: Int,
)

/**
 * A routine, made or changed: who does it, where it posts, what it's asked, and when: at set
 * times, or when something new shows up in a connector. (RoutineEditor)
 */
@Composable
fun RoutineEditor(existing: Routine?, onDismiss: () -> Unit) {
    val store = LocalStore.current
    val context = LocalContext.current
    val haptics = rememberHaptics()

    var name by remember { mutableStateOf("") }
    var agentId by remember { mutableStateOf("") }
    var place by remember { mutableStateOf("") } // a channel's id, or "dm"
    var prompt by remember { mutableStateOf("") }
    var enabled by remember { mutableStateOf(true) }
    var whenKind by remember { mutableStateOf("time") } // time, poll
    var time by remember { mutableStateOf(9 * 60) } // minutes since midnight, on the phone's clock
    var days by remember { mutableStateOf(setOf(1, 2, 3, 4, 5)) }
    var once by remember { mutableStateOf(false) }
    var connectorId by remember { mutableStateOf("") }
    var tool by remember { mutableStateOf("") }
    var args by remember { mutableStateOf("{}") }
    var every by remember { mutableStateOf(5) }
    var check by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var deleting by remember { mutableStateOf(false) }
    var start by remember { mutableStateOf<RoutineFields?>(null) } // as it opened, to know what changed

    fun fields() = RoutineFields(name, agentId, place, prompt, whenKind, connectorId, tool, args, enabled, once, time, days, every)

    // The channels the chosen agent is in: a routine posts only where its agent is.
    val channels = store.conversations.filter { it.isChannel && agentId in it.members }.sortedBy { it.name }

    // The phone's offset from UTC, in minutes.
    val phoneOffset = TimeZone.getDefault().getOffset(System.currentTimeMillis()) / 60_000

    // The server's, read from a routine's next run: this one's, else any other on the clock. Null
    // when none says (no routine on the clock yet): the save finds out.
    fun serverOffset(): Int? {
        val clocked = (listOfNotNull(existing) + store.routines).filter { it.enabled && it.trigger == null }
        for (r in clocked) {
            val t = r.schedule?.obj?.get("time")?.plain ?: continue
            val at = r.nextAt ?: continue
            RoutineClock.serverOffset(t, at)?.let { return it }
        }
        return null
    }

    // As it opens.
    LaunchedEffect(Unit) {
        agentId = store.team.firstOrNull()?.id ?: ""
        place = "dm"
        val r = existing
        if (r != null) {
            name = r.name; agentId = r.agentId; prompt = r.prompt; enabled = r.enabled
            place = if (store.conversation(r.conversationId)?.isChannel == true) r.conversationId else "dm"
            r.schedule?.obj?.let { s ->
                var saved = days
                (s["days"] as? JSON.Array)?.let { d -> saved = d.value.mapNotNull { (it as? JSON.Number)?.value?.toInt() }.toSet() }
                val m = s["time"]?.plain?.let { RoutineClock.minutes(it) }
                if (m != null) {
                    // The server's clock, shown on the phone's.
                    val here = RoutineClock.shift(saved, m, phoneOffset - (serverOffset() ?: phoneOffset))
                    saved = here.days
                    time = here.minutes
                }
                days = saved
                once = s["once"] == JSON.Bool(true)
            }
            val tr = r.trigger?.obj
            if (tr != null && tr["kind"]?.plain == "poll") {
                whenKind = "poll"
                connectorId = tr["connectorId"]?.plain ?: ""
                tool = tr["tool"]?.plain ?: ""
                tr["everyMinutes"]?.plain?.toIntOrNull()?.let { every = it }
                tr["args"]?.let { args = it.encode() }
            }
        }
        start = fields()
    }

    val argsJSON: JSON? = runCatching { JSON.parse(args) }.getOrNull()?.takeIf { it is JSON.Object }
        ?: if (args.isBlank()) JSON.Object(emptyMap()) else null

    val trigger: JSON? = run {
        if (whenKind != "poll" || connectorId.isEmpty() || tool.isEmpty() || argsJSON == null) return@run null
        val t = mutableMapOf<String, JSON>()
        val old = existing?.trigger?.obj
        // Keeps what it already saw.
        if (old != null && old["kind"]?.plain == "poll" && old["connectorId"]?.plain == connectorId && old["tool"]?.plain == tool) t.putAll(old)
        t["kind"] = JSON.String("poll"); t["connectorId"] = JSON.String(connectorId); t["tool"] = JSON.String(tool); t["args"] = argsJSON
        t["everyMinutes"] = JSON.Number(every.toDouble())
        JSON.Object(t)
    }

    val canSave = name.isNotBlank() && agentId.isNotEmpty() && prompt.isNotBlank() && (if (whenKind == "time") days.isNotEmpty() else trigger != null)

    // The days and time as picked, on the server's clock (`offset` minutes from UTC).
    fun schedule(offset: Int): Map<String, JSON> {
        val there = RoutineClock.shift(days, time, offset - phoneOffset)
        val s = mutableMapOf<String, JSON>(
            "days" to JSON.Array(there.days.sorted().map { JSON.Number(it.toDouble()) }),
            "time" to JSON.String(RoutineClock.time(there.minutes)),
        )
        if (once) s["once"] = JSON.Bool(true)
        return s
    }

    fun save() {
        busy = true
        error = null
        store.launch {
            try {
                var conversation = place
                if (place == "dm") {
                    val r = existing
                    if (r != null && r.agentId == agentId && store.conversation(r.conversationId)?.isChannel != true) {
                        // Its own DM, kept: an admin changing someone else's routine doesn't move it to their own DM.
                        conversation = r.conversationId
                    } else {
                        val a = store.agent(agentId)
                        conversation = (a?.let { store.dm(it) }) ?: throw Refusal(t("Não consegui abrir a conversa com esse agente."))
                    }
                }
                val assumed = serverOffset() ?: phoneOffset
                val r = mutableMapOf<String, JSON>(
                    "name" to JSON.String(name.trim()), "agentId" to JSON.String(agentId), "conversationId" to JSON.String(conversation),
                    "prompt" to JSON.String(prompt), "enabled" to JSON.Bool(enabled), "schedule" to JSON.Object(schedule(assumed)),
                )
                existing?.id?.let { r["id"] = JSON.String(it) }
                if (whenKind == "poll") trigger?.let { r["trigger"] = it }
                else if (existing?.trigger?.obj?.get("kind")?.plain == "webhook") r["trigger"] = existing.trigger!! // a webhook stays as it was
                val back = store.request("saveRoutine", mapOf("routine" to JSON.Object(r)))?.obj
                // No routine said the server's clock before: this one's next run does. On another
                // clock, it goes again with the time moved, so it runs when it was picked here.
                val s = back?.get("schedule")?.obj
                val t = s?.get("time")?.plain
                val at = (back?.get("nextAt") as? JSON.Number)?.value
                val id = back?.get("id")?.plain
                if (r["trigger"] == null && t != null && at != null && id != null) {
                    val actual = RoutineClock.serverOffset(t, at)
                    if (actual != null && actual != assumed) {
                        r["id"] = JSON.String(id)
                        r["schedule"] = JSON.Object(schedule(actual))
                        store.saveRoutine(r)
                    }
                }
                haptics.success()
                busy = false
                onDismiss()
            } catch (e: Refusal) {
                busy = false
                error = e.why
            }
        }
    }

    fun test() {
        val tr = trigger ?: return
        check = t("Olhando…")
        store.launch { check = try { store.checkTrigger(tr) } catch (e: Refusal) { e.why } }
    }

    FormSheet(
        onDismiss = onDismiss,
        title = if (existing == null) t("Nova rotina") else t("Rotina"),
        dirty = start != null && fields() != start,
        busy = busy,
        confirm = t("Salvar"),
        confirmEnabled = canSave,
        onConfirm = { save() },
    ) {
        FormColumn {
            FormSection {
                FormField(name, { name = it }, t("Nome (ex.: Resumo da manhã)"), style = body(17, FontWeight.SemiBold))
                FormPicker(t("Quem faz"), agentId, store.team.map { it.id to it.name }, { id ->
                    agentId = id
                    if (place != "dm" && store.conversations.none { it.id == place && it.isChannel && id in it.members }) place = "dm"
                })
                FormPicker(t("Onde posta"), place, listOf("dm" to t("Conversa direta")) + channels.map { it.id to "# ${it.name}" }, { place = it })
            }
            FormSection(header = t("O que pedir")) {
                FormField(prompt, { prompt = it }, t("Ex.: Resuma os e-mails importantes de ontem."), singleLine = false, minLines = 4)
            }
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                FormSection(header = t("Quando"), background = Color.Transparent) {
                    SegmentedTrack(listOf(t("Em horários"), t("Quando algo acontecer")), if (whenKind == "time") 0 else 1, { whenKind = if (it == 0) "time" else "poll" })
                }
                FormSection(footer = if (whenKind == "poll") t("O Tucano olha o conector de tempos em tempos; cada item novo vira um pedido pro agente.") else null) {
                    if (whenKind == "time") {
                        FormRow(onClick = {
                            TimePickerDialog(context, { _, h, m -> time = h * 60 + m }, time / 60, time % 60, android.text.format.DateFormat.is24HourFormat(context)).show()
                        }) {
                            Text(t("Hora"), style = body(16), color = Theme.text, modifier = Modifier.weight(1f))
                            Text(
                                clock(time), style = body(16, FontWeight.Medium), color = Theme.text,
                                modifier = Modifier.background(Theme.chip, CircleShape).padding(horizontal = 12.dp, vertical = 6.dp),
                            )
                        }
                        Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            for (d in 0 until 7) {
                                val on = d in days
                                Box(
                                    Modifier.weight(1f).heightIn(min = 36.dp).clip(CircleShape).background(if (on) Theme.accent else Theme.bg)
                                        .clickable(role = Role.Checkbox) { haptics.selection(); days = if (on) days - d else days + d }
                                        .semantics { selected = on },
                                    contentAlignment = Alignment.Center,
                                ) { Text(dayName(d), style = body(15, FontWeight.SemiBold), color = if (on) Color.White else Theme.text2) }
                            }
                        }
                        FormToggle(t("Só uma vez"), once, { once = it })
                    } else {
                        FormPicker(t("Conector"), connectorId, listOf("" to t("Escolha")) + store.connectors.map { it.id to it.name }, { connectorId = it })
                        store.connectors.firstOrNull { it.id == connectorId }?.let { c ->
                            FormPicker(t("Ferramenta de leitura"), tool, listOf("" to t("Escolha")) + c.tools.filter { it.cls == "read" && it.enabled }.map { it.name to it.name }, { tool = it })
                        }
                        FormPicker(t("Olhar a cada"), every.toString(), listOf(1, 5, 15, 60).map { it.toString() to (if (it == 60) t("1 hora") else t("%lld min", it)) }, { every = it.toInt() })
                        Column(Modifier.padding(vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(t("Filtro (JSON)"), style = body(12), color = Theme.text3)
                            FormField(
                                args, { args = it }, "{\"label\": \"agente\"}", singleLine = false,
                                style = body(15).copy(fontFamily = FontFamily.Monospace), capitalization = KeyboardCapitalization.None, autoCorrect = false,
                            )
                            if (argsJSON == null) Text(t("JSON inválido: use um objeto, ex.: {\"state\": \"Todo\"}"), style = body(12), color = Theme.danger)
                        }
                        FormButton(t("Testar agora"), icon = Icons.Search, enabled = trigger != null) { test() }
                        check?.let { Text(it, style = body(12), color = Theme.text2, modifier = Modifier.padding(bottom = 10.dp)) }
                    }
                }
            }
            FormSection { FormToggle(t("Ligada"), enabled, { enabled = it }) }
            error?.let { FormError(it) }
            if (existing != null) FormSection { FormButton(t("Apagar rotina"), destructive = true) { deleting = true } }
        }
    }
    if (deleting && existing != null) {
        Confirm(
            title = t("Apagar %@?", name),
            action = t("Apagar"), destructive = true,
            onDismiss = { deleting = false },
            onConfirm = {
                store.launch {
                    try { store.removeRoutine(existing.id); onDismiss() } catch (e: Refusal) { error = e.why }
                }
            },
        )
    }
}

/** A day's letter, Sunday first, in the app's language. */
private fun dayName(d: Int): String =
    DayOfWeek.SUNDAY.plus(d.toLong()).getDisplayName(TextStyle.NARROW, Locale.getDefault())

/** Minutes since midnight as the phone shows a time. */
private fun clock(minutes: Int): String {
    val c = Calendar.getInstance().apply { set(Calendar.HOUR_OF_DAY, minutes / 60); set(Calendar.MINUTE, minutes % 60) }
    return DateFormat.getTimeInstance(DateFormat.SHORT, Locale.getDefault()).format(c.time)
}
