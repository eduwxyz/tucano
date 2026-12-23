// The agent's own closing call for a handed finding. The person can dismiss from the card, but an
// agent may only close the one finding assigned to it, and only while it still can write the wiki.
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { resolveFindingHandoff } from '../src/core/wiki-handoff'
import { Wiki } from '../src/core/wiki'
import { setLang } from '../src/shared/lang'
import type { Agent } from '../src/shared/types'

setLang('en')
const roots: string[] = []
let root = ''
let wiki: Wiki
const entry = { key: 'stale:release-discipline', kind: 'stale' as const, pages: ['Release discipline'], text: 'A dated promise is out of date.' }
const agent = (id: string, extra: Partial<Agent> = {}): Agent => ({
  id, handle: id, name: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1,
  used: 0, grants: {}, memory: 'auto', computer: false, archived: false, wiki: 'read_write', ...extra
})
const lia = agent('lia-id')

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'tucano-finding-done-'))
  roots.push(root)
  wiki = new Wiki({ dir: join(root, 'wiki'), indexPath: join(root, 'wiki.db') })
  wiki.init(false)
  wiki.setFindings([entry])
})
afterAll(() => {
  for (const r of roots) { try { rmSync(r, { recursive: true, force: true }) } catch { /* scratch */ } }
})

const current = () => wiki.findings().find((f) => f.kind === 'stale')!
const assign = (agentId = lia.id): void => {
  const f = current()
  wiki.setAsked(wiki.findingKey(f.id)!, { agentId, handle: 'lia', at: 1, conversationId: 'dm-1' })
}

describe('the tool that closes a handed finding', () => {
  it('closes only the finding assigned to the calling agent', () => {
    assign()
    const id = current().id
    const r = resolveFindingHandoff(wiki, lia, id)
    expect(r.error).toBeUndefined()
    expect(r.text).toContain('no longer on the review list')
    expect(wiki.findingState(id)).toBe('resolved')
    expect(wiki.asked(wiki.findingKey(id)!)).toBeUndefined()
    expect(wiki.findings()).toHaveLength(0)
  })

  it('refuses a missing id, an unknown id and a closed finding', () => {
    expect(resolveFindingHandoff(wiki, lia, undefined).text).toContain('Give the finding id')
    expect(resolveFindingHandoff(wiki, lia, 'no-such-finding').text).toContain('cannot be handed')
    const id = current().id
    wiki.dismissFinding(id)
    expect(resolveFindingHandoff(wiki, lia, id).text).toContain('no longer open')
    expect(wiki.findingState(id)).toBe('dismissed')
  })

  it('refuses a different agent, an archived agent, a Tuca and read-only access without removing anything', () => {
    assign('theo-id')
    const id = current().id
    expect(resolveFindingHandoff(wiki, lia, id).text).toContain('another agent')
    wiki.clearAsked(wiki.findingKey(id)!)
    assign()
    expect(resolveFindingHandoff(wiki, agent(lia.id, { wiki: 'read' }), id).text).toContain('cannot write')
    expect(resolveFindingHandoff(wiki, agent(lia.id, { archived: true }), id).error).toBe(true)
    expect(resolveFindingHandoff(wiki, agent(lia.id, { kind: 'tuca' }), id).error).toBe(true)
    expect(wiki.findingState(id)).toBe('open')
    expect(wiki.asked(wiki.findingKey(id)!)).toBeDefined()
  })

  it('refuses a finding with a pending or conflict change so no stale change card is left', () => {
    wiki.setFindings([{ ...entry, ops: [{ op: 'replace', page: 'Release discipline', old: 'a', new: 'b' }] }])
    const f = current()
    expect(f.change?.state).toBe('pending')
    assign()
    expect(resolveFindingHandoff(wiki, lia, f.id).text).toContain('change is waiting for review')
    const db = new DatabaseSync(join(root, 'wiki.db'))
    db.prepare("UPDATE changes SET state = 'conflict' WHERE id = ?").run(f.change!.id)
    db.close()
    expect(resolveFindingHandoff(wiki, lia, f.id).error).toBe(true)
    expect(wiki.findingState(f.id)).toBe('open')
    expect(wiki.asked(wiki.findingKey(f.id)!)).toBeDefined()
  })

  it('refuses a finding that was never assigned and a git finding', () => {
    const id = current().id
    expect(resolveFindingHandoff(wiki, lia, id).text).toContain('not assigned')
    wiki.setFindings([{ key: 'git:remote', kind: 'git', pages: ['Release discipline'], text: 'Push refused.' }])
    const gitId = wiki.findings().find((f) => f.kind === 'git')!.id
    expect(resolveFindingHandoff(wiki, lia, gitId).text).toContain('cannot be handed')
    expect(wiki.findings()).toHaveLength(1)
  })
})
