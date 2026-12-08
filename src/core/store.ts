// Adding from the store (src/shared/store.ts): an item's agents, their channel and their routines,
// made here as ordinary ones the person can change. Like an imported team (team.ts), nothing comes
// in running: routines are off, no account is connected and no agent has a computer. Unlike one,
// nothing is merged into what exists: an agent whose @ is taken gets another, and so does a channel.
import { randomUUID } from 'node:crypto'
import { L } from '../shared/lang'
import { storeItem } from '../shared/store'
import { servedBy, storePlan, type StoreAdded } from '../shared/store-plan'
import { MAX_AGENT_ROUTINES, type Agent, type Effort, type GrantLevel, type Routine } from '../shared/types'
import type { Db } from './db'
import { ownDm } from './team'

export interface StoreAdd {
  item: string // the item's id
  handles?: string[] // a team's: the agents to bring (left out: all of them)
  by?: string // who adds (the owner when left out): the agents, the channel and the routines are theirs
  modelId: string // the model a new agent starts with in this install
  effort?: Effort // medium when left out, as a new agent's form starts
  limit: number // the install's default monthly limit
  taken?: string[] // @handles no agent may take besides the agents' own (the people's, in a Tucano with people)
  refuse?: (a: { name: string; handle: string }) => string | undefined // why an agent can't be called this here, if it can't
}

// The texts go in as they read in the app's language now; from then on they are the person's.
export function addFromStore(db: Db, o: StoreAdd): StoreAdded {
  const item = storeItem(o.item)
  if (!item) throw new Error(L('Esse item não está mais na Loja.', "That item isn't in the Store any more."))
  const by = o.by ?? db.ownerId()
  const connectors = db.connectors()
  const plan = storePlan(item, item.kind === 'team' ? o.handles : undefined, {
    handles: [...db.agents().map((a) => a.handle), ...(o.taken ?? [])],
    channels: db.conversations().flatMap((c) => (c.kind === 'channel' ? [c.name] : [])),
    connectors
  })
  if (!plan.agents.length) throw new Error(L('Escolha pelo menos um agente.', 'Pick at least one agent.'))
  // Refused before anything is made: a name that reads as a person's here stops the whole add.
  for (const { agent, handle } of plan.agents) {
    const why = o.refuse?.({ name: agent.name, handle })
    if (why) throw new Error(plan.agents.length > 1 ? L(`${why} Desmarque ${agent.name} pra criar os outros.`, `${why} Untick ${agent.name} to create the others.`) : why)
  }

  return db.tx(() => {
    const ids = new Map<string, string>() // the item's handle → the agent made
    for (const { agent: a, handle } of plan.agents) {
      // Each need, on every connector here that serves it; one that serves two needs keeps the wider.
      const grants: Record<string, GrantLevel> = {}
      for (const need of a.needs) for (const c of servedBy(need.service, connectors)) if (grants[c.id] !== 'read_write') grants[c.id] = need.level
      const agent: Agent = {
        id: randomUUID(),
        name: a.name,
        handle,
        role: a.role(),
        color: a.color,
        instructions: a.instructions(),
        modelId: o.modelId,
        effort: o.effort ?? 'medium',
        maxRoutines: MAX_AGENT_ROUTINES,
        limit: o.limit,
        used: 0,
        grants,
        memory: 'auto',
        computer: false, // turned on by hand: it downloads a system
        web: a.web !== false,
        archived: false,
        owner: by
      }
      db.saveAgent(agent)
      ids.set(a.handle, agent.id)
    }

    const conversations: string[] = []
    let channel: string | undefined
    if (plan.channel) {
      channel = randomUUID()
      db.createConversation({ id: channel, kind: 'channel', name: plan.channel.name, topic: plan.channel.topic, members: [...ids.values()], createdBy: by })
      conversations.push(channel)
    }
    // With no channel each one works in the adder's DM with it; the first one's is where they land.
    const dm = (agentId: string): string => {
      const id = ownDm(db, agentId, by)
      if (!conversations.includes(id)) conversations.push(id)
      return id
    }
    const first = channel ?? dm(ids.get(plan.agents[0]!.agent.handle)!)

    const routines: string[] = []
    for (const { agent: a, routine: r } of plan.routines) {
      const agentId = ids.get(a.handle)!
      const routine: Routine = { id: randomUUID(), name: r.name(), agentId, conversationId: channel ?? dm(agentId), prompt: r.prompt(), schedule: { ...r.schedule }, enabled: false, createdAt: Date.now(), owner: by }
      db.saveRoutine(routine)
      routines.push(routine.id)
    }

    return {
      agents: [...ids.values()],
      conversation: first,
      conversations,
      routines,
      handles: Object.fromEntries(plan.agents.flatMap(({ agent, handle }) => (handle === agent.handle ? [] : [[agent.handle, handle]]))),
      missing: plan.needs.flatMap(({ need, connectors: serving }) => (serving.length ? [] : [need.service])),
      ...(plan.channel ? { channel: plan.channel.name } : {})
    }
  })
}
