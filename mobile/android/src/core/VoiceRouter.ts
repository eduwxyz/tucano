import type { Agent } from './Models'

/** How a spoken transcript matched an agent (`VoiceRouter.swift`). */
export type VoiceMatchKind = 'exact' | 'prefix' | 'phonetic' | 'fuzzy' | 'fallback'

/** An active agent ranked as a possible destination for a voice command. */
export interface VoiceCandidate {
  agentId: string
  name: string
  score: number
  kind: VoiceMatchKind
  pinned: boolean
  recentRank: number | null
  entry: boolean
  isTuca: boolean
}

/** Routing decision produced for a single voice transcript. */
export interface VoiceRoute {
  agentId: string | null
  agentName: string | null
  cleanedPrompt: string
  kind: VoiceMatchKind
  score: number
  ambiguous: boolean
  matchedText: string | null
  candidates: VoiceCandidate[]
}

/** Tie-breaking and alias context provided by the client app. */
export interface VoiceRoutingContext {
  pinnedIds?: string[]
  recentAgentIds?: string[]
  defaultAgentId?: string | null
  aliases?: Record<string, string[]>
}

const EXACT_SCORE = 1.0
const PREFIX_SCORE = 0.92
const PHONETIC_SCORE = 0.86
const FUZZY_SCORE = 0.84

const GREETINGS = new Set(['oi', 'ola', 'ei', 'eae', 'opa', 'hey', 'hi', 'hello'])

const PREPOSITIONAL_VERBS_PT = new Set([
  'pede', 'peca', 'fala', 'fale', 'manda', 'mande', 'diz', 'diga',
  'avisa', 'avise', 'pergunta', 'pergunte', 'chama', 'chame', 'passa', 'passe',
  'envia', 'envie',
])

const PREPOSITIONAL_VERBS_EN = new Set([
  'ask', 'tell', 'send', 'have', 'ping', 'message', 'email',
])

const PT_PREPOSITIONS = new Set(['pra', 'pro', 'para'])
const PT_ARTICLES = new Set(['o', 'a'])

// Common PT-BR and EN words blocked from phonetic/fuzzy matching to prevent false positives.
const STOPWORDS = new Set([
  // Critical anti-false-positive words
  'menina', 'menino', 'toca', 'troca', 'lia', 'analisa', 'analise', 'ana-lisa',
  // PT-BR common words
  'para', 'como', 'onde', 'quando', 'porque', 'mais', 'menos', 'tudo', 'nada',
  'esta', 'este', 'essa', 'esse', 'aqui', 'ali', 'hoje', 'amanha', 'ontem',
  'sexta', 'segunda', 'terca', 'quarta', 'quinta', 'sabado', 'domingo',
  'agora', 'depois', 'antes', 'muito', 'pouco', 'pode', 'quer', 'precisa',
  'tenho', 'tinha', 'fazer', 'feito', 'nova', 'novo', 'bom', 'boa', 'dia',
  'noite', 'tarde', 'ano', 'uma', 'uns', 'umas', 'com', 'sem', 'por', 'que',
  'nao', 'sim', 'mas', 'tambem', 'fala', 'manda', 'pede', 'peca', 'escreve',
  'revisa', 'abre', 'fecha', 'checa', 'olha', 'mostra', 'cria', 'gera',
  'salva', 'apaga', 'roda', 'testa', 'sobe', 'envia', 'ajuda', 'faz',
  'oi', 'ola', 'ei', 'eae', 'opa', 'pra', 'pro', 'pelo', 'pela', 'sobre',
  // EN common words
  'ask', 'tell', 'send', 'write', 'draft', 'open', 'check', 'show', 'help',
  'make', 'take', 'look', 'find', 'read', 'work', 'time', 'post', 'note',
  'file', 'data', 'logs', 'with', 'from', 'that', 'this', 'what', 'when',
  'your', 'mine', 'some', 'more', 'less', 'just', 'very', 'good', 'done',
  'also', 'into', 'over', 'only', 'will', 'have', 'been', 'were', 'they',
  'them', 'then', 'than', 'each', 'said', 'says', 'call', 'talk', 'give',
  'hey', 'hi', 'hello', 'the', 'and', 'for', 'but', 'not', 'you', 'all',
])

const WHITESPACE_RE = /\s/
const STANDALONE_PUNCT = new Set([':', ';', '.', '!', '?', '(', ')', '[', ']', '"', '“', '”', '—', '–'])
const SEP_AFTER_NAME = new Set([',', ':', '-', '–', '—', ';', '.', '!', '?'])
const TRIM_TRAILING_PUNCT = new Set([',', ':', '-', '–', '—', ';'])

interface Token {
  raw: string
  folded: string
  start: number
  end: number
  commaBefore: boolean
  punctuationAfter: boolean
  isHandle: boolean
}

interface AgentKey {
  folded: string
  words: string[]
  phonetic: string
  exact: boolean
}

interface IndexedAgent {
  agent: Agent
  foldedName: string
  pinned: boolean
  recentRank: number | null
  isTuca: boolean
  keys: AgentKey[]
}

interface Slot {
  tokenStart: number
  endTokenMax: number
  stripStartScalar: number
  stripEndScalar: number
  isTrailing: boolean
  allowFuzzyWithoutPunctuation: boolean
  isHandle: boolean
  maxWords: number
}

interface Hit {
  agentIndex: number
  score: number
  kind: VoiceMatchKind
  matchedText: string
  cleanedPrompt: string
}

/**
 * Deterministic, sub-millisecond voice destination router mirroring
 * `mobile/ios/Core/Sources/TucanoCore/VoiceRouter.swift`.
 * Pure TypeScript: zero React Native or Expo imports.
 */
export namespace VoiceRouter {
  /** Routes a spoken transcript to the best active agent, stripping only the vocative/routing wrapper. */
  export function route(transcript: string, agents: readonly Agent[], context: VoiceRoutingContext = {}): VoiceRoute {
    const active = agents.filter((a) => !a.archived)
    const scalars = Array.from(transcript)
    const trimmedRaw = trimWhitespace(transcript)

    if (active.length === 0) {
      return {
        agentId: null,
        agentName: null,
        cleanedPrompt: trimmedRaw,
        kind: 'fallback',
        score: 0,
        ambiguous: false,
        matchedText: null,
        candidates: [],
      }
    }

    const pinnedSet = new Set(context.pinnedIds ?? [])
    const recentMap = new Map<string, number>()
    ;(context.recentAgentIds ?? []).forEach((id, idx) => {
      if (!recentMap.has(id)) recentMap.set(id, idx)
    })

    const indexed: IndexedAgent[] = active.map((agent) => ({
      agent,
      foldedName: fold(agent.name),
      pinned: pinnedSet.has(agent.id),
      recentRank: recentMap.get(agent.id) ?? null,
      isTuca: agent.kind === 'tuca',
      keys: buildKeys(agent, context.aliases?.[agent.id] ?? []),
    }))

    const tokens = tokenize(scalars)
    const hits = tokens.length === 0 ? [] : findBestHits(scalars, tokens, indexed)

    if (hits.length > 0) {
      let maxScore = 0
      for (const h of hits) if (h.score > maxScore) maxScore = h.score
      const bestByAgent = deduplicateBestHits(hits)
      const orderedHits = bestByAgent.sort((a, b) => compareMatchHits(a, b, indexed))
      const topHits = orderedHits.filter((h) => Math.abs(h.score - maxScore) < 0.0001)
      const winner = orderedHits[0]!
      const ambiguous = isAmbiguous(topHits, indexed)
      const winnerAgent = indexed[winner.agentIndex]!.agent

      const hitMap = new Map<number, Hit>()
      for (const h of orderedHits) hitMap.set(h.agentIndex, h)

      const candidates = buildCandidates(indexed, hitMap, context.defaultAgentId ?? null)
      return {
        agentId: winnerAgent.id,
        agentName: winnerAgent.name,
        cleanedPrompt: winner.cleanedPrompt,
        kind: winner.kind,
        score: winner.score,
        ambiguous,
        matchedText: winner.matchedText,
        candidates,
      }
    }

    const candidates = buildCandidates(indexed, new Map(), context.defaultAgentId ?? null)
    const fallback = candidates[0]
    return {
      agentId: fallback?.agentId ?? null,
      agentName: fallback?.name ?? null,
      cleanedPrompt: trimmedRaw,
      kind: 'fallback',
      score: 0,
      ambiguous: false,
      matchedText: null,
      candidates,
    }
  }

  /** Generates deduplicated, deterministically sorted hints for speech recognition contextual strings. */
  export function contextualStrings(
    agents: readonly Agent[],
    extraAliases: Record<string, string[]> = {},
  ): string[] {
    const seen = new Map<string, string>()
    const add = (raw: string | null | undefined): void => {
      if (raw == null) return
      const trimmed = trimWhitespace(raw)
      if (!trimmed) return
      const key = fold(trimmed)
      if (!key || seen.has(key)) return
      seen.set(key, trimmed)
    }

    for (const agent of agents) {
      if (agent.archived) continue
      const fullName = trimWhitespace(agent.name)
      add(fullName)

      const nameParts = fullName.split(/\s+/).filter(Boolean)
      if (nameParts.length >= 2) {
        const first = nameParts[0]!
        if (scalarCount(first) >= 3) add(first)
      }

      const rawHandle = trimWhitespace(agent.handle)
      const bareHandle = rawHandle.startsWith('@') ? rawHandle.slice(1) : rawHandle
      if (bareHandle) {
        add('@' + bareHandle)
        if (scalarCount(bareHandle) >= 3) add(bareHandle)
      }

      add(agent.sectorName)

      const aliases = extraAliases[agent.id]
      if (aliases) {
        for (const alias of aliases) add(alias)
      }
    }

    return [...seen.keys()].sort(cmpStr).map((k) => seen.get(k)!)
  }

  /** Lowercase text with Unicode combining marks stripped (matches `src/shared/fold-text.ts` and `VoiceRouter.swift`). */
  export function fold(text: string): string {
    return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  }

  /** PT-BR/EN phonetic normalization (linear, deterministic, zero regex). */
  export function phoneticKey(foldedText: string): string {
    const raw = Array.from(foldedText)
    const chars: string[] = []

    let i = 0
    while (i < raw.length) {
      const c = raw[i]!
      if (WHITESPACE_RE.test(c) || c === '-' || c === "'" || c === '@') {
        i += 1
        continue
      }
      const next = i + 1 < raw.length ? raw[i + 1] : undefined

      if (c === 'p' && next === 'h') {
        chars.push('f')
        i += 2
        continue
      }
      if (c === 'c' && next === 'h') {
        chars.push('x')
        i += 2
        continue
      }
      if (c === 'l' && next === 'h') {
        chars.push('l')
        i += 2
        continue
      }
      if (c === 'n' && next === 'h') {
        chars.push('n')
        i += 2
        continue
      }
      if (c === 'q' && next === 'u') {
        const after = i + 2 < raw.length ? raw[i + 2] : undefined
        chars.push('k')
        if (after !== 'e' && after !== 'i') chars.push('w')
        i += 2
        continue
      }
      if (c === 'g' && next === 'u') {
        const after = i + 2 < raw.length ? raw[i + 2] : undefined
        chars.push('g')
        if (after !== 'e' && after !== 'i') chars.push('u')
        i += 2
        continue
      }
      if (c === 'h') {
        i += 1
        continue
      }
      if (c === 'c') {
        chars.push(next === 'e' || next === 'i' ? 's' : 'k')
        i += 1
        continue
      }
      if (c === 'z') {
        chars.push('s')
        i += 1
        continue
      }
      if (c === 'y') {
        chars.push('i')
        i += 1
        continue
      }
      if (c === 'w') {
        chars.push('v')
        i += 1
        continue
      }
      // In PT-BR, final "l" vocalizes like "u" (e.g. Rafael <-> Rafaeu).
      if (c === 'l' && (next === undefined || next === ' ')) {
        chars.push('u')
        i += 1
        continue
      }

      chars.push(c)
      i += 1
    }

    let collapsed = ''
    let last = ''
    for (const c of chars) {
      if (c !== last) {
        collapsed += c
        last = c
      }
    }
    return collapsed
  }

  /** Optimal string alignment (restricted Damerau-Levenshtein) distance. */
  export function damerauLevenshtein(a: string, b: string): number {
    const sa = Array.from(a)
    const sb = Array.from(b)
    const m = sa.length
    const n = sb.length
    if (m === 0) return n
    if (n === 0) return m

    const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0))
    for (let i = 0; i <= m; i += 1) dp[i]![0] = i
    for (let j = 0; j <= n; j += 1) dp[0]![j] = j

    for (let i = 1; i <= m; i += 1) {
      for (let j = 1; j <= n; j += 1) {
        const cost = sa[i - 1] === sb[j - 1] ? 0 : 1
        let best = Math.min(dp[i - 1]![j]! + 1, dp[i]![j - 1]! + 1, dp[i - 1]![j - 1]! + cost)
        if (i > 1 && j > 1 && sa[i - 1] === sb[j - 2] && sa[i - 2] === sb[j - 1]) {
          best = Math.min(best, dp[i - 2]![j - 2]! + 1)
        }
        dp[i]![j] = best
      }
    }
    return dp[m]![n]!
  }
}

function buildKeys(agent: Agent, aliases: string[]): AgentKey[] {
  const result: AgentKey[] = []
  const seen = new Set<string>()

  const push = (raw: string, exact: boolean): void => {
    const cleaned = trimWhitespace(raw)
    const folded = VoiceRouter.fold(cleaned)
    const stripped = folded.startsWith('@') ? folded.slice(1) : folded
    if (!stripped) return
    const tag = `${stripped}|${exact ? '1' : '0'}`
    if (seen.has(tag)) return
    seen.add(tag)
    const words = stripped.split(/\s+/).filter(Boolean)
    result.push({
      folded: stripped,
      words,
      phonetic: VoiceRouter.phoneticKey(stripped),
      exact,
    })
  }

  const bareHandle = trimWhitespace(agent.handle)
  if (bareHandle) push(bareHandle, true)

  const fullName = trimWhitespace(agent.name)
  if (fullName) {
    push(fullName, true)
    const parts = fullName.split(/\s+/).filter(Boolean)
    if (parts.length >= 2 && scalarCount(parts[0]!) >= 2) {
      push(parts[0]!, false)
    }
  }

  for (const alias of aliases) push(alias, false)
  return result
}

function findBestHits(scalars: string[], tokens: Token[], indexed: IndexedAgent[]): Hit[] {
  const prepSlot = detectInitialPrepositionalSlot(tokens)
  if (prepSlot) {
    const hits = matchSlot(prepSlot, scalars, tokens, indexed)
    if (hits.length > 0) return hits
  }

  const vocSlot = detectInitialVocativeSlot(tokens)
  if (vocSlot) {
    const hits = matchSlot(vocSlot, scalars, tokens, indexed)
    if (hits.length > 0) return hits
  }

  const trailPrepSlot = detectTrailingPrepositionalSlot(scalars, tokens)
  if (trailPrepSlot) {
    const hits = matchSlot(trailPrepSlot, scalars, tokens, indexed)
    if (hits.length > 0) return hits
  }

  const trailVocSlot = detectTrailingVocativeSlot(scalars, tokens)
  if (trailVocSlot) {
    const hits = matchSlot(trailVocSlot, scalars, tokens, indexed)
    if (hits.length > 0) return hits
  }

  return []
}

function detectInitialPrepositionalSlot(tokens: Token[]): Slot | null {
  if (tokens.length === 0) return null
  let idx = 0
  if (GREETINGS.has(tokens[0]!.folded) && tokens.length > 1) idx = 1
  const first = tokens[idx]!.folded

  // PT-BR: "<verb> (pra|pro|para) (o|a)? <NAME>"
  if (PREPOSITIONAL_VERBS_PT.has(first) && idx + 1 < tokens.length) {
    const prep = tokens[idx + 1]!.folded
    if (PT_PREPOSITIONS.has(prep)) {
      let nameIdx = idx + 2
      if (nameIdx < tokens.length && PT_ARTICLES.has(tokens[nameIdx]!.folded)) nameIdx += 1
      if (nameIdx < tokens.length) {
        return {
          tokenStart: nameIdx,
          endTokenMax: Math.min(nameIdx + 2, tokens.length),
          stripStartScalar: 0,
          stripEndScalar: 0,
          isTrailing: false,
          allowFuzzyWithoutPunctuation: true,
          isHandle: tokens[nameIdx]!.isHandle,
          maxWords: 2,
        }
      }
    }
  }

  // PT-BR compact: "(pra|pro|para) (o|a)? <NAME>[,:] <rest>"
  if (PT_PREPOSITIONS.has(first)) {
    let nameIdx = idx + 1
    if (nameIdx < tokens.length && PT_ARTICLES.has(tokens[nameIdx]!.folded)) nameIdx += 1
    if (nameIdx < tokens.length) {
      return {
        tokenStart: nameIdx,
        endTokenMax: Math.min(nameIdx + 2, tokens.length),
        stripStartScalar: 0,
        stripEndScalar: 0,
        isTrailing: false,
        allowFuzzyWithoutPunctuation: tokens[nameIdx]!.punctuationAfter,
        isHandle: tokens[nameIdx]!.isHandle,
        maxWords: 2,
      }
    }
  }

  // EN: "(ask|tell|send|have|ping|message|email) (to)? <NAME>"
  if (PREPOSITIONAL_VERBS_EN.has(first) && idx + 1 < tokens.length) {
    let nameIdx = idx + 1
    if (tokens[nameIdx]!.folded === 'to') nameIdx += 1
    if (nameIdx < tokens.length) {
      return {
        tokenStart: nameIdx,
        endTokenMax: Math.min(nameIdx + 2, tokens.length),
        stripStartScalar: 0,
        stripEndScalar: 0,
        isTrailing: false,
        allowFuzzyWithoutPunctuation: true,
        isHandle: tokens[nameIdx]!.isHandle,
        maxWords: 2,
      }
    }
  }

  // EN compact: "to <NAME>[,:] <rest>"
  if (first === 'to' && idx + 1 < tokens.length) {
    const nameIdx = idx + 1
    return {
      tokenStart: nameIdx,
      endTokenMax: Math.min(nameIdx + 2, tokens.length),
      stripStartScalar: 0,
      stripEndScalar: 0,
      isTrailing: false,
      allowFuzzyWithoutPunctuation: tokens[nameIdx]!.punctuationAfter,
      isHandle: tokens[nameIdx]!.isHandle,
      maxWords: 2,
    }
  }

  return null
}

function detectInitialVocativeSlot(tokens: Token[]): Slot | null {
  if (tokens.length === 0) return null
  const hasGreeting = GREETINGS.has(tokens[0]!.folded) && tokens.length >= 2
  const start = hasGreeting ? 1 : 0
  const first = tokens[start]!
  const marked = hasGreeting || first.punctuationAfter || first.commaBefore || first.isHandle || tokens.length === 1
  return {
    tokenStart: start,
    endTokenMax: Math.min(start + 2, tokens.length),
    stripStartScalar: 0,
    stripEndScalar: 0,
    isTrailing: false,
    allowFuzzyWithoutPunctuation: marked,
    isHandle: first.isHandle,
    maxWords: 2,
  }
}

function detectTrailingPrepositionalSlot(scalars: string[], tokens: Token[]): Slot | null {
  if (tokens.length < 2) return null
  const lastIdx = tokens.length - 1

  for (const nameLen of [2, 1]) {
    const nameStart = tokens.length - nameLen
    if (nameStart <= 0) continue
    if (nameLen === 2 && PT_ARTICLES.has(tokens[nameStart]!.folded)) continue

    if (
      nameStart >= 2 &&
      PT_ARTICLES.has(tokens[nameStart - 1]!.folded) &&
      PT_PREPOSITIONS.has(tokens[nameStart - 2]!.folded)
    ) {
      return {
        tokenStart: nameStart,
        endTokenMax: lastIdx + 1,
        stripStartScalar: tokens[nameStart - 2]!.start,
        stripEndScalar: scalars.length,
        isTrailing: true,
        allowFuzzyWithoutPunctuation: true,
        isHandle: tokens[nameStart]!.isHandle,
        maxWords: nameLen,
      }
    }

    if (PT_PREPOSITIONS.has(tokens[nameStart - 1]!.folded) || tokens[nameStart - 1]!.folded === 'to') {
      return {
        tokenStart: nameStart,
        endTokenMax: lastIdx + 1,
        stripStartScalar: tokens[nameStart - 1]!.start,
        stripEndScalar: scalars.length,
        isTrailing: true,
        allowFuzzyWithoutPunctuation: true,
        isHandle: tokens[nameStart]!.isHandle,
        maxWords: nameLen,
      }
    }
  }
  return null
}

function detectTrailingVocativeSlot(scalars: string[], tokens: Token[]): Slot | null {
  if (tokens.length < 2) return null
  for (const nameLen of [2, 1]) {
    const nameStart = tokens.length - nameLen
    if (nameStart <= 0) continue
    if (tokens[nameStart]!.commaBefore) {
      return {
        tokenStart: nameStart,
        endTokenMax: tokens.length,
        stripStartScalar: tokens[nameStart]!.start,
        stripEndScalar: scalars.length,
        isTrailing: true,
        allowFuzzyWithoutPunctuation: true,
        isHandle: tokens[nameStart]!.isHandle,
        maxWords: nameLen,
      }
    }
  }
  return null
}

function matchSlot(slot: Slot, scalars: string[], tokens: Token[], indexed: IndexedAgent[]): Hit[] {
  const maxLen = Math.min(slot.maxWords, slot.endTokenMax - slot.tokenStart)
  if (maxLen < 1) return []

  for (let wordCount = maxLen; wordCount >= 1; wordCount -= 1) {
    const endIdx = slot.tokenStart + wordCount
    const sliceTokens = tokens.slice(slot.tokenStart, endIdx)
    const phraseFolded = sliceTokens
      .map((t) => (t.isHandle && t.folded.startsWith('@') ? t.folded.slice(1) : t.folded))
      .join(' ')
    if (!phraseFolded) continue

    const isSingleWord = wordCount === 1
    const singleToken = sliceTokens[0]!
    const tokenHasPunct = singleToken.punctuationAfter || singleToken.commaBefore
    const allowPhoneticOrFuzzy =
      !isSingleWord ||
      (!STOPWORDS.has(phraseFolded) &&
        scalarCount(phraseFolded) >= 3 &&
        (slot.allowFuzzyWithoutPunctuation || tokenHasPunct))

    const matchedRaw = substring(scalars, singleToken.start, sliceTokens[sliceTokens.length - 1]!.end)
    const phrasePhonetic = VoiceRouter.phoneticKey(phraseFolded)
    const phraseLen = scalarCount(phraseFolded)
    const hits: Hit[] = []

    for (let agentIdx = 0; agentIdx < indexed.length; agentIdx += 1) {
      const entry = indexed[agentIdx]!
      let bestScore = 0
      let bestKind: VoiceMatchKind = 'fallback'

      for (const key of entry.keys) {
        if (key.exact && phraseFolded === key.folded) {
          if (EXACT_SCORE > bestScore) {
            bestScore = EXACT_SCORE
            bestKind = 'exact'
          }
          continue
        }

        if (!key.exact && phraseFolded === key.folded) {
          if (PREFIX_SCORE > bestScore) {
            bestScore = PREFIX_SCORE
            bestKind = 'prefix'
          }
          continue
        }

        if (!allowPhoneticOrFuzzy) continue
        if (key.words.length !== wordCount) continue

        const keyLen = scalarCount(key.folded)
        if (keyLen < 4 || phraseLen < 4) continue
        const lenDiff = Math.abs(phraseLen - keyLen)
        const maxLenDiff = keyLen <= 5 ? 1 : 2
        if (lenDiff > maxLenDiff) continue

        if (phrasePhonetic && key.phonetic) {
          if (phrasePhonetic === key.phonetic) {
            if (PHONETIC_SCORE > bestScore) {
              bestScore = PHONETIC_SCORE
              bestKind = 'phonetic'
            }
            continue
          }
          if (keyLen >= 5 && phraseLen >= 5 && VoiceRouter.damerauLevenshtein(phrasePhonetic, key.phonetic) === 1) {
            if (PHONETIC_SCORE > bestScore) {
              bestScore = PHONETIC_SCORE
              bestKind = 'phonetic'
            }
            continue
          }
        }

        const maxDist = keyLen >= 7 ? 2 : 1
        const dist = VoiceRouter.damerauLevenshtein(phraseFolded, key.folded)
        if (dist > 0 && dist <= maxDist) {
          if (FUZZY_SCORE > bestScore) {
            bestScore = FUZZY_SCORE
            bestKind = 'fuzzy'
          }
        }
      }

      if (bestScore > 0) {
        const cleaned = stripVocative(scalars, tokens, slot, endIdx - 1)
        hits.push({
          agentIndex: agentIdx,
          score: bestScore,
          kind: bestKind,
          matchedText: matchedRaw,
          cleanedPrompt: cleaned,
        })
      }
    }

    if (hits.length > 0) return hits
  }

  return []
}

function stripVocative(scalars: string[], tokens: Token[], slot: Slot, nameEndToken: number): string {
  if (slot.isTrailing) {
    let cutEnd = slot.stripStartScalar
    while (cutEnd > 0 && isTrimOrTrailingPunct(scalars[cutEnd - 1]!)) cutEnd -= 1
    const head = substring(scalars, 0, cutEnd)
    const trimmed = trimResidualEdges(head)
    return isOnlyPunctuation(trimmed) ? '' : trimmed
  }

  let cutStart = tokens[nameEndToken]!.end
  const total = scalars.length
  while (cutStart < total && isSeparatorAfterName(scalars[cutStart]!)) cutStart += 1

  if (nameEndToken + 1 < tokens.length) {
    const nextTok = tokens[nameEndToken + 1]!
    const prevFolded = tokens[0]!.folded
    const leadEN =
      PREPOSITIONAL_VERBS_EN.has(prevFolded) ||
      (GREETINGS.has(prevFolded) && tokens.length > 1 && PREPOSITIONAL_VERBS_EN.has(tokens[1]!.folded))
    if (leadEN && nextTok.folded === 'to' && nextTok.start <= cutStart + 1) {
      cutStart = nextTok.end
      while (cutStart < total && isSeparatorAfterName(scalars[cutStart]!)) cutStart += 1
    }
  }

  const tail = substring(scalars, cutStart, total)
  const cleaned = trimLeadingWhitespaceAndResidual(tail)
  if (!cleaned || isOnlyPunctuation(cleaned)) return ''
  return capitalizeFirst(cleaned)
}

function deduplicateBestHits(hits: Hit[]): Hit[] {
  const best = new Map<number, Hit>()
  for (const hit of hits) {
    const existing = best.get(hit.agentIndex)
    if (!existing || hit.score > existing.score) best.set(hit.agentIndex, hit)
  }
  return [...best.values()]
}

function compareMatchHits(a: Hit, b: Hit, indexed: IndexedAgent[]): number {
  if (Math.abs(a.score - b.score) > 0.0001) return b.score - a.score
  return compareMeta(indexed[a.agentIndex]!, indexed[b.agentIndex]!)
}

function compareMeta(a: IndexedAgent, b: IndexedAgent): number {
  if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
  if (a.recentRank !== null && b.recentRank !== null) {
    if (a.recentRank !== b.recentRank) return a.recentRank - b.recentRank
  } else if (a.recentRank !== null) {
    return -1
  } else if (b.recentRank !== null) {
    return 1
  }
  if (a.agent.entry !== b.agent.entry) return a.agent.entry ? -1 : 1
  if (a.isTuca !== b.isTuca) return a.isTuca ? -1 : 1
  if (a.foldedName !== b.foldedName) return cmpStr(a.foldedName, b.foldedName)
  return cmpStr(a.agent.id, b.agent.id)
}

function isAmbiguous(topHits: Hit[], indexed: IndexedAgent[]): boolean {
  if (topHits.length < 2) return false
  const first = indexed[topHits[0]!.agentIndex]!
  const second = indexed[topHits[1]!.agentIndex]!
  if (first.pinned !== second.pinned) return false
  if (first.recentRank !== second.recentRank) return false
  if (first.agent.entry !== second.agent.entry) return false
  if (first.isTuca !== second.isTuca) return false
  return true
}

function buildCandidates(
  indexed: IndexedAgent[],
  hitMap: Map<number, Hit>,
  defaultAgentId: string | null,
): VoiceCandidate[] {
  const isFallback = hitMap.size === 0
  const indices = indexed.map((_, idx) => idx)
  indices.sort((i, j) => {
    const a = indexed[i]!
    const b = indexed[j]!
    if (isFallback) {
      const aDefault = a.agent.id === defaultAgentId
      const bDefault = b.agent.id === defaultAgentId
      if (aDefault !== bDefault) return aDefault ? -1 : 1
      return compareMeta(a, b)
    }
    const ha = hitMap.get(i)
    const hb = hitMap.get(j)
    if (ha && hb) return compareMatchHits(ha, hb, indexed)
    if (ha) return -1
    if (hb) return 1
    return compareMeta(a, b)
  })

  return indices.map((idx) => {
    const item = indexed[idx]!
    const hit = hitMap.get(idx)
    return {
      agentId: item.agent.id,
      name: item.agent.name,
      score: hit?.score ?? 0,
      kind: hit?.kind ?? 'fallback',
      pinned: item.pinned,
      recentRank: item.recentRank,
      entry: item.agent.entry,
      isTuca: item.isTuca,
    }
  })
}

function tokenize(scalars: string[]): Token[] {
  const tokens: Token[] = []
  const n = scalars.length
  let i = 0
  let sawComma = false

  while (i < n) {
    const s = scalars[i]!
    if (WHITESPACE_RE.test(s)) {
      i += 1
      continue
    }
    if (s === ',') {
      sawComma = true
      i += 1
      continue
    }
    if (STANDALONE_PUNCT.has(s)) {
      i += 1
      continue
    }

    const start = i
    while (i < n) {
      const ch = scalars[i]!
      if (WHITESPACE_RE.test(ch) || STANDALONE_PUNCT.has(ch) || ch === ',') break
      i += 1
    }
    let end = i
    while (end > start && (scalars[end - 1] === '-' || scalars[end - 1] === "'")) end -= 1
    if (end === start) continue

    let j = end
    while (j < n && WHITESPACE_RE.test(scalars[j]!)) j += 1
    const nextChar = j < n ? scalars[j]! : ''
    const punctAfter =
      nextChar === ',' ||
      nextChar === ':' ||
      nextChar === ';' ||
      nextChar === '-' ||
      nextChar === '–' ||
      nextChar === '—' ||
      nextChar === '!' ||
      nextChar === '?'

    const raw = substring(scalars, start, end)
    tokens.push({
      raw,
      folded: VoiceRouter.fold(raw),
      start,
      end,
      commaBefore: sawComma,
      punctuationAfter: punctAfter,
      isHandle: raw.startsWith('@'),
    })
    sawComma = false
  }

  return tokens
}

function isSeparatorAfterName(s: string): boolean {
  return WHITESPACE_RE.test(s) || SEP_AFTER_NAME.has(s)
}

function isTrimOrTrailingPunct(s: string): boolean {
  return WHITESPACE_RE.test(s) || TRIM_TRAILING_PUNCT.has(s)
}

function isOnlyPunctuation(text: string): boolean {
  for (const s of text) {
    if (!isSeparatorAfterName(s)) return false
  }
  return true
}

function trimWhitespace(text: string): string {
  const scalars = Array.from(text)
  let start = 0
  let end = scalars.length
  while (start < end && WHITESPACE_RE.test(scalars[start]!)) start += 1
  while (end > start && WHITESPACE_RE.test(scalars[end - 1]!)) end -= 1
  return substring(scalars, start, end)
}

function trimLeadingWhitespaceAndResidual(text: string): string {
  const scalars = Array.from(text)
  let start = 0
  let end = scalars.length
  while (start < end && isSeparatorAfterName(scalars[start]!)) start += 1
  while (end > start && WHITESPACE_RE.test(scalars[end - 1]!)) end -= 1
  return substring(scalars, start, end)
}

function trimResidualEdges(text: string): string {
  const scalars = Array.from(text)
  let start = 0
  let end = scalars.length
  while (start < end && WHITESPACE_RE.test(scalars[start]!)) start += 1
  while (end > start && isTrimOrTrailingPunct(scalars[end - 1]!)) end -= 1
  return substring(scalars, start, end)
}

function capitalizeFirst(text: string): string {
  const scalars = Array.from(text)
  if (scalars.length === 0) return text
  return scalars[0]!.toUpperCase() + scalars.slice(1).join('')
}

function substring(scalars: string[], start: number, end: number): string {
  if (start >= end) return ''
  return scalars.slice(start, end).join('')
}

function scalarCount(text: string): number {
  return Array.from(text).length
}

function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}
