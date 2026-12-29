// Leve with a team, what belongs to everyone: who asked for each piece of work, the history's filters,
// whose each routine is, a folder's access as the rows of "Quem entra" (and back), who sees a folder in a
// few words, and the team's log in Leve's words. Worked out without React so it can be tested.
import { L, locale } from '../../../../../shared/lang'
import { approvalNeeded, effectiveAccess } from '../../../../../shared/doc-access'
import type { AgentLevel, DocFolder, DocLevel, FolderAccess } from '../../../../../shared/docs'
import { headsOf, reportsOf, sectorName } from '../../../../../shared/org'
import { eachList } from '../leve-data'
import { isTeam, type ActivityEntry, type Agent, type Message, type Person, type Routine } from '../../../../../shared/types'

const first = (name: string): string => name.trim().split(/\s+/)[0] || name
const list = (xs: string[]): string => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} ${L('ui.leve.team.sharedData.and')} ${xs[xs.length - 1]}`)

// ---------- who asked ----------

// Whoever a piece of work was done for: a person who asked, or a routine that runs on its own.
export type Asker = { kind: 'person'; id: string } | { kind: 'routine'; id: string }

const asks = (m: Message | undefined): Asker | undefined => (m && (m.author.kind === 'person' || m.author.kind === 'routine') ? { kind: m.author.kind, id: m.author.id } : undefined)

// Who asked for each reply of one conversation (reply id → who): the message the reply answers (run.replyTo),
// else the last person or routine that spoke before it, in its own thread when it is in one.
export function askersIn(messages: Message[]): Map<string, Asker> {
  const byId = new Map(messages.map((m) => [m.id, m]))
  const out = new Map<string, Asker>()
  const inThread = new Map<string, Asker>() // a thread's first message → who spoke last in it
  let last: Asker | undefined
  for (const m of messages) {
    const who = asks(m)
    if (who) {
      last = who
      inThread.set(m.threadId ?? m.id, who)
      continue
    }
    if (m.author.kind !== 'agent') continue
    const asked = asks(m.run?.replyTo ? byId.get(m.run.replyTo) : undefined) ?? (m.threadId ? inThread.get(m.threadId) : undefined) ?? last
    if (asked) out.set(m.id, asked)
  }
  return out
}

// The same for every conversation, each reply with who asked for it.
export const askersOf = eachList(
  (list) => [...askersIn(list)],
  (a, b) => a[0] === b[0] && a[1].kind === b[1].kind && a[1].id === b[1].id
)

// The line under a piece of work: "seu pedido", "pedido de Júlia", "rotina do grupo Financeiro", "rotina de Bruno".
// `person`: a person asked (the screen writes those in blue).
export interface AskedLine {
  text: string
  person: boolean
}

export function askedLine(
  who: Asker | undefined,
  ctx: { you: string; name: (personId: string) => string; routines: Pick<Routine, 'id' | 'scope' | 'owner' | 'conversationId'>[]; group: (conversationId: string) => string | undefined }
): AskedLine | undefined {
  if (!who) return undefined
  if (who.kind === 'person') return { text: who.id === ctx.you ? L('ui.leve.team.sharedData.yourRequest') : L('ui.leve.team.sharedData.askedByFirst', { first: first(ctx.name(who.id)) }), person: true }
  const r = ctx.routines.find((x) => x.id === who.id)
  if (!r) return { text: L('ui.leve.team.sharedData.routine'), person: false }
  if (r.scope === 'channel') {
    const group = ctx.group(r.conversationId)
    return { text: group ? L('ui.leve.team.sharedData.routineOfTheGroupGroup', { group }) : L('ui.leve.team.sharedData.routineOfAGroup'), person: false }
  }
  if (!r.owner) return { text: L('ui.leve.team.sharedData.routine'), person: false }
  return { text: r.owner === ctx.you ? L('ui.leve.team.sharedData.yourRoutine') : L('ui.leve.team.sharedData.routineOfFirst', { first: first(ctx.name(r.owner)) }), person: false }
}

// ---------- the areas ----------

type Member = Pick<Agent, 'id' | 'name' | 'archived'> & Partial<Pick<Agent, 'reportsTo' | 'kind' | 'entry' | 'sectorName'>>

// An area is one of the engine's sectors, by whoever leads it: its name and every colleague in it.
export interface Area {
  id: string // the colleague who leads it
  name: string
  members: { id: string; name: string }[] // whoever leads first
}

export function areasOf(agents: Member[]): Area[] {
  const team = agents.filter(isTeam)
  return headsOf(team).map((head) => ({
    id: head.id,
    name: sectorName(head, L('ui.leve.team.sharedData.areaOf')),
    members: [head, ...reportsOf(team, head.id)].map((a) => ({ id: a.id, name: a.name }))
  }))
}

// ---------- the history's filters ----------

// 'todos', 'meus' (what I asked for), an area (`area:<id>`) or one colleague (`colega:<id>`).
export type DoneFilter = 'todos' | 'meus' | `area:${string}` | `colega:${string}`

export function filterDone<T extends { id: string; agentId: string }>(done: T[], filter: DoneFilter, ctx: { you: string; askers: Map<string, Asker>; areas: Area[] }): T[] {
  if (filter === 'todos') return done
  if (filter === 'meus')
    return done.filter((d) => {
      const who = ctx.askers.get(d.id)
      return who?.kind === 'person' && who.id === ctx.you
    })
  if (filter.startsWith('colega:')) return done.filter((d) => d.agentId === filter.slice('colega:'.length))
  const area = ctx.areas.find((a) => a.id === filter.slice('area:'.length))
  return area ? done.filter((d) => area.members.some((m) => m.id === d.agentId)) : []
}

// ---------- the routines ----------

// Mine (they tell only me) and the groups' (the company's: whoever wants to know turns "Me avise" on).
export function routineLists<T extends Pick<Routine, 'scope' | 'owner' | 'name'>>(routines: T[], you: string): { mine: T[]; groups: T[] } {
  const byName = (a: T, b: T): number => a.name.localeCompare(b.name)
  return { mine: routines.filter((r) => r.scope !== 'channel' && r.owner === you).sort(byName), groups: routines.filter((r) => r.scope === 'channel').sort(byName) }
}

export const watching = (r: Pick<Routine, 'watchers'>, you: string): boolean => !!r.watchers?.includes(you)

// ---------- a folder's access, as the rows of "Quem entra" ----------

// One of three, the first being "no": Não vê · Vê · Edita, and Não lê · Lê · Lê e guarda.
export type Step = 0 | 1 | 2
const PERSON: (DocLevel | undefined)[] = [undefined, 'view', 'edit']
const COLLEAGUE: (AgentLevel | undefined)[] = [undefined, 'read', 'write']
export const stepOf = (l: DocLevel | AgentLevel | undefined): Step => (l === 'view' || l === 'read' ? 1 : l === 'edit' || l === 'write' ? 2 : 0)

export interface AccessRow {
  id: string
  step: Step // what holds for this row, with what the row above it gives
  floor: Step // the least it can be: what "Toda a empresa" or "Todos os colegas" already gives
}

export interface AccessRows {
  everyone: Step
  people: AccessRow[] // whoever works here: owners and whoever looks after the Tucano always get in
  allAgents: Step
  areas: AccessRow[]
}

export function accessRows(access: FolderAccess, people: Pick<Person, 'id' | 'role'>[], areas: Pick<Area, 'id'>[]): AccessRows {
  const everyone = stepOf(access.everyone)
  const allAgents = stepOf(access.allAgents)
  return {
    everyone,
    people: people.filter((p) => p.role === 'member').map((p) => ({ id: p.id, step: Math.max(everyone, stepOf(access.people[p.id])) as Step, floor: everyone })),
    allAgents,
    areas: areas.map((a) => ({ id: a.id, step: Math.max(allAgents, stepOf(access.sectors[a.id])) as Step, floor: allAgents }))
  }
}

function put<T extends string>(rec: Record<string, T>, id: string, level: T | undefined): Record<string, T> {
  const rest = { ...rec }
  delete rest[id]
  return level ? { ...rest, [id]: level } : rest
}

// A click on a row, as a new access. What the sheet doesn't show (a colleague picked one by one in
// Completo) stays as it was.
export type AccessPick = { row: 'everyone'; step: Step } | { row: 'person'; id: string; step: Step } | { row: 'allAgents'; step: Step } | { row: 'area'; id: string; step: Step }

export function pickAccess(access: FolderAccess, pick: AccessPick): FolderAccess {
  const next: FolderAccess = { ...access, people: { ...access.people }, sectors: { ...access.sectors }, agents: { ...access.agents } }
  if (pick.row === 'everyone') {
    delete next.everyone
    const level = PERSON[pick.step]
    return level ? { ...next, everyone: level } : next
  }
  if (pick.row === 'allAgents') {
    delete next.allAgents
    const level = COLLEAGUE[pick.step]
    return level ? { ...next, allAgents: level } : next
  }
  if (pick.row === 'person') return { ...next, people: put(next.people, pick.id, PERSON[pick.step]) }
  return { ...next, sectors: put(next.sectors, pick.id, COLLEAGUE[pick.step]) }
}

// The same access, however its keys were written: for "did anything change?".
export function sameAccess(a: FolderAccess | null, b: FolderAccess | null): boolean {
  const norm = (x: FolderAccess | null): string => {
    if (!x) return 'null'
    const rec = (r: Record<string, string>): [string, string][] => Object.entries(r).sort(([p], [q]) => p.localeCompare(q))
    return JSON.stringify([x.everyone ?? '', x.allAgents ?? '', rec(x.people), rec(x.sectors), rec(x.agents)])
  }
  return norm(a) === norm(b)
}

// ---------- who sees a folder, in a few words ----------

export interface FolderWho {
  text: string // "Só você", "Toda a empresa", "Financeiro e você"
  open: boolean // the whole company sees it (the screen draws people instead of a lock)
  own: boolean // a personal folder: nobody else gets in, and nobody can change that
  approval: boolean // what a colleague keeps here waits for a yes
}

type Folders = Pick<DocFolder, 'id' | 'parentId' | 'access' | 'privateTo' | 'needsApproval'>[]

// `me` reads it, and whoever reads a folder's card sees that folder: so "você" is always among its people.
export function folderWho(folders: Folders, folderId: string, ctx: { me: string; people: Pick<Person, 'id' | 'name'>[]; areas: Pick<Area, 'id' | 'name'>[] }): FolderWho {
  const { access, privateTo } = effectiveAccess(folders, folderId)
  const approval = approvalNeeded(folders, folderId)
  if (privateTo) return { text: privateTo === ctx.me ? L('ui.leve.team.sharedData.onlyYou') : L('ui.leve.team.sharedData.onlyWhoseFolderItIs'), open: false, own: true, approval: false }
  if (access.everyone) return { text: L('ui.leve.team.sharedData.wholeCompany'), open: true, own: false, approval }
  const areas = Object.keys(access.sectors).flatMap((id) => ctx.areas.find((a) => a.id === id)?.name ?? [])
  const people = Object.keys(access.people)
    .flatMap((id) => (id === ctx.me ? [] : (ctx.people.find((p) => p.id === id)?.name ?? [])))
    .map(first)
  const named = [...areas, ...(access.allAgents ? [L('ui.leve.team.sharedData.everyColleague')] : []), ...people]
  if (!named.length) return { text: L('ui.leve.team.sharedData.onlyWhoLooksAfterTucano'), open: false, own: false, approval }
  const you = L('ui.leve.team.sharedData.you')
  const text = named.length > 2 ? L('ui.leve.team.sharedData.namedNamed2AndNamedcount', { named: named[0], named2: named[1], namedCount: named.length - 2 }) : list([...named, you])
  return { text: text.charAt(0).toLocaleUpperCase(locale()) + text.slice(1), open: false, own: false, approval }
}

// ---------- the team's log, in Leve's words ----------

// "chamou alguém pra trabalhar aqui", "pôs Marcos pra cuidar de Clara": what the log kept, said the way
// Leve says things (colega, grupo, quem cuida do Tucano). Undefined for a kind this doesn't know: the
// screen then says it as Completo does.
export function activityWords(e: ActivityEntry, ctx: { person: (id: string) => string | undefined; agent: (id: string) => string | undefined; date: (at: number) => string }): string | undefined {
  const d = e.detail ?? {}
  const text = (key: string): string => (typeof d[key] === 'string' ? (d[key] as string) : '')
  const who = (id: unknown): string => (typeof id === 'string' ? ctx.person(id) : undefined) ?? L('ui.leve.team.sharedData.someone')
  const colleague = (id: unknown): string => (typeof id === 'string' ? ctx.agent(id) : undefined) ?? L('ui.leve.team.sharedData.colleague')
  const named = text('name')
  const as = (role: unknown): string => (role === 'admin' ? L('ui.leve.team.sharedData.toLookAfterTucano') : role === 'owner' ? L('ui.leve.team.sharedData.asTheOwner') : L('ui.leve.team.sharedData.toWorkHere'))
  const now = (role: unknown): string => (role === 'admin' ? L('ui.leve.team.sharedData.nowLooksAfterTucano') : role === 'owner' ? L('ui.leve.team.sharedData.nowTheOwner') : L('ui.leve.team.sharedData.nowWorksHere'))
  const service = text('connector') ? ` (${text('connector')})` : ''
  switch (e.kind) {
    case 'person.joined':
      return d['role'] === 'owner' ? L('ui.leve.team.sharedData.joinedTucano') : L('ui.leve.team.sharedData.joinedAs', { as: as(d['role']) })
    case 'person.restored':
      return L('ui.leve.team.sharedData.cameBackToTucano')
    case 'person.removed':
      return L('ui.leve.team.sharedData.removedNamedFromTucano', { named: named || who(e.target) })
    case 'person.role':
      return L('ui.leve.team.sharedData.changedWhoSRoleNow', { who: who(e.target), now: now(d['to']) })
    case 'person.access':
      return L('ui.leve.team.sharedData.changedWhatWhoSees', { who: who(e.target) })
    case 'person.email':
      return L('ui.leve.team.sharedData.setWhoSEmail', { who: who(e.target) })
    case 'person.email.refused':
      return L('ui.people.saidTheEmailWasntTheirs', { who: who(d['by']) })
    case 'person.delegation':
      return d['to']
        ? L('ui.leve.team.sharedData.pickedWhoToAnswerInTheir', { who: who(d['to']), until: typeof d['until'], date: (typeof d['until'] === 'number') ? ctx.date(d['until']) : undefined })
        : L('ui.leve.team.sharedData.isAnsweringForThemselves')
    case 'person.purged':
      return L('ui.leve.team.sharedData.deletedNamedSData', { named: named || who(e.target) })
    case 'invite.created':
      return d['restore'] ? L('ui.leve.team.sharedData.invitedWhoBack', { who: who(d['restore']) }) : L('ui.leve.team.sharedData.invitedSomeoneAs', { as: as(d['role']) })
    case 'invite.revoked':
      return L('ui.leve.team.sharedData.cancelledAnInvite')
    case 'approval.decided':
      return L('ui.leve.team.sharedData.refusedAnActionOfColleague', { decision: d['decision'], colleague: colleague(d['agentId']), service })
    case 'approval.always':
      return L('ui.leve.team.sharedData.allowedAKindOfActionService', { service })
    case 'proposal.forwarded':
      return L('ui.leve.team.sharedData.askedWhoeverLooksAfterTucano')
    case 'team.imported':
      return L('ui.leve.team.sharedData.broughtInAReadyMadeTeam')
    case 'wiki.source_removed':
      return text('title') ? L('ui.leve.team.sharedData.deletedTextFromWhatTheTeam', { text: text('title') }) : L('ui.leve.team.sharedData.deletedASourceFromWhatThe')
    case 'conversation.cleared':
      return L('ui.people.clearedConversationHistory')
    case 'channel.deleted':
      return named ? L('ui.leve.team.sharedData.deletedTheGroupNamed', { named }) : L('ui.leve.team.sharedData.deletedAGroup')
    case 'channel.created':
      return d['closed'] ? L('ui.leve.team.sharedData.madeAClosedGroup') : named ? L('ui.leve.team.sharedData.madeTheGroupNamed', { named }) : L('ui.leve.team.sharedData.madeAGroup')
    case 'channel.summary_edited':
      return L('ui.leve.team.sharedData.changedAGroupsSummary')
    case 'agent.owner':
      return L('ui.leve.team.sharedData.putSomeoneElseToLookAfter', { text: text('to'), hasText: !!text('to'), named, hasNamed: !!named })
    case 'document.to_personal':
      return named ? L('ui.leve.team.sharedData.tookTheFileNamedToTheirPersonal', { named }) : L('ui.leve.team.sharedData.tookAFileToTheirPersonal')
    case 'document.folder_access':
      return named ? L('ui.leve.team.sharedData.changedWhoSeesTheFolderNamed', { named }) : L('ui.leve.team.sharedData.changedWhoSeesAFolder')
    case 'document.deleted':
      return named ? L('ui.leve.team.sharedData.deletedTheFileNamedForGood', { named }) : L('ui.leve.team.sharedData.deletedAFileForGood')
    case 'message.deleted':
      return named ? L('ui.leve.team.sharedData.deletedAMessageInNamed', { named }) : L('ui.leve.team.sharedData.deletedAMessage')
    case 'dm.deleted':
      return L('ui.leve.team.sharedData.deletedAConversation')
  }
  const [thing, verb] = e.kind.split('.')
  const noun = (
    {
      agent: [L('ui.leve.team.sharedData.colleague2'), L('ui.leve.team.sharedData.colleague')],
      connector: [L('ui.leve.team.sharedData.service'), L('ui.leve.team.sharedData.service2')],
      routine: [L('ui.leve.team.sharedData.routine2'), L('ui.leve.team.sharedData.routine')],
      channel: [L('ui.leve.team.sharedData.group'), L('ui.leve.team.sharedData.group2')],
      vault_login: [L('ui.leve.team.sharedData.savedLoginFor'), L('ui.leve.team.sharedData.savedLogin')]
    } as Record<string, [string, string]>
  )[thing ?? '']
  const did = ({ created: L('ui.leve.team.sharedData.made'), updated: L('ui.leve.team.sharedData.changed'), removed: L('ui.leve.team.sharedData.removed'), archived: L('ui.leve.team.sharedData.archived'), deleted: L('ui.leve.team.sharedData.deleted'), restored: L('ui.leve.team.sharedData.broughtBack') } as Record<string, string>)[verb ?? '']
  if (!noun || !did) return undefined
  return named ? `${did} ${noun[0]} ${named}` : `${did} ${noun[1]}`
}
