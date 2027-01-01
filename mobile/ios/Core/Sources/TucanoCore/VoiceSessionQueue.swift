import Foundation

/// Configuration for `VoiceSessionQueue` retry, TTL, and storage limits.
public struct VoiceQueueConfig: Sendable, Equatable, Codable {
    public static let defaultMaxItems = 50
    public static let defaultMaxAttempts = 5
    public static let defaultBaseBackoffMs: Int64 = 1_000
    public static let defaultMaxBackoffMs: Int64 = 30_000
    public static let defaultItemTtlMs: Int64 = 24 * 60 * 60 * 1_000

    public var maxItems: Int
    public var maxAttempts: Int
    public var baseBackoffMs: Int64
    public var maxBackoffMs: Int64
    public var itemTtlMs: Int64

    private enum CodingKeys: String, CodingKey {
        case maxItems
        case maxAttempts
        case baseBackoffMs
        case maxBackoffMs
        case itemTtlMs
    }

    public init(
        maxItems: Int = defaultMaxItems,
        maxAttempts: Int = defaultMaxAttempts,
        baseBackoffMs: Int64 = defaultBaseBackoffMs,
        maxBackoffMs: Int64 = defaultMaxBackoffMs,
        itemTtlMs: Int64 = defaultItemTtlMs
    ) {
        self.maxItems = maxItems
        self.maxAttempts = maxAttempts
        self.baseBackoffMs = baseBackoffMs
        self.maxBackoffMs = maxBackoffMs
        self.itemTtlMs = itemTtlMs
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self.maxItems = try container.decodeIfPresent(Int.self, forKey: .maxItems) ?? Self.defaultMaxItems
        self.maxAttempts = try container.decodeIfPresent(Int.self, forKey: .maxAttempts) ?? Self.defaultMaxAttempts
        self.baseBackoffMs = try container.decodeIfPresent(Int64.self, forKey: .baseBackoffMs) ?? Self.defaultBaseBackoffMs
        self.maxBackoffMs = try container.decodeIfPresent(Int64.self, forKey: .maxBackoffMs) ?? Self.defaultMaxBackoffMs
        self.itemTtlMs = try container.decodeIfPresent(Int64.self, forKey: .itemTtlMs) ?? Self.defaultItemTtlMs
    }

    /// Deterministic exponential backoff (`min(maxBackoffMs, baseBackoffMs * 2^(attempt - 1))`)
    /// with overflow-safe doubling.
    public func backoffMs(forAttempt attempt: Int) -> Int64 {
        guard attempt > 0, baseBackoffMs > 0, maxBackoffMs > 0 else { return 0 }
        var delay = min(baseBackoffMs, maxBackoffMs)
        var remaining = attempt - 1
        while remaining > 0 && delay < maxBackoffMs {
            if delay > maxBackoffMs / 2 {
                delay = maxBackoffMs
            } else {
                delay *= 2
            }
            remaining -= 1
        }
        return min(delay, maxBackoffMs)
    }
}

/// Lifecycle state of an outbound voice message in `VoiceSessionQueue`.
public enum VoiceQueueItemStatus: String, Sendable, Equatable, Hashable, Codable, CaseIterable {
    case pending
    case sending
    case delivered
    case failed
    case cancelled

    public var isTerminal: Bool {
        switch self {
        case .delivered, .failed, .cancelled:
            return true
        case .pending, .sending:
            return false
        }
    }
}

/// Whether a delivery failure should be retried with backoff or stop immediately.
public enum VoiceSendFailureKind: String, Sendable, Equatable, Hashable, Codable, CaseIterable {
    case transient
    case permanent

    private static let permanentErrorCodes: Set<String> = [
        "archived",
        "invalid",
        "invalid_request",
        "bad_request",
        "unauthorized",
        "forbidden",
        "not_found",
        "validation_error",
        "invalid_client_message_id",
        "too_large",
        "unsupported",
    ]

    public static func classify(httpStatus: Int?, errorCode: String? = nil) -> VoiceSendFailureKind {
        if let rawCode = errorCode {
            let normalized = rawCode.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            if permanentErrorCodes.contains(normalized) {
                return .permanent
            }
        }
        guard let status = httpStatus else { return .transient }
        if status == 408 || status == 425 || status == 429 || (500...599).contains(status) {
            return .transient
        }
        if (400...499).contains(status) {
            return .permanent
        }
        return .transient
    }
}

/// Errors raised by `VoiceSessionQueue` operations.
public enum VoiceQueueError: String, Error, Sendable, Equatable, Codable {
    case emptyServerId = "empty_server_id"
    case emptyText = "empty_text"
    case missingTarget = "missing_target"
    case invalidClientMessageId = "invalid_client_message_id"
    case sameClientMessageId = "same_client_message_id"
    case queueFull = "queue_full"
    case itemNotFound = "item_not_found"
    case invalidTransition = "invalid_transition"
}

/// A queued voice message identified by a stable `clientMessageId` across retries.
public struct VoiceQueueItem: Sendable, Equatable, Codable {
    public let clientMessageId: String
    public let serverId: String
    public let conversationId: String?
    public let agentId: String?
    public let text: String
    public let createdAtMs: Int64
    public var updatedAtMs: Int64
    public var attempts: Int
    public var nextAttemptAtMs: Int64
    public var status: VoiceQueueItemStatus
    public var serverMessageId: String?
    public var deduplicated: Bool
    public var lastError: String?

    private enum CodingKeys: String, CodingKey {
        case clientMessageId
        case serverId
        case conversationId
        case agentId
        case text
        case createdAtMs
        case updatedAtMs
        case attempts
        case nextAttemptAtMs
        case status
        case serverMessageId
        case deduplicated
        case lastError
    }

    public init(
        clientMessageId: String,
        serverId: String,
        conversationId: String? = nil,
        agentId: String? = nil,
        text: String,
        createdAtMs: Int64,
        updatedAtMs: Int64? = nil,
        attempts: Int = 0,
        nextAttemptAtMs: Int64? = nil,
        status: VoiceQueueItemStatus = .pending,
        serverMessageId: String? = nil,
        deduplicated: Bool = false,
        lastError: String? = nil
    ) {
        self.clientMessageId = clientMessageId
        self.serverId = serverId
        self.conversationId = conversationId
        self.agentId = agentId
        self.text = text
        self.createdAtMs = createdAtMs
        self.updatedAtMs = updatedAtMs ?? createdAtMs
        self.attempts = attempts
        self.nextAttemptAtMs = nextAttemptAtMs ?? createdAtMs
        self.status = status
        self.serverMessageId = serverMessageId
        self.deduplicated = deduplicated
        self.lastError = lastError
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let createdAt = try container.decode(Int64.self, forKey: .createdAtMs)
        self.clientMessageId = try container.decode(String.self, forKey: .clientMessageId)
        self.serverId = try container.decode(String.self, forKey: .serverId)
        self.conversationId = try container.decodeIfPresent(String.self, forKey: .conversationId)
        self.agentId = try container.decodeIfPresent(String.self, forKey: .agentId)
        self.text = try container.decode(String.self, forKey: .text)
        self.createdAtMs = createdAt
        self.updatedAtMs = try container.decodeIfPresent(Int64.self, forKey: .updatedAtMs) ?? createdAt
        self.attempts = try container.decodeIfPresent(Int.self, forKey: .attempts) ?? 0
        self.nextAttemptAtMs = try container.decodeIfPresent(Int64.self, forKey: .nextAttemptAtMs) ?? createdAt
        self.status = try container.decodeIfPresent(VoiceQueueItemStatus.self, forKey: .status) ?? .pending
        self.serverMessageId = try container.decodeIfPresent(String.self, forKey: .serverMessageId)
        self.deduplicated = try container.decodeIfPresent(Bool.self, forKey: .deduplicated) ?? false
        self.lastError = try container.decodeIfPresent(String.self, forKey: .lastError)
    }
}

/// Persisted SSE cursor scoped strictly to a `(serverId, accountKey)` pair.
public struct VoiceSseCursorState: Sendable, Equatable, Codable {
    public let serverId: String
    public let accountKey: String
    public var lastEventId: String?
    public var epoch: String?
    public var updatedAtMs: Int64

    private enum CodingKeys: String, CodingKey {
        case serverId
        case accountKey
        case lastEventId
        case epoch
        case updatedAtMs
    }

    public init(
        serverId: String,
        accountKey: String,
        lastEventId: String? = nil,
        epoch: String? = nil,
        updatedAtMs: Int64 = 0
    ) {
        self.serverId = serverId
        self.accountKey = accountKey
        self.lastEventId = lastEventId
        self.epoch = epoch
        self.updatedAtMs = updatedAtMs
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self.serverId = try container.decode(String.self, forKey: .serverId)
        self.accountKey = try container.decode(String.self, forKey: .accountKey)
        self.lastEventId = try container.decodeIfPresent(String.self, forKey: .lastEventId)
        self.epoch = try container.decodeIfPresent(String.self, forKey: .epoch)
        self.updatedAtMs = try container.decodeIfPresent(Int64.self, forKey: .updatedAtMs) ?? 0
    }
}

/// Compact serializable snapshot of queued items and per-account SSE cursors.
public struct VoiceSessionSnapshot: Sendable, Equatable, Codable {
    public static let currentVersion = 1

    public let version: Int
    public let items: [VoiceQueueItem]
    public let cursors: [String: VoiceSseCursorState]

    private enum CodingKeys: String, CodingKey {
        case version
        case items
        case cursors
    }

    public init(
        version: Int = currentVersion,
        items: [VoiceQueueItem] = [],
        cursors: [String: VoiceSseCursorState] = [:]
    ) {
        self.version = version
        self.items = items
        self.cursors = cursors
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self.version = try container.decodeIfPresent(Int.self, forKey: .version) ?? Self.currentVersion
        self.items = try container.decodeIfPresent([VoiceQueueItem].self, forKey: .items) ?? []
        self.cursors = try container.decodeIfPresent([String: VoiceSseCursorState].self, forKey: .cursors) ?? [:]
    }
}

/// Deterministic offline queue for voice messages on flaky 4G links plus scoped SSE cursor tracking.
///
/// Mirrors `mobile/android/src/core/VoiceSessionQueue.ts` 1:1.
public struct VoiceSessionQueue: Sendable, Equatable {
    public let config: VoiceQueueConfig
    private var itemsByKey: [String: VoiceQueueItem] = [:]
    private var cursorsByKey: [String: VoiceSseCursorState] = [:]

    public init(config: VoiceQueueConfig = VoiceQueueConfig()) {
        self.config = config
    }

    public init(snapshot: VoiceSessionSnapshot, config: VoiceQueueConfig = VoiceQueueConfig()) {
        self.config = config
        for item in snapshot.items {
            itemsByKey[Self.itemKey(serverId: item.serverId, clientMessageId: item.clientMessageId)] = item
        }
        for state in snapshot.cursors.values {
            cursorsByKey[Self.scopeKey(serverId: state.serverId, accountKey: state.accountKey)] = state
        }
    }

    // MARK: - Identifiers

    /// Validates `clientMessageId` against PR #1299's backend contract:
    /// 1...128 ASCII chars from `[A-Za-z0-9._:-]`.
    public static func isValidClientMessageId(_ id: String) -> Bool {
        let bytes = Array(id.utf8)
        guard (1...128).contains(bytes.count) else { return false }
        return bytes.allSatisfy { b in
            (b >= 0x41 && b <= 0x5A) // A-Z
                || (b >= 0x61 && b <= 0x7A) // a-z
                || (b >= 0x30 && b <= 0x39) // 0-9
                || b == 0x2E // .
                || b == 0x5F // _
                || b == 0x3A // :
                || b == 0x2D // -
        }
    }

    /// Generates a valid `clientMessageId`. Pass `seed` for deterministic output in tests/fixtures.
    public static func makeClientMessageId(prefix: String = "v", seed: String? = nil) -> String {
        let cleanPrefix = sanitizeIdPart(prefix).isEmpty ? "v" : sanitizeIdPart(prefix)
        let suffix = seed.map(sanitizeIdPart).flatMap { $0.isEmpty ? nil : $0 } ?? UUID().uuidString.lowercased()
        let combined = "\(cleanPrefix)-\(suffix)"
        return String(combined.prefix(128))
    }

    /// Parses an SSE event id of the exact shape `<12-hex-epoch>:<non-negative-int-seq>`.
    public static func parseSseEventId(_ id: String) -> (epoch: String, seq: Int64)? {
        let parts = id.split(separator: ":", omittingEmptySubsequences: false)
        guard parts.count == 2 else { return nil }
        let epochPart = parts[0]
        let seqPart = parts[1]
        guard epochPart.count == 12, !seqPart.isEmpty else { return nil }
        let validEpoch = epochPart.utf8.allSatisfy { b in
            (b >= 0x30 && b <= 0x39)
                || (b >= 0x41 && b <= 0x46)
                || (b >= 0x61 && b <= 0x66)
        }
        guard validEpoch else { return nil }
        guard seqPart.utf8.allSatisfy({ $0 >= 0x30 && $0 <= 0x39 }) else { return nil }
        guard let seq = Int64(seqPart), seq >= 0, seq <= 9_007_199_254_740_991 else { return nil }
        return (epochPart.lowercased(), seq)
    }

    /// Length-prefixed composite key to guarantee zero collisions across arbitrary IDs.
    public static func scopeKey(serverId: String, accountKey: String) -> String {
        "\(serverId.utf8.count):\(serverId)|\(accountKey)"
    }

    private static func itemKey(serverId: String, clientMessageId: String) -> String {
        "\(serverId.utf8.count):\(serverId)|\(clientMessageId)"
    }

    private static func sanitizeIdPart(_ raw: String) -> String {
        let allowed = raw.utf8.filter { b in
            (b >= 0x41 && b <= 0x5A)
                || (b >= 0x61 && b <= 0x7A)
                || (b >= 0x30 && b <= 0x39)
                || b == 0x2E
                || b == 0x5F
                || b == 0x3A
                || b == 0x2D
        }
        return String(decoding: allowed, as: UTF8.self)
    }

    // MARK: - Queue Inspection

    public var allItems: [VoiceQueueItem] {
        itemsByKey.values.sorted(by: Self.itemOrder)
    }

    public func item(forClientMessageId clientMessageId: String, serverId: String? = nil) -> VoiceQueueItem? {
        guard let key = resolveItemKey(clientMessageId: clientMessageId, serverId: serverId) else { return nil }
        return itemsByKey[key]
    }

    public func dueItems(serverId: String, nowMs: Int64) -> [VoiceQueueItem] {
        itemsByKey.values
            .filter { $0.serverId == serverId && $0.status == .pending && $0.nextAttemptAtMs <= nowMs }
            .sorted(by: Self.itemOrder)
    }

    // MARK: - Queue Mutations

    @discardableResult
    public mutating func enqueue(
        serverId: String,
        conversationId: String? = nil,
        agentId: String? = nil,
        text: String,
        clientMessageId: String,
        nowMs: Int64
    ) throws -> VoiceQueueItem {
        let cleanServerId = serverId.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanServerId.isEmpty else { throw VoiceQueueError.emptyServerId }

        let cleanText = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanText.isEmpty else { throw VoiceQueueError.emptyText }

        let cleanConversationId = conversationId
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .flatMap { $0.isEmpty ? nil : $0 }
        let cleanAgentId = agentId
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .flatMap { $0.isEmpty ? nil : $0 }
        guard cleanConversationId != nil || cleanAgentId != nil else { throw VoiceQueueError.missingTarget }

        guard Self.isValidClientMessageId(clientMessageId) else {
            throw VoiceQueueError.invalidClientMessageId
        }

        let key = Self.itemKey(serverId: cleanServerId, clientMessageId: clientMessageId)
        if let existing = itemsByKey[key] {
            return existing
        }

        prune(nowMs: nowMs)

        if itemsByKey.count >= config.maxItems {
            evictOldestTerminals(targetCount: config.maxItems - 1)
        }
        guard itemsByKey.count < config.maxItems else {
            throw VoiceQueueError.queueFull
        }

        let item = VoiceQueueItem(
            clientMessageId: clientMessageId,
            serverId: cleanServerId,
            conversationId: cleanConversationId,
            agentId: cleanAgentId,
            text: cleanText,
            createdAtMs: nowMs,
            updatedAtMs: nowMs,
            attempts: 0,
            nextAttemptAtMs: nowMs,
            status: .pending,
            serverMessageId: nil,
            deduplicated: false,
            lastError: nil
        )
        itemsByKey[key] = item
        return item
    }

    @discardableResult
    public mutating func markSending(
        clientMessageId: String,
        nowMs: Int64,
        serverId: String? = nil
    ) throws -> VoiceQueueItem {
        guard let key = resolveItemKey(clientMessageId: clientMessageId, serverId: serverId),
              var item = itemsByKey[key]
        else {
            throw VoiceQueueError.itemNotFound
        }
        guard item.status == .pending else {
            throw VoiceQueueError.invalidTransition
        }
        item.status = .sending
        item.attempts += 1
        item.updatedAtMs = nowMs
        itemsByKey[key] = item
        return item
    }

    @discardableResult
    public mutating func markDelivered(
        clientMessageId: String,
        serverMessageId: String?,
        deduplicated: Bool = false,
        nowMs: Int64,
        serverId: String? = nil
    ) throws -> VoiceQueueItem {
        guard let key = resolveItemKey(clientMessageId: clientMessageId, serverId: serverId),
              var item = itemsByKey[key]
        else {
            throw VoiceQueueError.itemNotFound
        }
        if item.status == .delivered { return item }
        guard item.status != .cancelled else {
            throw VoiceQueueError.invalidTransition
        }
        item.status = .delivered
        item.serverMessageId = serverMessageId
        item.deduplicated = deduplicated
        item.lastError = nil
        item.updatedAtMs = nowMs
        itemsByKey[key] = item
        return item
    }

    @discardableResult
    public mutating func markFailed(
        clientMessageId: String,
        kind: VoiceSendFailureKind,
        error: String?,
        nowMs: Int64,
        serverId: String? = nil
    ) throws -> VoiceQueueItem {
        guard let key = resolveItemKey(clientMessageId: clientMessageId, serverId: serverId),
              var item = itemsByKey[key]
        else {
            throw VoiceQueueError.itemNotFound
        }
        guard item.status != .delivered && item.status != .cancelled else {
            throw VoiceQueueError.invalidTransition
        }
        item.lastError = error
        item.updatedAtMs = nowMs
        if kind == .permanent || item.attempts >= config.maxAttempts {
            item.status = .failed
        } else {
            item.status = .pending
            item.nextAttemptAtMs = nowMs + config.backoffMs(forAttempt: item.attempts)
        }
        itemsByKey[key] = item
        return item
    }

    @discardableResult
    public mutating func cancel(
        clientMessageId: String,
        nowMs: Int64,
        serverId: String? = nil
    ) throws -> VoiceQueueItem {
        guard let key = resolveItemKey(clientMessageId: clientMessageId, serverId: serverId),
              var item = itemsByKey[key]
        else {
            throw VoiceQueueError.itemNotFound
        }
        if item.status == .cancelled { return item }
        guard item.status != .delivered else {
            throw VoiceQueueError.invalidTransition
        }
        item.status = .cancelled
        item.updatedAtMs = nowMs
        itemsByKey[key] = item
        return item
    }

    @discardableResult
    public mutating func revise(
        clientMessageId: String,
        newText: String,
        newClientMessageId: String,
        nowMs: Int64,
        serverId: String? = nil
    ) throws -> VoiceQueueItem {
        guard newClientMessageId != clientMessageId else {
            throw VoiceQueueError.sameClientMessageId
        }
        guard Self.isValidClientMessageId(newClientMessageId) else {
            throw VoiceQueueError.invalidClientMessageId
        }
        let cleanText = newText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanText.isEmpty else { throw VoiceQueueError.emptyText }

        guard let oldKey = resolveItemKey(clientMessageId: clientMessageId, serverId: serverId),
              var oldItem = itemsByKey[oldKey]
        else {
            throw VoiceQueueError.itemNotFound
        }
        guard oldItem.status != .delivered else {
            throw VoiceQueueError.invalidTransition
        }

        let newKey = Self.itemKey(serverId: oldItem.serverId, clientMessageId: newClientMessageId)
        if itemsByKey[newKey] != nil {
            throw VoiceQueueError.invalidClientMessageId
        }

        oldItem.status = .cancelled
        oldItem.updatedAtMs = nowMs
        itemsByKey[oldKey] = oldItem

        return try enqueue(
            serverId: oldItem.serverId,
            conversationId: oldItem.conversationId,
            agentId: oldItem.agentId,
            text: cleanText,
            clientMessageId: newClientMessageId,
            nowMs: nowMs
        )
    }

    public mutating func prune(nowMs: Int64) {
        if config.itemTtlMs >= 0 {
            itemsByKey = itemsByKey.filter { _, item in
                nowMs - item.createdAtMs < config.itemTtlMs
            }
        }
        if itemsByKey.count > config.maxItems {
            evictOldestTerminals(targetCount: config.maxItems)
        }
    }

    public mutating func compact() {
        itemsByKey = itemsByKey.filter { _, item in
            item.status != .delivered && item.status != .cancelled
        }
    }

    // MARK: - Scoped SSE Cursor Management

    @discardableResult
    public mutating func recordCursor(
        serverId: String,
        accountKey: String,
        eventId: String,
        nowMs: Int64
    ) -> Bool {
        let cleanServerId = serverId.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanAccountKey = accountKey.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanServerId.isEmpty, !cleanAccountKey.isEmpty else { return false }
        guard let parsed = Self.parseSseEventId(eventId) else { return false }

        let key = Self.scopeKey(serverId: cleanServerId, accountKey: cleanAccountKey)
        if let existing = cursorsByKey[key],
           let existingEventId = existing.lastEventId,
           let existingParsed = Self.parseSseEventId(existingEventId),
           existingParsed.epoch == parsed.epoch,
           parsed.seq <= existingParsed.seq
        {
            return false
        }

        let canonical = "\(parsed.epoch):\(parsed.seq)"
        cursorsByKey[key] = VoiceSseCursorState(
            serverId: cleanServerId,
            accountKey: cleanAccountKey,
            lastEventId: canonical,
            epoch: parsed.epoch,
            updatedAtMs: nowMs
        )
        return true
    }

    public func cursorFor(serverId: String, accountKey: String) -> String? {
        let cleanServerId = serverId.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanAccountKey = accountKey.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanServerId.isEmpty, !cleanAccountKey.isEmpty else { return nil }
        return cursorsByKey[Self.scopeKey(serverId: cleanServerId, accountKey: cleanAccountKey)]?.lastEventId
    }

    public mutating func handleSseReset(serverId: String, accountKey: String, nowMs: Int64) {
        let cleanServerId = serverId.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanAccountKey = accountKey.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanServerId.isEmpty, !cleanAccountKey.isEmpty else { return }
        let key = Self.scopeKey(serverId: cleanServerId, accountKey: cleanAccountKey)
        cursorsByKey[key] = VoiceSseCursorState(
            serverId: cleanServerId,
            accountKey: cleanAccountKey,
            lastEventId: nil,
            epoch: nil,
            updatedAtMs: nowMs
        )
    }

    public mutating func clearAccount(serverId: String, accountKey: String) {
        let cleanServerId = serverId.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanAccountKey = accountKey.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanServerId.isEmpty, !cleanAccountKey.isEmpty else { return }
        cursorsByKey.removeValue(forKey: Self.scopeKey(serverId: cleanServerId, accountKey: cleanAccountKey))
    }

    public mutating func clearServer(serverId: String) {
        let cleanServerId = serverId.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanServerId.isEmpty else { return }
        itemsByKey = itemsByKey.filter { _, item in item.serverId != cleanServerId }
        cursorsByKey = cursorsByKey.filter { _, state in state.serverId != cleanServerId }
    }

    // MARK: - Persistence Snapshot

    public func snapshot() -> VoiceSessionSnapshot {
        VoiceSessionSnapshot(
            version: VoiceSessionSnapshot.currentVersion,
            items: allItems,
            cursors: cursorsByKey
        )
    }

    public func encodeSnapshotJSON() throws -> String {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        let data = try encoder.encode(snapshot())
        return String(decoding: data, as: UTF8.self)
    }

    public init(snapshotJSON: String, config: VoiceQueueConfig = VoiceQueueConfig()) throws {
        let snapshot = try JSONDecoder().decode(VoiceSessionSnapshot.self, from: Data(snapshotJSON.utf8))
        self.init(snapshot: snapshot, config: config)
    }

    // MARK: - Helpers

    private func resolveItemKey(clientMessageId: String, serverId: String?) -> String? {
        if let serverId {
            let key = Self.itemKey(serverId: serverId, clientMessageId: clientMessageId)
            return itemsByKey[key] != nil ? key : nil
        }
        return itemsByKey.first(where: { $0.value.clientMessageId == clientMessageId })?.key
    }

    private mutating func evictOldestTerminals(targetCount: Int) {
        guard itemsByKey.count > targetCount else { return }
        let terminalKeys = itemsByKey
            .filter { $0.value.status.isTerminal }
            .sorted { lhs, rhs in
                if lhs.value.updatedAtMs != rhs.value.updatedAtMs {
                    return lhs.value.updatedAtMs < rhs.value.updatedAtMs
                }
                if lhs.value.createdAtMs != rhs.value.createdAtMs {
                    return lhs.value.createdAtMs < rhs.value.createdAtMs
                }
                return lhs.value.clientMessageId < rhs.value.clientMessageId
            }
            .map(\.key)

        for key in terminalKeys {
            if itemsByKey.count <= targetCount { break }
            itemsByKey.removeValue(forKey: key)
        }
    }

    private static func itemOrder(_ lhs: VoiceQueueItem, _ rhs: VoiceQueueItem) -> Bool {
        if lhs.createdAtMs != rhs.createdAtMs {
            return lhs.createdAtMs < rhs.createdAtMs
        }
        return lhs.clientMessageId < rhs.clientMessageId
    }
}
