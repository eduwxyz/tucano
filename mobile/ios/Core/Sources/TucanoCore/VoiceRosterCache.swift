import Foundation

/// Lightweight agent record matching `RosterAgent` from the server's `roster` RPC.
public struct VoiceRosterEntry: Codable, Equatable, Hashable, Sendable, Identifiable {
    public let id: String
    public var name: String
    public var handle: String
    public var role: String
    public var color: String
    public var customColor: String?
    public var avatarFinish: AvatarFinish?
    public var kind: String?
    public var sectorName: String?
    public var entry: Bool
    public var archived: Bool
    public var dmConversationId: String?
    public var lastActivityAt: Int64?

    public init(
        id: String,
        name: String = "",
        handle: String = "",
        role: String = "",
        color: String = "graphite",
        customColor: String? = nil,
        avatarFinish: AvatarFinish? = nil,
        kind: String? = nil,
        sectorName: String? = nil,
        entry: Bool = false,
        archived: Bool = false,
        dmConversationId: String? = nil,
        lastActivityAt: Int64? = nil
    ) {
        self.id = id
        self.name = name
        self.handle = handle
        self.role = role
        self.color = color
        self.customColor = customColor
        self.avatarFinish = avatarFinish
        self.kind = kind
        self.sectorName = sectorName
        self.entry = entry
        self.archived = archived
        self.dmConversationId = dmConversationId
        self.lastActivityAt = lastActivityAt
    }

    public enum CodingKeys: String, CodingKey {
        case id, name, handle, role, color, customColor, avatarFinish, kind, sectorName, entry, archived, dmConversationId, lastActivityAt
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decodeIfPresent(String.self, forKey: .id) ?? ""
        name = try c.decodeIfPresent(String.self, forKey: .name) ?? ""
        handle = try c.decodeIfPresent(String.self, forKey: .handle) ?? ""
        role = try c.decodeIfPresent(String.self, forKey: .role) ?? ""
        color = try c.decodeIfPresent(String.self, forKey: .color) ?? "graphite"
        customColor = try c.decodeIfPresent(String.self, forKey: .customColor)
        let rawFinish = try c.decodeIfPresent(String.self, forKey: .avatarFinish)
        avatarFinish = AvatarFinish.parse(rawFinish)
        kind = try c.decodeIfPresent(String.self, forKey: .kind)
        sectorName = try c.decodeIfPresent(String.self, forKey: .sectorName)
        entry = try c.decodeIfPresent(Bool.self, forKey: .entry) ?? false
        archived = try c.decodeIfPresent(Bool.self, forKey: .archived) ?? false
        dmConversationId = try c.decodeIfPresent(String.self, forKey: .dmConversationId)
        lastActivityAt = try c.decodeIfPresent(Int64.self, forKey: .lastActivityAt)
    }
}

public enum VoiceRosterFreshness: String, Codable, Equatable, Hashable, Sendable {
    case fresh
    case stale
    case expired
}

public struct VoiceRosterCacheConfig: Codable, Equatable, Hashable, Sendable {
    public var freshTtlMs: Int64
    public var staleTtlMs: Int64
    public var maxContextualStrings: Int

    public static let `default` = VoiceRosterCacheConfig()

    public init(
        freshTtlMs: Int64 = 5 * 60_000,
        staleTtlMs: Int64 = 24 * 60 * 60 * 1_000,
        maxContextualStrings: Int = 100
    ) {
        self.freshTtlMs = freshTtlMs
        self.staleTtlMs = staleTtlMs
        self.maxContextualStrings = maxContextualStrings
    }

    public enum CodingKeys: String, CodingKey {
        case freshTtlMs, staleTtlMs, maxContextualStrings
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        freshTtlMs = try c.decodeIfPresent(Int64.self, forKey: .freshTtlMs) ?? 5 * 60_000
        staleTtlMs = try c.decodeIfPresent(Int64.self, forKey: .staleTtlMs) ?? 24 * 60 * 60 * 1_000
        maxContextualStrings = try c.decodeIfPresent(Int.self, forKey: .maxContextualStrings) ?? 100
    }
}

public struct VoiceRosterCacheState: Codable, Equatable, Hashable, Sendable {
    public var version: Int
    public var serverId: String
    public var accountKey: String
    public var updatedAtMs: Int64
    public var entries: [VoiceRosterEntry]
    public var defaultAgentId: String?
    public var pinnedAgentIds: [String]
    public var recentDmAt: [String: Int64]

    public init(
        version: Int = 1,
        serverId: String = "",
        accountKey: String = "",
        updatedAtMs: Int64 = 0,
        entries: [VoiceRosterEntry] = [],
        defaultAgentId: String? = nil,
        pinnedAgentIds: [String] = [],
        recentDmAt: [String: Int64] = [:]
    ) {
        self.version = version
        self.serverId = serverId
        self.accountKey = accountKey
        self.updatedAtMs = updatedAtMs
        self.entries = entries
        self.defaultAgentId = defaultAgentId
        self.pinnedAgentIds = pinnedAgentIds
        self.recentDmAt = recentDmAt
    }

    public enum CodingKeys: String, CodingKey {
        case version, serverId, accountKey, updatedAtMs, entries, defaultAgentId, pinnedAgentIds, recentDmAt
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        version = try c.decodeIfPresent(Int.self, forKey: .version) ?? 1
        serverId = try c.decodeIfPresent(String.self, forKey: .serverId) ?? ""
        accountKey = try c.decodeIfPresent(String.self, forKey: .accountKey) ?? ""
        updatedAtMs = try c.decodeIfPresent(Int64.self, forKey: .updatedAtMs) ?? 0
        entries = try c.decodeIfPresent([VoiceRosterEntry].self, forKey: .entries) ?? []
        defaultAgentId = try c.decodeIfPresent(String.self, forKey: .defaultAgentId)
        pinnedAgentIds = try c.decodeIfPresent([String].self, forKey: .pinnedAgentIds) ?? []
        recentDmAt = try c.decodeIfPresent([String: Int64].self, forKey: .recentDmAt) ?? [:]
    }
}

/// Pure, deterministic instant-start cache helpers for the mobile voice agent roster.
public enum VoiceRosterCache {
    /// Merges a fresh remote roster payload into local state, preserving valid pins and max DM activity.
    /// Idempotent when called repeatedly with the same remote payload and timestamps.
    public static func merge(
        state: VoiceRosterCacheState,
        remoteEntries: [VoiceRosterEntry],
        remoteDefaultAgentId: String?,
        generatedAtMs: Int64,
        nowMs: Int64
    ) -> VoiceRosterCacheState {
        // Deduplicate by id (excluding archived entries); prefer higher lastActivityAt, then later item.
        var deduped: [String: VoiceRosterEntry] = [:]
        for item in remoteEntries {
            guard !item.id.isEmpty, !item.archived else { continue }
            if let existing = deduped[item.id] {
                let itemAt = item.lastActivityAt ?? 0
                let existingAt = existing.lastActivityAt ?? 0
                if itemAt >= existingAt {
                    deduped[item.id] = item
                }
            } else {
                deduped[item.id] = item
            }
        }

        // Preserve pinned order for active agents that still exist, deduplicating pins.
        var seenPins: Set<String> = []
        var keptPins: [String] = []
        for id in state.pinnedAgentIds where deduped[id] != nil && !seenPins.contains(id) {
            seenPins.insert(id)
            keptPins.append(id)
        }
        let pinOrder: [String: Int] = Dictionary(uniqueKeysWithValues: keptPins.enumerated().map { ($0.element, $0.offset) })

        // Merge recentDmAt for active agents only: max(local, remote.lastActivityAt).
        var mergedRecent: [String: Int64] = [:]
        for (id, entry) in deduped {
            let localAt = state.recentDmAt[id] ?? 0
            let remoteAt = entry.lastActivityAt ?? 0
            let best = max(localAt, remoteAt)
            if best > 0 {
                mergedRecent[id] = best
            }
        }

        let sorted = deduped.values.sorted { a, b in
            let aPin = pinOrder[a.id]
            let bPin = pinOrder[b.id]
            switch (aPin, bPin) {
            case (let ai?, let bi?):
                if ai != bi { return ai < bi }
            case (.some, .none):
                return true
            case (.none, .some):
                return false
            case (.none, .none):
                break
            }

            let aAt = mergedRecent[a.id] ?? 0
            let bAt = mergedRecent[b.id] ?? 0
            if aAt != bAt { return aAt > bAt }

            if a.entry != b.entry { return a.entry }

            let aTuca = a.kind == "tuca"
            let bTuca = b.kind == "tuca"
            if aTuca != bTuca { return aTuca }

            let aName = fold(a.name)
            let bName = fold(b.name)
            if aName != bName { return aName < bName }

            return a.id < b.id
        }

        let nextDefault: String?
        if let candidate = remoteDefaultAgentId, deduped[candidate] != nil {
            nextDefault = candidate
        } else {
            nextDefault = sorted.first?.id
        }

        return VoiceRosterCacheState(
            version: 1,
            serverId: state.serverId,
            accountKey: state.accountKey,
            updatedAtMs: nowMs > 0 ? nowMs : generatedAtMs,
            entries: sorted,
            defaultAgentId: nextDefault,
            pinnedAgentIds: keptPins,
            recentDmAt: mergedRecent
        )
    }

    public static func freshness(
        state: VoiceRosterCacheState,
        nowMs: Int64,
        config: VoiceRosterCacheConfig = .default
    ) -> VoiceRosterFreshness {
        if state.updatedAtMs <= 0 {
            return .expired
        }
        let age = nowMs - state.updatedAtMs
        if age >= config.staleTtlMs {
            return .expired
        }
        if age >= config.freshTtlMs {
            return .stale
        }
        return .fresh
    }

    /// Returns a deterministic, case/accent-folded deduplicated list of speech recognition contextual strings.
    public static func contextualStrings(
        state: VoiceRosterCacheState,
        extraAliases: [String: [String]] = [:],
        maxCount: Int? = nil
    ) -> [String] {
        let cap = maxCount ?? VoiceRosterCacheConfig.default.maxContextualStrings
        if cap <= 0 { return [] }

        let active = state.entries.filter { !$0.archived }
        var seen: Set<String> = []
        var out: [String] = []

        func push(_ raw: String?) {
            guard out.count < cap, let raw else { return }
            let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmed.isEmpty else { return }
            let key = fold(trimmed)
            guard !key.isEmpty, !seen.contains(key) else { return }
            seen.insert(key)
            out.append(trimmed)
        }

        // 1. Full names
        for e in active { push(e.name) }
        // 2. First names (>= 3 Unicode scalars)
        for e in active {
            let trimmed = e.name.trimmingCharacters(in: .whitespacesAndNewlines)
            guard let first = trimmed.split(whereSeparator: { $0.isWhitespace }).first else { continue }
            let token = String(first)
            if token.unicodeScalars.count >= 3 {
                push(token)
            }
        }
        // 3. Handles without leading '@'
        for e in active {
            var h = e.handle.trimmingCharacters(in: .whitespacesAndNewlines)
            while h.hasPrefix("@") { h.removeFirst() }
            push(h)
        }
        // 4. Extra aliases for active agents
        for e in active {
            if let aliases = extraAliases[e.id] {
                for alias in aliases { push(alias) }
            }
        }
        // 5. Sector names
        for e in active { push(e.sectorName) }
        // 6. Fixed brand/assistant names
        push("Tucano")
        push("Tuca")

        return out
    }

    public static func encodeJSON(_ state: VoiceRosterCacheState) throws -> Data {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        return try encoder.encode(state)
    }

    public static func decodeJSON(_ data: Data) throws -> VoiceRosterCacheState {
        try JSONDecoder().decode(VoiceRosterCacheState.self, from: data)
    }

    /// Lowercase, accent-folded comparison key (locale-independent).
    public static func fold(_ value: String) -> String {
        value.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil)
    }
}
