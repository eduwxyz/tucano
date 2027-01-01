// The panels' routes against a fake Supabase: nothing leaves the machine.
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

const call = async (path, body, token) => {
  const r = await worker.fetch(new Request(`https://tucano.sh/api/${path}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }), env, {})
  return { status: r.status, ...(await r.json()) }
}
async function signIn(email) {
  await call('conta/codigo', { email })
  return (await call('conta/entrar', { email, code: mails.at(-1).subject.match(/\d{6}/)[0] })).token
}
const INSTALL = '6d0f2f0e-6a52-4a58-9a80-0d2a3a3f9c11'
const PANEL = {
  id: 'celular', scene: 'praia', face: 'cloud', place: 'corner', who: { phone: false },
  steps: [
    { id: 'tem', title: { pt: 'Já tem?' }, ask: { kind: 'choice', options: [{ id: 'sim', label: { pt: 'Sim' } }, { id: 'nao', label: { pt: 'Não' } }] } },
    { id: 'email', title: { pt: 'E-mail' }, ask: { kind: 'email' }, buttons: [{ label: { pt: 'Ver' }, do: 'open', to: 'https://tucano.sh/' }, { label: { pt: 'Mandar' }, do: 'next' }] },
    { id: 'conta', title: { pt: 'Conte' }, ask: { kind: 'text' } },
  ],
}
async function onAir() {
  const token = await signIn('dono@tucano.sh')
  assert.equal((await call('paineis/salvar', { panel: PANEL }, token)).state, 'draft')
  assert.equal((await call('paineis/estado', { id: 'celular', state: 'live' }, token)).status, 200)
  return token
}
const answer = (over) => call('paineis/resposta', { panel: 'celular', step: 'tem', value: ['sim'], install: INSTALL, version: '0.9.3', os: 'mac', lang: 'pt', ...over })

test('only what is on the air is served, whole, to anyone', async () => {
  const token = await signIn('dono@tucano.sh')
  await call('paineis/salvar', { panel: PANEL }, token)
  assert.deepEqual((await call('paineis')).panels, [])
  await call('paineis/estado', { id: 'celular', state: 'live' }, token)
  assert.deepEqual((await call('paineis')).panels, [PANEL])
  await call('paineis/estado', { id: 'celular', state: 'ended' }, token)
  assert.deepEqual((await call('paineis')).panels, [])
})

test('writing and reading them is only for the emails in LOJA_ADMINS; for the rest they are not there', async () => {
  await onAir()
  const other = await signIn('ana@exemplo.com')
  for (const token of [undefined, other]) {
    for (const [path, body] of [['todos'], ['respostas?id=celular'], ['salvar', { panel: PANEL }], ['estado', { id: 'celular', state: 'ended' }], ['apagar', { id: 'celular' }]]) assert.equal((await call(`paineis/${path}`, body, token)).status, 404, path)
  }
  assert.equal(tables.panels[0].state, 'live')
})

test('one an app would refuse is not saved, and says what is wrong', async () => {
  const token = await signIn('dono@tucano.sh')
  const r = await call('paineis/salvar', { panel: { ...PANEL, steps: [{ id: 'a', title: { pt: 'x' }, buttons: [{ label: { pt: 'y' }, do: 'open', to: 'javascript:alert(1)' }] }] } }, token)
  assert.equal(r.status, 400)
  assert.deepEqual(r.fields, ['steps.0.buttons.0.to'])
  assert.equal(tables.panels?.length ?? 0, 0)
})

test('a new one does not write over another of the same name', async () => {
  const token = await onAir()
  assert.equal((await call('paineis/salvar', { panel: PANEL, fresh: true }, token)).status, 409)
})

test('one answer per install and step, only what the step takes', async () => {
  const token = await onAir()
  assert.equal((await answer()).status, 200)
  assert.equal((await answer({ value: ['nao'] })).status, 200)
  assert.equal((await answer({ step: 'conta', value: ['  travou  '] })).status, 200)
  assert.equal((await answer({ step: 'email', value: ['go:link'] })).status, 200)
  for (const bad of [{ value: ['talvez'] }, { value: ['sim', 'nao'] }, { value: [] }, { value: 'sim' }, { step: 'nada' }, { step: 'tem', value: ['go:link'] }, { install: 'x' }, { panel: '../x' }]) assert.equal((await answer(bad)).status, 400, JSON.stringify(bad))
  assert.equal((await answer({ panel: 'outro' })).status, 404)
  assert.deepEqual(tables.panel_answers.map((a) => [a.step, a.value]), [['tem', ['nao']], ['conta', ['travou']], ['email', ['go:link']]])
  const all = (await call('paineis/todos', undefined, token)).panels
  assert.deepEqual([all[0].id, all[0].state, all[0].people], ['celular', 'live', 1])
})

test('an email is kept apart: nothing about the install goes with it, even when sent', async () => {
  const token = await onAir()
  assert.equal((await answer({ step: 'email', value: undefined, email: 'Ana@Exemplo.com' })).status, 200)
  assert.equal((await answer({ step: 'email', email: 'nada' })).status, 400)
  const { id: _, created_at: __, ...row } = tables.panel_emails[0]
  assert.deepEqual(row, { panel_id: 'celular', email: 'ana@exemplo.com', lang: 'pt' })
  assert.equal(tables.panel_answers?.length ?? 0, 0)
  assert.equal((await call('paineis/respostas?id=celular', undefined, token)).emails[0].email, 'ana@exemplo.com')
})

test('a draft takes no answers, and only a draft can be erased', async () => {
  const token = await signIn('dono@tucano.sh')
  await call('paineis/salvar', { panel: PANEL }, token)
  assert.equal((await answer()).status, 404)
  await call('paineis/estado', { id: 'celular', state: 'live' }, token)
  await call('paineis/apagar', { id: 'celular' }, token)
  assert.equal(tables.panels.length, 1)
})
