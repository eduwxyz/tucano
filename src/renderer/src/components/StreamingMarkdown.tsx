import { cloneElement, isValidElement, useMemo, type ComponentProps, type ReactNode } from 'react'
import Markdown from 'react-markdown'

// When a paragraph grows by ordinary words, the Markdown before them is unchanged. Keep its
// parsed tree for the lifetime of this streaming row. New markup, links, line breaks and the
// completed reply always go through the full parser.
export function StreamingMarkdown(props: ComponentProps<typeof Markdown>): ReactNode {
  const text = props.children ?? ''
  let start = text.length
  while (start > 0 && /[\p{L}\p{N}\p{M} ,;]/u.test(text[start - 1]!)) start--
  while (start < text.length && !/[\p{L}\p{N}]/u.test(text[start]!)) start++
  // Keep the first word in the parse so that a continuation of a URL, mention, list or code
  // block cannot be appended to a different kind of element.
  const space = text.indexOf(' ', start)
  const prefix = space < 0 ? text : text.slice(0, space)
  const { components, remarkPlugins, urlTransform } = props
  const tree = useMemo(() => Markdown({ children: prefix, components, remarkPlugins, urlTransform }), [prefix, components, remarkPlugins, urlTransform])
  if (prefix === text) return tree
  const children = (tree.props as { children: ReactNode }).children
  const blocks = Array.isArray(children) ? children : [children]
  const last = blocks.at(-1)
  if (isValidElement<{ children: ReactNode }>(last) && last.type === 'p') {
    const inline = last.props.children
    const end = Array.isArray(inline) ? inline.at(-1) : inline
    if (typeof end === 'string' && end && prefix.endsWith(end)) {
      const paragraph = cloneElement(last, {}, inline, text.slice(space).trimEnd())
      return cloneElement(tree, {}, ...blocks.slice(0, -1), paragraph)
    }
  }
  return <Markdown {...props} />
}
