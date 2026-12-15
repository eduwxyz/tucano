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
