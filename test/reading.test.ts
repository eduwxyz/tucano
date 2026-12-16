import { describe, expect, it } from 'vitest'
import { readable } from '../src/shared/reading'

describe('a reply read as its writer meant it', () => {
  it('keeps a numbered list that goes on from an earlier one a list, under its heading', () => {
    expect(readable('**hetzner**\n7. backup\n8. cron')).toBe('**hetzner**\n\n7. backup\n8. cron')
  })

  it('leaves alone a list that already reads as one', () => {
    for (const t of ['Faça assim:\n1. a\n2. b', '1. a\n2. b\n3. c', 'Texto.\n\n7. a\n8. b', '- a\n2. b', '1. item\n   continua\n2. outro']) expect(readable(t)).toBe(t)
  })

  it('leaves code alone', () => {
    const t = '```\nfoo\n2. bar\n```'
    expect(readable(t)).toBe(t)
  })

  it('leaves a number inside a sentence alone', () => {
    const t = 'Em 2026 ficou assim.\nO 3. lugar foi dele.'
    expect(readable(t)).toBe(t)
  })
})
