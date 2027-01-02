import Foundation

/// Shared locale selector for Tucano voice advisor, push privacy, and showcase modules.
public enum VoiceAdvisorLocale: String, Sendable, Equatable, Hashable, Codable, CaseIterable {
    case ptBR = "pt-BR"
    case enUS = "en-US"
}

/// Deterministic classification of a paired Tucano server endpoint.
public enum VoiceEndpointKind: String, Sendable, Equatable, Hashable, Codable, CaseIterable {
    case cloudHttps
    case homeLan
    case vpnTunnel
    case invalid
}

/// Current network transport reported by the device.
public enum VoiceNetworkTransport: String, Sendable, Equatable, Hashable, Codable, CaseIterable {
    case wifi
    case cellular
    case offline
}

/// Device Local Network permission status (iOS 14+ privacy gate for LAN discovery/access).
public enum VoiceLocalNetworkPermission: String, Sendable, Equatable, Hashable, Codable, CaseIterable {
    case granted
    case denied
    case unknown
}

/// TLS certificate pin verification state for self-hosted HomeLink servers.
public enum VoiceTlsPinState: String, Sendable, Equatable, Hashable, Codable, CaseIterable {
    case valid
    case mismatch
    case unpinned
}

/// Resulting connection decision for the voice experience.
public enum VoiceConnectionStatus: String, Sendable, Equatable, Hashable, Codable, CaseIterable {
    case ready
    case offlineQueueOnly
    case homeLanUnreachableOnCellular
    case localNetworkDenied
    case tlsPinMismatch
    case invalidEndpoint
}

/// Input facts evaluated by `VoiceConnectionAdvisor`.
public struct VoiceConnectionInput: Sendable, Equatable, Hashable, Codable {
    public let serverUrl: String
    public let transport: VoiceNetworkTransport
    public let localNetworkPermission: VoiceLocalNetworkPermission
    public let tlsPinState: VoiceTlsPinState
    public let requireTlsForRemote: Bool
    public let locale: VoiceAdvisorLocale

    public init(
        serverUrl: String,
        transport: VoiceNetworkTransport,
        localNetworkPermission: VoiceLocalNetworkPermission = .unknown,
        tlsPinState: VoiceTlsPinState = .unpinned,
        requireTlsForRemote: Bool = true,
        locale: VoiceAdvisorLocale = .ptBR
    ) {
        self.serverUrl = serverUrl
        self.transport = transport
        self.localNetworkPermission = localNetworkPermission
        self.tlsPinState = tlsPinState
        self.requireTlsForRemote = requireTlsForRemote
        self.locale = locale
    }

    enum CodingKeys: String, CodingKey {
        case serverUrl
        case transport
        case localNetworkPermission
        case tlsPinState
        case requireTlsForRemote
        case locale
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.serverUrl = try c.decodeIfPresent(String.self, forKey: .serverUrl) ?? ""
        self.transport = try c.decodeIfPresent(VoiceNetworkTransport.self, forKey: .transport) ?? .offline
        self.localNetworkPermission = try c.decodeIfPresent(VoiceLocalNetworkPermission.self, forKey: .localNetworkPermission) ?? .unknown
        self.tlsPinState = try c.decodeIfPresent(VoiceTlsPinState.self, forKey: .tlsPinState) ?? .unpinned
        self.requireTlsForRemote = try c.decodeIfPresent(Bool.self, forKey: .requireTlsForRemote) ?? true
        self.locale = try c.decodeIfPresent(VoiceAdvisorLocale.self, forKey: .locale) ?? .ptBR
    }
}

/// Deterministic advice returned by `VoiceConnectionAdvisor`.
public struct VoiceConnectionAdvice: Sendable, Equatable, Hashable, Codable {
    public let endpointKind: VoiceEndpointKind
    public let status: VoiceConnectionStatus
    public let shouldAttemptSocket: Bool
    public let shouldQueueLocally: Bool
    public let requiresRePair: Bool
    public let requiresSettingsAction: Bool
    public let message: String

    public init(
        endpointKind: VoiceEndpointKind,
        status: VoiceConnectionStatus,
        shouldAttemptSocket: Bool,
        shouldQueueLocally: Bool,
        requiresRePair: Bool,
        requiresSettingsAction: Bool,
        message: String
    ) {
        self.endpointKind = endpointKind
        self.status = status
        self.shouldAttemptSocket = shouldAttemptSocket
        self.shouldQueueLocally = shouldQueueLocally
        self.requiresRePair = requiresRePair
        self.requiresSettingsAction = requiresSettingsAction
        self.message = message
    }

    enum CodingKeys: String, CodingKey {
        case endpointKind
        case status
        case shouldAttemptSocket
        case shouldQueueLocally
        case requiresRePair
        case requiresSettingsAction
        case message
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.endpointKind = try c.decodeIfPresent(VoiceEndpointKind.self, forKey: .endpointKind) ?? .invalid
        self.status = try c.decodeIfPresent(VoiceConnectionStatus.self, forKey: .status) ?? .invalidEndpoint
        self.shouldAttemptSocket = try c.decodeIfPresent(Bool.self, forKey: .shouldAttemptSocket) ?? false
        self.shouldQueueLocally = try c.decodeIfPresent(Bool.self, forKey: .shouldQueueLocally) ?? false
        self.requiresRePair = try c.decodeIfPresent(Bool.self, forKey: .requiresRePair) ?? false
        self.requiresSettingsAction = try c.decodeIfPresent(Bool.self, forKey: .requiresSettingsAction) ?? false
        self.message = try c.decodeIfPresent(String.self, forKey: .message) ?? ""
    }
}

/// Pure, deterministic connectivity classifier and advisor for 4G vs HomeLink LAN vs VPN/Tunnel.
///
/// TLS rule for `vpnTunnel` (`100.64.0.0/10` and `*.ts.net`):
/// - `https://` is always accepted.
/// - `http://` is accepted only when `requireTlsForRemote == false`.
public enum VoiceConnectionAdvisor {
    public static func classifyEndpoint(_ rawUrl: String, requireTlsForRemote: Bool = true) -> VoiceEndpointKind {
        guard !rawUrl.isEmpty else { return .invalid }
        for scalar in rawUrl.unicodeScalars {
            if isForbiddenUrlScalar(scalar.value) { return .invalid }
        }

        guard let schemeRange = rawUrl.range(of: "://") else { return .invalid }
        let scheme = String(rawUrl[..<schemeRange.lowerBound]).lowercased()
        guard scheme == "http" || scheme == "https" else { return .invalid }

        let remainder = rawUrl[schemeRange.upperBound...]
        let authorityEnd = remainder.firstIndex(where: { $0 == "/" || $0 == "?" || $0 == "#" }) ?? remainder.endIndex
        let authority = String(remainder[..<authorityEnd])
        guard !authority.isEmpty else { return .invalid }
        // Reject userinfo (user:pass@ or user@) and backslash spoofing.
        guard !authority.contains("@"), !authority.contains("\\") else { return .invalid }

        let host: String
        let isBracketedIPv6: Bool

        if authority.hasPrefix("[") {
            guard let closeIndex = authority.firstIndex(of: "]") else { return .invalid }
            let insideStart = authority.index(after: authority.startIndex)
            let rawHost = String(authority[insideStart..<closeIndex]).lowercased()
            let afterBracket = authority[authority.index(after: closeIndex)...]
            if !afterBracket.isEmpty {
                guard afterBracket.hasPrefix(":") else { return .invalid }
                let portSlice = String(afterBracket.dropFirst())
                guard isValidPort(portSlice) else { return .invalid }
            }
            guard isValidIPv6Literal(rawHost) else { return .invalid }
            host = rawHost
            isBracketedIPv6 = true
        } else {
            guard !authority.contains("["), !authority.contains("]") else { return .invalid }
            let parts = authority.split(separator: ":", omittingEmptySubsequences: false)
            if parts.count > 2 { return .invalid }
            if parts.count == 2 {
                guard isValidPort(String(parts[1])) else { return .invalid }
            }
            var normalized = String(parts[0]).lowercased()
            if normalized.count > 1 && normalized.hasSuffix(".") {
                normalized.removeLast()
            }
            guard !normalized.isEmpty, !normalized.hasSuffix(".") else { return .invalid }
            host = normalized
            isBracketedIPv6 = false
        }

        if isBracketedIPv6 {
            if host == "::1" {
                return .homeLan
            }
            return (scheme == "https" || !requireTlsForRemote) ? .cloudHttps : .invalid
        }

        if host == "localhost" {
            return .homeLan
        }

        if host.hasSuffix(".local") {
            guard isValidHostname(host), host.count > ".local".count else { return .invalid }
            return .homeLan
        }

        // Strict IPv4 detection: 4 all-digit labels must satisfy 0...255 without leading zeros.
        let labels = host.split(separator: ".", omittingEmptySubsequences: false).map(String.init)
        if labels.count == 4 && labels.allSatisfy(isAsciiDigits) {
            guard let octets = parseStrictIPv4(labels) else { return .invalid }
            let a = octets.0
            let b = octets.1
            if a == 127 || a == 10 || (a == 172 && b >= 16 && b <= 31) || (a == 192 && b == 168) || (a == 169 && b == 254) {
                return .homeLan
            }
            if a == 100 && b >= 64 && b <= 127 {
                return (scheme == "https" || !requireTlsForRemote) ? .vpnTunnel : .invalid
            }
            if a == 0 {
                return .invalid
            }
            return (scheme == "https" || !requireTlsForRemote) ? .cloudHttps : .invalid
        }

        // Non-IPv4 hostnames must be valid RFC-style multi-label names with a non-numeric TLD.
        guard isValidHostname(host), labels.count >= 2 else { return .invalid }
        guard let lastLabel = labels.last, !isAsciiDigits(lastLabel) else { return .invalid }

        if host.hasSuffix(".ts.net") {
            // Require at least one label before ".ts.net" (labels >= 3).
            guard labels.count >= 3 else { return .invalid }
            return (scheme == "https" || !requireTlsForRemote) ? .vpnTunnel : .invalid
        }

        return (scheme == "https" || !requireTlsForRemote) ? .cloudHttps : .invalid
    }

    public static func advise(_ input: VoiceConnectionInput) -> VoiceConnectionAdvice {
        let kind = classifyEndpoint(input.serverUrl, requireTlsForRemote: input.requireTlsForRemote)
        let isEn = input.locale == .enUS

        if kind == .invalid {
            return VoiceConnectionAdvice(
                endpointKind: .invalid,
                status: .invalidEndpoint,
                shouldAttemptSocket: false,
                shouldQueueLocally: false,
                requiresRePair: true,
                requiresSettingsAction: false,
                message: isEn
                    ? "Invalid server address. Pair again using a valid HTTPS or local network link."
                    : "Endereço do servidor inválido. Pareie novamente com um link HTTPS válido ou da rede local."
            )
        }

        // Never bypass TLS certificate pin mismatch.
        if input.tlsPinState == .mismatch {
            return VoiceConnectionAdvice(
                endpointKind: kind,
                status: .tlsPinMismatch,
                shouldAttemptSocket: false,
                shouldQueueLocally: true,
                requiresRePair: true,
                requiresSettingsAction: false,
                message: isEn
                    ? "Server certificate does not match the paired pin. Connection blocked for safety; pair again."
                    : "Certificado do servidor diferente do pareado. Conexão bloqueada por segurança; pareie novamente."
            )
        }

        if input.transport == .offline {
            return VoiceConnectionAdvice(
                endpointKind: kind,
                status: .offlineQueueOnly,
                shouldAttemptSocket: false,
                shouldQueueLocally: true,
                requiresRePair: false,
                requiresSettingsAction: false,
                message: isEn
                    ? "Currently offline. Your messages stay queued locally until the network returns."
                    : "Sem conexão no momento. Suas mensagens ficam na fila local até a rede voltar."
            )
        }

        if kind == .homeLan && input.transport == .cellular {
            return VoiceConnectionAdvice(
                endpointKind: kind,
                status: .homeLanUnreachableOnCellular,
                shouldAttemptSocket: false,
                shouldQueueLocally: true,
                requiresRePair: false,
                requiresSettingsAction: false,
                message: isEn
                    ? "Local network address is unreachable on cellular. Messages stay queued until you join home Wi-Fi or use HTTPS/cloud."
                    : "Endereço da rede local não responde no 4G/5G. Suas mensagens ficam na fila até conectar ao Wi-Fi de casa ou usar HTTPS/nuvem."
            )
        }

        if kind == .homeLan && input.transport == .wifi && input.localNetworkPermission == .denied {
            return VoiceConnectionAdvice(
                endpointKind: kind,
                status: .localNetworkDenied,
                shouldAttemptSocket: false,
                shouldQueueLocally: true,
                requiresRePair: false,
                requiresSettingsAction: true,
                message: isEn
                    ? "Local Network permission denied. Allow access in device Settings to reach your home computer."
                    : "Permissão de Rede Local negada. Libere o acesso nos Ajustes do aparelho para falar com o computador de casa."
            )
        }

        return VoiceConnectionAdvice(
            endpointKind: kind,
            status: .ready,
            shouldAttemptSocket: true,
            shouldQueueLocally: false,
            requiresRePair: false,
            requiresSettingsAction: false,
            message: isEn
                ? "Connection ready for voice and messaging."
                : "Conexão pronta para envio e voz."
        )
    }

    /// Overflow-safe exponential backoff with deterministic 32-bit jitter (±15% when `jitterSeed != 0`).
    /// Passing `jitterSeed == 0` disables jitter and returns the exact clamped power-of-two delay.
    public static func reconnectDelayMs(
        attempt: Int,
        baseMs: Int64 = 1_000,
        maxMs: Int64 = 60_000,
        jitterSeed: UInt64 = 0
    ) -> Int64 {
        guard attempt > 0, baseMs > 0, maxMs > 0 else { return 0 }
        let clampedBase = min(baseMs, maxMs)
        let shift = min(attempt - 1, 30)
        let factor = Int64(1) << shift
        let rawDelay = clampedBase > (maxMs / factor) ? maxMs : (clampedBase * factor)

        if jitterSeed == 0 {
            return rawDelay
        }

        // Pure 32-bit integer mixing for exact Swift ↔ JS bit parity.
        let s32 = UInt32(truncatingIfNeeded: jitterSeed)
        let a32 = UInt32(truncatingIfNeeded: attempt)
        var x = s32 ^ (a32 &* 0x9E37_79B1)
        x ^= x >> 16
        x = x &* 0x7FEB_352D
        x ^= x >> 15
        x = x &* 0x846C_A68B
        x ^= x >> 16
        let bucket = Int64(x % 3001) - 1500 // [-1500, +1500] -> [-15%, +15%]
        let delta = (rawDelay * bucket) / 10_000
        let jittered = rawDelay + delta
        return max(0, min(maxMs, jittered))
    }

    // MARK: - Private helpers

    private static func isForbiddenUrlScalar(_ value: UInt32) -> Bool {
        if value <= 0x20 || value == 0x7F || value == 0xA0 || value == 0xFEFF || value == 0x200E || value == 0x200F || value == 0x3000 {
            return true
        }
        if value >= 0x2000 && value <= 0x200B { return true }
        if value >= 0x202A && value <= 0x202E { return true }
        if value >= 0x2066 && value <= 0x2069 { return true }
        return false
    }

    private static func isAsciiDigits(_ text: String) -> Bool {
        guard !text.isEmpty else { return false }
        for scalar in text.unicodeScalars {
            if scalar.value < 0x30 || scalar.value > 0x39 { return false }
        }
        return true
    }

    private static func isValidPort(_ text: String) -> Bool {
        guard !text.isEmpty, text.count <= 5, isAsciiDigits(text) else { return false }
        guard let value = Int(text) else { return false }
        return value >= 1 && value <= 65_535
    }

    private static func parseStrictIPv4(_ labels: [String]) -> (Int, Int, Int, Int)? {
        guard labels.count == 4 else { return nil }
        var octets: [Int] = []
        octets.reserveCapacity(4)
        for label in labels {
            guard isAsciiDigits(label), label.count <= 3 else { return nil }
            if label.count > 1 && label.hasPrefix("0") { return nil }
            guard let n = Int(label), n >= 0, n <= 255 else { return nil }
            octets.append(n)
        }
        return (octets[0], octets[1], octets[2], octets[3])
    }

    private static func isValidHostname(_ host: String) -> Bool {
        guard !host.isEmpty, host.count <= 253 else { return false }
        let labels = host.split(separator: ".", omittingEmptySubsequences: false)
        for label in labels {
            guard !label.isEmpty, label.count <= 63 else { return false }
            if label.hasPrefix("-") || label.hasSuffix("-") { return false }
            for scalar in label.unicodeScalars {
                let v = scalar.value
                let isLower = v >= 0x61 && v <= 0x7A
                let isDigit = v >= 0x30 && v <= 0x39
                let isHyphen = v == 0x2D
                if !(isLower || isDigit || isHyphen) { return false }
            }
        }
        return true
    }

    private static func isValidIPv6Literal(_ host: String) -> Bool {
        guard !host.isEmpty, host.contains(":"), !host.contains(":::") else { return false }
        for scalar in host.unicodeScalars {
            let v = scalar.value
            let isHex = (v >= 0x30 && v <= 0x39) || (v >= 0x61 && v <= 0x66)
            if !(isHex || v == 0x3A) { return false }
        }
        let doubleColonCount = host.components(separatedBy: "::").count - 1
        if doubleColonCount > 1 { return false }
        if doubleColonCount == 0 {
            let groups = host.split(separator: ":", omittingEmptySubsequences: false)
            guard groups.count == 8 else { return false }
            return groups.allSatisfy { !$0.isEmpty && $0.count <= 4 }
        }
        let sides = host.components(separatedBy: "::")
        let leftGroups = sides[0].isEmpty ? [] : sides[0].split(separator: ":", omittingEmptySubsequences: false)
        let rightGroups = sides[1].isEmpty ? [] : sides[1].split(separator: ":", omittingEmptySubsequences: false)
        guard leftGroups.count + rightGroups.count < 8 else { return false }
        return leftGroups.allSatisfy { !$0.isEmpty && $0.count <= 4 }
            && rightGroups.allSatisfy { !$0.isEmpty && $0.count <= 4 }
    }
}
