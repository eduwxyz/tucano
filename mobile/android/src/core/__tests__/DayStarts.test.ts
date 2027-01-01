import { expect, test } from 'vitest'
import { dayStarts } from '../DayStarts'
import { Message } from '../Models'

const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime()
const message = (id: string, when: number) => new Message({ id, conversationId: 'c', at: when })

const now = at(26, 12)

test('each day once, over its first message', () => {
  const all = [message('a', at(17, 10)), message('b', at(17, 11)), message('c', at(25, 23, 59)), message('d', at(26, 0, 1))]
  expect([...dayStarts(all, null, now)]).toEqual([['a', at(17, 0)], ['c', at(25, 0)], ['d', at(26, 0)]])
  expect(dayStarts([], null, now).size).toBe(0)
})

test('only the latest on screen: the first of them says its day, though it began further back', () => {
  const all = Array.from({ length: 51 }, (_, i) => message(`m${i}`, at(26, 9, i)))
  expect([...dayStarts(all.slice(-50), null, now)]).toEqual([['m1', at(26, 0)]])
  expect([...dayStarts(all, null, now)]).toEqual([['m0', at(26, 0)]])
})

test('in a thread, only what came after the day of its first message, on screen or not', () => {
  const root = message('root', at(25, 10))
  const same = [root, message('a', at(25, 11))]
  expect(dayStarts(same, root, now).size).toBe(0)
  expect([...dayStarts([...same, message('b', at(26, 9))], root, now)]).toEqual([['b', at(26, 0)]])
  expect(dayStarts(same.slice(1), root, now).size).toBe(0)
  expect([...dayStarts([message('b', at(26, 9))], root, now)]).toEqual([['b', at(26, 0)]])
})

test('a server ahead at midnight opens no day before it comes here', () => {
  const all = [message('late', at(25, 23, 58)), message('ahead', at(26, 0, 0))]
  expect([...dayStarts(all, null, at(25, 23, 59)).keys()]).toEqual(['late'])
  expect([...dayStarts(all, null, at(26, 0, 1)).keys()]).toEqual(['late', 'ahead'])
})
