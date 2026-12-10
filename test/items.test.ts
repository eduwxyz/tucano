import { describe, expect, it } from 'vitest'
import { parseItems, toneOf } from '../src/shared/items'

describe('a list of things that each stand somewhere', () => {
  it('reads a title, then one item a line as state, item and detail', () => {
    const list = parseItems('título: PRs abertos\nfalhando | [#763](https://x/763) Router | ubuntu 2/2\nok | #792 Quieter run\nfalhando | #762 Draft card | macOS 1/4 | rascunho')
    expect(list.title).toBe('PRs abertos')
    expect(list.total).toBe(3)
    expect(list.groups.map((g) => [g.state, g.rows.length])).toEqual([
      ['falhando', 2],
      ['ok', 1]
    ])
    expect(list.groups[0]!.rows[1]).toEqual({ state: 'falhando', name: '#762 Draft card', detail: 'macOS 1/4 · rascunho' })
  })

  it('puts what went wrong first and what is done last, whatever order it came in', () => {
    const list = parseItems('ok | a\nem andamento | b\nfalhou | c\nsem checks | d')
    expect(list.groups.map((g) => g.tone)).toEqual(['bad', 'wait', 'none', 'good'])
  })

  it('takes a list item mark and a line with no state', () => {
    const list = parseItems('- ok | a\n- só um nome')
    expect(list.groups.map((g) => [g.state, g.rows[0]!.name])).toEqual([
      ['', 'só um nome'],
      ['ok', 'a']
    ])
  })

  it('colors a state by its words, in Portuguese or English', () => {
    expect(['falhando', 'failing', 'atrasado'].map(toneOf)).toEqual(['bad', 'bad', 'bad'])
    expect(['ok', 'mergeado', 'paid', 'feita', 'aprovado', 'passing'].map(toneOf)).toEqual(['good', 'good', 'good', 'good', 'good', 'good'])
    expect(['em revisão', 'pending', 'gravando', 'esperando aprovação'].map(toneOf)).toEqual(['wait', 'wait', 'wait', 'wait'])
    expect(toneOf('sem checks')).toBe('none')
  })
})
