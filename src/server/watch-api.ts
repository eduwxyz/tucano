// The Apple Watch app's door: /api/watch/*, for a person signed in (the watch's own key as the
// `tucano=` cookie, or any other way in). Each call is one short-lived line to the core, as that
// person (the same port a browser tab opens): the core answers with the same permissions the
// person has in the app (canDecide, access policy). Wire shapes: src/shared/watch.ts.
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { WatchAnswerResult, WatchDecideResult, WatchState, WatchUsage } from '../shared/watch'
import { BASE_HEADERS, body, sameOrigin } from './guard'
import type { Who } from './people'
import { addressee } from './watch-route'

const CORE_MS = 15_000
const MAX_AUDIO = 2 * 1024 * 1024 // a clip of up to 30 s of 16 kHz mono speech is ~1 MB
const OPENAI_MS = 6_000
const OPENAI_MODEL = 'gpt-4o-mini-transcribe'
const CLIPS_PER_MINUTE = 20

// A port of the core, as src/server/index.ts makes them (Electron's MessagePortMain, as far as the core uses it).
export interface CorePort {
  emit(event: string, ...args: unknown[]): boolean
  on(event: 'close', listener: () => void): unknown
  close(): void
}

export interface WatchDeps {
  makePort(onMessage: (msg: unknown) => void): CorePort
  toCore(data: unknown, port: CorePort): boolean
  openAiKey(): string | undefined
  now?: () => number
}

// userFacing: the core's own words for the person (a UserError there), not a bug's text.
type CoreAnswer<T> = { ok: true; result: T } | { ok: false; error: string; closed?: true; userFacing?: true }

const json = (res: ServerResponse, status: number, value: unknown): void =>
  void res.writeHead(status, { ...BASE_HEADERS, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify(value))

// The raw bytes of a request (a clip of speech), up to `max`; undefined past it.
function bytes(req: IncomingMessage, max: number): Promise<Buffer | undefined> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = []
    let size = 0
    let over = false
    req.on('data', (c: Buffer) => {
      if (over) return
      size += c.length
      if (size > max) {
        // Stop reading and let the caller answer 413; the connection is closed once that is sent.
        over = true
        req.unpipe?.()
        req.pause()
        resolve(undefined)
        return
      }
      chunks.push(c)
    })
    req.on('end', () => !over && resolve(Buffer.concat(chunks)))
    req.on('error', () => resolve(undefined))
  })
}

export function createWatchApi(deps: WatchDeps): (req: IncomingMessage, res: ServerResponse, url: URL, who: Who, device: string | undefined) => void {
  let seq = 0
  const clips = new Map<string, number[]>() // who sent a clip lately, so a stuck watch can't run up the transcription bill
  const now = deps.now ?? Date.now

  // One call to the core as this person: a line opened for it, closed after the answer (or the wait).
  function call<T>(who: Who, device: string | undefined, method: string, params: unknown = {}): Promise<CoreAnswer<T>> {
    const id = ++seq
    return new Promise((resolve) => {
      let settled = false
      let timer: ReturnType<typeof setTimeout> | undefined
      const finish = (a: CoreAnswer<T>): void => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        port.close()
        resolve(a)
      }
      const port = deps.makePort((msg) => {
        // Events for the person's pages come down this line too: only the answer to this call counts.
        const m = msg as { id?: unknown; result?: unknown; error?: unknown; userFacing?: unknown } | null
        if (!m || typeof m !== 'object' || m.id !== id) return
        finish(typeof m.error === 'string' ? { ok: false, error: m.error, ...(m.userFacing === true ? { userFacing: true as const } : {}) } : { ok: true, result: m.result as T })
      })
      // The core closes it when the person was removed or the key signed out: nothing to answer then.
      port.on('close', () => finish({ ok: false, error: 'closed', closed: true }))
      timer = setTimeout(() => finish({ ok: false, error: 'timeout' }), CORE_MS)
      deps.toCore(who.owner ? null : { person: who.person, ...(device ? { device } : {}) }, port)
      if (!settled) port.emit('message', { data: { id, method, params } })
    })
  }

  // The core said no: signed out (401), too slow (504), its words for the person (400), or else a failure (500) whose text stays in the log.
  const failed = (res: ServerResponse, a: { error: string; closed?: true; userFacing?: true }): void => {
    if (a.closed) return void res.writeHead(401, BASE_HEADERS).end()
    if (a.error === 'timeout') return json(res, 504, { error: 'timeout' })
    if (a.userFacing) return json(res, 400, { error: a.error })
    console.error('[watch] core', a.error)
    json(res, 500, { error: 'failed' })
  }

  const readJson = async (req: IncomingMessage): Promise<Record<string, unknown> | undefined> => {
    try {
      const v = JSON.parse(await body(req, 32 * 1024)) as unknown
      return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined
    } catch {
      return undefined
    }
  }

  const tooMany = (key: string): boolean => {
    const t = now()
    const recent = (clips.get(key) ?? []).filter((x) => t - x < 60_000)
    if (recent.length >= CLIPS_PER_MINUTE) return true
    clips.set(key, [...recent, t])
    return false
  }

  // OpenAI's transcription of the clip, or undefined (no key, slow, refused): the caller falls back to this machine.
  async function openai(wav: Buffer): Promise<string | undefined> {
    const key = deps.openAiKey()
    if (!key) return undefined
    try {
      const form = new FormData()
      form.set('file', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'clip.wav')
      form.set('model', OPENAI_MODEL)
      form.set('language', 'pt')
      form.set('response_format', 'json')
      const r = await fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(OPENAI_MS) })
      if (!r.ok) return void console.error('[watch] openai', r.status)
      const text = ((await r.json()) as { text?: unknown }).text
      return typeof text === 'string' ? text.trim() : undefined
    } catch (e) {
      console.error('[watch] openai', e instanceof Error ? e.name : 'failed') // never the key, never the audio
      return undefined
    }
  }

  async function hear(req: IncomingMessage, res: ServerResponse, who: Who, device: string | undefined): Promise<void> {
    if (tooMany(device ?? who.person ?? 'owner')) {
      req.resume()
      return void res.writeHead(429, { ...BASE_HEADERS, 'retry-after': '30' }).end()
    }
    const wav = await bytes(req, MAX_AUDIO)
    if (!wav) {
      res.writeHead(413, BASE_HEADERS).end()
      res.on('finish', () => req.destroy()) // the answer is out: now the rest of the clip can go
      return
    }
    if (wav.length < 44 || wav.toString('latin1', 0, 4) !== 'RIFF') return void json(res, 400, { error: 'not a wav' })
    let engine: 'openai' | 'local' = 'openai'
    let text = await openai(wav)
    if (text === undefined) {
      engine = 'local'
      const local = await call<{ text: string }>(who, device, 'watchHear', { audio: wav.toString('base64') })
      if (!local.ok) return failed(res, local)
      text = local.result.text.trim()
    }
    // Who it is for: the agent named at the start, among the ones this person sees.
    const state = await call<WatchState>(who, device, 'watchState')
    const to = state.ok ? addressee(text, state.result.agents) : { agentId: null, rest: text }
    json(res, 200, { text, to, engine })
  }

  return (req, res, url, who, device) => {
    const run = (p: Promise<void>): void =>
      void p.catch((e: unknown) => {
        console.error('[watch]', req.method, e instanceof Error ? e.message : 'failed')
        if (!res.headersSent) res.writeHead(500, BASE_HEADERS).end()
      })
    // A page of another site must not act with the watch's cookie (the watch itself sends no Origin).
    if (!sameOrigin(req)) return void res.writeHead(403, BASE_HEADERS).end()
    const path = url.pathname.slice('/api/watch/'.length)
    const post = req.method === 'POST'

    if (path === 'state') {
      if (req.method !== 'GET') return void res.writeHead(405, BASE_HEADERS).end()
      return run(call<WatchState>(who, device, 'watchState').then((a) => (a.ok ? json(res, 200, a.result) : failed(res, a))))
    }
    if (path === 'usage') {
      if (req.method !== 'GET') return void res.writeHead(405, BASE_HEADERS).end()
      const raw = url.searchParams.get('tz') ?? ''
      const tz = Number(raw)
      if (!/^-?\d{1,3}$/.test(raw) || tz < -840 || tz > 840) return void json(res, 400, { error: 'bad request' })
      return run(call<WatchUsage>(who, device, 'watchUsage', { tz }).then((a) => (a.ok ? json(res, 200, a.result) : failed(res, a))))
    }
    if (path === 'hear') {
      if (!post) return void res.writeHead(405, BASE_HEADERS).end()
      return run(hear(req, res, who, device))
    }
    const target = /^(approvals|questions)\/([\w-]{1,100})$/.exec(path)
    if (target) {
      if (!post) return void res.writeHead(405, BASE_HEADERS).end()
      const id = target[2]!
      return run(
        (async () => {
          const b = await readJson(req)
          if (!b) return void json(res, 400, { error: 'bad request' })
          if (target[1] === 'approvals') {
            if (b['decision'] !== 'approved' && b['decision'] !== 'refused') return void json(res, 400, { error: 'bad request' })
            const a = await call<WatchDecideResult>(who, device, 'watchDecide', { id, decision: b['decision'], ...(b['held'] === true ? { held: true } : {}) })
            if (!a.ok) return failed(res, a)
            const r = a.result
            if ('ok' in r) return json(res, 200, { ok: true })
            if (r.error === 'decided') return json(res, 409, r)
            if (r.error === 'gone') return json(res, 404, r)
            return json(res, 422, { error: r.error }) // hold · only-in-app
          }
          if (typeof b['text'] !== 'string') return void json(res, 400, { error: 'bad request' })
          const a = await call<WatchAnswerResult>(who, device, 'watchAnswer', { id, text: b['text'] })
          if (!a.ok) return failed(res, a)
          const r = a.result
          if ('ok' in r) return json(res, 200, { ok: true })
          return json(res, r.error === 'answered' ? 409 : 404, r)
        })()
      )
    }
    if (path === 'say' || path === 'push') {
      if (!post) return void res.writeHead(405, BASE_HEADERS).end()
      return run(
        (async () => {
          const b = await readJson(req)
          if (!b) return void json(res, 400, { error: 'bad request' })
          const ok = path === 'say' ? typeof b['text'] === 'string' && (b['agentId'] === undefined || b['agentId'] === null || typeof b['agentId'] === 'string') : typeof b['token'] === 'string' && (b['env'] === 'production' || b['env'] === 'sandbox')
          if (!ok) return void json(res, 400, { error: 'bad request' })
          const params = path === 'say' ? { text: b['text'], ...(typeof b['agentId'] === 'string' ? { agentId: b['agentId'] } : {}) } : { token: b['token'], env: b['env'] }
          const a = await call<unknown>(who, device, path === 'say' ? 'watchSay' : 'watchPush', params)
          if (a.ok) json(res, 200, a.result)
          else failed(res, a)
        })()
      )
    }
    res.writeHead(404, BASE_HEADERS).end()
  }
}
