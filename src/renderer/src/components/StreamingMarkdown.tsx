import { cloneElement, isValidElement, useMemo, type ComponentProps, type ReactNode } from 'react'
import type Markdown from 'react-markdown'
import { growing, inside } from '../growing-markdown'

// A reply while its words arrive: only its open end is parsed (growing-markdown.ts). The completed reply
// always goes through the full parser.
// When a paragraph grows by ordinary words, what is before them isn't even drawn again, so a selection
// there survives. New markup, links and line breaks are parsed.
export function StreamingMarkdown({ children, components, remarkPlugins, urlTransform }: ComponentProps<typeof Markdown>): ReactNode {
  const text = children ?? ''
  let start = text.length
  while (start > 0 && /[\p{L}\p{N}\p{M} ,;]/u.test(text[start - 1]!)) start--
  while (start < text.length && !/[\p{L}\p{N}]/u.test(text[start]!)) start++
  // Keep the first word in the parse so that a continuation of a URL, mention, list or code
  // block cannot be appended to a different kind of element.
  const space = text.indexOf(' ', start)
  const prefix = space < 0 ? text : text.slice(0, space)
  const draw = useMemo(() => growing({ components, remarkPlugins, urlTransform }), [components, remarkPlugins, urlTransform])
  const tree = useMemo(() => draw(prefix), [draw, prefix])
  if (prefix === text) return tree
  const blocks = inside(tree)
  const last = blocks.at(-1)
  // (A definition, "[x]: …", isn't drawn: with one, the last paragraph here may not be what is being written.)
  if (isValidElement<{ children?: ReactNode }>(last) && last.type === 'p' && !prefix.includes(']:')) {
    const inline = inside(last)
    const end = inline.at(-1)
    if (typeof end === 'string' && end && prefix.endsWith(end)) {
      const paragraph = cloneElement(last, { children: [...inline, text.slice(space).trimEnd()] })
      return cloneElement(tree, { children: [...blocks.slice(0, -1), paragraph] })
    }
  }
  return draw(text)
}
