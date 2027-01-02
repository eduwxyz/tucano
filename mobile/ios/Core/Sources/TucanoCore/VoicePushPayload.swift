import Foundation

/// Event kinds carried by APNs/FCM notifications and Live Activity updates.
public enum VoicePushEventKind: String, Sendable, Equatable, Hashable, Codable, CaseIterable {
    case replyReady
    case approvalNeeded
    case runProgress
    case runDone
    case runFailed
}

/// Lock-screen redaction mode configured by the user.
public enum VoiceLockscreenPrivacy: String, Sendable, Equatable, Hashable, Codable, CaseIterable {
    case hidden
    case senderOnly
    case sanitizedSnippet
}

/// Deterministic destination when the user taps a notification.
public enum VoicePushTapRouteKind: String, Sendable, Equatable, Hashable, Codable, CaseIterable {
    case openSpeakReply
    case openApprovalHold
    case openConversation
    case ignore
}

/// Incoming push notification payload aligned with `src/core/push.ts`.
public struct VoicePushMessage: Sendable, Equatable, Hashable, Codable {
    public let kind: VoicePushEventKind
    public let conversationId: String?
    public let threadId: String?
    public let approvalId: String?
    public let agentId: String?
    public let agentName: String?
    public let title: String?
    public let body: String?
    public let highRisk: Bool
    public let tag: String?
    public let sentAtMs: Int64?

    public init(
        kind: VoicePushEventKind,
        conversationId: String? = nil,
        threadId: String? = nil,
        approvalId: String? = nil,
        agentId: String? = nil,
        agentName: String? = nil,
        title: String? = nil,
        body: String? = nil,
        highRisk: Bool = false,
        tag: String? = nil,
        sentAtMs: Int64? = nil
    ) {
        self.kind = kind
        self.conversationId = conversationId
        self.threadId = threadId
        self.approvalId = approvalId
        self.agentId = agentId
        self.agentName = agentName
        self.title = title
        self.body = body
        self.highRisk = highRisk
        self.tag = tag
        self.sentAtMs = sentAtMs
    }

    enum CodingKeys: String, CodingKey {
        case kind
        case conversationId
        case threadId
        case approvalId
        case agentId
        case agentName
        case title
        case body
        case highRisk
        case tag
        case sentAtMs
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let rawKind = try c.decodeIfPresent(String.self, forKey: .kind) ?? ""
        self.kind = VoicePushEventKind(rawValue: rawKind) ?? .replyReady
        self.conversationId = try c.decodeIfPresent(String.self, forKey: .conversationId)
        self.threadId = try c.decodeIfPresent(String.self, forKey: .threadId)
        self.approvalId = try c.decodeIfPresent(String.self, forKey: .approvalId)
        self.agentId = try c.decodeIfPresent(String.self, forKey: .agentId)
        self.agentName = try c.decodeIfPresent(String.self, forKey: .agentName)
        self.title = try c.decodeIfPresent(String.self, forKey: .title)
        self.body = try c.decodeIfPresent(String.self, forKey: .body)
        self.highRisk = try c.decodeIfPresent(Bool.self, forKey: .highRisk) ?? false
        self.tag = try c.decodeIfPresent(String.self, forKey: .tag)
        self.sentAtMs = try c.decodeIfPresent(Int64.self, forKey: .sentAtMs)
    }
}

/// Device presentation context used to decide suppression and lock-screen privacy.
public struct VoicePushContext: Sendable, Equatable, Hashable, Codable {
    public let appInForeground: Bool
    public let activeConversationId: String?
    public let activeServerTag: String?
    public let lockscreenPrivacy: VoiceLockscreenPrivacy
    public let locale: VoiceAdvisorLocale

    public init(
        appInForeground: Bool = false,
        activeConversationId: String? = nil,
        activeServerTag: String? = nil,
        lockscreenPrivacy: VoiceLockscreenPrivacy = .sanitizedSnippet,
        locale: VoiceAdvisorLocale = .ptBR
    ) {
        self.appInForeground = appInForeground
        self.activeConversationId = activeConversationId
        self.activeServerTag = activeServerTag
        self.lockscreenPrivacy = lockscreenPrivacy
        self.locale = locale
    }

    enum CodingKeys: String, CodingKey {
        case appInForeground
        case activeConversationId
        case activeServerTag
        case lockscreenPrivacy
        case locale
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.appInForeground = try c.decodeIfPresent(Bool.self, forKey: .appInForeground) ?? false
        self.activeConversationId = try c.decodeIfPresent(String.self, forKey: .activeConversationId)
        self.activeServerTag = try c.decodeIfPresent(String.self, forKey: .activeServerTag)
        let rawPrivacy = try c.decodeIfPresent(String.self, forKey: .lockscreenPrivacy) ?? ""
        self.lockscreenPrivacy = VoiceLockscreenPrivacy(rawValue: rawPrivacy) ?? .sanitizedSnippet
        let rawLocale = try c.decodeIfPresent(String.self, forKey: .locale) ?? ""
        self.locale = VoiceAdvisorLocale(rawValue: rawLocale) ?? .ptBR
    }
}

/// Safe tap action generated for a notification. Quick-approve is structurally forbidden.
public struct VoicePushTapAction: Sendable, Equatable, Hashable, Codable {
    public let route: VoicePushTapRouteKind
    public let conversationId: String?
    public let threadId: String?
    public let approvalId: String?
    public let allowsQuickApproveFromNotification: Bool

    public init(
        route: VoicePushTapRouteKind,
        conversationId: String? = nil,
        threadId: String? = nil,
        approvalId: String? = nil
    ) {
        self.route = route
        self.conversationId = conversationId
        self.threadId = threadId
        self.approvalId = approvalId
        self.allowsQuickApproveFromNotification = false
    }

    enum CodingKeys: String, CodingKey {
        case route
        case conversationId
        case threadId
        case approvalId
        case allowsQuickApproveFromNotification
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let rawRoute = try c.decodeIfPresent(String.self, forKey: .route) ?? ""
        self.route = VoicePushTapRouteKind(rawValue: rawRoute) ?? .ignore
        self.conversationId = try c.decodeIfPresent(String.self, forKey: .conversationId)
        self.threadId = try c.decodeIfPresent(String.self, forKey: .threadId)
        self.approvalId = try c.decodeIfPresent(String.self, forKey: .approvalId)
        // Security invariant: never allow quick-approve directly from notification actions.
        self.allowsQuickApproveFromNotification = false
    }
}

/// Final presentation and routing decision for an incoming push notification.
public struct VoicePushDecision: Sendable, Equatable, Hashable, Codable {
    public let shouldPresentBanner: Bool
    public let suppressedReason: String?
    public let displayTitle: String
    public let displayBody: String
    public let tapAction: VoicePushTapAction

    public init(
        shouldPresentBanner: Bool,
        suppressedReason: String?,
        displayTitle: String,
        displayBody: String,
        tapAction: VoicePushTapAction
    ) {
        self.shouldPresentBanner = shouldPresentBanner
        self.suppressedReason = suppressedReason
        self.displayTitle = displayTitle
        self.displayBody = displayBody
        self.tapAction = tapAction
    }

    enum CodingKeys: String, CodingKey {
        case shouldPresentBanner
        case suppressedReason
        case displayTitle
        case displayBody
        case tapAction
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.shouldPresentBanner = try c.decodeIfPresent(Bool.self, forKey: .shouldPresentBanner) ?? false
        self.suppressedReason = try c.decodeIfPresent(String.self, forKey: .suppressedReason)
        self.displayTitle = try c.decodeIfPresent(String.self, forKey: .displayTitle) ?? "Tucano"
        self.displayBody = try c.decodeIfPresent(String.self, forKey: .displayBody) ?? ""
        self.tapAction = try c.decodeIfPresent(VoicePushTapAction.self, forKey: .tapAction)
            ?? VoicePushTapAction(route: .ignore)
    }
}

/// Deterministic parser, privacy filter, suppression engine, and tap router for APNs/FCM payloads.
public enum VoicePushPayload {
    public static let maxDisplayScalars = 140
    public static let redactedMarker = "[•••]"

    public static func evaluate(_ payload: VoicePushMessage, context: VoicePushContext = VoicePushContext()) -> VoicePushDecision {
        let conversationId = cleanIdentifier(payload.conversationId)
        let threadId = cleanIdentifier(payload.threadId)
        let approvalId = cleanIdentifier(payload.approvalId)
        let tag = cleanIdentifier(payload.tag)
        let activeConversationId = cleanIdentifier(context.activeConversationId)
        let activeServerTag = cleanIdentifier(context.activeServerTag)

        // 1. Suppression rules
        let sameConversation = activeConversationId != nil && conversationId != nil && activeConversationId == conversationId
        let tagMatches = (tag == nil || activeServerTag == nil || tag == activeServerTag)

        let shouldPresentBanner: Bool
        let suppressedReason: String?
        if context.appInForeground && sameConversation && tagMatches {
            shouldPresentBanner = false
            suppressedReason = "viewing_conversation"
        } else if payload.kind == .runProgress {
            shouldPresentBanner = false
            suppressedReason = "live_activity_update"
        } else {
            shouldPresentBanner = true
            suppressedReason = nil
        }

        // 2. Privacy filtering & sanitization
        let genericBody = genericBodyText(for: payload.kind, locale: context.locale)
        let displayTitle: String
        let displayBody: String

        switch context.lockscreenPrivacy {
        case .hidden:
            displayTitle = "Tucano"
            displayBody = genericBody
        case .senderOnly:
            let safeAgent = sanitizeText(payload.agentName ?? "")
            displayTitle = safeAgent.isEmpty ? "Tucano" : safeAgent
            displayBody = genericBody
        case .sanitizedSnippet:
            let safeTitle = sanitizeText(payload.title ?? "")
            let safeAgent = sanitizeText(payload.agentName ?? "")
            if !safeTitle.isEmpty {
                displayTitle = safeTitle
            } else if !safeAgent.isEmpty {
                displayTitle = safeAgent
            } else {
                displayTitle = "Tucano"
            }
            let safeBody = sanitizeText(payload.body ?? "")
            displayBody = safeBody.isEmpty ? genericBody : safeBody
        }

        // 3. Deterministic tap routing (allowsQuickApproveFromNotification is ALWAYS false)
        let tapAction = routeTap(
            kind: payload.kind,
            conversationId: conversationId,
            threadId: threadId,
            approvalId: approvalId
        )

        return VoicePushDecision(
            shouldPresentBanner: shouldPresentBanner,
            suppressedReason: suppressedReason,
            displayTitle: displayTitle,
            displayBody: displayBody,
            tapAction: tapAction
        )
    }

    /// Removes controls, bidi overrides and BOM, redacts known secrets, collapses whitespace,
    /// and truncates to `maxDisplayScalars` Unicode scalars.
    public static func sanitizeText(_ raw: String, maxScalars: Int = maxDisplayScalars) -> String {
        guard !raw.isEmpty, maxScalars > 0 else { return "" }

        var cleaned = String()
        cleaned.reserveCapacity(raw.count)
        for scalar in raw.unicodeScalars {
            let v = scalar.value
            if v == 0x09 || v == 0x0A || v == 0x0D {
                cleaned.append(" ")
                continue
            }
            if isStrippedControlOrBidi(v) {
                continue
            }
            cleaned.unicodeScalars.append(scalar)
        }

        var text = cleaned
        // Order matters: structured JWT and Bearer tokens before broader patterns.
        let patterns: [(String, String)] = [
            (#"eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}"#, redactedMarker),
            (#"(?i)\bBearer\s+[A-Za-z0-9._~+/=-]{8,}"#, "Bearer \(redactedMarker)"),
            (#"\bsk_live_[A-Za-z0-9_-]{8,}"#, redactedMarker),
            (#"\bsk_test_[A-Za-z0-9_-]{8,}"#, redactedMarker),
            (#"\bsk-[A-Za-z0-9_-]{8,}"#, redactedMarker),
            (#"\bgh[pousr]_[A-Za-z0-9_-]{8,}"#, redactedMarker),
            (#"\bAIza[A-Za-z0-9_-]{12,}"#, redactedMarker),
            (#"\bxox[baprs]-[A-Za-z0-9-]{8,}"#, redactedMarker),
            (#"\bp_[A-Za-z0-9_-]{12,}"#, redactedMarker),
            (#"(?i)([A-Za-z0-9_]*(?:cookie|token|code|secret|password|apikey|api_key|tucano)\s*[=:]\s*)[^\s,;)]{8,}"#, "$1\(redactedMarker)")
        ]

        for (pattern, replacement) in patterns {
            text = text.replacingOccurrences(of: pattern, with: replacement, options: .regularExpression)
        }

        text = text.replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)

        return truncateScalars(text, limit: maxScalars)
    }

    // MARK: - Private helpers

    private static func cleanIdentifier(_ raw: String?) -> String? {
        guard let raw, !raw.isEmpty else { return nil }
        var out = String()
        out.reserveCapacity(raw.count)
        for scalar in raw.unicodeScalars {
            let v = scalar.value
            if isStrippedControlOrBidi(v) { continue }
            out.unicodeScalars.append(scalar)
        }
        let trimmed = out.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }

    private static func isStrippedControlOrBidi(_ value: UInt32) -> Bool {
        if value <= 0x1F || value == 0x7F || value == 0xFEFF || value == 0x200E || value == 0x200F {
            return true
        }
        if value >= 0x202A && value <= 0x202E { return true }
        if value >= 0x2066 && value <= 0x2069 { return true }
        return false
    }

    private static func truncateScalars(_ text: String, limit: Int) -> String {
        let scalars = text.unicodeScalars
        guard scalars.count > limit else { return text }
        if limit <= 1 { return "…" }
        let prefix = scalars.prefix(limit - 1)
        return String(String.UnicodeScalarView(prefix)) + "…"
    }

    private static func genericBodyText(for kind: VoicePushEventKind, locale: VoiceAdvisorLocale) -> String {
        let isEn = locale == .enUS
        switch kind {
        case .approvalNeeded:
            return isEn ? "Approval needed" : "Aprovação necessária"
        case .replyReady:
            return isEn ? "New reply" : "Nova resposta"
        case .runProgress:
            return isEn ? "In progress" : "Em andamento"
        case .runDone:
            return isEn ? "Task finished" : "Tarefa concluída"
        case .runFailed:
            return isEn ? "Task failed" : "Tarefa falhou"
        }
    }

    private static func routeTap(
        kind: VoicePushEventKind,
        conversationId: String?,
        threadId: String?,
        approvalId: String?
    ) -> VoicePushTapAction {
        switch kind {
        case .approvalNeeded:
            if approvalId != nil || conversationId != nil {
                return VoicePushTapAction(
                    route: .openApprovalHold,
                    conversationId: conversationId,
                    threadId: threadId,
                    approvalId: approvalId
                )
            }
            return VoicePushTapAction(route: .ignore)
        case .replyReady, .runDone:
            if conversationId != nil {
                return VoicePushTapAction(
                    route: .openSpeakReply,
                    conversationId: conversationId,
                    threadId: threadId,
                    approvalId: approvalId
                )
            }
            return VoicePushTapAction(route: .ignore)
        case .runProgress, .runFailed:
            if conversationId != nil {
                return VoicePushTapAction(
                    route: .openConversation,
                    conversationId: conversationId,
                    threadId: threadId,
                    approvalId: approvalId
                )
            }
            return VoicePushTapAction(route: .ignore)
        }
    }
}
