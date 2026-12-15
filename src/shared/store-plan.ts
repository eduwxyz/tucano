// What adding a store item makes here, worked out one way for the two that need it: the review that
// shows it before anything exists, and the core that then makes it (src/core/store.ts). The @ each
// agent gets, the channel's #name, the routines, and which of what they need is already connected.
import { CATALOG, entryOf, type CatalogEntry } from './connector-catalog'
import { freeChannelName, freeHandle } from './free-names'
import { STORE_SERVICES, type StoreAgent, type StoreItem, type StoreNeed, type StoreRoutine, type StoreService } from './store'
import { channelName } from './types'

// A connector, as far as the store looks at it: which catalog entry it came from.
export type StoreConnector = Parameters<typeof entryOf>[0] & { id: string; name: string }

// The connectors here that serve a need: any whose catalog entry is one of that service's.
export const servedBy = <C extends StoreConnector>(service: StoreService, connectors: readonly C[]): C[] => {
  const entries = STORE_SERVICES[service].entries
  return connectors.filter((c) => {
    const entry = entryOf(c)
    return !!entry && entries.includes(entry.id)
  })
}

// The catalog entry a service can be served by with nothing asked of the person: a server on the internet
// that takes no sign-in and has nothing to fill in (no address, no token), and that is the team's (not one
// each person connects). The store adds it by itself when nothing here serves the service yet. One that runs
// on this computer is never one of these: those sign in through the agent (Microsoft's) or ask for keys.
export function freeEntry(service: StoreService): CatalogEntry | undefined {
  return STORE_SERVICES[service].entries
    .map((id) => CATALOG.find((e) => e.id === id))
    .find((e): e is CatalogEntry => !!e && !e.local && e.auth === 'none' && !e.fields?.length && !e.app && !e.url.includes('{') && e.scope !== 'person')
}

// Everything the item's agents need, each service once: the widest level asked and the first reason given.
export function storeNeeds(agents: readonly StoreAgent[]): StoreNeed[] {
  const out: StoreNeed[] = []
  for (const need of agents.flatMap((a) => a.needs)) {
    const same = out.findIndex((n) => n.service === need.service)
    if (same < 0) out.push(need)
    else if (need.level === 'read_write' && out[same]!.level === 'read') out[same] = { ...out[same]!, level: 'read_write' }
  }
  return out
}

export interface StorePlan<C extends StoreConnector = StoreConnector> {
  agents: { agent: StoreAgent; handle: string }[] // who comes in, in the item's order, each with the @ it gets
  channel?: { name: string; topic: string } // made only when two or more come in
  routines: { agent: StoreAgent; routine: StoreRoutine }[]
  needs: { need: StoreNeed; connectors: C[] }[] // each service once, with the connectors here that serve it (none: left to connect)
}

// `picked`: the handles to bring (a team's review; left out: everyone). `here`: the @handles that
// can't be used, the channels' #names and the connectors of this Tucano.
export function storePlan<C extends StoreConnector>(item: StoreItem, picked: readonly string[] | undefined, here: { handles: readonly string[]; channels: readonly string[]; connectors: readonly C[] }): StorePlan<C> {
  const coming = item.agents.filter((a) => !picked || picked.includes(a.handle))
  const taken = [...here.handles]
  const agents = coming.map((agent) => {
    const handle = freeHandle(agent.handle, taken)
    taken.push(handle)
    return { agent, handle }
  })
  const asked = item.channel && coming.length > 1 ? channelName(item.channel.name) : ''
  return {
    agents,
    ...(asked ? { channel: { name: freeChannelName(asked, here.channels), topic: item.channel!.topic() } } : {}),
    routines: coming.flatMap((agent) => agent.routines.map((routine) => ({ agent, routine }))),
    needs: storeNeeds(coming).map((need) => ({ need, connectors: servedBy(need.service, here.connectors) }))
  }
}

// What the core says an item would become here, before anything is made (the `reviewFromStore` call):
// worked out by the core with everything it knows (the people's @, a closed channel's #name), so the
// review shows what adding really does. Each part is about the whole item: what is ticked only picks from it.
export interface StoreReview {
  handles: Record<string, string> // each agent's @ as the item asks it → the @ it would get
  refused: Record<string, string> // the agents that can't come in here, each with why (a name that reads as a person's)
  channel?: string // the #name the team's channel would get
  missing: StoreService[] // what the item's agents need that no connector here serves yet, and that the store can't add by itself
  brings: { service: StoreService; name: string }[] // what no connector serves yet and the store adds itself (no sign-in): the catalog's name
  computer?: { runs: boolean; why?: string; own?: boolean } // when one of its agents comes with its computer on: whether this machine can run one, and why not; own: the person's own computer, as them
}

// What the core answers once it's made (the `addFromStore` call).
export interface StoreAdded {
  agents: string[] // the new agents' ids, in the item's order
  conversation: string // where to go next: the team's channel, or the DM with the agent
  conversations: string[] // every conversation made: the channel, the DMs
  routines: string[] // the routines made
  on: string[] // those of them that are on: asked for in the review, and their agent waits for no service
  handles: Record<string, string> // the @ asked → the @ given, for those that changed
  missing: StoreService[] // what they need that no connector here serves yet: each gets it by itself when one comes (Agent.awaits)
  brought: string[] // the connectors the store added itself (no sign-in), by name
  computers: string[] // the agents whose computer was turned on
  noComputer?: string // why an agent that comes with its computer arrived with it off
  channel?: string // the #name of the channel made
}
