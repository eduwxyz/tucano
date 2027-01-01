import Foundation

/// Configuration for the deterministic voice level meter and hysteresis VAD.
public struct VoiceMeterConfig: Codable, Equatable, Sendable {
    public var floorDb: Double
    public var ceilingDb: Double
    public var attackMs: Double
    public var releaseMs: Double
    public var speechStartLevel: Double
    public var speechStopLevel: Double
    public var minSpeechMs: Double
    public var trailingSilenceMs: Double

    public static let `default` = VoiceMeterConfig()

    public init(
        floorDb: Double = -50.0,
        ceilingDb: Double = -6.0,
        attackMs: Double = 40.0,
        releaseMs: Double = 180.0,
        speechStartLevel: Double = 0.18,
        speechStopLevel: Double = 0.10,
        minSpeechMs: Double = 120.0,
        trailingSilenceMs: Double = 2000.0
    ) {
        self.floorDb = floorDb
        self.ceilingDb = ceilingDb
        self.attackMs = attackMs
        self.releaseMs = releaseMs
        self.speechStartLevel = speechStartLevel
        self.speechStopLevel = speechStopLevel
        self.minSpeechMs = minSpeechMs
        self.trailingSilenceMs = trailingSilenceMs
    }

    enum CodingKeys: String, CodingKey {
        case floorDb
        case ceilingDb
        case attackMs
        case releaseMs
        case speechStartLevel
        case speechStopLevel
        case minSpeechMs
        case trailingSilenceMs
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let d = Self.default
        self.floorDb = try c.decodeIfPresent(Double.self, forKey: .floorDb) ?? d.floorDb
        self.ceilingDb = try c.decodeIfPresent(Double.self, forKey: .ceilingDb) ?? d.ceilingDb
        self.attackMs = try c.decodeIfPresent(Double.self, forKey: .attackMs) ?? d.attackMs
        self.releaseMs = try c.decodeIfPresent(Double.self, forKey: .releaseMs) ?? d.releaseMs
        self.speechStartLevel = try c.decodeIfPresent(Double.self, forKey: .speechStartLevel) ?? d.speechStartLevel
        self.speechStopLevel = try c.decodeIfPresent(Double.self, forKey: .speechStopLevel) ?? d.speechStopLevel
        self.minSpeechMs = try c.decodeIfPresent(Double.self, forKey: .minSpeechMs) ?? d.minSpeechMs
        self.trailingSilenceMs = try c.decodeIfPresent(Double.self, forKey: .trailingSilenceMs) ?? d.trailingSilenceMs
    }
}

/// Hysteresis VAD state for one dictation session.
public enum VoiceActivityState: String, Codable, Equatable, Hashable, Sendable {
    case idle
    case speaking
    case trailingSilence
    case readyToSend
}

/// Immutable snapshot emitted on every meter tick (60/120 Hz friendly).
public struct VoiceMeterReading: Codable, Equatable, Sendable {
    public var rms: Double
    public var dbfs: Double
    public var rawLevel: Double
    public var level: Double
    public var speaking: Bool
    public var heardSpeech: Bool
    public var silenceMs: Double
    public var state: VoiceActivityState
    public var shouldAutoStop: Bool
    public var clipping: Bool

    public static let silent = VoiceMeterReading(
        rms: 0.0,
        dbfs: VoiceMeterConfig.default.floorDb,
        rawLevel: 0.0,
        level: 0.0,
        speaking: false,
        heardSpeech: false,
        silenceMs: 0.0,
        state: .idle,
        shouldAutoStop: false,
        clipping: false
    )

    public init(
        rms: Double = 0.0,
        dbfs: Double = VoiceMeterConfig.default.floorDb,
        rawLevel: Double = 0.0,
        level: Double = 0.0,
        speaking: Bool = false,
        heardSpeech: Bool = false,
        silenceMs: Double = 0.0,
        state: VoiceActivityState = .idle,
        shouldAutoStop: Bool = false,
        clipping: Bool = false
    ) {
        self.rms = rms
        self.dbfs = dbfs
        self.rawLevel = rawLevel
        self.level = level
        self.speaking = speaking
        self.heardSpeech = heardSpeech
        self.silenceMs = silenceMs
        self.state = state
        self.shouldAutoStop = shouldAutoStop
        self.clipping = clipping
    }

    enum CodingKeys: String, CodingKey {
        case rms
        case dbfs
        case rawLevel
        case level
        case speaking
        case heardSpeech
        case silenceMs
        case state
        case shouldAutoStop
        case clipping
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let d = Self.silent
        self.rms = try c.decodeIfPresent(Double.self, forKey: .rms) ?? d.rms
        self.dbfs = try c.decodeIfPresent(Double.self, forKey: .dbfs) ?? d.dbfs
        self.rawLevel = try c.decodeIfPresent(Double.self, forKey: .rawLevel) ?? d.rawLevel
        self.level = try c.decodeIfPresent(Double.self, forKey: .level) ?? d.level
        self.speaking = try c.decodeIfPresent(Bool.self, forKey: .speaking) ?? d.speaking
        self.heardSpeech = try c.decodeIfPresent(Bool.self, forKey: .heardSpeech) ?? d.heardSpeech
        self.silenceMs = try c.decodeIfPresent(Double.self, forKey: .silenceMs) ?? d.silenceMs
        self.state = try c.decodeIfPresent(VoiceActivityState.self, forKey: .state) ?? d.state
        self.shouldAutoStop = try c.decodeIfPresent(Bool.self, forKey: .shouldAutoStop) ?? d.shouldAutoStop
        self.clipping = try c.decodeIfPresent(Bool.self, forKey: .clipping) ?? d.clipping
    }
}

/// Deterministic, allocation-free voice meter with attack/release EMA smoothing and hysteresis VAD.
public struct VoiceMeter: Sendable, Equatable {
    public let config: VoiceMeterConfig
    public private(set) var level: Double = 0.0
    public private(set) var state: VoiceActivityState = .idle
    public private(set) var heardSpeech: Bool = false
    public private(set) var silenceMs: Double = 0.0
    public private(set) var activeSpeechMs: Double = 0.0
    public private(set) var reading: VoiceMeterReading

    public init(config: VoiceMeterConfig = .default) {
        self.config = config
        self.reading = Self.silentReading(floorDb: config.floorDb)
    }

    private static func silentReading(floorDb: Double) -> VoiceMeterReading {
        VoiceMeterReading(
            rms: 0.0,
            dbfs: floorDb,
            rawLevel: 0.0,
            level: 0.0,
            speaking: false,
            heardSpeech: false,
            silenceMs: 0.0,
            state: .idle,
            shouldAutoStop: false,
            clipping: false
        )
    }

    /// Root-mean-square amplitude for a PCM Float buffer without allocating. Ignores non-finite samples safely.
    public static func rms(of samples: UnsafeBufferPointer<Float>) -> Double {
        guard !samples.isEmpty else { return 0.0 }
        var sum = 0.0
        var count = 0
        for sample in samples {
            guard sample.isFinite else { continue }
            let value = Double(sample)
            sum += value * value
            count += 1
        }
        guard count > 0 else { return 0.0 }
        let value = (sum / Double(count)).squareRoot()
        return value.isFinite ? max(0.0, value) : 0.0
    }

    /// Root-mean-square amplitude for a PCM Float array. Ignores non-finite samples safely.
    public static func rms(of samples: [Float]) -> Double {
        samples.withUnsafeBufferPointer { rms(of: $0) }
    }

    /// Converts RMS amplitude to dBFS, clamped below at `floorDb`.
    public static func dbfs(fromRms rms: Double, floorDb: Double = -50.0) -> Double {
        guard rms.isFinite, rms > 0.0 else { return floorDb }
        return max(floorDb, 20.0 * log10(rms))
    }

    /// Linearly maps dBFS from `[floorDb, ceilingDb]` into `[0.0, 1.0]`.
    public static func normalize(dbfs: Double, floorDb: Double = -50.0, ceilingDb: Double = -6.0) -> Double {
        guard dbfs.isFinite, ceilingDb > floorDb else { return 0.0 }
        let raw = (dbfs - floorDb) / (ceilingDb - floorDb)
        return min(1.0, max(0.0, raw))
    }

    private static func smoothingAlpha(dtMs: Double, tauMs: Double) -> Double {
        guard dtMs.isFinite, dtMs > 0.0 else { return 0.0 }
        guard tauMs.isFinite, tauMs > 0.0 else { return 1.0 }
        return 1.0 - exp(-dtMs / tauMs)
    }

    /// Feeds one RMS reading and advances smoothing and VAD state by `dtMs`.
    @discardableResult
    public mutating func ingest(rms: Double, dtMs: Double) -> VoiceMeterReading {
        let safeRms = (rms.isFinite && rms > 0.0) ? rms : 0.0
        let safeDt = (dtMs.isFinite && dtMs > 0.0) ? dtMs : 0.0
        let dbfs = Self.dbfs(fromRms: safeRms, floorDb: config.floorDb)
        let rawLevel = Self.normalize(dbfs: dbfs, floorDb: config.floorDb, ceilingDb: config.ceilingDb)
        let tau = rawLevel >= level ? config.attackMs : config.releaseMs
        let alpha = Self.smoothingAlpha(dtMs: safeDt, tauMs: tau)
        level = min(1.0, max(0.0, level + alpha * (rawLevel - level)))
        let clipping = safeRms >= 0.95 || dbfs >= -0.5

        switch state {
        case .idle:
            if level >= config.speechStartLevel {
                activeSpeechMs += safeDt
                if activeSpeechMs >= config.minSpeechMs {
                    heardSpeech = true
                    silenceMs = 0.0
                    state = .speaking
                }
            } else if level < config.speechStopLevel {
                activeSpeechMs = 0.0
            }
        case .speaking:
            if level < config.speechStopLevel {
                silenceMs += safeDt
                state = silenceMs >= config.trailingSilenceMs ? .readyToSend : .trailingSilence
            } else {
                silenceMs = 0.0
            }
        case .trailingSilence:
            if level >= config.speechStartLevel {
                silenceMs = 0.0
                state = .speaking
            } else {
                silenceMs += safeDt
                if silenceMs >= config.trailingSilenceMs {
                    state = .readyToSend
                }
            }
        case .readyToSend:
            if level >= config.speechStartLevel {
                heardSpeech = true
                silenceMs = 0.0
                activeSpeechMs = 0.0
                state = .speaking
            }
        }

        let next = VoiceMeterReading(
            rms: safeRms,
            dbfs: dbfs,
            rawLevel: rawLevel,
            level: level,
            speaking: state == .speaking,
            heardSpeech: heardSpeech,
            silenceMs: silenceMs,
            state: state,
            shouldAutoStop: state == .readyToSend,
            clipping: clipping
        )
        reading = next
        return next
    }

    /// Feeds one PCM Float buffer without allocating and advances smoothing and VAD state by `dtMs`.
    @discardableResult
    public mutating func ingest(samples: UnsafeBufferPointer<Float>, dtMs: Double) -> VoiceMeterReading {
        ingest(rms: Self.rms(of: samples), dtMs: dtMs)
    }

    /// Feeds one PCM Float array and advances smoothing and VAD state by `dtMs`.
    @discardableResult
    public mutating func ingest(samples: [Float], dtMs: Double) -> VoiceMeterReading {
        ingest(rms: Self.rms(of: samples), dtMs: dtMs)
    }

    /// Clears smoothed level, timers, and VAD state back to `.idle`.
    public mutating func reset() {
        level = 0.0
        state = .idle
        heardSpeech = false
        silenceMs = 0.0
        activeSpeechMs = 0.0
        reading = Self.silentReading(floorDb: config.floorDb)
    }
}

/// Builds bounded, deduplicated `contextualStrings` hints for on-device speech recognition.
public enum VoiceSpeechHints {
    public static let productTerms: [String] = ["Tucano", "Tuca"]
    public static let commandHints: [String] = [
        "mandar pra",
        "pede pro",
        "fala pra",
        "send to",
        "ask",
        "cancelar",
        "enviar",
    ]

    private static let posixLocale = Locale(identifier: "en_US_POSIX")

    private static func clean(_ raw: String) -> String {
        raw.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
    }

    private static func dedupKey(_ value: String) -> String {
        value.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: posixLocale)
    }

    /// Extracts prioritized speech recognition hints from the active agent roster.
    public static func contextualStrings(
        agents: [Agent],
        aliases: [String: [String]] = [:],
        includeCommands: Bool = true,
        maxCount: Int = 100
    ) -> [String] {
        let limit = max(0, maxCount)
        guard limit > 0 else { return [] }

        let active = agents.filter { !$0.archived }
        var seen = Set<String>()
        var out: [String] = []
        out.reserveCapacity(min(limit, active.count * 3 + 10))

        func append(_ raw: String?) {
            guard out.count < limit, let raw else { return }
            let text = clean(raw)
            guard text.count >= 2, text.count <= 64 else { return }
            let key = dedupKey(text)
            guard seen.insert(key).inserted else { return }
            out.append(text)
        }

        // 1. Full names of active agents.
        for agent in active {
            append(agent.name)
        }

        // 2. First names for compound names (>= 3 chars).
        for agent in active {
            let parts = clean(agent.name).split(separator: " ")
            if parts.count >= 2, parts[0].count >= 3 {
                append(String(parts[0]))
            }
        }

        // 3. Handles without leading '@'.
        for agent in active {
            let stripped = agent.handle.drop(while: { $0 == "@" })
            append(String(stripped))
        }

        // 4. Aliases of active agents.
        for agent in active {
            if let list = aliases[agent.id] {
                for alias in list {
                    append(alias)
                }
            }
        }

        // 5. Sector names of active agents.
        for agent in active {
            append(agent.sectorName)
        }

        // 6. Product terms and short PT-BR/EN command phrases.
        if includeCommands {
            for term in productTerms {
                append(term)
            }
            for command in commandHints {
                append(command)
            }
        }

        return out
    }
}
