// The panels in the core (src/core/panels.ts), against a stand-in tucano.sh: what is asked, what is told, and what never is.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Db } from '../src/core/db'
import { markSurveyDone, readInstall } from '../src/core/feedback'
import { Panels, PANELS_EVERY_MS } from '../src/core/panels'
import { TEMPLATES } from '../src/panels-page/templates'
import { cleanUsageEvent } from '../src/shared/usage-telemetry'

const PHONE = TEMPLATES[0]!.panel
let dir: string
let calls: { url: string; init?: RequestInit }[]
let served: unknown[]
let down: boolean
let now: number
let looked: number
let tracked: unknown[][]
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tucano-panels-'))
  calls = []
  served = [PHONE]
  down = false
  now = 1_000_000_000
  looked = 0
  tracked = []
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))
const make = (url: string | undefined = 'https://x.test/api'): Panels =>
  new Panels({
    url: url || undefined, dir, version: '0.9.3', fresh: false, os: 'mac', surface: 'desktop',
    facts: () => (looked++, { days: 5, sent: 9, phone: false, routines: false, failing: false, happy: false }),
    track: (...a) => void tracked.push(a),
    now: () => now,
    fetch: (async (u: string | URL, init?: RequestInit) => {
      calls.push({ url: String(u), ...(init ? { init } : {}) })
      if (down) throw new Error('offline')
      return Response.json(init?.method === 'POST' ? { ok: true } : { panels: served })
    }) as typeof fetch
  })
const posted = (): Record<string, unknown>[] => calls.filter((c) => c.init?.method === 'POST').map((c) => JSON.parse(String(c.init!.body)) as Record<string, unknown>)

describe('asking', () => {
  it('sends nothing about anyone, and trusts the list for half an hour', async () => {
    const p = make()
    expect((await p.due('pt'))?.id).toBe('app-celular')
    expect((await p.due('en'))?.steps[0]!.title).toBe('Got Tucano on your phone?')
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe('https://x.test/api/paineis')
    expect(calls[0]!.init?.body).toBeUndefined()
    now += PANELS_EVERY_MS
    await p.due('pt')
    expect(calls).toHaveLength(2)
  })
  it('off, nothing is asked', async () => {
    expect(await make('').due('pt')).toBeNull()
    expect(calls).toEqual([])
  })
  it('one this version can not draw is left out, and the rest still shows', async () => {
    served = [{ ...PHONE, id: 'futuro', steps: [{ id: 'a', title: { pt: 'Oi', en: 'Hi' }, ask: { kind: 'hologram' } }] }, 'lixo', PHONE]
    expect((await make().due('pt'))?.id).toBe('app-celular')
  })
  it('with no line, none; and what was read before still counts', async () => {
    down = true
    const p = make()
    expect(await p.due('pt')).toBeNull()
    down = false
    now += PANELS_EVERY_MS
    expect(await p.due('pt')).not.toBeNull()
    down = true
    now += PANELS_EVERY_MS
    expect(await p.due('pt')).not.toBeNull()
  })
  it('looks nothing up here when there is none left to show', async () => {
    served = []
    await make().due('pt')
    expect(looked).toBe(0)
  })
})

describe('what came of it', () => {
  it('shown, it does not come back the same day, nor to another core of this computer', async () => {
    const p = make()
    await p.due('pt')
    p.went('app-celular', 'shown')
    expect(await p.due('pt')).toBeNull()
    expect(await make().due('pt')).toBeNull()
  })
  it('an answer goes with the install and is the end of it; the surveys turned down stay so', async () => {
    markSurveyDone(dir, 'antiga', '0.9.3')
    const p = make()
    await p.due('pt')
    p.went('app-celular', 'shown')
    await p.answer({ id: 'app-celular', step: 'tem', value: ['android'], lang: 'pt' })
    expect(posted()).toEqual([{ panel: 'app-celular', step: 'tem', lang: 'pt', value: ['android'], install: readInstall(dir, '0.9.3', false).id, version: '0.9.3', os: 'mac' }])
    expect(readInstall(dir, '0.9.3', false)).toMatchObject({ surveysDone: ['antiga'], panels: { 'app-celular': { shows: 1, done: true, said: ['android'] } } })
    now += 60 * 86_400_000
    expect(await p.due('pt')).toBeNull()
  })
  it('an email goes alone, and one that is not one does not go', async () => {
    const p = make()
    await p.due('pt')
    await p.answer({ id: 'app-celular', step: 'android', value: ['ana@exemplo.com'], lang: 'pt' })
    expect(posted()).toEqual([{ panel: 'app-celular', step: 'android', lang: 'pt', email: 'ana@exemplo.com' }])
    await expect(p.answer({ id: 'app-celular', step: 'android', value: ['ana'], lang: 'pt' })).rejects.toThrow()
    expect(posted()).toHaveLength(1)
  })
  it('one it does not know sends nothing', async () => {
    const p = make()
    await p.due('pt')
    await p.answer({ id: 'outro', step: 'tem', value: ['sim'], lang: 'pt' })
    await p.answer({ id: 'app-celular', step: 'nada', value: ['sim'], lang: 'pt' })
    expect(posted()).toEqual([])
  })
  it('the usage data hears which and what happened, never the answer, and only under the second terms', async () => {
    const p = make()
    await p.due('pt')
    p.went('app-celular', 'shown')
    await p.answer({ id: 'app-celular', step: 'android', value: ['ana@exemplo.com'], lang: 'pt' })
    await p.answer({ id: 'app-celular', step: 'iphone', value: ['go:phone'], lang: 'pt' })
    p.went('app-celular', 'finished')
    expect(tracked).toEqual([['shown', 'app-celular'], ['answered', 'app-celular', 'android'], ['button', 'app-celular', 'iphone'], ['finished', 'app-celular']])
    const props = { panel: 'app-celular', step: 'android', what: 'answered', value: 'ana@exemplo.com' }
    expect(cleanUsageEvent('panel', props, false, 2)).toEqual({ name: 'panel', properties: { panel: 'app-celular', step: 'android', what: 'answered' } })
    expect(cleanUsageEvent('panel', props, false, 1)).toBeUndefined()
  })
})

describe('what is matched here', () => {
  it('comes from this Tucano: its days, messages, phones and how the last replies ended', () => {
    const db = new Db(join(dir, 'test.db'))
    const you = db.ownerId()
    const at = Date.now()
    db.createConversation({ id: 'c', kind: 'channel', name: 'geral', members: [] })
    let n = 0
    const reply = (status: 'done' | 'failed', ago: number): void => db.saveMessage({ id: `r${n++}`, conversationId: 'c', author: { kind: 'agent', id: 'lia' }, text: '', at: at - ago, run: { status, steps: [], depth: 1, endedAt: at - ago } })
    expect(db.panelFacts(true, at)).toEqual({ days: 0, sent: 0, phone: false, routines: false, failing: false, happy: false })
    db.saveMessage({ id: 'm', conversationId: 'c', author: { kind: 'person', id: you }, text: 'oi', at })
    reply('failed', 9_000)
    expect(db.panelFacts(true, at)).toMatchObject({ sent: 1, failing: false }) // once is not a pattern
    reply('failed', 8_000)
    expect(db.panelFacts(true, at)).toMatchObject({ failing: true, happy: false })
    expect(db.panelFacts(true, at + 2 * 86_400_000)).toMatchObject({ days: 2, failing: false })
    reply('done', 7_000)
    expect(db.panelFacts(true, at)).toMatchObject({ failing: false, happy: true })
    db.addPersonKey('h', you)
    expect(db.panelFacts(true, at).phone).toBe(true)
    expect(db.panelFacts(false, at).phone).toBe(false) // on a server, a key may be a browser
    db.setKeyPush(you, 'h', { handle: 'x' })
    expect(db.panelFacts(false, at).phone).toBe(true)
    db.close() // Windows can't delete the folder of an open database
  })
})
