// propose_channel_members, from what the model sent to the card: a delta per channel, never the whole
// member list, all or nothing, and nothing said about a channel or an agent the person can't see.
import { beforeAll, describe, expect, it } from 'vitest'
import { PROPOSE_CHANNEL_MEMBERS, proposalFrom, type ProposalCtx } from '../src/core/tuca-help'
import { setLang } from '../src/shared/lang'
import { proposalKey, type Agent, type Conversation, type Proposal } from '../src/shared/types'

beforeAll(() => setLang('en'))

const agent = (id: string, name: string): Agent => ({ id, name, handle: name.toLowerCase(), role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 0, used: 0, grants: {}, memory: 'auto', computer: false, archived: false })
const channel = (name: string, members: string[], extra: Partial<Conversation> = {}): Conversation => ({ id: `c-${name}`, kind: 'channel', name, members, ...extra }) as Conversation

const nora = agent('a-nora', 'Nora')
const max = agent('a-max', 'Max')
const otis = agent('a-otis', 'Otis')
const conversations = [
  channel('wellness', ['a-nora']),
  channel('general', ['a-max', 'a-unseen']),
  channel('random', ['a-otis']),
  channel('locked', ['a-max']),
  channel('secret', ['a-nora']),
  channel('pair-x', [], { pair: true }),
  { id: 'dm', kind: 'dm', name: 'a-nora', members: ['a-nora'] } as Conversation
]
const ctx: ProposalCtx = {
  agents: [nora, max, otis],
  conversations,
  connectors: [],
  usable: () => true,
  channelAccess: (c) => (c.name === 'secret' ? undefined : c.name === 'locked' ? 'view' : 'edit')
}
const propose = (channels: unknown, more: Partial<ProposalCtx> = {}): ReturnType<typeof proposalFrom> => proposalFrom(PROPOSE_CHANNEL_MEMBERS.name, { channels }, { ...ctx, ...more })
const changes = (p: Proposal | undefined): unknown => (p?.kind === 'members' ? p.channels : p)

describe('propose_channel_members', () => {
  it('names only who changes, with the channel found by its #name', () => {
    const r = propose([{ channel: '#General', add: ['@nora'] }])
    expect(changes(r.proposal)).toEqual([{ channelId: 'c-general', name: 'general', add: [{ id: 'a-nora', name: 'Nora' }], remove: [] }])
    expect(r.note).toBeUndefined()
  })

  it('takes several channels, adding and removing, and merges a channel listed twice', () => {
    const r = propose([
      { channel: 'general', add: ['nora', 'Nora'] },
      { channel: 'random', remove: ['otis'] },
      { channel: 'general', remove: ['max'] }
    ])
    expect(changes(r.proposal)).toEqual([
      { channelId: 'c-general', name: 'general', add: [{ id: 'a-nora', name: 'Nora' }], remove: [{ id: 'a-max', name: 'Max' }] },
      { channelId: 'c-random', name: 'random', add: [], remove: [{ id: 'a-otis', name: 'Otis' }] }
    ])
  })

  it('leaves out what already is that way and tells the model', () => {
    const r = propose([
      { channel: 'wellness', add: ['nora'] },
      { channel: 'general', add: ['nora'], remove: ['otis'] }
    ])
    expect(changes(r.proposal)).toEqual([{ channelId: 'c-general', name: 'general', add: [{ id: 'a-nora', name: 'Nora' }], remove: [] }])
    expect(r.note).toContain('Nora is already in #wellness')
    expect(r.note).toContain("Otis isn't in #general")
  })

  it('refuses when nothing would change at all', () => {
    const r = propose([{ channel: 'wellness', add: ['nora'] }])
    expect(r.proposal).toBeUndefined()
    expect(r.error).toContain('Nothing would change')
    expect(r.error).toContain('Nora is already in #wellness')
  })

  it('refuses the same agent added and removed in one channel', () => {
    const r = propose([{ channel: 'general', add: ['nora'] }, { channel: 'general', remove: ['nora'] }])
    expect(r.proposal).toBeUndefined()
    expect(r.error).toContain('both added to and removed from #general')
  })

  it('says the same of a channel the person cannot see, of a pair, of a DM and of one that does not exist', () => {
    const answer = (name: string): string => propose([{ channel: name, add: ['nora'] }]).error!.replaceAll(name, '·')
    const missing = answer('nowhere')
    expect(missing).toContain('no #· channel')
    for (const name of ['secret', 'pair-x', 'a-nora']) expect(answer(name)).toBe(missing)
  })

  it('says the same of an agent the person cannot see and of one that does not exist', () => {
    const answer = (handle: string): string => propose([{ channel: 'general', remove: [handle] }]).error!.replaceAll(handle, '·')
    expect(answer('a-unseen')).toBe(answer('nobody'))
  })

  it('one channel that cannot be changed refuses the whole card, saying which and why', () => {
    const r = propose([{ channel: 'general', add: ['nora'] }, { channel: 'locked', add: ['nora'] }])
    expect(r.proposal).toBeUndefined()
    expect(r.error).toContain('#locked')
    expect(r.error).toContain('Only whoever created the channel')
  })

  it('reaches no channel when the caller says nothing about access', () => {
    expect(propose([{ channel: 'general', add: ['nora'] }], { channelAccess: undefined }).error).toContain('no #general channel')
  })

  it('asks for channels, and for someone to add or remove in each', () => {
    expect(propose([]).error).toContain('which channels')
    expect(propose([{ channel: 'general' }]).error).toContain('#general')
  })

  it('an agent still on a card of this reply is not added yet', () => {
    expect(propose([{ channel: 'general', add: ['Pia'] }], { pending: ['Pia'] }).error).toContain("Pia doesn't exist yet")
  })

  it('two different changes to one channel are two cards; the same change again replaces its card', () => {
    const one = propose([{ channel: 'general', add: ['nora'] }]).proposal!
    const two = propose([{ channel: 'general', add: ['otis'] }]).proposal!
    expect(proposalKey(one)).not.toBe(proposalKey(two))
    expect(proposalKey(propose([{ channel: 'general', add: ['@Nora'] }]).proposal!)).toBe(proposalKey(one))
  })
})
