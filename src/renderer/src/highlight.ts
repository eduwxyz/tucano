// Colors for a line of code in a patch: strings, comments, numbers, the words most languages share, and what is called.
// One line at a time and no grammar: enough to read by, on any language, with nothing to load.
export type Mark = 'string' | 'comment' | 'word' | 'number' | 'call'
export interface Piece {
  text: string
  mark?: Mark
}

const WORDS =
  'abstract|and|as|async|await|begin|break|case|catch|class|const|continue|def|default|defer|delete|do|elif|else|end|enum|export|extends|false|False|final|finally|fn|for|from|func|function|go|if|implements|import|in|insert|instanceof|interface|is|join|let|match|module|mut|new|nil|None|not|null|of|on|or|package|pass|private|protected|public|raise|return|self|select|static|struct|super|switch|this|throw|throws|trait|true|True|try|type|typeof|undefined|update|use|using|var|void|when|where|while|with|yield'
const TOKEN = new RegExp(`(//.*$|(?<=^|\\s)#(?!\\[|\\w{3,8}\\b).*$|(?<=^|\\s)--\\s.*$|/\\*.*?(?:\\*/|$))|("(?:[^"\\\\]|\\\\.)*"?|'(?:[^'\\\\]|\\\\.)*'|\`(?:[^\`\\\\]|\\\\.)*\`?)|\\b(${WORDS})\\b|\\b(\\d[\\d_.]*)\\b|([A-Za-z_$][\\w$]*)(?=\\()`, 'g')
const MARKS: readonly Mark[] = ['comment', 'string', 'word', 'number', 'call']
const LONG = 2_000 // a minified line is shown as it is

export function pieces(line: string): Piece[] {
  if (line.length > LONG) return [{ text: line }]
  const out: Piece[] = []
  let at = 0
  for (const m of line.matchAll(TOKEN)) {
    if (m.index > at) out.push({ text: line.slice(at, m.index) })
    const i = m.slice(1).findIndex((g) => g !== undefined)
    out.push({ text: m[0], mark: MARKS[i] })
    at = m.index + m[0].length
  }
  if (at < line.length) out.push({ text: line.slice(at) })
  return out
}
