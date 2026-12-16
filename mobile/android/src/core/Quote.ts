// A quote is editable text. Never let a copied handle address another agent.
export function quoteReply(message: string, draft: string): string {
  const line = message.trim().replace(/\s+/gu, ' ').replace(/(^|[^a-zA-Z0-9_@])@(?=[a-zA-Z0-9])/g, '$1@ ')
  if (!line) return draft
  const points = Array.from(line)
  const excerpt = points.length > 280 ? points.slice(0, 280).join('') + '…' : line
  return '> ' + excerpt + '\n\n' + draft
}
