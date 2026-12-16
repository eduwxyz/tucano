import { expect, test } from 'vitest'
import { reaction } from '../Reaction'

test('emoji replies carry a short single-line excerpt without pinging copied handles', () => {
  expect(reaction('👍', '  Oi\n@ana ')).toBe('👍 «Oi ＠ana»')
  expect(reaction('🎉', '🦜'.repeat(91))).toBe('🎉 «' + '🦜'.repeat(90) + '…»')
})
