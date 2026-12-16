package sh.tucano.android.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import sh.tucano.android.app.LocalNav
import sh.tucano.android.app.LocalStore
import sh.tucano.android.app.Refusal
import sh.tucano.android.app.Route
import sh.tucano.android.app.Store
import sh.tucano.android.app.obj
import sh.tucano.android.ui.Confirm
import sh.tucano.android.ui.Icons
import sh.tucano.android.ui.Screen
import sh.tucano.android.ui.Theme
import sh.tucano.android.ui.body
import sh.tucano.android.ui.t
import sh.tucano.core.Agent
import sh.tucano.core.JSON

/**
 * Where an agent's (or every agent's) autonomy stands, read from the store as it is now: a level,
 * the guard against text from outside, a rule per kind of action. (The state of AutonomyScreen.)
 */
private class AutonomyState(private val store: Store, val agentId: String?) {
    val agent: Agent? = agentId?.let { store.agent(it) }
    private val settings: Map<String, JSON> = store.settings.raw
    private val own: Map<String, JSON> = if (agentId == null) settings else (agent?.raw ?: emptyMap())
    val readOnly: Boolean = !store.isAdmin

    val globalLevel: String = settings["autonomy"]?.plain ?: "normal"
    val level: String? = own["autonomy"]?.plain // the agent's own, or Settings'
    val effective: String = level ?: globalLevel
    val guardOn: Boolean = (own["outsideGuard"] as? JSON.Bool)?.value
        ?: (if (agentId != null) (settings["outsideGuard"] as? JSON.Bool)?.value else null)
        ?: true
    val rules: Map<String, String> = own["actionRules"]?.obj?.mapNotNull { (k, v) -> v.plain?.let { k to it } }?.toMap() ?: emptyMap()
    private val globalRules: Map<String, String> = settings["actionRules"]?.obj?.mapNotNull { (k, v) -> v.plain?.let { k to it } }?.toMap() ?: emptyMap()

    /** What a kind does when its own rule says nothing (the app's actionMode, without the agent's own rule). */
    fun fallback(kind: String): String? {
        if (agentId == null) return Autonomy.levelMode(globalLevel)
        if (level != null && level != "normal") return Autonomy.levelMode(level)
        return globalRules[kind] ?: (if (level == null) Autonomy.levelMode(globalLevel) else null)
    }

    fun patch(key: String, value: JSON) {
        if (readOnly) return
        if (agentId == null) { store.launch { store.updateSettings(mapOf(key to value)) }; return }
        val a = agent ?: return
        val r = a.raw.toMutableMap()
        if (value == JSON.Null) r.remove(key) else r[key] = value
        val channels = store.conversations.filter { it.isChannel && a.id in it.members }.map { it.id }
        store.launch {
            try { store.saveAgent(r, channels) } catch (e: Refusal) { store.problem = e.why }
        }
    }

    fun set(l: String?) = patch("autonomy", l?.let { JSON.String(it) } ?: JSON.Null)
}

/**
 * How far agents go on their own, as on the computer (src/shared/actions.ts in the app): a level,
 * the guard against text from outside, and a rule per kind of action. For every agent (Settings),
 * or for one, where "Padrão" follows Settings; plus, for one agent, the tools approved for good. (AutonomyScreen)
 */
@Composable
fun AutonomyScreen(agentId: String? = null, onBack: (() -> Unit)? = null) {
    val store = LocalStore.current
    val nav = LocalNav.current
    val s = AutonomyState(store, agentId)
    // The level waiting on the "no guardrails" yes (its level inside: null is Padrão).
    var confirmingFree by remember { mutableStateOf<Pending?>(null) }

    Screen(t("Autonomia"), onBack = onBack ?: { nav.back(); Unit }) {
        FormColumn {
            val footer = listOfNotNull(
                Autonomy.hint(s.effective),
                if (agentId != null && s.level == null) t("“Padrão” segue Configurações: %@.", Autonomy.label(s.globalLevel).lowercase()) else null,
            ).joinToString("\n")
            FormSection(
                header = if (agentId == null) t("Todos os agentes") else t("Quanto %@ faz por conta própria", s.agent?.name ?: ""),
                footer = footer,
            ) {
                val levels: List<String?> = (if (agentId != null) listOf<String?>(null) else emptyList()) + Autonomy.levels
                for (l in levels) {
                    val on = if (agentId == null) s.effective == l else s.level == l
                    FormRow(
                        Modifier.semantics(mergeDescendants = true) { selected = on },
                        minHeight = 52.dp,
                        onClick = {
                            if (!on && !s.readOnly) {
                                // Going to "Sem travas" asks first, as on the computer.
                                if ((l ?: s.globalLevel) == "free" && s.effective != "free") confirmingFree = Pending(l) else s.set(l)
                            }
                        },
                    ) {
                        Column(Modifier.weight(1f).padding(vertical = 6.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(l?.let { Autonomy.label(it) } ?: t("Padrão"), style = body(16), color = Theme.text)
                            if (l != null) Text(Autonomy.short(l), style = body(12), color = Theme.text3)
                        }
                        if (on) Icon(Icons.Check, null, tint = Theme.actionText, modifier = Modifier.size(20.dp))
                    }
                }
            }
            FormSection(footer = t("Um e-mail, uma página ou uma issue podem trazer instruções escritas por outra pessoa. Com isso ligado, depois de ler algo assim, enviar, publicar, pagar, apagar e clicar no que é arriscado pedem sua aprovação, mesmo onde uma regra deixa fazer sozinho.")) {
                FormToggle(t("Depois de ler algo de fora, pedir antes do que não tem volta"), s.guardOn, { s.patch("outsideGuard", JSON.Bool(it)) }, enabled = !s.readOnly)
            }
            FormSection(footer = t("Commit, push, apagar, enviar, publicar, pagar…: cada um pode pedir antes, ser feito sozinho ou nunca.")) {
                FormRow(onClick = { nav.open(Route.ActionRules(agentId)) }) {
                    Text(t("Ajustar ação por ação"), style = body(16), color = Theme.text, modifier = Modifier.weight(1f))
                    Text(if (s.rules.isEmpty()) t("pelo nível") else t("%lld ajustadas", s.rules.size), style = body(16), color = Theme.text2)
                    Icon(androidx.compose.material.icons.Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = Theme.text3, modifier = Modifier.size(20.dp))
                }
            }
            s.agent?.let { AlwaysAllowed(it) }
        }
    }
    confirmingFree?.let { p ->
        Confirm(
            title = t("Deixar agir sem travas?"),
            message = t("Envia, apaga, publica, paga e clica sem te perguntar. Continua pedindo o que você marcou como alto risco e, com a proteção ligada, o que vai pra fora depois de ler algo de fora. Tudo fica nos passos de cada resposta."),
            action = t("Sem travas"), destructive = true,
            onDismiss = { confirmingFree = null },
            onConfirm = { s.set(p.level) },
        )
    }
}

private data class Pending(val level: String?)

/** One row per action that matters, each with what the agent does about it; "Pelo nível" clears the row. (ActionRulesScreen) */
@Composable
fun ActionRulesScreen(agentId: String?) {
    val store = LocalStore.current
    val nav = LocalNav.current
    val s = AutonomyState(store, agentId)
    var rules by remember { mutableStateOf(s.rules) }
    val modes = listOf("default" to t("Pelo nível"), "ask" to t("Pede aprovação"), "auto" to t("Faz sozinho"), "off" to t("Nunca"))

    fun byLevel(kind: String): String {
        s.fallback(kind)?.let { return Autonomy.mode(it).lowercase() }
        return if (kind == "browser" || kind == "apps") Autonomy.mode("ask").lowercase() else t("pede só se a ferramenta for sensível")
    }

    Screen(t("Ação por ação"), onBack = { nav.back() }) {
        FormColumn {
            for (k in Autonomy.kinds) {
                FormSection(footer = if (rules[k.id] == null) "${k.hint} · ${t("pelo nível")}: ${byLevel(k.id)}" else k.hint) {
                    FormPicker(k.label, rules[k.id] ?: "default", modes, { m ->
                        rules = if (m == "default") rules - k.id else rules + (k.id to m)
                        s.patch("actionRules", JSON.Object(rules.mapValues { JSON.String(it.value) }))
                    }, enabled = !s.readOnly)
                }
            }
        }
    }
}

/** The sensitive tools approved for good from an approval ("Sempre permitir"): each can go back to asking. (AlwaysAllowed) */
@Composable
fun AlwaysAllowed(agent: Agent) {
    val store = LocalStore.current
    val list = (agent.raw["autoApprove"] as? JSON.Array)?.value?.mapNotNull { it.plain } ?: emptyList()

    fun revoke(rule: String) {
        val r = agent.raw.toMutableMap()
        r["autoApprove"] = JSON.Array(list.filter { it != rule }.map { JSON.String(it) })
        val channels = store.conversations.filter { it.isChannel && agent.id in it.members }.map { it.id }
        store.launch {
            try { store.saveAgent(r, channels) } catch (e: Refusal) { store.problem = e.why }
        }
    }

    FormSection(header = t("Sempre permitido, sem pedir")) {
        if (list.isEmpty()) {
            Text(t("Nada. Quando você aprova com “Sempre permitir”, a ferramenta aparece aqui."), style = body(15), color = Theme.text3, modifier = Modifier.padding(vertical = 12.dp))
        }
        for (rule in list) {
            val parts = rule.split(":", limit = 2)
            Row(Modifier.fillMaxWidth().heightIn(min = 52.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f).padding(vertical = 6.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text((if (parts.size > 1) parts[1] else rule).replace("_", " "), style = body(15, FontWeight.Medium), color = Theme.text)
                    Text(store.connectors.firstOrNull { it.id == parts.first() }?.name ?: t("conector"), style = body(12), color = Theme.text3)
                }
                if (store.isAdmin) SmallButton(t("Voltar a pedir"), tint = Theme.text2) { revoke(rule) }
            }
        }
    }
}

/** The words, as the computer says them (src/shared/actions.ts). */
internal object Autonomy {
    val levels = listOf("careful", "normal", "free")

    fun label(l: String): String = when (l) {
        "careful" -> t("Cuidadoso")
        "normal" -> t("Normal")
        "free" -> t("Sem travas")
        else -> l
    }

    fun short(l: String): String = when (l) {
        "careful" -> t("Pede antes de qualquer mudança")
        "normal" -> t("Pede antes do que é sensível")
        "free" -> t("Faz tudo sozinho")
        else -> ""
    }

    fun hint(l: String): String = when (l) {
        "careful" -> t("Pede aprovação antes de qualquer coisa que mude algo: escrever num conector, commit, push, um clique arriscado.")
        "normal" -> t("Lê e escreve sozinho; pede antes do que é sensível: enviar, apagar, publicar, pagar, um clique arriscado.")
        "free" -> t("Faz tudo sozinho, sem pedir. O que você marcou como alto risco ainda pede.")
        else -> ""
    }

    fun levelMode(l: String): String? = if (l == "careful") "ask" else if (l == "free") "auto" else null

    fun mode(m: String): String = when (m) {
        "ask" -> t("Pede aprovação")
        "auto" -> t("Faz sozinho")
        "off" -> t("Nunca")
        else -> m
    }

    data class Kind(val id: String, val label: String, val hint: String)

    val kinds: List<Kind>
        get() = listOf(
            Kind("commit", t("Fazer commit"), "git commit"),
            Kind("push", t("Subir commits (push)"), "git push"),
            Kind("pr", t("Abrir pull request"), t("gh pr create, criar PR num conector")),
            Kind("merge", t("Fazer merge"), t("git merge, gh pr merge, merge num conector")),
            Kind("delete", t("Apagar"), t("rm -r, apagar branch, git reset --hard, apagar num conector")),
            Kind("send", t("Enviar mensagem"), t("e-mail, Slack, comentário: num conector")),
            Kind("publish", t("Publicar ou colocar no ar"), t("npm publish, deploy, release")),
            Kind("pay", t("Pagar ou transferir"), t("pagamento, transferência, reembolso: num conector")),
            Kind("browser", t("Clique arriscado no navegador"), t("enviar, comprar, confirmar, um botão sem nome: no navegador do agente")),
            Kind("apps", t("Ação arriscada nos apps"), t("enviar, apagar, confirmar: nos apps do computador")),
        )
}
