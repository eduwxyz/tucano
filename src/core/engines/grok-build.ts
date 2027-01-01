// Cursor became Grok Build on 30 November 2026. Its CLI's own update (`cursor-agent update --channel
// grok`) and xAI's unified installer leave `cursor-agent` running the new CLI: another sign-in
// (~/.grok/auth.json, under the same Cursor account), another way of listing models, and other limits.
// Cursor's cli-config.json, which keeps a turn away from the shell and the files, means nothing to it,
// so a turn there goes through Grok's engine, never with Cursor's options.
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { basename } from 'node:path'
import type { Effort } from '../../shared/types'

// Files whose `--version` said so, for an install this doesn't recognize by where it leads.
const told = new Set<string>()

const real = (path: string): string => {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}

// Whether this `cursor-agent` is Grok Build. Asked before every turn, since the CLI can switch with the
// app open, so it only looks at the file: on macOS and Linux a link to …/.grok/downloads/agent-host-<version>,
// on Windows a small .cmd that names agent-host.exe.
export function isGrokBuild(path: string | undefined): boolean {
  if (!path) return false
  const file = real(path)
  if (told.has(file) || /^agent-host\b/i.test(basename(file))) return true
  if (!/\.(cmd|bat|ps1)$/i.test(file)) return false
  try {
    return statSync(file).size < 16_384 && /agent-host/i.test(readFileSync(file, 'utf8'))
  } catch {
    return false
  }
}

// `--version`: "grok 2.0.31 (6601fc1d2a9d, public 1.0.122) [unified]"; Cursor's own is "2026.12.29-c9d2c23".
export function versionSaysGrokBuild(path: string, out: string): boolean {
  const yes = /^\s*grok\b/i.test(out)
  const file = real(path)
  if (yes) told.add(file)
  else told.delete(file)
  return yes
}

const EFFORT: Record<string, Effort> = { none: 'low', minimal: 'low', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'xhigh' }

// Agents keep the model they were given while it was Cursor's CLI, whose names carry the effort and the
// speed (claude-opus-5-5-high-fast, gpt-5.3-codex[effort=high]). Grok Build has one name per model
// (claude-opus-5-5) and takes the effort apart. A name it has no match for goes as it is, and the CLI says so.
export function grokBuildModel(model: string, effort: Effort, listed: readonly string[]): { model: string; effort: Effort } {
  const bare = model.replace(/^(cursor[:/])/, '')
  if (listed.includes(bare)) return { model: bare, effort }
  if (bare === 'auto') return { model: 'default', effort }
  const asked = /\beffort=(\w+)/.exec(bare)?.[1]
  let name = bare.replace(/\[.*\]$/, '')
  let own = asked ? EFFORT[asked] : undefined
  const has = (): boolean => listed.includes(name)
  if (!has()) name = name.replace(/-fast$/, '')
  if (!has())
    name = name.replace(/-(none|minimal|low|medium|high|xhigh|max)$/, (_all, e: string) => {
      own ??= EFFORT[e]
      return ''
    })
  if (!has()) name = name.replace(/-thinking$/, '')
  return has() ? { model: name, effort: own ?? effort } : { model: bare, effort }
}
