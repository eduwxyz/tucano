// The tools gateway end to end, as an agent's CLI reaches it (issue #330): a real Gateway on a local
// port, asked over a raw socket the way Claude Code and Codex ask (keep-alive, and after `initialize`
// the `mcp-protocol-version` header), and every answer's HTTP framing read strictly. On Windows the
// answer to `tools/list` said `transfer-encoding: chunked` and then sent the body without chunk
// framing, so the CLI dropped the connection and the agent had none of Tucano's tools.
// Runs in CI on Windows, macOS and Linux, in plain Node and inside Electron's utility process (where
// the app runs it): see .github/workflows/mcp-gateway.yml. By hand: npx -y tsx scripts/mcp-gateway-e2e.ts
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { connect, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Gateway, textResult, type ToolDef } from '../src/core/gateway'

const where = `${process.platform}, ${'electron' in process.versions ? `Electron ${process.versions.electron}` : 'Node'} ${process.version}`
let failed = 0
// Electron's utility process on Windows has no console to print to: the lines also go to a file.
const lines: string[] = []
const say = (line: string): void => {
  lines.push(line)
  console.log(line)
}
const ok = (msg: string): void => say(`✓ ${msg}`)
const bad = (msg: string): void => {
  failed++
  say(`✗ ${msg}`)
}

// As many tools as an agent gets, with long descriptions and accents, so the body is tens of KB.
const tools: ToolDef[] = Array.from({ length: 44 }, (_, i) => ({
  name: `tool_${i}`,
  description: `Ferramenta ${i}: faz uma ação comprida pra um agente, com acentuação e símbolos (ç, ã, é, →). `.repeat(6),
  inputSchema: { type: 'object', properties: { text: { type: 'string', description: 'O texto. '.repeat(20) } } }
}))

type Answer = { status: number; headers: Record<string, string>; body: string }

// Reads one HTTP response off the socket, by its own framing, as a strict client does: a declared
// length is read to the byte; chunked is decoded chunk by chunk and must end with the zero chunk.
function readResponse(sock: Socket): Promise<Answer> {
  return new Promise((resolve, reject) => {
    let buf = Buffer.alloc(0)
    const timer = setTimeout(() => done(new Error(`no complete answer in 5 s; got ${buf.length} bytes: ${JSON.stringify(buf.subarray(0, 300).toString())}`)), 5000)
    const done = (e: Error | null, a?: Answer): void => {
      clearTimeout(timer)
      sock.off('data', onData)
      sock.off('close', onClose)
      if (e) reject(e)
      else resolve(a!)
    }
    const onClose = (): void => done(new Error(`connection closed before a complete answer; got ${buf.length} bytes`))
    const onData = (d: Buffer): void => {
      buf = Buffer.concat([buf, d])
      const end = buf.indexOf('\r\n\r\n')
      if (end < 0) return
      const [line, ...rest] = buf.subarray(0, end).toString('latin1').split('\r\n')
      const status = Number(/^HTTP\/1\.1 (\d{3})/.exec(line ?? '')?.[1])
      const headers: Record<string, string> = {}
      for (const h of rest) {
        const i = h.indexOf(':')
        headers[h.slice(0, i).trim().toLowerCase()] = h.slice(i + 1).trim()
      }
      const body = buf.subarray(end + 4)
      if (headers['transfer-encoding']?.toLowerCase() === 'chunked') {
        const out: Buffer[] = []
        let at = 0
        for (;;) {
          const nl = body.indexOf('\r\n', at)
          if (nl < 0) return // the size line hasn't arrived yet
          const sizeLine = body.subarray(at, nl).toString('latin1')
          if (!/^[0-9a-fA-F]+(;.*)?$/.test(sizeLine)) return done(new Error(`chunked, but the body has no chunk framing: it starts ${JSON.stringify(body.subarray(at, at + 60).toString())}`))
          const size = parseInt(sizeLine, 16)
          if (body.length < nl + 2 + size + 2) return // the chunk hasn't all arrived yet
          if (size === 0) return done(null, { status, headers, body: Buffer.concat(out).toString('utf8') })
          out.push(body.subarray(nl + 2, nl + 2 + size))
          if (body.subarray(nl + 2 + size, nl + 4 + size).toString() !== '\r\n') return done(new Error(`chunk of ${size} bytes not followed by CRLF`))
          at = nl + 4 + size
        }
      }
      const length = Number(headers['content-length'])
      if (!Number.isFinite(length)) return done(new Error(`neither content-length nor chunked: ${JSON.stringify(headers)}`))
      if (body.length < length) return
      if (body.length > length) return done(new Error(`content-length ${length}, but ${body.length} bytes came`))
      done(null, { status, headers, body: body.toString('utf8') })
    }
    sock.on('data', onData)
    sock.on('close', onClose)
  })
}

async function ask(sock: Socket, path: string, payload: unknown, extra: Record<string, string> = {}): Promise<Answer> {
  const body = Buffer.from(JSON.stringify(payload))
  const head = [`POST ${path} HTTP/1.1`, 'Host: 127.0.0.1', 'Content-Type: application/json', 'Accept: application/json, text/event-stream', 'Connection: keep-alive', `Content-Length: ${body.length}`, ...Object.entries(extra).map(([k, v]) => `${k}: ${v}`)]
  const answer = readResponse(sock)
  sock.write(Buffer.concat([Buffer.from(head.join('\r\n') + '\r\n\r\n'), body]))
  return answer
}

const gateway = new Gateway()
await gateway.start()
const session = gateway.open({ tools, call: async (name, args) => textResult(`ran ${name}: ${JSON.stringify(args)} — ação feita`) })
const { pathname, port } = new URL(session.url)
say(`gateway on ${where}`)

// Each case on its own keep-alive connection, as a CLI holds one; then all of them on one connection.
const cases: { label: string; header?: string }[] = [{ label: 'no protocol header' }, ...['2025-03-26', '2025-06-18', '2025-11-25'].map((v) => ({ label: `mcp-protocol-version ${v}`, header: v }))]
async function run(sock: Socket, c: (typeof cases)[number]): Promise<void> {
  const extra = c.header ? { 'mcp-protocol-version': c.header } : {}
  const init = await ask(sock, pathname, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: c.header ?? '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '0' } } })
  if (init.status !== 200) throw new Error(`initialize: HTTP ${init.status} ${init.body.slice(0, 200)}`)
  const list = await ask(sock, pathname, { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }, extra)
  const listed = (JSON.parse(list.body) as { result?: { tools?: unknown[] } }).result?.tools?.length
  if (list.status !== 200 || listed !== tools.length) throw new Error(`tools/list: HTTP ${list.status}, ${listed} tools`)
  const call = await ask(sock, pathname, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'tool_7', arguments: { text: 'olá' } } }, extra)
  const text = (JSON.parse(call.body) as { result?: { content?: { text?: string }[] } }).result?.content?.[0]?.text
  if (call.status !== 200 || !text?.startsWith('ran tool_7')) throw new Error(`tools/call: HTTP ${call.status}, ${call.body.slice(0, 200)}`)
  ok(`${c.label}: initialize, tools/list (${listed} tools, ${list.headers['content-length'] ? `content-length ${list.headers['content-length']}` : list.headers['transfer-encoding']}) and tools/call, well framed`)
}
const open = (): Promise<Socket> =>
  new Promise((resolve, reject) => {
    const s = connect(Number(port), '127.0.0.1', () => resolve(s))
    s.once('error', reject)
  })

for (const c of cases) {
  const sock = await open()
  await run(sock, c).catch((e: unknown) => bad(`${c.label}: ${e instanceof Error ? e.message : String(e)}`))
  sock.destroy()
}
const shared = await open()
for (const c of cases) await run(shared, c).catch((e: unknown) => bad(`one connection, ${c.label}: ${e instanceof Error ? e.message : String(e)}`))
shared.destroy()

// Then a real Claude Code, if one is installed, through a whole turn: a stand-in for the Anthropic API
// answers it and keeps the tools it was sent, which must hold every one of the gateway's.
async function claudeTurn(): Promise<void> {
  const seen: string[][] = []
  const api = createServer((req, res) => {
    let body = ''
    req.on('data', (c: Buffer) => (body += c.toString()))
    req.on('end', () => {
      if (req.method !== 'POST' || !req.url?.startsWith('/v1/messages') || req.url.includes('count_tokens')) return void res.writeHead(404).end('{}')
      // Its tools, whether sent whole or only named for a tool search (Claude Code defers MCP tools).
      seen.push([...new Set(body.match(/mcp__tucano__tool_\d+/g) ?? [])])
      const msg = { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-test', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }
      const events: [string, unknown][] = [
        ['message_start', { type: 'message_start', message: msg }],
        ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }],
        ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'pronto' } }],
        ['content_block_stop', { type: 'content_block_stop', index: 0 }],
        ['message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } }],
        ['message_stop', { type: 'message_stop' }]
      ]
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end(events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join(''))
    })
  })
  await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve))
  const apiPort = (api.address() as { port: number }).port
  const home = mkdtempSync(join(tmpdir(), 'cc-home-'))
  // The config goes as a file: on Windows a .cmd runs through cmd.exe, which would mangle JSON's quotes.
  const config = join(home, 'mcp.json')
  writeFileSync(config, JSON.stringify({ mcpServers: { tucano: { type: 'http', url: session.url } } }))
  const bin = process.env['TUCANO_E2E_CLAUDE_BIN'] ?? 'claude'
  const out = await new Promise<{ code: number | null; text: string }>((resolve) => {
    const child = spawn(bin, ['-p', 'oi', '--strict-mcp-config', '--mcp-config', config, '--debug-file', join(home, 'debug.log')], {
      env: { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: join(home, '.claude'), ANTHROPIC_BASE_URL: `http://127.0.0.1:${apiPort}`, ANTHROPIC_API_KEY: 'sk-ant-test', DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' },
      shell: process.platform === 'win32' && !/\.exe$/i.test(bin),
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let text = ''
    child.stdout.on('data', (d: Buffer) => (text += d.toString()))
    child.stderr.on('data', (d: Buffer) => (text += d.toString()))
    const timer = setTimeout(() => child.kill(), 120_000)
    child.on('error', (e) => (text += String(e)))
    child.on('close', (code) => (clearTimeout(timer), resolve({ code, text })))
  })
  api.close()
  if (!seen.length && process.env['TUCANO_E2E_CLAUDE'] !== '1' && /not recognized|ENOENT|not found/i.test(out.text)) return say(`- no Claude Code here, skipped the real CLI: ${out.text.trim().slice(0, 200)}`)
  const theirs = [...new Set(seen.flat())]
  if (seen.length && theirs.length >= tools.length) ok(`Claude Code: a whole turn with all ${tools.length} of Tucano's tools (${seen.length} model call(s)), answered "${out.text.trim().slice(0, 40)}"`)
  else {
    let debug = ''
    try {
      debug = (await import('node:fs')).readFileSync(join(home, 'debug.log'), 'utf8').split('\n').filter((l) => /tucano|tools\/list|InvalidHTTP/i.test(l)).slice(-12).join('\n')
    } catch {}
    bad(`Claude Code: ${seen.length} model call(s), ${theirs.length} of Tucano's ${tools.length} tools among them (exit ${out.code}). Its output: ${out.text.trim().slice(0, 400)}\n${debug}`)
  }
}
if (!process.argv.includes('--no-claude')) await claudeTurn().catch((e: unknown) => bad(`Claude Code: ${e instanceof Error ? e.message : String(e)}`))

session.close()
await gateway.stop()
say(failed ? `${failed} failed on ${where}` : `all well framed on ${where}`)
if (process.env['TUCANO_E2E_OUT']) writeFileSync(process.env['TUCANO_E2E_OUT'], lines.join('\n') + '\n')
process.exit(failed ? 1 : 0)
