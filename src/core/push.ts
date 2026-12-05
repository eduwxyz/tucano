// Notifications to the Tucano apps on a closed iPhone or Apple Watch, through the push relay at
// tucano.sh (site/push.js), which alone holds the app's push key: each device gave this Tucano a handle
// (its Apple token, sealed by the relay), kept on its device key, so it goes when the device is
// disconnected. What a phone gets is what the desktop's notification says: a title and a line; a watch
// also gets a category and the ids its screens open (NotifyMeta). TUCANO_PUSH_URL points at another
// relay, or `off` turns it off.
import { LIGAR_CONTA, type Approval } from '../shared/types'
import { COFRE } from '../shared/vault'
import type { NotifyMeta } from '../shared/watch'

export interface PushTarget {
  hash: string // the device key's
  handle: string
  tag?: string // the app's name for this Tucano, so a tap opens the right one
}

export interface PushNote {
  title: string
  body: string
  conversationId?: string
  threadId?: string
  kind?: string
  // An approval the phone may answer from the notification itself (Aprovar / Recusar, on the iPhone and
  // on a watch that mirrors it): set only when buttonsFor says so. The phone answers at /api/approvals/<id>.
  approvalId?: string
  // For the Apple Watch app: the notification's category (its buttons) and the ids it opens.
  watch?: { category: WatchCategory; meta: NotifyMeta }
}

// APPROVE: Refuse and Approve on the notification (a normal approval only). OPEN: risk, a key or an account:
// it opens the app. ASK: Reply. DONE: a finished piece of work. SKILL: a skill an agent proposed.
export type WatchCategory = 'APPROVE' | 'OPEN' | 'ASK' | 'DONE' | 'SKILL'

// The category a note's meta asks for on the watch, or none (a note the watch has nothing to do with).
export function watchCategory(meta: NotifyMeta): WatchCategory | undefined {
  if (meta.skillId) return 'SKILL'
  if (meta.approvalId) return meta.kind && meta.kind !== 'normal' ? 'OPEN' : 'APPROVE'
  if (meta.messageId) return 'ASK'
  if (meta.agentId) return 'DONE'
  return undefined
}

// Whether an approval can be answered with a button on a notification: the same ones the app's card
// answers with one tap. A key or a login is pasted in the app, an account is connected there, and a
// high-risk command is looked at before it runs: those open the app instead.
export const buttonsFor = (a: Pick<Approval, 'connectorId' | 'tool' | 'highRisk' | 'state'>): boolean => a.state === 'pending' && a.connectorId !== COFRE && a.tool !== LIGAR_CONTA && !a.highRisk

export const PUSH_URL = 'https://tucano.sh/api/push'

export class Push {
  constructor(
    private deps: {
      url: string | undefined // the relay; undefined: off
      targets: (to: string[] | undefined) => PushTarget[] // the phones of these people (unset: everyone's)
      gone: (hash: string) => void // Apple no longer knows that phone: forget its handle
      fetch?: typeof fetch
    }
  ) {}

  get on(): boolean {
    return !!this.deps.url
  }

  // Fire and forget: a relay that's down only means no push this time.
  send(note: PushNote, to: string[] | undefined): Promise<void> {
    const url = this.deps.url
    if (!url) return Promise.resolve()
    const all = this.deps.targets(to)
    if (!all.length) return Promise.resolve()
    const chunks: PushTarget[][] = []
    for (let i = 0; i < all.length; i += 20) chunks.push(all.slice(i, i + 20))
    return Promise.all(
      chunks.map(async (chunk) => {
        try {
          const r = await (this.deps.fetch ?? fetch)(`${url}/send`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ ...note, targets: chunk.map((t) => ({ handle: t.handle, ...(t.tag ? { tag: t.tag } : {}) })) }),
            signal: AbortSignal.timeout(15_000)
          })
          if (!r.ok) return console.error('[push]', r.status)
          const { gone } = (await r.json()) as { gone?: unknown }
          if (Array.isArray(gone)) for (const t of chunk) if (gone.includes(t.handle)) this.deps.gone(t.hash)
        } catch (e) {
          console.error('[push]', e instanceof Error ? e.message : e)
        }
      })
    ).then(() => undefined)
  }
}

// The relay from the environment: the default, another one, or none.
export function pushUrl(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const v = env['TUCANO_PUSH_URL']?.trim()
  if (v === 'off' || v === '0') return undefined
  return (v || PUSH_URL).replace(/\/+$/, '')
}

// A device's Apple token sealed by the relay into the handle this Tucano keeps: what an app does for itself
// (the iPhone's), done here for one that hands the server its token (the Apple Watch's). Undefined: the
// relay is off, down, or refused the token.
export async function sealToken(url: string | undefined, token: string, env: 'production' | 'sandbox', app: 'watch', fetcher: typeof fetch = fetch): Promise<string | undefined> {
  if (!url) return undefined
  try {
    const r = await fetcher(`${url}/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token, env, app }), signal: AbortSignal.timeout(15_000) })
    if (!r.ok) return undefined
    const { handle } = (await r.json()) as { handle?: unknown }
    return typeof handle === 'string' && handle ? handle : undefined
  } catch {
    return undefined
  }
}
