package sh.tucano.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/** Who answers to whom (OrgTests.swift). */
class OrgTests {
    // orion ← atlas, bento, clara; bento ← nico, vera; clara ← otto; solo alone
    private val team = listOf(
        Agent(id = "orion", name = "Orion"), Agent(id = "atlas", name = "Atlas", reportsTo = "orion"), Agent(id = "bento", name = "Bento", reportsTo = "orion"),
        Agent(id = "clara", name = "Clara", reportsTo = "orion"), Agent(id = "nico", name = "Nico", reportsTo = "bento"), Agent(id = "vera", name = "Vera", reportsTo = "bento"),
        Agent(id = "otto", name = "Otto", reportsTo = "clara"), Agent(id = "solo", name = "Solo"),
    )

    private fun ids(list: List<Agent>): List<String> = list.map { it.id }
    private fun <T> decode(json: String, type: Decodable<T>): T = JSON.parse(json).decode(type)

    @Test
    fun `lists those straight below, and everyone below with the nearest first`() {
        assertEquals(listOf("atlas", "bento", "clara"), ids(Org.direct("orion", team)))
        assertEquals(listOf("atlas", "bento", "clara", "nico", "vera", "otto"), ids(Org.below("orion", team)))
        assertEquals(2, Org.depth("orion", team))
        assertEquals(0, Org.depth("solo", team))
    }

    @Test
    fun `passes over an archived agent, its people answer to whoever is above it`() {
        val gone = team.toMutableList()
        gone[2] = Agent(id = "bento", name = "Bento", reportsTo = "orion", archived = true)
        assertEquals("orion", Org.boss(gone[4], gone)?.id)
        assertEquals(listOf("atlas", "clara", "nico", "vera"), ids(Org.direct("orion", gone)))
    }

    @Test
    fun `refuses a boss that would close a loop, the Tuca and the archived, however long the line gets`() {
        assertTrue(Org.loops("orion", "nico", team))
        assertFalse(Org.loops("nico", "orion", team))
        val more = team + listOf(Agent(id = "tuca", name = "Tuca", kind = "tuca"), Agent(id = "old", name = "Old", archived = true))
        assertEquals(listOf("orion", "atlas", "clara", "otto", "solo"), ids(Org.bosses("bento", more)))
        assertEquals(listOf("orion", "bento", "clara", "nico", "vera", "otto", "solo"), ids(Org.bosses("atlas", more)))
    }

    @Test
    fun `makes a sector of each tree, headed by its top, and tells how a request goes`() {
        // Two trees: orion's and mira's (mira ← lino ← tito). Solo heads none; Gil's boss is archived.
        val all = team + listOf(
            Agent(id = "mira", name = "Mira", sectorName = " Financeiro "), Agent(id = "lino", name = "Lino", reportsTo = "mira"), Agent(id = "tito", name = "Tito", reportsTo = "lino"),
            Agent(id = "tuca", name = "Tuca", kind = "tuca"), Agent(id = "old", name = "Old", archived = true), Agent(id = "gil", name = "Gil", reportsTo = "old"),
        )
        assertEquals(listOf("orion", "mira"), ids(Org.heads(all)))
        assertEquals("orion", Org.sector("nico", all)?.id)
        assertEquals("mira", Org.sector("tito", all)?.id)
        assertEquals("mira", Org.sector("mira", all)?.id)
        assertNull(Org.sector("solo", all))
        assertNull(Org.sector("gil", all))
        assertEquals("Financeiro", Org.sectorName(all[8], "Setor de"))
        assertEquals("Setor de Orion", Org.sectorName(all[0], "Setor de"))
        assertEquals(Org.Way.Down, Org.way("orion", "nico", all))
        assertEquals(Org.Way.Peer, Org.way("nico", "vera", all))
        assertEquals(Org.Way.Up, Org.way("tito", "lino", all))
        assertEquals(Org.Way.Up, Org.way("tito", "mira", all)) // straight to its sector's head, past Lino
        assertEquals(Org.Way.Sector, Org.way("mira", "orion", all))
        assertEquals(Org.Way.Peer, Org.way("mira", "nico", all)) // not a head: the tree changed since
        // A request passed up travels every line between the two.
        assertEquals(listOf("mira", "lino", "tito"), Org.path("mira", "tito", all))
    }

    @Test
    fun `makes an agent the person chose the entry point, over the sectors and in none`() {
        // Nothing is read off the tree: Orion over Bento's and Clara's teams heads one deep sector until chosen.
        assertEquals(emptyList<String>(), ids(Org.entries(team)))
        assertEquals(listOf("orion"), ids(Org.heads(team)))
        val all = (team + listOf(Agent(id = "mira", name = "Mira"), Agent(id = "lino", name = "Lino", reportsTo = "mira"))).toMutableList()
        all[0] = Agent(id = "orion", name = "Orion", entry = true)
        assertEquals(listOf("orion"), ids(Org.entries(all)))
        assertEquals(listOf("bento", "clara", "mira"), ids(Org.heads(all)))
        assertEquals("bento", Org.sector("nico", all)?.id)
        assertNull(Org.sector("orion", all)) // over the sectors, in none
        assertNull(Org.sector("atlas", all)) // answers to the entry point, with no team of its own
        assertEquals(Org.Way.Sector, Org.way("bento", "clara", all))
        assertEquals(Org.Way.Sector, Org.way("orion", "bento", all)) // down its own line, and still to a sector
        assertEquals(Org.Way.Sector, Org.way("orion", "mira", all))
        assertEquals(Org.Way.Down, Org.way("orion", "atlas", all))
        assertEquals(Org.Way.Up, Org.way("bento", "orion", all))
        assertEquals(Org.Way.Up, Org.way("nico", "bento", all))
        // Under someone, archived or the Tuca: not one. Alone and chosen: one all the same.
        val odd = listOf(
            Agent(id = "solo", name = "Solo", entry = true), Agent(id = "x", name = "X"), Agent(id = "y", name = "Y", reportsTo = "x", entry = true),
            Agent(id = "old", name = "Old", archived = true, entry = true),
        )
        assertEquals(listOf("solo"), ids(Org.entries(odd)))
        val wire = decode("""{"id":"a","name":"Orion","entry":true}""", Agent)
        assertEquals(true, wire.entry)
    }

    @Test
    fun `lays the tree out as rows, each branch under its head, and those alone apart`() {
        val (tree, loose) = Org.rows(team + Agent(id = "tuca", name = "Tuca", kind = "tuca"))
        assertEquals(listOf("0 orion", "1 atlas", "1 bento", "2 nico", "2 vera", "1 clara", "2 otto"), tree.map { "${it.level} ${it.agent.id}" })
        assertEquals(listOf("orion", "vera", "clara", "otto"), tree.filter { it.last }.map { it.agent.id })
        assertEquals(listOf("solo"), ids(loose))
        val none = Org.rows(listOf(Agent(id = "a", name = "A"), Agent(id = "b", name = "B")))
        assertTrue(none.tree.isEmpty())
        assertEquals(listOf("a", "b"), ids(none.loose))
    }

    @Test
    fun `places everyone on the board, me over the top, each one centered over its own, those alone under everything`() {
        val b = Org.board(team)
        // Four at the bottom (atlas, nico, vera, otto) make it four cells wide.
        assertEquals(4.0, b.width, 0.0)
        assertEquals(5, b.rows) // me, three levels of agents, and the row of those alone
        assertEquals(Org.Spot(0.5, 2.0), b.spots["atlas"])
        assertEquals(Org.Spot(1.5, 3.0), b.spots["nico"])
        assertEquals(Org.Spot(2.5, 3.0), b.spots["vera"])
        assertEquals(Org.Spot(2.0, 2.0), b.spots["bento"]) // over Nico and Vera
        assertEquals(Org.Spot(3.5, 2.0), b.spots["clara"])
        assertEquals(Org.Spot(2.0, 1.0), b.spots["orion"]) // over Atlas … Clara
        assertEquals(Org.Spot(2.0, 0.0), b.spots[Org.me])
        assertEquals(Org.Spot(2.0, 4.0), b.spots["solo"])
        assertEquals(7, b.lines.size)
        assertEquals(Org.Board.Line(Org.me, "orion"), b.lines.first())
        // No line yet: me over a row of everyone.
        val flat = Org.board(listOf(Agent(id = "a", name = "A"), Agent(id = "b", name = "B"), Agent(id = "c", name = "C")))
        assertTrue(flat.lines.isEmpty())
        assertEquals(3.0, flat.width, 0.0)
        assertEquals(2, flat.rows)
        assertEquals(Org.Spot(1.5, 0.0), flat.spots[Org.me])
        assertEquals(Org.Spot(1.5, 1.0), flat.spots["b"])
        // A row of those alone wider than the tree: the tree sits in its middle.
        val wide = Org.board(listOf(Agent(id = "l", name = "L"), Agent(id = "t", name = "T", reportsTo = "l"), Agent(id = "x", name = "X"), Agent(id = "y", name = "Y"), Agent(id = "z", name = "Z")))
        assertEquals(3.0, wide.width, 0.0)
        assertEquals(1.5, wide.spots["l"]?.x)
        assertEquals(0.5, wide.spots["x"]?.x)
    }

    @Test
    fun `finds the way a piece of handed work goes down`() {
        assertEquals(listOf("orion", "bento", "nico"), Org.path("orion", "nico", team))
        assertTrue(Org.path("orion", "solo", team).isEmpty())
        assertEquals("orion", Org.shared("bento", "clara", team))
        assertNull(Org.shared("nico", "clara", team))
        assertNull(Org.shared("orion", "solo", team))
    }

    @Test
    fun `reads who an agent answers to, and the work handed down, as the server sends them`() {
        val agent = decode("""{"id":"a","name":"Theo","reportsTo":"lia","sectorName":"Dados","sectorDoes":"Relatórios"}""", Agent)
        assertEquals("lia", agent.reportsTo)
        assertEquals("Dados", agent.sectorName)
        assertEquals("Relatórios", agent.sectorDoes)
        assertEquals(JSON.String("lia"), agent.raw["reportsTo"])
        val m = decode("""{"id":"m","conversationId":"dm","author":{"kind":"agent","id":"lia"},"text":"Pedi.","at":1,"run":{"status":"done","steps":[],"delegations":[{"id":"d1","to":"theo","conversationId":"dados","rootId":"r1"}]}}""", Message)
        assertEquals("r1", m.run?.asks?.firstOrNull()?.rootId)
        assertNull(m.run?.ask)
        val back = decode("""{"id":"m2","conversationId":"dm","author":{"kind":"agent","id":"theo"},"text":"Sobre o pedido em #dados:\n\nFeito.","at":2,"run":{"status":"done","steps":[],"delegation":{"id":"d1","to":"theo","conversationId":"dados","rootId":"r1","back":"result"}}}""", Message)
        assertEquals("result", back.run?.ask?.back)
        val event = """{"event":{"type":"delegations","delegations":[{"id":"d1","from":"lia","to":"theo","conversationId":"dados","rootId":"r1","text":"veja a conversão","state":"open","createdAt":5,"asking":"m9"}]}}"""
        val parsed = Incoming.parse("message", event)
        val list = ((parsed as? Incoming.Event)?.event as? Event.Asks)?.asks
        if (list == null) {
            fail("asks")
        } else {
            assertEquals(1, list.size)
            assertTrue(list[0].isOpen)
            assertEquals("m9", list[0].asking)
            assertEquals("lia", list[0].from)
        }
        val old = decode("{}", Snapshot)
        assertTrue(old.asks.isEmpty())
        // An older server: an agent with no one above it, a reply that handed nothing.
        assertNull(decode("""{"id":"a","name":"Theo"}""", Agent).reportsTo)
        assertTrue(decode("""{"status":"done","steps":[]}""", Run).let { it.ask == null && it.asks.isEmpty() })
    }
}
