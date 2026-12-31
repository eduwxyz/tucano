import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { inspect } from 'node:util'
import type { TestModule, TestProject } from 'vitest/node'

// Anything can be thrown: an Error, an object with neither message nor stack, nothing at all.
function errorText(error: unknown, depth = 0): string {
  const e = (error ?? {}) as { stack?: unknown; message?: unknown; diff?: unknown; cause?: unknown }
  // Without the test runner's own lines, most of each stack.
  const said = String(e.stack || e.message || inspect(error)).split('\n').filter((l) => !/^\s+at .*(node_modules|node:|new Promise \()/.test(l)).join('\n')
  const cause = e.cause !== undefined && depth < 5 ? `Caused by: ${errorText(e.cause, depth + 1)}` : ''
  return [said, e.diff, cause].filter(Boolean).join('\n')
}

/** What a run's failures say, as text: each test's name, its error, and the lines it came from. */
export function failuresText(modules: Iterable<Pick<TestModule, 'relativeModuleId' | 'errors' | 'children'>>, unhandled: readonly unknown[] = []): { count: number; text: string } {
  const all: string[] = []
  const add = (name: string, errors: readonly unknown[]): void => {
    all.push([`FAIL ${name}`, ...errors.map((e) => errorText(e))].join('\n'))
  }
  for (const m of modules) {
    // A file that failed as a whole: one that doesn't load, or whose beforeAll failed.
    if (m.errors().length) add(m.relativeModuleId, m.errors())
    for (const suite of m.children.allSuites()) if (suite.errors().length) add(`${m.relativeModuleId} > ${suite.fullName}`, suite.errors())
    for (const t of m.children.allTests('failed')) add(`${m.relativeModuleId} > ${t.fullName}`, t.result().errors ?? [])
  }
  if (unhandled.length) add('outside any test', unhandled)
  // Colors are for a terminal.
  return { count: all.length, text: all.join('\n\n').replace(/\u001b\[[0-9;]*m/g, '') + '\n' }
}

// The last failures, kept in a file and named on the run's last lines. The suite's output usually goes
// through `tail` or `grep`, and what they cut (which test, which error) was read by running all of it
// again: a minute or two of every core, for a text that already existed.
// A run with no failures leaves the file alone: it may be one file run to check a fix, with the rest of the
// suite's failures still to read. The first line says which run they are from.
export default function setup(project: TestProject): (() => void) | undefined {
  if (process.env['CI']) return undefined // the log keeps it all there
  const file = join(project.config.root, 'last-test-failures.log') // git ignores *.log
  const run = `${new Date().toLocaleString('sv')}  vitest ${process.argv.slice(2).join(' ')}`
  return () => {
    try {
      const { count, text } = failuresText(project.vitest.state.getTestModules(), project.vitest.state.getUnhandledErrors())
      if (!count) return
      writeFileSync(file, `${run}\n\n${text}`)
      console.info(`[test failures] ${count} FAIL, with their errors, in ${file} (no need to run again to read them)`)
    } catch (e) {
      // Never in the way of the other teardowns, which remove the run's temporary folder.
      console.warn(`[test failures] not kept: ${String(e)}`)
    }
  }
}
