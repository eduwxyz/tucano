// The disposable PostgreSQL proof (docs/postgres-proof.md): two isolated installations, each with
// its own PostgreSQL server in Docker. Needs Docker; nothing else is installed.
//   npx -y tsx@4.23.16 scripts/postgres-proof.ts prepare   create both installations, or resume them
//   npx -y tsx@4.23.16 scripts/postgres-proof.ts verify    start each one (fail closed) and check isolation
//   npx -y tsx@4.23.16 scripts/postgres-proof.ts restart   restart both servers, then verify
//   npx -y tsx@4.23.16 scripts/postgres-proof.ts clean     remove only this proof's containers, volumes and files
// The proof lives in .postgres-proof/ at the repository root, or in POSTGRES_PROOF_ROOT.
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cleanProof, type IsolationReport, POSTGRES_IMAGE, prepareProof, restartProof, verifyProof } from '../test/helpers/postgres-proof'

const root = resolve(process.env['POSTGRES_PROOF_ROOT'] || join(fileURLToPath(new URL('..', import.meta.url)), '.postgres-proof'))

function print(report: IsolationReport): void {
  console.log(`PostgreSQL ${report.serverVersion}: each installation started and read only its own data`)
  for (const i of report.installations) {
    console.log(`  ${i.name}  id ${i.id}  key ${i.keyFingerprint.slice(0, 12)}…  volume ${i.volume}`)
    for (const [id, value] of Object.entries({ ...i.people, ...i.messages })) console.log(`    ${id}: ${value}`)
  }
}

const command = process.argv[2]
try {
  if (command === 'prepare') {
    console.log(`Preparing the proof in ${root} with ${POSTGRES_IMAGE}`)
    for (const { name, applied } of await prepareProof(root)) {
      console.log(`  ${name}: ready, ${applied.length ? `applied migrations ${applied.join(', ')}` : 'schema already up to date'}`)
    }
  } else if (command === 'verify') {
    print(await verifyProof(root))
  } else if (command === 'restart') {
    await restartProof(root)
    print(await verifyProof(root))
  } else if (command === 'clean') {
    const { containers, volumes, kept } = await cleanProof(root)
    console.log(`Removed ${containers} containers, ${volumes} volumes and the proof's files`)
    if (kept.length) console.log(`Kept ${root}, which also holds ${kept.join(', ')}`)
  } else {
    console.error('Usage: npx -y tsx@4.23.16 scripts/postgres-proof.ts prepare|verify|restart|clean')
    process.exitCode = 2
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
