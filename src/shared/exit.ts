// By where an agent's browser goes out to the internet: straight from the computer Tucano runs on, through a
// person's own computer that lends its internet to a server (core/net-link.ts), or through a proxy of theirs.
export type BrowserExit = 'direct' | 'home' | 'proxy'

// When a proxy is used: on the sites that refuse the browser the usual way, or on every one.
export type ProxyWhen = 'blocked' | 'always'

export interface ProxyAddress {
  scheme: 'http' | 'https' | 'socks5'
  host: string
  port: number
  user?: string
  password?: string
}

const PORT = { http: 80, https: 443, socks5: 1080 } as const

// An address as proxies are sold: scheme://user:password@host:port, user:password@host:port, or
// host:port:user:password. Undefined when it isn't one.
export function parseProxy(text: string): ProxyAddress | undefined {
  let s = text.trim()
  if (!s || /\s/.test(s)) return undefined
  const sold = /^([^:/@]+):(\d{1,5}):([^:@]+):(.+)$/.exec(s)
  if (sold) s = `http://${encodeURIComponent(sold[3]!)}:${encodeURIComponent(sold[4]!)}@${sold[1]}:${sold[2]}`
  if (!/^[a-z0-9]+:\/\//i.test(s)) s = `http://${s}`
  const m = /^(http|https|socks5h?):\/\/(?:(.*)@)?(\[[0-9a-f:.]+\]|[^:/@?#]+)(?::(\d{1,5}))?\/?$/i.exec(s)
  if (!m) return undefined
  const scheme = m[1]!.toLowerCase().replace('socks5h', 'socks5') as ProxyAddress['scheme']
  const port = m[4] ? Number(m[4]) : PORT[scheme]
  if (port < 1 || port > 65535) return undefined
  const plain = (v: string): string => {
    try {
      return decodeURIComponent(v)
    } catch {
      return v // a password with a bare % in it
    }
  }
  const cut = m[2]?.indexOf(':') ?? -1
  const user = m[2] === undefined ? undefined : plain(cut < 0 ? m[2] : m[2].slice(0, cut))
  const password = cut < 0 ? undefined : plain(m[2]!.slice(cut + 1))
  return { scheme, host: m[3]!.replace(/^\[|\]$/g, ''), port, ...(user ? { user } : {}), ...(password ? { password } : {}) }
}

// How a saved proxy shows: never its user or password.
export const proxyLabel = (p: ProxyAddress): string => `${p.scheme}://${p.host.includes(':') ? `[${p.host}]` : p.host}:${p.port}`
