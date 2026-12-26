// What an agent on a server is told about where it works (shared/workplace.ts): at the start of each reply, whether
// the computer of whoever it works for is connected and what the other place can't do; and, when that computer goes
// in the middle of one, how to go on. Coming and going it changes only the live context, never the tools or the
// system prompt: a lent computer's tools stay listed while it is off (runs.ts connectionUp), so a kept session goes on.
import { L } from '../shared/lang'
import { nodeOf } from '../shared/node-link'
import type { Agent, Connector } from '../shared/types'
import { lentSystem, workplaceOf } from '../shared/workplace'
import { NODE_BASH } from './node-server'

export interface LentPlace {
  id: string
  name: string
  on: boolean
  os?: string // macOS, Windows or Linux, as that computer calls itself
  bash: string // the tool that runs a command there, as this reply sees it
}

type Tools = Iterable<readonly [string, { connector: Pick<Connector, 'id' | 'name' | 'url' | 'status'>; tool: { name: string; description: string } }]>

// The lent computers this reply may work on: the ones whose commands it was given, so the requester's own only.
export function lentPlaces(exposed: Tools): LentPlace[] {
  return [...exposed].flatMap(([bash, { connector: c, tool }]) => {
    if (tool.name !== NODE_BASH || !nodeOf(c.url)) return []
    const os = lentSystem([tool])
    return [{ id: c.id, name: c.name, on: c.status === 'connected', bash, ...(os ? { os } : {}) }]
  })
}

// "Only on their computer", and whoever this reply is for lent one to this agent: it gets no computer of the server's.
export const onlyOnTheirs = (agent: Pick<Agent, 'workplace' | 'grants'>, connectors: Pick<Connector, 'id' | 'url'>[], person: string | undefined, ownerId: string): boolean =>
  workplaceOf(agent) === 'computer_only' &&
  connectors.some((c) => {
    const n = nodeOf(c.url)
    return !!n && (n.owner ?? ownerId) === person && agent.grants[c.id] === 'read_write'
  })

export interface Where {
  agent: Pick<Agent, 'workplace'>
  places: LentPlace[]
  server: boolean // it has a computer on the server in this reply
  serverIsMac: boolean // and it is a Mac itself, used directly
  me: string
}

const called = (p: LentPlace): string => `"${p.name}"${p.os ? ` (${p.os})` : ''}`
// What going on from the server leaves out. The simulator only when the computer that is off is a Mac: the others never had one.
const leftOut = (o: Where): string => L('core.workplace.serverLacks', { me: o.me, simulator: !o.serverIsMac && o.places.some((p) => !p.on && p.os === 'macOS') })

// The live context's section, or nothing when no computer was lent for this reply. It goes with every reply: short.
export function workplaceSection(o: Where): string {
  if (!o.places.length) return ''
  const { me } = o
  const where = workplaceOf(o.agent)
  const on = o.places.filter((p) => p.on)
  const off = o.places.filter((p) => !p.on)
  const names = (on.length ? on : off).map(called).join(', ')
  const tools = on.map((p) => `\`${p.bash}\``).join(', ')
  const rule = ((): string => {
    if (where === 'server') return L('core.workplace.server', { me, names, off: !on.length })
    if (on.length) {
      if (where === 'agent') return L('core.workplace.connected', { me, names, tools })
      return L('core.workplace.workThere', { me, names, tools, backup: where === 'computer_first' && o.server })
    }
    if (where === 'computer_only') return L('core.workplace.offAndNowhereElse', { me, names })
    return o.server ? `${L('core.workplace.offGoOnAtTheServer', { me, names })} ${leftOut(o)}` : L('core.workplace.offAndNoServer', { me, names })
  })()
  const alsoOff = on.length && off.length ? L('core.workplace.alsoOff', { names: off.map(called).join(', ') }) : ''
  return [L('core.workplace.title'), [rule, alsoOff].filter(Boolean).join(' ')].join('\n')
}

// Added to what a call gets when its computer went in the middle of a reply. `gone`: that computer's connector.
// Nothing when another computer of theirs is on (that answer already points to it) or there is nowhere else to go on.
export function whenItDrops(o: Where, gone: string): string {
  const it = o.places.find((p) => p.id === gone)
  if (!it || o.places.some((p) => p.on && p.id !== gone)) return ''
  if (workplaceOf(o.agent) === 'computer_only') return L('core.workplace.droppedStop', { me: o.me })
  if (!o.server) return ''
  return `${L('core.workplace.droppedGoOn', { me: o.me, name: it.name })} ${leftOut({ ...o, places: [{ ...it, on: false }] })}`
}
