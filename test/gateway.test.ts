import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Gateway, textResult, type ToolDef } from '../src/core/gateway'

const tool = (name: string): ToolDef => ({ name, description: name, inputSchema: { type: 'object', properties: {} } })

async function connect(url: string): Promise<Client> {
  const client = new Client({ name: 'test', version: '0.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url)))
  return client
}

let gateway: Gateway
beforeEach(async () => {
  gateway = new Gateway()
  await gateway.start()
})
afterEach(() => gateway.stop())

describe('Gateway', () => {
  it('lists only the tools of the session behind the URL', async () => {
    const a = gateway.open({ tools: [tool('ask_user')], call: async () => textResult('ok') })
    const b = gateway.open({ tools: [tool('list_issues'), tool('create_issue')], call: async () => textResult('ok') })
    const ca = await connect(a.url)
    const cb = await connect(b.url)
    expect((await ca.listTools()).tools.map((t) => t.name)).toEqual(['ask_user'])
    expect((await cb.listTools()).tools.map((t) => t.name)).toEqual(['list_issues', 'create_issue'])
    await Promise.all([ca.close(), cb.close()])
  })

  it('runs listed tools and refuses anything else without calling the session', async () => {
    const calls: string[] = []
    const s = gateway.open({ tools: [tool('list_issues')], call: async (name) => (calls.push(name), textResult(`ran ${name}`)) })
    const client = await connect(s.url)
    expect(await client.callTool({ name: 'list_issues', arguments: {} })).toMatchObject({ content: [{ text: 'ran list_issues' }] })
    expect(await client.callTool({ name: 'merge_pull_request', arguments: {} })).toMatchObject({ isError: true, content: [{ text: 'Ferramenta não permitida: merge_pull_request' }] })
    expect(calls).toEqual(['list_issues'])
    await client.close()
  })

  // A long page or a connector's answer cut in the middle of an emoji: the half that is left ("\\ud83d" in JSON)
  // is refused by a strict reader, and the whole answer with it.
  it('leaves out the half of an emoji a cut left, and keeps whole ones', async () => {
    const image = { type: 'image' as const, data: 'aGk=', mimeType: 'image/png' }
    const s = gateway.open({ tools: [tool('read_page')], call: async () => ({ content: [{ type: 'text', text: `${'Party 🎉 time 🎉'.slice(0, 15)}…` }, image] }) })
    const res = await fetch(s.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'read_page', arguments: {} } })
    })
    const sent = await res.text()
    expect(sent).not.toMatch(/\\ud[89a-f]/i)
    expect(JSON.parse(sent)).toMatchObject({ result: { content: [{ type: 'text', text: 'Party 🎉 time …' }, image] } })
  })

  it('rejects unknown and revoked URLs', async () => {
    const s = gateway.open({ tools: [tool('ask_user')], call: async () => textResult('ok') })
    const base = s.url.replace(/[a-f0-9]{48}$/, '')
    expect((await fetch(`${base}${'0'.repeat(48)}`, { method: 'POST' })).status).toBe(404)
    s.close()
    await expect(connect(s.url)).rejects.toThrow()
  })
})

describe('Gateway persistence', () => {
  it('keeps the port and a kept agent token across a restart', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gateway-'))
    try {
      const a = new Gateway(join(dir, 'gateway.json'))
      await a.start()
      const url = a.url('/x')
      const token = a.agentToken('agent-1')
      await a.stop()

      const b = new Gateway(join(dir, 'gateway.json'))
      await b.start()
      expect(b.url('/x')).toBe(url) // the port is reused, so a cached URL stays valid
      expect(b.agentToken('agent-1')).toBe(token) // the kept token survives too
      await b.stop()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('parks a kept URL at start with its last tool list, not empty', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gateway-'))
    try {
      const a = new Gateway(join(dir, 'gateway.json'))
      await a.start()
      const token = a.agentToken('agent-1')
      const { url } = a.open({ tools: [tool('list_issues')], call: async () => textResult('ok') }, token)
      await a.stop()

      const b = new Gateway(join(dir, 'gateway.json'))
      await b.start()
      // The session is parked with the tools the agent last had, not gone and not empty: a daemon
      // reconnecting the cached URL between the restart and the first turn lists the same tools it
      // cached (an empty list would register "no tools"), and every call is refused.
      const client = await connect(url)
      expect((await client.listTools()).tools.map((t) => t.name)).toEqual(['list_issues'])
      expect(await client.callTool({ name: 'list_issues', arguments: {} })).toMatchObject({ isError: true })
      await client.close()
      await b.stop()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('does not remember the tools of a token that is not a kept agent', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gateway-'))
    try {
      const a = new Gateway(join(dir, 'gateway.json'))
      await a.start()
      // A harness with its own session (Claude Code, Pi, Codex) hands the gateway its own token
      // (plan.token, in runs.ts), not an agentToken. Those tools must not be persisted: the token
      // is released every turn and would otherwise accumulate in the file, growing it forever.
      const token = 'a'.repeat(48)
      a.open({ tools: [tool('list_issues')], call: async () => textResult('ok') }, token)
      a.release(token)
      await a.stop()
      const saved = JSON.parse(readFileSync(join(dir, 'gateway.json'), 'utf8')) as { tools?: Record<string, ToolDef[]> }
      expect(saved.tools ?? {}).toEqual({})
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
