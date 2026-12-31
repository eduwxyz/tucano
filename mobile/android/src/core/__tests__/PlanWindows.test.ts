import { expect, test } from 'vitest'
import { planWindows } from '../PlanWindows'

test('keeps only live windows reported by the server', () => {
  const w = { utilization: 0.37, resetsAt: 300 }
  const data = { quota: { fiveHour: w }, codexQuota: { plan: 'Plus', windows: [{ ...w, minutes: 10080 }] },
    opencodeQuota: { windows: [null, { ...w, minutes: 300 }, { ...w, minutes: 30 }] } }
  expect(planWindows(data, 10).map(r => [r.provider, r.left])).toEqual([['Claude', 63], ['Codex · Plus', 63], ['OpenCode', 63]])
  expect(planWindows(data, 300)).toEqual([])
  expect(planWindows({}, 0)).toEqual([])
})
