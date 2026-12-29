// An agent made a specialist: it studies a subject before (or while) it works, and keeps what it learned.
// The person names the subject, the topics come suggested by a cheap model and stay theirs to change, and
// links they trust are read first. The agent studies one topic at a time, as replies of its own in a thread
// of its DM with whoever started it (the person sees every page it read, as with any reply), using the web
// tools it already has. What it writes on each topic becomes a skill of its own: its line goes in every
// prompt, its body is read only when the work calls for it, so what it knows grows without making every
// reply dearer. The last topic is always this business (its context, wiki and documents). Nothing waits on
// the study: the agent answers meanwhile with what it knows so far. Kept weekly, it looks for what changed.
import { randomUUID } from 'node:crypto'
import { L } from '../shared/lang'
import type { CoreEvent } from '../shared/rpc'
import { SPECIALTY_MAX_SOURCES, SPECIALTY_MAX_TOPICS, type Agent, type Conversation, type Message, type Specialty, type SpecialtyTopic } from '../shared/types'
import type { Db } from './db'
import { skillName, type Skills } from './skills'

export const WEEK_MS = 7 * 24 * 3_600_000
const MAX_AREA = 200
const MAX_TOPIC = 120
const MAX_SOURCE = 2_000
const MIN_LEARNED = 80 // a reply shorter than this taught nothing worth keeping
const MAX_FILE_TEXT = 80_000 // characters of a given file the agent reads in one go

export interface SpecialtyDeps {
  db: Db
  skills: Skills
  emit: (e: CoreEvent) => void
  workspaceName: () => string
  // The DM between this agent and this person: the one there is, or a new one.
  dm: (agentId: string, personId: string) => string
  // One reply of the agent's in that thread, on `task`, after a note people read; resolves when it ends.
  reply: (agent: Agent, conv: Conversation, threadId: string, note: string, task: string) => Promise<Message | undefined>
  stop: (messageId: string) => void
  // A cheap model's answer, for the suggested topics; undefined when there's none to ask.
  ask?: (system: string, prompt: string) => Promise<string | undefined>
  // A file the person gave: its text, and where that text is kept until the agent reads it.
  extract?: (name: string, data: Buffer) => Promise<string>
  files?: { keep: (agentId: string, text: string) => string; read: (key: string) => string | undefined }
  // The instructions it wrote for itself once it studied, left in the conversation as a card to approve.
  propose?: (agent: Agent, conversationId: string, instructions: string) => void
  now?: () => number
}

export interface SpecialtyInput {
  area: string
  topics: string[]
  sources: string[]
  by: string // the person starting it
}

// An agent as a cheap model drafts it from what it's going to do (the new-agent screen).
export interface JobDraft {
  name: string
  role: string
  area: string
  topics: string[]
}

const MAX_INSTRUCTIONS = 8_000
// Names for an agent drafted with no model to ask.
const NAMES = ['Bia', 'Leo', 'Duda', 'Caio', 'Iara', 'Tom', 'Malu', 'Davi', 'Lina', 'Raul']

const clean = (s: unknown, max: number): string => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const linksIn = (text: string): number => new Set(text.match(/https?:\/\/[^\s)\]>"']+/g) ?? []).size

// Words a short subject never starts or ends on (articles, prepositions, conjunctions), in Portuguese and English.
const STOP = new Set('a o as os um uma uns umas de da do das dos em no na nos nas num numa para pra pro pros pras por pelo pela pelos pelas com sem sobre e ou que me te se the an of to for in on at by with about and or after up out over into from'.split(' '))
// Owners' words: "da minha confeitaria" says whose, not what; the subject goes without it.
const MINE = new Set('meu minha meus minhas nosso nossa nossos nossas seu sua seus suas my our your'.split(' '))
// Where a second thing to do starts: the subject is the first.
const AND = new Set('e ou que quando como and or that when how while'.split(' '))
// A job usually starts with what to do: an infinitive ("cuidar", "organizar"), or one of English's own.
const VERB_EN = new Set('look take help manage handle run keep write answer sort plan find track organize organise watch reply follow review check do make build care remind'.split(' '))
const isVerb = (w: string): boolean => /^[a-zà-ú]{3,}(?:ar|er|ir|or|ôr)$/i.test(w) || VERB_EN.has(w.toLowerCase())

// The subject of a job, in a few words, for when no model drafts it: "Cuidar da divulgação da minha confeitaria
// no Instagram: o que postar…" → "divulgação no Instagram". Its first clause, without the verb it starts with,
// whose it is, or what comes after an "e"; never starting or ending on an article or a preposition; at most five
// words, lower case at the start (a proper noun keeps its capital). Empty when nothing is left.
export function subjectOf(job: string): string {
  const clause = (job.split(/[.:;!?\n,(]/)[0] ?? '').trim().replace(/^(?:alguém|someone)\s+(?:pra|para|que|to|who|that)\s+/i, '').replace(/^to\s+/i, '')
  let words = clause.split(/\s+/).filter(Boolean)
  const lower = (w: string): string => w.toLowerCase()
  if (words[0] && isVerb(words[0])) words = words.slice(1)
  const cut = words.findIndex((w, i) => i > 0 && AND.has(lower(w)))
  if (cut > 0) words = words.slice(0, cut)
  const kept: string[] = []
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!
    if (!MINE.has(lower(w))) {
      kept.push(w)
      continue
    }
    // "da minha confeitaria": the preposition before and the noun after go too, unless that leaves nothing.
    if (kept.length && STOP.has(lower(kept.at(-1)!)) && kept.length > 1) {
      kept.pop()
      i++
    }
  }
  const trim = (ws: string[]): string[] => {
    let a = 0
    let b = ws.length
    while (a < b && STOP.has(lower(ws[a]!))) a++
    while (b > a && STOP.has(lower(ws[b - 1]!))) b--
    return ws.slice(a, b)
  }
  const out = trim(trim(kept).slice(0, 5)).map((w) => w.replace(/[^\p{L}\p{N}'’-]+$/u, ''))
  if (!out.length) return ''
  // Capitalized only because it started the sentence: lower case after "Especialista em".
  if (clause.startsWith(out[0]!) && !/^[A-ZÀ-Ú]{2,}$/.test(out[0]!)) out[0] = out[0]!.charAt(0).toLowerCase() + out[0]!.slice(1)
  return out.join(' ')
}

// The topics a specialist in `area` would study, when there's no model to ask.
export const defaultTopics = (): string[] => L('core.specialty.defaultTopics').split('|').map((t) => t.trim()).filter(Boolean)

// What the model answered, as topics: one per line, no bullets or numbers, none repeated, at most six.
export function topicsFrom(text: string): string[] {
  const seen = new Set<string>()
  return text
    .split('\n')
    .map((l) => clean(l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').replace(/^["“]|["”]$/g, ''), MAX_TOPIC))
    .filter((t) => t && t.length >= 3 && !seen.has(t.toLowerCase()) && (seen.add(t.toLowerCase()), true))
    .slice(0, 6)
}

export class Specializer {
  // Agents studying now; `stopped` once the person stops it.
  private studying = new Map<string, { stopped: boolean }>()

  constructor(private deps: SpecialtyDeps) {}

  private now(): number {
    return this.deps.now?.() ?? Date.now()
  }

  // What a specialist in `area` would study, suggested from what the agent is for. Never fails: with no
  // model, or an answer that reads as nothing, it's a general list to change.
  async suggest(area: string, role = '', instructions = ''): Promise<string[]> {
    const what = clean(area, MAX_AREA)
    if (!what || !this.deps.ask) return defaultTopics()
    const prompt = L('core.specialty.suggestPrompt', { area: what, role: clean(role, 200), instructions: clean(instructions, 1_500) })
    const text = await this.deps.ask(L('core.specialty.suggestSystem'), prompt).catch(() => undefined)
    const topics = text ? topicsFrom(text) : []
    return topics.length >= 2 ? topics : defaultTopics()
  }

  // An agent drafted from what it's going to do: a name no one has, its role in a few words, the subject it
  // would study and the topics. Never fails: with no model, a free name, the job's first words and a general list.
  async draft(job: string, taken: string[]): Promise<JobDraft> {
    const what = clean(job, 2_000)
    const has = new Set(taken.map((n) => n.toLowerCase()))
    const free = NAMES.find((n) => !has.has(n.toLowerCase())) ?? `${NAMES[0]} ${taken.length + 1}`
    // With no model: the job's subject, short (subjectOf), as the role too, capitalized; the job's own first
    // words only when there's no subject in it.
    const subject = subjectOf(what) || clean(what.split(/[.:;\n]/)[0], 40).split(' ').slice(0, 3).join(' ')
    const role = subject ? clean(subject.charAt(0).toUpperCase() + subject.slice(1), 40) : ''
    const plain: JobDraft = { name: free, role, area: subject, topics: defaultTopics() }
    if (!what || !this.deps.ask) return plain
    const text = await this.deps.ask(L('core.specialty.draftSystem'), L('core.specialty.draftPrompt', { job: what, taken: taken.join(', ') })).catch(() => undefined)
    try {
      const o = JSON.parse(text?.slice(text.indexOf('{'), text.lastIndexOf('}') + 1) ?? '') as Partial<JobDraft>
      const name = clean(o.name, 30)
      const topics = Array.isArray(o.topics) ? topicsFrom(o.topics.join('\n')) : []
      return { name: name && !has.has(name.toLowerCase()) ? name : free, role: clean(o.role, 40) || plain.role, area: clean(o.area, MAX_AREA) || plain.area, topics: topics.length >= 2 ? topics : plain.topics }
    } catch {
      return plain
    }
  }

  private save(agentId: string, s: Specialty | undefined): void {
    this.deps.db.setSpecialty(agentId, s)
    const a = this.deps.db.agent(agentId)
    if (a) this.deps.emit({ type: 'agent', agent: a })
  }

  // Starts studying. On an agent that studied before, the topics not studied yet are added to what it knows.
  start(agentId: string, input: SpecialtyInput): Specialty {
    const { db } = this.deps
    const agent = db.agent(agentId)
    if (!agent || agent.archived) throw new Error(L('core.specialty.agentIsGone'))
    if (this.studying.has(agentId)) throw new Error(L('core.specialty.alreadyStudying', { name: agent.name }))
    const area = clean(input.area, MAX_AREA)
    if (!area) throw new Error(L('core.specialty.sayWhatIn'))
    const prev = agent.specialty
    const known = new Set((prev?.topics ?? []).filter((t) => t.state === 'done').map((t) => t.title.toLowerCase()))
    const asked = [...new Set(input.topics.map((t) => clean(t, MAX_TOPIC)).filter(Boolean))].filter((t) => !known.has(t.toLowerCase()))
    const own = L('core.specialty.ownTopic', { workspace: this.deps.workspaceName() })
    const sources = [...new Set(input.sources.map((s) => clean(s, MAX_SOURCE)).filter(Boolean))].slice(0, SPECIALTY_MAX_SOURCES)
    // The links the person gave are read first, each as a topic of its own.
    const fresh: SpecialtyTopic[] = [
      ...sources.filter((s) => !(prev?.topics ?? []).some((t) => t.source === s && t.state === 'done')).map((s) => ({ title: this.sourceTitle(s), state: 'pending' as const, source: s })),
      ...asked.filter((t) => t.toLowerCase() !== own.toLowerCase()).map((title) => ({ title, state: 'pending' as const }))
    ]
    // This business is always studied, once.
    const ownDone = prev?.topics.some((t) => t.own && t.state === 'done')
    if (!ownDone) fresh.push({ title: own, state: 'pending', own: true })
    const kept = (prev?.topics ?? []).filter((t) => t.state === 'done')
    const topics = [...kept, ...fresh].slice(0, SPECIALTY_MAX_TOPICS + SPECIALTY_MAX_SOURCES + 1)
    if (!topics.some((t) => t.state === 'pending')) throw new Error(L('core.specialty.pickATopic'))
    const conv = this.deps.dm(agentId, input.by)
    const threadId = this.openThread(conv, area)
    const s: Specialty = { area, topics, sources, state: 'studying', by: input.by, threadId, startedAt: this.now(), ...(prev?.weekly ? { weekly: true } : {}), ...(prev?.lastStudiedAt ? { lastStudiedAt: prev.lastStudiedAt } : {}) }
    this.save(agentId, s)
    void this.study(agentId)
    return s
  }

  // One more thing to study, given while it studies or after: a link to read, or a topic. It joins the line
  // (the study going on picks it up), or starts the study again where it was.
  add(agentId: string, text: string, by: string): Specialty {
    const agent = this.deps.db.agent(agentId)
    const s = agent?.specialty
    if (!agent || agent.archived || !s) throw new Error(L('core.specialty.agentIsGone'))
    const given = clean(text, MAX_SOURCE)
    if (!given) throw new Error(L('core.specialty.pickATopic'))
    const link = /^https?:\/\/\S+$/i.test(given) ? given : undefined
    return this.enqueue(agentId, link ? { title: this.sourceTitle(link), state: 'pending', source: link } : { title: given.slice(0, MAX_TOPIC), state: 'pending' }, by)
  }

  // A file to study, now or after: its text is taken out here (PDF, Word, a spreadsheet, plain text) and
  // kept until the agent reads it, as a topic of its own.
  async addFile(agentId: string, name: string, data: Buffer, by: string): Promise<Specialty> {
    const agent = this.deps.db.agent(agentId)
    if (!agent || agent.archived || !agent.specialty) throw new Error(L('core.specialty.agentIsGone'))
    if (!this.deps.extract || !this.deps.files) throw new Error(L('core.specialty.noFilesHere'))
    const short = clean(name, 80) || 'arquivo'
    const text = (await this.deps.extract(short, data)).trim()
    if (text.length < 20) throw new Error(L('core.specialty.fileHasNoText', { name: short }))
    return this.enqueue(agentId, { title: L('core.specialty.fileTitle', { name: short }), state: 'pending', file: this.deps.files.keep(agentId, text.slice(0, MAX_FILE_TEXT)) }, by)
  }

  private sourceTitle(link: string): string {
    return L('core.specialty.sourceTitle', { source: link.replace(/^https?:\/\/(www\.)?/i, '').replace(/[?#].*$/, '').replace(/\/$/, '').slice(0, 70) })
  }

  private enqueue(agentId: string, topic: SpecialtyTopic, by: string): Specialty {
    const s = this.deps.db.agent(agentId)?.specialty
    if (!s) throw new Error(L('core.specialty.agentIsGone'))
    const title = topic.title
    if (s.topics.some((t) => t.title.toLowerCase() === title.toLowerCase() && t.state !== 'failed')) return s
    if (s.topics.length > SPECIALTY_MAX_TOPICS * 3) throw new Error(L('core.specialty.tooManyTopics'))
    const topics: SpecialtyTopic[] = [...s.topics.filter((t) => t.title.toLowerCase() !== title.toLowerCase()), topic]
    const going = s.state === 'studying' && this.studying.has(agentId)
    const { endedAt: _ended, ...rest } = s
    const next: Specialty = going ? { ...s, topics } : { ...rest, topics, state: 'studying', by: s.by ?? by }
    this.save(agentId, next)
    if (!going) void this.study(agentId)
    return next
  }

  // Stops the study: the topic it's on goes back to waiting, and what's done stays known.
  stop(agentId: string): void {
    const run = this.studying.get(agentId)
    if (run) run.stopped = true
    const a = this.deps.db.agent(agentId)
    const s = a?.specialty
    if (!s) return
    // The reply studying now, ended where it is.
    if (s.threadId) {
      const conv = this.deps.db.messageConversation(s.threadId)
      for (const m of conv ? this.deps.db.recentMessages(conv, 50, s.threadId) : []) if (m.author.kind === 'agent' && m.run?.status === 'working') this.deps.stop(m.id)
    }
    if (s.state === 'studying') this.save(agentId, { ...s, state: 'stopped', topics: s.topics.map((t) => (t.state === 'studying' ? { ...t, state: 'pending' } : t)), endedAt: this.now() })
  }

  setWeekly(agentId: string, weekly: boolean): void {
    const s = this.deps.db.agent(agentId)?.specialty
    if (!s) return
    const { weekly: _was, ...rest } = s
    this.save(agentId, weekly ? { ...rest, weekly: true } : rest)
  }

  // After a restart: what was studying goes on from the topic it was on.
  resume(): void {
    for (const a of this.deps.db.agents()) if (a.specialty?.state === 'studying' && !a.archived && !this.studying.has(a.id)) void this.study(a.id)
  }

  // Once a week, the specialists kept studying look for what changed.
  sweepWeekly(): void {
    const now = this.now()
    for (const a of this.deps.db.agents()) {
      const s = a.specialty
      if (!s?.weekly || s.state !== 'done' || a.archived || this.studying.has(a.id)) continue
      if (now - (s.lastStudiedAt ?? s.endedAt ?? s.startedAt) < WEEK_MS) continue
      void this.news(a.id)
    }
  }

  private openThread(conversationId: string, area: string): string {
    const root: Message = { id: randomUUID(), conversationId, author: { kind: 'system' }, text: L('core.specialty.threadTitle', { area }), at: this.now() }
    this.deps.db.saveMessage(root)
    this.deps.emit({ type: 'message', message: root })
    return root.id
  }

  private conv(agentId: string, s: Specialty): Conversation | undefined {
    const { db } = this.deps
    const id = s.threadId && db.messageConversation(s.threadId)
    if (!id) return undefined
    if (s.threadId && db.wasCleared(s.threadId)) {
      s.threadId = this.openThread(id, s.area)
      this.save(agentId, s)
    }
    return db.conversation(id)
  }

  private async study(agentId: string): Promise<void> {
    const run = { stopped: false }
    this.studying.set(agentId, run)
    let fresh = 0 // topics learned in this go
    try {
      for (;;) {
        const agent = this.deps.db.agent(agentId)
        const s = agent?.specialty
        if (!agent || !s || s.state !== 'studying' || run.stopped || agent.archived) return
        const conv = this.conv(agentId, s)
        const i = s.topics.findIndex((t) => t.state === 'pending' || t.state === 'studying')
        if (i < 0 || !conv || !s.threadId) {
          // Everything studied: it writes how it's going to work from what it learned, for the person to approve.
          if (conv && s.threadId && fresh > 0 && this.deps.propose) {
            const reply = await this.deps.reply(agent, conv, s.threadId, L('core.specialty.writingInstructions'), L('core.specialty.instructionsTask', { area: s.area, current: agent.instructions.slice(0, 2_000) }))
            if (run.stopped) return
            const text = reply?.text.trim() ?? ''
            const still = this.deps.db.agent(agentId)
            if (still && reply && reply.run?.status !== 'failed' && text.length >= MIN_LEARNED) this.deps.propose(still, conv.id, text.slice(0, MAX_INSTRUCTIONS))
          }
          const cur = this.deps.db.agent(agentId)?.specialty
          if (!cur || cur.state !== 'studying') return
          const at = this.now()
          return this.save(agentId, { ...cur, state: 'done', endedAt: at, lastStudiedAt: at })
        }
        const topic = s.topics[i]!
        this.save(agentId, { ...s, topics: s.topics.map((t, j) => (j === i ? { ...t, state: 'studying' } : t)) })
        const given = topic.file ? this.deps.files?.read(topic.file) : undefined
        const task = topic.own
          ? L('core.specialty.ownTask', { area: s.area })
          : topic.file
            ? L('core.specialty.fileTask', { area: s.area, name: topic.title, text: given ?? L('core.specialty.fileIsGone') })
            : topic.source
              ? L('core.specialty.sourceTask', { area: s.area, source: topic.source })
              : L('core.specialty.topicTask', { area: s.area, topic: topic.title })
        const reply = await this.deps.reply(agent, conv, s.threadId, L('core.specialty.studyingTopic', { topic: topic.title }), task)
        if (run.stopped) return
        const now = this.deps.db.agent(agentId)
        const cur = now?.specialty
        if (!now || !cur || cur.state !== 'studying') return
        const text = reply?.text.trim() ?? ''
        const learned = !!reply && reply.run?.status !== 'failed' && text.length >= MIN_LEARNED
        const skillId = learned ? this.keep(now, cur.area, topic.title, text, cur.topics[i]?.skillId) : undefined
        if (skillId) fresh++
        this.save(agentId, { ...cur, topics: cur.topics.map((t, j) => (j === i ? { ...t, state: skillId ? 'done' : 'failed', ...(skillId ? { skillId, sources: linksIn(text) } : {}) } : t)) })
      }
    } finally {
      if (this.studying.get(agentId) === run) this.studying.delete(agentId)
    }
  }

  // What it learned on a topic, as a skill of its own (the same one again when it studies it again).
  private keep(agent: Agent, area: string, topic: string, text: string, id?: string, description?: string): string | undefined {
    const { db, skills } = this.deps
    const base = skillName(`${agent.handle} ${topic}`) || skillName(agent.handle) || 'especialista'
    const taken = (name: string): boolean => db.skills().some((k) => k.state === 'active' && k.name === name && k.id !== id)
    let name = base
    for (let n = 2; taken(name); n++) name = `${base.slice(0, 36)}-${n}`
    try {
      return skills.save({ ...(id && db.skill(id) ? { id } : {}), name, description: description ?? L('core.specialty.skillDescription', { area, topic }), body: `# ${topic}\n\n${text}`, agents: [agent.id] }).id
    } catch (e) {
      console.error('[specialty] keep', e)
      return undefined
    }
  }

  // The weekly look at what changed: one reply, kept as its own skill (replaced each week).
  private async news(agentId: string): Promise<void> {
    const run = { stopped: false }
    this.studying.set(agentId, run)
    try {
      const agent = this.deps.db.agent(agentId)
      const s = agent?.specialty
      const conv = s && this.conv(agentId, s)
      if (!agent || !s || !conv || !s.threadId) return
      const task = L('core.specialty.newsTask', { area: s.area, topics: s.topics.filter((t) => t.state === 'done' && !t.own).map((t) => t.title).join(' · ') })
      const reply = await this.deps.reply(agent, conv, s.threadId, L('core.specialty.lookingForNews', { area: s.area }), task)
      const now = this.deps.db.agent(agentId)
      if (run.stopped || !now?.specialty) return
      const text = reply?.text.trim() ?? ''
      const old = now.specialty.topics.find((t) => t.title === L('core.specialty.newsTitle'))
      if (reply && reply.run?.status !== 'failed' && text.length >= MIN_LEARNED) {
        const skillId = this.keep(now, now.specialty.area, L('core.specialty.newsTitle'), text, old?.skillId, L('core.specialty.newsSkillDescription', { area: now.specialty.area }))
        if (skillId && !old) now.specialty.topics.push({ title: L('core.specialty.newsTitle'), state: 'done', skillId, sources: linksIn(text) })
        else if (skillId && old) Object.assign(old, { sources: linksIn(text) })
      }
      this.save(agentId, { ...now.specialty, lastStudiedAt: this.now() })
    } finally {
      if (this.studying.get(agentId) === run) this.studying.delete(agentId)
    }
  }

  isStudying(agentId: string): boolean {
    return this.studying.has(agentId)
  }
}
