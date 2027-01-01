// The app around agents writing first (src/core/reach.ts): under such a message, "não me avise disso" goes
// through the core to whoever it was written to and no one else, and each person's switch is their own.
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { Db } from '../src/core/db'
import type { Agent, Message, Settings } from '../src/shared/types'
import { bootCore, type Client, type TestCore } from './helpers/core'

let core: TestCore
let owner: Client
let bia: Client

beforeAll(async () => {
  core = await bootCore({
    server: true,
    prepare: (dir) => {
      const db = new Db(join(dir, 'tucano.db'))
      const me = db.owner().id
      db.addPerson({ id: 'bia', name: 'Bia', role: 'member', about: '' })
      db.saveAgent({ id: 'ana', name: 'Ana', handle: 'ana', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1000, used: 0, grants: {}, memory: 'read', computer: false, archived: false } as Agent)
      db.createConversation({ id: 'dm', kind: 'dm', name: 'ana', members: ['ana'], owner: me })
      const at = Date.now()
      const m: Message = { id: 'first', conversationId: 'dm', author: { kind: 'agent', id: 'ana' }, text: 'Já saiu?', at, run: { status: 'done', steps: [], endedAt: at, by: me, reach: { sources: [{ kind: 'deadline', at, text: 'mando até quinta', conversationId: 'dm', messageId: 'x' }] } } }
      db.saveMessage(m)
      db.saveMessage({ ...m, id: 'plain', run: { status: 'done', steps: [], endedAt: at } })
      db.saveReach(me, { key: 'deadline:x', state: 'sent', at, conversationId: 'dm', messageId: 'first' })
      db.close()
    }
  })
  owner = core.connect()
  bia = core.connect('bia')
  await owner.call('snapshot')
}, 30_000)

const muted = async (): Promise<unknown> => (await owner.call<{ messages: Message[] }>('snapshot')).messages.find((m) => m.id === 'first')?.run?.reach?.muted

describe('a message an agent wrote first, through the core', () => {
  it('is muted and unmuted by whoever it was written to', async () => {
    await owner.call('muteReach', { messageId: 'first', on: true })
    expect(await muted()).toBe(true)
    await owner.call('muteReach', { messageId: 'first', on: false })
    expect(await muted()).toBeUndefined()
  })
  it('is no one else\'s to mute, and an ordinary message has nothing to', async () => {
    await expect(bia.call('muteReach', { messageId: 'first', on: true })).rejects.toThrow()
    await expect(owner.call('muteReach', { messageId: 'plain', on: true })).rejects.toThrow()
    expect(await muted()).toBeUndefined()
  })
  it("turns off for one person and stays on for the other", async () => {
    await bia.call('updateSettings', { patch: { reachOut: false } })
    const of = async (c: Client): Promise<Settings> => (await c.call<{ settings: Settings }>('snapshot')).settings
    expect([(await of(bia)).reachOut, (await of(owner)).reachOut]).toEqual([false, undefined])
  })
  it("keeps where each person is, as their window says it", async () => {
    const zone = async (c: Client): Promise<string | undefined> => (await c.call<{ zone?: string }>('snapshot')).zone
    expect(await zone(bia)).toBe('')
    await bia.call('updateSettings', { patch: { timeZone: 'America/Sao_Paulo' } })
    await expect(bia.call('updateSettings', { patch: { timeZone: 'Nowhere/Land' } })).rejects.toThrow()
    expect([await zone(bia), await zone(owner)]).toEqual(['America/Sao_Paulo', ''])
  })
  it('is not counted among the replies in Executions', async () => {
    const page = await owner.call<{ rows: { id: string }[] }>('executions', { days: 7 })
    expect(JSON.stringify(page)).toContain('plain')
    expect(JSON.stringify(page)).not.toContain('"first"')
  })
})
