// A WhatsApp number on Meta's official Cloud API, through the service with a fake Graph API (no Meta account
// here): adding it checks the keys and seals them, Meta is told the webhook (the relay's address on a desktop,
// the server's route on a server), the handshake and the signature guard what comes in, and what agents send
// follows Meta's rules (24 h window, templates, no edits or polls) on top of the number's own.
import { createHmac } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import { WhatsApp, type Inbound, type ToolCtx } from '../src/core/whatsapp'
import { GRAPH_VERSION, parse, variablesOf } from '../src/core/whatsapp/cloud'
import type { RelayCall, RelayLinkOptions } from '../src/core/hook-relay'
import { OutsideHooks } from '../src/core/hooks-outside'
import { whatsappRequest } from '../src/server/whatsapp-http'
import { ALL_CHATS, CLOUD_LIMITS, clampSettings, judgeSend, defaultSettings, type WhatsAppAccess, type WhatsAppTemplate } from '../src/shared/whatsapp'

const PHONE_ID = '1098765432101'
const WABA = '2098765432102'
const TOKEN = 'EAAG-test-token-never-shown'
const APP_SECRET = 'app-secret-123'
const ANA = '5511900000001'
const ANA_CHAT = `${ANA}@s.whatsapp.net`
const agent = { id: 'ag', name: 'Vendas' }
const noFile: ToolCtx['file'] = () => undefined
const KEYS = { phoneId: PHONE_ID, wabaId: WABA, token: TOKEN, appSecret: APP_SECRET }

// ---------- a fake Graph API ----------

interface GraphCall {
  method: string
  path: string
  auth: string
  body?: Record<string, unknown>
  form?: FormData
}

class FakeGraph {
  calls: GraphCall[] = []
  sent = 0
  refuse?: { status: number; body: unknown; on?: (c: GraphCall) => boolean }
  templates: { name: string; language: string; status: string; components: Record<string, unknown>[] }[] = [
    { name: 'pedido_pronto', language: 'pt_BR', status: 'APPROVED', components: [{ type: 'BODY', text: 'Oi {{1}}, seu pedido {{2}} está pronto.' }] },
    { name: 'rascunho', language: 'pt_BR', status: 'PENDING', components: [{ type: 'BODY', text: 'x' }] }
  ]
  files = new Map<string, Buffer>()
  onSubscribe?: (body: Record<string, unknown>) => Promise<void>
  tokens = new Set([TOKEN]) // the access tokens Meta takes
  appSecret = APP_SECRET // the secret of the tokens' app: an appsecret_proof made with another one is refused
  wabaOverride?: string // where subscribed_apps told Meta to deliver
  phoneOverride?: string // an override set on the number itself (another integration's)
  redirects = new Map<string, string>() // a file address Meta sends on to another

  messages(): Record<string, unknown>[] {
    return this.calls.filter((c) => c.method === 'POST' && c.path === `/${PHONE_ID}/messages`).map((c) => c.body!)
  }
  sends(): Record<string, unknown>[] {
    return this.messages().filter((b) => b['type'] !== undefined)
  }

  fetch = (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input))
    const auth = String((init?.headers as Record<string, string> | undefined)?.['Authorization'] ?? '')
    const hop = this.redirects.get(url.href)
    if (hop) {
      this.calls.push({ method: 'GET', path: url.href, auth })
      return new Response(null, { status: 302, headers: { location: hop } })
    }
    if (url.hostname === 'lookaside.fbsbx.com') {
      const data = this.files.get(url.pathname.slice(1))
      return data ? new Response(new Uint8Array(data), { status: 200, headers: { 'content-type': 'image/jpeg' } }) : new Response(null, { status: 404 })
    }
    if (url.hostname !== 'graph.test') {
      this.calls.push({ method: 'GET', path: url.href, auth })
      return new Response('elsewhere', { status: 200 })
    }
    const path = url.pathname.replace(`/${GRAPH_VERSION}`, '') + url.search
    const method = init?.method ?? 'GET'
    const call: GraphCall = { method, path: url.pathname.replace(`/${GRAPH_VERSION}`, ''), auth }
    if (typeof init?.body === 'string') call.body = JSON.parse(init.body) as Record<string, unknown>
    if (init?.body instanceof FormData) call.form = init.body
    this.calls.push(call)
    const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    if (this.refuse && (!this.refuse.on || this.refuse.on(call))) return json(this.refuse.body, this.refuse.status)
    const token = auth.replace(/^Bearer /, '')
    if (!this.tokens.has(token)) return json({ error: { code: 190, message: 'bad token' } }, 401)
    // Meta checks a proof it is given against the secret of the token's app.
    const proof = url.searchParams.get('appsecret_proof')
    if (proof !== null && proof !== createHmac('sha256', this.appSecret).update(token).digest('hex')) return json({ error: { message: 'Invalid appsecret_proof provided in the API argument', type: 'GraphMethodException', code: 100 } }, 400)
    if (method === 'GET' && path.startsWith(`/${PHONE_ID}?fields=webhook_configuration`))
      return json({ webhook_configuration: { ...(this.phoneOverride ? { phone_number: this.phoneOverride } : {}), ...(this.wabaOverride ? { whatsapp_business_account: this.wabaOverride } : {}), application: 'https://app.example/callback' }, id: PHONE_ID })
    if (method === 'GET' && path.startsWith(`/${PHONE_ID}?fields=`)) return json({ display_phone_number: '+55 11 98888-7777', verified_name: 'Loja Exemplo', id: PHONE_ID })
    if (method === 'POST' && call.path === `/${WABA}/subscribed_apps`) {
      // With no body, the app's own callback comes back.
      if (!call.body) this.wabaOverride = undefined
      else {
        await this.onSubscribe?.(call.body)
        this.wabaOverride = String(call.body['override_callback_uri'])
      }
      return json({ success: true })
    }
    if (method === 'GET' && call.path === `/${WABA}/message_templates`) return json({ data: this.templates })
    if (method === 'POST' && call.path === `/${PHONE_ID}/media`) return json({ id: 'up-1' })
    if (method === 'POST' && call.path === `/${PHONE_ID}/messages`) return call.body?.['status'] === 'read' ? json({ success: true }) : json({ messaging_product: 'whatsapp', messages: [{ id: `wamid.OUT${++this.sent}` }] })
    const media = /^\/(media-[\w-]+)$/.exec(call.path)?.[1]
    if (method === 'GET' && media && this.files.has(media)) return json({ url: `https://lookaside.fbsbx.com/${media}`, mime_type: 'image/jpeg', file_size: this.files.get(media)!.length, id: media })
    return json({ error: { code: 100, message: `unknown ${method} ${path}` } }, 400)
  }) as typeof fetch
}

// ---------- the relay's line, faked ----------

type FakeLink = { opts: RelayLinkOptions; online: boolean; start(): void; stop(): void }

// The app's sealed secrets, in memory.
const memorySecrets = (): { map: Map<string, string>; get(k: string): Promise<string | undefined>; set(k: string, v: string | undefined): Promise<void>; getJson<T>(k: string): Promise<T | undefined>; setJson(k: string, v: unknown): Promise<void> } => {
  const map = new Map<string, string>()
  return {
    map,
    get: async (k) => map.get(k),
    set: async (k, v) => void (v === undefined ? map.delete(k) : map.set(k, v)),
    getJson: async <T,>(k: string) => (map.has(k) ? (JSON.parse(map.get(k)!) as T) : undefined),
    setJson: async (k, v) => void (v === undefined ? map.delete(k) : map.set(k, JSON.stringify(v)))
  }
}

const sign = (body: string | Buffer, secret = APP_SECRET): string => `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`
const hookBody = (value: Record<string, unknown>, phoneId = PHONE_ID): string =>
  JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: WABA, changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { display_phone_number: '5511988887777', phone_number_id: phoneId }, ...value } }] }] })
const secs = (ms: number): string => String(Math.floor(ms / 1000))
const textFrom = (id: string, text: string, at = Date.now(), from = ANA) => ({ contacts: [{ wa_id: from, profile: { name: 'Ana' } }], messages: [{ from, id, timestamp: secs(at), type: 'text', text: { body: text } }] })

let dir: string
let graph: FakeGraph
let links: FakeLink[]
let relayCalls: string[]
let secrets: ReturnType<typeof memorySecrets>
let wakes: Inbound[]
let failures: string[]
let wa: WhatsApp
let files: Record<string, { path: string; name: string }>
let typingMs = 0 // how long a send "types" before it leaves
let logs: string[]

const make = (server?: string): WhatsApp =>
  new WhatsApp({
    dir,
    agents: () => [agent],
    changed: () => {},
    wake: (_id, inbound) => void wakes.push(inbound),
    artifact: (id) => files[id],
    pace: { gapMs: [0, 0], typingMs: () => typingMs },
    log: (text) => void logs.push(text),
    secrets,
    graph: { base: `https://graph.test/${GRAPH_VERSION}`, fetch: graph.fetch },
    ...(server ? { server } : {}),
    relay: 'https://relay.test',
    relayLink: (opts) => {
      const l: FakeLink = {
        opts,
        online: false,
        start: () => {
          l.online = true
          opts.onStatus?.(true)
        },
        stop: () => void (l.online = false)
      }
      links.push(l)
      return l
    },
    relayFetch: (async (url: string, init?: RequestInit) => (relayCalls.push(`${init?.method ?? 'GET'} ${url}`), new Response(null, { status: 204 }))) as typeof fetch,
    failed: (_agentId, text) => void failures.push(text)
  })

// A cloud number where the agent answers every conversation alone, Ana wrote a minute ago, and arrivals only store.
async function ready(rows: WhatsAppAccess[] = [{ agentId: 'ag', chat: ALL_CHATS, level: 'reply', send: 'auto' }], inbound: 'store' | 'wake' = 'store'): Promise<string> {
  const n = await wa.add({ name: 'Loja', description: '', kind: 'cloud', cloud: KEYS })
  await wa.setAccess(n.id, rows)
  await wa.update(n.id, { settings: { inbound } })
  const body = hookBody(textFrom('wamid.IN1', 'Oi, meu pedido?', Date.now() - 60_000))
  expect((await wa.webhook({ method: 'POST', query: '', body: Buffer.from(body), signature: sign(body) })).status).toBe(200)
  return n.id
}

const relayCall = (headers: Record<string, string>, body = ''): RelayCall => ({ id: `r${Math.random()}`, at: Date.now(), headers, body: Buffer.from(body) })

beforeEach(() => {
  setLang('en')
  dir = mkdtempSync(join(tmpdir(), 'wa-cloud-'))
  graph = new FakeGraph()
  links = []
  relayCalls = []
  secrets = memorySecrets()
  wakes = []
  failures = []
  files = {}
  typingMs = 0
  logs = []
  wa = make()
})

afterEach(async () => {
  vi.useRealTimers()
  await wa.stop()
  rmSync(dir, { recursive: true, force: true })
})

describe('adding a number on the official API', () => {
  it('checks the keys with Meta, seals them, and tells Meta the relay address with the verify token', async () => {
    const n = await wa.add({ name: 'Loja', description: 'Vendas', kind: 'cloud', cloud: KEYS })
    expect(n.kind).toBe('cloud')
    expect(n.status).toBe('connected')
    expect(n.phone).toBe('5511988887777')
    expect(n.cloud).toMatchObject({ phoneId: PHONE_ID, wabaId: WABA, verifiedName: 'Loja Exemplo' })
    // The relay address was claimed and its line opened before Meta was told.
    expect(links).toHaveLength(1)
    const url = `https://relay.test/api/gatilho/${links[0]!.opts.id}`
    expect(links[0]!.opts.id).toMatch(/^[\w-]{24}$/)
    expect(links[0]!.opts.kind).toBe('whatsapp') // the relay gives this address Meta's pace and body sizes
    const sub = graph.calls.find((c) => c.path === `/${WABA}/subscribed_apps`)!
    expect(sub.method).toBe('POST')
    expect(sub.body).toEqual({ override_callback_uri: url, verify_token: secrets.map.get('whatsapp:verify-token') })
    expect(n.cloud!.webhook).toMatchObject({ url, via: 'relay', state: 'ok', online: true })
    expect(n.cloud!.webhook.verifyToken).toBe(secrets.map.get('whatsapp:verify-token'))
    // The keys are in the sealed secrets, never in WhatsApp's own database.
    expect(JSON.parse(secrets.map.get(`whatsapp:${n.id}:cloud`)!)).toEqual({ token: TOKEN, appSecret: APP_SECRET })
    for (const f of readdirSync(dir).filter((x) => x.startsWith('whatsapp.db'))) expect(readFileSync(join(dir, f)).toString('latin1')).not.toContain(TOKEN)
    // The limits are the official API's.
    expect(n.settings.dailyLimit).toBe(CLOUD_LIMITS.daily)
  })

  it('refuses keys Meta does not accept, and ids that are not numbers, keeping nothing', async () => {
    graph.refuse = { status: 401, body: { error: { code: 190, message: 'Invalid OAuth access token' } } }
    await expect(wa.add({ name: 'Loja', description: '', kind: 'cloud', cloud: KEYS })).rejects.toThrow(/access token expired/)
    graph.refuse = undefined
    await expect(wa.add({ name: 'Loja', description: '', kind: 'cloud', cloud: { ...KEYS, phoneId: 'abc' } })).rejects.toThrow(/numbers only/)
    await expect(wa.add({ name: 'Loja', description: '', kind: 'cloud', cloud: { ...KEYS, token: '' } })).rejects.toThrow()
    expect((await wa.state()).numbers).toHaveLength(0)
    expect([...secrets.map.keys()].filter((k) => k.endsWith(':cloud'))).toEqual([])
    // The same Meta number twice is refused.
    await wa.add({ name: 'Loja', description: '', kind: 'cloud', cloud: KEYS })
    await expect(wa.add({ name: 'Outra', description: '', kind: 'cloud', cloud: KEYS })).rejects.toThrow(/already added/)
  })

  it('shows the address and the token to paste when Meta could not be told, and tries again on request', async () => {
    graph.refuse = { status: 403, body: { error: { code: 200, message: 'Permissions error' } }, on: (c) => c.path.endsWith('/subscribed_apps') }
    const n = await wa.add({ name: 'Loja', description: '', kind: 'cloud', cloud: KEYS })
    expect(n.cloud!.webhook.state).toBe('manual')
    expect(n.cloud!.webhook.url).toMatch(/^https:\/\/relay\.test\/api\/gatilho\//)
    expect(n.cloud!.webhook.verifyToken).toBeTruthy()
    expect(n.cloud!.webhook.error).toMatch(/whatsapp_business_management/)
    graph.refuse = undefined
    expect((await wa.subscribe(n.id)).cloud!.webhook.state).toBe('ok')
  })

  it('on a server with https, gives Meta the server’s own route and opens no relay line', async () => {
    await wa.stop()
    wa = make('https://srv.example')
    const n = await wa.add({ name: 'Loja', description: '', kind: 'cloud', cloud: KEYS })
    expect(links).toHaveLength(0)
    expect(n.cloud!.webhook).toMatchObject({ url: 'https://srv.example/whatsapp/webhook', via: 'server', state: 'ok' })
  })

  it('opens the keys again after a restart, and takes the relay address off when the last cloud number goes', async () => {
    const n = await wa.add({ name: 'Loja', description: '', kind: 'cloud', cloud: KEYS })
    const id = links[0]!.opts.id
    await wa.stop()
    wa = make()
    await wa.start()
    const back = (await wa.state()).numbers[0]!
    expect(back.status).toBe('connected')
    expect(links.at(-1)!.opts.id).toBe(id) // the same address, not a new one
    expect(back.cloud!.webhook.state).toBe('ok')
    await wa.remove(n.id)
    expect(relayCalls).toContain(`DELETE https://relay.test/api/gatilho/${id}`)
    expect(secrets.map.has(`whatsapp:${n.id}:cloud`)).toBe(false)
    expect(secrets.map.has('whatsapp:relay')).toBe(false)
  })

  it('has no disconnect, history or QR code', async () => {
    const id = await ready()
    await expect(wa.disconnect(id)).rejects.toThrow(/remove it/)
    await expect(wa.history(id, ANA_CHAT)).rejects.toThrow(/earlier messages/)
  })
})

describe("Meta's webhook", () => {
  it('answers the handshake through the relay only with the verify token, and routines refuse a GET', async () => {
    await wa.add({ name: 'Loja', description: '', kind: 'cloud', cloud: KEYS })
    const token = secrets.map.get('whatsapp:verify-token')!
    const onCall = links[0]!.opts.onCall
    expect(await onCall(relayCall({ 'x-relay-method': 'GET', 'x-relay-query': `hub.mode=subscribe&hub.verify_token=${encodeURIComponent(token)}&hub.challenge=1158201444` }))).toEqual({ status: 200, text: '1158201444' })
    expect((await onCall(relayCall({ 'x-relay-method': 'GET', 'x-relay-query': 'hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1' }))).status).toBe(403)
    expect((await onCall(relayCall({ 'x-relay-method': 'GET', 'x-relay-query': `hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=<script>` }))).status).toBe(403)
    // A routine's address from outside takes POSTs only: the relay's GET is refused there.
    const hooks = new OutsideHooks({ db: { routines: () => [] } as never, secrets, routines: { fromOutside: () => 'ok' }, save: () => {}, relay: 'https://relay.test' })
    expect((await hooks.receive('x'.repeat(24), 'relay', { headers: { 'x-relay-method': 'GET', 'x-relay-query': 'a=b' }, body: Buffer.alloc(0) })).status).toBe(405)
  })

  it('reads a POST only when one number’s app secret signed it', async () => {
    const id = await ready()
    const body = hookBody(textFrom('wamid.IN2', 'Segunda'))
    expect((await wa.webhook({ method: 'POST', query: '', body: Buffer.from(body) })).status).toBe(401)
    expect((await wa.webhook({ method: 'POST', query: '', body: Buffer.from(body), signature: sign(body, 'another-secret') })).status).toBe(401)
    expect((await wa.webhook({ method: 'POST', query: '', body: Buffer.from(body), signature: sign(`${body} `) })).status).toBe(401)
    expect((await wa.webhook({ method: 'PUT', query: '', body: Buffer.from(body), signature: sign(body) })).status).toBe(405)
    // Nothing of the refused ones was kept.
    expect((await wa.call(agent, 'whatsapp_read', { number: 'Loja', chat: 'Ana' })).text).not.toContain('Segunda')
    // Through the relay, signed: kept.
    const out = await links[0]!.opts.onCall(relayCall({ 'x-hub-signature-256': sign(body), 'content-type': 'application/json' }, body))
    expect(out.status).toBe(200)
    expect((await wa.call(agent, 'whatsapp_read', { number: 'Loja', chat: 'Ana' })).text).toContain('Segunda')
    // Signed by this app but for a phone id it doesn't have: ignored, and Meta told all is well.
    const other = hookBody(textFrom('wamid.IN3', 'Outro número'), '999999999')
    expect((await wa.webhook({ method: 'POST', query: '', body: Buffer.from(other), signature: sign(other) })).status).toBe(200)
    expect((await wa.chats(id)).map((c) => c.id)).toEqual([ANA_CHAT])
  })

  it('on a server: the route answers the handshake, refuses an unsigned POST before reading it, and passes a signed one', async () => {
    await wa.stop()
    wa = make('https://srv.example')
    await wa.add({ name: 'Loja', description: '', kind: 'cloud', cloud: KEYS })
    const token = secrets.map.get('whatsapp:verify-token')!
    const asked: string[] = []
    const server: Server = createServer((req, res) =>
      whatsappRequest(req, res, new URL(req.url ?? '/', 'http://x'), async (msg) => {
        asked.push(String(msg['method']))
        const out = await wa.webhook({ method: String(msg['method']), query: String(msg['query']), body: Buffer.from(String(msg['body']), 'base64'), ...(msg['signature'] ? { signature: String(msg['signature']) } : {}) })
        return out
      })
    )
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/whatsapp/webhook`
    try {
      const hs = await fetch(`${base}?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(token)}&hub.challenge=42`)
      expect([hs.status, await hs.text()]).toEqual([200, '42'])
      const body = hookBody(textFrom('wamid.S1', 'Pelo servidor'))
      expect((await fetch(base, { method: 'POST', body })).status).toBe(401)
      expect(asked).toEqual(['GET']) // the unsigned POST never reached the core
      expect((await fetch(base, { method: 'POST', body, headers: { 'x-hub-signature-256': sign(body) } })).status).toBe(200)
      // Too big: refused (or the line cut) before the core is asked.
      const big = await fetch(base, { method: 'POST', body: 'x'.repeat(1024 * 1024 + 10), headers: { 'x-hub-signature-256': sign('x') } }).then((r) => r.status, () => 413)
      expect(big).toBe(413)
      expect(asked).toEqual(['GET', 'POST'])
    } finally {
      server.close()
    }
  })

  it('stores text, files, reactions and the owner’s own replies from the phone, and wakes the agent for a new message', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const id = await ready(undefined, 'wake')
    await vi.advanceTimersByTimeAsync(9_000)
    expect(wakes).toHaveLength(1)
    expect(wakes[0]!.messages.map((m) => m.text)).toEqual(['Oi, meu pedido?'])
    expect(wakes[0]!.chat).toMatchObject({ id: ANA_CHAT, name: 'Ana', phone: ANA })
    // A photo: its file comes from Meta with the token, and the agent sees it.
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100)])
    graph.files.set('media-1', jpeg)
    const photo = hookBody({ messages: [{ from: ANA, id: 'wamid.IMG', timestamp: secs(Date.now()), type: 'image', image: { id: 'media-1', mime_type: 'image/jpeg', caption: 'nota fiscal' } }] })
    vi.useRealTimers() // the file is written to disk: real time from here on
    await wa.webhook({ method: 'POST', query: '', body: Buffer.from(photo), signature: sign(photo) })
    await vi.waitFor(async () => expect((await wa.call(agent, 'whatsapp_media', { number: 'Loja', chat: 'Ana', message: 'wamid.IMG' })).image?.mimeType).toBe('image/jpeg'))
    expect(graph.calls.some((c) => c.path === '/media-1' && c.auth === `Bearer ${TOKEN}`)).toBe(true)
    // A reaction, a button reply, a location: kept as lines.
    const more = hookBody({
      messages: [
        { from: ANA, id: 'wamid.R1', timestamp: secs(Date.now()), type: 'reaction', reaction: { message_id: 'wamid.IN1', emoji: '👍' } },
        { from: ANA, id: 'wamid.B1', timestamp: secs(Date.now()), type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: 'b1', title: 'Sim, confirmo' } } },
        { from: ANA, id: 'wamid.L1', timestamp: secs(Date.now()), type: 'location', location: { latitude: -23.5, longitude: -46.6, name: 'Loja' } }
      ]
    })
    await wa.webhook({ method: 'POST', query: '', body: Buffer.from(more), signature: sign(more) })
    const read = (await wa.call(agent, 'whatsapp_read', { number: 'Loja', chat: 'Ana' })).text
    expect(read).toContain('👍')
    expect(read).toContain('Sim, confirmo')
    expect(read).toContain('-23.5, -46.6')
    // The owner answered from the WhatsApp Business app (coexistence): the conversation is theirs for a while.
    const echo = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: WABA, changes: [{ field: 'smb_message_echoes', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: PHONE_ID }, message_echoes: [{ from: '5511988887777', to: ANA, id: 'wamid.ECHO', timestamp: secs(Date.now()), type: 'text', text: { body: 'Deixa comigo' } }] } }] }] })
    await wa.webhook({ method: 'POST', query: '', body: Buffer.from(echo), signature: sign(echo) })
    expect((await wa.chats(id))[0]!.pausedUntil).toBeGreaterThan(Date.now())
    const send = await wa.call(agent, 'whatsapp_send', { number: 'Loja', chat: 'Ana', text: 'Já vejo' }, { file: noFile })
    expect(send.approval).toBeDefined() // paused: a person decides
  })
})

describe('what agents send on the official API', () => {
  it('sends text inside the 24 h window, as an answer, with "typing…" first', async () => {
    const id = await ready()
    await wa.update(id, { settings: { markRead: true } })
    const out = await wa.call(agent, 'whatsapp_send', { number: 'Loja', chat: 'Ana', text: 'Está pronto!', reply_to: 'wamid.IN1' }, { file: noFile })
    expect(out.isError).toBeUndefined()
    await vi.waitFor(() => expect(graph.sends()).toHaveLength(1))
    expect(graph.sends()[0]).toMatchObject({ messaging_product: 'whatsapp', to: ANA, type: 'text', text: { body: 'Está pronto!' }, context: { message_id: 'wamid.IN1' } })
    expect(graph.messages()).toContainEqual({ messaging_product: 'whatsapp', status: 'read', message_id: 'wamid.IN1', typing_indicator: { type: 'text' } })
  })

  it('refuses free text past 24 h and lists the approved templates; sends a template, after a yes for someone new', async () => {
    const id = await ready()
    // Ana wrote two days ago.
    const old = hookBody(textFrom('wamid.OLD', 'Antiga', Date.now() - 48 * 3_600_000, '5511900000009'))
    await wa.webhook({ method: 'POST', query: '', body: Buffer.from(old), signature: sign(old) })
    const late = await wa.call(agent, 'whatsapp_send', { number: 'Loja', phone: '5511900000009', text: 'Oi de novo' }, { file: noFile })
    expect(late.isError).toBe(true)
    expect(late.text).toContain('only an approved template')
    expect(late.text).toContain('pedido_pronto (pt_BR, 2 var.)')
    expect(late.text).not.toContain('rascunho') // not approved
    // Wrong variables: told what the template needs.
    const wrong = await wa.call(agent, 'whatsapp_send', { number: 'Loja', phone: '5511900000009', template: { name: 'pedido_pronto', variables: ['Ana'] } }, { file: noFile })
    expect(wrong.text).toContain('2 variables')
    // A template goes (that contact wrote once, so the conversation's own rule applies: alone).
    const ok = await wa.call(agent, 'whatsapp_send', { number: 'Loja', phone: '5511900000009', template: { name: 'pedido_pronto', language: 'pt_BR', variables: ['Bia', '#42'] } }, { file: noFile })
    expect(ok.isError).toBeUndefined()
    await vi.waitFor(() => expect(graph.sends()).toHaveLength(1))
    expect(graph.sends()[0]).toMatchObject({ to: '5511900000009', type: 'template', template: { name: 'pedido_pronto', language: { code: 'pt_BR' }, components: [{ type: 'body', parameters: [{ type: 'text', text: 'Bia' }, { type: 'text', text: '#42' }] }] } })
    // Someone who never wrote: a template still, and a person says yes first; the card shows the filled text.
    const first = await wa.call(agent, 'whatsapp_send', { number: 'Loja', phone: '5521999990001', text: 'Olá!' }, { file: noFile })
    expect(first.text).toContain('only an approved template')
    const ask = await wa.call(agent, 'whatsapp_send', { number: 'Loja', phone: '5521999990001', template: { name: 'pedido_pronto', variables: ['Caio', '#7'] } }, { file: noFile })
    expect(ask.approval?.args).toMatchObject({ first_contact: true, text: 'Oi Caio, seu pedido #7 está pronto.', template: { name: 'pedido_pronto', language: 'pt_BR', variables: ['Caio', '#7'] } })
    expect(ask.approval?.detail).toBe('Oi Caio, seu pedido #7 está pronto.')
    expect(wa.what(ask.approval!.args, 'whatsapp_send')).toContain('pedido_pronto')
    expect(graph.sends()).toHaveLength(1)
    const done = await wa.approved('ag', ask.approval!.args, 'whatsapp_send')
    expect(done.ok).toBe(true)
    expect(graph.sends()).toHaveLength(2)
    expect(graph.sends()[1]).toMatchObject({ to: '5521999990001', type: 'template' })
    expect((await wa.state()).numbers.find((n) => n.id === id)!.newToday).toBe(1)
  })

  it('a template only on a cloud number, alone', async () => {
    await ready()
    const mixed = await wa.call(agent, 'whatsapp_send', { number: 'Loja', chat: 'Ana', text: 'oi', template: { name: 'pedido_pronto', variables: ['a', 'b'] } }, { file: noFile })
    expect(mixed.text).toContain('A template goes alone')
  })

  it('uploads a file and sends it by its media id, with its caption', async () => {
    await ready()
    const path = join(dir, 'proposta.pdf')
    writeFileSync(path, Buffer.from('%PDF-1.4 fake'))
    const out = await wa.call(agent, 'whatsapp_send', { number: 'Loja', chat: 'Ana', file: 'proposta.pdf', text: 'Segue' }, { file: (name) => (name === 'proposta.pdf' ? { id: 'f1', path, name } : undefined) })
    expect(out.isError).toBeUndefined()
    await vi.waitFor(() => expect(graph.sends()).toHaveLength(1))
    const up = graph.calls.find((c) => c.path === `/${PHONE_ID}/media`)!
    expect(up.form?.get('messaging_product')).toBe('whatsapp')
    expect(up.form?.get('type')).toBe('application/pdf')
    expect(graph.sends()[0]).toMatchObject({ type: 'document', document: { id: 'up-1', caption: 'Segue', filename: 'proposta.pdf' } })
  })

  it('reacts inside the window, marks what it read as read, and refuses edits and polls', async () => {
    const id = await ready()
    await wa.update(id, { settings: { markRead: true } })
    const r = await wa.call(agent, 'whatsapp_react', { number: 'Loja', chat: 'Ana', message: 'wamid.IN1', emoji: '❤️' })
    expect(r.isError).toBeUndefined()
    expect(graph.sends().at(-1)).toMatchObject({ type: 'reaction', reaction: { message_id: 'wamid.IN1', emoji: '❤️' } })
    await wa.call(agent, 'whatsapp_read', { number: 'Loja', chat: 'Ana' })
    await vi.waitFor(() => expect(graph.messages()).toContainEqual({ messaging_product: 'whatsapp', status: 'read', message_id: 'wamid.IN1' }))
    await wa.call(agent, 'whatsapp_send', { number: 'Loja', chat: 'Ana', text: 'Oi' }, { file: noFile })
    const sent = (await wa.call(agent, 'whatsapp_read', { number: 'Loja', chat: 'Ana' })).text.match(/\(#(\w{6})\) Agent/)?.[1]
    const edit = await wa.call(agent, 'whatsapp_edit', { number: 'Loja', chat: 'Ana', message: sent ?? 'x', text: 'Olá' })
    expect(edit.isError).toBe(true)
    expect(edit.text).toContain("can't be fixed or deleted")
    const poll = await wa.call(agent, 'whatsapp_send', { number: 'Loja', chat: 'Ana', poll: { question: 'Qual?', options: ['A', 'B'] } }, { file: noFile })
    expect(poll.isError).toBe(true)
    expect(poll.text).toContain('no polls')
  })

  it('keeps the day’s limit and the official API’s clamps', async () => {
    const id = await ready()
    await wa.update(id, { settings: { dailyLimit: 1 } })
    expect((await wa.call(agent, 'whatsapp_send', { number: 'Loja', chat: 'Ana', text: 'um' }, { file: noFile })).isError).toBeUndefined()
    const over = await wa.call(agent, 'whatsapp_send', { number: 'Loja', chat: 'Ana', text: 'dois' }, { file: noFile })
    expect(over.isError).toBe(true)
    expect(clampSettings({ dailyLimit: 10_000_000 }, 'cloud').dailyLimit).toBe(CLOUD_LIMITS.dailyMax)
    expect(clampSettings({ dailyLimit: 10_000 }, 'qr').dailyLimit).toBe(300)
    expect(judgeSend({ settings: defaultSettings('cloud'), access: { agentId: 'a', chat: 'c', level: 'reply', send: 'auto' }, sentToday: 0, newToday: 0, text: 'x', chat: { contactedToday: false }, now: 0, cloud: { template: false } })).toEqual({ ok: false, why: 'needs_template' })
  })

  it('tells the person when Meta says a message failed, and an expired token on the number’s screen', async () => {
    const id = await ready()
    await wa.call(agent, 'whatsapp_send', { number: 'Loja', chat: 'Ana', text: 'Oi' }, { file: noFile })
    await vi.waitFor(() => expect(graph.sends()).toHaveLength(1))
    const status = hookBody({ statuses: [{ id: 'wamid.OUT1', status: 'failed', timestamp: secs(Date.now()), recipient_id: ANA, errors: [{ code: 131047, title: 'Re-engagement message' }] }] })
    await wa.webhook({ method: 'POST', query: '', body: Buffer.from(status), signature: sign(status) })
    expect(failures).toHaveLength(1)
    expect(failures[0]).toContain('Ana')
    expect(failures[0]).toContain('only an approved template')
    graph.refuse = { status: 401, body: { error: { code: 190 } } }
    const out = await wa.call(agent, 'whatsapp_send', { number: 'Loja', chat: 'Ana', text: 'De novo' }, { file: noFile })
    expect(out.isError).toBe(true)
    const n = (await wa.state()).numbers.find((x) => x.id === id)!
    expect(n.status).toBe('disconnected')
    expect(n.error).toContain('access token expired')
  })
})

describe('reading what Meta sends', () => {
  it('finds the variables of a template, numbered or named', () => {
    expect(variablesOf('Oi {{1}}, {{2}} e {{1}}')).toEqual(['1', '2'])
    expect(variablesOf('Oi {{first_name}}')).toEqual(['first_name'])
    const t: WhatsAppTemplate = { name: 'x', language: 'pt_BR', body: 'Oi {{1}}', variables: ['1'] }
    expect(t.variables).toHaveLength(1)
  })

  it('skips what is shaped differently, and contacts known only by a username', () => {
    expect(parse(null)).toEqual({ messages: [], reactions: [], edits: [], failures: [] })
    expect(parse({ entry: [{ changes: [{ value: { metadata: { phone_number_id: PHONE_ID }, messages: [{ id: 'x', type: 'text', text: { body: 'oi' }, from_user_id: 'BR.123' }] } }] }] }).messages).toEqual([])
    expect(parse({ entry: 'x' }).messages).toEqual([])
  })
})

// ---------- what a review found ----------

const echoOf = (id: string, at: number, extra: Record<string, unknown> = { type: 'text', text: { body: 'Deixa comigo' } }): string =>
  JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: WABA, changes: [{ field: 'smb_message_echoes', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: PHONE_ID }, message_echoes: [{ from: '5511988887777', to: ANA, id, timestamp: secs(at), ...extra }] } }] }] })
const post = (body: string, secret = APP_SECRET) => wa.webhook({ method: 'POST', query: '', body: Buffer.from(body), signature: sign(body, secret) })
const pausedLeft = async (id: string): Promise<number> => ((await wa.chats(id)).find((c) => c.id === ANA_CHAT)?.pausedUntil ?? 0) - Date.now()

describe('the app secret', () => {
  it('is checked with Meta when the number is added: a typo is refused, nothing kept', async () => {
    await expect(wa.add({ name: 'Loja', description: '', kind: 'cloud', cloud: { ...KEYS, appSecret: 'typo' } })).rejects.toThrow(/app secret isn't the secret of the app that made this access token/)
    expect((await wa.state()).numbers).toHaveLength(0)
    expect([...secrets.map.keys()].filter((k) => k.endsWith(':cloud'))).toEqual([])
    const check = graph.calls.find((c) => c.path === `/${PHONE_ID}`)!
    expect(check).toBeDefined()
  })

  it('the screen says so when Meta keeps signing a number’s calls with another secret, and one it signs clears it', async () => {
    const id = await ready()
    const body = hookBody(textFrom('wamid.S1', 'oi'))
    for (let i = 0; i < 2; i++) expect((await post(body, 'reset-at-meta')).status).toBe(401)
    expect((await wa.state()).numbers[0]!.cloud!.webhook.badSignature).toBeUndefined() // one or two may be a forgery
    expect((await post(body, 'reset-at-meta')).status).toBe(401)
    expect((await wa.state()).numbers[0]!.cloud!.webhook.badSignature).toBe(true)
    expect(logs.some((l) => l.includes('another app secret'))).toBe(true)
    // A body for a number this app doesn't have counts toward none of its own.
    await post(hookBody(textFrom('wamid.S3', 'oi'), '999999999'), 'reset-at-meta')
    expect((await wa.state()).numbers.find((n) => n.id === id)!.cloud!.webhook.badSignature).toBe(true)
    expect((await post(hookBody(textFrom('wamid.S2', 'oi')))).status).toBe(200)
    expect((await wa.state()).numbers[0]!.cloud!.webhook.badSignature).toBeUndefined()
  })
})

describe('replacing the keys', () => {
  it('checks the new ones like at add, keeps the number, its rules and conversations, and tells Meta again', async () => {
    const id = await ready()
    for (let i = 0; i < 3; i++) await post(hookBody(textFrom(`wamid.B${i}`, 'oi')), 'new-secret')
    expect((await wa.state()).numbers[0]!.cloud!.webhook.badSignature).toBe(true)
    graph.tokens.add('EAAG-new-token')
    graph.appSecret = 'new-secret'
    // A token Meta doesn't take, or a secret that isn't its app's: refused, the old keys stay.
    await expect(wa.replaceKeys(id, { token: 'EAAG-wrong' })).rejects.toThrow(/access token expired/)
    await expect(wa.replaceKeys(id, { token: 'EAAG-new-token', appSecret: 'typo' })).rejects.toThrow(/app secret isn't/)
    await expect(wa.replaceKeys(id, {})).rejects.toThrow(/new access token/)
    expect(JSON.parse(secrets.map.get(`whatsapp:${id}:cloud`)!)).toEqual({ token: TOKEN, appSecret: APP_SECRET })
    const subs = graph.calls.filter((c) => c.path.endsWith('/subscribed_apps')).length
    const n = await wa.replaceKeys(id, { token: 'EAAG-new-token', appSecret: 'new-secret' })
    expect(JSON.parse(secrets.map.get(`whatsapp:${id}:cloud`)!)).toEqual({ token: 'EAAG-new-token', appSecret: 'new-secret' })
    expect(n.status).toBe('connected')
    expect(n.cloud!.webhook.badSignature).toBeUndefined()
    expect(n.cloud!.webhook.state).toBe('ok')
    expect(graph.calls.filter((c) => c.path.endsWith('/subscribed_apps')).length).toBe(subs + 1)
    expect(n.access).toEqual([{ agentId: 'ag', chat: ALL_CHATS, level: 'reply', send: 'auto' }])
    expect((await wa.chats(id)).map((c) => c.id)).toEqual([ANA_CHAT])
    // What Meta signs with the new secret is read; with the old one, not.
    expect((await post(hookBody(textFrom('wamid.N1', 'nova')), 'new-secret')).status).toBe(200)
    expect((await post(hookBody(textFrom('wamid.N2', 'velha')))).status).toBe(401)
    // Only the secret, keeping the token.
    graph.appSecret = 'third'
    await wa.replaceKeys(id, { appSecret: 'third' })
    expect(JSON.parse(secrets.map.get(`whatsapp:${id}:cloud`)!)).toEqual({ token: 'EAAG-new-token', appSecret: 'third' })
    expect(graph.calls.at(-1)!.auth).toBe('Bearer EAAG-new-token')
  })
})

describe("the owner's answers from the phone", () => {
  it('an echo that waited 5 h pauses nothing; one from 10 min ago pauses only what is left of the 30', async () => {
    const id = await ready(undefined, 'wake')
    await post(echoOf('wamid.OLDECHO', Date.now() - 5 * 3_600_000))
    expect(await pausedLeft(id)).toBeLessThanOrEqual(0)
    await post(echoOf('wamid.RECENT', Date.now() - 10 * 60_000))
    const left = await pausedLeft(id)
    expect(left).toBeGreaterThan(19 * 60_000)
    expect(left).toBeLessThanOrEqual(20 * 60_000)
  })

  it('a message the relay kept for hours wakes no one (the 10-minute limit goes by Meta’s time)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    await ready(undefined, 'wake')
    await vi.advanceTimersByTimeAsync(9_000)
    const before = wakes.length
    await post(hookBody(textFrom('wamid.LATE', 'de ontem', Date.now() - 3 * 3_600_000)))
    await vi.advanceTimersByTimeAsync(40_000)
    expect(wakes.length).toBe(before)
  })

  it('an edit or a delete the owner makes from the phone changes what is kept and pauses too', async () => {
    const id = await ready(undefined, 'wake')
    await post(echoOf('wamid.OWN', Date.now() - 40 * 60_000, { type: 'text', text: { body: 'Antes' } })) // its pause ran out
    expect(await pausedLeft(id)).toBeLessThanOrEqual(0)
    await post(echoOf('wamid.ED1', Date.now(), { type: 'edit', edit: { original_message_id: 'wamid.OWN', message: { type: 'text', text: { body: 'Depois' } } } }))
    expect(await pausedLeft(id)).toBeGreaterThan(29 * 60_000)
    const read = (await wa.call(agent, 'whatsapp_read', { number: 'Loja', chat: 'Ana' })).text
    expect(read).toContain('Depois')
    expect(read).not.toContain('Antes')
    // A delete: the message reads as deleted.
    await post(echoOf('wamid.RV1', Date.now(), { type: 'revoke', revoke: { original_message_id: 'wamid.OWN' } }))
    expect((await wa.call(agent, 'whatsapp_read', { number: 'Loja', chat: 'Ana' })).text).not.toContain('Depois')
    // The contact can't change the owner's message.
    expect(parse(JSON.parse(echoOf('x', Date.now(), { type: 'edit', edit: { original_message_id: 'm', message: { type: 'image', image: { caption: 'Nova legenda' } } } }))).edits).toEqual([
      { phoneId: PHONE_ID, peer: ANA, fromMe: true, at: expect.any(Number) as number, target: 'm', kind: 'edit', text: '[image] Nova legenda' }
    ])
  })
})

describe("where Meta delivers", () => {
  it('reads back the effective callback: an override on the number itself shows as delivering elsewhere', async () => {
    graph.phoneOverride = 'https://other-crm.example/hook'
    const n = await wa.add({ name: 'Loja', description: '', kind: 'cloud', cloud: KEYS })
    expect(n.cloud!.webhook).toMatchObject({ state: 'elsewhere', deliversTo: 'https://other-crm.example/hook' })
    expect(n.cloud!.webhook.error).toContain('other-crm.example')
    graph.phoneOverride = undefined
    expect((await wa.subscribe(n.id)).cloud!.webhook).toMatchObject({ state: 'ok' })
  })

  it('removing the last number of a business account puts the app’s own callback back; a failure is said, not blocking', async () => {
    const a = await wa.add({ name: 'Loja', description: '', kind: 'cloud', cloud: KEYS })
    expect(graph.wabaOverride).toMatch(/^https:\/\/relay\.test\//)
    expect(await wa.remove(a.id)).toEqual({})
    expect(graph.calls.at(-1)).toMatchObject({ method: 'POST', path: `/${WABA}/subscribed_apps` })
    expect(graph.calls.at(-1)!.body).toBeUndefined()
    expect(graph.wabaOverride).toBeUndefined()
    // Meta refuses: the number leaves anyway, and the screen hears why.
    const b = await wa.add({ name: 'Loja', description: '', kind: 'cloud', cloud: KEYS })
    graph.refuse = { status: 403, body: { error: { code: 200, message: 'Permissions error' } }, on: (c) => c.path.endsWith('/subscribed_apps') }
    const out = await wa.remove(b.id)
    expect(out.warning).toMatch(/couldn't take Tucano's address off/)
    expect((await wa.state()).numbers).toHaveLength(0)
  })
})

describe('an approved template', () => {
  it('goes only as the card showed it: changed at Meta after the request, nothing is sent', async () => {
    await ready()
    graph.templates[0]!.components.push({ type: 'HEADER', format: 'TEXT', text: 'Loja Exemplo' }, { type: 'FOOTER', text: 'Responda SAIR para parar' }, { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'Obrigado' }] })
    const ask = await wa.call(agent, 'whatsapp_send', { number: 'Loja', phone: '5521999990001', template: { name: 'pedido_pronto', variables: ['Caio', '#7'] } }, { file: noFile })
    // The card has every part the contact reads.
    expect(ask.approval!.args['template']).toMatchObject({ header: 'Loja Exemplo', body: 'Oi Caio, seu pedido #7 está pronto.', footer: 'Responda SAIR para parar', buttons: ['Obrigado'], hash: expect.any(String) as string })
    expect(ask.approval!.detail).toBe('Loja Exemplo\n\nOi Caio, seu pedido #7 está pronto.\n\nResponda SAIR para parar\n\n[Obrigado]')
    ;(graph.templates[0]!.components[0] as { text: string }).text = 'Oi {{1}}, pague {{2}} agora em http://x.example'
    const done = await wa.approved('ag', ask.approval!.args, 'whatsapp_send')
    expect(done.ok).toBe(false)
    expect(done.text).toContain('changed at Meta')
    expect(graph.sends()).toHaveLength(0)
    // Asked again, the new text is what the card shows, and that goes.
    const again = await wa.call(agent, 'whatsapp_send', { number: 'Loja', phone: '5521999990001', template: { name: 'pedido_pronto', variables: ['Caio', '#7'] } }, { file: noFile })
    expect(again.approval!.detail).toContain('pague #7')
    expect((await wa.approved('ag', again.approval!.args, 'whatsapp_send')).ok).toBe(true)
    expect(graph.sends()).toHaveLength(1)
  })

  it('one with a variable or a picture in its header, or a button that needs a value, is listed with why and not sent', async () => {
    const id = await ready()
    graph.templates.push(
      { name: 'com_foto', language: 'pt_BR', status: 'APPROVED', components: [{ type: 'HEADER', format: 'IMAGE' }, { type: 'BODY', text: 'Veja' }] },
      { name: 'cabecalho', language: 'pt_BR', status: 'APPROVED', components: [{ type: 'HEADER', format: 'TEXT', text: 'Oi {{1}}' }, { type: 'BODY', text: 'Corpo' }] },
      { name: 'link', language: 'pt_BR', status: 'APPROVED', components: [{ type: 'BODY', text: 'Pague' }, { type: 'BUTTONS', buttons: [{ type: 'URL', text: 'Pagar', url: 'https://x.example/{{1}}' }] }] }
    )
    const list = await wa.templates(id, true)
    expect(list.find((t) => t.name === 'com_foto')!.unsupported).toContain('image')
    expect(list.find((t) => t.name === 'cabecalho')!.unsupported).toContain('header has a variable')
    expect(list.find((t) => t.name === 'link')!.unsupported).toContain('button needs a value')
    expect(list.find((t) => t.name === 'pedido_pronto')!.unsupported).toBeUndefined()
    const out = await wa.call(agent, 'whatsapp_send', { number: 'Loja', chat: 'Ana', template: { name: 'cabecalho', variables: [] } }, { file: noFile })
    expect(out.isError).toBe(true)
    expect(out.text).toContain("can't be sent from here: its header has a variable")
    const late = await wa.call(agent, 'whatsapp_send', { number: 'Loja', phone: '5511900000077', text: 'oi' }, { file: noFile })
    expect(late.text).toContain('pedido_pronto (pt_BR, 2 var.)')
    expect(late.text).toMatch(/Can't be sent from here: .*com_foto/)
    expect(graph.sends()).toHaveLength(0)
  })
})

describe('"typing…" and the read mark', () => {
  it('with "mark as read" off, nothing tells the contact their message was read: the send only waits its pace', async () => {
    await ready()
    await wa.call(agent, 'whatsapp_send', { number: 'Loja', chat: 'Ana', text: 'Oi' }, { file: noFile })
    await vi.waitFor(() => expect(graph.sends()).toHaveLength(1))
    expect(graph.messages().filter((m) => m['status'] === 'read')).toEqual([])
  })

  it('goes only once the last check passed: the owner answering during the pace means no "typing…" and no message', async () => {
    const id = await ready()
    await wa.update(id, { settings: { markRead: true } })
    typingMs = 300
    const sending = wa.call(agent, 'whatsapp_send', { number: 'Loja', chat: 'Ana', text: 'Já vejo isso pra você' }, { file: noFile })
    await new Promise((r) => setTimeout(r, 50))
    await post(echoOf('wamid.OWNER', Date.now()))
    const out = await sending
    expect(out.isError).toBe(true)
    expect(graph.messages()).toEqual([])
  })
})

describe("the webhook's guards", () => {
  it('tries only the app secrets of the numbers a body names: signed by ours but for nobody here, it is refused', async () => {
    await ready()
    const stranger = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: '777777777', changes: [{ field: 'messages', value: { metadata: { phone_number_id: '888888888' }, ...textFrom('wamid.X', 'x') } }] }] })
    expect((await post(stranger)).status).toBe(401)
    // An event with no number (a template's status, say) is tried with the secrets of its business account.
    const account = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: WABA, changes: [{ field: 'message_template_status_update', value: { event: 'APPROVED' } }] }] })
    expect((await post(account)).status).toBe(200)
    expect((await wa.webhook({ method: 'POST', query: '', body: Buffer.from('not json'), signature: sign('not json') })).status).toBe(400)
  })

  it('keys that cannot be opened are logged once, not on every call', async () => {
    const n = await wa.add({ name: 'Loja', description: '', kind: 'cloud', cloud: KEYS })
    await wa.stop()
    secrets.map.delete(`whatsapp:${n.id}:cloud`)
    wa = make()
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      await wa.start()
      for (let i = 0; i < 5; i++) await post(hookBody(textFrom(`wamid.K${i}`, 'oi')))
      expect(errors.mock.calls.filter((c) => String(c[1]).includes('missing cloud keys'))).toHaveLength(1)
      expect((await wa.state()).numbers[0]!.status).toBe('disconnected')
    } finally {
      errors.mockRestore()
    }
  })

  it('on a server, one address calling too often is turned away before the core is asked', async () => {
    const { WebhookRate } = await import('../src/server/whatsapp-http')
    let asked = 0
    const limit = new WebhookRate(2)
    const server: Server = createServer((req, res) => whatsappRequest(req, res, new URL(req.url ?? '/', 'http://x'), async () => (asked++, { status: 200, body: 'ok' }), false, limit))
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/whatsapp/webhook?hub.mode=subscribe`
    try {
      const codes = [await fetch(base), await fetch(base), await fetch(base)].map((r) => r.status)
      expect(codes).toEqual([200, 200, 429])
      expect(asked).toBe(2)
    } finally {
      server.close()
    }
  })

  it("a file's address that sends on to a host that isn't Meta's is not followed with the token", async () => {
    const id = await ready()
    graph.files.set('media-9', Buffer.from([0xff, 0xd8, 0xff, 0xe0]))
    graph.redirects.set('https://lookaside.fbsbx.com/media-9', 'https://evil.example/steal')
    const photo = hookBody({ messages: [{ from: ANA, id: 'wamid.IMG9', timestamp: secs(Date.now()), type: 'image', image: { id: 'media-9', mime_type: 'image/jpeg' } }] })
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      await post(photo)
      await vi.waitFor(() => expect(graph.calls.some((c) => c.path === 'https://lookaside.fbsbx.com/media-9')).toBe(true))
      await new Promise((r) => setTimeout(r, 50))
    } finally {
      errors.mockRestore()
    }
    expect(graph.calls.some((c) => c.path.startsWith('https://evil.example'))).toBe(false)
    expect((await wa.call(agent, 'whatsapp_media', { number: 'Loja', chat: 'Ana', message: 'wamid.IMG9' })).image).toBeUndefined()
    // To another of Meta's hosts, it is followed.
    graph.redirects.set('https://lookaside.fbsbx.com/media-9', 'https://mmg.whatsapp.net/v/file')
    const again = hookBody({ messages: [{ from: ANA, id: 'wamid.IMG10', timestamp: secs(Date.now()), type: 'image', image: { id: 'media-9', mime_type: 'image/jpeg' } }] })
    await post(again)
    await vi.waitFor(() => expect(graph.calls.find((c) => c.path === 'https://mmg.whatsapp.net/v/file')?.auth).toBe(`Bearer ${TOKEN}`))
    expect(id).toBeTruthy()
  })
})
