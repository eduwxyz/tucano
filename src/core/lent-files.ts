// A file from a computer lent to this server, shown in the conversation (docs/local-node.md). Both ends:
// - on the computer, `showable` reads a file it may show and makes it fit the line, and `carry` puts it in
//   the answer's _meta (LENT_FILE), never in its text: a server that doesn't say it takes files
//   (NODE_FILES in its MCP capabilities) isn't offered the tools and never gets one;
// - on the server, `takeLentFile` keeps it with the reply, like any file an agent shows (show_file), and gives
//   the model the picture. What the computer says of it is only a name: what it is, its bytes say.
import { randomUUID } from 'node:crypto'
import { closeSync, constants, fstatSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { L } from '../shared/lang'
import { NODE_FILE_MAX_BYTES, NODE_SCREENSHOT, NODE_SHOW_FILE } from '../shared/node-link'
import type { CoreEvent } from '../shared/rpc'
import type { Artifact } from '../shared/types'
import { artifactKind, shown } from './computer'
import type { Db } from './db'
import { textResult } from './gateway'
import { leakedError, maskShown, type ShownKey } from './vault'

const LENT_FILE = 'tucano/file'
// What a model takes: past this an image isn't shown to it (and a bigger one can end the whole turn).
const SEEN_MAX_BYTES = 4_500_000
const SEEN_MAX_SIDE = 8000
// An image this big is still read, to be made smaller; past the pixels, decoding it would take too much memory.
const IMAGE_MAX_BYTES = 50 * 1024 * 1024
const IMAGE_MAX_PIXELS = 64_000_000
const MAX_TITLE = 120

// ---------- what a file is, by its bytes ----------

type Real = 'png' | 'jpg' | 'gif' | 'webp' | 'pdf' | 'mp4' | 'mov' | 'webm'
const SAME: Record<Real, string[]> = { png: ['png'], jpg: ['jpg', 'jpeg'], gif: ['gif'], webp: ['webp'], pdf: ['pdf'], mp4: ['mp4', 'm4v', 'mov'], mov: ['mov', 'mp4', 'm4v'], webm: ['webm'] }
const MIME: Partial<Record<Real, string>> = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }

export function realType(d: Buffer): Real | undefined {
  const at = (from: number, to: number): string => d.toString('latin1', from, to)
  if (at(0, 8) === '\x89PNG\r\n\x1a\n') return 'png'
  if (at(0, 3) === '\xff\xd8\xff') return 'jpg'
  if (/^GIF8[79]a$/.test(at(0, 6))) return 'gif'
  if (at(0, 4) === 'RIFF' && at(8, 12) === 'WEBP') return 'webp'
  if (at(0, 5) === '%PDF-') return 'pdf'
  if (at(4, 8) === 'ftyp') return at(8, 12) === 'qt  ' ? 'mov' : /^(isom|iso\d|mp4\d|avc1|M4V |MSNV|dash)$/.test(at(8, 12)) ? 'mp4' : undefined // not a HEIC or an M4A, the same box
  if (at(0, 4) === '\x1a\x45\xdf\xa3' && at(0, 64).includes('webm')) return 'webm'
  return undefined
}

// Text to show: no NUL byte near the start (a CSV out of Excel isn't always UTF-8), or UTF-16, which says so.
const isText = (d: Buffer): boolean => !d.subarray(0, 8000).includes(0) || /^(\xff\xfe|\xfe\xff)/.test(d.toString('latin1', 0, 2))

// The name a file is kept under: how it opens goes by the extension, so one that doesn't match the bytes is
// changed for the right one, and what isn't what it says to be opens as plain text or only downloads.
export function honestName(said: string, d: Buffer): string {
  const name = said.replace(/[/\\]/g, '_').replace(/[\p{C}<>:"|?*%#]/gu, '').replace(/^\.+/, '').trim().slice(-MAX_TITLE) || L('core.lentFiles.file')
  const ext = extname(name).toLowerCase().slice(1)
  const as = (e: string): string => `${ext ? name.slice(0, -ext.length - 1) : name}.${e}`
  const kind = artifactKind(name)
  const real = realType(d)
  if (real) return SAME[real].includes(ext) || (kind === 'file' && ext) ? name : as(real)
  if (kind === 'file') return name
  if (!isText(d)) return as('bin')
  if (ext === 'svg') return /<svg[\s>]/i.test(d.toString('utf8', 0, 65_536)) ? name : as('txt')
  return kind === 'image' || kind === 'pdf' || kind === 'video' ? as('txt') : name
}

// An image's width and height, from its header.
export function imageSize(d: Buffer): { width: number; height: number } | undefined {
  try {
    switch (realType(d)) {
      case 'png':
        return { width: d.readUInt32BE(16), height: d.readUInt32BE(20) }
      case 'gif':
        return { width: d.readUInt16LE(6), height: d.readUInt16LE(8) }
      case 'webp': {
        const form = d.toString('latin1', 12, 16)
        if (form === 'VP8X') return { width: d.readUIntLE(24, 3) + 1, height: d.readUIntLE(27, 3) + 1 }
        if (form === 'VP8 ') return { width: d.readUInt16LE(26) & 0x3fff, height: d.readUInt16LE(28) & 0x3fff }
        const bits = d.readUInt32LE(21)
        return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 }
      }
      case 'jpg':
        for (let i = 2; i < d.length; ) {
          if (d[i] !== 0xff) return undefined
          const mark = d[i + 1]!
          if (mark === 0xff) i++ // padding
          else if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) return { width: d.readUInt16BE(i + 7), height: d.readUInt16BE(i + 5) }
          else i += 2 + d.readUInt16BE(i + 2)
        }
    }
  } catch {
    // cut short
  }
  return undefined
}

const seeable = (d: Buffer): boolean => {
  const s = imageSize(d)
  return !!s && d.length <= SEEN_MAX_BYTES && s.width <= SEEN_MAX_SIDE && s.height <= SEEN_MAX_SIDE
}

// ---------- on the computer ----------

// Makes an image smaller (main/shrink.ts): the same picture, in at most these bytes and pixels a side.
export type Shrinker = (data: Buffer, max: { bytes: number; side: number }) => Promise<Buffer | undefined>

export interface Showing {
  name: string
  title?: string
  screen?: boolean // a screen's picture: with no title, the server names it after the computer
  data: Buffer
}

const mb = (bytes: number): string => (bytes / 1_000_000).toFixed(1).replace(/\.0$/, '')
const tooBig = (name: string, bytes: number, max: number): { error: string } => ({ error: L('core.lentFiles.tooBigToSend', { name, size: mb(bytes), max: mb(max) }) })

// The file's bytes, fit for a line that takes `max`. `path` was checked and resolved already (nodePath): no link is
// followed here, in case one took its place since.
export async function showable(path: string, max: number, shrink?: Shrinker): Promise<{ data: Buffer } | { error: string }> {
  const name = basename(path)
  let data: Buffer
  try {
    const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)) // nor waits on a pipe
    try {
      const st = fstatSync(fd)
      if (!st.isFile()) return { error: L('core.mac.pathIsntAFile', { path }) }
      if (st.size > IMAGE_MAX_BYTES || (st.size > max && !['.png', '.jpg', '.jpeg'].includes(extname(name).toLowerCase()))) return tooBig(name, st.size, max)
      data = readFileSync(fd)
    } finally {
      closeSync(fd)
    }
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'ENOENT' ? { error: L('core.mac.iCouldntFindPath', { path }) } : { error: L('core.mac.iCouldntReadPathMessage', { path, message: (e as Error).message }) }
  }
  return fitting(name, data, max, shrink)
}

export async function fitting(name: string, data: Buffer, max: number, shrink?: Shrinker): Promise<{ data: Buffer } | { error: string }> {
  const real = realType(data)
  const size = real === 'png' || real === 'jpg' ? imageSize(data) : undefined
  if (size && !seeable(data) && size.width * size.height <= IMAGE_MAX_PIXELS) {
    const less = await shrink?.(data, { bytes: Math.min(max, SEEN_MAX_BYTES), side: SEEN_MAX_SIDE }).catch(() => undefined)
    if (less?.length) data = less
  }
  return data.length > max ? tooBig(name, data.length, max) : { data }
}

export function carry(f: Showing, text = ''): CallToolResult {
  return {
    content: text ? [{ type: 'text', text }] : [],
    _meta: { [LENT_FILE]: { name: f.name, ...(f.title ? { title: f.title } : {}), ...(f.screen ? { screen: true } : {}), data: f.data.toString('base64') } }
  }
}

// ---------- on the server ----------

export interface Taking {
  db: Pick<Db, 'saveArtifact'>
  emit: (e: CoreEvent) => void
  dataDir: string
  agentId: string
  conversationId: string
  messageId: string
  computer: string // the lent computer's name
  secrets?: ShownKey[] // the Cofre's values this agent may have: a file never shows them
}

// The step of a call that shows something, in words: what it was called, or the file or address it came from.
export function lentStep(tool: string, args: Record<string, unknown>): { label: string; what: string } | undefined {
  const said = plain(args['title'])
  if (tool === NODE_SHOW_FILE) return { label: L('core.computer.showed'), what: said || plain(String(args['path'] ?? '').split(/[/\\]/).pop()) }
  if (tool === NODE_SCREENSHOT) return { label: L('core.computer.tookAScreenshot'), what: said || plain(args['url']) }
  const file = LENT_FILE_STEPS[tool]
  return file && { label: file(), what: plain(String(args['path'] ?? '').split(/[/\\]/).pop()) }
}

const LENT_FILE_STEPS: Record<string, () => string> = {
  node_read_file: () => L('core.computer.read'),
  node_write_file: () => L('core.computer.wrote'),
  node_edit_file: () => L('core.computer.edited')
}

const plain = (s: unknown): string => (typeof s === 'string' ? s.replace(/\p{C}/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE) : '')

// The card's title when the agent gave none: the file's name in words, or, when that says nothing to a person
// (a screen, "IMG_2041", "tmp-8f3a"), which computer it came from.
function titleFor(name: string, screen: boolean, computer: string): string {
  const picture = artifactKind(name) === 'image'
  if (!picture && !screen) return name
  const words = name.slice(0, name.length - extname(name).length).replace(/[-_.]+/g, ' ').replace(/\s+/g, ' ').trim()
  const auto = !words || /\d{4} \d\d \d\d|\d{6}|^(img|image|print|screen|screenshot|shot|tela|tmp|temp|out|output|captura)?\s*((?=[\da-f\s]*\d)[\da-f\s]+)?$/i.test(words)
  return screen || auto ? L('core.lentFiles.pictureFrom', { computer, screen }) : words
}

// A lent computer's answer, with the file it carries (if any) kept in the conversation. The bytes never go on from
// here in the answer: the model gets the picture as an image, and words.
export function takeLentFile(r: CallToolResult, o: Taking): { result: CallToolResult; artifact?: Artifact } {
  const { [LENT_FILE]: raw, ...meta } = r._meta ?? {}
  if (raw === undefined) return { result: r }
  const { _meta: _dropped, ...rest } = r
  const bare: CallToolResult = Object.keys(meta).length ? { ...rest, _meta: meta } : rest
  if (r.isError) return { result: bare }
  const f = (raw && typeof raw === 'object' ? raw : {}) as { name?: unknown; title?: unknown; screen?: unknown; data?: unknown }
  const data = typeof f.data === 'string' ? Buffer.from(f.data, 'base64') : Buffer.alloc(0)
  if (!data.length) return { result: textResult(L('core.lentFiles.cameEmpty'), true) }
  if (data.length > NODE_FILE_MAX_BYTES) return { result: textResult(tooBig(plain(f.name), data.length, NODE_FILE_MAX_BYTES).error, true) }
  const checked = maskShown(data, o.secrets ?? [])
  if ('leaked' in checked) return { result: textResult(leakedError(checked.leaked), true) }
  const name = honestName(plain(f.name), checked.data)
  const title = plain(f.title) || titleFor(name, f.screen === true, o.computer)
  const id = randomUUID()
  const dir = join(o.dataDir, 'artifacts', id)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, name), checked.data)
  const artifact: Artifact = { id, agentId: o.agentId, conversationId: o.conversationId, messageId: o.messageId, kind: artifactKind(name), name, title, source: o.computer, size: checked.data.length, createdAt: Date.now() }
  o.db.saveArtifact(artifact)
  o.emit({ type: 'artifact', artifact })
  const real = realType(checked.data)
  const mimeType = real && MIME[real]
  const image = mimeType && seeable(checked.data) ? [{ type: 'image' as const, data: checked.data.toString('base64'), mimeType }] : []
  return { result: { ...bare, content: [...image, { type: 'text', text: shown(title, image.length > 0) }, ...bare.content.filter((c) => c.type === 'text')] }, artifact }
}
