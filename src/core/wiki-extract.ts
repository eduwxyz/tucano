// What a file or a link says, as text the wiki's curator can read: PDF (unpdf, no worker),
// Word (mammoth), spreadsheets (exceljs, each sheet a table), CSV, plain text and Markdown;
// a web page through Readability, so only its main content comes along. All in the core,
// nothing leaves the computer except the fetch of the link itself.
import type { CellValue } from 'exceljs'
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
  // Without a list of what is inside, its size can't be known, so nothing opens it.
  const broken = (): Error => new Error(L('core.zip.thatZipFileIsCorruptedOr'))
  if (end < 0) throw broken()
  const entries = data.readUInt16LE(end + 10)
  let at = data.readUInt32LE(end + 16)
  if (entries === 0) throw broken()
  if (entries === 0xffff || at === 0xffffffff || entries > MAX_ZIP_ENTRIES) throw tooBig()
  let total = 0
  for (let k = 0; k < entries; k++) {
    if (at + 46 > data.length || data.readUInt32LE(at) !== 0x02014b50) throw broken()
    const size = data.readUInt32LE(at + 24)
    if (size === 0xffffffff) throw tooBig()
    total += size
    if (total > MAX_UNZIPPED) throw tooBig()
    at += 46 + data.readUInt16LE(at + 28) + data.readUInt16LE(at + 30) + data.readUInt16LE(at + 32)
  }
}

const DAY_MS = 86_400_000
const two = (n: number): string => String(n).padStart(2, '0')
// How the sheet's dates read: the day in the person's language, and the day the sheet counts from.
interface Days {
  day: Intl.DateTimeFormat
  from: number
}

// A day of the sheet has no time zone, and ExcelJS gives it at midnight UTC. A time alone, and a sum of hours (a
// format in [h]), come counted from the sheet's first day; the cell's format is what tells one from the other.
function whenText(at: Date, format: string, days: Days): string {
  if (Number.isNaN(at.getTime())) return ''
  const seconds = Math.round((at.getTime() - days.from) / 1000)
  const clock = (hours: number): string => `${two(hours)}:${two(Math.floor(seconds / 60) % 60)}${seconds % 60 ? `:${two(seconds % 60)}` : ''}`
  const plain = format.replace(/"[^"]*"|\[[^\]]*\]/g, '')
  const timeAlone = seconds >= 0 && !/[dy]/i.test(plain)
  if (timeAlone && /\[[hms]+\]/i.test(format)) return clock(Math.floor(seconds / 3600))
  const time = seconds >= 0 && /[hs]/i.test(plain) ? clock(Math.floor(seconds / 3600) % 24) : ''
  // A sum of hours takes some days at most; a day of today whose format shows only the hour keeps its day here.
  if (time && seconds < (timeAlone ? 366 : 1) * (DAY_MS / 1000)) return time
  const day = days.day.format(at)
  return time && seconds % (DAY_MS / 1000) ? `${day} ${time}` : day
}

// A spreadsheet's cell as text. ExcelJS gives an object for formatted text, a link, an error and a formula, one inside
// the other at times.
function cellText(v: CellValue, format: string, days: Days): string {
  if (v === null || v === undefined) return ''
  if (v instanceof Date) return whenText(v, format, days)
  if (typeof v !== 'object') return String(v)
  if ('richText' in v) return v.richText.map((r) => r.text).join('')
  if ('error' in v) return v.error
  return cellText('text' in v ? v.text : v.result, format, days)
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
    const days: Days = { day: new Intl.DateTimeFormat(locale(), { timeZone: 'UTC' }), from: book.properties.date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30) }
    book.eachSheet((sheet) => {
      const rows: string[][] = []
      let blank = 0
      sheet.eachRow({ includeEmpty: false }, (row) => {
        const cells: string[] = []
        row.eachCell((c, column) => {
          const cell = c.master
          // A formula's own value leaves out a result of 0 or false; its cell keeps it.
          const value = cell.type === ExcelJS.ValueType.Formula ? (cell.result as CellValue) : cell.value
          cells[column - 1] = cellText(value, cell.numFmt ?? '', days)
          // None when the program that wrote the file never calculated it, and no date when an error sits in a date's cell.
          if (c === cell && cell.type === ExcelJS.ValueType.Formula && (value === undefined || (value instanceof Date && Number.isNaN(value.getTime())))) blank++
        })
        rows.push(cells)
      })
      // Over the table, so it stays when a long text is cut.
      const note = blank ? `${L('core.wikiExtract.formulasWithoutAResult', { n: blank })}\n\n` : ''
      if (rows.length) parts.push(`## ${sheet.name}\n\n${note}${table(rows)}`)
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
