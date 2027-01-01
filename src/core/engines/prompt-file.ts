import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const MAX_FILES = 50 // Claude Code reads it as it starts: only the latest ones matter

// The system prompt handed to Claude Code in a file instead of an argument. A system refuses to
// start a program whose arguments are too long (one of 128 KB on Linux, all of them past 1 MB on
// macOS, 32,767 characters on Windows), and an agent's instructions have no limit. Out of the
// arguments, other programs on the computer can't list them either: only this user reads the file.
export class PromptFiles {
  private dir: string | undefined
  private readonly files = new Set<string>() // the least recently used first

  // The same arguments, with the text swapped for its file. With no way to write it, the text stays.
  args(args: string[]): string[] {
    const at = args.indexOf('--system-prompt')
    const text = args[at + 1]
    if (at < 0 || text === undefined) return args
    const file = this.write(text)
    return file ? [...args.slice(0, at), '--system-prompt-file', file, ...args.slice(at + 2)] : args
  }

  dispose(): void {
    if (this.dir) discard(this.dir)
    this.dir = undefined
    this.files.clear()
  }

  private write(text: string): string | undefined {
    const name = `${createHash('sha256').update(text).digest('hex')}.md`
    // The system may clear its temporary folder while the app is open: then a new one takes its place.
    for (let tries = 0; tries < 2; tries++) {
      let file: string | undefined
      try {
        this.dir ??= mkdtempSync(join(tmpdir(), 'tucano-prompt-'))
        file = join(this.dir, name)
        if (!existsSync(file)) writeFileSync(file, text, { mode: 0o600 })
        this.used(file)
        return file
      } catch {
        if (file) discard(file) // half written, the next turn would take it for the whole text
        if (this.dir && existsSync(this.dir)) continue
        this.dir = undefined
        this.files.clear()
      }
    }
    return undefined
  }

  private used(file: string): void {
    this.files.delete(file)
    this.files.add(file)
    if (this.files.size <= MAX_FILES) return
    const [oldest] = this.files
    if (!oldest) return
    this.files.delete(oldest)
    discard(oldest)
  }
}

function discard(path: string): void {
  try {
    rmSync(path, { recursive: true, force: true })
  } catch {
    /* in use on Windows: it stays in the temporary folder */
  }
}
