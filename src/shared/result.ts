// How a result card (ResultCard) reads: the same on the card, in the notification, in what another
// agent gets back and in the conversation an agent is given.
import { L } from './lang'
import type { ResultCard } from './types'

// - 'ok': done, and what shows it is a picture or a step of the work itself
// - 'unsure': the agent says it's done, but nobody checked it, or what it ran to check ended in an error
// - 'stopped': it stopped halfway
export type ResultTone = 'ok' | 'unsure' | 'stopped'
export function resultTone(r: ResultCard): ResultTone {
  if (r.state === 'stopped') return 'stopped'
  // A card from before proofs says nothing about it: it reads as it always did.
  if (!r.state) return 'ok'
  return r.unchecked || r.proof?.step?.failed || !(r.proof?.image || r.proof?.step) ? 'unsure' : 'ok'
}

// Where it stands, at the corner. The agent's own word only when it's done and checked: the other two are the app's.
export function resultBadge(r: ResultCard): string | undefined {
  if (r.state === 'stopped') return L('shared.result.stoppedHalfway')
  if (r.unchecked) return L('shared.result.notChecked')
  return r.badge ?? (r.state ? L('shared.result.ready') : undefined)
}

// Every line of it, in order: what was checked, what the agent wrote, what's left for the person, what wasn't checked.
export function resultRows(r: ResultCard): { label: string; value: string }[] {
  // The agent may tell before and now in rows of its own too: said once, in its rows' words.
  const told = new Set(r.rows.map((x) => x.label.trim().toLowerCase()))
  const once = (label: string, value: string | undefined): { label: string; value: string }[] => (value && !told.has(label.toLowerCase()) ? [{ label, value }] : [])
  return [
    ...once(L('shared.result.before'), r.proof?.before),
    ...once(L('shared.result.now'), r.proof?.now),
    ...r.rows,
    ...(r.needs ? [{ label: L('shared.result.leftForYou'), value: r.needs }] : []),
    ...(r.unchecked ? [{ label: L('shared.result.iDidNotCheck'), value: r.unchecked }] : [])
  ]
}

// The line under "Lia terminou: …" on a notification: what's left for the person, or else what came of it.
export function resultNote(r: ResultCard): string {
  const line = (x: { label: string; value: string }): string => `${x.label}: ${x.value}`
  if (r.needs) return line({ label: L('shared.result.leftForYou'), value: r.needs })
  if (r.unchecked) return line({ label: L('shared.result.iDidNotCheck'), value: r.unchecked })
  // Halfway, the last line is where it stopped.
  const rows = resultRows(r)
  const said = r.state === 'stopped' ? rows.at(-1) : r.proof?.now ? { label: L('shared.result.now'), value: r.proof.now } : rows[0]
  return said ? line(said) : (resultBadge(r) ?? '')
}

// The card in words, for whoever doesn't see it drawn. `image`: a picture's title, by its id.
export function cardText(r: ResultCard, image?: (id: string) => string | undefined): string {
  const badge = resultBadge(r)
  const pictures = [r.proof?.imageBefore, r.proof?.image].flatMap((id) => (id && image?.(id) ? [image(id)!] : []))
  return [
    `**${r.title}**${badge ? ` (${badge})` : ''}`,
    ...resultRows(r).map((x) => `- ${x.label}: ${x.value}`),
    ...(r.proof?.step ? [`- ${ranLine(r.proof.step)}`] : []),
    ...(pictures.length ? [`- ${L('shared.result.pictures', { titles: pictures.join(', ') })}`] : []),
    ...(r.link ? [`- ${r.link.label ? `${r.link.label}: ` : ''}${r.link.url}`] : [])
  ].join('\n')
}

// What the app itself saw run, in its own words: that it ran and how it ended, never that it proves anything.
export const ranLine = (s: { what: string; failed?: true }): string => L('shared.result.ranInThisWork', { what: s.what, hasFailed: !!s.failed })

// "Página de encomendas" → "página de encomendas", after a colon; a title that starts with capitals ("PR", "GitHub") stays.
export const lowerFirst = (t: string, locale?: string): string => (/^\p{Lu}\p{Ll}/u.test(t) ? t.charAt(0).toLocaleLowerCase(locale) + t.slice(1) : t)

// A reply's text on one line, for a notification: no Markdown marks, no picture, and a link by its words
// (or by its site, when the address is all there is).
export function noteText(text: string): string {
  const site = (url: string): string => {
    try {
      return new URL(url).host.replace(/^www\./, '')
    } catch {
      return ''
    }
  }
  return text
    .replace(/```[\s\S]*?(?:```|$)/g, ' ')
    .replace(/!\[[^\]]*\]\((?:<[^>]*>|[^()]|\([^()]*\))*\)/g, ' ')
    .replace(/!\[[^\]]*\]\[[^\]]*\]/g, ' ')
    .replace(/<img\b[^>]*>/gi, ' ')
    .replace(/\[([^\]]+)\]\((?:<[^>]*>|[^()]|\([^()]*\))*\)/g, '$1')
    .replace(/^\s*\|?\s*:?-{3,}.*$/gm, ' ')
    .replace(/<?https?:\/\/[^\s<>)\]]+>?/g, (m) => {
      const bare = m.replace(/^<|>$/g, '')
      const end = /[.,;:!?]+$/.exec(bare)?.[0] ?? ''
      return site(bare.slice(0, bare.length - end.length)) + end
    })
    .replace(/[#*_`>[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}
