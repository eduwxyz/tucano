// An approval answered from a notification's button (Aprovar or Recusar on the phone, or on a watch
// that mirrors it; src/core/push.ts buttonsFor): the phone posts the decision here with its own key,
// with no page open, and the core decides it as that person, with the same rules as the app's card.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { BASE_HEADERS, body } from './guard'

export const APPROVAL_PATH = /^\/api\/approvals\/([\w-]{1,100})$/

// One call to the core as the person who posted: its answer, or why there was none. A core's error is
// already in the person's words (errorFor: no path for anyone but the owner); `closed`: they are signed out.
export type CoreAnswer = { ok: true; result: unknown } | { ok: false; error: string; closed?: true }
export type CoreCall = (method: string, params: unknown) => Promise<CoreAnswer>

const json = (res: ServerResponse, status: number, value: unknown): void =>
  void res.writeHead(status, { ...BASE_HEADERS, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify(value))

export async function approvalRequest(req: IncomingMessage, res: ServerResponse, id: string, call: CoreCall): Promise<void> {
  if (req.method !== 'POST') return void res.writeHead(405, BASE_HEADERS).end()
  let decision: unknown
  try {
    decision = (JSON.parse(await body(req, 4 * 1024)) as { decision?: unknown } | null)?.decision
  } catch {
    return json(res, 400, { error: 'bad request' })
  }
  if (decision !== 'approved' && decision !== 'refused') return json(res, 400, { error: 'bad request' })
  const a = await call('decideApproval', { id, decision })
  if (a.ok) return json(res, 200, { ok: true })
  if (a.closed) return void res.writeHead(401, BASE_HEADERS).end()
  if (a.error === 'timeout') return json(res, 504, { error: 'timeout' })
  json(res, 400, { error: a.error }) // "Paste the key in the card…", "only they decide": the phone shows it
}

// A line to the core as a person: what the core says comes to onMessage, and onClose when the core
// ends it (the person removed, the key signed out). The server opens one on a port (src/server/index.ts),
// the computer's link to the phone on the workspace's process (src/main/home-link.ts).
export type OpenLine = (onMessage: (msg: unknown) => void, onClose: () => void) => { post(data: unknown): void; close(): void }

// One short line to the core, closed after its answer (or after `ms`): what a page's line does for a
// single request, for a caller with no page (a notification's button).
export function coreCaller(open: OpenLine, ms = 15_000): CoreCall {
  let seq = 0
  return (method, params) => {
    const id = ++seq
    return new Promise((resolve) => {
      let settled = false
      let line: { post(data: unknown): void; close(): void } | undefined
      let timer: ReturnType<typeof setTimeout> | undefined
      const finish = (a: CoreAnswer): void => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        line?.close()
        resolve(a)
      }
      line = open(
        (msg) => {
          // The person's events come down this line too: only the answer to this call counts.
          const m = msg as { id?: unknown; result?: unknown; error?: unknown } | null
          if (!m || typeof m !== 'object' || m.id !== id) return
          finish(typeof m.error === 'string' ? { ok: false, error: m.error } : { ok: true, result: m.result })
        },
        () => finish({ ok: false, error: 'closed', closed: true })
      )
      if (settled) return line.close()
      timer = setTimeout(() => finish({ ok: false, error: 'timeout' }), ms)
      line.post({ id, method, params })
    })
  }
}
