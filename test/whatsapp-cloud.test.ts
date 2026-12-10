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
  templates: { name: string; language: string; status: string; components: { type: string; text: string }[] }[] = [
    { name: 'pedido_pronto', language: 'pt_BR', status: 'APPROVED', components: [{ type: 'BODY', text: 'Oi {{1}}, seu pedido {{2}} está pronto.' }] },
    { name: 'rascunho', language: 'pt_BR', status: 'PENDING', components: [{ type: 'BODY', text: 'x' }] }
  ]
  files = new Map<string, Buffer>()
  onSubscribe?: (body: Record<string, unknown>) => Promise<void>

  messages(): Record<string, unknown>[] {
    return this.calls.filter((c) => c.method === 'POST' && c.path === `/${PHONE_ID}/messages`).map((c) => c.body!)
  }
  sends(): Record<string, unknown>[] {
    return this.messages().filter((b) => b['type'] !== undefined)
  }

  fetch = (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input))
    const auth = String((init?.headers as Record<string, string> | undefined)?.['Authorization'] ?? '')
    if (url.hostname === 'lookaside.fbsbx.com') {
      const data = this.files.get(url.pathname.slice(1))
      return data ? new Response(new Uint8Array(data), { status: 200, headers: { 'content-type': 'image/jpeg' } }) : new Response(null, { status: 404 })
    }
    const path = url.pathname.replace(`/${GRAPH_VERSION}`, '') + url.search
    const method = init?.method ?? 'GET'
    const call: GraphCall = { method, path: url.pathname.replace(`/${GRAPH_VERSION}`, ''), auth }
    if (typeof init?.body === 'string') call.body = JSON.parse(init.body) as Record<string, unknown>
    if (init?.body instanceof FormData) call.form = init.body
    this.calls.push(call)
    const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    if (this.refuse && (!this.refuse.on || this.refuse.on(call))) return json(this.refuse.body, this.refuse.status)
    if (auth !== `Bearer ${TOKEN}`) return json({ error: { code: 190, message: 'bad token' } }, 401)
    if (method === 'GET' && path.startsWith(`/${PHONE_ID}?fields=`)) return json({ display_phone_number: '+55 11 98888-7777', verified_name: 'Loja Exemplo', id: PHONE_ID })
    if (method === 'POST' && call.path === `/${WABA}/subscribed_apps`) {
      await this.onSubscribe?.(call.body!)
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

const make = (server?: string): WhatsApp =>
  new WhatsApp({
    dir,
    agents: () => [agent],
    changed: () => {},
    wake: (_id, inbound) => void wakes.push(inbound),
    artifact: (id) => files[id],
    pace: { gapMs: [0, 0], typingMs: () => 0 },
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
    await ready()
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
    expect(parse(null)).toEqual({ messages: [], reactions: [], failures: [] })
    expect(parse({ entry: [{ changes: [{ value: { metadata: { phone_number_id: PHONE_ID }, messages: [{ id: 'x', type: 'text', text: { body: 'oi' }, from_user_id: 'BR.123' }] } }] }] }).messages).toEqual([])
    expect(parse({ entry: 'x' }).messages).toEqual([])
  })
})
