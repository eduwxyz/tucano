// A reply's Markdown, cut for the Apple Watch (src/server/watch-api.ts): blocks to draw, a first
// sentence, the pieces to read aloud, and the short text a push carries. Pure functions.
import { L } from '../shared/lang'
import type { Message, Person } from '../shared/types'
import type { WatchBlock, WatchReply } from '../shared/watch'
import type { Db } from './db'
import type { People } from './people'

const PART_MAX = 1_200
const LEAD_MAX = 240
const PREVIEW_MAX = 500
const WORDS_PER_MINUTE = 200

// Markdown's marks off a line, leaving the words (links keep their label, code its text).
export function plainText(md: string): string {
  return md
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<\/?[a-z][a-z0-9-]*(\s[^<>]*)?\/?>/gi, '')
    .replace(/(\*\*|__|~~)/g, '')
    .replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=$|[\s).,;:!?])/g, '$1$2')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

const FENCE = /^\s*(```|~~~)/
const HEADING = /^\s{0,3}#{1,6}\s+(.*)$/
const ITEM = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/
const QUOTE = /^\s*>\s?(.*)$/
const TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/
const HORIZONTAL_RULE = /^\s*([*_-]\s*){3,}$/

// The blocks of a Markdown text: paragraphs, list items, headings, quotes, folded code.
export function replyBlocks(md: string): WatchBlock[] {
  const blocks: WatchBlock[] = []
  const lines = md.replace(/\r\n?/g, '\n').split('\n')
  let para: string[] = []
  let quote: string[] = []
  const flush = (): void => {
    if (para.length) blocks.push({ kind: 'p', text: para.join(' ').replace(/\s+/g, ' ').trim() })
    if (quote.length) blocks.push({ kind: 'quote', text: quote.join(' ').replace(/\s+/g, ' ').trim() })
    para = []
    quote = []
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    if (FENCE.test(line)) {
      flush()
      const fence = FENCE.exec(line)![1]!
      const code: string[] = []
      for (i++; i < lines.length && !lines[i]!.trimStart().startsWith(fence); i++) code.push(lines[i]!)
      blocks.push({ kind: 'code', text: code.join('\n'), lines: code.length })
      continue
    }
    if (!line.trim()) {
      flush()
      continue
    }
    if (TABLE_RULE.test(line)) continue
    const trimmed = line.trim()
    if ((trimmed.startsWith('|') && trimmed.endsWith('|')) || HORIZONTAL_RULE.test(line)) {
      flush() // a table row or a rule is not prose: it ends the paragraph and is never read aloud
      continue
    }
    const h = HEADING.exec(line)
    if (h) {
      flush()
      blocks.push({ kind: 'heading', text: h[1]!.replace(/\s+#+\s*$/, '').trim() })
      continue
    }
    const it = ITEM.exec(line)
    if (it) {
      flush()
      blocks.push({ kind: 'item', text: it[1]!.trim() })
      continue
    }
    const q = QUOTE.exec(line)
    if (q) {
      if (para.length) flush()
      quote.push(q[1]!)
      continue
    }
    if (quote.length) flush()
    para.push(line.trim())
  }
  flush()
  return blocks.filter((b) => b.kind === 'code' || b.text)
}

// Sentences, cut after . ! ? or … that is followed by a space.
export const sentences = (s: string): string[] => s.split(/(?<=[.!?…])\s+/).filter(Boolean)

// The first sentence of the first paragraph, plain and short.
export function leadOf(blocks: WatchBlock[]): string {
  const first = blocks.find((b) => b.kind === 'p') ?? blocks.find((b) => b.kind !== 'code')
  if (!first) return ''
  const s = sentences(plainText(first.text))[0] ?? ''
  return s.length > LEAD_MAX ? `${s.slice(0, LEAD_MAX - 1).replace(/\s+\S*$/, '')}…` : s
}

// A text cut at sentence ends into pieces up to PART_MAX (a sentence longer than that is cut by words).
function chunks(text: string): string[] {
  if (text.length <= PART_MAX) return [text]
  const out: string[] = []
  let cur = ''
  const push = (s: string): void => {
    if (cur && cur.length + 1 + s.length > PART_MAX) {
      out.push(cur)
      cur = ''
    }
    cur = cur ? `${cur} ${s}` : s
  }
  for (const s of sentences(text)) {
    if (s.length <= PART_MAX) {
      push(s)
      continue
    }
    for (const w of s.split(' ')) for (let i = 0; i < w.length; i += PART_MAX) push(w.slice(i, i + PART_MAX))
  }
  if (cur) out.push(cur)
  return out
}

const BARE_URL = /https?:\/\/[^\s<>()[\]]+/g
const GITHUB_REF = /^https?:\/\/(?:www\.)?github\.com\/[^/\s]+\/[^/\s]+\/(pull|issues)\/(\d+)/

// Bare links are noise on the wrist and worse read aloud ("https github com barra…"): a GitHub PR or issue
// becomes its number ("PR 413", or "PR #413" written), any other link is left out. Trailing punctuation stays.
export function withoutLinks(text: string, written = false): string {
  return text
    .replace(BARE_URL, (url) => {
      const tail = /[.,;:!?'"]+$/.exec(url)?.[0] ?? ''
      const ref = GITHUB_REF.exec(url.slice(0, url.length - tail.length))
      const name = ref ? `${ref[1] === 'pull' ? 'PR' : 'issue'} ${written ? '#' : ''}${ref[2]}` : ''
      return name + tail
    })
    .replace(/\(\s*\)/g, '') // a link that was alone in parentheses
    .replace(written ? /$^/ : /#(?=\d)/g, '') // "PR #413" is said "PR 413", not "cerquilha 413"
    .replace(/[ \t]+([.,;:!?])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
}

// The plain text to read aloud, one part per paragraph or item; code and bare links are skipped.
export function spokenParts(blocks: WatchBlock[]): string[] {
  return blocks.flatMap((b) => {
    if (b.kind === 'code') return []
    const t = withoutLinks(plainText(b.text))
    return t ? chunks(t) : []
  })
}

export function readMinutes(parts: string[]): number {
  const words = parts.reduce((n, p) => n + p.split(/\s+/).filter(Boolean).length, 0)
  return Math.max(1, Math.ceil(words / WORDS_PER_MINUTE))
}

// A push's body for finished work: plain, code named, up to 500 chars.
export function watchPreview(text: string): string {
  const plain = withoutLinks(plainText(text.replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g, ` ${L('trecho de código', 'code snippet')} `).replace(/^\s*#{1,6}\s+/gm, '').replace(/^\s*>\s?/gm, '').replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, '')), true)
  return plain.length > PREVIEW_MAX ? `${plain.slice(0, PREVIEW_MAX - 1)}…` : plain
}

// The message, if it exists and this person may read it (else it looks the same as one that is gone).
export function readableMessage(db: Db, people: People, person: Person, id: string): Message | undefined {
  const m = db.message(id)
  return m && people.canSeeFrom(person, m.conversationId) && people.visibleAt(person, m) ? m : undefined
}

export function watchReply(db: Db, people: People, person: Person, id: string): WatchReply | null {
  const m = readableMessage(db, people, person, id)
  if (!m) return null
  const blocks = replyBlocks(m.text)
  const parts = spokenParts(blocks)
  return { id: m.id, agentId: m.author.kind === 'agent' ? m.author.id : null, at: m.at, lead: leadOf(blocks), blocks, parts, minutes: readMinutes(parts) }
}
