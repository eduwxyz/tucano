import Foundation
import Testing
@testable import TucanoCore

/// A request as Tucano 0.2.34 sends it: the approval its work stopped on, and the thread it's worked in.
@Suite("A request's state and where it's worked")
struct AskStateTests {
    private func decode<T: Decodable>(_ json: String, as: T.Type = T.self) throws -> T { try JSONDecoder().decode(T.self, from: Data(json.utf8)) }

    @Test("reads the approval and the thread it's worked in, and opens there")
    func approvalAndThread() throws {
        let ask = try decode(#"{"id":"d1","from":"orion","to":"vera","conversationId":"eng","rootId":"m9","threadId":"t1","state":"open","approval":"ap1","createdAt":1}"#, as: Ask.self)
        #expect(ask.approval == "ap1")
        #expect(ask.workThread == "t1")
        let ref = try decode(#"{"id":"d1","to":"vera","conversationId":"eng","rootId":"m9","threadId":"t1"}"#, as: AskRef.self)
        #expect(ref.workThread == "t1")
    }

    @Test("an older server's request works in its own thread")
    func olderServer() throws {
        let ask = try decode(#"{"id":"d1","to":"bento","conversationId":"eng","rootId":"r1","state":"done","createdAt":1}"#, as: Ask.self)
        #expect(ask.approval == nil)
        #expect(ask.workThread == "r1")
        #expect(try decode(#"{"id":"d1","to":"bento","conversationId":"eng","rootId":"r1"}"#, as: AskRef.self).workThread == "r1")
    }
}
