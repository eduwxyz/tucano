import { expect, test, vi } from 'vitest'
import { resolveTarget } from '../Workflows'
import { Agent, Approval, Conversation, Inbox, Person, Snapshot } from '../Models'
import { data, cardMessage } from './decisions'
import { Event, Incoming } from '../Wire'
import { RoutineClock } from '../RoutineClock'
import { Refusal, Store } from '../../app/Store'
import type { Server } from '../../app/Servers'

const { call } = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: async () => null, setItem: async () => {} } }))
vi.mock('../../ui/L10n', () => ({ t: (x: string) => x }))
vi.mock('../../app/Notifications', () => ({ Notifications: { token: async () => null } }))
vi.mock('../../app/Offline', () => ({
  Offline: class {
    pending = []
    chatPins() {
      return new Set<string>()
    }
    saveChatPins() {}
    favorites() { return [] }
    saveFavorites() {}
    muted() {
      return []
    }
    recent() {
      return null
    }
    cache() {}
  },
}))
vi.mock('../Link', () => ({
  Link: class {
    call = call
    static Failure = { Refused: class {}, SignedOut: class {} }
  },
}))

test('the inbox tracks main draft presence without refreshing on each keystroke', () => {
  const store = new Store({ id: 's', origin: 'http://localhost', pin: null } as Server, 'test')
  const initial = store.getVersion()
  store.keepDraft('thread', 'c', 'root')
  expect(store.getVersion()).toBe(initial)
  store.keepDraft('one', 'c', null)
  const visible = store.getVersion()
  expect(visible).toBeGreaterThan(initial)
  store.keepDraft('two', 'c', null)
  expect(store.getVersion()).toBe(visible)
  store.keepDraft('   ', 'c', null)
  expect(store.getVersion()).toBeGreaterThan(visible)
  expect(store.draft('c', null)).toBe('')
  expect(store.draft('c', 'root')).toBe('thread')
})

test('chat pins are saved before display and do not change notification settings', () => {
  const store = new Store({ id: 's', origin: 'http://localhost', pin: null } as Server, 'test')
  const save = vi.spyOn(store.offline, 'saveChatPins')
  store.toggleChatPin('direct')
  store.toggleChatPin('channel')
  expect(save).toHaveBeenLastCalledWith(new Set(['direct', 'channel']))
  store.toggleChatPin('direct')
  expect(store.chatPins).toEqual(new Set(['channel']))
  save.mockImplementationOnce(() => { throw new Error('disk full') })
  store.toggleChatPin('channel')
  expect(store.chatPins).toEqual(new Set(['channel']))
  expect(store.problem).toBeTruthy()
  expect(store.muted).toEqual([])
})

test('favorites keep IDs only, newest first, and failed writes preserve the selection', () => {
  const store = new Store({ id: 's', origin: 'http://localhost', pin: null } as Server, 'test')
  store.toggleFavorite('one', 'a')
  store.toggleFavorite('two', 'b')
  expect(store.favorites).toEqual([['two', 'b'], ['one', 'a']])
  expect(store.isFavorite('two', 'a')).toBe(false)
  store.toggleFavorite('two', 'b')
  vi.spyOn(store.offline, 'saveFavorites').mockImplementationOnce(() => { throw Error() })
  store.toggleFavorite('one', 'a')
  expect(store.favorites).toEqual([['one', 'a']])
})

test('an unknown, ambiguous or stale recipient cannot fall back to a team channel', () => {
  const agent = new Agent({ id: 'a', name: 'Vera', handle: 'vera' })
  const channel = new Conversation({ id: 'c', kind: 'channel', name: 'geral' })
  for (const text of ['@Vrea teste', ' @ teste', '@estranho: algo']) {
    expect(resolveTarget(text, '#c', [agent], [channel]).kind).toBe('invalid')
  }
  expect(resolveTarget('@vera', null, [agent, agent], [channel]).kind).toBe('invalid')
  expect(resolveTarget('oi', '@removed', [agent], [channel]).kind).toBe('invalid')
  expect(resolveTarget('oi', '@a', [agent], [channel])).toEqual({ kind: 'agent', agent })
  expect(resolveTarget('@VERA, oi', '#c', [agent], [channel])).toEqual({ kind: 'agent', agent })
})

test('reopening an old thread keeps the cursor at 101, with no holes or duplicates after reconnect', async () => {
  const store = new Store({ id: 's', origin: 'http://localhost', pin: null } as Server, 'test')
  const rows = Array.from({ length: 200 }, (_, i) => ({ id: 'm' + (i + 1), conversationId: 'c', at: i + 1 }))
  const snapshot = Snapshot.decode({
    conversations: [{ id: 'c', kind: 'channel' }],
    since: { c: 101 },
    messages: [rows[0], ...rows.slice(100), { id: 'reply', conversationId: 'c', threadId: 'm1', at: 201 }],
    you: 'me',
    inbox: { documents: [{ doc: { id: 'd', version: 2, name: 'proposta' } }] },
  })
  let pages = 0
  call.mockImplementation(async (method, p) => {
    if (method === 'snapshot') return snapshot
    if (method === 'olderMessages') {
      pages++
      expect(p.before).toBe(101)
      return { messages: rows.slice(0, 100), since: 0 }
    }
    return null
  })
  await store.reload()
  expect(store.waitingCount).toBe(1)
  expect(store.timeline('c')).toHaveLength(101)
  expect(await store.loadOlder('c')).toBe(true)
  expect(store.timeline('c').map((m) => m.id)).toEqual(rows.map((m) => m.id))
  await store.reload()
  expect(store.timeline('c').map((m) => m.id)).toEqual(rows.map((m) => m.id))
  expect(store.thread('m1').map((m) => m.id)).toEqual(['reply'])
  expect(pages).toBe(1)
  expect(store.wholeHistory.has('c')).toBe(true)
})

test('a local schedule previews three future runs, or only the next single run', () => {
  const now = new Date(2026, 11, 12, 9, 0)
  const dates = RoutineClock.upcoming(new Set([6]), 540, false, now)
  expect(dates.map((date) => date.getDate())).toEqual([19, 26, 2])
  expect(RoutineClock.upcoming(new Set([6]), 541, true, now)).toEqual([new Date(2026, 11, 12, 9, 1)])
})

const proposedAgent = { name: 'Ana', instructions: 'Review copy.', web: false, grants: {} }

async function decisionStore(snapshot: Snapshot) {
  call.mockReset()
  const store = new Store({ id: 's', origin: 'http://localhost', pin: null } as Server, 'test')
  call.mockResolvedValueOnce(snapshot)
  await store.reload()
  call.mockClear()
  return store
}

test('an admin acts on a private forwarded card by its original message id and nonzero index only', async () => {
  const snapshot = Snapshot.decode({ you: 'admin', people: [{ id: 'admin', role: 'admin' }], inbox: data.inbox })
  const store = await decisionStore(snapshot)
  expect(store.waitingCount).toBe(1)
  const item = store.pendingProposals[0]
  expect(store.messages.size).toBe(0)
  call.mockResolvedValueOnce({ id: 'old-agent' })
  await store.decideProposal(item.id, item.index, item.proposal, 'applyProposal')
  expect(call.mock.calls).toEqual([['applyProposal', { messageId: 'work', index: 4 }]])
  expect(store.waitingCount).toBe(0)
  store.inbox = Inbox.decode(data.inbox)
  expect(store.waitingCount).toBe(0)
  await expect(store.decideProposal(item.id, item.index, item.proposal, 'applyProposal')).rejects.toThrow()
  expect(call).toHaveBeenCalledTimes(1)
})

test('the store sends only edited agent instructions, blocks double taps and does not retry a settled card', async () => {
  const message = cardMessage({ ...data.message, run: { proposals: [{ ...data.message.run.proposals[0], changes: { instructions: 'Be brief' } }] } })
  const store = await decisionStore(new Snapshot({ messages: [message] }))
  const proposal = message.run!.proposals[0]
  let finish!: () => void
  call.mockImplementationOnce(() => new Promise((resolve) => { finish = () => resolve({ id: 'lia' }) }))
  const first = store.decideProposal(message.id, 0, proposal, 'applyProposal', '  Use short sentences. ')
  await expect(store.decideProposal(message.id, 0, proposal, 'dismissProposal')).rejects.toThrow()
  expect(call.mock.calls).toEqual([['applyProposal', { messageId: message.id, index: 0, instructions: 'Use short sentences.' }]])
  finish()
  await first
  await expect(store.decideProposal(message.id, 0, proposal, 'applyProposal')).rejects.toThrow()
  expect(store.messageById(message.id)?.run?.proposals[0].state).toBe('applied')
})

test('a removed message cannot be applied from an open proposal sheet', async () => {
  const message = cardMessage(data.legacy)
  const store = await decisionStore(new Snapshot({ messages: [message] }))
  const proposal = message.run!.proposals[0]
  expect(store.messageById(message.id)).toEqual(message)
  const removed = Incoming.parse('message', JSON.stringify({
    event: { type: 'messages_removed', conversationId: message.conversationId, ids: [message.id], artifacts: [] },
  }))
  if (removed?.kind !== 'event') throw new Error('Expected a message removal')
  store['apply'](removed.event)
  expect(store.messageById(message.id)).toBeNull()
  await expect(store.decideProposal(message.id, 0, proposal, 'applyProposal')).rejects.toThrow()
  expect(call).not.toHaveBeenCalled()
  store['apply']({ kind: 'message', message })
  expect(store.messageById(message.id)?.run?.proposals[0]).toEqual(proposal)
})

test('a partial batch applies only reported successes, keeps failures retryable and tracks forwarded cards', async () => {
  const message = cardMessage({ ...data.message, run: { ...data.message.run, agentDraft: proposedAgent } })
  const store = await decisionStore(new Snapshot({ messages: [message] }))
  call.mockResolvedValueOnce({ ...data.batch, draft: { error: 'Agent already exists' } })
  const result = await store.decideProposals(message, 'applyProposals', true)
  expect(call.mock.calls).toEqual([['applyProposals', { messageId: message.id, draft: true }]])
  expect(result?.failed).toEqual([{ index: 3, error: 'Name taken' }])
  expect(result?.draft?.error).toBe('Agent already exists')
  expect(store.messageById(message.id)?.run?.agentDraft?.state).toBeNull()
  const cards = store.messageById(message.id)!.run!.proposals
  expect(cards[1].state).toBe('applied')
  expect(cards[3].state).toBeNull()
  expect(store.forwarded(message.id, 4, cards[4])).toBe(true)
  await expect(store.decideProposals(message, 'applyProposals', true)).rejects.toThrow()
  call.mockResolvedValueOnce(null)
  await store.decideProposal(message.id, 3, cards[3], 'dismissProposal')
  expect(call).toHaveBeenLastCalledWith('dismissProposal', { messageId: 'work', index: 3 })
})

test('unknown and superseded cards disable unscoped batches, while later valid indexes and undo still work', async () => {
  const mixed = cardMessage(data.mixed)
  const legacy = cardMessage(data.legacy)
  const newer = legacy.copy({ id: 'newer', at: legacy.at + 1 })
  const store = await decisionStore(new Snapshot({ messages: [mixed, legacy, newer] }))
  await expect(store.decideProposals(mixed, 'applyProposals', false)).rejects.toThrow()
  await expect(store.decideProposals(legacy, 'dismissProposals', false)).rejects.toThrow()
  await expect(store.decideProposal(mixed.id, 1, mixed.run!.proposals[1], 'applyProposal')).rejects.toThrow()
  await expect(store.decideProposal(legacy.id, 0, legacy.run!.proposals[0], 'applyProposal')).rejects.toThrow()
  expect(call).not.toHaveBeenCalled()
  call.mockResolvedValue(null)
  await store.decideProposal(mixed.id, 2, mixed.run!.proposals[2], 'dismissProposal')
  await store.decideProposal(mixed.id, 0, mixed.run!.proposals[0], 'undoProposal')
  expect(call.mock.calls).toEqual([
    ['dismissProposal', { messageId: 'mixed', index: 2 }],
    ['undoProposal', { messageId: 'mixed', index: 0 }],
  ])
})

test('members ask an admin without sending edited instructions; only the server forwarding receipt means success', async () => {
  const item = cardMessage(data.message)
  const store = await decisionStore(Snapshot.decode({ you: 'me', people: [{ id: 'me', role: 'member' }] }).copy({ messages: [item] }))
  const card = item.run!.proposals[0]
  const request = vi.spyOn(store, 'request')
  request.mockRejectedValueOnce(new Refusal('Sem conexão.', true))
  await expect(store.decideProposal('work', 0, card, 'applyProposal')).rejects.toThrow('Sem conexão.')
  expect(store.forwarded('work', 0, card)).toBe(false)
  request.mockRejectedValueOnce(new Refusal('Only an admin can apply this: the admins were told.'))
  await store.decideProposal('work', 0, card, 'applyProposal', 'ignore this')
  expect(request).toHaveBeenLastCalledWith('applyProposal', { messageId: 'work', index: 0 })
  expect(store.forwarded('work', 0, card)).toBe(true)
  await expect(store.decideProposal('work', 0, card, 'applyProposal')).rejects.toThrow()
})

test('merges inbox and approval events in either order and cannot re-open a decision on reconnect', async () => {
  const a = Approval.decode(data.access)
  const snapshot = new Snapshot({ you: 'me', inbox: new Inbox({ approvals: [a] }) })
  const store = await decisionStore(snapshot)
  const receive = (e: Event) => store['apply'](e)
  expect(store.pendingApprovals).toEqual([a])
  receive({ kind: 'approval', approval: a })
  expect(store.pendingApprovals).toHaveLength(1)
  receive({ kind: 'inbox', inbox: new Inbox() })
  expect(store.canDecide(a)).toBe(false)
  await expect(store.decide(a, true)).rejects.toThrow()
  expect(call).not.toHaveBeenCalled()
  receive({ kind: 'inbox', inbox: snapshot.inbox! })
  call.mockResolvedValueOnce(null)
  await store.decide(a, true, null, false, true)
  expect(call).toHaveBeenCalledWith('decideApproval', { id: a.id, decision: 'approved', askEach: true })
  receive({ kind: 'approval', approval: a.copy({ state: 'approved', result: 'done' }) })
  receive({ kind: 'approval', approval: a })
  expect(store.waitingCount).toBe(0)
  call.mockResolvedValueOnce(snapshot)
  await store.reload()
  expect(store.waitingCount).toBe(0)
  expect(store.approvals[0].result).toBe('done')
  await expect(store.decide(a, true)).rejects.toThrow()
})

test.each([
  ['admin', true], ['owner', true], ['cover', true], ['expired cover', false], ['restricted cover', false],
  ['former owner', false], ['requester', false],
] as const)('permanent approval rights for %s match the server', async (role, allowed) => {
  const approval = { ...data.access, tool: 'send_email', requestedBy: 'me', args: { subject: 'Review' } }
  const me = { id: 'me', role: role === 'admin' ? 'admin' : 'member', access: { mode: role === 'restricted cover' ? 'picked' : 'all' } }
  const owner = { id: 'keeper', role: 'member', delegateTo: role === 'requester' ? 'other' : 'me', delegateUntil: role === 'expired cover' ? 1 : 4102444800000 }
  const store = await decisionStore(Snapshot.decode({
    you: 'me', people: role === 'former owner' ? [me] : [me, owner], former: role === 'former owner' ? [owner] : [],
    agents: [{ id: approval.agentId, owner: role === 'owner' ? 'me' : 'keeper' }], inbox: { approvals: [approval] },
  }))
  const a = store.pendingApprovals[0]
  expect(store.canRemember(a)).toBe(allowed)
  call.mockResolvedValueOnce(null)
  await store.decide(a, true, null, true)
  expect(call).toHaveBeenCalledWith('decideApproval', { id: a.id, decision: 'approved', ...(allowed ? { always: true } : {}) })
})

test('a server can require a one-time approval even for an admin', async () => {
  const a = Approval.decode({ ...data.access, tool: 'send_email', canAlways: false })
  const store = await decisionStore(new Snapshot({
    you: 'me', people: [new Person({ id: 'me', role: 'admin' })], inbox: new Inbox({ approvals: [a] }),
  }))
  expect(store.canRemember(a)).toBe(false)
  await expect(store.decide(a.copy({ canAlways: true }), true, null, true)).rejects.toThrow()
  expect(call).not.toHaveBeenCalled()
  call.mockResolvedValueOnce(null)
  await store.decide(a, true, null, true)
  expect(call).toHaveBeenCalledWith('decideApproval', { id: a.id, decision: 'approved' })
})

test('checks coverage again when a decision is sent and refuses outdated evidence', async () => {
  const a = new Approval({ id: 'event', tool: 'send_email', agentId: 'lia', checked: 'Reviewed' })
  const me = new Person({ id: 'me' })
  const keeper = new Person({ id: 'keeper', delegateTo: me.id, delegateUntil: 4102444800000 })
  const store = await decisionStore(new Snapshot({
    you: me.id, people: [me, keeper], agents: [Agent.decode({ id: 'lia', owner: keeper.id })], inbox: new Inbox({ approvals: [a] }),
  }))
  expect(store.canRemember(a)).toBe(true)
  await expect(store.decide(a.copy({ checked: 'Old check' }), true)).rejects.toThrow()
  await expect(store.decide(a.copy({ sources: [{ name: 'Old source' }] }), true)).rejects.toThrow()
  expect(call).not.toHaveBeenCalled()
  store.people = [me, keeper.copy({ delegateUntil: 1 })]
  call.mockResolvedValueOnce(null)
  await store.decide(a, true, null, true)
  expect(call).toHaveBeenCalledWith('decideApproval', { id: a.id, decision: 'approved' })
})

test('a personal account card connects through its own RPC and only for its owner', async () => {
  const a = Approval.decode({ ...data.access, tool: 'connect_account', account: 'me' })
  const snapshot = new Snapshot({ you: 'me', inbox: new Inbox({ approvals: [a] }) })
  const store = await decisionStore(snapshot)
  await expect(store.decide(a, true)).rejects.toThrow()
  call.mockResolvedValueOnce({ url: 'https://example.test/auth' })
  expect(await store.connectApproval(a)).toBe('https://example.test/auth')
  expect(call).toHaveBeenCalledWith('connectMyAccount', { id: 'issues', approval: 'permission' })
  call.mockResolvedValueOnce(null)
  await store.connectApproval(a, ' example ')
  expect(call).toHaveBeenLastCalledWith('setMyConnectorToken', { id: 'issues', approval: 'permission', token: 'example' })
  store.you = 'other'
  expect(store.approvals).toHaveLength(0)
  await expect(store.connectApproval(a)).rejects.toThrow()
  expect(call).toHaveBeenCalledTimes(2)
})

test('a draft settles on the RPC acknowledgement, including when its event is late', async () => {
  const message = cardMessage({ ...data.message, run: { agentDraft: proposedAgent } })
  const store = await decisionStore(new Snapshot({ messages: [message] }))
  call.mockResolvedValueOnce({ agentId: 'ana', conversationId: 'dm' })
  expect(await store.createFromDraft(message.id)).toBe('dm')
  expect(store.messageById(message.id)?.run?.agentDraft).toMatchObject({ state: 'created', agentId: 'ana' })
  await expect(store.createFromDraft(message.id)).rejects.toThrow()
  await expect(store.settleDraft(message.id, true)).rejects.toThrow()
  expect(call.mock.calls).toEqual([['createFromDraft', { messageId: message.id }]])
})

test('batch create, dismiss and undo keep the draft and its proposals together', async () => {
  const proposal = data.legacy.run.proposal
  const draft = proposedAgent
  const message = cardMessage({ ...data.message, run: { agentDraft: draft, proposals: [proposal] } })
  const store = await decisionStore(new Snapshot({ messages: [message] }))
  const success = { applied: [{ index: 0, id: 'channel' }], failed: [], forwarded: [], draft: { agentId: 'ana' } }
  call.mockResolvedValueOnce(success)
  await store.decideProposals(message, 'applyProposals', true)
  const updated = store.messageById(message.id)!
  expect(updated.run?.agentDraft).toMatchObject({ state: 'created', agentId: 'ana' })
  await expect(store.decideProposals(updated, 'applyProposals', true)).rejects.toThrow()

  const undo = { until: 4102444800000 }
  const created = cardMessage({ ...data.message, run: { agentDraft: { ...draft, agentId: 'ana', state: 'created', undo },
    proposals: [{ ...proposal, state: 'applied', undo }] } })
  const undoStore = await decisionStore(new Snapshot({ messages: [created] }))
  call.mockResolvedValueOnce(success)
  await undoStore.decideProposals(created, 'undoProposals', false)
  expect(call.mock.calls).toEqual([['undoProposals', { messageId: message.id }]])
  expect(undoStore.messageById(message.id)?.run).toMatchObject({ agentDraft: { state: 'undone' }, proposals: [{ state: 'undone' }] })

  const dismissStore = await decisionStore(new Snapshot({ messages: [message] }))
  call.mockResolvedValueOnce(null)
  await dismissStore.decideProposals(message, 'dismissProposals', true)
  expect(dismissStore.messageById(message.id)?.run).toMatchObject({ agentDraft: { state: 'dismissed' }, proposals: [{ state: 'dismissed' }] })
  await expect(dismissStore.settleDraft(message.id)).rejects.toThrow()
  expect(call.mock.calls).toEqual([['dismissProposals', { messageId: message.id, draft: true }]])
})

test('an incomplete draft and a changing reply cannot be applied individually or as a batch', async () => {
  for (const run of [
    { status: 'working', agentDraft: proposedAgent },
    { status: 'done', agentDraft: { ...proposedAgent, grants: { code: 'unknown' } } },
  ]) {
    const message = cardMessage({ ...data.message, run: { ...run, proposals: [data.legacy.run.proposal] } })
    const store = await decisionStore(new Snapshot({ messages: [message] }))
    await expect(store.createFromDraft(message.id)).rejects.toThrow()
    await expect(store.decideProposals(message, 'applyProposals', true)).rejects.toThrow()
    if (run.status === 'working') await expect(store.decideProposal(message.id, 0, message.run!.proposals[0], 'applyProposal')).rejects.toThrow()
    expect(call).not.toHaveBeenCalled()
  }
})
