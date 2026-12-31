// A message's words on one line, for the places that quote it (a card, a step, a row): no Markdown marks, and a
// link by its text instead of its address.
export const plainText = (text: string): string =>
  text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)\s]*\)/g, '$1')
    .replace(/^\s*(?:[-*•]|#{1,6}|>)\s+/gm, '')
    .replace(/\*\*|[*`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

// Its first sentence, cut when even that is long. A line that only opens a list ("Three names:") stands without it.
export function firstSentence(text: string, max = 140): string {
  const plain = (text.split('\n').map(plainText).find(Boolean) ?? '').replace(/:$/, '')
  const first = plain.split(/(?<=[.!?])\s/)[0] ?? plain
  return first.length > max ? `${first.slice(0, max - 1).trimEnd()}…` : first
}
