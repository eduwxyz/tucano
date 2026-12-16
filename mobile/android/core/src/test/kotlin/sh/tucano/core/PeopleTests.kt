package sh.tucano.core

import kotlinx.coroutines.flow.produceIn
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Assume.assumeTrue
import org.junit.Test

/** A Tucano shared by several people (src/core/people.ts), as the app reads it. */
class PeopleTests {
    private fun <T> decode(json: String, type: Decodable<T>): T = JSON.parse(json).decode(type)

    @Test
    fun `a person's message is theirs, an older server's 'me' still reads as a person`() {
        val m = decode("""{"id":"m","conversationId":"c","author":{"kind":"person","id":"p1"},"text":"Oi","at":1}""", Message)
        assertTrue(m.author == Author.Person("p1") && m.author.personId == "p1" && m.author.isHuman && m.author.agentId == null)
        val old = decode("""{"id":"m","conversationId":"c","author":{"kind":"me"},"text":"Oi","at":1}""", Message)
        assertTrue(old.author == Author.Me && old.author.isHuman)
        val agent = decode("""{"id":"m","conversationId":"c","author":{"kind":"agent","id":"a"},"text":"","at":1}""", Message)
        assertTrue(!agent.author.isHuman)
    }

    @Test
    fun `the snapshot says who I am, who's in, and what waits on me`() {
        val s = decode(
            """
            {"agents":[],"messages":[],"you":"p2","needsName":false,
             "people":[{"id":"p1","name":"Eduardo","role":"owner","about":""},{"id":"p2","name":"Ana Souza","role":"member","about":"vendas","delegateTo":"p1","delegateUntil":99999999999999}],
             "former":[{"id":"p0","name":"Bia"}],
             "inbox":{"approvals":[],"questions":[{"id":"q","conversationId":"c","agentId":"a","text":"Pra quando?","askedTo":"p2","requestedBy":"p1","state":"open","deadlineAt":1,"createdAt":1}],"proposals":[{"id":"x"}]}}
            """, Snapshot,
        )
        assertTrue(s.you == "p2" && s.people.size == 2 && s.former.firstOrNull()?.name == "Bia")
        assertTrue(s.people[1].covering() == "p1" && !s.people[1].isAdmin && s.people[0].isAdmin)
        assertTrue(s.inbox?.questions?.firstOrNull()?.askedTo == "p2" && s.inbox.proposals == 1)
        val older = decode("""{"agents":[],"messages":[]}""", Snapshot)
        assertTrue(older.you == null && older.people.isEmpty() && older.inbox == null)
    }

    @Test
    fun `a question in someone's DM waits for their yes before it reaches another person`() {
        val q = decode("""{"id":"q","agentId":"a","text":"?","askedTo":"p2","requestedBy":"p1","confirm":"pending","state":"open","deadlineAt":1,"createdAt":1}""", Question)
        assertTrue(q.needsConfirm && q.conversationId == null)
    }

    @Test
    fun `people and the inbox come down the stream`() {
        ((Incoming.parse("message", """{"event":{"type":"people","people":[{"id":"p1","name":"Ana","role":"admin","about":""}],"former":[]}}""") as? Incoming.Event)?.event as? Event.People)?.let {
            assertTrue(it.people.firstOrNull()?.role == "admin" && it.former.isEmpty())
        } ?: fail("people")
        ((Incoming.parse("message", """{"event":{"type":"inbox","inbox":{"approvals":[],"questions":[]}}}""") as? Incoming.Event)?.event as? Event.Inbox)?.let {
            assertTrue(it.inbox.questions.isEmpty())
        } ?: fail("inbox")
    }

    @Test
    fun `a memory is someone's own, or an agent's`() {
        val own = decode("""{"id":"m","text":"x","scope":"person:p1"}""", Memory)
        assertTrue(own.person == "p1" && own.agentScope == null)
        val old = decode("""{"id":"m","text":"x","scope":"me"}""", Memory)
        assertEquals("me", old.person)
        val agents = decode("""{"id":"m","text":"x","scope":"agent-1"}""", Memory)
        assertTrue(agents.person == null && agents.agentScope == "agent-1")
    }

    @Test
    fun `@ calls a person by the first name, plain`() {
        for ((name, handle) in listOf("Ana Souza" to "ana", "João Pedro" to "joao", "  Élise " to "elise", "O'Neil" to "oneil")) {
            assertEquals(name, handle, Person("p", name).handle)
        }
    }

    @Test
    fun `an invite link opens the join, only on the server's own address`() {
        val p = assertNotNullOf(Pairing.parse("https://ana.example.com/?invite=AbCdEfGhIjKlMnOpQrStUv"))
        assertTrue(p.invite == "AbCdEfGhIjKlMnOpQrStUv" && p.token == null && p.code == null && p.origin.toString() == "https://ana.example.com")
        assertNull(Pairing.parse("https://ana.example.com/other?invite=AbCdEfGhIjKlMnOpQrStUv"))
        assertNull(Pairing.parse("http://ana.example.com/?invite=AbCdEfGhIjKlMnOpQrStUv")) // plain http only on this device
        assertNull(Pairing.parse("https://ana.example.com/?invite=short"))
        assertNull(Pairing.parse("tucano://connect?url=https://ana.example.com&invite=AbCdEfGhIjKlMnOpQrStUv"))
    }

    @Test
    fun `a key the server made is a person's or an older device's`() {
        assertTrue(Pairing.isKey("p_" + "a".repeat(43)))
        assertTrue(Pairing.isKey("d_" + "a".repeat(43)))
        assertTrue(!Pairing.isKey("x_" + "a".repeat(43)))
        assertTrue(!Pairing.isKey("p_short"))
    }
}

/** Joining a real server by an invite, when TUCANO_TEST_INVITE has its link (it makes a person there). */
class LiveJoinTests {
    @Test
    fun `an invite and a name become a key of one's own, and the server says who that is`() = runBlocking {
        val raw = env("TUCANO_TEST_INVITE")
        assumeTrue(raw != null)
        val p = assertNotNullOf(Pairing.parse(raw!!))
        val invite = assertNotNullOf(p.invite)
        val info = Pairing.inviteInfo(p.origin, invite)
        assertNotNull(info)
        val key = Pairing.join(p.origin, invite, "Teste do Android")
        assertTrue(Pairing.isKey(key))
        try { Pairing.join(p.origin, invite, "De novo"); fail("a used invite") } catch (e: Pairing.RedeemError) {}
        val link = Link(p.origin, key)
        val events = link.incoming().produceIn(this)
        if (withTimeout(30_000) { events.receive() } !is Incoming.Hello) fail("no hello")
        val snap = link.call("snapshot", type = Snapshot)
        val me = assertNotNullOf(snap.people.firstOrNull { it.id == snap.you })
        assertTrue(me.name == "Teste do Android" && me.role == "member")
        link.stop()
        events.cancel()
    }
}

/** A live test's setting: unset or empty is off. */
internal fun env(name: String): String? = System.getenv(name)?.takeIf { it.isNotEmpty() }

internal fun <T : Any> assertNotNullOf(value: T?, message: String = "nil"): T = value ?: throw AssertionError(message)
