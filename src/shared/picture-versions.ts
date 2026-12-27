// The versions of a picture an agent made: how it was before each change, oldest first. Nothing is kept for it: showing
// the same file again is a new version of it, and so is the picture that answers a person who marked what to change.
import type { Artifact } from './types'

// A copy of a picture with the person's marks on it, attached to their message, says which picture it is of.
const MARKS = 'marks:'
export const marksOf = (id: string): string => `${MARKS}${id}`
export const markedPictureOf = (a: Pick<Artifact, 'source'>): string | undefined => (a.source.startsWith(MARKS) ? a.source.slice(MARKS.length) : undefined)

// Where a picture came from may be only a place (the name of the computer it was on): there, its title says which one it is.
const FILE = /\.(?:png|jpe?g|gif|webp|avif|svg|bmp|heic|tiff?)$/i
type Picture = Pick<Artifact, 'id' | 'agentId' | 'conversationId' | 'kind' | 'title' | 'source' | 'createdAt'>
const plain = (t: string): string => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

// The ones that no later picture among them takes the place of: what a list of pictures shows.
export function newestOf(ids: readonly string[], all: readonly Picture[]): string[] {
  return ids.filter((id) => {
    const chain = pictureVersions(id, all)
    return !chain.slice(chain.indexOf(id) + 1).some((later) => ids.includes(later))
  })
}

export function pictureVersions(id: string, all: readonly Picture[]): string[] {
  const start = all.find((a) => a.id === id)
  if (!start || start.kind !== 'image') return [id]
  const here = all.filter((a) => a.kind === 'image' && a.conversationId === start.conversationId).sort((a, b) => a.createdAt - b.createdAt)
  const mine = here.filter((a) => a.agentId === start.agentId && a.agentId)
  const marks = here.filter((a) => markedPictureOf(a))
  const before = new Map<string, string>() // a picture → the one it takes the place of
  const taken = new Set<string>() // pictures that already have a next one
  for (const [i, a] of mine.entries()) {
    const same = a.source ? mine.slice(0, i).findLast((x) => x.source === a.source && (FILE.test(a.source) || plain(x.title) === plain(a.title))) : undefined
    let was = same?.id
    if (!was) {
      // Marked and not answered yet: the first picture after it, or the one of the same name when several came.
      const asked = marks.filter((m) => m.createdAt <= a.createdAt).map((m) => markedPictureOf(m)!).filter((x) => !taken.has(x) && mine.some((p) => p.id === x && p.createdAt < a.createdAt))
      was = asked.findLast((x) => plain(mine.find((p) => p.id === x)!.title) === plain(a.title)) ?? (asked.length === 1 ? asked[0] : undefined)
    }
    if (!was || taken.has(was)) continue
    before.set(a.id, was)
    taken.add(was)
  }
  const chain = [id]
  for (let at = before.get(id); at && !chain.includes(at); at = before.get(at)) chain.unshift(at)
  const after = new Map([...before].map(([a, b]) => [b, a]))
  for (let at = after.get(id); at && !chain.includes(at); at = after.get(at)) chain.push(at)
  return chain
}
