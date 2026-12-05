// Custom per-call timeout on custom connectors: persistence, validation, catalog/node refusal,
// and real MCP tool call behavior through a stdio server.
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ConnectorManager } from '../src/core/connectors'
import { Db } from '../src/core/db'
import { plainCipher, Secrets } from '../src/core/secrets'
import { setLang } from '../src/shared/lang'
import { CONNECTOR_TIMEOUT_MAX_S, CONNECTOR_TIMEOUT_MIN_S } from '../src/shared/types'

const sdk = pathToFileURL(resolve('node_modules/@modelcontextprotocol/sdk/dist/esm')).href

const SLOW_SERVER = `const { Server } = await import('${sdk}/server/index.js')
const { StdioServerTransport } = await import('${sdk}/server/stdio.js')
const { ListToolsRequestSchema, CallToolRequestSchema } = await import('${sdk}/types.js')
const s = new Server({ name: 'slow', version: '1' }, { capabilities: { tools: {} } })
s.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [{ name: 'wait', description: 'Waits ms then replies.', inputSchema: { type: 'object', properties: { ms: { type: 'number' } }, required: ['ms'] } }]
}))
s.setRequestHandler(CallToolRequestSchema, async (r) => {
  const ms = Number(r.params.arguments?.ms ?? 0)
  await new Promise((ok) => setTimeout(ok, ms))
  return { content: [{ type: 'text', text: 'ok:' + ms }] }
})
await s.connect(new StdioServerTransport())`

let dir: string
let db: Db
let connectors: ConnectorManager
let script: string

beforeEach(() => {
  setLang('en')
  dir = mkdtempSync(join(tmpdir(), 'tucano-conn-timeout-'))
  db = new Db(join(dir, 'test.db'))
  // Short default (400 ms) so tests verify overriding above and falling back to the default quickly.
  connectors = new ConnectorManager({
    db,
    secrets: new Secrets(db, plainCipher),
    emit: () => {},
    openUrl: () => {},
    oauthCallbackUrl: () => 'http://127.0.0.1:1/oauth/callback',
    callTimeoutMs: 400
  })
  script = join(dir, 'slow-server.mjs')
  writeFileSync(script, SLOW_SERVER)
})

afterEach(async () => {
  await connectors.closeAll()
  db.close()
})

describe('custom connector timeout', () => {
  it('persists timeoutSeconds on add, updates via setTimeout, and resets to default with null', async () => {
    const id = await connectors.add({ kind: 'stdio', name: 'Xcode', command: process.execPath, args: [script], timeoutSeconds: 300 })
    await connectors.connect(id)
    expect(connectors.get(id)?.timeoutSeconds).toBe(300)
    expect(db.connector(id)?.timeoutSeconds).toBe(300)

    await connectors.setTimeout(id, CONNECTOR_TIMEOUT_MAX_S)
    expect(connectors.get(id)?.timeoutSeconds).toBe(900)

    await connectors.setTimeout(id, CONNECTOR_TIMEOUT_MIN_S)
    expect(connectors.get(id)?.timeoutSeconds).toBe(1)

    await connectors.setTimeout(id, null)
    expect(connectors.get(id)?.timeoutSeconds).toBeUndefined()
    expect(db.connector(id)?.timeoutSeconds).toBeUndefined()
  })

  it('rejects out-of-range and non-integer timeouts on add and setTimeout', async () => {
    for (const bad of [0, -5, 901, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(
        connectors.add({ kind: 'stdio', name: 'Bad', command: process.execPath, args: [script], timeoutSeconds: bad })
      ).rejects.toThrow(/between 1 and 900 seconds/)
    }

    const id = await connectors.add({ kind: 'stdio', name: 'Custom', command: process.execPath, args: [script] })
    await connectors.connect(id)
    for (const bad of [0, -1, 901, 12.3, Number.NaN]) {
      await expect(connectors.setTimeout(id, bad)).rejects.toThrow(/between 1 and 900 seconds/)
    }
    expect(connectors.get(id)?.timeoutSeconds).toBeUndefined()
  })

  it('refuses custom timeouts on catalog connectors, node connectors, and missing connectors', async () => {
    await expect(
      connectors.add({ kind: 'remote', name: 'Linear', url: 'https://mcp.linear.app/mcp', auth: 'oauth', timeoutSeconds: 300 })
    ).rejects.toThrow(/Only custom connectors/)

    db.saveConnector({ id: 'linear-1', name: 'Linear', kind: 'remote', url: 'https://mcp.linear.app/mcp', auth: 'oauth' })
    await expect(connectors.setTimeout('linear-1', 300)).rejects.toThrow(/Only custom connectors/)

    db.saveConnector({ id: 'node-1', name: 'Mac', kind: 'remote', url: 'tucano-node://mac-1', auth: 'none' })
    await expect(connectors.setTimeout('node-1', 300)).rejects.toThrow(/Only custom connectors/)

    await expect(connectors.setTimeout('does-not-exist', 300)).rejects.toThrow(/no longer exists/)
  })

  it('uses the connector custom timeout during tool calls and reverts to default when cleared', async () => {
    const id = await connectors.add({ kind: 'stdio', name: 'Xcode', command: process.execPath, args: [script], timeoutSeconds: 2 })
    await connectors.connect(id)

    // Exceeds the 400 ms manager default, succeeds under the 2 s custom timeout.
    const ok = await connectors.call(id, 'wait', { ms: 700 })
    expect(ok.content).toEqual([{ type: 'text', text: 'ok:700' }])

    // Lower custom timeout to 1 s: a 1500 ms call times out and reports 1 s.
    await connectors.setTimeout(id, 1)
    await expect(connectors.call(id, 'wait', { ms: 1500 })).rejects.toThrow(/didn't answer in 1 s/)

    // Resetting to null falls back to the manager default (400 ms), so 700 ms now times out.
    await connectors.setTimeout(id, null)
    await expect(connectors.call(id, 'wait', { ms: 700 })).rejects.toThrow(/didn't answer in 0 s/)
  })
})
