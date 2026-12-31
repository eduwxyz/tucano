// What a server keeps of the workspace for itself (src/server): asked of the real core in one small message, and
// the same the owner's snapshot says, which is where the server used to read it.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { Agent } from '../src/shared/types'
import type { Snapshot } from '../src/shared/rpc'
import { Db } from '../src/core/db'
import type { ServerView } from '../src/core/people'
import { bootCore, type Client, type TestCore } from './helpers/core'

vi.setConfig({ testTimeout: process.platform === 'win32' ? 60_000 : 30_000 })

let core: TestCore
let owner: Client
const agent = (id: string, extra: Partial<Agent> = {}): Agent => ({ id, name: id, handle: id, role: '', color: 'sky', instructions: '', modelId: 'opus', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: true, archived: false, ...extra })

beforeAll(async () => {
  core = await bootCore({
    server: true,
    prepare: (dataDir) => {
      const db = new Db(join(dataDir, 'tucano.db'))
      for (const a of [agent('web', { computerKind: 'mac' }), agent('api', { computerKind: 'mac' }), agent('parado', { computer: false })]) db.saveAgent(a)
      db.addPerson({ id: 'bia', name: 'Bia', role: 'admin', about: '' })
      db.setEmail('bia', 'bia@example.com')
      db.addPerson({ id: 'caio', name: 'Caio', role: 'member', about: '', access: { mode: 'picked', sectors: [], agents: ['web'], channels: [] } })
      db.createConversation({ id: 'geral', kind: 'channel', name: 'geral', members: ['web', 'api'] })
      db.createConversation({ id: 'dm-bia', kind: 'dm', name: 'api', members: ['api'], owner: 'bia' })
      // Pages being served (this very process stands in for them): the last one from Bia's own DM, not the owner's to see.
      const serve = (agentId: string, name: string, port: number, conversationId?: string): void => {
        db.saveService(agentId, { name, command: 'x', port, startedAt: 1, ...(conversationId ? { conversationId } : {}) })
        const run = join(dataDir, 'computers', agentId, 'work', '.run')
        mkdirSync(run, { recursive: true })
        writeFileSync(join(run, `${name}.pid`), String(process.pid))
      }
      serve('web', 'site', 4101)
      serve('api', 'painel', 4102, 'geral')
      serve('api', 'segredo', 4103, 'dm-bia')
      db.close()
    }
  })
  owner = core.connect()
}, 60_000)

// Answered before `tell` returns: what a server asks right after opening its port has no gap for a change to fall in.
const view = (): ServerView => {
  const from = core.toMain.length
  core.tell({ type: 'server-view' })
  const got = core.toMain.slice(from)
  expect(got.map((m) => m['type'])).toEqual(['server-view-result'])
  return got[0]!['data'] as ServerView
}
const same = async (): Promise<ServerView> => {
  const snap = await owner.call<Snapshot>('snapshot')
  const v = view()
  expect(v).toEqual({ team: snap.settings.workspaceLabel?.trim() ?? '', you: snap.you, people: snap.people, computers: snap.computers })
  return v
}

describe('what a server asks at its start', () => {
  it('is what the owner’s snapshot says: the name, who is who, and the pages the owner may see', async () => {
    const v = await same()
    expect(v.team).toBe('')
    expect(v.people.map((p) => p.id)).toEqual(expect.arrayContaining([v.you, 'bia', 'caio']))
    expect(v.people.find((p) => p.id === 'bia')?.email).toBe('bia@example.com')
    const ports = v.computers.flatMap((c) => c.services.filter((s) => s.running).map((s) => s.port))
    expect(ports.sort()).toEqual([4101, 4102]) // not the page of Bia's DM
  })

  it('goes on being it after a change, which also reaches the port opened before asking', async () => {
    await owner.call('updateSettings', { patch: { workspaceLabel: '  Costa & Lima ' } })
    await owner.call('setMyName', { name: 'Ana' })
    const v = await same()
    expect(v.team).toBe('Costa & Lima')
    expect(v.people.find((p) => p.id === v.you)?.name).toBe('Ana')
    expect(owner.events.some((e) => e.type === 'settings' && e.settings.workspaceLabel?.trim() === v.team)).toBe(true)
    expect(owner.events.some((e) => e.type === 'people' && e.people.some((p) => p.name === 'Ana'))).toBe(true)
  })
})
