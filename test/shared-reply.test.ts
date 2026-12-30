// A reply for several people at once is nobody's own: what it hands on stays within what they all see,
// and is never the owner's by default.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Db } from '../src/core/db'
import { namedRequester, requesterOf } from '../src/core/people'

describe('work handed on from a reply for several people', () => {
  it('keeps who they were, and runs within what they all see', () => {
    const db = new Db(join(mkdtempSync(join(tmpdir(), 'ad-shared-')), 'test.db'))
    db.createConversation({ id: 'c1', kind: 'channel', name: 'vendas', members: [] })
    db.addPerson({ id: 'ana', name: 'Ana', role: 'member', about: '', access: { mode: 'picked', agents: ['a1', 'a2'], sectors: [], channels: ['c1'] } })
    db.addPerson({ id: 'rui', name: 'Rui', role: 'member', about: '', access: { mode: 'picked', agents: ['a1'], sectors: [], channels: ['c1'] } })
    db.saveDelegation({ id: 'd1', from: 'a1', to: 'a2', conversationId: 'c1', rootId: 'r1', originConversationId: 'c1', originMessageId: 'm1', requestedBy: '', askers: ['ana', 'rui'], text: 'revisar', state: 'open', createdAt: Date.now() })
    expect(db.delegation('d1')?.askers).toEqual(['ana', 'rui'])

    const who = requesterOf(db, db.conversation('c1')!, [], 'r1')
    expect(who.id).toBe('')
    expect(who.role).toBe('member')
    expect(who.access).toMatchObject({ mode: 'picked' })
    expect(who.access?.mode === 'picked' && who.access.agents).not.toContain('a2') // Rui doesn't see it
    expect(namedRequester(db, db.conversation('c1')!, [], 'r1')).toBeUndefined()
  })
})
