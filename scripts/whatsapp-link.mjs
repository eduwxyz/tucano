#!/usr/bin/env node
// The program that links a WhatsApp number (native/whatsapp, Go + whatsmeow), packed inside the app:
// build/whatsapp/<os>-<arch>/, which electron-builder copies to Resources/whatsapp.
//
//   node scripts/whatsapp-link.mjs mac arm64|x64
//   node scripts/whatsapp-link.mjs win x64
//   node scripts/whatsapp-link.mjs linux x64|arm64
//   node scripts/whatsapp-link.mjs key   prints what a build is known by, for CI to keep and find it
//
// Names are scripts/whisper.mjs's (electron-builder's ${os}). Pure Go (CGO_ENABLED=0), so any machine with
// Go builds every target. The Go version comes from native/whatsapp/go.mod (GOTOOLCHAIN=auto
// downloads it when the installed one is older).
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

const GOOS = { mac: 'darwin', win: 'windows', linux: 'linux' }
const GOARCH = { x64: 'amd64', arm64: 'arm64' }

const [os, arch] = process.argv.slice(2)
if (os !== 'key' && (!GOOS[os] || !GOARCH[arch])) {
  console.error('usage: node scripts/whatsapp-link.mjs mac|win|linux x64|arm64, or key')
  process.exit(2)
}
const target = `${os}-${arch}`
const root = join(import.meta.dirname, '..')
const src = join(root, 'native', 'whatsapp')
const out = join(root, 'build', 'whatsapp', target)
const name = os === 'win' ? 'tucano-whatsapp.exe' : 'tucano-whatsapp'
const stamp = join(out, 'VERSION')

// Rebuilt only when the source changed: the stamp is a hash of every file in native/whatsapp but its
// tests and notes, the license that ships with the program included. "/" on every system, so they agree.
const hash = createHash('sha256')
const files = readdirSync(src, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && !/_test\.go$|\.md$/.test(f.name))
  .map((f) => relative(src, join(f.parentPath, f.name)).split(sep).join('/'))
for (const f of files.sort()) hash.update(f).update('\0').update(readFileSync(join(src, f))).update('\0')
const want = hash.digest('hex').slice(0, 16)
if (os === 'key') {
  // The source and this script: the build's flags are here.
  console.log(createHash('sha256').update(want).update(readFileSync(import.meta.filename)).digest('hex').slice(0, 16))
  process.exit(0)
}
if (existsSync(stamp) && readFileSync(stamp, 'utf8').trim() === want && existsSync(join(out, name)) && existsSync(join(out, 'NOTICES.txt'))) {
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
// GPL-3.0 (native/whatsapp/LICENSE): the license and every linked module's notice travel with the binary.
writeFileSync(join(out, 'LICENSE'), readFileSync(join(src, 'LICENSE')))
const modules = execFileSync('go', ['list', '-deps', '-f', '{{with .Module}}{{if not .Main}}{{.Path}}\t{{.Version}}\t{{.Dir}}{{end}}{{end}}', '.'], { cwd: src, encoding: 'utf8', env: { ...process.env, CGO_ENABLED: '0', GOOS: GOOS[os], GOARCH: GOARCH[arch] } })
const seen = new Set()
const notices = ['tucano-whatsapp: GPL-3.0 (LICENSE). Source: native/whatsapp in https://github.com/eduwxyz/tucano', '']
for (const line of modules.split('\n').filter(Boolean)) {
  const [path, version, dir] = line.split('\t')
  if (seen.has(path)) continue
  seen.add(path)
  const file = dir && readdirSync(dir).find((f) => /^(LICEN[CS]E|COPYING)(\.(md|txt))?$/i.test(f))
  notices.push(`==== ${path} ${version}`, file ? readFileSync(join(dir, file), 'utf8').trim() : '(no license file in the module)', '')
}
writeFileSync(join(out, 'NOTICES.txt'), notices.join('\n'))
writeFileSync(stamp, `${want}\n`)
const mb = (statSync(join(out, name)).size / 1048576).toFixed(1)
console.log(`tucano-whatsapp ${want} for ${target}: ${join(out, name)} (${mb} MB)`)
