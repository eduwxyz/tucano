import { parseURI } from './URI'

/**
 * A Tucano on a computer at home (the desktop app's phone link) has a certificate of its own that
 * no authority vouches for: the QR code carries its fingerprint, and the app talks to that
 * certificate and no other, so someone else on the same Wi-Fi can't stand in for the computer.
 *
 * Here the check itself is native (modules/tucano-pin: the OkHttp under React Native's networking
 * accepts, for a pinned host:port, exactly the certificate whose sha256(DER), base64url, is the pin;
 * Kotlin's Pinned trust manager and its hostname verifier). The core only says which pins there
 * are: a Link or a Pairing registers its origin's pin before its first request there, and
 * `Pin.install` (set by the app to the native module) is handed the whole map each time it changes.
 */

/** The map's key for an origin: its host (lowercased) and its port, always written ("my-mac.local:7412", "x.example.com:443"). */
export function pinKey(origin: string): string | null {
  const u = parseURI(origin)
  if (u === null || u.host === null) return null
  const scheme = u.scheme?.toLowerCase()
  const port = u.port !== -1 ? u.port : scheme === 'https' ? 443 : scheme === 'http' ? 80 : -1
  if (port === -1) return null
  return `${u.host.toLowerCase()}:${port}`
}

const pins: Record<string, string> = {}
let installer: ((pins: Record<string, string>) => void) | null = null
let hasher: ((bytes: Uint8Array) => Promise<Uint8Array>) | null = null

function push(): void {
  installer?.({ ...pins })
}

/** Bytes as base64url, without padding (Base64.getUrlEncoder().withoutPadding()). */
export function base64url(bytes: Uint8Array): string {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
  let out = ''
  let i = 0
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2]
    out += abc[(n >> 18) & 63] + abc[(n >> 12) & 63] + abc[(n >> 6) & 63] + abc[n & 63]
  }
  if (i < bytes.length) {
    const n = (bytes[i] << 16) | ((i + 1 < bytes.length ? bytes[i + 1] : 0) << 8)
    out += abc[(n >> 18) & 63] + abc[(n >> 12) & 63]
    if (i + 1 < bytes.length) out += abc[(n >> 6) & 63]
  }
  return out
}

export const Pin = {
  /**
   * Where the pins go (the native module): given every pin, by "host:port", each time one changes.
   * Set, it's given the ones registered so far right away.
   */
  get install(): ((pins: Record<string, string>) => void) | null {
    return installer
  },
  set install(fn: ((pins: Record<string, string>) => void) | null) {
    installer = fn
    push()
  },

  /**
   * The certificate an origin must show: its fingerprint (the QR code's `fp`), or null for a server
   * with a real certificate (its pin, if it had one, is dropped and the system decides as usual).
   */
  register(origin: string, pin: string | null): void {
    const key = pinKey(origin)
    if (key === null) return
    if (pin === null) {
      if (!(key in pins)) return
      delete pins[key]
    } else {
      if (pins[key] === pin) return
      pins[key] = pin
    }
    push()
  },

  /** The pins registered, by "host:port". */
  pins(): Record<string, string> {
    return { ...pins }
  },

  /** sha256, for `fingerprint`: crypto.subtle where there is one; the app may set another (expo-crypto). */
  get sha256(): ((bytes: Uint8Array) => Promise<Uint8Array>) | null {
    if (hasher !== null) return hasher
    const subtle = (globalThis as { crypto?: { subtle?: SubtleCrypto } }).crypto?.subtle
    if (subtle === undefined) return null
    return async (bytes) => new Uint8Array(await subtle.digest('SHA-256', bytes as BufferSource))
  },
  set sha256(fn: ((bytes: Uint8Array) => Promise<Uint8Array>) | null) {
    hasher = fn
  },

  /** sha256 of the server's certificate (DER), base64url: what the QR code's `fp` holds. */
  async fingerprint(der: Uint8Array): Promise<string> {
    const sha = Pin.sha256
    if (sha === null) throw new Error('no sha256')
    return base64url(await sha(der))
  },

  /**
   * Whether to go on with this certificate (given by its fingerprint): only when it's the pinned
   * one (a WebView's SSL error, as Swift's Pin.answer). Without a pin the system decides, and this says no.
   */
  answer(fingerprint: string | null, pin: string | null): boolean {
    return pin !== null && fingerprint !== null && fingerprint === pin
  },
}
