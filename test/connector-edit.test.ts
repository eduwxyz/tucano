// A connector added by hand, changed in place: what the agents may do with it stays, and nothing saved to sign in
// to one server is ever sent to another.
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ConnectorManager } from '../src/core/connectors'
import { Db } from '../src/core/db'
import { plainCipher, Secrets } from '../src/core/secrets'
import { setLang } from '../src/shared/lang'

const sdk = pathToFileURL(resolve('node_modules/@modelcontextprotocol/sdk/dist/esm')).href
// Lists a tool that says back what it was started with.
const ECHO = `const { Server } = await import('${sdk}/server/index.js')
const { StdioServerTransport } = await import('${sdk}/server/stdio.js')
const { ListToolsRequestSchema, CallToolRequestSchema } = await import('${sdk}/types.js')
const s = new Server({ name: 'echo', version: '1' }, { capabilities: { tools: {} } })
s.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [{ name: 'started', description: 'x', inputSchema: { type: 'object' } }] }))
s.setRequestHandler(CallToolRequestSchema, async () => ({ content: [{ type: 'text', text: JSON.stringify({ args: process.argv.slice(2), a: process.env.A, b: process.env.B }) }] }))
await s.connect(new StdioServerTransport())`

let db: Db
let secrets: Secrets
let connectors: ConnectorManager
let script: string
beforeEach(() => {
  setLang('en')
  const dir = mkdtempSync(join(tmpdir(), 'tucano-conn-edit-'))
  db = new Db(join(dir, 'test.db'))
  secrets = new Secrets(db, plainCipher)
  connectors = new ConnectorManager({ db, secrets, emit: () => {}, openUrl: () => {}, oauthCallbackUrl: () => 'http://127.0.0.1:1/oauth/callback' })
  script = join(dir, 'echo.mjs')
  writeFileSync(script, ECHO)
})
afterEach(async () => {
  await connectors.closeAll()
  await connectors.settled() // an attempt under way still writes how it went
  db.close()
})
const started = async (id: string): Promise<unknown> => {
  const r = await connectors.call(id, 'started', {})
  return JSON.parse((r.content as { text: string }[])[0]!.text)
}

describe('a local connector', () => {
  it('takes a new argument, keeping its tools\' classes and the values it had saved', async () => {
    const id = await connectors.add({ kind: 'stdio', name: 'Files', command: process.execPath, args: [script, '/a'], env: { A: 'one', B: 'two' } })
    await connectors.connect(id)
    connectors.updateTool(id, 'started', { cls: 'read' })
    await connectors.update(id, { name: 'Pastas', args: [script, '/a', '/b c'], env: { A: null, B: 'three' } })
    await connectors.connect(id)
    expect(connectors.get(id)).toMatchObject({ id, name: 'Pastas', status: 'connected', args: [script, '/a', '/b c'], envKeys: ['A', 'B'] })
    expect(connectors.get(id)!.tools).toMatchObject([{ name: 'started', cls: 'read' }])
    expect(await started(id)).toEqual({ args: ['/a', '/b c'], a: 'one', b: 'three' })
  })

  it('drops a variable left out, and never makes one up for a name it had no value for', async () => {
    const id = await connectors.add({ kind: 'stdio', name: 'Files', command: process.execPath, args: [script], env: { A: 'one', B: 'two' } })
    await connectors.update(id, { env: { A: null, C: null } })
    expect(connectors.get(id)!.envKeys).toEqual(['A'])
    expect(await started(id)).toEqual({ args: [], a: 'one' })
  })

  it('stays as it was when the form has a mistake', async () => {
    const id = await connectors.add({ kind: 'stdio', name: 'Files', command: process.execPath, args: [script] })
    await connectors.connect(id)
    await expect(connectors.update(id, { command: '  ' })).rejects.toThrow('Enter the command')
    await expect(connectors.update(id, { name: ' ' })).rejects.toThrow()
    expect(connectors.get(id)).toMatchObject({ name: 'Files', status: 'connected' })
  })
})

describe('a remote connector', () => {
  const token = (id: string): Promise<string | undefined> => secrets.get(`connector:${id}:token`)
  it('keeps its token on the same server, and never takes it to another', async () => {
    const id = await connectors.add({ kind: 'remote', name: 'In-house', url: 'http://127.0.0.1:9/mcp', auth: 'token', token: 'secret' })
    await connectors.update(id, { url: 'http://127.0.0.1:9/v2/mcp' })
    expect(await token(id)).toBe('secret')
    await expect(connectors.update(id, { url: 'http://127.0.0.1:10/mcp' })).rejects.toThrow()
    expect(connectors.get(id)!.url).toBe('http://127.0.0.1:9/v2/mcp')
    await connectors.update(id, { url: 'http://127.0.0.1:10/mcp', token: 'other' })
    expect(await token(id)).toBe('other')
    await connectors.update(id, { auth: 'none' })
    expect(await token(id)).toBeUndefined()
  })

  it('from the store changes only its name', async () => {
    const id = 'linear' // written straight to the database: adding it would call the real server
    db.saveConnector({ id, name: 'Linear', kind: 'remote', url: 'https://mcp.linear.app/mcp', auth: 'none' })
    await expect(connectors.update(id, { url: 'https://example.com/mcp' })).rejects.toThrow('by hand')
    await connectors.update(id, { name: 'Linear do time' })
    expect(connectors.get(id)).toMatchObject({ name: 'Linear do time', url: 'https://mcp.linear.app/mcp' })
  })
})
