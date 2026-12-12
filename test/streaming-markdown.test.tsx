import { renderToStaticMarkup } from 'react-dom/server'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { expect, it } from 'vitest'
import { StreamingMarkdown } from '../src/renderer/src/components/StreamingMarkdown'

it('keeps streaming prose, rich inline content and non-paragraph blocks faithful to the full renderer', () => {
  for (const text of [
    'Olá, meu amigo', '**Olá** texto em português  ', 'See https://example.com/a plus some words',
    '### Heading first second', '1. first and second', 'First\n\n**Next** and more',
    '~~~ts\nconst x = 1', 'A [link](https://example.com) plus text', 'one *two* three four', 'a\nb c', 'A **new** reply'
  ]) {
    const props = { children: text, remarkPlugins: [remarkGfm] }
    expect(renderToStaticMarkup(<StreamingMarkdown {...props} />), text).toBe(renderToStaticMarkup(<Markdown {...props} />))
  }
})
