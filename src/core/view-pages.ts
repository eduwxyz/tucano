// The pages of connectors' views on disk (views/<hash>/), each with the policy it is served under. Apart from
// connector-views.ts because the window's process reads them too (main/index.ts), without the rest of the core.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { VIEW_PAGE, viewCsp, type ViewDomains } from '../shared/connector-views'
import type { Db } from './db'

const viewsDir = (dataDir: string): string => join(dataDir, 'views')

// The page and its policy, by their hash. The window's process serves them (main/index.ts).
export function keepPage(dataDir: string, html: string, domains: ViewDomains): string {
  const csp = viewCsp(domains)
  const page = createHash('sha256').update(csp).update('\0').update(html).digest('hex')
  const dir = join(viewsDir(dataDir), page)
  if (!existsSync(join(dir, 'csp.txt'))) {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    writeFileSync(join(dir, 'index.html'), html, { mode: 0o600 })
    writeFileSync(join(dir, 'csp.txt'), csp, { mode: 0o600 }) // last: a page without its policy is never served
  }
  return page
}

export function readViewPage(dataDir: string, page: string): { html: string; csp: string } | undefined {
  if (!VIEW_PAGE.test(page)) return undefined
  try {
    const dir = join(viewsDir(dataDir), page)
    return { html: readFileSync(join(dir, 'index.html'), 'utf8'), csp: readFileSync(join(dir, 'csp.txt'), 'utf8') }
  } catch {
    return undefined
  }
}

// The pages no view shows any more (their conversation, message or connector is gone) leave the disk.
export function sweepViewPages(db: Pick<Db, 'viewPages'>, dataDir: string): void {
  if (!existsSync(viewsDir(dataDir))) return
  const used = db.viewPages()
  for (const page of readdirSync(viewsDir(dataDir))) if (!used.has(page)) rmSync(join(viewsDir(dataDir), page), { recursive: true, force: true })
}
