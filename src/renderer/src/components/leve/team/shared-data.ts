// Leve with a team, what belongs to everyone: who asked for each piece of work, the history's filters,
// whose each routine is, a folder's access as the rows of "Quem entra" (and back), who sees a folder in a
// few words, and the team's log in Leve's words. Worked out without React so it can be tested.
import { L } from '../../../../../shared/lang'
import { approvalNeeded, effectiveAccess } from '../../../../../shared/doc-access'
import type { AgentLevel, DocFolder, DocLevel, FolderAccess } from '../../../../../shared/docs'
import { headsOf, reportsOf, sectorName } from '../../../../../shared/org'
import { isTeam, type ActivityEntry, type Agent, type Message, type Person, type Routine } from '../../../../../shared/types'

const first = (name: string): string => name.trim().split(/\s+/)[0] || name
const list = (xs: string[]): string => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} ${L('e', 'and')} ${xs[xs.length - 1]}`)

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

export function askersOf(messages: Record<string, Message[]>): Map<string, Asker> {
  const out = new Map<string, Asker>()
  for (const one of Object.values(messages)) for (const [id, who] of askersIn(one)) out.set(id, who)
  return out
}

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
  if (who.kind === 'person') return { text: who.id === ctx.you ? L('seu pedido', 'your request') : L(`pedido de ${first(ctx.name(who.id))}`, `asked by ${first(ctx.name(who.id))}`), person: true }
  const r = ctx.routines.find((x) => x.id === who.id)
  if (!r) return { text: L('uma rotina', 'a routine'), person: false }
  if (r.scope === 'channel') {
    const group = ctx.group(r.conversationId)
    return { text: group ? L(`rotina do grupo ${group}`, `routine of the group ${group}`) : L('rotina de um grupo', 'routine of a group'), person: false }
  }
  if (!r.owner) return { text: L('uma rotina', 'a routine'), person: false }
  return { text: r.owner === ctx.you ? L('sua rotina', 'your routine') : L(`rotina de ${first(ctx.name(r.owner))}`, `routine of ${first(ctx.name(r.owner))}`), person: false }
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
    name: sectorName(head, L('Área de', 'Area of')),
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
  if (privateTo) return { text: privateTo === ctx.me ? L('Só você', 'Only you') : L('Só quem é dono da pasta', 'Only whose folder it is'), open: false, own: true, approval: false }
  if (access.everyone) return { text: L('Toda a empresa', 'The whole company'), open: true, own: false, approval }
  const areas = Object.keys(access.sectors).flatMap((id) => ctx.areas.find((a) => a.id === id)?.name ?? [])
  const people = Object.keys(access.people)
    .flatMap((id) => (id === ctx.me ? [] : (ctx.people.find((p) => p.id === id)?.name ?? [])))
    .map(first)
  const named = [...areas, ...(access.allAgents ? [L('todos os colegas', 'every colleague')] : []), ...people]
  if (!named.length) return { text: L('Só quem cuida do Tucano', 'Only who looks after Tucano'), open: false, own: false, approval }
  const you = L('você', 'you')
  const text = named.length > 2 ? L(`${named[0]}, ${named[1]} e mais ${named.length - 2}`, `${named[0]}, ${named[1]} and ${named.length - 2} more`) : list([...named, you])
  return { text: text.charAt(0).toUpperCase() + text.slice(1), open: false, own: false, approval }
}

// ---------- the team's log, in Leve's words ----------

// "chamou alguém pra trabalhar aqui", "pôs Marcos pra cuidar de Clara": what the log kept, said the way
// Leve says things (colega, grupo, quem cuida do Tucano). Undefined for a kind this doesn't know: the
// screen then says it as Completo does.
export function activityWords(e: ActivityEntry, ctx: { person: (id: string) => string | undefined; agent: (id: string) => string | undefined; date: (at: number) => string }): string | undefined {
  const d = e.detail ?? {}
  const text = (key: string): string => (typeof d[key] === 'string' ? (d[key] as string) : '')
  const who = (id: unknown): string => (typeof id === 'string' ? ctx.person(id) : undefined) ?? L('alguém', 'someone')
  const colleague = (id: unknown): string => (typeof id === 'string' ? ctx.agent(id) : undefined) ?? L('um colega', 'a colleague')
  const named = text('name')
  const as = (role: unknown): string => (role === 'admin' ? L('pra cuidar do Tucano', 'to look after Tucano') : role === 'owner' ? L('como quem é dono', 'as the owner') : L('pra trabalhar aqui', 'to work here'))
  const now = (role: unknown): string => (role === 'admin' ? L('agora cuida do Tucano', 'now looks after Tucano') : role === 'owner' ? L('agora é quem é dono', 'now the owner') : L('agora trabalha aqui', 'now works here'))
  const service = text('connector') ? ` (${text('connector')})` : ''
  switch (e.kind) {
    case 'person.joined':
      return d['role'] === 'owner' ? L('entrou no Tucano', 'joined Tucano') : L(`entrou ${as(d['role'])}`, `joined ${as(d['role'])}`)
    case 'person.restored':
      return L('voltou ao Tucano', 'came back to Tucano')
    case 'person.removed':
      return L(`tirou ${named || who(e.target)} do Tucano`, `removed ${named || who(e.target)} from Tucano`)
    case 'person.role':
      return L(`mudou o papel de ${who(e.target)}: ${now(d['to'])}`, `changed ${who(e.target)}'s role: ${now(d['to'])}`)
    case 'person.access':
      return L(`mudou o que ${who(e.target)} vê`, `changed what ${who(e.target)} sees`)
    case 'person.delegation':
      return d['to']
        ? L(`escolheu ${who(d['to'])} pra responder em seu lugar${typeof d['until'] === 'number' ? ` até ${ctx.date(d['until'])}` : ''}`, `picked ${who(d['to'])} to answer in their place${typeof d['until'] === 'number' ? ` until ${ctx.date(d['until'])}` : ''}`)
        : L('voltou a responder por conta própria', 'is answering for themselves again')
    case 'person.purged':
      return L(`apagou os dados de ${named || who(e.target)}`, `deleted ${named || who(e.target)}'s data`)
    case 'invite.created':
      return d['restore'] ? L(`chamou ${who(d['restore'])} de volta`, `invited ${who(d['restore'])} back`) : L(`chamou alguém ${as(d['role'])}`, `invited someone ${as(d['role'])}`)
    case 'invite.revoked':
      return L('cancelou um convite', 'cancelled an invite')
    case 'approval.decided':
      return L(`${d['decision'] === 'approved' ? 'aprovou' : 'recusou'} uma ação de ${colleague(d['agentId'])}${service}`, `${d['decision'] === 'approved' ? 'approved' : 'refused'} an action of ${colleague(d['agentId'])}${service}`)
    case 'approval.always':
      return L(`liberou um tipo de ação${service} sem pedir ok`, `allowed a kind of action${service} without asking`)
    case 'proposal.forwarded':
      return L('pediu a quem cuida do Tucano pra aplicar uma proposta do Tuca', 'asked whoever looks after Tucano to apply a proposal from Tuca')
    case 'team.imported':
      return L('trouxe um time pronto', 'brought in a ready-made team')
    case 'wiki.source_removed':
      return text('title') ? L(`apagou “${text('title')}” do que o time sabe`, `deleted “${text('title')}” from what the team knows`) : L('apagou uma fonte do que o time sabe', 'deleted a source from what the team knows')
    case 'channel.deleted':
      return named ? L(`apagou o grupo ${named}`, `deleted the group ${named}`) : L('apagou um grupo', 'deleted a group')
    case 'channel.created':
      return d['closed'] ? L('criou um grupo fechado', 'made a closed group') : named ? L(`criou o grupo ${named}`, `made the group ${named}`) : L('criou um grupo', 'made a group')
    case 'channel.summary_edited':
      return L('mudou o resumo de um grupo', "changed a group's summary")
    case 'agent.owner':
      return L(`pôs ${text('to') || 'outra pessoa'} pra cuidar de ${named || 'um colega'}`, `put ${text('to') || 'someone else'} to look after ${named || 'a colleague'}`)
    case 'document.to_personal':
      return named ? L(`levou o arquivo “${named}” pra pasta pessoal`, `took the file “${named}” to their personal folder`) : L('levou um arquivo pra pasta pessoal', 'took a file to their personal folder')
    case 'document.folder_access':
      return named ? L(`mudou quem vê a pasta ${named}`, `changed who sees the folder ${named}`) : L('mudou quem vê uma pasta', 'changed who sees a folder')
    case 'document.deleted':
      return named ? L(`apagou de vez o arquivo “${named}”`, `deleted the file “${named}” for good`) : L('apagou um arquivo de vez', 'deleted a file for good')
    case 'dm.deleted':
      return L('apagou uma conversa', 'deleted a conversation')
  }
  const [thing, verb] = e.kind.split('.')
  const noun = (
    {
      agent: [L('o colega', 'the colleague'), L('um colega', 'a colleague')],
      connector: [L('o serviço', 'the service'), L('um serviço', 'a service')],
      routine: [L('a rotina', 'the routine'), L('uma rotina', 'a routine')],
      channel: [L('o grupo', 'the group'), L('um grupo', 'a group')],
      vault_login: [L('o login guardado de', 'the saved login for'), L('um login guardado', 'a saved login')]
    } as Record<string, [string, string]>
  )[thing ?? '']
  const did = ({ created: L('criou', 'made'), updated: L('mudou', 'changed'), removed: L('tirou', 'removed'), archived: L('arquivou', 'archived'), deleted: L('apagou', 'deleted'), restored: L('trouxe de volta', 'brought back') } as Record<string, string>)[verb ?? '']
  if (!noun || !did) return undefined
  return named ? `${did} ${noun[0]} ${named}` : `${did} ${noun[1]}`
}
