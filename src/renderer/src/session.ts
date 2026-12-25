// Use the workspace and viewer together. A replacement snapshot must never inherit another user's position.
let scope = ''
export function scopeSession(workspace: string | undefined, viewer: string): void {
  scope = workspace ? JSON.stringify([workspace, viewer]) : ''
}

// The screen this workspace was left on, read before the core says who is looking: only a hint of what to ask it for first.
export function leftOn(workspace: string | undefined): string {
  try {
    const of = workspace && JSON.stringify([workspace]).slice(0, -1) + ','
    const key = of && Object.keys(localStorage).find((k) => k.startsWith(of) && k.endsWith(']route'))
    return (key && localStorage.getItem(key)) || ''
  } catch { return '' }
}

export function readSession(key: string): string {
  try { return scope && (localStorage.getItem(scope + key) ?? '') } catch { return '' }
}

export function writeSession(key: string, value: string): void {
  try { if (scope) localStorage.setItem(scope + key, value) } catch { /* Storage may be disabled or full. */ }
}

type Position = { id: string; offset: number }
export function readingPosition(key: string): Position | undefined {
  try {
    const value = JSON.parse(readSession('reading') || '{}')[key]
    if (typeof value?.id === 'string' && Number.isFinite(value.offset)) return value
  } catch { /* Discard stale formats. */ }
}

export function rememberReading(key: string, el: HTMLElement): void {
  if (!scope || !el.clientHeight) return
  const top = el.getBoundingClientRect().top
  const row = el.scrollHeight - el.scrollTop - el.clientHeight > 60 &&
    Array.from(el.querySelectorAll<HTMLElement>(':scope > [data-id]')).find((r) => r.getBoundingClientRect().bottom > top)
  let saved: Record<string, Position> = {}
  try { saved = JSON.parse(readSession('reading') || '{}') ?? {} } catch { /* Start fresh. */ }
  const next = Object.fromEntries(Object.entries(saved).filter(([id]) => key !== id).slice(-39))
  if (row && row.dataset.id) next[key] = { id: row.dataset.id, offset: row.getBoundingClientRect().top - top }
  writeSession('reading', JSON.stringify(next))
}

export function restoredIds(key: string, available: { id: string; archived?: boolean }[]): string[] {
  const valid = new Set(available.filter((c) => !c.archived).map((c) => c.id))
  try {
    const ids = JSON.parse(readSession(key))
    return Array.isArray(ids) ? [...new Set<string>(ids.filter((id) => valid.has(id)))] : []
  } catch { return [] }
}
