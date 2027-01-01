// The same webhook delivery arriving twice runs the routine once (src/core/hook-checks.ts,
// src/core/hooks-outside.ts): from GitHub and Linear, by its id and by the signed body.
// Fake engine only: no real agent, no call to GitHub or Linear.
import { createHmac } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Agent, EngineId, Routine, Settings } from '../src/shared/types'
import { Db } from '../src/core/db'
import { deliveriesOf } from '../src/core/hook-checks'
import { fakeEngine } from '../src/core/engines/fake'
import type { Engine } from '../src/core/engines/types'
import { OutsideHooks } from '../src/core/hooks-outside'
import { Routines } from '../src/core/routines'
import { Runner } from '../src/core/runs'
import { plainCipher, Secrets } from '../src/core/secrets'

const NOW = 1_800_000_000_000
const ready = { installed: true, loggedIn: true }
const settings: Settings = { workspaceName: 'Edu', context: '', engines: { claude: ready, codex: ready, opencode: ready, pi: ready, antigravity: ready, cursor: ready, grok: ready, cline: ready, hermes: ready, endpoint: ready, copilot: ready, dsh: ready }, routerModel: 'haiku', memoryModel: 'haiku', memoryLearning: 'approve', defaultLimit: 1000, approvalTtlHours: 24, theme: 'system', language: 'pt' }
const pm: Agent = { id: 'a1', name: 'PM', handle: 'pm', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'read', computer: false, archived: false }
const GH_SECRET = 'gh_wh_k9Qy3m0Zx7dW2pR5tV8bN1cL4fH6jS0a'
const SECRET = 'lin_wh_k9Qy3m0Zx7dW2pR5tV8bN1cL4fH6jS0a'

describe('Webhook routines: the same delivery twice fires the routine once', () => {
  let db: Db
  let routines: Routines
  let runner: Runner
  let hooks: OutsideHooks
  let clock: number

  beforeEach(() => {
    db = new Db(join(mkdtempSync(join(tmpdir(), 'lin-')), 'test.db'))
    db.saveAgent(pm)
    db.createConversation({ id: 'c1', kind: 'channel', name: 'deploys', members: ['a1'] })
    clock = NOW
    const engines = Object.fromEntries((['claude', 'codex', 'opencode', 'pi', 'antigravity', 'cursor', 'grok', 'cline', 'hermes', 'endpoint', 'copilot', 'dsh'] as EngineId[]).map((id) => [id, fakeEngine(id, { delayMs: 1 })])) as Record<EngineId, Engine>
    routines = new Routines({ db, runner: { runRoutine: (r, w) => runner.runRoutine(r, w) }, emit: () => {}, now: () => clock })
    runner = new Runner({ db, engines, settings: async () => settings, emit: () => {}, workDir: mkdtempSync(join(tmpdir(), 'lin-w-')) })
    hooks = new OutsideHooks({ db, secrets: new Secrets(db, plainCipher), routines, save: (r) => db.saveRoutine(r), server: 'https://srv.example', relay: 'https://relay.test', now: () => clock })
  })

  const settle = async (): Promise<void> => {
    for (let i = 0; i < 5; i++) {
      await new Promise((r) => setTimeout(r, 5))
      await routines.idle()
      await runner.idle()
    }
  }
  const fired = () => db.messages().filter((m) => m.author.kind === 'routine').length

  async function setup() {
    const r: Routine = routines.save({ name: 'Linear', agentId: 'a1', conversationId: 'c1', prompt: 'Veja a tarefa.', schedule: { days: [], time: '' }, trigger: { kind: 'webhook', token: '' }, enabled: true })
    await hooks.turn(r.id, true, 'linear')
    await hooks.setSecret(r.id, 'linear', SECRET)
    const t = db.routine(r.id)!.trigger
    const id = t?.kind === 'webhook' ? t.outside!.id : ''
    const raw = Buffer.from(JSON.stringify({ action: 'create', type: 'Issue', data: { id: 'i1', title: 'Bug no login' }, webhookTimestamp: NOW - 2_000 }))
    const sig = createHmac('sha256', SECRET).update(raw).digest('hex')
    return { id, raw, sig }
  }

  it('Linear, control: the same body with the same Linear-Delivery runs it once', async () => {
    const { id, raw, sig } = await setup()
    const headers = { 'linear-delivery': 'd-1', 'linear-event': 'Issue', 'linear-signature': sig }
    expect((await hooks.receive(id, 'server', { headers, body: raw })).status).toBe(202)
    expect((await hooks.receive(id, 'server', { headers, body: raw })).status).toBe(200)
    await settle()
    expect(fired()).toBe(1)
  })

  it('Linear: the same signed body again, with the Linear-Delivery header changed, runs it once', async () => {
    const { id, raw, sig } = await setup()
    const h = { 'linear-event': 'Issue', 'linear-signature': sig }
    await hooks.receive(id, 'server', { headers: { ...h, 'linear-delivery': 'd-1' }, body: raw })
    await hooks.receive(id, 'server', { headers: { ...h, 'linear-delivery': 'd-2' }, body: raw })
    await settle()
    expect(fired()).toBe(1)
  })

  it('Linear: the same signed body again, with no Linear-Delivery header, runs it once', async () => {
    const { id, raw, sig } = await setup()
    const h = { 'linear-event': 'Issue', 'linear-signature': sig }
    await hooks.receive(id, 'server', { headers: { ...h, 'linear-delivery': 'd-1' }, body: raw })
    await hooks.receive(id, 'server', { headers: h, body: raw })
    await hooks.receive(id, 'server', { headers: h, body: raw })
    await settle()
    expect(fired()).toBe(1)
  })

  it('Linear: a known id with a new body is a duplicate that leaves that body free to run later', async () => {
    const { id, raw, sig } = await setup()
    const other = Buffer.from(JSON.stringify({ action: 'create', type: 'Issue', data: { id: 'i2', title: 'Outro bug' }, webhookTimestamp: NOW - 1_000 }))
    const h = (body: Buffer, d: string) => ({ 'linear-event': 'Issue', 'linear-signature': createHmac('sha256', SECRET).update(body).digest('hex'), 'linear-delivery': d })
    expect((await hooks.receive(id, 'server', { headers: { ...h(raw, 'd-1'), 'linear-signature': sig }, body: raw })).status).toBe(202)
    expect((await hooks.receive(id, 'server', { headers: h(other, 'd-1'), body: other })).status).toBe(200)
    expect((await hooks.receive(id, 'server', { headers: h(other, 'd-2'), body: other })).status).toBe(202)
    await settle()
    expect(fired()).toBe(2)
  })

  it('a Standard Webhooks routine goes by its own id, whatever other headers come along', async () => {
    const r: Routine = routines.save({ name: 'Standard', agentId: 'a1', conversationId: 'c1', prompt: 'Veja.', schedule: { days: [], time: '' }, trigger: { kind: 'webhook', token: '' }, enabled: true })
    await hooks.turn(r.id, true, 'standard')
    const key = Buffer.from('standard-secret-0123456789abcdef')
    await hooks.setSecret(r.id, 'standard', 'whsec_' + key.toString('base64'))
    const t = db.routine(r.id)!.trigger
    const id = t?.kind === 'webhook' ? t.outside!.id : ''
    const body = Buffer.from('{"event":"ping"}')
    const send = (msg: string) => {
      const ts = String(Math.floor(clock / 1000))
      const sig = createHmac('sha256', key).update(`${msg}.${ts}.${body.toString()}`).digest('base64')
      return hooks.receive(id, 'server', { headers: { 'webhook-id': msg, 'webhook-timestamp': ts, 'webhook-signature': `v1,${sig}`, 'linear-signature': 'x' }, body })
    }
    expect((await send('m1')).status).toBe(202)
    expect((await send('m2')).status).toBe(202)
    await settle()
    expect(fired()).toBe(2)
  })

  async function setupGithub() {
    const r: Routine = routines.save({ name: 'GitHub', agentId: 'a1', conversationId: 'c1', prompt: 'Veja a issue.', schedule: { days: [], time: '' }, trigger: { kind: 'webhook', token: '' }, enabled: true })
    await hooks.turn(r.id, true, 'github')
    await hooks.setSecret(r.id, 'github', GH_SECRET)
    const t = db.routine(r.id)!.trigger
    const id = t?.kind === 'webhook' ? t.outside!.id : ''
    const raw = Buffer.from(JSON.stringify({ action: 'opened', issue: { number: 7, title: 'Bug no login' } }))
    const sig = 'sha256=' + createHmac('sha256', GH_SECRET).update(raw).digest('hex')
    return { id, raw, h: { 'x-github-event': 'issues', 'x-hub-signature-256': sig } }
  }

  it('GitHub, control: the same body with the same X-GitHub-Delivery runs it once', async () => {
    const { id, raw, h } = await setupGithub()
    expect((await hooks.receive(id, 'server', { headers: { ...h, 'x-github-delivery': 'd-1' }, body: raw })).status).toBe(202)
    expect((await hooks.receive(id, 'server', { headers: { ...h, 'x-github-delivery': 'd-1' }, body: raw })).status).toBe(200)
    await settle()
    expect(fired()).toBe(1)
  })

  it('GitHub: the same signed body again, with the X-GitHub-Delivery header changed, runs it once', async () => {
    const { id, raw, h } = await setupGithub()
    await hooks.receive(id, 'server', { headers: { ...h, 'x-github-delivery': 'd-1' }, body: raw })
    await hooks.receive(id, 'server', { headers: { ...h, 'x-github-delivery': 'd-2' }, body: raw })
    await settle()
    expect(fired()).toBe(1)
  })

  it('GitHub: the same signed body again, with no X-GitHub-Delivery header, runs it once', async () => {
    const { id, raw, h } = await setupGithub()
    await hooks.receive(id, 'server', { headers: { ...h, 'x-github-delivery': 'd-1' }, body: raw })
    await hooks.receive(id, 'server', { headers: h, body: raw })
    await hooks.receive(id, 'server', { headers: h, body: raw })
    await settle()
    expect(fired()).toBe(1)
  })

  it('Stripe/Standard: an unsigned x-github-delivery header cannot bypass replay deduplication', async () => {
    const raw = Buffer.from(JSON.stringify({ id: 'evt_test_123' }))
    expect(deliveriesOf({ 'x-github-delivery': 'attacker-1', 'webhook-id': 'msg_1' }, raw, 'standard')).toEqual(['standard:msg_1'])
    const stripeDel = deliveriesOf({ 'x-github-delivery': 'attacker-1', 'stripe-signature': 't=1,v1=abc' }, raw, 'stripe')
    expect(stripeDel).toEqual(['stripe:evt_test_123'])
  })
})
