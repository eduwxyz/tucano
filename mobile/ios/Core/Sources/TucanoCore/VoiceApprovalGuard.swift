import Foundation

public enum VoiceRiskLevel: String, Codable, Equatable, Hashable, Sendable {
    case low
    case medium
    case highRisk
}

public enum VoiceConfirmationRequirement: String, Codable, Equatable, Hashable, Sendable {
    case previewAndTap
    case holdToApprove
    case holdAndBiometric
}

public struct VoiceActionRequest: Codable, Equatable, Hashable, Sendable {
    public var toolName: String?
    public var actionSummary: String
    public var serverClass: String?
    public var serverHighRisk: Bool
    public var approvalHash: String?
    public var originatedByVoice: Bool
    public var alwaysRequested: Bool

    public init(
        toolName: String? = nil,
        actionSummary: String = "",
        serverClass: String? = nil,
        serverHighRisk: Bool = false,
        approvalHash: String? = nil,
        originatedByVoice: Bool = true,
        alwaysRequested: Bool = false
    ) {
        self.toolName = toolName
        self.actionSummary = actionSummary
        self.serverClass = serverClass
        self.serverHighRisk = serverHighRisk
        self.approvalHash = approvalHash
        self.originatedByVoice = originatedByVoice
        self.alwaysRequested = alwaysRequested
    }

    public enum CodingKeys: String, CodingKey {
        case toolName, actionSummary, serverClass, serverHighRisk, approvalHash, originatedByVoice, alwaysRequested
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        toolName = try c.decodeIfPresent(String.self, forKey: .toolName)
        actionSummary = try c.decodeIfPresent(String.self, forKey: .actionSummary) ?? ""
        serverClass = try c.decodeIfPresent(String.self, forKey: .serverClass)
        serverHighRisk = try c.decodeIfPresent(Bool.self, forKey: .serverHighRisk) ?? false
        approvalHash = try c.decodeIfPresent(String.self, forKey: .approvalHash)
        originatedByVoice = try c.decodeIfPresent(Bool.self, forKey: .originatedByVoice) ?? true
        alwaysRequested = try c.decodeIfPresent(Bool.self, forKey: .alwaysRequested) ?? false
    }
}

public struct VoiceApprovalDecision: Codable, Equatable, Hashable, Sendable {
    public let risk: VoiceRiskLevel
    public let confirmation: VoiceConfirmationRequirement
    public let allowVoiceAutoApprove: Bool
    public let allowAlways: Bool
    public let requiresApprovalHash: Bool
    public let hasValidApprovalHash: Bool
    public let canProceed: Bool
    public let matchedSignals: [String]

    public init(
        risk: VoiceRiskLevel,
        confirmation: VoiceConfirmationRequirement,
        allowVoiceAutoApprove: Bool = false,
        allowAlways: Bool,
        requiresApprovalHash: Bool,
        hasValidApprovalHash: Bool,
        canProceed: Bool,
        matchedSignals: [String]
    ) {
        self.risk = risk
        self.confirmation = confirmation
        self.allowVoiceAutoApprove = allowVoiceAutoApprove
        self.allowAlways = allowAlways
        self.requiresApprovalHash = requiresApprovalHash
        self.hasValidApprovalHash = hasValidApprovalHash
        self.canProceed = canProceed
        self.matchedSignals = matchedSignals
    }

    public enum CodingKeys: String, CodingKey {
        case risk, confirmation, allowVoiceAutoApprove, allowAlways, requiresApprovalHash, hasValidApprovalHash, canProceed, matchedSignals
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        risk = try c.decodeIfPresent(VoiceRiskLevel.self, forKey: .risk) ?? .low
        confirmation = try c.decodeIfPresent(VoiceConfirmationRequirement.self, forKey: .confirmation) ?? .previewAndTap
        allowVoiceAutoApprove = try c.decodeIfPresent(Bool.self, forKey: .allowVoiceAutoApprove) ?? false
        allowAlways = try c.decodeIfPresent(Bool.self, forKey: .allowAlways) ?? false
        requiresApprovalHash = try c.decodeIfPresent(Bool.self, forKey: .requiresApprovalHash) ?? false
        hasValidApprovalHash = try c.decodeIfPresent(Bool.self, forKey: .hasValidApprovalHash) ?? false
        canProceed = try c.decodeIfPresent(Bool.self, forKey: .canProceed) ?? false
        matchedSignals = try c.decodeIfPresent([String].self, forKey: .matchedSignals) ?? []
    }
}

/// Security guard aligned with `src/shared/classify.ts` and `src/core/policy.ts`.
/// Voice is intent only: it never auto-approves actions and never grants "always allow".
public enum VoiceApprovalGuard {
    public static let allowVoiceAutoApprove: Bool = false
    public static let allowAlwaysFlagForVoice: Bool = false

    private static let highRiskTools: Set<String> = [
        "composio_remote_bash_tool",
        "composio_remote_workbench",
        "composio_proxy_execute",
        "node_approved",
        "node_bash",
        "shell",
        "exec",
        "eval",
    ]

    private static let highRiskWords: Set<String> = [
        "delete", "destroy", "drop", "revoke", "purge", "wipe", "rm",
        "force_push", "push", "merge", "deploy",
        "pay", "transfer", "charge", "refund", "wire", "pix",
        "pagar", "pagamento", "transferir", "excluir", "deletar", "apagar", "destruir", "revogar",
        "publicar_producao",
    ]

    private static let readWords: Set<String> = [
        "get", "list", "search", "read", "find", "fetch", "query", "describe", "show", "view", "count", "lookup", "retrieve",
        "listar", "buscar", "ler", "ver", "mostrar", "pesquisar", "consultar",
    ]

    private static let outboundWords: Set<String> = [
        "send", "publish", "post", "email", "reply", "forward", "invite", "share", "comment", "message", "remove",
        "enviar", "publicar", "postar", "compartilhar", "convidar", "encaminhar", "responder", "remover",
    ]

    private static let directOutboundWords: Set<String> = [
        "send", "publish", "remove", "enviar", "publicar", "remover",
    ]

    private static let makeWords: Set<String> = [
        "create", "add", "new", "write", "compose", "submit", "make", "save",
        "criar", "adicionar", "escrever", "salvar", "novo",
    ]

    private static let otherVerbs: Set<String> = [
        "update", "set", "edit", "modify", "patch", "put", "insert", "upsert", "upload", "download",
        "move", "mark", "label", "unlabel", "assign", "unassign", "rename", "archive", "unarchive",
        "close", "open", "reopen", "star", "unstar", "pin", "unpin", "react", "resolve", "complete",
        "toggle", "enable", "disable", "apply", "attach", "detach", "link", "unlink", "copy", "duplicate",
        "import", "export", "sync", "generate", "summarize", "translate", "format", "convert", "parse",
        "schedule", "cancel", "start", "stop", "run", "execute", "restore", "trash", "untrash", "mute",
        "unmute", "block", "unblock", "watch", "unwatch", "subscribe", "unsubscribe", "approve", "reject",
        "lock", "unlock", "join", "leave", "install", "uninstall", "render", "validate", "check", "test",
        "preview", "draft", "unshare", "rascunho",
    ]

    private static let prepositions: Set<String> = [
        "to", "for", "on", "in", "into", "from", "with", "by", "of", "at", "as", "via", "para", "com", "em", "no", "na",
    ]

    private static let outboundThings: [String: String] = [
        "replies": "reply", "posts": "post", "invites": "invite", "invitation": "invite",
        "invitations": "invite", "comments": "comment", "emails": "email", "messages": "message",
    ]

    public static func evaluate(_ req: VoiceActionRequest) -> VoiceApprovalDecision {
        var signals: Set<String> = []
        let normalizedTool = req.toolName?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let lowerTool = normalizedTool.lowercased()
        let baseTool = lowerTool.split(whereSeparator: { $0 == ":" || $0 == "/" }).last.map(String.init) ?? lowerTool
        let normalizedServerClass = req.serverClass?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

        let toolTokens = tokenize(normalizedTool)
        let summaryTokens = tokenize(req.actionSummary)
        let allTokens = toolTokens + summaryTokens
        let allBigrams = bigrams(toolTokens) + bigrams(summaryTokens)

        var isHighRisk = false
        if req.serverHighRisk {
            isHighRisk = true
            signals.insert("server:highRisk")
        }
        if !baseTool.isEmpty && (highRiskTools.contains(lowerTool) || highRiskTools.contains(baseTool)) {
            isHighRisk = true
            signals.insert("tool:\(baseTool)")
        }
        for w in allTokens where highRiskWords.contains(w) {
            isHighRisk = true
            signals.insert("signal:\(w)")
        }
        for bg in allBigrams where highRiskWords.contains(bg) {
            isHighRisk = true
            signals.insert("signal:\(bg)")
        }

        var isMedium = false
        if !isHighRisk {
            if normalizedServerClass == "sensitive" {
                isMedium = true
                signals.insert("server:sensitive")
            }
            if !toolTokens.isEmpty {
                for s in outboundSignals(tokens: toolTokens) {
                    isMedium = true
                    signals.insert("signal:\(s)")
                }
            }
            if !summaryTokens.isEmpty {
                for s in outboundSignals(tokens: summaryTokens) {
                    isMedium = true
                    signals.insert("signal:\(s)")
                }
            }
        }

        let risk: VoiceRiskLevel = isHighRisk ? .highRisk : (isMedium ? .medium : .low)
        let confirmation: VoiceConfirmationRequirement
        switch risk {
        case .highRisk: confirmation = .holdAndBiometric
        case .medium: confirmation = .holdToApprove
        case .low: confirmation = .previewAndTap
        }

        let requiresApprovalHash = (!normalizedTool.isEmpty && risk != .low) || normalizedServerClass == "sensitive" || req.serverHighRisk
        let hashValid: Bool
        if requiresApprovalHash {
            hashValid = isValidApprovalHash(req.approvalHash)
        } else if let h = req.approvalHash, !h.isEmpty {
            hashValid = isValidApprovalHash(h)
        } else {
            hashValid = true
        }
        let canProceed = !requiresApprovalHash || hashValid

        // Iron invariant: voice never auto-approves, and "always allow" is forbidden for voice or highRisk.
        let allowAlways = !req.originatedByVoice && risk != .highRisk

        return VoiceApprovalDecision(
            risk: risk,
            confirmation: confirmation,
            allowVoiceAutoApprove: false,
            allowAlways: allowAlways,
            requiresApprovalHash: requiresApprovalHash,
            hasValidApprovalHash: hashValid,
            canProceed: canProceed,
            matchedSignals: signals.sorted()
        )
    }

    public static func isValidApprovalHash(_ hash: String?) -> Bool {
        guard let hash, hash.count >= 16, hash.count <= 128 else { return false }
        for scalar in hash.unicodeScalars {
            let v = scalar.value
            let isDigit = v >= 0x30 && v <= 0x39
            let isUpperHex = v >= 0x41 && v <= 0x46
            let isLowerHex = v >= 0x61 && v <= 0x66
            if !(isDigit || isUpperHex || isLowerHex) {
                return false
            }
        }
        return true
    }

    private static func outboundSignals(tokens: [String]) -> [String] {
        // Explicit direct outbound verbs (send, publish, remove, enviar, publicar, remover) always trigger medium.
        var matched: [String] = []
        for t in tokens where directOutboundWords.contains(t) {
            matched.append(t)
        }
        if !matched.isEmpty {
            return matched
        }

        // Draft/rascunho actions without direct send/publish/remove stay local/low.
        if tokens.contains("draft") || tokens.contains("rascunho") {
            return []
        }

        // Find the action's primary verb (aligned with `src/shared/classify.ts`).
        guard let idx = tokens.firstIndex(where: {
            readWords.contains($0) || outboundWords.contains($0) || makeWords.contains($0) || otherVerbs.contains($0)
        }) else {
            return []
        }
        let verb = tokens[idx]
        if outboundWords.contains(verb) {
            let tail = tokens[(idx + 1)...]
            if tail.contains(where: { readWords.contains($0) }) {
                return []
            }
            return [verb]
        }
        if makeWords.contains(verb) {
            let span = Array(tokens[(idx + 1)...])
            let end = span.firstIndex(where: { prepositions.contains($0) }) ?? span.count
            if end > 0 {
                let rawMade = span[end - 1]
                let made = outboundThings[rawMade] ?? rawMade
                if outboundWords.contains(made) {
                    return [made]
                }
            }
        }
        return []
    }

    private static func bigrams(_ tokens: [String]) -> [String] {
        guard tokens.count >= 2 else { return [] }
        var out: [String] = []
        out.reserveCapacity(tokens.count - 1)
        for i in 0..<(tokens.count - 1) {
            out.append("\(tokens[i])_\(tokens[i + 1])")
        }
        return out
    }

    /// Splits camelCase/PascalCase, strips accents, lowercases, and splits on non-alphanumerics.
    private static func tokenize(_ input: String) -> [String] {
        guard !input.isEmpty else { return [] }
        var expanded = ""
        expanded.reserveCapacity(input.count + 8)
        let scalars = Array(input.unicodeScalars)
        for i in 0..<scalars.count {
            let s = scalars[i]
            if i > 0 {
                let prev = scalars[i - 1]
                let prevLowerOrDigit = (prev.value >= 0x61 && prev.value <= 0x7A) || (prev.value >= 0x30 && prev.value <= 0x39)
                let curUpper = s.value >= 0x41 && s.value <= 0x5A
                if prevLowerOrDigit && curUpper {
                    expanded.append("_")
                }
            }
            expanded.unicodeScalars.append(s)
        }
        let folded = expanded.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil)
        var tokens: [String] = []
        var current = ""
        for scalar in folded.unicodeScalars {
            let v = scalar.value
            let isAlnum = (v >= 0x61 && v <= 0x7A) || (v >= 0x30 && v <= 0x39)
            if isAlnum {
                current.unicodeScalars.append(scalar)
            } else if !current.isEmpty {
                tokens.append(current)
                current = ""
            }
        }
        if !current.isEmpty {
            tokens.append(current)
        }
        return tokens
    }
}
