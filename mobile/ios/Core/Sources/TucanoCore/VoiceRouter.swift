import Foundation

/// How a spoken transcript matched an agent.
public enum VoiceMatchKind: String, Codable, Hashable, Sendable {
    case exact
    case prefix
    case phonetic
    case fuzzy
    case fallback
}

/// An active agent ranked as a possible destination for a voice command.
public struct VoiceCandidate: Codable, Equatable, Hashable, Sendable {
    public let agentId: String
    public let name: String
    public let score: Double
    public let kind: VoiceMatchKind
    public let pinned: Bool
    public let recentRank: Int?
    public let entry: Bool
    public let isTuca: Bool

    public init(
        agentId: String,
        name: String,
        score: Double,
        kind: VoiceMatchKind,
        pinned: Bool,
        recentRank: Int?,
        entry: Bool,
        isTuca: Bool
    ) {
        self.agentId = agentId
        self.name = name
        self.score = score
        self.kind = kind
        self.pinned = pinned
        self.recentRank = recentRank
        self.entry = entry
        self.isTuca = isTuca
    }
}

/// Routing decision produced for a single voice transcript.
public struct VoiceRoute: Codable, Equatable, Hashable, Sendable {
    public let agentId: String?
    public let agentName: String?
    public let cleanedPrompt: String
    public let kind: VoiceMatchKind
    public let score: Double
    public let ambiguous: Bool
    public let matchedText: String?
    public let candidates: [VoiceCandidate]

    public init(
        agentId: String?,
        agentName: String?,
        cleanedPrompt: String,
        kind: VoiceMatchKind,
        score: Double,
        ambiguous: Bool,
        matchedText: String?,
        candidates: [VoiceCandidate]
    ) {
        self.agentId = agentId
        self.agentName = agentName
        self.cleanedPrompt = cleanedPrompt
        self.kind = kind
        self.score = score
        self.ambiguous = ambiguous
        self.matchedText = matchedText
        self.candidates = candidates
    }
}

/// Tie-breaking and alias context provided by the client app.
public struct VoiceRoutingContext: Codable, Equatable, Hashable, Sendable {
    public var pinnedIds: [String]
    public var recentAgentIds: [String]
    public var defaultAgentId: String?
    public var aliases: [String: [String]]

    enum CodingKeys: String, CodingKey {
        case pinnedIds
        case recentAgentIds
        case defaultAgentId
        case aliases
    }

    public init(
        pinnedIds: [String] = [],
        recentAgentIds: [String] = [],
        defaultAgentId: String? = nil,
        aliases: [String: [String]] = [:]
    ) {
        self.pinnedIds = pinnedIds
        self.recentAgentIds = recentAgentIds
        self.defaultAgentId = defaultAgentId
        self.aliases = aliases
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        pinnedIds = try c.decodeIfPresent([String].self, forKey: .pinnedIds) ?? []
        recentAgentIds = try c.decodeIfPresent([String].self, forKey: .recentAgentIds) ?? []
        defaultAgentId = try c.decodeIfPresent(String.self, forKey: .defaultAgentId)
        aliases = try c.decodeIfPresent([String: [String]].self, forKey: .aliases) ?? [:]
    }
}

/// Deterministic, sub-millisecond voice destination router shared in behavior with
/// `mobile/android/src/core/VoiceRouter.ts` and tested against `mobile/fixtures/voice-routing.json`.
public enum VoiceRouter {
    private static let exactScore: Double = 1.0
    private static let prefixScore: Double = 0.92
    private static let phoneticScore: Double = 0.86
    private static let fuzzyScore: Double = 0.84

    private static let greetings: Set<String> = [
        "oi", "ola", "ei", "eae", "opa", "hey", "hi", "hello",
    ]

    private static let prepositionalVerbsPT: Set<String> = [
        "pede", "peca", "fala", "fale", "manda", "mande", "diz", "diga",
        "avisa", "avise", "pergunta", "pergunte", "chama", "chame", "passa", "passe",
        "envia", "envie",
    ]

    private static let prepositionalVerbsEN: Set<String> = [
        "ask", "tell", "send", "have", "ping", "message", "email",
    ]

    private static let ptPrepositions: Set<String> = ["pra", "pro", "para"]
    private static let ptArticles: Set<String> = ["o", "a"]

    // Common PT-BR and EN words blocked from phonetic/fuzzy matching to prevent false positives.
    private static let stopwords: Set<String> = [
        // Critical anti-false-positive words
        "menina", "menino", "toca", "troca", "lia", "analisa", "analise", "ana-lisa",
        // PT-BR common words
        "para", "como", "onde", "quando", "porque", "mais", "menos", "tudo", "nada",
        "esta", "este", "essa", "esse", "aqui", "ali", "hoje", "amanha", "ontem",
        "sexta", "segunda", "terca", "quarta", "quinta", "sabado", "domingo",
        "agora", "depois", "antes", "muito", "pouco", "pode", "quer", "precisa",
        "tenho", "tinha", "fazer", "feito", "nova", "novo", "bom", "boa", "dia",
        "noite", "tarde", "ano", "uma", "uns", "umas", "com", "sem", "por", "que",
        "nao", "sim", "mas", "tambem", "fala", "manda", "pede", "peca", "escreve",
        "revisa", "abre", "fecha", "checa", "olha", "mostra", "cria", "gera",
        "salva", "apaga", "roda", "testa", "sobe", "envia", "ajuda", "faz",
        "oi", "ola", "ei", "eae", "opa", "pra", "pro", "pelo", "pela", "sobre",
        // EN common words
        "ask", "tell", "send", "write", "draft", "open", "check", "show", "help",
        "make", "take", "look", "find", "read", "work", "time", "post", "note",
        "file", "data", "logs", "with", "from", "that", "this", "what", "when",
        "your", "mine", "some", "more", "less", "just", "very", "good", "done",
        "also", "into", "over", "only", "will", "have", "been", "were", "they",
        "them", "then", "than", "each", "said", "says", "call", "talk", "give",
        "hey", "hi", "hello", "the", "and", "for", "but", "not", "you", "all",
    ]

    private struct Token {
        let raw: String
        let folded: String
        let start: Int
        let end: Int
        let commaBefore: Bool
        let punctuationAfter: Bool
        let isHandle: Bool
    }

    private struct AgentKey {
        let folded: String
        let words: [String]
        let phonetic: String
        let exact: Bool
    }

    private struct IndexedAgent {
        let agent: Agent
        let foldedName: String
        let pinned: Bool
        let recentRank: Int?
        let isTuca: Bool
        let keys: [AgentKey]
    }

    private struct Slot {
        let tokenStart: Int
        let endTokenMax: Int
        let stripStartScalar: Int
        let stripEndScalar: Int
        let isTrailing: Bool
        let allowFuzzyWithoutPunctuation: Bool
        let isHandle: Bool
        let maxWords: Int
    }

    private struct Hit {
        let agentIndex: Int
        let score: Double
        let kind: VoiceMatchKind
        let matchedText: String
        let cleanedPrompt: String
    }

    // MARK: - Public API

    /// Routes a spoken transcript to the best active agent, stripping only the vocative/routing wrapper.
    public static func route(
        _ transcript: String,
        agents: [Agent],
        context: VoiceRoutingContext = VoiceRoutingContext()
    ) -> VoiceRoute {
        let active = agents.filter { !$0.archived }
        let scalars = Array(transcript.unicodeScalars)
        let trimmedRaw = trimWhitespace(transcript)

        if active.isEmpty {
            return VoiceRoute(
                agentId: nil,
                agentName: nil,
                cleanedPrompt: trimmedRaw,
                kind: .fallback,
                score: 0,
                ambiguous: false,
                matchedText: nil,
                candidates: []
            )
        }

        let pinnedSet = Set(context.pinnedIds)
        var recentMap: [String: Int] = [:]
        for (idx, id) in context.recentAgentIds.enumerated() where recentMap[id] == nil {
            recentMap[id] = idx
        }

        let indexed: [IndexedAgent] = active.map { agent in
            IndexedAgent(
                agent: agent,
                foldedName: fold(agent.name),
                pinned: pinnedSet.contains(agent.id),
                recentRank: recentMap[agent.id],
                isTuca: agent.kind == "tuca",
                keys: buildKeys(for: agent, aliases: context.aliases[agent.id] ?? [])
            )
        }

        let tokens = tokenize(scalars)
        let hits = tokens.isEmpty ? [] : findBestHits(scalars: scalars, tokens: tokens, indexed: indexed)

        if !hits.isEmpty {
            let maxScore = hits.map(\.score).max() ?? 0
            let bestByAgent = deduplicateBestHits(hits)
            let orderedHits = bestByAgent.sorted { a, b in
                compareMatchHits(a, b, indexed: indexed)
            }
            let topHits = orderedHits.filter { abs($0.score - maxScore) < 0.0001 }
            let winner = orderedHits[0]
            let ambiguous = isAmbiguous(topHits: topHits, indexed: indexed)
            let winnerAgent = indexed[winner.agentIndex].agent

            var hitMap: [Int: Hit] = [:]
            for h in orderedHits { hitMap[h.agentIndex] = h }

            let candidates = buildCandidates(
                indexed: indexed,
                hitMap: hitMap,
                defaultAgentId: context.defaultAgentId
            )

            return VoiceRoute(
                agentId: winnerAgent.id,
                agentName: winnerAgent.name,
                cleanedPrompt: winner.cleanedPrompt,
                kind: winner.kind,
                score: winner.score,
                ambiguous: ambiguous,
                matchedText: winner.matchedText,
                candidates: candidates
            )
        }

        let candidates = buildCandidates(
            indexed: indexed,
            hitMap: [:],
            defaultAgentId: context.defaultAgentId
        )
        let fallback = candidates.first
        return VoiceRoute(
            agentId: fallback?.agentId,
            agentName: fallback?.name,
            cleanedPrompt: trimmedRaw,
            kind: .fallback,
            score: 0,
            ambiguous: false,
            matchedText: nil,
            candidates: candidates
        )
    }

    /// Generates deduplicated, deterministically sorted hints for `SFSpeechAudioBufferRecognitionRequest.contextualStrings`.
    public static func contextualStrings(
        for agents: [Agent],
        extraAliases: [String: [String]] = [:]
    ) -> [String] {
        var seen: [String: String] = [:]
        func add(_ raw: String?) {
            guard let raw else { return }
            let trimmed = trimWhitespace(raw)
            guard !trimmed.isEmpty else { return }
            let key = fold(trimmed)
            guard !key.isEmpty, seen[key] == nil else { return }
            seen[key] = trimmed
        }

        for agent in agents where !agent.archived {
            let fullName = trimWhitespace(agent.name)
            add(fullName)

            let nameParts = fullName.split(whereSeparator: { $0.isWhitespace })
            if nameParts.count >= 2 {
                let first = String(nameParts[0])
                if scalarCount(first) >= 3 {
                    add(first)
                }
            }

            let rawHandle = trimWhitespace(agent.handle)
            let bareHandle = rawHandle.hasPrefix("@") ? String(rawHandle.dropFirst()) : rawHandle
            if !bareHandle.isEmpty {
                add("@" + bareHandle)
                if scalarCount(bareHandle) >= 3 {
                    add(bareHandle)
                }
            }

            add(agent.sectorName)

            if let aliases = extraAliases[agent.id] {
                for alias in aliases {
                    add(alias)
                }
            }
        }

        return seen.keys.sorted().compactMap { seen[$0] }
    }

    // MARK: - Key Construction

    private static func buildKeys(for agent: Agent, aliases: [String]) -> [AgentKey] {
        var result: [AgentKey] = []
        var seen: Set<String> = []

        func push(_ raw: String, exact: Bool) {
            let cleaned = trimWhitespace(raw)
            let folded = fold(cleaned)
            let stripped = folded.hasPrefix("@") ? String(folded.dropFirst()) : folded
            guard !stripped.isEmpty else { return }
            let tag = "\(stripped)|\(exact ? "1" : "0")"
            guard seen.insert(tag).inserted else { return }
            let words = stripped.split(whereSeparator: { $0.isWhitespace }).map(String.init)
            result.append(AgentKey(
                folded: stripped,
                words: words,
                phonetic: phoneticKey(stripped),
                exact: exact
            ))
        }

        let bareHandle = trimWhitespace(agent.handle)
        if !bareHandle.isEmpty {
            push(bareHandle, exact: true)
        }

        let fullName = trimWhitespace(agent.name)
        if !fullName.isEmpty {
            push(fullName, exact: true)
            let parts = fullName.split(whereSeparator: { $0.isWhitespace }).map(String.init)
            if parts.count >= 2 && scalarCount(parts[0]) >= 2 {
                push(parts[0], exact: false)
            }
        }

        for alias in aliases {
            push(alias, exact: false)
        }

        return result
    }

    // MARK: - Slot Detection & Matching

    private static func findBestHits(
        scalars: [Unicode.Scalar],
        tokens: [Token],
        indexed: [IndexedAgent]
    ) -> [Hit] {
        // Check initial prepositional patterns first (e.g. "Pede pra Nina escrever...", "Fala pro Rafa que a Nina aprovou").
        if let prepSlot = detectInitialPrepositionalSlot(tokens: tokens) {
            let hits = matchSlot(prepSlot, scalars: scalars, tokens: tokens, indexed: indexed)
            if !hits.isEmpty { return hits }
        }

        // Check initial vocative (with or without greeting, e.g. "Nina, ...", "Oi Nina, ...", "Ei, Nina: ...").
        if let vocSlot = detectInitialVocativeSlot(tokens: tokens) {
            let hits = matchSlot(vocSlot, scalars: scalars, tokens: tokens, indexed: indexed)
            if !hits.isEmpty { return hits }
        }

        // Check trailing prepositional pattern (e.g. "... pra Nina", "... para o Rafa", "... to Rafa").
        if let trailPrepSlot = detectTrailingPrepositionalSlot(scalarCount: scalars.count, tokens: tokens) {
            let hits = matchSlot(trailPrepSlot, scalars: scalars, tokens: tokens, indexed: indexed)
            if !hits.isEmpty { return hits }
        }

        // Check trailing vocative ONLY when preceded by an explicit comma (e.g. "Write Friday's post, Nina").
        if let trailVocSlot = detectTrailingVocativeSlot(scalarCount: scalars.count, tokens: tokens) {
            let hits = matchSlot(trailVocSlot, scalars: scalars, tokens: tokens, indexed: indexed)
            if !hits.isEmpty { return hits }
        }

        return []
    }

    private static func detectInitialPrepositionalSlot(tokens: [Token]) -> Slot? {
        guard !tokens.isEmpty else { return nil }
        var idx = 0
        if greetings.contains(tokens[0].folded) && tokens.count > 1 {
            idx = 1
        }
        let first = tokens[idx].folded

        // PT-BR: "<verb> (pra|pro|para) (o|a)? <NAME>"
        if prepositionalVerbsPT.contains(first), idx + 1 < tokens.count {
            let prep = tokens[idx + 1].folded
            if ptPrepositions.contains(prep) {
                var nameIdx = idx + 2
                if nameIdx < tokens.count && ptArticles.contains(tokens[nameIdx].folded) {
                    nameIdx += 1
                }
                if nameIdx < tokens.count {
                    return Slot(
                        tokenStart: nameIdx,
                        endTokenMax: min(nameIdx + 2, tokens.count),
                        stripStartScalar: 0,
                        stripEndScalar: 0,
                        isTrailing: false,
                        allowFuzzyWithoutPunctuation: true,
                        isHandle: tokens[nameIdx].isHandle,
                        maxWords: 2
                    )
                }
            }
        }

        // PT-BR compact: "(pra|pro|para) (o|a)? <NAME>[,:] <rest>"
        if ptPrepositions.contains(first) {
            var nameIdx = idx + 1
            if nameIdx < tokens.count && ptArticles.contains(tokens[nameIdx].folded) {
                nameIdx += 1
            }
            if nameIdx < tokens.count {
                return Slot(
                    tokenStart: nameIdx,
                    endTokenMax: min(nameIdx + 2, tokens.count),
                    stripStartScalar: 0,
                    stripEndScalar: 0,
                    isTrailing: false,
                    allowFuzzyWithoutPunctuation: tokens[nameIdx].punctuationAfter,
                    isHandle: tokens[nameIdx].isHandle,
                    maxWords: 2
                )
            }
        }

        // EN: "(ask|tell|send|have|ping|message|email) (to)? <NAME>"
        if prepositionalVerbsEN.contains(first), idx + 1 < tokens.count {
            var nameIdx = idx + 1
            if tokens[nameIdx].folded == "to" {
                nameIdx += 1
            }
            if nameIdx < tokens.count {
                return Slot(
                    tokenStart: nameIdx,
                    endTokenMax: min(nameIdx + 2, tokens.count),
                    stripStartScalar: 0,
                    stripEndScalar: 0,
                    isTrailing: false,
                    allowFuzzyWithoutPunctuation: true,
                    isHandle: tokens[nameIdx].isHandle,
                    maxWords: 2
                )
            }
        }

        // EN compact: "to <NAME>[,:] <rest>"
        if first == "to", idx + 1 < tokens.count {
            let nameIdx = idx + 1
            return Slot(
                tokenStart: nameIdx,
                endTokenMax: min(nameIdx + 2, tokens.count),
                stripStartScalar: 0,
                stripEndScalar: 0,
                isTrailing: false,
                allowFuzzyWithoutPunctuation: tokens[nameIdx].punctuationAfter,
                isHandle: tokens[nameIdx].isHandle,
                maxWords: 2
            )
        }

        return nil
    }

    private static func detectInitialVocativeSlot(tokens: [Token]) -> Slot? {
        guard !tokens.isEmpty else { return nil }
        let hasGreeting = greetings.contains(tokens[0].folded) && tokens.count >= 2
        let start = hasGreeting ? 1 : 0
        let first = tokens[start]
        let marked = hasGreeting || first.punctuationAfter || first.commaBefore || first.isHandle || tokens.count == 1
        return Slot(
            tokenStart: start,
            endTokenMax: min(start + 2, tokens.count),
            stripStartScalar: 0,
            stripEndScalar: 0,
            isTrailing: false,
            allowFuzzyWithoutPunctuation: marked,
            isHandle: first.isHandle,
            maxWords: 2
        )
    }

    private static func detectTrailingPrepositionalSlot(scalarCount: Int, tokens: [Token]) -> Slot? {
        guard tokens.count >= 2 else { return nil }
        let lastIdx = tokens.count - 1

        // Check 1-word and 2-word trailing names after preposition
        for nameLen in [2, 1] {
            let nameStart = tokens.count - nameLen
            if nameStart <= 0 { continue }
            if nameLen == 2 && ptArticles.contains(tokens[nameStart].folded) { continue }

            // Check "<prep> <art>? <name>"
            if nameStart >= 2 && ptArticles.contains(tokens[nameStart - 1].folded) && ptPrepositions.contains(tokens[nameStart - 2].folded) {
                let prepStart = tokens[nameStart - 2].start
                return Slot(
                    tokenStart: nameStart,
                    endTokenMax: lastIdx + 1,
                    stripStartScalar: prepStart,
                    stripEndScalar: scalarCount,
                    isTrailing: true,
                    allowFuzzyWithoutPunctuation: true,
                    isHandle: tokens[nameStart].isHandle,
                    maxWords: nameLen
                )
            }
            if ptPrepositions.contains(tokens[nameStart - 1].folded) || tokens[nameStart - 1].folded == "to" {
                let prepStart = tokens[nameStart - 1].start
                return Slot(
                    tokenStart: nameStart,
                    endTokenMax: lastIdx + 1,
                    stripStartScalar: prepStart,
                    stripEndScalar: scalarCount,
                    isTrailing: true,
                    allowFuzzyWithoutPunctuation: true,
                    isHandle: tokens[nameStart].isHandle,
                    maxWords: nameLen
                )
            }
        }
        return nil
    }

    private static func detectTrailingVocativeSlot(scalarCount: Int, tokens: [Token]) -> Slot? {
        guard tokens.count >= 2 else { return nil }
        for nameLen in [2, 1] {
            let nameStart = tokens.count - nameLen
            if nameStart <= 0 { continue }
            if tokens[nameStart].commaBefore {
                return Slot(
                    tokenStart: nameStart,
                    endTokenMax: tokens.count,
                    stripStartScalar: tokens[nameStart].start,
                    stripEndScalar: scalarCount,
                    isTrailing: true,
                    allowFuzzyWithoutPunctuation: true,
                    isHandle: tokens[nameStart].isHandle,
                    maxWords: nameLen
                )
            }
        }
        return nil
    }

    private static func matchSlot(
        _ slot: Slot,
        scalars: [Unicode.Scalar],
        tokens: [Token],
        indexed: [IndexedAgent]
    ) -> [Hit] {
        // Try longest phrase first (2 words, then 1 word) so "João Pedro" beats "João".
        let maxLen = min(slot.maxWords, slot.endTokenMax - slot.tokenStart)
        guard maxLen >= 1 else { return [] }

        for wordCount in stride(from: maxLen, through: 1, by: -1) {
            let endIdx = slot.tokenStart + wordCount
            let sliceTokens = tokens[slot.tokenStart..<endIdx]
            let phraseFolded = sliceTokens.map { token -> String in
                token.isHandle && token.folded.hasPrefix("@") ? String(token.folded.dropFirst()) : token.folded
            }.joined(separator: " ")

            if phraseFolded.isEmpty { continue }

            let isSingleWord = wordCount == 1
            let singleToken = sliceTokens.first!
            let tokenHasPunct = singleToken.punctuationAfter || singleToken.commaBefore
            let allowPhoneticOrFuzzy = !isSingleWord
                || (!stopwords.contains(phraseFolded)
                    && scalarCount(phraseFolded) >= 3
                    && (slot.allowFuzzyWithoutPunctuation || tokenHasPunct))

            let matchedRaw = substring(scalars, start: sliceTokens.first!.start, end: sliceTokens.last!.end)
            let phrasePhonetic = phoneticKey(phraseFolded)
            let phraseLen = scalarCount(phraseFolded)
            var hits: [Hit] = []

            for (agentIdx, entry) in indexed.enumerated() {
                var bestScore: Double = 0
                var bestKind: VoiceMatchKind = .fallback

                for key in entry.keys {
                    // Stage 1: Exact match (full name or handle)
                    if key.exact && phraseFolded == key.folded {
                        if exactScore > bestScore {
                            bestScore = exactScore
                            bestKind = .exact
                        }
                        continue
                    }

                    // Stage 2: First name or alias match
                    if !key.exact && phraseFolded == key.folded {
                        if prefixScore > bestScore {
                            bestScore = prefixScore
                            bestKind = .prefix
                        }
                        continue
                    }

                    // Stage 3: Phonetic PT-BR/EN + calibrated Damerau-Levenshtein
                    guard allowPhoneticOrFuzzy else { continue }
                    guard key.words.count == wordCount else { continue }

                    let keyLen = scalarCount(key.folded)
                    if keyLen < 4 || phraseLen < 4 { continue }
                    let lenDiff = abs(phraseLen - keyLen)
                    let maxLenDiff = keyLen <= 5 ? 1 : 2
                    if lenDiff > maxLenDiff { continue }

                    // Phonetic match (exact phonetic key or 1-edit on longer phonetic keys)
                    if !phrasePhonetic.isEmpty && !key.phonetic.isEmpty {
                        if phrasePhonetic == key.phonetic {
                            if phoneticScore > bestScore {
                                bestScore = phoneticScore
                                bestKind = .phonetic
                            }
                            continue
                        }
                        if keyLen >= 5 && phraseLen >= 5 && damerauLevenshtein(phrasePhonetic, key.phonetic) == 1 {
                            if phoneticScore > bestScore {
                                bestScore = phoneticScore
                                bestKind = .phonetic
                            }
                            continue
                        }
                    }

                    // Calibrated Damerau-Levenshtein
                    let maxDist = keyLen >= 7 ? 2 : 1
                    let dist = damerauLevenshtein(phraseFolded, key.folded)
                    if dist > 0 && dist <= maxDist {
                        if fuzzyScore > bestScore {
                            bestScore = fuzzyScore
                            bestKind = .fuzzy
                        }
                    }
                }

                if bestScore > 0 {
                    let cleaned = stripVocative(
                        scalars: scalars,
                        tokens: tokens,
                        slot: slot,
                        nameEndToken: endIdx - 1
                    )
                    hits.append(Hit(
                        agentIndex: agentIdx,
                        score: bestScore,
                        kind: bestKind,
                        matchedText: matchedRaw,
                        cleanedPrompt: cleaned
                    ))
                }
            }

            if !hits.isEmpty {
                return hits
            }
        }

        return []
    }

    // MARK: - Conservative Strip

    private static func stripVocative(
        scalars: [Unicode.Scalar],
        tokens: [Token],
        slot: Slot,
        nameEndToken: Int
    ) -> String {
        if slot.isTrailing {
            var cutEnd = slot.stripStartScalar
            // Remove trailing comma / punctuation immediately before the vocative or preposition
            while cutEnd > 0 && isTrimOrTrailingPunct(scalars[cutEnd - 1]) {
                cutEnd -= 1
            }
            let head = substring(scalars, start: 0, end: cutEnd)
            let trimmed = trimResidualEdges(head)
            return isOnlyPunctuation(trimmed) ? "" : trimmed
        }

        // Initial vocative or prepositional: strip from start through end of name + residual punctuation
        var cutStart = tokens[nameEndToken].end
        let total = scalars.count

        // Consume whitespace and residual punctuation after the name (",", ":", "-", ";", "–", "—")
        while cutStart < total && isSeparatorAfterName(scalars[cutStart]) {
            cutStart += 1
        }

        // For English "Ask Nina to write..." strip the connecting "to" right after the name.
        if nameEndToken + 1 < tokens.count {
            let nextTok = tokens[nameEndToken + 1]
            let prevFolded = tokens[0].folded
            let leadEN = prepositionalVerbsEN.contains(prevFolded)
                || (greetings.contains(prevFolded) && tokens.count > 1 && prepositionalVerbsEN.contains(tokens[1].folded))
            if leadEN && nextTok.folded == "to" && nextTok.start <= cutStart + 1 {
                cutStart = nextTok.end
                while cutStart < total && isSeparatorAfterName(scalars[cutStart]) {
                    cutStart += 1
                }
            }
        }

        // If nothing remains after the name, return empty prompt while keeping the routed agent.
        let tail = substring(scalars, start: cutStart, end: total)
        let cleaned = trimLeadingWhitespaceAndResidual(tail)
        if cleaned.isEmpty || isOnlyPunctuation(cleaned) {
            return ""
        }
        return capitalizeFirst(cleaned)
    }

    // MARK: - Ranking & Ambiguity

    private static func deduplicateBestHits(_ hits: [Hit]) -> [Hit] {
        var best: [Int: Hit] = [:]
        for hit in hits {
            if let existing = best[hit.agentIndex] {
                if hit.score > existing.score {
                    best[hit.agentIndex] = hit
                }
            } else {
                best[hit.agentIndex] = hit
            }
        }
        return Array(best.values)
    }

    private static func compareMatchHits(_ a: Hit, _ b: Hit, indexed: [IndexedAgent]) -> Bool {
        if abs(a.score - b.score) > 0.0001 { return a.score > b.score }
        return compareMeta(indexed[a.agentIndex], indexed[b.agentIndex])
    }

    private static func compareMeta(_ a: IndexedAgent, _ b: IndexedAgent) -> Bool {
        if a.pinned != b.pinned { return a.pinned }
        switch (a.recentRank, b.recentRank) {
        case (let ar?, let br?): if ar != br { return ar < br }
        case (_?, nil): return true
        case (nil, _?): return false
        case (nil, nil): break
        }
        if a.agent.entry != b.agent.entry { return a.agent.entry }
        if a.isTuca != b.isTuca { return a.isTuca }
        if a.foldedName != b.foldedName { return a.foldedName < b.foldedName }
        return a.agent.id < b.agent.id
    }

    private static func isAmbiguous(topHits: [Hit], indexed: [IndexedAgent]) -> Bool {
        guard topHits.count >= 2 else { return false }
        let first = indexed[topHits[0].agentIndex]
        let second = indexed[topHits[1].agentIndex]
        if first.pinned != second.pinned { return false }
        if first.recentRank != second.recentRank { return false }
        if first.agent.entry != second.agent.entry { return false }
        if first.isTuca != second.isTuca { return false }
        return true
    }

    private static func buildCandidates(
        indexed: [IndexedAgent],
        hitMap: [Int: Hit],
        defaultAgentId: String?
    ) -> [VoiceCandidate] {
        let isFallback = hitMap.isEmpty
        let indices = Array(indexed.indices).sorted { i, j in
            let a = indexed[i]
            let b = indexed[j]
            if isFallback {
                let aDefault = a.agent.id == defaultAgentId
                let bDefault = b.agent.id == defaultAgentId
                if aDefault != bDefault { return aDefault }
                return compareMeta(a, b)
            }
            let ha = hitMap[i]
            let hb = hitMap[j]
            switch (ha, hb) {
            case (let x?, let y?):
                return compareMatchHits(x, y, indexed: indexed)
            case (_?, nil):
                return true
            case (nil, _?):
                return false
            case (nil, nil):
                return compareMeta(a, b)
            }
        }

        return indices.map { idx in
            let item = indexed[idx]
            let hit = hitMap[idx]
            return VoiceCandidate(
                agentId: item.agent.id,
                name: item.agent.name,
                score: hit?.score ?? 0,
                kind: hit?.kind ?? .fallback,
                pinned: item.pinned,
                recentRank: item.recentRank,
                entry: item.agent.entry,
                isTuca: item.isTuca
            )
        }
    }

    // MARK: - Tokenization & Text Helpers

    private static func tokenize(_ scalars: [Unicode.Scalar]) -> [Token] {
        var tokens: [Token] = []
        let n = scalars.count
        var i = 0
        var sawComma = false

        while i < n {
            let s = scalars[i]
            if isWhitespace(s) {
                i += 1
                continue
            }
            if s == "," {
                sawComma = true
                i += 1
                continue
            }
            if isStandalonePunct(s) {
                i += 1
                continue
            }

            let start = i
            while i < n {
                let ch = scalars[i]
                if isWhitespace(ch) || isStandalonePunct(ch) || ch == "," {
                    break
                }
                i += 1
            }
            // Trim trailing apostrophes or hyphens left directly attached to punctuation
            var end = i
            while end > start && (scalars[end - 1] == "-" || scalars[end - 1] == "'") {
                end -= 1
            }
            if end == start {
                continue
            }

            // Look ahead past spaces for punctuation directly after the token
            var j = end
            while j < n && isWhitespace(scalars[j]) { j += 1 }
            let punctAfter = j < n && (scalars[j] == "," || scalars[j] == ":" || scalars[j] == ";" || scalars[j] == "-" || scalars[j] == "–" || scalars[j] == "—" || scalars[j] == "!" || scalars[j] == "?")

            let raw = substring(scalars, start: start, end: end)
            let folded = fold(raw)
            tokens.append(Token(
                raw: raw,
                folded: folded,
                start: start,
                end: end,
                commaBefore: sawComma,
                punctuationAfter: punctAfter,
                isHandle: raw.hasPrefix("@")
            ))
            sawComma = false
        }

        return tokens
    }

    /// Lowercase text with Unicode combining marks stripped (matches `src/shared/fold-text.ts`).
    public static func fold(_ text: String) -> String {
        let decomposed = text.decomposedStringWithCanonicalMapping
        var out = String.UnicodeScalarView()
        out.reserveCapacity(decomposed.unicodeScalars.count)
        for s in decomposed.unicodeScalars {
            let cat = s.properties.generalCategory
            if cat == .nonspacingMark || cat == .spacingMark || cat == .enclosingMark {
                continue
            }
            out.append(s)
        }
        return String(out).lowercased()
    }

    /// PT-BR/EN phonetic normalization (linear, deterministic, zero regex).
    public static func phoneticKey(_ foldedText: String) -> String {
        let raw = Array(foldedText.unicodeScalars)
        var chars: [Character] = []
        chars.reserveCapacity(raw.count)

        var i = 0
        while i < raw.count {
            let s = raw[i]
            if isWhitespace(s) || s == "-" || s == "'" || s == "@" {
                i += 1
                continue
            }
            let c = Character(s)
            let next: Character? = i + 1 < raw.count ? Character(raw[i + 1]) : nil

            if c == "p" && next == "h" {
                chars.append("f")
                i += 2
                continue
            }
            if c == "c" && next == "h" {
                chars.append("x")
                i += 2
                continue
            }
            if c == "l" && next == "h" {
                chars.append("l")
                i += 2
                continue
            }
            if c == "n" && next == "h" {
                chars.append("n")
                i += 2
                continue
            }
            if c == "q" && next == "u" {
                let after = i + 2 < raw.count ? Character(raw[i + 2]) : nil
                chars.append("k")
                if after == "e" || after == "i" {
                    i += 2
                } else {
                    chars.append("w")
                    i += 2
                }
                continue
            }
            if c == "g" && next == "u" {
                let after = i + 2 < raw.count ? Character(raw[i + 2]) : nil
                chars.append("g")
                if after == "e" || after == "i" {
                    i += 2
                } else {
                    chars.append("u")
                    i += 2
                }
                continue
            }
            if c == "h" {
                i += 1
                continue
            }
            if c == "c" {
                chars.append((next == "e" || next == "i") ? "s" : "k")
                i += 1
                continue
            }
            if c == "z" {
                chars.append("s")
                i += 1
                continue
            }
            if c == "y" {
                chars.append("i")
                i += 1
                continue
            }
            if c == "w" {
                chars.append("v")
                i += 1
                continue
            }
            // In PT-BR, final "l" vocalizes like "u" (e.g. Rafael <-> Rafaeu).
            if c == "l" && (next == nil || next == " ") {
                chars.append("u")
                i += 1
                continue
            }

            chars.append(c)
            i += 1
        }

        // Collapse consecutive duplicates (e.g. ss -> s, ll -> l, nn -> n).
        var collapsed = ""
        collapsed.reserveCapacity(chars.count)
        var last: Character?
        for c in chars {
            if c != last {
                collapsed.append(c)
                last = c
            }
        }
        return collapsed
    }

    /// Optimal string alignment (restricted Damerau-Levenshtein) distance.
    public static func damerauLevenshtein(_ a: String, _ b: String) -> Int {
        let sa = Array(a.unicodeScalars)
        let sb = Array(b.unicodeScalars)
        let m = sa.count
        let n = sb.count
        if m == 0 { return n }
        if n == 0 { return m }

        var dp = Array(repeating: Array(repeating: 0, count: n + 1), count: m + 1)
        for i in 0...m { dp[i][0] = i }
        for j in 0...n { dp[0][j] = j }

        for i in 1...m {
            for j in 1...n {
                let cost = sa[i - 1] == sb[j - 1] ? 0 : 1
                var best = min(
                    dp[i - 1][j] + 1,
                    dp[i][j - 1] + 1,
                    dp[i - 1][j - 1] + cost
                )
                if i > 1 && j > 1 && sa[i - 1] == sb[j - 2] && sa[i - 2] == sb[j - 1] {
                    best = min(best, dp[i - 2][j - 2] + 1)
                }
                dp[i][j] = best
            }
        }
        return dp[m][n]
    }

    private static func isWhitespace(_ s: Unicode.Scalar) -> Bool {
        s.properties.isWhitespace
    }

    private static func isStandalonePunct(_ s: Unicode.Scalar) -> Bool {
        switch s {
        case ":", ";", ".", "!", "?", "(", ")", "[", "]", "\"", "“", "”", "—", "–":
            return true
        default:
            return false
        }
    }

    private static func isSeparatorAfterName(_ s: Unicode.Scalar) -> Bool {
        if isWhitespace(s) { return true }
        switch s {
        case ",", ":", "-", "–", "—", ";", ".", "!", "?":
            return true
        default:
            return false
        }
    }

    private static func isTrimOrTrailingPunct(_ s: Unicode.Scalar) -> Bool {
        if isWhitespace(s) { return true }
        switch s {
        case ",", ":", "-", "–", "—", ";":
            return true
        default:
            return false
        }
    }

    private static func isOnlyPunctuation(_ text: String) -> Bool {
        for s in text.unicodeScalars {
            if !isSeparatorAfterName(s) { return false }
        }
        return true
    }

    private static func trimWhitespace(_ text: String) -> String {
        let scalars = Array(text.unicodeScalars)
        var start = 0
        var end = scalars.count
        while start < end && isWhitespace(scalars[start]) { start += 1 }
        while end > start && isWhitespace(scalars[end - 1]) { end -= 1 }
        return substring(scalars, start: start, end: end)
    }

    private static func trimLeadingWhitespaceAndResidual(_ text: String) -> String {
        let scalars = Array(text.unicodeScalars)
        var start = 0
        var end = scalars.count
        while start < end && isSeparatorAfterName(scalars[start]) { start += 1 }
        while end > start && isWhitespace(scalars[end - 1]) { end -= 1 }
        return substring(scalars, start: start, end: end)
    }

    private static func trimResidualEdges(_ text: String) -> String {
        let scalars = Array(text.unicodeScalars)
        var start = 0
        var end = scalars.count
        while start < end && isWhitespace(scalars[start]) { start += 1 }
        while end > start && isTrimOrTrailingPunct(scalars[end - 1]) { end -= 1 }
        return substring(scalars, start: start, end: end)
    }

    private static func capitalizeFirst(_ text: String) -> String {
        guard let first = text.unicodeScalars.first else { return text }
        let rest = String.UnicodeScalarView(text.unicodeScalars.dropFirst())
        return String(first).uppercased() + String(rest)
    }

    private static func substring(_ scalars: [Unicode.Scalar], start: Int, end: Int) -> String {
        guard start < end else { return "" }
        return String(String.UnicodeScalarView(scalars[start..<end]))
    }

    private static func scalarCount(_ text: String) -> Int {
        text.unicodeScalars.count
    }
}
