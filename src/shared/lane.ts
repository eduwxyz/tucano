// A lane is one browser profile of one agent (spec §24). Alone, an agent has one. With several
// people, it has one per person and one for the team, so what someone signed in to is never open
// for whoever asks that agent next. Its key takes the place of the agent's id everywhere a profile
// is kept: the Chrome folder, the Electron partition, the downloads folder, the live view.
// Which lane a piece of work uses is decided in the core (laneOf in core/browser.ts); here are
// only the key and the sites a profile is signed in to.

const SEP = '~'
export const TEAM_LANE = 'team' // the suffix of the team's profile, where the bare key is someone's own

// The bare agent id, or the agent id with whose profile it is (a person's id, or the team's).
export const laneKey = (agentId: string, suffix?: string): string => (suffix ? `${agentId}${SEP}${suffix}` : agentId)

export const laneAgent = (lane: string): string => {
  const cut = lane.indexOf(SEP)
  return cut < 0 ? lane : lane.slice(0, cut)
}

// What comes after the agent's id, when something does.
export const laneSuffix = (lane: string): string | undefined => {
  const cut = lane.indexOf(SEP)
  return cut < 0 ? undefined : lane.slice(cut + 1)
}

// The site of an address, as "where you signed in" lists it: the host without a leading www.
// Only http and https: nothing is signed in to on about:blank or a file.
export function siteOf(url: string): string | undefined {
  try {
    const u = new URL(url)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return undefined
    return u.hostname.toLowerCase().replace(/^www\./, '') || undefined
  } catch {
    return undefined
  }
}

// Whether a page is on that site, or on a part of it (conta.exemplo.com.br is on exemplo.com.br).
export function onSite(url: string, site: string): boolean {
  const host = siteOf(url)
  return !!host && !!site && (host === site || host.endsWith(`.${site}`))
}

// Whether a cookie is that site's: set for it, for one of its parts (a sign-in kept on
// login.exemplo.com.br), or for the whole domain it is part of.
export function cookieOfSite(domain: string, site: string): boolean {
  const d = domain.toLowerCase().replace(/^\./, '')
  return !!d && !!site && (d === site || site.endsWith(`.${d}`) || d.endsWith(`.${site}`))
}

// The origins whose storage goes when a site is forgotten: the site and its www, with and without TLS.
export const siteOrigins = (site: string): string[] => [`https://${site}`, `http://${site}`, `https://www.${site}`, `http://www.${site}`]
