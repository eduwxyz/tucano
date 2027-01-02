import Foundation

public enum VoicePermissionStatus: String, Sendable, Equatable, Hashable, Codable {
    case authorized
    case denied
    case restricted
    case undetermined
}

public enum VoiceAudioRoute: String, Sendable, Equatable, Hashable, Codable {
    case builtIn
    case wiredHeadset
    case bluetooth
    case carPlay
    case speaker
}

public enum VoiceInterruptionReason: String, Sendable, Equatable, Hashable, Codable {
    case phoneCall
    case siri
    case alarm
    case otherApp
}

public enum VoiceSessionPhase: String, Sendable, Equatable, Hashable, Codable {
    case idle
    case capturing
    case pausedInterrupted
    case pausedRouteChange
    case fallbackTyping
    case rolloverRestarting
}

public struct VoiceSessionConfig: Sendable, Equatable, Hashable, Codable {
    public var maxSegmentMs: Int64
    public var silenceTimeoutMs: Int64

    public init(maxSegmentMs: Int64 = 55_000, silenceTimeoutMs: Int64 = 15_000) {
        self.maxSegmentMs = maxSegmentMs
        self.silenceTimeoutMs = silenceTimeoutMs
    }

    private enum CodingKeys: String, CodingKey {
        case maxSegmentMs
        case silenceTimeoutMs
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self.maxSegmentMs = try container.decodeIfPresent(Int64.self, forKey: .maxSegmentMs) ?? 55_000
        self.silenceTimeoutMs = try container.decodeIfPresent(Int64.self, forKey: .silenceTimeoutMs) ?? 15_000
    }
}

public struct VoiceAudioSessionState: Sendable, Equatable, Hashable, Codable {
    public var phase: VoiceSessionPhase
    public var micPermission: VoicePermissionStatus
    public var speechPermission: VoicePermissionStatus
    public var route: VoiceAudioRoute
    public var accumulatedText: String
    public var currentSegmentText: String
    public var composedText: String
    public var segmentStartedAtMs: Int64
    public var lastSpeechAtMs: Int64
    public var rolloverCount: Int
    public var needsSettings: Bool
    public var fallbackToKeyboard: Bool
    public var noticeCode: String?
    public var shouldAutoSend: Bool

    public init(
        phase: VoiceSessionPhase = .idle,
        micPermission: VoicePermissionStatus = .undetermined,
        speechPermission: VoicePermissionStatus = .undetermined,
        route: VoiceAudioRoute = .builtIn,
        accumulatedText: String = "",
        currentSegmentText: String = "",
        composedText: String? = nil,
        segmentStartedAtMs: Int64 = 0,
        lastSpeechAtMs: Int64 = 0,
        rolloverCount: Int = 0,
        needsSettings: Bool = false,
        fallbackToKeyboard: Bool = false,
        noticeCode: String? = nil,
        shouldAutoSend: Bool = false
    ) {
        self.phase = phase
        self.micPermission = micPermission
        self.speechPermission = speechPermission
        self.route = route
        self.accumulatedText = accumulatedText
        self.currentSegmentText = currentSegmentText
        self.composedText = composedText ?? VoiceAudioSessionPolicy.joinSegments(accumulatedText, currentSegmentText)
        self.segmentStartedAtMs = segmentStartedAtMs
        self.lastSpeechAtMs = lastSpeechAtMs
        self.rolloverCount = rolloverCount
        self.needsSettings = needsSettings
        self.fallbackToKeyboard = fallbackToKeyboard
        self.noticeCode = noticeCode
        self.shouldAutoSend = shouldAutoSend
    }

    private enum CodingKeys: String, CodingKey {
        case phase
        case micPermission
        case speechPermission
        case route
        case accumulatedText
        case currentSegmentText
        case composedText
        case segmentStartedAtMs
        case lastSpeechAtMs
        case rolloverCount
        case needsSettings
        case fallbackToKeyboard
        case noticeCode
        case shouldAutoSend
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let phase = try container.decodeIfPresent(VoiceSessionPhase.self, forKey: .phase) ?? .idle
        let mic = try container.decodeIfPresent(VoicePermissionStatus.self, forKey: .micPermission) ?? .undetermined
        let speech = try container.decodeIfPresent(VoicePermissionStatus.self, forKey: .speechPermission) ?? .undetermined
        let route = try container.decodeIfPresent(VoiceAudioRoute.self, forKey: .route) ?? .builtIn
        let accumulated = try container.decodeIfPresent(String.self, forKey: .accumulatedText) ?? ""
        let current = try container.decodeIfPresent(String.self, forKey: .currentSegmentText) ?? ""
        let composed = try container.decodeIfPresent(String.self, forKey: .composedText)
            ?? VoiceAudioSessionPolicy.joinSegments(accumulated, current)
        let segmentStartedAtMs = try container.decodeIfPresent(Int64.self, forKey: .segmentStartedAtMs) ?? 0
        let lastSpeechAtMs = try container.decodeIfPresent(Int64.self, forKey: .lastSpeechAtMs) ?? 0
        let rolloverCount = try container.decodeIfPresent(Int.self, forKey: .rolloverCount) ?? 0
        let needsSettings = try container.decodeIfPresent(Bool.self, forKey: .needsSettings) ?? false
        let fallbackToKeyboard = try container.decodeIfPresent(Bool.self, forKey: .fallbackToKeyboard) ?? false
        let noticeCode = try container.decodeIfPresent(String.self, forKey: .noticeCode)
        let shouldAutoSend = try container.decodeIfPresent(Bool.self, forKey: .shouldAutoSend) ?? false
        self.init(
            phase: phase,
            micPermission: mic,
            speechPermission: speech,
            route: route,
            accumulatedText: accumulated,
            currentSegmentText: current,
            composedText: composed,
            segmentStartedAtMs: segmentStartedAtMs,
            lastSpeechAtMs: lastSpeechAtMs,
            rolloverCount: rolloverCount,
            needsSettings: needsSettings,
            fallbackToKeyboard: fallbackToKeyboard,
            noticeCode: noticeCode,
            shouldAutoSend: shouldAutoSend
        )
    }
}

public enum VoiceAudioSessionEvent: Sendable, Equatable, Hashable, Codable {
    case startCapture(mic: VoicePermissionStatus, speech: VoicePermissionStatus, route: VoiceAudioRoute, nowMs: Int64)
    case transcriptUpdate(segmentText: String, nowMs: Int64)
    case interruptionBegan(reason: VoiceInterruptionReason, nowMs: Int64)
    case interruptionEnded(shouldResume: Bool, nowMs: Int64)
    case routeChanged(newRoute: VoiceAudioRoute, previousRemoved: Bool, nowMs: Int64)
    case tick(nowMs: Int64)
    case stop
    case reset

    private enum CodingKeys: String, CodingKey {
        case type
        case mic
        case speech
        case route
        case segmentText
        case reason
        case shouldResume
        case newRoute
        case previousRemoved
        case nowMs
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let type = try container.decode(String.self, forKey: .type)
        switch type {
        case "startCapture":
            let mic = try container.decodeIfPresent(VoicePermissionStatus.self, forKey: .mic) ?? .undetermined
            let speech = try container.decodeIfPresent(VoicePermissionStatus.self, forKey: .speech) ?? .undetermined
            let route = try container.decodeIfPresent(VoiceAudioRoute.self, forKey: .route) ?? .builtIn
            let nowMs = try container.decodeIfPresent(Int64.self, forKey: .nowMs) ?? 0
            self = .startCapture(mic: mic, speech: speech, route: route, nowMs: nowMs)
        case "transcriptUpdate":
            let segmentText = try container.decodeIfPresent(String.self, forKey: .segmentText) ?? ""
            let nowMs = try container.decodeIfPresent(Int64.self, forKey: .nowMs) ?? 0
            self = .transcriptUpdate(segmentText: segmentText, nowMs: nowMs)
        case "interruptionBegan":
            let reason = try container.decodeIfPresent(VoiceInterruptionReason.self, forKey: .reason) ?? .otherApp
            let nowMs = try container.decodeIfPresent(Int64.self, forKey: .nowMs) ?? 0
            self = .interruptionBegan(reason: reason, nowMs: nowMs)
        case "interruptionEnded":
            let shouldResume = try container.decodeIfPresent(Bool.self, forKey: .shouldResume) ?? false
            let nowMs = try container.decodeIfPresent(Int64.self, forKey: .nowMs) ?? 0
            self = .interruptionEnded(shouldResume: shouldResume, nowMs: nowMs)
        case "routeChanged":
            let newRoute = try container.decodeIfPresent(VoiceAudioRoute.self, forKey: .newRoute) ?? .builtIn
            let previousRemoved = try container.decodeIfPresent(Bool.self, forKey: .previousRemoved) ?? false
            let nowMs = try container.decodeIfPresent(Int64.self, forKey: .nowMs) ?? 0
            self = .routeChanged(newRoute: newRoute, previousRemoved: previousRemoved, nowMs: nowMs)
        case "tick":
            let nowMs = try container.decodeIfPresent(Int64.self, forKey: .nowMs) ?? 0
            self = .tick(nowMs: nowMs)
        case "stop":
            self = .stop
        case "reset":
            self = .reset
        default:
            throw DecodingError.dataCorruptedError(
                forKey: .type,
                in: container,
                debugDescription: "Unknown VoiceAudioSessionEvent type: \(type)"
            )
        }
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case let .startCapture(mic, speech, route, nowMs):
            try container.encode("startCapture", forKey: .type)
            try container.encode(mic, forKey: .mic)
            try container.encode(speech, forKey: .speech)
            try container.encode(route, forKey: .route)
            try container.encode(nowMs, forKey: .nowMs)
        case let .transcriptUpdate(segmentText, nowMs):
            try container.encode("transcriptUpdate", forKey: .type)
            try container.encode(segmentText, forKey: .segmentText)
            try container.encode(nowMs, forKey: .nowMs)
        case let .interruptionBegan(reason, nowMs):
            try container.encode("interruptionBegan", forKey: .type)
            try container.encode(reason, forKey: .reason)
            try container.encode(nowMs, forKey: .nowMs)
        case let .interruptionEnded(shouldResume, nowMs):
            try container.encode("interruptionEnded", forKey: .type)
            try container.encode(shouldResume, forKey: .shouldResume)
            try container.encode(nowMs, forKey: .nowMs)
        case let .routeChanged(newRoute, previousRemoved, nowMs):
            try container.encode("routeChanged", forKey: .type)
            try container.encode(newRoute, forKey: .newRoute)
            try container.encode(previousRemoved, forKey: .previousRemoved)
            try container.encode(nowMs, forKey: .nowMs)
        case let .tick(nowMs):
            try container.encode("tick", forKey: .type)
            try container.encode(nowMs, forKey: .nowMs)
        case .stop:
            try container.encode("stop", forKey: .type)
        case .reset:
            try container.encode("reset", forKey: .type)
        }
    }
}

/// Pure deterministic state machine for pocket voice-capture lifecycle.
/// Human-in-the-loop invariant: `shouldAutoSend` is always `false`.
public enum VoiceAudioSessionPolicy {
    public static func initial() -> VoiceAudioSessionState {
        VoiceAudioSessionState()
    }

    public static func reduce(
        state: VoiceAudioSessionState,
        event: VoiceAudioSessionEvent,
        config: VoiceSessionConfig = VoiceSessionConfig()
    ) -> VoiceAudioSessionState {
        var next = state
        switch event {
        case let .startCapture(mic, speech, route, nowMs):
            next.micPermission = mic
            next.speechPermission = speech
            next.route = route
            if mic == .denied || mic == .restricted || speech == .denied || speech == .restricted {
                let denied = mic == .denied || speech == .denied
                next.phase = .fallbackTyping
                next.fallbackToKeyboard = true
                next.needsSettings = denied
                next.noticeCode = denied ? "permission_denied" : "permission_restricted"
            } else if mic == .undetermined || speech == .undetermined {
                next.phase = .idle
                next.fallbackToKeyboard = false
                next.needsSettings = false
                next.noticeCode = "request_permission"
            } else {
                next.phase = .capturing
                next.fallbackToKeyboard = false
                next.needsSettings = false
                next.segmentStartedAtMs = nowMs
                next.lastSpeechAtMs = nowMs
                next.noticeCode = nil
            }

        case let .transcriptUpdate(segmentText, nowMs):
            guard next.phase == .capturing || next.phase == .rolloverRestarting else {
                next.shouldAutoSend = false
                return next
            }
            if segmentText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                next.shouldAutoSend = false
                return next
            }
            let deduped = stripOverlapPrefix(accumulated: next.accumulatedText, current: segmentText)
            next.currentSegmentText = deduped
            next.lastSpeechAtMs = nowMs

        case let .interruptionBegan(reason, _):
            if next.phase == .capturing || next.phase == .rolloverRestarting {
                next.accumulatedText = joinSegments(next.accumulatedText, next.currentSegmentText)
                next.currentSegmentText = ""
                next.phase = .pausedInterrupted
                next.noticeCode = "interrupted_\(reason.rawValue)"
            }

        case let .interruptionEnded(shouldResume, nowMs):
            guard next.phase == .pausedInterrupted else {
                next.shouldAutoSend = false
                return next
            }
            if shouldResume && next.micPermission == .authorized && next.speechPermission == .authorized {
                next.phase = .capturing
                next.currentSegmentText = ""
                next.segmentStartedAtMs = nowMs
                next.lastSpeechAtMs = nowMs
                next.noticeCode = "resumed_after_interruption"
            } else {
                next.phase = .pausedInterrupted
                next.noticeCode = "interruption_ended_manual_resume"
            }

        case let .routeChanged(newRoute, previousRemoved, _):
            next.route = newRoute
            if next.phase == .capturing || next.phase == .rolloverRestarting {
                if previousRemoved && (newRoute == .builtIn || newRoute == .speaker) {
                    next.accumulatedText = joinSegments(next.accumulatedText, next.currentSegmentText)
                    next.currentSegmentText = ""
                    next.phase = .pausedRouteChange
                    next.noticeCode = "audio_route_disconnected"
                } else if newRoute == .bluetooth || newRoute == .wiredHeadset || newRoute == .carPlay {
                    next.accumulatedText = joinSegments(next.accumulatedText, next.currentSegmentText)
                    next.currentSegmentText = ""
                    next.phase = .capturing
                    next.noticeCode = "audio_route_switched"
                }
            }

        case let .tick(nowMs):
            guard next.phase == .capturing else {
                next.shouldAutoSend = false
                return next
            }
            if nowMs - next.lastSpeechAtMs >= config.silenceTimeoutMs {
                next.accumulatedText = joinSegments(next.accumulatedText, next.currentSegmentText)
                next.currentSegmentText = ""
                next.phase = .idle
                next.noticeCode = "silence_timeout"
            } else if nowMs - next.segmentStartedAtMs >= config.maxSegmentMs {
                next.accumulatedText = joinSegments(next.accumulatedText, next.currentSegmentText)
                next.currentSegmentText = ""
                next.rolloverCount += 1
                next.segmentStartedAtMs = nowMs
                next.noticeCode = "segment_rollover"
            }

        case .stop:
            next.accumulatedText = joinSegments(next.accumulatedText, next.currentSegmentText)
            next.currentSegmentText = ""
            next.phase = .idle
            next.noticeCode = nil

        case .reset:
            return VoiceAudioSessionState()
        }

        next.composedText = joinSegments(next.accumulatedText, next.currentSegmentText)
        next.shouldAutoSend = false
        return next
    }

    public static func stripOverlapPrefix(accumulated: String, current: String) -> String {
        let curWords = tokenize(current)
        if curWords.isEmpty { return "" }
        let accWords = tokenize(accumulated)
        let overlap = overlapWordCount(accWords: accWords, curWords: curWords)
        if overlap == 0 {
            return curWords.joined(separator: " ")
        }
        return curWords.dropFirst(overlap).joined(separator: " ")
    }

    public static func joinSegments(_ accumulated: String, _ current: String) -> String {
        let accWords = tokenize(accumulated)
        let curWords = tokenize(current)
        if accWords.isEmpty { return curWords.joined(separator: " ") }
        if curWords.isEmpty { return accWords.joined(separator: " ") }
        let overlap = overlapWordCount(accWords: accWords, curWords: curWords)
        let merged = accWords + curWords.dropFirst(overlap)
        return merged.joined(separator: " ")
    }

    private static func tokenize(_ text: String) -> [String] {
        text
            .split(whereSeparator: { $0.isWhitespace })
            .map(String.init)
    }

    private static func overlapWordCount(accWords: [String], curWords: [String]) -> Int {
        let maxK = min(accWords.count, curWords.count)
        if maxK == 0 { return 0 }
        for k in stride(from: maxK, through: 1, by: -1) {
            var match = true
            for i in 0..<k {
                if accWords[accWords.count - k + i].lowercased() != curWords[i].lowercased() {
                    match = false
                    break
                }
            }
            if match { return k }
        }
        return 0
    }
}
