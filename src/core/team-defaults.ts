// What the whole team goes by, and who has a choice of their own: the model (settings.defaultModel) and the
// monthly limit (settings.defaultLimit). An agent that follows the team keeps the team's value written on it, so
// everything that reads an agent's model or limit stays as it was; changing the team's rewrites the followers.
import { modelInfo, type Agent, type Settings } from '../shared/types'
import type { Db } from './db'

type Defaults = Pick<Settings, 'defaultModel' | 'defaultLimit'>

// Whether an agent about to be saved follows the team. Said by whoever saves (the agent's page), or as it was
// before (an app from before this existed doesn't say); a new agent with the team's own value follows it. Either
// way only while the value is the team's: one changed by hand, by a phone or by the Tuca is the agent's own.
export function withFollows(agent: Agent, before: Agent | undefined, s: Defaults): Agent {
  const { followsModel, followsLimit, ...rest } = agent
  const model = followsModel ?? (before ? before.followsModel : true)
  const limit = followsLimit ?? (before ? before.followsLimit : true)
  return {
    ...rest,
    ...(model && s.defaultModel && agent.modelId === s.defaultModel ? { followsModel: true } : {}),
    // The Tuca never has one: every request goes through him (tucaAgent).
    ...(limit && agent.kind !== 'tuca' && agent.limit === s.defaultLimit ? { followsLimit: true } : {})
  }
}

// The agents a change of the team's model or limit reaches, already changed. On another harness the login picked
// for the old one means nothing: the new one's usual login.
export function followersOf(agents: Agent[], now: Defaults): Agent[] {
  return agents.flatMap((a) => {
    const model = a.followsModel && now.defaultModel && a.modelId !== now.defaultModel ? now.defaultModel : undefined
    const limit = a.followsLimit && a.limit !== now.defaultLimit ? now.defaultLimit : undefined
    if (model === undefined && limit === undefined) return []
    const moved = model !== undefined && modelInfo(model)?.engine !== modelInfo(a.modelId)?.engine
    return [{ ...a, ...(model !== undefined ? { modelId: model } : {}), ...(moved ? { accountId: undefined } : {}), ...(limit !== undefined ? { limit } : {}) }]
  })
}

// The model most of the team already runs on: what an install from before the team had one starts with.
export function usualModel(agents: Pick<Agent, 'modelId' | 'archived' | 'deleted' | 'kind'>[]): string | undefined {
  const live = agents.filter((a) => !a.archived && !a.deleted && a.kind !== 'tuca' && modelInfo(a.modelId)?.id)
  const count = new Map<string, number>()
  for (const a of live) count.set(a.modelId, (count.get(a.modelId) ?? 0) + 1)
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0]
}

// Once, on an install that has a team and no team model yet: the usual model becomes the team's, and whoever
// already has the team's model or limit follows it. No agent changes what it runs on, nor its limit.
export function seedTeamDefaults(db: Db, s: Defaults): boolean {
  if (s.defaultModel) return false
  const agents = db.agents()
  const defaultModel = usualModel(agents)
  if (!defaultModel) return false
  db.tx(() => {
    db.setSettings({ defaultModel })
    for (const a of agents) if (!a.deleted) db.saveAgent(withFollows({ ...a, followsModel: true, followsLimit: true }, a, { ...s, defaultModel }))
  })
  return true
}
