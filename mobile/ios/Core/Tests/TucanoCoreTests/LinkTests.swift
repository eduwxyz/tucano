import Foundation
import Network
import Testing
@testable import TucanoCore

/// A server that takes connections and never says a word: a path that swallows the line.
private final class Silent: @unchecked Sendable {
    let listener: NWListener
    private let lock = NSLock()
    private var taken = 0
    private var held: [NWConnection] = []
    var connections: Int { lock.withLock { taken } }

    init() throws {
        listener = try NWListener(using: .tcp, on: .any)
        listener.newConnectionHandler = { [weak self] c in
            guard let self else { return }
            self.lock.withLock { self.taken += 1; self.held.append(c) }
            c.start(queue: .global())
        }
    }

    func start() async throws -> URL {
        try await withCheckedThrowingContinuation { (done: CheckedContinuation<URL, Error>) in
            listener.stateUpdateHandler = { [listener] state in
                switch state {
                case .ready: done.resume(returning: URL(string: "http://127.0.0.1:\(listener.port!.rawValue)")!)
                case .failed(let e): done.resume(throwing: e)
                default: break
                }
            }
            listener.start(queue: .global())
        }
    }

    func stop() { listener.cancel(); lock.withLock { held.forEach { $0.cancel() }; held = [] } }
}

@Suite("The line, coming back to the app")
struct LinkTests {
    @Test("a line is taken for dead after more than a moment away, or a beat without a word")
    func stale() {
        #expect(!Link.stale(away: 0, quiet: 3))
        #expect(!Link.stale(away: 4, quiet: 24))
        #expect(Link.stale(away: 6, quiet: 1)) // frozen by the system: quiet says nothing yet
        #expect(Link.stale(away: 0, quiet: 26))
        #expect(Link.stale(away: 0, quiet: .infinity)) // no line at all
    }

    @Test("an attempt to open the line that gets no answer is dropped and made again")
    func opening() async throws {
        let server = try Silent()
        let origin = try await server.start()
        defer { server.stop() }
        let link = Link(origin: origin, token: "k", opening: 0.3)
        var down = false
        let started = Date()
        for await incoming in await link.incoming() {
            if case .down = incoming { down = true }
            // Dropped (down), and a second attempt reached the server: not one attempt held for good.
            if down && server.connections >= 2 { break }
            if Date().timeIntervalSince(started) > 20 { break }
        }
        await link.stop()
        #expect(down)
        #expect(server.connections >= 2)
        #expect(Date().timeIntervalSince(started) < 20)
    }

    @Test("with no line, there is nothing to tell the server, and viewing says so")
    func viewingWithoutALine() async {
        let link = Link(origin: URL(string: "http://127.0.0.1:1")!, token: "k")
        #expect(await link.viewing("c1", timeout: 1) == false)
    }
}
