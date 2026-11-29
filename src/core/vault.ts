// The Cofre: keys saved once, used by the agents by name, one command at a time (src/shared/vault.ts).
//
// Two drawers. The team's keys (owner '') are an admin's to make and to give to agents. A person's own
// keys are theirs alone: the others never see they exist, and an agent uses one only in work that person
// asked for. On a desktop with one person there are only the team's keys, called just "Cofre".
//
// The value is in secrets, encrypted with the system's keychain, under 'vault:<id>'; or it's an op://
// reference read from 1Password each time it's used. It leaves here only into the environment of the
// command that asked for it, and every value an agent may use is masked in what its computer prints.
//
// Site logins live here too, in the same two drawers: a site, a username and a password (secrets,
// 'vault-login:<id>'), given to agents one by one. The app types one into the agent's browser
// (navegador_login) on that exact site; the agent never gets the password.
import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { promisify } from 'node:util'
import { L } from '../shared/lang'
import { keyHint, keyNameError, loginOrigin, masked, protonPlaceholder, type KeyRequestAnswer, type ProtonPassConnection, type ProtonPassInput, type ProtonPassState, type VaultKey, type VaultKeyInput, type VaultLogin, type VaultLoginInput, type VaultUse } from '../shared/vault'
import type { Db } from './db'
import { isOpRef, resolveOp } from './onepassword'
import { adminError } from './policy-people'
import type { Secrets } from './secrets'

const exec = promisify(execFile)
const secretKey = (id: string): string => `vault:${id}`
const protonSecret = 'proton-pass:connection' // one connection, its token inside the encrypted secret store
type ProtonRecord = { id: string; token: string; vault: string; field: string; agents: string[]; enabled: boolean; updatedAt: number }
export const protonNotConnected = (): string => L('Proton Pass não conectado. Conecte de novo em Configurações › Agentes.', 'Proton Pass not connected. Connect it again in Settings › Agents.')
// The CLI's name alone proves nothing: a bare command must be found on PATH before the card calls it installed.
const cliInstalled = (command: string): boolean => {
  if (command.includes('/') || command.includes('\\')) return existsSync(command)
  const dirs = (process.env.PATH ?? '').split(delimiter).filter(Boolean)
  const exts = process.platform === 'win32' ? ['', ...(process.env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)] : ['']
  return dirs.some((dir) => exts.some((ext) => existsSync(join(dir, command + ext))))
}
const loginSecret = (id: string): string => `vault-login:${id}`
// Where an agent's browser kept its logins before the Cofre: browser-login:<agent>:<origin>.
const OLD_LOGIN = 'browser-login:'
type Stored = { username: string; password: string }
const shownUser = (u: string): string => (isOpRef(u) ? '1Password' : u)

// Values too short to mask without masking ordinary text along with them.
const MIN_MASKED = 6

// Every key's value, in the forms a program prints it (as is, inside JSON, in a URL, in base64), turned
// into [cofre:NAME]. Longer forms first, so a value that contains another is masked whole.
export function maskKeys(text: string, keys: readonly { name: string; value: string }[]): string {
  const forms: [string, string][] = []
  for (const k of keys) {
    const v = k.value
    if (v.length < MIN_MASKED) continue
    const to = masked(k.name)
    const b64 = Buffer.from(v).toString('base64').replace(/=+$/, '')
    for (const f of new Set([v, JSON.stringify(v).slice(1, -1), encodeURIComponent(v), b64])) if (f.length >= MIN_MASKED) forms.push([f, to])
  }
  if (!forms.length) return text
  forms.sort((a, b) => b[0].length - a[0].length)
  let t = text
  for (const [f, to] of forms) if (t.includes(f)) t = t.split(f).join(to)
  return t
}

// A file an agent shows becomes an artifact that anyone in the conversation opens, outside the
// masking of what its computer prints. A text file comes out masked the same way; a binary one
// holding a value can't be masked without breaking it, so it's refused, naming the keys.
export type ShownKey = { name: string; value: string }
export function maskShown(data: Buffer, keys: readonly ShownKey[]): { data: Buffer } | { leaked: string[] } {
  const live = keys.filter((k) => k.value.length >= MIN_MASKED)
  if (!live.length) return { data }
  let text: string | undefined
  try {
    text = data.includes(0) ? undefined : new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {}
  if (text !== undefined) {
    const out = maskKeys(text, live)
    return { data: out === text ? data : Buffer.from(out) }
  }
  const forms = (v: string): string[] => [v, JSON.stringify(v).slice(1, -1), encodeURIComponent(v), Buffer.from(v).toString('base64').replace(/=+$/, '')]
  const leaked = live.filter((k) => forms(k.value).some((f) => f.length >= MIN_MASKED && data.includes(f))).map((k) => k.name)
  return leaked.length ? { leaked: [...new Set(leaked)] } : { data }
}

// Refusing a file that would carry a key's value out of the agent's computer.
export const leakedError = (names: string[]): string =>
  L(
    `Não mostrei: o arquivo contém o valor de ${names.map(masked).join(', ')} do Cofre. Tire o valor do arquivo e mostre de novo.`,
    `I didn't show it: the file holds the value of ${names.map(masked).join(', ')} from the Cofre. Take the value out of the file and show it again.`
  )

export type Opened = { key: VaultKey; value: string }

export interface VaultDeps {
  db: Db
  secrets: Pick<Secrets, 'get' | 'set'>
  readOp?: (ref: string) => Promise<string>
  now?: () => number
  // The CLI is a separate binary. A checkout may name it explicitly; tests point it at a fake.
  cli?: { command: string; prefixArgs?: string[]; env?: Record<string, string> }
  platform?: NodeJS.Platform
  protonEnabled?: () => boolean // Settings › Agents: the on/off switch; unset: on
}

// Who is asking, as the Cofre needs it: their id, whether they're an admin, and whether there's a team at all.
export type Asker = { id: string; admin: boolean; team: boolean }

export class Vault {
  // Values already opened (an op:// reference as last read), so masking doesn't ask the keychain each time.
  private values = new Map<string, string>()
  // Metadata alone never proves a token works: a CLI check gives the card its state.
  private verifiedProton: ProtonPassState = 'not-connected'
  constructor(private deps: VaultDeps) {}

  private now(): number {
    return this.deps.now?.() ?? Date.now()
  }

  // What a person sees: the team's keys and their own.
  list(who: Pick<Asker, 'id'>): VaultKey[] {
    return this.deps.db.vaultKeys().filter((k) => !k.owner || k.owner === who.id)
  }

  private mayChange(who: Asker, k: { owner?: string }): boolean {
    return k.owner ? k.owner === who.id : who.admin
  }

  async save(who: Asker, input: VaultKeyInput): Promise<VaultKey> {
    const { db } = this.deps
    const name = input.name.trim()
    const bad = keyNameError(name)
    if (bad) throw new Error(bad)
    const before = input.id ? db.vaultKey(input.id) : undefined
    if (input.id && (!before || (before.owner && before.owner !== who.id))) throw new Error(L('Essa chave não existe mais.', 'That key no longer exists.'))
    // A member's keys are their own; an admin's are the team's unless they say "mine". Alone, there is no "mine".
    const owner = before ? before.owner : who.team && (input.mine || !who.admin) ? who.id : undefined
    if (!this.mayChange(who, { owner })) throw new Error(L('Só um admin muda as chaves do time.', 'Only an admin changes the team’s keys.'))
    const clash = db.vaultKeys().find((k) => k.name === name && (k.owner ?? '') === (owner ?? '') && k.id !== before?.id)
    if (clash) throw new Error(L(`Já existe a chave ${name}${owner ? ' entre as suas' : ''}.`, `There's already a ${name} key${owner ? ' among yours' : ''}.`))
    const value = input.value?.trim()
    const source = input.source ?? before?.source
    if (source === 'proton' && !who.admin) throw new Error(adminError()) // the connection is an admin's
    // A Proton key needs no pasted secret: the page sends a placeholder that becomes its hint. A plain
    // key that had no stored value (a Proton key changed to manual) still needs one.
    if (!value && source !== 'proton' && (!before || before.source === 'proton')) throw new Error(L('Cole o valor da chave.', 'Paste the key’s value.'))
    const protonItem = source === 'proton' ? (input.protonItem ?? before?.protonItem ?? name).trim() : undefined
    const hint = source === 'proton' ? (value?.startsWith('Proton Pass: ') ? value : protonPlaceholder(protonItem!)).slice(0, 300) : value ? keyHint(value) : (before?.hint ?? '')
    const live = new Set(db.agents().filter((a) => !a.archived && a.kind !== 'tuca').map((a) => a.id))
    const id = before?.id ?? randomUUID()
    const at = this.now()
    const key: VaultKey = {
      id,
      name,
      ...(owner ? { owner } : {}),
      agents: [...new Set(input.agents)].filter((a) => live.has(a) || before?.agents.includes(a)),
      approve: input.approve,
      hint,
      ...(source === 'proton' ? { source: 'proton' as const, protonItem: protonItem || name } : {}),
      ...(input.note?.trim() ? { note: input.note.trim().slice(0, 300) } : {}),
      createdBy: before?.createdBy ?? who.id,
      createdAt: before?.createdAt ?? at,
      updatedAt: at,
      ...(before?.usedAt ? { usedAt: before.usedAt } : {})
    }
    if (source === 'proton') {
      // No placeholder or stale value stays in the keychain: the value comes from Proton on each read.
      await this.deps.secrets.set(secretKey(id), undefined)
      this.values.delete(id)
    } else if (value) {
      await this.deps.secrets.set(secretKey(id), value)
      // Known from now on, to be masked; a 1Password reference is read only when a use asks.
      if (isOpRef(value)) this.values.delete(id)
      else this.values.set(id, value)
    }
    db.saveVaultKey(key)
    return key
  }

  async remove(who: Asker, id: string): Promise<VaultKey | undefined> {
    const k = this.deps.db.vaultKey(id)
    if (!k || (k.owner && k.owner !== who.id)) return undefined
    if (!this.mayChange(who, k)) throw new Error(L('Só um admin apaga as chaves do time.', 'Only an admin deletes the team’s keys.'))
    this.deps.db.removeVaultKey(id)
    await this.deps.secrets.set(secretKey(id), undefined)
    this.values.delete(id)
    return k
  }

  // Gives a key to an agent, or takes it back: the key's owner, or an admin for the team's.
  setAgent(who: Asker, id: string, agentId: string, on: boolean): VaultKey {
    const k = this.deps.db.vaultKey(id)
    if (!k || (k.owner && k.owner !== who.id)) throw new Error(L('Essa chave não existe mais.', 'That key no longer exists.'))
    if (!this.mayChange(who, k)) throw new Error(L('Só um admin libera as chaves do time.', 'Only an admin gives out the team’s keys.'))
    const agents = on ? [...new Set([...k.agents, agentId])] : k.agents.filter((a) => a !== agentId)
    const next = { ...k, agents, updatedAt: this.now() }
    this.deps.db.saveVaultKey(next)
    return next
  }

  // The keys an agent may use in work for this person (unset: for no one in particular, e.g. a routine
  // of the team's): the team's given to it, and that person's own given to it. A person's own key of a
  // name stands in for the team's of the same name.
  usable(agentId: string, personId?: string): VaultKey[] {
    const mine = this.deps.db.vaultKeys().filter((k) => k.agents.includes(agentId) && (!k.owner || k.owner === personId))
    return mine.filter((k) => k.owner || !mine.some((o) => o.owner && o.name === k.name))
  }

  // The named keys, for one command of this agent in work for this person, or why not.
  pick(agentId: string, names: readonly string[], personId?: string): { keys: VaultKey[] } | { error: string } {
    const usable = this.usable(agentId, personId)
    const wanted = [...new Set(names.map((n) => n.trim()).filter(Boolean))]
    const missing = wanted.filter((n) => !usable.some((k) => k.name === n))
    if (missing.length) {
      const have = usable.map((k) => k.name)
      return {
        error: L(
          `Não rodei: ${missing.join(', ')} não ${missing.length > 1 ? 'estão' : 'está'} no Cofre pra você. ${have.length ? `As chaves que você pode usar: ${have.join(', ')}.` : 'Nenhuma chave do Cofre foi liberada pra você.'} Peça a quem você atende que salve a chave no Cofre e libere pra você; nunca peça que cole a chave na conversa.`,
          `Not run: ${missing.join(', ')} ${missing.length > 1 ? "aren't" : "isn't"} in the Vault for you. ${have.length ? `The keys you may use: ${have.join(', ')}.` : 'No key in the Vault was given to you.'} Ask the person you're working for to save the key in the Vault and give it to you; never ask them to paste the key in the conversation.`
        )
      }
    }
    return { keys: wanted.map((n) => usable.find((k) => k.name === n)!) }
  }

  // A key's value: from the keychain, or read from 1Password when it's a reference.
  private async value(k: VaultKey): Promise<string> {
    const stored = await this.deps.secrets.get(secretKey(k.id))
    if (stored === undefined) throw new Error(L(`A chave ${k.name} está sem valor no Cofre: salve de novo.`, `The ${k.name} key has no value in the Vault: save it again.`))
    const value = isOpRef(stored) ? await resolveOp(stored, this.deps.readOp) : stored
    this.values.set(k.id, value)
    return value
  }

  // The values, for the command's environment. Each opened key goes in the log.
  async open(keys: readonly VaultKey[], use: Omit<VaultUse, 'id' | 'keyId' | 'name' | 'at'> & { reason?: string }): Promise<Record<string, string>> {
    const env: Record<string, string> = {}
    for (const k of keys) {
      if (k.source === 'proton') {
        const secret = await this.readProton(k, use)
        this.values.set(k.id, secret) // for masking only: never written to the store
        env[k.name] = secret
      } else env[k.name] = await this.value(k)
    }
    const at = this.now()
    for (const k of keys) this.deps.db.recordVaultUse({ ...use, id: randomUUID(), keyId: k.id, name: k.name, at })
    return env
  }

  // A team key's value by name, for a connector's variable that says cofre:NAME.
  async teamValue(name: string): Promise<string | undefined> {
    const k = this.deps.db.vaultKeys().find((x) => !x.owner && x.name === name)
    return k && this.value(k)
  }

  // What this agent's computer printed, with every value it may have had masked: the keys given to it
  // (whoever's) whose values were opened in this run of the app, so a `cat .env` or a service's log
  // shows [cofre:NAME] too.
  mask(agentId: string, text: string): string {
    return this.maskWith(text, (k) => k.agents.includes(agentId))
  }

  // Every key whose value this run of the app knows, whoever it's given to: for text that may hold any of
  // them (Settings › Traces sends what a person typed).
  maskAll(text: string): string {
    return this.maskWith(text, () => true)
  }

  // The keys given to this agent whose values are known: what mask() hides, and a shown file too.
  openedFor(agentId: string): ShownKey[] {
    return this.opened((k) => k.agents.includes(agentId))
  }

  private opened(which: (k: VaultKey) => boolean): ShownKey[] {
    return this.deps.db.vaultKeys().flatMap((k) => (which(k) && this.values.has(k.id) ? [{ name: k.name, value: this.values.get(k.id)! }] : []))
  }

  private maskWith(text: string, which: (k: VaultKey) => boolean): string {
    return maskKeys(text, this.opened(which))
  }

  // Opens (once) every key given to this agent, so mask() knows their values before its first command.
  // Not a 1Password reference: reading one asks to unlock 1Password, which only a use should do.
  warm(agentId: string): Promise<void> {
    return this.warmWhere((k) => k.agents.includes(agentId))
  }

  // The same for every key, so maskAll() knows them all.
  warmAll(): Promise<void> {
    return this.warmWhere(() => true)
  }

  private async warmWhere(which: (k: VaultKey) => boolean): Promise<void> {
    for (const k of this.deps.db.vaultKeys()) {
      if (!which(k) || this.values.has(k.id)) continue
      const stored = await this.deps.secrets.get(secretKey(k.id)).catch(() => undefined)
      if (stored !== undefined && !isOpRef(stored)) this.values.set(k.id, stored)
    }
  }

  // ---------- Proton Pass (read only, on demand) ----------

  private cli(): { command: string; prefixArgs: string[]; env: Record<string, string> } {
    const set = this.deps.cli ?? {
      command: process.env.TUCANO_PROTON_PASS_CLI || 'pass-cli',
      prefixArgs: (() => {
        try {
          const v = JSON.parse(process.env.TUCANO_PROTON_PASS_CLI_ARGS || '[]') as unknown
          return Array.isArray(v) ? v.map(String) : []
        } catch { return [] }
      })()
    }
    return { command: set.command, prefixArgs: set.prefixArgs ?? [], env: set.env ?? {} }
  }

  private async protonRaw(): Promise<ProtonRecord | undefined> {
    const raw = await this.deps.secrets.get(protonSecret).catch(() => undefined)
    if (!raw) return undefined
    try {
      return JSON.parse(raw) as ProtonRecord
    } catch {
      return undefined
    }
  }

  private async view(record?: ProtonRecord): Promise<ProtonPassConnection | undefined> {
    const r: ProtonRecord = record ?? { id: '', token: '', vault: 'Personal', field: 'password', agents: [], enabled: true, updatedAt: 0 }
    const missing = !cliInstalled(this.cli().command)
    const state: ProtonPassState = missing ? 'cli-missing' : !r.token || r.enabled === false || this.deps.protonEnabled?.() === false ? 'not-connected' : this.verifiedProton
    return {
      id: r.id,
      enabled: r.enabled !== false,
      vault: r.vault ?? 'Personal',
      field: r.field ?? 'password',
      agents: r.agents ?? [],
      hint: keyHint(r.token),
      state,
      updatedAt: r.updatedAt
    }
  }

  // The token and its grants go to the encrypted secret store as one JSON value. Nothing here returns
  // a token or puts it in a Vault key, a CSV or a log.
  async saveProton(who: { id: string; admin: boolean }, input: ProtonPassInput): Promise<ProtonPassConnection> {
    if (!who.admin) throw new Error(adminError())
    const before = await this.protonRaw()
    const token = input.token?.trim() || before?.token || ''
    if (!token) throw new Error(L('Cole o token de acesso de IA do Proton Pass.', 'Paste the Proton Pass AI access token.'))
    const record: ProtonRecord = {
      id: before?.id ?? randomUUID(),
      token,
      vault: (input.vault ?? before?.vault ?? 'Personal').trim() || 'Personal',
      field: (input.field ?? before?.field ?? 'password').trim() || 'password',
      agents: input.agents ?? before?.agents ?? [],
      enabled: input.enabled ?? before?.enabled ?? true,
      updatedAt: this.now()
    }
    await this.deps.secrets.set(protonSecret, JSON.stringify(record))
    this.verifiedProton = 'not-connected' // a new token or vault has to prove itself again
    return (await this.view(record))!
  }

  // Metadata only, for the card: no token ever leaves the core.
  async proton(): Promise<ProtonPassConnection | undefined> {
    return this.view(await this.protonRaw())
  }

  // A short check for the card's state. The token goes into the CLI's environment alone.
  async protonCheck(): Promise<ProtonPassConnection | undefined> {
    const record = await this.protonRaw()
    if (!record?.token || record.enabled === false || this.deps.protonEnabled?.() === false) {
      this.verifiedProton = 'not-connected'
      return this.view(record)
    }
    if (!cliInstalled(this.cli().command)) return this.view(record)
    try {
      await this.protonItems(record)
      this.verifiedProton = 'connected'
    } catch {
      this.verifiedProton = 'expired'
    }
    return this.view(record)
  }

  // Titles for the key editor's item picker. The token's own list is the source of truth, so a
  // hand-typed name can't grant a key the token can't read.
  async availableProtonItems(): Promise<string[]> {
    const record = await this.protonRaw()
    if (!record?.token || record.enabled === false || this.deps.protonEnabled?.() === false || !cliInstalled(this.cli().command)) throw new Error(protonNotConnected())
    return await this.protonItems(record)
  }

  // The list command gives titles only; it never asks for field values. Parse the documented `items`
  // array and keep nothing else from its output.
  private async protonItems(record: ProtonRecord, agentId = 'check'): Promise<string[]> {
    const out = await this.protonRun(record, ['item', 'list', '--vault-name', record.vault, '--output', 'json'], 'Listing Proton Pass items', agentId)
    let parsed: unknown
    try {
      parsed = JSON.parse(out)
    } catch {
      throw new Error(protonNotConnected())
    }
    const list = (parsed as { items?: unknown } | null)?.items
    if (!Array.isArray(list)) throw new Error(protonNotConnected())
    const titles = (list as unknown[])
      .map((entry: unknown) => (entry && typeof entry === 'object' && 'title' in entry ? (entry as { title?: unknown }).title : undefined))
      .filter((title): title is string => typeof title === 'string')
      .map((title) => title.trim())
      .filter(Boolean)
    return [...new Set(titles)]
  }

  private async readProton(k: VaultKey, use: { agentId: string; reason?: string }): Promise<string> {
    const record = await this.protonRaw()
    const item = k.protonItem ?? k.name
    if (!record?.token || record.enabled === false || this.deps.protonEnabled?.() === false || (record.agents.length && !record.agents.includes(use.agentId))) throw new Error(protonNotConnected())
    const available = await this.protonItems(record, use.agentId)
    if (!available.includes(item)) throw new Error(protonNotConnected())
    return await this.protonRun(record, ['item', 'view', '--vault-name', record.vault, '--item-title', item, '--field', record.field], use.reason ?? '', use.agentId)
  }

  // pass-cli takes the personal access token only on `login`. An agent's session lasts about two
  // hours, so check `info` before every command and log in again whenever there is no session. The
  // token never leaves the child's environment and the CLI output never escapes this method.
  private async protonRun(record: ProtonRecord, args: string[], reason: string, agentId: string): Promise<string> {
    try {
      await this.protonCli(record, ['info'], reason, agentId)
    } catch {
      await this.protonCli(record, ['logout', '--force'], reason, agentId).catch(() => '')
      await this.protonCli(record, ['login'], reason, agentId)
      await this.protonCli(record, ['info'], reason, agentId)
    }
    return await this.protonCli(record, args, reason, agentId)
  }

  private async protonCli(record: { id: string; token: string }, args: string[], reason: string, agentId: string): Promise<string> {
    const cli = this.cli()
    // A different token gets a different session, so a saved replacement can't inherit the old login.
    const tokenKey = createHash('sha256').update(record.token).digest('hex').slice(0, 16)
    const session = join(tmpdir(), 'tucano-proton-pass', agentId, record.id, tokenKey)
    mkdirSync(session, { recursive: true, mode: 0o700 })
    const env: Record<string, string> = {
      PATH: process.env.PATH ?? '',
      HOME: process.env.HOME ?? process.env.USERPROFILE ?? '',
      ...cli.env,
      PROTON_PASS_PERSONAL_ACCESS_TOKEN: record.token,
      PROTON_PASS_SESSION_DIR: session,
      PROTON_PASS_AGENT_REASON: reason.slice(0, 300) || 'Vault credential read'
    }
    if (this.deps.platform === 'linux') env.PROTON_PASS_KEY_PROVIDER = 'fs'
    try {
      const { stdout } = await exec(cli.command, [...cli.prefixArgs, ...args], { env, timeout: 15_000, maxBuffer: 1_000_000, windowsHide: true })
      return stdout.trim()
    } catch {
      // The CLI's own output may echo a token or a secret: only a fixed state goes out.
      throw new Error(protonNotConnected())
    }
  }

  // ---------- site logins ----------

  // What a person sees: the team's logins and their own.
  logins(who: Pick<Asker, 'id'>): VaultLogin[] {
    return this.deps.db.vaultLogins().filter((l) => !l.owner || l.owner === who.id)
  }

  // An agent gets one login per site in a drawer: giving it this one takes it off the others.
  private takeOff(l: VaultLogin, agents: readonly string[]): void {
    for (const o of this.deps.db.vaultLogins()) {
      if (o.id === l.id || o.origin !== l.origin || (o.owner ?? '') !== (l.owner ?? '') || !o.agents.some((a) => agents.includes(a))) continue
      this.deps.db.saveVaultLogin({ ...o, agents: o.agents.filter((a) => !agents.includes(a)), updatedAt: this.now() })
    }
  }

  async saveLogin(who: Asker, input: VaultLoginInput): Promise<VaultLogin> {
    const { db } = this.deps
    const origin = loginOrigin(input.site)
    if (!origin) throw new Error(L('Endereço inválido. Use o do site, como conta.exemplo.com.br (só https).', 'Invalid address. Use the site’s, like account.example.com (https only).'))
    const before = input.id ? db.vaultLogin(input.id) : undefined
    if (input.id && (!before || (before.owner && before.owner !== who.id))) throw new Error(L('Esse login não existe mais.', 'That login no longer exists.'))
    const owner = before ? before.owner : who.team && (input.mine || !who.admin) ? who.id : undefined
    if (!this.mayChange(who, { owner })) throw new Error(L('Só um admin muda os logins do time.', 'Only an admin changes the team’s logins.'))
    const typed = { username: input.username?.trim() ?? '', password: input.password ?? '' }
    let stored: Stored | undefined
    if (typed.username || typed.password) {
      const old = before && (!typed.username || !typed.password) ? await this.stored(before) : undefined
      stored = { username: typed.username || old?.username || '', password: typed.password || old?.password || '' }
      if (!stored.username || !stored.password) throw new Error(L('Falta o usuário ou a senha.', 'The username or the password is missing.'))
    } else if (!before) throw new Error(L('Falta o usuário ou a senha.', 'The username or the password is missing.'))
    const live = new Set(db.agents().filter((a) => !a.archived && a.kind !== 'tuca').map((a) => a.id))
    const at = this.now()
    const login: VaultLogin = {
      id: before?.id ?? randomUUID(),
      origin,
      username: stored ? shownUser(stored.username) : (before?.username ?? ''),
      ...(owner ? { owner } : {}),
      agents: [...new Set(input.agents)].filter((a) => live.has(a) || before?.agents.includes(a)),
      ...(input.note?.trim() ? { note: input.note.trim().slice(0, 300) } : {}),
      createdBy: before?.createdBy ?? who.id,
      createdAt: before?.createdAt ?? at,
      updatedAt: at,
      ...(before?.usedAt ? { usedAt: before.usedAt } : {})
    }
    if (stored) await this.deps.secrets.set(loginSecret(login.id), JSON.stringify(stored))
    db.saveVaultLogin(login)
    this.takeOff(login, login.agents)
    return login
  }

  async removeLogin(who: Asker, id: string): Promise<VaultLogin | undefined> {
    const l = this.deps.db.vaultLogin(id)
    if (!l || (l.owner && l.owner !== who.id)) return undefined
    if (!this.mayChange(who, l)) throw new Error(L('Só um admin apaga os logins do time.', 'Only an admin deletes the team’s logins.'))
    this.deps.db.removeVaultLogin(id)
    await this.deps.secrets.set(loginSecret(id), undefined)
    return l
  }

  setLoginAgent(who: Asker, id: string, agentId: string, on: boolean): VaultLogin {
    const l = this.deps.db.vaultLogin(id)
    if (!l || (l.owner && l.owner !== who.id)) throw new Error(L('Esse login não existe mais.', 'That login no longer exists.'))
    if (!this.mayChange(who, l)) throw new Error(L('Só um admin libera os logins do time.', 'Only an admin gives out the team’s logins.'))
    const next = { ...l, agents: on ? [...new Set([...l.agents, agentId])] : l.agents.filter((a) => a !== agentId), updatedAt: this.now() }
    this.deps.db.saveVaultLogin(next)
    if (on) this.takeOff(next, [agentId])
    return next
  }

  // The logins an agent may use in work for this person: as with keys, a person's own for a site
  // stands in for the team's.
  usableLogins(agentId: string, personId?: string): VaultLogin[] {
    const mine = this.deps.db.vaultLogins().filter((l) => l.agents.includes(agentId) && (!l.owner || l.owner === personId))
    return mine.filter((l) => l.owner || !mine.some((o) => o.owner && o.origin === l.origin))
  }

  // The sites, for the agent's prompt: never the logins themselves.
  loginSites(agentId: string, personId?: string): string[] {
    return [...new Set(this.usableLogins(agentId, personId).map((l) => l.origin))]
  }

  private async stored(l: VaultLogin): Promise<Stored | undefined> {
    const raw = await this.deps.secrets.get(loginSecret(l.id))
    return raw === undefined ? undefined : (JSON.parse(raw) as Stored)
  }

  // For navegador_login only, on the page's exact origin: the login, a 1Password reference read now,
  // and the use in the log.
  async loginFor(agentId: string, origin: string, use: Omit<VaultUse, 'id' | 'keyId' | 'name' | 'at' | 'agentId' | 'via'>): Promise<Stored | undefined> {
    const l = this.usableLogins(agentId, use.personId).find((x) => x.origin === origin)
    const v = l && (await this.stored(l))
    if (!l || !v) return undefined
    const login = { username: await resolveOp(v.username, this.deps.readOp), password: await resolveOp(v.password, this.deps.readOp) }
    this.deps.db.recordVaultUse({ ...use, id: randomUUID(), keyId: l.id, name: l.origin, agentId, via: 'login', at: this.now() })
    return login
  }

  // The logins saved on an agent's browser page before the Cofre, moved in as the team's: one per
  // site and account, given to the agents that had it. One that won't open stays where it was.
  async moveOldLogins(): Promise<number> {
    const { db, secrets } = this.deps
    let moved = 0
    for (const key of db.secretKeys(OLD_LOGIN)) {
      const rest = key.slice(OLD_LOGIN.length)
      const cut = rest.indexOf(':')
      const agentId = rest.slice(0, cut)
      const origin = rest.slice(cut + 1)
      const raw = await secrets.get(key).catch(() => undefined)
      if (cut < 1 || raw === undefined) continue
      const v = JSON.parse(raw) as Stored
      const agent = db.agent(agentId)
      const same = await this.findSame(origin, v)
      const at = this.now()
      if (same) {
        if (agent && !agent.deleted && !same.agents.includes(agentId)) db.saveVaultLogin({ ...same, agents: [...same.agents, agentId], updatedAt: at })
      } else {
        const id = randomUUID()
        await secrets.set(loginSecret(id), JSON.stringify(v))
        db.saveVaultLogin({ id, origin, username: shownUser(v.username), agents: agent && !agent.deleted ? [agentId] : [], createdAt: at, updatedAt: at })
      }
      await secrets.set(key, undefined)
      moved++
    }
    return moved
  }

  private async findSame(origin: string, v: Stored): Promise<VaultLogin | undefined> {
    for (const l of this.deps.db.vaultLogins()) {
      if (l.owner || l.origin !== origin) continue
      const s = await this.stored(l).catch(() => undefined)
      if (s && s.username === v.username && s.password === v.password) return l
    }
    return undefined
  }

  // ---------- pedir_chave's card ----------

  // What the card saves for the agent that asked (args: its { nome } or { site }): the key or login
  // pasted, in the person's own drawer or the team's when an admin says so (alone, just the Cofre); or
  // one already saved, given to it. A key already there by that name gets the new value and the agent.
  async answer(who: Asker, agentId: string, args: Record<string, unknown>, a: Omit<KeyRequestAnswer, 'id'>): Promise<{ kind: 'key'; item: VaultKey; created: boolean } | { kind: 'login'; item: VaultLogin; created: boolean }> {
    const mine = !(a.team && who.admin)
    const drawer = who.team && mine ? who.id : undefined
    const nome = typeof args['nome'] === 'string' ? args['nome'] : undefined
    const site = typeof args['site'] === 'string' ? args['site'] : undefined
    if (nome) {
      if (a.existing) {
        const k = this.list(who).find((x) => x.id === a.existing && x.name === nome)
        if (!k) throw new Error(L('Essa chave não existe mais.', 'That key no longer exists.'))
        return { kind: 'key', item: this.setAgent(who, k.id, agentId, true), created: false }
      }
      if (!a.value?.trim()) throw new Error(L('Cole o valor da chave.', 'Paste the key’s value.'))
      const same = this.list(who).find((k) => k.name === nome && k.owner === drawer)
      const item = await this.save(who, same ? { id: same.id, name: nome, value: a.value, agents: [...same.agents, agentId], approve: same.approve, ...(same.note ? { note: same.note } : {}) } : { name: nome, value: a.value, mine, agents: [agentId], approve: false })
      return { kind: 'key', item, created: !same }
    }
    if (!site) throw new Error(L('Esse pedido não diz o que falta.', "That request doesn't say what's missing."))
    if (a.existing) {
      const l = this.logins(who).find((x) => x.id === a.existing && x.origin === site)
      if (!l) throw new Error(L('Esse login não existe mais.', 'That login no longer exists.'))
      return { kind: 'login', item: this.setLoginAgent(who, l.id, agentId, true), created: false }
    }
    const item = await this.saveLogin(who, { site, username: a.username ?? '', password: a.password ?? '', mine, agents: [agentId] })
    return { kind: 'login', item, created: true }
  }
}
