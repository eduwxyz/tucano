// A reply as its writer meant it, before Markdown reads it. Markdown lets a numbered list break into a
// paragraph only when it starts at 1, so "**hetzner**\n7. backup …\n8. …" reads as one run-on line:
// the list a model wrote for a person, lost to the parser. A blank line before such a list keeps it a
// list. Code blocks are left as they are.
const FENCE = /^\s{0,3}(```|~~~)/
const NUMBERED = /^\s{0,3}(\d{1,9})[.)]\s/
const LISTED = /^\s*([-*+]|\d{1,9}[.)])\s/

export function readable(text: string): string {
  if (!/\n\s{0,3}\d{1,9}[.)]\s/.test(text)) return text
  const out: string[] = []
  let fenced = false
  for (const line of text.split('\n')) {
    if (FENCE.test(line)) fenced = !fenced
    const prev = out.at(-1)
    const n = fenced ? undefined : NUMBERED.exec(line)
    // After a line of prose (not a list item, not the indented rest of one), a list not starting at 1.
    if (n && n[1] !== '1' && prev !== undefined && prev.trim() && !LISTED.test(prev) && !/^\s/.test(prev) && !/^\s*[|>#]/.test(prev)) out.push('')
    out.push(line)
  }
  return out.join('\n')
}
