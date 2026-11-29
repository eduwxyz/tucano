import { memo, type ReactNode } from 'react'
import Markdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { remarkMentions } from '../../../shared/mention-text'
import { normalizedDrawerLine } from '../composer-markdown'

// The mirror is a drawing behind the textarea, so no block may take margins, scroll on its own or
// put a button in the way of the field. Every block becomes an inline span with its own line break;
// links and pictures lose their behavior and keep their words. @handles keep their own colored span.
const PLUGINS = [remarkGfm, remarkMentions]
const line = (children: ReactNode, className?: string): ReactNode => (
  <span className={className}>
    {children}
    {'\n'}
  </span>
)

const COMPOSER: Components = {
  p: ({ children }) => line(children, 'md-preview--block'),
  h1: ({ children }) => line(children, 'md-preview--h1'),
  h2: ({ children }) => line(children, 'md-preview--h2'),
  h3: ({ children }) => line(children, 'md-preview--h3'),
  h4: ({ children }) => line(children, 'md-preview--h3'),
  h5: ({ children }) => line(children, 'md-preview--h3'),
  h6: ({ children }) => line(children, 'md-preview--h3'),
  strong: ({ children }) => <strong className="md-preview--strong">{children}</strong>,
  em: ({ children }) => <em className="md-preview--em">{children}</em>,
  del: ({ children }) => <del>{children}</del>,
  blockquote: ({ children }) => line(children, 'md-preview--quote'),
  ul: ({ children }) => <span className="md-preview--list">{children}</span>,
  ol: ({ children }) => <span className="md-preview--list">{children}</span>,
  li: ({ children }) => line(children, 'md-preview--item'),
  pre: ({ children }) => line(children, 'md-preview--pre'),
  code: ({ children }) => <code className="md-preview--code">{children}</code>,
  table: ({ children }) => <span className="md-preview--table">{children}</span>,
  thead: ({ children }) => <span>{children}</span>,
  tbody: ({ children }) => <span>{children}</span>,
  tfoot: ({ children }) => <span>{children}</span>,
  tr: ({ children }) => line(children, 'md-preview--row'),
  th: ({ children }) => <span className="md-preview--cell">{children} </span>,
  td: ({ children }) => <span className="md-preview--cell">{children} </span>,
  a: ({ children }) => <span className="md-preview--link">{children}</span>,
  img: ({ alt }) => <span>{alt || ''}</span>,
  hr: () => line('———', 'md-preview--rule'),
  br: () => <span>{'\n'}</span>
}

// A drawer row has one line and no room for a heading, a table or a fenced block. Those still read as
// plain words; only inline emphasis and code change how the first line looks.
const DRAWER: Components = {
  ...COMPOSER,
  p: ({ children }) => <>{children}</>,
  h1: ({ children }) => <>{children}</>,
  h2: ({ children }) => <>{children}</>,
  h3: ({ children }) => <>{children}</>,
  h4: ({ children }) => <>{children}</>,
  h5: ({ children }) => <>{children}</>,
  h6: ({ children }) => <>{children}</>,
  blockquote: ({ children }) => <>{children}</>,
  ul: ({ children }) => <>{children}</>,
  ol: ({ children }) => <>{children}</>,
  li: ({ children }) => <>{children}</>,
  pre: ({ children }) => <>{children}</>,
  table: ({ children }) => <>{children}</>,
  thead: ({ children }) => <>{children}</>,
  tbody: ({ children }) => <>{children}</>,
  tfoot: ({ children }) => <>{children}</>,
  tr: ({ children }) => <>{children}</>,
  th: ({ children }) => <>{children}</>,
  td: ({ children }) => <>{children}</>,
  hr: () => <>—</>
}

export const ComposerMarkdownLines = memo(function ComposerMarkdownLines({ text }: { text: string }): ReactNode {
  return (
    <>
      <Markdown remarkPlugins={PLUGINS} components={COMPOSER}>{text}</Markdown>
      {'\n'}
    </>
  )
})

export const MarkdownSnippet = memo(function MarkdownSnippet({ text, max = 90 }: { text: string; max?: number }): ReactNode {
  const lineText = normalizedDrawerLine(text, max)
  return lineText ? <Markdown remarkPlugins={PLUGINS} components={DRAWER}>{lineText}</Markdown> : null
})
