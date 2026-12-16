// A name nobody has yet, for something made without asking the person to pick one: an agent's
// @handle and a channel's #name. Here, where the core and the pages both read them, so a page that
// says what is about to be made (the store's review) shows the very name the core will give.

// "Rafa" → "rafa", or "rafa-2" when taken.
export function freeHandle(name: string, taken: readonly string[]): string {
  const base =
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '')
      .slice(0, 28) || 'agente'
  const start = base.length >= 2 ? base : `${base}-agente`
  if (!taken.includes(start)) return start
  for (let i = 2; ; i++) if (!taken.includes(`${start}-${i}`)) return `${start}-${i}`
}

// A #name no channel has: the one asked, or it with a number.
export function freeChannelName(name: string, taken: readonly string[]): string {
  if (!name) return name
  let free = name
  for (let n = 2; taken.includes(free); n++) free = `${name.slice(0, 56)}-${n}`
  return free
}
