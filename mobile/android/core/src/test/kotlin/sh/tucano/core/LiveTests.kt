package sh.tucano.core

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.channels.ReceiveChannel
import kotlinx.coroutines.flow.produceIn
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.withTimeoutOrNull
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Assume.assumeTrue
import org.junit.Test

/** A line to the server in TUCANO_TEST_LINK, open, past its hello (null: the test is off). */
internal suspend fun CoroutineScope.liveLink(): Pair<Link, ReceiveChannel<Incoming>> {
    val raw = env("TUCANO_TEST_LINK")
    assumeTrue(raw != null)
    val pairing = Pairing.parse(raw!!) ?: throw AssertionError("TUCANO_TEST_LINK isn't a pairing link")
    val token = pairing.token ?: throw AssertionError("TUCANO_TEST_LINK: a link with a token or a device key, not a one-time code")
    val link = Link(pairing.origin, token, pairing.pin)
    val events = link.incoming().produceIn(this)
    val first = withTimeoutOrNull(30_000) { events.receive() }
    if (first !is Incoming.Hello) { link.stop(); events.cancel(); fail("no hello: $first") }
    return link to events
}

/** Against a real server, when TUCANO_TEST_LINK has its pairing link (never committed, never printed). */
class LiveTests {
    @Test
    fun `connects, reads the whole snapshot, and the wiki`() = runBlocking {
        val (link, events) = liveLink()
        val started = System.currentTimeMillis()
        val response = link.call("snapshot") as JSON.Object
        val snap = Snapshot.decode(response)
        println("snapshot in ${System.currentTimeMillis() - started} ms: ${snap.agents.size} agents, ${snap.conversations.size} conversations, ${snap.messages.size} messages, ${snap.approvals.size} approvals, ${snap.routines.size} routines, ${snap.memories.size} memories")
        assertTrue(snap.agents.isNotEmpty() && snap.messages.isNotEmpty())
        assertTrue(snap.messages.all { it.id.isNotEmpty() })
        // The snapshot's answer is marked in the stream, in its place.
        val synced = withTimeoutOrNull(10_000) { while (true) { if (events.receive() == Incoming.Synced) return@withTimeoutOrNull true } }
        assertEquals("Synced after the snapshot", true, synced)
        // Nothing the server sent was dropped: a list with one item the app can't read would come out empty.
        val raw = response.value
        val read = mapOf(
            "agents" to snap.agents, "conversations" to snap.conversations, "messages" to snap.messages, "approvals" to snap.approvals,
            "routines" to snap.routines, "memories" to snap.memories, "connectors" to snap.connectors, "skills" to snap.skills,
            "artifacts" to snap.artifacts, "computers" to snap.computers, "browsers" to snap.browsers, "people" to snap.people, "former" to snap.former,
        )
        for ((key, list) in read) assertEquals(key, (raw[key] as? JSON.Array)?.value?.size ?: 0, list.size)
        val wiki = link.call("wiki", type = WikiIndex)
        println("wiki: ${wiki.pages.size} pages, kinds: ${wiki.kinds.joinToString(", ")}")
        wiki.pages.firstOrNull()?.let { first ->
            val page = link.call("wikiPage", mapOf("title" to JSON.String(first.title)), type = WikiPage)
            assertEquals(first.title, page.title)
            println("page '${page.title}': ${Markdown.blocks(page.body).size} blocks")
        }
        link.stop()
        events.cancel()
    }
}

/** Sends a message and follows the reply live, as the chat does. Only with TUCANO_TEST_SEND (it spends a reply). */
class LiveReplyTests {
    @Test
    fun `a message goes up and the reply comes down, live`() = runBlocking {
        val name = env("TUCANO_TEST_SEND")
        assumeTrue(name != null)
        val (link, events) = liveLink()
        val snap = link.call("snapshot", type = Snapshot)
        val vera = assertNotNullOf(snap.agents.firstOrNull { it.name == name })
        val dm = assertNotNullOf(link.call("openDm", mapOf("agentId" to JSON.String(vera.id)))?.plain)
        val sentAt = System.currentTimeMillis()
        link.call("sendMessage", mapOf("conversationId" to JSON.String(dm), "text" to JSON.String("[teste do app Android] Responda só: ok")))
        var mine = false
        var working = false
        var deltas = 0
        var final: Message? = null
        while (final == null && System.currentTimeMillis() - sentAt < 120_000) {
            val next = withTimeoutOrNull(120_000 - (System.currentTimeMillis() - sentAt)) { events.receive() } ?: break
            val e = (next as? Incoming.Event)?.event ?: continue
            when {
                e is Event.Message && e.message.conversationId == dm -> {
                    val m = e.message
                    if (m.author == Author.Me || (snap.you != null && m.author.personId == snap.you)) mine = true
                    val run = m.run
                    if (m.author.agentId == vera.id && run != null) {
                        if (run.isWorking) working = true
                        if (run.status == "done") final = m
                    }
                }
                e is Event.Delta -> deltas += 1
            }
        }
        println("my message: $mine | working seen: $working | text pieces live: $deltas | reply in ${(System.currentTimeMillis() - sentAt) / 1000} s: ${final?.text?.take(60) ?: "none"}")
        assertTrue(mine && working && final != null)
        link.stop()
        events.cancel()
    }
}
