import Foundation

// MARK: - Voice Composer Phase

/// Lifecycle phase for the full-screen "Peça falando" composer.
/// Human-in-the-loop invariant: finishing speech (`isFinal == true`) always lands in `.review`,
/// never directly in `.sending`.
public enum VoiceComposerPhase: String, Codable, Hashable, Sendable, CaseIterable {
    case idle
    case listening
    case review
    case recipientPicker
    case sending
    case sent
    case queuedOffline
    case cancelled
}

// MARK: - WCAG AA Accessible Palette

/// Resolved, WCAG 2.1 AA-checked colors for an agent in the "Peça falando" screen.
public struct VoiceComposerPalette: Codable, Hashable, Sendable {
    public let accentHex: String
    public let surfaceHex: String
    public let buttonFillHex: String
    public let onAccentHex: String
    public let accentContrastRatio: Double

    public static let fallbackHex = "#5d6470"
    public static let darkInkHex = "#1d1a16"
    public static let lightInkHex = "#ffffff"
    public static let oledSurfaceHex = "#000000"
    public static let darkBaseSurfaceHex = "#1c1a18"
    public static let lightBaseSurfaceHex = "#fffdf9"
    public static let minimumContrastRatio = 4.5

    /// Exact eight agent palette colors shared with `Theme.swift` and `Theme.tsx`.
    public static let namedColors: [String: String] = [
        "sky": "#3b9eea",
        "indigo": "#5b6cf0",
        "violet": "#8b5cf6",
        "rose": "#e5557a",
        "amber": "#e3a008",
        "green": "#22a35a",
        "teal": "#14a3a3",
        "graphite": "#5d6470",
    ]

    public init(
        accentHex: String,
        surfaceHex: String,
        buttonFillHex: String,
        onAccentHex: String,
        accentContrastRatio: Double
    ) {
        self.accentHex = accentHex
        self.surfaceHex = surfaceHex
        self.buttonFillHex = buttonFillHex
        self.onAccentHex = onAccentHex
        self.accentContrastRatio = accentContrastRatio
    }

    enum CodingKeys: String, CodingKey {
        case accentHex, surfaceHex, buttonFillHex, onAccentHex, accentContrastRatio
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let accent = (try? c.decodeIfPresent(String.self, forKey: .accentHex)) ?? Self.fallbackHex
        let buttonFill = (try? c.decodeIfPresent(String.self, forKey: .buttonFillHex)) ?? accent
        let onAccent = (try? c.decodeIfPresent(String.self, forKey: .onAccentHex)) ?? Self.lightInkHex
        let surface = (try? c.decodeIfPresent(String.self, forKey: .surfaceHex)) ?? Self.lightBaseSurfaceHex
        let ratio = (try? c.decodeIfPresent(Double.self, forKey: .accentContrastRatio))
            ?? Self.contrastRatio(buttonFill, onAccent)
        self.init(
            accentHex: Self.normalizeHex(accent) ?? Self.fallbackHex,
            surfaceHex: Self.normalizeHex(surface) ?? Self.lightBaseSurfaceHex,
            buttonFillHex: Self.normalizeHex(buttonFill) ?? Self.fallbackHex,
            onAccentHex: Self.normalizeHex(onAccent) ?? Self.lightInkHex,
            accentContrastRatio: ratio
        )
    }

    /// Resolves an accessible palette for the given agent color and display mode.
    public static func resolve(
        colorName: String,
        customColor: String? = nil,
        isDark: Bool,
        oled: Bool = false
    ) -> VoiceComposerPalette {
        let accent = normalizeHex(customColor) ?? namedColors[colorName.lowercased()] ?? fallbackHex
        let surface: String
        if oled && isDark {
            surface = oledSurfaceHex
        } else {
            let under = isDark ? darkBaseSurfaceHex : lightBaseSurfaceHex
            let amount = isDark ? 0.24 : 0.17
            surface = blendHex(accent, over: under, amount: amount)
        }

        let contrastWhite = contrastRatio(accent, lightInkHex)
        let contrastDark = contrastRatio(accent, darkInkHex)
        let onAccent = contrastWhite >= contrastDark ? lightInkHex : darkInkHex
        var buttonFill = accent
        var ratio = max(contrastWhite, contrastDark)

        if ratio < minimumContrastRatio {
            let target = onAccent == lightInkHex ? "#000000" : "#ffffff"
            for step in 1...100 {
                let candidate = blendHex(target, over: accent, amount: Double(step) / 100.0)
                let candidateRatio = contrastRatio(candidate, onAccent)
                buttonFill = candidate
                ratio = candidateRatio
                if candidateRatio >= minimumContrastRatio {
                    break
                }
            }
        }

        return VoiceComposerPalette(
            accentHex: accent,
            surfaceHex: surface,
            buttonFillHex: buttonFill,
            onAccentHex: onAccent,
            accentContrastRatio: ratio
        )
    }

    /// Validates strict `#RRGGBB` and returns lowercase `#rrggbb`, or `nil` if invalid.
    public static func normalizeHex(_ raw: String?) -> String? {
        guard let raw else { return nil }
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.count == 7, trimmed.hasPrefix("#") else { return nil }
        let hexPart = trimmed.dropFirst()
        guard hexPart.allSatisfy({ $0.isASCII && $0.isHexDigit }) else { return nil }
        return trimmed.lowercased()
    }

    /// Relative luminance per WCAG 2.1 with sRGB linearization.
    public static func relativeLuminance(_ hex: String) -> Double {
        guard let (r, g, b) = rgbComponents(normalizeHex(hex) ?? fallbackHex) else { return 0 }
        return 0.2126 * linearize(Double(r) / 255.0)
            + 0.7152 * linearize(Double(g) / 255.0)
            + 0.0722 * linearize(Double(b) / 255.0)
    }

    /// Contrast ratio `(L1 + 0.05) / (L2 + 0.05)` per WCAG 2.1.
    public static func contrastRatio(_ hexA: String, _ hexB: String) -> Double {
        let la = relativeLuminance(hexA)
        let lb = relativeLuminance(hexB)
        let lighter = max(la, lb)
        let darker = min(la, lb)
        return (lighter + 0.05) / (darker + 0.05)
    }

    /// Linearly blends `top` over `bottom` by `amount` in `0...1`.
    public static func blendHex(_ top: String, over bottom: String, amount: Double) -> String {
        let t = min(1, max(0, amount.isFinite ? amount : 0))
        guard let (r1, g1, b1) = rgbComponents(normalizeHex(top) ?? fallbackHex),
              let (r2, g2, b2) = rgbComponents(normalizeHex(bottom) ?? lightBaseSurfaceHex)
        else {
            return fallbackHex
        }
        let r = clampByte(Double(r2) + (Double(r1) - Double(r2)) * t)
        let g = clampByte(Double(g2) + (Double(g1) - Double(g2)) * t)
        let b = clampByte(Double(b2) + (Double(b1) - Double(b2)) * t)
        return String(format: "#%02x%02x%02x", r, g, b)
    }

    private static func linearize(_ channel: Double) -> Double {
        channel <= 0.04045 ? channel / 12.92 : pow((channel + 0.055) / 1.055, 2.4)
    }

    private static func rgbComponents(_ hex: String) -> (Int, Int, Int)? {
        guard let value = UInt32(hex.dropFirst(), radix: 16), hex.count == 7 else { return nil }
        let r = Int((value >> 16) & 0xFF)
        let g = Int((value >> 8) & 0xFF)
        let b = Int(value & 0xFF)
        return (r, g, b)
    }

    private static func clampByte(_ value: Double) -> Int {
        min(255, max(0, Int(value.rounded())))
    }
}

// MARK: - Recipient Candidate

/// Ranked recipient shown in the "Mandar para outra pessoa" picker.
public struct VoiceRecipientCandidate: Codable, Hashable, Sendable, Identifiable {
    public let agentId: String
    public let name: String
    public let handle: String
    public let color: String
    public let customColor: String?
    public let pinned: Bool
    public let recentRank: Int?
    public let entry: Bool
    public let isTuca: Bool
    public let selected: Bool

    public var id: String { agentId }

    public init(
        agentId: String,
        name: String,
        handle: String = "",
        color: String = "graphite",
        customColor: String? = nil,
        pinned: Bool = false,
        recentRank: Int? = nil,
        entry: Bool = false,
        isTuca: Bool = false,
        selected: Bool = false
    ) {
        self.agentId = agentId
        self.name = name
        self.handle = handle
        self.color = color
        self.customColor = customColor
        self.pinned = pinned
        self.recentRank = recentRank
        self.entry = entry
        self.isTuca = isTuca
        self.selected = selected
    }

    enum CodingKeys: String, CodingKey {
        case agentId, name, handle, color, customColor, pinned, recentRank, entry, isTuca, selected
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let agentId = (try? c.decodeIfPresent(String.self, forKey: .agentId)) ?? ""
        let name = (try? c.decodeIfPresent(String.self, forKey: .name)) ?? ""
        let handle = (try? c.decodeIfPresent(String.self, forKey: .handle)) ?? ""
        let color = (try? c.decodeIfPresent(String.self, forKey: .color)) ?? "graphite"
        let customColor = try? c.decodeIfPresent(String.self, forKey: .customColor)
        let pinned = (try? c.decodeIfPresent(Bool.self, forKey: .pinned)) ?? false
        let recentRank = try? c.decodeIfPresent(Int.self, forKey: .recentRank)
        let entry = (try? c.decodeIfPresent(Bool.self, forKey: .entry)) ?? false
        let isTuca = (try? c.decodeIfPresent(Bool.self, forKey: .isTuca)) ?? false
        let selected = (try? c.decodeIfPresent(Bool.self, forKey: .selected)) ?? false
        self.init(
            agentId: agentId,
            name: name,
            handle: handle,
            color: color,
            customColor: customColor,
            pinned: pinned,
            recentRank: recentRank,
            entry: entry,
            isTuca: isTuca,
            selected: selected
        )
    }
}

// MARK: - Composer Snapshot & Events

/// Immutable state snapshot for the "Peça falando" state machine.
public struct VoiceComposerSnapshot: Codable, Hashable, Sendable {
    public var phase: VoiceComposerPhase
    public var rawTranscript: String
    public var text: String
    public var selectedAgentId: String?
    public var suggestedAgentId: String?
    public var manualOverride: Bool
    public var audioLevel: Double
    public var speaking: Bool
    public var draftSaved: Bool
    public var pendingClientMessageId: String?
    public var errorMessage: String?
    public var candidates: [VoiceRecipientCandidate]
    public var returnPhase: VoiceComposerPhase?

    public init(
        phase: VoiceComposerPhase = .idle,
        rawTranscript: String = "",
        text: String = "",
        selectedAgentId: String? = nil,
        suggestedAgentId: String? = nil,
        manualOverride: Bool = false,
        audioLevel: Double = 0,
        speaking: Bool = false,
        draftSaved: Bool = false,
        pendingClientMessageId: String? = nil,
        errorMessage: String? = nil,
        candidates: [VoiceRecipientCandidate] = [],
        returnPhase: VoiceComposerPhase? = nil
    ) {
        self.phase = phase
        self.rawTranscript = rawTranscript
        self.text = text
        self.selectedAgentId = selectedAgentId
        self.suggestedAgentId = suggestedAgentId
        self.manualOverride = manualOverride
        self.audioLevel = Self.clampLevel(audioLevel)
        self.speaking = speaking
        self.draftSaved = draftSaved
        self.pendingClientMessageId = pendingClientMessageId
        self.errorMessage = errorMessage
        self.candidates = candidates
        self.returnPhase = returnPhase
    }

    enum CodingKeys: String, CodingKey {
        case phase, rawTranscript, text, selectedAgentId, suggestedAgentId
        case manualOverride, audioLevel, speaking, draftSaved
        case pendingClientMessageId, errorMessage, candidates, returnPhase
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let phase = (try? c.decodeIfPresent(VoiceComposerPhase.self, forKey: .phase)) ?? .idle
        let rawTranscript = (try? c.decodeIfPresent(String.self, forKey: .rawTranscript)) ?? ""
        let text = (try? c.decodeIfPresent(String.self, forKey: .text)) ?? ""
        let selectedAgentId = try? c.decodeIfPresent(String.self, forKey: .selectedAgentId)
        let suggestedAgentId = try? c.decodeIfPresent(String.self, forKey: .suggestedAgentId)
        let manualOverride = (try? c.decodeIfPresent(Bool.self, forKey: .manualOverride)) ?? false
        let audioLevel = (try? c.decodeIfPresent(Double.self, forKey: .audioLevel)) ?? 0
        let speaking = (try? c.decodeIfPresent(Bool.self, forKey: .speaking)) ?? false
        let draftSaved = (try? c.decodeIfPresent(Bool.self, forKey: .draftSaved)) ?? false
        let pendingClientMessageId = try? c.decodeIfPresent(String.self, forKey: .pendingClientMessageId)
        let errorMessage = try? c.decodeIfPresent(String.self, forKey: .errorMessage)
        let candidates = (try? c.decodeIfPresent([VoiceRecipientCandidate].self, forKey: .candidates)) ?? []
        let returnPhase = try? c.decodeIfPresent(VoiceComposerPhase.self, forKey: .returnPhase)
        self.init(
            phase: phase,
            rawTranscript: rawTranscript,
            text: text,
            selectedAgentId: selectedAgentId,
            suggestedAgentId: suggestedAgentId,
            manualOverride: manualOverride,
            audioLevel: audioLevel,
            speaking: speaking,
            draftSaved: draftSaved,
            pendingClientMessageId: pendingClientMessageId,
            errorMessage: errorMessage,
            candidates: candidates,
            returnPhase: returnPhase
        )
    }

    public var trimmedText: String {
        text.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// True only when there is non-empty text, a valid recipient, and the user can explicitly confirm send.
    public var canSend: Bool {
        !trimmedText.isEmpty && selectedAgentId != nil && (phase == .listening || phase == .review)
    }

    fileprivate static func clampLevel(_ value: Double) -> Double {
        guard value.isFinite else { return 0 }
        return min(1, max(0, value))
    }
}

/// Events accepted by `VoiceComposerMachine.reduce`.
public enum VoiceComposerEvent: Codable, Hashable, Sendable {
    case startListening(initialAgentId: String? = nil, initialText: String? = nil)
    case updateTranscript(raw: String, cleanedText: String? = nil, suggestedAgentId: String? = nil, isFinal: Bool = false)
    case updateAudioLevel(level: Double, speaking: Bool)
    case editText(text: String)
    case openRecipientPicker
    case closeRecipientPicker
    case selectRecipient(agentId: String)
    case confirmSend(clientMessageId: String? = nil)
    case sendSucceeded
    case sendQueuedOffline
    case sendFailed(message: String)
    case cancel
    case reset

    enum CodingKeys: String, CodingKey {
        case type, initialAgentId, initialText, raw, cleanedText, suggestedAgentId
        case isFinal, level, speaking, text, agentId, clientMessageId, message
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let type = (try? c.decodeIfPresent(String.self, forKey: .type)) ?? ""
        switch type {
        case "startListening":
            self = .startListening(
                initialAgentId: try? c.decodeIfPresent(String.self, forKey: .initialAgentId),
                initialText: try? c.decodeIfPresent(String.self, forKey: .initialText)
            )
        case "updateTranscript":
            self = .updateTranscript(
                raw: (try? c.decodeIfPresent(String.self, forKey: .raw)) ?? "",
                cleanedText: try? c.decodeIfPresent(String.self, forKey: .cleanedText),
                suggestedAgentId: try? c.decodeIfPresent(String.self, forKey: .suggestedAgentId),
                isFinal: (try? c.decodeIfPresent(Bool.self, forKey: .isFinal)) ?? false
            )
        case "updateAudioLevel":
            self = .updateAudioLevel(
                level: (try? c.decodeIfPresent(Double.self, forKey: .level)) ?? 0,
                speaking: (try? c.decodeIfPresent(Bool.self, forKey: .speaking)) ?? false
            )
        case "editText":
            self = .editText(text: (try? c.decodeIfPresent(String.self, forKey: .text)) ?? "")
        case "openRecipientPicker":
            self = .openRecipientPicker
        case "closeRecipientPicker":
            self = .closeRecipientPicker
        case "selectRecipient":
            self = .selectRecipient(agentId: (try? c.decodeIfPresent(String.self, forKey: .agentId)) ?? "")
        case "confirmSend":
            self = .confirmSend(clientMessageId: try? c.decodeIfPresent(String.self, forKey: .clientMessageId))
        case "sendSucceeded":
            self = .sendSucceeded
        case "sendQueuedOffline":
            self = .sendQueuedOffline
        case "sendFailed":
            self = .sendFailed(message: (try? c.decodeIfPresent(String.self, forKey: .message)) ?? "")
        case "cancel":
            self = .cancel
        case "reset":
            self = .reset
        default:
            throw DecodingError.dataCorruptedError(
                forKey: .type,
                in: c,
                debugDescription: "Unknown VoiceComposerEvent type: \(type)"
            )
        }
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case let .startListening(initialAgentId, initialText):
            try c.encode("startListening", forKey: .type)
            try c.encodeIfPresent(initialAgentId, forKey: .initialAgentId)
            try c.encodeIfPresent(initialText, forKey: .initialText)
        case let .updateTranscript(raw, cleanedText, suggestedAgentId, isFinal):
            try c.encode("updateTranscript", forKey: .type)
            try c.encode(raw, forKey: .raw)
            try c.encodeIfPresent(cleanedText, forKey: .cleanedText)
            try c.encodeIfPresent(suggestedAgentId, forKey: .suggestedAgentId)
            try c.encode(isFinal, forKey: .isFinal)
        case let .updateAudioLevel(level, speaking):
            try c.encode("updateAudioLevel", forKey: .type)
            try c.encode(level, forKey: .level)
            try c.encode(speaking, forKey: .speaking)
        case let .editText(text):
            try c.encode("editText", forKey: .type)
            try c.encode(text, forKey: .text)
        case .openRecipientPicker:
            try c.encode("openRecipientPicker", forKey: .type)
        case .closeRecipientPicker:
            try c.encode("closeRecipientPicker", forKey: .type)
        case let .selectRecipient(agentId):
            try c.encode("selectRecipient", forKey: .type)
            try c.encode(agentId, forKey: .agentId)
        case let .confirmSend(clientMessageId):
            try c.encode("confirmSend", forKey: .type)
            try c.encodeIfPresent(clientMessageId, forKey: .clientMessageId)
        case .sendSucceeded:
            try c.encode("sendSucceeded", forKey: .type)
        case .sendQueuedOffline:
            try c.encode("sendQueuedOffline", forKey: .type)
        case let .sendFailed(message):
            try c.encode("sendFailed", forKey: .type)
            try c.encode(message, forKey: .message)
        case .cancel:
            try c.encode("cancel", forKey: .type)
        case .reset:
            try c.encode("reset", forKey: .type)
        }
    }
}

// MARK: - Pure State Machine

public enum VoiceComposerMachine {
    private static let posixLocale = Locale(identifier: "en_US_POSIX")

    /// Ranks active (non-archived) agents deterministically:
    /// pinned (in order) -> recent (in order) -> entry -> Tuca -> case/diacritic-folded name -> id.
    public static func rankedRecipients(
        agents: [Agent],
        pinnedIds: [String] = [],
        recentAgentIds: [String] = [],
        selectedAgentId: String? = nil
    ) -> [VoiceRecipientCandidate] {
        var pinnedOrder: [String: Int] = [:]
        for (index, id) in pinnedIds.enumerated() where pinnedOrder[id] == nil {
            pinnedOrder[id] = index
        }

        var recentOrder: [String: Int] = [:]
        for (index, id) in recentAgentIds.enumerated() where recentOrder[id] == nil {
            recentOrder[id] = index
        }

        let active = agents.filter { !$0.archived }
        let sorted = active.sorted { lhs, rhs in
            let lPin = pinnedOrder[lhs.id]
            let rPin = pinnedOrder[rhs.id]
            if let lPin, let rPin { return lPin < rPin }
            if lPin != nil { return true }
            if rPin != nil { return false }

            let lRecent = recentOrder[lhs.id]
            let rRecent = recentOrder[rhs.id]
            if let lRecent, let rRecent { return lRecent < rRecent }
            if lRecent != nil { return true }
            if rRecent != nil { return false }

            if lhs.entry != rhs.entry { return lhs.entry && !rhs.entry }

            let lTuca = lhs.kind == "tuca"
            let rTuca = rhs.kind == "tuca"
            if lTuca != rTuca { return lTuca && !rTuca }

            let lName = foldForSort(lhs.name)
            let rName = foldForSort(rhs.name)
            if lName != rName { return lName < rName }
            return lhs.id < rhs.id
        }

        return sorted.map { agent in
            VoiceRecipientCandidate(
                agentId: agent.id,
                name: agent.name,
                handle: agent.handle,
                color: agent.color,
                customColor: agent.customColor,
                pinned: pinnedOrder[agent.id] != nil,
                recentRank: recentOrder[agent.id],
                entry: agent.entry,
                isTuca: agent.kind == "tuca",
                selected: selectedAgentId != nil && agent.id == selectedAgentId
            )
        }
    }

    /// Creates a fresh idle snapshot with ranked recipients.
    public static func initial(
        agents: [Agent] = [],
        pinnedIds: [String] = [],
        recentAgentIds: [String] = [],
        selectedAgentId: String? = nil
    ) -> VoiceComposerSnapshot {
        let activeIds = Set(agents.lazy.filter { !$0.archived }.map(\.id))
        let resolvedSelected = selectedAgentId.flatMap { activeIds.contains($0) ? $0 : nil }
        let candidates = rankedRecipients(
            agents: agents,
            pinnedIds: pinnedIds,
            recentAgentIds: recentAgentIds,
            selectedAgentId: resolvedSelected
        )
        return VoiceComposerSnapshot(
            phase: .idle,
            selectedAgentId: resolvedSelected,
            candidates: candidates
        )
    }

    /// Pure reducer for "Peça falando".
    public static func reduce(
        _ state: VoiceComposerSnapshot,
        _ event: VoiceComposerEvent,
        agents: [Agent],
        pinnedIds: [String] = [],
        recentAgentIds: [String] = []
    ) -> VoiceComposerSnapshot {
        let activeIds = Set(agents.lazy.filter { !$0.archived }.map(\.id))
        var next = state
        next.audioLevel = VoiceComposerSnapshot.clampLevel(next.audioLevel)

        switch event {
        case let .startListening(initialAgentId, initialText):
            let ranked = rankedRecipients(
                agents: agents,
                pinnedIds: pinnedIds,
                recentAgentIds: recentAgentIds,
                selectedAgentId: nil
            )
            let resolvedAgentId: String?
            let manualOverride: Bool
            if let initialAgentId, activeIds.contains(initialAgentId) {
                resolvedAgentId = initialAgentId
                manualOverride = true
            } else if let existing = next.selectedAgentId, activeIds.contains(existing) {
                resolvedAgentId = existing
                manualOverride = next.manualOverride
            } else {
                resolvedAgentId = ranked.first?.agentId
                manualOverride = false
            }
            let text = initialText ?? ""
            next.phase = .listening
            next.rawTranscript = text
            next.text = text
            next.selectedAgentId = resolvedAgentId
            next.suggestedAgentId = nil
            next.manualOverride = manualOverride
            next.audioLevel = 0
            next.speaking = false
            next.draftSaved = false
            next.pendingClientMessageId = nil
            next.errorMessage = nil
            next.returnPhase = nil

        case let .updateTranscript(raw, cleanedText, suggestedAgentId, isFinal):
            guard next.phase == .listening || next.phase == .recipientPicker else { break }
            next.rawTranscript = raw
            next.text = cleanedText ?? raw
            if let suggestedAgentId, activeIds.contains(suggestedAgentId) {
                next.suggestedAgentId = suggestedAgentId
                if !next.manualOverride {
                    next.selectedAgentId = suggestedAgentId
                }
            }
            // Human-in-the-loop invariant: finishing speech always stops at .review, never .sending.
            if isFinal && next.phase == .listening {
                next.phase = .review
                next.audioLevel = 0
                next.speaking = false
            }

        case let .updateAudioLevel(level, speaking):
            if next.phase == .listening {
                next.audioLevel = VoiceComposerSnapshot.clampLevel(level)
                next.speaking = speaking
            } else {
                next.audioLevel = 0
                next.speaking = false
            }

        case let .editText(text):
            guard next.phase != .sending && next.phase != .sent && next.phase != .queuedOffline else { break }
            next.text = text
            next.errorMessage = nil
            if next.phase == .listening || next.phase == .idle {
                next.phase = .review
                next.audioLevel = 0
                next.speaking = false
            }

        case .openRecipientPicker:
            guard next.phase == .listening || next.phase == .review else { break }
            next.returnPhase = next.phase
            next.phase = .recipientPicker
            next.audioLevel = 0
            next.speaking = false

        case .closeRecipientPicker:
            guard next.phase == .recipientPicker else { break }
            next.phase = next.returnPhase ?? (next.trimmedText.isEmpty ? .listening : .review)
            next.returnPhase = nil

        case let .selectRecipient(agentId):
            guard next.phase != .sending && next.phase != .sent && next.phase != .queuedOffline else { break }
            guard activeIds.contains(agentId) else { break }
            next.selectedAgentId = agentId
            next.manualOverride = true
            next.errorMessage = nil
            next.returnPhase = nil
            // Shared Swift/TS rule: return to .review when there is text, or .listening when empty.
            next.phase = next.trimmedText.isEmpty ? .listening : .review
            next.audioLevel = 0
            next.speaking = false

        case let .confirmSend(clientMessageId):
            // Double-tap & empty-send protection: only allow from .listening/.review with text and recipient.
            guard next.canSend else { break }
            next.phase = .sending
            next.pendingClientMessageId = clientMessageId
            next.errorMessage = nil
            next.audioLevel = 0
            next.speaking = false
            next.returnPhase = nil

        case .sendSucceeded:
            guard next.phase == .sending else { break }
            next.phase = .sent
            next.errorMessage = nil
            next.draftSaved = false

        case .sendQueuedOffline:
            guard next.phase == .sending else { break }
            next.phase = .queuedOffline
            next.errorMessage = nil
            next.draftSaved = false

        case let .sendFailed(message):
            guard next.phase == .sending else { break }
            next.phase = .review
            next.errorMessage = message

        case .cancel:
            guard next.phase != .sending && next.phase != .sent else { break }
            next.phase = .cancelled
            next.draftSaved = !next.trimmedText.isEmpty
            next.audioLevel = 0
            next.speaking = false
            next.returnPhase = nil

        case .reset:
            return initial(agents: agents, pinnedIds: pinnedIds, recentAgentIds: recentAgentIds)
        }

        // Ensure selectedAgentId never points at an archived/removed agent unless already sent.
        if let selected = next.selectedAgentId, !activeIds.contains(selected), next.phase != .sent, next.phase != .queuedOffline {
            next.selectedAgentId = nil
        }

        next.candidates = rankedRecipients(
            agents: agents,
            pinnedIds: pinnedIds,
            recentAgentIds: recentAgentIds,
            selectedAgentId: next.selectedAgentId
        )
        return next
    }

    private static func foldForSort(_ value: String) -> String {
        value.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: posixLocale)
    }
}

// MARK: - Pocket Activity (Live Activity / Dynamic Island / Android Live Notification)

public enum PocketActivityPhase: String, Codable, Hashable, Sendable, CaseIterable {
    case queued
    case working
    case waitingApproval
    case replied
    case failed
}

/// Lockscreen-safe snapshot for Live Activities and ongoing Android notifications.
public struct PocketActivityState: Codable, Hashable, Sendable {
    public let phase: PocketActivityPhase
    public let agentId: String
    public let agentName: String
    public let summary: String
    public let startedAtMs: Int64
    public let updatedAtMs: Int64
    public let approvalCount: Int
    public let highRiskApproval: Bool
    public let preview: String?

    public static let maxSummaryLength = 80
    public static let maxPreviewLength = 120

    public init(
        phase: PocketActivityPhase,
        agentId: String,
        agentName: String,
        summary: String,
        startedAtMs: Int64,
        updatedAtMs: Int64,
        approvalCount: Int = 0,
        highRiskApproval: Bool = false,
        preview: String? = nil
    ) {
        self.phase = phase
        self.agentId = agentId
        self.agentName = agentName
        self.summary = PocketActivitySanitizer.sanitizePreview(summary, maxLength: Self.maxSummaryLength)
        self.startedAtMs = startedAtMs
        self.updatedAtMs = updatedAtMs
        self.approvalCount = max(0, approvalCount)
        self.highRiskApproval = highRiskApproval
        self.preview = preview.map { PocketActivitySanitizer.sanitizePreview($0, maxLength: Self.maxPreviewLength) }
    }

    enum CodingKeys: String, CodingKey {
        case phase, agentId, agentName, summary, startedAtMs, updatedAtMs
        case approvalCount, highRiskApproval, preview
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let phase = (try? c.decodeIfPresent(PocketActivityPhase.self, forKey: .phase)) ?? .queued
        let agentId = (try? c.decodeIfPresent(String.self, forKey: .agentId)) ?? ""
        let agentName = (try? c.decodeIfPresent(String.self, forKey: .agentName)) ?? ""
        let summary = (try? c.decodeIfPresent(String.self, forKey: .summary)) ?? ""
        let startedAtMs = (try? c.decodeIfPresent(Int64.self, forKey: .startedAtMs)) ?? 0
        let updatedAtMs = (try? c.decodeIfPresent(Int64.self, forKey: .updatedAtMs)) ?? startedAtMs
        let approvalCount = (try? c.decodeIfPresent(Int.self, forKey: .approvalCount)) ?? 0
        let highRiskApproval = (try? c.decodeIfPresent(Bool.self, forKey: .highRiskApproval)) ?? false
        let preview = try? c.decodeIfPresent(String.self, forKey: .preview)
        self.init(
            phase: phase,
            agentId: agentId,
            agentName: agentName,
            summary: summary,
            startedAtMs: startedAtMs,
            updatedAtMs: updatedAtMs,
            approvalCount: approvalCount,
            highRiskApproval: highRiskApproval,
            preview: preview
        )
    }

    /// High-risk approvals must never expose one-tap destructive actions on a locked screen.
    public var allowsOneTapLockscreenAction: Bool {
        phase == .waitingApproval && !highRiskApproval && approvalCount > 0
    }
}

/// Sanitizes lockscreen text by stripping control/bidi characters, redacting secrets, and truncating safely.
public enum PocketActivitySanitizer {
    public static let redactionMarker = "[•••]"

    public static func sanitizePreview(_ raw: String, maxLength: Int = PocketActivityState.maxPreviewLength) -> String {
        guard maxLength > 0 else { return "" }

        var cleaned = String.UnicodeScalarView()
        cleaned.reserveCapacity(raw.unicodeScalars.count)
        for scalar in raw.unicodeScalars {
            let v = scalar.value
            if v == 0x0A || v == 0x0D || v == 0x09 {
                cleaned.append(" ")
            } else if v <= 0x1F || v == 0x7F {
                continue
            } else if (v >= 0x202A && v <= 0x202E)
                || (v >= 0x2066 && v <= 0x2069)
                || v == 0x200E || v == 0x200F || v == 0xFEFF
            {
                continue
            } else {
                cleaned.append(scalar)
            }
        }

        var text = String(cleaned)
        text = replaceRegex(text, pattern: #"\s+"#, template: " ")
        text = text.trimmingCharacters(in: .whitespacesAndNewlines)

        // Redact Bearer first so `Bearer <jwt>` collapses cleanly to `[•••]`.
        let redactions: [(String, String, NSRegularExpression.Options)] = [
            (#"\bBearer\s+[A-Za-z0-9._~+/-]{12,}=*"#, redactionMarker, [.caseInsensitive]),
            (#"eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}"#, redactionMarker, []),
            (#"\bsk_(?:live|test)_[A-Za-z0-9]{12,}"#, redactionMarker, []),
            (#"\bsk-[A-Za-z0-9_-]{12,}"#, redactionMarker, []),
            (#"\bgh[pousr]_[A-Za-z0-9]{16,}"#, redactionMarker, []),
            (#"\bAIza[0-9A-Za-z_-]{20,}"#, redactionMarker, []),
            (#"\bxox[baprs]-[A-Za-z0-9-]{12,}"#, redactionMarker, []),
            (#"\bp_[A-Za-z0-9_-]{20,}"#, redactionMarker, []),
            (#"\b([A-Za-z0-9_]*(?:cookie|token|code|secret|password|apikey|api_key|tucano))(\s*[=:]\s*)([^\s&;,"']{8,})"#, "$1$2\(redactionMarker)", [.caseInsensitive]),
        ]
        for (pattern, template, options) in redactions {
            text = replaceRegex(text, pattern: pattern, template: template, options: options)
        }

        return truncateScalars(text, maxLength: maxLength)
    }

    private static func replaceRegex(
        _ input: String,
        pattern: String,
        template: String,
        options: NSRegularExpression.Options = []
    ) -> String {
        guard let regex = try? NSRegularExpression(pattern: pattern, options: options) else {
            return input
        }
        let range = NSRange(input.startIndex..<input.endIndex, in: input)
        return regex.stringByReplacingMatches(in: input, options: [], range: range, withTemplate: template)
    }

    private static func truncateScalars(_ text: String, maxLength: Int) -> String {
        let scalars = Array(text.unicodeScalars)
        guard scalars.count > maxLength else { return text }
        if maxLength == 1 { return "…" }
        var prefix = String(String.UnicodeScalarView(scalars.prefix(maxLength - 1)))
        while let last = prefix.last, last.isWhitespace {
            prefix.removeLast()
        }
        return prefix + "…"
    }
}

/// Pure transitions for `PocketActivityState`.
public enum PocketActivityMachine {
    public static func queued(
        agentId: String,
        agentName: String,
        summary: String,
        nowMs: Int64
    ) -> PocketActivityState {
        PocketActivityState(
            phase: .queued,
            agentId: agentId,
            agentName: agentName,
            summary: summary,
            startedAtMs: nowMs,
            updatedAtMs: nowMs,
            approvalCount: 0,
            highRiskApproval: false,
            preview: nil
        )
    }

    public static func startWorking(
        _ state: PocketActivityState,
        summary: String? = nil,
        nowMs: Int64
    ) -> PocketActivityState {
        PocketActivityState(
            phase: .working,
            agentId: state.agentId,
            agentName: state.agentName,
            summary: summary ?? state.summary,
            startedAtMs: state.startedAtMs,
            updatedAtMs: nowMs,
            approvalCount: 0,
            highRiskApproval: false,
            preview: nil
        )
    }

    public static func waitForApproval(
        _ state: PocketActivityState,
        count: Int,
        highRisk: Bool,
        summary: String? = nil,
        nowMs: Int64
    ) -> PocketActivityState {
        PocketActivityState(
            phase: .waitingApproval,
            agentId: state.agentId,
            agentName: state.agentName,
            summary: summary ?? state.summary,
            startedAtMs: state.startedAtMs,
            updatedAtMs: nowMs,
            approvalCount: max(0, count),
            highRiskApproval: highRisk,
            preview: nil
        )
    }

    public static func finishWithReply(
        _ state: PocketActivityState,
        preview: String,
        summary: String? = nil,
        nowMs: Int64
    ) -> PocketActivityState {
        PocketActivityState(
            phase: .replied,
            agentId: state.agentId,
            agentName: state.agentName,
            summary: summary ?? state.summary,
            startedAtMs: state.startedAtMs,
            updatedAtMs: nowMs,
            approvalCount: 0,
            highRiskApproval: false,
            preview: preview
        )
    }

    public static func fail(
        _ state: PocketActivityState,
        reason: String,
        nowMs: Int64
    ) -> PocketActivityState {
        PocketActivityState(
            phase: .failed,
            agentId: state.agentId,
            agentName: state.agentName,
            summary: reason,
            startedAtMs: state.startedAtMs,
            updatedAtMs: nowMs,
            approvalCount: 0,
            highRiskApproval: false,
            preview: nil
        )
    }
}
