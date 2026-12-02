// The arithmetic the core and the window share for goals and epics (src/shared/goals.ts): what counts as
// progress, what is left day by day, when a pace gets there, and when a goal is reached.
import { describe, expect, it } from 'vitest'
import { burnSeries, forecast, goalAlerts, movedAfter, progressOf, targetReached, tasksOfGoal, type Epic, type Goal, type Reading } from '../src/shared/goals'
import type { Task } from '../src/shared/types'

const DAY = 86_400_000
const noon = (y: number, m: number, d: number): number => new Date(y, m - 1, d, 12).getTime()
const NOW = noon(2026, 11, 20)
const ago = (days: number): number => NOW - days * DAY
let n = 0
const task = (t: Partial<Task> = {}): Task => ({ id: `t${++n}`, owner: 'me', title: 'x', position: n, createdAt: ago(10), epicId: 'e1', ...t })
const accepted = (createdDaysAgo: number, acceptedDaysAgo: number): Task => task({ createdAt: ago(createdDaysAgo), state: 'done', doneAt: ago(acceptedDaysAgo), acceptedAt: ago(acceptedDaysAgo) })
const goal = (g: Partial<Goal> = {}): Goal => ({ id: 'g1', owner: 'me', title: 'g', measure: { how: 'number', label: 'NPS', start: 40, target: 60 }, position: 1, state: 'active', createdAt: ago(30), ...g })
const reading = (daysAgo: number, value: number, guardValue?: number): Reading => ({ id: `r${daysAgo}`, goalId: 'g1', at: ago(daysAgo), value, by: 'me', ...(guardValue !== undefined ? { guardValue } : {}) })
const epic = (e: Partial<Epic> = {}): Epic => ({ id: 'e1', goalId: 'g1', owner: 'me', title: 'e', position: 1, state: 'open', createdAt: ago(30), ...e })

describe('progress', () => {
  it('only accepted work counts; a delivery waiting on the person is its own part; a suggestion counts for nothing', () => {
    const p = progressOf([
      task({ state: 'done' }),
      task({ state: 'review', reviewStage: 'person' }),
      task({ state: 'review', reviewStage: 'agent' }), // a teammate is still looking: in progress
      task({ state: 'doing' }),
      task(),
      task({ suggestedBy: 'a1' })
    ])
    expect(p).toEqual({ accepted: 1, waiting: 1, doing: 2, todo: 1, total: 5 })
  })

  it("a goal's tasks are those of its epics", () => {
    const epics = [epic(), epic({ id: 'e2' }), epic({ id: 'e3', goalId: 'g2' })]
    const tasks = [task(), task({ epicId: 'e2' }), task({ epicId: 'e3' }), task({ epicId: undefined })]
    expect(tasksOfGoal(tasks, epics, 'g1').map((t) => t.epicId)).toEqual(['e1', 'e2'])
  })
})

describe('what is left, day by day', () => {
  it('one point per local day, from the first task to today: a task counts from the day it was created to the day it was accepted', () => {
    const series = burnSeries([accepted(3, 2), accepted(3, 0), task({ createdAt: ago(1) }), task({ createdAt: ago(3) })], NOW)
    expect(series.map((s) => s.left)).toEqual([3, 2, 3, 2])
    expect(new Date(series[0]!.at).getDate()).toBe(17)
  })

  it('nothing without tasks, and a suggestion draws nothing', () => {
    expect(burnSeries([], NOW)).toEqual([])
    expect(burnSeries([task({ suggestedBy: 'a1' })], NOW)).toEqual([])
  })
})

describe('when a pace gets there', () => {
  it('a straight line from the first point through the last', () => {
    expect(forecast([{ at: 0, value: 40 }, { at: 10, value: 50 }], 60)).toBe(20)
    expect(forecast([{ at: 0, value: 8 }, { at: 4, value: 4 }], 0)).toBe(8)
  })

  it('no date with one point, no time passed, a flat line or a line that moves away', () => {
    expect(forecast([{ at: 0, value: 40 }], 60)).toBeUndefined()
    expect(forecast([{ at: 5, value: 40 }, { at: 5, value: 50 }], 60)).toBeUndefined()
    expect(forecast([{ at: 0, value: 40 }, { at: 10, value: 40 }], 60)).toBeUndefined()
    expect(forecast([{ at: 0, value: 40 }, { at: 10, value: 30 }], 60)).toBeUndefined()
  })

  it('already there, or past it on the way: its last point', () => {
    expect(forecast([{ at: 0, value: 40 }, { at: 10, value: 60 }], 60)).toBe(10)
    expect(forecast([{ at: 0, value: 40 }, { at: 10, value: 70 }], 60)).toBe(10)
  })
})

describe('what the number did after an epic', () => {
  const readings = [reading(20, 42), reading(10, 45), reading(3, 51)]
  it('from the last reading before it ended to the first one after', () => {
    expect(movedAfter(epic({ state: 'done', doneAt: ago(8) }), readings)).toBe(6)
  })
  it('nothing to say while it is open, or with no reading on one of the sides', () => {
    expect(movedAfter(epic(), readings)).toBeUndefined()
    expect(movedAfter(epic({ state: 'done', doneAt: ago(1) }), readings)).toBeUndefined()
    expect(movedAfter(epic({ state: 'done', doneAt: ago(25) }), readings)).toBeUndefined()
  })
})

describe('reached', () => {
  it('a number: when its latest reading is at the target, upward or downward', () => {
    expect(targetReached(goal(), [reading(5, 55)], [])).toBe(false)
    expect(targetReached(goal(), [reading(5, 55), reading(1, 60)], [])).toBe(true)
    const down = goal({ measure: { how: 'number', label: 'espera', start: 30, target: 15 } })
    expect(targetReached(down, [reading(1, 16)], [])).toBe(false)
    expect(targetReached(down, [reading(1, 14)], [])).toBe(true)
  })

  it('a condition: when the latest check holds', () => {
    const check = goal({ measure: { how: 'check', label: 'ninguém espera' } })
    expect(targetReached(check, [reading(2, 1), reading(1, 0)], [])).toBe(false)
    expect(targetReached(check, [reading(2, 0), reading(1, 1)], [])).toBe(true)
  })

  it('work: when every task is accepted, and there is at least one', () => {
    const work = goal({ measure: { how: 'work' } })
    expect(targetReached(work, [], [])).toBe(false)
    expect(targetReached(work, [], [task({ state: 'done' }), task({ state: 'review', reviewStage: 'person' })])).toBe(false)
    expect(targetReached(work, [], [task({ state: 'done' }), task({ state: 'done' })])).toBe(true)
  })

  it('not while what must not get worse is past its limit, by the latest reading that measured it', () => {
    const guarded = goal({ guard: { label: 'espera', limit: 30, direction: 'below' } })
    expect(targetReached(guarded, [reading(1, 60, 31)], [])).toBe(false)
    expect(targetReached(guarded, [reading(2, 60, 31), reading(1, 60, 20)], [])).toBe(true)
    expect(targetReached(guarded, [reading(2, 55, 31), reading(1, 60)], [])).toBe(false) // the last one didn't measure it
    const over = goal({ guard: { label: 'margem', limit: 20, direction: 'above' } })
    expect(targetReached(over, [reading(1, 60, 19)], [])).toBe(false)
  })
})

describe('warnings on a goal', () => {
  const g = goal()
  it('the work is ending before the number got there', () => {
    expect(goalAlerts(g, [epic()], [task({ state: 'done' }), task({ state: 'doing' })], [reading(1, 50)])).toEqual(['work-ending'])
    expect(goalAlerts(g, [epic()], [task({ state: 'done' }), task()], [reading(1, 50)])).toEqual([])
  })
  it('the number got there before the work', () => {
    expect(goalAlerts(g, [epic()], [task({ state: 'done' }), task()], [reading(1, 61)])).toEqual(['reached-early'])
  })
  it('what must not get worse got worse, whatever the kind of goal', () => {
    const guard = { label: 'espera', limit: 30, direction: 'below' as const }
    expect(goalAlerts(goal({ guard }), [], [], [reading(1, 50, 40)])).toEqual(['guard-worse'])
    expect(goalAlerts(goal({ guard, measure: { how: 'work' } }), [], [task()], [reading(1, 0, 40)])).toEqual(['guard-worse'])
  })
})
