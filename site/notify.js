// Telling the owner something happened: an email (Resend) and a push on the phone (Grafana IRM, a
// "formatted webhook" integration whose escalation notifies the owner's app). Each one is optional,
// on when its secrets are set:
//   npx wrangler secret put RESEND_API_KEY   the Resend key (sends as contato@tucano.sh)
//   npx wrangler secret put LEADS_TO         who gets the emails
//   npx wrangler secret put PHONE_HOOK       the IRM integration's URL
// Leads already have their own record. Stripe alerts track each channel until it accepts.
import { addPlace } from './tucanos.js'

export async function email(env, { to, subject, text, replyTo, uid }) {
  const dest = to || env.LEADS_TO
  if (!env.RESEND_API_KEY || !dest) return false
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(10_000),
      headers: { ...(uid?.startsWith('stripe-') ? { 'Idempotency-Key': uid } : {}), authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: 'Tucano <contato@tucano.sh>', to: [dest], ...(replyTo ? { reply_to: replyTo } : {}), subject, text }),
    })
    if (!r.ok) console.error('email:', r.status, (await r.text()).slice(0, 200))
    return r.ok
  } catch (e) {
    console.error('email:', e instanceof Error ? e.message : e)
    return false
  }
}

const PORTAL_URL = 'https://billing.stripe.com/p/login/bJeaEYbTC7NT8whb7B6g800'

// How the owner gets in. A Tucano that signs in with the Tucano account (the provisioner says signIn:
// 'email'): their email, a code, no link that runs out. Before that: the one-time link.
function wayIn({ url, pairLink, signIn, email }, en) {
  if (signIn === 'email' && email)
    return en
      ? ['Sign in there with this email: ' + email, 'We send you a code, no password. It works in your browser, the desktop app and your phone. New device, or cleared your browser? Just sign in again with the same email.']
      : ['Entre lá com este e-mail: ' + email, 'A gente manda um código, sem senha. Funciona no navegador, no app do computador e no celular. Trocou de aparelho ou limpou o navegador? É só entrar de novo com o mesmo e-mail.']
  return en
    ? ['Sign in with this one-time link (valid for 7 days, works in your browser, desktop app or phone):', pairLink || url]
    : ['Entre usando este link único (válido por 7 dias, funciona no navegador, no app do computador ou no celular):', pairLink || url]
}

function welcomeMail({ name, url, pairLink, lang, plan, ai, signIn, email }) {
  const first = String(name || '').trim().split(/\s+/)[0]
  const hi = first ? (lang === 'en' ? `Hi ${first},` : `Oi ${first},`) : (lang === 'en' ? 'Hi,' : 'Oi,')
  const byEmail = signIn === 'email' && !!email
  if (lang === 'en') {
    return {
      subject: 'Your Tucano Pro is ready',
      text: [
        hi,
        '',
        'Your Tucano Pro server is live and ready to use:',
        `Address: ${url}`,
        '',
        ...wayIn({ url, pairLink, signIn, email }, true),
        '',
        ...(ai ? ['The AI is already on: no account or key to plug in.', ''] : []),
        ...(plan === 'team' ? [byEmail ? 'To bring the team in: in People, invite each person by their email. Everyone signs in with their own.' : 'To bring the team in, invite each person from the app: everyone signs in as themselves.', ''] : []),
        `Manage or cancel your subscription anytime: ${PORTAL_URL}`,
        'Remember: you have 7 days to cancel for a full refund. Just reply to this email if you need anything.',
        '',
        '— Eduardo · Tucano',
      ].join('\n'),
    }
  }
  return {
    subject: 'Seu Tucano Pro está pronto',
    text: [
      hi,
      '',
      'O seu servidor do Tucano Pro já está no ar e pronto pra usar:',
      `Endereço: ${url}`,
      '',
      ...wayIn({ url, pairLink, signIn, email }, false),
      '',
      ...(ai ? ['A IA já vem ligada: não precisa conectar conta nem chave nenhuma.', ''] : []),
      ...(plan === 'team' ? [byEmail ? 'Pra trazer o time: em Pessoas, chame cada pessoa pelo e-mail dela. Cada uma entra com o próprio.' : 'Pra trazer o time, convide cada pessoa pelo app: cada uma entra com o próprio acesso.', ''] : []),
      `Gerenciar ou cancelar assinatura quando quiser: ${PORTAL_URL}`,
      'Lembrando: você tem 7 dias pra desistir com reembolso total. Qualquer coisa, é só responder este e-mail.',
      '',
      '— Eduardo · Tucano',
    ].join('\n'),
  }
}

// A top-up: the provisioner adds it to the Tucano's balance on the porteiro (the same purchase twice adds once).
async function runCredit(env, c) {
  const base = String(env.PROVISION_URL || '').replace(/\/+$/, '')
  if (!base || !env.PROVISION_SECRET) return null
  try {
    const r = await fetch(`${base}/credit`, {
      method: 'POST',
      signal: AbortSignal.timeout(30_000),
      headers: { authorization: `Bearer ${env.PROVISION_SECRET}`, 'content-type': 'application/json' },
      body: JSON.stringify(c),
    })
    const out = await r.json().catch(() => ({}))
    if (!r.ok || !out.ok) return { ok: false, error: out.error || `http_${r.status}` }
    return { ok: true, balance: out.balance }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'network_error' }
  }
}

async function runProvision(env, p) {
  const base = String(env.PROVISION_URL || '').replace(/\/+$/, '')
  if (!base || !env.PROVISION_SECRET) return null
  try {
    const r = await fetch(`${base}/provision`, {
      method: 'POST',
      signal: AbortSignal.timeout(120_000),
      headers: { authorization: `Bearer ${env.PROVISION_SECRET}`, 'content-type': 'application/json' },
      body: JSON.stringify(p),
    })
    const out = await r.json().catch(() => ({}))
    if (!r.ok || !out.ok) return { ok: false, error: out.error || `http_${r.status}` }
    return { ok: true, slug: out.slug, url: out.url, pairLink: out.pairLink || out.url, alreadyExisted: !!out.alreadyExisted, ...(out.signIn === 'email' && out.email ? { signIn: 'email', email: String(out.email) } : {}) }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'network_error' }
  }
}

// One alert per thing (uid), so the same thing twice is one notification.
export async function phone(env, { uid, title, message }) {
  if (!env.PHONE_HOOK) return false
  try {
    const r = await fetch(env.PHONE_HOOK, {
      signal: AbortSignal.timeout(10_000),
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ alert_uid: uid, title, message, state: 'alerting' }),
    })
    if (!r.ok) console.error('phone:', r.status, (await r.text()).slice(0, 200))
    return r.ok
  } catch (e) {
    console.error('phone:', e instanceof Error ? e.message : e)
    return false
  }
}

export async function tell(env, note) {
  return Promise.all([email(env, note), phone(env, { uid: note.uid, title: note.subject, message: note.text })])
}

// One Durable Object per Stripe event. Keep the note only while delivery is pending.
// Overlapping retries and the alarm share one delivery attempt, including after hibernation.
export class StripeAlert {
  constructor(ctx, env) {
    this.storage = ctx.storage
    this.env = env
  }

  async fetch(request) {
    const ok = await this.attempt(await request.json())
    return new Response(ok ? 'ok' : 'delivery pending', { status: ok ? 200 : 503 })
  }

  async alarm() {
    await this.attempt()
  }

  attempt(note) {
    this.active ??= this.deliver(note).finally(() => { this.active = null })
    return this.active
  }

  async deliver(note) {
    const saved = await this.storage.get('delivery')
    if (saved?.done) {
      if (!note) {
        if (Date.now() >= saved.until) await this.storage.delete('delivery')
        else await this.storage.setAlarm(saved.until)
      }
      return true
    }
    if (!saved && !note) return false
    const entry = saved ?? { note, attempts: 0, pending: [] }
    if (!entry.credited && entry.note?.credit && this.env.PROVISION_URL && this.env.PROVISION_SECRET) {
      const c = entry.note.credit
      const res = await runCredit(this.env, c)
      if (res) {
        entry.credited = res
        entry.note = {
          ...entry.note,
          text: entry.note.text.replace(/Falta: somar o saldo .*$/m, res.ok ? `Saldo somado automaticamente: US$ ${res.balance ?? '?'} agora.` : `Somar o saldo falhou (${res.error}): rode porteiro credit ${c.slug} ${c.usd} --ref ${c.ref}.`),
        }
        await this.storage.put('delivery', entry)
      }
    }
    if (!entry.provisioned && entry.note?.provision && this.env.PROVISION_URL && this.env.PROVISION_SECRET) {
      const p = entry.note.provision
      const res = await runProvision(this.env, p)
      if (res?.ok) {
        let welcomed = false
        if (p.email && this.env.RESEND_API_KEY) {
          const w = welcomeMail({ name: p.name, url: res.url, pairLink: res.pairLink, lang: p.lang, plan: p.plan, ai: p.ai, signIn: res.signIn, email: res.email })
          welcomed = await email(this.env, { to: p.email, subject: w.subject, text: w.text, replyTo: this.env.LEADS_TO || 'contato@tucano.sh', uid: `${entry.note.uid}-welcome` })
        }
        // Bought: it shows in "Your Tucanos" from the owner's first sign-in on.
        if (res.signIn === 'email') await addPlace(this.env, res.email, res.url)
        entry.provisioned = { ok: true, url: res.url, slug: res.slug, welcomed }
        entry.note = {
          ...entry.note,
          subject: `Provisionado (${res.slug}): ${entry.note.subject}`,
          text: entry.note.text.replace(
            'Falta: criar o Tucano dele (tucano-ctl create) e mandar as boas-vindas.',
            `Provisionado automaticamente: ${res.url}\nBoas-vindas por e-mail: ${welcomed ? 'enviado' : 'não enviado (mandar manualmente)'}.`
          ),
        }
      } else if (res) {
        entry.provisioned = { ok: false, error: res.error }
        entry.note = {
          ...entry.note,
          text: `${entry.note.text}\nAuto-provisionamento falhou (${res.error}): rode manualmente.`,
        }
      }
      await this.storage.put('delivery', entry)
    }
    if (!entry.pending.length) {
      if (this.env.LEADS_TO && this.env.RESEND_API_KEY) entry.pending.push('mail')
      if (this.env.PHONE_HOOK) entry.pending.push('phone')
    }
    // Schedule first, so an interrupted network call always gets another chance.
    await this.storage.setAlarm(Date.now() + Math.min(3_600_000, 60_000 * 2 ** entry.attempts++))
    await this.storage.put('delivery', entry)
    if (!entry.pending.length) return false
    for (const channel of [...entry.pending]) {
      const { uid, subject, text } = entry.note
      const ok = channel === 'mail'
        ? await email(this.env, entry.note)
        : await phone(this.env, { uid, title: subject, message: text })
      if (!ok) continue
      entry.pending = entry.pending.filter((v) => v !== channel)
      if (entry.pending.length) await this.storage.put('delivery', entry)
      else {
        const until = Date.now() + 30 * 86_400_000
        await this.storage.put('delivery', { done: true, until })
        await this.storage.setAlarm(until)
      }
    }
    return entry.pending.length === 0
  }
}
