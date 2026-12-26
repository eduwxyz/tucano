// The event stream of a page or a phone app (GET /events). Its first answer is the whole workspace (the
// snapshot), several megabytes of JSON on a big one, and every time a page or a phone comes back after a
// sleep it asks for it again: as is, a slow connection waits minutes on an empty screen. Compressed (gzip,
// flushed at each event so nothing waits in the compressor), it's about a third of that.
//
// The phone apps read this stream with their own code (mobile/ios Link.swift, mobile/android Http.ts), but
// the system's HTTP under it asks for gzip and undoes it by itself, handing over each event as it arrives.
// Those apps can't be changed once installed: TUCANO_PHONE_GZIP=0 has a server send them the stream as it
// is again, with no new version (docs/server.md).
import { constants, createGzip } from 'node:zlib'
import type { ServerResponse } from 'node:http'
import type { PhoneApp } from '../core/phone-snapshot'
import { accepts } from './app-files'

export type EventStream = { write: (text: string) => void; end: () => void; compressed: boolean }

export const isPage = (userAgent: string | undefined): boolean => /\bMozilla\//.test(userAgent ?? '')

// Which phone app opened it, for what the core sends it (src/core/phone-snapshot.ts). The iPhone's network library
// names the app and its build ("Tucano/12 CFNetwork/3860.500"); on Android, React Native names the app and its version
// ("Tucano/1.4.0"). Only those whose code was read for it: an iPhone app from before 1.4.0 (build 12), and the Android
// app from before React Native ("okhttp/5.5.1"), get what they always got, compressed.
export function phoneApp(userAgent = ''): PhoneApp | undefined {
  const [, iphone] = /^Tucano\/(\d+)\S* CFNetwork\//.exec(userAgent) ?? []
  if (iphone) return Number(iphone) >= 12 ? 'ios' : undefined
  return /^Tucano\/\d+\.\S+$/.test(userAgent) ? 'android' : undefined
}

export const isPhone = (userAgent: string | undefined): boolean => /\bCFNetwork\/|^(?:okhttp|Tucano)\//.test(userAgent ?? '')

export function openEventStream(res: ServerResponse, req: { acceptEncoding?: string; userAgent?: string }, headers: Record<string, string>): EventStream {
  // Gone while signing in was being checked: nothing to open, and no compressor left behind.
  if (res.destroyed || res.closed) return { compressed: false, write: () => {}, end: () => {} }
  const phone = isPhone(req.userAgent) && process.env['TUCANO_PHONE_GZIP'] !== '0'
  const gzip = (phone || isPage(req.userAgent)) && accepts(req.acceptEncoding, 'gzip')
  if (!gzip) {
    res.writeHead(200, headers).flushHeaders()
    return {
      compressed: false,
      write: (text) => void (!res.writableEnded && !res.destroyed && res.write(text)),
      end: () => void (!res.writableEnded && res.end())
    }
  }
  // Sent now, not with the first bytes the compressor lets out: whoever opened it knows at once the line is up.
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
