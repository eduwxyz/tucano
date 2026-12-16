import { describe, expect, test } from 'vitest'
import { Approval, Inbox, decodeWith, parseJSON } from '../Models'

/**
 * An approval on a computer lent to the server (Tucano 0.2.37): only that computer's person
 * decides, as the core does. Before, the app gave the buttons to whoever saw the card, so an admin
 * reading the channel saw "Ver e aprovar" and got the core's refusal.
 */
describe('LentComputerTests', () => {
  const approval = (json: string): Approval => decodeWith(parseJSON(json), Approval)

  test("computerOwner is read, and an older server's approval has none", () => {
    expect(approval('{"id":"p1","agentId":"a1","tool":"node_bash","state":"pending","computerOwner":"maria"}').computerOwner).toBe('maria')
    expect(approval('{"id":"p2","agentId":"a1","tool":"create_issue","state":"pending"}').computerOwner).toBeNull()
  })

  test("on a lent computer only its person decides, not an admin, the owner nor the agent's person", () => {
    const lent = approval('{"id":"p1","agentId":"a1","tool":"node_bash","state":"pending","computerOwner":"maria"}')
    // Even if an inbox somehow carried it, the computer's person is the rule.
    const everyone = new Inbox({ approvals: [lent] })
    expect(['ana', 'bia', 'maria', 'carl'].map((p) => lent.decidable(p, everyone))).toEqual([false, false, true, false])
    expect(lent.decidable('maria', new Inbox())).toBe(true)
    // No person known yet: a lent computer stays on the safe side.
    expect(lent.decidable(null, null)).toBe(false)
    expect(lent.decidable(null, everyone)).toBe(false)
  })

  test('elsewhere on a server with people, the ones in my inbox', () => {
    const a = approval('{"id":"p2","agentId":"a1","tool":"create_issue","state":"pending"}')
    expect(a.decidable('carl', new Inbox({ approvals: [a] }))).toBe(true)
    expect(a.decidable('maria', new Inbox())).toBe(false)
  })

  test('with no people (an older server, or one person\'s), as before', () => {
    const a = approval('{"id":"p2","agentId":"a1","tool":"create_issue","state":"pending"}')
    expect(a.decidable(null, null)).toBe(true)
    expect(a.decidable('p1', null)).toBe(true)
  })
})
