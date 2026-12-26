// What a file or a link says, as text the wiki's curator can read: PDF (unpdf, no worker),
// Word (mammoth), spreadsheets (exceljs, each sheet a table), CSV, plain text and Markdown;
// a web page through Readability, so only its main content comes along. All in the core,
// nothing leaves the computer except the fetch of the link itself.
import { extname } from 'node:path'
import { L, locale } from '../shared/lang'
import { MAX_WIKI_FILE } from '../shared/rpc-shapes'
import { safeFetch } from './safe-fetch'
import { zipFromBuffer } from './zip'

export const MAX_FILE = MAX_WIKI_FILE
export const MAX_TEXT = 400_000 // characters kept from one source
const TEXT = new Set(['.txt', '.md', '.markdown', '.json', '.log', '.yml', '.yaml'])
export const ACCEPTS = ['.pdf', '.docx', '.xlsx', '.csv', ...TEXT]

const clip = (s: string): string => {
  const t = s.replace(/\r\n/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  return t.length > MAX_TEXT ? `${t.slice(0, MAX_TEXT)}\n\n${L('core.wikiExtract.restOfTheTextWasCut')}` : t
}

// A grid as a Markdown table; a long one keeps its first rows.
function table(rows: string[][], max = 400): string {
  let width = 0
  for (const r of rows) width = Math.max(width, r.length)
  if (!width) return ''
  const cell = (v: string): string => v.replace(/\|/g, '\\|').replace(/\n/g, ' ').trim()
  const pad = (r: string[]): string[] => Array.from({ length: width }, (_, k) => cell(r[k] ?? ''))
  const [head, ...body] = rows
  const lines = [`| ${pad(head!).join(' | ')} |`, `| ${Array(width).fill('---').join(' | ')} |`, ...body.slice(0, max).map((r) => `| ${pad(r).join(' | ')} |`)]
  if (body.length > max) lines.push(L('core.wikiExtract.bodycountMoreRowsLeftOut', { bodyCount: body.length - max }))
  return lines.join('\n')
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  const sep = (text.split('\n')[0]!.match(/;/g)?.length ?? 0) > (text.split('\n')[0]!.match(/,/g)?.length ?? 0) ? ';' : ','
  let row: string[] = []
  let cur = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') (cur += '"'), i++
      else if (ch === '"') quoted = false
      else cur += ch
    } else if (ch === '"') quoted = true
    else if (ch === sep) row.push(cur), (cur = '')
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cur), rows.push(row), (row = []), (cur = '')
    } else cur += ch
  }
  if (cur || row.length) row.push(cur), rows.push(row)
  return rows.filter((r) => r.some((c) => c.trim()))
}

// A .docx or .xlsx is a zip. Before handing one to a parser, its own table of contents says how big it
// gets once opened: a few kilobytes can unpack into gigabytes and take the whole app down with them.
export const MAX_UNZIPPED = 200 * 1024 * 1024
const MAX_ZIP_ENTRIES = 5000
export function checkZip(data: Buffer): void {
  const tooBig = (): Error => new Error(L('core.wikiExtract.thisFileIsTooBigInsideTo'))
  let end = -1
  for (let k = data.length - 22; k >= 0 && k >= data.length - 22 - 65535; k--) if (data.readUInt32LE(k) === 0x06054b50) { end = k; break }
  if (end < 0) return // not a zip we can read the contents of: the parser says what's wrong with it
  const entries = data.readUInt16LE(end + 10)
  let at = data.readUInt32LE(end + 16)
  if (entries === 0xffff || at === 0xffffffff || entries > MAX_ZIP_ENTRIES) throw tooBig()
  let total = 0
  for (let k = 0; k < entries; k++) {
    if (at + 46 > data.length || data.readUInt32LE(at) !== 0x02014b50) return
    const size = data.readUInt32LE(at + 24)
    if (size === 0xffffffff) throw tooBig()
    total += size
    if (total > MAX_UNZIPPED) throw tooBig()
    at += 46 + data.readUInt16LE(at + 28) + data.readUInt16LE(at + 30) + data.readUInt16LE(at + 32)
  }
}

export async function extractFile(name: string, data: Buffer): Promise<string> {
  if (data.length > MAX_FILE) throw new Error(L('core.wikiExtract.fileIsOverMaxfileMb', { maxFile: MAX_FILE / 1024 / 1024 }))
  const ext = extname(name).toLowerCase()
  if (ext === '.pdf') {
    const { extractText, getDocumentProxy } = await import('unpdf')
    const pdf = await getDocumentProxy(new Uint8Array(data))
    const { text } = await extractText(pdf, { mergePages: false })
    const pages = (Array.isArray(text) ? text : [text]).map((t, k) => `${L('core.wikiExtract.page')} ${k + 1}\n\n${t}`)
    const out = clip(pages.join('\n\n'))
    if (out.replace(/(Página|Page) \d+/g, '').trim().length < 20) throw new Error(L('core.wikiExtract.thisPdfHasNoTextItMustBe'))
    return out
  }
  if (ext === '.docx') {
    checkZip(data)
    const mammoth = await import('mammoth')
    const { value } = await mammoth.extractRawText({ buffer: data })
    return clip(value)
  }
  if (ext === '.xlsx') {
    checkZip(data)
    const { default: ExcelJS } = await import('exceljs')
    const book = new ExcelJS.Workbook()
    await book.xlsx.load(data as unknown as ArrayBuffer)
    const parts: string[] = []
    book.eachSheet((sheet) => {
      const rows: string[][] = []
      sheet.eachRow({ includeEmpty: false }, (row) => {
        const values = (row.values as unknown[]).slice(1)
        rows.push(values.map((v) => (v == null ? '' : typeof v === 'object' && v && 'text' in v ? String((v as { text: unknown }).text) : typeof v === 'object' && v && 'result' in v ? String((v as { result: unknown }).result) : v instanceof Date ? v.toLocaleDateString(locale()) : String(v))))
      })
      if (rows.length) parts.push(`## ${sheet.name}\n\n${table(rows)}`)
    })
    return clip(parts.join('\n\n'))
  }
  if (ext === '.csv') return clip(table(parseCsv(data.toString('utf8'))))
  if (TEXT.has(ext) || !ext) return clip(data.toString('utf8'))
  throw new Error(L('core.wikiExtract.iCantReadExtFilesYetPdfWord', { ext }))
}

// What has no known kind but reads as plain text (code, a config, a log): no NUL byte and valid UTF-8 at the start.
export const looksLikeText = (data: Buffer): boolean => {
  const head = data.subarray(0, 8192)
  return !head.includes(0) && !head.toString('utf8').includes('\uFFFD')
}

// A file attached to a message, as text for the agent. A .zip is opened in memory: first the list of what's in
// it, then the text of each file extractFile reads (or that is plain text). Every cap is checked against the
// zip's own table of contents before an entry is inflated, and a zip inside the zip is only listed, never opened.
// The wiki and Documents don't take a .zip: they call extractFile.
export const MAX_ZIP_READ = 200 // entries read from one .zip
const IMAGES = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.heic', '.heif', '.bmp', '.tif', '.tiff', '.ico'])
const size = (n: number): string => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)

export async function extractAttachment(name: string, data: Buffer): Promise<string> {
  if (extname(name).toLowerCase() !== '.zip') return extractFile(name, data)
  if (data.length > MAX_FILE) throw new Error(L('core.wikiExtract.fileIsOverMaxfileMb', { maxFile: MAX_FILE / 1024 / 1024 }))
  const zip = zipFromBuffer(data) // throws, saying the zip is broken
  const list: string[] = []
  const parts: string[] = []
  let read = 0
  let unzipped = 0
  let chars = 0
  for (const e of [...zip.entries.values(), ...zip.locked]) {
    const path = e.name.replace(/\\/g, '/')
    if (path.startsWith('__MACOSX/') || /(^|\/)\.DS_Store$/.test(path)) continue
    const ext = extname(path).toLowerCase()
    // Why this one isn't read, decided from the table of contents alone; undefined: read it.
    const skip = (): string | undefined => {
      if (path.startsWith('/') || /^[A-Za-z]:/.test(path) || path.split('/').includes('..')) return L('core.wikiExtract.zipSkipPath')
      if (zip.locked.includes(e)) return L('core.wikiExtract.zipSkipLocked')
      if (ext === '.zip') return L('core.wikiExtract.zipSkipZip')
      if (IMAGES.has(ext)) return L('core.wikiExtract.zipSkipImage')
      if (e.size > MAX_FILE) return L('core.wikiExtract.fileIsOverMaxfileMb', { maxFile: MAX_FILE / 1024 / 1024 })
      if (read >= MAX_ZIP_READ) return L('core.wikiExtract.zipSkipCount', { max: MAX_ZIP_READ })
      if (unzipped + e.size > MAX_UNZIPPED || chars >= MAX_TEXT) return L('core.wikiExtract.zipSkipTotal')
      return undefined
    }
    let why = skip()
    if (!why) {
      read++
      unzipped += e.size
      try {
        const bytes = zip.read(e.name, MAX_FILE)!
        // A kind extractFile reads goes through it (a scanned PDF says why it can't); anything else only as plain text.
        let text: string
        if (ACCEPTS.includes(ext)) text = await extractFile(path, bytes)
        else if (looksLikeText(bytes)) text = bytes.toString('utf8')
        else throw new Error(L('core.wikiExtract.zipSkipBinary'))
        if (text.trim()) {
          parts.push(`## ${path}\n\n${text.trim()}`)
          chars += text.length
        } else why = L('core.wikiExtract.zipSkipEmpty')
      } catch (err) {
        why = (err instanceof Error ? err.message : String(err)).split('\n')[0]!.slice(0, 160)
      }
    }
    list.push(`- ${path} (${size(e.size)})${why ? ` — ${why}` : ''}`)
  }
  if (!list.length) return L('core.wikiExtract.zipIsEmpty')
  return clip([L('core.wikiExtract.zipFiles', { n: list.length }), list.join('\n'), ...parts].join('\n\n'))
}

export type Fetcher = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>

// A web page's main content, and its title. Fetched through the guard against the inside (see
// safe-fetch) unless the caller passes the plain fetch: the desktop's own person, on their computer.
export async function extractLink(url: string, fetcher: Fetcher = safeFetch()): Promise<{ title: string; text: string }> {
  if (!/^https?:\/\//i.test(url)) throw new Error(L('core.wikiExtract.linkMustStartWithHttpOrHttps'))
  const res = await fetcher(url, { headers: { 'user-agent': 'Mozilla/5.0 (Tucano wiki)', accept: 'text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.8' }, signal: AbortSignal.timeout(30_000) })
  if (!res.ok) throw new Error(L('core.wikiExtract.pageAnsweredStatus', { status: res.status }))
  const type = res.headers.get('content-type') ?? ''
  const buf = Buffer.from(await res.arrayBuffer())
  if (buf.length > MAX_FILE) throw new Error(L('core.wikiExtract.pageIsOver20Mb'))
  const last = new URL(res.url || url).pathname.split('/').pop() || 'arquivo'
  if (type.includes('pdf')) return { title: decodeURIComponent(last), text: await extractFile(`${last}.pdf`, buf) }
  if (!type.includes('html')) return { title: decodeURIComponent(last), text: clip(buf.toString('utf8')) }
  const { parseHTML } = await import('linkedom')
  const { Readability } = await import('@mozilla/readability')
  const { document } = parseHTML(buf.toString('utf8'))
  const article = new Readability(document as unknown as Document).parse()
  const title = (article?.title || document.querySelector('title')?.textContent || new URL(url).hostname).trim()
  // Paragraph by paragraph, so the curator sees the shape of the text.
  const html = article?.content ?? document.body?.innerHTML ?? ''
  const { document: doc } = parseHTML(`<!doctype html><html><body>${html}</body></html>`)
  const blocks = [...doc.querySelectorAll('h1,h2,h3,h4,p,li,pre,blockquote,td')].map((e) => {
    const t = (e.textContent ?? '').replace(/\s+/g, ' ').trim()
    if (!t) return ''
    if (/^H\d$/.test(e.tagName)) return `${'#'.repeat(Math.min(4, Number(e.tagName[1]) + 1))} ${t}`
    if (e.tagName === 'LI') return `- ${t}`
    return t
  })
  const text = clip(blocks.filter(Boolean).join('\n\n') || (article?.textContent ?? ''))
  if (text.length < 40) throw new Error(L('core.wikiExtract.iFoundNoTextOnThatPageIt'))
  return { title, text }
}
