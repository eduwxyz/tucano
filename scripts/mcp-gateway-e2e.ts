// The tools gateway end to end, as an agent's CLI reaches it (issue #330): a real Gateway on a local
// port, asked over a raw socket the way Claude Code and Codex ask (keep-alive, and after `initialize`
// the `mcp-protocol-version` header), and every answer's HTTP framing read strictly. On Windows the
// answer to `tools/list` said `transfer-encoding: chunked` and then sent the body without chunk
// framing, so the CLI dropped the connection and the agent had none of Tucano's tools.
// Runs in CI on Windows, macOS and Linux, in plain Node and inside Electron's utility process (where
// the app runs it): see .github/workflows/mcp-gateway.yml. By hand: npx -y tsx scripts/mcp-gateway-e2e.ts
import { connect, type Socket } from 'node:net'
import { Gateway, textResult, type ToolDef } from '../src/core/gateway'

const where = `${process.platform}, ${'electron' in process.versions ? `Electron ${process.versions.electron}` : 'Node'} ${process.version}`
let failed = 0
const ok = (msg: string): void => console.log(`✓ ${msg}`)
const bad = (msg: string): void => {
  failed++
  console.error(`✗ ${msg}`)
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
console.log(`gateway on ${where}`)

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

session.close()
await gateway.stop()
console.log(failed ? `${failed} failed on ${where}` : `all well framed on ${where}`)
process.exit(failed ? 1 : 0)
