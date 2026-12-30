import { isUrlPathAllowed, percentEncode } from './Models'

/**
 * An agent's reply or a wiki page, in the blocks the app draws: headings, paragraphs, lists,
 * quotes, code and tables. Inline marks (bold, links, `code`) stay in the text, for the app to draw.
 */
export type Block =
  | { readonly kind: 'heading'; readonly level: number; readonly text: string }
  | { readonly kind: 'paragraph'; readonly text: string }
  /** number: an ordered list's */
  | { readonly kind: 'bullet'; readonly text: string; readonly number: number | null }
  | { readonly kind: 'quote'; readonly text: string }
  | { readonly kind: 'code'; readonly text: string; readonly language: string }
  | { readonly kind: 'table'; readonly rows: string[][] }
  | { readonly kind: 'rule' }

/** Kotlin's `Block.Heading(level, text)` …, as the values they make. */
export const Block = {
  Heading: (level: number, text: string): Block => ({ kind: 'heading', level, text }),
  Paragraph: (text: string): Block => ({ kind: 'paragraph', text }),
  Bullet: (text: string, number: number | null): Block => ({ kind: 'bullet', text, number }),
  Quote: (text: string): Block => ({ kind: 'quote', text }),
  Code: (text: string, language: string): Block => ({ kind: 'code', text, language }),
  Table: (rows: string[][]): Block => ({ kind: 'table', rows }),
  Rule: { kind: 'rule' } as Block,
}

const HEADING = /^#{1,6} /
const RULE = /^(-{3,}|\*{3,}|_{3,})$/
const BULLET = /^[-*+] /
const NUMBERED = /^\d{1,3}[.)] /
const SEPARATOR = /^:?-{2,}:?$/
const WIKI_LINK = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g

export const Markdown = {
  blocks(source: string): Block[] {
    const out: Block[] = []
    const paragraph: string[] = []
    let code: string[] | null = null
    let lang = ''
    const table: string[][] = []
    const flush = () => {
      if (paragraph.length > 0) {
        out.push(Block.Paragraph(paragraph.join('\n')))
        paragraph.length = 0
      }
      if (table.length > 0) {
        out.push(Block.Table([...table]))
        table.length = 0
      }
    }
    for (const raw of source.split('\r\n').join('\n').split('\n')) {
      const line = trimSpaces(raw)
      if (line.startsWith('```')) {
        const c: string[] | null = code
        if (c !== null) {
          out.push(Block.Code(c.join('\n'), lang))
          code = null
        } else {
          flush()
          code = []
          lang = trimSpaces(line.slice(3))
        }
        continue
      }
      if (code !== null) {
        code.push(raw)
        continue
      }
      if (line.length === 0) {
        flush()
        continue
      }
      if (line.startsWith('|') && line.endsWith('|')) {
        if (paragraph.length > 0) {
          out.push(Block.Paragraph(paragraph.join('\n')))
          paragraph.length = 0
        }
        const cells = line.slice(1, Math.max(1, line.length - 1)).split('|').map(trimSpaces)
        if (!cells.every((c) => SEPARATOR.test(c))) table.push(cells)
        continue
      }
      if (table.length > 0) flush()
      const h = HEADING.exec(line)
      if (h) {
        flush()
        out.push(Block.Heading(h[0].length - 1, line.slice(h[0].length)))
        continue
      }
      if (RULE.test(line)) {
        flush()
        out.push(Block.Rule)
        continue
      }
      const b = BULLET.exec(line)
      if (b) {
        flush()
        out.push(Block.Bullet(line.slice(b[0].length), null))
        continue
      }
      const n = NUMBERED.exec(line)
      if (n) {
        flush()
        const digits = n[0].slice(0, -2)
        out.push(Block.Bullet(line.slice(n[0].length), /^\d+$/.test(digits) ? parseInt(digits, 10) : 1))
        continue
      }
      if (line.startsWith('>')) {
        flush()
        out.push(Block.Quote(trimSpaces(line.slice(1))))
        continue
      }
      paragraph.push(line)
    }
    if (code !== null) out.push(Block.Code((code as string[]).join('\n'), lang))
    flush()
    return out
  },

  /** [[Page]] and [[Page|what it says]] become links the app opens in the wiki. */
  wikiLinks(text: string): string {
    return text.replace(WIKI_LINK, (_m, page: string, said: string | undefined) => {
      const title = trimSpaces(page)
      const label = said ?? title
      const target = percentEncode(title, isUrlPathAllowed)
      return `[${label}](tucano-wiki:${target})`
    })
  },
}

/** Unicode's space separators (Zs), as Character.getType(c) == SPACE_SEPARATOR. */
export function isSpaceSeparator(c: string): boolean {
  const n = c.charCodeAt(0)
  return n === 0x20 || n === 0xa0 || n === 0x1680 || (n >= 0x2000 && n <= 0x200a) || n === 0x202f || n === 0x205f || n === 0x3000
}

/** Without the spaces and tabs around it (Foundation's .whitespaces: not newlines). */
export function trimSpaces(s: string): string {
  const skip = (c: string) => c === '\t' || isSpaceSeparator(c)
  let start = 0
  let end = s.length
  while (start < end && skip(s[start])) start++
  while (end > start && skip(s[end - 1])) end--
  return s.slice(start, end)
}
