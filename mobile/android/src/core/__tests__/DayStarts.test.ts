import { expect, test } from 'vitest'
import { dayStarts } from '../DayStarts'
import { Message } from '../Models'

const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime()
const message = (id: string, when: number) => new Message({ id, conversationId: 'c', at: when })

test('each day once, over its first message', () => {
  const all = [message('a', at(17, 10)), message('b', at(17, 11)), message('c', at(25, 23, 59)), message('d', at(26, 0, 1))]
  expect([...dayStarts(all)]).toEqual([['a', at(17, 0)], ['c', at(25, 0)], ['d', at(26, 0)]])
  expect(dayStarts([]).size).toBe(0)
})

test('in a thread, only what came after the day of its first message', () => {
  const same = [message('root', at(25, 10)), message('a', at(25, 11))]
  expect(dayStarts(same, true).size).toBe(0)
  expect([...dayStarts([...same, message('b', at(26, 9))], true)]).toEqual([['b', at(26, 0)]])
})
