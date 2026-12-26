import { describe, expect, it } from 'vitest'
import { normalizedDrawerLine, normalizedFirstLine } from '../src/renderer/src/composer-markdown'

describe('the normalized first line', () => {
  it('takes the first line only and leaves Markdown markers in the source', () => {
    expect(normalizedFirstLine('**bold** title\nsecond line', 90)).toBe('**bold** title')
    expect(normalizedFirstLine('*italic* title\r\nsecond line', 90)).toBe('*italic* title')
  })

  it('collapses whitespace and trims the ends', () => {
    expect(normalizedFirstLine('  a   heading\twith spaces  ', 90)).toBe('a heading with spaces')
    expect(normalizedFirstLine('\n\n# Heading', 90)).toBe('')
  })

  it('truncates a long line without losing the fact that it was cut', () => {
    const long = 'x'.repeat(12)
    expect(normalizedFirstLine(long, 5)).toBe('xxxxx…')
    expect(normalizedFirstLine('short', 5)).toBe('short')
  })

  it('accepts an explicit limit and keeps LF and CRLF separate', () => {
    expect(normalizedFirstLine('abcdef\nghi', 3)).toBe('abc…')
    expect(normalizedFirstLine('abcdef\r\nghi', 4)).toBe('abcd…')
  })
})


describe('the drawer’s source-preserving first line', () => {
  it('keeps the markers the composer source shows on its first line', () => {
    expect(normalizedDrawerLine('# Drawer heading\nsecond line')).toBe('# Drawer heading')
    expect(normalizedDrawerLine('| A | B |\n| --- | --- |\n| x | y |')).toBe('| A | B |')
    expect(normalizedDrawerLine('```\nfirst code line\nsecond code line\n```')).toBe('```')
    expect(normalizedDrawerLine('~~~')).toBe('~~~')
  })

  it('keeps inline emphasis for the drawer renderer', () => {
    expect(normalizedDrawerLine('**bold** and *italic* title\nsecond')).toBe('**bold** and *italic* title')
  })
})
