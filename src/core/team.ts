// A team as a Markdown file (spec §21): the agents, skills, channels and
// routines, readable by a person and importable on another Mac. No credentials,
// no memories, no conversations; grants and triggers point at connectors by
// name, and imported routines come in turned off.
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { basename, join } from 'node:path'
import { delegationLimitsError, validDelegationLimits } from '../shared/delegation-limits'
import { L, locale } from '../shared/lang'
import { overlongSkillNote } from '../shared/skills'
import { bossOf, possibleBosses } from '../shared/org'
import { isWorkplace, type Workplace } from '../shared/workplace'
import { describeSchedule, MAX_AGENT_ROUTINES, modelInfo, QUIET_MAX, QUIET_MIN, type Agent, type AgentColor, type Effort, type GrantLevel, type Routine, type Schedule, type Trigger } from '../shared/types'
import { cleanLook } from './agent-look'
import { skillName } from './skills'
import type { Db } from './db'

const FENCE = 'tucano-team'
const OLD_FENCE = 'agent-desk-team' // teams exported before the rename
const KEEP_BACKUPS = 7
const DAY = 86_400_000

interface TeamFile {
  version: 1
  agents: {
    handle: string
    name: string
    role: string
    color: AgentColor
    customColor?: string
    avatar?: Agent['avatar'] // the drawn one; a picture stays on its computer
    avatarFinish?: Agent['avatarFinish'] // the drawn one's finish (plush or glass)
    instructions: string
    model: string
    effort: Effort
    limit: number
    delegationLimits?: Agent['delegationLimits']
    web: boolean
    computer: boolean
    workplace?: Workplace // on a server, their computer or the server's (src/shared/workplace.ts)
    grants: Record<string, GrantLevel> // by connector name
    reportsTo?: string // the handle of the agent it answers to (src/shared/org.ts)
    sectorName?: string // a sector head's name for its sector
    sectorDoes?: string // and what the sector solves
    entry?: boolean // an entry point, over the sectors
  }[]
  skills: { name: string; description: string; body: string; agents: string[] }[] // agents by handle
  channels: { name: string; topic?: string; members: string[] }[]
  routines: { name: string; agent: string; where: string; prompt: string; schedule: Schedule; trigger?: { kind: 'poll'; connector: string; tool: string; args: Record<string, unknown>; everyMinutes: number } | { kind: 'webhook' } | { kind: 'quiet'; minutes: number } }[]
}

// `by`: who exports (the owner when left out). A routine in a DM goes only when the DM is theirs:
// no one takes another person's DM along (with one person, as always, every routine goes).
export function exportTeam(db: Db, by = db.ownerId()): string {
  const agents = db.agents().filter((a) => !a.archived && a.kind !== 'tuca') // each install has its own Tuca
  const handle = (id: string): string | undefined => agents.find((a) => a.id === id)?.handle
  const connectors = db.connectors()
  const connectorName = (id: string): string | undefined => connectors.find((c) => c.id === id)?.name
  const channels = db.conversations().filter((c) => c.kind === 'channel' && !c.people) // a closed channel is its people's: it never leaves in a team file
  const where = (convId: string): string => {
    const c = db.conversation(convId)
    return c?.kind === 'channel' ? `#${c.name}` : 'dm'
  }

  const data: TeamFile = {
    version: 1,
    agents: agents.map((a) => ({
      handle: a.handle,
      name: a.name,
      role: a.role,
      color: a.color,
      ...(a.customColor ? { customColor: a.customColor } : {}),
      ...(a.avatar ? { avatar: a.avatar } : {}),
      ...(a.avatar && a.avatarFinish ? { avatarFinish: a.avatarFinish } : {}),
      instructions: a.instructions,
      model: a.modelId,
      effort: a.effort,
      limit: a.limit,
      ...(a.delegationLimits ? { delegationLimits: a.delegationLimits } : {}),
      web: a.web !== false,
      computer: a.computer,
      ...(a.workplace ? { workplace: a.workplace } : {}),
      grants: Object.fromEntries(Object.entries(a.grants).flatMap(([id, g]) => (g !== 'none' && connectorName(id) ? [[connectorName(id)!, g]] : []))),
      ...(bossOf(agents, a) ? { reportsTo: bossOf(agents, a)!.handle } : {}),
      ...(a.sectorName ? { sectorName: a.sectorName } : {}),
      ...(a.sectorDoes ? { sectorDoes: a.sectorDoes } : {}),
      ...(a.entry ? { entry: true } : {})
    })),
    skills: db.skills().filter((k) => k.state === 'active').map((k) => ({ name: k.name, description: k.description, body: k.body, agents: k.agents.flatMap((id) => handle(id) ?? []) })),
    channels: channels.map((c) => ({ name: c.name, topic: c.topic, members: c.members.flatMap((id) => handle(id) ?? []) })),
    routines: db.routines().flatMap((r) => {
      const agent = handle(r.agentId)
      const c = db.conversationOwner(r.conversationId)
      // A closed channel's (or a conversation between two people's) never leaves, as the channel itself doesn't.
      if (!agent || !c || c.people || (c.kind === 'dm' && (c.owner ?? db.ownerId()) !== by)) return []
      const t = r.trigger
      const trigger = t?.kind === 'poll' ? (connectorName(t.connectorId) ? { kind: 'poll' as const, connector: connectorName(t.connectorId)!, tool: t.tool, args: t.args, everyMinutes: t.everyMinutes } : undefined) : t?.kind === 'quiet' ? { kind: 'quiet' as const, minutes: t.minutes } : t ? { kind: 'webhook' as const } : undefined
      return [{ name: r.name, agent, where: where(r.conversationId), prompt: r.prompt, schedule: r.schedule, ...(trigger ? { trigger } : {}) }]
    })
  }

  const md = [
    L('core.team.tucanoTeam'),
    '',
    L('core.team.exportedOnValueNoCredentials', { value: new Date().toLocaleString(locale()) }),
    '',
    L('core.team.agents'),
    ...data.agents.map(
      (a) =>
        `- **${a.name}** (@${a.handle})${a.role ? ` · ${a.role}` : ''} · ${modelInfo(a.model)?.label ?? a.model}${a.computer ? L('core.team.withAComputer') : ''}${Object.keys(a.grants).length ? ` · ${L('core.team.uses')} ${Object.keys(a.grants).join(', ')}` : ''}`
    ),
    '',
    ...(data.skills.length ? ['## Skills', ...data.skills.map((k) => `- **${k.name}**: ${k.description}`), ''] : []),
    ...(data.channels.length ? [L('core.team.channels'), ...data.channels.map((c) => `- #${c.name}: ${c.members.map((h) => `@${h}`).join(', ') || L('core.team.noAgents')}`), ''] : []),
    ...(data.routines.length
      ? [
          L('core.team.routines'),
          ...data.routines.map(
            (r) =>
              `- **${r.name}** (@${r.agent}, ${r.where === 'dm' ? L('core.team.inTheDm') : r.where}): ${r.trigger ? (r.trigger.kind === 'poll' ? L('core.team.whenSomethingNewShowsUpIn', { connector: r.trigger.connector, tool: r.trigger.tool }) : r.trigger.kind === 'quiet' ? L('core.tucaHelp.whenQuietForMinutes', { minutes: r.trigger.minutes }) : L('core.team.whenCalledOnThisComputer')) : describeSchedule(r.schedule)}`
          ),
          ''
        ]
      : []),
    L('core.team.blockBelowIsWhatTheAppImports'),
    `\`\`\`json ${FENCE}`,
    JSON.stringify(data, null, 2),
    '```',
    ''
  ]
  return md.join('\n')
}

// A person's DM with an agent, made when there is none yet: where a routine of theirs for that agent
// posts (a team file's, a store item's: src/core/store.ts).
export function ownDm(db: Db, agentId: string, by: string): string {
  const mine = db.conversations().find((c) => c.kind === 'dm' && c.name === agentId && (c.owner ?? db.ownerId()) === by)?.id
  if (mine) return mine
  const id = randomUUID()
  db.createConversation({ id, kind: 'dm', name: agentId, members: [agentId], owner: by })
  return id
}

// Adds what isn't there yet (agents by handle, skills and channels by name).
// Routines come in off; a grant or trigger whose connector doesn't exist here is left out.
// `by`: who imports (the owner when left out): a routine for a DM goes into their DM with that
// agent, never into someone else's; what comes in is theirs.
export function importTeam(db: Db, text: string, defaultLimit: number, by = db.ownerId()): string {
  const m = new RegExp('```json (?:' + FENCE + '|' + OLD_FENCE + ')\\n([\\s\\S]*?)\\n```').exec(text)
  if (!m) throw new Error(L('core.team.thatFileIsntATeamExported'))
  let data: TeamFile
  try {
    data = JSON.parse(m[1]!) as TeamFile
  } catch {
    throw new Error(L('core.team.teamsBlockIsCorrupted'))
  }
  if (data.version !== 1) throw new Error(L('core.team.unknownTeamVersion'))
  // Check even hand-edited values before importing the first agent.
  for (const a of data.agents ?? []) {
    if (a.delegationLimits !== undefined && !validDelegationLimits(a.delegationLimits)) throw new Error(delegationLimitsError())
  }
  const connectors = db.connectors()
  const connectorId = (name: string): string | undefined => connectors.find((c) => c.name === name)?.id
  const added = { agents: 0, skills: 0, channels: 0, routines: 0, skipped: [] as string[] }
  const longSkills: string[] = []

  const cameIn: string[] = []
  for (const a of data.agents ?? []) {
    if (db.agents().some((x) => x.handle === a.handle)) continue
    const agent: Agent = {
      id: randomUUID(),
      name: a.name,
      handle: a.handle,
      role: a.role ?? '',
      color: a.color ?? 'sky',
      customColor: a.customColor,
      avatar: a.avatar,
      avatarFinish: a.avatarFinish, // cleanLook keeps it only with a drawn avatar that passes its check
      instructions: a.instructions ?? '',
      modelId: modelInfo(a.model)?.id ? a.model : 'sonnet',
      effort: a.effort ?? 'medium',
      maxRoutines: MAX_AGENT_ROUTINES,
      delegationLimits: a.delegationLimits,
      limit: a.limit || defaultLimit,
      used: 0,
      grants: Object.fromEntries(Object.entries(a.grants ?? {}).flatMap(([name, g]) => (connectorId(name) ? [[connectorId(name)!, g]] : (added.skipped.push(L('core.team.handleSAccessToName', { handle: a.handle, name })), [])))),
      memory: 'auto',
      computer: false, // turned on by hand: it downloads a system
      ...(isWorkplace(a.workplace) ? { workplace: a.workplace } : {}),
      web: a.web,
      archived: false,
      ...(typeof a.sectorName === 'string' && a.sectorName.trim() ? { sectorName: a.sectorName.trim().slice(0, 40) } : {}),
      ...(typeof a.sectorDoes === 'string' && a.sectorDoes.trim() ? { sectorDoes: a.sectorDoes.replace(/\s+/g, ' ').trim().slice(0, 200) } : {}),
      ...(a.entry === true ? { entry: true } : {})
    }
    db.saveAgent(cleanLook(agent))
    added.agents++
    cameIn.push(a.handle)
  }
  const byHandle = (h: string): string | undefined => db.agents().find((x) => x.handle === h)?.id
  // Who answers to whom, once everyone is in: only for the agents that came in now, and never into a loop.
  for (const a of data.agents ?? []) {
    const id = cameIn.includes(a.handle) ? byHandle(a.handle) : undefined
    const boss = a.reportsTo ? byHandle(a.reportsTo) : undefined
    if (id && boss && possibleBosses(db.agents(), id).some((x) => x.id === boss)) db.saveAgent({ ...db.agent(id)!, reportsTo: boss })
  }

  for (const k of data.skills ?? []) {
    // A file written by hand may name a skill as a title ("Release checklist"): it's kept under the name
    // agents read it by (read_skill looks a skill up by skillName), as a skill made here would be.
    const name = skillName(k.name ?? '')
    if (!name || db.skills().some((x) => x.state === 'active' && x.name === name)) continue
    const note = overlongSkillNote(name, k.body.length)
    if (note) longSkills.push(note)
    const at = Date.now()
    db.saveSkill({ id: randomUUID(), name, description: k.description, body: k.body, agents: k.agents.flatMap((h) => byHandle(h) ?? []), state: 'active', createdAt: at, updatedAt: at })
    added.skills++
  }

  for (const c of data.channels ?? []) {
    const existing = db.conversations().find((x) => x.kind === 'channel' && x.name === c.name && !x.people)
    const members = c.members.flatMap((h) => byHandle(h) ?? [])
    if (existing) {
      for (const id of members) if (!existing.members.includes(id)) db.setAgentChannels(id, [...db.conversations().filter((x) => x.kind === 'channel' && x.members.includes(id)).map((x) => x.id), existing.id])
      continue
    }
    db.createConversation({ id: randomUUID(), kind: 'channel', name: c.name, topic: c.topic, members, createdBy: by })
    added.channels++
  }

  for (const r of data.routines ?? []) {
    const agentId = byHandle(r.agent)
    const mine = (id: string): boolean => {
      const c = db.conversationOwner(id)
      return !!c && (c.kind !== 'dm' || (c.owner ?? db.ownerId()) === by)
    }
    if (!agentId || db.routines().some((x) => x.name === r.name && x.agentId === agentId && mine(x.conversationId))) continue
    let conversationId: string | undefined
    if (r.where === 'dm') conversationId = ownDm(db, agentId, by)
    else conversationId = db.conversations().find((c) => c.kind === 'channel' && !c.people && `#${c.name}` === r.where)?.id
    let trigger: Trigger | undefined
    if (r.trigger?.kind === 'poll') {
      const id = connectorId(r.trigger.connector)
      if (!id) {
        added.skipped.push(L('core.team.routineNameNeedsTheConnector', { name: r.name, connector: r.trigger.connector }))
        continue
      }
      trigger = { kind: 'poll', connectorId: id, tool: r.trigger.tool, args: r.trigger.args, everyMinutes: r.trigger.everyMinutes }
    } else if (r.trigger?.kind === 'webhook') trigger = { kind: 'webhook', token: randomUUID().replace(/-/g, '') }
    else if (r.trigger?.kind === 'quiet') trigger = { kind: 'quiet', minutes: Math.min(QUIET_MAX, Math.max(QUIET_MIN, Math.round(Number(r.trigger.minutes)) || 30)) }
    if (!conversationId) continue
    const routine: Routine = { id: randomUUID(), name: r.name, agentId, conversationId, prompt: r.prompt, schedule: r.schedule, trigger, enabled: false, createdAt: Date.now(), owner: by }
    db.saveRoutine(routine)
    added.routines++
  }

  const parts = [
    added.agents && L('core.team.agentsAgents', { agents: added.agents }),
    added.skills && `${added.skills} skill${added.skills > 1 ? 's' : ''}`,
    added.channels && L('core.team.channelsChannels', { channels: added.channels }),
    added.routines && L('core.team.routinesRoutinesOff', { routines: added.routines })
  ].filter(Boolean)
  const done = parts.length ? L('core.team.importedParts', { parts: parts.join(', ') }) : L('core.team.nothingNewEverythingAlready')
  const long = longSkills.length ? L('core.team.longSkillsLongskills', { longSkills: longSkills.join('; ') }) : ''
  return `${done}${added.skipped.length ? L('core.team.leftOutSkipped', { skipped: added.skipped.join('; ') }) : ''}${long}`
}

// ---------- backups ----------

// One copy at a time: the button pressed while the day's is being written waits for it.
let copying: Promise<unknown> = Promise.resolve()
function inTurn<T>(copy: () => Promise<T>): Promise<T> {
  const mine = copying.then(copy)
  copying = mine.catch(() => {})
  return mine
}

// A copy of the database (secrets stay encrypted for this Mac's keychain), named by
// when and then which workspace: names sort by date, so the oldest go first.
export const backup = (db: Db, dir: string, workspaceName?: string): Promise<string> => inTurn(() => copyTo(db, dir, workspaceName))

async function copyTo(db: Db, dir: string, workspaceName?: string): Promise<string> {
  mkdirSync(dir, { recursive: true })
  // What a copy cut short left here (the app closed in the middle of it): none is being written now.
  for (const f of readdirSync(dir)) if (/^tucano-.*\.db\.tmp(-journal)?$/.test(f)) rmSync(join(dir, f), { force: true })
  const safe = (workspaceName ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
  const stamp = new Date().toISOString().replace(/[:T.]/g, '-').slice(0, -1)
  const file = join(dir, `tucano-${stamp}-${randomUUID()}${safe ? `-${safe}` : ''}.db`)
  const temp = `${file}.tmp`
  try {
    await db.backupAside(temp).catch((e: unknown) => {
      // No day without its copy: on the core's own thread, which waits for it, as a last resort.
      console.error('[backup] the thread could not write the copy:', e)
      rmSync(temp, { force: true })
      db.backupTo(temp)
    })
    renameSync(temp, file)
  } finally {
    rmSync(temp, { force: true })
  }
  const old = readdirSync(dir)
    .filter((f) => f !== basename(file) && /^(tucano|agent-desk)-.*\.db$/.test(f)) // and the ones from before the rename
    .sort()
    .slice(0, 1 - KEEP_BACKUPS)
  for (const f of old) rmSync(join(dir, f), { force: true })
  return file
}

// Once a day, at startup or while the app stays open.
export const backupIfDue = (db: Db, dir: string, workspaceName?: string): Promise<void> =>
  inTurn(async () => {
    const last = existsSync(dir)
      ? readdirSync(dir)
          .filter((f) => f.endsWith('.db'))
          .map((f) => statSync(join(dir, f)).mtimeMs)
          .sort()
          .at(-1)
      : undefined
    if (!last || Date.now() - last > DAY) await copyTo(db, dir, workspaceName)
  })
