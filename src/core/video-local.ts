// Takes a video apart on this computer: key frames, a contact sheet and the audio as a WAV, all made by
// Chromium's own decoder in a hidden page (video-page.ts), so no ffmpeg has to ship. The page reads the
// file from a loopback server that lives only for the job and posts its results back to it.
// Two hosts for that page, chosen as the screenshot helper chooses: Electron's window on the desktop
// (the main process opens it), the agents' Chrome binary on a server. This runs in a utility process or
// in plain Node, so nothing here imports 'electron'.
import { spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Transform } from 'node:stream'
import { L } from '../shared/lang'
import type { VideoFrame } from '../shared/video'
import { chromeKeyringFlags, killTree } from './platform'
import { pageHtml } from './video-page'

export const SHEET_FILE = 'sheet.jpg'
export const AUDIO_FILE = 'audio.wav'

// What the page reports when it is done: the files it wrote are in outDir under these names.
export interface VideoPageDone {
  duration: number
  width: number
  height: number
  frames: VideoFrame[]
  sheet?: string
  audio: boolean
  error?: 'format' | 'other'
}
export interface VideoProgress {
  phase: 'frames' | 'listening'
  pct: number
}
export interface VideoLocalOptions {
  serverMode: boolean
  chrome?: string // the Chrome binary a server uses (CHROME from chrome.ts); ignored on the desktop
}

const BASE_MS = 60_000
const HARD_CAP_MS = 20 * 60_000
const MIB = 1024 * 1024
// How much each route takes: a page that lies about its size can never fill the disk.
const LIMITS: Record<string, number> = { frame: 5 * MIB, sheet: 10 * MIB, audio: 4096 * MIB }
const NAME = /^(frame|zoom)-\d{1,3}\.jpg$/
const TYPES: Record<string, string> = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm' }

interface ParentPortLike {
  postMessage(message: unknown): void
  on(event: 'message', listener: (e: { data: unknown }) => void): void
}
const parentPort = (): ParentPortLike | undefined => process.parentPort as unknown as ParentPortLike | undefined

// The main process answers when the window it opened is gone; one listener serves every job.
const closing = new Map<string, (ok: boolean) => void>()
let listening = false
function listen(port: ParentPortLike): void {
  if (listening) return
  listening = true
  port.on('message', (e) => {
    const m = e.data as { type?: string; id?: string; ok?: boolean } | null
    if (m?.type === 'video-page-closed' && m.id) closing.get(m.id)?.(m.ok === true)
  })
}

// Where the page runs: `closed` says whether the host went away by itself before being told to.
interface Host {
  closed: Promise<boolean>
  stop(): Promise<void>
}

function electronHost(port: ParentPortLike, url: string): Host {
  listen(port)
  const id = randomUUID()
  const closed = new Promise<boolean>((resolve) => closing.set(id, resolve))
  port.postMessage({ type: 'video-page', id, url, timeoutMs: HARD_CAP_MS + 10_000 })
  return {
    closed,
    stop: async () => {
      port.postMessage({ type: 'video-page-close', url })
      await Promise.race([closed, new Promise((r) => setTimeout(r, 5_000))])
      closing.delete(id)
    }
  }
}

function chromeHost(bin: string, url: string): Host {
  // A profile of its own, thrown away after: nothing of the video's page outlives the job.
  const profile = mkdtempSync(join(tmpdir(), 'tucano-video-'))
  const args = [`--user-data-dir=${profile}`, '--headless=new', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--no-first-run', '--no-default-browser-check', ...chromeKeyringFlags(), url]
  // Its own process group, so the helpers Chrome starts go down with it.
  const proc = spawn(bin, args, { stdio: 'ignore', detached: process.platform !== 'win32' })
  const gone = new Promise<void>((r) => proc.once('exit', () => r()))
  const closed = new Promise<boolean>((resolve) => {
    proc.once('error', () => resolve(false))
    proc.once('exit', () => resolve(false))
  })
  return {
    closed,
    stop: async () => {
      if (proc.pid && proc.exitCode === null && proc.signalCode === null) {
        killTree(proc.pid)
        await Promise.race([gone, new Promise((r) => setTimeout(r, 5_000))])
        if (proc.pid && proc.exitCode === null && proc.signalCode === null) killTree(proc.pid, 'SIGKILL')
      }
      rmSync(profile, { recursive: true, force: true })
    }
  }
}

// bytes=a-b, bytes=a- and bytes=-n. Anything else (several ranges) is answered with the whole file.
function parseRange(header: string | undefined, size: number): { start: number; end: number } | 'bad' | undefined {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header ?? '')
  if (!m || (m[1] === '' && m[2] === '')) return undefined
  const start = m[1] === '' ? Math.max(0, size - Number(m[2])) : Number(m[1])
  const end = m[1] === '' || m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1)
  return start >= size || start > end ? 'bad' : { start, end }
}

const text = (res: ServerResponse, status: number, body = ''): void => {
  res.writeHead(status, { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain' })
  res.end(body)
}

function sendVideo(req: IncomingMessage, res: ServerResponse, file: string, size: number, type: string): void {
  const head = { 'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes', 'Content-Type': type }
  const range = parseRange(req.headers.range, size)
  if (range === 'bad' || (size === 0 && req.headers.range)) {
    res.writeHead(416, { ...head, 'Content-Range': `bytes */${size}` })
    return void res.end()
  }
  const { start, end } = range ?? { start: 0, end: size - 1 }
  res.writeHead(range ? 206 : 200, { ...head, 'Content-Length': size === 0 ? 0 : end - start + 1, ...(range ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}) })
  if (req.method === 'HEAD' || size === 0) return void res.end()
  const stream = createReadStream(file, { start, end })
  stream.on('error', () => res.destroy())
  res.on('close', () => stream.destroy())
  stream.pipe(res)
}

// Reads the small JSON bodies (progress, done); anything bigger than 64 KB is not one of ours.
const readJson = (req: IncomingMessage): Promise<Record<string, unknown>> =>
  new Promise((resolve, reject) => {
    let body = ''
    req.setEncoding('utf8')
    req.on('data', (c: string) => {
      body += c
      if (body.length > 65_536) req.destroy(new Error('too big'))
    })
    req.on('end', () => {
      try {
        const parsed: unknown = JSON.parse(body)
        parsed && typeof parsed === 'object' ? resolve(parsed as Record<string, unknown>) : reject(new Error('not an object'))
      } catch (e) {
        reject(e)
      }
    })
    req.on('error', reject)
  })

// A body goes to its file as it arrives, with a ceiling: a WAV can be hundreds of MB and is never held in memory.
async function receive(req: IncomingMessage, to: string, limit: number): Promise<void> {
  let seen = 0
  const cap = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      seen += chunk.length
      cb(seen > limit ? new Error('too big') : null, chunk)
    }
  })
  try {
    await pipeline(req, cap, createWriteStream(to))
  } catch (e) {
    rmSync(to, { force: true })
    throw e
  }
}

export class VideoLocal {
  private tail: Promise<unknown> = Promise.resolve()

  constructor(private opts: VideoLocalOptions) {}

  // Whether this computer can open a video at all: Chrome on a server, the app's own window on the desktop.
  available(): boolean {
    return this.opts.serverMode ? !!this.opts.chrome && existsSync(this.opts.chrome) : !!parentPort()
  }

  index(file: string, outDir: string, opts: { audio: boolean; onProgress?: (p: VideoProgress) => void }): Promise<VideoPageDone> {
    return this.queue(file, outDir, opts.audio ? '' : '?audio=0', opts.onProgress)
  }

  zoom(file: string, outDir: string, from: number, to: number, n: number): Promise<VideoPageDone> {
    return this.queue(file, outDir, `?mode=zoom&from=${from}&to=${to}&n=${n}`)
  }

  // One job at a time: decoding the audio alone can take over a gigabyte. A failed job doesn't hold up the next.
  private queue(file: string, outDir: string, query: string, onProgress?: (p: VideoProgress) => void): Promise<VideoPageDone> {
    const job = this.tail.then(() => this.run(file, outDir, query, onProgress))
    this.tail = job.catch(() => undefined)
    return job
  }

  private async run(file: string, outDir: string, query: string, onProgress?: (p: VideoProgress) => void): Promise<VideoPageDone> {
    if (!this.available()) throw new Error(L('Este computador não consegue abrir vídeos sozinho.', "This computer can't open videos by itself."))
    const size = statSync(file).size
    const type = TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream'
    mkdirSync(outDir, { recursive: true })
    const token = randomBytes(16).toString('hex')
    const written = new Set<string>()
    let finish!: (d: Record<string, unknown>) => void
    const done = new Promise<Record<string, unknown>>((resolve) => (finish = resolve))

    const server: Server = createServer((req, res) => {
      void this.serve(req, res, { token, file, size, type, outDir, written, onProgress, finish, port: (server.address() as AddressInfo).port }).catch(() => (res.headersSent ? res.destroy() : text(res, 400)))
    })
    await new Promise<void>((resolve, reject) => (server.once('error', reject), server.listen(0, '127.0.0.1', resolve)))
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/${token}/${query}`
    const started = Date.now()
    let timer: ReturnType<typeof setTimeout> | undefined
    let host: Host | undefined
    try {
      host = this.opts.serverMode ? chromeHost(this.opts.chrome as string, url) : electronHost(parentPort() as ParentPortLike, url)
      // Time grows with the video once the page says how long it is, so a long recording isn't cut off.
      let limit = BASE_MS
      const timedOut = new Promise<never>((_, reject) => {
        const arm = (): void => {
          clearTimeout(timer)
          timer = setTimeout(() => reject(new Error(L('O vídeo demorou demais para ser preparado.', 'The video took too long to prepare.'))), Math.max(1, limit - (Date.now() - started)))
        }
        arm()
        this.onDuration = (seconds) => {
          limit = Math.min(HARD_CAP_MS, BASE_MS + 2000 * seconds)
          arm()
        }
      })
      const died = host.closed.then(() => Promise.reject(new Error(L('A página que abre o vídeo fechou antes de terminar.', 'The page that opens the video closed before it finished.'))))
      const result = await Promise.race([done, timedOut, died])
      return this.normalize(result, written)
    } finally {
      clearTimeout(timer)
      this.onDuration = undefined
      await host?.stop().catch(() => undefined)
      server.closeAllConnections()
      server.close()
    }
  }

  private onDuration: ((seconds: number) => void) | undefined

  private async serve(
    req: IncomingMessage,
    res: ServerResponse,
    job: { token: string; file: string; size: number; type: string; outDir: string; written: Set<string>; onProgress?: (p: VideoProgress) => void; finish: (d: Record<string, unknown>) => void; port: number }
  ): Promise<void> {
    // Only a page that knows the port and the token gets anything: a web page elsewhere can't guess either.
    if (req.headers.host !== `127.0.0.1:${job.port}`) return text(res, 404)
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const [, token, route = '', ...more] = url.pathname.split('/')
    if (token !== job.token || more.length > 0) return text(res, 404)
    const get = req.method === 'GET' || req.method === 'HEAD'
    if (get && route === '') {
      const html = pageHtml()
      res.writeHead(200, { 'Cache-Control': 'no-store', 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': Buffer.byteLength(html) })
      return void res.end(req.method === 'HEAD' ? undefined : html)
    }
    if (get && route === 'video') return sendVideo(req, res, job.file, job.size, job.type)
    if (req.method !== 'POST') return text(res, 404)
    const name = route === 'frame' ? url.searchParams.get('name') ?? '' : route === 'sheet' ? SHEET_FILE : route === 'audio' ? AUDIO_FILE : ''
    const limit = LIMITS[route]
    if (limit !== undefined) {
      if (route === 'frame' && !NAME.test(name)) return text(res, 400)
      if (Number(req.headers['content-length'] ?? 0) > limit) return text(res, 413)
      await receive(req, join(job.outDir, name), limit)
      job.written.add(name)
      return text(res, 204)
    }
    if (route !== 'progress' && route !== 'done') return text(res, 404)
    const body = await readJson(req)
    text(res, 204)
    if (route === 'done') return job.finish(body)
    const pct = Number(body['pct'])
    if (typeof body['duration'] === 'number' && body['duration'] > 0) this.onDuration?.(body['duration'])
    if ((body['phase'] === 'frames' || body['phase'] === 'listening') && Number.isFinite(pct)) job.onProgress?.({ phase: body['phase'], pct: Math.max(0, Math.min(100, Math.round(pct))) })
  }

  // The page is trusted with nothing: only files it really sent are reported, so a caller can join them to outDir.
  private normalize(raw: Record<string, unknown>, written: Set<string>): VideoPageDone {
    const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
    const frames = (Array.isArray(raw['frames']) ? raw['frames'] : [])
      .map((f: unknown) => f as { at?: unknown; file?: unknown })
      .filter((f) => typeof f.file === 'string' && NAME.test(f.file) && written.has(f.file))
      .map((f) => ({ at: num(f.at), file: f.file as string }))
    return {
      duration: num(raw['duration']),
      width: num(raw['width']),
      height: num(raw['height']),
      frames,
      ...(written.has(SHEET_FILE) ? { sheet: SHEET_FILE } : {}),
      audio: raw['audio'] === true && written.has(AUDIO_FILE),
      ...(raw['error'] === 'format' || raw['error'] === 'other' ? { error: raw['error'] } : {})
    }
  }
}
