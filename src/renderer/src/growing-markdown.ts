// Draws a text that keeps growing, the same as the full parser draws it, but parses only its end.
//
// Markdown is read line by line. Once a block begins on a whole line, after a blank one, nothing written
// later changes the blocks before it: they are closed, drawn once and kept. So are the items of a list
// and the rows of a table before the last one that begins on a whole line. What would read differently
// that way is read again from further back:
// - a definition ("[x]: https://…", "[^x]: …") changes the blocks before it: the whole text;
// - code made by indentation changes how the parser reads what comes next: with what comes next;
// - a blank line spaces every item of its list, and a box to tick marks the whole list: the whole list.
//
// Each block is read on its own, so a plugin that carries something from one block to the next
// (remarkLocalPaths) can't be used here.
import { cloneElement, isValidElement, type ComponentProps, type ReactElement, type ReactNode } from 'react'
import Markdown from 'react-markdown'

type Drawn = ReactElement<{ children?: ReactNode }>
interface Point {
  line: number
  column: number
  offset?: number
}
interface Block {
  type: string
  children?: Block[]
  position?: { start: Point; end: Point }
  spread?: boolean | null // a list or an item with a blank line in it
  checked?: boolean | null
}
// A list or a table whose end is still open.
interface Part {
  type: string
  el: Drawn // as it was drawn when its first items or rows closed
  rows: ReactNode[] // the closed ones (a list's come each after a line break)
  start: number // where it begins in the text
  head: string // a table's first two lines: its rows can't be read without them
  loose: boolean
}

export const inside = (el: Drawn): ReactNode[] => [el.props.children ?? []].flat() as ReactNode[]
// The items of a drawn list, or the rows of a drawn table (its head, then its body).
const rowsOf = (el: Drawn, type: string): ReactNode[] => inside(type === 'table' ? (inside(el)[1] as Drawn) : el)
const withRows = (el: Drawn, type: string, rows: ReactNode[]): Drawn => {
  const [head, body] = inside(el) as Drawn[]
  return cloneElement(el, { children: type === 'table' ? [head, cloneElement(body!, { children: rows })] : rows })
}

const holds = (b: Block, test: (b: Block) => boolean): boolean => test(b) || !!b.children?.some((c) => holds(c, test))
const apart = (b: Block, before: Block): boolean => b.position!.start.line - before.position!.end.line > 1
const loose = (b: Block): boolean => !!b.spread || (b.type === 'list' && b.children!.some((c) => c.spread))
const splits = (b: Block): boolean => b.type === 'table' || (b.type === 'list' && !b.children!.some((c) => typeof c.checked === 'boolean'))

export function growing(options: Pick<ComponentProps<typeof Markdown>, 'components' | 'remarkPlugins' | 'urlTransform'>): (text: string) => Drawn {
  let closed: ReactNode[] = [] // the closed blocks, each with the line break after it
  let part: Part | undefined // the block after them, when some of it is closed too
  let from = 0 // where what is open begins
  let known = '' // the text that settled all this: one that doesn't start with it was rewritten

  return function draw(text) {
    if (!text.startsWith(known)) [closed, part, from, known] = [[], undefined, 0, '']
    const source = (part?.head ?? '') + text.slice(from)
    const moved = text.length - source.length // from a place in `source` to the same place in `text`
    let blocks: Block[] = []
    let whole = text.includes('\uFEFF') // the parser skips this mark, but only at the start
    const look = () => (root: Block): void => {
      blocks = root.children!
      whole ||= holds(root, (b) => b.type === 'definition' || b.type === 'footnoteDefinition')
      if (part?.loose) blocks[0]!.spread = true
    }
    const tree = Markdown({ ...options, children: source, remarkPlugins: [look, ...(options.remarkPlugins ?? [])] }) as Drawn
    if (whole && from) {
      ;[closed, part, from, known] = [[], undefined, 0, '']
      return draw(text)
    }
    if (part && !(splits(blocks[0]!) && loose(blocks[0]!) === part.loose)) {
      ;[from, part] = [part.start, undefined]
      return draw(text)
    }

    // The same keys from one draw to the next, or what is on the page would be made again.
    const open = inside(tree).map((b, i) => (isValidElement(b) ? cloneElement(b, { key: closed.length + i }) : b))
    if (part) {
      const before = part.rows.filter(isValidElement).length
      const more = rowsOf(open[0] as Drawn, part.type).map((r) => (isValidElement(r) ? cloneElement(r, { key: r.key!.replace(/\d+$/, (n) => `${Number(n) + before}`) }) : r))
      open[0] = withRows(part.el, part.type, [...part.rows, ...more])
    }
    const children = [...closed, ...open]
    if (whole) return cloneElement(tree, { children })

    const at = (b: Block): number => moved + b.position!.start.offset! - b.position!.start.column + 1 // its first line: the indentation counts
    const indented = (b: Block): boolean => holds(b, (c) => c.type === 'code' && !/[`~]/.test(source[c.position!.start.offset!]!))
    // The last one that begins on a whole line and reads the same without those before it.
    const settled = (list: Block[], alone = (_: Block, _before: Block): boolean => true): number => {
      let i = list.length - 1
      while (i > 0 && !(/[\r\n]/.test(text.slice(at(list[i]!))) && alone(list[i]!, list[i - 1]!) && !indented(list[i]!) && !indented(list[i - 1]!))) i--
      return Math.max(i, 0)
    }
    const first = settled(blocks, apart)
    if (first) [closed, part, from] = [children.slice(0, closed.length + first * 2), undefined, at(blocks[first]!)]
    const block = blocks[first]
    if (block && splits(block)) {
      const rows = block.type === 'table' ? block.children!.slice(1) : block.children!
      const n = settled(rows)
      const spaced = !!part?.loose || rows.slice(0, n).some((r, i) => r.spread || apart(rows[i + 1]!, r))
      if (n && spaced === loose(block)) {
        const el = open[first * 2] as Drawn
        const head = block.type === 'table' ? text.slice(from, at(rows[0]!)) : ''
        part = { start: from, head, ...part, type: block.type, el, loose: spaced, rows: rowsOf(el, block.type).slice(0, (part?.rows.length ?? 0) + n * (block.type === 'table' ? 1 : 2)) }
        from = at(rows[n]!)
      }
    }
    if (from) known = text.slice(0, from + text.slice(from).search(/[\r\n]/) + 1)
    return cloneElement(tree, { children })
  }
}
