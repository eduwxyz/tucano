import { expect, test, vi } from 'vitest'
import { NotificationBatch } from '../src/main/notification-batch'

test('groups bursts by destination, delivering the latest action at the first deadline', () => {
  vi.useFakeTimers()
  try {
    const queue = new NotificationBatch()
    const first = vi.fn()
    const latest = vi.fn()
    const other = vi.fn()
    queue.add('one', first)
    vi.advanceTimersByTime(1200)
    queue.add('one', latest)
    queue.add('two', other)
    vi.advanceTimersByTime(300)
    expect(first).not.toHaveBeenCalled()
    expect(latest).toHaveBeenCalledWith(2)
    expect(other).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1200)
    expect(other).toHaveBeenCalledWith(1)
  } finally {
    vi.useRealTimers()
  }
})
