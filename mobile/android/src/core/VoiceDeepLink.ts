/**
 * A parsed `tucano://speak` launcher deep link.
 *
 * Pure TypeScript 1:1 mirror of `mobile/ios/Core/Sources/TucanoCore/VoiceDeepLink.swift`.
 * Human-in-the-loop by construction: there is intentionally **no** `autoSend`, `send`,
 * `confirm`, or `approve` field. Any unknown query parameters passed in a URL are
 * completely ignored so a link can only prefill a draft preview.
 */

export type VoiceDeepLinkSource = 'action_button' | 'shortcut' | 'widget' | 'share' | 'siri' | 'unknown'

export const VOICE_DEEP_LINK_SCHEME = 'tucano'
export const VOICE_DEEP_LINK_HOST = 'speak'
export const VOICE_DEEP_LINK_MAX_AGENT_LENGTH = 64
export const VOICE_DEEP_LINK_MAX_TEXT_LENGTH = 2000

const KNOWN_SOURCES = new Set<VoiceDeepLinkSource>([
  'action_button',
  'shortcut',
  'widget',
  'share',
  'siri',
  'unknown',
])

const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const UTF8_ENCODER = new TextEncoder()

export interface VoiceDeepLinkFields {
  agent?: string | null
  text?: string | null
  source?: VoiceDeepLinkSource
}

export interface VoiceDeepLinkJSON {
  agent?: string | null
  text?: string | null
  source?: string
}

export function normalizeVoiceDeepLinkSource(raw: string | null | undefined): VoiceDeepLinkSource {
  if (typeof raw !== 'string') return 'unknown'
  const normalized = raw.trim().toLowerCase() as VoiceDeepLinkSource
  return KNOWN_SOURCES.has(normalized) ? normalized : 'unknown'
}

export class VoiceDeepLink {
  static readonly scheme = VOICE_DEEP_LINK_SCHEME
  static readonly host = VOICE_DEEP_LINK_HOST
  static readonly maxAgentLength = VOICE_DEEP_LINK_MAX_AGENT_LENGTH
  static readonly maxTextLength = VOICE_DEEP_LINK_MAX_TEXT_LENGTH

  readonly agent: string | null
  readonly text: string | null
  readonly source: VoiceDeepLinkSource

  constructor(fields: VoiceDeepLinkFields = {}) {
    this.agent = fields.agent ?? null
    this.text = fields.text ?? null
    this.source = fields.source ?? 'unknown'
  }

  /** Canonical `tucano://speak` URL string built from the sanitized copy of this link. */
  get urlString(): string {
    return VoiceDeepLink.build(this)
  }

  /** Sanitized copy matching `parse`'s normalization and length limits. */
  get sanitized(): VoiceDeepLink {
    return VoiceDeepLink.sanitize(this)
  }

  equals(other: VoiceDeepLink | null | undefined): boolean {
    if (!other) return false
    return this.agent === other.agent && this.text === other.text && this.source === other.source
  }

  toJSON(): { agent?: string; text?: string; source: VoiceDeepLinkSource } {
    const out: { agent?: string; text?: string; source: VoiceDeepLinkSource } = { source: this.source }
    if (this.agent !== null) out.agent = this.agent
    if (this.text !== null) out.text = this.text
    return out
  }

  static fromJSON(json: VoiceDeepLinkJSON): VoiceDeepLink {
    return new VoiceDeepLink({
      agent: typeof json.agent === 'string' ? json.agent : null,
      text: typeof json.text === 'string' ? json.text : null,
      source: normalizeVoiceDeepLinkSource(json.source),
    })
  }

  /**
   * Parses a raw `tucano://speak` URL string strictly.
   *
   * Mirrors `VoiceDeepLink.swift` 1:1:
   * - Only `tucano://speak` (case-insensitive scheme and host), no userinfo, no port,
   *   empty path or `/`.
   * - Rejects ASCII control characters, raw spaces/newlines/tabs, and Unicode bidi
   *   override/isolate/BOM characters both raw and after percent-decoding in known params.
   * - Treats `+` explicitly as space in query values and keys (matching `URLSearchParams`),
   *   while `build` encodes spaces as `%20` and literal `+` as `%2B` (RFC 3986).
   * - Ignores unknown query parameters (including `autoSend`, `send`, `confirm`, `approve`).
   */
  static parse(raw: string): VoiceDeepLink | null {
    if (raw.length === 0) return null
    if (hasForbiddenScalar(raw, false)) return null
    if (raw.includes(' ')) return null

    const hashIndex = raw.indexOf('#')
    const withoutFragment = hashIndex >= 0 ? raw.slice(0, hashIndex) : raw

    const schemeSep = withoutFragment.indexOf('://')
    if (schemeSep < 0) return null
    const schemePart = withoutFragment.slice(0, schemeSep)
    if (schemePart.toLowerCase() !== VOICE_DEEP_LINK_SCHEME) return null

    const rest = withoutFragment.slice(schemeSep + 3)
    const qIndex = rest.indexOf('?')
    const beforeQuery = qIndex >= 0 ? rest.slice(0, qIndex) : rest
    const rawQuery = qIndex >= 0 ? rest.slice(qIndex + 1) : null

    const slashIndex = beforeQuery.indexOf('/')
    const authority = slashIndex >= 0 ? beforeQuery.slice(0, slashIndex) : beforeQuery
    const path = slashIndex >= 0 ? beforeQuery.slice(slashIndex) : ''

    // Reject empty host, userinfo (user:pass@), ports (speak:8080), and backslashes.
    if (authority.length === 0) return null
    if (authority.includes('@') || authority.includes(':') || authority.includes('\\')) return null
    if (authority.toLowerCase() !== VOICE_DEEP_LINK_HOST) return null
    if (path !== '' && path !== '/') return null

    let agent: string | null = null
    let text: string | null = null
    let source: VoiceDeepLinkSource = 'unknown'
    const seen = new Set<string>()

    if (rawQuery !== null && rawQuery.length > 0) {
      for (const part of rawQuery.split('&')) {
        if (part.length === 0) continue
        const eqIndex = part.indexOf('=')
        const rawKey = eqIndex >= 0 ? part.slice(0, eqIndex) : part
        const rawValue = eqIndex >= 0 ? part.slice(eqIndex + 1) : ''

        const key = decodeQueryComponent(rawKey)
        const value = decodeQueryComponent(rawValue)
        if (key === null || value === null) return null

        if (seen.has(key)) continue
        seen.add(key)

        switch (key) {
          case 'agent':
            if (hasForbiddenScalar(value, false)) return null
            agent = normalizeAgent(value)
            break
          case 'text':
            if (hasForbiddenScalar(value, true)) return null
            text = normalizeText(value)
            break
          case 'source':
            if (hasForbiddenScalar(value, false)) return null
            source = normalizeVoiceDeepLinkSource(value)
            break
          default:
            // Explicitly ignore unknown params (including autoSend, send, confirm, approve).
            break
        }
      }
    }

    return new VoiceDeepLink({ agent, text, source })
  }

  /** Returns a sanitized copy with forbidden scalars stripped, normalized whitespace,
   *  leading `@` stripped from `agent`, and lengths capped by Unicode code points. */
  static sanitize(link: VoiceDeepLink): VoiceDeepLink {
    const cleanAgent = link.agent !== null ? normalizeAgent(stripForbiddenScalars(link.agent, false)) : null
    const cleanText = link.text !== null ? normalizeText(stripForbiddenScalars(link.text, true)) : null
    return new VoiceDeepLink({ agent: cleanAgent, text: cleanText, source: link.source })
  }

  /** Builds a canonical `tucano://speak` URL with deterministically ordered query params
   *  (`agent`, `text`, `source`) using RFC 3986 percent-encoding (`%20` for space). */
  static build(link: VoiceDeepLink): string {
    const clean = VoiceDeepLink.sanitize(link)
    const params: string[] = []
    if (clean.agent !== null) params.push(`agent=${encodeQueryComponent(clean.agent)}`)
    if (clean.text !== null) params.push(`text=${encodeQueryComponent(clean.text)}`)
    if (clean.source !== 'unknown') params.push(`source=${encodeQueryComponent(clean.source)}`)
    const base = `${VOICE_DEEP_LINK_SCHEME}://${VOICE_DEEP_LINK_HOST}`
    return params.length === 0 ? base : `${base}?${params.join('&')}`
  }
}

function isForbiddenScalar(cp: number, allowWhitespaceControls: boolean): boolean {
  if (cp <= 0x08 || cp === 0x0b || cp === 0x0c || (cp >= 0x0e && cp <= 0x1f) || cp === 0x7f) {
    return true
  }
  if (!allowWhitespaceControls && (cp === 0x09 || cp === 0x0a || cp === 0x0d)) {
    return true
  }
  if (
    (cp >= 0x202a && cp <= 0x202e) ||
    (cp >= 0x2066 && cp <= 0x2069) ||
    cp === 0x200e ||
    cp === 0x200f ||
    cp === 0xfeff
  ) {
    return true
  }
  return false
}

function hasForbiddenScalar(s: string, allowWhitespaceControls: boolean): boolean {
  for (const ch of s) {
    const cp = ch.codePointAt(0)
    if (cp !== undefined && isForbiddenScalar(cp, allowWhitespaceControls)) return true
  }
  return false
}

function stripForbiddenScalars(s: string, allowWhitespaceControls: boolean): string {
  let out = ''
  for (const ch of s) {
    const cp = ch.codePointAt(0)
    if (cp !== undefined && !isForbiddenScalar(cp, allowWhitespaceControls)) out += ch
  }
  return out
}

function truncateCodePoints(s: string, maxLength: number): string {
  if (maxLength <= 0) return ''
  const points = Array.from(s)
  if (points.length <= maxLength) return s
  return points.slice(0, maxLength).join('')
}

function normalizeAgent(raw: string): string | null {
  let trimmed = raw.trim()
  if (trimmed.startsWith('@')) {
    trimmed = trimmed.slice(1).trim()
  }
  if (trimmed.length === 0) return null
  return truncateCodePoints(trimmed, VOICE_DEEP_LINK_MAX_AGENT_LENGTH)
}

function normalizeText(raw: string): string | null {
  const normalized = raw.replace(/\r\n/g, ' ').replace(/[\r\n\t]/g, ' ')
  const trimmed = normalized.trim()
  if (trimmed.length === 0) return null
  return truncateCodePoints(trimmed, VOICE_DEEP_LINK_MAX_TEXT_LENGTH)
}

function hexValue(code: number): number {
  if (code >= 0x30 && code <= 0x39) return code - 0x30
  if (code >= 0x41 && code <= 0x46) return code - 0x41 + 10
  if (code >= 0x61 && code <= 0x66) return code - 0x61 + 10
  return -1
}

function decodeQueryComponent(raw: string): string | null {
  const input = UTF8_ENCODER.encode(raw)
  const bytes: number[] = []
  let i = 0
  while (i < input.length) {
    const b = input[i]
    if (b === 0x2b) {
      // '+' -> space (explicit parity with Swift VoiceDeepLink.decodeQueryComponent)
      bytes.push(0x20)
      i += 1
    } else if (b === 0x25) {
      if (i + 2 >= input.length) return null
      const hi = hexValue(input[i + 1])
      const lo = hexValue(input[i + 2])
      if (hi < 0 || lo < 0) return null
      bytes.push((hi << 4) | lo)
      i += 3
    } else {
      bytes.push(b)
      i += 1
    }
  }
  try {
    return UTF8_DECODER.decode(new Uint8Array(bytes))
  } catch {
    return null
  }
}

const HEX = '0123456789ABCDEF'

function isUnreserved(b: number): boolean {
  return (
    (b >= 0x41 && b <= 0x5a) ||
    (b >= 0x61 && b <= 0x7a) ||
    (b >= 0x30 && b <= 0x39) ||
    b === 0x2d ||
    b === 0x2e ||
    b === 0x5f ||
    b === 0x7e
  )
}

function encodeQueryComponent(s: string): string {
  const bytes = UTF8_ENCODER.encode(s)
  let out = ''
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]
    if (isUnreserved(b)) {
      out += String.fromCharCode(b)
    } else {
      out += '%' + HEX[b >> 4] + HEX[b & 0x0f]
    }
  }
  return out
}
