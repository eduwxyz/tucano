// What a reply's step says about a tool call, so its steps read as they go: the argument that tells
// what was asked (the SQL, the path, the search) and the result in a few words ("120 rows").
// Everything here is for the screen, so it passes through maskSecrets: the agent still gets the real text.
import { cut as cutAt } from '../shared/cut'
import { L, locale } from '../shared/lang'

const INPUT_MAX = 4_000 // the step keeps this much of the argument; the row shows a few lines of it
const OUTPUT_MAX = 16_000 // the step keeps this much of the output, masked, so the row can expand it
const LINE_MAX = 120

// The arguments that say what a call did, best first. Tools name them in many ways.
const KEYS = ['statement', 'sql', 'query', 'command', 'cmd', 'code', 'path', 'file', 'file_path', 'filename', 'url', 'q', 'search', 'term', 'prompt', 'title', 'name', 'table', 'table_name', 'id']

export function keyArg(args: Record<string, unknown>): string | undefined {
  const pick = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : undefined)
  const lower = new Map(Object.entries(args).map(([k, v]) => [k.toLowerCase(), v]))
  let value: string | undefined
  for (const k of KEYS) if ((value = pick(lower.get(k)))) break
  value ??= Object.entries(args)
    .filter(([k]) => !k.startsWith('_') && !SECRET_NAME.test(k))
    .map(([, v]) => pick(v))
    .find(Boolean)
  if (!value) return undefined
  return clipInput(maskSecrets(value))
}

const clipInput = (v: string): string => (v.length > INPUT_MAX ? `${cutAt(v, INPUT_MAX).text}…` : v)
const clipOutput = (v: string): string => (v.length > OUTPUT_MAX ? `${cutAt(v, OUTPUT_MAX).text}…` : v)
const n = (x: number): string => x.toLocaleString(locale())
const rows = (x: number): string => (x === 1 ? L('core.stepText.n1Row') : L('core.stepText.nRows', { n: n(x) }))

// Rows in a JSON answer: an array, or the shapes SQL tools answer with (Databricks' statement API among them).
function jsonCount(v: unknown): string | undefined {
  if (Array.isArray(v)) return v.length === 1 ? L('core.stepText.n1Item') : L('core.stepText.nItems', { n: n(v.length) })
  if (!v || typeof v !== 'object') return undefined
  const o = v as Record<string, unknown>
  const at = (path: string[]): unknown => path.reduce<unknown>((acc, k) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[k] : undefined), o)
  for (const p of [['manifest', 'total_row_count'], ['result', 'row_count'], ['row_count'], ['total_row_count'], ['rowCount']]) {
    const c = at(p)
    if (typeof c === 'number') return rows(c)
  }
  for (const p of [['result', 'data_array'], ['data_array'], ['rows'], ['data'], ['results'], ['items']]) {
    const c = at(p)
    if (Array.isArray(c)) return p.includes('items') ? jsonCount(c) : rows(c.length)
  }
  return undefined
}

// A table in text: a box drawn with +---+ (the databricks CLI's, MySQL's), Markdown, or CSV/TSV with
// the same separators on every line as on the header.
function tableRows(lines: string[]): number | undefined {
  if (lines.length < 2) return undefined
  if (/^\+[-+]+\+$/.test(lines[0]!.trim())) {
    const body = lines.filter((l) => /^\|.*\|$/.test(l.trim()))
    return body.length ? body.length - 1 : undefined // the first |…| line is the header
  }
  const markdown = /^\|.*\|$/.test(lines[0]!) && /^\|?[\s:|-]+\|?$/.test(lines[1]!)
  if (markdown) return lines.length - 2
  for (const sep of ['\t', ',', ';', '|']) {
    const count = (l: string): number => l.split(sep).length - 1
    const c = count(lines[0]!)
    if (c > 0 && lines.every((l) => count(l) === c)) return lines.length - 1
  }
  return undefined
}

// A result in a few words: how many rows or items when it's data, how many lines when it's long text,
// the text itself when it's short.
export function resultSummary(text: string): string {
  const t = text.replace(/\n\[… (resultado cortado|result cut)[^\]]*\]$/, '').trim()
  const cut = t.length < text.trim().length ? L('core.stepText.cut') : ''
  if (!t) return L('core.stepText.noResult')
  if (/^[[{]/.test(t)) {
    try {
      const c = jsonCount(JSON.parse(t))
      if (c) return c + cut
    } catch {
      // not JSON after all
    }
  }
  const footer = /\((\d+) rows?\)\s*$/i.exec(t) // psql's "(3 rows)"
  if (footer) return rows(Number(footer[1])) + cut
  const lines = t.split(/\r?\n/).filter((l) => l.trim())
  const table = tableRows(lines)
  if (table !== undefined) return rows(table) + cut
  if (lines.length > 3) return L('core.stepText.nLinesOfText', { n: n(lines.length) }) + cut
  const one = maskSecrets(lines.join(' · '))
  return (one.length > LINE_MAX ? `${cutAt(one, LINE_MAX).text}…` : one) + cut
}

// The full text behind a step's short summary, masked and bounded. Omitted when it is empty or
// already shown verbatim by the summary itself. It is never put on the step (which goes to every
// reader of the conversation): the runner keeps it apart (db.saveStepOutput).
export function resultOutput(text: string, summary: string): string | undefined {
  const t = text.trim()
  if (!t) return undefined
  const masked = maskSecrets(t)
  if (masked === summary) return undefined
  return clipOutput(masked)
}

// ---------- secrets ----------

// What a step shows never carries a secret: commands and outputs pass through here first. The agent
// still gets the real text; only what the screen (and whoever looks over the shoulder) sees is masked.
export const MASK = '••••'
const SECRET_WORDS = String.raw`(?:token|secret|password|passwd|passphrase|pwd|api[_-]?key|apikey|access[_-]?key|account[_-]?key|private[_-]?key|client[_-]?secret|credentials?)`
// What may follow the word in a name: STRIPE_SECRET_KEY, token_v2, passwordHash. Bounded, as the prefixes are.
const NAME_TAIL = String.raw`[\w.-]{0,24}`
const SECRET_NAME = new RegExp(`${SECRET_WORDS}|auth|^pat$`, 'i')
const QUOTED_OR_WORD = String.raw`("[^"]*"|'[^']*'|[^\s;&|'"]+)`
const TOKEN_SHAPES = [
  /\bdapi[0-9a-f]{32}(?:-\d+)?\b/g, // Databricks personal access token
  /\bdose[0-9a-f]{32}(?:-\d+)?\b/g, // Databricks OAuth secret
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{30,}\b/g,
  /\bglpat-[A-Za-z0-9_-]{20,}\b/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g,
  /\bxapp-[A-Za-z0-9-]{10,}\b/g,
  /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}\b/g,
  /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{10,}\b/g, // Stripe secret and restricted keys
  /\bwhsec_[A-Za-z0-9+/=]{20,}\b/g, // a webhook's signing secret (Stripe, Standard Webhooks)
  /\bnpm_[A-Za-z0-9]{30,}\b/g,
  /\bhf_[A-Za-z0-9]{30,}\b/g,
  /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b/g, // SendGrid
  /\bre_[A-Za-z0-9]{6,}_[A-Za-z0-9]{16,}\b/g, // Resend
  /\bsb_secret_[A-Za-z0-9_-]{20,}\b/g, // Supabase
  /\bsbp_[A-Za-z0-9]{30,}\b/g,
  /\bya29\.[A-Za-z0-9._-]{20,}/g, // a Google access token
  /\bAIza[0-9A-Za-z_-]{35}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g // a JWT
]
const RULES: [RegExp, string | ((...m: string[]) => string)][] = [
  // Authorization: Bearer xyz / Basic xyz, in curl's headers and the like
  [/\b(authorization\s*[:=]\s*)(?:(bearer|basic|token)\s+)?[^\s"',}]+/gi, (_m, head, kind) => `${head}${kind ? `${kind} ` : ''}${MASK}`],
  [/\b(bearer)\s+[A-Za-z0-9._~+/=-]{8,}/gi, `$1 ${MASK}`],
  // --token xyz, --password=xyz, --client-secret "xyz"
  [new RegExp(String.raw`(--?[\w-]{0,40}${SECRET_WORDS})(\s+|=)${QUOTED_OR_WORD}`, 'gi'), `$1$2${MASK}`],
  // A private key, the whole block (or what there is of it): a file read, a key printed by mistake.
  [/-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]{0,30}PRIVATE KEY-----|$)/g, MASK],
  // DATABRICKS_TOKEN=xyz, PASSWORD=xyz, export API_KEY="xyz", STRIPE_SECRET_KEY=xyz, ?token=xyz in an
  // address, password=xyz in a connection string. The name may be the word alone, or have more after it.
  [new RegExp(String.raw`\b((?:[A-Za-z_][\w.-]{0,40}?)?${SECRET_WORDS}${NAME_TAIL})(\s*=\s*)${QUOTED_OR_WORD}`, 'gi'), `$1$2${MASK}`],
  // DB_PASS=xyz, SMTP_PASS=xyz ("pass" alone is too common a word to be in the list above)
  [new RegExp(String.raw`\b([A-Za-z_][\w.-]{0,40}?[_-]pass)(\s*=\s*)${QUOTED_OR_WORD}`, 'gi'), `$1$2${MASK}`],
  // "token": "xyz" in JSON, token: xyz in YAML
  [new RegExp(String.raw`(["']?[\w-]{0,40}${SECRET_WORDS}[\w-]{0,24}["']?\s*:\s*)("[^"]*"|'[^']*'|[^\s,}\]]+)`, 'gi'), (_m, head, v) => `${head}${v!.startsWith('"') ? `"${MASK}"` : v!.startsWith("'") ? `'${MASK}'` : MASK}`],
  // https://user:password@host, redis://:password@host
  [/(\b[a-z][a-z0-9+.-]{0,30}:\/\/[^\s:/@]*:)[^\s@/]+@/gi, `$1${MASK}@`],
  // curl -u user:password
  [/\b(curl\b[^\n|;&]{0,300}?\s(?:-u|--user)(?:\s+|=)[^\s:]+:)[^\s]+/g, `$1${MASK}`],
  // -p is a password only for these (for mkdir, ssh or the databricks CLI it's something else)
  [/\b(mysql|mariadb|mysqldump|mysqladmin|sshpass)\b([^\n|;&]{0,300}?\s)-p(?:\s+|=)?(?![\s-])\S+/g, `$1$2-p${MASK}`]
]

// The rules' prefixes are bounded ({0,40} and the like): unbounded, a long run of word characters (base64, a hash)
// made each rule scan to the end from every position, seconds on 40 KB with the core waiting.
export function maskSecrets(text: string): string {
  let t = text
  for (const [re, to] of RULES) t = t.replace(re, to as never)
  for (const shape of TOKEN_SHAPES) t = t.replace(shape, MASK)
  return t
}

// ---------- shell commands ----------

// The SQL a command runs, when it carries one: --statement, -e/--execute, -c/--command, -q/--query/--sql
// (databricks, psql, mysql, bq, snowsql…), a "statement" in --json, or a heredoc that reads like SQL.
const SQLISH = /^\s*(select|with|insert|update|delete|merge|create|drop|alter|describe|desc|show|explain|optimize|vacuum|copy|truncate|use|refresh|analyze)\b/i
const QUOTED = String.raw`("(?:[^"\\]|\\.)*"|'[^']*'|\$'(?:[^'\\]|\\.)*')`
const SQL_FLAG = new RegExp(String.raw`(?:^|\s)(?:--statement|--sql|--query|--execute|--command|-e|-c|-q)(?:\s+|=)` + QUOTED, 'g')

function unquote(v: string): string {
  if (v.startsWith("$'")) return v.slice(2, -1).replace(/\\n/g, '\n').replace(/\\(.)/g, '$1')
  if (v.startsWith('"')) return v.slice(1, -1).replace(/\\(["\\$`])/g, '$1')
  return v.slice(1, -1)
}

export function sqlIn(command: string): string | undefined {
  for (const m of command.matchAll(SQL_FLAG)) {
    const v = unquote(m[1]!).trim()
    if (SQLISH.test(v)) return v
  }
  const json = /"statement"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(command)
  if (json) {
    try {
      return (JSON.parse(`"${json[1]}"`) as string).trim()
    } catch {
      return json[1]!.trim()
    }
  }
  const heredoc = /<<-?\s*(['"]?)(\w+)\1[^\n]*\n([\s\S]*?)\n\s*\2\s*(?:\n|$)/.exec(command)
  if (heredoc && SQLISH.test(heredoc[3]!)) return heredoc[3]!.trim()
  return undefined
}

// What a shell command step shows: the SQL it runs when it has one (with the command's first line as the
// detail), the whole command otherwise. Masked.
export function commandStep(command: string): { sql: boolean; input: string; detail: string } {
  const masked = maskSecrets(command.trim())
  const sql = sqlIn(command)
  if (!sql) return { sql: false, input: clipInput(masked), detail: '' }
  // The command's first line with the SQL left out ("--statement "…""): the SQL shows below it.
  const first = (masked.replace(sql, '…').split('\n')[0] ?? '').trim()
  return { sql: true, input: clipInput(maskSecrets(sql)), detail: first.length > LINE_MAX ? `${cutAt(first, LINE_MAX).text}…` : first }
}

// The end of a command, from the computer's "exit code N / --- stdout --- / --- stderr ---" text:
// what came out in a few words, or why it failed (the exit code and the last lines of stderr).
export function execSummary(text: string, failed: boolean): { output?: string; whole?: string; error?: string } {
  const code = /^exit code (-?\d+)/m.exec(text)?.[1]
  const part = (name: string): string => new RegExp(String.raw`--- ${name} ---\n([\s\S]*?)(?=\n--- (?:stdout|stderr) ---\n|$)`).exec(text)?.[1]?.trim() ?? ''
  const stdout = part('stdout')
  const stderr = part('stderr')
  if (!failed) {
    if (!stdout) return { output: L('core.stepText.noOutput') }
    const output = resultSummary(stdout)
    const whole = resultOutput(stdout, output)
    return whole ? { output, whole } : { output }
  }
  if (code === undefined) return { error: maskSecrets(text.trim().split('\n').slice(0, 3).join('\n')) || L('core.stepText.failedWithNoMessage') }
  const why = maskSecrets((stderr || stdout).split('\n').filter((l) => l.trim()).slice(-3).join('\n'))
  return { error: `exit code ${code}${why ? `: ${why}` : ''}` }
}

// What a command does, in the agent's words: the name of its step in the chat, instead of the command.
export const DESCRIPTION_HINT = (): string =>
  L('core.stepText.inAFewWordsWhatTheCommand')

// The description a command came with, for its step: one line, short, masked.
export function describedAs(args: Record<string, unknown>): string | undefined {
  const d = args['description']
  if (typeof d !== 'string') return undefined
  const one = maskSecrets(d.replace(/\s+/g, ' ').trim())
  if (!one) return undefined
  return one.length > 80 ? `${cutAt(one, 80).text}…` : one
}
