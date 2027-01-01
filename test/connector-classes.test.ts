// A tool's class follows the rules while it's automatic, and stays as the person set it once they
// chose one by hand: on a refresh, and on the first sync after an upgrade that changed the rules
// (sends and posts became sensitive), when the database doesn't yet know which classes were automatic.
import { mkdtempSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Server as McpServer } from '@modelcontextprotocol/sdk/server/index.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { ConnectorManager } from '../src/core/connectors'
import { Db } from '../src/core/db'
import { classify, legacyClassify } from '../src/core/policy'
import { plainCipher, Secrets } from '../src/core/secrets'
import { floorOf, META_FLOOR } from '../src/shared/classify'

const schema = { type: 'object', properties: {} }
const listed = (names: string[]) => names.map((name) => ({ name, description: name, inputSchema: schema, cls: classify({ name }), legacyCls: legacyClassify({ name }) }))
const cls = (db: Db, name: string) => db.tools('s').find((t) => t.name === name)?.cls

describe("a tool's class across syncs", () => {
  it('upgrading: an automatic class takes the new rules; one set by hand stays', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'tucano-classes-')), 'tucano.db')
    let db = new Db(file)
    db.saveConnector({ id: 's', name: 'Slack', kind: 'remote', url: 'https://mcp.slack.com/mcp', auth: 'oauth' })
    db.syncTools('s', listed(['chat_post_message', 'reply_to_thread', 'share_file', 'list_messages']))
    db.close()
    // As 0.2.15 left it: the old classes, one changed by hand (share_file to read), none marked automatic.
    const raw = new DatabaseSync(file)
    raw.exec("UPDATE connector_tools SET cls = 'write', cls_auto = NULL; UPDATE connector_tools SET cls = 'read' WHERE name IN ('share_file', 'list_messages')")
    raw.close()

    db = new Db(file)
    db.syncTools('s', listed(['chat_post_message', 'reply_to_thread', 'share_file', 'list_messages']))
    expect(cls(db, 'chat_post_message')).toBe('sensitive') // was automatic ("write" by the old rules)
    expect(cls(db, 'reply_to_thread')).toBe('sensitive')
    expect(cls(db, 'share_file')).toBe('read') // the person's choice: the old rules said "write"
    expect(cls(db, 'list_messages')).toBe('read')
    db.close()
  })

  it('a tool the catalog turns off starts off on the first sync, and a new one still starts off and flagged', () => {
    const db = new Db(join(mkdtempSync(join(tmpdir(), 'tucano-classes-')), 'tucano.db'))
    db.saveConnector({ id: 'op', name: '1Password Environments', kind: 'stdio', command: '1password-mcp', args: [], auth: 'none' })
    const tool = (name: string, off = false) => ({ name, description: name, inputSchema: schema, cls: classify({ name }), legacyCls: legacyClassify({ name }), ...(off ? { off: true } : {}) })
    db.syncTools('op', [tool('list_environments'), tool('append_secrets', true), tool('create_local_env_file', true)])
    const tools = db.tools('op')
    expect(tools.find((t) => t.name === 'list_environments')).toMatchObject({ enabled: true, isNew: false })
    expect(tools.find((t) => t.name === 'append_secrets')).toMatchObject({ enabled: false, isNew: false })
    expect(tools.find((t) => t.name === 'create_local_env_file')).toMatchObject({ enabled: false, isNew: false })
    // A tool the server adds later still starts off and flagged, as before.
    db.syncTools('op', [tool('list_environments'), tool('append_secrets', true), tool('create_local_env_file', true), tool('rename_environment', true)])
    expect(db.tools('op').find((t) => t.name === 'rename_environment')).toMatchObject({ enabled: false, isNew: true })
    db.close()
  })

  it('refreshing: a class chosen by hand stays, and going back to the automatic one follows the rules again', () => {
    const db = new Db(join(mkdtempSync(join(tmpdir(), 'tucano-classes-')), 'tucano.db'))
    db.saveConnector({ id: 's', name: 'Slack', kind: 'remote', url: 'https://mcp.slack.com/mcp', auth: 'oauth' })
    db.syncTools('s', listed(['chat_post_message', 'create_task']))
    db.updateTool('s', 'chat_post_message', { cls: 'write' })
    db.syncTools('s', listed(['chat_post_message', 'create_task']))
    expect(cls(db, 'chat_post_message')).toBe('write')
    expect(cls(db, 'create_task')).toBe('write')
    db.updateTool('s', 'chat_post_message', { cls: 'sensitive' }) // back to what the rules say
    db.syncTools('s', [{ name: 'chat_post_message', description: '', inputSchema: schema, cls: 'write' }, ...listed(['create_task'])]) // the rules change (an annotation, say)
    expect(cls(db, 'chat_post_message')).toBe('write')
    db.close()
  })
})

describe('a tool named as something every object has', () => {
  const NAMES = ['constructor', 'toString', 'valueOf', '__proto__']

  it.each(NAMES)('%s has only the floor its server gives it', (name) => {
    expect(floorOf({ name })).toBeUndefined()
    expect(floorOf({ name, _meta: { [META_FLOOR]: 'sensitive' } })).toBe('sensitive')
  })

  it("a node's own tools keep their floor, whatever the node says", () => {
    expect(floorOf({ name: 'node_bash', _meta: { [META_FLOOR]: 'read' } })).toBe('write')
    expect(floorOf({ name: 'node_approved' })).toBe('sensitive')
  })

  it("doesn't cost its connector the whole list", async () => {
    const tools = [...NAMES, 'list_tasks'].map((name) => ({ name, inputSchema: { type: 'object' as const, properties: {} } }))
    const server = createServer((req, res) => {
      void (async () => {
        const mcp = new McpServer({ name: 'r', version: '1' }, { capabilities: { tools: {} } })
        mcp.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }))
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
        await mcp.connect(transport)
        await transport.handleRequest(req, res)
      })()
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const db = new Db(join(mkdtempSync(join(tmpdir(), 'tucano-classes-')), 'tucano.db'))
    const connectors = new ConnectorManager({ db, secrets: new Secrets(db, plainCipher), emit: () => {}, openUrl: () => {}, oauthCallbackUrl: () => 'http://127.0.0.1:1/oauth/callback' })
    try {
      const id = await connectors.add({ name: 'Tasks', kind: 'remote', url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`, auth: 'none' })
      await connectors.settled()
      expect(connectors.get(id)).toMatchObject({ status: 'connected' })
      expect(db.tools(id).map((t) => `${t.name}: ${t.cls}`).sort()).toEqual(['__proto__: write', 'constructor: write', 'list_tasks: read', 'toString: write', 'valueOf: write'])
    } finally {
      await connectors.closeAll()
      server.closeAllConnections()
      await new Promise((r) => server.close(r))
      db.close()
    }
  })
})
