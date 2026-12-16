import { expect, test } from 'vitest'
import { Message } from '../Models'
import { Outgoing } from '../Outgoing'

test('only a new message in the same thread confirms a lost response', () => {
  const old = new Message({ id: 'old', conversationId: 'c', text: 'ok', at: Date.now(), threadId: 'a' })
  const outgoing = new Outgoing('c', 'a', 'ok', [old])
  const next = old.copy({ id: 'new' })
  expect(outgoing.matches(old)).toBe(false)
  expect(outgoing.matches(next.copy({ threadId: null }))).toBe(false)
  expect(outgoing.matches(next.copy({ threadId: 'b' }))).toBe(false)
  expect(outgoing.matches(next.copy({ conversationId: 'other' }))).toBe(false)
  expect(outgoing.matches(next)).toBe(true)
})
