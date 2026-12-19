// The Business plan's checkout: what the page picks becomes the right Stripe lines, and nothing else.
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import worker from './worker.js'
import { order, sessionFields } from './checkout.js'

const realFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = realFetch })

const PRICES = {
  team_base_brl_month: 'price_base_m', team_seat_brl_month: 'price_seat_m', team_ai_brl_month: 'price_ai_m',
  team_base_usd_year: 'price_base_usd_y', team_seat_usd_year: 'price_seat_usd_y', team_ai_usd_year: 'price_ai_usd_y',
}
const call = (body, env = { STRIPE_SECRET_KEY: 'rk_test_1' }) =>
  worker.fetch(new Request('https://tucano.sh/api/empresa/checkout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), env)

function fakeStripe(calls) {
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url))
    calls.push({ url: u, init })
    if (u.pathname === '/v1/prices') {
      const keys = u.searchParams.getAll('lookup_keys[]')
      return new Response(JSON.stringify({ data: keys.filter((k) => PRICES[k]).map((k) => ({ id: PRICES[k], lookup_key: k, active: true })) }))
    }
    if (u.pathname === '/v1/checkout/sessions') return new Response(JSON.stringify({ id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/cs_1' }))
    return new Response('{}', { status: 404 })
  }
}

test('8 people with AI, monthly in reais: base + 3 extra people + 8 AI seats, and the order in the metadata', async () => {
  const calls = []
  fakeStripe(calls)
  const r = await call({ seats: 8, ai: true, period: 'm', lang: 'pt' })
  assert.equal(r.status, 200)
  assert.equal((await r.json()).url, 'https://checkout.stripe.com/c/pay/cs_1')
  const session = calls.find((c) => c.url.pathname === '/v1/checkout/sessions')
  assert.equal(session.init.headers.authorization, 'Bearer rk_test_1')
  const f = new URLSearchParams(String(session.init.body))
  assert.deepEqual([f.get('line_items[0][price]'), f.get('line_items[0][quantity]')], ['price_base_m', '1'])
  assert.deepEqual([f.get('line_items[1][price]'), f.get('line_items[1][quantity]')], ['price_seat_m', '3'])
  assert.deepEqual([f.get('line_items[2][price]'), f.get('line_items[2][quantity]')], ['price_ai_m', '8'])
  assert.equal(f.get('mode'), 'subscription')
  assert.equal(f.get('metadata[plan]'), 'team')
  assert.equal(f.get('metadata[seats]'), '8')
  assert.equal(f.get('metadata[ai]'), '1')
  assert.equal(f.get('subscription_data[metadata][seats]'), '8')
  assert.equal(f.get('locale'), 'pt-BR')
  assert.equal(f.get('success_url'), 'https://tucano.sh/pro/obrigado/?session_id={CHECKOUT_SESSION_ID}')
  assert.equal(f.get('cancel_url'), 'https://tucano.sh/#plano-empresas')
})

test('5 people or fewer, no AI: only the base line; yearly in dollars uses the yearly USD prices', async () => {
  const f = sessionFields(order({ seats: 3, ai: false, period: 'm', lang: 'pt' }), { base: 'b', seat: 's', ai: 'a' }, 'https://tucano.sh')
  assert.equal(f.get('line_items[0][price]'), 'b')
  assert.equal(f.get('line_items[1][price]'), null)
  const calls = []
  fakeStripe(calls)
  const r = await call({ seats: 12, ai: true, period: 'y', lang: 'en' })
  assert.equal(r.status, 200)
  const body = new URLSearchParams(String(calls.find((c) => c.url.pathname === '/v1/checkout/sessions').init.body))
  assert.equal(body.get('line_items[0][price]'), 'price_base_usd_y')
  assert.equal(body.get('line_items[1][quantity]'), '7')
  assert.equal(body.get('line_items[2][quantity]'), '12')
  assert.equal(body.get('success_url'), 'https://tucano.sh/en/pro/thanks/?session_id={CHECKOUT_SESSION_ID}')
})

test('anything outside the plan is refused before Stripe is called', async () => {
  const calls = []
  fakeStripe(calls)
  for (const bad of [{ seats: 1, period: 'm', lang: 'pt' }, { seats: 16, period: 'm', lang: 'pt' }, { seats: 4.5, period: 'm', lang: 'pt' }, { seats: 6, period: 'w', lang: 'pt' }, { seats: 6, period: 'm', lang: 'fr' }]) {
    assert.equal((await call(bad)).status, 400)
  }
  assert.equal(calls.length, 0)
  assert.equal((await worker.fetch(new Request('https://tucano.sh/api/empresa/checkout'), { STRIPE_SECRET_KEY: 'x' })).status, 405)
})

test('without the key, or when a price is missing, the page gets an error it can fall back from', async () => {
  assert.equal((await call({ seats: 6, ai: false, period: 'm', lang: 'pt' }, {})).status, 503)
  const calls = []
  fakeStripe(calls)
  // no BRL yearly prices in the fake: the order can't be built
  const r = await call({ seats: 6, ai: true, period: 'y', lang: 'pt' })
  assert.equal(r.status, 502)
  assert.equal(calls.filter((c) => c.url.pathname === '/v1/checkout/sessions').length, 0)
})

// ---------- /api/recarga ----------
import { slugOf } from './checkout.js'

test('a top-up: the Tucano from its address, the amount from the price, a one-time checkout, back to the Tucano', async () => {
  const calls = []
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url))
    calls.push({ url: u, init })
    if (u.pathname === '/v1/prices') return new Response(JSON.stringify({ data: [{ id: 'price_r1', lookup_key: u.searchParams.get('lookup_keys[]'), active: true, metadata: { credit_usd: '1.2' } }] }))
    if (u.pathname === '/v1/checkout/sessions') return new Response(JSON.stringify({ id: 'cs_r', url: 'https://checkout.stripe.com/c/pay/cs_r' }))
    return new Response('{}', { status: 404 })
  }
  const r = await worker.fetch(new Request('https://tucano.sh/api/recarga?t=https://ana.pro.tucano.sh&pack=1&lang=pt'), { STRIPE_SECRET_KEY: 'rk_test_1' })
  assert.equal(r.status, 303)
  assert.equal(r.headers.get('location'), 'https://checkout.stripe.com/c/pay/cs_r')
  assert.equal(calls[0].url.searchParams.get('lookup_keys[]'), 'recharge_brl_1')
  const f = new URLSearchParams(String(calls[1].init.body))
  assert.equal(f.get('mode'), 'payment')
  assert.equal(f.get('line_items[0][price]'), 'price_r1')
  assert.equal(f.get('metadata[kind]'), 'recharge')
  assert.equal(f.get('metadata[slug]'), 'ana')
  assert.equal(f.get('metadata[credit_usd]'), '1.2')
  assert.equal(f.get('success_url'), 'https://ana.pro.tucano.sh/?recarga=ok')
})

test('a top-up without a Tucano, a pack or the key goes back to the page, and never reaches Stripe', async () => {
  const calls = []
  globalThis.fetch = async (url) => { calls.push(url); return new Response('{}') }
  for (const q of ['t=ana&pack=9', 'pack=1', 't=evil.example.com&pack=1', 't=a%20b&pack=1']) {
    const r = await worker.fetch(new Request(`https://tucano.sh/api/recarga?${q}`), { STRIPE_SECRET_KEY: 'x' })
    assert.equal(r.status, 303)
    assert.match(r.headers.get('location'), /\/recarga\/\?.*erro=pedido/)
  }
  const nokey = await worker.fetch(new Request('https://tucano.sh/api/recarga?t=ana&pack=1&lang=en'), {})
  assert.match(nokey.headers.get('location'), /\/en\/top-up\/\?t=ana&erro=indisponivel/)
  assert.equal(calls.length, 0)
  assert.equal(slugOf('ana.pro.tucano.sh'), 'ana')
  assert.equal(slugOf('ana.pro.tucano.sh.evil.com'), null)
})
