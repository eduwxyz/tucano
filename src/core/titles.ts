// A short title for each request (the board's cards): when a reply starts on a request, a cheap model
// (the memory's, Settings › Memory) names what it's about in a few words, kept on the request message.
// Once per request; a request already short is its own title (src/shared/titles.ts) and costs nothing.
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { L } from '../shared/lang'
import type { CoreEvent } from '../shared/rpc'
import { cleanTitle, titledAlready } from '../shared/titles'
import { modelInfo, usable, type EngineId, type Message, type Settings } from '../shared/types'
import type { Db } from './db'
import type { Engine } from './engines/types'

export const titleSystem = (): string =>
  L('core.titles.youGiveShortTitlesToWork')

const PROMPT_MAX = 1500
// Marked as what to name: bare, a request that says what to do ("four videos, with research and script") was done, not named.
export const titlePrompt = (text: string): string => `<request>\n${text.slice(0, PROMPT_MAX)}\n</request>`

export interface TitlesDeps {
  db: Db
  engines: Record<EngineId, Engine>
  settings: () => Promise<Settings>
  emit: (e: CoreEvent) => void
  workDir: string
}

export class Titles {
  private seen = new Set<string>()
  constructor(private deps: TitlesDeps) {}

  // A reply just started: the request it works on gets its title (a person's message, or the note that
  // opened a part handed on to it).
  forReply(m: Message): void {
    if (m.author.kind !== 'agent' || m.run?.status !== 'working') return
    const id = m.run.replyTo ?? (m.run.handed ? this.deps.db.delegation(m.run.handed)?.rootId : undefined)
    if (id) void this.title(id).catch((e: unknown) => console.error('[titles]', e))
  }

  async title(id: string): Promise<string | undefined> {
    if (this.seen.has(id)) return undefined
    this.seen.add(id)
    const { db } = this.deps
    const m = db.message(id)
    // A routine's run is called by the routine's name; a request short already needs nothing.
    if (!m || m.title || m.author.kind === 'routine' || m.author.kind === 'system' || !m.text.trim() || titledAlready(m.text)) return undefined
    // A part whose asker named it is called that, with nothing to ask a model.
    const part = m.run?.delegation
    if (part?.piece) return this.keep(id, part.subject ? `${part.piece}: ${part.subject}` : part.piece)
    const settings = await this.deps.settings()
    const model = usable(modelInfo(settings.memoryModel)) ?? modelInfo('haiku')!
    const status = settings.engines[model.engine]
    if (!status?.installed || !status.loggedIn) return undefined
    const cwd = join(this.deps.workDir, '_titles')
    mkdirSync(cwd, { recursive: true })
    const started = Date.now()
    let text = ''
    for await (const ev of this.deps.engines[model.engine].run({ model: model.id, effort: 'low', system: titleSystem(), prompt: titlePrompt(m.text), cwd, signal: AbortSignal.timeout(60_000) })) {
      if (ev.type === 'text') text += ev.delta
      else if (ev.type === 'done') {
        text = ev.text || text
        db.addReceipt({ ...ev.usage, model: model.id, ms: Date.now() - started, messageId: id, agentId: 'titles', engine: model.engine, at: Date.now() })
      } else if (ev.type === 'error') return undefined
    }
    const title = cleanTitle(text)
    return title ? this.keep(id, title) : undefined
  }

  private keep(id: string, title: string): string {
    this.deps.db.setMessageTitle(id, title)
    const saved = this.deps.db.message(id)
    if (saved) this.deps.emit({ type: 'message', message: saved })
    return title
  }
}
