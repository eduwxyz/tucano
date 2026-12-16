// A routine's address from outside ("Receber de fora", src/core/hooks-outside.ts) on a server: anyone
// on the internet may call it, so there's no sign-in; what counts is the address's long random id,
// and the core's checks (a limit per minute, the signature once a secret is saved, the same delivery
// once). Only behind https (TUCANO_URL): on plain http the route isn't there, and the core uses the
// relay on tucano.sh instead.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { BASE_HEADERS } from './guard'

export const HOOK_PATH = /^\/gatilho\/([\w-]{22,64})$/
const MAX_BODY = 64 * 1024

type Ask = (msg: Record<string, unknown>, timeoutMs: number) => Promise<{ status: number; text: string } | undefined>

export function hookRequest(req: IncomingMessage, res: ServerResponse, address: string, ip: string, ask: Ask, trustProxy = false): void {
  const answer = (status: number, text: string): void => void (res.headersSent || res.writeHead(status, { ...BASE_HEADERS, 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }).end(text))
  if (req.method !== 'POST') return answer(405, 'Use POST.\n')
  // Behind a proxy, a call that reached it over plain http doesn't count.
  if (trustProxy && req.headers['x-forwarded-proto'] === 'http') return answer(403, 'Use https.\n')
  const chunks: Buffer[] = []
  let size = 0
  req.on('data', (c: Buffer) => {
    size += c.length
    if (size <= MAX_BODY) chunks.push(c)
  })
  req.on('error', () => answer(400, ''))
  req.on('end', () => {
    if (size > MAX_BODY) return answer(413, 'Grande demais (máx. 64 KB). · Too big (max. 64 KB).\n')
    void ask({ type: 'hook', address, headers: req.headers, body: Buffer.concat(chunks).toString('base64'), ip }, 15_000).then((out) =>
      out ? answer(out.status, out.text) : answer(503, 'O Tucano não respondeu. · Tucano didn’t answer.\n')
    )
  })
}
