// Spectator mode: a proxy in front of the server marks the snapshot `spectator: true`, and the
// renderer becomes read-only. Nothing but the reads in SPECTATOR_READS leaves it, and what acts
// (the field, steer, stop, the approval's buttons) is gone or disabled. Without the flag, nothing changes.
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Approval, Message, Person } from '../src/shared/types'
import type { Method } from '../src/shared/rpc'
import type { State } from '../src/renderer/src/store'

let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake) }
})
const { getState } = await import('../src/renderer/src/store')
const { Composer, RunSteps, ApprovalCard } = await import('../src/renderer/src/components/Conversation')
const { connect, call } = await import('../src/renderer/src/rpc')
const { setSpectator, isSpectator, SPECTATOR_READS } = await import('../src/renderer/src/spectator-mode')
const { hits } = await import('../src/renderer/src/components/Dialogs')

// A window and a core port, enough for rpc.connect(): what goes out is what reaches postMessage.
const sent: Method[] = []
beforeAll(async () => {
  const port = { onmessage: null as unknown, postMessage: (req: { method: Method }) => sent.push(req.method) }
  let listener: ((e: unknown) => void) | undefined
  const win = {
    addEventListener: (_: string, fn: (e: unknown) => void) => (listener = fn),
    removeEventListener: () => {},
    tucano: { connect: () => listener?.({ source: win, data: 'core:port', ports: [port] }) }
  }
  vi.stubGlobal('window', win)
  await connect(() => {})
})

beforeEach(() => {
  sent.length = 0
})
afterEach(() => setSpectator(false))

// Writes of every kind: messages, answers, approvals, settings, routines, agents.
const WRITES = ['sendMessage', 'answerQuestion', 'answerDecision', 'decideApproval', 'stopRun', 'updateSettings', 'saveRoutine', 'saveAgent', 'deleteAgent', 'markRead'] satisfies Method[]

describe('the calls that leave the renderer', () => {
  it('the reads a spectator may make are these seven, and no more', () => {
    expect([...SPECTATOR_READS].sort()).toEqual(['olderMessages', 'routineCalls', 'runSteps', 'searchMessages', 'snapshot', 'threadMessages', 'usage'])
  })

  it('watching, only the reads go out, and a write resolves quietly without leaving', async () => {
    setSpectator(true)
    for (const m of WRITES) await expect((call as (m: Method) => Promise<unknown>)(m)).resolves.toBeUndefined()
    for (const m of SPECTATOR_READS) void (call as (m: Method) => Promise<unknown>)(m)
    expect(sent).toEqual([...SPECTATOR_READS])
  })

  it('without the flag, every call goes out as before', () => {
    expect(isSpectator()).toBe(false)
    for (const m of [...WRITES, ...SPECTATOR_READS]) void (call as (m: Method) => Promise<unknown>)(m)
    expect(sent).toEqual([...WRITES, ...SPECTATOR_READS])
  })
})

const ana: Person = { id: 'ana', name: 'Ana', role: 'owner', about: '' }
const lia: Agent = { id: 'a1', name: 'Lia', handle: 'lia', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, owner: 'ana' }
const working: Message = {
  id: 'm1',
  conversationId: 'c1',
  author: { kind: 'agent', id: 'a1' },
  text: '',
  at: Date.now(),
  run: { status: 'working', steps: [{ id: 's1', label: 'Lendo arquivo', detail: 'src/app.ts', status: 'running' }] }
}
const pending: Approval = {
  id: 'ap1',
  hash: 'h',
  agentId: 'a1',
  conversationId: 'c1',
  messageId: 'm1',
  connectorId: 'tasks',
  connectorName: 'Tasks',
  tool: 'delete_task',
  args: { title: 'Demo task' },
  why: 'This will delete the selected task.',
  highRisk: false,
  state: 'pending',
  createdAt: 1_000,
  expiresAt: Date.now() + 3_600_000,
  requestedBy: 'ana'
} as Approval

describe('what acts on screen', () => {
  beforeEach(() => {
    fake = { ...getState(), ready: true, people: [ana], agents: [lia], you: 'ana' }
  })

  it('watching, the field is a read-only bar, and steer and stop are gone', () => {
    setSpectator(true)
    const field = renderToStaticMarkup(<Composer conversationId="c1" members={[lia]} placeholder="" />)
    expect(field).toContain('watching-bar')
    expect(field).toContain('somente leitura')
    expect(field).not.toContain('<textarea')
    const steps = renderToStaticMarkup(<RunSteps message={working} />)
    expect(steps).toContain('Lendo arquivo') // still readable
    expect(steps).not.toContain('steps__stop')
    expect(steps).not.toContain('steps__steer-pill')
  })

  it("watching, an approval's buttons that decide are all disabled", () => {
    setSpectator(true)
    const html = renderToStaticMarkup(<ApprovalCard approval={pending} />)
    // Opening the details to read is fine; every button that decides is disabled.
    const buttons = (html.match(/<button[^>]*>/g) ?? []).filter((b) => !b.includes('fold-toggle'))
    expect(buttons.length).toBeGreaterThan(0)
    for (const b of buttons) expect(b).toContain('disabled')
  })

  it('without the flag, the field, steer and stop are there as before', () => {
    const field = renderToStaticMarkup(<Composer conversationId="c1" members={[lia]} placeholder="" />)
    expect(field).not.toContain('watching-bar')
    expect(field).toContain('<textarea')
    expect(renderToStaticMarkup(<RunSteps message={working} />)).toContain('steps__stop')
  })
})

describe('⌘K while watching', () => {
  const geral = { id: 'c1', kind: 'channel', name: 'geral', members: ['a1'] }
  const dm = { id: 'd1', kind: 'dm', name: 'a1', members: ['a1'] }
  beforeEach(() => {
    fake = { ...getState(), ready: true, people: [ana], agents: [lia, { ...lia, id: 'a2', name: 'Bia', handle: 'bia' }], you: 'ana', conversations: [geral, dm] } as State
  })

  it('offers only channels, existing DMs, Routines and Usage, and a DM opens by its id', () => {
    setSpectator(true)
    const found = hits(fake)
    expect(found.map((h) => h.label)).toEqual(['#geral', 'Lia', 'Rotinas', 'Uso e limites'])
    found[1]!.go()
    expect(getState().view).toEqual({ kind: 'conversation', id: 'd1' })
    expect(sent).toEqual([]) // no openDm
  })

  it('without the flag, it still offers new channel, settings and every agent', () => {
    const labels = hits(fake).map((h) => h.label)
    expect(labels).toContain('Novo canal')
    expect(labels).toContain('Bia')
    expect(labels.some((l) => /Lia/.test(l) && l !== 'Lia')).toBe(true) // her settings
  })
})
