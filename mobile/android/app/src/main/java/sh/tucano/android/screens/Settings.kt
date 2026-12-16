package sh.tucano.android.screens

import android.app.TimePickerDialog
import android.text.format.DateFormat
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.PauseCircle
import androidx.compose.material.icons.rounded.Remove
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import sh.tucano.android.app.LocalNav
import sh.tucano.android.app.LocalStore
import sh.tucano.android.app.Route
import sh.tucano.android.app.js
import sh.tucano.android.app.jsNull
import sh.tucano.android.app.jsObj
import sh.tucano.android.app.num
import sh.tucano.android.app.obj
import sh.tucano.android.ui.Icons
import sh.tucano.android.ui.Screen
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.body
import sh.tucano.android.ui.t
import sh.tucano.core.JSON
import kotlin.math.roundToLong

/**
 * The Tucano's own settings (not this phone's): the workspace, pausing everything, quiet hours,
 * memory, the wiki, limits. Each change goes to the server as it's made. (SettingsScreen.swift)
 */
@Composable
fun SettingsScreen() {
    val store = LocalStore.current
    val nav = LocalNav.current
    val context = LocalContext.current
    val settings = store.settings.raw
    fun raw(k: String): String? = settings[k]?.plain
    fun number(k: String, d: Double): Double = settings[k]?.num ?: d
    fun bool(k: String, d: Boolean): Boolean = (settings[k] as? JSON.Bool)?.value ?: d
    fun patch(k: String, v: JSON) { store.launch { store.updateSettings(mapOf(k to v)) } }

    var name by rememberSaveable { mutableStateOf("") }
    var about by rememberSaveable { mutableStateOf("") }
    var quietFrom by rememberSaveable { mutableStateOf("22:00") }
    var quietTo by rememberSaveable { mutableStateOf("07:00") }
    var limitMi by rememberSaveable { mutableStateOf("20") }
    var loaded by rememberSaveable { mutableStateOf(false) }

    val quiet: Pair<String, String>? = settings["quietHours"]?.obj?.let { o ->
        val f = o["from"]?.plain
        val to = o["to"]?.plain
        if (f != null && to != null) f to to else null
    }
    fun quietJSON(from: String = quietFrom, to: String = quietTo): JSON = jsObj(mapOf("from" to js(from), "to" to js(to)))

    // It may arrive after the screen opens.
    LaunchedEffect(store.settings) {
        if (loaded || settings.isEmpty()) return@LaunchedEffect
        loaded = true
        name = raw("workspaceName") ?: ""
        about = raw("context") ?: ""
        limitMi = format((store.settings.defaultLimit / 1_000_000 * 10).roundToLong() / 10.0)
        quiet?.let { quietFrom = it.first; quietTo = it.second }
    }

    fun pickTime(current: String, set: (String) -> Unit) {
        val h = current.take(2).toIntOrNull() ?: 0
        val m = current.takeLast(2).toIntOrNull() ?: 0
        TimePickerDialog(context, { _, hh, mm -> set("%02d:%02d".format(hh, mm)) }, h, m, DateFormat.is24HourFormat(context)).show()
    }

    Screen(t("Configurações"), onBack = { nav.back() }) {
        YouList {
            youSection {
                YouToggle(
                    t("Pausar tudo"),
                    checked = bool("paused", false),
                    onChange = { patch("paused", JSON.Bool(it)) },
                    subtitle = t("Nenhum agente começa a trabalhar, nenhuma rotina roda."),
                    icon = Icons.PauseCircle,
                    iconTint = Theme.warn,
                )
            }
            youSection(header = t("Agentes"), footer = t("Quanto os agentes fazem por conta própria, e o que pede a sua aprovação antes.")) {
                YouLink(t("Autonomia"), autonomyLabel(raw("autonomy") ?: "normal")) { nav.open(Route.Autonomy) }
            }
            youSection(header = t("Seu espaço")) {
                YouField(t("Nome do espaço"), name, { name = it }, onDone = { patch("workspaceName", js(name)) })
                YouDivider()
                Text(t("Sobre você e o trabalho"), style = body(12), color = Theme.text3, modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 10.dp))
                YouField("", about, { about = it }, singleLine = false, minLines = 4)
                if (name != (raw("workspaceName") ?: "") || about != (raw("context") ?: "")) {
                    YouDivider()
                    YouRow(onClick = { patch("workspaceName", js(name)); patch("context", js(about)) }) {
                        Text(t("Salvar"), style = body(16, FontWeight.SemiBold), color = Theme.actionText)
                    }
                }
                YouDivider()
                YouPicker(t("Idioma do Tucano"), listOf("pt" to t("Português"), "en" to "English"), raw("language") ?: "pt") { patch("language", js(it)) }
            }
            youSection(footer = t("Rotinas e gatilhos esperam, e rodam quando o silêncio acaba.")) {
                YouToggle(t("Horário de silêncio"), checked = quiet != null, onChange = { on -> patch("quietHours", if (on) quietJSON() else jsNull) })
                if (quiet != null) {
                    YouDivider()
                    TimeRow(t("Das"), quietFrom) { pickTime(quietFrom) { v -> quietFrom = v; patch("quietHours", quietJSON(from = v)) } }
                    YouDivider()
                    TimeRow(t("Até"), quietTo) { pickTime(quietTo) { v -> quietTo = v; patch("quietHours", quietJSON(to = v)) } }
                }
            }
            youSection(header = t("Memória")) {
                YouPicker(
                    t("O que aprendem sobre você"),
                    listOf("approve" to t("Pergunta antes"), "auto" to t("Guarda sozinho"), "off" to t("Não guarda")),
                    raw("memoryLearning") ?: "approve",
                ) { patch("memoryLearning", js(it)) }
            }
            youSection(header = t("Wiki")) {
                YouToggle(t("O curador lê as conversas"), checked = bool("wikiCapture", true), onChange = { patch("wikiCapture", JSON.Bool(it)) })
                YouDivider()
                YouPicker(t("Mudar uma página"), listOf("approve" to t("Espera por mim"), "auto" to t("Entra direto")), raw("wikiEdits") ?: "approve") { patch("wikiEdits", js(it)) }
                YouDivider()
                YouPicker(t("Revisão da wiki"), listOf("weekly" to t("Toda semana"), "off" to t("Só quando eu pedir")), raw("wikiReview") ?: "off") { patch("wikiReview", js(it)) }
            }
            youSection(header = t("Limites")) {
                YouRow {
                    Text(t("Limite de um agente novo"), style = body(16), color = Theme.text, modifier = Modifier.weight(1f))
                    Box(Modifier.width(70.dp)) {
                        YouField(
                            "20", limitMi, { limitMi = it },
                            keyboard = KeyboardType.Decimal, imeAction = ImeAction.Done, align = TextAlign.End,
                            padding = PaddingValues(0.dp),
                            onDone = {
                                limitMi.replace(',', '.').toDoubleOrNull()?.let { patch("defaultLimit", js((it * 1_000_000).roundToLong().toDouble())) }
                            },
                        )
                    }
                    Text(t("mi"), style = body(16), color = Theme.text3)
                }
                YouDivider()
                val ttl = number("approvalTtlHours", 24.0)
                Stepper(t("Aprovação vence em %lld h", ttl.toLong()), ttl, 1.0..168.0) { patch("approvalTtlHours", js(it)) }
            }
        }
    }
}

/** A time of day, as the iPhone's DatePicker in a Form: the title, the time in a soft pill. */
@Composable
private fun TimeRow(title: String, value: String, onClick: () -> Unit) {
    YouRow(onClick = onClick) {
        Text(title, style = body(16), color = Theme.text, modifier = Modifier.weight(1f))
        Text(value, style = body(16, FontWeight.Medium), color = Theme.text, modifier = Modifier.clip(CircleShape).background(Theme.chip).padding(horizontal = 12.dp, vertical = 6.dp))
    }
}

/** A number one step at a time (the iPhone's Stepper): − and +. */
@Composable
private fun Stepper(title: String, value: Double, range: ClosedFloatingPointRange<Double>, onChange: (Double) -> Unit) {
    YouRow {
        Text(title, style = body(16), color = Theme.text, modifier = Modifier.weight(1f))
        Row(Modifier.clip(CircleShape).background(Theme.chip), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(0.dp)) {
            StepButton(Icons.Remove, t("Diminuir"), value > range.start) { onChange(maxOf(range.start, value - 1)) }
            StepButton(Icons.Add, t("Aumentar"), value < range.endInclusive) { onChange(minOf(range.endInclusive, value + 1)) }
        }
    }
}

@Composable
private fun StepButton(icon: androidx.compose.ui.graphics.vector.ImageVector, label: String, enabled: Boolean, onClick: () -> Unit) {
    Box(
        Modifier.size(width = 46.dp, height = 34.dp).clickable(enabled = enabled, role = Role.Button, onClick = onClick).semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) { Icon(icon, null, tint = if (enabled) Theme.text else Theme.text3, modifier = Modifier.size(18.dp)) }
}

/** The autonomy levels, as the computer says them (Autonomy.label). */
private fun autonomyLabel(l: String): String = when (l) {
    "careful" -> t("Cuidadoso")
    "normal" -> t("Normal")
    "free" -> t("Sem travas")
    else -> l
}

/** 20.0 as "20", 12.5 as "12.5". */
private fun format(d: Double): String = if (d == Math.floor(d)) d.toLong().toString() else d.toString()
