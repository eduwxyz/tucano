// A remote connector's server may answer a call in a stream of events, and that stream can end before the answer:
// a proxy tired of the silence, a server that restarted. If the server numbered the stream's events, the MCP SDK
// comes back for the rest (Last-Event-ID). If it didn't, the SDK drops the stream without a word and the call waits
// for its own limit, for nothing: the answer may only come in that stream (MCP's Streamable HTTP transport). This
// tells the call at once, in the words the SDK has for a connection that closed.
import type { StreamableHTTPReconnectionOptions } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { ErrorCode, type JSONRPCMessage, type RequestId } from '@modelcontextprotocol/sdk/types.js'

// How the SDK comes back to a stream: its own defaults, said here because after the last try nobody asks again.
export const COMING_BACK: StreamableHTTPReconnectionOptions = { initialReconnectionDelay: 1_000, maxReconnectionDelay: 30_000, reconnectionDelayGrowFactor: 1.5, maxRetries: 2 }
// Streams that ended with a way back, remembered in case it is refused. An answered call leaves its own here too.
const REMEMBERED = 100

const closed = (id: RequestId): JSONRPCMessage => ({ jsonrpc: '2.0', id, error: { code: ErrorCode.ConnectionClosed, message: 'Connection closed' } })

// The id of the last event that went by. In doubt (an event cut in half) there was one, and the call waits as always.
function eventIds(): { read: (bytes: Uint8Array) => void; last: () => string | undefined } {
  const text = new TextDecoder()
  const idIn = (l: string): string | undefined => /^id: ?(.+)$/.exec(l)?.[1]
  let line = ''
  let last: string | undefined
  return {
    read: (bytes) => {
      const lines = (line + text.decode(bytes, { stream: true })).split(/\r\n|[\r\n]/)
      line = lines.pop()!
      for (const l of lines) last = idIn(l) ?? last
      // An answer is one long line in many pieces: its start is enough to know that it isn't an id.
      if (!'id:'.startsWith(line.slice(0, 3))) line = line.slice(0, 3)
    },
    last: () => idIn(line) ?? last
  }
}

// The request a POST carries; a notification, or our answer to the server, has none to fail.
function requestOf(body: unknown): RequestId | undefined {
  const m = typeof body === 'string' ? (JSON.parse(body) as { id?: RequestId; method?: string }) : undefined
  return m?.method === undefined ? undefined : m.id
}

// `fetchFn`, for one connection. `tell` hands the client a message as if the server had sent it.
export function failingCutCalls(fetchFn: typeof fetch, tell: (m: JSONRPCMessage) => void): typeof fetch {
  const ended = new Map<string, { call: RequestId; refusals: number }>() // by the id of the stream's last event

  const watched = (r: Response, call: RequestId, resumed: boolean, signal?: AbortSignal | null): Response => {
    const reader = r.body!.getReader()
    const ids = eventIds()
    // Ended or broken off, it ends the same for the SDK, which then reads all that arrived before. Without ids there is
    // no way back, and the call is told, at the end of the stream itself: that can't pass an answer still on its way,
    // and says nothing to a call already answered. After coming back once, the SDK goes on asking with or without ids:
    // that call waits as always.
    const end = (out: ReadableStreamDefaultController<Uint8Array>): void => {
      const last = ids.last()
      if (last !== undefined) {
        ended.set(last, { call, refusals: 0 })
        if (ended.size > REMEMBERED) ended.delete(ended.keys().next().value!)
      } else if (!resumed) out.enqueue(new TextEncoder().encode(`\n\ndata: ${JSON.stringify(closed(call))}\n\n`))
      out.close()
    }
    const body = new ReadableStream<Uint8Array>({
      pull: async (out) => {
        const piece = await reader.read().catch((e: unknown) => {
          if (signal?.aborted) throw e // closed by us: every call was told already
          return { value: undefined }
        })
        if (!piece.value) return end(out)
        ids.read(piece.value)
        out.enqueue(piece.value)
      },
      cancel: (why) => reader.cancel(why)
    })
    return new Response(body, { status: r.status, headers: r.headers })
  }

  return async (input, init) => {
    const from = init?.method === 'GET' ? new Headers(init.headers).get('last-event-id') : null
    const back = from === null ? undefined : ended.get(from)
    if (!back) {
      const r = await fetchFn(input, init)
      const call = init?.method === 'POST' && r.ok && r.body && /^\s*text\/event-stream\b/i.test(r.headers.get('content-type') ?? '') ? requestOf(init.body) : undefined
      return call === undefined ? r : watched(r, call, false, init?.signal)
    }
    // The SDK coming back for the rest of an answer. A 405 it takes as "no streams here" and stops; anything else
    // that fails it tries again, so many times.
    const refused = (forGood: boolean): void => {
      if (!forGood && ++back.refusals < COMING_BACK.maxRetries) return
      ended.delete(from!)
      tell(closed(back.call))
    }
    let r: Response
    try {
      r = await fetchFn(input, init)
    } catch (e) {
      refused(false)
      throw e
    }
    if (r.status >= 400) refused(r.status === 405)
    if (!r.ok || !r.body) return r
    ended.delete(from!)
    return watched(r, back.call, true, init?.signal)
  }
}
