package sh.tucano.android.ui

import androidx.compose.ui.graphics.Color
import sh.tucano.android.app.Store
import sh.tucano.core.Agent
import sh.tucano.core.Run
import java.net.URI
import java.text.Normalizer

// What an agent is up to, in a word (the conversation list, the team's cards, its page), and the
// small things a conversation shows around a reply: what the run did, the sites it cites, the
// first hello of a conversation that hasn't started. (Presence.swift)

/** Where an agent is: working (and if on the web), waiting on you, or free. */
sealed class Presence {
    data class Working(val searching: Boolean) : Presence()
    data object Waiting : Presence()
    data object Free : Presence()

    val isWorking: Boolean get() = this is Working

    /** "Pesquisando agora", "Esperando você", "Livre": a card's status line. */
    val line: String
        get() = when (this) {
            is Working -> if (searching) t("Pesquisando agora") else t("Trabalhando agora")
            Waiting -> t("Esperando você")
            Free -> t("Livre")
        }
}

object Activity {
    /** The labels the server gives a step that read a site or searched the web, in both languages it speaks. */
    fun isRead(label: String): Boolean {
        val l = label.lowercase()
        return listOf("leu uma página", "leu a página", "read a page", "read the page").any { l.startsWith(it) }
    }

    fun isSearch(label: String): Boolean {
        val l = label.lowercase()
        return l.startsWith("pesquisou na web") || l.startsWith("searched the web")
    }

    private fun isThinking(label: String): Boolean {
        val l = label.lowercase()
        return l.startsWith("pensa") || l.startsWith("pensou") || l.startsWith("think") || l.startsWith("thought")
    }

    /** On the web lately: one of its last few steps searched or read a page. */
    fun searching(run: Run?): Boolean = run?.steps?.takeLast(3)?.any { isRead(it.label) || isSearch(it.label) } == true

    /** What it's doing, as a list says it: "pesquisando…", "pensando…", "trabalhando…". */
    fun word(run: Run?): String {
        if (searching(run)) return t("pesquisando…")
        val current = run?.steps?.lastOrNull { it.status == "running" } ?: run?.steps?.lastOrNull()
        if (current == null || isThinking(current.label)) return t("pensando…")
        return t("trabalhando…")
    }

    /** A finished run in a few words: "Leu 12 sites em 48 s", "Pesquisou na web em 9 s", "3 passos em 20 s". */
    fun summary(run: Run): String {
        val took = run.receipt?.let { When.duration(it.ms) }
        val pages = run.steps.count { isRead(it.label) }
        if (pages > 0) {
            if (took != null) return if (pages == 1) t("Leu 1 site em %@", took) else t("Leu %lld sites em %@", pages, took)
            return if (pages == 1) t("Leu 1 site") else t("Leu %lld sites", pages)
        }
        if (run.steps.any { isSearch(it.label) }) return took?.let { t("Pesquisou na web em %@", it) } ?: t("Pesquisou na web")
        val n = run.steps.size
        if (took != null) return if (n == 1) t("1 passo em %@", took) else t("%lld passos em %@", n, took)
        return if (n == 1) t("1 passo") else t("%lld passos", n)
    }
}

/** Something of this agent's waits on this person: an approval, a question. */
fun Store.waitsOnMe(agentId: String): Boolean =
    pendingApprovals.any { it.agentId == agentId } || asked.any { it.agentId == agentId } || questions.any { it.author.agentId == agentId }

/** The reply it's writing now, if it is. */
fun Store.activeRun(agentId: String): Run? = working.firstOrNull { it.author.agentId == agentId }?.run

fun Store.presence(agentId: String): Presence {
    activeRun(agentId)?.let { return Presence.Working(Activity.searching(it)) }
    return if (waitsOnMe(agentId)) Presence.Waiting else Presence.Free
}

/** "a Lia", "o Theo": read from the role (Pesquisadora, Redator) or else the name. */
val Agent.feminine: Boolean
    get() {
        val first = role.split(" ").firstOrNull()?.lowercase() ?: ""
        if (first.endsWith("ora")) return true
        if (first.endsWith("or") || first.endsWith("ro")) return false
        return name.lowercase().endsWith("a")
    }

internal fun folded(s: String): String = Normalizer.normalize(s, Normalizer.Form.NFD).replace(Regex("\\p{M}"), "").lowercase()

/** The first hello of an agent, in a conversation that hasn't started: what it does, from its role. */
object Greeting {
    fun line(agent: Agent, you: String?): String {
        val what = offer(agent)
        return if (!you.isNullOrEmpty()) t("Oi, %@! %@", you, what) else t("Oi! %@", what)
    }

    private fun offer(agent: Agent): String {
        if (agent.kind == "tuca") return t("Me conte que agente faria falta no seu time e eu monto com você.")
        val words = folded("${agent.role} ${agent.name}")
        fun has(keys: List<String>) = keys.any { words.contains(it) }
        if (has(listOf("pesquis", "research", "analis", "estud"))) return t("Me peça uma pesquisa e eu volto com um resumo e as fontes.")
        if (has(listOf("redat", "escrev", "writ", "copy", "conteud", "content", "marketing"))) return t("Me passe o assunto e eu escrevo o texto pra você.")
        if (has(listOf("organiz", "planej", "plan", "agenda", "projet", "project"))) return t("Me conte o que precisa organizar e eu monto o plano.")
        if (has(listOf("atend", "client", "support", "suporte", "custom"))) return t("Me mande a mensagem do cliente e eu preparo a resposta.")
        if (has(listOf("planilh", "dado", "data", "financ", "sheet"))) return t("Me mande a planilha e eu faço as contas e o resumo.")
        return t("Me diga no que posso ajudar hoje.")
    }
}

/** The sites a reply cites: one link per site, in the order they appear. */
object Sources {
    private val url = Regex("""https?://[^\s<>()\[\]"'`]+""")

    fun links(text: String): List<URI> {
        if (!text.contains("http")) return emptyList()
        val seen = HashSet<String>()
        return url.findAll(text).mapNotNull { m ->
            val raw = m.value.trimEnd('.', ',', ';', ':', '!', '?', '*', '_')
            val u = runCatching { URI(raw) }.getOrNull() ?: return@mapNotNull null
            val host = u.host?.lowercase() ?: return@mapNotNull null
            if (seen.add(host)) u else null
        }.toList()
    }

    /** "atlas.com.br", without the www. */
    fun site(u: URI): String {
        val host = u.host ?: u.toString()
        return if (host.startsWith("www.")) host.drop(4) else host
    }

    /** A color of the eight, the same for a site every time: its dot. */
    fun color(u: URI): Color {
        val names = listOf("sky", "green", "violet", "amber", "teal", "rose", "indigo", "graphite")
        val sum = site(u).sumOf { it.code }
        return Theme.agent(names[sum % names.size])
    }
}

/** What to ask an agent, for someone who doesn't know yet: a few examples from its role. (Suggestions.swift) */
object Suggestions {
    fun examples(agent: Agent): List<String> {
        val words = folded("${agent.role} ${agent.name}")
        fun has(keys: List<String>) = keys.any { words.contains(it) }
        if (has(listOf("pesquis", "research", "analis", "estud"))) return listOf(t("Quais concorrentes lançaram algo esse mês?"), t("Resume esse PDF em 5 tópicos"))
        if (has(listOf("redat", "escrev", "writ", "copy", "conteud", "content", "marketing"))) return listOf(t("Escreve um e-mail convidando o time pra reunião de sexta"), t("Transforma isso num post curto"))
        if (has(listOf("organiz", "planej", "plan", "agenda", "projet", "project"))) return listOf(t("Organiza minha semana"), t("Monta um checklist pra lançar o app"))
        if (has(listOf("atend", "client", "support", "suporte", "custom"))) return listOf(t("Responde esse cliente com educação"), t("Quais dúvidas mais aparecem esta semana?"))
        if (has(listOf("planilh", "dado", "data", "financ", "sheet"))) return listOf(t("Soma as vendas por mês nessa planilha"), t("Qual produto mais cresceu?"))
        return listOf(t("O que você consegue fazer por mim?"), t("Me ajuda com uma tarefa de hoje"))
    }
}
