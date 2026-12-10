// Documentos' cataloguer: the background AI that reads each new file, writes its summary, finds the dates that need
// someone to act, and puts away what a person dropped in their inbox. It also answers questions about the documents
// and turns a date into a reminder routine. Everything it knows comes from the storage (docs.ts); it never picks a
// folder by a name the model gave, only by the number of one in a list the storage built for that person.
import { effectiveAccess, visibleFolderIds } from '../shared/doc-access'
import { actorOfAgent, folderPathWithin, OUTSIDE, type Doc, type DocAnswer } from '../shared/docs'
import { UserError } from '../shared/errors'
import { L } from '../shared/lang'
import type { Agent, Person, Routine, RoutineInput } from '../shared/types'
import type { Docs } from './docs'
import { plain } from './docs-fs'

export const catalogSystem = (): string =>
  L('core.docsBrain.youCatalogueAFileForATeam')

export const answerSystem = (): string =>
  L('core.docsBrain.youAnswerQuestionsAboutA')

export interface DocsBrainDeps {
  docs: Docs
  llm: (system: string, prompt: string, timeoutMs?: number) => Promise<string>
  ready: () => boolean
  tucaId: () => string | undefined
  notify: (personId: string, title: string, text: string) => void
  routines: { save: (input: RoutineInput, owner?: string) => Routine }
  routineRoom: (agentId: string) => boolean // whether that agent may have one more routine on (the same limit as its own `schedule_routine`)
  dmWith: (personId: string, agentId: string) => string | undefined // that person's DM with that agent (made if need be); undefined when it can't be
  agents: () => Agent[]
}

// What a file says goes to the model between markers. The same markers written inside the file would
// close the block early and pass the rest off as instructions, so they are taken out of the text.
const fenced = (text: string): string => text.replace(/<<<\s*(ARQUIVO|TRECHO)|(ARQUIVO|TRECHO)\s*>>>/gi, ' ')

interface Catalog {
  resumo: string
  datas: { date: string; what: string }[]
  pasta: number | null
  nome: string | null
}

const DAY = 86_400_000
const oneLine = (s: string, max: number): string => s.replace(/\s+/g, ' ').trim().slice(0, max)
const dayString = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const validDay = (s: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const [y, m, d] = s.split('-').map(Number)
  return dayString(new Date(y!, m! - 1, d)) === s
}

// The first {...} of a reply, parsed; null when there is none (the model's fences and chatter are ignored).
function parseObject(text: string): Record<string, unknown> | null {
  const clean = text.replace(/```(?:json)?/gi, '')
  const a = clean.indexOf('{')
  const b = clean.lastIndexOf('}')
  if (a < 0 || b <= a) return null
  try {
    const v: unknown = JSON.parse(clean.slice(a, b + 1))
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function parseCatalog(text: string): Catalog {
  const o = parseObject(text)
  const out: Catalog = { resumo: '', datas: [], pasta: null, nome: null }
  if (!o) return out
  if (typeof o['resumo'] === 'string') out.resumo = oneLine(o['resumo'], 160)
  if (Array.isArray(o['datas'])) {
    for (const d of o['datas'].slice(0, 4)) {
      const r = d as { data?: unknown; o_que?: unknown } | null
      if (r && typeof r.data === 'string' && typeof r.o_que === 'string' && validDay(r.data.trim())) out.datas.push({ date: r.data.trim(), what: oneLine(r.o_que, 80) })
    }
  }
  if (typeof o['pasta'] === 'number' && Number.isInteger(o['pasta'])) out.pasta = o['pasta']
  if (typeof o['nome'] === 'string') {
    // eslint-disable-next-line no-control-regex
    // No dots either: the name comes without its extension, and a dot in it would be read as one.
    const name = o['nome'].replace(/[\\/.\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100)
    out.nome = name || null
  }
  return out
}

export class DocsBrain {
  private chain: Promise<void> = Promise.resolve()
  private asking = new Set<string>()
  private filed = new Map<string, { n: number; timer: ReturnType<typeof setTimeout> }>()
  private queued = 0 // jobs waiting or running

  constructor(private readonly deps: DocsBrainDeps) {}

  // The files still to catalogue (never one at the same time as another).
  start(): void {
    for (const d of this.deps.docs.uncataloged(20)) this.enqueue(d.id)
  }

  // At most 200 waiting: a file dropped past that stays uncatalogued and is picked up at the next start.
  enqueue(docId: string): void {
    if (this.queued >= 200) return
    this.queued++
    this.chain = this.chain
      .then(() => this.job(docId))
      .catch((e) => console.warn('[docs] cataloguer', e))
      .finally(() => {
        this.queued--
      })
  }

  private async job(docId: string): Promise<void> {
    const { docs } = this.deps
    const doc = docs.index.doc(docId)
    if (!doc || doc.trashedAt || doc.catalogedAt !== null) return
    const pending = doc.filing?.state === 'pending'
    const keep = (why: string): void => {
      if (pending) docs.keepUnfiled(docId, L(why))
    }
    if (doc.kind === 'image') {
      docs.markCataloged(docId)
      keep('core.docsBrain.unfiled.iCouldntReadThisFileToPick')
      return
    }
    if (!this.deps.ready()) {
      keep('core.docsBrain.unfiled.thereIsNoModelConnectedTo')
      return
    }
    const text = (await docs.textFor(docId, 12000)).trim()
    if (!text) {
      docs.markCataloged(docId)
      keep('core.docsBrain.unfiled.iCouldntReadThisFileToPick')
      return
    }
    const person = pending ? docs.deps.people().find((p) => p.id === doc.filing!.by) : undefined
    const candidates = person ? docs.foldersToFileInto(person).slice(0, 40) : []
    const list = candidates.map((c, i) => `${i + 1}. ${c.path} — ${L('core.docsBrain.rule')}: ${oneLine(c.folder.rule, 200)}`).join('\n')
    const prompt = [
      `${L('core.docsBrain.fileName')}: ${doc.name}`,
      `${L('core.docsBrain.today')}: ${dayString(new Date())}`,
      `<<<ARQUIVO\n${fenced(text)}\nARQUIVO>>>`,
      ...(list ? [`${L('core.docsBrain.possibleFolders')}:\n${list}`] : [])
    ].join('\n\n')
    let reply: string
    try {
      reply = await this.deps.llm(catalogSystem(), prompt, 120_000)
    } catch (e) {
      console.warn('[docs] cataloguer model', e)
      keep('core.docsBrain.unfiled.iCouldntPickAFolderRight')
      return
    }
    const r = parseCatalog(reply)
    if (r.resumo) docs.fillSummary(docId, r.resumo)
    const today = dayString(new Date())
    const last = dayString(new Date(Date.now() + 366 * DAY))
    docs.setDates(docId, r.datas.filter((d) => d.date > today && d.date <= last))
    if (pending) {
      const pick = r.pasta !== null ? candidates[r.pasta - 1] : undefined
      // Looked at again now: the folders may have changed while the model thought (a folder shared or removed).
      if (pick && person && docs.foldersToFileInto(person).some((c) => c.folder.id === pick.folder.id)) {
        try {
          try {
            docs.fileInto(docId, pick.folder.id, r.nome ?? undefined, this.actor())
          } catch (e) {
            // A name that doesn't work is no reason to leave the file unfiled: it goes with the name it has.
            if (!r.nome) throw e
            docs.fileInto(docId, pick.folder.id, undefined, this.actor())
          }
          this.remember(doc.filing!.by)
        } catch (e) {
          console.warn('[docs] could not file', e)
          keep('core.docsBrain.unfiled.iDidntFindAFolderThatFits')
        }
      } else keep('core.docsBrain.unfiled.iDidntFindAFolderThatFits')
    }
    docs.markCataloged(docId)
  }

  private actor(): string {
    const tuca = this.deps.tucaId()
    return tuca ? actorOfAgent(tuca) : OUTSIDE
  }

  // One notice per person for a run of files put away.
  private remember(personId: string): void {
    const cur = this.filed.get(personId)
    if (cur) clearTimeout(cur.timer)
    const n = (cur?.n ?? 0) + 1
    const timer = setTimeout(() => {
      this.filed.delete(personId)
      try {
        this.deps.notify(personId, L('core.docsBrain.filesSaved'), n === 1 ? L('core.docsBrain.tucaPutAway1FileSeeItInDocuments') : L('core.docsBrain.tucaPutAwayNFilesSeeThem', { n }))
      } catch (e) {
        console.warn('[docs] notify', e)
      }
    }, 4000)
    timer.unref?.()
    this.filed.set(personId, { n, timer })
  }

  // ---------- questions ----------
  async ask(person: Person, q: string, scope: { folderId?: string; docId?: string }): Promise<DocAnswer> {
    const question = q.trim()
    if (question.length < 3) throw new UserError(L('core.docsBrain.writeASlightlyLongerQuestion'))
    if (question.length > 500) throw new UserError(L('core.docsBrain.thatQuestionIsTooLongUse'))
    if (this.asking.has(person.id)) throw new UserError(L('core.docsBrain.imStillAnsweringThePrevious'))
    if (!this.deps.ready()) throw new UserError(L('core.docsBrain.answeringQuestionsNeedsA'))
    this.asking.add(person.id)
    try {
      const ex = this.deps.docs.excerpts(person, question, scope, 6)
      if (!ex.length) return { found: false, answer: L('core.docsBrain.iDidntFindThatInTheFiles'), sources: [] }
      const prompt = `${L('core.docsBrain.question')}: ${question}\n\n${ex.map((e, i) => `[${i + 1}] ${e.doc.name}\n<<<TRECHO\n${fenced(e.text)}\nTRECHO>>>`).join('\n\n')}`
      const reply = await this.deps.llm(answerSystem(), prompt, 60_000)
      const o = parseObject(reply)
      let found: boolean
      let answer: string
      if (o) {
        found = o['achou'] === true
        answer = typeof o['resposta'] === 'string' ? o['resposta'] : ''
      } else {
        answer = reply.trim()
        found = !!answer
      }
      answer = answer.trim()
      if (!found || !answer) return { found: false, answer: L('core.docsBrain.iDidntFindThatInTheFiles'), sources: [] }
      const cited = new Set<number>()
      answer = answer
        .slice(0, 1500)
        .replace(/\[(\d+)\]/g, (_m, d: string) => {
          const n = Number(d)
          if (n < 1 || n > ex.length) return ''
          cited.add(n)
          return `[${n}]`
        })
        .replace(/[ \t]{2,}/g, ' ')
        .trim()
      const used = cited.size ? [...cited].sort((a, b) => a - b) : ex.map((_, i) => i + 1)
      return { found: true, answer, sources: used.map((n) => ({ n, doc: ex[n - 1]!.doc as Doc, snippet: oneLine(ex[n - 1]!.text, 220) })) }
    } finally {
      this.asking.delete(person.id)
    }
  }

  // ---------- reminders ----------
  remind(person: Person, dateId: string): { routineId: string } {
    const { docs } = this.deps
    const { date, doc, folder } = docs.dateFor(person, dateId)
    if (date.state !== 'open') throw new UserError(L('core.docsBrain.thisReminderWasAlreadyCreated'))
    const folders = docs.index.folders()
    const agents = this.deps.agents()
    const alive = (id: string | undefined): string | undefined => (id && agents.some((a) => a.id === id && !a.archived) ? id : undefined)
    const sectorHead = Object.keys(effectiveAccess(folders, folder.id).access.sectors).find((id) => alive(id))
    const noAgent = (): UserError => new UserError(L('core.docsBrain.iCouldntFindAnAgentToRemind'))
    // The sector that owns the folder, then the Tuca, then any agent this person works with (a team with no sectors and no Tuca yet).
    const tried = [sectorHead, alive(this.deps.tucaId()), ...agents.filter((a) => !a.archived).map((a) => a.id)].filter((x, i, all): x is string => !!x && all.indexOf(x) === i)
    if (!tried.length) throw noAgent()
    let agentId = ''
    let conversationId: string | undefined
    for (const id of tried) {
      conversationId = this.deps.dmWith(person.id, id)
      if (conversationId) {
        agentId = id
        break
      }
    }
    if (!conversationId) throw noAgent()
    if (!this.deps.routineRoom(agentId)) throw new UserError(L('core.docsBrain.thatAgentAlreadyHasTooMany'))
    const [y, m, d] = date.date.split('-').map(Number)
    const at = (dt: Date): Date => new Date(dt.getFullYear(), dt.getMonth(), dt.getDate(), 9, 0, 0)
    let when = at(new Date(y!, m! - 1, d! - 7))
    if (when.getTime() <= Date.now()) {
      const t = new Date()
      when = at(new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1))
    }
    // The names and the path come from the file: they are cleaned, and the instruction itself has none of them in it.
    const path = [...folderPathWithin(folders, folder.id, visibleFolderIds(person, folders)), doc.name].join('/')
    const pretty = L('core.docsBrain.deadlineDate', { day: String(d).padStart(2, '0'), month: String(m).padStart(2, '0'), year: y, iso: date.date })
    const instruction = L('core.docsBrain.remindNameOfADeadlineThat', { name: person.name })
    const routine = this.deps.routines.save(
      {
        name: L('core.docsBrain.reminderPlain', { plain: plain(doc.name, 40) }).slice(0, 60),
        agentId,
        conversationId,
        prompt: [instruction, `${L('core.docsBrain.document')}: ${plain(path, 160)}`, `${L('core.docsBrain.date')}: ${pretty}`, `${L('core.docsBrain.whatItIs')}: ${plain(date.what, 60)}`].join('\n'),
        schedule: { days: [], time: '09:00', once: true, date: dayString(when) },
        enabled: true
      } as RoutineInput,
      person.id
    )
    docs.markReminded(dateId, routine.id)
    return { routineId: routine.id }
  }
}
