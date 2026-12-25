// What the server (src/server/index.ts) has for a core in test/helpers/server.ts: the core's own rules and hub over a
// team in memory (live-replies.ts), and nothing else of it, so a test decides each thing that is said and when.
import type { EventEmitter } from 'node:events'
import type { PortLike } from '../../src/core/people'
import { team } from './live-replies'

type Port = PortLike & EventEmitter
type FromServer = { type?: string; id?: string; key?: string; person?: string; conversationId?: string | null } | null
type Call = { id: number; method: string; params?: { ids?: string[] } }
const parent = (process as unknown as { parentPort: Port }).parentPort

export const core = {
  ...team<Port>(() => { throw new Error('its pages come over the network') }),
  keys: new Map<string, string>(), // a person's key, and whose it is
  opened: [] as FromServer[], // what the server said of each line it opened
  viewing: [] as FromServer[] // … and of the conversation someone has open
}

parent.on('message', ({ data, ports: [port] }: { data: FromServer; ports: Port[] }) => {
  if (data?.type === 'auth') return parent.postMessage({ type: 'auth-result', id: data.id, person: core.db.person(core.keys.get(data.key ?? '') ?? '') })
  if (data?.type === 'viewing') return void core.viewing.push(data)
  if (!port || !core.hub.add(port, data)) return
  core.opened.push(data)
  port.on('close', () => core.hub.delete(port))
  port.on('message', ({ data: { id, method, params } }: { data: Call }) =>
    port.postMessage({ id, result: method === 'runSteps' ? Object.fromEntries((params?.ids ?? []).map((m) => [m, core.db.message(m)?.run?.steps])) : null })
  )
})
