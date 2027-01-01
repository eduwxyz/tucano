import { expect, test } from 'vitest'
import { quoteReply } from '../Quote'

test('quotes only the selected text, leaving the reply and its mentions intact', () => {
  expect(quoteReply('  @ana\r\nOi! ', '@beto ok')).toBe('> @ ana Oi!\n\n@beto ok')
  expect(quoteReply(' \n ', 'reply')).toBe('reply')
  expect(quoteReply('a@b.io', '')).toBe('> a@b.io\n\n')
  expect(quoteReply('🎨'.repeat(281), '')).toBe('> ' + '🎨'.repeat(280) + '…\n\n')
})
