// Writes test/shard-weights.json: how long each test file took on each system in a CI run, which is
// what test/helpers/shards.ts splits the tests by. Run it again when one machine of a pull request
// takes much longer than the others (a new heavy test file, or tests that moved), or when a run warns
// that the weights are out of date.
//
//   node scripts/shard-weights.mjs            Linux and Windows from the last pull request that passed
//                                             (the runs people wait for), macOS from the last main
//   node scripts/shard-weights.mjs 45520079143   that run: a pull request's, for a file only it has
//
// Only the systems whose machines all finished in that run are written; the others stay as they are.
// Needs the GitHub CLI (gh), signed in.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
const SYSTEMS = { ubuntu: 'linux', macos: 'darwin', windows: 'win32' }
// Files quicker than this are left out, and count as quick ones (UNKNOWN in shards.ts).
const LEAST_SECONDS = 1

const last = (...filter) => JSON.parse(gh('run', 'list', '--workflow=ci.yml', ...filter, '--status=success', '--limit=1', '--json=databaseId'))[0]?.databaseId
const runs = process.argv[2]
  ? [{ run: process.argv[2], systems: Object.values(SYSTEMS) }]
  : [
      { run: last('--event=pull_request'), systems: ['linux', 'win32'] },
      { run: last('--branch=main', '--event=push'), systems: ['darwin'] }
    ]

const file = new URL('../test/shard-weights.json', import.meta.url)
const weights = JSON.parse(readFileSync(file, 'utf8'))
for (const { run, systems } of runs) {
  if (!run) throw new Error('no CI run to read')
  const { jobs } = JSON.parse(gh('api', `repos/{owner}/{repo}/actions/runs/${run}/jobs?per_page=100`))
  for (const system of systems) {
    // "ubuntu-latest (1/4)", and "test-macos (macos-latest, 1/2)"
    const shards = jobs.filter((j) => SYSTEMS[/\b(ubuntu|macos|windows)-latest\b.*\d+\/\d+/.exec(j.name)?.[1]] === system)
    if (!shards.length || shards.some((j) => j.conclusion !== 'success')) {
      console.log(`${system}: left as it was (run ${run} ${shards.length ? 'has a machine that did not finish' : 'has none'})`)
      continue
    }
    const took = {}
    for (const job of shards) {
      const log = gh('api', `repos/{owner}/{repo}/actions/jobs/${job.id}/logs`).replace(/\x1b\[[0-9;]*m/g, '')
      // " ✓ test/threads.test.ts (24 tests | 2 skipped) 76927ms"
      for (const [, name, ms] of log.matchAll(/^\S+\s+\S\s+(test\/\S+)\s+\(\d+ tests?[^)]*\)\s+(\d+)\s*ms/gm)) {
        const seconds = Math.round(Number(ms) / 1000)
        if (seconds >= LEAST_SECONDS) took[name] = seconds
      }
    }
    weights[system] = Object.fromEntries(Object.entries(took).sort(([a], [b]) => (a < b ? -1 : 1)))
    const total = Object.values(took).reduce((a, b) => a + b, 0)
    console.log(`${system}: ${Object.keys(took).length} files of ${LEAST_SECONDS} s or more, ${total} s in all (run ${run})`)
  }
}

const sorted = Object.fromEntries(Object.keys(weights).sort().map((system) => [system, weights[system]]))
writeFileSync(file, JSON.stringify(sorted, null, 2) + '\n')
