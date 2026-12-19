// /api/empresa/checkout: the Business plan's payment, built for what the visitor picked on the page
// (how many people, AI included or not, monthly or yearly, in reais or dollars). A payment link can't
// take those, so this makes a Stripe Checkout Session with the right lines and sends its address back.
// The prices are found by lookup key (team_base_*, team_seat_*, team_ai_*), so test and live work alike.
// Needs a restricted key that can read prices and write Checkout Sessions:
//   npx wrangler secret put STRIPE_SECRET_KEY   (rk_live_…)

const API = 'https://api.stripe.com/v1'
const BASE_SEATS = 5
const MIN_SEATS = 2
const MAX_SEATS = 15

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

// What the page sends, checked: anything outside the plan's rules is refused, never adjusted.
export function order(b) {
  const seats = Number(b?.seats)
  if (!Number.isInteger(seats) || seats < MIN_SEATS || seats > MAX_SEATS) return null
  const period = b?.period === 'y' ? 'year' : b?.period === 'm' ? 'month' : null
  const lang = b?.lang === 'en' ? 'en' : b?.lang === 'pt' ? 'pt' : null
  if (!period || !lang) return null
  return { seats, ai: b?.ai === true, period, lang, currency: lang === 'pt' ? 'brl' : 'usd' }
}

// The session's form fields: the base (5 people), the people beyond 5, and the AI for everyone when asked.
export function sessionFields(o, prices, origin) {
  const f = new URLSearchParams()
  const lines = [[prices.base, 1]]
  if (o.seats > BASE_SEATS) lines.push([prices.seat, o.seats - BASE_SEATS])
  if (o.ai) lines.push([prices.ai, o.seats])
  lines.forEach(([price, quantity], i) => {
    f.set(`line_items[${i}][price]`, price)
    f.set(`line_items[${i}][quantity]`, String(quantity))
  })
  const meta = { plan: 'team', seats: String(o.seats), ai: o.ai ? '1' : '0', lang: o.lang, period: o.period }
  for (const [k, v] of Object.entries(meta)) {
    f.set(`metadata[${k}]`, v)
    f.set(`subscription_data[metadata][${k}]`, v)
  }
  f.set('mode', 'subscription')
  f.set('locale', o.lang === 'pt' ? 'pt-BR' : 'en')
  f.set('allow_promotion_codes', 'true')
  f.set('tax_id_collection[enabled]', 'true')
  f.set('success_url', `${origin}${o.lang === 'pt' ? '/pro/obrigado/' : '/en/pro/thanks/'}?session_id={CHECKOUT_SESSION_ID}`)
  f.set('cancel_url', `${origin}${o.lang === 'pt' ? '/' : '/en/'}#plano-empresas`)
  return f
}

export async function empresaCheckout(request, env) {
  if (request.method !== 'POST') return json(405, { error: 'POST' })
  if (!env.STRIPE_SECRET_KEY) return json(503, { error: 'unavailable' })
  const o = order(await request.json().catch(() => null))
  if (!o) return json(400, { error: 'bad_order' })
  const auth = { authorization: `Bearer ${env.STRIPE_SECRET_KEY}` }
  const key = (kind) => `team_${kind}_${o.currency}_${o.period}`
  try {
    const q = new URLSearchParams()
    for (const kind of ['base', 'seat', 'ai']) q.append('lookup_keys[]', key(kind))
    const pr = await fetch(`${API}/prices?${q}`, { headers: auth, signal: AbortSignal.timeout(10_000) })
    const found = Object.fromEntries(((await pr.json()).data ?? []).filter((p) => p.active).map((p) => [p.lookup_key, p.id]))
    const prices = { base: found[key('base')], seat: found[key('seat')], ai: found[key('ai')] }
    if (!prices.base || (o.seats > BASE_SEATS && !prices.seat) || (o.ai && !prices.ai)) return json(502, { error: 'prices_missing' })
    const r = await fetch(`${API}/checkout/sessions`, {
      method: 'POST',
      headers: { ...auth, 'content-type': 'application/x-www-form-urlencoded' },
      body: sessionFields(o, prices, new URL(request.url).origin),
      signal: AbortSignal.timeout(15_000),
    })
    const s = await r.json()
    if (!r.ok || !s.url) {
      console.error('team checkout:', r.status, s?.error?.message)
      return json(502, { error: 'stripe' })
    }
    return json(200, { url: s.url })
  } catch (e) {
    console.error('team checkout:', e instanceof Error ? e.message : e)
    return json(502, { error: 'stripe' })
  }
}
