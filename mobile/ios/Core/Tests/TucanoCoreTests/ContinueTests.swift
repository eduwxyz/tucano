import Foundation
import Testing
@testable import TucanoCore

/// When a reply offers Continue, by the desktop's rule (src/shared/run-progress.ts canContinue).
@Suite("Continue on a cut reply")
struct ContinueTests {
    private func run(_ status: String, _ steps: [(String, String)]) throws -> Run {
        let list = steps.map { #"{"id":"\#($0.0)","label":"\#($0.0)","status":"\#($0.1)"}"# }.joined(separator: ",")
        return try JSONDecoder().decode(Run.self, from: Data(#"{"status":"\#(status)","steps":[\#(list)]}"#.utf8))
    }

    @Test("a reply cut after a tool came back goes on")
    func cutWithWork() throws {
        for status in ["interrupted", "stopped", "failed"] {
            let r = try run(status, [("Thought", "done"), ("Saved to memory", "done"), ("Thinking", "error")])
            #expect(r.workedOn)
            #expect(r.canContinue)
        }
        // A tool call that failed is still work: it came back.
        #expect(try run("interrupted", [("Ran a command", "error")]).canContinue)
    }

    @Test("a reply cut before anything came back only tries again")
    func cutWithoutWork() throws {
        #expect(!(try run("interrupted", [("Thinking", "running")]).canContinue))
        #expect(!(try run("stopped", [("Pensou", "done"), ("Pensando", "error")]).canContinue))
        #expect(!(try run("interrupted", [("Read a file", "running")]).canContinue))
    }

    @Test("a paused reply always goes on; a finished or limited one doesn't")
    func otherStatuses() throws {
        #expect(try run("paused", []).canContinue)
        #expect(!(try run("done", [("Saved to memory", "done")]).canContinue))
        #expect(!(try run("limit_reached", [("Saved to memory", "done")]).canContinue))
    }
}
