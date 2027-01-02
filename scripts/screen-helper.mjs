#!/usr/bin/env node
// The program behind "Tucano na tela" (native/screen): it watches for the key, takes the click and
// reads what is under the pointer. Packed inside the app: build/screen/<os>-<arch>/, which
// electron-builder copies to Resources/screen.
//
//   node scripts/screen-helper.mjs mac arm64|x64      (Swift, native/screen/mac; needs Xcode's swiftc)
//   node scripts/screen-helper.mjs win x64            (Go, native/screen)
//   node scripts/screen-helper.mjs linux x64|arm64    (Go, native/screen)
//
// Names are scripts/whisper.mjs's (electron-builder's ${os}). Rebuilt only when its source changed.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const GOOS = { mac: 'darwin', win: 'windows', linux: 'linux' }
const GOARCH = { x64: 'amd64', arm64: 'arm64' }
const SWIFT = { x64: 'x86_64', arm64: 'arm64' }

const [os, arch] = process.argv.slice(2)
if (!GOOS[os] || !GOARCH[arch]) {
  console.error('usage: node scripts/screen-helper.mjs mac|win|linux x64|arm64')
  process.exit(2)
}
const target = `${os}-${arch}`
const root = join(import.meta.dirname, '..')
const src = os === 'mac' ? join(root, 'native', 'screen', 'mac') : join(root, 'native', 'screen')
const out = join(root, 'build', 'screen', target)
const name = os === 'win' ? 'tucano-screen.exe' : 'tucano-screen'
const stamp = join(out, 'VERSION')

const hash = createHash('sha256').update(target)
for (const f of readdirSync(src).filter((f) => /\.(go|swift)$|^go\.(mod|sum)$/.test(f) && !f.endsWith('_test.go')).sort()) {
  hash.update(f).update('\0').update(readFileSync(join(src, f))).update('\0')
}
const want = hash.digest('hex').slice(0, 16)
if (existsSync(stamp) && readFileSync(stamp, 'utf8').trim() === want && existsSync(join(out, name))) {
  console.log(`tucano-screen ${want} for ${target}: already there`)
  process.exit(0)
}

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
if (os === 'mac') {
  const files = readdirSync(src).filter((f) => f.endsWith('.swift')).map((f) => join(src, f))
  execFileSync('xcrun', ['swiftc', '-O', '-target', `${SWIFT[arch]}-apple-macos12`, '-o', join(out, name), ...files], { stdio: 'inherit' })
} else {
  execFileSync('go', ['build', '-trimpath', '-ldflags', '-s -w', '-o', join(out, name), '.'], {
    cwd: src,
    stdio: 'inherit',
    env: { ...process.env, CGO_ENABLED: '0', GOOS: GOOS[os], GOARCH: GOARCH[arch], GOFLAGS: '-mod=readonly' }
  })
}
writeFileSync(stamp, `${want}\n`)
const kb = (statSync(join(out, name)).size / 1024).toFixed(0)
console.log(`tucano-screen ${want} for ${target}: ${join(out, name)} (${kb} KB)`)
