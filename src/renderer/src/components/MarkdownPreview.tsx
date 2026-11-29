import { Fragment, memo, type ReactNode } from 'react'
import { normalizedDrawerLine, tokenizeInline, type SourceToken } from '../composer-markdown'

// A mirror behind the textarea. It draws the field's own source, not Markdown's output: a heading
// marker, a fence or a table pipe stays on screen and one source newline stays one newline. Styling
// uses color and decoration only, because a different size, weight or font would move the caret away
// from the letters it is supposed to sit beside.

const styled = (t: SourceToken, i: number): ReactNode => {
  const key = i
  switch (t.kind) {
    case 'marker': return <span className="md-preview--marker" key={key}>{t.text}</span>
    case 'strong': return <strong className="md-preview--strong" key={key}>{t.text}</strong>
    case 'em': return <em className="md-preview--em" key={key}>{t.text}</em>
    case 'del': return <del key={key}>{t.text}</del>
    case 'code': return <code className="md-preview--code" key={key}>{t.text}</code>
    case 'link': return <span className="md-preview--link" key={key}>{t.text}</span>
    case 'mention': return <mark key={key}>{t.text}</mark>
    default: return <Fragment key={key}>{t.text}</Fragment>
  }
}
const inline = (text: string): ReactNode[] => tokenizeInline(text).map(styled)

const HEADING = /^(#{1,6})(\s+)/
const QUOTE = /^(>\s?)/
const LIST = /^(\s*(?:[-*+]|\d+\.)\s+)/
const FENCE = /^(\s*(?:```+|~~~+))(.*)$/
const RULE = /^\s*(?:---|\*\*\*|___)\s*$/

const drawLine = (line: string, fence: string | null): ReactNode => {
  const closed = FENCE.exec(line)
  if (closed) return <><span className="md-preview--marker">{closed[1]}</span>{closed[2] && <span className="md-preview--code">{closed[2]}</span>}</>
  if (fence !== null) return <span className="md-preview--pre"><span className="md-preview--code">{inline(line)}</span></span>
  const heading = HEADING.exec(line)
  if (heading) return <><span className="md-preview--marker">{heading[1]! + heading[2]!}</span><span className={`md-preview--h${heading[1]!.length}`}>{inline(line.slice(heading[0]!.length))}</span></>
  const quote = QUOTE.exec(line)
  if (quote) return <><span className="md-preview--marker">{quote[1]}</span><span className="md-preview--quote">{inline(line.slice(quote[0].length))}</span></>
  const list = LIST.exec(line)
  if (list) return <><span className="md-preview--marker">{list[1]}</span><span className="md-preview--item">{inline(line.slice(list[0].length))}</span></>
  if (RULE.test(line)) return <span className="md-preview--rule">{inline(line)}</span>
  if (line.trimStart().startsWith('|')) return <span className="md-preview--row">{inline(line)}</span>
  return <>{inline(line)}</>
}

export const ComposerMarkdownLines = memo(function ComposerMarkdownLines({ text }: { text: string }): ReactNode {
  let fence: string | null = null
  return (
    <>
      {text.split('\n').map((line, i) => {
        const marker = FENCE.exec(line)?.[1]
        const opened = marker ? marker.trim() : null
        const shown = drawLine(line, fence)
        if (opened) fence = fence === opened ? null : opened
        return <Fragment key={i}>{shown}{'\n'}</Fragment>
      })}
    </>
  )
})

export const MarkdownSnippet = memo(function MarkdownSnippet({ text, max = 90 }: { text: string; max?: number }): ReactNode {
  return <>{inline(normalizedDrawerLine(text, max))}</>
})
