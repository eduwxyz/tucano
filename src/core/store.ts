// Adding from the store (src/shared/store.ts): an item's agents, their channel and their routines,
// made here as ordinary ones the person can change. No account is connected and no agent has a
// computer. Unlike an imported team (team.ts), nothing is merged into what exists: an agent whose @
// is taken gets another, and so does a channel.
// What an agent needs connected and isn't here yet is remembered (Agent.awaits): its access comes by
// itself the day a connector for it does.
// A service no connector serves yet, and that a catalog entry serves with no sign-in, gets that connector
// added by the core before the add, the way the person adds one (toBring). An agent that comes with its
// computer has it turned on as by hand. An official item's agent uses the person's own computer, as them
// (computerKind 'mac': this machine, whatever it is), so it needs no Docker. Anyone else's gets an isolated
// Linux one, unless this machine can't run one (`computerProblem`): then it arrives with it off and its
// routines off, as an agent waiting for a service.
// Routines are made off. The review may ask for them on (`routinesOn`): then the routines of an agent
// that waits for no service are turned on the way a person turns one on (turnRoutinesOn); those of an
// agent still waiting stay off, then and when its access arrives.
import { randomUUID } from 'node:crypto'
import { L } from '../shared/lang'
import { STORE_SERVICES, storeItem, type StoreItem, type StoreService } from '../shared/store'
import { freeEntry, servedBy, storePlan, type StoreAdded, type StorePlan, type StoreReview } from '../shared/store-plan'
import type { CatalogEntry } from '../shared/connector-catalog'
import { MAX_AGENT_ROUTINES, routineCap, type Agent, type AwaitedAccess, type Effort, type GrantLevel, type Routine } from '../shared/types'
import { FELT_LOOK } from '../shared/felt'
import type { Db } from './db'
import { ownDm } from './team'

// What only the core knows about names here, in a Tucano with people (src/core/people.ts).
export interface StoreGuard {
  taken?: string[] // @handles no agent may take besides the agents' own (the people's)
  refuse?: (a: { name: string; handle: string }) => string | undefined // why an agent can't be called this here, if it can't
}

export interface StoreAdd extends StoreGuard {
  item: string // the item's id
  handles?: string[] // a team's: the agents to bring (left out: all of them)
  by?: string // who adds (the owner when left out): the agents, the channel and the routines are theirs
  modelId: string // the model a new agent starts with in this install
  effort?: Effort // medium when left out, as a new agent's form starts
  limit: number // the install's default monthly limit
  routinesOn?: boolean // the review's switch: the routines that can be on are to be turned on (left out: every one stays off)
  computerProblem?: string // why this machine can't run an agent's computer now (left out: it can)
}

type Here = ReturnType<Db['connectors']>[number]

const found = (id: string): StoreItem => {
  const item = storeItem(id)
  if (!item) throw new Error(L('core.store.thatItemIsntInTheStoreAny'))
  return item
}

// The one plan the review and the add both read: the same item against the same Tucano gives the same
// @, #name and connectors, whichever of the two asks.
const planFor = (db: Db, item: StoreItem, picked: readonly string[] | undefined, guard: StoreGuard): StorePlan<Here> =>
  storePlan(item, item.kind === 'team' ? picked : undefined, {
    handles: [...db.agents().map((a) => a.handle), ...(guard.taken ?? [])],
    channels: db.conversations().flatMap((c) => (c.kind === 'channel' ? [c.name] : [])),
    connectors: db.connectors()
  })

const wider = (level: GrantLevel, than: GrantLevel | undefined): boolean => level === 'read_write' ? than !== 'read_write' : level === 'read' && (than ?? 'none') === 'none'

// The catalog entries the add would bring itself for these agents: one per service nothing here serves
// yet and that a no-sign-in entry serves (freeEntry), each entry once.
export function toBring(db: Db, o: { item: string; handles?: string[] } & StoreGuard): CatalogEntry[] {
  const plan = planFor(db, found(o.item), o.handles, o)
  const out: CatalogEntry[] = []
  for (const { need, connectors } of plan.needs) {
    const entry = connectors.length ? undefined : freeEntry(need.service)
    if (entry && !out.includes(entry)) out.push(entry)
  }
  return out
}

// What the item would become here, for the review: nothing is made.
export function reviewFromStore(db: Db, o: { item: string; computerProblem?: string } & StoreGuard): StoreReview {
  const item = found(o.item)
  const whole = planFor(db, item, undefined, o)
  const unserved = whole.needs.filter(({ connectors }) => !connectors.length).map(({ need }) => need.service)
  return {
    handles: Object.fromEntries(whole.agents.map(({ agent, handle }) => [agent.handle, handle])),
    refused: Object.fromEntries(whole.agents.flatMap(({ agent, handle }) => {
      const why = o.refuse?.({ name: agent.name, handle })
      return why ? [[agent.handle, why]] : []
    })),
    ...(whole.channel ? { channel: whole.channel.name } : {}),
    missing: unserved.filter((s) => !freeEntry(s)),
    brings: unserved.flatMap((service) => {
      const entry = freeEntry(service)
      return entry ? [{ service, name: entry.name }] : []
    }),
    ...(item.agents.some((a) => a.computer) ? { computer: item.official ? { runs: true, own: true } : o.computerProblem ? { runs: false, why: o.computerProblem } : { runs: true } } : {})
  }
}

// The texts go in as they read in the app's language now; from then on they are the person's.
// `ready`: the routines to turn on next (turnRoutinesOn), none unless `routinesOn`; `on` is filled by that.
export function addFromStore(db: Db, o: StoreAdd): StoreAdded & { ready: string[] } {
  const item = found(o.item)
  const own = item.official === true // an official item's computer is the person's own
  const by = o.by ?? db.ownerId()
  const plan = planFor(db, item, o.handles, o)
  const connectors = db.connectors()
  if (!plan.agents.length) throw new Error(L('core.store.pickAtLeastOneAgent'))
  // Refused before anything is made: a name that reads as a person's here stops the whole add.
  for (const { agent, handle } of plan.agents) {
    const why = o.refuse?.({ name: agent.name, handle })
    if (why) throw new Error(plan.agents.length > 1 ? L('core.store.whyUntickNameToCreateThe', { why, name: agent.name }) : why)
  }

  return db.tx(() => {
    const ids = new Map<string, string>() // the item's handle → the agent made
    const waiting = new Set<string>() // the agents made that wait for a service, or for a computer this machine can't run
    const computers: string[] = []
    for (const { agent: a, handle } of plan.agents) {
      // Each need, on every connector here that serves it; one that serves two needs keeps the wider.
      // A need nothing here serves is remembered: its access comes when a connector for it does (giveAwaited).
      const grants: Record<string, GrantLevel> = {}
      const awaits: AwaitedAccess[] = []
      for (const need of a.needs) {
        const serving = servedBy(need.service, connectors)
        for (const c of serving) if (wider(need.level, grants[c.id])) grants[c.id] = need.level
        if (!serving.length) awaits.push({ service: need.service, level: need.level })
      }
      const agent: Agent = {
        id: randomUUID(),
        name: a.name,
        handle,
        role: a.role(),
        color: a.color,
        ...FELT_LOOK,
        instructions: a.instructions(),
        modelId: o.modelId,
        effort: o.effort ?? 'medium',
        maxRoutines: MAX_AGENT_ROUTINES,
        limit: o.limit,
        used: 0,
        grants,
        memory: 'auto',
        // Its computer, when it comes with one: an official item's is the person's own; anyone else's an isolated
        // Linux one when this machine can run it, which the caller starts as saving an agent does when it is
        // turned on by hand (the first time downloads the system).
        computer: !!a.computer && (own || !o.computerProblem),
        ...(a.computer && (own || !o.computerProblem) ? { computerKind: own ? ('mac' as const) : ('linux' as const) } : {}),
        web: a.web !== false,
        archived: false,
        owner: by
      }
      db.saveAgent(agent)
      db.setAwaited(agent.id, awaits)
      if (awaits.length || (a.computer && !own && o.computerProblem)) waiting.add(agent.id)
      if (agent.computer) computers.push(agent.id)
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

    // A routine can be on from the start only when its agent has everything it works with: one that
    // would run without its mail or its spreadsheet has nothing to do but fail.
    const routines: string[] = []
    const ready: string[] = []
    for (const { agent: a, routine: r } of plan.routines) {
      const agentId = ids.get(a.handle)!
      const routine: Routine = { id: randomUUID(), name: r.name(), agentId, conversationId: channel ?? dm(agentId), prompt: r.prompt(), schedule: { ...r.schedule }, enabled: false, createdAt: Date.now(), owner: by }
      db.saveRoutine(routine)
      routines.push(routine.id)
      if (o.routinesOn && !waiting.has(agentId)) ready.push(routine.id)
    }

    return {
      agents: [...ids.values()],
      conversation: first,
      conversations,
      routines,
      on: [],
      ready,
      handles: Object.fromEntries(plan.agents.flatMap(({ agent, handle }) => (handle === agent.handle ? [] : [[agent.handle, handle]]))),
      missing: plan.needs.flatMap(({ need, connectors: serving }) => (serving.length ? [] : [need.service])),
      brought: [],
      computers,
      ...(!own && o.computerProblem && plan.agents.some(({ agent }) => agent.computer) ? { noComputer: o.computerProblem } : {}),
      ...(plan.channel ? { channel: plan.channel.name } : {})
    }
  })
}

// The routines the add left ready, turned on: each through `turnOn`, which is how a person turns one
// on (the same call their switch makes, so its checks, its next time and its line in the activity are
// the same). An agent never gets more on than it may have on at once (its own limit, as when it
// schedules for itself); one that couldn't be turned on stays off. Returns those that are on.
export function turnRoutinesOn(db: Db, ready: readonly string[], turnOn: (routine: Routine) => void): string[] {
  const on: string[] = []
  for (const id of ready) {
    const routine = db.routine(id)
    const agent = routine && db.agent(routine.agentId)
    if (!routine || !agent) continue
    if (db.routines().filter((r) => r.agentId === agent.id && r.enabled).length >= routineCap(agent.maxRoutines)) continue
    try {
      turnOn(routine)
    } catch (e) {
      console.warn('[store] a routine stayed off', e)
      continue
    }
    if (db.routine(id)?.enabled) on.push(id)
  }
  return on
}

// An agent that got, by itself, access it was waiting for.
export interface AccessGiven {
  agent: string // its id
  name: string
  services: StoreService[] // what it stopped waiting for
  connectors: string[] // the names of the connectors it was given
}

// Whenever a connector comes to exist (and when an agent comes back from the archive, and on start):
// every agent still waiting for a service that a connector here now serves gets the access it came
// asking for, on each such connector, and stops waiting for that service. Given once: what the person
// changes or takes away afterwards stays as they left it. An access it already has is never lowered.
// An archived agent keeps waiting; one that no longer exists is forgotten.
// Its routines are not touched: the ones that came off stay off until the person turns them on.
export function giveAwaited(db: Db): AccessGiven[] {
  const waiting = db.awaited()
  if (!Object.keys(waiting).length) return []
  const connectors = db.connectors()
  const given: AccessGiven[] = []
  db.tx(() => {
    for (const [id, needs] of Object.entries(waiting)) {
      const agent = db.agent(id)
      if (!agent || agent.deleted) {
        db.setAwaited(id, [])
        continue
      }
      if (agent.archived) continue
      const grants = { ...agent.grants }
      const left: AwaitedAccess[] = []
      const services: StoreService[] = []
      const names = new Set<string>()
      for (const need of needs) {
        if (!(need.service in STORE_SERVICES)) continue // a service the store no longer has: nothing to wait for
        const service = need.service as StoreService
        const serving = servedBy(service, connectors)
        if (!serving.length) {
          left.push(need)
          continue
        }
        for (const c of serving) {
          if (wider(need.level, grants[c.id])) grants[c.id] = need.level
          names.add(c.name)
        }
        services.push(service)
      }
      if (left.length === needs.length) continue
      if (services.length) db.saveAgent({ ...agent, grants })
      db.setAwaited(id, left)
      if (services.length) given.push({ agent: id, name: agent.name, services, connectors: [...names] })
    }
  })
  return given
}
