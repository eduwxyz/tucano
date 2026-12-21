// A real reply through the runner, the gateway and the fake engine: what the Trajectory keeps even
// when the reply is tried again, and what it never keeps in the clear.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Db } from '../src/core/db'
import { callTool, fakeEngine } from '../src/core/engines/fake'
import type { Engine, EngineEvent } from '../src/core/engines/types'
import { Gateway } from '../src/core/gateway'
import { Runner } from '../src/core/runs'
import { TrajectoryIndex } from '../src/core/trajectory-db'
import { TrajectoryRecorder } from '../src/core/trajectory'
import { trajectoryKey } from '../src/shared/trajectory'
import { ENGINE_IDS, type Agent, type EngineId, type Message, type Settings } from '../src/shared/types'

const ready = { installed: true, loggedIn: true }

describe('what a reply records for the Trajectory', () => {
  let dir: string
  let db: Db
  let gateway: Gateway
  let index: TrajectoryIndex
  let recorder: TrajectoryRecorder

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'trajectory-run-'))
    db = new Db(join(dir, 'test.db'))
    index = new TrajectoryIndex(join(dir, 'trajectory.db'))
    recorder = new TrajectoryRecorder({ index, mask: (_agentId, text) => text.replaceAll('SEGREDO', '••••') })
    gateway = new Gateway()
    await gateway.start()
    db.saveAgent({ id: 'a1', name: 'Lia', handle: 'lia', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: true, archived: false } as unknown as Agent)
    db.createConversation({ id: 'd1', kind: 'dm', name: 'a1', members: ['a1'] })
  })

  afterEach(async () => {
    await gateway.stop()
    index.close()
  })

  const runner = (run: (turn: { mcpUrl?: string }) => AsyncIterable<EngineEvent>, answer = 'ok'): Runner => {
    const engines = Object.fromEntries(ENGINE_IDS.map((id) => [id, fakeEngine(id, { delayMs: 1 })])) as Record<EngineId, Engine>
    engines.claude = { id: 'claude', run } as unknown as Engine
    const settings = { workspaceName: 'Edu', context: '', engines: Object.fromEntries(ENGINE_IDS.map((id) => [id, ready])), routerModel: 'haiku', memoryModel: 'haiku', memory: 'auto', chainDepth: 3 } as unknown as Settings
    return new Runner({
      db,
      trajectory: recorder,
      engines,
      settings: async () => settings,
      emit: () => {},
      workDir: join(dir, 'work'),
      gateway,
      computers: { call: async () => ({ result: { content: [{ type: 'text' as const, text: answer }] } }) } as never
    })
  }

  const replyOf = (): Message => db.messages().find((m) => m.author.kind === 'agent')!

  it('keeps the reply, its attempt, what was sent, the call and what came back', async () => {
    const r = runner(async function* (turn) {
      await callTool(turn.mcpUrl!, 'bash', { command: 'echo SEGREDO' })
      yield { type: 'done', text: 'pronto', usage: { inputTokens: 1, cacheReadTokens: 0, outputTokens: 1 } }
    })

    await r.send('d1', 'olha o SEGREDO')
    await r.idle()

    const reply = replyOf()
    const tree = index.nodes({ messageId: reply.id }).nodes
    expect(tree.map((n) => n.kind)).toEqual(expect.arrayContaining(['reply', 'attempt', 'request', 'call', 'response']))

    const call = tree.find((n) => n.kind === 'call')!
    expect(call.tool).toBe('bash')
    expect(tree.find((n) => n.id === call.parentId)?.tool).toBe('bash')
    const callBody = index.blob(call.id)!
    expect(callBody).not.toContain('SEGREDO')
    expect(callBody).toContain('arguments')
    expect(callBody).toContain('result')

    const request = tree.find((n) => n.kind === 'request')!
    expect(index.blob(request.id)).not.toContain('SEGREDO')
    expect(index.blob(tree.find((n) => n.kind === 'response')!.id)).toContain('pronto')
  })

  it('keeps both attempts and the note written on the first one when the reply is tried again', async () => {
    let tries = 0
    const r = runner(async function* (turn) {
      tries++
      if (tries === 1) {
        yield { type: 'error', message: 'quebrou' }
        return
      }
      await callTool(turn.mcpUrl!, 'bash', { command: 'ls' })
      yield { type: 'done', text: 'pronto', usage: { inputTokens: 1, cacheReadTokens: 0, outputTokens: 1 } }
    })

    await r.send('d1', 'olha')
    await r.idle()
    const reply = replyOf()
    const firstCall = index.nodes({ messageId: reply.id }).nodes.find((n) => n.kind === 'attempt')!
    const note = index.putNote({ id: 'note-1', nodeId: firstCall.id, personId: 'p1', text: 'este passo importa', at: Date.now(), editedAt: null })

    r.retry(reply.id)
    await r.idle()

    const attempts = index.nodes({ messageId: reply.id }).nodes.filter((n) => n.kind === 'attempt')
    expect(attempts).toHaveLength(2)
    expect(index.note(note.id)!.nodeId).toBe(firstCall.id)
    expect(index.node(firstCall.id)).toBeTruthy()
  })

  it('puts the call under its step even when the step’s own pass has not run yet', () => {
    const at = Date.now()
    const step = { id: 's1', label: 'bash', detail: 'ls', tool: 'bash', status: 'running' as const }
    const msg = { id: 'm1', conversationId: 'd1', author: { kind: 'agent', id: 'a1' }, text: '', at, run: { status: 'working', steps: [] } } as Message
    recorder.startReply(msg, { jobId: 'job-1', agentId: 'a1', agentName: 'Lia', engine: 'claude', model: 'sonnet' })
    const token = recorder.callStart(msg, 'a1', 'bash', { command: 'ls' })!
    // The step is in the reply, but syncSteps hasn't written it yet: the call comes back first.
    msg.run = { ...msg.run!, steps: [step] }
    recorder.callStep(token, step.id)
    recorder.callEnd(token, msg, 'ok', false)

    const nodes = index.nodes({ messageId: 'm1' }).nodes
    const call = nodes.find((n) => n.kind === 'call')!
    const parent = nodes.find((n) => n.id === call.parentId)!
    expect(parent).toMatchObject({ kind: 'step', tool: 'bash' })
    expect(parent.key).toBe(trajectoryKey.step('s1'))

    // The step's own pass only updates that node: same id, still the call's parent.
    recorder.syncSteps(msg)
    const steps = index.nodes({ messageId: 'm1' }).nodes.filter((n) => n.kind === 'step')
    expect(steps.map((n) => n.id)).toEqual([parent.id])
    expect(index.node(call.id)!.parentId).toBe(parent.id)
  })

  it('keeps each of two parallel calls of the same tool under its own step, in either order they come back', () => {
    const at = Date.now()
    const pair = (messageId: string, closeInStartOrder: boolean): void => {
      const msg = { id: messageId, conversationId: 'd1', author: { kind: 'agent', id: 'a1' }, text: '', at, run: { status: 'working', steps: [] } } as Message
      recorder.startReply(msg, { jobId: `job-${messageId}`, agentId: 'a1', agentName: 'Lia', engine: 'claude', model: 'sonnet' })
      const first = recorder.callStart(msg, 'a1', 'bash', { command: 'ls a' })!
      msg.run = { ...msg.run!, steps: [{ id: `${messageId}-s1`, label: 'Ran', detail: 'shell', tool: 'bash', status: 'running' }] }
      recorder.callStep(first, `${messageId}-s1`)
      const second = recorder.callStart(msg, 'a1', 'bash', { command: 'ls b' })!
      msg.run = { ...msg.run!, steps: [...msg.run!.steps, { id: `${messageId}-s2`, label: 'Ran', detail: 'shell', tool: 'bash', status: 'running' }] }
      recorder.callStep(second, `${messageId}-s2`)
      recorder.syncSteps(msg)

      // Both calls are the same tool; one comes back before the other, either way.
      const order = closeInStartOrder ? [first, second] : [second, first]
      for (const token of order) recorder.callEnd(token, msg, token === first ? 'a' : 'b', false)

      const nodes = index.nodes({ messageId }).nodes
      const callOf = (detail: string) => nodes.find((n) => n.kind === 'call' && n.detail === detail)!
      expect(nodes.find((n) => n.id === callOf('ls a').parentId)!.key).toBe(trajectoryKey.step(`${messageId}-s1`))
      expect(nodes.find((n) => n.id === callOf('ls b').parentId)!.key).toBe(trajectoryKey.step(`${messageId}-s2`))
    }
    // Second comes back first, and then the first comes back last: the pair the name search used to swap.
    pair('m-reverse', false)
    pair('m-in-order', true)
  })

  it('cuts a payload at capture, keeping how much there was', async () => {
    const r = runner(
      async function* (turn) {
        await callTool(turn.mcpUrl!, 'bash', { command: 'ls' })
        yield { type: 'done', text: 'pronto', usage: { inputTokens: 1, cacheReadTokens: 0, outputTokens: 1 } }
      },
      'x'.repeat(60_000)
    )

    await r.send('d1', 'olha')
    await r.idle()

    const call = index.nodes({ messageId: replyOf().id }).nodes.find((n) => n.kind === 'call')!
    expect(call.blobCut).toBe(true)
    expect(call.blobBytes!).toBeGreaterThan(16_000)
  })
})
