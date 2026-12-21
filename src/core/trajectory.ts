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

// The index methods the recorder writes through: a TrajectoryIndex, or the store's lazy one.
export type TrajectorySink = Pick<TrajectoryIndex, 'putNode' | 'putBlob' | 'nodeByKey' | 'nodeId' | 'closeNode' | 'setStatus' | 'setParent'>

export interface TrajectoryRecorderDeps {
  index: TrajectorySink
  // The Cofre's own values for this agent, masked before anything is written (src/core/vault.ts).
  mask?: (agentId: string, text: string) => string
  // Whether the Trajectory is on (the opt-in setting): while off, nothing is written.
  enabled?: () => boolean
}

type Attempt = { id: string; key: string; startedAt: number; request: number; usedSteps: Set<string>; steps: Map<string, string> }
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
  // Only the head is encoded: a UTF-8 character takes at most 4 bytes, so the first max bytes never
  // reach past the first max UTF-16 units. The byte cut can split a character, and the U+FFFD it
  // leaves at the end is dropped.
  const kept = Buffer.from(text.slice(0, max), 'utf8').subarray(0, max).toString('utf8').replace(/\uFFFD+$/g, '')
  return { text: kept, bytes, cut: true }
}

// Every string inside a value through the mask: the payload is written once and read later.
function deepMask(value: unknown, mask: (text: string) => string): unknown {
  if (typeof value === 'string') return mask(value)
  if (Array.isArray(value)) return value.map((v) => deepMask(v, mask))
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, deepMask(v, mask)]))
  return value
}

// How one person reads the nodes: a payload belongs to whoever asked for the reply or an admin
// (#940's rule, like stepOutput). For anyone else the node arrives as one that kept none, like
// one past its days: the tree, the steps and the notes stay, and there is nothing to open.
export function readerFor(person: string, admin: boolean, askedBy: (messageId: string) => string | undefined): (node: TrajectoryNode) => TrajectoryNode {
  const owners = new Map<string, string | undefined>()
  const none = (n: TrajectoryNode): TrajectoryNode => ({ ...n, hasBlob: false, blobBytes: null, blobCut: false })
  return (node) => {
    if (!node.hasBlob || admin) return node
    const id = node.messageId
    if (!id) return none(node)
    if (!owners.has(id)) owners.set(id, askedBy(id))
    return owners.get(id) === person ? node : none(node)
  }
}

export class TrajectoryRecorder {
  private attempts = new Map<string, Attempt>()
  private calls = new Map<string, OpenCall>()
  private usedSteps = new Set<string>()

  constructor(private deps: TrajectoryRecorderDeps) {}

  // Off (a fresh install, or turned off in Settings): nothing is written. What was recorded stays.
  private recording(): boolean {
    return this.deps.enabled?.() !== false
  }

  // The attempt being recorded, or, for a reply that already ended, the row it left in the index:
  // later updates (a retry scheduled, a step added by the core) still belong to that attempt, and are
  // not kept in the process once the reply is over.
  private attemptOf(msg: Message): Attempt | undefined {
    const known = this.attempts.get(msg.id)
    if (known) return known
    if (!msg.run) return undefined
    const startedAt = msg.run.startedAt ?? msg.at
    const key = trajectoryKey.attempt(msg.id, startedAt)
    const id = this.deps.index.nodeId(key)
    if (!id) return undefined
    return { id, key, startedAt, request: 0, usedSteps: new Set(), steps: new Map() }
  }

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
    if (!this.recording()) return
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
    this.attempts.set(msg.id, { id: node.id, key, startedAt, request: 0, usedSteps: new Set(), steps: new Map() })
  }

  // What was sent to the model this turn: the system prompt and the blocks. Written once per engine
  // turn (a reserve or another account starts another one).
  request(msg: Message, opts: { engine: string; model: string; system: string; prompt: string }): void {
    const attempt = this.recording() ? this.attempts.get(msg.id) : undefined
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
    this.deps.index.putBlob(node.id, body.text, body.bytes, body.cut, at)
  }

  // A tool call, from just before it runs: an answer that never comes back is closed when the reply
  // ends, instead of staying "running" forever.
  callStart(msg: Message, agentId: string, name: string, args: Record<string, unknown>): string | undefined {
    const attempt = this.recording() ? this.attempts.get(msg.id) : undefined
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
    this.deps.index.putBlob(node.id, body.text, body.bytes, body.cut, at)
    this.calls.set(key, { key, messageId: msg.id, agentId, at, arguments: args })
    return key
  }

  // The step this call runs as. runs.ts tells it as soon as the step exists (a call starts before its step is
  // made), and the pairing is then by id: two calls of the same tool in parallel each keep their own step,
  // whatever order they come back in.
  callStep(token: string | undefined, stepId: string): void {
    const open = token && this.recording() ? this.calls.get(token) : undefined
    if (open) open.stepId = stepId
  }

  callEnd(token: string | undefined, msg: Message, result: string, isError: boolean): void {
    if (!token || !this.recording()) return
    const open = this.calls.get(token)
    if (!open) return
    this.calls.delete(token)
    const nodeId = this.deps.index.nodeId(token)
    if (!nodeId) return
    const at = Date.now()
    const body = this.payload(open.agentId, { arguments: open.arguments, result }, TRAJECTORY_CALL_MAX)
    this.deps.index.putBlob(nodeId, body.text, body.bytes, body.cut, at)
    // The call under the step runs.ts gave it, by id. The step's node is written here when the step's own pass
    // hasn't come yet (runs.ts saves a step before the call runs, so this is a guard for any order), and a call
    // never lands beside its step as a sibling. One call per step: a step already taken is never taken again.
    // A call that never got a step (refused before running) stays where it started, under the attempt.
    if (open.stepId && !this.usedSteps.has(open.stepId)) {
      const attempt = this.attempts.get(msg.id)
      const step = msg.run?.steps.find((s) => s.id === open.stepId)
      const stepNodeId = this.deps.index.nodeId(trajectoryKey.step(open.stepId)) ?? (attempt && step ? this.putStep(msg, attempt, step).id : undefined)
      if (stepNodeId) {
        this.usedSteps.add(open.stepId)
        attempt?.usedSteps.add(open.stepId)
        this.deps.index.setParent(token, stepNodeId)
      }
    }
    this.deps.index.closeNode(token, isError ? 'error' : 'done', at)
  }

  // What a step says, cleaned, and the line that tells whether it changed since the last write.
  private stepFields(msg: Message, s: Step): { agentId: string | null; title: string; detail: string | null; tool: string | null; ms: number | null; sig: string } {
    const agentId = msg.author.kind === 'agent' ? msg.author.id : null
    const title = this.clean(agentId, s.label)
    const detail = s.detail ? this.clean(agentId, s.detail) : null
    const tool = s.tool ?? null
    const ms = s.ms ?? null
    return { agentId, title, detail, tool, ms, sig: JSON.stringify([agentId, title, detail, tool, s.status, ms]) }
  }

  // One step's node, as both the reply's own pass and a call that comes back early write it.
  private putStep(msg: Message, attempt: Attempt, s: Step, fields = this.stepFields(msg, s)): TrajectoryNode {
    const ended = s.status === 'running' ? null : Date.now()
    const node = this.deps.index.putNode({
      key: trajectoryKey.step(s.id),
      parentId: attempt.id,
      kind: 'step',
      conversationId: msg.conversationId,
      threadId: msg.threadId ?? null,
      messageId: msg.id,
      agentId: fields.agentId,
      title: fields.title,
      detail: fields.detail,
      tool: fields.tool,
      status: s.status,
      at: msg.at,
      endedAt: ended,
      ms: fields.ms
    })
    attempt.steps.set(s.id, fields.sig)
    return node
  }

  // The reply's steps as they are now: what it thought, what it said, the calls that came before
  // the gateway. A tool call is its own node, so those steps aren't repeated here. A step that has
  // not changed since its last write is not written again.
  syncSteps(msg: Message): void {
    const attempt = this.recording() ? this.attemptOf(msg) : undefined
    if (!attempt || !msg.run) return
    for (const s of msg.run.steps) {
      const fields = this.stepFields(msg, s)
      if (attempt.steps.get(s.id) === fields.sig) continue
      this.putStep(msg, attempt, s, fields)
    }
  }

  // The reply ended, however it ended: what it answered, and the attempt's own end.
  finish(msg: Message): void {
    if (!this.recording()) {
      const known = this.attempts.get(msg.id)
      if (known) {
        for (const id of known.usedSteps) this.usedSteps.delete(id)
        this.attempts.delete(msg.id)
      }
      for (const call of [...this.calls.values()]) if (call.messageId === msg.id) this.calls.delete(call.key)
      return
    }
    const attempt = this.attemptOf(msg)
    if (!attempt || !msg.run) return
    const status = START[msg.run.status]
    const now = Date.now()
    const at = msg.run.endedAt ?? now
    const agentId = msg.author.kind === 'agent' ? msg.author.id : null
    const body = this.payload(agentId, { text: msg.text, status: msg.run.status, error: msg.run.error ?? null, reason: msg.run.cutReason ?? null, receipt: msg.run.receipt ?? null }, TRAJECTORY_RESPONSE_MAX)
    const key = trajectoryKey.response(msg.id, attempt.startedAt)
    const kept = this.deps.index.nodeByKey(key)
    const response = this.deps.index.putNode({
      key,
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
    // The response payload is written once, when the reply first ends: a later update to a reply
    // that already ended neither restarts its 30 days nor brings back one that was pruned.
    if (!kept || kept.status === 'running') this.deps.index.putBlob(response.id, body.text, body.bytes, body.cut, now)
    this.deps.index.closeNode(attempt.key, status, at)
    this.deps.index.setStatus(trajectoryKey.reply(msg.id), status, at)
    // A call the reply ended under never came back: it keeps its error, not a forever spinner.
    for (const call of [...this.calls.values()]) {
      if (call.messageId !== msg.id) continue
      this.calls.delete(call.key)
      this.deps.index.closeNode(call.key, 'error', at)
    }
    // Nothing more is written for this attempt: what the process kept for it is released here.
    for (const id of attempt.usedSteps) this.usedSteps.delete(id)
    if (this.attempts.get(msg.id) === attempt) this.attempts.delete(msg.id)
  }
}
