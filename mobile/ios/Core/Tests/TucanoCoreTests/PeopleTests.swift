import Foundation
import Testing
@testable import TucanoCore

/// A Tucano shared by several people (src/core/people.ts), as the app reads it.
@Suite("A Tucano with people")
struct PeopleTests {
    private func decode<T: Decodable>(_ json: String, as: T.Type = T.self) throws -> T { try JSONDecoder().decode(T.self, from: Data(json.utf8)) }

    @Test("a person's message is theirs; an older server's 'me' still reads as a person")
    func authors() throws {
        let m = try decode(#"{"id":"m","conversationId":"c","author":{"kind":"person","id":"p1"},"text":"Oi","at":1}"#, as: Message.self)
        #expect(m.author == .person("p1") && m.author.personId == "p1" && m.author.isHuman && m.author.agentId == nil)
        let old = try decode(#"{"id":"m","conversationId":"c","author":{"kind":"me"},"text":"Oi","at":1}"#, as: Message.self)
        #expect(old.author == .me && old.author.isHuman)
        let agent = try decode(#"{"id":"m","conversationId":"c","author":{"kind":"agent","id":"a"},"text":"","at":1}"#, as: Message.self)
        #expect(!agent.author.isHuman)
    }

    @Test("the snapshot says who I am, who's in, and what waits on me")
    func snapshot() throws {
        let s = try decode(#"""
        {"agents":[],"messages":[],"you":"p2","needsName":false,
         "people":[{"id":"p1","name":"Eduardo","role":"owner","about":""},{"id":"p2","name":"Ana Souza","role":"member","about":"vendas","delegateTo":"p1","delegateUntil":99999999999999}],
         "former":[{"id":"p0","name":"Bia"}],
         "inbox":{"approvals":[],"questions":[{"id":"q","conversationId":"c","agentId":"a","text":"Pra quando?","askedTo":"p2","requestedBy":"p1","state":"open","deadlineAt":1,"createdAt":1}],"proposals":[{"id":"x"}]}}
        """#, as: Snapshot.self)
        #expect(s.you == "p2" && s.people.count == 2 && s.former.first?.name == "Bia")
        #expect(s.people[1].covering() == "p1" && !s.people[1].isAdmin && s.people[0].isAdmin)
        #expect(s.inbox?.questions.first?.askedTo == "p2" && s.inbox?.proposals.first?.messageId == "x")
        let older = try decode(#"{"agents":[],"messages":[]}"#, as: Snapshot.self)
        #expect(older.you == nil && older.people.isEmpty && older.inbox == nil)
    }

    @Test("a question in someone's DM waits for their yes before it reaches another person")
    func confirm() throws {
        let q = try decode(#"{"id":"q","agentId":"a","text":"?","askedTo":"p2","requestedBy":"p1","confirm":"pending","state":"open","deadlineAt":1,"createdAt":1}"#, as: Question.self)
        #expect(q.needsConfirm && q.conversationId == nil)
    }

    @Test("people and the inbox come down the stream")
    func events() {
        if case .event(.people(let list, let former))? = Incoming.parse(event: "message", data: #"{"event":{"type":"people","people":[{"id":"p1","name":"Ana","role":"admin","about":""}],"former":[]}}"#) {
            #expect(list.first?.role == "admin" && former.isEmpty)
        } else { Issue.record("people") }
        if case .event(.inbox(let i))? = Incoming.parse(event: "message", data: #"{"event":{"type":"inbox","inbox":{"approvals":[],"questions":[]}}}"#) {
            #expect(i.questions.isEmpty)
        } else { Issue.record("inbox") }
    }

    @Test("a memory is someone's own, or an agent's")
    func memories() throws {
        let own = try decode(#"{"id":"m","text":"x","scope":"person:p1"}"#, as: Memory.self)
        #expect(own.person == "p1" && own.agentScope == nil)
        let old = try decode(#"{"id":"m","text":"x","scope":"me"}"#, as: Memory.self)
        #expect(old.person == "me")
        let agents = try decode(#"{"id":"m","text":"x","scope":"agent-1"}"#, as: Memory.self)
        #expect(agents.person == nil && agents.agentScope == "agent-1")
    }

    @Test("@ calls a person by the first name, plain", arguments: [("Ana Souza", "ana"), ("João Pedro", "joao"), ("  Élise ", "elise"), ("O'Neil", "oneil")])
    func handle(name: String, handle: String) {
        #expect(Person(id: "p", name: name).handle == handle)
    }

    @Test("an invite link opens the join, only on the server's own address")
    func invite() throws {
        let p = try #require(Pairing.parse("https://ana.example.com/?invite=AbCdEfGhIjKlMnOpQrStUv"))
        #expect(p.invite == "AbCdEfGhIjKlMnOpQrStUv" && p.token == nil && p.code == nil && p.origin.absoluteString == "https://ana.example.com")
        #expect(Pairing.parse("https://ana.example.com/other?invite=AbCdEfGhIjKlMnOpQrStUv") == nil)
        #expect(Pairing.parse("http://ana.example.com/?invite=AbCdEfGhIjKlMnOpQrStUv") == nil) // plain http only on this device
        #expect(Pairing.parse("https://ana.example.com/?invite=short") == nil)
        #expect(Pairing.parse("tucano://connect?url=https://ana.example.com&invite=AbCdEfGhIjKlMnOpQrStUv") == nil)
    }

    @Test("a key the server made is a person's or an older device's")
    func keys() {
        #expect(Pairing.isKey("p_" + String(repeating: "a", count: 43)))
        #expect(Pairing.isKey("d_" + String(repeating: "a", count: 43)))
        #expect(!Pairing.isKey("x_" + String(repeating: "a", count: 43)))
        #expect(!Pairing.isKey("p_short"))
    }
}

/// Joining a real server by an invite, when TUCANO_TEST_INVITE has its link (it makes a person there).
@Suite("Joining a real server", .enabled(if: ProcessInfo.processInfo.environment["TUCANO_TEST_INVITE"] != nil))
struct LiveJoinTests {
    @Test("an invite and a name become a key of one's own, and the server says who that is")
    func join() async throws {
        let p = try #require(Pairing.parse(ProcessInfo.processInfo.environment["TUCANO_TEST_INVITE"]!))
        let invite = try #require(p.invite)
        let info = await Pairing.inviteInfo(origin: p.origin, invite: invite)
        #expect(info != nil)
        let key = try await Pairing.join(origin: p.origin, invite: invite, name: "Teste do iPhone")
        #expect(Pairing.isKey(key))
        await #expect(throws: Pairing.RedeemError.self) { _ = try await Pairing.join(origin: p.origin, invite: invite, name: "De novo") }
        let link = Link(origin: p.origin, token: key)
        var events = await link.incoming().makeAsyncIterator()
        guard case .hello = await events.next() else { Issue.record("no hello"); return }
        let snap = try await link.call("snapshot", as: Snapshot.self)
        let me = try #require(snap.people.first { $0.id == snap.you })
        #expect(me.name == "Teste do iPhone" && me.role == "member")
        await link.stop()
    }
}
