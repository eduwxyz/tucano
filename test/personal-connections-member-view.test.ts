import { describe, expect, it } from 'vitest'
import { People } from '../src/core/people'
import type { Db } from '../src/core/db'
import { CATALOG } from '../src/shared/connector-catalog'
import type { Connector } from '../src/shared/types'

// What a member is told of a connector that each person connects: enough to recognise the service, nothing kept here.
describe("a member's view of a connector that is each person's", () => {
  const people = new People({} as Db)
  const member = { role: 'member' as const, id: 'p1' }
  const entry = CATALOG.find((e) => e.scope === 'person' && !e.local && !e.url.includes('{'))!

  it("carries the store's own address, so the app shows the service's name and mark", () => {
    const c: Connector = { id: 'c1', name: entry.name, kind: 'remote', url: entry.url, auth: 'oauth', status: 'disconnected', tools: [], scope: 'person' }
    expect(people.connectorFor(member, c).url).toBe(entry.url)
  })

  it('never carries the address of one added by hand, nor of a connector that is the team\'s', () => {
    const byHand: Connector = { id: 'c2', name: 'CRM', kind: 'remote', url: 'https://crm.example.com/mcp?key=abc', auth: 'none', status: 'disconnected', tools: [], scope: 'person' }
    const teams: Connector = { id: 'c3', name: entry.name, kind: 'remote', url: entry.url, auth: 'oauth', status: 'connected', tools: [], scope: 'team' }
    expect(people.connectorFor(member, byHand).url).toBeUndefined()
    expect(people.connectorFor(member, teams).url).toBeUndefined()
  })
})
