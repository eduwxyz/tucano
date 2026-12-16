// Which of an agent's browser profiles a screen shows, and whose it acts on: with several people an agent has
// one per person and one for the team (BrowserView.lane), and the page picks by the conversation it is in.
import { describe, expect, it } from 'vitest'
import { browserOf, browserProfile, browserProfiles, browserWhose, getState, liveBrowserOn, type State } from '../src/renderer/src/store'
import type { BrowserView, Conversation, Message, Person } from '../src/shared/types'

const view = (lane: string, over: Partial<BrowserView> = {}): BrowserView => ({ agentId: 'a1', lane, url: `https://exemplo.test/${lane}`, title: lane, shown: false, log: [], at: 0, ...over })
const person = (id: string, role: Person['role']): Person => ({ id, name: id, role, about: '' })
const conv = (id: string, kind: Conversation['kind'], owner?: string): Conversation => ({ id, kind, name: kind === 'dm' ? 'a1' : id, members: ['a1'], createdAt: 0, ...(owner ? { owner } : {}) })
const state = (over: Partial<State>): State => ({
  ...getState(),
  you: 'ana',
  people: [person('edu', 'owner'), person('ana', 'member')],
  conversations: [conv('dm-ana', 'dm', 'ana'), conv('dm-edu', 'dm'), conv('geral', 'channel'), conv('vendas', 'channel')],
  ...over
})

describe('the browser a conversation shows', () => {
  const mine = view('a1~ana', { person: 'ana', conversationId: 'dm-ana' })
  const teams = view('a1', { conversationId: 'geral' })

  it('alone there is one, wherever it is looked at', () => {
    const s = state({ you: 'edu', people: [person('edu', 'owner')], browsers: [teams] })
    for (const c of [undefined, 'geral', 'vendas', 'dm-edu']) expect(browserOf(s, 'a1', c), String(c)).toBe(teams)
    expect(browserOf(s, 'outro', 'geral')).toBeUndefined()
    expect(browserWhose(s, teams)).toBe('team')
  })

  it('the one working for that conversation first; in my own DM mine; anywhere else the team’s', () => {
    const s = state({ browsers: [teams, mine] })
    expect(browserOf(s, 'a1', 'dm-ana')).toBe(mine)
    expect(browserOf(s, 'a1', 'geral')).toBe(teams)
    expect(browserOf(s, 'a1', 'vendas')).toBe(teams) // not working there: the team's, never mine
    expect(browserOf(s, 'a1')).toBe(teams) // the agent's page
    // My profile idle since (it last worked elsewhere, or was only taken over): still the one my DM shows.
    const idle = { ...mine, conversationId: undefined }
    expect(browserOf(state({ browsers: [teams, idle] }), 'a1', 'dm-ana')).toBe(idle)
    // Mine alone, with no team profile open yet: a channel shows none.
    expect(browserOf(state({ browsers: [mine] }), 'a1', 'geral')).toBeUndefined()
    // The owner's DM (one from before people has no owner on it) is theirs.
    const owners = view('a1', { person: 'edu' })
    const asOwner = state({ you: 'edu', browsers: [owners, view('a1~team')] })
    expect(browserOf(asOwner, 'a1', 'dm-edu')).toBe(owners)
    expect(browserOf(asOwner, 'a1', 'geral')?.lane).toBe('a1~team')
  })

  it('my own DM never shows the team’s page in place of a profile of mine that isn’t open yet', () => {
    // Only the team's is open: my DM, which uses my profile, shows none.
    const s = state({ browsers: [teams] })
    expect(browserOf(s, 'a1', 'dm-ana')).toBeUndefined()
    expect(browserOf(s, 'a1', 'geral')).toBe(teams)
    // …unless it is the team's that is at work there (a routine of the team's in my DM): then that is what shows.
    const there = { ...teams, conversationId: 'dm-ana' }
    expect(browserOf(state({ browsers: [there] }), 'a1', 'dm-ana')).toBe(there)
    // Another agent's reply in my DM is in my profile of that agent too.
    const others = view('a2~ana', { agentId: 'a2', person: 'ana' })
    expect(browserOf(state({ browsers: [others, view('a2', { agentId: 'a2' })] }), 'a2', 'dm-ana')).toBe(others)
  })

  it('profiles are spoken of with several people, or once one already says whose it is; never alone', () => {
    const alone = { you: 'edu', people: [person('edu', 'owner')] }
    expect(browserProfiles(state({ ...alone, browsers: [teams] }))).toBe(false)
    expect(browserProfile(state({ ...alone, browsers: [teams] }), 'a1', 'dm-edu')).toBeUndefined()
    expect(browserProfile(state({ ...alone, browsers: [] }), 'a1', 'geral')).toBeUndefined()
    // After the first invite, before anyone joined: the owner's profile carries their name, the team's its own key.
    expect(browserProfiles(state({ ...alone, browsers: [view('a1', { person: 'edu' })] }))).toBe(true)
    expect(browserProfiles(state({ ...alone, browsers: [view('a1~team')] }))).toBe(true)
    // With several people: the open view's own; with none open yet, the one that conversation uses.
    const s = state({ browsers: [teams, mine] })
    expect(browserProfiles(s)).toBe(true)
    expect(browserProfile(s, 'a1', 'dm-ana')).toBe('mine')
    expect(browserProfile(s, 'a1', 'geral')).toBe('team')
    expect(browserProfile(s, 'a1')).toBe('team')
    const none = state({ browsers: [] })
    expect(browserProfile(none, 'a1', 'dm-ana')).toBe('mine')
    expect(browserProfile(none, 'a1', 'vendas')).toBe('team')
    expect(browserProfile(none, 'a1', 'dm-edu')).toBeUndefined() // someone else's DM: their profile, which never gets here
  })

  it('says whose profile an action is for: mine, or the team’s', () => {
    const s = state({ browsers: [teams, mine] })
    expect(browserWhose(s, mine)).toBe('mine')
    expect(browserWhose(s, teams)).toBe('team')
    expect(browserWhose(s, undefined)).toBe('team')
  })

  it('the live card in the chat follows the profile of its conversation', () => {
    const reply = (conversationId: string): Message => ({ id: `m-${conversationId}`, conversationId, author: { kind: 'agent', id: 'a1' }, text: '', at: 1, run: { status: 'done', steps: [], browser: true, endedAt: 1 } as Message['run'] })
    const [inDm, inChannel] = [reply('dm-ana'), reply('geral')]
    // I took my own profile over: live in my DM, and the team's card in the channel stays small.
    const s = state({ browsers: [teams, { ...mine, shown: true }], messages: { 'dm-ana': [inDm], geral: [inChannel] } })
    expect(liveBrowserOn(s, inDm)).toBe(true)
    expect(liveBrowserOn(s, inChannel)).toBe(false)
  })
})
