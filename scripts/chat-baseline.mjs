// Measures a full chat opening (connect, then snapshot) on SQLite for the owner and a member, at 100 and
// 1,000 conversations, with fictional data in throwaway installs (test/chat-baseline-measure.test.ts).
// Prints the environment and a Markdown table: queries per opening and latency after warm-up.
//   node scripts/chat-baseline.mjs [samples, default 20] [warm-up, default 5] [conversations..., default 100 1000]
// Run it from the repository root with Node.js 24 after `npm ci`. It writes nothing outside the system's
// temporary folder, which it cleans.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'

const [samples = '20', warmup = '5', ...rest] = process.argv.slice(2)
const sizes = rest.length ? rest : ['100', '1000']
for (const n of [samples, warmup, ...sizes]) if (!/^[1-9]\d*$/.test(n)) throw new Error(`not a positive whole number: ${n}`)

const root = join(import.meta.dirname, '..')
const dir = mkdtempSync(join(os.tmpdir(), 'chat-baseline-'))
const runs = []
try {
  for (const size of sizes) {
    const out = join(dir, `${size}.json`)
    const r = spawnSync(process.execPath, [join(root, 'node_modules', 'vitest', 'vitest.mjs'), 'run', 'test/chat-baseline-measure.test.ts'], {
      cwd: root,
      stdio: ['ignore', 'ignore', 'inherit'],
      env: { ...process.env, CHAT_BASELINE_CONVERSATIONS: size, CHAT_BASELINE_SAMPLES: samples, CHAT_BASELINE_WARMUP: warmup, CHAT_BASELINE_OUT: out }
    })
    if (r.status !== 0) throw new Error(`the measurement at ${size} conversations failed`)
    runs.push(JSON.parse(readFileSync(out, 'utf8')))
  }
} finally {
  rmSync(dir, { recursive: true, force: true })
}

const git = (...args) => {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return ''
  }
}
const commit = git('rev-parse', '--short=12', 'HEAD')
const dirty = git('status', '--porcelain', '--untracked-files=no') ? ' (with uncommitted changes)' : ''
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version
const cpus = os.cpus()
console.log(`Version ${version}, commit ${commit || 'unknown'}${dirty}`)
console.log(`Node.js ${runs[0].node}, SQLite ${runs[0].sqlite}, ${os.type()} ${os.release()} ${os.arch()}, ${cpus.length} × ${cpus[0]?.model ?? 'unknown CPU'}, ${Math.round(os.totalmem() / 2 ** 30)} GiB`)
console.log(`${warmup} warm-up and ${samples} measured openings per person, alternating who opens first\n`)
console.log('| Conversations | Messages | Person | Conversations seen | Messages in the opening | Queries | Samples | Median ms | P95 ms |')
console.log('| ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |')
for (const run of runs) {
  for (const [who, r] of Object.entries(run.results)) {
    console.log(`| ${run.conversations} | ${run.messages} | ${who} | ${r.conversations} | ${r.messages} | ${r.queries.join(', ')} | ${r.samples} | ${r.ms.median} | ${r.ms.p95} |`)
  }
}
console.log('\nStatements run 10 times or more in one opening:\n')
for (const run of runs) {
  for (const [who, r] of Object.entries(run.results)) {
    for (const [sql, n] of r.bySql.filter(([, n]) => n >= 10)) console.log(`- ${run.conversations}, ${who}: ${n} × \`${sql}\``)
  }
}
