// Pessoas, in Leve with a team: who shows in the list, what each person sees in words, who answers for whom,
// who may change what, and what removing someone hands over. Worked out from what the store already holds.
// Pure, no React.
import { L } from '../../../../../shared/lang'
import { cleanAccess, covers, EVERYTHING, restricted } from '../../../../../shared/access'
import { headsOf, reportsOf, sectorName } from '../../../../../shared/org'
import { isTeam, type Agent, type Conversation, type Invite, type Person, type PersonAccess, type Routine } from '../../../../../shared/types'

export const fold = (t: string): string => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const first = (name: string): string => name.trim().split(/\s+/)[0] || name
// "Ana", "Ana e Beto", "Ana, Beto e Clara".
export const sentence = (xs: string[]): string => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} ${L('e', 'and')} ${xs[xs.length - 1]}`)

// ---------- the list ----------

// What a person does here, as the filters group it: their `about`.
export const areaOf = (p: Pick<Person, 'about'>): string => p.about.trim()

// The areas worth a filter: the ones more than one person has, by name.
export function areasOf(people: Pick<Person, 'about'>[]): string[] {
  const seen = new Map<string, { name: string; n: number }>()
  for (const p of people) {
    const area = areaOf(p)
    if (!area) continue
    const had = seen.get(fold(area))
    if (had) had.n++
    else seen.set(fold(area), { name: area, n: 1 })
  }
  return [...seen.values()]
    .filter((a) => a.n > 1)
    .map((a) => a.name)
    .sort((a, b) => a.localeCompare(b))
}

const RANK: Record<Person['role'], number> = { owner: 0, admin: 1, member: 2 }
// The owner, whoever looks after the Tucano, then everyone else; by name inside each.
export const orderPeople = <P extends Pick<Person, 'role' | 'name'>>(people: P[]): P[] => [...people].sort((a, b) => RANK[a.role] - RANK[b.role] || a.name.localeCompare(b.name))

// The list as the search and the area picked leave it. `area`: one of areasOf, or none for everyone.
export function findPeople<P extends Pick<Person, 'name' | 'about'>>(people: P[], q: string, area = ''): P[] {
  const text = fold(q.trim())
  return people.filter((p) => (!area || fold(areaOf(p)) === fold(area)) && (!text || fold(`${p.name} ${p.about}`).includes(text)))
}

// ---------- who may change what (the same rule as the core's: src/core/policy-people.ts) ----------

type Who = Pick<Person, 'id' | 'role'>
// Whether `me` may remove `p`, change what they see, or give them `role`: whoever looks after the Tucano
// manages who works there; only the owner manages (or makes) someone who looks after it; no one, the
// owner or themselves.
export const manages = (me: Who | undefined, p: Who, role?: 'admin' | 'member'): boolean =>
  !!me && (me.role === 'owner' || me.role === 'admin') && p.role !== 'owner' && p.id !== me.id && (me.role === 'owner' || (p.role !== 'admin' && role !== 'admin'))

// Only the owner cancels an invite for someone who would look after the Tucano.
export const canRevoke = (invite: Pick<Invite, 'role'>, me: Pick<Person, 'role'> | undefined): boolean => !!me && (me.role === 'owner' || (me.role === 'admin' && invite.role !== 'admin'))

// The invites no one used yet and that are still good, the newest first.
export const waitingInvites = (invites: Invite[], now: number): Invite[] => invites.filter((i) => !i.usedAt && i.expiresAt > now).sort((a, b) => b.createdAt - a.createdAt)

// ---------- what a person sees ----------

export interface Area {
  head: Agent
  name: string
  members: Agent[] // its head and everyone below, as the tree is now
}

// The team's areas (the engine's sectors), each with its colleagues.
export const teamAreas = (agents: Agent[]): Area[] =>
  headsOf(agents)
    .filter(isTeam)
    .map((head) => ({ head, name: sectorName(head, L('Área de', 'Area of')), members: [head, ...reportsOf(agents, head.id)].filter(isTeam) }))

// The groups a choice can open to someone: the ones open to the whole company. A closed group and a
// conversation between two people are read by whoever is in them, whatever is picked here.
export const openGroups = <C extends Pick<Conversation, 'kind' | 'people' | 'pair' | 'archived'>>(conversations: C[]): C[] => conversations.filter((c) => c.kind === 'channel' && !c.people && !c.pair && !c.archived)

// The colleagues picked one by one: the ones no picked area already brings.
export function looseColleagues(agents: Agent[], access: Pick<PersonAccess, 'sectors'>): Agent[] {
  const inArea = new Set(teamAreas(agents).flatMap((a) => (access.sectors.includes(a.head.id) ? a.members.map((m) => m.id) : [])))
  return agents.filter((a) => isTeam(a) && !inArea.has(a.id))
}

const flip = (list: string[], id: string): string[] => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
// An area on brings its colleagues with it (and whoever joins it later): they stop being picked one by one.
export function flipArea(access: PersonAccess, area: Pick<Area, 'head' | 'members'>): PersonAccess {
  if (access.sectors.includes(area.head.id)) return { ...access, sectors: access.sectors.filter((x) => x !== area.head.id) }
  const ids = new Set(area.members.map((m) => m.id))
  return { ...access, sectors: [...access.sectors, area.head.id], agents: access.agents.filter((x) => !ids.has(x)) }
}
export const flipColleague = (access: PersonAccess, id: string): PersonAccess => ({ ...access, agents: flip(access.agents, id) })
export const flipGroup = (access: PersonAccess, id: string): PersonAccess => ({ ...access, channels: flip(access.channels, id) })

const key = (a: PersonAccess): string => JSON.stringify([a.mode, [...a.sectors].sort(), [...a.agents].sort(), [...a.channels].sort()])
// "Tudo" is one thing, whatever was marked before switching to it.
export const tidyAccess = (a: PersonAccess): PersonAccess => (a.mode === 'all' ? EVERYTHING : a)
export const sameAccess = (a: PersonAccess, b: PersonAccess): boolean => key(tidyAccess(a)) === key(tidyAccess(b))

// What is stored for a person, with what no longer exists dropped.
export const accessOf = (p: Pick<Person, 'access'>, agents: Pick<Agent, 'id'>[], conversations: Pick<Conversation, 'id' | 'kind'>[]): PersonAccess =>
  cleanAccess(
    p.access ?? EVERYTHING,
    agents.map((a) => a.id),
    conversations.filter((c) => c.kind === 'channel').map((c) => c.id)
  )

// What a person sees, in Leve's words: "Tudo", or the areas, colleagues and open groups picked for them.
export function seesWords(p: Pick<Person, 'role' | 'access'>, agents: Agent[], conversations: Conversation[]): string {
  if (p.role !== 'member') return L('Tudo: todas as áreas e todos os colegas.', 'Everything: every area and every colleague.')
  if (!restricted(p)) return L('Tudo: todas as áreas, todos os colegas e os grupos abertos a toda a empresa.', 'Everything: every area, every colleague and the groups open to the whole company.')
  const access = p.access!
  const all = teamAreas(agents)
  const areas = all.filter((a) => access.sectors.includes(a.head.id))
  const inArea = new Set(areas.flatMap((a) => a.members.map((m) => m.id)))
  // One marked as an area that heads none any more is that colleague alone (visibleAgentIds).
  const one = new Set([...access.agents, ...access.sectors.filter((id) => !areas.some((a) => a.head.id === id))])
  const colleagues = agents.filter((a) => isTeam(a) && one.has(a.id) && !inArea.has(a.id)).map((a) => a.name)
  const groups = openGroups(conversations)
    .filter((c) => access.channels.includes(c.id))
    .map((c) => c.label || c.name)
  const parts = [
    areas.length ? `${areas.length === 1 ? L('Área', 'Area') : L('Áreas', 'Areas')}: ${sentence(areas.map((a) => a.name))}` : '',
    colleagues.length ? `${colleagues.length === 1 ? L('Colega', 'Colleague') : L('Colegas', 'Colleagues')}: ${sentence(colleagues)}` : '',
    groups.length ? `${groups.length === 1 ? L('Grupo', 'Group') : L('Grupos', 'Groups')}: ${sentence(groups)}` : ''
  ].filter(Boolean)
  return parts.length ? `${parts.join(' · ')}.` : L('Nenhum colega nem grupo aberto por enquanto.', 'No colleague or open group for now.')
}

// The colleagues this person looks after (their oks come to them). One from before people existed is the owner's.
export function caredBy(agents: Agent[], people: Pick<Person, 'id' | 'role'>[], id: string): Agent[] {
  const owner = people.find((p) => p.role === 'owner')?.id
  return agents.filter((a) => isTeam(a) && (a.owner ?? owner) === id)
}

// ---------- who answers for whom ----------

// "4/12": a day, the short way each language writes it.
export function dayWords(t: number): string {
  const d = new Date(t)
  return L(`${d.getDate()}/${d.getMonth() + 1}`, `${d.getMonth() + 1}/${d.getDate()}`)
}
// A date field's value for a moment, and the end of the day a date field holds (NaN when it holds none).
export function dateInput(t: number): string {
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export const endOfDay = (date: string): number => (/^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T23:59:59`).getTime() : NaN)

type Covered = Pick<Person, 'delegateTo' | 'delegateUntil'>
// Who answers and approves for this person right now, and until when.
export function coverOf<P extends Pick<Person, 'id' | 'role' | 'access'>>(p: Covered | undefined, people: P[], now: number): { by: P; until: number } | undefined {
  const by = p?.delegateTo ? people.find((x) => x.id === p.delegateTo) : undefined
  return by && covers(p, by, now) ? { by, until: p!.delegateUntil! } : undefined
}
// The people this one answers for right now.
export const coveredBy = <P extends Person>(id: string, people: P[], now: number): P[] => people.filter((p) => p.id !== id && coverOf(p, people, now)?.by.id === id)
// Who may answer for me: anyone else who sees the whole team (answering for someone is deciding the oks
// of any colleague). The ones who do what I do come first.
export function coverChoices<P extends Pick<Person, 'id' | 'role' | 'access' | 'about' | 'name'>>(me: Pick<Person, 'id' | 'about'>, people: P[]): P[] {
  const mine = fold(areaOf(me))
  const near = (p: P): number => (mine && fold(areaOf(p)) === mine ? 0 : 1)
  return people.filter((p) => p.id !== me.id && !restricted(p)).sort((a, b) => near(a) - near(b) || a.name.localeCompare(b.name))
}
// Under a name in the list: "Carla responde até 4/12", or nothing.
export function coverLine(p: Covered, people: Person[], now: number): string {
  const c = coverOf(p, people, now)
  return c ? L(`${first(c.by.name)} responde até ${dayWords(c.until)}`, `${first(c.by.name)} answers until ${dayWords(c.until)}`) : ''
}

// Under a name in the list: that it is me, what the person does, and who answers for whom right now.
export function rowLine(p: Person, s: { you: string; people: Person[] }, now: number): string {
  const cover = coverOf(p, s.people, now)
  return [
    p.id === s.you ? L('Você', 'You') : '',
    areaOf(p) || (p.role !== 'member' ? L('Todas as áreas', 'Every area') : ''),
    cover ? (cover.by.id === s.you ? L(`você responde por ${first(p.name)} até ${dayWords(cover.until)}`, `you answer for ${first(p.name)} until ${dayWords(cover.until)}`) : coverLine(p, s.people, now)) : ''
  ]
    .filter(Boolean)
    .join(' · ')
}

// ---------- removing someone ----------

export interface HandOver {
  colleagues: Agent[] // the ones they looked after
  routines: number // the group routines of theirs that I can see
  to?: Person // the Tucano's owner, who gets both
}
export function handOverOf(p: Pick<Person, 'id'>, s: { agents: Agent[]; routines: Pick<Routine, 'scope' | 'owner'>[]; people: Person[] }): HandOver {
  const to = s.people.find((x) => x.role === 'owner')
  return { colleagues: s.agents.filter((a) => isTeam(a) && a.owner === p.id), routines: s.routines.filter((r) => r.scope === 'channel' && r.owner === p.id).length, ...(to ? { to } : {}) }
}

export type RemovalLine = { icon: 'lock' | 'clock' | 'user' | 'bubble'; title: string; text: string }
// What removing someone does, said before it is done: the four things the engine does (db.handOver).
export function removalLines(p: Pick<Person, 'id' | 'name'>, s: { agents: Agent[]; routines: Pick<Routine, 'scope' | 'owner'>[]; people: Person[]; you: string }): RemovalLine[] {
  const name = first(p.name)
  const { colleagues, routines, to } = handOverOf(p, s)
  const me = !!to && to.id === s.you
  const whom = me ? L('você', 'you') : to ? first(to.name) : L('quem é dono do Tucano', "the Tucano's owner")
  const had = [
    colleagues.length ? L(`Hoje ${name} cuida de ${sentence(colleagues.map((a) => a.name))}.`, `Today ${name} looks after ${sentence(colleagues.map((a) => a.name))}.`) : L(`Hoje ${name} não cuida de nenhum colega.`, `Today ${name} looks after no colleague.`),
    routines ? (routines === 1 ? L('E tem 1 rotina de grupo.', 'And has 1 group routine.') : L(`E tem ${routines} rotinas de grupo.`, `And has ${routines} group routines.`)) : ''
  ].filter(Boolean)
  return [
    { icon: 'lock', title: L(`O acesso de ${name} acaba agora.`, `${name}'s access ends now.`), text: L(`${name} sai de todos os aparelhos em que entrou e não vê mais nada daqui.`, `${name} is signed out of every device and sees nothing here any more.`) },
    {
      icon: 'clock',
      title: L(`As conversas de ${name} ficam guardadas por 30 dias.`, `${name}'s conversations are kept for 30 days.`),
      text: L(`Se ${name} voltar, voltam junto: é só chamar de volta em Pessoas, em Quem saiu. Depois dos 30 dias são apagadas. No Tucano, ninguém abre nesse tempo.`, `If ${name} comes back, they come back too: invite them back in People, under Who left. After the 30 days they are deleted. In Tucano, no one opens them meanwhile.`)
    },
    {
      icon: 'user',
      title: L(`Os colegas e as rotinas de grupo de ${name} passam pra ${whom}.`, `${name}'s colleagues and group routines pass to ${whom}.`),
      text: [...had, me ? L('Você passa a cuidar e a receber os oks. Dá pra passar pra outra pessoa depois.', 'You get to look after them and receive their oks. You can pass them to someone else later.') : L(`${to ? first(to.name) : 'Quem é dono'} passa a cuidar e a receber os oks. Dá pra passar pra outra pessoa depois.`, `${to ? first(to.name) : 'The owner'} gets to look after them and receive their oks. They can be passed to someone else later.`)].join(' ')
    },
    {
      icon: 'bubble',
      title: L(`Os grupos fechados de que ${name} cuidava passam pra quem está há mais tempo em cada um.`, `The closed groups ${name} looked after pass to whoever has been in each the longest.`),
      text: L('A pessoa é avisada e passa a cuidar do grupo. Ninguém mais começa a ler esses grupos.', 'That person is told and looks after the group. No one else starts reading those groups.')
    }
  ]
}

// ---------- an invite ----------

// What an invite waiting says: what the person does (or who it brings back), the role, and until when it is good.
export function inviteWords(i: Pick<Invite, 'about' | 'role' | 'restore' | 'expiresAt'>, removed: Pick<Person, 'id' | 'name'>[] = []): { what: string; until: string } {
  const back = i.restore ? removed.find((r) => r.id === i.restore)?.name : undefined
  const what = i.restore ? (back ? L(`Pra ${back} voltar`, `For ${back} to come back`) : L('Pra alguém voltar', 'For someone to come back')) : i.about.trim() || L('Sem função dita', 'No job said')
  return { what, until: dayWords(i.expiresAt) }
}

// The invite as an e-mail ready to send: a `mailto:` with the link in the body.
export function inviteMail(link: string, place = ''): string {
  const where = place.trim()
  const subject = where ? L(`Convite pro Tucano de ${where}`, `Invite to ${where}'s Tucano`) : L('Convite pro Tucano', 'Invite to Tucano')
  const body = L(`Oi! Este é o seu convite pra trabalhar com a gente no Tucano:\n\n${link}\n\nVale uma vez, por 7 dias. É só abrir, dizer o seu nome e entrar.`, `Hi! This is your invite to work with us on Tucano:\n\n${link}\n\nIt works once, for 7 days. Just open it, say your name and come in.`)
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}

// How long what was kept of someone who left still lasts: 30 days from when they were removed.
export const keptDays = (removedAt: number, now: number): number => Math.max(0, 30 - Math.floor((now - removedAt) / 86_400_000))
