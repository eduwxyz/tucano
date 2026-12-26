// A page's event stream (GET /events). Its first answer is the whole workspace (the snapshot), several
// megabytes of JSON on a big one, and every time a page comes back after a sleep it asks for it again:
// as is, a slow connection waits minutes on a black page. Compressed (gzip, flushed at each event so
// nothing waits in the compressor), it's about a quarter of that.
//
// Only for a page (a browser, the desktop app's server window): the phone apps read this stream with
// their own code (tucano-ios Link.swift, Link.kt), which is left exactly as it was.
import { constants, createGzip } from 'node:zlib'
import type { ServerResponse } from 'node:http'
import { accepts } from './app-files'

// A page back from a short drop doesn't ask for it: its line goes on from where it stopped (src/server/held-line.ts).
export type EventStream = { write: (text: string) => void; end: () => void; compressed: boolean }

export const isPage = (userAgent: string | undefined): boolean => /\bMozilla\//.test(userAgent ?? '')

export function openEventStream(res: ServerResponse, req: { acceptEncoding?: string; userAgent?: string }, headers: Record<string, string>): EventStream {
  // Gone while signing in was being checked: nothing to open, and no compressor left behind.
  if (res.destroyed || res.closed) return { compressed: false, write: () => {}, end: () => {} }
  const gzip = isPage(req.userAgent) && accepts(req.acceptEncoding, 'gzip')
  if (!gzip) {
    res.writeHead(200, headers).flushHeaders()
    return {
      compressed: false,
      write: (text) => void (!res.writableEnded && !res.destroyed && res.write(text)),
      end: () => void (!res.writableEnded && res.end())
    }
  }
  // Sent now, not with the first bytes the compressor lets out: the page knows at once the line is up.
  res.writeHead(200, { ...headers, 'content-encoding': 'gzip', vary: 'accept-encoding' }).flushHeaders()
  // Z_SYNC_FLUSH on every write: each event leaves at once, whole, as it would uncompressed.
  const z = createGzip({ level: 6, flush: constants.Z_SYNC_FLUSH })
  z.on('error', () => res.destroy())
  z.pipe(res)
  let ended = false
  res.on('close', () => {
    ended = true
    z.destroy()
  })
  return {
    compressed: true,
    write: (text) => void (!ended && !z.destroyed && z.write(text)),
    end: () => {
      if (ended) return
      ended = true
      z.end()
    }
  }
}

// What the core sends a page, as JSON. An event reaches everyone who gets it as it is as one object (Hub.emit,
// core/people.ts), page after page: the text made for the first serves the rest. Known by the object itself, so no
// page ever gets the text of another's. An answer to a call (the whole workspace, say) is one page's alone and isn't
// kept.
let last: { message: object; json: string } | undefined
export function messageJson(message: unknown): string {
  if (last && last.message === message) return last.json
  const json = JSON.stringify(message)
  if (typeof message === 'object' && message !== null && 'event' in message) last = { message, json }
  return json
}
