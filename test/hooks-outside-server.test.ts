// "Receber de fora" on a server, end to end: a real HTTP request to the server's route
// (src/server/hook-http.ts), through the real core (booted as a server with an https address), to the
// routine's run; and who may turn it on, change it and set its secret, by RPC.
import { createHmac } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Conversation, Message, Person, Routine, RoutineCalls } from '../src/shared/types'
import { HOOK_PATH, hookRequest } from '../src/server/hook-http'
import { bootCore, type Client, type TestCore } from './helpers/core'

let core: TestCore
let ana: Client
let http: Server
let base: string

beforeAll(async () => {
  process.env['TUCANO_URL'] = 'https://ana.example.com'
  core = await bootCore({ server: true })
  ana = core.connect()
  // The server's route, as src/server/index.ts mounts it, asking this core.
  http = createServer((req, res) => {
    const m = HOOK_PATH.exec(new URL(req.url ?? '/', 'http://x').pathname)
    if (!m) return void res.writeHead(404).end()
    hookRequest(req, res, m[1]!, '198.51.100.20', (msg) => core.ask<{ data: { status: number; text: string } }>(msg, 'hook-result').then((r) => r.data))
  })
  await new Promise<void>((r) => http.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`
}, 60_000)

afterAll(() => {
  http?.close()
  delete process.env['TUCANO_URL']
})

const until = async <T,>(f: () => Promise<T | undefined>, ms = 10_000): Promise<T> => {
  const end = Date.now() + ms
  for (;;) {
    const v = await f()
    if (v !== undefined) return v
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 50))
  }
}

describe('a routine’s address from outside, on a server', () => {
  let routine: Routine
  let dm: string

  it('is off by default; turned on, the server gives it an https address of its own', async () => {
    const snap = await ana.call<{ agents: { id: string; handle: string }[] }>('snapshot')
    const lia = snap.agents.find((a) => a.handle === 'lia')!.id
    dm = await ana.call<string>('openDm', { agentId: lia })
    routine = await ana.call<Routine>('saveRoutine', { routine: { name: 'Deploys', agentId: lia, conversationId: dm, prompt: 'Resuma o deploy.', schedule: { days: [], time: '' }, trigger: { kind: 'webhook', token: '' }, enabled: true } })
    expect(routine.trigger).toEqual({ kind: 'webhook', token: expect.any(String), includeHistory: false })
    routine = await ana.call<Routine>('routineOutside', { id: routine.id, on: true })
    const o = routine.trigger?.kind === 'webhook' ? routine.trigger.outside : undefined
    expect(o?.via).toBe('server')
    expect(o?.url).toMatch(/^https:\/\/ana\.example\.com\/gatilho\/[\w-]{24}$/)
  })

  it('takes no call until its secret is saved; then a POST over HTTP runs the routine once per delivery, as content from outside', async () => {
    const o = (routine.trigger as { outside: { id: string } }).outside
    const post = (headers: Record<string, string>, body: string) => fetch(`${base}/gatilho/${o.id}`, { method: 'POST', headers, body })
    const raw = '{"ref":"refs/heads/main"}'
    const unset = await post({ 'x-github-event': 'push', 'x-github-delivery': 'abc-0' }, raw)
    expect(unset.status).toBe(401)
    expect(await unset.text()).toContain('segredo')
    const { secret } = await ana.call<{ secret?: string }>('routineHookSecret', { id: routine.id, check: 'github' }) // made here, shown once
    const signed = { 'x-github-event': 'push', 'x-hub-signature-256': `sha256=${createHmac('sha256', secret!).update(raw).digest('hex')}` }
    const r1 = await post({ ...signed, 'x-github-delivery': 'abc-1', 'content-type': 'application/json' }, raw)
    expect(r1.status).toBe(202)
    const reply = await until(async () => {
      const { messages } = await ana.call<{ messages: Message[] }>('olderMessages', { conversationId: dm, before: Date.now() + 60_000 })
      return messages.find((m) => m.author.kind === 'agent' && m.run?.status === 'done')
    })
    expect(reply.run?.outside).toBe(true)
    const r2 = await post({ ...signed, 'x-github-delivery': 'abc-1' }, raw)
    expect(r2.status).toBe(200)
    const calls = await ana.call<RoutineCalls>('routineCalls', { id: routine.id })
    expect(calls.calls.map((c) => c.result)).toEqual(['duplicate', 'fired', 'unset'])
    expect(calls.calls[1]).toMatchObject({ from: 'GitHub · push', ip: '198.51.100.20' })
    // GET, too big, and an address that isn't one.
    expect((await fetch(`${base}/gatilho/${o.id}`)).status).toBe(405)
    expect((await post({}, 'x'.repeat(64 * 1024 + 1))).status).toBe(413)
    expect((await post({}, 'x').then(() => fetch(`${base}/gatilho/${'z'.repeat(24)}`, { method: 'POST', body: 'x' }))).status).toBe(404)
  })

  it('with the secret saved, an unsigned call is refused over HTTP', async () => {
    const o = (routine.trigger as { outside: { id: string } }).outside
    // A short string can occur in the random webhook token. The colons cannot.
    const secret = 'test:github:webhook'
    const out = await ana.call<{ routine: Routine }>('routineHookSecret', { id: routine.id, check: 'github', secret })
    expect(JSON.stringify(out.routine)).not.toContain(secret)
    expect(out.routine.trigger).toMatchObject({ kind: 'webhook', includeHistory: false })
    const raw = '{"action":"opened"}'
    expect((await fetch(`${base}/gatilho/${o.id}`, { method: 'POST', headers: { 'x-github-event': 'issues' }, body: raw })).status).toBe(401)
    const sig = `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`
    expect((await fetch(`${base}/gatilho/${o.id}`, { method: 'POST', headers: { 'x-github-event': 'issues', 'x-hub-signature-256': sig }, body: raw })).status).toBe(202)
  })

  it('"Trocar endereço" kills the old one at once, and off kills it too', async () => {
    const old = (routine.trigger as { outside: { id: string } }).outside.id
    routine = await ana.call<Routine>('routineNewAddress', { id: routine.id })
    const now = (routine.trigger as { outside: { id: string } }).outside.id
    expect(now).not.toBe(old)
    expect((await fetch(`${base}/gatilho/${old}`, { method: 'POST', body: 'x' })).status).toBe(404)
    await ana.call('routineOutside', { id: routine.id, on: false })
    expect((await fetch(`${base}/gatilho/${now}`, { method: 'POST', body: 'x' })).status).toBe(404)
  })

  it('in a team, only whoever may change the routine turns it on, changes it or sets its secret', async () => {
    const { code } = await ana.call<{ code: string }>('createInvite', { role: 'member' })
    const joined = await core.ask<{ data: { person?: Person } }>({ type: 'join', code, name: 'Bruno' }, 'join-result')
    const bruno = core.connect(joined.data.person!.id)
    const snap = await ana.call<{ conversations: Conversation[] }>('snapshot')
    const general = snap.conversations.find((c) => c.kind === 'channel')!
    const lia = (await ana.call<{ agents: { id: string; handle: string }[] }>('snapshot')).agents.find((a) => a.handle === 'lia')!.id
    await ana.call('setChannelMembers', { id: general.id, agentIds: [lia] })
    const team = await ana.call<Routine>('saveRoutine', { routine: { name: 'Do canal', agentId: lia, conversationId: general.id, prompt: 'x', schedule: { days: [], time: '' }, trigger: { kind: 'webhook', token: '' }, enabled: true, scope: 'channel' } })
    await expect(bruno.call('routineOutside', { id: team.id, on: true })).rejects.toThrow()
    await ana.call('routineOutside', { id: team.id, on: true })
    await expect(bruno.call('routineNewAddress', { id: team.id })).rejects.toThrow()
    await expect(bruno.call('routineHookSecret', { id: team.id, check: 'bearer' })).rejects.toThrow()
    // He sees the channel's routine, so he sees its calls.
    expect(await bruno.call<RoutineCalls>('routineCalls', { id: team.id })).toEqual({ calls: [], waited: 0 })
    // His own routine is his to open to the outside.
    const dmB = await bruno.call<string>('openDm', { agentId: lia })
    const own = await bruno.call<Routine>('saveRoutine', { routine: { name: 'Minha', agentId: lia, conversationId: dmB, prompt: 'x', schedule: { days: [], time: '' }, trigger: { kind: 'webhook', token: '' }, enabled: true } })
    const opened = await bruno.call<Routine>('routineOutside', { id: own.id, on: true })
    expect(opened.trigger).toMatchObject({ outside: { via: 'server' }, includeHistory: false })
    // And Ana's DM routine isn't his to see at all.
    await expect(bruno.call('routineCalls', { id: routine.id })).rejects.toThrow()
  })
})
