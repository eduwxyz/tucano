// "Receber de fora": a webhook routine that takes calls from the internet, which its person turns on
// (nothing changes for a routine where they don't). On a server with an https address the call comes
// straight to it (src/server: /gatilho/<id>); on a desktop, through the relay on tucano.sh
// (hook-relay.ts). Either way it lands here, with the body's bytes as they arrived, and goes through
// the same checks before the routine runs:
//   - the address: its own long random id, never the local token, and off at once when turned off;
//   - about 30 calls a minute; a flood pauses the address by itself, and its person is told;
//   - a secret, always: until its person says where the calls come from and saves one (GitHub's,
//     Stripe's, Linear's or a Standard Webhooks signature, or a password in the header for Zapier, n8n or a
//     script), the address takes no call at all, and a call without the right one is refused;
//   - the same delivery id (or, from GitHub or Linear, the same signed body) within 24 h fires once.
// What the call carries reaches the agent as an event from outside (runs.ts marks the reply as having
// read something from outside, so sending, paying or publishing after it asks first).
import { randomBytes } from 'node:crypto'
import { L } from '../shared/lang'
import type { HookCheck, HookOutside, HookService, Routine, RoutineCall, RoutineCalls } from '../shared/types'
import type { Db } from './db'
import { deliveriesOf, serviceOf, signatureOk, sourceOf, type Headers } from './hook-checks'
import { newCreds, RelayLink, unregisterRelay, type RelayCall, type RelayCreds, type RelayLinkOptions } from './hook-relay'
import { MAX_EVENT_CHARS } from './routines'
import type { RoutineEvent } from './runs'
import type { Secrets } from './secrets'

export const MAX_BODY = 64 * 1024
export const PER_MINUTE = Math.max(1, Math.floor(Number(process.env['TUCANO_HOOKS_PER_MINUTE'])) || 30)
export const FLOOD = PER_MINUTE * 2 // calls turned away in FLOOD_MS: the address pauses itself
const FLOOD_MS = 10 * 60_000
const DEDUPE_MS = 24 * 3_600_000
const KEEP = 50
const RELAY_KEY = 'hooks:relay' // every relay address's keys, by id (also the ones still to be removed from the relay)
const secretKey = (routineId: string): string => `routine:${routineId}:hook-secret`

export interface Reply {
  status: number
  text: string
}

export interface OutsideDeps {
  db: Db
  secrets: Pick<Secrets, 'get' | 'set' | 'getJson' | 'setJson'>
  routines: { fromOutside(id: string, event: RoutineEvent): 'ok' | 'off' | 'paused' | 'busy' }
  save: (r: Routine) => void // stored, and the screens told
  notify?: (r: Routine, text: string) => void // its person: the address paused itself
  server?: string // this server's https address; unset: the relay
  relay: string // the relay's base (hook-relay.ts relayBase)
  link?: (o: RelayLinkOptions) => Pick<RelayLink, 'start' | 'stop' | 'online'>
  fetch?: typeof fetch
  now?: () => number
}

type Call = { headers: Headers; body: Buffer; ip?: string; at?: number; late?: boolean; relayId?: string }

export class OutsideHooks {
  private links = new Map<string, Pick<RelayLink, 'start' | 'stop' | 'online'>>()
  private recent = new Map<string, number[]>() // by address: when each call came, the last minute
  private turnedAway = new Map<string, number[]>() // by address: calls over the limit, the last FLOOD_MS
  private loggedLimit = new Map<string, number>()
  private syncing: Promise<void> = Promise.resolve()
  private creds?: Record<string, RelayCreds> // RELAY_KEY, read once
  private offRelay = new Set<string>() // paused addresses already taken off the relay
  private stopped = false

  constructor(private deps: OutsideDeps) {}

  private now(): number {
    return this.deps.now?.() ?? Date.now()
  }

  private via(): HookOutside['via'] {
    return this.deps.server ? 'server' : 'relay'
  }

  private urlOf(id: string, via: HookOutside['via']): string {
    return via === 'server' ? `${this.deps.server}/gatilho/${id}` : `${this.deps.relay}/api/gatilho/${id}`
  }

  private byAddress(id: string): (Routine & { trigger: { kind: 'webhook'; token: string; outside: HookOutside } }) | undefined {
    return this.deps.db.routines().find((r) => r.trigger?.kind === 'webhook' && r.trigger.outside?.id === id) as ReturnType<OutsideHooks['byAddress']>
  }

  private webhook(routineId: string): Routine & { trigger: { kind: 'webhook'; token: string; outside?: HookOutside } } {
    const r = this.deps.db.routine(routineId)
    if (r?.trigger?.kind !== 'webhook') throw new Error(L('core.hooksOutside.thatRoutineIsntStartedBy'))
    return r as ReturnType<OutsideHooks['webhook']>
  }

  private setOutside(r: Routine & { trigger: { kind: 'webhook'; token: string } }, outside: HookOutside | undefined): Routine {
    const next: Routine = { ...r, trigger: { kind: 'webhook', token: r.trigger.token, ...(outside ? { outside } : {}) } }
    this.deps.save(next)
    return next
  }

  private async newAddress(): Promise<{ id: string; via: HookOutside['via'] }> {
    const id = randomBytes(18).toString('base64url') // 144 bits
    const via = this.via()
    if (via === 'relay') {
      await this.editCreds((all) => ({ ...all, [id]: newCreds() }))
      this.offRelay.add(id) // not on the relay until it has a secret
    }
    return { id, via }
  }

  private async allCreds(): Promise<Record<string, RelayCreds>> {
    this.creds ??= (await this.deps.secrets.getJson<Record<string, RelayCreds>>(RELAY_KEY)) ?? {}
    return this.creds
  }

  private async editCreds(change: (all: Record<string, RelayCreds>) => Record<string, RelayCreds>): Promise<void> {
    const next = change(await this.allCreds())
    await this.deps.secrets.setJson(RELAY_KEY, next)
    this.creds = next
  }

  // On: the routine gets its address (or the one that paused itself takes calls again). Off: the address
  // dies right away, with its secret; turned on again later, it's a new one. `service`: where its person
  // said the calls come from, for a secret that service gives (Stripe's, Linear's, a Standard Webhooks one) and
  // that is pasted after the address is made.
  async turn(routineId: string, on: boolean, service?: HookService): Promise<Routine> {
    const r = this.webhook(routineId)
    const o = r.trigger.outside
    let saved: Routine
    if (!on) {
      saved = o ? this.setOutside(r, undefined) : r
      await this.deps.secrets.set(secretKey(r.id), undefined)
      this.deps.db.forgetRoutineCalls(r.id)
    } else if (o) saved = o.pausedAt || (service && service !== o.service) ? this.setOutside(r, { ...o, pausedAt: undefined, ...(service ? { service } : {}) }) : r
    else {
      const { id, via } = await this.newAddress()
      saved = this.setOutside(r, { id, url: this.urlOf(id, via), via, ...(service ? { service } : {}) })
    }
    if (o?.pausedAt) {
      this.turnedAway.delete(o.id)
      this.recent.delete(o.id)
    }
    await this.sync()
    return saved
  }

  // "Trocar endereço": a new one, and the old one stops at once. The signature's secret stays: it's the service's.
  async change(routineId: string): Promise<Routine> {
    const r = this.webhook(routineId)
    const o = r.trigger.outside
    if (!o) throw new Error(L('core.hooksOutside.turnOnReceiveFromOutside'))
    const { id, via } = await this.newAddress()
    const saved = this.setOutside(r, { ...o, id, url: this.urlOf(id, via), via, pausedAt: undefined })
    await this.sync()
    return saved
  }

  // The secret a call must carry: a service's signing secret, or one made here and returned once to
  // be copied (a password in the header; GitHub's, which its person makes up anyway). null: none any
  // more, and the address takes no call until another is saved.
  async setSecret(routineId: string, check: HookCheck | null, secret?: string): Promise<{ secret?: string; routine: Routine }> {
    const r = this.webhook(routineId)
    const o = r.trigger.outside
    if (!o) throw new Error(L('core.hooksOutside.turnOnReceiveFromOutside'))
    if (check === null) {
      await this.deps.secrets.set(secretKey(r.id), undefined)
      const routine = this.setOutside(r, { ...o, check: undefined })
      await this.sync()
      return { routine }
    }
    const made = !secret?.trim() && (check === 'bearer' || check === 'github')
    const value = made ? randomBytes(24).toString('base64url') : secret?.trim() ?? ''
    if (!value) throw new Error(L('core.hooksOutside.pasteTheSecret'))
    if (check === 'standard' && !/^(whsec_)?[A-Za-z0-9+/=]{8,}$/.test(value)) throw new Error(L('core.hooksOutside.thatSecretDoesntLookRight'))
    if (check === 'linear' && !/^\S{8,}$/.test(value)) throw new Error(L('core.hooksOutside.thatSecretDoesntLookRight'))
    await this.deps.secrets.set(secretKey(r.id), value)
    const routine = this.setOutside(r, { ...o, check })
    await this.sync()
    return { routine, ...(made ? { secret: value } : {}) }
  }

  // A routine deleted: its signature's secret goes; its address goes off the relay at the next sync.
  async forget(routineId: string): Promise<void> {
    await this.deps.secrets.set(secretKey(routineId), undefined).catch(() => undefined)
    await this.sync()
  }

  calls(routineId: string): RoutineCalls {
    const r = this.deps.db.routine(routineId)
    const o = r?.trigger?.kind === 'webhook' ? r.trigger.outside : undefined
    const calls = this.deps.db.routineCalls(routineId)
    return { calls, waited: calls.filter((c) => c.waited).length, ...(o?.via === 'relay' ? { online: !!this.links.get(o.id)?.online } : {}) }
  }

  private allow(id: string, at: number): boolean {
    const last = (this.recent.get(id) ?? []).filter((t) => at - t < 60_000)
    if (last.length >= PER_MINUTE) {
      this.recent.set(id, last)
      return false
    }
    this.recent.set(id, [...last, at])
    return true
  }

  // A call turned away for coming too fast: logged (once in a while, so a flood doesn't push the rest
  // out of the list), and enough of them pause the address.
  private limited(r: Routine, o: HookOutside, at: number, ip?: string): void {
    if (at - (this.loggedLimit.get(o.id) ?? 0) >= 10_000) {
      this.loggedLimit.set(o.id, at)
      this.log(r.id, { at, result: 'limited', ...(ip ? { ip } : {}) })
    }
    const away = [...(this.turnedAway.get(o.id) ?? []).filter((t) => at - t < FLOOD_MS), at]
    this.turnedAway.set(o.id, away)
    if (away.length < FLOOD || o.pausedAt) return
    this.turnedAway.delete(o.id)
    const saved = this.setOutside(r as Routine & { trigger: { kind: 'webhook'; token: string } }, { ...o, pausedAt: at })
    this.deps.notify?.(
      saved,
      L('core.hooksOutside.tooManyCallsReachedNameS', { name: r.name })
    )
    void this.sync()
  }

  private log(routineId: string, c: RoutineCall): void {
    this.deps.db.addRoutineCall(routineId, c, KEEP)
    const r = this.deps.db.routine(routineId)
    if (r) this.deps.save(r) // the screens fetch the calls again
  }

  // One call, by the address it came to and the way it came (a server's own route, or the relay).
  async receive(id: string, via: HookOutside['via'], call: Call): Promise<Reply> {
    const now = this.now()
    const at = call.at ?? now
    // The relay brings a GET (a service checking the address) as an empty call that says so: routines take POSTs only.
    const method = call.headers['x-relay-method']
    if (method && method.toUpperCase() !== 'POST') return { status: 405, text: L('core.hooksOutside.usePost') }
    const r = this.byAddress(id)
    const o = r?.trigger.outside
    if (!r || !o || o.via !== via) return { status: 404, text: L('core.hooksOutside.noRoutineAtThatAddress') }
    if (o.pausedAt) return { status: 503, text: L('core.hooksOutside.thisAddressIsPaused') }
    if (call.body.length > MAX_BODY) return { status: 413, text: L('core.hooksOutside.tooBigMax64Kb') }
    // A call that waited at the relay was already counted there, when it came.
    if (!call.late && !this.allow(id, now)) {
      this.limited(r, o, now, call.ip)
      return { status: 429, text: L('core.hooksOutside.tooManyCallsTryAgainInAMinute') }
    }
    const from = sourceOf(call.headers, call.body)
    const entry = { at, ...(from ? { from } : {}), ...(call.ip ? { ip: call.ip } : {}), ...(call.late ? { waited: true } : {}) }
    const service = serviceOf(call.headers)
    if (service && !o.service) this.setOutside(r, { ...o, service })
    // No secret yet: nothing runs, whoever calls. The call is logged, so its person sees where it came from.
    if (!o.check) {
      this.log(r.id, { ...entry, result: 'unset' })
      return { status: 401, text: L('core.hooksOutside.thisAddressDoesntTakeCalls') }
    }
    const secret = await this.deps.secrets.get(secretKey(r.id)).catch(() => undefined)
    // A signature's time is checked against when the call reached the relay, not when this computer came back.
    if (!secret && via === 'relay') return { status: 503, text: L('core.hooksOutside.thisAddressIsPaused') }
    if (!secret || !signatureOk(o.check, secret, call.body, call.headers, at)) {
      this.log(r.id, { ...entry, result: 'refused' })
      return { status: 401, text: L('core.hooksOutside.wrongOrMissingSignature') }
    }
    const deliveries = deliveriesOf(call.headers, call.body, o.check)
    const relay = call.relayId && `relay:${call.relayId}`
    const text = call.body.toString('utf8').trim()
    const db = this.deps.db
    // Reserve both ids and persist the event in the same transaction. Temporary refusals
    // leave neither id behind. A lost acknowledgement can then be retried safely.
    const out = db.tx(() => {
      const current = this.byAddress(id)?.trigger.outside
      if (!current || current.pausedAt || current.check !== o.check) return 'off'
      if (relay && !db.firstDelivery(r.id, relay, now, DEDUPE_MS)) return 'replayed'
      // A duplicate keeps none of the ids it just reserved: only the ones seen before stay.
      const fresh = deliveries.filter((d) => db.firstDelivery(r.id, d, now, DEDUPE_MS))
      if (fresh.length < deliveries.length) {
        for (const d of fresh) db.forgetDelivery(r.id, d)
        return 'duplicate'
      }
      const result = this.deps.routines.fromOutside(r.id, {
        source: from ?? L('core.hooksOutside.callFromOutside'),
        title: text.split('\n')[0]!.slice(0, 120) || L('core.hooksOutside.callWithNoContent'),
        body: text.slice(0, MAX_EVENT_CHARS) || L('core.hooksOutside.empty')
      })
      if (result !== 'ok') {
        for (const d of deliveries) db.forgetDelivery(r.id, d)
        if (relay) db.forgetDelivery(r.id, relay)
      }
      return result
    })
    if (out === 'replayed') return { status: 200, text: L('core.hooksOutside.alreadyReceived') }
    if (out === 'duplicate') {
      this.log(r.id, { ...entry, result: 'duplicate' })
      return { status: 200, text: L('core.hooksOutside.alreadyReceivedTheRoutine') }
    }
    this.log(r.id, { ...entry, result: out === 'ok' ? 'fired' : out === 'busy' ? 'busy' : 'off' })
    if (out === 'ok') return { status: 202, text: L('core.hooksOutside.routineFired') }
    if (out === 'busy') return { status: 409, text: L('core.hooksOutside.routineIsStillRunning') }
    return { status: via === 'relay' && out === 'off' ? 410 : 409, text: out === 'paused' ? L('core.hooksOutside.agentsArePaused') : L('core.hooksOutside.routineIsOff') }
  }

  private fromRelay(id: string, call: RelayCall): Promise<Reply> {
    return this.receive(id, 'relay', { headers: call.headers, body: call.body, ip: call.ip, at: call.at, late: call.late, relayId: call.id })
  }

  // The addresses as the routines say: each relay one on with its line open, and the ones that went
  // (turned off, changed, its routine deleted, paused) removed from the relay. On a server the route
  // reads the routines on each call: nothing to keep open. Also moves an address whose way changed
  // (a backup brought from a desktop to a server, a server's address changed).
  sync(): Promise<void> {
    this.syncing = this.syncing.then(() => this.syncNow()).catch((e: unknown) => console.error('[hooks]', e))
    return this.syncing
  }

  private async syncNow(): Promise<void> {
    if (this.stopped) return
    const via = this.via()
    for (const r of this.deps.db.routines()) {
      const o = r.trigger?.kind === 'webhook' ? r.trigger.outside : undefined
      if (!o || (o.via === via && o.url === this.urlOf(o.id, via))) continue
      if (via === 'relay' && o.via !== 'relay') await this.editCreds((all) => (all[o.id] ? all : { ...all, [o.id]: newCreds() }))
      this.setOutside(r as Routine & { trigger: { kind: 'webhook'; token: string } }, { ...o, via, url: this.urlOf(o.id, via) })
    }
    const all = await this.allCreds()
    const wanted = new Map<string, boolean>() // address → on (false: paused or still without a secret, kept but off the relay)
    for (const r of this.deps.db.routines()) {
      const o = r.trigger?.kind === 'webhook' ? r.trigger.outside : undefined
      if (o?.via === 'relay') wanted.set(o.id, !o.pausedAt && !!o.check)
    }
    const gone: string[] = []
    for (const [id, creds] of Object.entries(all)) {
      const on = wanted.get(id)
      if (on && via === 'relay') {
        this.offRelay.delete(id)
        if (!this.links.has(id)) {
          const link = (this.deps.link ?? ((x) => new RelayLink(x)))({
            base: this.deps.relay,
            id,
            creds,
            onCall: (call) => this.fromRelay(id, call),
            onLimited: (at) => {
              const r = this.byAddress(id)
              if (r) this.limited(r, r.trigger.outside, at)
            },
            onStatus: () => {
              const r = this.byAddress(id)
              if (r) this.deps.save(r)
            },
            fetch: this.deps.fetch
          })
          this.links.set(id, link)
          link.start()
        }
        continue
      }
      this.links.get(id)?.stop()
      this.links.delete(id)
      if (on !== undefined && this.offRelay.has(id)) continue
      // Off the relay (it forgets the calls it kept, too); its keys stay while the routine may turn it back on.
      const done = await unregisterRelay(this.deps.relay, id, creds.secret, this.deps.fetch)
      if (done && on === undefined) gone.push(id)
      else if (done) this.offRelay.add(id)
    }
    if (gone.length) await this.editCreds((now) => Object.fromEntries(Object.entries(now).filter(([id]) => !gone.includes(id))))
  }

  stop(): void {
    this.stopped = true
    for (const l of this.links.values()) l.stop()
    this.links.clear()
  }
}
