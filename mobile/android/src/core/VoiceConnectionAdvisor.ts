// Pure, deterministic connectivity classifier and advisor for 4G vs HomeLink LAN vs VPN/Tunnel.
// Exact parity with mobile/ios/Core/Sources/TucanoCore/VoiceConnectionAdvisor.swift.

export type VoiceAdvisorLocale = 'pt-BR' | 'en-US'

export type VoiceEndpointKind = 'cloudHttps' | 'homeLan' | 'vpnTunnel' | 'invalid'

export type VoiceNetworkTransport = 'wifi' | 'cellular' | 'offline'

export type VoiceLocalNetworkPermission = 'granted' | 'denied' | 'unknown'

export type VoiceTlsPinState = 'valid' | 'mismatch' | 'unpinned'

export type VoiceConnectionStatus =
  | 'ready'
  | 'offlineQueueOnly'
  | 'homeLanUnreachableOnCellular'
  | 'localNetworkDenied'
  | 'tlsPinMismatch'
  | 'invalidEndpoint'

export interface VoiceConnectionInput {
  serverUrl: string
  transport: VoiceNetworkTransport
  localNetworkPermission?: VoiceLocalNetworkPermission
  tlsPinState?: VoiceTlsPinState
  requireTlsForRemote?: boolean
  locale?: VoiceAdvisorLocale
}

export interface VoiceConnectionAdvice {
  endpointKind: VoiceEndpointKind
  status: VoiceConnectionStatus
  shouldAttemptSocket: boolean
  shouldQueueLocally: boolean
  requiresRePair: boolean
  requiresSettingsAction: boolean
  message: string
}

const isForbiddenUrlScalar = (value: number): boolean => {
  if (
    value <= 0x20 ||
    value === 0x7f ||
    value === 0xa0 ||
    value === 0xfeff ||
    value === 0x200e ||
    value === 0x200f ||
    value === 0x3000
  ) {
    return true
  }
  if (value >= 0x2000 && value <= 0x200b) return true
  if (value >= 0x202a && value <= 0x202e) return true
  if (value >= 0x2066 && value <= 0x2069) return true
  return false
}

const isAsciiDigits = (text: string): boolean => {
  if (!text.length) return false
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code < 0x30 || code > 0x39) return false
  }
  return true
}

const isValidPort = (text: string): boolean => {
  if (!text.length || text.length > 5 || !isAsciiDigits(text)) return false
  const value = Number(text)
  return Number.isInteger(value) && value >= 1 && value <= 65535
}

const parseStrictIPv4 = (labels: string[]): [number, number, number, number] | null => {
  if (labels.length !== 4) return null
  const octets: number[] = []
  for (const label of labels) {
    if (!isAsciiDigits(label) || label.length > 3) return null
    if (label.length > 1 && label.startsWith('0')) return null
    const n = Number(label)
    if (!Number.isInteger(n) || n < 0 || n > 255) return null
    octets.push(n)
  }
  return [octets[0]!, octets[1]!, octets[2]!, octets[3]!]
}

const isValidHostname = (host: string): boolean => {
  if (!host.length || host.length > 253) return false
  const labels = host.split('.')
  for (const label of labels) {
    if (!label.length || label.length > 63) return false
    if (label.startsWith('-') || label.endsWith('-')) return false
    for (let i = 0; i < label.length; i++) {
      const v = label.charCodeAt(i)
      const isLower = v >= 0x61 && v <= 0x7a
      const isDigit = v >= 0x30 && v <= 0x39
      const isHyphen = v === 0x2d
      if (!(isLower || isDigit || isHyphen)) return false
    }
  }
  return true
}

const isValidIPv6Literal = (host: string): boolean => {
  if (!host.length || !host.includes(':') || host.includes(':::')) return false
  for (let i = 0; i < host.length; i++) {
    const v = host.charCodeAt(i)
    const isHex = (v >= 0x30 && v <= 0x39) || (v >= 0x61 && v <= 0x66)
    if (!(isHex || v === 0x3a)) return false
  }
  const doubleColonCount = host.split('::').length - 1
  if (doubleColonCount > 1) return false
  if (doubleColonCount === 0) {
    const groups = host.split(':')
    if (groups.length !== 8) return false
    return groups.every((g) => g.length > 0 && g.length <= 4)
  }
  const [left = '', right = ''] = host.split('::')
  const leftGroups = left.length ? left.split(':') : []
  const rightGroups = right.length ? right.split(':') : []
  if (leftGroups.length + rightGroups.length >= 8) return false
  return (
    leftGroups.every((g) => g.length > 0 && g.length <= 4) &&
    rightGroups.every((g) => g.length > 0 && g.length <= 4)
  )
}

/**
 * Normalizes and classifies an endpoint URL.
 *
 * TLS rule for `vpnTunnel` (`100.64.0.0/10` and `*.ts.net`):
 * - `https://` is always accepted.
 * - `http://` is accepted only when `requireTlsForRemote` is `false`.
 */
export function classifyEndpoint(rawUrl: string, requireTlsForRemote = true): VoiceEndpointKind {
  if (!rawUrl.length) return 'invalid'
  for (const ch of rawUrl) {
    const cp = ch.codePointAt(0)
    if (cp === undefined || isForbiddenUrlScalar(cp)) return 'invalid'
  }

  const schemeSep = rawUrl.indexOf('://')
  if (schemeSep <= 0) return 'invalid'
  const scheme = rawUrl.slice(0, schemeSep).toLowerCase()
  if (scheme !== 'http' && scheme !== 'https') return 'invalid'

  const remainder = rawUrl.slice(schemeSep + 3)
  let authorityEnd = remainder.length
  for (let i = 0; i < remainder.length; i++) {
    const ch = remainder[i]
    if (ch === '/' || ch === '?' || ch === '#') {
      authorityEnd = i
      break
    }
  }
  const authority = remainder.slice(0, authorityEnd)
  if (!authority.length || authority.includes('@') || authority.includes('\\')) return 'invalid'

  let host = ''
  let isBracketedIPv6 = false

  if (authority.startsWith('[')) {
    const closeIndex = authority.indexOf(']')
    if (closeIndex < 0) return 'invalid'
    const rawHost = authority.slice(1, closeIndex).toLowerCase()
    const afterBracket = authority.slice(closeIndex + 1)
    if (afterBracket.length) {
      if (!afterBracket.startsWith(':')) return 'invalid'
      if (!isValidPort(afterBracket.slice(1))) return 'invalid'
    }
    if (!isValidIPv6Literal(rawHost)) return 'invalid'
    host = rawHost
    isBracketedIPv6 = true
  } else {
    if (authority.includes('[') || authority.includes(']')) return 'invalid'
    const parts = authority.split(':')
    if (parts.length > 2) return 'invalid'
    if (parts.length === 2 && !isValidPort(parts[1] ?? '')) return 'invalid'
    let normalized = (parts[0] ?? '').toLowerCase()
    if (normalized.length > 1 && normalized.endsWith('.')) {
      normalized = normalized.slice(0, -1)
    }
    if (!normalized.length || normalized.endsWith('.')) return 'invalid'
    host = normalized
  }

  if (isBracketedIPv6) {
    if (host === '::1') return 'homeLan'
    return scheme === 'https' || !requireTlsForRemote ? 'cloudHttps' : 'invalid'
  }

  if (host === 'localhost') return 'homeLan'

  if (host.endsWith('.local')) {
    if (!isValidHostname(host) || host.length <= '.local'.length) return 'invalid'
    return 'homeLan'
  }

  const labels = host.split('.')
  if (labels.length === 4 && labels.every(isAsciiDigits)) {
    const octets = parseStrictIPv4(labels)
    if (!octets) return 'invalid'
    const [a, b] = octets
    if (
      a === 127 ||
      a === 10 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254)
    ) {
      return 'homeLan'
    }
    if (a === 100 && b >= 64 && b <= 127) {
      return scheme === 'https' || !requireTlsForRemote ? 'vpnTunnel' : 'invalid'
    }
    if (a === 0) return 'invalid'
    return scheme === 'https' || !requireTlsForRemote ? 'cloudHttps' : 'invalid'
  }

  if (!isValidHostname(host) || labels.length < 2) return 'invalid'
  const lastLabel = labels[labels.length - 1] ?? ''
  if (!lastLabel.length || isAsciiDigits(lastLabel)) return 'invalid'

  if (host.endsWith('.ts.net')) {
    if (labels.length < 3) return 'invalid'
    return scheme === 'https' || !requireTlsForRemote ? 'vpnTunnel' : 'invalid'
  }

  return scheme === 'https' || !requireTlsForRemote ? 'cloudHttps' : 'invalid'
}

export function adviseVoiceConnection(input: VoiceConnectionInput): VoiceConnectionAdvice {
  const requireTlsForRemote = input.requireTlsForRemote ?? true
  const localNetworkPermission = input.localNetworkPermission ?? 'unknown'
  const tlsPinState = input.tlsPinState ?? 'unpinned'
  const locale: VoiceAdvisorLocale = input.locale ?? 'pt-BR'
  const isEn = locale === 'en-US'
  const endpointKind = classifyEndpoint(input.serverUrl, requireTlsForRemote)

  if (endpointKind === 'invalid') {
    return {
      endpointKind: 'invalid',
      status: 'invalidEndpoint',
      shouldAttemptSocket: false,
      shouldQueueLocally: false,
      requiresRePair: true,
      requiresSettingsAction: false,
      message: isEn
        ? 'Invalid server address. Pair again using a valid HTTPS or local network link.'
        : 'Endereço do servidor inválido. Pareie novamente com um link HTTPS válido ou da rede local.',
    }
  }

  // Never bypass TLS certificate pin mismatch.
  if (tlsPinState === 'mismatch') {
    return {
      endpointKind,
      status: 'tlsPinMismatch',
      shouldAttemptSocket: false,
      shouldQueueLocally: true,
      requiresRePair: true,
      requiresSettingsAction: false,
      message: isEn
        ? 'Server certificate does not match the paired pin. Connection blocked for safety; pair again.'
        : 'Certificado do servidor diferente do pareado. Conexão bloqueada por segurança; pareie novamente.',
    }
  }

  if (input.transport === 'offline') {
    return {
      endpointKind,
      status: 'offlineQueueOnly',
      shouldAttemptSocket: false,
      shouldQueueLocally: true,
      requiresRePair: false,
      requiresSettingsAction: false,
      message: isEn
        ? 'Currently offline. Your messages stay queued locally until the network returns.'
        : 'Sem conexão no momento. Suas mensagens ficam na fila local até a rede voltar.',
    }
  }

  if (endpointKind === 'homeLan' && input.transport === 'cellular') {
    return {
      endpointKind,
      status: 'homeLanUnreachableOnCellular',
      shouldAttemptSocket: false,
      shouldQueueLocally: true,
      requiresRePair: false,
      requiresSettingsAction: false,
      message: isEn
        ? 'Local network address is unreachable on cellular. Messages stay queued until you join home Wi-Fi or use HTTPS/cloud.'
        : 'Endereço da rede local não responde no 4G/5G. Suas mensagens ficam na fila até conectar ao Wi-Fi de casa ou usar HTTPS/nuvem.',
    }
  }

  if (endpointKind === 'homeLan' && input.transport === 'wifi' && localNetworkPermission === 'denied') {
    return {
      endpointKind,
      status: 'localNetworkDenied',
      shouldAttemptSocket: false,
      shouldQueueLocally: true,
      requiresRePair: false,
      requiresSettingsAction: true,
      message: isEn
        ? 'Local Network permission denied. Allow access in device Settings to reach your home computer.'
        : 'Permissão de Rede Local negada. Libere o acesso nos Ajustes do aparelho para falar com o computador de casa.',
    }
  }

  return {
    endpointKind,
    status: 'ready',
    shouldAttemptSocket: true,
    shouldQueueLocally: false,
    requiresRePair: false,
    requiresSettingsAction: false,
    message: isEn
      ? 'Connection ready for voice and messaging.'
      : 'Conexão pronta para envio e voz.',
  }
}

/**
 * Overflow-safe exponential backoff with deterministic 32-bit jitter (±15% when `jitterSeed !== 0`).
 * Exact bit parity with Swift `VoiceConnectionAdvisor.reconnectDelayMs`.
 */
export function reconnectDelayMs(
  attempt: number,
  baseMs = 1_000,
  maxMs = 60_000,
  jitterSeed = 0
): number {
  if (attempt <= 0 || baseMs <= 0 || maxMs <= 0) return 0
  const clampedBase = Math.min(Math.trunc(baseMs), Math.trunc(maxMs))
  const clampedMax = Math.trunc(maxMs)
  const shift = Math.min(Math.trunc(attempt) - 1, 30)
  const factor = Math.pow(2, shift)
  const rawDelay = clampedBase > Math.floor(clampedMax / factor) ? clampedMax : clampedBase * factor

  if (jitterSeed === 0) return rawDelay

  const s32 = Math.trunc(jitterSeed) >>> 0
  const a32 = Math.trunc(attempt) >>> 0
  let x = (s32 ^ Math.imul(a32, 0x9e3779b1)) >>> 0
  x = (x ^ (x >>> 16)) >>> 0
  x = Math.imul(x, 0x7feb352d) >>> 0
  x = (x ^ (x >>> 15)) >>> 0
  x = Math.imul(x, 0x846ca68b) >>> 0
  x = (x ^ (x >>> 16)) >>> 0
  const bucket = (x % 3001) - 1500
  const delta = Math.trunc((rawDelay * bucket) / 10_000)
  const jittered = rawDelay + delta
  return Math.max(0, Math.min(clampedMax, jittered))
}

export const VoiceConnectionAdvisor = {
  classifyEndpoint,
  advise: adviseVoiceConnection,
  reconnectDelayMs,
} as const
