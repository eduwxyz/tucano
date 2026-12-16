import { describe, expect, test } from 'vitest'
import { Attach } from '../Attach'

/** A file attached to a message. */
describe('AttachTests', () => {
  const mb = 1024 * 1024

  test('goes with the message, so it shows as an attachment and the agents read it', () => {
    expect(Attach.withMessage([300_000, 12, 4 * mb])).toEqual([true, true, true])
  })

  test('goes up to the server only when it is too big, empty, or one too many', () => {
    expect(Attach.withMessage([Attach.maxFile, Attach.maxFile + 1, 0])).toEqual([true, false, false])
    expect(Attach.withMessage([10, 10], [1, 1, 1, 1])).toEqual([true, false]) // five a message
  })

  test('stops attaching when one request would no longer hold them, counting what is already attached', () => {
    expect(Attach.withMessage([19 * mb, 19 * mb, 3 * mb, 3 * mb])).toEqual([true, false, true, false])
    expect(Attach.withMessage([5 * mb], [Attach.maxTotal - 4 * mb])).toEqual([false])
  })
})
