package sh.tucano.core

/** The server's event stream (src/server: GET /events), line by line, into whole events. */
class SSEParser {
    data class Item(val event: String, val data: String)

    private var event = ""
    private val data = mutableListOf<String>()

    /** A line without its newline. Returns an event when a blank line ends one. */
    fun feed(line: String): Item? {
        if (line.isEmpty()) {
            val item = if (data.isEmpty() && event.isEmpty()) null else Item(event.ifEmpty { "message" }, data.joinToString("\n"))
            event = ""
            data.clear()
            return item
        }
        if (line.startsWith(":")) return null // a comment
        val colon = line.indexOf(':')
        val field = if (colon < 0) line else line.substring(0, colon)
        val value = if (colon < 0) "" else line.substring(colon + 1).removePrefix(" ")
        if (field == "event") event = value else if (field == "data") data.add(value)
        return null
    }
}

/** What comes down the stream. */
sealed class Incoming {
    data class Hello(val client: String) : Incoming() // the connection's id, for the requests that go up
    data object Ping : Incoming() // the server is still there (every 25 s)
    data class Response(val id: Int, val result: JSON?, val error: String?) : Incoming()
    data class Event(val event: sh.tucano.core.Event) : Incoming()
    data class Notify(val title: String, val body: String, val conversationId: String?) : Incoming()
    data object Down : Incoming() // the line didn't open, or broke: the link tries again by itself (Link.run)

    /**
     * A snapshot's answer passed, in the stream's order: what came before it is in the snapshot,
     * what comes after isn't. Made by Link, never sent by the server.
     */
    data object Synced : Incoming()

    companion object {
        fun parse(event: String, data: String): Incoming? {
            when (event) {
                "hello" -> return Hello(data.trim { it == ' ' || it == '\t' || Character.getType(it) == Character.SPACE_SEPARATOR.toInt() })
                "ping" -> return Ping
            }
            val parsed: JSON? = try { JSON.parse(data) } catch (e: Exception) { null }
            val o = (parsed as? JSON.Object)?.value ?: return null
            (o["notify"] as? JSON.Object)?.value?.let { n ->
                return Notify(n["title"]?.plain ?: "", n["body"]?.plain ?: "", n["conversationId"]?.plain)
            }
            val e = o["event"]
            if (e is JSON.Object) sh.tucano.core.Event.decode(e)?.let { return Event(it) }
            val id = o["id"]
            if (id is JSON.Number) {
                val error = o["error"]
                if (error is JSON.String) return Response(id.value.toInt(), null, error.value)
                return Response(id.value.toInt(), o["result"], null)
            }
            return null
        }
    }
}

/** The core's events the app follows (src/shared/rpc.ts CoreEvent); the rest come as Other. */
sealed class Event {
    data class Message(val message: sh.tucano.core.Message) : Event()
    data class Delta(val id: String, val text: String) : Event() // appended to a reply while it's being written
    data class Agent(val agent: sh.tucano.core.Agent) : Event()
    data class Conversation(val conversation: sh.tucano.core.Conversation) : Event()
    data class ConversationRemoved(val id: String) : Event()
    data class Approval(val approval: sh.tucano.core.Approval) : Event()
    data class Routine(val routine: sh.tucano.core.Routine) : Event()
    data class RoutineRemoved(val id: String) : Event()
    data class Memory(val memory: sh.tucano.core.Memory) : Event()
    data class MemoryRemoved(val id: String) : Event()
    data class Connector(val connector: sh.tucano.core.Connector) : Event()
    data class ConnectorRemoved(val id: String) : Event()
    data class Skill(val skill: sh.tucano.core.Skill) : Event()
    data class Artifact(val artifact: sh.tucano.core.Artifact) : Event()
    data class Computer(val computer: ComputerInfo) : Event()
    data class Browser(val view: BrowserView) : Event()
    data class SkillRemoved(val id: String) : Event()
    data class Settings(val settings: sh.tucano.core.Settings) : Event()
    data object Wiki : Event()
    data class People(val people: List<Person>, val former: List<Person>) : Event() // someone joined, left or changed their name
    data class Inbox(val inbox: sh.tucano.core.Inbox) : Event() // what waits on this person changed
    data class Asks(val asks: List<Ask>) : Event() // the work handed down the tree, as this person sees it now
    data class Other(val type: String) : Event()

    companion object {
        internal fun decode(json: JSON): Event? {
            val o = (json as? JSON.Object)?.value ?: return null
            val type = (o["type"] as? JSON.String)?.value ?: return null
            fun <T> field(name: String, d: Decodable<T>): T? = o[name]?.let { try { it.decode(d) } catch (e: DecodingError) { null } }
            return when (type) {
                "message" -> field("message", sh.tucano.core.Message)?.let(::Message)
                "delta" -> Delta(o["id"]?.plain ?: "", o["text"]?.plain ?: "")
                "agent" -> field("agent", sh.tucano.core.Agent)?.let(::Agent)
                "conversation" -> field("conversation", sh.tucano.core.Conversation)?.let(::Conversation)
                "conversation_removed" -> ConversationRemoved(o["id"]?.plain ?: "")
                "approval" -> field("approval", sh.tucano.core.Approval)?.let(::Approval)
                "routine" -> field("routine", sh.tucano.core.Routine)?.let(::Routine)
                "routine_removed" -> RoutineRemoved(o["id"]?.plain ?: "")
                "memory" -> field("memory", sh.tucano.core.Memory)?.let(::Memory)
                "memory_removed" -> MemoryRemoved(o["id"]?.plain ?: "")
                "connector" -> field("connector", sh.tucano.core.Connector)?.let(::Connector)
                "connector_removed" -> ConnectorRemoved(o["id"]?.plain ?: "")
                "skill" -> field("skill", sh.tucano.core.Skill)?.let(::Skill)
                "artifact" -> field("artifact", sh.tucano.core.Artifact)?.let(::Artifact)
                "computer" -> field("computer", ComputerInfo)?.let(::Computer)
                "browser" -> field("view", BrowserView)?.let(::Browser)
                "skill_removed" -> SkillRemoved(o["id"]?.plain ?: "")
                "settings" -> field("settings", sh.tucano.core.Settings)?.let(::Settings)
                "wiki" -> Wiki
                "people" -> People(field("people", Person.list) ?: emptyList(), field("former", Person.list) ?: emptyList())
                "inbox" -> Inbox(field("inbox", sh.tucano.core.Inbox) ?: sh.tucano.core.Inbox())
                "delegations" -> Asks(field("delegations", Ask.list) ?: emptyList())
                else -> Other(type)
            }
        }
    }
}

/** A request going up (POST /rpc?c=<client>): { id, method, params }. */
data class Request(val id: Int, val method: String, val params: JSON?) {
    val json: JSON
        get() = JSON.Object(buildMap {
            put("id", JSON.Number(id))
            put("method", JSON.String(method))
            if (params != null) put("params", params)
        })

    fun encode(): String = json.encode()
}
