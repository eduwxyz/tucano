// /api/stripe against a fake Resend and a fake phone hook: nothing leaves the machine.
//   node --test site/
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { beforeEach, test } from 'node:test'
import worker, { StripeAlert } from './worker.js'
import { describe, planOf, signed } from './stripe.js'

const SECRET = 'whsec_test'
const env = { STRIPE_WEBHOOK_SECRET: SECRET, RESEND_API_KEY: 're_test', LEADS_TO: 'dono@example.com', PHONE_HOOK: 'https://irm.example/hook', ASSETS: { fetch: async () => new Response('page') } }
function alerts(config) {
  const boxes = new Map()
  return {
    idFromName: (name) => name,
    get(id) {
      if (!boxes.has(id)) {
        const data = new Map()
        const storage = {
          get: async (k) => structuredClone(data.get(k)),
          put: async (k, v) => data.set(k, structuredClone(v)),
          delete: async (k) => data.delete(k),
          setAlarm: async (at) => data.set('alarm', at),
        }
        const box = new StripeAlert({ storage }, config)
        boxes.set(id, { data, storage, fetch: (url, init) => box.fetch(new Request(url, init)) })
      }
      return boxes.get(id)
    },
  }
}
let calls
beforeEach(() => {
  calls = []
  env.STRIPE_ALERTS = alerts(env)
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body) })
    return new Response('{}', { status: 200 })
  }
})

const sign = (body, t = Math.floor(Date.now() / 1000), secret = SECRET) => `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`
const hit = (event, header) => {
  const body = JSON.stringify(event)
  return worker.fetch(new Request('https://tucano.sh/api/stripe', { method: 'POST', headers: { 'stripe-signature': header ?? sign(body) }, body }), env)
}
const paid = {
  id: 'evt_1', type: 'checkout.session.completed', livemode: true,
  data: { object: { id: 'cs_1', amount_total: 9900, currency: 'brl', mode: 'subscription', payment_status: 'paid', customer: 'cus_1', customer_details: { name: 'Ana', email: 'ana@example.com' } } },
}

test('a new payment, signed by Stripe, reaches the owner by email and on the phone', async () => {
  const r = await hit(paid)
  assert.equal(r.status, 200)
  const mail = calls.find((c) => c.url.includes('resend'))
  const push = calls.find((c) => c.url === env.PHONE_HOOK)
  assert.equal(mail.body.subject, 'Pagamento novo: R$ 99,00 de Ana')
  assert.deepEqual(mail.body.to, ['dono@example.com'])
  assert.equal(mail.body.reply_to, 'ana@example.com')
  assert.match(mail.body.text, /dashboard\.stripe\.com\/customers\/cus_1/)
  assert.equal(push.body.alert_uid, 'stripe-evt_1')
  assert.equal(push.body.title, mail.body.subject)
})

test('an unsigned, wrongly signed or stale event is refused and tells no one', async () => {
  const body = JSON.stringify(paid)
  for (const header of ['', sign(body, undefined, 'whsec_other'), sign(body, Math.floor(Date.now() / 1000) - 600), 't=1,v1=zz']) {
    const r = await hit(paid, header)
    assert.equal(r.status, 400, header)
  }
  assert.equal(calls.length, 0)
})

test('a failed payment and a cancellation are told; other events only get a 200', async () => {
  await hit({ id: 'evt_2', type: 'invoice.payment_failed', livemode: true, data: { object: { amount_due: 23900, currency: 'brl', customer: 'cus_2', customer_email: 'b@x.com', attempt_count: 1 } } })
  await hit({ id: 'evt_3', type: 'customer.subscription.deleted', livemode: true, data: { object: { customer: 'cus_3', cancellation_details: { reason: 'cancellation_requested' } } } })
  const r = await hit({ id: 'evt_4', type: 'invoice.paid', livemode: true, data: { object: {} } })
  assert.equal(r.status, 200)
  const subjects = calls.filter((c) => c.url.includes('resend')).map((c) => c.body.subject)
  assert.deepEqual(subjects, ['Pagamento falhou: R$ 239,00 de b@x.com', 'Assinatura cancelada: cus_3'])
})

test('a test-mode event says so', () => {
  assert.match(describe({ ...paid, livemode: false }).subject, /^\[teste\] /)
  assert.match(describe({ ...paid, livemode: false }).text, /dashboard\.stripe\.com\/test\//)
})

test('the signature check takes any of several v1 signatures, and needs the secret', async () => {
  const body = '{"a":1}'
  const good = sign(body)
  assert.equal(await signed(body, `${good},v1=${'0'.repeat(64)}`, SECRET), true)
  assert.equal(await signed(body, good, ''), false)
})

test('without the phone hook or the email secrets, the webhook keeps the note pending', async () => {
  const bare = { STRIPE_WEBHOOK_SECRET: SECRET, ASSETS: env.ASSETS }
  bare.STRIPE_ALERTS = alerts(bare)
  const body = JSON.stringify(paid)
  const r = await worker.fetch(new Request('https://tucano.sh/api/stripe', { method: 'POST', headers: { 'stripe-signature': sign(body) }, body }), bare)
  assert.equal(r.status, 503)
  assert.equal(calls.length, 0)
})

test('only a paid session calls for provisioning, including delayed confirmation', () => {
  for (const status of ['unpaid', 'no_payment_required', undefined]) {
    const note = describe({ ...paid, data: { object: { ...paid.data.object, payment_status: status } } })
    assert.doesNotMatch(note.subject, /Pagamento novo/)
    assert.doesNotMatch(note.text, /tucano-ctl create/)
  }
  assert.match(describe({ ...paid, type: 'checkout.session.async_payment_succeeded' }).text, /tucano-ctl create/)
  assert.doesNotMatch(describe({ ...paid, type: 'checkout.session.async_payment_failed' }).text, /tucano-ctl create/)
})

test('two failures, then a partial delivery, then an alarm after restart only retries the missing channel', async () => {
  let phase = 0
  globalThis.fetch = async (url) => {
    calls.push(url)
    return new Response('', { status: phase === 2 || (phase === 1 && url.includes('resend')) ? 200 : 503 })
  }
  assert.equal((await hit(paid)).status, 503)
  phase++
  assert.equal((await hit(paid)).status, 503)
  const { storage, data } = env.STRIPE_ALERTS.get('stripe-evt_1')
  assert.deepEqual(data.get('delivery').pending, ['phone'])
  phase++
  await new StripeAlert({ storage }, env).alarm()
  assert.equal((await hit(paid)).status, 200)
  assert.equal(calls.length, 5)
  assert.equal(calls.at(-1), env.PHONE_HOOK)
  assert.equal(data.get('delivery').note, undefined)
})

test('concurrent delivery attempts share a single notification per channel', async () => {
  await Promise.all([hit(paid), hit(paid)])
  assert.equal(calls.length, 2)
})

test('live paid subscription auto-provisions server, emails welcome link to customer, and notifies owner', async () => {
  const provEnv = { ...env, PROVISION_URL: 'https://provision.pro.tucano.sh', PROVISION_SECRET: 'prov_secret' }
  provEnv.STRIPE_ALERTS = alerts(provEnv)
  globalThis.fetch = async (url, init) => {
    const u = String(url)
    calls.push({ url: u, headers: init.headers, body: JSON.parse(init.body) })
    if (u.endsWith('/provision')) {
      return new Response(JSON.stringify({ ok: true, slug: 'ana', url: 'https://ana.pro.tucano.sh', pairLink: 'https://ana.pro.tucano.sh/?pair=tok123' }), { status: 200 })
    }
    return new Response('{}', { status: 200 })
  }
  const body = JSON.stringify(paid)
  const r = await worker.fetch(new Request('https://tucano.sh/api/stripe', { method: 'POST', headers: { 'stripe-signature': sign(body) }, body }), provEnv)
  assert.equal(r.status, 200)
  const prov = calls.find((c) => c.url === 'https://provision.pro.tucano.sh/provision')
  assert.equal(prov.headers.authorization, 'Bearer prov_secret')
  assert.equal(prov.body.customerId, 'cus_1')
  const welcome = calls.find((c) => c.url.includes('resend') && c.body.to[0] === 'ana@example.com')
  assert.ok(welcome)
  assert.match(welcome.body.subject, /Tucano Pro está pronto/)
  assert.match(welcome.body.text, /https:\/\/ana\.pro\.tucano\.sh\/\?pair=tok123/)
  assert.match(welcome.body.text, /billing\.stripe\.com/)
  const ownerMail = calls.find((c) => c.url.includes('resend') && c.body.to[0] === 'dono@example.com')
  assert.match(ownerMail.body.subject, /^Provisionado \(ana\): /)
  assert.match(ownerMail.body.text, /Provisionado automaticamente: https:\/\/ana\.pro\.tucano\.sh/)
})

test('provisioner failure falls back to manual owner alert without emailing customer', async () => {
  const provEnv = { ...env, PROVISION_URL: 'https://provision.pro.tucano.sh', PROVISION_SECRET: 'prov_secret' }
  provEnv.STRIPE_ALERTS = alerts(provEnv)
  globalThis.fetch = async (url, init) => {
    const u = String(url)
    calls.push({ url: u, body: JSON.parse(init.body) })
    if (u.endsWith('/provision')) return new Response(JSON.stringify({ ok: false, error: 'capacity_full' }), { status: 507 })
    return new Response('{}', { status: 200 })
  }
  const body = JSON.stringify(paid)
  const r = await worker.fetch(new Request('https://tucano.sh/api/stripe', { method: 'POST', headers: { 'stripe-signature': sign(body) }, body }), provEnv)
  assert.equal(r.status, 200)
  assert.equal(calls.find((c) => c.url.includes('resend') && c.body.to[0] === 'ana@example.com'), undefined)
  const ownerMail = calls.find((c) => c.url.includes('resend') && c.body.to[0] === 'dono@example.com')
  assert.match(ownerMail.body.text, /capacity_full/)
  assert.match(ownerMail.body.text, /tucano-ctl create/)
})

test('test-mode paid checkout never triggers live provisioning', () => {
  const note = describe({ ...paid, livemode: false })
  assert.equal(note.provision, undefined)
})

test('the plan bought travels to provisioning: Pro, Pro + IA, and Business with its people and AI', () => {
  const at = (metadata) => describe({ ...paid, data: { object: { ...paid.data.object, metadata } } })
  assert.deepEqual(planOf({}), { plan: 'own', seats: 1, ai: false })
  assert.deepEqual(at({ plan: 'own' }).provision, { customerId: 'cus_1', email: 'ana@example.com', name: 'Ana', lang: 'pt', plan: 'own', seats: 1, ai: false })
  assert.deepEqual(at({ plan: 'included' }).provision.ai, true)
  assert.match(at({ plan: 'included' }).text, /Plano: Pro \+ IA/)
  const team = at({ plan: 'team', seats: '8', ai: '1' })
  assert.deepEqual([team.provision.plan, team.provision.seats, team.provision.ai], ['team', 8, true])
  assert.match(team.text, /Plano: Empresas, 8 pessoas, com IA incluída/)
  // the old "até 5" link has no seats: 5, own AI
  assert.deepEqual(planOf({ plan: 'team5' }), { plan: 'team', seats: 5, ai: false })
  // nonsense seats are clamped, never trusted
  assert.equal(planOf({ plan: 'team', seats: '9999' }).seats, 50)
})

test('the welcome says the AI is on for Pro + IA, and how to bring the team in for Business', async () => {
  const provEnv = { ...env, PROVISION_URL: 'https://provision.pro.tucano.sh', PROVISION_SECRET: 'prov_secret' }
  provEnv.STRIPE_ALERTS = alerts(provEnv)
  globalThis.fetch = async (url, init) => {
    const u = String(url)
    calls.push({ url: u, headers: init.headers, body: JSON.parse(init.body) })
    if (u.endsWith('/provision')) return new Response(JSON.stringify({ ok: true, slug: 'bia', url: 'https://bia.pro.tucano.sh', pairLink: 'https://bia.pro.tucano.sh/?pair=t' }), { status: 200 })
    return new Response('{}', { status: 200 })
  }
  const ev = { ...paid, id: 'evt_team', data: { object: { ...paid.data.object, id: 'cs_team', customer: 'cus_team', customer_details: { name: 'Bia', email: 'bia@example.com' }, metadata: { plan: 'team', seats: '8', ai: '1' } } } }
  const body = JSON.stringify(ev)
  await worker.fetch(new Request('https://tucano.sh/api/stripe', { method: 'POST', headers: { 'stripe-signature': sign(body) }, body }), provEnv)
  const prov = calls.find((c) => c.url.endsWith('/provision'))
  assert.deepEqual([prov.body.plan, prov.body.seats, prov.body.ai], ['team', 8, true])
  const welcome = calls.find((c) => c.url.includes('resend') && c.body.to[0] === 'bia@example.com')
  assert.match(welcome.body.text, /A IA já vem ligada/)
  assert.match(welcome.body.text, /convide cada pessoa pelo app/)
})

test('once the Tucano signs in with the account, the welcome says "your email", with no link that runs out', async () => {
  const provEnv = { ...env, PROVISION_URL: 'https://provision.pro.tucano.sh', PROVISION_SECRET: 'prov_secret' }
  provEnv.STRIPE_ALERTS = alerts(provEnv)
  globalThis.fetch = async (url, init) => {
    const u = String(url)
    calls.push({ url: u, headers: init.headers, body: JSON.parse(init.body) })
    if (u.endsWith('/provision')) return new Response(JSON.stringify({ ok: true, slug: 'caio', url: 'https://caio.pro.tucano.sh', pairLink: 'https://caio.pro.tucano.sh/?pair=t', signIn: 'email', email: 'caio@example.com' }), { status: 200 })
    return new Response('{}', { status: 200 })
  }
  const ev = { ...paid, id: 'evt_email', data: { object: { ...paid.data.object, id: 'cs_email', customer: 'cus_email', customer_details: { name: 'Caio', email: 'caio@example.com' }, metadata: { plan: 'team', seats: '6', ai: '0' } } } }
  const body = JSON.stringify(ev)
  await worker.fetch(new Request('https://tucano.sh/api/stripe', { method: 'POST', headers: { 'stripe-signature': sign(body) }, body }), provEnv)
  const welcome = calls.find((c) => c.url.includes('resend') && c.body.to[0] === 'caio@example.com')
  assert.match(welcome.body.text, /Entre lá com este e-mail: caio@example\.com/)
  assert.match(welcome.body.text, /chame cada pessoa pelo e-mail dela/)
  assert.doesNotMatch(welcome.body.text, /pair=|7 dias, funciona/)
})

test('a paid top-up asks for the balance to grow, once, and says how it went', async () => {
  const provEnv = { ...env, PROVISION_URL: 'https://provision.pro.tucano.sh', PROVISION_SECRET: 'prov_secret' }
  provEnv.STRIPE_ALERTS = alerts(provEnv)
  globalThis.fetch = async (url, init) => {
    const u = String(url)
    calls.push({ url: u, headers: init.headers, body: JSON.parse(init.body) })
    if (u.endsWith('/credit')) return new Response(JSON.stringify({ ok: true, balance: 2.4 }), { status: 200 })
    return new Response('{}', { status: 200 })
  }
  const ev = { ...paid, id: 'evt_r', data: { object: { ...paid.data.object, id: 'cs_r', mode: 'payment', amount_total: 1000, customer: null, metadata: { kind: 'recharge', slug: 'ana', credit_usd: '1.2' } } } }
  const note = describe(ev)
  assert.deepEqual(note.credit, { slug: 'ana', usd: 1.2, ref: 'cs_r' })
  assert.equal(note.provision, undefined)
  assert.match(note.subject, /^Recarga: R\$ 10,00 de ana/)
  const body = JSON.stringify(ev)
  await worker.fetch(new Request('https://tucano.sh/api/stripe', { method: 'POST', headers: { 'stripe-signature': sign(body) }, body }), provEnv)
  const credit = calls.filter((c) => c.url.endsWith('/credit'))
  assert.equal(credit.length, 1)
  assert.deepEqual(credit[0].body, { slug: 'ana', usd: 1.2, ref: 'cs_r' })
  assert.equal(credit[0].headers.authorization, 'Bearer prov_secret')
  const owner = calls.find((c) => c.url.includes('resend') && c.body.to[0] === 'dono@example.com')
  assert.match(owner.body.text, /Saldo somado automaticamente: US\$ 2.4/)
  assert.equal(describe({ ...ev, livemode: false }).credit, undefined)
})
