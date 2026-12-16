// YouTube links stay links in the message. This only decides which ones get a card under it.
// It reads the address the person wrote and asks nothing of YouTube: no metadata, no account.
const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'])
const KINDS = new Set(['shorts', 'live', 'embed'])
const ID = /^[A-Za-z0-9_-]{11}$/
const URL_IN_TEXT = /https:\/\/[^\s<>"'`]+/gi

// A period or a closing bracket after a link belongs to the sentence, not the address.
const bare = (text: string): string => text.replace(/[)\].,;:!?]+$/, '')

function idIn(address: string): string | null {
  let url: URL
  try {
    url = new URL(bare(address))
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.username || url.password || !HOSTS.has(url.hostname.toLowerCase())) return null
  const parts = url.pathname.split('/').filter(Boolean)
  let candidate: string | null = null
  if (url.hostname.toLowerCase() === 'youtu.be') {
    if (parts.length === 1) candidate = parts[0] ?? null
  } else if (url.pathname === '/watch') {
    candidate = url.searchParams.get('v')
  } else if (parts.length === 2 && KINDS.has(parts[0] ?? '')) {
    candidate = parts[1] ?? null
  }
  return candidate && ID.test(candidate) ? candidate : null
}

export function youtubeId(value: string): string | null {
  for (const match of value.matchAll(URL_IN_TEXT)) {
    const id = idIn(match[0])
    if (id) return id
  }
  return null
}

// One card per video, in the order the links were written, on finished messages only.
export function youtubeIds(text: string): string[] {
  const ids: string[] = []
  for (const match of text.matchAll(URL_IN_TEXT)) {
    const id = idIn(match[0])
    if (id && !ids.includes(id)) ids.push(id)
  }
  return ids
}

export const youtubeWatchUrl = (id: string): string => `https://www.youtube.com/watch?v=${id}`
export const youtubeEmbedUrl = (id: string): string => `https://www.youtube-nocookie.com/embed/${id}`
