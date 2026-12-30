import Foundation

/// The line to a Tucano on a server, as its own page talks to it (src/server): the core's events
/// come down GET /events, requests go up POST /rpc?c=<connection>, their answers come down the
/// stream. Signed in with the server's cookie. A line that goes quiet (the phone slept, the network
/// changed) is noticed by the beat the server sends every 25 s, and opened again.
public actor Link {
    public enum Failure: Error, Equatable { case offline, refused(String), timeout, signedOut, gone }

    public nonisolated let origin: URL
    private let token: String
    private let home: Bool // a computer at home (pinned): reached on its Wi-Fi only, or not at all
    private let session: URLSession
    private var client: String?
    private var seq = 0
    private var waiting: [Int: CheckedContinuation<JSON?, Error>] = [:]
    private var stream: Task<Void, Never>?
    private var heard = Date()
    private var continuation: AsyncStream<Incoming>.Continuation?
    private var generation = 0 // which run() is the current one: an old one, cancelled, leaves the state alone
    private var snapshots: Set<Int> = [] // requests for a snapshot, whose answer is marked in the stream (.synced)

    /// pin: the certificate's fingerprint, for a computer at home (Pin); nil for a server with a real certificate.
    public init(origin: URL, token: String, pin: String? = nil, opening: TimeInterval = Link.OPENING) {
        self.origin = origin
        self.opening = opening
        self.token = token
        home = pin != nil
        let config = URLSessionConfiguration.default
        config.httpCookieStorage = nil
        config.httpShouldSetCookies = false
        config.timeoutIntervalForRequest = 3600 // the stream stays open; requests have their own timeout below
        // A computer at home isn't waited for: away from its Wi-Fi (or with the local network
        // refused) the request would sit there, and the app would say "connecting" for good.
        config.waitsForConnectivity = pin == nil
        session = URLSession(configuration: config, delegate: Pinned(pin), delegateQueue: nil)
    }

    /// Everything that comes down, for as long as it's read. Reconnects on its own.
    public func incoming() -> AsyncStream<Incoming> {
        stream?.cancel()
        let (s, c) = AsyncStream<Incoming>.makeStream(bufferingPolicy: .unbounded)
        continuation = c
        generation += 1
        let g = generation
        stream = Task { await self.run(g) }
        c.onTermination = { _ in Task { await self.stop() } }
        return s
    }

    /// Opens the line again now, on the same stream: when the app comes back after a while, the
    /// line it had is likely dead, and waiting for the watchdog leaves a minute of stale screens.
    public func reconnect() {
        guard continuation != nil else { return }
        stream?.cancel()
        client = nil
        // The connections it kept may be as dead as the line (the phone slept, the network or a VPN
        // changed under them): the new line opens on a new one, not on one that never answers.
        session.flush {}
        failAll(.offline)
        generation += 1
        let g = generation
        stream = Task { await self.run(g) }
    }

    /// How long since the server last said anything on the line.
    public func quiet() -> TimeInterval { client == nil ? .infinity : Date().timeIntervalSince(heard) }

    /// The conversation this phone has open (or nil): the server keeps it read and its
    /// notifications quiet, as for its own page. False when the server didn't take it: it no longer
    /// has this line (410), or didn't answer in time. Coming back to the app, that is the sign to
    /// open a new line now instead of waiting for the watchdog.
    @discardableResult
    public func viewing(_ conversationId: String?, timeout: TimeInterval = 20) async -> Bool {
        guard let client, var c = URLComponents(string: "viewing") else { return false }
        c.queryItems = [URLQueryItem(name: "c", value: client)]
        guard let url = c.url(relativeTo: origin.appendingPathComponent("")) else { return false }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("tucano=\(token)", forHTTPHeaderField: "Cookie")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try? JSONEncoder().encode(["conversationId": conversationId.map(JSON.string) ?? .null])
        req.timeoutInterval = timeout
        guard let (_, response) = try? await session.data(for: req) else { return false }
        return (response as? HTTPURLResponse)?.statusCode == 204
    }

    public func stop() {
        stream?.cancel()
        stream = nil
        generation += 1
        client = nil
        failAll(.offline)
    }

    private func run(_ g: Int) async {
        var wait: UInt64 = 1
        while !Task.isCancelled && g == generation {
            // A computer at home that hasn't answered in a few seconds is out of reach (another
            // Wi-Fi, asleep): said, so the app shows it, while this attempt goes on.
            let slow = home ? Task { [weak self] in
                try? await Task.sleep(nanoseconds: 10_000_000_000)
                if !Task.isCancelled { await self?.stillConnecting() }
            } : nil
            do {
                try await listen()
                slow?.cancel()
                wait = 1
            } catch Failure.signedOut {
                slow?.cancel()
                continuation?.yield(.notify(title: "", body: "signed-out", conversationId: nil))
                try? await Task.sleep(nanoseconds: 30_000_000_000)
            } catch {
                slow?.cancel()
                // Said, so the app stops showing "connecting" to a server it can't reach.
                if !Task.isCancelled { continuation?.yield(.down) }
                try? await Task.sleep(nanoseconds: wait * 1_000_000_000)
                wait = min(wait * 2, 15)
            }
            guard g == generation else { return }
            client = nil
            failAll(.offline)
        }
    }

    private func stillConnecting() {
        if client == nil { continuation?.yield(.down) }
    }

    private func listen() async throws {
        var req = URLRequest(url: origin.appendingPathComponent("events"))
        req.setValue("tucano=\(token)", forHTTPHeaderField: "Cookie")
        req.setValue("text/event-stream", forHTTPHeaderField: "Accept")
        // A line that gets nothing gives up in under a minute, not an hour: the server beats every
        // 25 s, so a line that's open never goes this long without a word.
        req.timeoutInterval = 45
        let (bytes, response) = try await opening(req)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status == 401 { throw Failure.signedOut }
        guard status == 200 else { throw Failure.offline }
        heard = Date()
        let watchdog = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 10_000_000_000)
                guard let self, await self.quietFor() > 60 else { continue }
                bytes.task.cancel() // the line died without closing: open it again
                return
            }
        }
        defer { watchdog.cancel() }
        var parser = SSEParser()
        var line = Data()
        for try await byte in bytes {
            if byte != 0x0A { line.append(byte); continue }
            if line.last == 0x0D { line.removeLast() }
            let text = String(decoding: line, as: UTF8.self)
            line.removeAll(keepingCapacity: true)
            guard let (event, data) = parser.feed(text) else { continue }
            heard = Date()
            guard let incoming = Incoming.parse(event: event, data: data) else { continue }
            switch incoming {
            case .hello(let id): client = id
            case .response(let id, let result, let error):
                if let c = waiting.removeValue(forKey: id) { error.map { c.resume(throwing: Failure.refused($0)) } ?? c.resume(returning: result) }
                if snapshots.remove(id) != nil { continuation?.yield(.synced) }
                continue
            default: break
            }
            continuation?.yield(incoming)
        }
    }

    /// The line's answer, or nothing after OPENING seconds: an attempt on a path that swallows it
    /// (a VPN still waking, a network that just changed) is dropped and made again, instead of
    /// being waited on while the app shows what it had.
    private func opening(_ req: URLRequest) async throws -> (URLSession.AsyncBytes, URLResponse) {
        let session = session
        let wait = opening
        return try await withThrowingTaskGroup(of: (URLSession.AsyncBytes, URLResponse)?.self) { group in
            group.addTask { try await session.bytes(for: req) }
            group.addTask {
                try await Task.sleep(nanoseconds: UInt64(wait * 1_000_000_000))
                return nil
            }
            defer { group.cancelAll() }
            guard let first = try await group.next(), let opened = first else { throw Failure.offline }
            return opened
        }
    }
    public static let OPENING: TimeInterval = 15
    private let opening: TimeInterval

    /// Coming back to the app: whether the line it had is taken for dead without asking. Away for
    /// more than a moment, the system froze it; quiet for longer than the server's beat (25 s), it
    /// is dead already.
    public static func stale(away: TimeInterval, quiet: TimeInterval) -> Bool { away > 5 || quiet > 25 }

    private func quietFor() -> TimeInterval { Date().timeIntervalSince(heard) }

    private func failAll(_ failure: Failure) {
        let all = waiting
        waiting = [:]
        snapshots = []
        for c in all.values { c.resume(throwing: failure) }
    }

    /// A method of the core (src/shared/rpc.ts Api), its answer as JSON.
    @discardableResult
    public func call(_ method: String, _ params: [String: JSON] = [:]) async throws -> JSON? {
        do { return try await post(method, params) } catch Failure.gone {
            // The line it named was gone (the app slept): it never reached the core, so once more
            // on the new line is safe.
            do { return try await post(method, params) } catch Failure.gone { throw Failure.offline }
        }
    }

    private func post(_ method: String, _ params: [String: JSON]) async throws -> JSON? {
        for _ in 0..<50 where client == nil { try await Task.sleep(nanoseconds: 100_000_000) }
        guard let client else { throw Failure.offline }
        seq += 1
        let id = seq
        var req = URLRequest(url: URL(string: "rpc?c=\(client)", relativeTo: origin.appendingPathComponent(""))!)
        req.httpMethod = "POST"
        req.setValue("tucano=\(token)", forHTTPHeaderField: "Cookie")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONEncoder().encode(Request(id: id, method: method, params: params.isEmpty ? nil : .object(params)))
        req.timeoutInterval = 30
        if method == "snapshot" { snapshots.insert(id) }
        return try await withCheckedThrowingContinuation { c in
            waiting[id] = c
            let post = Task {
                do {
                    let (_, response) = try await session.data(for: req)
                    let status = (response as? HTTPURLResponse)?.statusCode ?? 0
                    // 410: the line this request named is gone (the app slept): open a new one.
                    if status == 410 { self.answer(id, .failure(Failure.gone)); self.reconnect(); return }
                    if status != 204 && status != 200 { self.answer(id, .failure(status == 401 ? Failure.signedOut : Failure.offline)) }
                } catch { self.answer(id, .failure(Failure.offline)) }
            }
            Task {
                try? await Task.sleep(nanoseconds: 60_000_000_000)
                post.cancel() // not left to land later, after the person was told it didn't
                self.snapshots.remove(id)
                self.answer(id, .failure(Failure.timeout))
            }
        }
    }

    public func call<T: Decodable>(_ method: String, _ params: [String: JSON] = [:], as type: T.Type) async throws -> T {
        guard let json = try await call(method, params) else { throw Failure.refused(String(localized: "vazio", bundle: .main, comment: "the server answered nothing")) }
        return try json.decode(T.self)
    }

    /// A file of the server's (an artifact, a cited file), signed in with the cookie.
    public func fetch(_ path: String) async throws -> Data {
        guard let url = URL(string: path, relativeTo: origin.appendingPathComponent("")) else { throw Failure.offline }
        var req = URLRequest(url: url)
        req.setValue("tucano=\(token)", forHTTPHeaderField: "Cookie")
        let (data, response) = try await session.data(for: req)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200 else { throw status == 401 ? Failure.signedOut : Failure.refused("HTTP \(status)") }
        return data
    }

    /// A file up to the server (POST /upload): for a message it lands in ~/Enviados, where the
    /// agents find it. Returns where it landed.
    public func upload(_ data: Data, name: String, forMessage: Bool) async throws -> String {
        try await upload(.bytes(data), name: name, forMessage: forMessage)
    }

    public func upload(file: URL, forMessage: Bool) async throws -> String {
        try await upload(.file(file), name: file.lastPathComponent, forMessage: forMessage)
    }

    private enum Upload { case bytes(Data), file(URL) }
    private func upload(_ source: Upload, name: String, forMessage: Bool) async throws -> String {
        var c = URLComponents(string: "upload")!
        c.queryItems = [URLQueryItem(name: "name", value: name)] + (forMessage ? [URLQueryItem(name: "for", value: "message")] : [])
        guard let url = c.url(relativeTo: origin.appendingPathComponent("")) else { throw Failure.offline }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("tucano=\(token)", forHTTPHeaderField: "Cookie")
        req.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
        req.timeoutInterval = 600
        let (body, response): (Data, URLResponse)
        switch source {
        case .bytes(let data): (body, response) = try await session.upload(for: req, from: data)
        case .file(let url): (body, response) = try await session.upload(for: req, fromFile: url)
        }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status == 413 { throw Failure.refused(String(localized: "O arquivo passa de 1 GB.", bundle: .main)) }
        guard status == 200, case .object(let o)? = try? JSONDecoder().decode(JSON.self, from: body), let path = o["path"]?.plain else { throw Failure.refused(String(localized: "Não consegui enviar o arquivo.", bundle: .main)) }
        return path
    }

    private func answer(_ id: Int, _ result: Result<JSON?, Error>) {
        guard let c = waiting.removeValue(forKey: id) else { return }
        c.resume(with: result)
    }
}
