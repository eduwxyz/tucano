export type VoiceLocale = 'pt-BR' | 'en-US'

export type VoicePlaybackStatus = 'idle' | 'playing' | 'paused' | 'stopped' | 'bargedIn'

export interface VoicePlaybackConfig {
  minRate: number
  maxRate: number
  defaultRate: number
  maxChunkScalars: number
  maxQueueChunks: number
}

export const DEFAULT_VOICE_PLAYBACK_CONFIG: Readonly<VoicePlaybackConfig> = {
  minRate: 0.75,
  maxRate: 1.75,
  defaultRate: 1.0,
  maxChunkScalars: 180,
  maxQueueChunks: 64,
}

export function decodeVoicePlaybackConfig(raw?: Partial<VoicePlaybackConfig> | null): VoicePlaybackConfig {
  return {
    minRate: typeof raw?.minRate === 'number' ? raw.minRate : 0.75,
    maxRate: typeof raw?.maxRate === 'number' ? raw.maxRate : 1.75,
    defaultRate: typeof raw?.defaultRate === 'number' ? raw.defaultRate : 1.0,
    maxChunkScalars: typeof raw?.maxChunkScalars === 'number' ? raw.maxChunkScalars : 180,
    maxQueueChunks: typeof raw?.maxQueueChunks === 'number' ? raw.maxQueueChunks : 64,
  }
}

export interface VoicePlaybackChunk {
  id: string
  replyId: string
  text: string
  locale: VoiceLocale
}

export interface VoiceReplyPlaybackState {
  status: VoicePlaybackStatus
  rate: number
  currentChunk: VoicePlaybackChunk | null
  queue: VoicePlaybackChunk[]
  lastInterruptedReplyId: string | null
  completedChunkCount: number
}

export function secretReplacement(locale: VoiceLocale): string {
  return locale === 'pt-BR' ? 'um dado sensível oculto' : 'a hidden sensitive credential'
}

export function stripControlAndBidi(input: string): string {
  let out = ''
  for (const ch of input) {
    const v = ch.codePointAt(0)
    if (v === undefined) continue
    const isControl = v <= 0x08 || v === 0x0b || v === 0x0c || (v >= 0x0e && v <= 0x1f) || v === 0x7f
    const isBidi =
      v === 0x200e ||
      v === 0x200f ||
      (v >= 0x202a && v <= 0x202e) ||
      (v >= 0x2066 && v <= 0x2069) ||
      v === 0xfeff
    if (!isControl && !isBidi) out += ch
  }
  return out
}

function replacePreservingTrailingPunctuation(text: string, regex: RegExp, replacement: string): string {
  return text.replace(regex, (match) => {
    let body = match
    let suffix = ''
    while (body.length > 0 && '.,;!?:'.includes(body[body.length - 1]!)) {
      suffix = body[body.length - 1]! + suffix
      body = body.slice(0, -1)
    }
    return replacement + suffix
  })
}

export function redactVoiceSecrets(input: string, locale: VoiceLocale): string {
  const secret = secretReplacement(locale)
  let text = input.replace(
    /eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
    () => secret,
  )
  text = replacePreservingTrailingPunctuation(text, /\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi, secret)
  text = replacePreservingTrailingPunctuation(
    text,
    /\b[A-Za-z0-9_]*(?:cookie|token|code|secret|password|apikey|api_key|tucano)\s*[=:]\s*[^\s,;)'"`]{8,}/gi,
    secret,
  )
  const tailPatterns: RegExp[] = [
    /sk_(?:live|test)_[A-Za-z0-9]{12,}/g,
    /sk-[A-Za-z0-9_-]{12,}/g,
    /gh[pousr]_[A-Za-z0-9]{16,}/g,
    /AIza[0-9A-Za-z_-]{20,}/g,
    /xox[baprs]-[A-Za-z0-9-]{12,}/g,
    /\bp_[A-Za-z0-9_-]{20,}/g,
  ]
  for (const re of tailPatterns) {
    text = text.replace(re, () => secret)
  }
  return text
}

function collapseWhitespace(input: string): string {
  return input.replace(/\s+/g, ' ').trim()
}

function replaceURLs(text: string, linkPhrase: string): string {
  return text.replace(/https?:\/\/[^\s)]+/g, (match) => {
    let body = match
    let suffix = ''
    while (body.length > 0 && '.,;!?:'.includes(body[body.length - 1]!)) {
      suffix = body[body.length - 1]! + suffix
      body = body.slice(0, -1)
    }
    return linkPhrase + suffix
  })
}

function replaceLongPaths(text: string, pathPhrase: string): string {
  return text.replace(/(^|[\s(['"`])(\/(?:[A-Za-z0-9._-]+\/)+[A-Za-z0-9._-]+)/g, (whole, prefix: string, path: string) => {
    let slashCount = 0
    for (let i = 0; i < path.length; i++) {
      if (path[i] === '/') slashCount++
    }
    if (slashCount >= 3 || Array.from(path).length > 40) {
      return prefix + pathPhrase
    }
    return whole
  })
}

export const VoiceSpeechSanitizer = {
  stripControlAndBidi,
  redactSecrets: redactVoiceSecrets,

  sanitize(markdown: string, locale: VoiceLocale = 'pt-BR'): string {
    const codePhrase = locale === 'pt-BR' ? ' Enviei um bloco de código. ' : ' Shared a code block. '
    const linkPhrase = locale === 'pt-BR' ? 'um link' : 'a link'
    const pathPhrase = locale === 'pt-BR' ? 'um caminho de arquivo' : 'a file path'

    // 1. Control & bidi override removal
    let text = stripControlAndBidi(markdown).replace(/\r\n/g, '\n').replace(/\r/g, '\n')

    // 2. Fenced code blocks (closed and trailing unclosed)
    text = text.replace(/```[^\n]*\n?[\s\S]*?```/g, () => codePhrase)
    text = text.replace(/```[^\n]*\n?[\s\S]*$/g, () => codePhrase)

    // 3. Redact secrets before any further rewriting
    text = redactVoiceSecrets(text, locale)

    // 4. Markdown images and links
    text = text.replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')

    // 5. Raw URLs (preserving trailing sentence punctuation)
    text = replaceURLs(text, linkPhrase)

    // 6. Long paths (>= 3 segments or > 40 scalars)
    text = replaceLongPaths(text, pathPhrase)

    // 7. Markdown formatting
    text = text.replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
    text = text.replace(/^[ \t]*>[ \t]?/gm, '')
    text = text.replace(/^[ \t]*(?:[-*+]|\d{1,3}[.)])[ \t]+/gm, '')
    text = text.replace(/^[ \t]*(?:-{3,}|\*{3,}|_{3,})[ \t]*$/gm, '')
    text = text.replace(/`([^`]+)`/g, '$1')
    text = text.replace(/\*\*([^*]+)\*\*/g, '$1')
    text = text.replace(/__([^_]+)__/g, '$1')
    text = text.replace(/~~([^~]+)~~/g, '$1')
    text = text.replace(/\*([^*]+)\*/g, '$1')
    text = text.replace(/(^|[\s(\[])_([^_\n]+)_([\s.,!?;:)\]]|$)/g, '$1$2$3')

    // 8. Collapse whitespace and trim
    return collapseWhitespace(text)
  },
}

const ABBREVIATIONS = new Set([
  'dr', 'dra', 'sr', 'sra', 'prof', 'profa',
  'mr', 'mrs', 'ms', 'st', 'vs', 'etc',
  'ex', 'p.ex', 'e.g', 'i.e', 'fig', 'nº',
  'no', 'vol', 'pag', 'pág', 'art', 'obs',
])

function isWhitespace(ch: string): boolean {
  return /\s/.test(ch)
}

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9'
}

function previousToken(chars: readonly string[], before: number): string {
  let j = before
  while (j > 0 && !isWhitespace(chars[j - 1]!) && !"([{\"'".includes(chars[j - 1]!)) {
    j--
  }
  return chars.slice(j, before).join('')
}

function splitSentences(text: string): string[] {
  const chars = Array.from(text)
  const sentences: string[] = []
  let start = 0
  let i = 0
  while (i < chars.length) {
    const ch = chars[i]!
    if (ch === '.' || ch === '!' || ch === '?') {
      const isEnd = i + 1 === chars.length
      const nextIsSpace = i + 1 < chars.length && isWhitespace(chars[i + 1]!)
      if (isEnd || nextIsSpace) {
        let shouldSplit = true
        if (ch === '.') {
          if (i > 0 && chars[i - 1] === '.') {
            shouldSplit = true
          } else if (i > 0 && isDigit(chars[i - 1]!) && i + 1 < chars.length && isDigit(chars[i + 1]!)) {
            shouldSplit = false
          } else {
            const token = previousToken(chars, i).toLowerCase()
            if (ABBREVIATIONS.has(token)) {
              shouldSplit = false
            }
          }
        }
        if (shouldSplit) {
          const part = chars.slice(start, i + 1).join('').trim()
          if (part.length > 0) sentences.push(part)
          let j = i + 1
          while (j < chars.length && isWhitespace(chars[j]!)) j++
          start = j
          i = j
          continue
        }
      }
    }
    i++
  }
  if (start < chars.length) {
    const tail = chars.slice(start).join('').trim()
    if (tail.length > 0) sentences.push(tail)
  }
  return sentences
}

function splitLongSentence(sentence: string, limit: number): string[] {
  let remaining = Array.from(sentence)
  const out: string[] = []
  while (remaining.length > 0) {
    if (remaining.length <= limit) {
      const part = remaining.join('').trim()
      if (part.length > 0) out.push(part)
      break
    }

    let splitAt: number | null = null
    let includePunct = false
    for (let idx = limit - 1; idx >= 0; idx--) {
      const ch = remaining[idx]
      if ((ch === ',' || ch === ';') && idx + 1 < remaining.length && remaining[idx + 1] === ' ') {
        splitAt = idx + 1
        includePunct = true
        break
      }
    }

    if (splitAt === null) {
      for (let idx = limit; idx >= 1; idx--) {
        if (idx < remaining.length && remaining[idx] === ' ') {
          splitAt = idx
          break
        }
      }
    }

    if (splitAt !== null && splitAt > 0) {
      const slice = remaining.slice(0, splitAt).join('').trim()
      if (slice.length > 0) out.push(slice)
      let nextStart = splitAt
      if (includePunct && nextStart < remaining.length && remaining[nextStart] === ' ') {
        nextStart++
      } else {
        while (nextStart < remaining.length && remaining[nextStart] === ' ') nextStart++
      }
      remaining = remaining.slice(nextStart)
    } else {
      const slice = remaining.slice(0, limit).join('').trim()
      if (slice.length > 0) out.push(slice)
      remaining = remaining.slice(limit)
    }
  }
  return out
}

export const VoiceSpeechChunker = {
  split(text: string, maxChunkScalars = 180): string[] {
    const normalized = collapseWhitespace(text)
    if (normalized.length === 0) return []
    const limit = Math.max(1, maxChunkScalars)

    const sentences = splitSentences(normalized)
    const chunks: string[] = []
    for (const sentence of sentences) {
      const trimmed = sentence.trim()
      if (trimmed.length === 0) continue
      if (Array.from(trimmed).length <= limit) {
        chunks.push(trimmed)
      } else {
        chunks.push(...splitLongSentence(trimmed, limit))
      }
    }
    return chunks
  },
}

function clampRate(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback
  return Math.min(Math.max(value, min), max)
}

export class VoiceReplyPlayback {
  readonly config: VoicePlaybackConfig
  state: VoiceReplyPlaybackState

  constructor(config: VoicePlaybackConfig = DEFAULT_VOICE_PLAYBACK_CONFIG, state?: VoiceReplyPlaybackState) {
    this.config = { ...config }
    this.state = state
      ? { ...state, queue: [...state.queue] }
      : {
          status: 'idle',
          rate: clampRate(config.defaultRate, config.minRate, config.maxRate, 1.0),
          currentChunk: null,
          queue: [],
          lastInterruptedReplyId: null,
          completedChunkCount: 0,
        }
  }

  enqueue(replyId: string, markdown: string, locale: VoiceLocale = 'pt-BR'): VoicePlaybackChunk[] {
    const sanitized = VoiceSpeechSanitizer.sanitize(markdown, locale)
    if (sanitized.length === 0) return []
    const parts = VoiceSpeechChunker.split(sanitized, this.config.maxChunkScalars)
    const available = Math.max(0, this.config.maxQueueChunks - this.state.queue.length)
    if (available === 0) return []
    const accepted: VoicePlaybackChunk[] = parts.slice(0, available).map((text, index) => ({
      id: `${replyId}#${index}`,
      replyId,
      text,
      locale,
    }))
    this.state.queue.push(...accepted)
    return accepted
  }

  play(): void {
    if (this.state.status === 'playing' && this.state.currentChunk !== null) return
    if (this.state.currentChunk === null) {
      if (this.state.queue.length > 0) {
        this.state.currentChunk = this.state.queue.shift() ?? null
      } else {
        this.state.status = 'idle'
        return
      }
    }
    this.state.status = 'playing'
  }

  pause(): void {
    if (this.state.status === 'playing') {
      this.state.status = 'paused'
    }
  }

  resume(): void {
    if (this.state.status === 'paused' && this.state.currentChunk !== null) {
      this.state.status = 'playing'
    }
  }

  skipNext(): void {
    if (this.state.currentChunk === null && this.state.queue.length === 0) {
      this.state.status = 'idle'
      return
    }
    if (this.state.queue.length > 0) {
      this.state.currentChunk = this.state.queue.shift() ?? null
    } else {
      this.state.currentChunk = null
      this.state.status = 'idle'
    }
  }

  advanceCompleted(): void {
    if (this.state.currentChunk !== null) {
      this.state.completedChunkCount += 1
    }
    if (this.state.queue.length > 0) {
      this.state.currentChunk = this.state.queue.shift() ?? null
    } else {
      this.state.currentChunk = null
      this.state.status = 'idle'
    }
  }

  stop(): void {
    this.state.currentChunk = null
    this.state.queue = []
    this.state.status = 'stopped'
  }

  setRate(rate: number): void {
    if (!Number.isFinite(rate)) return
    this.state.rate = clampRate(rate, this.config.minRate, this.config.maxRate, this.state.rate)
  }

  bargeIn(): void {
    const activeReply = this.state.currentChunk?.replyId ?? this.state.queue[0]?.replyId ?? null
    if (activeReply !== null) {
      this.state.lastInterruptedReplyId = activeReply
    }
    this.state.currentChunk = null
    this.state.queue = []
    this.state.status = 'bargedIn'
  }
}
