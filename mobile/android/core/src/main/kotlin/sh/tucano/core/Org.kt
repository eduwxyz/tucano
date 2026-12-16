package sh.tucano.core

/**
 * Who answers to whom (the desktop's src/shared/org.ts, in the phone's words). An agent may answer to
 * another, which makes a tree: whoever is above hands work to anyone below, and what comes of it
 * goes back up. Each tree is a sector, headed by the agent at its top: an agent passes up to its own
 * boss or straight to its sector's head, and only heads ask another sector, through its head.
 * With no one answering to anyone there is no tree and everything works as before.
 * (Org.swift)
 */
object Org {
    /**
     * The agent `a` answers to. An archived one is passed over: whoever answered to it answers to
     * its own boss meanwhile.
     */
    fun boss(a: Agent, agents: List<Agent>): Agent? {
        val seen = mutableSetOf(a.id)
        var id = a.reportsTo
        while (true) {
            val next = id ?: return null
            if (!seen.add(next)) return null
            val b = agents.firstOrNull { it.id == next } ?: return null
            if (!b.archived) return b
            id = b.reportsTo
        }
    }

    /** Those who answer straight to `id`, as they were made. */
    fun direct(id: String, agents: List<Agent>): List<Agent> =
        agents.filter { !it.archived && it.id != id && boss(it, agents)?.id == id }

    /** Everyone below `id`, nearest first. A loop left by hand is walked once. */
    fun below(id: String, agents: List<Agent>): List<Agent> {
        val out = mutableListOf<Agent>()
        val seen = mutableSetOf(id)
        var level = direct(id, agents)
        while (level.isNotEmpty()) {
            val next = mutableListOf<Agent>()
            for (a in level) {
                if (!seen.add(a.id)) continue
                out.add(a)
                next += direct(a.id, agents)
            }
            level = next
        }
        return out
    }

    /** How deep the tree goes below `id`: 0 with no one. */
    fun depth(id: String, agents: List<Agent>): Int {
        val seen = mutableSetOf<String>()
        fun walk(id: String): Int {
            if (!seen.add(id)) return 0
            return direct(id, agents).filter { it.id !in seen }.fold(0) { deepest, a -> maxOf(deepest, 1 + walk(a.id)) }
        }
        return walk(id)
    }

    /** Whether `id` answering to `boss` would close a loop (or is itself, or is below itself). */
    fun loops(id: String, boss: String, agents: List<Agent>): Boolean =
        id == boss || below(id, agents).any { it.id == boss }

    /** Who `id` may answer to: any other agent that isn't below it, nor the Tuca. */
    fun bosses(id: String, agents: List<Agent>): List<Agent> =
        agents.filter { !it.archived && it.kind != "tuca" && !loops(id, it.id, agents) }

    // MARK: sectors

    /** The tops of the trees: those who answer to no agent and have someone below, the Tuca aside. */
    private fun tops(agents: List<Agent>): List<Agent> =
        agents.filter { !it.archived && it.kind != "tuca" && boss(it, agents) == null && direct(it.id, agents).isNotEmpty() }

    /**
     * The entry points: an agent the person chose as one that answers to no agent. It is over the
     * sectors and in none: the person talks to it, and those who answer to it and have someone below
     * head a sector each. A choice, never read off the tree: a deep sector has the same shape.
     */
    fun entries(agents: List<Agent>): List<Agent> =
        agents.filter { it.entry && !it.archived && it.kind != "tuca" && boss(it, agents) == null }

    /**
     * The sector heads: under an entry point, those who answer to it and have someone below; any
     * other top of a tree heads its own tree.
     */
    fun heads(agents: List<Agent>): List<Agent> {
        val chosen = entries(agents).map { it.id }.toSet()
        return tops(agents).flatMap { t -> if (t.id in chosen) direct(t.id, agents).filter { direct(it.id, agents).isNotEmpty() } else listOf(t) }
    }

    /**
     * The head of the sector `id` is in (itself, when it is one); none when it is in no sector: alone,
     * an entry point, or one who answers to an entry point with no team of its own.
     */
    fun sector(id: String, agents: List<Agent>): Agent? {
        val me = agents.firstOrNull { it.id == id }?.takeIf { !it.archived } ?: return null
        val all = heads(agents)
        val seen = mutableSetOf<String>()
        var at: Agent? = me
        while (at != null && seen.add(at.id)) {
            val a = at
            all.firstOrNull { it.id == a.id }?.let { return it }
            at = boss(a, agents)
        }
        return null
    }

    /** A sector's name as people read it: the one given on its head, or `of` and the head's name ("Setor de Rafa"). */
    fun sectorName(head: Agent, of: String): String {
        val given = (head.sectorName ?: "").trim()
        return given.ifEmpty { "$of ${head.name}" }
    }

    /**
     * How a request goes: down a branch, to a colleague, up (to its own boss or its sector's head),
     * or to another sector's head.
     */
    enum class Way { Down, Peer, Up, Sector }

    /** How `from` asking `to` goes. Between two that the tree no longer relates (it changed since), as between colleagues. */
    fun way(from: String, to: String, agents: List<Agent>): Way {
        if (from == to) return Way.Peer // a head and itself are not two sectors
        // To a sector's head from another head or from an entry point: a request to that sector, also
        // when it travels down the entry point's own line.
        val all = heads(agents)
        if (all.any { it.id == to } && (all.any { it.id == from } || entries(agents).any { it.id == from })) return Way.Sector
        if (below(from, agents).any { it.id == to }) return Way.Down
        if (shared(from, to, agents) != null) return Way.Peer
        val me = agents.firstOrNull { it.id == from }
        if (me != null && (boss(me, agents)?.id == to || (to != from && sector(from, agents)?.id == to))) return Way.Up
        return if (all.any { it.id == to }) Way.Sector else Way.Peer
    }

    /** One row of the tree as a list draws it: the agent, and how far in it sits (0 at the top). */
    data class Row(
        val agent: Agent,
        val level: Int,
        val last: Boolean, // the last of those that answer to the same agent
    ) {
        val id: String get() = agent.id
    }

    /** The tree top to bottom, each branch under its head, and apart those with no one above or below. */
    data class Rows(val tree: List<Row>, val loose: List<Agent>)

    fun rows(all: List<Agent>): Rows {
        val agents = all.filter { it.isTeam }
        val placed = mutableSetOf<String>()
        val tree = mutableListOf<Row>()
        fun add(a: Agent, level: Int, last: Boolean) {
            if (!placed.add(a.id)) return
            tree.add(Row(a, level, last))
            val kids = direct(a.id, agents).filter { it.id !in placed }
            kids.forEachIndexed { i, k -> add(k, level + 1, i == kids.size - 1) }
        }
        val tops = agents.filter { boss(it, agents) == null && direct(it.id, agents).isNotEmpty() }
        tops.forEachIndexed { i, t -> add(t, 0, i == tops.size - 1) }
        return Rows(tree, agents.filter { it.id !in placed })
    }

    /** Me, on the board: the one every line starts from. */
    const val me = "me"

    /** Where someone sits on the board, in cells: `x` across (the middle of its cell), `y` down (0 is me). */
    data class Spot(val x: Double, val y: Double)

    /**
     * The team as a board draws it: me at the top, each agent centered over those who answer to it,
     * those with no one above or below in a row under everything, and a line for each one that
     * answers to someone (from me, to whoever is at the top).
     */
    data class Board(
        val spots: Map<String, Spot> = emptyMap(),
        val lines: List<Line> = emptyList(),
        val width: Double = 1.0, // in cells
        val rows: Int = 1,
    ) {
        data class Line(val from: String, val to: String)
    }

    fun board(all: List<Agent>): Board {
        val agents = all.filter { it.isTeam }
        val spots = LinkedHashMap<String, Spot>()
        val lines = mutableListOf<Board.Line>()
        val placed = mutableSetOf<String>()
        var next = 0.0 // the next free cell at the bottom of a branch
        var deepest = 0
        fun place(a: Agent, level: Int): Double {
            placed.add(a.id)
            deepest = maxOf(deepest, level)
            val kids = direct(a.id, agents).filter { it.id !in placed }
            var x = next + 0.5
            if (kids.isEmpty()) {
                next += 1
            } else {
                val xs = kids.map { k -> lines.add(Board.Line(a.id, k.id)); place(k, level + 1) }
                x = (xs.first() + xs.last()) / 2
            }
            spots[a.id] = Spot(x, level.toDouble())
            return x
        }
        val tops = agents.filter { boss(it, agents) == null && direct(it.id, agents).isNotEmpty() }
        val xs = tops.map { t -> lines.add(Board.Line(me, t.id)); place(t, 1) }
        val loose = agents.filter { it.id !in placed }
        val tree = maxOf(next, 1.0)
        val width = maxOf(tree, loose.size.toDouble())
        // The narrower of the two (the tree, the row of those alone) sits in the middle of the other.
        val shift = (width - tree) / 2
        if (shift > 0) for (id in spots.keys.toList()) spots[id] = spots.getValue(id).let { it.copy(x = it.x + shift) }
        spots[me] = Spot(if (xs.isEmpty()) width / 2 else (xs.first() + xs.last()) / 2 + shift, 0.0)
        val row = (deepest + 1).toDouble()
        loose.forEachIndexed { i, a -> spots[a.id] = Spot((width - loose.size) / 2 + i + 0.5, row) }
        return Board(spots, lines, width, deepest + 1 + if (loose.isEmpty()) 0 else 1)
    }

    /** The agent two colleagues both answer to, when they do: a request between them goes by it. */
    fun shared(a: String, b: String, agents: List<Agent>): String? {
        if (a == b) return null
        val x = agents.firstOrNull { it.id == a } ?: return null
        val y = agents.firstOrNull { it.id == b } ?: return null
        val bx = boss(x, agents) ?: return null
        val by = boss(y, agents) ?: return null
        return if (bx.id == by.id) bx.id else null
    }

    /** The agents a piece of handed work passes through, from whoever asked down to whoever does it. */
    fun path(from: String, to: String, agents: List<Agent>): List<String> {
        val ids = mutableListOf(to)
        val seen = mutableSetOf(to)
        var at = agents.firstOrNull { it.id == to }
        while (at != null && at.id != from) {
            val b = boss(at, agents) ?: return emptyList()
            if (!seen.add(b.id)) return emptyList()
            ids.add(0, b.id)
            at = b
        }
        return ids
    }
}
