// Meta's official WhatsApp API calls a server at /whatsapp/webhook: a GET handshake and POSTs of events,
// signed with the app's secret. No sign-in (Meta has none): the core checks the verify token and the
// signature (src/core/whatsapp/cloud-hook.ts). Only behind https (TUCANO_URL); elsewhere the core uses the
// relay on tucano.sh. A POST without a well-formed signature is refused before its body is read.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { BASE_HEADERS } from './guard'

export const WHATSAPP_PATH = '/whatsapp/webhook'
const MAX_BODY = 1024 * 1024

type Ask = (msg: Record<string, unknown>, timeoutMs: number) => Promise<{ status: number; body: string } | undefined>

export function whatsappRequest(req: IncomingMessage, res: ServerResponse, url: URL, ask: Ask, trustProxy = false): void {
  const answer = (status: number, text = ''): void => void (res.headersSent || res.writeHead(status, { ...BASE_HEADERS, 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }).end(text))
  if (req.method !== 'GET' && req.method !== 'POST') return answer(405)
  if (trustProxy && req.headers['x-forwarded-proto'] === 'http') return answer(403)
  const query = url.search.slice(1, 2_001)
  const sig = req.headers['x-hub-signature-256']
  const forward = (body: Buffer): void =>
    void ask({ type: 'whatsapp-webhook', method: req.method, query, body: body.toString('base64'), ...(typeof sig === 'string' ? { signature: sig } : {}) }, 10_000).then(
      (out) => (out ? answer(out.status, out.body) : answer(503)),
      () => answer(503)
    )
  if (req.method === 'GET') return forward(Buffer.alloc(0))
  if (typeof sig !== 'string' || !/^sha256=[0-9a-f]{64}$/i.test(sig)) {
    answer(401)
    req.resume()
    return
  }
  if (Number(req.headers['content-length'] ?? 0) > MAX_BODY) {
    res.once('finish', () => req.destroy()) // the answer goes first, then the upload is cut
    answer(413)
    return
  }
  const chunks: Buffer[] = []
  let size = 0
  req.on('data', (c: Buffer) => {
    size += c.length
    if (size > MAX_BODY) {
      answer(413)
      req.destroy() // too big: stop the upload here instead of reading the rest of it
      return
    }
    chunks.push(c)
  })
  req.on('error', () => answer(400))
  req.on('end', () => {
    if (size <= MAX_BODY) forward(Buffer.concat(chunks))
  })
}
