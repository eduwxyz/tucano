// The relay for routines' addresses from outside, against a stand-in for Cloudflare's Durable Object
// storage and sockets: nothing leaves the machine.
//   node --test site/
import assert from 'node:assert/strict'
import { constants, createDecipheriv, createHash, generateKeyPairSync, privateDecrypt, randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { HookRelay, hookRelay } from './hook-relay.js'

const ID = randomBytes(18).toString('base64url')
const BASE = `https://tucano.sh/api/gatilho/${ID}`
const SECRET = randomBytes(32).toString('base64url')
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const PUB = publicKey.export({ type: 'spki', format: 'der' }).toString('base64')

// Durable Object storage as far as the relay uses it, values kept as they'd be (structured clones).
function fakeCtx() {
  const data = new Map()
  const sockets = []
  let alarm = null
  let tail = Promise.resolve()
  return {
    data,
    sockets,
    alarm: () => alarm,
    storage: {
      transaction(fn) {
        const next = tail.then(() => fn(this))
        tail = next.catch(() => {})
        return next
      },
      get: async (k) => structuredClone(data.get(k)),
      put: async (k, v) => void data.set(k, structuredClone(v)),
      delete: async (k) => void (Array.isArray(k) ? k : [k]).forEach((x) => data.delete(x)),
      deleteAll: async () => data.clear(),
      getAlarm: async () => alarm,
      setAlarm: async (t) => void (alarm = t),
      deleteAlarm: async () => void (alarm = null),
    },
    acceptWebSocket: (ws) => sockets.push(ws),
    getWebSockets: () => sockets.filter((s) => !s.closed),
  }
}

function fakeSocket(ctx) {
  const ws = {
    sent: [],
    closed: false,
    att: null,
    send(m) {
      this.sent.push(JSON.parse(m))
    },
    close(code) {
      this.closed = code ?? true
    },
    serializeAttachment(v) {
      this.att = v
    },
    deserializeAttachment() {
      return this.att
    },
  }
  ctx.acceptWebSocket(ws)
  return ws
}

const open = (m) => {
  const aes = privateDecrypt({ key: privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, Buffer.from(m.k, 'base64'))
  const c = Buffer.from(m.c, 'base64')
  const d = createDecipheriv('aes-256-gcm', aes, Buffer.from(m.iv, 'base64'))
  d.setAuthTag(c.subarray(c.length - 16))
  const plain = JSON.parse(Buffer.concat([d.update(c.subarray(0, c.length - 16)), d.final()]).toString('utf8'))
  return { ...plain, body: Buffer.from(plain.b, 'base64').toString('utf8') }
}

async function relay() {
  const ctx = fakeCtx()
  const r = new HookRelay(ctx, {})
  let now = 1_800_000_000_000
  r.now = () => now
  const res = await r.fetch(new Request(`${BASE}/registro`, { method: 'POST', body: JSON.stringify({ secret: SECRET, key: PUB }) }))
  assert.equal(res.status, 200)
  return { ctx, r, later: (ms) => (now += ms), at: () => now }
}

const call = (body, headers = {}) => new Request(BASE, { method: 'POST', body, headers: { 'cf-connecting-ip': '203.0.113.9', 'x-github-event': 'push', ...headers } })

test('with the app away, a call is kept sealed, and only its private key opens it', async () => {
  const { ctx, r } = await relay()
  const res = await r.fetch(call('{"secret":"deploy now"}'))
  assert.equal(res.status, 202)
  const [id] = (await ctx.storage.get('ids')).map((x) => x.id)
  const kept = ctx.data.get(`call:${id}`)
  // At rest: no body, no header, no address in the clear.
  const raw = Buffer.concat([kept.k, kept.iv, kept.c].map((u) => Buffer.from(u)))
  for (const plain of ['deploy now', 'x-github-event', '203.0.113.9']) assert.ok(!raw.includes(plain), plain)
  assert.equal(JSON.stringify(ctx.data.get('reg')).includes(SECRET), false, 'the secret is kept only hashed')
  assert.equal(ctx.data.get('reg').hash, createHash('sha256').update(SECRET).digest('base64'))
})

test('the app that comes back gets what waited, marked late, and an ack deletes it', async () => {
  const { ctx, r } = await relay()
  await r.fetch(call('first'))
  await r.fetch(call('second'))
  const ws = fakeSocket(ctx)
  await r.webSocketMessage(ws, JSON.stringify({ type: 'hello', secret: SECRET }))
  assert.equal(ws.sent[0].type, 'ready')
  const calls = ws.sent.filter((m) => m.type === 'call')
  assert.deepEqual(calls.map((m) => open(m).body), ['first', 'second'])
  assert.ok(calls.every((m) => m.late))
  assert.equal(open(calls[0]).h['x-github-event'], 'push')
  assert.equal(open(calls[0]).h['cf-connecting-ip'], undefined, "Cloudflare's own headers don't go")
  assert.equal(open(calls[0]).ip, '203.0.113.9')
  await r.webSocketMessage(ws, JSON.stringify({ type: 'ack', id: calls[0].id, status: 202, text: 'ok' }))
  assert.deepEqual((await ctx.storage.get('ids')).map((x) => x.id), [calls[1].id])
  assert.equal(ctx.data.has(`call:${calls[0].id}`), false)
})

test('a wrong secret gets no calls and the line is closed', async () => {
  const { ctx, r } = await relay()
  await r.fetch(call('private'))
  const ws = fakeSocket(ctx)
  await r.webSocketMessage(ws, JSON.stringify({ type: 'hello', secret: 'x'.repeat(43) }))
  assert.equal(ws.closed, 4001)
  assert.equal(ws.sent.length, 0)
  // An ack from a line that never said the secret deletes nothing.
  const [id] = (await ctx.storage.get('ids')).map((x) => x.id)
  await r.webSocketMessage(ws, JSON.stringify({ type: 'ack', id }))
  assert.ok(ctx.data.has(`call:${id}`))
  // Nor can anyone else claim the address, or drop it.
  assert.equal((await r.fetch(new Request(`${BASE}/registro`, { method: 'POST', body: JSON.stringify({ secret: 'y'.repeat(43), key: PUB }) }))).status, 409)
  assert.equal((await r.fetch(new Request(BASE, { method: 'DELETE', headers: { authorization: 'Bearer nope' } }))).status, 401)
})

test('with the app on the line, the call goes live and the caller gets its answer', async () => {
  const { ctx, r } = await relay()
  const ws = fakeSocket(ctx)
  await r.webSocketMessage(ws, JSON.stringify({ type: 'hello', secret: SECRET }))
  const pending = r.fetch(call('live one'))
  // The app answers as soon as the call reaches it.
  for (let i = 0; i < 50 && !ws.sent.some((m) => m.type === 'call'); i++) await new Promise((res) => setTimeout(res, 5))
  const m = ws.sent.find((x) => x.type === 'call')
  assert.equal(m.late, undefined)
  assert.equal(open(m).body, 'live one')
  await r.webSocketMessage(ws, JSON.stringify({ type: 'ack', id: m.id, status: 401, text: 'Wrong or missing signature.\n' }))
  const res = await pending
  assert.equal(res.status, 401)
  assert.equal(await res.text(), 'Wrong or missing signature.\n')
  assert.deepEqual(await ctx.storage.get('ids'), [])
})

test('a call kept over 24 h is dropped unread', async () => {
  const { ctx, r, later } = await relay()
  await r.fetch(call('old'))
  later(3_600_000)
  await r.fetch(call('newer'))
  assert.ok(ctx.alarm())
  later(23.5 * 3_600_000)
  await r.alarm()
  const ids = await ctx.storage.get('ids')
  assert.equal(ids.length, 1)
  const ws = fakeSocket(ctx)
  await r.webSocketMessage(ws, JSON.stringify({ type: 'hello', secret: SECRET }))
  assert.deepEqual(ws.sent.filter((x) => x.type === 'call').map((x) => open(x).body), ['newer'])
  later(3_600_000)
  await r.alarm()
  assert.deepEqual(await ctx.storage.get('ids'), [])
  assert.equal(ctx.alarm(), null)
})

test('about 30 calls a minute; past that, refused and the app told', async () => {
  const { ctx, r, later } = await relay()
  const ws = fakeSocket(ctx)
  await r.webSocketMessage(ws, JSON.stringify({ type: 'hello', secret: SECRET }))
  ws.send = function (m) {
    const x = JSON.parse(m)
    this.sent.push(x)
    // Answer each call right away, as the app does.
    if (x.type === 'call') queueMicrotask(() => r.webSocketMessage(ws, JSON.stringify({ type: 'ack', id: x.id, status: 202, text: 'ok' })))
  }
  const codes = []
  for (let i = 0; i < 32; i++) codes.push((await r.fetch(call(`n${i}`))).status)
  assert.deepEqual(codes.slice(0, 30), Array(30).fill(202))
  assert.deepEqual(codes.slice(30), [429, 429])
  assert.equal(ws.sent.filter((x) => x.type === 'limited').length, 2)
  later(61_000)
  assert.equal((await r.fetch(call('again'))).status, 202)
})

test('too big a body, and an address no app claimed, are refused', async () => {
  const { r } = await relay()
  assert.equal((await r.fetch(call('x'.repeat(64 * 1024 + 1)))).status, 413)
  const other = new HookRelay(fakeCtx(), {})
  assert.equal((await other.fetch(call('hi'))).status, 404)
})

test('dropping the address deletes everything kept and closes the line', async () => {
  const { ctx, r } = await relay()
  await r.fetch(call('kept'))
  const ws = fakeSocket(ctx)
  await r.webSocketMessage(ws, JSON.stringify({ type: 'hello', secret: SECRET }))
  const res = await r.fetch(new Request(BASE, { method: 'DELETE', headers: { authorization: `Bearer ${SECRET}` } }))
  assert.equal(res.status, 204)
  assert.equal(ctx.data.size, 0)
  assert.equal(ws.closed, 4000)
  assert.equal((await r.fetch(call('after'))).status, 404)
})

test('the door: https only, a path it knows, claims limited per caller', async () => {
  const seen = []
  const env = { HOOK_RELAY: { idFromName: (n) => n, get: (n) => ({ fetch: async () => (seen.push(n), new Response('ok')) }) }, RELAY_LIMIT: { limit: async () => ({ success: false }) } }
  assert.equal((await hookRelay(new Request(`http://tucano.sh/api/gatilho/${ID}`, { method: 'POST' }), env)).status, 403)
  assert.equal((await hookRelay(new Request(`https://tucano.sh/api/gatilho/short`, { method: 'POST' }), env)).status, 404)
  assert.equal((await hookRelay(new Request(`${BASE}/registro`, { method: 'POST' }), env)).status, 429)
  assert.equal((await hookRelay(new Request(BASE, { method: 'POST' }), env)).status, 200)
  assert.deepEqual(seen, [ID])
})

const QUERY = 'hub.mode=subscribe&hub.verify_token=t%C3%B4ken&hub.challenge=1158201444'
const check = (query = QUERY, headers = {}) => new Request(`${BASE}?${query}`, { headers: { 'cf-connecting-ip': '203.0.113.9', 'user-agent': 'facebookexternalua', ...headers } })

test("a GET with a query (WhatsApp's check) goes to the app live, and its answer back as it is", async () => {
  const { ctx, r } = await relay()
  const ws = fakeSocket(ctx)
  await r.webSocketMessage(ws, JSON.stringify({ type: 'hello', secret: SECRET }))
  const pending = r.fetch(check(QUERY, { 'x-relay-query': 'forged' }))
  for (let i = 0; i < 50 && !ws.sent.some((m) => m.type === 'call'); i++) await new Promise((res) => setTimeout(res, 5))
  const m = ws.sent.find((x) => x.type === 'call')
  assert.equal(m.late, undefined)
  const got = open(m)
  assert.equal(got.body, '')
  assert.equal(got.h['x-relay-method'], 'GET')
  assert.equal(got.h['x-relay-query'], QUERY, 'the raw query, as sent, over whatever the caller said')
  assert.equal(got.h['user-agent'], 'facebookexternalua')
  assert.equal(got.h['cf-connecting-ip'], undefined)
  assert.equal(got.ip, '203.0.113.9')
  // Never kept, not even while the app answers.
  assert.deepEqual((await ctx.storage.get('ids')) ?? [], [])
  await r.webSocketMessage(ws, JSON.stringify({ type: 'ack', id: m.id, status: 200, text: '1158201444' }))
  const res = await pending
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('content-type'), 'text/plain; charset=utf-8')
  assert.equal(await res.text(), '1158201444')
})

test('a GET with the app away is refused, 503, and nothing is kept', async () => {
  const { ctx, r } = await relay()
  const res = await r.fetch(check())
  assert.equal(res.status, 503)
  assert.equal(await res.text(), 'app offline')
  assert.equal(ctx.data.has('ids'), false)
  assert.equal(ctx.alarm(), null)
  // The app that comes back gets nothing of it.
  const ws = fakeSocket(ctx)
  await r.webSocketMessage(ws, JSON.stringify({ type: 'hello', secret: SECRET }))
  assert.equal(ws.sent.filter((x) => x.type === 'call').length, 0)
})

test('a GET: too long a query is 414, no query is 405, no address is 404, and it counts toward the limit', async () => {
  const { ctx, r } = await relay()
  assert.equal((await r.fetch(check('hub.challenge=' + 'x'.repeat(2_000)))).status, 414)
  assert.equal((await r.fetch(new Request(BASE))).status, 405)
  assert.equal((await new HookRelay(fakeCtx(), {}).fetch(check())).status, 404)
  for (let i = 0; i < 29; i++) await r.fetch(call(`n${i}`))
  assert.equal((await r.fetch(check())).status, 429, 'the 414 above counted as one')
  assert.equal(ctx.data.get('ids').length, 29)
})

test('an address claimed for WhatsApp takes bodies up to 512 KB and about 600 calls a minute; a routine’s keeps 64 KB and 30', async () => {
  const ctx = fakeCtx()
  const r = new HookRelay(ctx, {})
  let now = 1_800_000_000_000
  r.now = () => now
  const claim = (kind) => r.fetch(new Request(`${BASE}/registro`, { method: 'POST', body: JSON.stringify({ secret: SECRET, key: PUB, ...(kind ? { kind } : {}) }) }))
  assert.equal((await claim('mail')).status, 400, 'a kind it does not know is refused')
  assert.equal((await claim('whatsapp')).status, 200)
  assert.equal(ctx.data.get('reg').kind, 'whatsapp', 'the kind is kept with the address')
  const big = 'x'.repeat(500 * 1024)
  assert.equal((await r.fetch(call(big))).status, 202)
  assert.equal((await r.fetch(call('x'.repeat(512 * 1024 + 1)))).status, 413)
  const codes = []
  for (let i = 0; i < 600; i++) codes.push((await r.fetch(call(`n${i}`))).status)
  // The 2 above counted toward the minute: the 599th call of the loop is the 601st.
  assert.equal(codes.filter((c) => c === 202).length, 598)
  assert.equal(codes.at(-1), 429)
  now += 61_000
  assert.equal((await r.fetch(call('again'))).status, 202)
  // Claimed again without a kind (a routine's address): today's limits come back.
  assert.equal((await claim()).status, 200)
  assert.equal(ctx.data.get('reg').kind, 'routine')
  assert.equal((await r.fetch(call(big))).status, 413)
})

test('two concurrent arrivals and another during an acknowledgement remain reachable', async () => {
  const { ctx, r } = await relay()
  const responses = await Promise.all(['a', 'b'].map((v) => r.fetch(call(v))))
  assert.deepEqual(responses.map((v) => v.status), [202, 202])
  const ids = await ctx.storage.get('ids')
  assert.equal(ids.length, 2)
  const ws = fakeSocket(ctx)
  await r.webSocketMessage(ws, JSON.stringify({ type: 'hello', secret: SECRET }))
  const pending = r.fetch(call('c'))
  await r.webSocketMessage(ws, JSON.stringify({ type: 'ack', id: ids[0].id, status: 202 }))
  for (let i = 0; i < 100 && ws.sent.length < 4; i++) await new Promise((resolve) => setTimeout(resolve, 2))
  const third = ws.sent.at(-1)
  assert.equal(open(third).body, 'c')
  await r.webSocketMessage(ws, JSON.stringify({ type: 'ack', id: third.id, status: 409 }))
  assert.equal((await pending).status, 202)
  assert.deepEqual((await ctx.storage.get('ids')).map((x) => x.id), [ids[1].id, third.id])
})

test('offline backlog drains in a bounded window and a busy app gets another attempt after restart', async () => {
  const { ctx, r, later, at } = await relay()
  for (let n = 0; n < 30; n++) assert.equal((await r.fetch(call(String(n)))).status, 202)
  const ws = fakeSocket(ctx)
  await r.webSocketMessage(ws, JSON.stringify({ type: 'hello', secret: SECRET }))
  assert.equal(ws.sent.length, 3)
  const ack = (obj, m, status) => obj.webSocketMessage(ws, JSON.stringify({ type: 'ack', id: m.id, status }))
  await ack(r, ws.sent[1], 409)
  await ack(r, ws.sent[2], 503)
  assert.equal(ws.sent.length, 3)
  const resumed = new HookRelay(ctx, {})
  resumed.now = at
  later(30_001)
  await resumed.alarm()
  const accepted = new Set()
  for (let n = 0; n < 30; n++) {
    const m = ws.sent[3 + n]
    accepted.add(open(m).body)
    await ack(resumed, m, 202)
  }
  assert.equal(accepted.size, 30)
  assert.deepEqual(await ctx.storage.get('ids'), [])
  assert.equal(ctx.alarm(), null)
})
