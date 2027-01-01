// /api/empresa/checkout: the Business plan's payment, built for what the visitor picked on the page
// (how many people, AI included or not, monthly or yearly, in reais or dollars). A payment link can't
// take those, so this makes a Stripe Checkout Session with the right lines and sends its address back.
// The prices are found by lookup key (team_base_*, team_seat_*, team_ai_*), so test and live work alike.
// Needs a restricted key that can read prices and write Checkout Sessions:
//   npx wrangler secret put STRIPE_SECRET_KEY   (rk_live_…)
// Both routes here spend that key, so each takes a few requests a minute per caller (PAY_LIMIT) and
// only from the site's own pages: another site can't make a visitor's browser open sessions.

const API = 'https://api.stripe.com/v1'
// The people the base price covers: 10 with the team's own AI, 5 with the AI included.
const baseSeats = (ai) => (ai ? 5 : 10)
const MIN_SEATS = 2
const MAX_SEATS = 15

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const MAX_BODY = 2048
const tooMany = async (request, env) => !!env.PAY_LIMIT && !(await env.PAY_LIMIT.limit({ key: request.headers.get('cf-connecting-ip') || 'none' })).success

// What the page sends, checked: anything outside the plan's rules is refused, never adjusted.
export function order(b) {
  const seats = Number(b?.seats)
  if (!Number.isInteger(seats) || seats < MIN_SEATS || seats > MAX_SEATS) return null
  const period = b?.period === 'y' ? 'year' : b?.period === 'm' ? 'month' : null
  const lang = b?.lang === 'en' ? 'en' : b?.lang === 'pt' ? 'pt' : null
  if (!period || !lang) return null
  return { seats, ai: b?.ai === true, period, lang, currency: lang === 'pt' ? 'brl' : 'usd' }
}

// The session's form fields: the base, the people beyond the ones it covers, and the AI for everyone when asked.
export function sessionFields(o, prices, origin) {
  const f = new URLSearchParams()
  const lines = [[prices.base, 1]]
  const extra = o.seats - baseSeats(o.ai)
  if (extra > 0) lines.push([prices.seat, extra])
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
  const origin = request.headers.get('origin')
  if (origin !== null && origin !== new URL(request.url).origin) return json(403, { error: 'origin' })
  if (!env.STRIPE_SECRET_KEY) return json(503, { error: 'unavailable' })
  const text = Number(request.headers.get('content-length') || 0) > MAX_BODY ? null : await request.text()
  if (text === null || text.length > MAX_BODY) return json(413, { error: 'too large' })
  let sent = null
  try {
    sent = JSON.parse(text)
  } catch {}
  const o = order(sent)
  if (!o) return json(400, { error: 'bad_order' })
  if (await tooMany(request, env)) return json(429, { error: 'too many' })
  const auth = { authorization: `Bearer ${env.STRIPE_SECRET_KEY}` }
  const key = (kind) => `team_${kind}_${o.currency}_${o.period}`
  try {
    const q = new URLSearchParams()
    for (const kind of ['base', 'seat', 'ai']) q.append('lookup_keys[]', key(kind))
    const pr = await fetch(`${API}/prices?${q}`, { headers: auth, signal: AbortSignal.timeout(10_000) })
    const found = Object.fromEntries(((await pr.json()).data ?? []).filter((p) => p.active).map((p) => [p.lookup_key, p.id]))
    const prices = { base: found[key('base')], seat: found[key('seat')], ai: found[key('ai')] }
    if (!prices.base || (o.seats > baseSeats(o.ai) && !prices.seat) || (o.ai && !prices.ai)) return json(502, { error: 'prices_missing' })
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

// ---------- /api/recarga: a top-up of the AI included, for one Tucano ----------
// The app's Usage page opens tucano.sh/recarga/?t=<its address>; each amount there comes here, which
// makes a one-time Stripe Checkout for that Tucano. What it buys (US$ of AI) is on the price
// (metadata credit_usd), copied into the session: the webhook (stripe.js) adds it to that Tucano's
// balance on the porteiro, through the provisioner. Prices by lookup key: recharge_{brl|usd}_{1|2|3}.

// <slug>.pro.tucano.sh, or the bare slug: anything else isn't a Tucano we host.
export function slugOf(t) {
  const s = String(t || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '')
  const m = /^([a-z0-9][a-z0-9-]{0,40})(\.pro\.tucano\.sh)?$/.exec(s)
  return m ? m[1] : null
}

export async function recharge(request, env) {
  const url = new URL(request.url)
  const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'pt'
  const slug = slugOf(url.searchParams.get('t'))
  const pack = ['1', '2', '3'].includes(url.searchParams.get('pack')) ? url.searchParams.get('pack') : null
  const page = `${url.origin}${lang === 'en' ? '/en/top-up/' : '/recarga/'}`
  const back = (why) => Response.redirect(`${page}?${new URLSearchParams({ ...(slug ? { t: slug } : {}), erro: why })}`, 303)
  if (!slug || !pack) return back('pedido')
  // The amounts are links on the top-up page, which shows whose Tucano it is. A browser says where a
  // request came from: one that another site started (a link, a picture) or that was typed goes to
  // the page instead of straight to a payment.
  const from = request.headers.get('sec-fetch-site')
  if (request.method !== 'GET' || (from !== null && from !== 'same-origin')) return Response.redirect(`${page}?${new URLSearchParams({ t: slug })}`, 303)
  if (!env.STRIPE_SECRET_KEY) return back('indisponivel')
  if (await tooMany(request, env)) return back('stripe')
  const auth = { authorization: `Bearer ${env.STRIPE_SECRET_KEY}` }
  const key = `recharge_${lang === 'pt' ? 'brl' : 'usd'}_${pack}`
  try {
    const pr = await fetch(`${API}/prices?${new URLSearchParams({ 'lookup_keys[]': key })}`, { headers: auth, signal: AbortSignal.timeout(10_000) })
    const price = ((await pr.json()).data ?? []).find((p) => p.active && p.lookup_key === key)
    const usd = Number(price?.metadata?.credit_usd)
    if (!price || !(usd > 0)) return back('indisponivel')
    const f = new URLSearchParams()
    f.set('mode', 'payment')
    f.set('line_items[0][price]', price.id)
    f.set('line_items[0][quantity]', '1')
    f.set('locale', lang === 'pt' ? 'pt-BR' : 'en')
    const meta = { kind: 'recharge', slug, credit_usd: String(usd), lang }
    for (const [k, v] of Object.entries(meta)) {
      f.set(`metadata[${k}]`, v)
      f.set(`payment_intent_data[metadata][${k}]`, v)
    }
    f.set('success_url', `https://${slug}.pro.tucano.sh/?recarga=ok`)
    f.set('cancel_url', `${page}?t=${slug}`)
    const r = await fetch(`${API}/checkout/sessions`, { method: 'POST', headers: { ...auth, 'content-type': 'application/x-www-form-urlencoded' }, body: f, signal: AbortSignal.timeout(15_000) })
    const s = await r.json()
    if (!r.ok || !s.url) {
      console.error('recharge checkout:', r.status, s?.error?.message)
      return back('stripe')
    }
    return Response.redirect(s.url, 303)
  } catch (e) {
    console.error('recharge checkout:', e instanceof Error ? e.message : e)
    return back('stripe')
  }
}
