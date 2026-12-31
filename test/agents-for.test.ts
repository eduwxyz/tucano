// agentsFor reads what a person sees over the whole team, then keeps the agents asked about: a sector is
// found by its head, who is not in the list when it is a DM with one agent of that sector (#758).
import { describe, expect, it } from 'vitest'
import { agentsFor } from '../src/core/access-policy'
import { Db } from '../src/core/db'
import type { Agent, PersonAccess } from '../src/shared/types'

const agent = (id: string, extra: Partial<Agent> = {}): Agent => ({ id, name: id, handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, ...extra })
const picked = (p: Partial<PersonAccess> = {}): PersonAccess => ({ mode: 'picked', sectors: [], agents: [], channels: [], ...p })
const team = [agent('head'), agent('w1', { reportsTo: 'head' }), agent('w2', { reportsTo: 'head' }), agent('other'), agent('tuca', { kind: 'tuca' })]
const db = new Db(':memory:')
for (const a of team) db.saveAgent(a)
const ids = (a: Agent[]): string[] => a.map((x) => x.id).sort()

describe('agentsFor', () => {
  it("keeps a sector's agent in a DM with only that agent", () => {
    const member = { role: 'member' as const, access: picked({ sectors: ['head'] }) }
    expect(ids(agentsFor(db, member, [agent('w1', { reportsTo: 'head' })]))).toEqual(['w1'])
    expect(ids(agentsFor(db, member, [agent('w2', { reportsTo: 'head' })]))).toEqual(['w2'])
  })
  it('still leaves out an agent outside their sector', () => {
    const member = { role: 'member' as const, access: picked({ sectors: ['head'] }) }
    expect(agentsFor(db, member, [agent('other')])).toEqual([])
    expect(ids(agentsFor(db, member, team))).toEqual(['head', 'tuca', 'w1', 'w2'])
  })
  it('gives the same list as before to someone who sees everything or was given agents one by one', () => {
    expect(ids(agentsFor(db, { role: 'owner' }, team))).toEqual(ids(team))
    const one = { role: 'member' as const, access: picked({ agents: ['w2'] }) }
    expect(ids(agentsFor(db, one, [agent('w2', { reportsTo: 'head' })]))).toEqual(['w2'])
    expect(agentsFor(db, one, [agent('w1', { reportsTo: 'head' })])).toEqual([])
  })
})
