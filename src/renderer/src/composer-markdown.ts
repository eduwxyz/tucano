// The composer's mirror draws the source it was given. The drawer only has one line of room, so
// block markers there become plain words before the inline Markdown renderer sees them.

export function normalizedFirstLine(text: string, max = 90): string {
  const first = text.split(/\r?\n/, 1)[0] ?? ''
  const flat = first.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max)}…` : flat
}

// A fenced block's first line is only its marker, so take the first line of code instead. Headings,
// tables, blockquotes and list markers become their words; inline emphasis stays for the renderer.
export function normalizedDrawerLine(text: string, max = 90): string {
  let first = normalizedFirstLine(text, max)
  if (/^(?:```+|~~~+)$/.test(first)) {
    const body = text.split(/\r?\n/).slice(1).find((l) => l.trim() && !/^(?:```+|~~~+)$/.test(l.trim()))
    first = normalizedFirstLine(body ?? '', max)
  }
  return first
    .replace(/^#{1,6}\s+/, '')
    .replace(/^>\s*/, '')
    .replace(/^(?:```+|~~~+)\s*/, '')
    .replace(/^[-*+]\s+/, '')
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .replace(/\|/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
