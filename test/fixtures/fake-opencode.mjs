// Stands in for the OpenCode CLI: `opencode serve --stdio` with the part of its server the app uses (paths,
// statuses and event names of 2.3.2), and `opencode run --server` against it. Sessions and logins live in
// FAKE_OPENCODE_DIR, as OpenCode's do in the person's database: every server sees the same ones. A reply says
// which server ran it, in which session and which of its turns it was.
// In the message: "demore" never finishes, "espere" has `run` print the text only once the file `go` is there,
// "caia" cuts the event stream after the first piece, "enorme" uses 70,000 tokens.
// FAKE_OPENCODE_OLD=1: a server that takes no archiving. Every call and request goes to calls.jsonl.
import { createServer } from 'node:http'
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.env.FAKE_OPENCODE_DIR
const log = (entry) => appendFileSync(join(dir, 'calls.jsonl'), `${JSON.stringify({ pid: process.pid, ...entry })}\n`)
const read = (name, none) => (existsSync(join(dir, name)) ? JSON.parse(readFileSync(join(dir, name), 'utf8')) : none)
// A session is a file of its own, sessions/<id>.json: servers write at the same time.
const sessionFile = (id) => join('sessions', `${id}.json`)
const save = (id, v) => (mkdirSync(join(dir, 'sessions'), { recursive: true }), writeFileSync(join(dir, sessionFile(id)), JSON.stringify(v)))
const fresh = (title) => ({ title, turns: [], tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, cost: 0, time: {} })
const out = (msg) => process.stdout.write(`${JSON.stringify(msg)}\n`)
const args = process.argv.slice(2)
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
const auth = `Basic ${Buffer.from(`opencode:${process.env.OPENCODE_SERVER_PASSWORD}`).toString('base64')}`

if (args[0] === 'serve') {
  log({ serve: args, config: JSON.parse(process.env.OPENCODE_CONFIG_CONTENT ?? '{}'), data: process.env.XDG_DATA_HOME, claude: process.env.OPENCODE_DISABLE_CLAUDE_CODE })
  const listeners = new Set()
  let models = 0
  const http = createServer(async (req, res) => {
    const path = req.url.split('?')[0]
    let body = ''
    for await (const c of req) body += c
    const say = (status, v) => res.writeHead(status, { 'content-type': 'application/json' }).end(v === undefined ? '' : JSON.stringify(v))
    if (req.headers.authorization !== auth) return say(401, {})
    log({ request: `${req.method} ${path}` })
    const id = /^\/api\/session\/([^/]+)$/.exec(path)?.[1]
    const session = id && read(sessionFile(id))
    if (path === '/api/info') return say(200, { version: '2.3.2' })
    if (path === '/api/mcp') return say(200, { data: [{ name: 'tucano', status: { status: 'connected' } }] })
    if (path === '/api/credential') return say(200, { data: read('logins.json', []) })
    // FAKE_OPENCODE_BUSY=1: still loading its providers the first time, as a busy 2.3.2 says.
    if (path === '/api/model') return models++ || !process.env.FAKE_OPENCODE_BUSY ? say(200, read('models.json', { data: [] })) : say(503, {})
    if (path === '/api/event') {
      res.writeHead(200, { 'content-type': 'text/event-stream' }).write('data: {"type":"server.connected","data":{}}\n\n')
      listeners.add(res)
      return void res.on('close', () => listeners.delete(res))
    }
    if (path === '/api/session' && req.method === 'POST') {
      const { id, title } = JSON.parse(body)
      save(id, fresh(title))
      return say(200, { data: { id } })
    }
    if (id && !session) return say(404, { _tag: 'SessionNotFoundError' })
    if (id && req.method === 'GET') return say(200, { data: { id, ...session } })
    if (id && req.method === 'PATCH') {
      if (JSON.parse(body).archived && !process.env.FAKE_OPENCODE_OLD) save(id, { ...session, time: { archived: 1 } })
      return say(204)
    }
    if (id && req.method === 'DELETE') {
      rmSync(join(dir, sessionFile(id)))
      return say(204)
    }
    if (path === '/fake/turn') {
      const { session, title, prompt } = JSON.parse(body)
      const s = read(sessionFile(session)) ?? fresh(title)
      s.turns.push(prompt)
      const input = prompt.includes('enorme') ? 70_000 : 403
      s.tokens.input += input
      s.tokens.output += 5
      s.cost += 0.01
      save(session, s)
      const message = `msg_${s.turns.length}`
      const text = `server=${process.pid} session=${session} turn=${s.turns.length}`
      const tell = (type, data, of = session) => listeners.forEach((l) => l.write(`data: ${JSON.stringify({ id: 'evt_1', created: 1, type, data: { sessionID: of, assistantMessageID: message, ordinal: 0, ...data } })}\n\n`))
      tell('session.text.started', {}, 'ses_other')
      tell('session.text.delta', { delta: 'from someone else' }, 'ses_other')
      tell('session.text.started', {})
      tell('session.text.delta', { delta: text.slice(0, 7) })
      if (prompt.includes('caia')) setTimeout(() => listeners.forEach((l) => l.destroy()), 50)
      else setTimeout(() => tell('session.text.delta', { delta: text.slice(7, 15) }), 20)
      if (prompt.includes('demore')) return
      return say(200, { message, text, input })
    }
    say(404)
  }).listen(0, '127.0.0.1', () => out({ url: `http://127.0.0.1:${http.address().port}` }))
  process.stdin.resume().on('end', () => (log({ ended: true }), process.exit(0)))
} else if (args[0] === 'run') {
  let prompt = ''
  for await (const c of process.stdin) prompt += c
  log({ run: args, prompt, data: process.env.XDG_DATA_HOME, claude: process.env.OPENCODE_DISABLE_CLAUDE_CODE })
  const server = flag('--server')
  const part = (type, part) => out({ type, sessionID: flag('--session'), part })
  // Stopped, the real one reports the connection it lost.
  process.on('SIGTERM', () => (out({ type: 'error', error: { message: 'Transport: ECONNRESET' } }), process.exit(1)))
  const turn = server
    ? await fetch(`${server}/fake/turn`, { method: 'POST', headers: { authorization: auth }, body: JSON.stringify({ session: flag('--session'), title: flag('--title'), prompt }) }).then(
        (r) => r.json(),
        () => (out({ type: 'error', error: { message: 'Transport: ECONNRESET' } }), process.exit(1))
      )
    : { message: 'msg_1', text: 'V1', input: 403 }
  while (prompt.includes('espere') && !existsSync(join(dir, 'go'))) await new Promise((r) => setTimeout(r, 20))
  part('step_start', { type: 'step-start', messageID: turn.message })
  part('reasoning', { type: 'reasoning', messageID: turn.message, text: 'Só cumprimentar.' })
  part('text', { type: 'text', messageID: turn.message, text: turn.text })
  part('step_finish', { type: 'step-finish', messageID: turn.message, cost: 0, tokens: { input: turn.input, output: 5, reasoning: 0, cache: { read: 0, write: 0 } } })
  process.exit(0)
} else if (args[0] === 'api') {
  log({ api: args, claude: process.env.OPENCODE_DISABLE_CLAUDE_CODE })
  process.stdout.write(readFileSync(join(dir, 'usage.json'), 'utf8'))
}
