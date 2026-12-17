import Foundation

/// Retry both relay and server failures. A refusal (an older server) or a disabled
/// server is a final answer. No handle survives an app restart or a token change.
@MainActor public final class PushRegistration {
    private var accepted: (token: String, at: Date)?
    public init() {}

    public func isCurrent(_ token: String, now: Date = Date()) -> Bool {
        guard let accepted, accepted.token == token else { return false }
        return (0..<21_600).contains(now.timeIntervalSince(accepted.at))
    }

    public func reset() { accepted = nil }

    public func register(_ token: String, delays: [UInt64] = [0, 5, 30, 120],
                         handle: () async throws -> String, give: (String) async throws -> Bool) async -> Bool {
        var sealed: String?
        for seconds in delays {
            do {
                if seconds > 0 { try await Task.sleep(for: .seconds(seconds)) }
                try Task.checkCancellation()
                if sealed == nil { sealed = try await handle() }
                try Task.checkCancellation()
                guard let sealed, try await give(sealed) else { return false }
                try Task.checkCancellation()
                accepted = (token, Date())
                return true
            } catch Link.Failure.refused { return false }
            catch Link.Failure.signedOut { return false }
            catch { if Task.isCancelled { return false } }
        }
        return false
    }
}
