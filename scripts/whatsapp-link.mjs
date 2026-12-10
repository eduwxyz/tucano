#!/usr/bin/env node
// The program that links a WhatsApp number (native/whatsapp, Go + whatsmeow), packed inside the app:
// build/whatsapp/<os>-<arch>/, which electron-builder copies to Resources/whatsapp.
//
//   node scripts/whatsapp-link.mjs darwin arm64|x64
//   node scripts/whatsapp-link.mjs win32 x64
//   node scripts/whatsapp-link.mjs linux x64|arm64
//
// Names are Node's (process.platform, process.arch). Pure Go (CGO_ENABLED=0), so any machine with
// Go builds every target. The Go version comes from native/whatsapp/go.mod (GOTOOLCHAIN=auto
// downloads it when the installed one is older).
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const GOOS = { darwin: 'darwin', win32: 'windows', linux: 'linux' }
const GOARCH = { x64: 'amd64', arm64: 'arm64' }

const [os, arch] = process.argv.slice(2)
if (!GOOS[os] || !GOARCH[arch]) {
  console.error('usage: node scripts/whatsapp-link.mjs darwin|win32|linux x64|arm64')
  process.exit(2)
}
const target = `${os}-${arch}`
const root = join(import.meta.dirname, '..')
const src = join(root, 'native', 'whatsapp')
const out = join(root, 'build', 'whatsapp', target)
const name = os === 'win32' ? 'tucano-whatsapp.exe' : 'tucano-whatsapp'
const stamp = join(out, 'VERSION')

// Rebuilt only when the source changed: the stamp is a hash of every file the build reads.
const hash = createHash('sha256')
for (const f of readdirSync(src).filter((f) => /\.go$|^go\.(mod|sum)$/.test(f) && !f.endsWith('_test.go')).sort()) {
  hash.update(f).update('\0').update(readFileSync(join(src, f))).update('\0')
}
const want = hash.digest('hex').slice(0, 16)
if (existsSync(stamp) && readFileSync(stamp, 'utf8').trim() === want && existsSync(join(out, name))) {
  console.log(`tucano-whatsapp ${want} for ${target}: already there`)
  process.exit(0)
}

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
execFileSync('go', ['build', '-trimpath', '-ldflags', '-s -w', '-o', join(out, name), '.'], {
  cwd: src,
  stdio: 'inherit',
  env: { ...process.env, CGO_ENABLED: '0', GOOS: GOOS[os], GOARCH: GOARCH[arch], GOFLAGS: '-mod=readonly' }
})
writeFileSync(stamp, `${want}\n`)
const mb = (statSync(join(out, name)).size / 1048576).toFixed(1)
console.log(`tucano-whatsapp ${want} for ${target}: ${join(out, name)} (${mb} MB)`)
