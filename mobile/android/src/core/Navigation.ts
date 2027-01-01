import { Pairing } from './Pairing'
import { type URI, parseURI, sameURI } from './URI'

/**
 * Where a server's page may take the app. The window only ever shows that server: its own pages,
 * and the pages its agents serve (https://5173-ana.example.com for https://ana.example.com, see the
 * server's preview.ts). Web and mail links leave for the browser and mail; anything else goes nowhere.
 */
export type Navigation =
  /** load it here */
  | 'stay'
  /** hand it to the system (the browser, mail) */
  | 'outside'
  /** nowhere */
  | 'refuse'

const read = (u: string | URI): URI | null => (typeof u === 'string' ? parseURI(u) : u)

// A domain someone registers as it is (example.com, example.com.br): nothing beside it is its own, so
// 5173-example.com may be anyone's. Under a domain of one's own (ana.example.com), what is beside it isn't.
const registrable = (host: string): boolean => {
  const parts = host.split('.')
  return parts.length < 3 || (parts.length === 3 && /^(com|net|org|gov|edu|co|ac|app|dev|eco|blog)\.[a-z]{2}$/.test(parts.slice(1).join('.')))
}

export const Navigation = {
  Stay: 'stay' as Navigation,
  Outside: 'outside' as Navigation,
  Refuse: 'refuse' as Navigation,

  /** For an address as a WebView gives it (and the server's origin): one that isn't a URI goes nowhere. */
  decide(url: string | URI, server: string): Navigation {
    const u = read(url)
    if (u === null) return 'refuse'
    if (Navigation.sameOrigin(u, server) || Navigation.isPreview(u, server)) return 'stay'
    switch (u.scheme?.toLowerCase()) {
      case 'https':
      case 'http':
      case 'mailto':
        return 'outside'
      default:
        return 'refuse'
    }
  },

  sameOrigin(url: string | URI, origin: string): boolean {
    const u = read(url)
    if (u === null) return false
    const o = Pairing.origin(u)
    return o !== null && sameURI(o, origin)
  },

  /** One of the server's preview addresses: <port>-<its host>, over https. */
  isPreview(url: string | URI, of: string): boolean {
    const u = read(url)
    if (u === null) return false
    if (u.scheme?.toLowerCase() !== 'https') return false
    const host = u.host?.toLowerCase()
    if (host === undefined) return false
    const server = parseURI(of)?.host?.toLowerCase()
    if (server === undefined || registrable(server)) return false
    if (!host.endsWith(`-${server}`)) return false
    const port = host.slice(0, host.length - server.length - 1)
    return port.length >= 2 && port.length <= 5 && /^[0-9]+$/.test(port)
  },
}
