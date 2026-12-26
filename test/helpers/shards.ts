// CI splits the tests across several machines (vitest --shard=i/n). Vitest's own split goes by a hash
// of each file's name, so by how many files: one Windows machine got three times the work of another,
// and a pull request waits for the slowest. This split goes by how long each file takes on that
// system (test/shard-weights.json, written from a CI run by scripts/shard-weights.mjs): the heaviest
// file goes first, each to the machine with the least so far. Inside a machine the heaviest start
// first too, so the longest file is never the last to begin.
import { readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { BaseSequencer, type Reporter, type TestModule, type TestSpecification } from 'vitest/node'

// A file the weights don't have is a quick one (they leave out what takes under a second, and those
// average 0.3 s), or one that is new since they were written.
export const UNKNOWN = 0.3

// What every file costs besides its tests: a process of its own and loading the code it tests. With
// hundreds of quick files, that is a third of a machine's work. A screen's test (.tsx) loads nearly
// the whole interface.
const loading = (file: string): number => (file.endsWith('.tsx') ? 1.3 : 0.4)

// Every machine works this out by itself from the same list, so the answer can only depend on the
// names and the weights: ties go by name, and to the first machine.
export function pack(files: string[], weights: Record<string, number>, count: number): string[][] {
  const weight = (f: string): number => (weights[f] ?? UNKNOWN) + loading(f)
  const shards = Array.from({ length: count }, () => ({ files: [] as string[], load: 0 }))
  for (const f of heaviestFirst(files, weights)) {
    const least = shards.reduce((a, b) => (b.load < a.load ? b : a))
    least.files.push(f)
    least.load += weight(f)
  }
  return shards.map((s) => s.files)
}

export function heaviestFirst(files: string[], weights: Record<string, number>): string[] {
  const weight = (f: string): number => weights[f] ?? UNKNOWN
  return [...files].sort((a, b) => weight(b) - weight(a) || (a < b ? -1 : a > b ? 1 : 0))
}

const weightsIn = (root: string): Record<string, number> =>
  (JSON.parse(readFileSync(join(root, 'test', 'shard-weights.json'), 'utf8')) as Record<string, Record<string, number>>)[process.platform] ?? {}

// test/x.test.ts, on every system.
const nameIn = (root: string, moduleId: string): string => relative(root, moduleId).replace(/\\/g, '/')

// The files whose weight is too far from the truth to split by: 20 s or more off, and more than half
// of what they took (a Chrome test can take 10 s more on a bad day). A file of 100 s that came after the weights were written counted as 0.3 s for two
// weeks: it started last, alone, and every pull request waited for it.
export function outdated(took: Record<string, number>, weights: Record<string, number>): string[] {
  return Object.keys(took)
    .filter((f) => took[f]! - (weights[f] ?? UNKNOWN) >= Math.max(20, took[f]! / 2))
    .sort()
}

// On CI, says so on the run's page. Linux' and Windows' weights are a pull request's, the ones people
// wait for, so main's runs, with all the rounds of the randomized tests, have nothing to say of them.
export class OutdatedWeights implements Reporter {
  onTestRunEnd(modules: readonly TestModule[]): void {
    const first = modules[0]
    if (!process.env['CI'] || !first || (!process.env['TUCANO_QUICK_TESTS'] && process.platform !== 'darwin')) return
    const root = first.project.config.root
    const took = Object.fromEntries(modules.map((m) => [nameIn(root, m.moduleId), m.diagnostic().duration / 1000]))
    const weights = weightsIn(root)
    for (const f of outdated(took, weights))
      console.log(`::warning file=${f}::Took ${Math.round(took[f]!)} s here and test/shard-weights.json has ${weights[f] ?? 'nothing'} for it, so CI's machines are split unevenly. Run node scripts/shard-weights.mjs ${process.env['GITHUB_RUN_ID'] ?? ''} when this run ends.`)
  }
}

export class ByWeight extends BaseSequencer {
  private known: Record<string, number> | undefined

  private weights(): Record<string, number> {
    return (this.known ??= weightsIn(this.ctx.config.root))
  }

  private name(spec: TestSpecification): string {
    return nameIn(this.ctx.config.root, spec.moduleId)
  }

  override async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { index, count } = this.ctx.config.shard!
    const mine = new Set(pack(files.map((f) => this.name(f)), this.weights(), count)[index - 1])
    return files.filter((f) => mine.has(this.name(f)))
  }

  // On my own computer vitest's order is the better one: what failed last time runs first.
  override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    if (!process.env['CI']) return super.sort(files)
    const order = new Map(heaviestFirst(files.map((f) => this.name(f)), this.weights()).map((f, i) => [f, i]))
    return [...files].sort((a, b) => order.get(this.name(a))! - order.get(this.name(b))!)
  }
}
