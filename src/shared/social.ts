// Where an author can be found: a handle on a known network, never a free link. The address is made
// here from the handle, so a profile can't point anywhere else. Checked the same way by the site
// (site/conta.js), by the core when the catalog comes in and by the window that edits it.

export const NETWORKS = ['x', 'linkedin', 'instagram', 'youtube', 'github', 'tiktok'] as const
export type Network = (typeof NETWORKS)[number]
export type SocialLinks = Partial<Record<Network, string>>

export const NETWORK_NAMES: Record<Network, string> = { x: 'X', linkedin: 'LinkedIn', instagram: 'Instagram', youtube: 'YouTube', github: 'GitHub', tiktok: 'TikTok' }

const HANDLE: Record<Network, RegExp> = {
  x: /^[A-Za-z0-9_]{1,15}$/,
  linkedin: /^[A-Za-z0-9-]{3,100}$/,
  instagram: /^[A-Za-z0-9._]{1,30}$/,
  youtube: /^[A-Za-z0-9._-]{3,30}$/,
  github: /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/,
  tiktok: /^[A-Za-z0-9._]{2,24}$/
}

// What a person may type: the handle, with or without @, or the profile's address on that network.
export function handleOf(network: Network, typed: string): string | undefined {
  let s = typed.trim()
  if (!s) return undefined
  const host = { x: /(?:x|twitter)\.com/, linkedin: /linkedin\.com\/in/, instagram: /instagram\.com/, youtube: /youtube\.com\/@?/, github: /github\.com/, tiktok: /tiktok\.com\/@?/ }[network]
  const url = new RegExp(`^(?:https?://)?(?:www\\.)?${host.source}/?@?([^/?#]+)`, 'i').exec(s)
  if (url) s = url[1]!
  s = s.replace(/^@/, '')
  return HANDLE[network].test(s) ? s : undefined
}

export function linkOf(network: Network, handle: string): string {
  const h = encodeURIComponent(handle)
  return { x: `https://x.com/${h}`, linkedin: `https://www.linkedin.com/in/${h}`, instagram: `https://www.instagram.com/${h}`, youtube: `https://www.youtube.com/@${h}`, github: `https://github.com/${h}`, tiktok: `https://www.tiktok.com/@${h}` }[network]
}

// Only known networks with a handle that looks right; anything else is dropped.
export function cleanLinks(v: unknown): SocialLinks {
  const out: SocialLinks = {}
  if (!v || typeof v !== 'object') return out
  for (const n of NETWORKS) {
    const raw = (v as Record<string, unknown>)[n]
    if (typeof raw === 'string' && HANDLE[n].test(raw)) out[n] = raw
  }
  return out
}
