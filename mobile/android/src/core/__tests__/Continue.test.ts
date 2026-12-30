import { describe, expect, test } from 'vitest'
import { Run, Step } from '../Models'

/** When a reply offers Continue, by the desktop's rule (src/shared/run-progress.ts canContinue). */
describe('ContinueTests', () => {
  const run = (status: string, ...steps: [string, string][]) =>
    new Run({ status, steps: steps.map(([label, s]) => new Step({ id: label, label, status: s })) })

  test('a reply cut after a tool came back goes on', () => {
    for (const status of ['interrupted', 'stopped', 'failed']) {
      const r = run(status, ['Thought', 'done'], ['Saved to memory', 'done'], ['Thinking', 'error'])
      expect(r.workedOn).toBe(true)
      expect(r.canContinue).toBe(true)
    }
    // A tool call that failed is still work: it came back.
    expect(run('interrupted', ['Ran a command', 'error']).canContinue).toBe(true)
  })

  test('a reply cut before anything came back only tries again', () => {
    expect(run('interrupted', ['Thinking', 'running']).canContinue).toBe(false)
    expect(run('stopped', ['Pensou', 'done'], ['Pensando', 'error']).canContinue).toBe(false)
    expect(run('interrupted', ['Read a file', 'running']).canContinue).toBe(false)
  })

  test("a paused reply always goes on, a finished or limited one doesn't", () => {
    expect(run('paused').canContinue).toBe(true)
    expect(run('done', ['Saved to memory', 'done']).canContinue).toBe(false)
    expect(run('limit_reached', ['Saved to memory', 'done']).canContinue).toBe(false)
  })
})
