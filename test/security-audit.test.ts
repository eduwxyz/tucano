// The findings of #1280, each by what someone could do with it.
import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import type { Duplex } from 'node:stream'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Agent, Approval, Person } from '../src/shared/types'
import { Db } from '../src/core/db'
import { People } from '../src/core/people'
import { plainCipher, Secrets } from '../src/core/secrets'
import { Vault } from '../src/core/vault'
import { Wiki } from '../src/core/wiki'
import { checkZip } from '../src/core/wiki-extract'
import { NetLinePort } from '../src/server/net-link-http'
import { theirCookies, withoutOurCookies } from '../src/server/preview'
import { shellActions } from '../src/shared/actions'

const agent = (id: string, extra: Partial<Agent> = {}): Agent => ({ id, name: id, handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, ...extra })

describe('a command is read through what runs it', () => {
  it.each([
    'sudo --user lia git push', 'sudo -nu lia git push', 'sudo -- git push', 'env -S "git push"', 'env -i -- git push', 'env -uSSH_KEY git push',
    'timeout --signal KILL 30 git push', 'setsid -w git push', 'su - lia -c "git push"', 'su --command="git push" lia', 'bash -c -- "git push"',
    'find . -exec sh -c "git push" \;', 'echo x | xargs --max-lines git push', 'echo x | xargs --max-args 1 git push', 'stdbuf -oL git push',
    'flock /tmp/l git push', `flock /tmp/l -c 'git push'`, 'taskset 1 git push', `watch 'git push'`, 'script -qc "git push" /dev/null'
  ])('%s', (command) => expect(shellActions(command)).toEqual(['push']))

  it('and one that changes nothing asks nothing', () => {
    for (const c of ['find . -name "*.js" -exec grep -l x {} +', 'timeout 30 npm test', 'sudo -u lia ls', 'env -i node a.js', 'watch ls', 'su', 'command -v git']) expect(shellActions(c), c).toEqual([])
  })
})

describe('an approval on a lent computer', () => {
  const office = (): { people: People; who: Record<string, Person>; on: (connectorId: string, conversationId: string) => Approval } => {
    const db = new Db(':memory:')
    const people = new People(db)
    db.addPerson({ id: 'adm', name: 'Adm', role: 'admin', about: '' })
    for (const id of ['carl', 'bia']) db.addPerson({ id, name: id, role: 'member', about: '' })
    db.saveAgent(agent('a1', { owner: 'bia' }))
    db.createConversation({ id: 'dm', kind: 'dm', name: 'a1', members: ['a1'], owner: 'carl' })
    db.saveConnector({ id: 'carls', name: 'C', kind: 'remote', url: 'tucano-node://mac?owner=carl', auth: 'none' })
    db.saveConnector({ id: 'owners', name: 'O', kind: 'remote', url: 'tucano-node://mac', auth: 'none' })
    const who = { owner: db.person(db.ownerId())!, adm: db.person('adm')!, carl: db.person('carl')!, bia: db.person('bia')! }
    return { people, who, on: (connectorId, conversationId) => ({ id: 'x', hash: 'x', agentId: 'a1', conversationId, messageId: 'm', connectorId, connectorName: 'C', tool: 'node_bash', args: { command: 'cat secret' }, why: '', highRisk: false, state: 'pending', createdAt: 1, expiresAt: 2, requestedBy: 'carl' }) as Approval }
  }

  it('asked in a DM is its person’s: not the admin’s nor the agent’s person’s', () => {
    const { people, who, on } = office()
    const a = on('carls', 'dm')
    expect(Object.entries(who).filter(([, p]) => people.canSeeApproval(p, a)).map(([id]) => id)).toEqual(['carl'])
    expect(Object.entries(who).filter(([, p]) => people.canDecide(p, a)).map(([id]) => id)).toEqual(['carl'])
  })

  it('on a computer that names nobody is the owner’s to allow, as it always was', () => {
    const { people, who, on } = office()
    expect(Object.entries(who).filter(([, p]) => people.canDecide(p, on('owners', 'dm'))).map(([id]) => id)).toEqual(['owner'])
  })

  it('of an agent its person no longer sees isn’t theirs', () => {
    const db = new Db(':memory:')
    const people = new People(db)
    db.addPerson({ id: 'bia', name: 'bia', role: 'member', about: '' })
    db.saveAgent(agent('a1', { owner: 'bia' }))
    db.saveAgent(agent('a2'))
    db.createConversation({ id: 'c', kind: 'dm', name: 'a1', members: ['a1'], owner: db.ownerId() })
    const a = { agentId: 'a1', conversationId: 'c', connectorId: 'x', tool: 't', args: {} } as unknown as Approval
    expect(people.canDecide(db.person('bia')!, a)).toBe(true)
    db.setPersonAccess('bia', { mode: 'picked', sectors: [], agents: ['a2'], channels: [] } as never)
    expect(people.canDecide(db.person('bia')!, a)).toBe(false)
    expect(people.canSeeApproval(db.person('bia')!, a)).toBe(false)
  })
})

it('only the owner keeps a 1Password reference: it is read with the owner’s 1Password', async () => {
  const db = new Db(':memory:')
  const vault = new Vault({ db, secrets: new Secrets(db, plainCipher), readOp: async () => 'the secret' })
  const member = { id: 'bia', admin: false, owner: false, team: true }
  await expect(vault.save(member, { name: 'KEY', value: 'op://Private/Bank/password', agents: [], owner: 'bia' } as never)).rejects.toThrow()
  await expect(vault.saveLogin(member, { site: 'https://a.com', username: 'x', password: ' op://Private/Bank/password', agents: [], owner: 'bia' } as never)).rejects.toThrow()
  await vault.save(member, { name: 'KEY', value: 'plain', agents: [], owner: 'bia' } as never)
  await vault.save({ id: db.ownerId(), admin: true, owner: true, team: true }, { name: 'MINE', value: 'op://Private/Bank/password', agents: [] } as never)
  expect(db.vaultKeys().map((k) => k.name).sort()).toEqual(['KEY', 'MINE'])
})

it('the wiki follows no link out of the folder brought in', () => {
  const root = mkdtempSync(join(tmpdir(), 'wiki-links-'))
  const from = join(root, 'vault')
  mkdirSync(join(from, 'notes'), { recursive: true })
  mkdirSync(join(root, 'home'))
  writeFileSync(join(root, 'home', 'id.md'), 'THE SECRET')
  writeFileSync(join(from, 'notes', 'a.md'), '# a')
  try {
    symlinkSync(join(root, 'home', 'id.md'), join(from, 'innocent.md'))
    symlinkSync(join(root, 'home'), join(from, 'folder'))
  } catch {
    return // a Windows that makes no links has none to follow
  }
  const w = new Wiki({ dir: join(root, 'wiki'), indexPath: join(root, 'wiki.db') })
  w.init(false)
  expect(w.importVault(from, 'Ana').pages).toBe(1)
  expect(existsSync(join(w.dir, 'pages', 'innocent.md')) || existsSync(join(w.dir, 'innocent.md'))).toBe(false)
  expect(readFileSync(join(from, 'innocent.md'), 'utf8')).toBe('THE SECRET') // the vault itself stays as it was
})

describe('a computer’s line to the server', () => {
  const line = (): { port: NetLinePort; feed: (op: number, last: boolean, text?: string) => void; got: string[]; ended: () => boolean } => {
    let over = false
    const socket = Object.assign(new EventEmitter(), { write: () => true, end: () => {}, destroy: () => void (over = true) })
    const port = new NetLinePort(socket as unknown as Duplex, Buffer.alloc(0))
    const got: string[] = []
    port.on('message', (m: { data: Buffer }) => got.push(m.data.toString()))
    return { port, got, ended: () => over, feed: (op, last, text = '') => void socket.emit('data', Buffer.concat([Buffer.from([(last ? 0x80 : 0) | op, 0x80 | text.length, 0, 0, 0, 0]), Buffer.from(text)])) }
  }

  it('takes a message in parts', () => {
    const l = line()
    l.feed(2, false, 'ab')
    l.feed(0, false)
    l.feed(0, true, 'cd')
    l.feed(2, true, 'ef')
    expect(l.got).toEqual(['abcd', 'ef'])
    expect(l.ended()).toBe(false)
  })

  it('ends one of empty parts without end, and one out of order', () => {
    const l = line()
    l.feed(2, false)
    for (let i = 0; i < 2000 && !l.ended(); i++) l.feed(0, false)
    expect(l.ended()).toBe(true)
    const m = line()
    m.feed(0, true, 'x')
    expect(m.ended()).toBe(true)
  })
})

it('a page an agent serves gets none of our cookies, and sets none', () => {
  expect(withoutOurCookies('a=1; tucano=k; tucano_estado=s; tucano_preview=p')).toBe('a=1')
  expect(theirCookies(['tucano_estado=x; Path=/', 'b=2'])).toEqual(['b=2'])
})

it('a file that isn’t a whole .zip is refused, and called that', () => {
  for (const data of [Buffer.from('not a zip at all, just some text here'), Buffer.concat([Buffer.from('504b0506', 'hex'), Buffer.alloc(18)])]) expect(() => checkZip(data)).toThrow(/corrompido|corrupted/)
})
