// A computer lent to a server is known by its device key too: one whose app lost its data (and with it its id) comes
// back as the connector it was, with everything given to it. And never as someone else's, or as another computer.
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { McpError } from '@modelcontextprotocol/sdk/types.js'
import { ConnectorManager } from '../src/core/connectors'
import { Db } from '../src/core/db'
import { textResult } from '../src/core/gateway'
import { awayText, isAway, othersConnected } from '../src/core/node-away'
import { NODE_DEVICE_FILE, nodeDevice } from '../src/core/node-device'
import { events, NodeLinks, type LinkPort } from '../src/core/node-link'
import { NODE_BASH, NodeServer } from '../src/core/node-server'
import { People } from '../src/core/people'
import { machineMark } from '../src/core/platform'
import { plainCipher, Secrets } from '../src/core/secrets'
import { NODE_LINK_HEADER, NODE_LINK_PATH, nodeOf, nodeUrl } from '../src/shared/node-link'
import type { Agent, Connector, Person } from '../src/shared/types'
import { lend, until, type Lent } from './helpers/node-link'

let dir: string
let db: Db
let connectors: ConnectorManager
let lent: Lent[]
const agent = (p: Partial<Agent> = {}): Agent => ({ id: 'lia', name: 'Lia', handle: 'lia', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, ...p })

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'same-computer-'))
  db = new Db(join(dir, 'server.db'))
  connectors = new ConnectorManager({ db, secrets: new Secrets(db, plainCipher), emit: () => {}, openUrl: () => {}, oauthCallbackUrl: () => 'http://127.0.0.1:1/cb' })
  lent = []
  db.addPerson({ id: 'maria', name: 'Maria', role: 'member', about: '' })
  db.addPerson({ id: 'joao', name: 'João', role: 'member', about: '' })
})
afterEach(async () => {
  await connectors.closeAll()
  for (const l of lent) await l.stop()
  db.close()
})

// A computer whose commands say which one ran them.
const machine = (says: string): NodeServer => new NodeServer({ cwd: () => dir, call: async () => ({ result: textResult(`on ${says}`) }) } as never, {})
const KEYS = { 'maria-key': { person: 'maria' }, 'maria-other-key': { person: 'maria' }, 'joao-key': { person: 'joao' }, token: {} }
const call = async (o: { token: string; device: string; says?: string; name?: string }): Promise<Lent> => {
  const l = await lend({ node: machine(o.says ?? o.device), db, connectors, keys: KEYS, token: o.token, device: o.device, name: o.name ?? 'MacBook' })
  lent.push(l)
  await until(() => !!l.id() && connectors.get(l.id()!)?.status === 'connected')
  return l
}
const away = async (l: Lent): Promise<void> => {
  const id = l.id()!
  await l.stop()
  await until(() => connectors.get(id)?.status === 'disconnected')
}
const computers = (): string[] => db.connectors().filter((c) => nodeOf(c.url)).map((c) => c.id)
const runs = async (id: string): Promise<string> => ((await connectors.call(id, NODE_BASH, { command: 'x' })).content as { text: string }[])[0]!.text

describe('the same key calling with another id', () => {
  it('is the same computer: its connector, the agents’ access, the classes and the rules stay', async () => {
    const before = await call({ token: 'maria-key', device: 'id-1' })
    const id = before.id()!
    db.saveAgent(agent({ grants: { [id]: 'read_write' }, autoApprove: [`${id}:push`] }))
    db.updateTool(id, 'node_list', { cls: 'sensitive' })
    await away(before)

    const after = await call({ token: 'maria-key', device: 'id-2', name: 'MacBook novo' })
    expect(after.id()).toBe(id)
    expect(computers()).toEqual([id])
    expect(nodeOf(db.connector(id)!.url)).toEqual({ device: 'id-2', owner: 'maria' })
    expect(db.connector(id)!.name).toBe('MacBook novo · computador de Maria')
    expect(db.agent('lia')!.grants[id]).toBe('read_write')
    expect(db.agent('lia')!.autoApprove).toEqual([`${id}:push`])
    expect(db.tool(id, 'node_list')!.cls).toBe('sensitive')
    expect(await runs(id)).toBe('on id-2')
  })

  it("never takes another person's computer, whatever id or key it says", async () => {
    const maria = await call({ token: 'maria-key', device: 'id-1' })
    const id = maria.id()!
    await away(maria)
    // João, with his own key, saying Maria's id: a computer of his own.
    const joao = await call({ token: 'joao-key', device: 'id-1' })
    expect(joao.id()).not.toBe(id)
    expect(nodeOf(db.connector(joao.id()!)!.url)?.owner).toBe('joao')
    expect(nodeOf(db.connector(id)!.url)).toEqual({ device: 'id-1', owner: 'maria' })
    // A key that isn't the person's (nor any) counts for nothing in the core, even if the HTTP side said it.
    const links = new NodeLinks({ db, attach: async () => {}, answers: async () => false })
    const port = (): LinkPort => ({ postMessage() {}, on() { return this }, close() {} })
    const mariasKey = createHash('sha256').update('maria-key').digest('base64url')
    const taken = await links.attach(port(), { person: 'joao', key: mariasKey, device: 'id-9', name: 'MacBook' })
    expect(taken).not.toBe(id)
    expect(db.nodeKeys().get(taken!)).toBeUndefined()
    expect(db.nodeKeys().get(id)).toBe(mariasKey)
  })

  it('on two computers at once (a copied disk): each has its own, and neither keeps dropping the other', async () => {
    const one = await call({ token: 'maria-key', device: 'id-1' })
    const two = await call({ token: 'maria-key', device: 'id-2' })
    expect(two.id()).not.toBe(one.id())
    await new Promise((r) => setTimeout(r, 200)) // several of its waits to call back
    expect([one, two].map((l) => l.statuses.filter((s) => s.state === 'connected').length)).toEqual([1, 1])
    expect(await runs(one.id()!)).toBe('on id-1')
    expect(await runs(two.id()!)).toBe('on id-2')
    // Both away, a third id on that key and name could be either: it isn't guessed.
    await away(one)
    await away(two)
    const three = await call({ token: 'maria-key', device: 'id-3' })
    expect(computers()).toHaveLength(3)
    expect([one.id(), two.id()]).not.toContain(three.id())
  })

  it('behind a line that died without closing: the computer there is asked, and one that is gone gives way', async () => {
    const id = 'c1'
    const hash = createHash('sha256').update('maria-key').digest('base64url')
    db.addPersonKey(hash, 'maria')
    db.saveConnector({ id, name: 'MacBook · computador de Maria', kind: 'remote', url: nodeUrl('id-1', 'maria'), auth: 'none' })
    db.setNodeKey(id, hash)
    const asked: string[] = []
    const links = new NodeLinks({ db, attach: async () => {}, connected: () => true, answers: async (c) => (asked.push(c), false) })
    const port: LinkPort = { postMessage() {}, on() { return this }, close() {} }
    expect(await links.attach(port, { person: 'maria', key: hash, device: 'id-2', name: 'MacBook' })).toBe(id)
    expect(asked).toEqual([id])
  })

  it('that hangs up while the other line is asked leaves everything as it was', async () => {
    const hash = createHash('sha256').update('maria-key').digest('base64url')
    db.addPersonKey(hash, 'maria')
    db.saveConnector({ id: 'c1', name: 'MacBook', kind: 'remote', url: nodeUrl('id-1', 'maria'), auth: 'none' })
    db.setNodeKey('c1', hash)
    let hangUp = (): void => {}
    let attached = 0
    const port = { postMessage() {}, on(e: string, cb: () => void) { if (e === 'close') hangUp = cb; return this }, close() {} } as unknown as LinkPort
    const links = new NodeLinks({ db, attach: async () => void attached++, answers: async () => (hangUp(), false) })
    expect(await links.attach(port, { person: 'maria', key: hash, device: 'id-2', name: 'MacBook' })).toBeUndefined()
    expect(attached).toBe(0)
    expect(nodeOf(db.connector('c1')!.url)?.device).toBe('id-1')
  })
})

describe('what is not proof', () => {
  it("the server's own token: any number of computers may hold it, so each id is a computer", async () => {
    const one = await call({ token: 'token', device: 'id-1' })
    await away(one)
    const two = await call({ token: 'token', device: 'id-2' })
    expect(two.id()).not.toBe(one.id())
    expect(db.nodeKeys().size).toBe(0)
  })

  it('a connector from before, with no key noted, isn’t taken by its name; its own id notes the key from then on', async () => {
    db.saveConnector({ id: 'old', name: 'MacBook · computador de Maria', kind: 'remote', url: nodeUrl('id-0', 'maria'), auth: 'none' })
    const other = await call({ token: 'maria-key', device: 'id-1' })
    expect(other.id()).not.toBe('old')
    await away(other)
    const back = await call({ token: 'maria-other-key', device: 'id-0' })
    expect(back.id()).toBe('old')
    expect(db.nodeKeys().get('old')).toBe(createHash('sha256').update('maria-other-key').digest('base64url'))
  })

  it('a new key: the id says it is the same computer, and the old key no longer does', async () => {
    const before = await call({ token: 'maria-key', device: 'id-1' })
    const id = before.id()!
    await away(before)
    const paired = await call({ token: 'maria-other-key', device: 'id-1' })
    expect(paired.id()).toBe(id)
    await away(paired)
    expect((await call({ token: 'maria-key', device: 'id-2' })).id()).not.toBe(id)
    expect((await call({ token: 'maria-other-key', device: 'id-3' })).id()).toBe(id)
  })

  it('someone removed: their key opens nothing, and their computer is no one else’s', async () => {
    const before = await call({ token: 'maria-key', device: 'id-1' })
    const id = before.id()!
    await away(before)
    const hash = db.nodeKeys().get(id)!
    db.removePerson('maria')
    const links = new NodeLinks({ db, attach: async () => {}, answers: async () => false })
    let closed = 0
    const port: LinkPort = { postMessage() {}, on() { return this }, close: () => void closed++ }
    expect(await links.attach(port, { person: 'maria', key: hash, device: 'id-1', name: 'MacBook' })).toBeUndefined()
    expect(closed).toBe(1)
    expect(await links.attach(port, { person: 'joao', key: hash, device: 'id-1', name: 'MacBook' })).not.toBe(id)
  })

  it('a computer already here takes no one’s place at the limit', async () => {
    const hash = createHash('sha256').update('k').digest('base64url')
    db.addPersonKey(hash, 'maria')
    const removed: string[] = []
    const links = new NodeLinks({ db, attach: async () => {}, connected: () => false, answers: async () => false, remove: async (id) => (removed.push(id), db.removeConnector(id)) })
    const port = (): LinkPort => ({ postMessage() {}, on() { return this }, close() {} })
    const first = await links.attach(port(), { person: 'maria', key: hash, device: 'd0', name: 'A' })
    for (let i = 1; i < 5; i++) await links.attach(port(), { person: 'maria', device: `d${i}`, name: `B${i}` })
    expect(await links.attach(port(), { person: 'maria', key: hash, device: 'd-again', name: 'A' })).toBe(first)
    expect(removed).toEqual([])
  })
})

it('the key goes to no page, and when a computer was last here does', async () => {
  const l = await call({ token: 'maria-key', device: 'id-1' })
  const id = l.id()!
  db.sawNode(id, 1_000)
  await away(l)
  const c = connectors.get(id)!
  expect(c.seenAt).toBeGreaterThan(1_000)
  expect(JSON.stringify(connectors.list())).not.toContain(db.nodeKeys().get(id))
  // Its person knows it as theirs, a member or an admin; another member doesn't get its address.
  const people = new People(db)
  expect(people.connectorFor({ id: 'maria', role: 'member' } as Person, c)).toMatchObject({ url: c.url, seenAt: c.seenAt })
  expect(people.connectorFor({ id: 'maria', role: 'admin' } as Person, c).url).toBe(c.url)
  expect(people.connectorFor({ id: 'joao', role: 'member' } as Person, c).url).toBeUndefined()
})

it('a link another person opened takes no post, even from a key of the same server', async () => {
  const l = await call({ token: 'maria-key', device: 'id-1' })
  const opened = await fetch(`${l.origin}${NODE_LINK_PATH}?device=id-7`, { headers: { cookie: 'tucano=maria-key', [NODE_LINK_HEADER]: '1' } })
  for await (const ev of events(opened.body!)) {
    if (ev.event !== 'hello') continue
    const r = await fetch(`${l.origin}${NODE_LINK_PATH}?id=${ev.data}`, { method: 'POST', headers: { cookie: 'tucano=joao-key', [NODE_LINK_HEADER]: '1' }, body: '{}' })
    expect(r.status).toBe(410)
    break
  }
})

describe("the computer's id, out of the database", () => {
  const on = (m: string | undefined) => () => m
  it('takes the one the settings held, and keeps it with the database gone', () => {
    const home = join(dir, 'app')
    expect(nodeDevice({ dir: home, before: 'from-settings', machine: on('mac-a') })).toEqual({ device: 'from-settings', kept: true })
    expect(nodeDevice({ dir: home, machine: on('mac-a') }).device).toBe('from-settings')
    // Another one in a database put back later doesn't win over it.
    expect(nodeDevice({ dir: home, before: 'another', machine: on('mac-a') }).device).toBe('from-settings')
  })
  it('is made once when there is none, and made again on another computer', () => {
    const home = join(dir, 'app')
    const { device } = nodeDevice({ dir: home, machine: on('mac-a') })
    expect(device).toMatch(/^[\w-]{16}$/)
    expect(nodeDevice({ dir: home, machine: on(undefined) }).device).toBe(device) // the system didn't say this time
    const copied = nodeDevice({ dir: home, before: device, machine: on('mac-b') }).device
    expect(copied).not.toBe(device)
    expect(nodeDevice({ dir: home, machine: on('mac-b') }).device).toBe(copied)
  })
  it('a broken file is made again, and one that can’t be written says it wasn’t kept', () => {
    const home = join(dir, 'app')
    mkdirSync(home)
    writeFileSync(join(home, NODE_DEVICE_FILE), '{nope')
    const { device } = nodeDevice({ dir: home, machine: on('mac-a') })
    expect(JSON.parse(readFileSync(join(home, NODE_DEVICE_FILE), 'utf8'))).toEqual({ device, machine: 'mac-a' })
    writeFileSync(join(dir, 'a-file'), '')
    expect(nodeDevice({ dir: join(dir, 'a-file'), before: 'mine', machine: on('mac-a') })).toEqual({ device: 'mine', kept: false })
  })
  it('knows the machine on each system, and never says its real id', () => {
    const marks = [
      machineMark('mac', () => '    "IOPlatformUUID" = "ABC-1"\n'),
      machineMark('windows', () => '    MachineGuid    REG_SZ    abc-2\r\n'),
      machineMark('linux', () => '', (p) => (p === '/etc/machine-id' ? 'abc3\n' : undefined))
    ]
    expect(new Set(marks).size).toBe(3)
    for (const m of marks) expect(m).toMatch(/^[\w-]{43}$/)
    expect(machineMark('mac', () => '')).toBeUndefined()
  })
  it('no copy of the database carries an id from before', () => {
    db.setSettings({ node: { device: 'mine', folders: ['/x'] } })
    db.duplicateTo(join(dir, 'copy.db'), 'Cópia')
    const copy = new Db(join(dir, 'copy.db'))
    expect(copy.getSettings({} as never).node).toEqual({ folders: ['/x'] })
    copy.close()
    db.adoptRestore('r1')
    expect(db.getSettings({} as never).node).toEqual({ folders: ['/x'] })
  })
})

describe('what the agent hears when the computer isn’t connected', () => {
  const c = (id: string, name: string, status: Connector['status'], owner?: string): Connector => ({ id, name, kind: 'remote', url: nodeUrl(id, owner), auth: 'none', status, tools: [] })
  const lia = (grants: Agent['grants']) => ({ name: 'Lia', grants })
  it('that it isn’t connected, never that it is off', () => {
    const text = awayText({ id: 'old', name: 'MacBook', connectors: [c('old', 'MacBook', 'disconnected')], agent: lia({}), me: 'Edu' })
    expect(text).toContain('não está conectado ao Tucano agora')
    expect(text.replace('Não diga que ele está desligado', '')).not.toContain('desligado')
  })
  it('that another computer of the same person is connected, and how to get to it', () => {
    const list = [c('old', 'MacBook', 'disconnected', 'maria'), c('new', 'MacBook', 'connected', 'maria'), c('imac', 'iMac do João', 'connected', 'joao'), c('own', 'PC do dono', 'connected')]
    expect(othersConnected(list, 'old').map((x) => x.id)).toEqual(['new']) // no one else's is ever named
    const text = awayText({ id: 'old', name: 'MacBook', connectors: list, agent: lia({ old: 'read_write' }), me: 'Maria', request: 'request_access' })
    expect(text).toContain('ligação antiga')
    expect(text).toContain('peça com request_access')
    expect(text).toContain('"Seu computador" e ligar Lia')
    expect(text).not.toMatch(/João|dono/)
    expect(awayText({ id: 'old', name: 'MacBook', connectors: list, agent: lia({ old: 'read_write', new: 'read_write' }), me: 'Maria' })).toContain('Você também tem acesso a "MacBook"')
  })
  it('a slow call isn’t a computer that left', () => {
    expect(isAway(new Error('x'), 'O conector MacBook não está conectado.')).toBe(true)
    expect(isAway(new Error('x', { cause: new McpError(-32001, 'Request timed out') }), "didn't answer")).toBe(false)
  })
})
