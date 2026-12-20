// /api/stripe: Stripe's webhook, so a new payment, a failed one or a cancellation reaches the owner
// right away (notify.js: email and phone) instead of waiting for someone to open the dashboard.
// Only events signed with the endpoint's secret count:
//   npx wrangler secret put STRIPE_WEBHOOK_SECRET   (whsec_…, given once when the endpoint is made)
// Each known event goes to its own durable outbox. Unknown events need no delivery.

const TOLERANCE = 5 * 60 // seconds between Stripe signing and this checking
const enc = new TextEncoder()

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')

// Stripe-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "t.body">[,v1=…]
export async function signed(body, header, secret, now = Date.now() / 1000) {
  if (!header || !secret) return false
  const parts = header.split(',').map((p) => p.split('='))
  const t = Number(parts.find(([k]) => k === 't')?.[1])
  const sigs = parts.filter(([k]) => k === 'v1').map(([, v]) => v)
  if (!Number.isFinite(t) || !sigs.length || Math.abs(now - t) > TOLERANCE) return false
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const want = hex(await crypto.subtle.sign('HMAC', key, enc.encode(`${t}.${body}`)))
  return sigs.some((s) => s.length === want.length && [...s].reduce((d, c, i) => d | (c.charCodeAt(0) ^ want.charCodeAt(i)), 0) === 0)
}

const money = (cents, currency) => {
  const c = String(currency || '').toUpperCase()
  const v = (Number(cents) || 0) / 100
  return c === 'BRL' ? `R$ ${v.toFixed(2).replace('.', ',')}` : `${c} ${v.toFixed(2)}`
}
// Which plan a checkout bought, from the metadata its payment link (or our own checkout) carries:
// own (Pro, the customer's AI), included (Pro + IA) or team (Business: seats, and the AI per person or not).
export function planOf(meta = {}) {
  const plan = String(meta.plan || 'own')
  if (plan === 'team' || plan === 'team5') {
    const seats = Math.min(50, Math.max(1, Math.round(Number(meta.seats)) || 5))
    return { plan: 'team', seats, ai: meta.ai === '1' || meta.ai === 'true' }
  }
  return plan === 'included' ? { plan: 'included', seats: 1, ai: true } : { plan: 'own', seats: 1, ai: false }
}
const planLabel = ({ plan, seats, ai }) => plan === 'team' ? `Empresas, ${seats} pessoas${ai ? ', com IA incluída' : ''}` : plan === 'included' ? 'Pro + IA' : 'Pro'

const dashboard = (kind, id, live) => `https://dashboard.stripe.com/${live ? '' : 'test/'}${kind}/${id}`

// What each event says, in Portuguese, for the owner. null: not one we tell.
export function describe(event) {
  const o = event?.data?.object ?? {}
  const live = event?.livemode !== false
  const test = live ? '' : '[teste] '
  switch (event?.type) {
    case 'checkout.session.async_payment_succeeded':
    case 'checkout.session.async_payment_failed':
    case 'checkout.session.completed': {
      const failed = event.type === 'checkout.session.async_payment_failed'
      const paid = !failed && o.payment_status === 'paid'
      const exempt = !failed && o.payment_status === 'no_payment_required'
      const label = paid ? 'Pagamento novo' : failed ? 'Pagamento falhou' : exempt ? 'Checkout sem cobrança' : 'Checkout com pagamento pendente'
      const who = o.customer_details ?? {}
      const name = who.name || who.email || 'alguém'
      const bought = planOf(o.metadata ?? {})
      // A top-up of the AI included: no Tucano to create, a balance to add to (notify.js asks the provisioner).
      if (o.metadata?.kind === 'recharge') {
        const slug = String(o.metadata.slug || '')
        const usd = Number(o.metadata.credit_usd)
        return {
          subject: `${test}${paid ? 'Recarga' : failed ? 'Recarga falhou' : 'Recarga pendente'}: ${money(o.amount_total, o.currency)} de ${slug || name}`,
          text: [
            `${who.name || '—'} <${who.email || '—'}>`,
            `Tucano: ${slug || '—'} · US$ ${Number.isFinite(usd) ? usd : '—'} de IA`,
            `Status: ${o.payment_status || '—'}`,
            `No Stripe: ${dashboard('payments', o.payment_intent || o.id, live)}`,
            '',
            paid ? `Falta: somar o saldo (porteiro credit ${slug} ${usd} --ref ${o.id}).` : 'Nada a somar ainda.',
          ].join('\n'),
          replyTo: who.email || undefined,
          ...(live && paid && slug && usd > 0 ? { credit: { slug, usd, ref: o.id } } : {}),
        }
      }
      return {
        subject: `${test}${label}: ${money(o.amount_total, o.currency)} de ${name}`,
        text: [
          `${who.name || '—'} <${who.email || '—'}>`,
          `Valor: ${money(o.amount_total, o.currency)}${o.mode === 'subscription' ? ' (assinatura)' : ''}`,
          `Plano: ${planLabel(bought)}`,
          `Status: ${o.payment_status || '—'}`,
          `Cliente: ${o.customer || '—'}`,
          `No Stripe: ${o.customer ? dashboard('customers', o.customer, live) : dashboard('payments', o.payment_intent || o.id, live)}`,
          '',
          paid ? 'Falta: criar o Tucano dele (tucano-ctl create) e mandar as boas-vindas.'
            : exempt ? 'Confira as condições da isenção no Stripe.'
            : failed ? 'O pagamento falhou. Confira a sessão no Stripe.'
            : 'Aguarde a confirmação do pagamento no Stripe.',
        ].join('\n'),
        replyTo: who.email || undefined,
        ...(live && paid && o.mode === 'subscription' ? {
          provision: {
            customerId: o.customer || o.id,
            email: who.email || '',
            name: who.name || '',
            lang: String(o.currency || '').toLowerCase() === 'brl' ? 'pt' : 'en',
            ...bought,
          },
        } : {}),
      }
    }
    case 'invoice.payment_failed':
      return {
        subject: `${test}Pagamento falhou: ${money(o.amount_due, o.currency)} de ${o.customer_name || o.customer_email || o.customer}`,
        text: [
          `${o.customer_name || '—'} <${o.customer_email || '—'}>`,
          `Valor: ${money(o.amount_due, o.currency)} · tentativa ${o.attempt_count ?? '?'}`,
          o.next_payment_attempt ? `Próxima tentativa do Stripe: ${new Date(o.next_payment_attempt * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC` : 'Sem nova tentativa marcada.',
          `No Stripe: ${o.customer ? dashboard('customers', o.customer, live) : '—'}`,
        ].join('\n'),
        replyTo: o.customer_email || undefined,
      }
    case 'customer.subscription.deleted':
      return {
        subject: `${test}Assinatura cancelada: ${o.customer}`,
        text: [
          `Cliente: ${o.customer}`,
          `Motivo: ${o.cancellation_details?.reason || '—'}${o.cancellation_details?.feedback ? ` (${o.cancellation_details.feedback})` : ''}`,
          o.cancellation_details?.comment ? `Comentário: ${o.cancellation_details.comment}` : '',
          `No Stripe: ${dashboard('customers', o.customer, live)}`,
          '',
          'Falta: decidir o que fazer com o Tucano dele (tucano-ctl remove guarda os dados).',
        ].filter(Boolean).join('\n'),
      }
    default:
      return null
  }
}

export async function stripe(request, env) {
  if (request.method !== 'POST') return new Response('POST', { status: 405 })
  const body = await request.text()
  if (body.length > 256 * 1024) return new Response('too large', { status: 413 })
  if (!(await signed(body, request.headers.get('stripe-signature'), env.STRIPE_WEBHOOK_SECRET))) return new Response('signature', { status: 400 })
  let event
  try {
    event = JSON.parse(body)
  } catch {
    return new Response('json', { status: 400 })
  }
  const note = describe(event)
  if (!note) return new Response('ok')
  if (typeof event.id !== 'string' || !event.id) return new Response('event id', { status: 400 })
  if (!env.STRIPE_ALERTS) return new Response('delivery unavailable', { status: 503 })
  const uid = `stripe-${event.id}`
  const outbox = env.STRIPE_ALERTS.get(env.STRIPE_ALERTS.idFromName(uid))
  return outbox.fetch('https://alerts.internal/', { method: 'POST', body: JSON.stringify({ ...note, uid }) })
}
