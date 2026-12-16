package sh.tucano.android.app

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import sh.tucano.android.ui.t
import sh.tucano.core.Agent
import sh.tucano.core.Answer
import sh.tucano.core.Approval
import sh.tucano.core.Ask
import sh.tucano.core.AskRef
import sh.tucano.core.Artifact
import sh.tucano.core.BrowserView
import sh.tucano.core.ComputerInfo
import sh.tucano.core.Connector
import sh.tucano.core.Conversation
import sh.tucano.core.Event
import sh.tucano.core.Inbox
import sh.tucano.core.Incoming
import sh.tucano.core.JSON
import sh.tucano.core.Link
import sh.tucano.core.Memory
import sh.tucano.core.Message
import sh.tucano.core.MessageIndex
import sh.tucano.core.Outgoing
import sh.tucano.core.Person
import sh.tucano.core.Question
import sh.tucano.core.Routine
import sh.tucano.core.Settings
import sh.tucano.core.Skill
import sh.tucano.core.Snapshot
import sh.tucano.core.WikiChange
import sh.tucano.core.WikiHit
import sh.tucano.core.WikiIndex
import sh.tucano.core.WikiPage
import sh.tucano.core.Author
import sh.tucano.core.Decodable
import sh.tucano.core.DecodingError
import sh.tucano.core.list
import java.net.URI

/** What the server answered when it said no, in its own words, for a form to show. */
class Refusal(val why: String, val offline: Boolean = false) : Exception(why)

/** One message's text while it streams in: a row that shows it follows this, and nothing else redraws. */
class LiveText(text: String) {
    var text by mutableStateOf(text)
}

/**
 * One Tucano, live: the snapshot it sends when the line opens, kept current by its events.
 * Everything the screens show comes from here, and every action goes through here. (Store.swift)
 *
 * Compose state: a screen that reads a property redraws when it changes, as @Observable does.
 */
class Store(val server: Server, token: String, private val context: Context) {
    enum class Phase { Connecting, Live, Offline, SignedOut }

    private val link = Link(server.origin, token, server.pin)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var task: Job? = null

    var phase by mutableStateOf(Phase.Connecting)
    var settings by mutableStateOf(Settings())
    var agents by mutableStateOf(listOf<Agent>())
    var conversations by mutableStateOf(listOf<Conversation>())
    var approvals by mutableStateOf(listOf<Approval>())
    var routines by mutableStateOf(listOf<Routine>())
    var memories by mutableStateOf(listOf<Memory>())
    var connectors by mutableStateOf(listOf<Connector>())
    var skills by mutableStateOf(listOf<Skill>())
    var artifacts by mutableStateOf(listOf<Artifact>())
    var computers by mutableStateOf(mapOf<String, ComputerInfo>()) // by agent
    var browsers by mutableStateOf(mapOf<String, BrowserView>()) // by agent
    var isolatedComputers by mutableStateOf(false)
    var asks by mutableStateOf(listOf<Ask>()) // work handed down the tree (OrgScreen), open or just ended
    var org by mutableStateOf(false) // this Tucano knows who answers to whom (an older one doesn't: nothing of it shows)
    // People: who has access, who this phone is, and what waits on them. An older server sends none of this.
    var people by mutableStateOf(listOf<Person>())
    var former by mutableStateOf(listOf<Person>())
    var you by mutableStateOf<String?>(null)
    var needsName by mutableStateOf(false)
    var inbox by mutableStateOf<Inbox?>(null)
    var route by mutableStateOf<Route?>(null) // a screen to open from anywhere; the open tab takes it

    // The messages, read only through `revision`: a reply streaming in word by word changes its own
    // LiveText, not every screen that lists messages; the other changes come together at most ten
    // times a second (bump). The screens stay still while agents write.
    private var index = MessageIndex()
    private val stored get() = index.messages
    val messages: Map<String, Message> get() { revision; return stored }
    var revision by mutableIntStateOf(0)
        private set
    private val lives = HashMap<String, LiveText>()
    private val pendingText = HashMap<String, String>()
    private var flushing = false
    private var bumping = false
    private var lastBump = 0L
    private var syncing = false // a snapshot is on its way: text chunks before it are in it
    private var loaded = false

    var wikiRevision by mutableIntStateOf(0)
    var problem by mutableStateOf<String?>(null) // an action that didn't go through, for a banner
    var notice by mutableStateOf<String?>(null) // something that went well, for a moment
    var page by mutableStateOf<String?>(null) // a page of the server's to open in the app

    /** The conversations on screen, the top one last: quiet notifications, read on the server. */
    val onScreen = mutableStateListOf<String>()
    val openConversation: String? get() = onScreen.lastOrNull()
    /** Conversations whose whole history is here (the snapshot brings only the latest). */
    var wholeHistory by mutableStateOf(setOf<String>())
        private set

    private val prefs = context.getSharedPreferences("store-${server.id}", Context.MODE_PRIVATE)
    private val drafts = HashMap<String, String>().apply {
        prefs.getStringSet("draft-keys", emptySet())?.forEach { k -> prefs.getString("draft:$k", null)?.let { put(k, it) } }
    }

    private val openDrafts = HashMap<String, ChatDraft>()

    internal fun draft(conversationId: String, thread: String?): ChatDraft {
        val key = "$conversationId|${thread ?: ""}"
        return openDrafts.getOrPut(key) {
            ChatDraft(drafts[key].orEmpty()) { keepDraft(it, conversationId, thread) }
        }
    }

    private fun keepDraft(text: String, conversationId: String, thread: String?) {
        val key = "$conversationId|${thread ?: ""}"
        val value = text.takeIf { it.isNotBlank() }
        if (drafts[key] == value) return
        if (value == null) drafts.remove(key) else drafts[key] = value
        prefs.edit().apply {
            putStringSet("draft-keys", drafts.keys.toSet())
            if (value == null) remove("draft:$key") else putString("draft:$key", value)
        }.apply()
    }

    fun start() {
        if (task != null) return
        task = scope.launch {
            launch { Push.refreshed.collect { if (it != null) registerPush() } }
            link.incoming().collect { handle(it) }
        }
    }

    fun stop() {
        if (Push.liveServer == server.id) Push.liveServer = null
        pushJob?.cancel()
        task?.cancel()
        task = null
        scope.launch { link.stop() }
    }

    fun close() { stop(); scope.cancel() }

    private var foreground = true

    /** A conversation came on screen, or went: its notifications quiet, read on the server. */
    fun opened(conversationId: String) { onScreen.add(conversationId); tellViewing() }
    fun closed(conversationId: String) {
        val i = onScreen.lastIndexOf(conversationId)
        if (i >= 0) onScreen.removeAt(i)
        tellViewing()
    }

    private fun tellViewing() {
        val top = openConversation
        if (top != null && foreground) markRead(top)
        scope.launch { link.viewing(if (foreground) top else null) }
    }

    fun markRead(conversationId: String) {
        if ((conversation(conversationId)?.unread ?: 0) <= 0) return
        conversations = conversations.map { if (it.id == conversationId) it.copy(unread = 0) else it }
        scope.launch { runCatching { link.call("markRead", mapOf("conversationId" to js(conversationId))) } }
    }

    /**
     * The app came back: after more than a moment away the line is likely dead (the system froze
     * it, and a quiet line says nothing either way for up to 25 s), so a new one now. After a moment
     * only, the open conversation counts as seen again, and a server that doesn't take that has
     * lost the line too.
     */
    fun resume() {
        foreground = true
        val away = pausedAt?.let { (System.nanoTime() - it) / 1e9 } ?: 0.0
        pausedAt = null
        if (phase != Phase.Live) {
            launch { reload() }
            return
        }
        registerPush()
        scope.launch {
            if (Link.stale(away, link.quiet())) return@launch link.reconnect()
            val top = openConversation
            if (top != null) markRead(top)
            if (!link.viewing(top, now = true)) link.reconnect()
        }
    }

    /** The app went away: nothing is on screen for the server. */
    fun pause() {
        foreground = false
        if (Push.liveServer == server.id) Push.liveServer = null
        pausedAt = System.nanoTime()
        scope.launch { link.viewing(null) }
    }
    private var pausedAt: Long? = null

    private suspend fun handle(incoming: Incoming) {
        when (incoming) {
            is Incoming.Hello -> { phase = Phase.Connecting; reload(); tellViewing() }
            is Incoming.Ping -> if (phase == Phase.Offline) { if (loaded) { phase = Phase.Live; registerPush() } else reload() }
            is Incoming.Down -> {
                if (Push.liveServer == server.id) Push.liveServer = null
                if (phase != Phase.SignedOut) phase = Phase.Offline
            }
            is Incoming.Event -> apply(incoming.event)
            is Incoming.Notify -> {
                if (incoming.body == "signed-out") { phase = Phase.SignedOut; return }
                if (!foreground && registeredToken != null) return
                Notifications.post(context, server.id, incoming.title, incoming.body, incoming.conversationId, openConversation, foreground)
            }
            is Incoming.Response -> {}
            is Incoming.Synced -> syncing = false
        }
    }

    /** The whole state again: when the line opens, and when pulled down. */
    suspend fun reload() {
        // Until the snapshot's answer passes in the stream (.synced): the chunks before it are in it.
        syncing = true
        try {
            val snap = link.call("snapshot", type = Snapshot)
            settings = snap.settings
            agents = snap.agents
            conversations = snap.conversations
            approvals = snap.approvals
            routines = snap.routines
            memories = snap.memories
            connectors = snap.connectors
            skills = snap.skills
            isolatedComputers = snap.isolatedComputers
            artifacts = snap.artifacts
            computers = snap.computers.associateBy { it.agentId }
            browsers = snap.browsers.associateBy { it.agentId }
            val fresh = HashMap<String, Message>()
            for (m in snap.messages) fresh[m.id] = m
            // Older history already read stays: the snapshot brings each conversation's latest only.
            val oldest = HashMap<String, Double>()
            for (m in snap.messages) oldest[m.conversationId] = minOf(oldest[m.conversationId] ?: Double.MAX_VALUE, m.at)
            for (m in stored.values) if (fresh[m.id] == null && m.at < (oldest[m.conversationId] ?: Double.NEGATIVE_INFINITY)) fresh[m.id] = m
            index = MessageIndex(fresh)
            pendingText.clear()
            for ((id, live) in lives) live.text = stored[id]?.text ?: live.text
            people = snap.people
            former = snap.former
            you = snap.you
            needsName = snap.needsName
            inbox = if (snap.you == null) null else (snap.inbox ?: Inbox())
            asks = snap.asks
            org = snap.org
            revision++
            loaded = true
            phase = Phase.Live
            registerPush()
        } catch (e: Link.Failure.SignedOut) {
            syncing = false
            phase = Phase.SignedOut
        } catch (e: Exception) {
            syncing = false
            if (e is kotlinx.coroutines.CancellationException) throw e
            // A key taken off stays said: the snapshot can't come without one (only a hello clears it).
            if (phase != Phase.SignedOut) phase = Phase.Offline
        }
    }

    private fun apply(e: Event) {
        when (e) {
            is Event.Message -> {
                val m = e.message
                pendingText.remove(m.id)
                index.put(m)
                lives[m.id]?.text = m.text
                bump()
            }
            is Event.Delta -> {
                // Before the snapshot's answer: already in it.
                if (stored[e.id] == null || syncing) return
                pendingText[e.id] = (pendingText[e.id] ?: "") + e.text
                flushText()
            }
            is Event.Agent -> agents = upsert(agents, e.agent) { it.id }
            is Event.Conversation -> conversations = upsert(conversations, e.conversation) { it.id }
            is Event.ConversationRemoved -> conversations = conversations.filter { it.id != e.id }
            is Event.Approval -> approvals = upsert(approvals, e.approval) { it.id }
            is Event.Routine -> routines = upsert(routines, e.routine) { it.id }
            is Event.RoutineRemoved -> routines = routines.filter { it.id != e.id }
            is Event.Memory -> memories = upsert(memories, e.memory) { it.id }
            is Event.MemoryRemoved -> memories = memories.filter { it.id != e.id }
            is Event.Connector -> connectors = upsert(connectors, e.connector) { it.id }
            is Event.ConnectorRemoved -> connectors = connectors.filter { it.id != e.id }
            is Event.Skill -> skills = upsert(skills, e.skill) { it.id }
            is Event.SkillRemoved -> skills = skills.filter { it.id != e.id }
            is Event.Artifact -> artifacts = upsert(artifacts, e.artifact) { it.id }
            is Event.Computer -> computers = computers + (e.computer.agentId to e.computer)
            is Event.Browser -> browsers = browsers + (e.view.agentId to e.view)
            is Event.Settings -> settings = e.settings
            Event.Wiki -> wikiRevision++
            is Event.People -> {
                people = e.people
                if (e.former.isNotEmpty()) former = e.former
                if (me?.name?.isNotEmpty() == true) needsName = false
            }
            is Event.Inbox -> inbox = e.inbox
            is Event.Asks -> asks = e.asks
            is Event.Other -> {}
        }
    }

    private fun <T> upsert(list: List<T>, item: T, id: (T) -> String): List<T> {
        val i = list.indexOfFirst { id(it) == id(item) }
        return if (i >= 0) list.toMutableList().also { it[i] = item } else list + item
    }

    // MARK: what the screens read

    /** The person this phone is, on a server with people. */
    val me: Person? get() = person(you)
    fun person(id: String?): Person? = id?.let { i -> people.firstOrNull { it.id == i } ?: former.firstOrNull { it.id == i } }
    /** Several people share this Tucano: names start to matter. */
    val isShared: Boolean get() = people.size > 1
    /** May change the Tucano itself: an admin, or anyone on an older server, where the one person is the owner. */
    val isAdmin: Boolean get() = you == null || me?.isAdmin == true
    val isOwner: Boolean get() = you == null || me?.role == "owner"

    /** Written by this phone's person. */
    fun isMine(a: Author): Boolean = when (a) {
        is Author.Me -> true
        is Author.Person -> a.id == you
        else -> false
    }

    /** A person's name as a chat shows it: "Você" for me, the first name otherwise. */
    fun name(ofPerson: String?): String {
        if (ofPerson == null) return t("Alguém")
        if (ofPerson == you) return t("Você")
        return person(ofPerson)?.firstName?.ifEmpty { t("Alguém") } ?: t("Alguém que saiu")
    }

    val team: List<Agent> get() = agents.filter { it.isTeam }
    fun agent(id: String?): Agent? = id?.let { i -> agents.firstOrNull { it.id == i } }
    fun conversation(id: String): Conversation? = conversations.firstOrNull { it.id == id }
    fun messageById(id: String): Message? = messages[id]

    /** A message's text as it streams in: only the views that show it follow it. */
    fun live(m: Message): LiveText = lives.getOrPut(m.id) { LiveText(stored[m.id]?.text ?: m.text) }

    /** The words that arrived, onto their messages, about ten times a second. */
    private fun flushText() {
        if (flushing) return
        flushing = true
        scope.launch {
            delay(80)
            flushing = false
            val pending = HashMap(pendingText)
            pendingText.clear()
            for ((id, text) in pending) {
                val m = stored[id] ?: continue
                val updated = m.copy(text = m.text + text)
                index.put(updated)
                lives[id]?.text = updated.text
            }
        }
    }

    /** The lists, told that messages changed: at once when it's been a while, else once the burst settles. */
    private fun bump() {
        val now = System.currentTimeMillis()
        if (!bumping && now - lastBump > 100) { lastBump = now; revision++; return }
        if (bumping) return
        bumping = true
        scope.launch {
            delay(100)
            bumping = false
            lastBump = System.currentTimeMillis()
            revision++
        }
    }

    /** A channel's name, or the agent's for a DM. */
    fun title(c: Conversation): String = if (c.isChannel) c.name else (agent(c.name)?.name ?: t("Conversa"))

    /** A conversation, as it reads: a DM in one line (thread replies in place), a channel with its threads folded. */
    fun timeline(conversationId: String): List<Message> {
        revision
        val flat = conversation(conversationId)?.isChannel == false
        return index.timeline(conversationId, flat)
    }

    /** The latest reply in a thread, for the chip that opens it. */
    fun lastReply(rootId: String): Message? { revision; return index.lastReply(rootId) }
    fun thread(rootId: String): List<Message> { revision; return index.thread(rootId) }
    fun replies(rootId: String): Int { revision; return index.replies(rootId) }
    fun last(conversationId: String): Message? { revision; return index.last(conversationId) }

    /** Conversations, the most recent first. */
    val recentConversations: List<Conversation>
        get() {
            revision
            return conversations.sortedByDescending { index.lastAt(it.id) }
        }

    /** The approvals this person can decide now. */
    val pendingApprovals: List<Approval> get() = (inbox?.approvals ?: approvals).filter { it.isPending }.sortedByDescending { it.createdAt }

    /** Questions agents asked this person. */
    val asked: List<Question> get() = (inbox?.questions ?: emptyList()).filter { it.state == "open" }.sortedByDescending { it.createdAt }

    /** On an older server: replies waiting for an answer of mine. */
    val questions: List<Message>
        get() {
            revision
            if (inbox != null) return emptyList()
            return stored.values.filter { it.run?.status == "waiting_input" }.sortedByDescending { it.at }
        }

    /** Everything that waits on this person. */
    val waitingCount: Int get() = pendingApprovals.size + asked.size + questions.size

    val working: List<Message> get() { revision; return index.working }

    /** What the team finished lately, newest first. */
    fun finished(limit: Int): List<Message> { revision; return stored.values.filter { it.run?.status == "done" && it.text.isNotEmpty() }.sortedByDescending { it.at }.take(limit) }

    val upcomingRoutines: List<Routine> get() = routines.filter { it.enabled && it.nextAt != null }.sortedBy { it.nextAt ?: 0.0 }

    fun isWorking(agentId: String): Boolean { revision; return index.isWorking(agentId) }

    // MARK: actions

    /**
     * True once the server has it. A line that broke mid-way may have delivered it anyway: then it
     * shows up in the conversation in a few seconds, and that counts as sent (no double).
     */
    suspend fun send(text: String, conversationId: String, thread: String? = null, images: List<Map<String, JSON>> = emptyList(), files: List<Map<String, JSON>> = emptyList()): Boolean {
        val p = mutableMapOf("conversationId" to js(conversationId), "text" to js(text))
        if (thread != null) p["threadId"] = js(thread)
        if (images.isNotEmpty()) p["images"] = jsArr(images.map { jsObj(it) })
        // Files that aren't photos go with the message: the server keeps them with it and reads them for the agents.
        if (files.isNotEmpty()) p["files"] = jsArr(files.map { jsObj(it) })
        val outgoing = Outgoing(conversationId, thread, text, stored.values)
        return try {
            link.call("sendMessage", p)
            true
        } catch (e: Link.Failure.Refused) {
            problem = t("Não consegui enviar a mensagem.") + " " + e.why
            false
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            repeat(20) {
                if (stored.values.any { outgoing.matches(it) && isMine(it.author) }) return true
                delay(500)
            }
            problem = t("Não consegui enviar a mensagem. Ela continua no campo pra você tentar de novo.")
            false
        }
    }

    /** Earlier messages of a conversation, from the server, before what's here. False when there are none. */
    suspend fun loadOlder(conversationId: String): Boolean {
        if (conversationId in wholeHistory) return false
        val here = stored.values.filter { it.conversationId == conversationId }
        val before = here.minOfOrNull { it.at } ?: System.currentTimeMillis().toDouble()
        return try {
            val o = link.call("olderMessages", mapOf("conversationId" to js(conversationId), "before" to js(before)))?.obj ?: return false
            val page = o["messages"]?.decode(Message.list) ?: emptyList()
            for (m in page) if (stored[m.id] == null) index.put(m)
            if (o["since"]?.num == 0.0 || page.isEmpty()) wholeHistory = wholeHistory + conversationId
            revision++
            page.isNotEmpty()
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            problem = t("Não consegui trazer as mensagens anteriores.")
            false
        }
    }

    suspend fun stop(message: Message) = act("stopRun", mapOf("messageId" to js(message.id)), t("Não consegui parar."))
    suspend fun retry(message: Message) = act("retryRun", mapOf("messageId" to js(message.id)), t("Não consegui tentar de novo."))
    suspend fun continueRun(message: Message) = act("continueRun", mapOf("messageId" to js(message.id)), t("Não consegui continuar."))

    suspend fun decide(a: Approval, approve: Boolean, reason: String? = null, always: Boolean = false) {
        val p = mutableMapOf("id" to js(a.id), "decision" to js(if (approve) "approved" else "refused"))
        if (always) p["always"] = js(true)
        if (!reason.isNullOrEmpty()) p["reason"] = js(reason)
        request("decideApproval", p)
    }

    suspend fun setEnabled(r: Routine, on: Boolean) {
        val routine = mutableMapOf(
            "id" to js(r.id), "name" to js(r.name), "agentId" to js(r.agentId),
            "conversationId" to js(r.conversationId), "prompt" to js(r.prompt), "enabled" to js(on),
        )
        r.schedule?.let { routine["schedule"] = it }
        r.trigger?.let { routine["trigger"] = it }
        act("saveRoutine", mapOf("routine" to jsObj(routine)), if (on) t("Não consegui ligar a rotina.") else t("Não consegui desligar a rotina."))
    }

    suspend fun run(r: Routine) = act("runRoutine", mapOf("id" to js(r.id)), t("Não consegui rodar a rotina."))

    // people
    suspend fun answer(q: Question, text: String) { request("answerQuestion", mapOf("id" to js(q.id), "text" to js(text))) }
    suspend fun confirm(q: Question, ok: Boolean) { request("confirmQuestion", mapOf("id" to js(q.id), "ok" to js(ok))) }
    // A question with decisions (ask_user's options), answered on its card: each answer is kept on
    // the asking message as it's given (null clears it), and sending turns them into my message.
    suspend fun answerDecision(messageId: String, index: Int, answer: Answer?) =
        act("answerDecision", mapOf("messageId" to js(messageId), "index" to js(index), "answer" to (answer?.json ?: jsNull)), t("Não consegui guardar a resposta."))
    suspend fun submitDecisions(messageId: String) = act("submitDecisions", mapOf("messageId" to js(messageId)), t("Não consegui enviar as respostas."))
    suspend fun setMyName(name: String, about: String) {
        request("setMyName", mapOf("name" to js(name), "about" to js(about)))
        needsName = false
    }
    /** Someone answers and approves for me until then; null ends it. */
    suspend fun delegate(to: String?, until: Long?) {
        val p = mutableMapOf("to" to (to?.let { js(it) } ?: jsNull))
        if (until != null) p["until"] = js(until.toDouble())
        request("setDelegation", p)
    }
    /** Leaving this Tucano for good. */
    suspend fun leave() { request("leave") }
    suspend fun watch(r: Routine, on: Boolean) = act("watchRoutine", mapOf("id" to js(r.id), "on" to js(on)), t("Não consegui mudar o aviso."))
    /** May change this routine: admins any; a member their own. */
    fun canEdit(r: Routine): Boolean = isAdmin || (!r.isTeams && (r.owner == null || r.owner == you))
    suspend fun forget(m: sh.tucano.core.Memory) = act("forgetMemory", mapOf("id" to js(m.id)), t("Não consegui esquecer."))

    suspend fun dm(agent: Agent): String? {
        conversations.firstOrNull { !it.isChannel && it.name == agent.id }?.let { return it.id }
        val id = runCatching { link.call("openDm", mapOf("agentId" to js(agent.id)))?.plain }.getOrNull()
        if (id != null) return id
        problem = t("Não consegui abrir a conversa com %@.", agent.name)
        return null
    }

    suspend fun wiki(): WikiIndex = request("wiki", emptyMap(), WikiIndex)
    suspend fun wikiPage(title: String): WikiPage = request("wikiPage", mapOf("title" to js(title)), WikiPage)
    suspend fun wikiSearch(q: String): List<WikiHit> = request("wikiSearch", mapOf("q" to js(q)), WikiHit.list)

    fun go(r: Route) { route = r }

    /** What an agent showed with a message. */
    fun artifacts(messageId: String): List<Artifact> = artifacts.filter { it.messageId == messageId }

    /** A file of the server's, signed in; pictures are kept while the app runs. */
    private val fetched = HashMap<String, ByteArray>()
    suspend fun fetch(path: String): ByteArray {
        fetched[path]?.let { return it }
        val d = link.fetch(path)
        if (d.size < 8_000_000) fetched[path] = d
        return d
    }

    suspend fun upload(uri: android.net.Uri, name: String): String = try {
        link.uploadStream(name) { context.contentResolver.openInputStream(uri) ?: throw java.io.IOException() }
    } catch (e: Link.Failure.Refused) {
        throw Refusal(e.why)
    } catch (e: Exception) {
        if (e is kotlinx.coroutines.CancellationException) throw e
        throw Refusal(t("Não consegui enviar o arquivo."))
    }

    /** A page an agent serves on the server (http://127.0.0.1:<port>/…), at the address the phone reaches it by. */
    fun reachable(url: String): String? {
        val u = runCatching { URI(url) }.getOrNull() ?: return null
        if (u.scheme != "http" || (u.host != "127.0.0.1" && u.host != "localhost") || u.port <= 0) return null
        var path = if (u.rawPath.isNullOrEmpty()) "/" else u.rawPath
        if (u.rawQuery != null) path += "?" + u.rawQuery
        return server.origin.toString().trimEnd('/') + "/preview/${u.port}$path"
    }

    // MARK: what the "Tucano completo" did, now here: the same calls its page makes

    /** A call whose refusal the form shows: it throws the server's own words. */
    suspend fun request(method: String, params: Map<String, JSON> = emptyMap()): JSON? = try {
        link.call(method, params)
    } catch (e: Link.Failure.Refused) {
        throw Refusal(e.why)
    } catch (e: Exception) {
        if (e is kotlinx.coroutines.CancellationException) throw e
        throw Refusal(t("Sem conexão com o seu Tucano."), offline = true)
    }

    suspend fun <T> request(method: String, params: Map<String, JSON>, type: Decodable<T>): T {
        val json = request(method, params) ?: throw Refusal(t("Resposta vazia do servidor."))
        return try { json.decode(type) } catch (e: DecodingError) { throw Refusal(t("Resposta inesperada do servidor.")) }
    }

    /** Fire and forget, with a banner when it fails. */
    suspend fun perform(method: String, params: Map<String, JSON> = emptyMap(), failed: String) = act(method, params, failed)

    // the wiki's pending changes
    suspend fun wikiChanges(state: String = "pending"): List<WikiChange> = request("wikiChanges", mapOf("state" to js(state)), WikiChange.list)
    suspend fun applyWikiChange(id: String): WikiChange = request("wikiApplyChange", mapOf("id" to js(id)), WikiChange)
    suspend fun refuseWikiChange(id: String) { request("wikiRefuseChange", mapOf("id" to js(id))) }
    suspend fun saveWikiPage(title: String, body: String, kind: String?, expectedHash: String?): WikiPage {
        val p = mutableMapOf("title" to js(title), "body" to js(body))
        if (!kind.isNullOrEmpty()) p["kind"] = js(kind)
        if (!expectedHash.isNullOrEmpty()) p["expectedHash"] = js(expectedHash)
        return request("wikiSave", p, WikiPage)
    }

    // agents
    /** An agent's whole record, as the server keeps it, with the person's changes on top. */
    suspend fun saveAgent(agent: Map<String, JSON>, channels: List<String>) {
        request("saveAgent", mapOf("agent" to jsObj(agent), "channelIds" to jsArr(channels.map { js(it) })))
    }
    /** Whom an agent answers to (null: no one), keeping everything else of it and its channels. */
    suspend fun setBoss(agent: Agent, boss: String?) {
        val r = agent.raw.toMutableMap()
        if (boss == null) r.remove("reportsTo") else r["reportsTo"] = js(boss)
        saveAgent(r, conversations.filter { it.isChannel && agent.id in it.members }.map { it.id })
    }
    /** Whether an agent is the person's entry point, over the sectors, keeping everything else of it. */
    suspend fun setEntry(agent: Agent, on: Boolean) {
        val r = agent.raw.toMutableMap()
        r["entry"] = js(on)
        saveAgent(r, conversations.filter { it.isChannel && agent.id in it.members }.map { it.id })
    }
    /** A sector's name and what it solves, kept on its head (empty: none), with everything else of it as it was. */
    suspend fun setSector(head: Agent, name: String, does: String) {
        val r = head.raw.toMutableMap()
        r["sectorName"] = js(name)
        r["sectorDoes"] = js(does)
        saveAgent(r, conversations.filter { it.isChannel && head.id in it.members }.map { it.id })
    }
    /** The work handed down that is still out, between agents this person sees. */
    val openAsks: List<Ask> get() = asks.filter { it.isOpen && agent(it.from) != null && agent(it.to) != null }
    /** Where a piece of handed work was delivered, as a list names it: "#dados", or "DM". */
    fun place(conversationId: String): String? {
        val c = conversation(conversationId) ?: return null
        return if (c.isChannel) "#${c.name}" else t("DM")
    }
    /** Opens a request where it lives: its thread in a channel, or the direct conversation it is in. */
    fun open(ref: AskRef) = open(ref.conversationId, ref.workThread)
    fun open(ask: Ask) = open(ask.conversationId, ask.workThread)
    private fun open(conversationId: String, root: String) {
        val c = conversation(conversationId) ?: return
        go(if (c.isChannel) Route.Thread(conversationId, root) else Route.Chat(conversationId))
    }
    suspend fun archiveAgent(id: String, archived: Boolean) { request("archiveAgent", mapOf("id" to js(id), "archived" to js(archived))) }
    suspend fun createFromDraft(messageId: String): String? = request("createFromDraft", mapOf("messageId" to js(messageId)))?.obj?.get("conversationId")?.plain
    suspend fun dismissDraft(messageId: String) = act("settleDraft", mapOf("messageId" to js(messageId)), t("Não consegui descartar."))
    /** The Tuca's conversation: where agents get made by talking. */
    suspend fun tuca(): String? = request("ensureTuca")?.obj?.get("conversationId")?.plain

    /** The model a new agent gets: Sonnet with Claude, Luna with Codex, else the first another signed-in AI lists. (FirstAgent.swift) */
    suspend fun everydayModel(): String {
        val engines = settings.raw["engines"]?.obj ?: return "sonnet"
        fun ready(e: String): Boolean {
            val s = engines[e]?.obj ?: return false
            return s["loggedIn"]?.bool == true && s["soon"]?.bool != true && s["off"]?.bool != true && s["route"]?.str != "gateway"
        }
        if (ready("claude")) return "sonnet"
        if (ready("codex")) return "gpt-5.6-luna"
        for (e in listOf("opencode", "pi", "antigravity", "cursor", "grok")) {
            if (!ready(e)) continue
            val first = runCatching { request("engineModels", mapOf("engine" to js(e)))?.obj?.get("models")?.arr?.firstOrNull()?.plain }.getOrNull()
            if (!first.isNullOrEmpty()) return "$e:$first"
        }
        return "sonnet"
    }

    // channels
    suspend fun createChannel(name: String): String? = request("createChannel", mapOf("name" to js(name)))?.plain
    suspend fun renameChannel(id: String, name: String) { request("renameChannel", mapOf("id" to js(id), "name" to js(name))) }
    suspend fun setTopic(id: String, topic: String) { request("setTopic", mapOf("id" to js(id), "topic" to js(topic))) }
    suspend fun setMembers(id: String, agents: List<String>) { request("setChannelMembers", mapOf("id" to js(id), "agentIds" to jsArr(agents.map { js(it) }))) }
    suspend fun deleteConversation(id: String) { request("deleteConversation", mapOf("id" to js(id))) }

    // routines
    suspend fun saveRoutine(routine: Map<String, JSON>) { request("saveRoutine", mapOf("routine" to jsObj(routine))) }
    suspend fun removeRoutine(id: String) { request("removeRoutine", mapOf("id" to js(id))) }
    suspend fun checkTrigger(trigger: JSON): String = request("checkTrigger", mapOf("trigger" to trigger))?.plain ?: ""

    // connectors
    suspend fun addConnector(input: Map<String, JSON>): String? = request("addConnector", mapOf("input" to jsObj(input)))?.plain
    suspend fun authorizeConnector(id: String): String? = request("authorizeConnector", mapOf("id" to js(id)))?.obj?.get("url")?.plain
    suspend fun setConnectorToken(id: String, token: String) { request("setConnectorToken", mapOf("id" to js(id), "token" to js(token))) }
    suspend fun updateTool(connector: String, tool: String, patch: Map<String, JSON>) =
        act("updateTool", mapOf("connectorId" to js(connector), "name" to js(tool), "patch" to jsObj(patch)), t("Não consegui mudar a ferramenta."))

    // skills
    suspend fun saveSkill(skill: Map<String, JSON>) { request("saveSkill", mapOf("skill" to jsObj(skill))) }

    // settings
    suspend fun updateSettings(patch: Map<String, JSON>) = act("updateSettings", mapOf("patch" to jsObj(patch)), t("Não consegui salvar a configuração."))

    private suspend fun act(method: String, params: Map<String, JSON>, failed: String) {
        try {
            link.call(method, params)
        } catch (e: Link.Failure.Refused) {
            problem = "$failed ${e.why}"
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            problem = failed
        }
    }

    /** Launch from a click: the screens' Task { … }. */
    fun launch(block: suspend CoroutineScope.() -> Unit): Job = scope.launch(block = block)

    private var registeredToken: String? = null
    private var pushJob: Job? = null

    fun registerPush() {
        if (phase != Phase.Live || task == null) return
        if (foreground) Push.liveServer = server.id
        if (pushJob?.isActive == true) return
        pushJob = scope.launch {
            for (wait in listOf(0L, 5_000L, 30_000L, 120_000L)) {
                delay(wait)
                if (phase != Phase.Live) return@launch
                try {
                    val token = Push.token(context)
                    if (token == registeredToken) return@launch
                    val handle = token?.let { js(Push.handle(it)) } ?: jsNull
                    val result = link.call("setPush", mapOf("handle" to handle, "tag" to js(server.id)))
                    registeredToken = if (result?.obj?.get("on")?.bool == true) token else null
                    return@launch
                } catch (e: kotlinx.coroutines.CancellationException) {
                    throw e
                } catch (_: Link.Failure.Refused) {
                    return@launch // Older Tucano without setPush.
                } catch (_: Exception) {
                    // A temporary failure keeps local notifications working.
                }
            }
        }
    }
}
