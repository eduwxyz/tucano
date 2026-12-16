// The relay for routines' addresses from outside ("Receber de fora", src/core/hooks-outside.ts in the
// app). A computer has no address on the internet, so its routine's address lives here, one Durable
// Object per address:
//   POST   /api/gatilho/<id>           the outside service's call (64 KB at most, about 30 a minute; an
//                                      address claimed for WhatsApp: 1 MB and about 600 a minute)
//   GET    /api/gatilho/<id>?<query>   a service checking the address (WhatsApp's hub.challenge): goes to
//                                      the app live as an empty call with x-relay-method: GET and
//                                      x-relay-query: <query> (2,000 chars at most), never kept; with the
//                                      app away or silent, 503
//   POST   /api/gatilho/<id>/registro  the app claims the address: its public key, a secret (kept hashed)
//                                      and its kind ('whatsapp' for Meta's webhook; routines' by default)
//   GET    /api/gatilho/<id>/app       the app's WebSocket: "hello" with the secret, then each call, live
//   DELETE /api/gatilho/<id>           the app drops the address, with whatever is kept for it
// Every call is sealed as it arrives with the app's public key (a fresh AES-256-GCM key per call,
// wrapped with RSA-OAEP): this relay never keeps what a call says, nor where it came from, in the
// clear, and can't read it back. With the app on the line the call goes to it at once and its answer
// goes back to the caller; with the app away it waits here, up to 24 h, and goes when the app comes
// back. The app says it got each one, and only then is it deleted. The id of the address is all a
// caller needs; the app's own token on its computer never leaves it.

const DAY = 24 * 3_600_000
// What one address takes, by its kind. A routine's address is called now and then by a service; Meta's
// WhatsApp webhook calls once per message, read mark and status, and a message with a long text and its
// contacts can go past 64 KB, so an address claimed for WhatsApp takes more.
const KINDS = {
  routine: { maxBody: 64 * 1024, perMinute: 30, maxKept: 300, label: '64 KB' },
  // A call goes to the app sealed and in base64 twice (~1.8× its size): 512 KB stays under a WebSocket message's 1 MiB.
  whatsapp: { maxBody: 512 * 1024, perMinute: 600, maxKept: 2_000, label: '512 KB' },
}
const limitsOf = (reg) => KINDS[reg?.kind] ?? KINDS.routine
const WAIT_MS = 8_000 // how long a caller waits for the app's answer before it's told the call is kept
const MAX_QUERY = 2_000 // a GET's query string, as it goes to the app
const ADDRESS = /^\/api\/gatilho\/([A-Za-z0-9_-]{22,64})(\/registro|\/app)?$/
const DROP = /^(cf-|x-forwarded-|x-relay-|x-real-ip$|cookie$|host$|cdn-loop$|true-client-ip$)/

const text = (status, body) => new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } })

function b64(bytes) {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let s = ''
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000))
  return btoa(s)
}
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

async function sha256(s) {
  return b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))
}

// The worker's door to the relay: the address's own object does the rest.
export async function hookRelay(request, env) {
  const url = new URL(request.url)
  const m = ADDRESS.exec(url.pathname)
  if (!m) return text(404, 'not found\n')
  // Only over https (wrangler dev on this machine may say otherwise, with RELAY_ALLOW_HTTP).
  if (url.protocol !== 'https:' && env.RELAY_ALLOW_HTTP !== '1') return text(403, 'https only\n')
  // Claiming addresses is cheap to ask for and costs an object each: a few a minute per caller.
  if (m[2] === '/registro' && env.RELAY_LIMIT && !(await env.RELAY_LIMIT.limit({ key: request.headers.get('cf-connecting-ip') || 'none' })).success) return text(429, 'too many\n')
  if (!env.HOOK_RELAY) return text(503, 'relay off\n')
  return env.HOOK_RELAY.get(env.HOOK_RELAY.idFromName(m[1])).fetch(request)
}

// The headers as they go to the app: what the service sent (its signature, its delivery id), without
// Cloudflare's own.
function headersOf(request) {
  const out = {}
  let n = 0
  for (const [k, v] of request.headers) {
    if (DROP.test(k) || n >= 80) continue
    out[k] = v.slice(0, 4_000)
    n++
  }
  return out
}

// A call sealed for the app: only its private key opens it (src/core/hook-relay.ts, openSealed).
export async function seal(publicKey, plain) {
  const rsa = await crypto.subtle.importKey('spki', unb64(publicKey), { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt'])
  const aes = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt'])
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, new TextEncoder().encode(JSON.stringify(plain))))
  const k = new Uint8Array(await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, rsa, await crypto.subtle.exportKey('raw', aes)))
  return { k, iv, c }
}

export class HookRelay {
  constructor(ctx, env) {
    this.ctx = ctx
    this.env = env
    this.waits = new Map() // call id → the caller waiting for the app's answer
    this.recent = [] // when each call came, the last minute
    // The app's "ping" is answered without waking this object up.
    if (typeof WebSocketRequestResponsePair === 'function') ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  now() {
    return Date.now()
  }

  async fetch(request) {
    const m = ADDRESS.exec(new URL(request.url).pathname)
    if (!m) return text(404, 'not found\n')
    if (m[2] === '/registro') return request.method === 'POST' ? this.register(request) : text(405, 'POST\n')
    if (m[2] === '/app') return this.connect(request)
    if (request.method === 'DELETE') return this.unregister(request)
    if (request.method === 'POST') return this.incoming(request)
    if (request.method === 'GET' && new URL(request.url).search.length > 1) return this.check(request)
    return text(405, 'Use POST.\n')
  }

  // The app claims this address. The first one to claim it keeps it: claiming again needs the same secret.
  async register(request) {
    let b
    try {
      b = JSON.parse(await request.text())
    } catch {
      return text(400, 'json\n')
    }
    if (typeof b?.secret !== 'string' || b.secret.length < 32 || b.secret.length > 200 || typeof b?.key !== 'string' || b.key.length > 2_000) return text(400, 'secret and key\n')
    try {
      await crypto.subtle.importKey('spki', unb64(b.key), { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt'])
    } catch {
      return text(400, 'key\n')
    }
    if (b.kind !== undefined && !Object.hasOwn(KINDS, b.kind)) return text(400, 'kind\n')
    const hash = await sha256(b.secret)
    const reg = await this.ctx.storage.get('reg')
    if (reg && reg.hash !== hash) return text(409, 'taken\n')
    await this.ctx.storage.put('reg', { hash, key: b.key, at: reg?.at ?? this.now(), kind: b.kind ?? 'routine' })
    return text(200, 'ok\n')
  }

  async unregister(request) {
    const reg = await this.ctx.storage.get('reg')
    if (!reg) return text(404, 'not found\n')
    const secret = /^Bearer\s+(.+)$/i.exec(request.headers.get('authorization') ?? '')?.[1]
    if (!secret || (await sha256(secret.trim())) !== reg.hash) return text(401, 'secret\n')
    for (const ws of this.ctx.getWebSockets()) ws.close(4000, 'gone')
    await this.ctx.storage.deleteAlarm()
    await this.ctx.storage.deleteAll()
    return new Response(null, { status: 204 })
  }

  async connect(request) {
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return text(426, 'websocket\n')
    if (!(await this.ctx.storage.get('reg'))) return text(404, 'not found\n')
    const pair = new WebSocketPair()
    this.ctx.acceptWebSocket(pair[1])
    return new Response(null, { status: 101, webSocket: pair[0] })
  }

  // The app's line: a socket that said the right secret.
  app() {
    return this.ctx.getWebSockets().find((ws) => ws.deserializeAttachment()?.ok)
  }

  async webSocketMessage(ws, data) {
    let m
    try {
      m = JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data))
    } catch {
      return
    }
    if (m?.type === 'hello') {
      const reg = await this.ctx.storage.get('reg')
      if (!reg || typeof m.secret !== 'string' || (await sha256(m.secret)) !== reg.hash) return ws.close(4001, 'secret')
      // One line per address: the newest (the app that called back after a drop) takes over.
      for (const other of this.ctx.getWebSockets()) if (other !== ws && other.deserializeAttachment()?.ok) other.close(4002, 'replaced')
      ws.serializeAttachment({ ok: true })
      ws.send(JSON.stringify({ type: 'ready' }))
      await this.dispatch({ reconnect: true })
      return
    }
    if (m?.type === 'ack' && typeof m.id === 'string' && ws.deserializeAttachment()?.ok && ws === this.app()) {
      const status = Number(m.status)
      const retry = !Number.isInteger(status) || status < 200 || (status >= 300 && status < 400) || status >= 500 || [408, 409, 425, 429].includes(status)
      const kept = await this.dispatch({ ack: m.id, retry })
      this.waits.get(m.id)?.(kept && retry ? undefined : { status: status || 503, text: typeof m.text === 'string' ? m.text.slice(0, 500) : '' })
    }
  }

  async webSocketClose(ws, code) {
    try {
      ws.close(code === 1005 ? 1000 : code, 'bye')
    } catch {
      // already closed
    }
  }

  wire(id, call, late) {
    return { type: 'call', id, at: call.at, ...(late ? { late: true } : {}), k: b64(call.k), iv: b64(call.iv), c: b64(call.c) }
  }

  // The index, sealed payloads, delivery leases and retry alarm change together. A transaction
  // can be replayed, so neither network I/O nor sending to the socket belongs in the callback.
  async dispatch({ incoming, ack, retry, reconnect } = {}) {
    const ws = this.app()
    const now = this.now()
    const result = await this.ctx.storage.transaction(async (tx) => {
      const reg = await tx.get('reg')
      if (!reg || (incoming && (reg.key !== incoming.key || reg.hash !== incoming.hash))) return { error: 404 }
      const ids = (await tx.get('ids')) ?? []
      const queue = []
      let found = false
      for (const item of ids) {
        if (item.id === ack) found = true
        if (now - item.at >= DAY || (item.id === ack && !retry)) {
          await tx.delete(`call:${item.id}`)
          continue
        }
        if (item.id === ack) item.retryAt = now + 30_000
        if (reconnect) delete item.lease
        queue.push(item)
      }
      if (ack && !found) return { found: false } // a live-only GET, or a stale acknowledgement
      if (incoming) {
        if (queue.length >= limitsOf(reg).maxKept) return { error: 503 }
        const { id, call } = incoming
        await tx.put(`call:${id}`, call)
        queue.push({ id, at: call.at })
      }
      // A bounded window prevents a reconnect from filling the app's entire queue at once.
      const sends = []
      let alarm = Infinity
      for (const [i, item] of queue.entries()) {
        alarm = Math.min(alarm, item.at + DAY)
        if (!ws || i >= 2) continue
        const due = Math.max(item.lease ?? 0, item.retryAt ?? 0)
        if (due <= now) {
          const call = await tx.get(`call:${item.id}`)
          item.lease = now + 30_000
          if (call) sends.push({ id: item.id, call })
        }
        alarm = Math.min(alarm, Math.max(item.lease ?? 0, item.retryAt ?? 0))
      }
      await tx.put('ids', queue)
      if (queue.length) await tx.setAlarm(alarm)
      else await tx.deleteAlarm()
      return { sends, found }
    })
    for (const { id, call } of result.sends ?? []) {
      try {
        ws.send(JSON.stringify(this.wire(id, call, id !== incoming?.id)))
      } catch { break } // the lease expires or the next socket reconnects
    }
    return incoming ? result.error : result.found
  }

  async alarm() {
    await this.dispatch()
  }

  // About 30 calls a minute (600 for WhatsApp), GETs and POSTs together; undefined when this one may go on.
  limited(reg) {
    const now = this.now()
    this.recent = this.recent.filter((t) => now - t < 60_000)
    if (this.recent.length >= limitsOf(reg).perMinute) {
      // The app counts these: enough of them pause the address (and tell its person).
      this.app()?.send(JSON.stringify({ type: 'limited', at: now }))
      return new Response('Chamadas demais. · Too many calls.\n', { status: 429, headers: { 'retry-after': '60', 'content-type': 'text/plain; charset=utf-8' } })
    }
    this.recent.push(now)
  }

  // Sent to the app and waited for, up to WAIT_MS: its answer, or undefined.
  ask(app, id, call) {
    let timer
    const answer = new Promise((resolve) => {
      this.waits.set(id, resolve)
      timer = setTimeout(() => resolve(undefined), WAIT_MS)
    })
    app.send(JSON.stringify(this.wire(id, call, false)))
    return answer.finally(() => { clearTimeout(timer); this.waits.delete(id) })
  }

  // A GET with a query: a service checking the address before it sends anything (WhatsApp's
  // hub.mode/hub.verify_token/hub.challenge). Only the app can answer it, so it goes live or not at all.
  async check(request) {
    const reg = await this.ctx.storage.get('reg')
    if (!reg) return text(404, 'Nenhuma rotina com esse endereço. · No routine at that address.\n')
    const now = this.now()
    const refused = this.limited(reg)
    if (refused) return refused
    const query = new URL(request.url).search.slice(1)
    if (query.length > MAX_QUERY) return text(414, 'Endereço longo demais. · URI too long.\n')
    const app = this.app()
    if (!app) return text(503, 'app offline')
    const id = crypto.randomUUID()
    const ip = request.headers.get('cf-connecting-ip') ?? undefined
    const h = { ...headersOf(request), 'x-relay-method': 'GET', 'x-relay-query': query }
    const call = { at: now, ...(await seal(reg.key, { h, b: '', ...(ip ? { ip } : {}) })) }
    const out = await this.ask(app, id, call)
    return out ? text(out.status, out.text) : text(503, 'app offline')
  }

  async incoming(request) {
    const reg = await this.ctx.storage.get('reg')
    if (!reg) return text(404, 'Nenhuma rotina com esse endereço. · No routine at that address.\n')
    const now = this.now()
    const refused = this.limited(reg)
    if (refused) return refused
    const { maxBody, label } = limitsOf(reg)
    const tooBig = () => text(413, `Grande demais (máx. ${label}). · Too big (max. ${label}).\n`)
    if (Number(request.headers.get('content-length') ?? 0) > maxBody) return tooBig()
    const body = new Uint8Array(await request.arrayBuffer())
    if (body.length > maxBody) return tooBig()
    const id = crypto.randomUUID()
    const ip = request.headers.get('cf-connecting-ip') ?? undefined
    const sealed = await seal(reg.key, { h: headersOf(request), b: b64(body), ...(ip ? { ip } : {}) })
    const call = { at: now, ...sealed }
    // Install the waiter before dispatch: a fast app can acknowledge in the same turn.
    let answer
    if (this.app()) answer = new Promise((resolve) => this.waits.set(id, resolve))
    let timer
    try {
      const error = await this.dispatch({ incoming: { id, call, key: reg.key, hash: reg.hash } })
      if (error) return text(error, error === 503 ? 'Chamadas demais esperando. · Too many calls waiting.\n' : 'not found\n')
      if (answer) {
        const out = await Promise.race([answer, new Promise((resolve) => { timer = setTimeout(resolve, WAIT_MS) })])
        if (out) return text(out.status, out.text)
      }
    } finally {
      clearTimeout(timer)
      this.waits.delete(id)
    }
    return text(202, 'Guardada: o computador está fora do ar e a recebe quando voltar (até 24 h). · Kept: the computer is offline and gets it when it is back (up to 24 h).\n')
  }
}
