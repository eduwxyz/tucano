import Foundation

/// Available offline showcase scenarios for demonstrating "Peça falando" without real data.
public enum VoiceShowcaseScenarioId: String, Sendable, Equatable, Hashable, Codable, CaseIterable {
    case postDeSexta
    case trocarDestinatario
    case aprovacaoAltoRisco
}

/// Visual/interaction phase of a showcase frame.
public enum VoiceShowcaseStepPhase: String, Sendable, Equatable, Hashable, Codable, CaseIterable {
    case listening
    case matched
    case switched
    case review
    case sending
    case replied
    case approvalHold
}

/// Fictional agent used exclusively inside offline showcase mode.
public struct VoiceShowcaseAgent: Sendable, Equatable, Hashable, Codable {
    public let id: String
    public let name: String
    public let role: String
    public let accentHex: String
    public let handle: String
    public let isTuca: Bool

    public init(
        id: String,
        name: String,
        role: String,
        accentHex: String,
        handle: String,
        isTuca: Bool = false
    ) {
        self.id = id
        self.name = name
        self.role = role
        self.accentHex = accentHex
        self.handle = handle
        self.isTuca = isTuca
    }

    enum CodingKeys: String, CodingKey {
        case id
        case name
        case role
        case accentHex
        case handle
        case isTuca
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.id = try c.decodeIfPresent(String.self, forKey: .id) ?? ""
        self.name = try c.decodeIfPresent(String.self, forKey: .name) ?? ""
        self.role = try c.decodeIfPresent(String.self, forKey: .role) ?? ""
        self.accentHex = try c.decodeIfPresent(String.self, forKey: .accentHex) ?? "#D97706"
        self.handle = try c.decodeIfPresent(String.self, forKey: .handle) ?? ""
        self.isTuca = try c.decodeIfPresent(Bool.self, forKey: .isTuca) ?? false
    }
}

/// Single deterministic frame inside a demo scenario.
/// Security invariants are always enforced (`isDemoMode == true`, network/approval/persistence == false).
public struct VoiceShowcaseFrame: Sendable, Equatable, Hashable, Codable {
    public let index: Int
    public let phase: VoiceShowcaseStepPhase
    public let transcript: String
    public let audioLevel: Double
    public let selectedAgentId: String
    public let replyText: String?
    public let requiresHoldApproval: Bool
    public let isDemoMode: Bool
    public let allowNetworkSend: Bool
    public let allowRealApproval: Bool
    public let allowRealPersistence: Bool

    public init(
        index: Int,
        phase: VoiceShowcaseStepPhase,
        transcript: String,
        audioLevel: Double,
        selectedAgentId: String,
        replyText: String? = nil,
        requiresHoldApproval: Bool = false
    ) {
        self.index = index
        self.phase = phase
        self.transcript = transcript
        self.audioLevel = max(0.0, min(1.0, audioLevel))
        self.selectedAgentId = selectedAgentId
        self.replyText = replyText
        self.requiresHoldApproval = requiresHoldApproval
        self.isDemoMode = true
        self.allowNetworkSend = false
        self.allowRealApproval = false
        self.allowRealPersistence = false
    }

    enum CodingKeys: String, CodingKey {
        case index
        case phase
        case transcript
        case audioLevel
        case selectedAgentId
        case replyText
        case requiresHoldApproval
        case isDemoMode
        case allowNetworkSend
        case allowRealApproval
        case allowRealPersistence
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.index = try c.decodeIfPresent(Int.self, forKey: .index) ?? 0
        let rawPhase = try c.decodeIfPresent(String.self, forKey: .phase) ?? ""
        self.phase = VoiceShowcaseStepPhase(rawValue: rawPhase) ?? .listening
        self.transcript = try c.decodeIfPresent(String.self, forKey: .transcript) ?? ""
        let level = try c.decodeIfPresent(Double.self, forKey: .audioLevel) ?? 0.0
        self.audioLevel = max(0.0, min(1.0, level))
        self.selectedAgentId = try c.decodeIfPresent(String.self, forKey: .selectedAgentId) ?? "demo-tuca"
        self.replyText = try c.decodeIfPresent(String.self, forKey: .replyText)
        self.requiresHoldApproval = try c.decodeIfPresent(Bool.self, forKey: .requiresHoldApproval) ?? false
        // Inviolable safety invariants: showcase never sends, approves, or persists real data.
        self.isDemoMode = true
        self.allowNetworkSend = false
        self.allowRealApproval = false
        self.allowRealPersistence = false
    }
}

/// Snapshot of the showcase player at a clamped frame index.
public struct VoiceShowcaseState: Sendable, Equatable, Hashable, Codable {
    public let scenarioId: VoiceShowcaseScenarioId
    public let locale: VoiceAdvisorLocale
    public let currentIndex: Int
    public let totalSteps: Int
    public let frame: VoiceShowcaseFrame
    public let isFinished: Bool
    public let isDemoMode: Bool
    public let allowNetworkSend: Bool
    public let allowRealApproval: Bool
    public let allowRealPersistence: Bool

    public init(
        scenarioId: VoiceShowcaseScenarioId,
        locale: VoiceAdvisorLocale,
        currentIndex: Int,
        totalSteps: Int,
        frame: VoiceShowcaseFrame,
        isFinished: Bool
    ) {
        self.scenarioId = scenarioId
        self.locale = locale
        self.currentIndex = currentIndex
        self.totalSteps = totalSteps
        self.frame = frame
        self.isFinished = isFinished
        self.isDemoMode = true
        self.allowNetworkSend = false
        self.allowRealApproval = false
        self.allowRealPersistence = false
    }

    enum CodingKeys: String, CodingKey {
        case scenarioId
        case locale
        case currentIndex
        case totalSteps
        case frame
        case isFinished
        case isDemoMode
        case allowNetworkSend
        case allowRealApproval
        case allowRealPersistence
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let rawScenario = try c.decodeIfPresent(String.self, forKey: .scenarioId) ?? ""
        self.scenarioId = VoiceShowcaseScenarioId(rawValue: rawScenario) ?? .postDeSexta
        let rawLocale = try c.decodeIfPresent(String.self, forKey: .locale) ?? ""
        self.locale = VoiceAdvisorLocale(rawValue: rawLocale) ?? .ptBR
        self.currentIndex = try c.decodeIfPresent(Int.self, forKey: .currentIndex) ?? 0
        self.totalSteps = max(1, try c.decodeIfPresent(Int.self, forKey: .totalSteps) ?? 1)
        self.frame = try c.decodeIfPresent(VoiceShowcaseFrame.self, forKey: .frame)
            ?? VoiceShowcaseFrame(
                index: 0,
                phase: .listening,
                transcript: "",
                audioLevel: 0.0,
                selectedAgentId: "demo-tuca"
            )
        self.isFinished = try c.decodeIfPresent(Bool.self, forKey: .isFinished) ?? false
        // Inviolable safety invariants.
        self.isDemoMode = true
        self.allowNetworkSend = false
        self.allowRealApproval = false
        self.allowRealPersistence = false
    }
}

/// Pure, 100% offline deterministic engine for the "Peça falando" showcase/demo mode.
public enum VoiceShowcaseEngine {
    public static func roster(locale: VoiceAdvisorLocale = .ptBR) -> [VoiceShowcaseAgent] {
        let isEn = locale == .enUS
        return [
            VoiceShowcaseAgent(
                id: "demo-nina",
                name: "Nina",
                role: "Marketing",
                accentHex: "#E11D74",
                handle: "nina",
                isTuca: false
            ),
            VoiceShowcaseAgent(
                id: "demo-rafa",
                name: "Rafa",
                role: isEn ? "Product" : "Produto",
                accentHex: "#2563EB",
                handle: "rafa",
                isTuca: false
            ),
            VoiceShowcaseAgent(
                id: "demo-bia",
                name: "Bia",
                role: isEn ? "Finance" : "Financeiro",
                accentHex: "#059669",
                handle: "bia",
                isTuca: false
            ),
            VoiceShowcaseAgent(
                id: "demo-tuca",
                name: "Tuca",
                role: isEn ? "Assistant" : "Assistente",
                accentHex: "#D97706",
                handle: "tuca",
                isTuca: true
            )
        ]
    }

    public static func frames(
        for scenarioId: VoiceShowcaseScenarioId,
        locale: VoiceAdvisorLocale = .ptBR
    ) -> [VoiceShowcaseFrame] {
        let isEn = locale == .enUS
        switch scenarioId {
        case .postDeSexta:
            return [
                VoiceShowcaseFrame(
                    index: 0,
                    phase: .listening,
                    transcript: isEn ? "Nina, draft..." : "Nina, monta...",
                    audioLevel: 0.35,
                    selectedAgentId: "demo-tuca"
                ),
                VoiceShowcaseFrame(
                    index: 1,
                    phase: .matched,
                    transcript: isEn ? "Nina, draft Friday's launch post" : "Nina, monta o post de sexta do lançamento",
                    audioLevel: 0.78,
                    selectedAgentId: "demo-nina"
                ),
                VoiceShowcaseFrame(
                    index: 2,
                    phase: .review,
                    transcript: isEn
                        ? "Nina, draft Friday's launch post with a short hook and CTA"
                        : "Nina, monta o post de sexta do lançamento com gancho curto e CTA",
                    audioLevel: 0.12,
                    selectedAgentId: "demo-nina"
                ),
                VoiceShowcaseFrame(
                    index: 3,
                    phase: .sending,
                    transcript: isEn
                        ? "Nina, draft Friday's launch post with a short hook and CTA"
                        : "Nina, monta o post de sexta do lançamento com gancho curto e CTA",
                    audioLevel: 0.0,
                    selectedAgentId: "demo-nina"
                ),
                VoiceShowcaseFrame(
                    index: 4,
                    phase: .replied,
                    transcript: isEn
                        ? "Nina, draft Friday's launch post with a short hook and CTA"
                        : "Nina, monta o post de sexta do lançamento com gancho curto e CTA",
                    audioLevel: 0.0,
                    selectedAgentId: "demo-nina",
                    replyText: isEn
                        ? "Draft ready: \"Talk to your team from your pocket. Try voice mode this Friday.\""
                        : "Rascunho pronto: \"Fale com seu time direto do bolso. Teste o modo voz nesta sexta.\""
                )
            ]

        case .trocarDestinatario:
            return [
                VoiceShowcaseFrame(
                    index: 0,
                    phase: .listening,
                    transcript: isEn ? "Nina, check the..." : "Nina, vê a...",
                    audioLevel: 0.42,
                    selectedAgentId: "demo-tuca"
                ),
                VoiceShowcaseFrame(
                    index: 1,
                    phase: .matched,
                    transcript: isEn ? "Nina, check the roadmap priority" : "Nina, vê a prioridade do roadmap",
                    audioLevel: 0.74,
                    selectedAgentId: "demo-nina"
                ),
                VoiceShowcaseFrame(
                    index: 2,
                    phase: .switched,
                    transcript: isEn ? "Actually Rafa, check the roadmap priority" : "Na verdade Rafa, vê a prioridade do roadmap",
                    audioLevel: 0.86,
                    selectedAgentId: "demo-rafa"
                ),
                VoiceShowcaseFrame(
                    index: 3,
                    phase: .review,
                    transcript: isEn
                        ? "Actually Rafa, check the roadmap priority for mobile voice"
                        : "Na verdade Rafa, vê a prioridade do roadmap de voz no celular",
                    audioLevel: 0.08,
                    selectedAgentId: "demo-rafa"
                ),
                VoiceShowcaseFrame(
                    index: 4,
                    phase: .replied,
                    transcript: isEn
                        ? "Actually Rafa, check the roadmap priority for mobile voice"
                        : "Na verdade Rafa, vê a prioridade do roadmap de voz no celular",
                    audioLevel: 0.0,
                    selectedAgentId: "demo-rafa",
                    replyText: isEn
                        ? "Got it! Offline queue and quick agent switching are top priority for this sprint."
                        : "Anotado! Fila offline e troca rápida de agente são prioridade máxima desta sprint."
                )
            ]

        case .aprovacaoAltoRisco:
            return [
                VoiceShowcaseFrame(
                    index: 0,
                    phase: .listening,
                    transcript: isEn ? "Bia, release the..." : "Bia, libera o...",
                    audioLevel: 0.39,
                    selectedAgentId: "demo-tuca"
                ),
                VoiceShowcaseFrame(
                    index: 1,
                    phase: .matched,
                    transcript: isEn ? "Bia, release the supplier payment" : "Bia, libera o pagamento do fornecedor",
                    audioLevel: 0.81,
                    selectedAgentId: "demo-bia"
                ),
                VoiceShowcaseFrame(
                    index: 2,
                    phase: .review,
                    transcript: isEn
                        ? "Bia, release the supplier payment of $1,200 today"
                        : "Bia, libera o pagamento do fornecedor de R$ 1.200 hoje",
                    audioLevel: 0.05,
                    selectedAgentId: "demo-bia"
                ),
                VoiceShowcaseFrame(
                    index: 3,
                    phase: .approvalHold,
                    transcript: isEn
                        ? "Bia, release the supplier payment of $1,200 today"
                        : "Bia, libera o pagamento do fornecedor de R$ 1.200 hoje",
                    audioLevel: 0.0,
                    selectedAgentId: "demo-bia",
                    requiresHoldApproval: true
                ),
                VoiceShowcaseFrame(
                    index: 4,
                    phase: .replied,
                    transcript: isEn
                        ? "Bia, release the supplier payment of $1,200 today"
                        : "Bia, libera o pagamento do fornecedor de R$ 1.200 hoje",
                    audioLevel: 0.0,
                    selectedAgentId: "demo-bia",
                    replyText: isEn
                        ? "Demo confirmation complete: no real payment or server action was executed."
                        : "Confirmação de demonstração concluída: nenhum pagamento ou ação real foi executado."
                )
            ]
        }
    }

    public static func step(
        scenarioId: VoiceShowcaseScenarioId,
        index: Int,
        locale: VoiceAdvisorLocale = .ptBR
    ) -> VoiceShowcaseState {
        let scenarioFrames = frames(for: scenarioId, locale: locale)
        let total = scenarioFrames.count
        let clamped = max(0, min(total - 1, index))
        return VoiceShowcaseState(
            scenarioId: scenarioId,
            locale: locale,
            currentIndex: clamped,
            totalSteps: total,
            frame: scenarioFrames[clamped],
            isFinished: clamped >= total - 1
        )
    }

    public static func next(_ state: VoiceShowcaseState) -> VoiceShowcaseState {
        step(scenarioId: state.scenarioId, index: state.currentIndex + 1, locale: state.locale)
    }

    public static func reset(_ state: VoiceShowcaseState) -> VoiceShowcaseState {
        step(scenarioId: state.scenarioId, index: 0, locale: state.locale)
    }
}
