// How far an agent goes on its own. Each agent has a level (careful, normal, free) and,
// over it, a rule per kind of action that matters (a commit, a push, a PR, a merge,
// deleting, sending, publishing, paying, a risky click in its browser or in an app):
// asks me first, does it alone, or never. Settings hold the level and rules for every
// agent; an agent's page, its own. Reading never asks.
// The gateway reads a call (a shell command, a connector tool, a click) into these kinds
// before it runs; what no rule decides goes as the tool's class says, as it always has.
import { sendsOut } from './classify'
import { L } from './lang'

// The "connector" of approvals for a command on the agent's computer.
export const COMPUTADOR = 'computador'

export const ACTION_KINDS = ['commit', 'push', 'pr', 'merge', 'delete', 'send', 'publish', 'pay', 'browser', 'apps'] as const
export type ActionKind = (typeof ACTION_KINDS)[number]
export type ActionMode = 'ask' | 'auto' | 'off'
export type ActionRules = Partial<Record<ActionKind, ActionMode>>

const MODES: readonly ActionMode[] = ['ask', 'auto', 'off']

// What puts something in front of other people, spends money or can't be undone: after the agent
// has read something from outside in a turn (an email, a page, an issue), these may be what that
// text asked for, so with the guard on they ask first even when a rule lets them run. With no guardrails the
// guard is off unless someone turned it on.
export const OUTBOUND: readonly ActionKind[] = ['send', 'publish', 'pay', 'delete', 'browser', 'apps']

export const kindLabel = (k: ActionKind): string =>
  ({
    commit: L('shared.actions.commit'),
    push: L('shared.actions.pushCommits'),
    pr: L('shared.actions.openAPullRequest'),
    merge: L('shared.actions.merge'),
    delete: L('shared.actions.delete'),
    send: L('shared.actions.sendAMessage'),
    publish: L('shared.actions.publishOrDeploy'),
    pay: L('shared.actions.payOrTransfer'),
    browser: L('shared.actions.riskyBrowserClicks'),
    apps: L('shared.actions.riskyAppActions')
  })[k]

export const actionHint = (k: ActionKind): string =>
  ({
    commit: 'git commit',
    push: 'git push',
    pr: L('shared.actions.ghPrCreateCreatingAPrInA'),
    merge: L('shared.actions.gitMergeGhPrMergeMerging'),
    delete: L('shared.actions.rmRDeletingABranchGitReset'),
    send: L('shared.actions.emailSlackACommentInAConnector'),
    publish: L('shared.actions.npmPublishDeployRelease'),
    pay: L('shared.actions.paymentTransferRefundInA'),
    browser: L('shared.actions.sendBuyConfirmAButtonWith'),
    apps: L('shared.actions.sendDeleteConfirmInTheComputers')
  })[k]

// What the agent does, in its own words for the approval card: "quer fazer commit".
export const actionVerb = (k: ActionKind): string =>
  ({
    commit: L('shared.actions.commit2'),
    push: L('shared.actions.pushCommits2'),
    pr: L('shared.actions.openAPullRequest2'),
    merge: L('shared.actions.merge2'),
    delete: L('shared.actions.delete2'),
    send: L('shared.actions.sendAMessage2'),
    publish: L('shared.actions.publish'),
    pay: L('shared.actions.pay'),
    browser: L('shared.actions.clickInTheBrowser'),
    apps: L('shared.actions.actInAnApp')
  })[k]

export const modeLabel = (m: ActionMode): string => ({ ask: L('shared.actions.askFirst'), auto: L('shared.actions.automatic'), off: L('shared.actions.never') })[m]

// Only known kinds with known modes: what a saved rule set may hold.
export function cleanRules(value: unknown): ActionRules {
  if (!value || typeof value !== 'object') return {}
  const out: ActionRules = {}
  for (const k of ACTION_KINDS) {
    const m = (value as Record<string, unknown>)[k]
    if (typeof m === 'string' && (MODES as readonly string[]).includes(m)) out[k] = m as ActionMode
  }
  return out
}

// ---------- levels ----------

// careful: asks before anything that changes something. normal: asks before what's sensitive
// (sending, deleting, paying…), as Tucano always has. free: does everything on its own.
export type Autonomy = 'careful' | 'normal' | 'free'
export const AUTONOMY_LEVELS: readonly Autonomy[] = ['careful', 'normal', 'free']
export const isAutonomy = (v: unknown): v is Autonomy => typeof v === 'string' && (AUTONOMY_LEVELS as readonly string[]).includes(v)

export const autonomyLabel = (a: Autonomy): string => ({ careful: L('shared.actions.careful'), normal: L('shared.actions.normal'), free: L('shared.actions.noGuardrails') })[a]
export const autonomyHint = (a: Autonomy): string =>
  ({
    careful: L('shared.actions.askBeforeChangesIncluding'),
    normal: L('shared.actions.allowReadsAndWritesAskBefore'),
    free: L('shared.actions.actWithoutApprovalExcept')
  })[a]

// What a level says about a kind; undefined: the tool's class decides (sensitive asks), as before levels.
export const levelMode = (level: Autonomy): ActionMode | undefined => (level === 'careful' ? 'ask' : level === 'free' ? 'auto' : undefined)

// Who decides, most specific first: the agent's rule for that kind; its own level (careful or free);
// the rule in Settings; the level in Settings. An agent left on "Padrão" follows Settings.
export interface Policy {
  agentRules?: ActionRules
  agentLevel?: Autonomy
  globalRules?: ActionRules
  globalLevel?: Autonomy
  guard?: boolean // the outside-content guard (OUTBOUND): policyOf says when it is on
}

// `forOther`: the reply is for someone who doesn't answer for the agent (with several people: not the person it
// belongs to, an admin or whoever covers for them). "No guardrails" is what the agent's person gave themselves,
// so for anyone else it counts as normal: what's sensitive goes to that person's ok. Rules by action and what
// was allowed for good were set action by action, and hold for everyone.
export const policyOf = (agent: { actionRules?: ActionRules; autonomy?: Autonomy; outsideGuard?: boolean } | undefined, settings: { actionRules?: ActionRules; autonomy?: Autonomy; outsideGuard?: boolean }, forOther = false): Policy => {
  const held = forOther && (agent?.autonomy ?? settings.autonomy) === 'free'
  const level: Autonomy | undefined = held ? 'normal' : agent?.autonomy
  return { agentRules: agent?.actionRules, agentLevel: level, globalRules: settings.actionRules, globalLevel: settings.autonomy, guard: guardOf({ autonomy: level, outsideGuard: agent?.outsideGuard }, settings) }
}

// Whether the outside-content guard is on, most specific first: the agent's own switch, its own "no guardrails"
// (which means it), the switch in Settings. With none of them said, on, unless Settings' level is no guardrails.
// `null` is a switch put back to unsaid.
type Guarded = { autonomy?: Autonomy; outsideGuard?: boolean | null }
export const guardOf = (agent: Guarded | undefined, settings: Guarded): boolean =>
  agent?.outsideGuard ?? (agent?.autonomy === 'free' ? false : (settings.outsideGuard ?? (agent?.autonomy ?? settings.autonomy) !== 'free'))

// Picking "no guardrails" takes back a guard switched on before it: the level is the newer word. One switched on
// together with it, or after, stays.
export const freesGuard = (before: Guarded, after: Guarded): boolean =>
  after.autonomy === 'free' && before.autonomy !== 'free' && (after.outsideGuard ?? undefined) === (before.outsideGuard ?? undefined)

export const levelOf = (p: Policy): Autonomy => p.agentLevel ?? p.globalLevel ?? 'normal'

export function actionMode(kind: ActionKind, p: Policy): ActionMode | undefined {
  const own = p.agentRules?.[kind]
  if (own) return own
  if (p.agentLevel && p.agentLevel !== 'normal') return levelMode(p.agentLevel)
  return p.globalRules?.[kind] ?? (p.agentLevel ? undefined : levelMode(p.globalLevel ?? 'normal'))
}

// One call may be several kinds at once (`git commit && git push`): any "never" stops it, else any
// "ask" makes it wait, else one no rule decides leaves it to the class; "auto" only when all say so.
export function gate(kinds: readonly ActionKind[], p: Policy): { mode?: ActionMode; kinds: ActionKind[] } {
  const unique = [...new Set(kinds)]
  for (const mode of ['off', 'ask'] as const) {
    const hit = unique.filter((k) => actionMode(k, p) === mode)
    if (hit.length) return { mode, kinds: hit }
  }
  if (!unique.length || unique.some((k) => actionMode(k, p) === undefined)) return { kinds: unique.filter((k) => actionMode(k, p) === undefined) }
  return { mode: 'auto', kinds: unique }
}

// No kind of action is asked about or turned off: the agent acts on its own whatever a call turns out to be, so
// one nobody can place (code, a raw request) has no limit of the person's to go past.
export const nothingAsks = (p: Policy): boolean => levelOf(p) === 'free' && ACTION_KINDS.every((k) => actionMode(k, p) === 'auto')

// What happens to one call. `cls`: the tool's class (a command is a write); `alwaysAllowed`: approved
// for good from a card, the most specific word there is: it holds at every level, over an "ask" rule and after
// something from outside (only "never" or a high-risk tool still stop it); `outside`: the turn has read something from outside; `askByDefault`: what
// no rule decides asks (a risky click), else it goes by the class.
export type Verdict = { run: boolean; off?: boolean; why: 'read' | 'rule' | 'level' | 'class' | 'always' | 'risk' | 'guard' | 'never'; kinds: ActionKind[] }

// A command that deletes, publishes, merges, sends or pays is judged as a sensitive action, so the
// normal level asks first, as it promises; committing, pushing and opening a PR stay writes.
const SENSITIVE_SHELL: readonly ActionKind[] = ['delete', 'publish', 'merge', 'send', 'pay']
export const shellClass = (kinds: readonly ActionKind[]): 'write' | 'sensitive' => (kinds.some((k) => SENSITIVE_SHELL.includes(k)) ? 'sensitive' : 'write')

type Judged = { cls: 'read' | 'write' | 'sensitive'; kinds: readonly ActionKind[]; p: Policy; highRisk?: boolean; outside?: boolean; askByDefault?: boolean }
export function verdict({ alwaysAllowed, ...o }: Judged & { alwaysAllowed?: boolean }): Verdict {
  const v = judge(o)
  return alwaysAllowed && !v.run && !v.off && v.why !== 'risk' ? { run: true, why: 'always', kinds: v.kinds } : v
}

// A command, by the kinds of action in it: the ones allowed for good (`allowed`) stop counting, and what is left
// is judged as if it were the whole command. "Never" and high risk are read off all of it.
export function shellVerdict({ allowed, cls, ...o }: Omit<Judged, 'cls' | 'askByDefault'> & { allowed: readonly ActionKind[]; cls?: 'sensitive' }): Verdict {
  const of = (kinds: readonly ActionKind[]): Verdict => judge({ ...o, kinds, cls: cls ?? shellClass(kinds) })
  const v = of(o.kinds)
  if (v.run || v.off || v.why === 'risk') return v
  const left = o.kinds.filter((k) => !allowed.includes(k))
  if (left.length === o.kinds.length) return v
  return left.length ? of(left) : { run: true, why: 'always', kinds: [...o.kinds] }
}

function judge(o: Judged): Verdict {
  if (o.cls === 'read' && !o.askByDefault) return { run: true, why: 'read', kinds: [] }
  const g = gate(o.kinds, o.p)
  if (g.mode === 'off') return { run: false, off: true, why: 'never', kinds: g.kinds }
  if (o.highRisk) return { run: false, why: 'risk', kinds: g.kinds }
  if (g.mode === 'ask') return { run: false, why: 'rule', kinds: g.kinds }
  const level = levelOf(o.p)
  // Let through by a rule or by the level: unless what goes out came after something from outside.
  const loose = (why: Verdict['why'], kinds: readonly ActionKind[], outbound: boolean): Verdict =>
    outbound && o.p.guard !== false && o.outside ? { run: false, why: 'guard', kinds: [...kinds] } : { run: true, why, kinds: [...kinds] }
  if (g.mode === 'auto') return loose('rule', g.kinds, g.kinds.some((k) => OUTBOUND.includes(k)))
  // No rule decides: the level, then the class.
  if (level === 'careful') return { run: false, why: 'level', kinds: g.kinds }
  if (level === 'free') return loose('level', g.kinds, o.cls === 'sensitive' || !!o.askByDefault || g.kinds.some((k) => OUTBOUND.includes(k)))
  if (o.askByDefault) return { run: false, why: 'class', kinds: g.kinds }
  if (o.cls === 'sensitive') return { run: false, why: 'class', kinds: g.kinds }
  return { run: true, why: 'class', kinds: g.kinds }
}

// ---------- reading a connector tool ----------

// "mergePullRequest" and "merge_pull_request" both become ["merge", "pull", "request"].
const words = (name: string): string[] =>
  name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)

// The kinds of action whose ok the person who asked may give themselves, when the agent's own page says so
// (Agent.askRequester). Paying is never one of them: that ok is always whoever looks after the agent's.
export const REQUESTER_KINDS: readonly ActionKind[] = ACTION_KINDS.filter((k) => k !== 'pay')
export const cleanAskRequester = (v: unknown): ActionKind[] => (Array.isArray(v) ? REQUESTER_KINDS.filter((k) => v.includes(k)) : [])

// What kinds of action an approval is about, from what it carries: a command on a computer, a click in the
// agent's browser or in an app, or a connector's tool by its name.
export function approvalKinds(a: { connectorId: string; tool: string; args: Record<string, unknown> }): ActionKind[] {
  if (a.connectorId === COMPUTADOR || a.tool === 'node_bash') return shellActions(String(a.args['command'] ?? ''))
  if (a.connectorId === 'navegador') return ['browser']
  if (a.connectorId === 'apps') return ['apps']
  return toolActions(a.tool)
}

// Whether the person who asked may decide this approval themselves: every kind of action in it is one the agent
// leaves to whoever asks.
export function requesterDecides(agent: { askRequester?: ActionKind[] } | undefined, a: { connectorId: string; tool: string; args: Record<string, unknown> }): boolean {
  const kinds = approvalKinds(a)
  return kinds.length > 0 && !kinds.includes('pay') && kinds.every((k) => !!agent?.askRequester?.includes(k))
}

// What a connector tool that changes something does, by its name. Read tools have no kind. What classify() calls
// sensitive for reaching other people (a comment, an invite, a share) is a send here too, so the rule for sending
// covers it. `slug`: a Composio tool's, whose first word is its app.
export function toolActions(name: string, slug = false): ActionKind[] {
  const w = new Set(words(name))
  const has = (...x: string[]): boolean => x.some((v) => w.has(v))
  const out: ActionKind[] = []
  if (has('commit')) out.push('commit')
  if (has('push')) out.push('push')
  if (((has('pull') && has('request')) || has('pr', 'mr')) && has('create', 'open', 'new')) out.push('pr')
  if (has('merge')) out.push('merge')
  if (has('delete', 'remove', 'destroy', 'drop', 'purge', 'erase', 'trash')) out.push('delete')
  if (has('send', 'reply') || (has('post') && has('message', 'comment', 'chat', 'email', 'mail')) || sendsOut(name, slug)) out.push('send')
  if (has('publish', 'deploy', 'release', 'rollback')) out.push('publish')
  if (has('pay', 'payment', 'transfer', 'charge', 'refund', 'purchase', 'payout', 'buy')) out.push('pay')
  return out
}

// ---------- reading a shell command ----------

// The simple commands in a command line, each as its words, with quotes taken off;
// what runs inside $(…), `…` and bash -c '…' counts as well.
export function simpleCommands(src: string, depth = 0): string[][] {
  const out: string[][] = []
  const nested: string[] = []
  let cur: string[] = []
  let tok = ''
  let started = false
  const end = (): void => {
    if (started) cur.push(tok)
    tok = ''
    started = false
  }
  const split = (): void => {
    end()
    if (cur.length) out.push(cur)
    cur = []
  }
  // From an opening "$(" or "(", the index of its closing ")".
  const closing = (from: number): number => {
    let level = 0
    for (let j = from; j < src.length; j++) {
      if (src[j] === '(') level++
      else if (src[j] === ')' && --level === 0) return j
    }
    return src.length
  }
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!
    if (c === '\\') {
      if (src[i + 1] === '\n') i++
      else if (i + 1 < src.length) ((tok += src[++i]), (started = true))
      continue
    }
    if (c === "'") {
      const j = src.indexOf("'", i + 1)
      tok += src.slice(i + 1, j < 0 ? src.length : j)
      started = true
      i = j < 0 ? src.length : j
      continue
    }
    if (c === '"') {
      let j = i + 1
      let s = ''
      while (j < src.length && src[j] !== '"') {
        if (src[j] === '\\' && j + 1 < src.length) {
          s += src[j + 1]
          j += 2
          continue
        }
        s += src[j]
        j++
      }
      // Substitutions inside double quotes still run.
      for (const m of s.matchAll(/\$\(([^)]*)\)|`([^`]*)`/g)) nested.push(m[1] ?? m[2] ?? '')
      tok += s
      started = true
      i = j
      continue
    }
    if (c === '$' && src[i + 1] === '(') {
      const j = closing(i + 1)
      nested.push(src.slice(i + 2, j))
      tok += '$()'
      started = true
      i = j
      continue
    }
    if (c === '$' && src[i + 1] === '{') {
      const j = src.indexOf('}', i)
      tok += src.slice(i, j < 0 ? src.length : j + 1)
      started = true
      i = j < 0 ? src.length : j
      continue
    }
    if (c === '`') {
      const j = src.indexOf('`', i + 1)
      nested.push(src.slice(i + 1, j < 0 ? src.length : j))
      i = j < 0 ? src.length : j
      continue
    }
    if (c === '#' && !started) {
      const j = src.indexOf('\n', i)
      i = j < 0 ? src.length : j - 1
      continue
    }
    if (c === '\n' || ';&|(){}'.includes(c)) {
      split()
      continue
    }
    if (c === '<' || c === '>' || /\s/.test(c)) {
      end()
      continue
    }
    tok += c
    started = true
  }
  split()
  if (depth < 4) for (const n of nested) out.push(...simpleCommands(n, depth + 1))
  return out
}

// Commands that run the one after them, with the options of theirs that take a value.
const WRAPPERS: Record<string, string[]> = {
  sudo: ['-u', '--user', '-g', '--group', '-C', '--close-from', '-D', '--chdir', '-h', '--host', '-p', '--prompt', '-r', '--role', '-t', '--type', '-U', '--other-user'],
  doas: ['-u', '-C'],
  env: ['-u', '--unset', '-C', '--chdir'],
  command: [],
  builtin: [],
  exec: ['-a'],
  nohup: [],
  setsid: [],
  time: ['-f', '-o'],
  nice: ['-n', '--adjustment'],
  ionice: ['-c', '--class', '-n', '--classdata', '-p', '-P', '-u'],
  xargs: ['-n', '--max-args', '-P', '--max-procs', '-L', '-I', '-d', '--delimiter', '-E', '-s', '--max-chars', '-a', '--arg-file'],
  stdbuf: ['-i', '--input', '-o', '--output', '-e', '--error'],
  timeout: ['-s', '--signal', '-k', '--kill-after'],
  flock: ['-w', '--timeout', '--wait', '-E', '--conflict-exit-code'],
  taskset: [],
  watch: ['-n', '--interval'],
  busybox: []
}
// What comes before the command besides options: timeout's duration, flock's file, taskset's processors.
const BEFORE: Record<string, number> = { timeout: 1, flock: 1, taskset: 1 }
// How many words an option takes: two when its value is the next one (`-u lia`, `-nu lia`), not when it is
// stuck to it (`-uSSH_KEY`, `-oL`) or after an equals sign.
const optionWords = (o: string, valued: string[]): number => {
  if (valued.includes(o)) return 2
  if (!/^-[A-Za-z]{2,}$/.test(o)) return 1
  const first = [...o.slice(1)].findIndex((c) => valued.includes(`-${c}`))
  return first === o.length - 2 ? 2 : 1
}
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh', 'fish', 'su', 'script'])
// Folders a build makes again: wiping them isn't deleting anything of value.
export const REGENERABLE = /(^|\/)(node_modules|dist|build|out|\.next|\.nuxt|\.cache|\.turbo|\.parcel-cache|coverage|__pycache__|\.pytest_cache|\.venv|venv|target)\/?$|^\/tmp\//
const base = (w: string): string => w.slice(w.lastIndexOf('/') + 1)
const flag = (args: string[], re: RegExp, ...long: string[]): boolean => args.some((a) => re.test(a) || long.includes(a))

// git's own options before the subcommand: `git -C repo -c k=v push`.
function gitSub(args: string[]): { sub: string; rest: string[] } {
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    if (['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path'].includes(a)) i++
    else if (!a.startsWith('-')) return { sub: a, rest: args.slice(i + 1) }
  }
  return { sub: '', rest: [] }
}

function gitKinds(args: string[]): ActionKind[] {
  const { sub, rest } = gitSub(args)
  switch (sub) {
    case 'commit':
      return ['commit']
    case 'push':
      return flag(rest, /^-[a-zA-Z]*d$/, '--delete') || rest.some((r) => /^\+?:[^/]/.test(r)) ? ['push', 'delete'] : ['push']
    case 'merge':
      return rest.some((r) => r === '--abort' || r === '--quit') ? [] : ['merge']
    case 'branch':
      return flag(rest, /^-[a-zA-Z]*[dD]/, '--delete') ? ['delete'] : []
    case 'tag':
      return flag(rest, /^-[a-zA-Z]*d/, '--delete') ? ['delete'] : []
    case 'reset':
      return rest.includes('--hard') ? ['delete'] : []
    case 'clean':
      return flag(rest, /^-[a-zA-Z]*f/, '--force') ? ['delete'] : []
    case 'stash':
      return rest[0] === 'drop' || rest[0] === 'clear' ? ['delete'] : []
    default:
      return []
  }
}

export function commandKinds(words: string[], depth: number): ActionKind[] {
  let w = words
  // Skip what only sets up the real command: VAR=1, sudo, env, xargs and their options.
  for (;;) {
    while (w[0] && /^[A-Za-z_][A-Za-z0-9_]*=/.test(w[0])) w = w.slice(1)
    const head = w[0] ? base(w[0]) : ''
    const valued = Object.hasOwn(WRAPPERS, head) ? WRAPPERS[head]! : undefined
    if (!valued) break
    w = w.slice(1)
    while (w[0]?.startsWith('-')) {
      if (head === 'env') {
        if (w[0].startsWith('--split-string=')) return depth < 4 ? shellActions(w[0].slice('--split-string='.length), depth + 1) : []
        if (w[0] === '--split-string') return depth < 4 ? shellActions(w[1] ?? '', depth + 1) : []
        if (/^-[i0v]*S/.test(w[0])) {
          const sAt = w[0].indexOf('S')
          const s = sAt < w[0].length - 1 ? w[0].slice(sAt + 1) : (w[1] ?? '')
          return depth < 4 ? shellActions(s, depth + 1) : []
        }
      }
      const o = w[0]
      w = w.slice(optionWords(o, valued))
      if (o === '--') break
    }
    w = w.slice(BEFORE[head] ?? 0)
    // `flock file -c 'git push'` and `watch 'git push'` hand their words to a shell.
    if ((head === 'flock' && (w[0] === '-c' || w[0] === '--command')) || head === 'watch') return depth < 4 ? shellActions((head === 'flock' ? w.slice(1) : w).join(' '), depth + 1) : []
  }
  const cmd = w[0] ? base(w[0]) : ''
  const args = w.slice(1)
  if (!cmd) return []
  if (SHELLS.has(cmd) || cmd === 'eval') {
    const named = args.find((a) => a.startsWith('--command='))
    if (named) return depth < 4 ? shellActions(named.slice('--command='.length), depth + 1) : []
    const at = cmd === 'eval' ? 0 : args.findIndex((a) => a === '--command' || /^-[a-z]*c[a-z]*$/.test(a))
    let script = ''
    if (cmd === 'eval') script = args.join(' ')
    else if (at >= 0) {
      let idx = at + 1
      while (idx < args.length) {
        const cur = args[idx]!
        if (cur === '--') { idx++; break }
        if (/^[-+][oO]$/.test(cur)) { idx += 2; continue }
        if (cur.startsWith('-') || cur.startsWith('+')) { idx++; continue }
        break
      }
      script = args[idx] ?? ''
    }
    return depth < 4 ? shellActions(script, depth + 1) : []
  }
  const sub = args.find((a) => !a.startsWith('-')) ?? ''
  const after = (s: string): string | undefined => args[args.indexOf(s) + 1]
  switch (cmd) {
    case 'git':
      return gitKinds(args)
    case 'gh': {
      const what = after(sub)
      if (sub === 'pr' && what === 'create') return ['pr']
      if (sub === 'pr' && what === 'merge') return ['merge']
      if (sub === 'release' && what === 'create') return ['publish']
      if (what === 'delete' || what === 'delete-asset') return ['delete']
      if (sub === 'api' && args.some((a, i) => /^(-X|--method)$/.test(args[i - 1] ?? '') && a.toUpperCase() === 'DELETE')) return ['delete']
      return []
    }
    case 'glab': {
      const what = after(sub)
      if (sub === 'mr' && what === 'create') return ['pr']
      if (sub === 'mr' && what === 'merge') return ['merge']
      return what === 'delete' ? ['delete'] : []
    }
    case 'hub':
      return sub === 'pull-request' ? ['pr'] : []
    case 'rm': {
      if (!flag(args, /^-[a-zA-Z]*[rR]/, '--recursive')) return []
      const targets = args.filter((a) => !a.startsWith('-'))
      return targets.length && targets.every((t) => REGENERABLE.test(t)) ? [] : ['delete']
    }
    case 'find': {
      const kinds: ActionKind[] = args.includes('-delete') ? ['delete'] : []
      if (depth < 4) {
        for (let i = 0; i < args.length; i++) {
          if (!['-exec', '-execdir', '-ok', '-okdir'].includes(args[i]!)) continue
          const end = args.findIndex((a, j) => j > i && (a === ';' || a === '+'))
          const subCmd = end > i ? args.slice(i + 1, end) : args.slice(i + 1)
          kinds.push(...commandKinds(subCmd, depth + 1))
          i = end > i ? end : args.length
        }
      }
      return [...new Set(kinds)]
    }
    case 'npm':
    case 'pnpm':
    case 'yarn':
    case 'bun':
    case 'cargo':
    case 'poetry':
    case 'gem':
      return sub === 'publish' || (cmd === 'gem' && sub === 'push') ? ['publish'] : []
    case 'twine':
      return sub === 'upload' ? ['publish'] : []
    case 'docker':
    case 'podman':
      return sub === 'push' ? ['publish'] : []
    case 'vercel':
      return sub === 'deploy' || args.includes('--prod') ? ['publish'] : []
    case 'netlify':
    case 'fly':
    case 'flyctl':
    case 'firebase':
    case 'wrangler':
      return sub === 'deploy' || sub === 'publish' ? ['publish'] : []
    case 'terraform':
    case 'tofu':
      return sub === 'apply' || sub === 'destroy' ? [sub === 'apply' ? 'publish' : 'delete'] : []
    default:
      return []
  }
}

// What a shell command does that matters, in order, once each. It reads every
// command of the line (after &&, ;, |, inside $(…) and bash -c), and quoted text
// only where it runs: `git commit -m "rm -rf x"` is a commit, not a delete.
export function shellActions(command: string, depth = 0): ActionKind[] {
  const out: ActionKind[] = []
  for (const words of simpleCommands(command)) for (const k of commandKinds(words, depth)) if (!out.includes(k)) out.push(k)
  return out
}

// What a command that deletes takes away, for the person deciding on it: its folders, with the names given in the same
// line read into them, or the words of any other command that does it (`git stash drop`).
export function takenAway(command: string): string[] {
  const vars = new Map<string, string>()
  const read = (t: string): string => t.replace(/\$(?:\{(\w+)\}|(\w+))/g, (all, a?: string, b?: string) => vars.get(a ?? b!) ?? all)
  const out: string[] = []
  for (const w of simpleCommands(command)) {
    for (const x of w) {
      const m = /^([A-Za-z_]\w*)=(.*)$/s.exec(x)
      if (!m) break
      vars.set(m[1]!, read(m[2]!))
    }
    if (!commandKinds(w, 0).includes('delete')) continue
    out.push(...(w[0] === 'rm' ? w.slice(1).filter((x) => !x.startsWith('-')).map(read) : [w.map(read).join(' ').slice(0, 120)]))
  }
  return [...new Set(out)]
}

// What only reads or prints.
const LOOKS_ONLY = new Set(['cat', 'sed', 'grep', 'egrep', 'rg', 'head', 'tail', 'ls', 'wc', 'find', 'cd', 'echo', 'printf', 'nl', 'awk', 'sort', 'uniq', 'cut', 'tr', 'jq', 'pwd', 'test', '[', 'which', 'file', 'stat', 'tree', 'diff', 'true', 'less', 'column', 'xargs', 'set', 'date', 'basename', 'dirname', 'read', 'sleep', '[[', ':', 'exit', 'break', 'continue'])
const GIT_LOOKS = new Set(['show', 'log', 'diff', 'status', 'grep', 'blame', 'branch', 'ls-files', 'rev-parse', 'merge-base', 'worktree', 'remote', 'fetch'])
// What a loop or a condition runs comes right after one of these: `do sed -i …` changes files.
const BEFORE_COMMAND = new Set(['while', 'until', 'do', 'if', 'then', 'else', 'elif', 'time', '!'])
const looks = (words: string[]): boolean => {
  const w = words.slice(Math.max(0, words.findIndex((x) => !/^[A-Za-z_]\w*=/.test(x))))
  const head = w[0] ?? ''
  if (/^[A-Za-z_]\w*=/.test(head) || /^(for|done|fi|in)$/.test(head)) return true
  if (BEFORE_COMMAND.has(head)) {
    return w.length === 1 || looks(w.slice(head === 'time' && w[1] === '-p' ? 2 : 1))
  }
  if (head === 'command') {
    return w[1] === '-v' || looks(w.slice(1))
  }
  if (head === 'git') return GIT_LOOKS.has(gitSub(w.slice(1)).sub) && !w.some((x) => x.startsWith('--output'))
  if (head === 'sed') return !w.some((x) => /^-[a-zA-Z]*i/.test(x) || x.startsWith('--in-place'))
  if (head === 'find') return !w.some((x) => /^-(?:delete|exec|ok|fprint|fls)/u.test(x))
  if (head === 'sort') {
    return !w.some((x) => /^-[a-zA-Z]*o/u.test(x) || x.startsWith('--output'))
  }
  if (head === 'awk') {
    return !w.some((x) => x.startsWith('-i'))
  }
  if (head === 'xargs') {
    // It runs what follows its own options.
    const command = w.slice(1).findIndex((x) => !x.startsWith('-') && !/^\d+$/.test(x))
    return command === -1 || looks(w.slice(command + 1))
  }
  return LOOKS_ONLY.has(head)
}
const each = (command: string, is: (words: string[]) => boolean): boolean => {
  if (/(^|[^=\-<&0-9])[12]?>>?\s*(?!&|\/dev\/null)[^\s=]/.test(command)) return false
  const all = simpleCommands(command.replace(/\d?>&\d/g, ' '))
  return all.length > 0 && all.every(is)
}
// A command that only looks: every one in it reads or prints, and nothing is sent to a file.
export const onlyLooks = (command: string): boolean => each(command, looks)

// The words of a command without what comes before it: a loop's `do`, a variable set for it, `timeout 60`, `env`.
const bare = (command: string[]): string[] => {
  const at = command.findIndex((x, i) => !BEFORE_COMMAND.has(x) && x !== 'command' && !(x === '-p' && command[i - 1] === 'time') && !/^[A-Za-z_]\w*=/u.test(x))
  const w = at === -1 ? [] : command.slice(at)
  const [head = ''] = w
  const valued = ['env', 'nice', 'nohup', 'timeout'].includes(head) ? WRAPPERS[head] : undefined
  if (valued === undefined) {
    return w
  }
  let next = 1
  for (let option = w[next] ?? ''; option.startsWith('-'); option = w[next] ?? '') {
    next += valued.includes(option) ? 2 : 1
  }
  return bare(w.slice(head === 'timeout' ? next + 1 : next))
}

// The files a command sends what it prints to, and the command without them.
const sends = (command: string): { left: string; to: string[] } => {
  const to: string[] = []
  // What is quoted stays, `2>&1` goes, and what is left is a file with the sign that sends there.
  const left = command.replaceAll(/'[^']*'|"(?:[^"\\]|\\.)*"|\d?>&\d|(?<![=-])[\d&]?>[>|]?\s*(?:'[^']*'|"[^"]*"|[^\s'"`;|&()<>])+/gu, (all) => {
    if (/^['"]/u.test(all)) {
      return all
    }
    if (!/^\d?>&\d$/u.test(all)) {
      to.push(all.replace(/^[\d&]?>[>|]?\s*/u, '').replaceAll(/['"]/gu, ''))
    }
    return ' '
  })
  return { left, to }
}

const CHECKERS = new Set(['ava', 'eslint', 'flake8', 'jest', 'mocha', 'mypy', 'oxlint', 'phpunit', 'pyright', 'pytest', 'rspec', 'shellcheck', 'stylelint', 'tsc', 'vitest'])
// These check only when told to.
const CHECKS_WITH = new Map([['biome', 'check'], ['node', '--test'], ['playwright', 'test'], ['prettier', '--check'], ['ruff', 'check']])
const RUNNERS = new Set(['bun', 'bunx', 'npm', 'npx', 'pnpm', 'uv', 'uvx', 'yarn'])
// What changes no file by itself, beside a check: `source .venv/bin/activate && pytest | tee out.log`.
const BESIDE = new Set(['.', 'export', 'source', 'tee'])
const checks = (command: string[]): boolean => {
  const [head = '', ...rest] = bare(command)
  if (command.some((x) => /^(?:-[uw]|--(?:apply|fix|init|snapshot-update|update|write).*)$|:(?:fix|update|write)$/u.test(x))) {
    return false
  }
  if (BESIDE.has(head)) {
    return true
  }
  if (head === 'git') {
    return ['add', 'commit', 'push'].includes(gitSub(rest).sub)
  }
  if (head === 'go' || head === 'cargo') {
    return /^(?:check|clippy|test|vet)$/u.test(rest[0] ?? '')
  }
  const run = rest.find((x) => !x.startsWith('-') && x !== 'run' && x !== 'exec') ?? ''
  if (/^python3?$/u.test(head)) {
    return rest[0] === '-m' && CHECKERS.has(run)
  }
  const what = RUNNERS.has(head) ? run : base(head)
  return CHECKERS.has(what) || rest.includes(CHECKS_WITH.get(what) ?? '-') || (RUNNERS.has(head) && /^(?:check|lint|test|type-?check)(?::|$)/u.test(what))
}
// A command that at most tests, lints or saves in Git what is there. It may write (a report, a snapshot, what a hook
// does), and seldom the file it names. Where it sends what it prints is told by `writesTo`.
export const onlyChecks = (command: string): boolean => each(sends(command).left, (one) => looks(one) || checks(one))

// For these `-w` is to write, not a word or a workspace.
const FORMATS = new Set(['gofmt', 'goimports', 'prettier'])
const writesWithW = (head: string, rest: string[]): boolean => {
  const at = RUNNERS.has(head) ? rest.findIndex((x) => !x.startsWith('-') && x !== 'run' && x !== 'exec') : -1
  return FORMATS.has(base(rest[at] ?? head)) && rest.includes('-w', at + 1)
}
// Whether a command waits: what was left at work may write meanwhile.
export const waits = (command: string): boolean => simpleCommands(command).some((one) => bare(one)[0] === 'sleep')

// The files a command says it writes or takes away: where it sends what it prints, and what the commands that do so are
// given. What a script does by itself isn't told.
export function writesTo(command: string): string[] {
  const { left, to: out } = sends(command)
  for (const one of simpleCommands(left)) {
    const [head = '', ...rest] = bare(one)
    const given = rest.filter((x) => !x.startsWith('-'))
    if (['rm', 'tee', 'touch'].includes(head)) {
      out.push(...given)
    } else if (['cp', 'install', 'mv'].includes(head)) {
      // Into a folder, each with the name it had.
      const into = rest.findIndex((x) => /^(?:-t|--target-directory(?:=.*)?)$/u.test(x))
      const told = rest[into]?.includes('=') === true ? rest[into].slice(rest[into].indexOf('=') + 1) : (rest[into + 1] ?? '')
      if (into !== -1) {
        given.splice(0, given.length, ...given.filter((x) => x !== told), `${told}/`)
      }
      const last = given.pop() ?? ''
      const folder = last === '.' ? './' : last.replace(/\/+$/u, '/')
      out.push(...(folder.endsWith('/') ? given.map((x) => folder + base(x)) : [last]), ...(head === 'mv' ? given : []))
    } else if (head === 'git') {
      const { sub, rest: of } = gitSub(rest)
      out.push(...(['checkout', 'mv', 'restore', 'rm'].includes(sub) ? of : []))
    } else if (rest.some((x) => ((head === 'sed' || head === 'perl') && /^-[a-zA-Z]*i/u.test(x)) || /^--(?:apply|fix|in-place|write)/u.test(x)) || writesWithW(head, rest)) {
      out.push(...given)
    }
  }
  return out
}

// What in a command may name a file it writes and `writesTo` doesn't tell: the words of what neither looks, nor checks,
// nor is told there. `python3 fix.py a.ts` may write a.ts, and `cp a.ts b.ts` leaves it as it was. All of it when a file
// comes from elsewhere in it (`$f`, `xargs`).
const TOLD = new Set(['cp', 'git', 'install', 'mv', 'rm', 'tee', 'touch'])
export const mayName = (command: string): string => {
  const { left, to } = sends(command)
  const may = simpleCommands(left).filter((one) => !looks(one) && !checks(one))
  if ([...to, ...may.flat()].some((x) => x.includes('$')) || may.some((one) => one.includes('xargs'))) {
    return command
  }
  return may.filter((one) => !TOLD.has(bare(one)[0] ?? '')).flat().join(' ')
}
