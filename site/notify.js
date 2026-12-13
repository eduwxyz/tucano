// Telling the owner something happened: an email (Resend) and a push on the phone (Grafana IRM, a
// "formatted webhook" integration whose escalation notifies the owner's app). Each one is optional,
// on when its secrets are set:
//   npx wrangler secret put RESEND_API_KEY   the Resend key (sends as contato@tucano.sh)
//   npx wrangler secret put LEADS_TO         who gets the emails
//   npx wrangler secret put PHONE_HOOK       the IRM integration's URL
// Leads already have their own record. Stripe alerts track each channel until it accepts.

export async function email(env, { subject, text, replyTo, uid }) {
  if (!env.RESEND_API_KEY || !env.LEADS_TO) return false
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(10_000),
      headers: { ...(uid?.startsWith('stripe-') ? { 'Idempotency-Key': uid } : {}), authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: 'Tucano <contato@tucano.sh>', to: [env.LEADS_TO], ...(replyTo ? { reply_to: replyTo } : {}), subject, text }),
    })
    if (!r.ok) console.error('email:', r.status, (await r.text()).slice(0, 200))
    return r.ok
  } catch (e) {
    console.error('email:', e instanceof Error ? e.message : e)
    return false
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
