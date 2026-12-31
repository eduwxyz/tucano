import { describe, expect, test } from 'vitest'
import { data, cardMessage } from './decisions'
import { accessChoices, adminCard, approvalParams, approvalsFor, batchResult, forwardedCards, keepSettled, mayDecide, mergeApprovals, orderedIndexes, pendingApprovals, replacedCards, requirements, routineReview, supported, target, wasForwarded } from '../Cards'
import { Approval, Inbox, type JSON, Message, Proposal, Run } from '../Models'
import { Incoming } from '../Wire'

describe('proposal cards on the wire', () => {
  const message = cardMessage(data.message)
  const cards = message.run!.proposals

  test('decodes every kind and keeps the wire index when presenting dependencies first', () => {
    expect(cards.map((p) => p.kind)).toEqual(['agent', 'routine', 'routines', 'channel', 'archive', 'team'])
    expect(cards.every(supported)).toBe(true)
    expect(cards.map(adminCard)).toEqual([true, false, false, false, true, true])
    expect(orderedIndexes(cards)).toEqual([5, 0, 3, 1, 2, 4])
    expect(cards[0].raw.before).toEqual({ role: 'Engineer', limit: 5000 })
    expect(cards[0].raw.changes).toMatchObject({ grants: { issues: 'read' } })
    expect(cards[0].raw.skills).toEqual([{ skillId: 'review', on: true }])
    expect(requirements(cards[3], message, [])).toEqual({ wait: ['Nina'], missing: [] })
    const missing = message.copy({ run: new Run({ proposals: [cards[3]] }) })
    expect(requirements(cards[3], missing, []).missing).toEqual(['Nina'])
    expect(requirements(cards[3], missing, ['nina'])).toEqual({ wait: [], missing: [] })
  })

  test('supports singular and mixed cards, with unknown or malformed entries taking no actions', () => {
    expect(cardMessage(data.legacy).run?.proposals[0].kind).toBe('channel')
    const list = cardMessage(data.mixed).run!.proposals
    expect(list[0]).toMatchObject({ auto: true, state: 'applied', undoUntil: 4102444800000 })
    expect(list[0].raw.undo).toBeUndefined()
    expect(list.map(supported)).toEqual([true, false, true])
    expect(list[2]).toMatchObject({ error: 'Name taken', state: null })
    const run = Run.decode({ proposals: [null, { kind: 'archive' }, { kind: 'channel', name: 'ok', members: [] }] })
    expect(run.proposals.map(supported)).toEqual([false, false, true])
    expect(supported(new Proposal({ kind: 'channel', name: 'ok', members: [], state: 'future' }))).toBe(false)
    expect(Run.decode({ proposals: [], proposal: data.legacy.run.proposal }).proposals).toEqual([])
    expect(supported(new Proposal({ kind: 'agent', agentId: 'lia', changes: { grants: { issues: 'unknown' } } }))).toBe(false)
    expect(supported(new Proposal({ kind: 'agent', agentId: 'lia', changes: { folders: [{ path: '/private' }] } }))).toBe(false)
    expect(supported(new Proposal({ kind: 'routine', routine: { name: 'Daily', conversationId: '', agentId: 'lia', prompt: 'Prepare', schedule: { time: '09:00' } } }))).toBe(true)
  })

  test('compares the active timing on each side of a routine edit without the inactive schedule', () => {
    const schedule = { days: [1, 3], time: '09:00' }
    const scheduled = { name: 'Review', schedule }
    expect(routineReview(scheduled)).toEqual({ name: 'Review', when: schedule })
    const triggers: JSON[] = [{ kind: 'quiet', minutes: 35 }, { kind: 'poll', everyMinutes: 5 }, { kind: 'webhook' }]
    for (const trigger of triggers) {
      const triggered = { ...scheduled, trigger }
      expect(routineReview(triggered)).toEqual({ name: 'Review', when: trigger })
      expect(routineReview({ ...triggered, schedule: { time: '10:00' } })).toEqual(routineReview(triggered))
    }
    const webhook = { kind: 'webhook', token: 'hidden', outside: { url: 'hidden' }, includeHistory: false }
    expect(routineReview({ ...scheduled, trigger: webhook })).toEqual({
      name: 'Review', when: { kind: 'webhook', outside: true, includeHistory: false },
    })
    expect(routineReview(undefined)).toBeUndefined()
  })

  test('keeps a draft alongside the proposals and cannot reopen a settled card or an undone draft', () => {
    const current = cardMessage({ ...data.mixed, run: { ...data.mixed.run, agentDraft: { name: 'Ana', state: 'undone', auto: true } } })
    const pending = cardMessage({ ...data.mixed, run: { proposals: [{ kind: 'channel', id: 'settled', name: 'done', members: [] }], agentDraft: { name: 'Ana' } } })
    const kept = keepSettled(pending, current)
    expect(kept.run?.proposals[0].state).toBe('applied')
    expect(kept.run?.agentDraft?.state).toBe('undone')
    const replacement = cardMessage({ ...data.mixed, run: { proposals: [{ kind: 'channel', id: 'replacement', name: 'done', members: [] }] } })
    expect(keepSettled(replacement, current).run?.proposals[0].state).toBeNull()
    const later = message.copy({ id: 'later', at: message.at + 1, run: new Run({ proposals: [cards[0]] }) })
    expect(replacedCards(message, [message, later])).toEqual(new Set([target(cards[0])]))
    expect(replacedCards(message, [later.copy({ conversationId: 'elsewhere' })]).size).toBe(0)
  })

  test('forwards only an inbox card, preserving nonzero index, and reads partial batch results', () => {
    const item = Inbox.decode(data.inbox).proposals[0]
    expect(item).toMatchObject({ id: 'work', index: 4, by: 'member', proposal: { kind: 'archive' } })
    expect(forwardedCards([item, item], new Map())).toEqual([item])
    expect(Inbox.decode({ proposals: [{ id: 'legacy', proposal: cards[0].raw }] }).proposals[0].index).toBe(0)
    expect(Inbox.decode({ proposals: [{ id: 'bad', index: '4' }] }).proposals[0].index).toBe(-1)
    expect(batchResult(data.batch)).toEqual({ applied: [1], failed: [{ index: 3, error: 'Name taken' }], forwarded: [4] })
    expect(batchResult({})).toBeNull()
    expect(wasForwarded('Só um admin aplica isso: os admins foram avisados.')).toBe(true)
    expect(wasForwarded('Sem conexão com o seu Tucano.')).toBe(false)
  })

  test('live message and inbox events use the same decoders as a snapshot', () => {
    const incoming = (event: unknown) => Incoming.parse('message', JSON.stringify({ event }))
    expect(incoming({ type: 'message', message: data.message })).toMatchObject({ event: { message } })
    expect(incoming({ type: 'inbox', inbox: data.inbox })).toMatchObject({ event: { inbox: Inbox.decode(data.inbox) } })
  })
})

describe('approval cards', () => {
  const a = Approval.decode(data.access)
  const inbox = new Inbox({ approvals: [a] })

  test('finds the approval from the message even without waiting_approval or approvalId, once', () => {
    const message = new Message({ id: a.messageId, conversationId: a.conversationId, run: new Run({ status: 'done' }) })
    expect(approvalsFor(message, mergeApprovals([a], [a]))).toEqual([a])
    expect(approvalsFor(message.copy({ conversationId: 'other' }), [a])).toEqual([])
    const explicit = message.copy({ run: new Run({ approvalId: a.id }) })
    expect(approvalsFor(explicit, [a.copy({ messageId: '' })])).toHaveLength(1)
    expect(approvalsFor(explicit, [a.copy({ messageId: 'other' })])).toEqual([])
  })

  test('keeps the check and named sources, with only web URLs without credentials or internal ids', () => {
    const approval = Approval.decode({
      ...data.access, tool: 'delete_task', checked: 'The task was delivered yesterday.',
      sources: [null, { name: '' }, { name: 'Tasks' }, { name: 'Page', link: 'https://example.com/tasks' },
        { name: 'Research', link: 'doc_123' }, { name: 'Unknown', link: 'javascript:alert(1)' },
        { name: 'Private', link: 'https://person:password@example.com/' }],
    })
    expect(approval.checked).toBe('The task was delivered yesterday.')
    expect(approval.sources).toEqual([
      { name: 'Tasks' }, { name: 'Page', link: 'https://example.com/tasks' },
      { name: 'Research', link: 'doc_123' }, { name: 'Unknown' }, { name: 'Private' },
    ])
    expect(a.sources).toEqual([])
    expect(a.checked).toBeNull()
  })

  test('prefers the terminal event over a stale inbox on reconnect, without retaining missing rows', () => {
    const done = a.copy({ state: 'approved', result: 'done' })
    expect(mergeApprovals([done], [a])).toEqual([done])
    expect(mergeApprovals([a], [], [done])).toEqual([done])
    expect(mergeApprovals([], [], [done])).toEqual([])
    expect(pendingApprovals([done], 'p', inbox)).toEqual([])
    expect(mayDecide(a, 'p', inbox)).toBe(true)
    expect(mayDecide(a, 'p', new Inbox())).toBe(false)
    expect(mayDecide(a.copy({ account: 'q' }), 'p', inbox)).toBe(false)
    expect(mayDecide(a.copy({ expiresAt: 1 }), 'p', inbox)).toBe(false)
    expect(mayDecide(a, null, null)).toBe(true)
  })

  test('asks each time only for read/write and never uses ordinary always for a grant or connection', () => {
    const approved = { id: a.id, decision: 'approved' }
    expect(accessChoices(a)).toEqual(['ask', 'allow', 'refuse'])
    expect(approvalParams(a, true, null, true, true)).toEqual({ ...approved, askEach: true })
    expect(approvalParams(a, true, null, true)).toEqual(approved)
    expect(approvalParams(a, false, ' later ', true, true)).toEqual({ id: a.id, decision: 'refused', reason: 'later' })
    const read = a.copy({ args: { level: 'read' } })
    expect(accessChoices(read)).toEqual(['read', 'refuse'])
    expect(approvalParams(read, true)).toEqual(approved)
    expect(approvalParams(read, true, null, false, true)).toBeNull()
    expect(approvalParams(a.copy({ args: {} }), true)).toBeNull()
    expect(approvalParams(a.copy({ tool: 'connect_account' }), true)).toBeNull()
    expect(approvalParams(a.copy({ connectorId: 'cofre' }), true)).toBeNull()
    expect(approvalParams(a.copy({ tool: 'request_key' }), true)).toBeNull()
    expect(approvalParams(a.copy({ id: '' }), true)).toBeNull()
    expect(approvalParams(a.copy({ tool: '' }), true)).toBeNull()
    expect(approvalParams(a.copy({ connectorId: '' }), true)).toBeNull()
    expect(approvalParams(a.copy({ tool: 'create_issue' }), true, null, false, true)).toBeNull()
    expect(approvalParams(a.copy({ state: 'expired' }), true)).toBeNull()
    expect(approvalParams(a.copy({ tool: 'create_issue', highRisk: true }), true, null, true)).toEqual(approved)
  })

  test('what can be allowed for good is what the server says, wherever the action runs', () => {
    for (const asked of [{ connectorId: 'navegador', tool: 'browser_click' }, { connectorId: 'whatsapp', tool: 'whatsapp_send' }, { connectorId: 'laptop', tool: 'node_bash', computerOwner: 'p' }]) {
      const each = a.copy({ ...asked, args: {}, canAlways: true })
      expect(approvalParams(each, true, null, true)).toEqual({ id: a.id, decision: 'approved', always: true })
      expect(approvalParams(each.copy({ canAlways: false }), true, null, true)).toEqual({ id: a.id, decision: 'approved' })
    }
  })
})
