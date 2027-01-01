// What an agent hears when a computer lent to this server isn't on its line. The server only knows that no app is
// calling from there, never why, so it says that, not that the computer is off. And when the same person has another
// computer connected, that is most likely where the work is: this access is to an older connection of it, or to
// another computer, and the agent says how to get to the one that is there.
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js'
import { L } from '../shared/lang'
import { nodeOf } from '../shared/node-link'
import type { Agent, Connector } from '../shared/types'

// A call that failed because the computer isn't there. One that ran out of time is a slow call: it says how long it waited.
export function isAway(e: unknown, why: string): boolean {
  if (e instanceof Error && e.cause instanceof McpError && e.cause.code === ErrorCode.RequestTimeout) return false
  return /não está conectado|isn't connected|não respondeu|didn't answer|connection closed|ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENOTFOUND|fetch failed|offline/i.test(why)
}

// The other computers of whoever lent this one that are connected now. Never anyone else's.
export function othersConnected(connectors: Connector[], id: string): Connector[] {
  const of = (c: Connector | undefined): string | undefined => {
    const n = nodeOf(c?.url)
    return n && (n.owner ?? '') // unset: the Tucano's owner
  }
  const owner = of(connectors.find((c) => c.id === id))
  return owner === undefined ? [] : connectors.filter((c) => c.id !== id && c.status === 'connected' && of(c) === owner)
}

// `me`: the person, as the agent calls them; `request`: the tool that asks for an access, when it has one.
export function awayText(o: { id: string; name: string; connectors: Connector[]; agent: Pick<Agent, 'name' | 'grants'>; me: string; request?: string }): string {
  const others = othersConnected(o.connectors, o.id)
  const quoted = (list: Connector[]): string => list.map((c) => `"${c.name}"`).join(', ')
  const { name, me } = o
  if (!others.length) return L('core.nodeAway.notConnected', { name, me })
  const has = others.filter((c) => (o.agent.grants[c.id] ?? 'none') !== 'none')
  return [
    L('core.nodeAway.anotherIsConnected', { name, me, others: quoted(others), n: others.length }),
    has.length ? L('core.nodeAway.youHaveThatOne', { others: quoted(has) }) : L('core.nodeAway.whereToGiveIt', { me, agent: o.agent.name, others: quoted(others), request: o.request ?? '', hasRequest: !!o.request })
  ].join(' ')
}
