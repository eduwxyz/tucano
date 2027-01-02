import Foundation

public enum VoiceCueEvent: String, CaseIterable, Sendable, Equatable, Hashable, Codable {
    case micOpened
    case listeningStarted
    case agentMatched
    case agentAmbiguous
    case agentSwitched
    case readyToSend
    case sent
    case queuedOffline
    case approvalRequired
    case interrupted
    case error
    case cancelled
}

public enum VoiceHapticPattern: String, Sendable, Equatable, Hashable, Codable {
    case none
    case lightTap
    case mediumTap
    case selectionTick
    case successDouble
    case warningPulse
    case errorTriple
}

public enum VoiceEarconId: String, Sendable, Equatable, Hashable, Codable {
    case none
    case chimeStart
    case chimeMatch
    case chimeReady
    case chimeSent
    case chimeQueued
    case chimeAttention
    case chimeCancel
    case chimeError
}

public enum VoiceAnnouncementPriority: String, Sendable, Equatable, Hashable, Codable {
    case polite
    case assertive
}

public struct VoiceFeedbackPreferences: Sendable, Equatable, Hashable, Codable {
    public var reduceMotion: Bool
    public var hapticsEnabled: Bool
    public var soundEnabled: Bool
    public var silentMode: Bool
    public var locale: VoiceLocale
    public var lockscreenSafe: Bool

    public init(
        reduceMotion: Bool = false,
        hapticsEnabled: Bool = true,
        soundEnabled: Bool = true,
        silentMode: Bool = false,
        locale: VoiceLocale = .ptBR,
        lockscreenSafe: Bool = false
    ) {
        self.reduceMotion = reduceMotion
        self.hapticsEnabled = hapticsEnabled
        self.soundEnabled = soundEnabled
        self.silentMode = silentMode
        self.locale = locale
        self.lockscreenSafe = lockscreenSafe
    }

    private enum CodingKeys: String, CodingKey {
        case reduceMotion
        case hapticsEnabled
        case soundEnabled
        case silentMode
        case locale
        case lockscreenSafe
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self.reduceMotion = try container.decodeIfPresent(Bool.self, forKey: .reduceMotion) ?? false
        self.hapticsEnabled = try container.decodeIfPresent(Bool.self, forKey: .hapticsEnabled) ?? true
        self.soundEnabled = try container.decodeIfPresent(Bool.self, forKey: .soundEnabled) ?? true
        self.silentMode = try container.decodeIfPresent(Bool.self, forKey: .silentMode) ?? false
        self.locale = try container.decodeIfPresent(VoiceLocale.self, forKey: .locale) ?? .ptBR
        self.lockscreenSafe = try container.decodeIfPresent(Bool.self, forKey: .lockscreenSafe) ?? false
    }
}

public struct VoiceCueContext: Sendable, Equatable, Hashable, Codable {
    public var agentName: String?
    public var candidateCount: Int?
    public var highRisk: Bool

    public init(agentName: String? = nil, candidateCount: Int? = nil, highRisk: Bool = false) {
        self.agentName = agentName
        self.candidateCount = candidateCount
        self.highRisk = highRisk
    }

    private enum CodingKeys: String, CodingKey {
        case agentName
        case candidateCount
        case highRisk
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self.agentName = try container.decodeIfPresent(String.self, forKey: .agentName)
        self.candidateCount = try container.decodeIfPresent(Int.self, forKey: .candidateCount)
        self.highRisk = try container.decodeIfPresent(Bool.self, forKey: .highRisk) ?? false
    }
}

public struct VoiceFeedbackPlan: Sendable, Equatable, Hashable, Codable {
    public var event: VoiceCueEvent
    public var haptic: VoiceHapticPattern
    public var earcon: VoiceEarconId
    public var announcement: String
    public var priority: VoiceAnnouncementPriority
    public var visualPulse: Bool

    public init(
        event: VoiceCueEvent,
        haptic: VoiceHapticPattern,
        earcon: VoiceEarconId,
        announcement: String,
        priority: VoiceAnnouncementPriority,
        visualPulse: Bool
    ) {
        self.event = event
        self.haptic = haptic
        self.earcon = earcon
        self.announcement = announcement
        self.priority = priority
        self.visualPulse = visualPulse
    }

    private enum CodingKeys: String, CodingKey {
        case event
        case haptic
        case earcon
        case announcement
        case priority
        case visualPulse
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self.event = try container.decode(VoiceCueEvent.self, forKey: .event)
        self.haptic = try container.decodeIfPresent(VoiceHapticPattern.self, forKey: .haptic) ?? .none
        self.earcon = try container.decodeIfPresent(VoiceEarconId.self, forKey: .earcon) ?? .none
        self.announcement = try container.decodeIfPresent(String.self, forKey: .announcement) ?? ""
        self.priority = try container.decodeIfPresent(VoiceAnnouncementPriority.self, forKey: .priority) ?? .polite
        self.visualPulse = try container.decodeIfPresent(Bool.self, forKey: .visualPulse) ?? false
    }
}

/// Deterministic catalog of Haptics, Earcons, and VoiceOver/TalkBack announcements for pocket use.
/// Discrete haptic patterns remain preserved under `reduceMotion` for tactile accessibility,
/// while `visualPulse` is always disabled when `reduceMotion` is true.
public enum VoiceFeedbackCue {
    private static let maxAgentNameScalars = 40

    public static func resolve(
        event: VoiceCueEvent,
        preferences: VoiceFeedbackPreferences = VoiceFeedbackPreferences(),
        context: VoiceCueContext = VoiceCueContext()
    ) -> VoiceFeedbackPlan {
        var haptic: VoiceHapticPattern
        var earcon: VoiceEarconId
        var priority: VoiceAnnouncementPriority
        var visualPulse: Bool

        switch event {
        case .micOpened:
            haptic = .lightTap
            earcon = .chimeStart
            priority = .polite
            visualPulse = true
        case .listeningStarted:
            haptic = .selectionTick
            earcon = .chimeStart
            priority = .polite
            visualPulse = true
        case .agentMatched:
            haptic = .selectionTick
            earcon = .chimeMatch
            priority = .polite
            visualPulse = true
        case .agentAmbiguous:
            haptic = .warningPulse
            earcon = .chimeAttention
            priority = .assertive
            visualPulse = true
        case .agentSwitched:
            haptic = .mediumTap
            earcon = .chimeMatch
            priority = .polite
            visualPulse = true
        case .readyToSend:
            haptic = .mediumTap
            earcon = .chimeReady
            priority = .polite
            visualPulse = true
        case .sent:
            haptic = .successDouble
            earcon = .chimeSent
            priority = .polite
            visualPulse = false
        case .queuedOffline:
            haptic = .lightTap
            earcon = .chimeQueued
            priority = .polite
            visualPulse = false
        case .approvalRequired:
            haptic = .warningPulse
            earcon = .chimeAttention
            priority = .assertive
            visualPulse = true
        case .interrupted:
            haptic = .warningPulse
            earcon = .chimeAttention
            priority = .assertive
            visualPulse = false
        case .error:
            haptic = .errorTriple
            earcon = .chimeError
            priority = .assertive
            visualPulse = false
        case .cancelled:
            haptic = .lightTap
            earcon = .chimeCancel
            priority = .polite
            visualPulse = false
        }

        if context.highRisk && (event == .readyToSend || event == .approvalRequired) {
            haptic = .warningPulse
            earcon = .chimeAttention
            priority = .assertive
        }

        if !preferences.hapticsEnabled {
            haptic = .none
        }
        if !preferences.soundEnabled || preferences.silentMode {
            earcon = .none
        }
        if preferences.reduceMotion {
            visualPulse = false
        }

        let announcement = makeAnnouncement(
            event: event,
            locale: preferences.locale,
            lockscreenSafe: preferences.lockscreenSafe,
            context: context
        )

        return VoiceFeedbackPlan(
            event: event,
            haptic: haptic,
            earcon: earcon,
            announcement: announcement,
            priority: priority,
            visualPulse: visualPulse
        )
    }

    public static func sanitizeAgentName(_ raw: String?, locale: VoiceLocale, lockscreenSafe: Bool) -> String? {
        guard let raw else { return nil }
        let stripped = VoiceSpeechSanitizer.stripControlAndBidi(raw)
        let redacted = VoiceSpeechSanitizer.redactSecrets(stripped, locale: locale)
        let collapsed = VoiceSpeechSanitizer.collapseWhitespace(redacted)
        if collapsed.isEmpty { return nil }
        let marker = VoiceSpeechSanitizer.secretReplacement(for: locale)
        if lockscreenSafe && collapsed.contains(marker) {
            return nil
        }
        if collapsed.unicodeScalars.count <= maxAgentNameScalars {
            return collapsed
        }
        return String(String.UnicodeScalarView(collapsed.unicodeScalars.prefix(maxAgentNameScalars)))
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private static func makeAnnouncement(
        event: VoiceCueEvent,
        locale: VoiceLocale,
        lockscreenSafe: Bool,
        context: VoiceCueContext
    ) -> String {
        let name = sanitizeAgentName(context.agentName, locale: locale, lockscreenSafe: lockscreenSafe)
        let count = context.candidateCount

        switch locale {
        case .ptBR:
            switch event {
            case .micOpened:
                return "Microfone aberto."
            case .listeningStarted:
                return "Ouvindo você."
            case .agentMatched:
                if let name { return "Agente \(name) selecionado." }
                return "Agente selecionado."
            case .agentAmbiguous:
                if let count, count > 1 { return "Encontrei \(count) agentes parecidos. Escolha qual." }
                return "Mais de um agente encontrado. Escolha qual."
            case .agentSwitched:
                if let name { return "Trocado para \(name)." }
                return "Agente trocado."
            case .readyToSend:
                if context.highRisk { return "Pronto para enviar ação sensível. Confirme." }
                if let name { return "Pronto para enviar para \(name)." }
                return "Pronto para enviar."
            case .sent:
                return "Mensagem enviada."
            case .queuedOffline:
                return "Sem conexão. Mensagem na fila."
            case .approvalRequired:
                if lockscreenSafe { return "Aprovação necessária no Tucano." }
                if let name { return "Aprovação necessária para \(name)." }
                return "Aprovação necessária no Tucano."
            case .interrupted:
                return "Gravação pausada por interrupção."
            case .error:
                return "Não foi possível concluir o comando de voz."
            case .cancelled:
                return "Cancelado."
            }

        case .enUS:
            switch event {
            case .micOpened:
                return "Microphone opened."
            case .listeningStarted:
                return "Listening."
            case .agentMatched:
                if let name { return "Agent \(name) selected." }
                return "Agent selected."
            case .agentAmbiguous:
                if let count, count > 1 { return "Found \(count) matching agents. Please choose one." }
                return "Multiple agents matched. Please choose one."
            case .agentSwitched:
                if let name { return "Switched to \(name)." }
                return "Agent switched."
            case .readyToSend:
                if context.highRisk { return "Ready to send sensitive action. Please confirm." }
                if let name { return "Ready to send to \(name)." }
                return "Ready to send."
            case .sent:
                return "Message sent."
            case .queuedOffline:
                return "Offline. Message queued."
            case .approvalRequired:
                if lockscreenSafe { return "Approval needed in Tucano." }
                if let name { return "Approval needed for \(name)." }
                return "Approval needed in Tucano."
            case .interrupted:
                return "Recording paused due to interruption."
            case .error:
                return "Could not complete voice command."
            case .cancelled:
                return "Cancelled."
            }
        }
    }
}
