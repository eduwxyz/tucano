// Red contract for issue 700: a Proton Pass Vault source that reads only on demand.
// The CLI here is a fake executable in a temporary fixture. No real token or account is used.
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { setLang } from '../src/shared/lang'
setLang('en')
import { Db } from '../src/core/db'
import { Secrets, plainCipher } from '../src/core/secrets'
import { Vault } from '../src/core/vault'
import { NEEDS } from '../src/core/policy-people'
import { settingsStructure, settingsTabStructure } from '../src/renderer/src/settings-structure'
import { protonPlaceholder } from '../src/shared/vault'
import type { Agent } from '../src/shared/types'

const TOKEN = 'pst_fake_token_only_1234567890::FAKEKEY'
const SECRET = 'FAKE_SECRET_FROM_PASS_CLI_987654'
const fingerprint = createHash('sha256').update(TOKEN).digest('hex').slice(0, 16)
const fakeCli = `
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const e = process.env
const token = e.PROTON_PASS_PERSONAL_ACCESS_TOKEN || ''
const argv = process.argv.slice(2)
const marker = path.join(e.PROTON_PASS_SESSION_DIR || '.', 'fake-session')
const seen = {
  tokenFingerprint: crypto.createHash('sha256').update(token).digest('hex').slice(0, 16),
  tokenLength: token.length,
  sessionDir: e.PROTON_PASS_SESSION_DIR || '',
  reason: e.PROTON_PASS_AGENT_REASON || '',
  keyProvider: e.PROTON_PASS_KEY_PROVIDER || '',
  argv
}
fs.appendFileSync(e.PROTON_PASS_FAKE_CALLS, JSON.stringify(seen) + '\\n')
fs.writeFileSync(e.PROTON_PASS_FAKE_OBSERVED, JSON.stringify(seen))
if (e.PROTON_PASS_FAKE_MODE === 'expired' || argv.includes('expired-item')) {
  console.error('fake: token expired')
  process.exit(2)
}
if (argv[0] === 'logout') {
  try { fs.unlinkSync(marker) } catch {}
  process.exit(0)
}
if (argv[0] === 'info') {
  if (fs.existsSync(marker) && fs.readFileSync(marker, 'utf8') === 'ok') { console.log('fake: session active'); process.exit(0) }
  console.error('fake: no session')
  process.exit(2)
}
if (argv[0] === 'login') {
  if (e.PROTON_PASS_FAKE_MODE === 'login-fail') { console.error('fake: login refused'); process.exit(2) }
  fs.writeFileSync(marker, token.length ? 'ok' : 'no token')
  process.exit(token.length ? 0 : 2)
}
if (!fs.existsSync(marker)) { console.error('fake: no session'); process.exit(2) }
if (argv[0] === 'item' && argv[1] === 'list') {
  const items = e.PROTON_PASS_FAKE_MANY === '1'
    ? [
        { title: 'DB password', folder_id: 'f1' },
        { title: 'API key', folder_id: 'f2' },
        ...Array.from({ length: 1200 }, (_, i) => ({ title: 'Bulk item ' + i, folder_id: 'f3' }))
      ]
    : [
        { title: 'DB password', folder_id: 'f1' },
        { title: 'API key', folder_id: 'f2' }
      ]
  process.stdout.write(JSON.stringify({ items, folders: [] }))
  process.exit(0)
}
if (argv[0] === 'item' && argv[1] === 'view') {
  process.stdout.write('${SECRET}')
  process.exit(0)
}
process.exit(0)
`
const agent = (id: string): Agent => ({ id, name: id, handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1000, used: 0, grants: {}, memory: 'auto', computer: true, archived: false })
const owner = { id: 'owner', admin: true, team: false }
const within = <T>(p: Promise<T>, ms = 5_000): Promise<T> => Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timed out')), ms))])

function fixture(options: { expired?: boolean; missing?: boolean; many?: boolean; loginFail?: boolean } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'tucano-proton-red-'))
  const cli = join(root, 'pass-cli-fake.js')
  const observed = join(root, 'observed.json')
  const calls = join(root, 'calls.jsonl')
  writeFileSync(calls, '')
  writeFileSync(cli, fakeCli)
  const dbPath = join(root, 'vault.db')
  const db = new Db(dbPath)
  for (const id of ['lia', 'other']) db.saveAgent(agent(id))
  const secrets = new Secrets(db, plainCipher)
  const vault = new Vault({
    db,
    secrets,
    now: () => 1000,
    platform: 'linux',
    cli: {
      command: options.missing ? join(root, 'no-pass-cli-here.exe') : process.execPath,
      prefixArgs: options.missing ? [] : [cli],
      env: { PROTON_PASS_FAKE_OBSERVED: observed, PROTON_PASS_FAKE_CALLS: calls, ...(options.expired ? { PROTON_PASS_FAKE_MODE: 'expired' } : {}), ...(options.loginFail ? { PROTON_PASS_FAKE_MODE: 'login-fail' } : {}), ...(options.many ? { PROTON_PASS_FAKE_MANY: '1' } : {}) }
    }
  })
  return { root, dbPath, db, vault, cli, observed, calls }
}

async function connectedFixture(options: { expired?: boolean; missing?: boolean; many?: boolean; loginFail?: boolean } = {}) {
  const f = fixture(options)
  await f.vault.saveProton(owner, { token: TOKEN, vault: 'Personal', agents: ['lia'] })
  await f.vault.save(owner, { name: 'PROTON_DB', value: protonPlaceholder('DB password'), source: 'proton', protonItem: 'DB password', agents: ['lia'], approve: false })
  return f
}

type CliCall = { argv: string[]; tokenFingerprint: string; tokenLength: number; sessionDir: string; reason: string }
const callList = (f: { calls: string }): CliCall[] => readFileSync(f.calls, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line) as CliCall)

describe('Proton Pass as a live read-only Vault source', () => {
  it('starts the CLI with an isolated session, the stored token, the reason and the Linux key provider', async () => {
    const f = await connectedFixture()
    const picked = f.vault.pick('lia', ['PROTON_DB'], 'owner')
    if ('error' in picked) throw new Error(picked.error)
    const env = await f.vault.open(picked.keys, { agentId: 'lia', personId: 'owner', via: 'bash', reason: 'Read DB password for invoices' })
    expect(env['PROTON_DB']).toBe(SECRET)
    const seen = JSON.parse(readFileSync(f.observed, 'utf8'))
    expect(seen.tokenFingerprint).toBe(fingerprint)
    expect(seen.tokenLength).toBe(TOKEN.length)
    expect(seen.sessionDir).toContain('lia')
    expect(seen.sessionDir).not.toContain('other')
    expect(seen.reason).toBe('Read DB password for invoices')
    expect(seen.keyProvider).toBe('fs')
    expect(seen.argv.slice(0, 2)).toEqual(['item', 'view'])
    expect(seen.argv.join(' ')).not.toContain(TOKEN)
  })

  it('returns the secret only to the caller: no fake secret in the database, files or logs', async () => {
    const f = await connectedFixture()
    const picked = f.vault.pick('lia', ['PROTON_DB'], 'owner')
    if ('error' in picked) throw new Error(picked.error)
    const errors: string[] = []
    const original = console.error
    console.error = ((...a: unknown[]) => { errors.push(a.join(' ')); original(a.join(' ')) }) as typeof console.error
    try {
      await f.vault.open(picked.keys, { agentId: 'lia', via: 'bash', reason: 'pay an invoice' })
    } finally {
      console.error = original
    }
    const stored = JSON.stringify({ keys: f.db.vaultKeys(), secrets: f.db.secretKeys('').map((k) => f.db.getSecret(k)) })
    expect(stored).not.toContain(SECRET)
    expect(JSON.stringify(f.db.vaultUses())).not.toContain(SECRET)
    expect(JSON.stringify(errors)).not.toContain(SECRET)
    expect(JSON.stringify(errors)).not.toContain(TOKEN)
    for (const name of ['observed.json', 'vault.db']) expect(readFileSync(join(f.root, name), 'utf8')).not.toContain(SECRET)
    expect(existsSync(join(f.root, 'credentials.csv'))).toBe(false)
  })

  it('missing CLI and expired token both give the disconnected state without a hang or a stored secret', async () => {
    for (const options of [{ missing: true }, { expired: true }]) {
      const f = await connectedFixture(options)
      const picked = f.vault.pick('lia', ['PROTON_DB'], 'owner')
      if ('error' in picked) throw new Error(picked.error)
      let message = ''
      try {
        await within(f.vault.open(picked.keys, { agentId: 'lia', via: 'bash', reason: 'pay an invoice' }))
      } catch (e) {
        message = e instanceof Error ? e.message : String(e)
      }
      expect(message).toContain('Proton Pass not connected')
      expect(message).not.toContain(TOKEN)
      expect(JSON.stringify(f.db.secretKeys('').map((k) => f.db.getSecret(k)))).not.toContain(SECRET)
    }
  })

  it('an entry without a Vault grant cannot ask for a Proton Pass item', async () => {
    const f = await connectedFixture()
    const picked = f.vault.pick('other', ['PROTON_DB'], 'owner')
    expect('error' in picked).toBe(true)
    expect(existsSync(f.observed)).toBe(false)
    expect(f.db.vaultUses()).toEqual([])
  })
})

describe('the Proton Pass settings card', () => {
  it('sits last under Agents, after Browser, when the feature is available', () => {
    const access = { admin: true, owner: true, team: true, servers: true, protonPass: true } as never
    const ids = settingsTabStructure('agentes', settingsStructure(access)).map((s) => s.id)
    expect(ids.slice(-2)).toEqual(['agents-browser', 'agents-proton-pass'])
    expect(ids.indexOf('agents-proton-pass')).toBeGreaterThan(ids.indexOf('agents-browser'))
  })
})

describe('the Proton Pass connection shape', () => {
  it('leaves the dead single-item field out of saved connection metadata', async () => {
    const f = await connectedFixture()
    const saved = await f.vault.saveProton(owner, { token: TOKEN, vault: 'Personal', agents: ['lia'] })
    expect(saved).not.toHaveProperty('item')
    expect(Object.keys(saved)).toEqual(expect.arrayContaining(['field', 'vault', 'agents']))
    const shown = await f.vault.proton()
    expect(shown).not.toHaveProperty('item')
    expect(shown).not.toHaveProperty('availableItems')
    expect(shown?.field).toBe('password')
  })

  it('reads a title from protonItem and from a Vault key name', async () => {
    const f = await connectedFixture()
    await f.vault.save(owner, { name: 'API_KEY', value: 'pass://placeholder', source: 'proton', protonItem: 'API key', agents: ['lia'], approve: false })
    for (const [key, title] of [['PROTON_DB', 'DB password'], ['API_KEY', 'API key']] as const) {
      const picked = f.vault.pick('lia', [key], 'owner')
      if ('error' in picked) throw new Error(picked.error)
      await f.vault.open(picked.keys, { agentId: 'lia', via: 'bash', reason: `Read ${title}` })
      const seen = JSON.parse(readFileSync(f.observed, 'utf8'))
      expect(seen.argv).toEqual(expect.arrayContaining(['item', 'view', '--item-title', title, '--field', 'password']))
      expect(seen.argv.join(' ')).not.toContain(TOKEN)
    }
  })

  it('refuses a title the CLI does not list before viewing it', async () => {
    const f = await connectedFixture()
    await f.vault.save(owner, { name: 'BLOCKED', value: 'pass://placeholder', source: 'proton', protonItem: 'Not granted', agents: ['lia'], approve: false })
    const picked = f.vault.pick('lia', ['BLOCKED'], 'owner')
    if ('error' in picked) throw new Error(picked.error)
    await expect(within(f.vault.open(picked.keys, { agentId: 'lia', via: 'bash', reason: 'read blocked item' }))).rejects.toThrow(/Proton Pass not connected/)
    const seen = JSON.parse(readFileSync(f.observed, 'utf8'))
    expect(seen.argv.slice(0, 4)).toEqual(['item', 'list', '--vault-name', 'Personal'])
    expect(seen.argv.includes('view')).toBe(false)
  })

  it('keeps the token and the read secret out of connection metadata and pages', async () => {
    const f = await connectedFixture()
    const connection = await f.vault.proton()
    const shown = JSON.stringify(connection)
    expect(shown).not.toContain(TOKEN)
    expect(shown).not.toContain(SECRET)
    expect(shown).not.toContain('"item"')
    expect(shown).not.toContain('"items"')
    const picked = f.vault.pick('lia', ['PROTON_DB'], 'owner')
    if ('error' in picked) throw new Error(picked.error)
    await f.vault.open(picked.keys, { agentId: 'lia', via: 'bash', reason: 'read for proof' })
    const stored = JSON.stringify({ keys: f.db.vaultKeys(), uses: f.db.vaultUses(), secrets: f.db.secretKeys('').map((k) => f.db.getSecret(k)) })
    expect(stored).not.toContain(SECRET)
    expect(f.db.vaultKeys().every((k) => !JSON.stringify(k).includes(TOKEN))).toBe(true)
  })
})

it('reopens a database rewound past the removed Proton column migration', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'tucano-proton-migration-')), 'test.db')
  const fresh = new Db(file)
  fresh.close()
  const raw = new DatabaseSync(file)
  const version = (raw.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
  const columns = (raw.prepare('PRAGMA table_info(vault_keys)').all() as { name: string }[]).map((c) => c.name)
  expect(columns).toContain('source')
  expect(columns).toContain('proton_item')
  raw.exec(`PRAGMA user_version = ${version - 1}`)
  raw.close()
  expect(() => {
    const reopened = new Db(file)
    reopened.close()
  }).not.toThrow()
  const after = new DatabaseSync(file)
  const afterColumns = (after.prepare('PRAGMA table_info(vault_keys)').all() as { name: string }[]).map((c) => c.name)
  expect(afterColumns).toContain('source')
  expect(afterColumns).toContain('proton_item')
  expect((after.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBe(version)
  after.close()
})

describe('CLI-provided Proton Pass items', () => {
  it('asks the CLI for item titles on a connection check', async () => {
    const f = await connectedFixture()
    const connection = await f.vault.protonCheck()
    const seen = JSON.parse(readFileSync(f.observed, 'utf8'))
    expect(seen.argv).toEqual(['item', 'list', '--vault-name', 'Personal', '--output', 'json'])
    expect(connection).not.toHaveProperty('availableItems')
    expect(JSON.stringify(connection)).not.toContain('DB password')
    expect(JSON.stringify(connection)).not.toContain('API key')
    expect(seen.argv.some((a: unknown) => /^--show/.test(String(a)))).toBe(false)
  })

  it('reads a Vault key whose title is in the CLI list and refuses one that is gone', async () => {
    const f = await connectedFixture()
    await f.vault.save(owner, { name: 'API_KEY', value: 'pass://placeholder', source: 'proton', protonItem: 'API key', agents: ['lia'], approve: false })
    const ok = f.vault.pick('lia', ['API_KEY'], 'owner')
    if ('error' in ok) throw new Error(ok.error)
    const env = await f.vault.open(ok.keys, { agentId: 'lia', via: 'bash', reason: 'read an available item' })
    expect(env.API_KEY).toBe(SECRET)
    const seen = JSON.parse(readFileSync(f.observed, 'utf8'))
    expect(seen.argv).toEqual(expect.arrayContaining(['item', 'view', '--item-title', 'API key', '--field', 'password']))
    expect(seen.argv.some((a: unknown) => /^--show/.test(String(a)))).toBe(false)
    await f.vault.save(owner, { name: 'OLD', value: 'pass://placeholder', source: 'proton', protonItem: 'Old title', agents: ['lia'], approve: false })
    const blocked = f.vault.pick('lia', ['OLD'], 'owner')
    if ('error' in blocked) throw new Error(blocked.error)
    await expect(within(f.vault.open(blocked.keys, { agentId: 'lia', via: 'bash', reason: 'read a missing item' }))).rejects.toThrow(/Proton Pass not connected/)
  })

  it('does not persist a saved item list and never asks the CLI for hidden fields', async () => {
    const f = await connectedFixture()
    const raw = f.db.secretKeys('').map((k) => f.db.getSecret(k)).join('')
    expect(raw).not.toContain('"items"')
    await f.vault.protonCheck()
    const seen = JSON.parse(readFileSync(f.observed, 'utf8'))
    expect(seen.argv).toEqual(['item', 'list', '--vault-name', 'Personal', '--output', 'json'])
    expect(seen.argv.some((a: unknown) => /^--show/.test(String(a)))).toBe(false)
  })
})

describe('hidden CLI item validation', () => {
  it('checks a large CLI item list without exposing titles in connection metadata', async () => {
    const f = await connectedFixture({ many: true })
    const connection = await f.vault.protonCheck()
    const seen = JSON.parse(readFileSync(f.observed, 'utf8'))
    expect(seen.argv).toEqual(['item', 'list', '--vault-name', 'Personal', '--output', 'json'])
    expect(seen.itemsCount).toBeUndefined()
    expect(connection).not.toHaveProperty('availableItems')
    expect(JSON.stringify(connection)).not.toContain('Bulk item')
    expect(seen.argv.some((a: unknown) => /^--show/.test(String(a)))).toBe(false)
  })

  it('still refuses a title no longer returned by the CLI', async () => {
    const f = await connectedFixture()
    await f.vault.save(owner, { name: 'OLD', value: 'pass://placeholder', source: 'proton', protonItem: 'Gone title', agents: ['lia'], approve: false })
    const picked = f.vault.pick('lia', ['OLD'], 'owner')
    if ('error' in picked) throw new Error(picked.error)
    await expect(within(f.vault.open(picked.keys, { agentId: 'lia', via: 'bash', reason: 'read a removed item' }))).rejects.toThrow(/Proton Pass not connected/)
    const seen = JSON.parse(readFileSync(f.observed, 'utf8'))
    expect(seen.argv.slice(0, 4)).toEqual(['item', 'list', '--vault-name', 'Personal'])
    expect(seen.argv.includes('view')).toBe(false)
  })
})

describe('the pass-cli session', () => {
  it('logs in before the first read and keeps the token only in the child environment', async () => {
    const f = await connectedFixture()
    const picked = f.vault.pick('lia', ['PROTON_DB'], 'owner')
    if ('error' in picked) throw new Error(picked.error)
    const env = await f.vault.open(picked.keys, { agentId: 'lia', personId: 'owner', via: 'bash', reason: 'Read DB password for invoices' })
    expect(env.PROTON_DB).toBe(SECRET)
    const calls = callList(f)
    expect(calls.map((c) => c.argv[0])).toEqual(['info', 'logout', 'login', 'info', 'item', 'info', 'item'])
    const login = calls.find((c) => c.argv[0] === 'login')!
    expect(login.tokenFingerprint).toBe(fingerprint)
    expect(login.tokenLength).toBe(TOKEN.length)
    const view = calls.find((c) => c.argv[1] === 'view')!
    expect(view.reason).toBe('Read DB password for invoices')
    expect(view.argv).toEqual(expect.arrayContaining(['item', 'view', '--item-title', 'DB password', '--field', 'password']))
    expect(JSON.stringify(calls)).not.toContain(TOKEN)
    expect(JSON.stringify(calls)).not.toContain(SECRET)
  })

  it('reuses a live session, then logs in again after it expires', async () => {
    const f = await connectedFixture()
    const picked = f.vault.pick('lia', ['PROTON_DB'], 'owner')
    if ('error' in picked) throw new Error(picked.error)
    await f.vault.open(picked.keys, { agentId: 'lia', via: 'bash', reason: 'first read' })
    expect(callList(f).some((c) => c.argv[0] === 'login')).toBe(true)
    const firstCount = callList(f).length
    await f.vault.open(picked.keys, { agentId: 'lia', via: 'bash', reason: 'second read' })
    expect(callList(f).length - firstCount).toBe(4) // info, item list, info, item view
    expect(callList(f).slice(firstCount).some((c) => c.argv[0] === 'login')).toBe(false)
    const marker = join(callList(f)[0]!.sessionDir, 'fake-session')
    writeFileSync(marker, 'expired')
    const afterSecond = callList(f).length
    await f.vault.protonCheck()
    const next = callList(f).slice(afterSecond)
    expect(next.map((c) => c.argv[0])).toEqual(['info', 'logout', 'login', 'info', 'item'])
  })

  it('never yields a value when login fails', async () => {
    const f = await connectedFixture({ loginFail: true })
    const picked = f.vault.pick('lia', ['PROTON_DB'], 'owner')
    if ('error' in picked) throw new Error(picked.error)
    await expect(within(f.vault.open(picked.keys, { agentId: 'lia', via: 'bash', reason: 'read a blocked item' }))).rejects.toThrow(/Proton Pass not connected/)
    const calls = callList(f)
    expect(calls.some((c) => c.argv[0] === 'login')).toBe(true)
    expect(calls.some((c) => c.argv[1] === 'view')).toBe(false)
    expect(f.db.vaultUses()).toEqual([])
    expect(JSON.stringify(f.db.secretKeys('').map((k) => f.db.getSecret(k)))).not.toContain(SECRET)
  })
})

describe('the connection card', () => {
  it('does not call a bare pass-cli installed or trust a saved token without a check', async () => {
    const f = fixture({ missing: true })
    const before = await f.vault.proton()
    expect(before?.state).toBe('cli-missing')
    await f.vault.saveProton(owner, { token: TOKEN, vault: 'Personal', agents: ['lia'] })
    expect((await f.vault.proton())?.state).not.toBe('connected')
    expect((await f.vault.protonCheck())?.state).toBe('cli-missing')
  })

  it('finds a bare command on PATH and separates a refused token from a missing CLI', async () => {
    const previous = process.env.PATH
    try {
      process.env.PATH = dirname(process.execPath)
      const f = fixture()
      await f.vault.saveProton(owner, { token: TOKEN, vault: 'Personal', agents: ['lia'] })
      expect((await f.vault.proton())?.state).not.toBe('cli-missing')
      expect((await f.vault.protonCheck())?.state).toBe('connected')
      const bad = fixture({ loginFail: true })
      await bad.vault.saveProton(owner, { token: TOKEN, vault: 'Personal', agents: ['lia'] })
      expect((await bad.vault.protonCheck())?.state).toBe('expired')
    } finally {
      if (previous === undefined) delete process.env.PATH
      else process.env.PATH = previous
    }
  })

  it('gives the key editor the token’s titles without putting them in connection metadata', async () => {
    const f = await connectedFixture()
    expect(await f.vault.availableProtonItems()).toEqual(['DB password', 'API key'])
    expect(JSON.stringify(await f.vault.protonCheck())).not.toContain('DB password')
    expect(JSON.stringify(f.db.secretKeys('').map((k) => f.db.getSecret(k)))).not.toContain('DB password')
  })
})

describe('the Proton connection RPC', () => {
  it('is admin-only at the door', () => {
    for (const method of ['protonPass', 'saveProtonPass', 'checkProtonPass', 'protonPassItems'] as const) expect(NEEDS[method]).toBe('admin')
  })

  it('refuses a member at the save path', async () => {
    const f = fixture()
    const member = { id: 'member', admin: false, team: true }
    await expect(f.vault.saveProton(member, { token: TOKEN, vault: 'Personal', agents: ['lia'] })).rejects.toThrow(/Only an admin/)
    await expect(f.vault.save(member, { name: 'PROTON_DB', value: protonPlaceholder('DB password'), source: 'proton', protonItem: 'DB password', agents: ['lia'], approve: false })).rejects.toThrow(/Only an admin/)
    expect(f.db.secretKeys('')).toEqual([])
    expect(f.db.vaultKeys()).toEqual([])
  })
})

describe('a Proton-backed Vault key', () => {
  it('keeps the placeholder as its hint, stores no value, and is read through the CLI', async () => {
    const f = await connectedFixture()
    const stored = f.db.vaultKey(f.db.vaultKeys().find((k) => k.name === 'PROTON_DB')!.id)!
    expect(stored.hint).toBe(protonPlaceholder('DB password'))
    expect(stored.source).toBe('proton')
    expect(stored.protonItem).toBe('DB password')
    expect(f.db.secretKeys('').map((k) => f.db.getSecret(k)).join('')).not.toContain(SECRET)
    const picked = f.vault.pick('lia', ['PROTON_DB'], 'owner')
    if ('error' in picked) throw new Error(picked.error)
    expect((await f.vault.open(picked.keys, { agentId: 'lia', via: 'bash', reason: 'use the placeholder key' })).PROTON_DB).toBe(SECRET)
  })

  it('keeps its source when another page saves the same key without it', async () => {
    const f = await connectedFixture()
    const key = f.db.vaultKeys().find((k) => k.name === 'PROTON_DB')!
    await f.vault.save(owner, { id: key.id, name: key.name, agents: key.agents, approve: key.approve })
    const after = f.db.vaultKey(key.id)!
    expect(after.source).toBe('proton')
    expect(after.protonItem).toBe('DB password')
  })

  it('requires a value when a Proton key is changed to a plain one', async () => {
    const f = await connectedFixture()
    const key = f.db.vaultKeys().find((k) => k.name === 'PROTON_DB')!
    await expect(f.vault.save(owner, { id: key.id, name: key.name, source: 'keychain', agents: key.agents, approve: false })).rejects.toThrow(/Paste the key/)
  })
})
