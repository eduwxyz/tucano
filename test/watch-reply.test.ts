// A reply's Markdown cut for the watch (src/core/watch-reply.ts): blocks, the lead, what is said aloud.
import { describe, expect, it } from 'vitest'
import { leadOf, plainText, readMinutes, replyBlocks, spokenParts, watchPreview, withoutLinks } from '../src/core/watch-reply'

describe('withoutLinks', () => {
  it('drops a bare link and keeps the punctuation after it', () => {
    expect(withoutLinks('Veja https://example.com/a/b, depois volte.')).toBe('Veja, depois volte.')
    expect(withoutLinks('Feito (https://example.com).')).toBe('Feito.')
  })

  it('says a GitHub PR or issue link as its number: "PR 413" aloud, "PR #413" written', () => {
    expect(withoutLinks('Abri https://github.com/eduwxyz/tucano/pull/413.')).toBe('Abri PR 413.')
    expect(withoutLinks('Abri https://github.com/eduwxyz/tucano/pull/413.', true)).toBe('Abri PR #413.')
    expect(withoutLinks('Veja https://www.github.com/a/b/issues/7 hoje')).toBe('Veja issue 7 hoje')
  })

  it('leaves a GitHub link that is not a PR or issue out', () => {
    expect(withoutLinks('Código em https://github.com/a/b/blob/main/x.ts ok')).toBe('Código em ok')
  })
})

describe('replyBlocks', () => {
  it('splits headings, paragraphs, items, quotes and code; drops tables and rules', () => {
    const md = ['# Resumo', '', 'Primeira linha', 'continua aqui.', '', '- um', '2. dois', '', '> citado', '', '```ts', 'const a = 1', '```', '', '| a | b |', '|---|---|', '| 1 | 2 |', '', '---'].join('\n')
    expect(replyBlocks(md)).toEqual([
      { kind: 'heading', text: 'Resumo' },
      { kind: 'p', text: 'Primeira linha continua aqui.' },
      { kind: 'item', text: 'um' },
      { kind: 'item', text: 'dois' },
      { kind: 'quote', text: 'citado' },
      { kind: 'code', text: 'const a = 1', lines: 1 }
    ])
  })
})

describe('plainText and leadOf', () => {
  it('keeps the words of links and code and drops the marks', () => {
    expect(plainText('**Oi** [aqui](https://x.com) e `ls -la` com _ênfase_')).toBe('Oi aqui e ls -la com ênfase')
  })

  it('takes the first sentence of the first paragraph, cut at a word when too long', () => {
    expect(leadOf(replyBlocks('# T\n\nAcabei. Depois falo.'))).toBe('Acabei.')
    const lead = leadOf(replyBlocks('palavra '.repeat(100)))
    expect(lead.length).toBeLessThanOrEqual(240)
    expect(lead.endsWith('…')).toBe(true)
    expect(leadOf([])).toBe('')
  })
})

describe('spokenParts', () => {
  it('reads one part per paragraph or item, skips code, and leaves links out of the speech', () => {
    const parts = spokenParts(replyBlocks('Olá **você**.\n\n- Veja https://github.com/o/r/pull/9\n\n```\nrm -rf\n```\n\nFim.'))
    expect(parts).toEqual(['Olá você.', 'Veja PR 9', 'Fim.'])
  })

  it('splits a long paragraph at sentence ends into parts of at most 1200 characters', () => {
    const para = Array.from({ length: 60 }, (_, i) => `Esta é a frase de número ${i} do texto.`).join(' ')
    const parts = spokenParts(replyBlocks(para))
    expect(parts.length).toBeGreaterThan(1)
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(1200)
    expect(parts.every((p) => p.endsWith('.'))).toBe(true)
    expect(parts.join(' ')).toBe(para)
  })

  it('cuts a single sentence with no break by words', () => {
    const parts = spokenParts(replyBlocks('palavra '.repeat(400)))
    expect(parts.length).toBeGreaterThan(1)
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(1200)
  })

  it('estimates reading time at 200 words a minute, at least one', () => {
    expect(readMinutes(['um dois'])).toBe(1)
    expect(readMinutes([Array(450).fill('a').join(' ')])).toBe(3)
  })
})

describe('watchPreview', () => {
  it('names code instead of reading it, writes a PR as #n, and stops at 500 characters', () => {
    expect(watchPreview('Pronto.\n```\nsecret()\n```\nVeja https://github.com/o/r/pull/5')).toBe('Pronto. trecho de código Veja PR #5')
    const out = watchPreview('a '.repeat(600))
    expect(out.length).toBe(500)
    expect(out.endsWith('…')).toBe(true)
  })
})
