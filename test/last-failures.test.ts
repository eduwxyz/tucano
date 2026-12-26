import type { SerializedError } from 'vitest'
import { describe, expect, it } from 'vitest'
import type { TestModule } from 'vitest/node'

import { failuresText } from './helpers/last-failures'

type Module = Parameters<typeof failuresText>[0] extends Iterable<infer M> ? M : never
const error = (message: string, more: Partial<SerializedError> = {}): SerializedError => ({ name: 'Error', message, ...more })
const module = (path: string, { errors = [], suites = [], tests = [] }: { errors?: SerializedError[]; suites?: [string, SerializedError[]][]; tests?: [string, SerializedError[]][] }): Module =>
  ({
    relativeModuleId: path,
    errors: () => errors,
    children: {
      allSuites: () => suites.map(([fullName, e]) => ({ fullName, errors: () => e })),
      allTests: (state: string) => (state === 'failed' ? tests : []).map(([fullName, e]) => ({ fullName, result: () => ({ state, errors: e }) }))
    }
  }) as unknown as TestModule

describe('what the last run of the tests keeps of its failures', () => {
  it('names each one and keeps its error, without the runner’s lines or colors', () => {
    const at = 'Error: \u001b[31mno\u001b[39m\n    at /repo/test/a.test.ts:3:5\n    at run (file:///repo/node_modules/@vitest/runner/dist/index.js:1:1)\n    at new Promise (<anonymous>)'
    const { count, text } = failuresText([module('test/a.test.ts', { tests: [['a > breaks', [error('no', { stack: at, diff: '- 1\n+ 2' })]]] })])
    expect(count).toBe(1)
    expect(text).toBe('FAIL test/a.test.ts > a > breaks\nError: no\n    at /repo/test/a.test.ts:3:5\n- 1\n+ 2\n')
  })

  it('counts a file that did not load, a setup that failed and an error outside any test', () => {
    const { count, text } = failuresText([module('test/b.test.ts', { errors: [error('cannot load')] }), module('test/c.test.ts', { suites: [['c', [error('no setup')]]] })], [error('loose')])
    expect(count).toBe(3)
    expect(text.match(/^FAIL .*/gm)).toEqual(['FAIL test/b.test.ts', 'FAIL test/c.test.ts > c', 'FAIL outside any test'])
  })

  it('keeps what caused an error, and copes with anything thrown', () => {
    const cause = { name: 'Error', message: 'connect ECONNREFUSED 127.0.0.1:9' }
    const { count, text } = failuresText([module('test/e.test.ts', { tests: [['asks', [error('fetch failed', { cause })]]] })], [{ code: 'E_BROKEN' }, undefined, null])
    expect(count).toBe(2)
    expect(text).toContain('fetch failed\nCaused by: connect ECONNREFUSED 127.0.0.1:9')
    expect(text).toContain("FAIL outside any test\n{ code: 'E_BROKEN' }\nundefined\nnull")
  })

  it('has nothing to say when all passed', () => {
    expect(failuresText([module('test/d.test.ts', {})]).count).toBe(0)
  })
})
