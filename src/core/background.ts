// A command an agent leaves running and doesn't wait for (bash and node_bash with `background`): a build, a long
// test run, a CI's checks. Its reply ends, the conversation is free, and the app calls the agent back, in the same
// place, when the command ends, with what it printed (runs.ts, `backgroundEnded`).
//
// It runs through the same terminal any command of that agent does, its own computer's or one lent to the server:
// one short command starts it, detached, with its output and its exit code in a folder of its own, and another
// looks at that folder, for a few minutes at a time. So it needs nothing new on a lent computer, and what is
// running outlives the reply, the app and a line that drops: it is looked at again when they are back.
import { randomBytes, randomUUID } from 'node:crypto'
import type { BackgroundRef } from '../shared/types'

export const BACKGROUND_MAX_MS = 12 * 3_600_000 // past it, it is stopped and the agent told
const TAIL = 12_000 // characters of output the agent gets back: the end, where the errors are
// A look waits this long, on the computer, for it to end, and answers as soon as it does. The first is short: what
// ends at once (a mistyped command) comes back at once. Then longer: a lent computer lists each one for its owner.
const LOOKS_S = [5, 60, 240]
const AWAY_MS = 20_000 // between looks at a computer that isn't connected
const MARK = 'TUCANO'

export type BackgroundState = BackgroundRef['state']

export interface Background {
  id: string
  agentId: string
  conversationId: string
  threadId?: string
  messageId: string // the reply that left it running
  step?: string // and the step that did
  connectorId?: string // the lent computer it runs on; unset, the agent's own
  what: string // in the agent's words, for people: "os testes"
  command: string
  dir: string // on that computer: its output and its exit code
  pid: number
  startedAt: number
  state: BackgroundState
  endedAt?: number
  code?: number
  output?: string
  told?: boolean // the agent was called back about it
  person?: string // who it is for
  job?: string // the piece of work it is part of (src/core/jobs.ts)
  lane?: string // Run.lane of the reply that left it
  isolatedTask?: string // the trigger request and event, until the agent is told or the command is stopped
  work?: string
}

// What a message keeps of it, for the screens (Run.background).
export const refOfBackground = (b: Background): BackgroundRef => ({ id: b.id, what: b.what, state: b.state, startedAt: b.startedAt, ...(b.endedAt ? { endedAt: b.endedAt } : {}), ...(b.step ? { step: b.step } : {}) })

// ---------- the commands, in bash ----------

const sq = (s: string): string => `'${s.replaceAll("'", `'\\''`)}'`

// Starts `command`, in the folder and with the environment a plain one would have, in a process group of its own.
export function startScript(id: string, command: string): string {
  const end = `${MARK}_${randomBytes(6).toString('hex')}`
  return [
    `d="\${TMPDIR:-/tmp}"; d="\${d%/}/tucano-background/${id}"`,
    `mkdir -p "$d" && chmod 700 "$d" && cat > "$d/run.sh" <<'${end}'`,
    command,
    end,
    'set -m',
    `( "\${BASH:-bash}" "$d/run.sh" > "$d/log" 2>&1 < /dev/null; c=$?; echo $c > "$d/code.tmp" && mv "$d/code.tmp" "$d/code" ) > /dev/null 2>&1 < /dev/null &`,
    `echo "${MARK} started $! $d"`
  ].join('\n')
}

export function parseStart(text: string): { pid: number; dir: string } | undefined {
  const m = new RegExp(`^${MARK} started (\\d+) (/\\S.*|[A-Za-z]:\\S.*)$`, 'm').exec(text.replace(/\r/g, ''))
  return m ? { pid: Number(m[1]), dir: m[2]!.trim() } : undefined
}

// Waits up to `seconds` for it to end, then says how it is and the end of its output.
export function lookScript(b: Pick<Background, 'dir' | 'pid'>, seconds: number): string {
  return [
    `d=${sq(b.dir)}; p=${b.pid}; n=0`,
    `while [ ! -s "$d/code" ] && kill -0 $p 2>/dev/null && [ $n -lt ${Math.max(0, Math.round(seconds))} ]; do sleep 1; n=$((n+1)); done`,
    // It may have written its code between the two looks.
    `if [ ! -s "$d/code" ] && ! kill -0 $p 2>/dev/null; then sleep 1; fi`,
    `if [ -s "$d/code" ]; then echo "${MARK} ended $(cat "$d/code")"; elif kill -0 $p 2>/dev/null; then echo "${MARK} running"; else echo "${MARK} gone"; fi`,
    `tail -c ${TAIL} "$d/log" 2>/dev/null; true`
  ].join('\n')
}

export function parseLook(text: string): { state: 'running' | 'gone' | 'ended'; code?: number; output: string } | undefined {
  const m = new RegExp(`${MARK} (ended (-?\\d+)|running|gone)[ \\r]*\\n?`).exec(text)
  if (!m) return undefined
  const output = text.slice(m.index + m[0].length).replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '').trim()
  return { state: m[2] !== undefined ? 'ended' : (m[1] as 'running' | 'gone'), ...(m[2] !== undefined ? { code: Number(m[2]) } : {}), output }
}

export const stopScript = (b: Pick<Background, 'dir' | 'pid'>): string =>
  [`p=${b.pid}`, 'kill -TERM -- -$p 2>/dev/null || kill -TERM $p 2>/dev/null', 'n=0; while kill -0 $p 2>/dev/null && [ $n -lt 5 ]; do sleep 1; n=$((n+1)); done', 'kill -KILL -- -$p 2>/dev/null', `rm -rf ${sq(b.dir)}; true`].join('\n')

const cleanScript = (b: Pick<Background, 'dir'>): string => `rm -rf ${sq(b.dir)}; true`

// ---------- the app's side ----------

// Runs a command on the computer it was left on. Throws when that computer can't be reached now.
export type Shell = (b: Pick<Background, 'agentId' | 'connectorId' | 'conversationId' | 'messageId'>, command: string, seconds: number) => Promise<string>

export interface BackgroundsDeps {
  store: { save(b: Background): void; get(id: string): Background | undefined; open(): Background[] } // open: running, or ended and not told
  shell: Shell
  changed(b: Background): void // it started or ended: the message it hangs from shows it
  ended(b: Background): void // the agent's turn again
  now?: () => number
  wait?: (ms: number) => Promise<void>
}

export class Backgrounds {
  private watching = new Set<string>()
  private waiting = new Map<string, (b: Background) => void>() // settled()
  private closed = false
  constructor(private deps: BackgroundsDeps) {}

  private now = (): number => (this.deps.now ?? Date.now)()
  private wait = (ms: number): Promise<void> => (this.deps.wait ? this.deps.wait(ms) : new Promise((r) => void setTimeout(r, ms).unref?.()))

  // Starts it where `at` says, with `run` (the call as it was judged, with its keys): the same terminal, one command.
  // `command`: what really runs, when what is kept of it (`at`) had its secrets masked.
  async start(at: Omit<Background, 'id' | 'dir' | 'pid' | 'startedAt' | 'state'>, run: (script: string) => Promise<string>, command = at.command): Promise<Background | { error: string }> {
    const id = randomUUID()
    const text = await run(startScript(id, command))
    const began = parseStart(text)
    if (!began) return { error: text }
    const b: Background = { ...at, id, ...began, startedAt: this.now(), state: 'running' }
    this.deps.store.save(b)
    this.deps.changed(b)
    void this.watch(id)
    return b
  }

  // It ended within `ms`: how. Undefined when it goes on.
  settled(id: string, ms: number): Promise<Background | undefined> {
    const b = this.deps.store.get(id)
    if (b && b.state !== 'running') return Promise.resolve(b)
    return new Promise((resolve) => {
      const done = (x?: Background): void => {
        clearTimeout(timer)
        this.waiting.delete(id)
        resolve(x)
      }
      const timer = setTimeout(done, ms)
      this.waiting.set(id, done)
    })
  }

  // The app opened again: what was left running is looked at, and what ended with nobody told is told.
  resume(): void {
    for (const b of this.deps.store.open()) if (b.state === 'running') void this.watch(b.id)
  }

  // What ended while its agent couldn't be called (everything paused, a reply under way that never took it).
  retell(): void {
    for (const b of this.deps.store.open()) if (b.state !== 'running') this.deps.ended(b)
  }

  close(): void {
    this.closed = true
  }

  async stop(id: string): Promise<boolean> {
    const b = this.deps.store.get(id)
    if (b?.state !== 'running') return false
    this.end(b, { state: 'stopped', told: true, isolatedTask: undefined }) // the person stopped it: nobody is called back
    await this.deps.shell(b, stopScript(b), 20).catch((e: unknown) => console.warn('[background] stop', e instanceof Error ? e.message : e))
    return true
  }

  private end(b: Background, how: Partial<Background> & { state: BackgroundState }): Background {
    const over = { ...b, ...how, endedAt: this.now() }
    this.deps.store.save(over)
    this.deps.changed(over)
    this.waiting.get(b.id)?.(over)
    return over
  }

  private async watch(id: string): Promise<void> {
    if (this.watching.has(id)) return
    this.watching.add(id)
    try {
      let misread = 0
      let seen: Background | undefined
      for (let n = 0; !this.closed; n++) {
        const b = this.deps.store.get(id)
        if (!b && seen) void this.deps.shell(seen, stopScript(seen), 20).catch(() => {}) // its conversation was deleted
        if (b?.state !== 'running') return
        seen = b
        if (this.now() - b.startedAt > BACKGROUND_MAX_MS) {
          void this.deps.shell(b, stopScript(b), 20).catch(() => {})
          return this.deps.ended(this.end(b, { state: 'failed' }))
        }
        let look: ReturnType<typeof parseLook>
        try {
          const s = LOOKS_S[Math.min(n, LOOKS_S.length - 1)]!
          look = parseLook(await this.deps.shell(b, lookScript(b, s), s + 20))
        } catch {
          await this.wait(AWAY_MS) // the computer isn't there now: it may be back, with this still running
          continue
        }
        if (this.closed) return // the app is closing: what it finds when it opens again counts
        const still = this.deps.store.get(id)
        if (still?.state !== 'running') return
        if (!look) {
          // An answer that isn't ours, once, is a hiccup; again and again, there is nothing there to ask.
          if (++misread < 5) {
            await this.wait(AWAY_MS)
            continue
          }
          return this.deps.ended(this.end(still, { state: 'lost' }))
        }
        misread = 0
        if (look.state === 'running') continue
        const over = this.end(still, look.state === 'ended' ? { state: look.code === 0 ? 'done' : 'failed', code: look.code!, output: look.output } : { state: 'lost', output: look.output })
        void this.deps.shell(over, cleanScript(over), 20).catch(() => {})
        return this.deps.ended(over)
      }
    } catch (e) {
      console.error('[background]', e)
    } finally {
      this.watching.delete(id)
    }
  }
}
