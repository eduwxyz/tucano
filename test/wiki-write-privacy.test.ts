// Where an agent's wiki write came from: a solo DM page is held for its person before it is announced
// or sent to git, and a restored private version is held again.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { pageKey, Wiki, wikiWrite } from '../src/core/wiki'

const fresh = (): Wiki => {
  const root = mkdtempSync(join(tmpdir(), 'tucano-write-privacy-'))
  const w = new Wiki({ dir: join(root, 'wiki'), indexPath: join(root, 'wiki.db'), dmOf: (id) => (id === 'dm-ana' ? 'ana' : null) })
  w.init(false)
  return w
}
const agent = { id: 'lia', name: 'Lia' }
const write = (w: Wiki, conversationId: string, title = 'Private plan'): void => {
  const result = wikiWrite(w, agent, 'wiki_write', { page: title, text: 'Ana only.' }, () => true, { conversationId })
  expect(result.error).toBeUndefined()
}

describe('where an agent wiki write came from', () => {
  it('holds a solo DM write for its person when the workspace becomes a team', () => {
    const w = fresh()
    write(w, 'dm-ana')
    w.inherit('ana')
    expect(w.heldTitles('bia').has(pageKey('Private plan'))).toBe(true)
    expect(w.view(w.heldTitles('bia')).search('Ana only')).toEqual([])
    expect(w.view(w.heldTitles('ana')).page('Private plan')?.body).toContain('Ana only')
  })

  it('holds a new DM page before the write is announced or sent to git', () => {
    const root = mkdtempSync(join(tmpdir(), 'tucano-write-publish-'))
    const published: string[][] = []
    const w = new Wiki({ dir: join(root, 'wiki'), indexPath: join(root, 'wiki.db'), dmOf: () => 'ana', onWrite: () => published.push(w.heldFiles()) })
    w.init(false)
    w.inherit('ana')
    write(w, 'dm-ana')
    expect(published.at(-1)).toEqual(['pages/Private plan.md'])
    expect(w.view(w.heldTitles('bia')).page('Private plan')).toBeUndefined()
    expect(w.history('Private plan')[0]).toMatchObject({ by: 'lia', action: 'create' })
  })

  it('holds an existing shared page when private text is appended or corrected', () => {
    const w = fresh()
    w.inherit('ana')
    w.save({ title: 'Project', body: 'Public.', by: 'ana', byName: 'Ana' })
    write(w, 'dm-ana', 'Project')
    expect(w.view(w.heldTitles('bia')).page('Project')).toBeUndefined()
    w.release('Project')
    const result = wikiWrite(w, agent, 'wiki_edit', { page: 'Project', old: 'Public.', new: 'Private.' }, () => true, { conversationId: 'dm-ana' })
    expect(result.error).toBeUndefined()
    expect(w.view(w.heldTitles('bia')).page('Project')).toBeUndefined()
  })

  it('keeps a channel write shared', () => {
    const w = fresh()
    w.inherit('ana')
    write(w, 'channel', 'Shared project')
    expect(w.heldFiles()).toEqual([])
    expect(w.view(w.heldTitles('bia')).page('Shared project')).toBeDefined()
  })

  it('reholds a released DM version when it is restored', () => {
    const w = fresh()
    w.inherit('ana')
    write(w, 'dm-ana')
    const version = w.history('Private plan')[0]!
    w.release('Private plan')
    w.save({ title: 'Private plan', body: 'For the team.', by: 'ana', byName: 'Ana' })
    expect(w.restore(version.id, 'ana', 'Ana').reheld).toBe(true)
    expect(w.view(w.heldTitles('bia')).page('Private plan')).toBeUndefined()
  })
})
