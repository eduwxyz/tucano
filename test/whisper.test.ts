import { spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { archFromString, Platform } from 'electron-builder'
import { describe, expect, it } from 'vitest'

const linux = ['whisper-cli', 'libwhisper.so.1', 'libggml.so.0', 'libggml-base.so.0']
const arm64 = [...linux, 'libggml-cpu.so']

function install(dir: string, files: string[], version = 'b5454'): void {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'VERSION'), version + '\n')
  for (const file of files) writeFileSync(join(dir, file), file, { mode: 0o755 })
}

describe('the whisper-cli cache', () => {
  // Run the real installer in a throwaway checkout. Read-only Node can reuse a valid
  // installation but cannot replace one or start curl, even on a machine that has it.
  function cached(files: string[], version?: string): boolean {
    const root = mkdtempSync(join(tmpdir(), 'whisper-'))
    mkdirSync(join(root, 'scripts'))
    const script = join(root, 'scripts', 'whisper.mjs')
    copyFileSync('scripts/whisper.mjs', script)
    install(join(root, 'build', 'whisper', 'linux-arm64'), files, version)
    const result = spawnSync(process.execPath, ['--permission', '--allow-fs-read=*', script, 'linux', 'arm64'])
    if (result.error) throw result.error
    return result.status === 0
  }

  it('does not trust VERSION alone', () => expect(cached([])).toBe(false))
  it('does not reuse the libraries without the executable', () => expect(cached(arm64.slice(1))).toBe(false))
  it('needs the ARM CPU backend, even when the executable is present', () => expect(cached(linux)).toBe(false))
  it('does not reuse an older build', () => expect(cached(arm64, 'b1234')).toBe(false))
  it('reuses a complete build without a model', () => expect(cached(arm64)).toBe(true))
})

describe('packaging whisper-cli', () => {
  // Load the hooks configured for real builds. The target needn't match the test runner.
  const load = createRequire(join(process.cwd(), 'package.json'))
  const { build } = load('./package.json')
  function packaging(os: string, arch: string) {
    const projectDir = mkdtempSync(join(tmpdir(), 'whisper-pack-'))
    const appOutDir = join(projectDir, 'out')
    const resources = os === 'mac' ? join(appOutDir, 'Tucano.app', 'Contents', 'Resources') : join(appOutDir, 'resources')
    const packager = { projectDir, platform: Platform.fromString(os), getResourcesDir: () => resources }
    const context = { packager, arch: archFromString(arch), appOutDir }
    const source = join(projectDir, 'build', 'whisper', `${os}-${arch}`)
    const packed = join(resources, 'whisper')
    const before = () => load(build.beforePack).beforePack(context)
    const after = () => load(build.afterPack).afterPack(context)
    return { source, packed, before, after }
  }

  it.each([
    { os: 'mac', arch: 'arm64', version: 'v1.9.5', files: ['whisper-cli'] },
    { os: 'mac', arch: 'x64', version: 'v1.9.5', files: ['whisper-cli'] },
    { os: 'win', arch: 'x64', version: 'b5454', files: ['whisper-cli.exe', 'whisper.dll', 'ggml.dll', 'ggml-base.dll', 'ggml-cpu-x64.dll'] },
    { os: 'linux', arch: 'x64', version: 'b5454', files: [...linux, 'libggml-cpu-x64.so'] },
    { os: 'linux', arch: 'arm64', version: 'b5454', files: arm64 }
  ])('requires the $os-$arch runtime before and after copying it', ({ os, arch, version, files }) => {
    const { source, packed, before, after } = packaging(os, arch)
    expect(before).toThrow(`node scripts/whisper.mjs ${os} ${arch}`)
    install(source, files, 'old')
    expect(before).toThrow(version)
    install(source, files, version)
    expect(before).not.toThrow()
    expect(after).toThrow('whisper-cli')

    // Neither VERSION nor a model goes in the app.
    mkdirSync(packed, { recursive: true })
    for (const name of files) copyFileSync(join(source, name), join(packed, name))
    expect(after).not.toThrow()
    for (const name of files) {
      const file = join(source, name)
      const copy = join(packed, name)
      rmSync(file)
      expect(before).toThrow(name)
      copyFileSync(copy, file)
      rmSync(copy)
      expect(after).toThrow(name)
      copyFileSync(file, copy)
    }
  })

  it('rejects a matching version built before the installer changed', () => {
    const { source, before } = packaging('linux', 'arm64')
    install(source, arm64)
    utimesSync(join(source, 'VERSION'), 1, 1)
    expect(before).toThrow('older than scripts/whisper.mjs')
  })

  it('rejects an empty library and a stale copy even with the right names', () => {
    const { source, packed, before, after } = packaging('linux', 'arm64')
    install(source, arm64)
    install(packed, arm64)
    writeFileSync(join(packed, 'whisper-cli'), 'an older build')
    expect(after).toThrow('differs')
    writeFileSync(join(source, 'libggml.so.0'), '')
    expect(before).toThrow('libggml.so.0')
  })

  it.runIf(process.platform !== 'win32')('requires a runnable Unix executable', () => {
    const { source, before } = packaging('mac', 'x64')
    install(source, ['whisper-cli'], 'v1.9.5')
    chmodSync(join(source, 'whisper-cli'), 0o644)
    expect(before).toThrow('Not executable')
  })
})
