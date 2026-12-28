// What the agents showed in the chat, at /artifact/<id>/<name>: sandboxed as on the desktop, or,
// with ?download, sent to be saved under its own name (a .docx a browser can't show is otherwise
// out of reach on a server). Only a file inside that artifact's own folder, and only for someone
// the core says sees the conversation it was shown in: anyone else gets a plain 404, as for a
// file that isn't there. The caller has already signed the request in (src/server/index.ts).
import { createReadStream, readFileSync, statSync } from 'node:fs'
import type { ServerResponse } from 'node:http'
import { basename, join, normalize, sep } from 'node:path'
import { ARTIFACT_CSP, attachment, BASE_HEADERS, decodedPath } from './guard'
import { readViewPage } from '../core/view-pages'
import { MINI_APP_CSP, wrapMiniApp } from '../shared/mini-app-kit'

const ARTIFACT = /^\/artifact\/([0-9a-f-]{36})\/([^/]+)$/

export interface ArtifactRoute {
  dataDir: string
  // Whether the person asking may see this artifact (the core's answer, src/server/people.ts Grants).
  may(id: string): Promise<boolean>
  // The content type a file is shown with, by its extension.
  type(path: string): string
}

// False when the address isn't an artifact's, for the caller to go on; otherwise it's answered.
export function serveArtifact(res: ServerResponse, url: URL, o: ArtifactRoute): boolean {
  const m = ARTIFACT.exec(url.pathname)
  if (!m) return false
  const notFound = (): void => void (!res.headersSent && res.writeHead(404, BASE_HEADERS).end())
  const dir = join(o.dataDir, 'artifacts', m[1]!)
  const name = decodedPath(m[2]!)
  const path = name === undefined ? '' : normalize(join(dir, name))
  if (!path.startsWith(dir + sep)) {
    notFound()
    return true
  }
  void o.may(m[1]!).then(
    (ok) => {
      if (!ok) return notFound()
      let size = -1
      try {
        const st = statSync(path)
        size = st.isFile() ? st.size : -1
      } catch {}
      if (size < 0) return notFound()
      const saving = url.searchParams.has('download')
      res.writeHead(200, {
        ...BASE_HEADERS,
        'content-length': String(size),
        ...(saving
          ? { 'content-type': 'application/octet-stream', 'content-disposition': attachment(basename(path)), 'content-security-policy': 'sandbox' }
          : { 'content-type': o.type(path), 'content-security-policy': ARTIFACT_CSP })
      })
      createReadStream(path).on('error', () => res.destroy()).pipe(res)
    },
    notFound
  )
  return true
}

const MINI_APP = /^\/app\/([0-9a-f-]{36})\/index\.html$/

// A mini-app's page at /app/<version>/index.html, with Tucano's kit around it (src/shared/mini-app-kit.ts):
// sandboxed with no origin and no network, framed only by the server's own page. Only for someone the core
// says sees the conversation it was made in; anyone else gets the same 404 as for a page that isn't there.
export function serveMiniApp(res: ServerResponse, url: URL, o: { dataDir: string; may(versionId: string): Promise<boolean> }): boolean {
  const m = MINI_APP.exec(url.pathname)
  if (!m) return false
  const notFound = (): void => void (!res.headersSent && res.writeHead(404, BASE_HEADERS).end())
  void o.may(m[1]!).then((ok) => {
    if (!ok) return notFound()
    let page: string
    try {
      page = readFileSync(join(o.dataDir, 'apps', m[1]!, 'index.html'), 'utf8')
    } catch {
      return notFound()
    }
    const body = Buffer.from(wrapMiniApp(page), 'utf8')
    res.writeHead(200, { ...BASE_HEADERS, 'content-type': 'text/html; charset=utf-8', 'content-length': String(body.length), 'cache-control': 'no-store', 'content-security-policy': `${MINI_APP_CSP}; frame-ancestors 'self'` })
    res.end(body)
  }, notFound)
  return true
}

const VIEW = /^\/view\/([0-9a-f]{64})\/index\.html$/

// A connector's view at /view/<page>/index.html, under the policy made from the domains it declared. Its own
// `sandbox` gives it an origin apart from this server's, however it is opened: it reads no cookie, storage or
// page of Tucano, and only the server's own page may frame it. Anyone who doesn't see it gets a plain 404.
export function serveView(res: ServerResponse, url: URL, o: { dataDir: string; may(page: string): Promise<boolean> }): boolean {
  const m = VIEW.exec(url.pathname)
  if (!m) return false
  const notFound = (): void => void (!res.headersSent && res.writeHead(404, BASE_HEADERS).end())
  void o.may(m[1]!).then((ok) => {
    const found = ok ? readViewPage(o.dataDir, m[1]!) : undefined
    if (!found) return notFound()
    const body = Buffer.from(found.html, 'utf8')
    res.writeHead(200, { ...BASE_HEADERS, 'content-type': 'text/html; charset=utf-8', 'content-length': String(body.length), 'cache-control': 'no-store', 'content-security-policy': `${found.csp}; frame-ancestors 'self'` })
    res.end(body)
  }, notFound)
  return true
}
