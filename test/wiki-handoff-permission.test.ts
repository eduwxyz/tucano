// Through the real core: eligibility is checked again at send time, a second ask needs Reassign,
// the asked state is on the card after the review, and the manager setting picks the first agent.
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { Agent, WikiFinding, WikiWriter } from '../src/shared/types'
import { bootCore, type Client, type TestCore } from './helpers/core'

let core: TestCore
let ana: Client
let lia: Agent
let theo: Agent
let db: DatabaseSync
let id = ''
const key = 'stale:release-discipline'

beforeAll(async () => {
  process.env['TUCANO_LOCALE'] = 'en-US'
  setLang('en')
  core = await bootCore({ server: true })
  ana = core.connect()
  await ana.call('setMyName', { name: 'Ana' })
  const snap = await ana.call<{ agents: Agent[] }>('snapshot')
  lia = snap.agents.find((a) => a.handle === 'lia')!
  theo = snap.agents.find((a) => a.handle === 'theo')!
  await ana.call('saveAgent', { agent: { ...lia, wiki: 'read_write' }, channelIds: [] })
  await ana.call('saveAgent', { agent: { ...theo, wiki: 'read_write' }, channelIds: [] })
  await ana.call('wikiReview')
  db = new DatabaseSync(join(core.dataDir, 'wiki.db'))
  db.prepare('DELETE FROM findings WHERE key = ?').run(key)
  db.prepare('INSERT INTO findings (id, key, at, kind, pages, text, name, change_id, state) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?)')
    .run('synthetic-finding', key, Date.now(), 'stale', JSON.stringify(['Release discipline']), 'A dated promise is out of date.', 'open')
  id = 'synthetic-finding'
}, 40_000)
afterAll(() => {
  db?.close()
  setLang('pt')
})

const candidates = (): Promise<WikiWriter[]> => ana.call('wikiHandoffCandidates', { id })
const findings = (): Promise<WikiFinding[]> => ana.call<{ findings: WikiFinding[] }>('wikiReview').then((r) => r.findings)

describe('a finding handed to an agent', () => {
  it('offers writers with read and write access and says why the others cannot', async () => {
    const list = await candidates()
    expect(list.find((c) => c.handle === 'lia')?.ok).toBe(true)
    expect(list.find((c) => c.handle === 'nina')?.reason).toContain('read and write')
  })

  it('refuses at send time when a page is held from the chosen agent', async () => {
    db.prepare('INSERT OR REPLACE INTO held (title, person, at) VALUES (?, ?, ?)').run('release discipline', 'someone-else', Date.now())
    expect((await candidates()).find((c) => c.handle === 'lia')?.reason).toContain('held')
    await expect(ana.call('wikiAskFinding', { id, agentId: lia.id })).rejects.toThrow(/held/i)
    db.prepare("DELETE FROM held WHERE title = 'release discipline' AND person = 'someone-else'").run()
  })

  it('sends once, shows the asked state, and needs Reassign for a second ask', async () => {
    const { conversationId } = await ana.call<{ conversationId: string }>('wikiAskFinding', { id, agentId: lia.id })
    expect(conversationId).toBeTruthy()
    const asked = (await findings()).find((f) => f.id === id)!.asked
    expect(asked).toMatchObject({ handle: 'lia', agentId: lia.id, conversationId })
    await expect(ana.call('wikiAskFinding', { id, agentId: theo.id })).rejects.toThrow(/@lia/)
    await ana.call('wikiAskFinding', { id, agentId: theo.id, reassign: true })
    expect((await findings()).find((f) => f.id === id)!.asked?.handle).toBe('theo')
  })

  it('remembers the manager and the last used agent across the review', async () => {
    await ana.call('updateSettings', { patch: { wikiManager: lia.id } })
    const list = await candidates()
    expect(list.find((c) => c.agentId === lia.id)).toMatchObject({ manager: true, ok: true })
    expect(list.find((c) => c.agentId === theo.id)).toMatchObject({ last: true, ok: true })
  })

  it('clears the asked state on Cancel without closing the finding', async () => {
    await ana.call('wikiCancelFinding', { id })
    expect((await findings()).find((f) => f.id === id)?.asked).toBeUndefined()
    expect((await findings()).some((f) => f.id === id)).toBe(true)
  })

  it('keeps git findings out of the handoff', async () => {
    db.prepare('INSERT OR REPLACE INTO findings (id, key, at, kind, pages, text, name, change_id, state) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?)')
      .run('git-finding', 'git:remote', Date.now(), 'git', JSON.stringify(['Release discipline']), 'Push refused.', 'open')
    await expect(ana.call('wikiHandoffCandidates', { id: 'git-finding' })).rejects.toThrow()
  })
})
