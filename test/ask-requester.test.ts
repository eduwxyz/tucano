// Whose ok an action waits for: whoever looks after the agent, or, for the kinds of action the agent leaves to
// whoever asked, the person who asked. Paying is never left to them.
import { describe, expect, it } from 'vitest'
import { approvalKinds, cleanAskRequester, requesterDecides } from '../src/shared/actions'
import type { Agent, Person } from '../src/shared/types'
import { Db } from '../src/core/db'
import { People } from '../src/core/people'

const agent = (id: string, extra: Partial<Agent> = {}): Agent => ({ id, name: id, handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, ...extra })
const call = (tool: string, connectorId = 'gmail', args: Record<string, unknown> = {}): { connectorId: string; tool: string; args: Record<string, unknown> } => ({ connectorId, tool, args })

describe('the kinds of action in an approval', () => {
  it('come from the tool, the command or the click', () => {
    expect(approvalKinds(call('send_email'))).toEqual(['send'])
    expect(approvalKinds(call('bash', 'computador', { command: 'git push origin main' }))).toContain('push')
    expect(approvalKinds(call('click', 'navegador'))).toEqual(['browser'])
    expect(approvalKinds(call('click', 'apps'))).toEqual(['apps'])
    expect(approvalKinds(call('list_messages'))).toEqual([])
  })

  it('are the requester\'s to allow only when the agent leaves every one of them to whoever asked', () => {
    const leaves = { askRequester: cleanAskRequester(['send', 'delete']) }
    expect(requesterDecides(leaves, call('send_email'))).toBe(true)
    expect(requesterDecides(leaves, call('delete_file'))).toBe(true)
    expect(requesterDecides(leaves, call('publish_page'))).toBe(false)
    expect(requesterDecides({}, call('send_email'))).toBe(false)
    expect(requesterDecides(undefined, call('send_email'))).toBe(false)
    // Something read asks no one; nothing to leave.
    expect(requesterDecides(leaves, call('list_messages'))).toBe(false)
  })

  it('never leave paying to whoever asked', () => {
    expect(cleanAskRequester(['pay', 'send', 'nonsense'])).toEqual(['send'])
    expect(requesterDecides({ askRequester: ['pay', 'send'] as Agent['askRequester'] }, call('pay_invoice'))).toBe(false)
  })
})

describe('who may decide', () => {
  function team(): { db: Db; people: People; ana: Person; bia: Person; carl: Person } {
    const db = new Db(':memory:')
    db.renamePerson(db.ownerId(), 'Ana')
    const people = new People(db)
    const ana = db.owner()
    const join = (name: string): Person => {
      const r = people.join(people.createInvite(ana, { role: 'member' }).code, name)
      if (!('person' in r)) throw new Error(r.error)
      return r.person
    }
    db.saveAgent(agent('beto', { askRequester: ['send'] }))
    return { db, people, ana, bia: join('Bia'), carl: join('Carl') }
  }

  it('keeps the rule with the agent, cleaned', () => {
    const { db } = team()
    expect(db.agent('beto')!.askRequester).toEqual(['send'])
    db.saveAgent({ ...db.agent('beto')!, askRequester: ['pay'] as Agent['askRequester'] })
    expect(db.agent('beto')!.askRequester).toBeUndefined()
  })

  it('lets the person who asked decide what the agent leaves to them, and no one else who is not its keeper', () => {
    const { people, ana, bia, carl } = team()
    const send = { agentId: 'beto', requestedBy: bia.id, ...call('send_email') }
    const pay = { agentId: 'beto', requestedBy: bia.id, ...call('pay_invoice') }
    expect(people.canDecide(bia, send)).toBe(true)
    expect(people.canDecide(carl, send)).toBe(false)
    expect(people.canDecide(ana, send)).toBe(true) // the owner looks after the agent
    expect(people.canDecide(bia, pay)).toBe(false)
    expect(people.canDecide(ana, pay)).toBe(true)
  })

  it('moves an agent to another keeper', () => {
    const { db, people, bia } = team()
    db.setAgentOwner('beto', bia.id)
    expect(db.agent('beto')!.owner).toBe(bia.id)
    expect(people.canDecide(bia, { agentId: 'beto', ...call('pay_invoice') })).toBe(true)
  })
})
