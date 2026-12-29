// The wiki's curator: after a conversation moves on, it reads what was said and decides if
// something lasting came up (a decision, a fact about a person or a project, a result worth
// keeping). If so, the exchange is kept as a source, as it was, and the pages are brought up
// to date in a change package: a new page goes in right away; changing a page that exists
// goes in or waits for you, as the wiki's settings say. The conversation shows what was kept,
// with Undo. A message can also be kept on purpose ("Keep in the wiki"), and "guarda isso"
// said in the conversation makes the curator keep it.
import { L, locale } from '../shared/lang'
import { asSaid, saidAt, type Agent, type Message, type Person, type Settings, type WikiChange, type WikiOp } from '../shared/types'
import { cleanTitle, ftsQuery } from './wiki'
import type { Wiki } from './wiki'

// Each reading sends the rules, the index and the related pages again, so a conversation is read
// once it's over, not at each pause: the model also sees a fact and its correction together.
export const QUIET_MS = 10 * 60_000 // a conversation that went quiet this long gets read
export const ASKED_QUIET_MS = 20_000 // the person asked to keep something: they expect to see it soon
export const FULL = 12 // this many messages waiting are read without waiting for the quiet
const MAX_MESSAGES = 24 // what one reading takes: past FULL, room for those that came along with the reply
const ASKED = /(?:^|[^\p{L}])(?:guard[ae]|anot[ae]|salv[ae]|registr[ae]|save|keep|note|put|add|kaydet|not al|ekle)(?=$|[^\p{L}])[^.!?\n]{0,60}?(?:^|[^\p{L}])(?:isso|isto|this|that|bunu|wiki\p{L}*)(?=$|[^\p{L}])|(?:^|[^\p{L}])(?:bunu|wiki['’]?\p{L}*)\s(?:[^.!?\n]{0,40}\s)?(?:kaydet|not al|ekle)/iu
const MIN_CHARS = 160 // less than this said since the last read: nothing to keep
const MAX_PAGE_CHARS = 3_000
const DOC_PART = 30_000 // a long document is read in parts this size, one after the other

export interface CuratorDeps {
  wiki: Wiki
  db: { conversation(id: string): { id: string; kind: string; name: string; wikiCapture?: boolean; owner?: string; people?: unknown[] } | undefined; messagesAfter(conversationId: string, at: number): Message[]; messagesSaidAfter(conversationId: string, at: number): Message[]; nthNewestAt?(conversationId: string, n: number): number | undefined; message(id: string): Message | undefined; saveMessage(m: Message): void; agents(): Agent[]; ownerId?(): string; people?(opts: { removed?: boolean }): Person[]; teamMode?(): boolean }
  settings: () => Settings
  llm: (system: string, prompt: string) => Promise<string> // a cheap model, chosen inside; throws when none is ready
  emitMessage: (m: Message) => void
  // The pages (lowercase titles) a curation from this conversation may not read: the ones held for
  // someone other than whose DM it is (see Wiki.inherit). What it writes is read by others.
  hidden?: (conversationId: string) => Set<string>
  // Before it writes: the wiki brought up to date with its git repository, if it has one.
  beforeWrite?: () => Promise<void>
}

export const curatorSystem = (): string =>
  L('core.wikiCurator.youCurateATeamsWikiTheWiki')

// Lenient: models sometimes wrap the JSON in a fence or add a word around it.
export function parseCuration(text: string): { worth: boolean; reason: string; title: string; ops: WikiOp[] } | null {
  const json = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)
  if (!json) return null
  let v: Record<string, unknown>
  try {
    v = JSON.parse(json) as Record<string, unknown>
  } catch {
    return null
  }
  const str = (x: unknown): string => (typeof x === 'string' ? x.trim() : '')
  const ops = parseOps(v['mudancas'] ?? v['changes'])
  const worth = v['guardar'] === true || v['worth'] === true
  return { worth: worth && ops.length > 0, reason: str(v['motivo'] ?? v['reason']), title: cleanTitle(str(v['titulo_fonte'] ?? v['source_title'])) || L('core.wikiCurator.conversationExcerpt'), ops }
}

// A swap's new passage. Models often write it under "text" (as for the other ops) or in Portuguese;
// read as an empty "new", the swap would show nothing in its place and delete the passage on approval.
const swapIn = (o: Record<string, unknown>): string => {
  for (const k of ['new', 'novo', 'text', 'texto']) if (typeof o[k] === 'string' && (o[k] as string).trim()) return o[k] as string
  return ''
}

// The changes a model wrote, in the JSON both the curator and the review use.
export function parseOps(list: unknown): WikiOp[] {
  const str = (x: unknown): string => (typeof x === 'string' ? x.trim() : '')
  const ops: WikiOp[] = []
  for (const c of Array.isArray(list) ? list : []) {
    const o = c as Record<string, unknown>
    const op = str(o['op'])
    const page = cleanTitle(str(o['pagina'] ?? o['page']).replace(/^\[\[|\]\]$/g, ''))
    if (!page || !['create', 'append', 'replace'].includes(op)) continue
    if (op === 'replace' && !str(o['old'])) continue
    if (op !== 'replace' && !str(o['texto'] ?? o['text'])) continue
    // the model's own word that this won't matter in three months: a record of the task, not knowledge
    if (o['lasting'] === false) continue
    ops.push({
      op: op as WikiOp['op'],
      page,
      ...(str(o['tipo'] ?? o['kind']) ? { kind: str(o['tipo'] ?? o['kind']) } : {}),
      ...(str(o['secao'] ?? o['section']) ? { section: str(o['secao'] ?? o['section']) } : {}),
      ...(op !== 'replace' ? { text: str(o['texto'] ?? o['text']) } : { old: String(o['old']), new: swapIn(o) })
    })
  }
  return ops
}

export class WikiCurator {
  private timers = new Map<string, ReturnType<typeof setTimeout>>()
  private running = new Map<string, Promise<void>>()

  constructor(private deps: CuratorDeps) {}

  // After a reply: read the conversation once it goes quiet, if capture is on. Sooner when a lot is
  // waiting already, or when the person asked to keep something.
  afterReply(conversationId: string): void {
    if (this.deps.settings().wikiCapture === false || !this.captures(conversationId)) return
    const waiting = this.unread(conversationId).fresh
    if (!waiting.length) return
    const asked = waiting.some((m) => m.author.kind === 'person' && ASKED.test(m.text))
    this.schedule(conversationId, waiting.length >= FULL ? 0 : asked ? ASKED_QUIET_MS : QUIET_MS)
  }

  // The readings the app closed on: each goes on with the time it had left.
  resume(now = Date.now()): void {
    for (const d of this.deps.wiki.dueReadings()) this.schedule(d.conversationId, Math.min(QUIET_MS, Math.max(0, d.at - now)))
  }

  private schedule(conversationId: string, ms: number): void {
    clearTimeout(this.timers.get(conversationId))
    // Written down too: the wait is long enough for the app to close on it.
    this.deps.wiki.setDueReading(conversationId, Date.now() + ms)
    const t = setTimeout(() => {
      this.timers.delete(conversationId)
      // One already reading took what there was when it began: this one goes after it.
      void (this.running.get(conversationId) ?? Promise.resolve()).then(() => {
        // Capture turned off during the wait: what was waiting isn't read.
        if (this.deps.settings().wikiCapture === false) return this.deps.wiki.clearDueReading(conversationId)
        return this.read(conversationId)
      })
    }, ms)
    t.unref?.()
    this.timers.set(conversationId, t)
  }

  // Reads what came since the last time; one at a time per conversation.
  read(conversationId: string): Promise<void> {
    const cur = this.running.get(conversationId)
    if (cur) return cur
    const p = this.doRead(conversationId)
      // One that failed stays due, for the next reply or the next start. A reply that came meanwhile made its own.
      .then(() => {
        if (!this.timers.has(conversationId)) this.deps.wiki.clearDueReading(conversationId)
      })
      .catch((e: unknown) => console.error('[wiki]', e))
      .finally(() => this.running.delete(conversationId))
    this.running.set(conversationId, p)
    return p
  }

  async idle(): Promise<void> {
    while (this.running.size) await Promise.all(this.running.values())
  }

  private name(m: Message): string {
    const me = this.deps.settings().workspaceName || L('core.wikiCurator.you')
    const id = m.author.kind === 'person' ? m.author.id : ''
    if (m.author.kind === 'person') return id === this.deps.db.ownerId?.() ? me : (this.deps.db.people?.({ removed: true }).find((p) => p.id === id)?.name ?? me)
    if (m.author.kind === 'routine') return L('core.wikiCurator.routine')
    const agentId = m.author.kind === 'agent' ? m.author.id : ''
    return this.deps.db.agents().find((a) => a.id === agentId)?.name ?? L('core.wikiCurator.agent')
  }
  private excerpt(messages: Message[]): string {
    return messages.map((m) => `**${this.name(m)}** (${new Date(saidAt(m)).toLocaleString(locale(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}): ${m.text.trim()}`).join('\n\n')
  }

  // Whether what is said there may go into the wiki on its own.
  private captures(conversationId: string): boolean {
    const { db } = this.deps
    const conv = db.conversation(conversationId)
    if (!conv || conv.wikiCapture === false) return false // a conversation kept out of the wiki
    // A DM is its person's alone: once the Tucano is a team (its first invite on), no DM (the owner's
    // either) goes into the team's wiki on its own. One person alone keeps what it always did.
    if (conv.kind === 'dm' && ((db.teamMode?.() ?? (db.people?.({}).length ?? 1) > 1) || (conv.owner && db.ownerId && conv.owner !== db.ownerId()))) return false
    // A closed channel, or a conversation between two people, is its people's: it never goes into the team's wiki on its own either.
    return !conv.people
  }

  // What was said since the last reading (with more than one reading's worth waiting, only its end); `fresh` leaves
  // out what was kept on purpose, which isn't read a second time.
  private unread(conversationId: string): { all: Message[]; fresh: Message[] } {
    const { db, wiki } = this.deps
    const kept = wiki.readMessages(conversationId)
    // In the order things were said, and the mark goes by that too: a reply still at work when the
    // conversation was last read comes after what was read then, however early it started.
    const since = (at: number): { all: Message[]; fresh: Message[] } => {
      const all = asSaid(db.messagesSaidAfter(conversationId, at)).filter((m) => (m.author.kind === 'person' || m.author.kind === 'agent') && m.text.trim() && m.run?.status !== 'working')
      return { all, fresh: all.filter((m) => !kept.has(m.id)) }
    }
    const mark = wiki.mark(conversationId)
    // The mark stands still while the model isn't signed in or fails, and what waits only grows. A reading takes the
    // last MAX_MESSAGES said, so with that many said after a later moment, nothing from before it can be among them.
    const later = db.nthNewestAt?.(conversationId, MAX_MESSAGES * 4) ?? mark
    if (later > mark) {
      const end = since(later)
      if (end.fresh.filter((m) => saidAt(m) > later).length >= MAX_MESSAGES) return end
    }
    return since(mark)
  }

  private async doRead(conversationId: string): Promise<void> {
    const { wiki } = this.deps
    if (!this.captures(conversationId)) return
    const { all, fresh } = this.unread(conversationId)
    if (!fresh.length) return all.length ? wiki.setMark(conversationId, saidAt(all.at(-1)!)) : undefined
    const stretch = fresh.slice(-MAX_MESSAGES)
    const last = stretch.at(-1)!
    if (stretch.reduce((n, m) => n + m.text.length, 0) < MIN_CHARS) return wiki.setMark(conversationId, saidAt(last))
    await this.curate({ messages: stretch, kind: 'conversation', conversationId, force: false })
    // A changed stretch was discarded. Leave the mark alone and read what remains when quiet.
    if (this.unchanged(stretch)) wiki.setMark(conversationId, saidAt(last))
    else if (!this.timers.has(conversationId)) this.afterReply(conversationId)
  }

  private unchanged(messages: Message[]): boolean {
    return messages.every((m) => this.deps.db.message(m.id)?.text === m.text)
  }

  // A message kept on purpose: with the one it answers, if it's a reply (in a thread, my last message there).
  async keepMessage(messageId: string): Promise<WikiChange[]> {
    const m = this.deps.db.message(messageId)
    if (!m) throw new Error(L('core.wikiCurator.thatMessageNoLongerExists'))
    const before = this.deps.db
      .messagesAfter(m.conversationId, 0)
      .filter((x) => x.at < m.at && x.author.kind === 'person' && (x.threadId === m.threadId || x.id === m.threadId))
      .at(-1)
    return this.curate({ messages: before && m.author.kind !== 'person' ? [before, m] : [m], kind: 'message', conversationId: m.conversationId, force: true })
  }

  // A package that ran into a newer page: made again on the page as it is now; when a passage
  // it swaps is gone, written again from its source.
  async redo(changeId: string): Promise<WikiChange[]> {
    const { wiki } = this.deps
    const c = wiki.change(changeId)
    if (!c || c.state !== 'conflict') return []
    const again = wiki.rebaseChange(changeId)
    if (again) return [again]
    const src = c.source && wiki.source(c.source.id)
    if (!src) throw new Error(L('core.wikiCurator.thisChangesSourceNoLonger'))
    wiki.refuseChange(changeId)
    return this.curate({ text: src.text.replace(/^# .*\n+/, ''), plain: src.text, kind: 'message', conversationId: src.origin.conversationId ?? '', force: true, source: src, messages: [] })
  }

  // A file, a link or a note brought to the wiki: read (in parts, if long) and turned into pages.
  ingest(sourceId: string): Promise<void> {
    const cur = this.running.get(`source:${sourceId}`)
    if (cur) return cur
    const p = this.doIngest(sourceId).finally(() => this.running.delete(`source:${sourceId}`))
    this.running.set(`source:${sourceId}`, p)
    return p
  }

  private async doIngest(sourceId: string): Promise<void> {
    const { wiki } = this.deps
    const src = wiki.source(sourceId)
    if (!src) return
    wiki.setSourceStatus(sourceId, 'reading')
    try {
      const body = src.text.trimStart().replace(/^# .*\n+/, '')
      const parts: string[] = []
      for (let at = 0; at < body.length; at += DOC_PART) {
        // cut at a paragraph near the edge, so a part doesn't end mid-sentence
        let end = Math.min(body.length, at + DOC_PART)
        if (end < body.length) {
          const brk = body.lastIndexOf('\n\n', end)
          if (brk > at + DOC_PART / 2) end = brk
        }
        parts.push(body.slice(at, end))
        at = end - DOC_PART
      }
      let made = 0
      for (const [k, part] of parts.entries()) {
        if (!wiki.source(sourceId)) return // taken back between two parts
        const head = parts.length > 1 ? L('core.wikiCurator.partKOfPartscountOfTitle', { k: k + 1, partsCount: parts.length, title: src.title }) : ''
        made += (await this.curate({ messages: [], kind: src.kind === 'note' ? 'message' : 'document', conversationId: '', force: src.kind === 'note', text: head + part, plain: part, source: src })).length
      }
      if (wiki.source(sourceId)) wiki.setSourceStatus(sourceId, 'done', { changes: made })
    } catch (e) {
      if (wiki.source(sourceId)) wiki.setSourceStatus(sourceId, 'failed', { error: e instanceof Error ? e.message : String(e) })
    } finally {
      wiki.dropOrphans()
    }
  }

  private async curate(p: { messages: Message[]; kind: 'conversation' | 'message' | 'document'; conversationId: string; force: boolean; text?: string; plain?: string; source?: { id: string; file: string; title: string } }): Promise<WikiChange[]> {
    const wiki = this.deps.wiki
    // A wiki that takes no writes (a read-only repository): nothing is read to be written.
    const ro = wiki.readOnly()
    if (ro) throw new Error(ro)
    const shown = wiki.view(this.deps.hidden?.(p.conversationId) ?? new Set())
    const text = p.text ?? this.excerpt(p.messages)
    const plain = p.plain ?? p.messages.map((m) => m.text).join(' ')
    // The pages it may touch: the ones the words of the stretch find.
    // The pages it may touch: first the ones the stretch names ("o Rogério mudou de telefone"),
    // then what a search finds in its end, the newest part; a long reply up front can't crowd them out.
    const words = ftsQuery(plain, true)
    const low = plain.toLowerCase()
    const named = shown.list().filter((p) => p.title.length >= 3 && new RegExp(`(^|[^\\p{L}\\p{N}])${p.title.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'u').test(low)).map((p) => p.title)
    const found = words ? shown.search(plain.slice(-600), 4).map((h) => h.title) : []
    const pages = [...new Set([...named, ...found])].slice(0, 6).map((t) => shown.page(t)).filter((x): x is NonNullable<typeof x> => !!x)
    // What already waits for approval on those pages, so it isn't proposed twice or fought over.
    const titles = new Set(pages.map((pg) => pg.title))
    const waiting = wiki.changes('pending').flatMap((c) => c.ops.filter((o) => titles.has(o.page)).map((o) => `- [[${o.page}]] ${o.op}${o.section ? ` (${o.section})` : ''}: ${o.op === 'replace' ? `"${o.old}" → "${o.new}"` : (o.text ?? '').slice(0, 300)}`))
    const owner = this.deps.settings().workspaceName
    const prompt = [
      ...(owner ? [L('core.wikiCurator.wikiBelongsToOwnerIYouIn', { owner })] : []),
      L('core.wikiCurator.wikisSchema'),
      wiki.schema().trim(),
      L('core.wikiCurator.index'),
      shown.indexText().trim() || L('core.wikiCurator.wikiIsEmpty'),
      ...(pages.length ? [L('core.wikiCurator.pagesThatMayBeRelated'), ...pages.map((pg) => `### [[${pg.title}]] (${pg.kind})\n${pg.body.slice(0, MAX_PAGE_CHARS)}`)] : []),
      ...(waiting.length ? [L('core.wikiCurator.changesAlreadyProposedWaiting'), waiting.join('\n')] : []),
      p.kind === 'message'
        ? L('core.wikiCurator.stretchThePersonAskedToKeep')
        : p.kind === 'document'
          ? L('core.wikiCurator.stretchOfADocumentThePerson')
          : L('core.wikiCurator.newStretchOfTheConversation'),
      text,
      L('core.wikiCurator.replyWithTheJsonOnly')
    ].join('\n\n')
    const out = parseCuration(await this.deps.llm(curatorSystem(), prompt))
    // While the model read, the source may have been taken back, or its conversation deleted (a
    // purge): nothing of it gets written, and what it left behind goes.
    if ((p.source && !wiki.source(p.source.id)) || (p.conversationId && !this.deps.db.conversation(p.conversationId))) {
      wiki.dropOrphans()
      return []
    }
    if (!out || (!out.worth && !p.force) || !out.ops.length) return []
    // What the repository has now, before writing on top of it (a failed pull doesn't stop it: the
    // sync deals with it later, conflicts included).
    await this.deps.beforeWrite?.().catch(() => {})
    // Both the model and repository sync can outlive the history they read.
    if (!this.unchanged(p.messages) || (p.source && !wiki.source(p.source.id))) return []
    if (wiki.readOnly()) throw new Error(wiki.readOnly())
    const source = p.source ?? wiki.addSource({ title: out.title, text, kind: p.kind === 'document' ? 'file' : p.kind, origin: { conversationId: p.conversationId, messageIds: p.messages.map((m) => m.id) }, by: 'auto' })
    const cite = ` ([[${source.file}|${L('core.wikiCurator.source')}]])`
    // A swap whose passage isn't on that page: on the one page that has it, it goes there; on none, it
    // becomes an addition to the page named, so approving it can't fail.
    const fitted = out.ops.map((o): WikiOp => {
      if (o.op !== 'replace' || shown.page(o.page)?.body.includes(o.old!)) return o
      const holders = shown.list().filter((p) => shown.page(p.title)?.body.includes(o.old!))
      if (holders.length === 1) return { ...o, page: holders[0]!.title }
      const { old: _old, new: text = '', ...rest } = o
      return { ...rest, op: 'append', text }
    })
    const ops = fitted.filter((o) => o.op !== 'append' || o.text).map((o): WikiOp => (o.op === 'append' ? { ...o, text: `${o.text}${cite}` } : o.op === 'create' ? { ...o, text: `${o.text}\n\n${L('core.wikiCurator.sources')}: [[${source.file}|${source.title}]]` } : o.op === 'replace' && o.new ? { ...o, new: `${o.new}${cite}` } : o))
    // New pages go in now; changes to existing ones go in or wait, as the settings say.
    const exists = (t: string): boolean => !!wiki.page(t)
    const creates = ops.filter((o) => o.op === 'create' && !exists(o.page))
    const edits = ops.filter((o) => !creates.includes(o))
    const made: WikiChange[] = []
    if (creates.length) made.push(wiki.applyChange(wiki.addChange({ ops: creates, sourceId: source.id, by: 'auto', reason: out.reason }).id, L('core.wikiCurator.wikiCurator')))
    if (edits.length) {
      const c = wiki.addChange({ ops: edits, sourceId: source.id, by: 'auto', reason: out.reason })
      made.push(this.deps.settings().wikiEdits === 'auto' ? wiki.applyChange(c.id, L('core.wikiCurator.wikiCurator')) : c)
    }
    wiki.dropOrphans()
    // The reply it came from says so, with what was kept and Undo.
    const anchor = [...p.messages].reverse().find((m) => m.author.kind === 'agent') ?? p.messages.at(-1)
    const msg = anchor && this.deps.db.message(anchor.id)
    if (msg?.run && made.length) {
      const next: Message = { ...msg, run: { ...msg.run, wikiChanges: [...(msg.run.wikiChanges ?? []), ...made.map((c) => c.id)] } }
      this.deps.db.saveMessage(next)
      this.deps.emitMessage(next)
    }
    return made
  }
}
