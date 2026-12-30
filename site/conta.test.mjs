// The Tucano account's routes (conta.js) against a fake Supabase and a fake Resend.
//   node --test site/
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { fakeSupabase } from './fake-supabase.mjs'
import worker from './worker.js'

const env = { SUPABASE_URL: 'https://db.example', SUPABASE_SECRET_KEY: 'sb_secret_test', RESEND_API_KEY: 're_test', LOJA_ADMINS: 'dono@tucano.sh', ASSETS: { fetch: async () => new Response('page') } }

const db = fakeSupabase()
let tables, mails
beforeEach(() => ({ tables, mails } = db.reset()))
test.after(() => db.restore())

const call = (path, body, token) =>
  worker.fetch(new Request(`https://tucano.sh/api/conta/${path}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }), env, {})

const MAC = { install: 'mac-0123456789abcdef', name: 'Mac da Ana', platform: 'mac', version: '0.5.1' }
const PC = { install: 'pc-0123456789abcdefg', name: 'PC do escritório', platform: 'windows', version: '0.5.1' }

async function signIn(email, tucano) {
  await call('codigo', { email })
  const code = mails.at(-1).subject.match(/\d{6}/)[0]
  return (await (await call('entrar', { email, code, ...(tucano ? { tucano } : {}) })).json()).token
}

test('the code speaks of the Tucano account, not only the Loja', async () => {
  await call('codigo', { email: 'ana@exemplo.com' })
  assert.match(mails[0].subject, /^Seu código do Tucano: \d{6}$/)
  await call('codigo', { email: 'ana@exemplo.com', lang: 'en' })
  assert.match(mails[1].subject, /^Your Tucano code: \d{6}$/)
})

test('one code a minute to the same address, whoever asks', async () => {
  const used = new Set()
  const CODE_LIMIT = { limit: async ({ key }) => ({ success: !used.has(key) && !!used.add(key) }) }
  const ask = (email) => worker.fetch(new Request('https://tucano.sh/api/conta/codigo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) }), { ...env, CODE_LIMIT }, {})
  assert.equal((await ask('ana@exemplo.com')).status, 200)
  assert.equal((await ask('Ana@Exemplo.com')).status, 429)
  assert.equal((await ask('bia@exemplo.com')).status, 200)
  assert.equal(mails.length, 2)
})

test('signing in from a Tucano links it to the account; without one, nothing is linked', async () => {
  const browser = await signIn('ana@exemplo.com')
  assert.equal(tables.account_tucanos.length, 0)
  const mac = await signIn('ana@exemplo.com', MAC)
  assert.equal(tables.account_tucanos.length, 1)
  assert.equal(tables.account_tucanos[0].name, 'Mac da Ana')
  await signIn('ana@exemplo.com', PC)
  const me = await (await call('eu', null, mac)).json()
  assert.deepEqual(me.tucanos.map((t) => t.name).sort(), ['Mac da Ana', 'PC do escritório'])
  assert.equal(me.here, tables.account_tucanos.find((t) => t.install === MAC.install).id)
  assert.equal((await (await call('eu', null, browser)).json()).here, null)
})

test('a Tucano that looks wrong is not linked, and the sign-in still works', async () => {
  for (const tucano of [{ ...MAC, install: 'short' }, { ...MAC, platform: 'ios' }, { ...MAC, name: '   ' }]) {
    const token = await signIn('ana@exemplo.com', tucano)
    assert.ok(token)
  }
  assert.equal(tables.account_tucanos.length, 0)
})

test('a Tucano belongs to one account: signing in with another one moves it', async () => {
  await signIn('ana@exemplo.com', MAC)
  const bia = await signIn('bia@exemplo.com', MAC)
  assert.equal(tables.account_tucanos.length, 1)
  assert.equal(tables.account_tucanos[0].account, tables.accounts.find((a) => a.email === 'bia@exemplo.com').id)
  assert.equal((await (await call('eu', null, bia)).json()).tucanos.length, 1)
})

test('taking a Tucano out of the account signs it out there, and only the owner can', async () => {
  const mac = await signIn('ana@exemplo.com', MAC)
  const pc = await signIn('ana@exemplo.com', PC)
  const caio = await signIn('caio@exemplo.com')
  const pcId = tables.account_tucanos.find((t) => t.install === PC.install).id
  await call('desvincular', { id: pcId }, caio)
  assert.equal(tables.account_tucanos.length, 2) // someone else's: nothing happens
  assert.equal((await call('desvincular', { id: pcId }, mac)).status, 200)
  assert.equal((await call('eu', null, pc)).status, 401)
  assert.deepEqual((await (await call('eu', null, mac)).json()).tucanos.map((t) => t.name), ['Mac da Ana'])
})

test('signing out of a Tucano takes it out of the account', async () => {
  const mac = await signIn('ana@exemplo.com', MAC)
  const browser = await signIn('ana@exemplo.com')
  await call('sair', {}, mac)
  assert.equal(tables.account_tucanos.length, 0)
  assert.equal((await call('eu', null, mac)).status, 401)
  assert.deepEqual((await (await call('eu', null, browser)).json()).tucanos, [])
})

test('the old Loja sign-in routes are gone', async () => {
  const r = await worker.fetch(new Request('https://tucano.sh/api/loja/codigo', { method: 'POST', body: '{"email":"ana@exemplo.com"}' }), env, {})
  assert.equal(r.status, 404)
})

test('the profile keeps handles on known networks only', async () => {
  const ana = await signIn('ana@exemplo.com', MAC)
  const r = await (await call('perfil', { name: 'Ana Lima', links: { x: 'analima', instagram: 'ana.lima', github: 'not a handle!', site: 'https://evil.example', youtube: 'javascript:alert(1)' } }, ana)).json()
  assert.deepEqual(r.account.links, { x: 'analima', instagram: 'ana.lima' })
  assert.equal(r.account.name, 'Ana Lima')
  assert.deepEqual((await (await call('eu', null, ana)).json()).account.links, { x: 'analima', instagram: 'ana.lima' })
  assert.equal((await call('perfil', { links: {} })).status, 401)
})

// ---------- signing in to a Tucano server: the cookie session and the ticket ----------
import { createPublicKey, generateKeyPairSync, verify } from 'node:crypto'
import { audOf } from './conta.js'

const pair = generateKeyPairSync('ed25519')
const tenv = { ...env, CONTA_TICKET_KEY: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }) }
const page = (path, body, headers = {}) =>
  worker.fetch(new Request(`https://tucano.sh/api/conta/${path}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', origin: 'https://tucano.sh', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) }), tenv, {})
const b64 = (s) => Buffer.from(s, 'base64url')

// What the Tucano server does with a ticket (src/server/account.ts), in a few lines.
function open(ticket, key = pair.publicKey) {
  const [head, sig] = ticket.split('.')
  if (!verify(null, Buffer.from(head), key, b64(sig))) return null
  return JSON.parse(b64(head).toString('utf8'))
}

async function webSignIn(email) {
  await page('codigo', { email })
  const code = mails.at(-1).subject.match(/\d{6}/)[0]
  const r = await page('entrar', { email, code, web: true })
  return { r, cookie: /^__Host-conta=([^;]+)/.exec(r.headers.get('set-cookie'))?.[1] }
}

test("tucano.sh's own page signs in with a cookie it never sees", async () => {
  const { r, cookie } = await webSignIn('Ana@Exemplo.com')
  const set = r.headers.get('set-cookie')
  assert.match(set, /HttpOnly/)
  assert.match(set, /Secure/)
  assert.match(set, /SameSite=Lax/)
  // __Host-: Path=/ and no Domain, so only tucano.sh itself can set it.
  assert.match(set, /^__Host-conta=[^;]+; Path=\/; /)
  assert.doesNotMatch(set, /Domain=/i)
  const out = await r.json()
  assert.equal(out.token, undefined)
  assert.equal(out.account.email, 'ana@exemplo.com')
  const me = await page('eu', null, { cookie: `__Host-conta=${cookie}` })
  assert.equal((await me.json()).account.email, 'ana@exemplo.com')
})

test('a ticket is the email, signed, for one server, for two minutes', async () => {
  const { cookie } = await webSignIn('ana@exemplo.com')
  const before = Math.floor(Date.now() / 1000)
  const r = await page('bilhete', { aud: 'https://Kobi.pro.tucano.sh/' }, { cookie: `__Host-conta=${cookie}` })
  assert.equal(r.status, 200)
  const t = open((await r.json()).ticket)
  assert.ok(t, 'the signature checks with the public key')
  assert.equal(t.v, 1)
  assert.equal(t.email, 'ana@exemplo.com')
  assert.equal(t.aud, 'https://kobi.pro.tucano.sh')
  assert.ok(t.iat >= before && t.exp === t.iat + 120)
  assert.match(t.jti, /^[A-Za-z0-9_-]{22,}$/)
  // Another key never opens it, and a changed payload breaks the signature.
  assert.equal(open((await (await page('bilhete', { aud: 'http://127.0.0.1:7337' }, { cookie: `__Host-conta=${cookie}` })).json()).ticket, generateKeyPairSync('ed25519').publicKey), null)
  const real = (await (await page('bilhete', { aud: 'http://127.0.0.1:7337' }, { cookie: `__Host-conta=${cookie}` })).json()).ticket
  const forged = Buffer.from(JSON.stringify({ ...open(real), email: 'eve@exemplo.com' })).toString('base64url') + '.' + real.split('.')[1]
  assert.equal(open(forged), null)
  // The app's Bearer session asks for one the same way.
  const token = await signIn('bia@exemplo.com')
  const viaApp = await worker.fetch(new Request('https://tucano.sh/api/conta/bilhete', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ aud: 'https://bia.pro.tucano.sh' }) }), tenv, {})
  assert.equal(open((await viaApp.json()).ticket).email, 'bia@exemplo.com')
})

test('no ticket without a session, for something that is not an origin, or from another site', async () => {
  const { cookie } = await webSignIn('ana@exemplo.com')
  assert.equal((await page('bilhete', { aud: 'https://kobi.pro.tucano.sh' })).status, 401)
  for (const aud of ['https://kobi.pro.tucano.sh/rpc', 'https://kobi.pro.tucano.sh/?x=1', 'ftp://kobi.pro.tucano.sh', 'https://a:b@kobi.pro.tucano.sh', 'kobi.pro.tucano.sh', 42, ''])
    assert.equal((await page('bilhete', { aud }, { cookie: `__Host-conta=${cookie}` })).status, 400, String(aud))
  // The cookie rides any request to tucano.sh: a POST made with it must come from tucano.sh's own pages.
  assert.equal((await page('bilhete', { aud: 'https://kobi.pro.tucano.sh' }, { cookie: `__Host-conta=${cookie}`, origin: 'https://evil.example' })).status, 401)
  assert.equal((await page('bilhete', { aud: 'https://kobi.pro.tucano.sh' }, { cookie: `__Host-conta=${cookie}`, origin: '' })).status, 401)
  assert.equal(audOf('http://127.0.0.1:7337/'), 'http://127.0.0.1:7337')
  assert.equal(audOf('https://kobi.pro.tucano.sh:443'), 'https://kobi.pro.tucano.sh')
})

test('signing out on tucano.sh clears the cookie and ends the session', async () => {
  const { cookie } = await webSignIn('ana@exemplo.com')
  const out = await page('sair', {}, { cookie: `__Host-conta=${cookie}` })
  assert.match(out.headers.get('set-cookie'), /^__Host-conta=; .*Max-Age=0/)
  assert.equal((await page('eu', null, { cookie: `__Host-conta=${cookie}` })).status, 401)
})

// ---------- what keeps a code from being guessed, and another site from signing anyone in ----------

const guess = (email, code, headers) => page('entrar', { email, code }, headers)
const codeOf = () => mails.at(-1).subject.match(/\d{6}/)[0]
const others = (right, n) => {
  const out = []
  for (let i = 0; out.length < n; i++) if (String(i).padStart(6, '0') !== right) out.push(String(i).padStart(6, '0'))
  return out
}

test('five tries per code, and tries sent at the same time are not each the first', async () => {
  await page('codigo', { email: 'ana@exemplo.com' })
  const right = codeOf()
  // 200 wrong codes and the right one, all at once: one of them spends the first try, the rest are refused.
  const answers = await Promise.all([...others(right, 200), right].map((c) => guess('ana@exemplo.com', c)))
  assert.equal(answers.filter((r) => r.status === 200).length, 0)
  assert.equal(tables.account_codes[0].attempts, 1)
  // One after the other: four more wrong ones, and the code is spent even for the right one.
  for (const c of others(right, 4)) assert.equal((await guess('ana@exemplo.com', c)).status, 400)
  assert.equal(tables.account_codes[0].attempts, 5)
  assert.equal((await guess('ana@exemplo.com', right)).status, 400)
})

test('asking for another code does not buy five more tries', async () => {
  await page('codigo', { email: 'ana@exemplo.com' })
  const first = codeOf()
  for (const c of others(first, 3)) await guess('ana@exemplo.com', c)
  const end = tables.account_codes[0].expires_at
  assert.equal((await page('codigo', { email: 'ana@exemplo.com' })).status, 200)
  const second = codeOf()
  assert.equal(tables.account_codes[0].attempts, 3, 'the count stays')
  assert.equal(tables.account_codes[0].expires_at, end, 'and so does the end')
  assert.equal((await guess('ana@exemplo.com', first)).status, 400, 'the old code is gone')
  assert.equal(tables.account_codes[0].attempts, 4)
  // Five spent: no more mail until that code's time is over, then a fresh one.
  for (const c of others(second, 1)) await guess('ana@exemplo.com', c)
  const sent = mails.length
  const locked = await page('codigo', { email: 'ana@exemplo.com' })
  assert.equal(locked.status, 429)
  assert.match((await locked.json()).error, /Espere \d+ min/)
  assert.equal(mails.length, sent)
  tables.account_codes[0].expires_at = new Date(Date.now() - 1000).toISOString()
  assert.equal((await page('codigo', { email: 'ana@exemplo.com' })).status, 200)
  assert.equal(tables.account_codes[0].attempts, 0)
  assert.equal((await guess('ana@exemplo.com', codeOf())).status, 200)
})

test('with no try spent, asking again is a fresh ten minutes', async () => {
  await page('codigo', { email: 'ana@exemplo.com' })
  tables.account_codes[0].expires_at = new Date(Date.now() + 30_000).toISOString()
  await page('codigo', { email: 'ana@exemplo.com' })
  assert.ok(new Date(tables.account_codes[0].expires_at) - Date.now() > 9 * 60_000)
  assert.match(mails.at(-1).text, /vale por 10 min/)
})

test('trying a code is limited per caller and per email', async () => {
  const seen = []
  const limited = { ...tenv, LOJA_LIMIT: { limit: async ({ key }) => (seen.push(key), { success: !key.startsWith('ana@exemplo.com') }) } }
  const post = (email, ip) => worker.fetch(new Request('https://tucano.sh/api/conta/entrar', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip }, body: JSON.stringify({ email, code: '123456' }) }), limited, {})
  assert.equal((await post('bia@exemplo.com', '1.2.3.4')).status, 400)
  assert.deepEqual(seen, ['1.2.3.4:enter', 'bia@exemplo.com:enter'])
  assert.equal((await post('ana@exemplo.com', '1.2.3.4')).status, 429)
})

test("another site's page can neither ask for a code nor sign a browser in", async () => {
  await page('codigo', { email: 'eve@exemplo.com' })
  const code = codeOf()
  const sent = mails.length
  // A form on another site (text/plain needs no permission to be sent), and a fetch that says where it's from.
  const form = { 'content-type': 'text/plain', origin: 'https://evil.example' }
  const raw = (path, body, headers) => worker.fetch(new Request(`https://tucano.sh/api/conta/${path}`, { method: 'POST', headers, body }), tenv, {})
  for (const headers of [form, { 'content-type': 'text/plain' }, { 'content-type': 'application/json', origin: 'https://evil.example' }, { 'content-type': 'application/json', origin: 'null' }, { 'content-type': 'application/json', origin: 'https://kobi.pro.tucano.sh' }]) {
    const r = await raw('entrar', `{"email":"eve@exemplo.com","code":"${code}","web":true,"x":"="}`, headers)
    assert.equal(r.status, 403, JSON.stringify(headers))
    assert.equal(r.headers.get('set-cookie'), null)
    assert.equal((await raw('codigo', '{"email":"ana@exemplo.com","x":"="}', headers)).status, 403)
  }
  assert.equal(mails.length, sent)
  assert.equal(tables.account_codes.find((c) => c.email === 'eve@exemplo.com').attempts, 0, 'no try was spent either')
  // The cookie is for tucano.sh's page: the app (no Origin) gets a token, never a cookie.
  const app = await raw('entrar', JSON.stringify({ email: 'eve@exemplo.com', code, web: true }), { 'content-type': 'application/json' })
  assert.equal(app.status, 403)
  assert.equal((await guess('eve@exemplo.com', code)).status, 200)
})

test('signing out takes a POST: a link on another site signs nobody out', async () => {
  const { cookie } = await webSignIn('ana@exemplo.com')
  const get = await worker.fetch(new Request('https://tucano.sh/api/conta/sair', { headers: { cookie: `__Host-conta=${cookie}` } }), tenv, {})
  assert.equal(get.status, 405)
  assert.equal((await page('eu', null, { cookie: `__Host-conta=${cookie}` })).status, 200)
  // A cookie under the old name, which a subdomain could plant, opens nothing, and is cleared on the way out.
  assert.equal((await page('eu', null, { cookie: `conta=${cookie}` })).status, 401)
  const out = await page('sair', {}, { cookie: `__Host-conta=${cookie}` })
  assert.ok(out.headers.getSetCookie().some((c) => /^conta=; Path=\/api\/conta; .*Max-Age=0/.test(c)))
})

test('a ticket is for the one sign-in the server started', async () => {
  const { cookie } = await webSignIn('ana@exemplo.com')
  const estado = 'k3Jx9QmV2pL8aZr5TnW1cYd7Bf4Hg6Ks0Ue_Mi-oPqR'
  const ask = async (body) => open((await (await page('bilhete', body, { cookie: `__Host-conta=${cookie}` })).json()).ticket)
  assert.equal((await ask({ aud: 'https://kobi.pro.tucano.sh', estado })).st, estado)
  for (const bad of ['short', 'a b c d e f g h i j k l m n o p', 42, 'x'.repeat(201)]) assert.equal((await ask({ aud: 'https://kobi.pro.tucano.sh', estado: bad })).st, undefined)
})
