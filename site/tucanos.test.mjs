// "Your Tucanos" (tucanos.js) against a fake Supabase and fake Tucanos.
//   node --test site/
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { beforeEach, test } from 'node:test'
import { fakeSupabase } from './fake-supabase.mjs'
import { addPlace, hosted } from './tucanos.js'
import worker from './worker.js'

const { privateKey } = generateKeyPairSync('ed25519')
const env = { SUPABASE_URL: 'https://db.example', SUPABASE_SECRET_KEY: 'sb_secret_test', RESEND_API_KEY: 're_test', CONTA_TICKET_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }), ASSETS: { fetch: async () => new Response('page') } }

const db = fakeSupabase()
let tables, mails, asked, tucanos
beforeEach(() => {
  ;({ tables, mails } = db.reset())
  asked = []
  tucanos = {}
  const supabase = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    const u = new URL(url)
    if (!u.host.endsWith('.pro.tucano.sh')) return supabase(url, init)
    asked.push({ url: String(url), init, ticket: JSON.parse(Buffer.from(JSON.parse(init.body).bilhete.split('.')[0], 'base64url')) })
    const answer = tucanos[u.origin]
    if (!answer) throw new Error('unreachable')
    return answer instanceof Response ? answer : new Response(JSON.stringify(answer))
  }
})
test.after(() => db.restore())

const call = (path, body, token) => worker.fetch(new Request(`https://tucano.sh/api/conta/${path}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }), env, {})
async function signIn(email, tucano) {
  await call('codigo', { email })
  const code = mails.at(-1).subject.match(/\d{6}/)[0]
  return (await (await call('entrar', { email, code, ...(tucano ? { tucano } : {}) })).json()).token
}
const list = async (token) => (await call('tucanos', null, token)).json()
const ACME = 'https://acme.pro.tucano.sh'
const NORTE = 'https://norte.pro.tucano.sh'

test('one email, the Tucanos it signed in to and the one it bought, each saying it is in', async () => {
  const ana = await signIn('ana@exemplo.com')
  await call('bilhete', { aud: ACME }, ana)
  await call('bilhete', { aud: ACME }, ana)
  await addPlace(env, 'Ana@Exemplo.com', NORTE + '/')
  assert.deepEqual(tables.account_places.map((p) => [p.email, p.origin]), [['ana@exemplo.com', ACME], ['ana@exemplo.com', NORTE]])
  tucanos = { [ACME]: { member: true, name: 'Acme', role: 'owner', people: 8 }, [NORTE]: { member: true, name: '', role: 'member', people: 3, secret: 'x' } }
  const out = await list(ana)
  assert.equal(out.account.email, 'ana@exemplo.com')
  assert.deepEqual(out.tucanos, [{ origin: ACME, name: 'Acme', role: 'owner', people: 8, up: true }, { origin: NORTE, name: 'norte', role: 'member', people: 3, up: true }])
  // Asked with a ticket for that Tucano, that email and this question, never following it elsewhere.
  const acme = asked.find((a) => a.ticket.aud === ACME)
  assert.equal(acme.url, ACME + '/conta/participo')
  assert.equal(acme.init.redirect, 'manual')
  assert.deepEqual([acme.ticket.email, acme.ticket.aud, acme.ticket.st], ['ana@exemplo.com', ACME, 'participo'])
  // Bia sees none of it.
  assert.deepEqual((await list(await signIn('bia@exemplo.com'))).tucanos, [])
})

test('taken out of a team: gone from the list at once, and from the table', async () => {
  const ana = await signIn('ana@exemplo.com')
  await call('bilhete', { aud: ACME }, ana)
  await call('bilhete', { aud: NORTE }, ana)
  tucanos = { [ACME]: { member: false }, [NORTE]: { member: true, name: 'Norte', role: 'member', people: 3 } }
  assert.deepEqual((await list(ana)).tucanos.map((t) => t.name), ['Norte'])
  assert.deepEqual(tables.account_places.map((p) => p.origin), [NORTE])
})

test('one that does not answer stays, with what it said last, and never as a no', async () => {
  const ana = await signIn('ana@exemplo.com')
  await call('bilhete', { aud: ACME }, ana)
  assert.deepEqual((await list(ana)).tucanos, [{ origin: ACME, name: 'acme', role: null, people: null, up: false }])
  tucanos = { [ACME]: { member: true, name: 'Acme', role: 'owner', people: 8 } }
  await list(ana)
  for (const bad of [undefined, new Response('', { status: 404 }), new Response('{"member":false}', { status: 503 }), new Response('<html>'), new Response('null'), { member: true, name: 'X', role: 'root', people: 1 }]) {
    tucanos = { [ACME]: bad }
    assert.deepEqual((await list(ana)).tucanos, [{ origin: ACME, name: 'Acme', role: 'owner', people: 8, up: false }])
  }
})

test('only the Tucanos we host are kept or asked', async () => {
  const ana = await signIn('ana@exemplo.com')
  for (const aud of ['https://tucano.example.org', 'http://127.0.0.1:7337', 'http://acme.pro.tucano.sh', 'https://3000-acme.pro.tucano.sh', 'https://a.b.pro.tucano.sh', 'https://acme.pro.tucano.sh:8443']) {
    assert.equal((await call('bilhete', { aud }, ana)).status, 200, aud)
    assert.equal(hosted(aud), false, aud)
  }
  assert.deepEqual(tables.account_places ?? [], [])
})

test('the ones on a computer come as a name only, and nobody signed out sees a list', async () => {
  const ana = await signIn('ana@exemplo.com', { install: 'mac-0123456789abcdef', name: 'Mac da Ana', platform: 'mac', version: '0.9.3' })
  await signIn('ana@exemplo.com', { install: 'srv-0123456789abcdef', name: 'Acme', platform: 'server', version: '0.9.3' })
  assert.deepEqual((await list(ana)).computers, [{ name: 'Mac da Ana', platform: 'mac' }])
  assert.equal((await call('tucanos')).status, 401)
  assert.equal((await call('tucanos', {}, ana)).status, 405)
})

test('the sign-in goes on when the place cannot be saved', async () => {
  const ana = await signIn('ana@exemplo.com')
  const before = globalThis.fetch
  globalThis.fetch = async (url, init) => (String(url).includes('account_places') ? new Response('boom', { status: 500 }) : before(url, init))
  assert.equal((await call('bilhete', { aud: ACME }, ana)).status, 200)
})
