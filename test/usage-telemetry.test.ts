// The usage data on its own: what an event may carry, when it's on, and what leaves (src/core/usage-telemetry.ts,
// src/shared/usage-telemetry.ts). The real core, with a capture server, is in usage-telemetry-core.test.ts.
import { describe, expect, it } from 'vitest'
import { consentOf, loopbackBase, MAX_QUEUE, SESSION_IDLE_MS, usageLock, usageTransport, UsageTelemetry, type Consent, type UsageDeps } from '../src/core/usage-telemetry'
import { attachmentKind, cleanUsageEvent, modelForUsage } from '../src/shared/usage-telemetry'
import { errorKind, UserError } from '../src/shared/errors'

describe('what an event may carry', () => {
  it('keeps the properties of its list, each within its rule, and drops the rest', () => {
    const e = cleanUsageEvent('turn_completed', {
      engine: 'claude',
      model: 'sonnet',
      effort: 'high',
      origin: 'person',
      status: 'done',
      duration_ms: 1234.4,
      input_tokens: 900,
      compacted: false,
      text: 'olá, segredo',
      agent_id: 'a1b2',
      conversation: 'c1'
    })
    expect(e).toEqual({ name: 'turn_completed', properties: { engine: 'claude', model: 'sonnet', effort: 'high', origin: 'person', status: 'done', duration_ms: 1234, input_tokens: 900, compacted: false } })
  })

  it('drops values out of their list, numbers that are negative, not finite or too big, and strings where a number goes', () => {
    const e = cleanUsageEvent('turn_completed', { engine: 'my-own-cli', model: 'Agente da Ana', status: 'meh', duration_ms: -1, first_output_ms: Infinity, queue_ms: Number.NaN, start_ms: 1e12, input_tokens: '12', compacted: 'yes' })
    expect(e?.properties).toEqual({})
  })

  it('knows no event outside its list', () => {
    expect(cleanUsageEvent('message_sent', { text: 'oi' })).toBeUndefined()
    expect(cleanUsageEvent('__proto__', {})).toBeUndefined()
    expect(cleanUsageEvent(42, {})).toBeUndefined()
  })

  it("never lets a caller set what every event carries (the core does): those need `common`", () => {
    expect(cleanUsageEvent('app_opened', { install_id: '00000000-0000-4000-8000-000000000000', client: 'desktop' })?.properties).toEqual({ client: 'desktop' })
    expect(cleanUsageEvent('app_opened', { install_id: 'not-a-uuid', os: 'beos', schema: 1 }, true)?.properties).toEqual({ schema: 1 })
  })

  it('keeps an attachment list to its kinds, once each', () => {
    expect(cleanUsageEvent('person_action', { kind: 'message', where: 'dm', attachment_kinds: ['image', 'image', 'relatório.pdf', 'zip'] })?.properties).toEqual({ kind: 'message', where: 'dm', attachment_kinds: ['image', 'zip'] })
  })

  it('says a look only when it is one of the app’s own', () => {
    expect(cleanUsageEvent('skin_chosen', { skin: 'olinda' })?.properties).toEqual({ skin: 'olinda' })
    expect(cleanUsageEvent('app_opened', { skin: 'as cores da Ana', theme: 'dark' })?.properties).toEqual({ theme: 'dark' })
  })

  it('names a model only when it is one of the app’s own', () => {
    expect(modelForUsage('opus')).toBe('opus')
    expect(modelForUsage('codex:gpt-modelo-da-empresa')).toBe('custom')
    expect(modelForUsage(undefined)).toBe('custom')
  })

  it("says a file's kind, never its name", () => {
    expect(attachmentKind('Contrato Ana Souza.pdf')).toBe('document')
    expect(attachmentKind('foto.HEIC')).toBe('image')
    expect(attachmentKind('vendas.xlsx')).toBe('spreadsheet')
    expect(attachmentKind('backup.zip')).toBe('zip')
    expect(attachmentKind('nota', 'audio/ogg')).toBe('audio')
    expect(attachmentKind('sem-extensao')).toBe('other')
  })

  it('reads an error as its kind, never its text', () => {
    expect(errorKind(new Error('API Error: 401 {"type":"authentication_error"}'))).toBe('auth')
    expect(errorKind('You hit your limit · resets 5pm')).toBe('quota')
    expect(errorKind(Object.assign(new Error('spawn uvx ENOENT'), { code: 'ENOENT' }))).toBe('missing_command')
    expect(errorKind(new UserError('Esse nome já existe.'))).toBe('refused')
    expect(errorKind(new TypeError("Cannot read properties of undefined (reading 'x')"))).toBe('unexpected')
    expect(errorKind(new Error('Esse agente não existe mais.'))).toBe('refused')
  })
})

describe('when it is on', () => {
  const env = (o: Record<string, string> = {}): NodeJS.ProcessEnv => o as NodeJS.ProcessEnv

  it('is off on an install that updated (never asked): the setting is unset and the introduction is behind it', () => {
    expect(consentOf(undefined, env(), true)).toBe('off')
    expect(consentOf(undefined, env(), undefined)).toBe('off')
  })

  it("waits for the introduction's answer on a new install, and takes it", () => {
    expect(consentOf(undefined, env(), false)).toBe('undecided')
    expect(consentOf(true, env(), true)).toBe('on')
    expect(consentOf(false, env(), true)).toBe('off')
  })

  it('is on where TUCANO_TELEMETRY_DEFAULT=on (Tucano Pro) until the owner turns it off', () => {
    expect(consentOf(undefined, env({ TUCANO_TELEMETRY_DEFAULT: 'on' }), true)).toBe('on')
    expect(consentOf(undefined, env({ TUCANO_TELEMETRY_DEFAULT: 'on' }), false)).toBe('on')
    expect(consentOf(false, env({ TUCANO_TELEMETRY_DEFAULT: 'on' }), true)).toBe('off')
  })

  it('is off whatever was saved when DO_NOT_TRACK or TUCANO_TELEMETRY=off say so', () => {
    for (const e of [{ DO_NOT_TRACK: '1' }, { DO_NOT_TRACK: 'true' }, { TUCANO_TELEMETRY: 'off' }] as Record<string, string>[]) {
      expect(consentOf(true, env(e), true)).toBe('off')
      expect(consentOf(undefined, env({ ...e, TUCANO_TELEMETRY_DEFAULT: 'on' }), true)).toBe('off')
    }
    expect(usageLock(env({ DO_NOT_TRACK: '1' }))).toBe('do_not_track')
    expect(usageLock(env({ TUCANO_TELEMETRY: 'off' }))).toBe('env')
    expect(usageLock(env({ DO_NOT_TRACK: '0' }))).toBeUndefined()
  })

  it('is off on anything saved that is not true or false', () => {
    for (const v of ['true', 1, 'on', {}, []]) expect(consentOf(v, env({ TUCANO_TELEMETRY_DEFAULT: 'on' }), true)).toBe('off')
  })
})

describe('where it goes', () => {
  it('nowhere from a development build or one without its key', () => {
    expect(usageTransport({} as NodeJS.ProcessEnv, { packaged: false, secret: 'k' })).toBeUndefined()
    expect(usageTransport({} as NodeJS.ProcessEnv, { packaged: true, secret: '' })).toBeUndefined()
    expect(usageTransport({} as NodeJS.ProcessEnv, { packaged: true, secret: 'k' })).toEqual({ url: 'https://dados.pro.tucano.sh/api/track', secret: 'k' })
  })

  it('to a loopback address when one is set, and to no other', () => {
    expect(usageTransport({ TUCANO_TELEMETRY_URL: 'http://127.0.0.1:4318/api/' } as NodeJS.ProcessEnv, { packaged: false, secret: '' })).toEqual({ url: 'http://127.0.0.1:4318/api/track', secret: '' })
    expect(loopbackBase('http://localhost:9/x')).toBe('http://localhost:9/x')
    for (const bad of ['https://127.0.0.1/', 'http://example.com/', 'http://10.0.0.2/', 'http://user:pw@127.0.0.1/', 'file:///tmp']) expect(loopbackBase(bad)).toBeUndefined()
    // An address that isn't loopback is no override: a development build still sends nothing.
    expect(usageTransport({ TUCANO_TELEMETRY_URL: 'https://collector.example.com' } as NodeJS.ProcessEnv, { packaged: false, secret: 'k' })).toBeUndefined()
  })
})

// A UsageTelemetry on a memory store and a fetch that records what it was asked to send.
function harness(start: Consent, o: { fail?: number; status?: number; terms?: number } = {}) {
  let consent: Consent = start
  let terms = o.terms ?? 1
  const clock = { at: Date.UTC(2026, 11, 29, 12) }
  const meta = new Map<string, string>()
  const ids = new Map<string, string>()
  let made = 0
  const sent: { url: string; headers: Record<string, string>; body: { type: string; payload: { name: string; profileId?: string; properties: Record<string, unknown> } } }[] = []
  let failures = o.fail ?? 0
  const deps: UsageDeps = {
    consent: () => consent,
    ...(o.terms ? { terms: () => terms, now: () => clock.at, session: () => ({ client: 'desktop', theme: 'dark' }) } : {}),
    store: { get: (k) => meta.get(k), set: (k, v) => void meta.set(k, v) },
    personId: (p) => ids.get(p) ?? (ids.set(p, `00000000-0000-4000-8000-${String(++made).padStart(12, '0')}`), ids.get(p)!),
    forgetPeople: () => ids.clear(),
    about: { surface: 'desktop', version: '0.3.9', os: 'mac' },
    transport: { url: 'http://127.0.0.1:1/api/track', secret: 'sec' },
    fetch: (async (url: string, init: RequestInit) => {
      if (failures > 0) {
        failures--
        throw new Error('ECONNREFUSED')
      }
      sent.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) })
      return new Response('{}', { status: o.status ?? 200 })
    }) as unknown as typeof fetch
  }
  const usage = new UsageTelemetry(deps)
  return { usage, sent, meta, clock, set: (c: Consent) => void (consent = c), agree: (n: number) => void (terms = n), names: () => sent.map((s) => s.body.payload.name) }
}

describe('the path, with a yes to today’s terms', () => {
  const seen = (h: ReturnType<typeof harness>): { name: string; at: string; session: unknown }[] => h.sent.map(({ body: { payload: p } }) => ({ name: p.name, at: String(p.properties['__timestamp']).slice(11, 23), session: p.properties['session'] }))

  it('says when each thing happened, not when it was handed over', async () => {
    const h = harness('on', { terms: 2 })
    h.usage.track('screen_opened', { screen: 'board' }, 'p1', 3_000)
    h.usage.track('window_opened', { window: 'routine' }, 'p1', 2_999)
    h.usage.track('action_done', { action: 'saveRoutine' }, 'p1')
    h.usage.track('screen_opened', { screen: 'org' }, 'p1', -5_000) // never ahead of now
    await h.usage.flush()
    expect(seen(h).filter((e) => e.name !== 'session_started').map((e) => [e.name, e.at])).toEqual([['screen_opened', '11:59:57.000'], ['window_opened', '11:59:57.001'], ['action_done', '12:00:00.000'], ['screen_opened', '12:00:00.000']])
  })

  it('is one visit until the person is away for half an hour; a reply ending by itself keeps none going', async () => {
    const h = harness('on', { terms: 2 })
    const act = (): void => h.usage.track('action_done', { action: 'saveRoutine' }, 'p1')
    act()
    h.clock.at += SESSION_IDLE_MS - 1
    act()
    h.clock.at += SESSION_IDLE_MS - 1
    h.usage.track('turn_completed', { status: 'done' }, 'p1')
    h.clock.at += 2
    act()
    h.usage.track('action_done', { action: 'saveRoutine' }, 'p2')
    h.usage.track('routine_run', { trigger: 'schedule', status: 'done' })
    await h.usage.flush()
    const done = seen(h).filter((e) => e.name === 'action_done').map((e) => e.session)
    expect(done[0]).toBe(done[1])
    expect(new Set(done).size).toBe(3)
    expect(seen(h).find((e) => e.name === 'turn_completed')!.session).toBe(done[0])
    expect(seen(h).filter((e) => e.name === 'session_started').map((e) => e.session)).toEqual([done[0], done[2], done[3]])
    expect(seen(h).find((e) => e.name === 'routine_run')!.session).toBeUndefined()
  })

  it('goes for whoever said yes on the introduction to these terms, and not for a yes to less', async () => {
    for (const terms of [1, 2]) {
      const h = harness('undecided', { terms: 1 })
      h.usage.track('screen_opened', { screen: 'board' }, 'p1')
      h.usage.track('agent_created', { engine: 'codex', model: 'custom', model_name: 'gpt-5.5' }, 'p1')
      h.set('on')
      h.agree(terms)
      h.usage.settle()
      await h.usage.flush()
      expect(h.names()).toEqual(terms === 2 ? ['session_started', 'screen_opened', 'agent_created'] : ['agent_created'])
      expect('model_name' in h.sent.at(-1)!.body.payload.properties).toBe(terms === 2)
    }
  })
})

describe('what leaves', () => {
  it('sends nothing while off', async () => {
    const h = harness('off')
    h.usage.track('app_opened', { client: 'desktop', mode: 'leve', lang: 'pt' }, 'p1')
    await h.usage.flush()
    expect(h.sent).toEqual([])
  })

  it("sends OpenPanel's track shape, with the install's id and what every event carries, and the person's own id for this", async () => {
    const h = harness('on')
    h.usage.track('app_opened', { client: 'web', mode: 'completo', lang: 'en' }, 'person-internal-id')
    await h.usage.flush()
    const [req] = h.sent
    expect(req!.url).toBe('http://127.0.0.1:1/api/track')
    expect(req!.headers).toMatchObject({ 'openpanel-client-id': '392e8c7c-191e-4c13-bb3a-7f079f794a9c', 'openpanel-client-secret': 'sec', 'user-agent': 'Tucano/0.3.9 (mac)' })
    expect(req!.body.type).toBe('track')
    expect(req!.body.payload.name).toBe('app_opened')
    expect(req!.body.payload.profileId).toMatch(/^00000000-/)
    expect(JSON.stringify(req!.body)).not.toContain('person-internal-id')
    expect(req!.body.payload.properties).toMatchObject({ client: 'web', mode: 'completo', lang: 'en', surface: 'desktop', app_version: '0.3.9', os: 'mac', schema: 1, install_id: h.meta.get('telemetry.install') })
    expect(typeof req!.body.payload.properties['__timestamp']).toBe('string')
  })

  it('a system event goes with no profile', async () => {
    const h = harness('on')
    h.usage.track('routine_run', { trigger: 'schedule', status: 'done', duration_ms: 10 })
    await h.usage.flush()
    expect(h.sent[0]!.body.payload.profileId).toBeUndefined()
  })

  it('turned off: one last telemetry_disabled, then nothing', async () => {
    const h = harness('on')
    h.usage.track('person_action', { kind: 'message', where: 'dm' }, 'p1')
    h.set('off')
    h.usage.settle()
    await h.usage.flush()
    h.usage.track('person_action', { kind: 'message', where: 'dm' }, 'p1')
    h.usage.settle()
    await h.usage.flush()
    expect(h.names()).toEqual(['person_action', 'telemetry_disabled'])
  })

  it('turned on again: a new install id and new ids for the people', async () => {
    const h = harness('on')
    h.usage.track('person_action', { kind: 'message', where: 'dm' }, 'p1')
    await h.usage.flush()
    const first = h.sent[0]!.body.payload
    h.set('off')
    h.usage.settle()
    h.set('on')
    h.usage.track('person_action', { kind: 'message', where: 'dm' }, 'p1')
    while (h.usage.pending) await h.usage.flush()
    const again = h.sent.at(-1)!.body.payload
    expect(again.name).toBe('person_action')
    expect(again.properties['install_id']).not.toBe(first.properties['install_id'])
    expect(again.profileId).not.toBe(first.profileId)
  })

  it('keeps what happens before the introduction asks, and sends it on a yes', async () => {
    const h = harness('undecided')
    h.usage.track('engine_connected', { engine: 'codex', method: 'subscription', result: 'ok' })
    h.usage.track('app_opened', { client: 'desktop', mode: 'completo', lang: 'pt' }, 'p1')
    await h.usage.flush()
    expect(h.sent).toEqual([])
    h.set('on')
    h.usage.settle()
    await h.usage.flush()
    expect(h.names()).toEqual(['engine_connected', 'app_opened'])
  })

  it('throws it away on a no', async () => {
    const h = harness('undecided')
    h.usage.track('engine_connected', { engine: 'codex', method: 'subscription', result: 'ok' })
    h.set('off')
    h.usage.settle()
    h.set('on') // even turned on later, what was kept then is gone
    h.usage.settle()
    await h.usage.flush()
    expect(h.names()).toEqual([])
  })

  it('tries a failed request once more, then drops it', async () => {
    const once = harness('on', { fail: 1 })
    once.usage.track('unclean_exit')
    await once.usage.flush()
    expect(once.names()).toEqual(['unclean_exit'])
    const twice = harness('on', { fail: 2 })
    twice.usage.track('unclean_exit')
    await twice.usage.flush()
    await twice.usage.flush()
    expect(twice.names()).toEqual([])
  })

  it('keeps only the newest events when too many wait', async () => {
    const h = harness('on')
    for (let i = 0; i < MAX_QUEUE + 20; i++) h.usage.track('routine_run', { trigger: 'schedule', status: 'done', duration_ms: i })
    while (h.usage.pending) await h.usage.flush()
    expect(h.sent).toHaveLength(MAX_QUEUE)
    expect(h.sent[0]!.body.payload.properties['duration_ms']).toBe(20)
  })

  it("never makes quitting wait more than it's given", async () => {
    const h = harness('on')
    const slow = { ...h }
    ;(h.usage as unknown as { deps: UsageDeps }).deps.fetch = (() => new Promise(() => {})) as unknown as typeof fetch
    h.usage.track('unclean_exit')
    const at = Date.now()
    await slow.usage.quit(150)
    expect(h.sent).toEqual([])
    expect(Date.now() - at).toBeLessThan(1_000)
  })

  it('never throws into a caller', () => {
    const h = harness('on')
    ;(h.usage as unknown as { deps: UsageDeps }).deps.personId = () => {
      throw new Error('db closed')
    }
    expect(() => h.usage.track('person_action', { kind: 'message', where: 'dm' }, 'p1')).not.toThrow()
  })

  it('says a day once, per key', () => {
    const h = harness('on')
    expect(h.usage.firstToday('open:p1')).toBe(true)
    expect(h.usage.firstToday('open:p1')).toBe(false)
    expect(h.usage.firstToday('open:p2')).toBe(true)
    expect(harness('off').usage.firstToday('open:p1')).toBe(false)
  })
})
