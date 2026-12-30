import Foundation
import Testing
@testable import TucanoCore

@Suite("Who answers to whom")
struct OrgTests {
    // orion ← atlas, bento, clara; bento ← nico, vera; clara ← otto; solo alone
    private let team = [
        Agent(id: "orion", name: "Orion"), Agent(id: "atlas", name: "Atlas", reportsTo: "orion"), Agent(id: "bento", name: "Bento", reportsTo: "orion"),
        Agent(id: "clara", name: "Clara", reportsTo: "orion"), Agent(id: "nico", name: "Nico", reportsTo: "bento"), Agent(id: "vera", name: "Vera", reportsTo: "bento"),
        Agent(id: "otto", name: "Otto", reportsTo: "clara"), Agent(id: "solo", name: "Solo"),
    ]
    private func ids(_ list: [Agent]) -> [String] { list.map(\.id) }

    @Test("lists those straight below, and everyone below with the nearest first")
    func below() {
        #expect(ids(Org.direct("orion", in: team)) == ["atlas", "bento", "clara"])
        #expect(ids(Org.below("orion", in: team)) == ["atlas", "bento", "clara", "nico", "vera", "otto"])
        #expect(Org.depth(below: "orion", in: team) == 2)
        #expect(Org.depth(below: "solo", in: team) == 0)
    }

    @Test("passes over an archived agent: its people answer to whoever is above it")
    func archived() {
        var gone = team
        gone[2] = Agent(id: "bento", name: "Bento", reportsTo: "orion", archived: true)
        #expect(Org.boss(of: gone[4], in: gone)?.id == "orion")
        #expect(ids(Org.direct("orion", in: gone)) == ["atlas", "clara", "nico", "vera"])
    }

    @Test("refuses a boss that would close a loop, the Tuca and the archived, however long the line gets")
    func bosses() {
        #expect(Org.loops("orion", under: "nico", in: team))
        #expect(!Org.loops("nico", under: "orion", in: team))
        let more = team + [Agent(id: "tuca", name: "Tuca", kind: "tuca"), Agent(id: "old", name: "Old", archived: true)]
        #expect(ids(Org.bosses(for: "bento", in: more)) == ["orion", "atlas", "clara", "otto", "solo"])
        #expect(ids(Org.bosses(for: "atlas", in: more)) == ["orion", "bento", "clara", "nico", "vera", "otto", "solo"])
    }

    @Test("makes a sector of each tree, headed by its top, and tells how a request goes")
    func sectors() {
        // Two trees: orion's and mira's (mira ← lino ← tito). Solo heads none; Gil's boss is archived.
        let all = team + [
            Agent(id: "mira", name: "Mira", sectorName: " Financeiro "), Agent(id: "lino", name: "Lino", reportsTo: "mira"), Agent(id: "tito", name: "Tito", reportsTo: "lino"),
            Agent(id: "tuca", name: "Tuca", kind: "tuca"), Agent(id: "old", name: "Old", archived: true), Agent(id: "gil", name: "Gil", reportsTo: "old"),
        ]
        #expect(ids(Org.heads(in: all)) == ["orion", "mira"])
        #expect(Org.sector(of: "nico", in: all)?.id == "orion")
        #expect(Org.sector(of: "tito", in: all)?.id == "mira")
        #expect(Org.sector(of: "mira", in: all)?.id == "mira")
        #expect(Org.sector(of: "solo", in: all) == nil)
        #expect(Org.sector(of: "gil", in: all) == nil)
        #expect(Org.sectorName(all[8], of: "Setor de") == "Financeiro")
        #expect(Org.sectorName(all[0], of: "Setor de") == "Setor de Orion")
        #expect(Org.way(from: "orion", to: "nico", in: all) == .down)
        #expect(Org.way(from: "nico", to: "vera", in: all) == .peer)
        #expect(Org.way(from: "tito", to: "lino", in: all) == .up)
        #expect(Org.way(from: "tito", to: "mira", in: all) == .up) // straight to its sector's head, past Lino
        #expect(Org.way(from: "mira", to: "orion", in: all) == .sector)
        #expect(Org.way(from: "mira", to: "nico", in: all) == .peer) // not a head: the tree changed since
        #expect(Org.way(from: "mira", to: "mira", in: all) == .peer)
        // A request passed up travels every line between the two.
        #expect(Org.path(from: "mira", to: "tito", in: all) == ["mira", "lino", "tito"])
    }

    @Test("makes an agent the person chose the entry point, over the sectors and in none")
    func entry() {
        // Nothing is read off the tree: Orion over Bento's and Clara's teams heads one deep sector until chosen.
        #expect(Org.entries(in: team).isEmpty)
        #expect(ids(Org.heads(in: team)) == ["orion"])
        var all = team + [Agent(id: "mira", name: "Mira"), Agent(id: "lino", name: "Lino", reportsTo: "mira")]
        all[0] = Agent(id: "orion", name: "Orion", entry: true)
        #expect(ids(Org.entries(in: all)) == ["orion"])
        #expect(ids(Org.heads(in: all)) == ["bento", "clara", "mira"])
        #expect(Org.sector(of: "nico", in: all)?.id == "bento")
        #expect(Org.sector(of: "orion", in: all) == nil) // over the sectors, in none
        #expect(Org.sector(of: "atlas", in: all) == nil) // answers to the entry point, with no team of its own
        #expect(Org.way(from: "bento", to: "clara", in: all) == .sector)
        #expect(Org.way(from: "orion", to: "bento", in: all) == .sector) // down its own line, and still to a sector
        #expect(Org.way(from: "orion", to: "mira", in: all) == .sector)
        #expect(Org.way(from: "orion", to: "atlas", in: all) == .down)
        #expect(Org.way(from: "bento", to: "orion", in: all) == .up)
        #expect(Org.way(from: "nico", to: "bento", in: all) == .up)
        // Under someone, archived or the Tuca: not one. Alone and chosen: one all the same.
        let odd = [Agent(id: "solo", name: "Solo", entry: true), Agent(id: "x", name: "X"), Agent(id: "y", name: "Y", reportsTo: "x", entry: true), Agent(id: "old", name: "Old", archived: true, entry: true)]
        #expect(ids(Org.entries(in: odd)) == ["solo"])
        let wire = try? JSONDecoder().decode(Agent.self, from: Data(#"{"id":"a","name":"Orion","entry":true}"#.utf8))
        #expect(wire?.entry == true)
    }

    @Test("lays the tree out as rows, each branch under its head, and those alone apart")
    func rows() {
        let (tree, loose) = Org.rows(team + [Agent(id: "tuca", name: "Tuca", kind: "tuca")])
        #expect(tree.map { "\($0.level) \($0.agent.id)" } == ["0 orion", "1 atlas", "1 bento", "2 nico", "2 vera", "1 clara", "2 otto"])
        #expect(tree.filter(\.last).map(\.agent.id) == ["orion", "vera", "clara", "otto"])
        #expect(ids(loose) == ["solo"])
        let none = Org.rows([Agent(id: "a", name: "A"), Agent(id: "b", name: "B")])
        #expect(none.tree.isEmpty && ids(none.loose) == ["a", "b"])
    }

    @Test("places everyone on the board: me over the top, each one centered over its own, those alone under everything")
    func board() {
        let b = Org.board(team)
        // Four at the bottom (atlas, nico, vera, otto) make it four cells wide.
        #expect(b.width == 4 && b.rows == 5) // me, three levels of agents, and the row of those alone
        #expect(b.spots["atlas"] == Org.Spot(x: 0.5, y: 2))
        #expect(b.spots["nico"] == Org.Spot(x: 1.5, y: 3))
        #expect(b.spots["vera"] == Org.Spot(x: 2.5, y: 3))
        #expect(b.spots["bento"] == Org.Spot(x: 2, y: 2)) // over Nico and Vera
        #expect(b.spots["clara"] == Org.Spot(x: 3.5, y: 2))
        #expect(b.spots["orion"] == Org.Spot(x: 2, y: 1)) // over Atlas … Clara
        #expect(b.spots[Org.me] == Org.Spot(x: 2, y: 0))
        #expect(b.spots["solo"] == Org.Spot(x: 2, y: 4))
        #expect(b.lines.count == 7 && b.lines.first == .init(from: Org.me, to: "orion"))
        // No line yet: me over a row of everyone.
        let flat = Org.board([Agent(id: "a", name: "A"), Agent(id: "b", name: "B"), Agent(id: "c", name: "C")])
        #expect(flat.lines.isEmpty && flat.width == 3 && flat.rows == 2)
        #expect(flat.spots[Org.me] == Org.Spot(x: 1.5, y: 0) && flat.spots["b"] == Org.Spot(x: 1.5, y: 1))
        // A row of those alone wider than the tree: the tree sits in its middle.
        let wide = Org.board([Agent(id: "l", name: "L"), Agent(id: "t", name: "T", reportsTo: "l"), Agent(id: "x", name: "X"), Agent(id: "y", name: "Y"), Agent(id: "z", name: "Z")])
        #expect(wide.width == 3 && wide.spots["l"]?.x == 1.5 && wide.spots["x"]?.x == 0.5)
    }

    @Test("finds the way a piece of handed work goes down")
    func path() {
        #expect(Org.path(from: "orion", to: "nico", in: team) == ["orion", "bento", "nico"])
        #expect(Org.path(from: "orion", to: "solo", in: team).isEmpty)
        #expect(Org.shared("bento", "clara", in: team) == "orion")
        #expect(Org.shared("nico", "clara", in: team) == nil)
        #expect(Org.shared("orion", "solo", in: team) == nil)
    }

    @Test("reads who an agent answers to, and the work handed down, as the server sends them")
    func wire() throws {
        let agent = try JSONDecoder().decode(Agent.self, from: Data(#"{"id":"a","name":"Theo","reportsTo":"lia","sectorName":"Dados","sectorDoes":"Relatórios"}"#.utf8))
        #expect(agent.reportsTo == "lia" && agent.sectorName == "Dados" && agent.sectorDoes == "Relatórios")
        #expect(agent.raw["reportsTo"] == JSON.string("lia"))
        let m = try JSONDecoder().decode(Message.self, from: Data(#"{"id":"m","conversationId":"dm","author":{"kind":"agent","id":"lia"},"text":"Pedi.","at":1,"run":{"status":"done","steps":[],"delegations":[{"id":"d1","to":"theo","conversationId":"dados","rootId":"r1"}]}}"#.utf8))
        #expect(m.run?.asks.first?.rootId == "r1" && m.run?.ask == nil)
        let back = try JSONDecoder().decode(Message.self, from: Data(#"{"id":"m2","conversationId":"dm","author":{"kind":"agent","id":"theo"},"text":"Sobre o pedido em #dados:\n\nFeito.","at":2,"run":{"status":"done","steps":[],"delegation":{"id":"d1","to":"theo","conversationId":"dados","rootId":"r1","back":"result"}}}"#.utf8))
        #expect(back.run?.ask?.back == "result")
        let event = #"{"event":{"type":"delegations","delegations":[{"id":"d1","from":"lia","to":"theo","conversationId":"dados","rootId":"r1","text":"veja a conversão","state":"open","createdAt":5,"asking":"m9"}]}}"#
        if case .event(.asks(let list))? = Incoming.parse(event: "message", data: event) {
            #expect(list.count == 1 && list[0].isOpen && list[0].asking == "m9" && list[0].from == "lia")
        } else { Issue.record("asks") }
        let old = try JSONDecoder().decode(Snapshot.self, from: Data("{}".utf8))
        #expect(old.asks.isEmpty)
    }
}
