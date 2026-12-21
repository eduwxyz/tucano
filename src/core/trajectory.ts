// What writes the Trajectory. It is called as the reply happens, never read back from the message:
// trying again replaces the reply's steps, and an attempt that is gone from the chat still has to
// be in the tree (someone may have written a note on it).
//
// Everything is cut and masked here, once. The page reads whole payloads, and never has to guess
// how much of a request or of a tool's answer survived.
import { randomUUID } from 'node:crypto'
import {
  TRAJECTORY_CALL_MAX,
  TRAJECTORY_REQUEST_MAX,
  TRAJECTORY_RESPONSE_MAX,
  trajectoryKey,
  type TrajectoryNode,
  type TrajectoryStatus
} from '../shared/trajectory'
import type { Message, RunStatus, Step } from '../shared/types'
import { keyArg, maskSecrets } from './step-text'
import type { TrajectoryIndex } from './trajectory-db'

export interface TrajectoryRecorderDeps {
  index: TrajectoryIndex
  // The Cofre's own values for this agent, masked before anything is written (src/core/vault.ts).
  mask?: (agentId: string, text: string) => string
}

type Attempt = { id: string; key: string; startedAt: number; request: number }
type OpenCall = { key: string; messageId: string; agentId: string; at: number; arguments: Record<string, unknown>; stepId?: string }

const START: Record<RunStatus, TrajectoryStatus> = {
  working: 'running',
  waiting_input: 'done',
  waiting_approval: 'done',
  done: 'done',
  stopped: 'done',
  paused: 'done',
  failed: 'error',
  limit_reached: 'error',
  interrupted: 'error'
}

// The end of a text in bytes, never in the middle of a character.
function cut(text: string, max: number): { text: string; bytes: number; cut: boolean } {
  const bytes = Buffer.byteLength(text, 'utf8')
  if (bytes <= max) return { text, bytes, cut: false }
  const kept = Buffer.from(text, 'utf8').subarray(0, max).toString('utf8').replace(/\uFFFD+$/g, '')
  return { text: kept, bytes, cut: true }
}

// Every string inside a value through the mask: the payload is written once and read later.
function deepMask(value: unknown, mask: (text: string) => string): unknown {
  if (typeof value === 'string') return mask(value)
  if (Array.isArray(value)) return value.map((v) => deepMask(v, mask))
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, deepMask(v, mask)]))
  return value
}

export class TrajectoryRecorder {
  private attempts = new Map<string, Attempt>()
  private calls = new Map<string, OpenCall>()
  private usedSteps = new Set<string>()

  constructor(private deps: TrajectoryRecorderDeps) {}

  private clean(agentId: string | null, text: string): string {
    const masked = agentId && this.deps.mask ? this.deps.mask(agentId, text) : text
    return maskSecrets(masked)
  }

  private payload(agentId: string | null, value: unknown, max: number): { text: string; bytes: number; cut: boolean } {
    const mask = (t: string): string => this.clean(agentId, t)
    return cut(JSON.stringify(deepMask(value, mask)), max)
  }

  // A reply starts: the work it belongs to, the reply itself, and its first attempt.
  startReply(msg: Message, opts: { jobId: string; jobTitle?: string; agentId: string; agentName: string; engine: string; model: string }): void {
    const threadId = msg.threadId ?? null
    const job = this.deps.index.putNode({
      key: trajectoryKey.job(opts.jobId),
      kind: 'job',
      conversationId: msg.conversationId,
      threadId,
      messageId: opts.jobId,
      agentId: opts.agentId,
      title: this.clean(opts.agentId, opts.jobTitle || opts.jobId),
      at: msg.at
    })
    const reply = this.deps.index.putNode({
      key: trajectoryKey.reply(msg.id),
      parentId: job.id,
      kind: 'reply',
      conversationId: msg.conversationId,
      threadId,
      messageId: msg.id,
      agentId: opts.agentId,
      title: this.clean(opts.agentId, opts.agentName),
      status: 'running',
      at: msg.at
    })
    this.startAttempt(msg, reply.id, opts)
  }

  private startAttempt(msg: Message, replyId: string, opts: { agentId: string; engine: string; model: string }): void {
    const startedAt = msg.run?.startedAt ?? msg.at
    const key = trajectoryKey.attempt(msg.id, startedAt)
    const node = this.deps.index.putNode({
      key,
      parentId: replyId,
      kind: 'attempt',
      conversationId: msg.conversationId,
      threadId: msg.threadId ?? null,
      messageId: msg.id,
      agentId: opts.agentId,
      title: this.clean(opts.agentId, `${opts.engine} · ${opts.model}`),
      status: 'running',
      at: startedAt
    })
    this.attempts.set(msg.id, { id: node.id, key, startedAt, request: 0 })
  }

  // What was sent to the model this turn: the system prompt and the blocks. Written once per engine
  // turn (a reserve or another account starts another one).
  request(msg: Message, opts: { engine: string; model: string; system: string; prompt: string }): void {
    const attempt = this.attempts.get(msg.id)
    if (!attempt) return
    attempt.request++
    const at = Date.now()
    const body = this.payload(msg.author.kind === 'agent' ? msg.author.id : null, { engine: opts.engine, model: opts.model, system: opts.system, prompt: opts.prompt }, TRAJECTORY_REQUEST_MAX)
    const node = this.deps.index.putNode({
      key: trajectoryKey.request(msg.id, attempt.startedAt, attempt.request),
      parentId: attempt.id,
      kind: 'request',
      conversationId: msg.conversationId,
      threadId: msg.threadId ?? null,
      messageId: msg.id,
      agentId: msg.author.kind === 'agent' ? msg.author.id : null,
      title: this.clean(msg.author.kind === 'agent' ? msg.author.id : null, `${opts.engine} · ${opts.model}`),
      status: 'done',
      at,
      endedAt: at
    })
    this.deps.index.putBlob(node.id, body.text, body.bytes, body.cut)
  }

  // A tool call, from just before it runs: an answer that never comes back is closed when the reply
  // ends, instead of staying "running" forever.
  callStart(msg: Message, agentId: string, name: string, args: Record<string, unknown>): string | undefined {
    const attempt = this.attempts.get(msg.id)
    if (!attempt) return undefined
    const key = trajectoryKey.call(randomUUID())
    const at = Date.now()
    const body = this.payload(agentId, { arguments: args }, TRAJECTORY_CALL_MAX)
    const detail = keyArg(args)
    const node = this.deps.index.putNode({
      key,
      parentId: attempt.id,
      kind: 'call',
      conversationId: msg.conversationId,
      threadId: msg.threadId ?? null,
      messageId: msg.id,
      agentId,
      title: this.clean(agentId, name),
      detail: detail ? this.clean(agentId, detail) : null,
      tool: name,
      status: 'running',
      at
    })
    this.deps.index.putBlob(node.id, body.text, body.bytes, body.cut)
    this.calls.set(key, { key, messageId: msg.id, agentId, at, arguments: args })
    return key
  }

  // The step this call runs as. runs.ts tells it as soon as the step exists (a call starts before its step is
  // made), and the pairing is then by id: two calls of the same tool in parallel each keep their own step,
  // whatever order they come back in.
  callStep(token: string | undefined, stepId: string): void {
    const open = token ? this.calls.get(token) : undefined
    if (open) open.stepId = stepId
  }

  callEnd(token: string | undefined, msg: Message, result: string, isError: boolean): void {
    if (!token) return
    const open = this.calls.get(token)
    if (!open) return
    this.calls.delete(token)
    const node = this.deps.index.nodeByKey(token)
    if (!node) return
    const body = this.payload(open.agentId, { arguments: open.arguments, result }, TRAJECTORY_CALL_MAX)
    this.deps.index.putBlob(node.id, body.text, body.bytes, body.cut)
    // The call under the step runs.ts gave it, by id. The step's node is written here when the step's own pass
    // hasn't come yet (runs.ts saves a step before the call runs, so this is a guard for any order), and a call
    // never lands beside its step as a sibling. One call per step: a step already taken is never taken again.
    // A call that never got a step (refused before running) stays where it started, under the attempt.
    if (open.stepId && !this.usedSteps.has(open.stepId)) {
      const attempt = this.attempts.get(msg.id)
      const step = msg.run?.steps.find((s) => s.id === open.stepId)
      const stepNode =
        this.deps.index.nodeByKey(trajectoryKey.step(open.stepId)) ?? (attempt && step ? this.putStep(msg, attempt, step) : undefined)
      if (stepNode) {
        this.usedSteps.add(open.stepId)
        this.deps.index.setParent(token, stepNode.id)
      }
    }
    this.deps.index.closeNode(token, isError ? 'error' : 'done', Date.now())
  }

  // One step's node, as both the reply's own pass and a call that comes back early write it.
  private putStep(msg: Message, attempt: Attempt, s: Step): TrajectoryNode {
    const agentId = msg.author.kind === 'agent' ? msg.author.id : null
    const ended = s.status === 'running' ? null : Date.now()
    return this.deps.index.putNode({
      key: trajectoryKey.step(s.id),
      parentId: attempt.id,
      kind: 'step',
      conversationId: msg.conversationId,
      threadId: msg.threadId ?? null,
      messageId: msg.id,
      agentId,
      title: this.clean(agentId, s.label),
      detail: s.detail ? this.clean(agentId, s.detail) : null,
      tool: s.tool ?? null,
      status: s.status,
      at: msg.at,
      endedAt: ended,
      ms: s.ms ?? null
    })
  }

  // The reply's steps as they are now: what it thought, what it said, the calls that came before
  // the gateway. A tool call is its own node, so those steps aren't repeated here.
  syncSteps(msg: Message): void {
    const attempt = this.attempts.get(msg.id)
    if (!attempt || !msg.run) return
    for (const s of msg.run.steps) this.putStep(msg, attempt, s)
  }

  // The reply ended, however it ended: what it answered, and the attempt's own end.
  finish(msg: Message): void {
    const attempt = this.attempts.get(msg.id)
    if (!attempt || !msg.run) return
    const status = START[msg.run.status]
    const at = msg.run.endedAt ?? Date.now()
    const agentId = msg.author.kind === 'agent' ? msg.author.id : null
    const body = this.payload(agentId, { text: msg.text, status: msg.run.status, error: msg.run.error ?? null, reason: msg.run.cutReason ?? null, receipt: msg.run.receipt ?? null }, TRAJECTORY_RESPONSE_MAX)
    const response = this.deps.index.putNode({
      key: trajectoryKey.response(msg.id, attempt.startedAt),
      parentId: attempt.id,
      kind: 'response',
      conversationId: msg.conversationId,
      threadId: msg.threadId ?? null,
      messageId: msg.id,
      agentId,
      title: this.clean(agentId, msg.run.status),
      status,
      at,
      endedAt: at
    })
    this.deps.index.putBlob(response.id, body.text, body.bytes, body.cut)
    this.deps.index.closeNode(attempt.key, status, at)
    this.deps.index.setStatus(trajectoryKey.reply(msg.id), status, at)
    // A call the reply ended under never came back: it keeps its error, not a forever spinner.
    for (const call of [...this.calls.values()]) {
      if (call.messageId !== msg.id) continue
      this.calls.delete(call.key)
      this.deps.index.closeNode(call.key, 'error', at)
    }
  }
}
