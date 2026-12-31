import Foundation
import Testing
@testable import TucanoCore

/// Several things asked at once, as Tucano 0.9.2 sends them: which thing each request is part of, and how it stands.
@Suite("The things asked, and how each stands")
struct ThingsTests {
    private func decode<T: Decodable>(_ json: String, as: T.Type = T.self) throws -> T { try JSONDecoder().decode(T.self, from: Data(json.utf8)) }
    private func ref(_ id: String, _ subject: String?, _ piece: String?, to: String = "rui") -> String {
        #"{"id":"\#(id)","to":"\#(to)","conversationId":"c","rootId":"r\#(id)","threadId":"t"\#(subject.map { #","subject":"\#($0)""# } ?? "")\#(piece.map { #","piece":"\#($0)""# } ?? "")}"#
    }
    private func reply(_ id: String, _ from: Double, _ to: Double?, by: String = "duda", handed: String? = nil, asks: [String] = [], status: String? = nil) throws -> Message {
        try decode(#"{"id":"\#(id)","conversationId":"c","threadId":"t","author":{"kind":"agent","id":"\#(by)"},"text":"\#(id)","at":\#(from),"run":{"status":"\#(status ?? (to == nil ? "working" : "done"))","steps":[],"job":"m","startedAt":\#(from)\#(to.map { ",\"endedAt\":\($0)" } ?? "")\#(handed.map { ",\"handed\":\"\($0)\"" } ?? ""),"delegations":[\#(asks.joined(separator: ","))]}}"#)
    }
    private func open(_ id: String) throws -> Ask { try decode(#"{"id":"\#(id)","from":"duda","to":"rui","conversationId":"c","rootId":"r\#(id)","state":"open","createdAt":1}"#) }
    private func read(_ m: [Message], _ asks: [Ask] = []) -> [String] {
        Thing.of(m, asks: asks) { $0.run?.status == "waiting_approval" }.map { t in "\(t.name) \(t.state): " + t.parts.map { "\($0.name) \($0.state)" }.joined(separator: ", ") }
    }

    @Test("a line per thing, whole only once whoever leads read it and asked for nothing more")
    func perThing() throws {
        let lead = try reply("l1", 0, 1, asks: [ref("a", "Café", "Pesquisa"), ref("b", "Gelo", "Pesquisa")])
        let a = try reply("ra", 1, 5, by: "rui", handed: "a")
        #expect(read([lead, a], [try open("b")]) == ["Café ready: Pesquisa done", "Gelo now: Pesquisa queued"])
        let more = try reply("l2", 5, 6, asks: [ref("c", "Café", "Roteiro", to: "bia")])
        let c = try reply("rc", 6, 8, by: "bia", handed: "c")
        let end = try reply("l3", 8, 9)
        #expect(read([lead, a, more, c, end], [try open("b")]) == ["Café done: Pesquisa done, Roteiro done", "Gelo now: Pesquisa queued"])
    }

    @Test("what waits on the person says so, and a part done over is one part")
    func waits() throws {
        let lead = try reply("l1", 0, 1, asks: [ref("a", "Café", "Pesquisa"), ref("b", "Gelo", "Pesquisa")])
        let held = try reply("rb", 1, 5, by: "rui", handed: "b", status: "waiting_approval")
        let again = try reply("l2", 5, 6, asks: [ref("a2", "Café", "Pesquisa")])
        let done = try reply("ra2", 6, nil, by: "rui", handed: "a2")
        #expect(read([lead, try reply("ra", 1, 5, by: "rui", handed: "a"), held, again, done]) == ["Café now: Pesquisa now", "Gelo you: Pesquisa you"])
    }

    @Test("one thing shows its named parts; an older server's requests, which name none, show as before")
    func unnamed() throws {
        #expect(read([try reply("l1", 0, 1, asks: [ref("a", nil, "Pesquisa")])]) == [" now: Pesquisa queued"])
        #expect(read([try reply("l1", 0, 1, asks: [ref("a", nil, nil), ref("b", nil, nil)])]).isEmpty)
        #expect(read([try reply("l1", 0, 1, asks: [ref("a", "Café", "Pesquisa"), ref("b", nil, "Roteiro")])]) == ["Café now: Pesquisa queued, Roteiro queued"])
    }

    @Test("the index finds a piece of work's replies, in whatever conversation")
    func index() throws {
        var index = MessageIndex()
        let first = try reply("l1", 0, nil)
        index.put(try reply("ra", 1, nil, by: "rui", handed: "a"))
        index.put(first)
        #expect(index.job("m").map(\.id) == ["l1", "ra"])
        index.remove(["ra"])
        #expect(index.job("m").map(\.id) == ["l1"])
    }
}
