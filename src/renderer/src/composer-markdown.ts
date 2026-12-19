// The composer's mirror draws the source it was given, character for character, so the caret the
// field positions and the letters behind it stay in the same place. Markdown only adds styling to
// spans; markers stay visible and a source newline stays one newline. The drawer takes the same
// first line, with its markers, so a row says what the composer source says.

export type SourceToken = { text: string; kind: 'plain' | 'marker' | 'strong' | 'em' | 'code' | 'del' | 'link' | 'mention' }

const token = (kind: SourceToken['kind'], text: string): SourceToken => ({ kind, text })

// A small tokenizer, not a Markdown parser: it only finds the spans the mirror can style without
// changing a glyph's width. Anything it does not recognize is plain source text.
export function tokenizeInline(text: string): SourceToken[] {
  const out: SourceToken[] = []
  let rest = text
  while (rest.length) {
    const code = /^(`+)([^`]*?)\1/.exec(rest)
    if (code) {
      out.push(token('marker', code[1]!), token('code', code[2]!), token('marker', code[1]!))
      rest = rest.slice(code[0].length)
      continue
    }
    const bold = /^(\*\*|__)([^\n]+?)\1/.exec(rest)
    if (bold) {
      out.push(token('marker', bold[1]!), token('strong', bold[2]!), token('marker', bold[1]!))
      rest = rest.slice(bold[0].length)
      continue
    }
    if (rest.startsWith('~~')) {
      const end = rest.indexOf('~~', 2)
      if (end > 2) {
        out.push(token('marker', '~~'), token('del', rest.slice(2, end)), token('marker', '~~'))
        rest = rest.slice(end + 2)
        continue
      }
    }
    const link = /^(!?)\[([^\]\n]*)\]\(([^)\n]*)\)/.exec(rest)
    if (link) {
      out.push(token('marker', `${link[1]!}[`), token('link', link[2]!), token('marker', `](${link[3]!})`))
      rest = rest.slice(link[0].length)
      continue
    }
    const italic = /^(\*|_)([^\n]+?)\1/.exec(rest)
    if (italic) {
      out.push(token('marker', italic[1]!), token('em', italic[2]!), token('marker', italic[1]!))
      rest = rest.slice(italic[0].length)
      continue
    }
    const mention = /^@[a-z0-9][a-z0-9_-]{1,31}\b/i.exec(rest)
    if (mention) {
      out.push(token('mention', mention[0]))
      rest = rest.slice(mention[0].length)
      continue
    }
    const plain = out[out.length - 1]
    if (plain?.kind === 'plain') plain.text += rest[0]
    else out.push(token('plain', rest[0]!))
    rest = rest.slice(1)
  }
  return out
}

export function normalizedFirstLine(text: string, max = 90): string {
  const first = text.split(/\r?\n/, 1)[0] ?? ''
  const flat = first.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max)}…` : flat
}

// The row shows the source's own first line. A fence marker reads as a fence marker here too: the
// drawer must not replace what the composer source shows with another line of the message.
export function normalizedDrawerLine(text: string, max = 90): string {
  return normalizedFirstLine(text, max)
}
