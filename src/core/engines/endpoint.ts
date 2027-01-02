// Agents on an address in OpenAI's format, with no harness: OpenRouter, OmniRoute, Ollama, LM Studio,
// vLLM, or a company's own proxy. A harness gives the app two things here, the model loop and a
// subscription's login; an address with a key needs no login, and the loop is this file. Every tool an
// agent has already comes from the app's own gateway (turn.mcpUrl), so the loop lists them there, sends
// them with each call to /chat/completions, runs the ones the model asks for through the same gateway
// (approvals, limits and logs as with any harness) and calls again, until the model answers in words.
// Nothing is kept between turns: every turn carries the whole conversation (the engine has no sessions).
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { request } from 'node:http'
import { Readable } from 'node:stream'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { L } from '../../shared/lang'
import { CONNECTOR_TIMEOUT_MAX_S, type Effort } from '../../shared/types'
import { wholeText } from '../../shared/whole-characters'
import type { Engine, EngineEvent, Turn, Usage } from './types'

export interface EndpointTarget {
  baseUrl: string // up to and including /v1, as the provider documents it (https://openrouter.ai/api/v1)
  key?: string // none for a local server that asks for none
}

const MAX_TOOL_RESULT = 60_000 // characters of one tool's result sent back to the model
// How long one tool may take: what a connector can be set to, and what Claude Code and Codex are told
// to wait. Without it the MCP client gives up after a minute, while the tool goes on running.
const TOOL_TIMEOUT_MS = CONNECTOR_TIMEOUT_MAX_S * 1000

// Every tool sent here goes with every call, schema and all. The ones the gateway doesn't mark as
// always loaded (connector tools not used lately) wait behind a search instead, as tool search does
// for Claude Code. The two functions below and the list of names, which goes with the system prompt
// (some providers cap the length of a function's description), never change during a reply, so the
// provider's prompt cache holds from one call to the next.
// Hiding them costs a call more (the search), which sends the rest of the prompt again: under about
// this much schema (some 6k tokens) they go as they are.
export const SEARCH_ABOVE_CHARS = 24_000
const SEARCH_RESULTS = 5
const SEARCH_TOOLS = 'search_tools'
const CALL_TOOL = 'call_tool'
type ListedTool = { name: string; description?: string; inputSchema?: unknown; _meta?: Record<string, unknown> }
type FunctionDef = { type: 'function'; function: { name: string; description: string; parameters: unknown } }

// The agent's effort goes as OpenAI's format has it (reasoning_effort, with the same four names). What
// each model takes is known to no list here, so these are the values to try, in order: a model that
// stops at high gets Extra high as High, and one with no reasoning runs with none, as it did before.
// Medium, where every agent starts, isn't sent: the model runs at its own default, which for some is
// no reasoning at all, and asking for medium would make those slower and dearer without anyone asking.
export function effortsToTry(effort: Effort): (Effort | undefined)[] {
  return effort === 'medium' ? [undefined] : effort === 'xhigh' ? ['xhigh', 'high', undefined] : [effort, undefined]
}
// How a server refuses a field or a value it doesn't take, before running anything. Each one says it
// in its own words, so the words aren't read: the call goes again with the next value to try, which
// costs a refused call more when the refusal was about something else.
const REFUSED = [400, 422]

// The hidden tools that best match the words asked for: a whole name wins, then words in the name,
// then words in the description.
export function searchTools(tools: ListedTool[], query: string): ListedTool[] {
  const fold = (s: string): string => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
  const words = fold(query).split(/[^a-z0-9_]+/).flatMap((w) => [w, ...w.split('_')]).filter((w) => w.length > 1)
  return tools
    .map((tool) => {
      const name = fold(tool.name)
      const text = fold(tool.description ?? '')
      const score = words.reduce((n, w) => n + (name === w ? 100 : name.includes(w) ? 3 : text.includes(w) ? 1 : 0), 0)
      return { tool, score }
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, SEARCH_RESULTS)
    .map((x) => x.tool)
}

const searchFunctions = (): FunctionDef[] => [
  {
    type: 'function',
    function: {
      name: SEARCH_TOOLS,
      description: L('core.engines.endpoint.searchToolsDescription'),
      parameters: { type: 'object', properties: { query: { type: 'string', description: L('core.engines.endpoint.searchToolsQuery') } }, required: ['query'] }
    }
  },
  {
    type: 'function',
    function: {
      name: CALL_TOOL,
      description: L('core.engines.endpoint.callToolDescription'),
      parameters: { type: 'object', properties: { name: { type: 'string', description: L('core.engines.endpoint.callToolName') }, arguments: { type: 'object', description: L('core.engines.endpoint.callToolArguments') } }, required: ['name', 'arguments'] }
    }
  }
]

// extra_content is what a provider hangs on a call beyond OpenAI's format. Gemini puts its thought
// signature there (google.thought_signature) and, from Gemini 3 on, answers 400 to a call that comes
// back without it. It goes back as it came, and only when it came: other servers never see the field.
type Extra = Record<string, unknown>
type ToolCall = { id: string; type: 'function'; function: { name: string; arguments: string }; extra_content?: Extra }
type Part = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }
type ChatMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string | Part[] }
  | { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string }
type Chunk = {
  choices?: { delta?: { content?: string | null; tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string }; extra_content?: Extra }[] }; message?: { content?: string | null; tool_calls?: ToolCall[] }; finish_reason?: string | null }[]
  usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number }; cost?: number }
  error?: { message?: string }
}

// OpenAI's function names: letters, digits, _ and -, 64 at most. The gateway's are, today; one that
// isn't gets a name that is, and the call goes back under its own.
export function functionName(name: string): string {
  const clean = name.replace(/[^a-zA-Z0-9_-]/g, '_')
  return clean.length <= 64 ? clean : `${clean.slice(0, 55)}_${createHash('sha1').update(name).digest('hex').slice(0, 8)}`
}

// fetch for the app's own gateway. Node's gives up when a response takes five minutes to start, and the
// gateway only answers once the tool is done. It is on this computer, so plain node:http, which waits,
// is all it takes.
export function patientFetch(url: string | URL, init: RequestInit = {}): Promise<Response> {
  return new Promise((resolve, reject) => {
    const req = request(url, { method: init.method ?? 'GET', headers: Object.fromEntries(new Headers(init.headers)), signal: init.signal ?? undefined, agent: false }, (res) => {
      const status = res.statusCode ?? 500
      const empty = status === 204 || status === 205 || status === 304
      if (empty) res.resume()
      resolve(new Response(empty ? null : (Readable.toWeb(res) as ReadableStream), { status, headers: res.headers as Record<string, string> }))
    })
    req.on('error', reject)
    req.end((init.body as string | undefined) ?? undefined)
  })
}

// The person's words, with the images of the conversation after them (a model with no eyes for them is
// told by the provider, in the error it answers with).
export function userContent(turn: Pick<Turn, 'prompt' | 'images'>, read: (path: string) => Buffer = readFileSync): string | Part[] {
  if (!turn.images?.length) return turn.prompt
  const pictures: Part[] = []
  for (const img of turn.images) {
    try {
      pictures.push({ type: 'image_url', image_url: { url: `data:${img.mime};base64,${read(img.path).toString('base64')}` } })
    } catch {
      // gone from the disk meanwhile: the words go without it
    }
  }
  return pictures.length ? [{ type: 'text', text: turn.prompt }, ...pictures] : turn.prompt
}

// The events of a streamed answer ("data: {…}" lines), or the whole answer when the server didn't stream.
async function* chunks(res: Response): AsyncIterable<Chunk> {
  if (!(res.headers.get('content-type') ?? '').includes('event-stream')) {
    yield (await res.json()) as Chunk
    return
  }
  const reader = res.body!.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { value, done } = await reader.read()
    buffer += decoder.decode(value, { stream: !done })
    let nl: number
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim()
      buffer = buffer.slice(nl + 1)
      if (!line.startsWith('data:')) continue
      const data = line.slice(5).trim()
      if (data === '[DONE]') return
      try {
        yield JSON.parse(data) as Chunk
      } catch {
        // a keep-alive or a comment some servers send between events
      }
    }
    if (done) return
  }
}

// What the provider said when it refused, in a sentence: its own message when it gives one.
async function refusal(res: Response): Promise<string> {
  const body = await res.text().catch(() => '')
  let said = ''
  try {
    const j = JSON.parse(body) as { error?: { message?: string } | string; message?: string }
    said = typeof j.error === 'string' ? j.error : (j.error?.message ?? j.message ?? '')
  } catch {
    said = body.slice(0, 300)
  }
  const why =
    res.status === 401 || res.status === 403
      ? L('core.engines.endpoint.endpointRefusedTheKey')
      : res.status === 404
        ? L('core.engines.endpoint.endpointFoundNoSuchModel')
        : res.status === 429
          ? L('core.engines.endpoint.endpointAskedToWaitRateLimit')
          : L('core.engines.endpoint.endpointAnsweredStatus', { status: res.status })
  // `why` is in the app's language. The status goes as is, so a limit or a busy service is still known
  // for what it is (src/shared/errors.ts): tried again later, or passed to the reserve model.
  const line = res.status === 429 || res.status >= 500 ? `${why} (HTTP ${res.status})` : why
  return said.trim() ? `${line}: ${said.trim()}` : line
}

const textOf = (r: unknown): string => {
  const content = (r as { content?: { type?: string; text?: string }[] }).content ?? []
  const text = content.map((c) => (c.type === 'text' || c.text ? (c.text ?? '') : `[${c.type}]`)).join('\n')
  return (r as { isError?: boolean }).isError ? `Error: ${text}` : text
}

export function endpointEngine(target: () => Promise<EndpointTarget | undefined>, f: typeof fetch = fetch): Engine {
  // What a model took in place of an effort it refused, while the app is open: later turns skip the refused calls.
  const took = new Map<string, Effort | undefined>()
  return {
    id: 'endpoint',
    async *run(turn: Turn): AsyncIterable<EngineEvent> {
      const t = await target()
      if (!t?.baseUrl) {
        yield { type: 'error', message: L('core.engines.endpoint.noEndpointSetUpAddItsAddress') }
        return
      }
      const url = `${t.baseUrl.replace(/\/+$/, '')}/chat/completions`
      const headers: Record<string, string> = { 'content-type': 'application/json', accept: 'text/event-stream, application/json', 'x-title': 'Tucano', 'http-referer': 'https://tucano.sh' }
      if (t.key) headers['authorization'] = `Bearer ${t.key}`

      // The tools of this turn, as the gateway has them.
      let client: Client | undefined
      const tools: FunctionDef[] = []
      let hidden: ListedTool[] = [] // reached through search_tools and call_tool
      const names = new Map<string, string>() // the name the model sees → the gateway's
      try {
        if (turn.mcpUrl) {
          client = new Client({ name: 'tucano-endpoint', version: '1.0.0' })
          await client.connect(new StreamableHTTPClientTransport(new URL(turn.mcpUrl), { fetch: patientFetch }))
          const listed: ListedTool[] = (await client.listTools()).tools
          const later = listed.filter((t) => !t._meta?.['anthropic/alwaysLoad'])
          const weight = later.reduce((n, t) => n + JSON.stringify({ name: t.name, description: t.description, parameters: t.inputSchema }).length, 0)
          hidden = weight > SEARCH_ABOVE_CHARS ? later : []
          for (const tool of listed) {
            const name = functionName(tool.name)
            names.set(name, tool.name)
            if (hidden.includes(tool)) continue
            tools.push({ type: 'function', function: { name, description: tool.description ?? '', parameters: tool.inputSchema ?? { type: 'object', properties: {} } } })
          }
          if (hidden.length) tools.push(...searchFunctions())
        }
      } catch (e) {
        await client?.close().catch(() => {})
        yield { type: 'error', message: L('core.engines.endpoint.iCouldntOpenTheAppsTools', { message: e instanceof Error ? e.message : String(e) }) }
        return
      }

      // One tool the model asked for. Whatever it asks goes through the gateway under its own name, so
      // approvals, limits and the steps shown in the conversation don't know a search was in between.
      const run = async (gateway: Client, asked: string, args: Record<string, unknown>): Promise<string> => {
        let name = asked
        let input = args
        if (hidden.length && asked === SEARCH_TOOLS) {
          const found = searchTools(hidden, String(args['query'] ?? ''))
          if (!found.length) return L('core.engines.endpoint.noToolMatches')
          return JSON.stringify(found.map((t) => ({ name: functionName(t.name), description: t.description ?? '', parameters: t.inputSchema ?? {} })))
        }
        if (hidden.length && asked === CALL_TOOL) {
          name = String(args['name'] ?? '')
          if (!names.has(name)) return `Error: ${L('core.engines.endpoint.noToolMatches')}`
          // Some models send the arguments as text with the JSON inside.
          const given = args['arguments'] ?? {}
          input = (typeof given === 'string' ? JSON.parse(given || '{}') : given) as Record<string, unknown>
        }
        return textOf(await gateway.callTool({ name: names.get(name) ?? name, arguments: input }, undefined, { timeout: TOOL_TIMEOUT_MS, signal: turn.signal }))
      }

      const messages: ChatMessage[] = [
        { role: 'system', content: hidden.length ? `${turn.system}\n\n${L('core.engines.endpoint.toolsBehindSearch', { names: hidden.map((t) => functionName(t.name)).join(', ') })}` : turn.system },
        { role: 'user', content: userContent(turn) }
      ]
      const usage: Usage = { inputTokens: 0, cacheReadTokens: 0, outputTokens: 0 }
      let cost = 0
      const effortKey = `${url} ${turn.model} ${turn.effort}`
      let efforts = took.has(effortKey) ? [took.get(effortKey)] : effortsToTry(turn.effort)
      const post = (): Promise<Response> =>
        f(url, { method: 'POST', headers, body: JSON.stringify({ model: turn.model, messages, ...(tools.length ? { tools } : {}), ...(efforts[0] ? { reasoning_effort: efforts[0] } : {}), stream: true, stream_options: { include_usage: true } }, wholeText), signal: turn.signal })
      try {
        // No cap on the calls: the model goes on until it answers in words, or the person stops it.
        for (let step = 0; ; step++) {
          let res: Response
          try {
            res = await post()
            // Only the reply's first call can be refused for the effort: the ones after it carry the same.
            while (step === 0 && efforts.length > 1 && REFUSED.includes(res.status)) {
              await res.body?.cancel().catch(() => {})
              efforts = efforts.slice(1)
              res = await post()
              if (res.ok) took.set(effortKey, efforts[0])
            }
          } catch (e) {
            if (turn.signal.aborted) return
            yield { type: 'error', message: L('core.engines.endpoint.iCouldntReachTheEndpoint', { host: new URL(url).host, message: e instanceof Error ? e.message : String(e) }) }
            return
          }
          if (!res.ok) {
            yield { type: 'error', message: await refusal(res) }
            return
          }
          // One answer: its words as they come, and the tool calls it builds piece by piece.
          let said = ''
          const calls: { id: string; name: string; args: string; extra?: Extra }[] = []
          // The call's usage is the last one it sent: most servers send it once, at the end, but some (vLLM
          // with continuous usage stats) repeat the running totals on every chunk, and adding those up
          // counted a short answer as millions of tokens.
          let spent: Chunk['usage']
          for await (const c of chunks(res)) {
            if (c.error?.message) {
              yield { type: 'error', message: c.error.message }
              return
            }
            if (c.usage) spent = c.usage
            const choice = c.choices?.[0]
            // A server that didn't stream sends the whole message at once.
            const whole = choice?.message
            if (whole) {
              if (whole.content) {
                said += whole.content
                yield { type: 'text', delta: whole.content }
              }
              for (const tc of whole.tool_calls ?? []) calls.push({ id: tc.id, name: tc.function.name, args: tc.function.arguments ?? '', extra: tc.extra_content })
              continue
            }
            const delta = choice?.delta
            if (delta?.content) {
              said += delta.content
              yield { type: 'text', delta: delta.content }
            }
            for (const tc of delta?.tool_calls ?? []) {
              const i = tc.index ?? calls.length
              const call = (calls[i] ??= { id: '', name: '', args: '' })
              if (tc.id) call.id = tc.id
              if (tc.function?.name) call.name += tc.function.name
              if (tc.function?.arguments) call.args += tc.function.arguments
              if (tc.extra_content) call.extra = { ...call.extra, ...tc.extra_content }
            }
          }
          if (spent) {
            usage.inputTokens += spent.prompt_tokens ?? 0
            usage.outputTokens += spent.completion_tokens ?? 0
            usage.cacheReadTokens += spent.prompt_tokens_details?.cached_tokens ?? 0
            cost += spent.cost ?? 0
          }
          const asked = calls.filter((c) => c.name)
          if (!asked.length) {
            yield { type: 'done', text: said, usage: { ...usage, ...(cost ? { apiCostUsd: cost } : {}) } }
            return
          }
          // The tools it asked for, each through the gateway, and their results back to it.
          asked.forEach((c, i) => (c.id ||= `call_${step}_${i}`))
          messages.push({ role: 'assistant', content: said || null, tool_calls: asked.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.args || '{}' }, ...(c.extra ? { extra_content: c.extra } : {}) })) })
          for (const call of asked) {
            if (turn.signal.aborted) return
            let out: string
            try {
              const args = call.args.trim() ? (JSON.parse(call.args) as Record<string, unknown>) : {}
              out = client ? await run(client, call.name, args) : L('core.engines.endpoint.thereAreNoToolsInThisTurn')
            } catch (e) {
              out = `Error: ${e instanceof SyntaxError ? L('core.engines.endpoint.argumentsAreNotValidJson') : e instanceof Error ? e.message : String(e)}`
            }
            messages.push({ role: 'tool', tool_call_id: call.id, content: out.length > MAX_TOOL_RESULT ? `${out.slice(0, MAX_TOOL_RESULT)}\n[…]` : out })
          }
          yield { type: 'progress', tokens: usage.inputTokens + usage.outputTokens, cacheRead: usage.cacheReadTokens }
        }
      } finally {
        await client?.close().catch(() => {})
      }
    }
  }
}
