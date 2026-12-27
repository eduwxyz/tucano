// Unsent text, kept on this device so closing or reloading the app doesn't lose it. Text only:
// pictures and files are attached again. Apart by workspace and person, so whoever signs in next
// on the same browser doesn't get it in their fields.
const MAX_KEPT = 100 // the ones written longest ago go first
let slot = ''

export function scopeDrafts(workspace: string | undefined, viewer: string): void {
  slot = `tucano-drafts:${JSON.stringify([workspace ?? '', viewer])}`
}

function kept(): [string, string][] {
  try {
    const value: unknown = JSON.parse((slot && localStorage.getItem(slot)) || '[]')
    return Array.isArray(value) ? (value as [string, string][]).filter((e) => Array.isArray(e) && typeof e[1] === 'string') : []
  } catch {
    return []
  }
}

export const keptDraft = (key: string): string => kept().find((e) => e[0] === key)?.[1] ?? ''

// Read again on every write: two tabs of a server must not drop each other's drafts.
export function keepDraft(key: string, text: string): void {
  if (!slot) return
  const was = kept()
  const others = was.filter((e) => e[0] !== key)
  if (!text.trim() && others.length === was.length) return
  const next: [string, string][] = text.trim() ? [...others, [key, text]] : others
  try {
    if (next.length) localStorage.setItem(slot, JSON.stringify(next.slice(-MAX_KEPT)))
    else localStorage.removeItem(slot)
  } catch {
    /* Storage may be disabled or full: the draft stays in memory. */
  }
}
