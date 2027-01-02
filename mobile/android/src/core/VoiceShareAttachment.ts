export type VoiceShareKind = 'text' | 'url' | 'pdf' | 'image'

export type VoiceShareAttachmentError =
  | 'emptyPayload'
  | 'unsupportedScheme'
  | 'forbiddenCharacters'
  | 'userinfoNotAllowed'
  | 'unsupportedMime'
  | 'fileTooLarge'
  | 'invalidFilename'
  | 'invalidUrl'

export interface VoiceShareLimits {
  maxFileBytes: number
  maxTextScalars: number
  maxUrlScalars: number
  maxFilenameScalars: number
}

export const DEFAULT_VOICE_SHARE_LIMITS: VoiceShareLimits = {
  maxFileBytes: 10 * 1024 * 1024,
  maxTextScalars: 8_000,
  maxUrlScalars: 2_048,
  maxFilenameScalars: 120,
}

export interface VoiceShareAttachment {
  kind: VoiceShareKind
  text?: string | null
  url?: string | null
  mimeType?: string | null
  filename?: string | null
  byteSize?: number | null
  truncated: boolean
}

export type VoiceShareResult =
  | { ok: true; value: VoiceShareAttachment }
  | { ok: false; error: VoiceShareAttachmentError }

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/heic',
  'text/plain',
  'text/markdown',
])

const FORBIDDEN_BIDI_PERCENT = [
  '%E2%80%8E',
  '%E2%80%8F',
  '%E2%80%AA',
  '%E2%80%AB',
  '%E2%80%AC',
  '%E2%80%AD',
  '%E2%80%AE',
  '%E2%81%A6',
  '%E2%81%A7',
  '%E2%81%A8',
  '%E2%81%A9',
]

// Preserve leading UTF-8 BOM (0xEF 0xBB 0xBF) and strictly reject invalid byte sequences.
const strictUtf8Decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

function isBidiOrBOM(cp: number): boolean {
  return (
    cp === 0xfeff ||
    cp === 0x200e ||
    cp === 0x200f ||
    (cp >= 0x202a && cp <= 0x202e) ||
    (cp >= 0x2066 && cp <= 0x2069)
  )
}

function isControlOrBidiOrBOM(cp: number): boolean {
  return cp <= 0x1f || cp === 0x7f || isBidiOrBOM(cp)
}

function hasForbiddenTextChars(value: string): boolean {
  for (const ch of value) {
    const cp = ch.codePointAt(0)!
    if (isBidiOrBOM(cp)) return true
    if (cp === 0x0a || cp === 0x0d || cp === 0x09) continue
    if (cp <= 0x1f || cp === 0x7f) return true
  }
  return false
}

function hasForbiddenUrlChars(value: string): boolean {
  for (const ch of value) {
    if (isControlOrBidiOrBOM(ch.codePointAt(0)!)) return true
  }
  const upper = value.toUpperCase()
  if (upper.includes('%EF%BB%BF')) return true
  for (const seq of FORBIDDEN_BIDI_PERCENT) {
    if (upper.includes(seq)) return true
  }
  for (let i = 0; i + 2 < upper.length; i++) {
    if (upper[i] === '%') {
      const hex = upper.slice(i + 1, i + 3)
      if (/^[0-9A-F]{2}$/.test(hex)) {
        const code = parseInt(hex, 16)
        if (code <= 0x1f || code === 0x7f) return true
        i += 2
      }
    }
  }
  return false
}

export function decodeUTF8PreservingBOM(bytes: Uint8Array): string | null {
  try {
    return strictUtf8Decoder.decode(bytes)
  } catch {
    return null
  }
}

export function normalizeShareMimeType(raw: string): string {
  const base = raw.split(';', 1)[0] ?? raw
  return base.trim().toLowerCase()
}

export function defaultShareFilename(mimeType: string): string {
  switch (normalizeShareMimeType(mimeType)) {
    case 'application/pdf':
      return 'documento.pdf'
    case 'image/png':
      return 'imagem.png'
    case 'image/jpeg':
      return 'imagem.jpg'
    case 'image/webp':
      return 'imagem.webp'
    case 'image/heic':
      return 'imagem.heic'
    case 'text/markdown':
      return 'nota.md'
    case 'text/plain':
      return 'nota.txt'
    default:
      return 'arquivo'
  }
}

export function sanitizeShareFilename(
  raw: string | null | undefined,
  mimeType: string,
  limits: VoiceShareLimits = DEFAULT_VOICE_SHARE_LIMITS,
): string {
  const fallback = defaultShareFilename(mimeType)
  if (!raw) return fallback

  let cleaned = ''
  for (const ch of raw) {
    if (!isControlOrBidiOrBOM(ch.codePointAt(0)!)) cleaned += ch
  }

  const parts = cleaned.split(/[/\\]/).filter(Boolean)
  const lastPart = parts[parts.length - 1]
  if (!lastPart) return fallback

  let base = lastPart.trim().replace(/[<>:"|?*]/g, '-').trim()
  base = base.replace(/^[\s.]+/, '').trim()
  if (!base || base === '.' || base === '..') return fallback

  const scalars = [...base]
  if (scalars.length > limits.maxFilenameScalars) {
    const dot = base.lastIndexOf('.')
    if (dot > 0) {
      const ext = base.slice(dot)
      const extLen = [...ext].length
      if (extLen > 1 && extLen < limits.maxFilenameScalars) {
        const stemScalars = [...base.slice(0, dot)].slice(0, limits.maxFilenameScalars - extLen)
        return stemScalars.join('') + ext
      }
    }
    return scalars.slice(0, limits.maxFilenameScalars).join('')
  }
  return base
}

export function voiceSharePromptHint(
  attachment: Pick<VoiceShareAttachment, 'kind' | 'url' | 'mimeType' | 'filename'>,
  locale = 'pt-BR',
): string {
  const isPt = locale.toLowerCase().startsWith('pt')
  const safeName = attachment.filename ?? defaultShareFilename(attachment.mimeType ?? 'application/octet-stream')
  switch (attachment.kind) {
    case 'url': {
      const target = attachment.url ?? ''
      return isPt ? `Sobre este link: ${target}` : `About this link: ${target}`
    }
    case 'pdf':
      return isPt ? `Sobre o PDF ${safeName}:` : `About the PDF ${safeName}:`
    case 'image':
      return isPt ? `Sobre esta imagem (${safeName}):` : `About this image (${safeName}):`
    case 'text':
      if (attachment.filename) {
        return isPt ? `Sobre o arquivo ${attachment.filename}:` : `About the file ${attachment.filename}:`
      }
      return isPt ? 'Sobre este texto:' : 'About this text:'
  }
}

/** Strict validator and sanitizer for Share-to-Speak payloads (URL, text, PDF, image). */
export const VoiceShareValidator = {
  allowedMimeTypes: ALLOWED_MIME_TYPES,
  decodeUTF8PreservingBOM,
  normalizeMimeType: normalizeShareMimeType,
  defaultFilename: defaultShareFilename,
  sanitizeFilename: sanitizeShareFilename,
  promptHint: voiceSharePromptHint,

  validateUrl(raw: string, limits: VoiceShareLimits = DEFAULT_VOICE_SHARE_LIMITS): VoiceShareResult {
    if (hasForbiddenUrlChars(raw)) return { ok: false, error: 'forbiddenCharacters' }
    const trimmed = raw.trim()
    if (!trimmed) return { ok: false, error: 'emptyPayload' }
    if ([...trimmed].length > limits.maxUrlScalars) return { ok: false, error: 'invalidUrl' }

    const colonIdx = trimmed.indexOf(':')
    if (colonIdx < 0) return { ok: false, error: 'invalidUrl' }
    const scheme = trimmed.slice(0, colonIdx).toLowerCase()
    if (scheme !== 'http' && scheme !== 'https') return { ok: false, error: 'unsupportedScheme' }

    const afterColon = trimmed.slice(colonIdx + 1)
    if (!afterColon.startsWith('//')) return { ok: false, error: 'invalidUrl' }
    const rest = afterColon.slice(2)
    const endMatch = rest.search(/[/?#]/)
    const authority = endMatch < 0 ? rest : rest.slice(0, endMatch)
    if (!authority) return { ok: false, error: 'invalidUrl' }
    if (authority.includes('@')) return { ok: false, error: 'userinfoNotAllowed' }

    try {
      const parsed = new URL(trimmed)
      if (!parsed.hostname) return { ok: false, error: 'invalidUrl' }
    } catch {
      return { ok: false, error: 'invalidUrl' }
    }
    return { ok: true, value: { kind: 'url', url: trimmed, truncated: false } }
  },

  validateUrlBytes(bytes: Uint8Array, limits: VoiceShareLimits = DEFAULT_VOICE_SHARE_LIMITS): VoiceShareResult {
    const decoded = decodeUTF8PreservingBOM(bytes)
    if (decoded === null) return { ok: false, error: 'forbiddenCharacters' }
    return VoiceShareValidator.validateUrl(decoded, limits)
  },

  validateText(raw: string, limits: VoiceShareLimits = DEFAULT_VOICE_SHARE_LIMITS): VoiceShareResult {
    if (hasForbiddenTextChars(raw)) return { ok: false, error: 'forbiddenCharacters' }
    const trimmed = raw.trim()
    if (!trimmed) return { ok: false, error: 'emptyPayload' }
    const scalars = [...trimmed]
    if (scalars.length > limits.maxTextScalars) {
      return {
        ok: true,
        value: {
          kind: 'text',
          text: scalars.slice(0, limits.maxTextScalars).join(''),
          truncated: true,
        },
      }
    }
    return { ok: true, value: { kind: 'text', text: trimmed, truncated: false } }
  },

  validateFile(
    params: { mimeType: string; filename?: string | null; byteSize: number },
    limits: VoiceShareLimits = DEFAULT_VOICE_SHARE_LIMITS,
  ): VoiceShareResult {
    const normalizedMime = normalizeShareMimeType(params.mimeType)
    if (!ALLOWED_MIME_TYPES.has(normalizedMime)) return { ok: false, error: 'unsupportedMime' }
    if (!Number.isFinite(params.byteSize) || params.byteSize <= 0) return { ok: false, error: 'emptyPayload' }
    if (params.byteSize > limits.maxFileBytes) return { ok: false, error: 'fileTooLarge' }
    const safeName = sanitizeShareFilename(params.filename, normalizedMime, limits)
    const kind: VoiceShareKind =
      normalizedMime === 'application/pdf' ? 'pdf' : normalizedMime.startsWith('image/') ? 'image' : 'text'
    return {
      ok: true,
      value: {
        kind,
        mimeType: normalizedMime,
        filename: safeName,
        byteSize: params.byteSize,
        truncated: false,
      },
    }
  },
}
