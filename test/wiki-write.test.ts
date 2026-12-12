// An agent given "read and write" keeps the wiki itself: wiki_write creates a page or adds to it,
// wiki_edit swaps a passage. Nothing replaces a page whole, a passage that moved is refused instead
// of guessed, a wiki that takes no writes says why, and a page held for someone else is untouched.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Wiki, wikiCall, wikiToolsFor, wikiWrite, WIKI_WRITE_TOOLS } from '../src/core/wiki'
import { Db } from '../src/core/db'
import { liveContext } from '../src/core/context'
import { setLang } from '../src/shared/lang'
import { type Agent, wikiAccess, wikiWrites } from '../src/shared/types'

const fresh = (readOnly?: () => string | undefined): Wiki => {
  const root = mkdtempSync(join(tmpdir(), 'tucano-wiki-w-'))
  const w = new Wiki({ dir: join(root, 'wiki'), indexPath: join(root, 'wiki.db'), ...(readOnly ? { readOnly } : {}) })
  w.init(false)
  return w
}
const by = { by: 'me', byName: 'Ana' }
const lia = { id: 'a1', name: 'Lia' }
const open = (): boolean => true
const shut = (): boolean => false

beforeAll(() => setLang('en'))
afterAll(() => setLang('pt'))

describe('the level an agent has, and the tools that come with it', () => {
  it('reads by default, and may write only when told to', () => {
    expect(wikiAccess({})).toBe('read')
    expect(wikiWrites({})).toBe(false)
    expect(wikiAccess({ wiki: 'read_write' })).toBe('read_write')
    expect(wikiWrites({ wiki: 'read_write' })).toBe(true)
    expect(wikiAccess({ wiki: 'read_write', kind: 'tuca' })).toBe('none') // the Tuca belongs to the app
  })

  it('keeps read_write when an agent is saved and read back', () => {
    const db = new Db(':memory:')
    const agent: Agent = { ...lia, handle: 'lia', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, owner: 'ana', wiki: 'read_write' }
    db.saveAgent(agent)
    expect(db.agent(agent.id)?.wiki).toBe('read_write')
    db.close()
  })

  it('hands out three tools for reading and six for reading and writing', () => {
    expect(wikiToolsFor('none').map((t) => t.name)).toEqual([])
    expect(wikiToolsFor('read').map((t) => t.name)).toEqual(['wiki_index', 'wiki_search', 'wiki_read'])
    expect(wikiToolsFor('read_write').map((t) => t.name)).toEqual(['wiki_index', 'wiki_search', 'wiki_read', 'wiki_write', 'wiki_edit', 'wiki_finding_done'])
    for (const t of WIKI_WRITE_TOOLS) expect(t.description.length).toBeGreaterThan(40)
  })
})

describe('an agent writing in the wiki', () => {
  it('creates a page, with the kind it asked for, and the agent as its author', () => {
    const w = fresh()
    const r = wikiWrite(w, lia, 'wiki_write', { page: 'Apartment 302', text: 'Budget approved in three parts.', kind: 'Project' }, open)
    expect(r.error).toBeUndefined()
    expect(r.step).toEqual({ label: 'Created in the wiki', detail: 'Apartment 302' })
    const p = w.page('Apartment 302')!
    expect(p.kind).toBe('Project')
    expect(p.body).toContain('Budget approved in three parts.')
    expect(p.updatedBy).toBe('a1')
    expect(w.history('Apartment 302')[0]).toMatchObject({ by: 'a1', action: 'create' })
    expect(w.log()[0]).toContain('**Lia** created [[Apartment 302]]')
  })

  it('adds to the end of a page that exists instead of writing over it', () => {
    const w = fresh()
    w.save({ title: 'Marcos Lima', kind: 'Person', body: 'Client on the renovation.', ...by })
    const r = wikiWrite(w, lia, 'wiki_write', { page: '[[Marcos Lima]]', text: 'Signed on 12 November.' }, open)
    expect(r.error).toBeUndefined()
    expect(r.step.detail).toBe('Marcos Lima')
    expect(w.page('Marcos Lima')!.body.trim()).toBe('Client on the renovation.\n\nSigned on 12 November.')
    expect(w.history('Marcos Lima')[0]).toMatchObject({ by: 'a1', action: 'edit' })
  })

  it('puts it under a section, making the section when it is not there', () => {
    const w = fresh()
    w.save({ title: 'Marcos Lima', kind: 'Person', body: 'Client.\n\n## Talks\nWe spoke in October.', ...by })
    expect(wikiWrite(w, lia, 'wiki_write', { page: 'Marcos Lima', section: 'Talks', text: 'We spoke in November.' }, open).error).toBeUndefined()
    expect(w.page('Marcos Lima')!.body.trim()).toBe('Client.\n\n## Talks\nWe spoke in October.\nWe spoke in November.')
    expect(wikiWrite(w, lia, 'wiki_write', { page: 'Marcos Lima', section: 'Payments', text: 'Three instalments.' }, open).error).toBeUndefined()
    expect(w.page('Marcos Lima')!.body).toContain('## Payments\nThree instalments.')
  })

  it('corrects a passage that is still there, and refuses one that has gone', () => {
    const w = fresh()
    w.save({ title: 'Renovation', kind: 'Project', body: 'Starts in December.', ...by })
    const r = wikiWrite(w, lia, 'wiki_edit', { page: 'Renovation', old: 'December', new: 'January' }, open)
    expect(r.error).toBeUndefined()
    expect(r.step.label).toBe('Corrected in the wiki')
    expect(w.page('Renovation')!.body.trim()).toBe('Starts in January.')
    const gone = wikiWrite(w, lia, 'wiki_edit', { page: 'Renovation', old: 'December', new: 'March' }, open)
    expect(gone.error).toBe(true)
    expect(gone.text).toBe('The passage to swap is no longer in "Renovation".')
    expect(w.page('Renovation')!.body.trim()).toBe('Starts in January.')
  })

  it('says it has no page to correct, and how to write one', () => {
    const w = fresh()
    const r = wikiWrite(w, lia, 'wiki_edit', { page: 'Nobody', old: 'a', new: 'b' }, open)
    expect(r.error).toBe(true)
    expect(r.text).toContain('wiki_write')
  })

  it('asks for what it needs instead of writing an empty page', () => {
    const w = fresh()
    expect(wikiWrite(w, lia, 'wiki_write', { page: 'X' }, open)).toMatchObject({ error: true })
    expect(wikiWrite(w, lia, 'wiki_write', { text: 'without a title' }, open)).toMatchObject({ error: true })
    expect(w.count()).toBe(0)
  })

  it('refuses a page that this conversation cannot read, and does not write it', () => {
    const w = fresh()
    w.save({ title: 'Diary', kind: 'Person', body: 'Secret.', ...by })
    const r = wikiWrite(w, lia, 'wiki_write', { page: 'Diary', text: 'More.' }, shut)
    expect(r.error).toBe(true)
    expect(w.page('Diary')!.body.trim()).toBe('Secret.')
  })

  it('takes no writes from anyone when the wiki is read-only, and says why', () => {
    const w = fresh(() => 'the repository key can only read')
    const r = wikiWrite(w, lia, 'wiki_write', { page: 'New', text: 'Text.' }, open)
    expect(r.error).toBe(true)
    expect(r.text).toContain('can only read')
    expect(w.page('New')).toBeUndefined()
  })

  it('what it writes is there for the reading tools, index and search alike', () => {
    const w = fresh()
    wikiWrite(w, lia, 'wiki_write', { page: 'Morretes', text: 'Train over the Serra do Mar in February.', kind: 'Project' }, open)
    expect(wikiCall(w, 'wiki_index', {}).text).toContain('[[Morretes]]')
    expect(wikiCall(w, 'wiki_search', { query: 'serra do mar' }).text).toContain('[[Morretes]]')
    expect(w.count()).toBe(1)
  })
})

describe('what the agent is told about the wiki it may write', () => {
  const settings = { workspaceName: 'Ana', context: '' }
  it('tells a reader it only reads, and names the curator', () => {
    const text = liveContext({ settings, wiki: { pages: 4, kinds: ['Person'] } })
    expect(text).toContain('You only read the wiki')
    expect(text).not.toContain('wiki_write')
  })

  it('tells a writer which tools write, and that it may start an empty wiki', () => {
    const text = liveContext({ settings, wiki: { pages: 0, kinds: [], write: true } })
    expect(text).toContain('with no pages yet')
    expect(text).toContain('wiki_write')
    expect(text).toContain('wiki_edit')
    expect(text).not.toContain('You only read the wiki')
  })
})
