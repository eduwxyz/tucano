import { beforeEach, expect, it } from 'vitest'
import { dayName, dayOf, dayStarts } from '../src/renderer/src/day-dividers'
import type { Shown } from '../src/renderer/src/routine-runs'
import { setLang } from '../src/shared/lang'
import type { Message } from '../src/shared/types'

beforeEach(() => setLang('en'))

const at = (day: number, h = 12, min = 0, month = 11, year = 2026): number => new Date(year, month, day, h, min).getTime()
const said = (id: string, when: number, run?: { endedAt?: number; status: string }): Message =>
  ({ id, conversationId: 'c', author: run ? { kind: 'agent', id: 'lia' } : { kind: 'person', id: 'edu' }, text: id, at: when, ...(run ? { run: { steps: [], ...run } } : {}) }) as unknown as Message
const rows = (...messages: Message[]): Shown[] => messages.map((message) => ({ kind: 'message', message }))
const opened = (list: Shown[], ...rest: [((m: Message) => boolean)?, Message?]): [string, number][] =>
  [...dayStarts(list, ...rest)].map(([row, day]) => [row.kind === 'message' ? row.message.id : row.key, day])

it('opens each day once, over its first message', () => {
  expect(opened(rows(said('a', at(17)), said('b', at(17, 13)), said('c', at(24, 0, 0)), said('d', at(24, 23, 59)), said('e', at(25, 0, 1))))).toEqual([
    ['a', at(17, 0)],
    ['c', at(24, 0)],
    ['e', at(25, 0)]
  ])
})

it('counts a reply from when it ended, and never goes back a day', () => {
  const overnight = said('reply', at(24, 23, 58), { status: 'done', endedAt: at(25, 0, 3) })
  expect(opened(rows(said('ask', at(24, 23, 57)), overnight, said('next', at(25, 9))))).toEqual([['ask', at(24, 0)], ['reply', at(25, 0)]])
  const still = said('still', at(24, 23, 58), { status: 'working' })
  expect(opened(rows(said('today', at(25, 9)), still))).toEqual([['today', at(25, 0)]])
})

it('skips rows that draw nothing: the line goes over the next one that shows, or nowhere', () => {
  const list = rows(said('a', at(24)), said('gone', at(25, 8)), said('b', at(25, 9)))
  expect(opened(list, (m) => m.id === 'gone')).toEqual([['a', at(24, 0)], ['b', at(25, 0)]])
  expect(opened(list.slice(0, 2), (m) => m.id === 'gone')).toEqual([['a', at(24, 0)]])
})

it('in a thread, only marks replies from after the day of its first message', () => {
  const root = said('root', at(24))
  expect(opened(rows(said('a', at(24, 13))), undefined, root)).toEqual([])
  expect(opened(rows(said('a', at(24, 13)), said('b', at(25))), undefined, root)).toEqual([['b', at(25, 0)]])
})

it('never opens a day that has not come here yet: a server ahead at midnight', () => {
  const list = rows(said('late', at(25, 23, 58)), said('ahead', at(26, 0, 0)))
  const starts = (now: number): number[] => [...dayStarts(list, undefined, undefined, now).values()]
  expect(starts(at(25, 23, 59))).toEqual([at(25, 0)])
  expect(starts(at(26, 0, 1))).toEqual([at(25, 0), at(26, 0)])
})

it('places a routine line by its last run', () => {
  const runs = [at(24, 9), at(24, 10)].map((t, i) => ({ ask: said('q' + i, t), reply: said('r' + i, t, { status: 'done', endedAt: t }) }))
  const line = { kind: 'no-news', key: 'line', routineId: 'x', name: 'x', runs } as Shown
  expect(opened([...rows(said('a', at(23))), line, ...rows(said('b', at(24, 11)))])).toEqual([['a', at(23, 0)], ['line', at(24, 0)]])
})

it('names today, yesterday and the date, with the year only when it is another', () => {
  const now = at(26, 7)
  expect(dayName(dayOf(now), now)).toBe('Today')
  expect(dayName(at(25, 0), now)).toBe('Yesterday')
  expect(dayName(at(27, 0), now)).toBe('Today') // a server's clock ahead of this one
  expect(dayName(at(17, 0), now)).toBe('December 17')
  expect(dayName(at(17, 0, 0, 11, 2025), now)).toBe('December 17, 2025')
  expect(dayName(at(31, 0, 0, 11, 2025), at(1, 9, 0, 0))).toBe('Yesterday')
  setLang('pt')
  expect(dayName(dayOf(now), now)).toBe('Hoje')
  expect(dayName(at(25, 0), now)).toBe('Ontem')
  expect(dayName(at(17, 0), now)).toBe('17 de dezembro')
  expect(dayName(at(17, 0, 0, 11, 2025), now)).toBe('17 de dezembro de 2025')
})
