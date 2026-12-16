/**
 * An address read as java.net.URI reads it (RFC 2396, with Java's own deviations), so what the
 * Kotlin app took for an address, and what it refused, is the same here: WHATWG's URL is far more
 * lenient (it fixes spaces, backslashes, a bad escape …) and would let through what Java throws on.
 * Only the parts the app reads: scheme, user info, host, port, and the raw path, query and fragment.
 */
export interface URI {
  /** The text it was read from. */
  readonly text: string
  readonly scheme: string | null
  /** A URI like mailto:x or javascript:x: no authority, path or query of its own. */
  readonly opaque: boolean
  readonly rawAuthority: string | null
  readonly rawUserInfo: string | null
  /** null when there's none, or the authority isn't a server's (a registry name, as Java reads it). */
  readonly host: string | null
  /** -1 when it has none. */
  readonly port: number
  readonly rawPath: string | null
  readonly rawQuery: string | null
  readonly rawFragment: string | null
}

class URISyntaxError extends Error {}

const ALPHA = (c: string) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')
const DIGIT = (c: string) => c >= '0' && c <= '9'
const ALNUM = (c: string) => ALPHA(c) || DIGIT(c)
const HEX = (c: string) => DIGIT(c) || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')
const UNRESERVED = (c: string) => ALNUM(c) || "-_.!~*'()".includes(c)
const RESERVED = (c: string) => ";/?:@&=+$,[]".includes(c)
const URIC = (c: string) => RESERVED(c) || UNRESERVED(c)
const PATH = (c: string) => UNRESERVED(c) || ':@&=+$,;/'.includes(c)
const SCHEME = (c: string) => ALNUM(c) || '+-.'.includes(c)
const USERINFO = (c: string) => UNRESERVED(c) || ';:&=+$,'.includes(c)
const REG_NAME = (c: string) => UNRESERVED(c) || '$,;:@&=+'.includes(c)
const SERVER = (c: string) => USERINFO(c) || ALNUM(c) || c === '-' || '.:@[]'.includes(c)

/** Character.isSpaceChar (Zs, Zl, Zp) or Character.isISOControl. */
function invisible(code: number): boolean {
  if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return true
  return (
    code === 0x20 || code === 0xa0 || code === 0x1680 || (code >= 0x2000 && code <= 0x200a) ||
    code === 0x2028 || code === 0x2029 || code === 0x202f || code === 0x205f || code === 0x3000
  )
}

class Parser {
  scheme: string | null = null
  opaque = false
  authority: string | null = null
  userInfo: string | null = null
  host: string | null = null
  port = -1
  path: string | null = null
  query: string | null = null
  fragment: string | null = null

  constructor(private readonly s: string) {}

  private at(p: number, n: number, c: string): boolean {
    return p < n && this.s[p] === c
  }

  /** Up to the first of `stop`; -1 when one of `err` comes first. */
  private scanStop(p: number, n: number, err: string, stop: string): number {
    while (p < n) {
      const c = this.s[p]
      if (err.includes(c)) return -1
      if (stop.includes(c)) break
      p++
    }
    return p
  }

  /** Over the characters of a class (with escapes and other visible characters, when `escaped`). */
  private scan(p: number, n: number, ok: (c: string) => boolean, escaped: boolean): number {
    while (p < n) {
      const c = this.s[p]
      if (ok(c)) {
        p++
        continue
      }
      if (escaped) {
        if (c === '%') {
          if (p + 3 <= n && HEX(this.s[p + 1]) && HEX(this.s[p + 2])) {
            p += 3
            continue
          }
          throw new URISyntaxError('Malformed escape pair')
        }
        const code = c.charCodeAt(0)
        if (code > 128 && !invisible(code)) {
          p++
          continue
        }
      }
      break
    }
    return p
  }

  private check(p: number, n: number, ok: (c: string) => boolean, escaped: boolean, what: string): void {
    if (this.scan(p, n, ok, escaped) < n) throw new URISyntaxError(`Illegal character in ${what}`)
  }

  parse(): void {
    const s = this.s
    const n = s.length
    let p = this.scanStop(0, n, '/?#', ':')
    if (p >= 0 && this.at(p, n, ':')) {
      if (p === 0) throw new URISyntaxError('Expected scheme name')
      if (!ALPHA(s[0])) throw new URISyntaxError('Illegal character in scheme name')
      this.check(1, p, SCHEME, false, 'scheme name')
      this.scheme = s.slice(0, p)
      p++
      if (this.at(p, n, '/')) {
        p = this.hierarchical(p, n)
      } else {
        const q = this.scanStop(p, n, '', '#')
        if (q <= p) throw new URISyntaxError('Expected scheme-specific part')
        this.check(p, q, URIC, true, 'opaque part')
        this.opaque = true
        p = q
      }
    } else {
      p = this.hierarchical(0, n)
    }
    if (this.at(p, n, '#')) {
      this.check(p + 1, n, URIC, true, 'fragment')
      this.fragment = s.slice(p + 1, n)
      p = n
    }
    if (p < n) throw new URISyntaxError('Expected end of URI')
  }

  private hierarchical(start: number, n: number): number {
    let p = start
    if (this.at(p, n, '/') && this.at(p + 1, n, '/')) {
      p += 2
      const q = this.scanStop(p, n, '', '/?#')
      if (q > p) p = this.parseAuthority(p, q)
      else if (q >= n) throw new URISyntaxError('Expected authority')
    }
    let q = this.scanStop(p, n, '', '?#')
    this.check(p, q, PATH, true, 'path')
    this.path = this.s.slice(p, q)
    p = q
    if (this.at(p, n, '?')) {
      p++
      q = this.scanStop(p, n, '', '#')
      this.check(p, q, URIC, true, 'query')
      this.query = this.s.slice(p, q)
      p = q
    }
    return p
  }

  private parseAuthority(p: number, n: number): number {
    const serverChars = this.scanQuiet(p, n, SERVER, true) === n
    const regChars = this.scanQuiet(p, n, REG_NAME, true) === n
    if (regChars && !serverChars) {
      this.authority = this.s.slice(p, n)
      return n
    }
    let q = p
    let failure: URISyntaxError | null = null
    if (serverChars) {
      try {
        q = this.parseServer(p, n)
        if (q < n) throw new URISyntaxError('Expected end of authority')
        this.authority = this.s.slice(p, n)
      } catch (e) {
        if (!(e instanceof URISyntaxError)) throw e
        this.userInfo = null
        this.host = null
        this.port = -1
        failure = e
        q = p
      }
    }
    if (q < n) {
      if (regChars) this.authority = this.s.slice(p, n)
      else if (failure !== null) throw failure
      else throw new URISyntaxError('Illegal character in authority')
    }
    return n
  }

  /** As scan, but a bad escape only stops it (to tell which kind of authority this is). */
  private scanQuiet(p: number, n: number, ok: (c: string) => boolean, escaped: boolean): number {
    try {
      return this.scan(p, n, ok, escaped)
    } catch {
      return -1
    }
  }

  private parseServer(start: number, n: number): number {
    const s = this.s
    let p = start
    let q = this.scanStop(p, n, '/?#', '@')
    if (q >= p && this.at(q, n, '@')) {
      this.check(p, q, USERINFO, true, 'user info')
      this.userInfo = s.slice(p, q)
      p = q + 1
    }
    if (this.at(p, n, '[')) {
      p++
      q = this.scanStop(p, n, '/?#', ']')
      if (q > p && this.at(q, n, ']')) {
        if (!/^[0-9A-Fa-f:.]+(%[A-Za-z0-9._~-]+)?$/.test(s.slice(p, q))) throw new URISyntaxError('Malformed IPv6 address')
        this.host = s.slice(p - 1, q + 1)
        p = q + 1
      } else {
        throw new URISyntaxError('Expected closing bracket for IPv6 address')
      }
    } else {
      q = this.ipv4(p, n)
      if (q <= p) q = this.hostname(p, n)
      p = q
    }
    if (this.at(p, n, ':')) {
      p++
      q = this.scan(p, n, DIGIT, false)
      if (q > p) {
        const port = parseInt(s.slice(p, q), 10)
        if (port > 2147483647) throw new URISyntaxError('Malformed port number')
        this.port = port
        p = q
      }
    }
    if (p < n) throw new URISyntaxError('Expected port number')
    return p
  }

  private ipv4(start: number, n: number): number {
    const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})/.exec(this.s.slice(start, n))
    if (!m || m.slice(1).some((x) => parseInt(x, 10) > 255)) return -1
    let p = start + m[0].length
    if (p < n && this.s[p] !== ':') p = -1
    if (p > start) this.host = this.s.slice(start, p)
    return p
  }

  private hostname(start: number, n: number): number {
    const s = this.s
    let p = start
    let l = -1 // the start of the last label
    do {
      let q = this.scan(p, n, ALNUM, false)
      if (q <= p) break
      l = p
      p = q
      q = this.scan(p, n, (c) => ALNUM(c) || c === '-', false)
      if (q > p) {
        if (s[q - 1] === '-') throw new URISyntaxError('Illegal character in hostname')
        p = q
      }
      q = this.at(p, n, '.') ? p + 1 : p
      if (q <= p) break
      p = q
    } while (p < n)
    if (p < n && !this.at(p, n, ':')) throw new URISyntaxError('Illegal character in hostname')
    if (l < 0) throw new URISyntaxError('Expected hostname')
    // A fully qualified hostname's rightmost label starts with a letter.
    if (l > start && !ALPHA(s[l])) throw new URISyntaxError('Illegal character in hostname')
    this.host = s.slice(start, p)
    return p
  }
}

/** The text as java.net.URI reads it, or null where URI(text) throws URISyntaxException. */
export function parseURI(text: string): URI | null {
  const parser = new Parser(text)
  try {
    parser.parse()
  } catch (e) {
    if (e instanceof URISyntaxError) return null
    throw e
  }
  return {
    text,
    scheme: parser.scheme,
    opaque: parser.opaque,
    rawAuthority: parser.authority,
    rawUserInfo: parser.userInfo,
    host: parser.host,
    port: parser.port,
    rawPath: parser.opaque ? null : parser.path,
    rawQuery: parser.opaque ? null : parser.query,
    rawFragment: parser.fragment,
  }
}

/** Two addresses as java.net.URI's equals compares them: the scheme and host in any case, the rest exactly. */
export function sameURI(a: string, b: string): boolean {
  if (a === b) return true
  const x = parseURI(a)
  const y = parseURI(b)
  if (x === null || y === null) return false
  const lower = (s: string | null) => (s === null ? null : s.toLowerCase())
  if (lower(x.scheme) !== lower(y.scheme) || x.opaque !== y.opaque || x.rawFragment !== y.rawFragment) return false
  if (x.opaque) return x.text.slice((x.scheme?.length ?? -1) + 1).split('#')[0] === y.text.slice((y.scheme?.length ?? -1) + 1).split('#')[0]
  if (x.rawPath !== y.rawPath || x.rawQuery !== y.rawQuery) return false
  if (x.host !== null || y.host !== null) {
    return lower(x.host) === lower(y.host) && x.port === y.port && x.rawUserInfo === y.rawUserInfo
  }
  return x.rawAuthority === y.rawAuthority
}
