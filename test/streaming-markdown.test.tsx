// A reply is drawn many times while it is written, and only its open end is parsed again. At every
// moment the page must be the one the full parser would draw for the same text.
import { parseHTML } from 'linkedom'
import { renderToStaticMarkup } from 'react-dom/server'
import Markdown from 'react-markdown'
import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'
import { expect, it } from 'vitest'
import { StreamingMarkdown } from '../src/renderer/src/components/StreamingMarkdown'
import { remarkMentions } from '../src/shared/mention-text'

const { window, document } = parseHTML('<!doctype html><html><body></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, HTMLIFrameElement: class {}, Node: window.Node })
const { flushSync } = await import('react-dom')
const { createRoot } = await import('react-dom/client')

let parsed = 0 // characters the parser read
const count = () => (_: unknown, file: { value: unknown }): void => void (parsed += String(file.value).length)
const remarkPlugins = [remarkGfm, remarkBreaks, remarkMentions, count]
const components = { pre: (p: { children?: React.ReactNode }) => <div className="md-code"><pre>{p.children}</pre><button>copy</button></div> }

function screen(Reply: typeof StreamingMarkdown | typeof Markdown) {
  const box = document.createElement('div')
  const root = createRoot(box)
  const draw = (text: string): string => {
    flushSync(() => root.render(<Reply remarkPlugins={remarkPlugins} components={components}>{text}</Reply>))
    return box.innerHTML
  }
  return { box, draw, end: () => root.unmount() }
}
// Draws each text in turn on one page, as a reply that streams, against the full parser.
function same(texts: Iterable<string>): void {
  const reply = screen(StreamingMarkdown)
  const full = screen(Markdown)
  for (const text of texts) expect(reply.draw(text), JSON.stringify(text)).toBe(full.draw(text))
  reply.end()
  full.end()
}
const everyCut = (text: string): string[] => Array.from({ length: text.length }, (_, i) => text.slice(0, i + 1))

const TEXTS: Record<string, string> = {
  'a link defined later': 'See [the doc][1] and [1].\n\nmiddle\n\nlast\n\n[1]: https://a.b/c\n\nthen\n\nend',
  'a link defined later, inside a quote or a list': 'See [a b] and [c].\n\nx\n\ny\n\n> [a\nb]: /u\n\nz\n\n- [c]: /v\n\nw',
  'a footnote defined later': 'One[^1] two[^n]\n\nx\n\ny\n\n[^1]: first\n\n    more of it\n\nz\n\nw',
  'words that go into a footnote, after a paragraph that ends the same': 'a\n\n[^1]: n\na b c\n\nz',
  'what only looks like a definition': 'a [x] b\n\n`[x]: /u`\n\n```py\nif a[0]:\n    pass\n```\n\nif a[0]: b\n\nend',
  'a list that turns loose': 'Intro\n\n- a one\n- b two\n- c **three**\n\n- d four\n\n  more of d\n- e\n- f\n\nend\n\nz',
  'a list loose from the start': '3. a\n\n   more\n\n4. b\n5. c\n   - d\n\n     - e\n6. f\n\n7. g\n\n8) h\n9) i\n\nz',
  'a list that almost turns loose': 'x\n\n- a\n- b\n- c\n\n-d\n\n- a\n- b\n\n--\n\nz',
  'items that begin empty or inside': '-\n - a\n\n   b\n - c\n\n   d\n\n1.\n2. x\n3.\n\n   y\n4. - z\n5. ```\n   w\n\n   ```\n6. # t\n7. > q\nlazy\n8. v\n***\n- u',
  'a list that goes on after blank lines': '1. a\n\n\n2. b\n\n   - nested\n     - deep\n\n3. c\n\nout\n\n4) other\n\nz',
  'an indented list': 'para\n\n  - a\n  - b\n    - c\n  - d\n\nafter\n\n   1. x\n   2. y\n\nz\n\nw',
  'a quote that goes on': '> a\n>\n> - b\nlazy\n\n> c\n\nout\n\n> d\ne\n\nz',
  'a table': 'A\n\nwords here\na | b\n--|:-:\n1 | 2\n3 | 4 | 5\nstill a row\n\n| c |\n| - | x\n\n| *d* |\n| - |\n\nz',
  'a table that grows and ends': 'x\n\n| a | b | c |\n|:-|-|-:|\n| 1 | **2** | 3 |\n| `4 \\| 5` | @lia |\n|\nword\n| 1 | 2 | 3 | 4 |\n   | 1 |\n    | 2 |\n- | 3\n\na | b\n-|-\n1 | 2\n3 | 4\n# z',
  'a line that is a table, not a list, under a paragraph': 'a\n\nb\n\n|-\n*\n| - |\n\nc\n\nd',
  'fences that close late or never': 'a\n\n```ts\nlet a\n\n\nlet b\n``` no\n```\n\n- x\n\n  ```\n  y\n\n  ```\n\nb\n\n~~~\n# c\n\n- d\n\n[x]: /no',
  'code by indentation': 'para\n\n    code\n\n    more\n\n-\n\nafter\n\n    x\n2. y\n\n1. z\n\n    3. w\n\n    v\n\nend\n\nend',
  'code by indentation under a list': '1. a\n\n  2. b\n\n    3. c\n\n    d\n\nz\n\n- a\n\n      x\n- b\n2. c\n\nw',
  'HTML': 'a\n\n<details>\n<summary>x</summary>\n\n*in*\n\n</details>\n\n<!-- c\n\nstill -->\n\nb <b>x</b>\n\n<script>\nlet a\n\nlet b\n</script>\n\nc',
  'titles by underline': 'One\n\nTwo\nand more\n-\n\nThree\n- item\n\nFour\n--- x\n\nFive\n***bold***\n\nSix\n===\n\nz',
  'inline': '*a **b** c* ~~d~~ `e` &amp; \\* f  \ng\\\nh\n\n*open\n\nclosed* `x\n\ny` www.a.b, a@b.co and more words, https://c.d/e_f ok\n\nz',
  'mentions': 'Oi @lia, fala com @joao-silva e a@b.com\n\n- @lia: faz\n- `@lia` não\n\n[@lia](https://x.y) e @lia sim\n\nz',
  'tasks': '- [ ] one\n- [x] two\n  - [ ] deep\n- three\n\nx\n\n- plain\n- plain\n- [x] late\n- [x](/u)\n\ny\n\nz',
  'math and other marks nobody parses': 'x $a_b$ y\n\n$$\na\n\nb\n$$\n\n::: note\nx\n:::\n\n---\ntitle: a\n---\n\nz',
  'emoji and accents': 'Oi 👋🏽 mundo 👨‍👩‍👧 é e\u0301\n\n- ✅ feito\n- 🚧 em obra\n\n**🎉** fim 😀 a b c\n\n| 😀 | b |\n| - | - |\n| 1 | 🇵🇹 |\n\nz',
  'right to left': 'مرحبا بالعالم، هذا **نص** طويل\n\n- بند أول\n- بند ثان\n\nשלום עולם, זה טקסט\n\n> اقتباس\n\n1. واحد\n\nنهاية\n\n中文，没有空格。',
  'a byte order mark in the middle': 'a\n\n\uFEFF- b\n\nc\n\n\uFEFFd\n\ne',
  'old line breaks': 'a\r\rb\r- c\r- d\r\re\r\n\rf\n\r\ng'
}

it.each(Object.entries(TEXTS))('draws at every letter what the full parser draws: %s', (_, text) => {
  same(everyCut(text))
  same(everyCut(text.replace(/\r?\n/g, '\r\n')))
  same(everyCut('one\n\ntwo\n\n' + text + '\n\nend').filter((_, i) => i % 5 === 0)) // with blocks before and after, in pieces
})

it('draws a text rewritten from the start, cut short or changed in the middle', () => {
  const [a, b, c] = [TEXTS['a table']!, TEXTS['a list that turns loose']!, TEXTS['a link defined later']!]
  same([...everyCut(a), ...everyCut(b), a, a.slice(0, 20), a + b, a + c, a, c.slice(0, 40), '', b + '\n\n' + a, b])
  // The same start, with another block where a closed one was.
  same(['x\n\ny\n\nz\n\n- a\n\nb', 'x\n\ny\n\nz\n\n-', 'x\n\ny\n\nz\n\n--', 'x\n\ny\nz', 'x\n\ny\n\n[y]: /u', 'x\n\ny\n\nz'])
  same(['- a\n\nb\n\nc', '- a\n\n- b', '- a\n\nb\n\nc', '- a\n\n  b'])
})

let seed = 7
const pick = <T,>(xs: T[]): T => xs[(seed = (seed * 48271) % 2147483647) % xs.length]!

it('draws generated texts, cut anywhere', () => {
  const LINES = ['a', 'b c, d; e', '- a', '* b', '+', '-', '*', '1. a', '2. b', '7) c', '  - a', '   - b', '    - c', '    d', '\te', '> a', '> - b', '>     c', '# t', '===', '---', '```', '```js', '~~~', '| a | b |', '| - | - |', '|-', '| - |', '<div>', '</div>', '<b>x</b>', '<!--', '-->', '[a]: /u', '[a]', '[^1]: n', '[^1]', '- [ ] t', '@lia oi', '`c', '*e', 'e*', '**s** t', 'https://a.b/c d', '😀 a b', 'x  ', '\\', ' ']
  for (let i = 0; i < 50; i++) {
    let text = ''
    for (let n = 4 + pick([0, 1, 2, 3, 4, 5, 6]); n > 0; n--) text += pick(LINES) + pick(['\n', '\n', '\n\n', '\n\n', '\n\n', '\r\n', '\n\n\n'])
    same(everyCut(text))
  }
}, 30_000)

it('draws generated lists and tables, cut anywhere', () => {
  const ITEMS = ['a', 'b c, d', '**b** c', '`c` d', '[l](u) x', '@lia oi', '# t', '> q', '```', '| a |', '    x', '[ ] t', '- n', '2. n', '']
  const ROWS = ['| 1 | 2 |', '| a | **b** |', '| a |', 'a | b', 'word', '- | b', '    | a |', '|', '```', '---', '[a]: /u']
  for (let i = 0; i < 25; i++) {
    let text = pick(['', 'one\n\n', 'one\n\ntwo\n\n', 'one\n'])
    const table = pick([true, false, false])
    if (table) text += '| a | b |\n| - | :-: |\n'
    const plain = pick([true, false]) // only well-made ones, or anything
    for (let n = 4 + pick([0, 1, 2, 3, 4]); n > 0; n--)
      text += table ? (plain ? pick(ROWS.slice(0, 4)) : pick(ROWS)) + pick(['\n', '\n', '\n', '\n', '\r\n', '\n\n']) : pick(plain ? ['- '] : ['- ', '- ', '- ', '* ', '1. ', '  - ', ' - ', '-']) + pick(plain ? ITEMS.slice(0, 5) : ITEMS) + pick(['\n', '\n', '\n', '\n\n', '\n  more\n', '\n\n  more\n', '\n\n      code\n'])
    same(everyCut(text + pick(['', '\nend\n\nend', '[a]: /u\n'])))
  }
}, 30_000)

const LONG: Record<string, [start: string, part: string, end: string]> = {
  'blocks of all kinds': ['', '## Title\n\nA paragraph with **bold**, `code` and a [link](https://a.b/c), long enough to be one.\n\n- an item\n- another\n\n```ts\nconst a = 1\n\nconst b = 2\n```\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n', 'The end.'],
  'one list': ['It is:\n\n', '- **An item** with `code` and a [link](https://a.b/c)\n  - and another inside it\n', '\nThe end.'],
  'one list with blank lines': ['It is:\n\n', '1. **An item**\n\n   What it says, with `code`, long enough to be a paragraph.\n\n', 'The end.'],
  'one table': ['It is:\n\n| a | b | c |\n| - | - | -: |\n', '| A cell | **bold** and `code` | 12 |\n', '\nThe end.']
}

it.each(Object.entries(LONG))('parses the open end of a long reply, not the whole of it: %s', (_, [start, part, end]) => {
  const reply = screen(StreamingMarkdown)
  const long = start + part.repeat(Math.ceil(20_000 / part.length))
  reply.draw(long)
  parsed = 0
  const more = everyCut(part + end)
  for (const text of more) reply.draw(long + text)
  expect(parsed / more.length).toBeLessThan(500)
  reply.end()
})

it.each(Object.entries(LONG))('leaves what is already on the page where it is while more arrives: %s', (_, [start, part, end]) => {
  const reply = screen(StreamingMarkdown)
  reply.draw(start + part.repeat(3))
  const was = [...reply.box.querySelectorAll('*')].map((el) => [el, el.textContent] as const).filter(([el]) => !['UL', 'OL', 'TABLE', 'TBODY'].includes(el.tagName))
  // The definition at the end has everything parsed, and still nothing is made again.
  for (const text of everyCut(part.repeat(3) + end + '\n\n[x]: /u\n\nand on')) reply.draw(start + part.repeat(3) + text)
  for (const [el, text] of was) {
    expect(reply.box.contains(el), el.outerHTML).toBe(true)
    expect(el.textContent).toBe(text)
  }
  reply.end()
})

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
