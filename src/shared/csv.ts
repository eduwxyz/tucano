type Separator = ',' | ';'

// How many of each a line has, outside quotes. `plain`: the ones that don't look like part of a value.
type Line = Record<Separator, number> & { plain: Set<Separator> }

const LINES = 100 // enough to tell

const isDigit = (c = ''): boolean => /^\d$/.test(c)
// As in 1,50 and in "Recife, PE".
const inValue = (text: string, at: number): boolean => text[at + 1] === ' ' || (text[at] === ',' && isDigit(text[at - 1]) && isDigit(text[at + 1]))
const empty = (): Line => ({ ',': 0, ';': 0, plain: new Set() })

// The first lines that aren't blank.
function linesOf(text: string): Line[] {
  const lines: Line[] = []
  let line = empty()
  let start = 0
  let quoted = false
  for (let at = 0; at <= text.length && lines.length < LINES; at++) {
    const c = text[at]
    if (c === '"') quoted = !quoted
    else if (c === undefined || (!quoted && (c === '\n' || c === '\r'))) {
      if (text.slice(start, at).trim()) {
        // At the top of the file, with no comma beside them, semicolons before a space separate too.
        if (!lines.length && line[';'] && !line[',']) line.plain.add(';')
        lines.push(line)
      }
      line = empty()
      start = at + 1
    } else if (!quoted && (c === ',' || c === ';')) {
      line[c]++
      if (!inValue(text, at)) line.plain.add(c)
    }
  }
  return lines
}

// In how many lines it comes the same number of times, as what separates the columns does.
function steady(lines: Line[], separator: Separator): number {
  const times = new Map<number, number>()
  for (const l of lines) if (l[separator]) times.set(l[separator], (times.get(l[separator]) ?? 0) + 1)
  return Math.max(0, ...times.values())
}

// What separates the columns of a CSV. Where the comma is the decimal sign, as in Portuguese and Turkish, Excel writes a
// semicolon. The one rule for the table a person opens (FileViewer.tsx) and for what an agent reads (wiki-extract.ts).
// The first line with a plain one tells, so a title above the columns doesn't. With a plain comma there it is the comma,
// unless a plain semicolon there is steadier through the lines. With only a semicolon it is that one, as long as it is
// in most lines from there on and in no fewer than the comma is: it may still be part of a value.
export function csvSeparator(text: string): Separator {
  const lines = linesOf(text)
  const first = lines.findIndex((l) => l.plain.size > 0)
  if (first < 0) return ','
  const table = lines.slice(first)
  if (table[0]!.plain.has(',')) return table[0]!.plain.has(';') && steady(table, ';') > steady(table, ',') ? ';' : ','
  const semicolons = table.filter((l) => l[';']).length
  return semicolons * 2 > table.length && semicolons >= lines.filter((l) => l[',']).length ? ';' : ','
}
