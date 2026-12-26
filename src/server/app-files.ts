// The app's own files (the page's scripts, styles, fonts, icons), served so that coming back to a
// server costs little: the build's files under assets/ carry their content's hash in the name, so a
// browser keeps them for good and never asks again; the rest are asked again each time, and the
// server answers "unchanged" when they are. Text goes compressed (brotli, or gzip), made once per
// file and kept in memory: the page's script is ~3.6 MB as is and ~1 MB compressed.
import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { sep } from 'node:path'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'

export type Encoding = 'br' | 'gzip' | 'identity'
export type AppFile = { status: number; headers: Record<string, string>; body?: Buffer }

const COMPRESSIBLE = /\.(?:js|mjs|css|svg|json|html|txt|map|wasm|ttf|otf)$/i
const SMALL = 1024 // under this, compressing saves nothing worth the header

// Whether a client's Accept-Encoding takes this one; one it refuses (q=0) is out.
export function accepts(accept: string | undefined, name: 'br' | 'gzip'): boolean {
  const m = new RegExp(`(?:^|,)\\s*${name}\\s*(?:;\\s*q\\s*=\\s*([0-9.]+))?\\s*(?:,|$)`, 'i').exec(accept ?? '')
  return !!m && (m[1] === undefined || Number(m[1]) > 0)
}

// What to send a client: brotli first, then gzip, else as is.
export const pickEncoding = (accept: string | undefined): Encoding => (accepts(accept, 'br') ? 'br' : accepts(accept, 'gzip') ? 'gzip' : 'identity')

// A built file whose name has its content's hash (Vite's assets/): the same name is the same bytes forever.
export const isHashed = (path: string, root: string): boolean => path.startsWith(`${root}${sep}assets${sep}`)

type Kept = { mtimeMs: number; size: number; raw: Buffer; br?: Buffer; gzip?: Buffer }
// By the file itself (device and inode), not its path: on a case-insensitive disk (a server on a Mac)
// "Index.js" and "index.js" are one file and one entry. The build has a few dozen files; a bound all
// the same, the least recently used going first.
const kept = new Map<string, Kept>()
const MAX_KEPT = 200

function read(path: string): Kept | undefined {
  let st
  try {
    st = statSync(path)
  } catch {
    return undefined
  }
  if (!st.isFile()) return undefined
  // A disk that reports no inode (some FUSE, FAT or exFAT mounts) falls back to the path.
  const key = st.ino ? `${st.dev}:${st.ino}` : path
  const was = kept.get(key)
  kept.delete(key)
  if (was && was.mtimeMs === st.mtimeMs && was.size === st.size) {
    kept.set(key, was) // the most recently used goes to the end
    return was
  }
  const now: Kept = { mtimeMs: st.mtimeMs, size: st.size, raw: readFileSync(path) }
  kept.set(key, now)
  if (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value!)
  return now
}

function encoded(file: Kept, encoding: Encoding): Buffer {
  if (encoding === 'br') return (file.br ??= brotliCompressSync(file.raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 5, [constants.BROTLI_PARAM_SIZE_HINT]: file.raw.length } }))
  if (encoding === 'gzip') return (file.gzip ??= gzipSync(file.raw, { level: 6 }))
  return file.raw
}

// The answer for one of the app's files: 404 when it isn't there, 304 when the browser already has this one.
export function appFile(path: string, root: string, type: string, req: { acceptEncoding?: string; ifNoneMatch?: string }): AppFile {
  const file = read(path)
  if (!file) return { status: 404, headers: {} }
  const encoding = COMPRESSIBLE.test(path) && file.size >= SMALL ? pickEncoding(req.acceptEncoding) : 'identity'
  // One tag per encoding: the gzip and the brotli bytes are different representations (RFC 9110 8.8.3).
  const tag = `"${file.size.toString(36)}-${Math.trunc(file.mtimeMs).toString(36)}${encoding === 'identity' ? '' : `-${encoding}`}"`
  // private: the files come only after signing in, so no cache shared between people keeps them;
  // the browser (and the desktop app's server window) still keeps them for good.
  const caching = isHashed(path, root) ? 'private, max-age=31536000, immutable' : 'private, no-cache'
  const base = { etag: tag, 'cache-control': caching, vary: 'accept-encoding' }
  if (req.ifNoneMatch && req.ifNoneMatch.split(',').some((t) => t.trim().replace(/^W\//, '') === tag)) return { status: 304, headers: base }
  const body = encoded(file, encoding)
  return {
    status: 200,
    headers: { 'content-type': type, ...base, ...(encoding === 'identity' ? {} : { 'content-encoding': encoding }), 'content-length': String(body.length) },
    body
  }
}

// The script the server writes for the page (index.ts WEB): where the page finds it and how it is sent. Its
// address carries its content, so a page never runs on one kept from before an update. And it says that it isn't to
// be kept, as the files above do: with nothing said, a proxy that caches scripts (Cloudflare, for two hours) hands
// the old one to a new page, and answers in the server's place when a page asks whether it still gets in.
export function bridgeFile(script: string): { src: string; headers: Record<string, string> } {
  const version = createHash('sha256').update(script).digest('hex').slice(0, 16)
  return { src: `./tucano-web.js?v=${version}`, headers: { 'cache-control': 'private, no-cache' } }
}
