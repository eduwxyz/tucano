import { chmodSync, mkdirSync, mkdtempSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { asdfEnv } from '../src/core/engines/codex'

const read = vi.hoisted(() => ({ bytes: 0 }))
vi.mock('node:fs', async (load) => {
  const fs = await load<typeof import('node:fs')>()
  const counted = <T extends (...args: never[]) => unknown>(f: T, size: (out: never) => number): T =>
    ((...args: never[]) => {
      const out = f(...args)
      read.bytes += size(out as never)
      return out
    }) as T
  return { ...fs, readFileSync: counted(fs.readFileSync, (out: string | Buffer) => out.length), readSync: counted(fs.readSync, (n: number) => n) }
})

describe('the asdf shim of Codex', () => {
  let data: string
  const command = (name: string, content: string): string => {
    const file = join(data, 'shims', name)
    writeFileSync(file, content, { mode: 0o755 })
    return file
  }
  beforeEach(() => {
    vi.stubEnv('ASDF_DATA_DIR', undefined)
    vi.stubEnv('ASDF_CODEX_VERSION', undefined)
    vi.stubEnv('ASDF_NODEJS_VERSION', undefined)
    data = mkdtempSync(join(tmpdir(), 'tucano-asdf-'))
    mkdirSync(join(data, 'shims'))
    read.bytes = 0
  })
  afterEach(() => void vi.unstubAllEnvs())

  const bash = '#!/usr/bin/env bash\n# asdf-plugin: codex 0.177.1\nexec /home/ana/.asdf/bin/asdf exec "codex" "$@" # asdf_allow: \' asdf \'\n'
  const go = '#!/usr/bin/env bash\n# asdf-plugin: codex 0.177.1\nexec asdf exec "codex" "$@"' // since asdf 0.16
  it.each([
    ['by the bash asdf', bash],
    ['by the Go asdf', go],
    ['with Windows line breaks', go.replaceAll('\n', '\r\n')],
    ['with a byte order mark', `﻿${go}`]
  ])('gives its folder and version: written %s', (_how, text) => {
    expect(asdfEnv(command('codex', text))).toEqual({ ASDF_DATA_DIR: data, ASDF_CODEX_VERSION: '0.177.1' })
  })

  it('takes the first of several versions, however many there are', () => {
    const versions = Array.from({ length: 500 }, (_, i) => `# asdf-plugin: nodejs 22.${i}.0\n`).join('')
    expect(asdfEnv(command('codex', `#!/usr/bin/env bash\n${versions}exec asdf exec "codex" "$@"`))).toEqual({ ASDF_DATA_DIR: data, ASDF_NODEJS_VERSION: '22.0.0' })
  })

  it('works with the asdf folder behind a link', () => {
    command('codex', go)
    const link = join(mkdtempSync(join(tmpdir(), 'tucano-asdf-link-')), 'asdf')
    symlinkSync(data, link, 'junction')
    expect(asdfEnv(join(link, 'shims', 'codex'))).toEqual({ ASDF_DATA_DIR: link, ASDF_CODEX_VERSION: '0.177.1' })
  })

  it('leaves a version the person chose alone', () => {
    vi.stubEnv('ASDF_CODEX_VERSION', '0.150.0')
    expect(asdfEnv(command('codex', go))).toEqual({ ASDF_DATA_DIR: data })
  })

  it('is nothing for any other command, or one that is not there', () => {
    const npm = command('npm', '#!/usr/bin/env node\n// Unified entry point for the Codex CLI.\n')
    for (const file of [undefined, npm, command('codex.cmd', '@ECHO off\r\n'), command('empty', ''), data, join(data, 'missing')]) expect(asdfEnv(file)).toEqual({})
    vi.stubEnv('ASDF_DATA_DIR', '/opt/asdf')
    expect(asdfEnv(npm)).toEqual({ ASDF_DATA_DIR: '/opt/asdf' })
  })

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('is nothing for a file that can run but not be read', () => {
    const file = command('codex', go)
    chmodSync(file, 0o111)
    expect(asdfEnv(file)).toEqual({})
  })

  // The native Codex is one file of almost 300 MB, and this runs on the core's only thread at every reply.
  it.each([['a program', '\xCF\xFA\xED\xFE'], ['a script', '#!/bin/sh\n']])('reads only the start of %s, whatever its size', (_what, start) => {
    const file = command('codex', start)
    truncateSync(file, 32 << 20)
    expect(asdfEnv(file)).toEqual({})
    expect(read.bytes).toBeGreaterThan(0)
    expect(read.bytes).toBeLessThanOrEqual(4096)
  })
})
