import { describe, expect, test } from 'vitest'
import fixture from '../../../../fixtures/voice-session-queue.json'
import {
  DEFAULT_VOICE_QUEUE_CONFIG,
  VoiceQueueError,
  VoiceSessionQueue,
  classifyVoiceSendFailure,
  isValidClientMessageId,
  makeClientMessageId,
  type VoiceQueueConfigFields,
  type VoiceSendFailureKind,
} from '../VoiceSessionQueue'

interface FixtureStep {
  op: string
  serverId?: string
  accountKey?: string
  conversationId?: string
  agentId?: string
  text?: string
  newText?: string
  clientMessageId?: string
  newClientMessageId?: string
  serverMessageId?: string
  deduplicated?: boolean
  kind?: VoiceSendFailureKind
  httpStatus?: number
  errorCode?: string
  error?: string
  eventId?: string
  nowMs?: number
  expectError?: string
  expectBool?: boolean
}

interface FixtureExpectedItem {
  clientMessageId: string
  serverId?: string
  conversationId?: string | null
  agentId?: string | null
  text?: string
  status?: string
  attempts?: number
  nextAttemptAtMs?: number
  serverMessageId?: string | null
  deduplicated?: boolean
  lastError?: string | null
}

interface FixtureScenario {
  name: string
  config?: VoiceQueueConfigFields
  steps: FixtureStep[]
  expectItems?: FixtureExpectedItem[]
  expectDue?: Array<{ serverId: string; nowMs: number; ids: string[] }>
  expectCursors?: Array<{ serverId: string; accountKey: string; eventId: string | null }>
}

const scenarios = fixture.scenarios as FixtureScenario[]

describe('VoiceSessionQueue', () => {
  test('fixture contains at least 28 scenarios', () => {
    expect(scenarios.length).toBeGreaterThanOrEqual(28)
  })

  test('all shared fixture scenarios execute identically', () => {
    for (const scenario of scenarios) {
      const queue = new VoiceSessionQueue(scenario.config ?? {})

      for (let idx = 0; idx < scenario.steps.length; idx++) {
        const step = scenario.steps[idx]
        let caughtError: string | undefined
        try {
          switch (step.op) {
            case 'enqueue':
              queue.enqueue({
                serverId: step.serverId ?? '',
                conversationId: step.conversationId,
                agentId: step.agentId,
                text: step.text ?? '',
                clientMessageId: step.clientMessageId ?? '',
                nowMs: step.nowMs ?? 0,
              })
              break
            case 'markSending':
              queue.markSending(step.clientMessageId ?? '', step.nowMs ?? 0, step.serverId)
              break
            case 'markDelivered':
              queue.markDelivered(
                step.clientMessageId ?? '',
                step.serverMessageId ?? null,
                step.deduplicated ?? false,
                step.nowMs ?? 0,
                step.serverId,
              )
              break
            case 'markFailed':
              queue.markFailed(
                step.clientMessageId ?? '',
                step.kind ?? 'transient',
                step.error ?? null,
                step.nowMs ?? 0,
                step.serverId,
              )
              break
            case 'markFailedHttp': {
              const kind = classifyVoiceSendFailure(step.httpStatus, step.errorCode)
              queue.markFailed(
                step.clientMessageId ?? '',
                kind,
                step.error ?? null,
                step.nowMs ?? 0,
                step.serverId,
              )
              break
            }
            case 'cancel':
              queue.cancel(step.clientMessageId ?? '', step.nowMs ?? 0, step.serverId)
              break
            case 'revise':
              queue.revise(
                step.clientMessageId ?? '',
                step.newText ?? '',
                step.newClientMessageId ?? '',
                step.nowMs ?? 0,
                step.serverId,
              )
              break
            case 'prune':
              queue.prune(step.nowMs ?? 0)
              break
            case 'compact':
              queue.compact()
              break
            case 'recordCursor': {
              const result = queue.recordCursor(
                step.serverId ?? '',
                step.accountKey ?? '',
                step.eventId ?? '',
                step.nowMs ?? 0,
              )
              if (step.expectBool !== undefined) {
                expect(result, `${scenario.name} step ${idx}`).toBe(step.expectBool)
              }
              break
            }
            case 'handleSseReset':
              queue.handleSseReset(step.serverId ?? '', step.accountKey ?? '', step.nowMs ?? 0)
              break
            case 'clearAccount':
              queue.clearAccount(step.serverId ?? '', step.accountKey ?? '')
              break
            case 'clearServer':
              queue.clearServer(step.serverId ?? '')
              break
            default:
              throw new Error(`Unknown step op ${step.op} in ${scenario.name}`)
          }
        } catch (err) {
          if (err instanceof VoiceQueueError) {
            caughtError = err.code
          } else {
            throw err
          }
        }
        expect(caughtError, `${scenario.name} step ${idx} (${step.op})`).toBe(step.expectError)
      }

      if (scenario.expectItems) {
        const actualItems = queue.allItems
        expect(actualItems.length, `${scenario.name} item count`).toBe(scenario.expectItems.length)
        for (const expected of scenario.expectItems) {
          const actual = actualItems.find((i) => i.clientMessageId === expected.clientMessageId)
          expect(actual, `${scenario.name} missing ${expected.clientMessageId}`).toBeDefined()
          if (expected.serverId !== undefined) expect(actual!.serverId).toBe(expected.serverId)
          if ('conversationId' in expected) expect(actual!.conversationId).toBe(expected.conversationId)
          if ('agentId' in expected) expect(actual!.agentId).toBe(expected.agentId)
          if (expected.text !== undefined) expect(actual!.text).toBe(expected.text)
          if (expected.status !== undefined) expect(actual!.status).toBe(expected.status)
          if (expected.attempts !== undefined) expect(actual!.attempts).toBe(expected.attempts)
          if (expected.nextAttemptAtMs !== undefined) expect(actual!.nextAttemptAtMs).toBe(expected.nextAttemptAtMs)
          if (expected.serverMessageId !== undefined) expect(actual!.serverMessageId).toBe(expected.serverMessageId)
          if (expected.deduplicated !== undefined) expect(actual!.deduplicated).toBe(expected.deduplicated)
          if ('lastError' in expected) expect(actual!.lastError).toBe(expected.lastError)
        }
      }

      if (scenario.expectDue) {
        for (const due of scenario.expectDue) {
          const ids = queue.dueItems(due.serverId, due.nowMs).map((i) => i.clientMessageId)
          expect(ids, `${scenario.name} dueItems(${due.serverId}, ${due.nowMs})`).toEqual(due.ids)
        }
      }

      if (scenario.expectCursors) {
        for (const cursor of scenario.expectCursors) {
          expect(
            queue.cursorFor(cursor.serverId, cursor.accountKey),
            `${scenario.name} cursor(${cursor.serverId}, ${cursor.accountKey})`,
          ).toBe(cursor.eventId)
        }
      }
    }
  })

  test('snapshot JSON roundtrip preserves items, retry state, and scoped cursors', () => {
    const queue = new VoiceSessionQueue()
    queue.enqueue({ serverId: 'srv-1', agentId: 'nina', text: 'Áudio 4G', clientMessageId: 'v-rt-1', nowMs: 1000 })
    queue.markSending('v-rt-1', 1000)
    queue.markFailed('v-rt-1', 'transient', 'offline', 1200)
    queue.recordCursor('srv-1', 'owner', '001122334455:7', 1300)

    const json = queue.encodeSnapshotJSON()
    const restored = VoiceSessionQueue.fromSnapshotJSON(json)
    expect(restored.snapshot()).toEqual(queue.snapshot())
    expect(restored.cursorFor('srv-1', 'owner')).toBe('001122334455:7')
  })

  test('clearAccount clears only the targeted account cursor and leaves other scopes intact', () => {
    const queue = new VoiceSessionQueue()
    queue.recordCursor('srv-a', 'owner', '111111111111:1', 100)
    queue.recordCursor('srv-a', 'person:bob', '111111111111:2', 100)
    queue.clearAccount('srv-a', 'person:bob')
    expect(queue.cursorFor('srv-a', 'owner')).toBe('111111111111:1')
    expect(queue.cursorFor('srv-a', 'person:bob')).toBeNull()
  })

  test('config defaults and HTTP/errorCode classification match Swift 1:1', () => {
    expect(new VoiceSessionQueue().config).toEqual(DEFAULT_VOICE_QUEUE_CONFIG)
    expect(classifyVoiceSendFailure(null)).toBe('transient')
    expect(classifyVoiceSendFailure(429)).toBe('transient')
    expect(classifyVoiceSendFailure(503)).toBe('transient')
    expect(classifyVoiceSendFailure(400)).toBe('permanent')
    expect(classifyVoiceSendFailure(401)).toBe('permanent')
    expect(classifyVoiceSendFailure(403)).toBe('permanent')
    expect(classifyVoiceSendFailure(404)).toBe('permanent')
    expect(classifyVoiceSendFailure(500, 'archived')).toBe('permanent')
  })

  test('makeClientMessageId produces valid deterministic IDs when seeded', () => {
    const id = makeClientMessageId('voice', 'abc 123/def')
    expect(id).toBe('voice-abc123def')
    expect(isValidClientMessageId(id)).toBe(true)
  })
})
