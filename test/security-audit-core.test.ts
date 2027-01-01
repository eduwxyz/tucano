// What a server answers a team's member, over its own calls (#1280).
import { beforeAll, expect, it } from 'vitest'
import { join } from 'node:path'
import type { Agent } from '../src/shared/types'
import type { VaultUse } from '../src/shared/vault'
import { Db } from '../src/core/db'
import { bootCore, type TestCore } from './helpers/core'

const agent = (id: string): Agent => ({ id, name: id, handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false })
let core: TestCore
let owner = ''

beforeAll(async () => {
  core = await bootCore({
    server: true,
    seed: false,
    prepare: (dir) => {
      const db = new Db(join(dir, 'tucano.db'))
      owner = db.ownerId()
      for (const id of ['bia', 'edu']) db.addPerson({ id, name: id, role: 'member', about: '' })
      for (const id of ['a1', 'a2']) db.saveAgent(agent(id))
      db.createConversation({ id: 'open', kind: 'channel', name: 'open', members: ['a1', 'a2'] })
      db.createConversation({ id: 'closed', kind: 'channel', name: 'closed', members: ['a1'], people: [{ id: 'bia', since: 0 }] })
      db.createConversation({ id: 'edu-dm', kind: 'dm', name: 'a1', members: ['a1'], owner: 'edu' })
      db.setMeta('heritageAt', '5000') // when the team began: what a channel held before is the owner's
      const show = (id: string, conversationId: string, at: number): void => {
        db.saveMessage({ id: `m-${id}`, conversationId, author: { kind: 'agent', id: 'a1' }, text: 'here', at })
        db.saveArtifact({ id, agentId: 'a1', conversationId, messageId: `m-${id}`, kind: 'file', name: 'x.txt', title: 'x', source: '/x', size: 1, createdAt: at } as never)
      }
      show('before', 'closed', 1_000)
      show('after', 'closed', 9_000)
      db.saveVaultKey({ id: 'team', name: 'STRIPE', agents: ['a1'], approve: false, hint: '', createdAt: 1, updatedAt: 1 } as never)
      db.saveVaultKey({ id: 'bias', name: 'MINE', owner: 'bia', agents: ['a1'], approve: false, hint: '', createdAt: 1, updatedAt: 1 } as never)
      const use = (id: string, keyId: string, conversationId: string): void => db.recordVaultUse({ id, keyId, name: keyId, agentId: 'a1', conversationId, via: 'bash', at: 9_500 })
      use('u1', 'team', 'edu-dm')
      use('u2', 'team', 'open')
      use('u3', 'bias', 'open')
      db.close()
    }
  })
})

const access = async (person: string, artifact: string): Promise<boolean> => (await core.ask<{ ok: boolean }>({ type: 'access', person, artifact }, 'access-result')).ok

it('a file from before the team, or from a channel closed to them, isn’t a member’s by its address', async () => {
  expect(await access(owner, 'before')).toBe(true)
  expect(await access('bia', 'after')).toBe(true)
  expect(await access('bia', 'before')).toBe(false)
  expect(await access('edu', 'after')).toBe(false)
})

it('who used the team’s keys is for admins, and never where a DM was; a member sees their own', async () => {
  const uses = async (person?: string): Promise<string[]> => (await core.connect(person).call<VaultUse[]>('vaultUses')).map((u) => u.id).sort()
  expect(await uses('bia')).toEqual(['u3'])
  expect(await uses('edu')).toEqual([])
  expect(await uses(owner)).toEqual(['u2'])
})

it('a server brings in no folder of its own machine', async () => {
  const c = core.connect(owner)
  await expect(c.call('wikiImport', { dir: '/etc' })).rejects.toThrow()
  await expect(c.call('setWikiDir', { dir: '/etc' })).rejects.toThrow()
})
