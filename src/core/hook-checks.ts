// What a call from outside carries, read from its headers and its body as they arrived (the raw
// bytes: a signature is over exactly those). Which service sent it, whether its signature is right,
// and the id it gives each delivery, so a service sending the same one twice fires the routine once.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import type { HookCheck, HookService } from '../shared/types'

export type Headers = Record<string, string> // names in lower case

// A signature older (or newer) than this is refused: a call recorded and sent again later doesn't fire.
export const TOLERANCE_S = 5 * 60

export const SERVICE_NAMES: Record<HookService, string> = { github: 'GitHub', stripe: 'Stripe', linear: 'Linear', standard: 'Standard Webhooks' }

// Each service by the signature header it sends: GitHub's, Stripe's, Linear's, or the Standard Webhooks one.
export function serviceOf(h: Headers): HookService | undefined {
  if (h['x-hub-signature-256'] || h['x-github-event']) return 'github'
  if (h['stripe-signature']) return 'stripe'
  if (h['linear-signature'] || h['linear-delivery']) return 'linear'
  if (h['webhook-signature'] || h['svix-signature']) return 'standard'
  return undefined
}

// "GitHub · push", "Stripe · invoice.paid", "Linear · Issue create": what the routine and the agent see
// as where it came from.
export function sourceOf(h: Headers, raw: Buffer): string | undefined {
  const s = serviceOf(h)
  if (!s) return undefined
  const event =
    s === 'github'
      ? h['x-github-event']
      : s === 'stripe'
        ? jsonField(raw, 'type')
        : s === 'linear'
          ? [jsonField(raw, 'type') ?? h['linear-event'], jsonField(raw, 'action')].filter(Boolean).join(' ') || undefined
          : jsonField(raw, 'type') ?? jsonField(raw, 'event')
  return event ? `${SERVICE_NAMES[s]} · ${event.slice(0, 60)}` : SERVICE_NAMES[s]
}

// The ids a service gives one delivery, the same when it sends it again. Empty: none to go by. Any one
// already seen makes it a duplicate. GitHub's and Linear's own ids are headers their signatures don't
// cover, so for a routine checked by either signature the signed body counts as well.
export function deliveriesOf(h: Headers, raw: Buffer, check: HookCheck): string[] {
  const pick = (k: string, v: string | undefined): string | undefined => (v && v.length <= 200 ? `${k}:${v}` : undefined)
  const bodyHash = (): string => createHash('sha256').update(raw).digest('hex')
  switch (check) {
    case 'github':
      return [pick('github', h['x-github-delivery']), `github-body:${bodyHash()}`].filter((d): d is string => !!d)
    case 'linear':
      return [pick('linear', h['linear-delivery']), `linear-body:${bodyHash()}`].filter((d): d is string => !!d)
    case 'stripe':
      return [pick('stripe', jsonField(raw, 'id')) ?? `stripe-body:${bodyHash()}`]
    case 'standard':
      return [pick('standard', h['webhook-id'] ?? h['svix-id'])].filter((d): d is string => !!d)
    case 'bearer':
      return [
        pick('key', h['idempotency-key']),
        pick('github', h['x-github-delivery']),
        pick('linear', h['linear-delivery']),
        pick('standard', h['webhook-id'] ?? h['svix-id'])
      ].filter((d): d is string => !!d)
  }
}

function jsonValue(raw: Buffer, key: string): unknown {
  if (raw.length > 70_000) return undefined
  try {
    return (JSON.parse(raw.toString('utf8')) as Record<string, unknown>)[key]
  } catch {
    return undefined
  }
}

function jsonField(raw: Buffer, key: string): string | undefined {
  const v = jsonValue(raw, key)
  return typeof v === 'string' ? v : undefined
}

const same = (a: Buffer, b: Buffer): boolean => a.length === b.length && timingSafeEqual(a, b)
const hmac = (key: string | Buffer, data: Buffer | string): Buffer => createHmac('sha256', key).update(data).digest()

// GitHub: X-Hub-Signature-256 = "sha256=" + the hex HMAC-SHA256 of the raw body with the webhook's secret.
// GitHub signs no time, so there's no window to check here: a delivery sent again is stopped by its
// ids instead (deliveriesOf).
export function githubOk(secret: string, raw: Buffer, header: string | undefined): boolean {
  const m = /^sha256=([0-9a-f]{64})$/i.exec(header?.trim() ?? '')
  return !!m && same(Buffer.from(m[1]!.toLowerCase(), 'hex'), hmac(secret, raw))
}

// Stripe: Stripe-Signature = "t=<seconds>,v1=<hex>[,v1=…]", the HMAC-SHA256 of "<t>.<raw body>" with
// the endpoint's secret (whsec_…, used as it is). Any v1 that matches counts; t must be within 5 minutes.
export function stripeOk(secret: string, raw: Buffer, header: string | undefined, nowMs: number): boolean {
  const parts = (header ?? '').split(',').map((p) => p.trim().split('='))
  const t = parts.find(([k]) => k === 't')?.[1]
  const sigs = parts.filter(([k, v]) => k === 'v1' && /^[0-9a-f]{64}$/i.test(v ?? '')).map(([, v]) => Buffer.from(v!, 'hex'))
  if (!t || !/^\d{1,12}$/.test(t) || !sigs.length) return false
  if (Math.abs(nowMs / 1000 - Number(t)) > TOLERANCE_S) return false
  const want = hmac(secret, Buffer.concat([Buffer.from(`${t}.`), raw]))
  return sigs.some((s) => same(s, want))
}

// Linear: Linear-Signature = the hex HMAC-SHA256 of the raw body with the webhook's signing secret, no
// prefix. Its time is the body's webhookTimestamp (ms), which the signature covers; the Linear-Timestamp
// header isn't signed, so it doesn't count. Linear suggests a minute; the same 5 minutes as the others
// here, since the same body sent again within 24 h fires once anyway (deliveriesOf).
export function linearOk(secret: string, raw: Buffer, header: string | undefined, nowMs: number): boolean {
  const m = /^\s*([0-9a-f]{64})\s*$/i.exec(header ?? '')
  if (!m || !same(Buffer.from(m[1]!.toLowerCase(), 'hex'), hmac(secret.trim(), raw))) return false
  const t = jsonValue(raw, 'webhookTimestamp')
  return typeof t === 'number' && Number.isFinite(t) && Math.abs(nowMs - t) <= TOLERANCE_S * 1000
}

// Standard Webhooks: webhook-signature = "v1,<base64>" (several, space-separated), the HMAC-SHA256 of
// "<webhook-id>.<webhook-timestamp>.<raw body>" with the secret's bytes (the base64 after "whsec_").
// The svix- headers are the same thing under another name.
export function standardOk(secret: string, raw: Buffer, h: Headers, nowMs: number): boolean {
  const id = h['webhook-id'] ?? h['svix-id']
  const ts = h['webhook-timestamp'] ?? h['svix-timestamp']
  const header = h['webhook-signature'] ?? h['svix-signature']
  if (!id || !ts || !header || !/^\d{1,12}$/.test(ts)) return false
  if (Math.abs(nowMs / 1000 - Number(ts)) > TOLERANCE_S) return false
  const key = Buffer.from(secret.trim().replace(/^whsec_/, ''), 'base64')
  if (!key.length) return false
  const want = hmac(key, Buffer.concat([Buffer.from(`${id}.${ts}.`), raw]))
  return header
    .split(' ')
    .map((s) => s.trim().split(','))
    .some(([v, sig]) => v === 'v1' && !!sig && same(Buffer.from(sig, 'base64'), want))
}

// A password in the header: Authorization: Bearer <secret>, for an automation tool or a script.
export function bearerOk(secret: string, h: Headers): boolean {
  const m = /^Bearer\s+(.+)$/i.exec(h['authorization']?.trim() ?? '')
  return !!m && same(hmac('bearer', m[1]!.trim()), hmac('bearer', secret)) // the same length either way
}

export function signatureOk(check: HookCheck, secret: string, raw: Buffer, h: Headers, nowMs: number): boolean {
  switch (check) {
    case 'github':
      return githubOk(secret, raw, h['x-hub-signature-256'])
    case 'stripe':
      return stripeOk(secret, raw, h['stripe-signature'], nowMs)
    case 'linear':
      return linearOk(secret, raw, h['linear-signature'], nowMs)
    case 'standard':
      return standardOk(secret, raw, h, nowMs)
    case 'bearer':
      return bearerOk(secret, h)
  }
}

// The headers as they're kept and passed on: names in lower case, one value each, nothing huge.
export function cleanHeaders(input: Record<string, string | string[] | undefined>): Headers {
  const out: Headers = {}
  let n = 0
  for (const [k, v] of Object.entries(input)) {
    if (v === undefined || n >= 80) continue
    const value = Array.isArray(v) ? v.join(', ') : v
    out[k.toLowerCase()] = value.slice(0, 4_000)
    n++
  }
  return out
}
