// The team's model and monthly limit: who follows them, what a change of theirs reaches, and that an install from
// before they existed starts following without any agent changing what it runs on.
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { Db } from '../src/core/db'
import { followersOf, seedTeamDefaults, usualModel, withFollows } from '../src/core/team-defaults'
import type { Agent, Settings } from '../src/shared/types'
import { bootCore, type Client } from './helpers/core'

const agent = (id: string, extra: Partial<Agent> = {}): Agent => ({ id, name: id, handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'medium', limit: 0, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, ...extra })
const team = { defaultModel: 'sonnet', defaultLimit: 0 }

describe('who follows the team', () => {
  it('a new agent with the team’s model and limit follows them; one with its own does not', () => {
    expect(withFollows(agent('a'), undefined, team)).toMatchObject({ followsModel: true, followsLimit: true })
    const own = withFollows(agent('b', { modelId: 'opus', limit: 5 }), undefined, team)
    expect(own.followsModel).toBeUndefined()
    expect(own.followsLimit).toBeUndefined()
  })

  it('an app that does not say keeps what it was, and a model changed by it is the agent’s own', () => {
    const before = agent('a', { followsModel: true, followsLimit: true })
    expect(withFollows(agent('a', { name: 'Outro' }), before, team)).toMatchObject({ followsModel: true, followsLimit: true })
    expect(withFollows(agent('a', { modelId: 'opus' }), before, team).followsModel).toBeUndefined()
    // One of its own that happens to be the team's stays its own.
    expect(withFollows(agent('a'), agent('a'), team).followsModel).toBeUndefined()
    expect(withFollows(agent('a', { followsModel: false }), before, team).followsModel).toBeUndefined()
  })

  it('the Tuca takes the team’s model, never its limit', () => {
    const tuca = withFollows(agent('t', { kind: 'tuca' }), undefined, team)
    expect(tuca.followsModel).toBe(true)
    expect(tuca.followsLimit).toBeUndefined()
  })

  it('a change reaches only the followers, and another harness drops the login picked for the old one', () => {
    const list = [agent('a', { followsModel: true, accountId: 'work' }), agent('b', { modelId: 'opus', followsLimit: true }), agent('c')]
    expect(followersOf(list, { defaultModel: 'gpt-5.6-luna', defaultLimit: 9 })).toEqual([
      { ...list[0], modelId: 'gpt-5.6-luna', accountId: undefined },
      { ...list[1], limit: 9 }
    ])
    expect(followersOf(list, { defaultModel: 'haiku', defaultLimit: 0 })).toEqual([{ ...list[0], modelId: 'haiku' }])
  })

  it('the usual model is what most of the live team runs on, the Tuca aside', () => {
    expect(usualModel([agent('a', { modelId: 'opus' }), agent('b'), agent('c'), agent('d', { modelId: 'opus', archived: true }), agent('t', { modelId: 'opus', kind: 'tuca' })])).toBe('sonnet')
    expect(usualModel([agent('t', { kind: 'tuca' })])).toBeUndefined()
  })
})

describe('through the core', () => {
  let owner: Client
  let db: Db
  const save = (a: Agent): Promise<unknown> => owner.call('saveAgent', { agent: a, channelIds: [] })
  beforeAll(async () => {
    const core = await bootCore({ server: true })
    owner = core.connect()
    db = new Db(join(core.dataDir, 'tucano.db'))
  }, 30_000)
  const stored = (): Settings => db.getSettings({} as Settings) as Settings

  it('an install from before starts following, with every agent on what it ran on', () => {
    const old = new Db(':memory:')
    for (const a of [agent('a'), agent('b'), agent('c', { modelId: 'opus', limit: 7 })]) old.saveAgent(a)
    const before = old.agents().map((a) => [a.id, a.modelId, a.limit])
    expect(seedTeamDefaults(old, { defaultLimit: 0 })).toBe(true)
    expect(old.agents().map((a) => [a.id, a.modelId, a.limit])).toEqual(before)
    expect(old.agents().map((a) => [!!a.followsModel, !!a.followsLimit])).toEqual([[true, true], [true, true], [false, false]])
    expect(seedTeamDefaults(old, old.getSettings({ defaultLimit: 0 } as Settings) as Settings)).toBe(false)
  })

  it('the team’s model and limit go to everyone who follows, and to no one else', async () => {
    await owner.call('updateSettings', { patch: { defaultModel: 'sonnet', defaultLimit: 0 } })
    await save(agent('segue'))
    await save(agent('sua', { modelId: 'opus', limit: 3_000_000 }))
    await owner.call('updateSettings', { patch: { defaultModel: 'haiku', defaultLimit: 2_000_000 } })
    expect(db.agent('segue')).toMatchObject({ modelId: 'haiku', limit: 2_000_000, followsModel: true, followsLimit: true })
    expect(db.agent('sua')).toMatchObject({ modelId: 'opus', limit: 3_000_000 })
    expect(stored().defaultModel).toBe('haiku')
  })

  it('a model picked for an agent is its own, and going back to the team takes the team’s', async () => {
    await owner.call('setAgentModels', { agentIds: ['segue'], modelId: 'opus' })
    expect(db.agent('segue')!.followsModel).toBeUndefined()
    await owner.call('updateSettings', { patch: { defaultModel: 'sonnet' } })
    expect(db.agent('segue')!.modelId).toBe('opus')
    await save({ ...db.agent('segue')!, modelId: 'sonnet', followsModel: true })
    await owner.call('updateSettings', { patch: { defaultModel: 'haiku' } })
    expect(db.agent('segue')!.modelId).toBe('haiku')
  })

  it('refuses a team model that is none', async () => {
    await expect(owner.call('updateSettings', { patch: { defaultModel: 'codex:' } })).rejects.toThrow()
    expect(stored().defaultModel).toBe('haiku')
  })
})
