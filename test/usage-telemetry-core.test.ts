// The real core with the usage data on, sending to a capture server on loopback (TUCANO_TELEMETRY_URL): what
// reaches it never carries what anyone wrote or named, nor an internal id; a person's id for this is their
// own, and no call hands it out; turned off, one last event and then nothing.
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { Db } from '../src/core/db'
import type { Agent, Routine, Settings } from '../src/shared/types'
import { bootCore, type Client, type TestCore } from './helpers/core'
import { until } from './helpers/node-link'

vi.setConfig({ testTimeout: process.platform === 'win32' ? 60_000 : 30_000 })

// What a person wrote or named, everywhere it could be: none of it may leave.
const MARK = 'zqxsegredo42'

type Captured = { headers: Record<string, string | string[] | undefined>; body: string; event: { type: string; payload: { name: string; profileId?: string; properties: Record<string, unknown> } } }
const captured: Captured[] = []
let server: Server
let core: TestCore
let owner: Client
let db: Db
const names = (): string[] => captured.map((c) => c.event.payload.name)

// What's queued goes now, as the app's quit asks for it.
async function flush(): Promise<void> {
  const done = new Promise<void>((resolve) => core.onMain((m) => m['type'] === 'usage-flushed' && resolve()))
  core.tell({ type: 'usage-flush' })
  await done
}
async function arrive(name: string, ms = 15_000): Promise<void> {
  const end = Date.now() + ms
  while (!names().includes(name)) {
    if (Date.now() > end) throw new Error(`no ${name} arrived; got ${names().join(', ')}`)
    await flush()
    await new Promise((r) => setTimeout(r, 50))
  }
}

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = ''
    req.on('data', (c: Buffer) => (body += c.toString()))
    req.on('end', () => {
      if (req.url === '/api/track') captured.push({ headers: req.headers, body, event: JSON.parse(body) as Captured['event'] })
      res.writeHead(200, { 'content-type': 'application/json' }).end('{}')
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  process.env['TUCANO_TELEMETRY_URL'] = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`
  delete process.env['DO_NOT_TRACK']
  delete process.env['TUCANO_TELEMETRY']
  delete process.env['TUCANO_TELEMETRY_DEFAULT']
  core = await bootCore()
  owner = core.connect()
  db = new Db(join(core.dataDir, 'tucano.db'))
}, 30_000)

afterAll(async () => {
  delete process.env['TUCANO_TELEMETRY_URL']
  await new Promise((r) => server.close(r))
})

describe('the usage data, from the real core', () => {
  it('sends nothing on an install that updated, until the owner turns it on', async () => {
    const s = (await owner.call<{ settings: Settings }>('snapshot')).settings
    expect(s.telemetry).toBeUndefined()
    expect(s.telemetryOn).toBe(false)
    await owner.call('sendMessage', { conversationId: (await owner.call<{ conversations: { id: string; kind: string }[] }>('snapshot')).conversations.find((c) => c.kind === 'channel')!.id, text: `antes ${MARK}` })
    await flush()
    expect(captured).toEqual([])
    // "Agora não" on the invitation: answered, and still off.
    await owner.call('updateSettings', { patch: { telemetryInvited: true } })
    const after = (await owner.call<{ settings: Settings }>('snapshot')).settings
    expect(after).toMatchObject({ telemetryInvited: true, telemetryOn: false })
    expect(after.telemetry).toBeUndefined()
  })

  it('turned on, carries what people do as numbers and kinds, and nothing they wrote or named', async () => {
    await owner.call('updateSettings', { patch: { telemetry: true } })
    expect((await owner.call<{ settings: Settings }>('snapshot')).settings.telemetryOn).toBe(true)
    core.connect() // the window opening again today: the first time since it was turned on
    await owner.call('updateSettings', { patch: { skin: 'olinda' } })
    await owner.call('updateSettings', { patch: { skin: 'olinda' } }) // the one already on: no choice
    const lia = (await owner.call<{ agents: Agent[] }>('snapshot')).agents.find((a) => a.handle === 'lia')!
    await owner.call('saveAgent', { agent: { ...lia, id: `agent-${MARK}`, name: `Agente ${MARK}`, handle: 'marcador', role: `papel ${MARK}`, instructions: `instruções ${MARK}`, modelId: 'codex:modelo-da-empresa' }, channelIds: [] })
    const channel = await owner.call<string>('createChannel', { name: `canal-${MARK}` })
    const dm = await owner.call<string>('openDm', { agentId: `agent-${MARK}` })
    await owner.call('sendMessage', { conversationId: dm, text: `olá ${MARK}, veja o arquivo`, files: [{ name: `${MARK}-contrato.pdf`, data: Buffer.from(`conteúdo ${MARK}`).toString('base64') }] })
    await owner.call('sendMessage', { conversationId: channel, text: `@lia oi ${MARK}` })
    const liaDm = await owner.call<string>('openDm', { agentId: lia.id })
    const routine = await owner.call<Routine>('saveRoutine', { routine: { name: `Rotina ${MARK}`, agentId: lia.id, conversationId: liaDm, prompt: `faça ${MARK}`, schedule: { days: [1], time: '09:00' }, enabled: false } })
    await owner.call('runRoutine', { id: routine.id })
    await owner.call('addConnector', { input: { name: `Conector ${MARK}`, kind: 'remote', url: `http://127.0.0.1:9/${MARK}` } }).catch(() => {})
    await owner.call('createChannel', { name: '' }).catch(() => {}) // an error a person is shown

    for (const name of ['app_opened', 'skin_chosen', 'agent_created', 'person_action', 'turn_completed', 'routine_run', 'connector_added', 'error_shown']) await arrive(name)

    for (const c of captured) {
      expect(c.body.toLowerCase()).not.toContain(MARK)
      expect(c.body).not.toContain(dm)
      expect(c.body).not.toContain(channel)
      expect(c.body).not.toContain(lia.id)
      expect(c.body).not.toContain(db.ownerId())
      expect(c.headers['openpanel-client-id']).toBe('392e8c7c-191e-4c13-bb3a-7f079f794a9c')
      expect(c.event.type).toBe('track')
      expect(c.event.payload.properties).toMatchObject({ surface: 'desktop', schema: 1, install_id: expect.stringMatching(/^[0-9a-f-]{36}$/) })
    }
    // A yes to the first terms: nothing of what came with the second goes, whatever a window hands over.
    await owner.call('trackUsage', { events: [{ name: 'control_used', props: { control: 'Sidebar.newAgent', how: 'press' } }, { name: 'screen_opened', props: { screen: 'board' } }, { name: 'display_daily', props: { width: 100 } }] })
    await flush()
    for (const name of ['session_started', 'control_used', 'screen_opened', 'agent_first_reply', 'computer_daily', 'display_daily']) expect(names()).not.toContain(name)
    for (const c of captured) for (const key of ['session', 'model_name']) expect(c.event.payload.properties).not.toHaveProperty(key)
    const made = captured.find((c) => c.event.payload.name === 'agent_created')!.event.payload.properties
    expect(made).toMatchObject({ engine: 'codex', model: 'custom', computer: 'none', source: 'manual' })
    const wrote = captured.filter((c) => c.event.payload.name === 'person_action').map((c) => c.event.payload.properties)
    expect(wrote).toContainEqual(expect.objectContaining({ kind: 'message', where: 'dm', attachment_kinds: ['document'] }))
    expect(wrote).toContainEqual(expect.objectContaining({ kind: 'message', where: 'channel' }))
    // A reply to a person: theirs, with how long it took to start and to say something.
    const end = Date.now() + 15_000
    while (!captured.some((c) => c.event.payload.name === 'turn_completed' && c.event.payload.properties['origin'] === 'person')) {
      if (Date.now() > end) throw new Error('no reply to a person arrived')
      await flush()
      await new Promise((r) => setTimeout(r, 50))
    }
    const asked = captured.find((c) => c.event.payload.name === 'turn_completed' && c.event.payload.properties['origin'] === 'person')!.event.payload
    expect(asked.profileId).toBeDefined()
    expect(asked.properties).toMatchObject({ status: expect.stringMatching(/^(done|error)$/), queue_ms: expect.any(Number) })
    const turn = captured.find((c) => c.event.payload.name === 'turn_completed')!.event.payload.properties
    expect(Object.keys(turn).sort()).toEqual(expect.arrayContaining(['engine', 'model', 'origin', 'status', 'duration_ms', 'tool_calls', 'compacted']))
    expect(captured.find((c) => c.event.payload.name === 'routine_run')!.event.payload.properties).toMatchObject({ trigger: 'manual' })
    expect(captured.find((c) => c.event.payload.name === 'connector_added')!.event.payload.properties).toMatchObject({ type: 'custom' })
    expect(captured.find((c) => c.event.payload.name === 'app_opened')!.event.payload.properties).toMatchObject({ client: 'desktop', lang: expect.any(String), theme: 'system', skin: 'mata' })
    expect(captured.filter((c) => c.event.payload.name === 'skin_chosen').map((c) => c.event.payload.properties['skin'])).toEqual(['olinda'])
  })

  it('counts screens, actions and settings by name, never what they carried', async () => {
    const seen = { name: 'screen_viewed', props: { screen: 'board', door: 'sidebar', seconds: 3, used: false, name: MARK } }
    await owner.call('trackUsage', { events: [seen, { name: 'action_done', props: { action: 'deleteAgent' } }, { name: 'agent_created', props: {} }] })
    await owner.call('createChannel', { name: `dois-${MARK}` })
    await owner.call('updateSettings', { patch: { context: `contexto ${MARK}`, folded: ['x'] } })
    await owner.call('createChannel', { name: '' }).catch(() => {})
    for (const name of ['screen_viewed', 'action_done', 'setting_changed']) await arrive(name)
    const props = (name: string): Record<string, unknown>[] => captured.filter((c) => c.event.payload.name === name).map((c) => c.event.payload.properties)
    expect(props('screen_viewed')).toEqual([expect.objectContaining({ screen: 'board', door: 'sidebar', seconds: 3, used: false })])
    expect(props('screen_viewed')[0]).not.toHaveProperty('name')
    // Each once a minute, however many times; and a window can't say something was done: the core sees that for itself.
    const done = props('action_done').map((p) => p['action'])
    expect(done.filter((a) => a === 'createChannel')).toHaveLength(1)
    expect(done).toEqual(expect.arrayContaining(['saveAgent', 'saveRoutine', 'runRoutine']))
    expect(done).not.toContain('deleteAgent')
    expect(props('setting_changed').map((p) => p['setting'])).toEqual(['context'])
    await flush()
    expect(props('error_shown').at(-1)).toMatchObject({ area: 'action', action: 'createChannel' })
    for (const c of captured) expect(c.body.toLowerCase()).not.toContain(MARK)
  })

  it('counts a longer piece of work once it is over, in numbers, and says nothing of a quick reply', async () => {
    const channel = (await owner.call<{ conversations: { id: string; kind: string }[] }>('snapshot')).conversations.find((c) => c.kind === 'channel')!.id
    const works = (): Record<string, unknown>[] => captured.filter((c) => c.event.payload.name === 'work_done').map((c) => c.event.payload.properties)
    expect(works()).toEqual([]) // every reply so far was a short one, of one agent
    await owner.call('sendMessage', { conversationId: channel, text: `@lia delegue a nina: escreva o texto ${MARK}` })
    await arrive('work_done')
    expect(works()[0]).toMatchObject({ status: 'done', agents: 2, subjects: 0, files: 0, lines: 0, pictures: 0, left_running: 0, copies: 0, duration_ms: expect.any(Number), waited_ms: 0, stages: expect.any(Number) })
    for (const c of captured) expect(c.body.toLowerCase()).not.toContain(MARK)
  })

  it("names a person by their own id for this, never their internal one, and no call hands it out", async () => {
    const theirs = db.telemetryId(db.ownerId())
    const byPerson = captured.filter((c) => c.event.payload.profileId)
    expect(byPerson.length).toBeGreaterThan(0)
    for (const c of byPerson) expect(c.event.payload.profileId).toBe(theirs)
    expect(theirs).not.toBe(db.ownerId())
    // A routine's run is the system's: no one's.
    expect(captured.find((c) => c.event.payload.name === 'routine_run')!.event.payload.profileId).toBeUndefined()
    for (const method of ['snapshot', 'people', 'inbox', 'activity']) expect(JSON.stringify(await owner.call(method, {}).catch(() => null))).not.toContain(theirs)
  })

  it('with a yes to today’s terms, tells the whole path of making an agent, in order, and still nothing anyone wrote', async () => {
    const bia = core.connect()
    await owner.call('updateSettings', { patch: { telemetryTerms: 2 } })
    expect((await owner.call<{ settings: Settings }>('snapshot')).settings.telemetryFull).toBe(true)
    captured.length = 0
    // As a window hands it over: a few seconds later, saying how long before.
    await bia.call('trackUsage', {
      events: [
        { name: 'screen_opened', props: { screen: 'agent_new', from: 'chat_agent', door: 'sidebar', mode: 'completo', title: MARK }, ago: 9_000 },
        { name: 'control_used', props: { control: 'Onboarding.MakeAgentByJob.whatWillItDo', how: 'type', screen: 'agent_new', value: MARK }, ago: 8_000 },
        { name: 'control_used', props: { control: 'Select.trigger', of: 'Onboarding.EditableAgentCard.patch_modelId', how: 'choose', screen: 'agent_new' }, ago: 7_000 },
        { name: 'control_used', props: { control: MARK, how: 'press', screen: 'agent_new' }, ago: 6_000 },
        { name: 'display_daily', props: { width: 1440, height: 900, scale: 200, card: `ANGLE (Apple M2 Pro) de ${MARK}`, touch: false }, ago: 5_000 }
      ]
    })
    const lia = (await owner.call<{ agents: Agent[] }>('snapshot')).agents.find((a) => a.handle === 'lia')!
    await owner.call('saveAgent', { agent: { ...lia, id: `novo-${MARK}`, name: `Novo ${MARK}`, handle: 'novo', modelId: `codex:acme-${MARK}/gpt-5.5-${MARK}` }, channelIds: [] })
    await owner.call('sendMessage', { conversationId: await owner.call<string>('openDm', { agentId: `novo-${MARK}` }), text: `oi ${MARK}` })
    await arrive('agent_first_reply')
    await arrive('computer_daily')

    const at = (c: Captured): number => Date.parse(String(c.event.payload.properties['__timestamp']))
    const path = [...captured].sort((a, b) => at(a) - at(b)).map((c) => c.event.payload)
    const steps = path.filter((e) => ['screen_opened', 'control_used', 'agent_created', 'person_action', 'agent_first_reply'].includes(e.name))
    expect(steps.map((e) => e.name)).toEqual(['screen_opened', 'control_used', 'control_used', 'control_used', 'agent_created', 'person_action', 'agent_first_reply'])
    expect(steps[1]!.properties).toMatchObject({ control: 'Onboarding.MakeAgentByJob.whatWillItDo', how: 'type', screen: 'agent_new' })
    expect(steps[2]!.properties).toMatchObject({ of: 'Onboarding.EditableAgentCard.patch_modelId', how: 'choose' })
    expect(steps[3]!.properties).not.toHaveProperty('control') // no control has that name
    expect(steps[4]!.properties).toMatchObject({ engine: 'codex', model: 'custom', model_name: 'gpt-5.5-*' })
    expect(steps[6]!.properties).toMatchObject({ status: 'done', source: 'manual', model_name: 'gpt-5.5-*', since_ms: expect.any(Number) })
    // One visit, from the window's clicks to the reply the core saw.
    expect(new Set(steps.map((e) => e.properties['session'])).size).toBe(1)
    expect(steps[0]!.properties['session']).toMatch(/^[0-9a-f-]{36}$/)
    expect(path.find((e) => e.name === 'session_started')!.properties).toMatchObject({ client: 'desktop', skin: 'olinda' })
    expect(path.find((e) => e.name === 'computer_daily')!.properties).toMatchObject({ cores: expect.any(Number), memory_gb: expect.any(Number), chip: expect.any(String) })
    expect(path.find((e) => e.name === 'display_daily')!.properties).toMatchObject({ width: 1440, height: 900, card: 'Apple M2 Pro', client: 'desktop' })
    for (const e of path) expect(e.properties['schema']).toBe(2)
    for (const c of captured) {
      expect(c.body.toLowerCase()).not.toContain(MARK)
      expect(c.body).not.toContain(lia.id)
    }
  })

  it('turned off: telemetry_disabled is the last thing to arrive, and nothing after it', async () => {
    await owner.call('updateSettings', { patch: { telemetry: false } })
    await arrive('telemetry_disabled')
    const before = captured.length
    expect(names().at(-1)).toBe('telemetry_disabled')
    const dm = (await owner.call<{ conversations: { id: string; kind: string }[] }>('snapshot')).conversations.find((c) => c.kind === 'dm')!.id
    await owner.call('sendMessage', { conversationId: dm, text: 'depois' })
    core.connect()
    await new Promise((r) => setTimeout(r, 300))
    await flush()
    await until(() => true)
    expect(captured.length).toBe(before)
  })
})
