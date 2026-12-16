package sh.tucano.core

import kotlinx.serialization.DeserializationStrategy
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import java.time.Instant
import java.util.UUID

// What the server's core sends, as its own page reads it (src/shared/types.ts). Read leniently:
// a field the app doesn't know is skipped, one that's missing takes a default, so a newer server
// doesn't break an older app.

sealed class JSON {
    data class String(val value: kotlin.String) : JSON()
    data class Number(val value: Double) : JSON() {
        constructor(value: Int) : this(value.toDouble())
        constructor(value: Long) : this(value.toDouble())
    }
    data class Bool(val value: Boolean) : JSON()
    data class Array(val value: List<JSON>) : JSON()
    data class Object(val value: Map<kotlin.String, JSON>) : JSON()
    data object Null : JSON()

    /** A short, readable form: what an approval's argument says. */
    val plain: kotlin.String?
        get() = when (this) {
            is String -> value
            is Number -> if (value % 1.0 == 0.0 && !value.isInfinite()) value.toLong().toString() else value.toString()
            is Bool -> if (value) L.t("sim") else L.t("não")
            is Array -> {
                val parts = value.mapNotNull { it.plain }
                if (parts.size == value.size) parts.joinToString(", ") else null
            }
            else -> null
        }

    /** This value as one of the app's types. Throws DecodingError. */
    fun <T> decode(type: Decodable<T>): T = type.decode(this)

    /** This value as a type of kotlinx.serialization (unknown keys ignored). */
    fun <T> decode(type: DeserializationStrategy<T>): T =
        try { lenient.decodeFromJsonElement(type, element) } catch (e: IllegalArgumentException) { throw DecodingError(e.message ?: "can't decode") }

    /** As kotlinx.serialization's tree. */
    val element: JsonElement
        get() = when (this) {
            is String -> JsonPrimitive(value)
            is Number -> if (value % 1.0 == 0.0 && kotlin.math.abs(value) < 9.007199254740992E15) JsonPrimitive(value.toLong()) else JsonPrimitive(value)
            is Bool -> JsonPrimitive(value)
            is Array -> JsonArray(value.map { it.element })
            is Object -> JsonObject(value.mapValues { it.value.element })
            Null -> JsonNull
        }

    /** As JSON text. */
    fun encode(): kotlin.String = element.toString()

    companion object : Decodable<JSON> {
        override fun decode(json: JSON): JSON = json

        /** JSON text as a value. Throws kotlinx.serialization's SerializationException when it isn't JSON. */
        fun parse(text: kotlin.String): JSON = from(Json.parseToJsonElement(text))
        fun parse(bytes: ByteArray): JSON = parse(bytes.decodeToString())

        fun from(element: JsonElement): JSON = when (element) {
            JsonNull -> Null
            is JsonPrimitive -> when {
                element.isString -> String(element.content)
                element.booleanOrNull != null -> Bool(element.booleanOrNull!!)
                else -> element.content.toDoubleOrNull()?.let { Number(it) } ?: String(element.content)
            }
            is JsonArray -> Array(element.map { from(it) })
            is JsonObject -> Object(element.mapValues { from(it.value) })
        }

        private val lenient = Json { ignoreUnknownKeys = true; coerceInputValues = true; explicitNulls = false }
    }
}

/** A value that can't be read as the type asked for. */
class DecodingError(message: String) : Exception(message)

/**
 * A type the app reads from JSON, as Swift's Decodable: each model's companion is one, so
 * `json.decode(Agent)`, `json.decode(Message.list)`, `link.call("wiki", type = WikiIndex)`.
 */
fun interface Decodable<T> {
    fun decode(json: JSON): T

    companion object {
        val string: Decodable<String> = Decodable { (it as? JSON.String)?.value ?: throw DecodingError("not a string") }
        val double: Decodable<Double> = Decodable { (it as? JSON.Number)?.value ?: throw DecodingError("not a number") }
        val int: Decodable<Int> = Decodable {
            val n = (it as? JSON.Number)?.value ?: throw DecodingError("not a number")
            if (n % 1.0 != 0.0 || n < Int.MIN_VALUE || n > Int.MAX_VALUE) throw DecodingError("not an integer")
            n.toInt()
        }
        val bool: Decodable<Boolean> = Decodable { (it as? JSON.Bool)?.value ?: throw DecodingError("not a bool") }
    }
}

/** A list of these: `[Message]`. */
val <T> Decodable<T>.list: Decodable<List<T>>
    get() = Decodable { json -> ((json as? JSON.Array) ?: throw DecodingError("not an array")).value.map { this@list.decode(it) } }

/** A dictionary of these: `[String: JSON]`. */
val <T> Decodable<T>.dict: Decodable<Map<String, T>>
    get() = Decodable { json -> ((json as? JSON.Object) ?: throw DecodingError("not an object")).value.mapValues { this@dict.decode(it.value) } }

/**
 * An object's fields, read as Swift reads them. `value`/`maybe`: a field that's missing, null or of
 * another type takes the default (the custom decoders). `strict`: as Swift's synthesized Decodable,
 * an optional that's there must be of its type, and `need` must be there.
 */
internal class Keyed(val o: Map<String, JSON>, private val strict: Boolean = false) {
    fun <T> need(k: String, d: Decodable<T>): T {
        val v = o[k]
        if (v == null || v == JSON.Null) throw DecodingError("no $k")
        return d.decode(v)
    }

    fun <T : Any> maybe(k: String, d: Decodable<T>): T? {
        val v = o[k]
        if (v == null || v == JSON.Null) return null
        if (strict) return d.decode(v)
        return try { d.decode(v) } catch (e: DecodingError) { null }
    }

    fun <T : Any> value(k: String, fallback: T, d: Decodable<T>): T = maybe(k, d) ?: fallback

    fun str(k: String, f: String) = value(k, f, Decodable.string)
    fun str(k: String): String? = maybe(k, Decodable.string)
    fun dbl(k: String, f: Double) = value(k, f, Decodable.double)
    fun dbl(k: String): Double? = maybe(k, Decodable.double)
    fun int(k: String, f: Int) = value(k, f, Decodable.int)
    fun int(k: String): Int? = maybe(k, Decodable.int)
    fun bool(k: String, f: Boolean) = value(k, f, Decodable.bool)
    fun bool(k: String): Boolean? = maybe(k, Decodable.bool)
    fun strs(k: String): List<String> = value(k, emptyList(), Decodable.string.list)
}

internal fun JSON.keyed(strict: Boolean = false): Keyed =
    Keyed((this as? JSON.Object)?.value ?: throw DecodingError("not an object"), strict)

data class Agent(
    val id: String,
    val name: String = "",
    val handle: String = name.lowercase(),
    val role: String = "",
    val color: String = "graphite",
    val customColor: String? = null,
    val picture: String? = null,
    val modelId: String = "",
    val limit: Double = 0.0,
    val used: Double = 0.0,
    val archived: Boolean = false,
    val computer: Boolean = false,
    val computerKind: String? = null,
    val browser: Boolean = false,
    val kind: String? = null,
    val reportsTo: String? = null, // the agent it answers to (Org.kt): that one hands it work
    val sectorName: String? = null, // on a sector's head: the sector's name; unset: "Setor de <name>"
    val sectorDoes: String? = null, // on a sector's head: what the sector solves, in a line, read by the other heads
    val entry: Boolean = false, // the person chose it as an entry point (Org.entries): over the sectors, in none
    val avatar: JSON? = null, // a drawn character (open-bot-avatar), as its page draws it
    /** Everything the server sent, kept so a save sends back the fields the app doesn't show. */
    val raw: Map<String, JSON> = emptyMap(),
) {
    /** The color as the drawn character takes it (#rrggbb), as the desktop does (ui.tsx HEX). */
    val hexColor: String
        get() {
            if (customColor != null && customColor.startsWith("#")) return customColor
            return mapOf(
                "sky" to "#3b9eea", "indigo" to "#5b6cf0", "violet" to "#8b5cf6", "rose" to "#e5557a",
                "amber" to "#e3a008", "green" to "#22a35a", "teal" to "#14a3a3", "graphite" to "#5d6470",
            )[color] ?: "#5d6470"
        }

    /** The Tuca (who builds agents) isn't one of the team. */
    val isTeam: Boolean get() = kind != "tuca" && !archived

    companion object : Decodable<Agent> {
        override fun decode(json: JSON): Agent {
            val c = json.keyed()
            return Agent(
                id = c.need("id", Decodable.string),
                name = c.str("name", ""),
                handle = c.str("handle", ""),
                role = c.str("role", ""),
                color = c.str("color", "graphite"),
                customColor = c.str("customColor"),
                picture = c.str("picture"),
                modelId = c.str("modelId", ""),
                limit = c.dbl("limit", 0.0),
                used = c.dbl("used", 0.0),
                archived = c.bool("archived", false),
                computer = c.bool("computer", false),
                computerKind = c.str("computerKind"),
                browser = c.bool("browser", false),
                kind = c.str("kind"),
                reportsTo = c.str("reportsTo"),
                sectorName = c.str("sectorName"),
                sectorDoes = c.str("sectorDoes"),
                entry = c.bool("entry", false),
                avatar = c.maybe("avatar", JSON),
                raw = c.o,
            )
        }
    }
}

data class Conversation(
    val id: String,
    val kind: String = "channel", // channel | dm
    val name: String = "", // channel name, or the agent's id for a DM
    val topic: String? = null,
    val members: List<String> = emptyList(),
    val unread: Int = 0,
    val summary: String? = null, // what it covered before its recent messages
    val owner: String? = null, // a DM's person: only they read it
    val createdBy: String? = null, // a channel's maker
) {
    val isChannel: Boolean get() = kind == "channel"

    companion object : Decodable<Conversation> {
        override fun decode(json: JSON): Conversation {
            val c = json.keyed()
            return Conversation(
                id = c.need("id", Decodable.string),
                kind = c.str("kind", "channel"),
                name = c.str("name", ""),
                topic = c.str("topic"),
                members = c.strs("members"),
                unread = c.int("unread", 0),
                summary = c.str("summary"),
                owner = c.str("owner"),
                createdBy = c.str("createdBy"),
            )
        }
    }
}

/**
 * Who wrote a message. `Person` is someone of the Tucano (src/shared/types.ts Author); `Me` is how
 * a server from before people (Tucano 0.2.14 and older) says it was its one person.
 */
sealed class Author {
    data object Me : Author()
    data object System : Author()
    data class Agent(val id: String) : Author()
    data class Routine(val id: String) : Author()
    data class Person(val id: String) : Author()

    val agentId: String? get() = (this as? Agent)?.id
    val personId: String? get() = (this as? Person)?.id
    /** A person wrote it (me, or someone else of the team), not an agent, a routine or the app. */
    val isHuman: Boolean get() = this is Me || this is Person

    companion object : Decodable<Author> {
        override fun decode(json: JSON): Author {
            val c = json.keyed()
            return when (c.str("kind", "system")) {
                "me" -> Me
                "agent" -> Agent(c.str("id", ""))
                "routine" -> Routine(c.str("id", ""))
                "person" -> Person(c.str("id", ""))
                else -> System
            }
        }
    }
}

data class Step(
    val id: String = UUID.randomUUID().toString().uppercase(),
    val label: String = "",
    val detail: String? = null,
    val note: String? = null,
    val status: String = "done", // running | done | error
    val ms: Double? = null,
) {
    companion object : Decodable<Step> {
        override fun decode(json: JSON): Step {
            val c = json.keyed()
            return Step(
                id = c.str("id") ?: UUID.randomUUID().toString().uppercase(),
                label = c.str("label", ""),
                detail = c.str("detail"),
                note = c.str("note"),
                status = c.str("status", "done"),
                ms = c.dbl("ms"),
            )
        }
    }
}

data class Receipt(
    val model: String = "",
    val inputTokens: Double = 0.0,
    val outputTokens: Double = 0.0,
    val ms: Double = 0.0,
    val apiCostUsd: Double? = null,
) {
    companion object : Decodable<Receipt> {
        override fun decode(json: JSON): Receipt {
            val c = json.keyed()
            return Receipt(
                model = c.str("model", ""),
                inputTokens = c.dbl("inputTokens", 0.0),
                outputTokens = c.dbl("outputTokens", 0.0),
                ms = c.dbl("ms", 0.0),
                apiCostUsd = c.dbl("apiCostUsd"),
            )
        }
    }
}

/** Where a piece of handed work lives (a thread, opened by `rootId`), on the messages around it. */
data class AskRef(
    val id: String = "",
    val to: String = "", // the agent doing it
    val conversationId: String = "",
    val rootId: String = "",
    val threadId: String? = null, // the thread it's worked in, when asked inside another's (rootId is then the asking message)
    val back: String? = null, // "result": the message that brought the answer back to where it was asked
) {
    /** The thread the work happens in: its own, or the one it was asked inside. */
    val workThread: String get() = threadId ?: rootId

    companion object : Decodable<AskRef> {
        override fun decode(json: JSON): AskRef {
            val c = json.keyed()
            return AskRef(
                id = c.str("id", ""),
                to = c.str("to", ""),
                conversationId = c.str("conversationId", ""),
                rootId = c.str("rootId", ""),
                threadId = c.str("threadId"),
                back = c.str("back"),
            )
        }
    }
}

/**
 * Work an agent handed to one below it: a thread in that one's channel (or DM), which goes back to
 * where it was asked from when it ends.
 */
data class Ask(
    val id: String,
    val from: String = "",
    val to: String = "",
    val conversationId: String = "",
    val rootId: String = "",
    val text: String = "",
    val state: String = "open", // open | done | failed | cancelled
    val asking: String? = null, // the message with a question that waits on whoever asked
    val approval: String? = null, // the approval its work last stopped on (Tucano 0.2.34): shown, and approved, where it was asked
    val threadId: String? = null, // the thread it's worked in, when asked inside another's
    val createdAt: Double = 0.0,
    val dueAt: Double? = null,
) {
    val isOpen: Boolean get() = state == "open"

    /** The thread the work happens in: its own, or the one it was asked inside. */
    val workThread: String get() = threadId ?: rootId

    companion object : Decodable<Ask> {
        override fun decode(json: JSON): Ask {
            val c = json.keyed()
            return Ask(
                id = c.need("id", Decodable.string),
                from = c.str("from", ""),
                to = c.str("to", ""),
                conversationId = c.str("conversationId", ""),
                rootId = c.str("rootId", ""),
                text = c.str("text", ""),
                state = c.str("state", "open"),
                asking = c.str("asking"),
                approval = c.str("approval"),
                threadId = c.str("threadId"),
                createdAt = c.dbl("createdAt", 0.0),
                dueAt = c.dbl("dueAt"),
            )
        }
    }
}

private val WORKLESS_LABELS = setOf("Pensou", "Pensando", "Pausou", "Thought", "Thinking", "Paused")

data class Run(
    val status: String = "done",
    val steps: List<Step> = emptyList(),
    val receipt: Receipt? = null,
    val approvalId: String? = null,
    val error: String? = null,
    val question: String? = null, // asked with ask_user, as plain text (every decision, numbered): read the decisions with Decisions.of
    val questions: List<Decision> = emptyList(), // the same decisions, structured (one to four, with options)
    val answers: List<Answer?>? = null, // what was answered on the card so far, by decision, before sending
    val answeredInText: Boolean = false, // the reply had text of its own, beyond the decisions answered on the card
    val answerMessage: String? = null, // the message that sent the decisions answered on the card
    val answerTyped: String? = null, // what that message had beyond them, written in the message box
    val askedTo: String? = null, // the person the question is for (unset: whoever asked the agent)
    val replyTo: String? = null, // the person's message it answers
    val answeredBy: String? = null, // who answered its question
    val agentDraft: AgentDraft? = null, // an agent the Tuca proposes, shown as a card
    val ask: AskRef? = null, // handed work this message belongs to (the request itself, or what came back from it)
    val asks: List<AskRef> = emptyList(), // what this reply handed to the agents below
) {
    val isWorking: Boolean get() = status == "working"
    val needsMe: Boolean get() = status == "waiting_input" || status == "waiting_approval"

    // A reply the app cut, rather than one that ran to its own end.
    val wasCut: Boolean get() = status in listOf("stopped", "interrupted", "failed")
    // At least one step came back: something was read, written, edited or run, or a call failed.
    // A step that only says the model is working is not work (src/shared/run-progress.ts WORKLESS_LABELS).
    val workedOn: Boolean get() = steps.any { it.status != "running" && it.label !in WORKLESS_LABELS }
    // A reply paused at its budget always goes on; a cut one only when there is something to go on with.
    // The same rule as the desktop's canContinue, so the phone offers what the core will take (Tucano 0.2.33).
    val canContinue: Boolean get() = status == "paused" || (wasCut && workedOn)

    companion object : Decodable<Run> {
        override fun decode(json: JSON): Run {
            val c = json.keyed()
            return Run(
                status = c.str("status", "done"),
                steps = c.value("steps", emptyList(), Step.list),
                receipt = c.maybe("receipt", Receipt),
                approvalId = c.str("approvalId"),
                error = c.str("error"),
                question = c.str("question"),
                questions = c.value("questions", emptyList(), Decision.list),
                answers = c.maybe("answers", Answer.slots),
                answeredInText = c.bool("answeredInText", false),
                answerMessage = c.str("answerMessage"),
                answerTyped = c.str("answerTyped"),
                askedTo = c.str("askedTo"),
                replyTo = c.str("replyTo"),
                answeredBy = c.str("answeredBy"),
                agentDraft = c.maybe("agentDraft", AgentDraft),
                ask = c.maybe("delegation", AskRef),
                asks = c.value("delegations", emptyList(), AskRef.list),
            )
        }
    }
}

data class Message(
    val id: String,
    val threadSummary: String? = null, // on a thread's first message: what the thread covered
    val conversationId: String = "",
    val author: Author = Author.System,
    val text: String = "",
    val at: Double = 0.0,
    val run: Run? = null,
    val threadId: String? = null,
) {
    val date: Instant get() = Instant.ofEpochMilli(at.toLong())

    companion object : Decodable<Message> {
        override fun decode(json: JSON): Message {
            val c = json.keyed()
            return Message(
                id = c.need("id", Decodable.string),
                threadSummary = (c.maybe("threadSummary", JSON) as? JSON.Object)?.value?.get("text")?.plain,
                conversationId = c.str("conversationId", ""),
                author = c.value("author", Author.System, Author),
                text = c.str("text", ""),
                at = c.dbl("at", 0.0),
                run = c.maybe("run", Run),
                threadId = c.str("threadId"),
            )
        }
    }
}

data class Approval(
    val id: String,
    val agentId: String = "",
    val conversationId: String = "",
    val messageId: String = "",
    val connectorName: String = "",
    val tool: String = "",
    val args: Map<String, JSON> = emptyMap(),
    val why: String = "",
    val highRisk: Boolean = false,
    val state: String = "pending", // pending | approved | refused | expired …
    val outcome: String? = null,
    val createdAt: Double = 0.0,
    val expiresAt: Double = 0.0,
    val requestedBy: String? = null, // the person whose request the agent was working on
    val decidedBy: String? = null, // the person who decided it
    val behalf: String? = null, // what it's for, when not a person's message: "rotina da Ana"
) {
    val isPending: Boolean get() = state == "pending"

    /** The tool's name as words: create_issue → "create issue". */
    val toolWords: String
        get() = tool.replace(Regex("^mcp__[^_]+__"), "")
            .replace(Regex("([a-z0-9])([A-Z])"), "$1 $2")
            .replace(Regex("[_\\-.]+"), " ")
            .lowercase()

    companion object : Decodable<Approval> {
        override fun decode(json: JSON): Approval {
            val c = json.keyed()
            return Approval(
                id = c.need("id", Decodable.string),
                agentId = c.str("agentId", ""),
                conversationId = c.str("conversationId", ""),
                messageId = c.str("messageId", ""),
                connectorName = c.str("connectorName", ""),
                tool = c.str("tool", ""),
                args = c.value("args", emptyMap(), JSON.dict),
                why = c.str("why", ""),
                highRisk = c.bool("highRisk", false),
                state = c.str("state", "pending"),
                outcome = c.str("outcome"),
                createdAt = c.dbl("createdAt", 0.0),
                expiresAt = c.dbl("expiresAt", 0.0),
                requestedBy = c.str("requestedBy"),
                decidedBy = c.str("decidedBy"),
                behalf = c.str("behalf"),
            )
        }
    }
}

data class Routine(
    val id: String,
    val name: String = "",
    val agentId: String = "",
    val conversationId: String = "",
    val prompt: String = "",
    val enabled: Boolean = false,
    val nextAt: Double? = null,
    val lastAt: Double? = null,
    val schedule: JSON? = null,
    val trigger: JSON? = null,
    val scope: String? = null, // "channel": the team's (admins make those); unset or "me": a person's own
    val owner: String? = null, // the person a routine of their own belongs to
    val watchers: List<String> = emptyList(), // who asked to be told of a channel routine's runs
    /** Everything the server sent, kept so a save sends back the fields the app doesn't show. */
    val raw: Map<String, JSON> = emptyMap(),
) {
    val isTeams: Boolean get() = scope == "channel"

    companion object : Decodable<Routine> {
        override fun decode(json: JSON): Routine {
            val c = json.keyed()
            return Routine(
                id = c.need("id", Decodable.string),
                name = c.str("name", ""),
                agentId = c.str("agentId", ""),
                conversationId = c.str("conversationId", ""),
                prompt = c.str("prompt", ""),
                enabled = c.bool("enabled", false),
                nextAt = c.dbl("nextAt"),
                lastAt = c.dbl("lastAt"),
                schedule = c.maybe("schedule", JSON),
                trigger = c.maybe("trigger", JSON),
                scope = c.str("scope"),
                owner = c.str("owner"),
                watchers = c.strs("watchers"),
                raw = c.o,
            )
        }
    }
}

data class Memory(
    val id: String,
    val text: String = "",
    val state: String = "active",
    val origin: String = "me",
    val agentId: String? = null,
    val createdAt: Double = 0.0,
    val scope: String = "me", // "person:<id>" (someone's own; "me" on an older server), or an agent's id
    val confirmedAt: Double = 0.0,
    val privateTo: String? = null, // an agent's note made in a DM: that DM's person's alone
) {
    /** Whose own memory it is (a person's id), or null when it's an agent's. "me": an older server's one person. */
    val person: String?
        get() {
            if (scope == "me") return "me"
            return if (scope.startsWith("person:")) scope.removePrefix("person:") else null
        }

    /** The agent it belongs to, when it's an agent's. */
    val agentScope: String? get() = if (person == null) scope else null

    companion object : Decodable<Memory> {
        override fun decode(json: JSON): Memory {
            val c = json.keyed()
            return Memory(
                id = c.need("id", Decodable.string),
                text = c.str("text", ""),
                state = c.str("state", "active"),
                origin = c.str("origin", "me"),
                agentId = c.str("agentId"),
                createdAt = c.dbl("createdAt", 0.0),
                scope = c.str("scope", "me"),
                confirmedAt = c.dbl("confirmedAt", 0.0),
                privateTo = c.str("privateTo"),
            )
        }
    }
}

data class Connector(
    val id: String,
    val name: String = "",
    val status: String = "",
    val error: String? = null,
    val kind: String = "remote",
    val url: String? = null,
    val command: String? = null,
    val auth: String = "none",
    val tools: List<ConnectorTool> = emptyList(),
    /** Everything the server sent, kept so a save sends back the fields the app doesn't show. */
    val raw: Map<String, JSON> = emptyMap(),
) {
    companion object : Decodable<Connector> {
        override fun decode(json: JSON): Connector {
            val c = json.keyed()
            val raw = c.o
            return Connector(
                id = c.need("id", Decodable.string),
                name = c.str("name", ""),
                status = c.str("status", ""),
                error = c.str("error"),
                kind = raw["kind"]?.plain ?: "remote",
                url = raw["url"]?.plain,
                command = raw["command"]?.plain,
                auth = raw["auth"]?.plain ?: "none",
                tools = raw["tools"]?.let { try { it.decode(ConnectorTool.list) } catch (e: DecodingError) { null } } ?: emptyList(),
                raw = raw,
            )
        }
    }
}

data class ConnectorTool(
    val name: String = "",
    val description: String = "",
    val cls: String = "read",
    val enabled: Boolean = false,
    val highRisk: Boolean = false,
    val isNew: Boolean = false,
) {
    val id: String get() = name

    companion object : Decodable<ConnectorTool> {
        override fun decode(json: JSON): ConnectorTool {
            val c = json.keyed()
            return ConnectorTool(
                name = c.str("name", ""),
                description = c.str("description", ""),
                cls = c.str("cls", "read"),
                enabled = c.bool("enabled", false),
                highRisk = c.bool("highRisk", false),
                isNew = c.bool("isNew", false),
            )
        }
    }
}

/** An agent the Tuca proposes in its conversation: nothing exists until the person creates it. */
data class AgentDraft(
    val name: String = "",
    val role: String = "",
    val color: String = "teal",
    val instructions: String = "",
    val modelId: String = "",
    val effort: String = "medium",
    val web: Boolean = true,
    val grants: Map<String, String> = emptyMap(),
    val task: String? = null,
    val reason: String? = null,
    val state: String? = null,
    val agentId: String? = null,
) {
    companion object : Decodable<AgentDraft> {
        override fun decode(json: JSON): AgentDraft {
            val c = json.keyed()
            return AgentDraft(
                name = c.str("name", ""),
                role = c.str("role", ""),
                color = c.str("color", "teal"),
                instructions = c.str("instructions", ""),
                modelId = c.str("modelId", ""),
                effort = c.str("effort", "medium"),
                web = c.bool("web", true),
                grants = c.value("grants", emptyMap(), Decodable.string.dict),
                task = c.str("task"),
                reason = c.str("reason"),
                state = c.str("state"),
                agentId = c.str("agentId"),
            )
        }
    }
}

/** A recipe agents follow for a kind of task. One an agent proposes waits for the person. */
data class Skill(
    val id: String,
    val name: String = "",
    val description: String = "",
    val body: String = "",
    val agents: List<String> = emptyList(),
    val state: String = "active", // active, pending, archived
    val replaces: String? = null,
    val proposedBy: String? = null,
    val reason: String? = null,
    val source: String? = null,
    val updatedAt: Double = 0.0,
) {
    companion object : Decodable<Skill> {
        override fun decode(json: JSON): Skill {
            val c = json.keyed()
            return Skill(
                id = c.need("id", Decodable.string),
                name = c.str("name", ""),
                description = c.str("description", ""),
                body = c.str("body", ""),
                agents = c.strs("agents"),
                state = c.str("state", "active"),
                replaces = c.str("replaces"),
                proposedBy = c.str("proposedBy"),
                reason = c.str("reason"),
                source = c.str("source"),
                updatedAt = c.dbl("updatedAt", 0.0),
            )
        }
    }
}

data class SkillVersion(
    val id: Int = 0,
    val name: String = "",
    val description: String = "",
    val body: String = "",
    val by: String = "",
    val at: Double = 0.0,
) {
    companion object : Decodable<SkillVersion> {
        override fun decode(json: JSON): SkillVersion {
            val c = json.keyed()
            return SkillVersion(
                id = c.int("id", 0),
                name = c.str("name", ""),
                description = c.str("description", ""),
                body = c.str("body", ""),
                by = c.str("by", ""),
                at = c.dbl("at", 0.0),
            )
        }
    }
}

/** One change the wiki's curator (or the person) wants to make: pages to write, sections to add, passages to swap. */
data class WikiChange(
    val id: String,
    val at: Double = 0.0,
    val by: String = "auto",
    val state: String = "pending", // pending, applied, refused, conflict, undone
    val ops: List<WikiOp> = emptyList(),
    val reason: String? = null,
    val sourceTitle: String? = null,
) {
    /** The pages it touches, each once. */
    val pages: List<String> get() = ops.map { it.page }.distinct()

    companion object : Decodable<WikiChange> {
        override fun decode(json: JSON): WikiChange {
            val c = json.keyed()
            return WikiChange(
                id = c.need("id", Decodable.string),
                at = c.dbl("at", 0.0),
                by = c.str("by", "auto"),
                state = c.str("state", "pending"),
                ops = c.value("ops", emptyList(), WikiOp.list),
                reason = c.str("reason"),
                sourceTitle = (c.maybe("source", JSON) as? JSON.Object)?.value?.get("title")?.plain,
            )
        }
    }
}

data class WikiOp(
    val op: String = "create", // create, append, replace
    val page: String = "",
    val kind: String? = null,
    val section: String? = null,
    val text: String? = null,
    val old: String? = null,
    val new: String? = null,
) {
    companion object : Decodable<WikiOp> {
        override fun decode(json: JSON): WikiOp {
            val c = json.keyed()
            return WikiOp(
                op = c.str("op", "create"),
                page = c.str("page", ""),
                kind = c.str("kind"),
                section = c.str("section"),
                text = c.str("text"),
                old = c.str("old"),
                new = c.str("new"),
            )
        }
    }
}

data class Settings(
    val workspaceName: String = "",
    val theme: String = "system",
    /** Everything the server sent, kept so a save sends back the fields the app doesn't show. */
    val raw: Map<String, JSON> = emptyMap(),
) {
    val defaultLimit: Double get() = (raw["defaultLimit"] as? JSON.Number)?.value ?: 20_000_000.0

    companion object : Decodable<Settings> {
        override fun decode(json: JSON): Settings {
            val c = json.keyed()
            return Settings(workspaceName = c.str("workspaceName", ""), theme = c.str("theme", "system"), raw = c.o)
        }
    }
}

data class Snapshot(
    val settings: Settings = Settings(),
    val agents: List<Agent> = emptyList(),
    val conversations: List<Conversation> = emptyList(),
    val messages: List<Message> = emptyList(),
    val approvals: List<Approval> = emptyList(),
    val routines: List<Routine> = emptyList(),
    val memories: List<Memory> = emptyList(),
    val connectors: List<Connector> = emptyList(),
    val skills: List<Skill> = emptyList(),
    val isolatedComputers: Boolean = false,
    val artifacts: List<Artifact> = emptyList(),
    val computers: List<ComputerInfo> = emptyList(),
    val browsers: List<BrowserView> = emptyList(),
    // People (a Tucano with people: src/core/people.ts snapshotFor). An older server sends none of these.
    val people: List<Person> = emptyList(),
    val former: List<Person> = emptyList(), // those who left: their names, for what they wrote before
    val you: String? = null, // the person this connection is
    val needsName: Boolean = false, // the owner hasn't said their name yet
    val inbox: Inbox? = null,
    val asks: List<Ask> = emptyList(), // work handed down the tree, open or just ended; none from an older server
    val org: Boolean = false, // this server knows who answers to whom: an older one sends no list at all
) {
    companion object : Decodable<Snapshot> {
        override fun decode(json: JSON): Snapshot {
            val c = json.keyed()
            return Snapshot(
                settings = c.value("settings", Settings(), Settings),
                agents = c.value("agents", emptyList(), Agent.list),
                conversations = c.value("conversations", emptyList(), Conversation.list),
                messages = c.value("messages", emptyList(), Message.list),
                approvals = c.value("approvals", emptyList(), Approval.list),
                routines = c.value("routines", emptyList(), Routine.list),
                memories = c.value("memories", emptyList(), Memory.list),
                connectors = c.value("connectors", emptyList(), Connector.list),
                skills = c.value("skills", emptyList(), Skill.list),
                isolatedComputers = c.bool("isolatedComputers", false),
                artifacts = c.value("artifacts", emptyList(), Artifact.list),
                computers = c.value("computers", emptyList(), ComputerInfo.list),
                browsers = c.value("browsers", emptyList(), BrowserView.list),
                people = c.value("people", emptyList(), Person.list),
                former = c.value("former", emptyList(), Person.list),
                you = c.str("you"),
                needsName = c.bool("needsName", false),
                inbox = c.maybe("inbox", Inbox),
                asks = c.value("delegations", emptyList(), Ask.list),
                org = c.maybe("delegations", Ask.list) != null,
            )
        }
    }
}

// people

/** Someone with access to the Tucano (never their keys). A desktop has one, its owner. */
data class Person(
    val id: String,
    val name: String = "",
    val role: String = "member", // owner | admin | member ("" for someone who left)
    val about: String = "",
    val delegateTo: String? = null, // someone answering and approving for them…
    val delegateUntil: Double? = null, // …until then
    val seenAt: Double? = null,
    val devices: Int? = null,
) {
    val isAdmin: Boolean get() = role == "owner" || role == "admin"

    /** Who covers for them right now, if anyone. */
    fun covering(now: Instant = Instant.now()): String? {
        val to = delegateTo ?: return null
        val until = delegateUntil ?: return null
        return if (until > now.toEpochMilli().toDouble()) to else null
    }

    /** The first name, as a chat shows it. */
    val firstName: String get() = name.split(" ").firstOrNull { it.isNotEmpty() } ?: name

    /** How a message calls them: @ and the first name, plain (src/core/people.ts personHandles). */
    val handle: String
        get() {
            val plain = java.text.Normalizer.normalize(name, java.text.Normalizer.Form.NFD)
                .replace(Regex("\\p{Mn}+"), "").lowercase()
            return plain.split(Regex("\\s+"))
                .map { w -> w.filter { it.code < 128 && (it.isLetterOrDigit() || it == '_' || it == '-') } }
                .firstOrNull { it.isNotEmpty() } ?: ""
        }

    companion object : Decodable<Person> {
        override fun decode(json: JSON): Person {
            val c = json.keyed()
            return Person(
                id = c.need("id", Decodable.string),
                name = c.str("name", ""),
                role = c.str("role", ""),
                about = c.str("about", ""),
                delegateTo = c.str("delegateTo"),
                delegateUntil = c.dbl("delegateUntil"),
                seenAt = c.dbl("seenAt"),
                devices = c.int("devices"),
            )
        }
    }
}

/**
 * A question an agent asked someone (ask_user). `confirm` "pending": in a DM, a question to someone
 * else waits first for the DM's person to say yes. From someone else's DM it comes without where.
 */
data class Question(
    val id: String, // the agent's message that asked it
    val conversationId: String? = null,
    val threadId: String? = null,
    val agentId: String = "",
    val text: String = "",
    val askedTo: String = "",
    val requestedBy: String = "",
    val confirm: String? = null, // pending | yes | no
    val state: String = "open", // open | answered | closed
    val deadlineAt: Double = 0.0,
    val answeredBy: String? = null,
    val createdAt: Double = 0.0,
    val decisions: List<Decision> = emptyList(), // the decisions asked (ask_user's options), when there are any
    val answers: List<Answer?>? = null, // what was answered on the card so far
) {
    /** Waiting for the DM's person to say whether the agent may ask someone else. */
    val needsConfirm: Boolean get() = confirm == "pending"

    companion object : Decodable<Question> {
        override fun decode(json: JSON): Question {
            val c = json.keyed()
            return Question(
                id = c.need("id", Decodable.string),
                conversationId = c.str("conversationId"),
                threadId = c.str("threadId"),
                agentId = c.str("agentId", ""),
                text = c.str("text", ""),
                askedTo = c.str("askedTo", ""),
                requestedBy = c.str("requestedBy", ""),
                confirm = c.str("confirm"),
                state = c.str("state", "open"),
                deadlineAt = c.dbl("deadlineAt", 0.0),
                answeredBy = c.str("answeredBy"),
                createdAt = c.dbl("createdAt", 0.0),
                decisions = c.value("decisions", emptyList(), Decision.list),
                answers = c.maybe("answers", Answer.slots),
            )
        }
    }
}

/** What waits on this person: approvals they can decide, questions to them, and (admins) what a member asked to apply. */
data class Inbox(
    val approvals: List<Approval> = emptyList(),
    val questions: List<Question> = emptyList(),
    val proposals: Int = 0, // members' Tuca cards waiting for an admin (shown on the page)
) {
    companion object : Decodable<Inbox> {
        override fun decode(json: JSON): Inbox {
            val c = json.keyed()
            return Inbox(
                approvals = c.value("approvals", emptyList(), Approval.list),
                questions = c.value("questions", emptyList(), Question.list),
                proposals = c.value("proposals", emptyList(), JSON.list).size,
            )
        }
    }
}

data class WikiPageInfo(
    val title: String = "",
    val kind: String = "",
    val summary: String = "",
    val updatedAt: Double = 0.0,
) {
    val id: String get() = title

    companion object : Decodable<WikiPageInfo> {
        override fun decode(json: JSON): WikiPageInfo {
            val c = json.keyed()
            return WikiPageInfo(c.str("title", ""), c.str("kind", ""), c.str("summary", ""), c.dbl("updatedAt", 0.0))
        }
    }
}

data class WikiPage(
    val title: String = "",
    val kind: String = "",
    val body: String = "",
    val links: List<String> = emptyList(),
    val missing: List<String> = emptyList(),
    val backlinks: List<String> = emptyList(),
    val updatedAt: Double = 0.0,
    val hash: String = "", // of the page as read: a save on an older copy is refused
) {
    companion object : Decodable<WikiPage> {
        override fun decode(json: JSON): WikiPage {
            val c = json.keyed()
            return WikiPage(
                title = c.str("title", ""),
                kind = c.str("kind", ""),
                body = c.str("body", ""),
                links = c.strs("links"),
                missing = c.strs("missing"),
                backlinks = c.strs("backlinks"),
                updatedAt = c.dbl("updatedAt", 0.0),
                hash = c.str("hash", ""),
            )
        }
    }
}

data class WikiIndex(
    val pages: List<WikiPageInfo> = emptyList(),
    val kinds: List<String> = emptyList(),
    val pending: Int = 0,
) {
    companion object : Decodable<WikiIndex> {
        override fun decode(json: JSON): WikiIndex {
            val c = json.keyed()
            return WikiIndex(c.value("pages", emptyList(), WikiPageInfo.list), c.strs("kinds"), c.int("pending", 0))
        }
    }
}

data class WikiHit(
    val title: String = "",
    val kind: String = "",
    val snippet: String = "",
) {
    val id: String get() = title

    companion object : Decodable<WikiHit> {
        override fun decode(json: JSON): WikiHit {
            val c = json.keyed()
            return WikiHit(c.str("title", ""), c.str("kind", ""), c.str("snippet", ""))
        }
    }
}

// What agents made, their computers and browsers. These (to the end of the file) read as Swift's
// synthesized Decodable does: the fields without a default must be there, and one that's there
// must be of its type.

/** A file an agent showed in the chat: served by the server at /artifact/<id>/<name>. */
data class Artifact(
    val id: String,
    val agentId: String? = null,
    val conversationId: String? = null,
    val messageId: String? = null,
    val kind: String? = null, // image, video, markdown, html, pdf, csv, text, file
    val name: String,
    val title: String? = null,
    val size: Double? = null,
    val createdAt: Double? = null,
) {
    val path: String get() = "artifact/$id/" + percentEncode(name) { it != '/' && isUrlPathAllowed(it) }

    companion object : Decodable<Artifact> {
        override fun decode(json: JSON): Artifact {
            val c = json.keyed(strict = true)
            return Artifact(
                id = c.need("id", Decodable.string),
                agentId = c.str("agentId"),
                conversationId = c.str("conversationId"),
                messageId = c.str("messageId"),
                kind = c.str("kind"),
                name = c.need("name", Decodable.string),
                title = c.str("title"),
                size = c.dbl("size"),
                createdAt = c.dbl("createdAt"),
            )
        }
    }
}

data class Service(
    val name: String,
    val command: String? = null,
    val port: Int,
    val url: String? = null,
    val running: Boolean? = null,
) {
    companion object : Decodable<Service> {
        override fun decode(json: JSON): Service {
            val c = json.keyed(strict = true)
            return Service(c.need("name", Decodable.string), c.str("command"), c.need("port", Decodable.int), c.str("url"), c.bool("running"))
        }
    }
}

/** An agent's computer: its state and the services (sites, apps) it has running. */
data class ComputerInfo(
    val agentId: String,
    val state: String? = null,
    val detail: String? = null,
    val services: List<Service>? = null,
    val kind: String? = null,
) {
    companion object : Decodable<ComputerInfo> {
        override fun decode(json: JSON): ComputerInfo {
            val c = json.keyed(strict = true)
            return ComputerInfo(c.need("agentId", Decodable.string), c.str("state"), c.str("detail"), c.maybe("services", Service.list), c.str("kind"))
        }
    }
}

/** An agent's browser, as the server sees it: its page now (a picture), what it's doing, whether I took it over. */
data class BrowserView(
    val agentId: String,
    val url: String? = null,
    val title: String? = null,
    val frame: String? = null, // data:image/jpeg
    val shown: Boolean? = null,
    val doing: Doing? = null,
    val at: Double? = null,
) {
    data class Doing(val label: String? = null, val detail: String? = null) {
        companion object : Decodable<Doing> {
            override fun decode(json: JSON): Doing {
                val c = json.keyed(strict = true)
                return Doing(c.str("label"), c.str("detail"))
            }
        }
    }

    companion object : Decodable<BrowserView> {
        override fun decode(json: JSON): BrowserView {
            val c = json.keyed(strict = true)
            return BrowserView(
                agentId = c.need("agentId", Decodable.string),
                url = c.str("url"),
                title = c.str("title"),
                frame = c.str("frame"),
                shown = c.bool("shown"),
                doing = c.maybe("doing", Doing),
                at = c.dbl("at"),
            )
        }
    }
}

// usage

data class UsageReport(
    val total: Double? = null,
    val replies: Double? = null,
    val apiUsd: Double? = null,
    val avgMs: Double? = null,
    val lastMonth: Double? = null,
    val daysInMonth: Int? = null,
    val days: List<Map<String, Double>>? = null,
    val who: List<Who>? = null,
    val models: List<ModelUse>? = null,
) {
    data class Who(val id: String, val tokens: Double, val replies: Double? = null, val avgMs: Double? = null) {
        companion object : Decodable<Who> {
            override fun decode(json: JSON): Who {
                val c = json.keyed(strict = true)
                return Who(c.need("id", Decodable.string), c.need("tokens", Decodable.double), c.dbl("replies"), c.dbl("avgMs"))
            }
        }
    }

    data class ModelUse(val model: String, val engine: String? = null, val tokens: Double) {
        companion object : Decodable<ModelUse> {
            override fun decode(json: JSON): ModelUse {
                val c = json.keyed(strict = true)
                return ModelUse(c.need("model", Decodable.string), c.str("engine"), c.need("tokens", Decodable.double))
            }
        }
    }

    companion object : Decodable<UsageReport> {
        override fun decode(json: JSON): UsageReport {
            val c = json.keyed(strict = true)
            return UsageReport(
                total = c.dbl("total"),
                replies = c.dbl("replies"),
                apiUsd = c.dbl("apiUsd"),
                avgMs = c.dbl("avgMs"),
                lastMonth = c.dbl("lastMonth"),
                daysInMonth = c.int("daysInMonth"),
                days = c.maybe("days", Decodable.double.dict.list),
                who = c.maybe("who", Who.list),
                models = c.maybe("models", ModelUse.list),
            )
        }
    }
}

// the wiki, beyond its pages

data class WikiVersion(
    val id: Int,
    val title: String? = null,
    val at: Double,
    val by: String? = null,
    val action: String? = null, // create, edit, delete
    val after: String? = null,
    val reason: String? = null,
) {
    companion object : Decodable<WikiVersion> {
        override fun decode(json: JSON): WikiVersion {
            val c = json.keyed(strict = true)
            return WikiVersion(c.need("id", Decodable.int), c.str("title"), c.need("at", Decodable.double), c.str("by"), c.str("action"), c.str("after"), c.str("reason"))
        }
    }
}

data class WikiSource(
    val id: String,
    val title: String? = null,
    val kind: String? = null, // conversation, message, note, file, link
    val status: String? = null, // reading, done, failed
    val error: String? = null,
    val changes: Int? = null,
    val addedAt: Double? = null,
) {
    companion object : Decodable<WikiSource> {
        override fun decode(json: JSON): WikiSource {
            val c = json.keyed(strict = true)
            return WikiSource(c.need("id", Decodable.string), c.str("title"), c.str("kind"), c.str("status"), c.str("error"), c.int("changes"), c.dbl("addedAt"))
        }
    }
}

data class WikiFinding(
    val id: String,
    val kind: String? = null,
    val pages: List<String>? = null,
    val text: String? = null,
    val change: WikiChange? = null,
) {
    companion object : Decodable<WikiFinding> {
        override fun decode(json: JSON): WikiFinding {
            val c = json.keyed(strict = true)
            return WikiFinding(c.need("id", Decodable.string), c.str("kind"), c.maybe("pages", Decodable.string.list), c.str("text"), c.maybe("change", WikiChange))
        }
    }
}

data class WikiReview(
    val at: Double? = null,
    val running: Boolean? = null,
    val error: String? = null,
    val findings: List<WikiFinding>? = null,
) {
    companion object : Decodable<WikiReview> {
        override fun decode(json: JSON): WikiReview {
            val c = json.keyed(strict = true)
            return WikiReview(c.dbl("at"), c.bool("running"), c.str("error"), c.maybe("findings", WikiFinding.list))
        }
    }
}

// from the server's own Claude Code and Codex

data class LocalSkill(
    val source: String,
    val name: String,
    val description: String? = null,
    val origin: String? = null,
) {
    val id: String get() = source

    companion object : Decodable<LocalSkill> {
        override fun decode(json: JSON): LocalSkill {
            val c = json.keyed(strict = true)
            return LocalSkill(c.need("source", Decodable.string), c.need("name", Decodable.string), c.str("description"), c.str("origin"))
        }
    }
}

data class HarnessMcp(
    val key: String,
    val name: String,
    val kind: String? = null,
    val address: String? = null,
    val harnesses: List<String>? = null,
    val missing: List<String>? = null,
    val added: Boolean? = null,
) {
    val id: String get() = key

    companion object : Decodable<HarnessMcp> {
        override fun decode(json: JSON): HarnessMcp {
            val c = json.keyed(strict = true)
            return HarnessMcp(
                key = c.need("key", Decodable.string),
                name = c.need("name", Decodable.string),
                kind = c.str("kind"),
                address = c.str("address"),
                harnesses = c.maybe("harnesses", Decodable.string.list),
                missing = c.maybe("missing", Decodable.string.list),
                added = c.bool("added"),
            )
        }
    }
}

data class Account(
    val id: String,
    val engine: String,
    val name: String,
    val loggedIn: Boolean? = null,
    val detail: String? = null,
) {
    companion object : Decodable<Account> {
        override fun decode(json: JSON): Account {
            val c = json.keyed(strict = true)
            return Account(c.need("id", Decodable.string), c.need("engine", Decodable.string), c.need("name", Decodable.string), c.bool("loggedIn"), c.str("detail"))
        }
    }
}

/**
 * A harness's sign-in running in the server's own terminal (loginEngine with screen): its screen as
 * text, the page to open and the code to type there.
 */
data class LoginScreen(
    val id: String,
    val engine: String,
    val account: String? = null,
    val lines: List<String>,
    val url: String? = null,
    val code: String? = null,
    val hint: String? = null,
    val state: String, // running, done, failed, cancelled
    val error: String? = null,
) {
    companion object : Decodable<LoginScreen> {
        override fun decode(json: JSON): LoginScreen {
            val c = json.keyed(strict = true)
            return LoginScreen(
                id = c.need("id", Decodable.string),
                engine = c.need("engine", Decodable.string),
                account = c.str("account"),
                lines = c.need("lines", Decodable.string.list),
                url = c.str("url"),
                code = c.str("code"),
                hint = c.str("hint"),
                state = c.need("state", Decodable.string),
                error = c.str("error"),
            )
        }
    }
}

data class EngineStatus(
    val installed: Boolean? = null,
    val loggedIn: Boolean? = null,
    val version: String? = null,
    val account: String? = null,
    val warning: String? = null,
) {
    companion object : Decodable<EngineStatus> {
        override fun decode(json: JSON): EngineStatus {
            val c = json.keyed(strict = true)
            return EngineStatus(c.bool("installed"), c.bool("loggedIn"), c.str("version"), c.str("account"), c.str("warning"))
        }
    }
}

// Percent-encoding, as Foundation's addingPercentEncoding(withAllowedCharacters:).

/** CharacterSet.urlPathAllowed: ASCII letters and digits, and !$&'()*+,-./:;=@_~ */
internal fun isUrlPathAllowed(c: Char): Boolean =
    c in 'a'..'z' || c in 'A'..'Z' || c in '0'..'9' || c in "!$&'()*+,-./:;=@_~"

internal fun percentEncode(s: String, allowed: (Char) -> Boolean): String {
    val out = StringBuilder()
    s.codePoints().forEach { cp ->
        if (cp < 128 && allowed(cp.toChar())) { out.append(cp.toChar()); return@forEach }
        for (b in String(Character.toChars(cp)).toByteArray(Charsets.UTF_8)) out.append('%').append("%02X".format(b.toInt() and 0xFF))
    }
    return out.toString()
}
