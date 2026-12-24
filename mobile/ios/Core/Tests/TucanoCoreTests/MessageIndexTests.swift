import Foundation
import Testing
@testable import TucanoCore

struct MessageIndexTests {
    @Test func snapshotHistoryAndStreaming() throws {
        let decoder = JSONDecoder()
        let root = try decoder.decode(Message.self, from: Data(#"{"id":"r","conversationId":"c","at":2}"#.utf8))
        var reply = try decoder.decode(Message.self, from: Data(#"{"id":"a","conversationId":"c","at":4,"threadId":"r","author":{"kind":"agent","id":"bot"},"run":{"status":"working"}}"#.utf8))
        var index = MessageIndex([root.id: root, reply.id: reply])
        index.put(try decoder.decode(Message.self, from: Data(#"{"id":"b","conversationId":"c","at":3,"threadId":"r"}"#.utf8)))
        index.put(try decoder.decode(Message.self, from: Data(#"{"id":"old","conversationId":"c","at":1}"#.utf8)))
        #expect(index.timeline("c", flat: false).map(\.id) == ["old", "r"])
        #expect(index.timeline("c", flat: true).map(\.id) == ["old", "r", "b", "a"])
        #expect(index.thread("r").map(\.id) == ["b", "a"])
        #expect(index.isWorking("bot"))
        reply.text = "stream"
        index.put(reply)
        #expect(index.working == [reply])
        #expect(index.last(in: "c") == reply)
        #expect(index.lastReply(to: "r") == reply)
        reply.run?.status = "done"
        index.put(reply)
        #expect(!index.isWorking("bot"))
        #expect(index.replies(to: "r") == 2)
        reply.at = 2.5
        index.put(reply)
        #expect(index.lastAt("c") == 3)
        #expect(index.lastReply(to: "r")?.id == "b")
        reply.conversationId = "next"
        reply.threadId = nil
        index.put(reply)
        #expect(index.replies(to: "r") == 1)
        #expect(index.last(in: "next") == reply)
        #expect(index.timeline("c", flat: true).map(\.id) == ["old", "r", "b"])
        #expect(index.last(in: "missing") == nil)
        index.remove(["b", "missing"])
        #expect(index.messages["b"] == nil)
        #expect(index.replies(to: "r") == 0)
        #expect(index.timeline("c", flat: true).map(\.id) == ["old", "r"])
        // Gone with a version of an edited message, it is back when that version is shown again.
        index.put(try decoder.decode(Message.self, from: Data(#"{"id":"b","conversationId":"c","at":3,"threadId":"r"}"#.utf8)))
        #expect(index.replies(to: "r") == 1)
        #expect(index.timeline("c", flat: true).map(\.id) == ["old", "r", "b"])
    }
}
