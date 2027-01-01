import { describe, expect, it } from 'vitest'
import { foldText } from '../src/shared/fold-text'

// foldText skips work on text that is mostly ASCII. The result must not depend on which way it went.
const whole = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

describe('folding text for a search', () => {
  it('takes accents and case away', () => {
    expect(foldText('AÇÕES do Último mês ✅')).toBe('acoes do ultimo mes ✅')
  })

  it('reads every character as if the whole text were normalized', () => {
    const differ: string[] = []
    for (let code = 0; code <= 0x10ffff; code++) {
      const char = String.fromCodePoint(code)
      // Among ASCII letters and accents, then among Greek ones, which go the other way.
      for (const text of [`a${char}\u0301 b${char}`, `aΣ${char}\u0301Σ ${char}`]) if (foldText(text) !== whole(text)) differ.push(code.toString(16))
    }
    expect(differ).toEqual([])
  })
})
