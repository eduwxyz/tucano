// Red contract for issue 700: a Proton Pass Vault source that reads only on demand.
// The CLI here is a fake executable in a temporary fixture. No real token or account is used.
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { setLang } from '../src/shared/lang'
setLang('en')
import { Db } from '../src/core/db'
import { Secrets, plainCipher } from '../src/core/secrets'
import { Vault } from '../src/core/vault'
import { settingsStructure, settingsTabStructure } from '../src/renderer/src/settings-structure'
import type { Agent } from '../src/shared/types'

const TOKEN = 'pst_fake_token_only_1234567890::FAKEKEY'
const SECRET = 'FAKE_SECRET_FROM_PASS_CLI_987654'
const fingerprint = createHash('sha256').update(TOKEN).digest('hex').slice(0, 16)
const fakeCli = `
const fs = require('node:fs')
const crypto = require('node:crypto')
const e = process.env
const token = e.PROTON_PASS_PERSONAL_ACCESS_TOKEN || ''
fs.writeFileSync(e.PROTON_PASS_FAKE_OBSERVED, JSON.stringify({
  tokenFingerprint: crypto.createHash('sha256').update(token).digest('hex').slice(0, 16),
  tokenLength: token.length,
  sessionDir: e.PROTON_PASS_SESSION_DIR || '',
  reason: e.PROTON_PASS_AGENT_REASON || '',
  keyProvider: e.PROTON_PASS_KEY_PROVIDER || '',
  argv: process.argv.slice(2)
}))
if (e.PROTON_PASS_FAKE_MODE === 'expired' || process.argv.includes('expired-item')) {
  console.error('fake: token expired')
  process.exit(2)
}
process.stdout.write('${SECRET}')
`
const agent = (id: string): Agent => ({ id, name: id, handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1000, used: 0, grants: {}, memory: 'auto', computer: true, archived: false })
const owner = { id: 'owner', admin: true, team: false }
const within = <T>(p: Promise<T>, ms = 5_000): Promise<T> => Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timed out')), ms))])

function fixture(options: { expired?: boolean; missing?: boolean } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'tucano-proton-red-'))
  const cli = join(root, 'pass-cli-fake.js')
  const observed = join(root, 'observed.json')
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
      env: { PROTON_PASS_FAKE_OBSERVED: observed, ...(options.expired ? { PROTON_PASS_FAKE_MODE: 'expired' } : {}) }
    }
  })
  return { root, dbPath, db, vault, cli, observed }
}

async function connectedFixture(options: { expired?: boolean; missing?: boolean } = {}) {
  const f = fixture(options)
  await f.vault.saveProton(owner, { token: TOKEN, vault: 'Personal', items: ['DB password'], agents: ['lia'] })
  await f.vault.save(owner, { name: 'PROTON_DB', value: 'pass://placeholder', source: 'proton', protonItem: 'DB password', agents: ['lia'], approve: false })
  return f
}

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
  it('sits above Browser Extensions when the feature is available', () => {
    const access = { admin: true, owner: true, team: true, servers: true, protonPass: true } as never
    const ids = settingsTabStructure('agentes', settingsStructure(access)).map((s) => s.id)
    expect(ids).toContain('agents-proton-pass')
    expect(ids.indexOf('agents-proton-pass')).toBeLessThan(ids.indexOf('agents-browser'))
  })
})

describe('the Proton Pass connection shape', () => {
  it('leaves the dead single-item field out of saved connection metadata', async () => {
    const f = await connectedFixture()
    const saved = await f.vault.saveProton(owner, { token: TOKEN, vault: 'Personal', items: ['DB password'], agents: ['lia'] })
    expect(saved).not.toHaveProperty('item')
    expect(Object.keys(saved)).toEqual(expect.arrayContaining(['field', 'items']))
    const shown = await f.vault.proton()
    expect(shown).not.toHaveProperty('item')
    expect(shown?.items).toEqual(['DB password'])
    expect(shown?.field).toBe('password')
  })

  it('reads a title from protonItem and from a Vault key name', async () => {
    const f = await connectedFixture()
    await f.vault.saveProton(owner, { token: TOKEN, vault: 'Personal', items: ['DB password', 'API_KEY'], agents: ['lia'] })
    await f.vault.save(owner, { name: 'API_KEY', value: 'pass://placeholder', source: 'proton', agents: ['lia'], approve: false })
    for (const [key, title] of [['PROTON_DB', 'DB password'], ['API_KEY', 'API_KEY']] as const) {
      const picked = f.vault.pick('lia', [key], 'owner')
      if ('error' in picked) throw new Error(picked.error)
      await f.vault.open(picked.keys, { agentId: 'lia', via: 'bash', reason: `Read ${title}` })
      const seen = JSON.parse(readFileSync(f.observed, 'utf8'))
      expect(seen.argv).toEqual(expect.arrayContaining(['item', 'view', '--item-title', title, '--field', 'password']))
      expect(seen.argv.join(' ')).not.toContain(TOKEN)
    }
  })

  it('refuses a title outside the allowed items before starting the CLI', async () => {
    const f = await connectedFixture()
    await f.vault.save(owner, { name: 'BLOCKED', value: 'pass://placeholder', source: 'proton', protonItem: 'Not granted', agents: ['lia'], approve: false })
    const picked = f.vault.pick('lia', ['BLOCKED'], 'owner')
    if ('error' in picked) throw new Error(picked.error)
    await expect(within(f.vault.open(picked.keys, { agentId: 'lia', via: 'bash', reason: 'read blocked item' }))).rejects.toThrow(/Proton Pass not connected/)
    expect(existsSync(f.observed)).toBe(false)
  })

  it('keeps the token and the read secret out of connection metadata and pages', async () => {
    const f = await connectedFixture()
    const connection = await f.vault.proton()
    const shown = JSON.stringify(connection)
    expect(shown).not.toContain(TOKEN)
    expect(shown).not.toContain(SECRET)
    expect(shown).not.toContain('"item"')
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
