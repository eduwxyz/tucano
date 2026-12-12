// The handoff text and the choice of writer are pure enough to read in one place. The task names the
// exact English tools, keeps the finding's proposed change, and never claims that an agent's word
// resolved anything.
import { describe, expect, it } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { Agent, WikiFinding } from '../src/shared/types'
import { buildHandoffTask, canHandoff, defaultWriterId, findingPages, HANDOFF_TOOLS, HANDOFF_KINDS, writerCandidates } from '../src/core/wiki-handoff'

setLang('en')
const agent = (id: string, handle: string, extra: Partial<Agent> = {}): Agent => ({
  id, handle, name: handle, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1,
  used: 0, grants: {}, memory: 'auto', computer: false, archived: false, ...extra
})
const finding = (kind: WikiFinding['kind'], extra: Partial<WikiFinding> = {}): WikiFinding => ({
  id: 'f1', at: 1, kind, pages: ['Release discipline'], text: 'A dated promise is out of date.', ...extra
})

describe('the eight handoff kinds', () => {
  it('covers every kind but git', () => {
    expect(HANDOFF_KINDS).toHaveLength(8)
    expect(canHandoff('git')).toBe(false)
    for (const k of HANDOFF_KINDS) expect(canHandoff(k)).toBe(true)
  })

  it('includes the page a broken or missing finding would create', () => {
    expect(findingPages(finding('missing', { name: 'Construtora Alpha', pages: ['Marcos Lima'] }))).toEqual(['Marcos Lima', 'Construtora Alpha'])
  })

  it.each(HANDOFF_KINDS)('names the tools, the pages, the one-line report and the review gate: %s', (kind) => {
    const task = buildHandoffTask(finding(kind, { name: kind === 'broken' || kind === 'missing' ? 'Construtora Alpha' : undefined }), { handle: 'lia' })
    expect(task).toContain('@lia')
    for (const tool of Object.values(HANDOFF_TOOLS)) expect(task).toContain(tool)
    expect(task).toContain('Release discipline')
    expect(task).toContain('Finding id: f1')
    expect(task.trimEnd().split('\n\n').at(-1)).toContain('wiki_finding_done')
    expect(task).toContain('Report in one line what you did and where you got the information.')
    expect(task).toContain('only when the pages actually changed')
    expect(task).not.toContain('wiki_ler')
  })

  it('keeps a proposed change on the task', () => {
    const withChange = finding('stale', {
      change: { id: 'c1', at: 1, by: 'review', state: 'pending', ops: [{ op: 'replace', page: 'Release discipline', old: 'waiting', new: 'signed' }] }
    })
    const task = buildHandoffTask(withChange, { handle: 'theo', change: true })
    expect(task).toContain('A change is proposed for this finding')
    expect(task).toContain('waiting')
    expect(task).toContain('signed')
    expect(buildHandoffTask(withChange, { handle: 'theo' })).not.toContain('A change is proposed')
  })
})

describe('who may write', () => {
  const hidden = (id: string): Set<string> => (id === 'lia' ? new Set(['release discipline']) : new Set<string>())

  it('refuses the Tuca, archived agents, readers and agents held from a page', () => {
    const list = writerCandidates([
      agent('t', 'tuca', { kind: 'tuca', wiki: 'read_write' }),
      agent('a', 'archived', { archived: true, wiki: 'read_write' }),
      agent('r', 'reader'),
      agent('lia', 'lia', { wiki: 'read_write' }),
      agent('nina', 'nina', { wiki: 'read_write' })
    ], ['Release discipline'], hidden)
    expect(list.find((c) => c.agentId === 't')?.reason).toBeTruthy()
    expect(list.find((c) => c.agentId === 'a')?.reason).toBeTruthy()
    expect(list.find((c) => c.agentId === 'r')?.reason).toContain('read and write')
    expect(list.find((c) => c.agentId === 'lia')?.reason).toContain('held')
    expect(list.find((c) => c.agentId === 'nina')?.ok).toBe(true)
  })

  it('picks the manager setting first, then the last agent used', () => {
    const agents = [agent('lia', 'lia', { wiki: 'read_write' }), agent('nina', 'nina', { wiki: 'read_write' })]
    expect(defaultWriterId(agents, { wikiManager: 'nina' }, 'lia')).toBe('nina')
    expect(defaultWriterId(agents, {}, 'lia')).toBe('lia')
    const list = writerCandidates(agents, ['Release discipline'], () => new Set(), 'nina', 'lia')
    expect(list[0]).toMatchObject({ agentId: 'nina', manager: true })
    expect(list[1]).toMatchObject({ agentId: 'lia', last: true })
  })
})
