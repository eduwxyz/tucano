// Someone who just came in with an invite opens, once, on their welcome: the Tuca's DM in Completo (his
// welcome waits there), Início in the Leve. Then, and for the owner always, the app opens as it always does.
import { describe, expect, it } from 'vitest'
import type { Agent, Conversation, Person, Settings } from '../src/shared/types'
import { arrivalView } from '../src/renderer/src/store'

const tuca = { id: 't1', kind: 'tuca' } as Agent
const owner: Person = { id: 'ana', name: 'Ana', role: 'owner', about: '' }
const julia: Person = { id: 'ju', name: 'Júlia', role: 'member', about: '' }
const conversations = [
  { id: 'ch', kind: 'channel', name: 'geral', members: [] },
  { id: 'dm-ana', kind: 'dm', name: 't1', members: ['t1'], owner: 'ana' },
  { id: 'dm-ju', kind: 'dm', name: 't1', members: ['t1'], owner: 'ju' }
] as Conversation[]
const snap = (onboarding: Settings['onboarding'], more: Partial<Settings> = {}, you = 'ju') => ({ settings: { onboarding, ...more } as Settings, conversations, agents: [tuca], people: [owner, julia], you })

describe('where someone invited lands', () => {
  it("in Completo, their own DM with the Tuca; in the Leve, Início", () => {
    expect(arrivalView(snap({ done: true, guest: { by: 'Ana', at: 1 } }))).toEqual({ kind: 'conversation', id: 'dm-ju' })
    expect(arrivalView(snap({ done: true, guest: { by: 'Ana' } }, { viewMode: 'leve' }))).toEqual({ kind: 'home' })
  })

  it('only once, never for the owner, and nowhere special without a welcome to open', () => {
    expect(arrivalView(snap({ done: true, guest: { by: 'Ana', landed: true } }))).toBeUndefined()
    expect(arrivalView(snap({ done: true }))).toBeUndefined()
    expect(arrivalView(snap({ done: true, guest: { by: 'Ana' } }, {}, 'ana'))).toBeUndefined()
    expect(arrivalView({ ...snap({ done: true, guest: { by: 'Ana' } }), conversations: conversations.filter((c) => c.id !== 'dm-ju') })).toBeUndefined()
  })
})
