// The panels tucano.sh has for the app (shared/panels.ts, docs/panels.md): the list is read a few times an hour and
// everything else is decided here. Asking sends nothing about anyone: who a panel is for is matched on this computer,
// against facts that never leave it. An answer goes with the install's random id, as a survey's does (feedback.ts); an
// email someone leaves goes by itself, without the id, so it can't be tied to the other answers.
import { duePanel, panelIn, panelsLeft, readPanel, type PanelDoc, type PanelFacts, type PanelLang, type PanelsSeen, type PanelView } from '../shared/panels'
import { L, type Lang } from '../shared/lang'
import type { PANEL_DEEDS } from '../shared/usage-telemetry'
import { readInstall, writeInstall } from './feedback'

export const PANELS_EVERY_MS = 30 * 60_000 // how long the list is trusted before asking again
const MAX_ANSWER = 2_000
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/

export class Panels {
  private list: PanelDoc[] = []
  private readAt = -Infinity
  private reading: Promise<void> | undefined

  constructor(
    private deps: {
      url: string | undefined // undefined: off
      dir: string // where install.json is
      version: string
      fresh: boolean
      os: PanelFacts['os']
      surface: PanelFacts['surface']
      // Looked up only when some panel may still show here.
      facts: () => Pick<PanelFacts, 'days' | 'sent' | 'phone' | 'routines' | 'failing' | 'happy'>
      track: (what: (typeof PANEL_DEEDS)[number], panel: string, step?: string) => void
      fetch?: typeof fetch
      now?: () => number
    }
  ) {}

  private now(): number {
    return (this.deps.now ?? Date.now)()
  }
  private install(): ReturnType<typeof readInstall> {
    return readInstall(this.deps.dir, this.deps.version, this.deps.fresh)
  }
  private save(change: (seen: PanelsSeen) => PanelsSeen): void {
    try {
      const install = this.install()
      writeInstall(this.deps.dir, { ...install, panels: change(install.panels ?? {}) })
    } catch (e) {
      console.error('[panels]', e instanceof Error ? e.message : e)
    }
  }

  private read(): Promise<void> {
    if (this.now() - this.readAt < PANELS_EVERY_MS) return Promise.resolve()
    return (this.reading ??= (async () => {
      try {
        const r = await (this.deps.fetch ?? fetch)(`${this.deps.url}/paineis`, { signal: AbortSignal.timeout(20_000) })
        const got = r.ok ? ((await r.json()) as { panels?: unknown }).panels : undefined
        // One that this version can't draw whole is left out, not shown in part.
        if (Array.isArray(got)) this.list = got.flatMap((p) => readPanel(p).panel ?? [])
      } catch {
        // Not now: what was read before still counts.
      }
      this.readAt = this.now()
      this.reading = undefined
    })())
  }

  async due(lang: Lang): Promise<PanelView | null> {
    if (!this.deps.url) return null
    await this.read()
    const install = this.install()
    const seen = install.panels ?? {}
    if (!panelsLeft(this.list, seen, this.now()).length) return null
    const l: PanelLang = lang === 'pt' ? 'pt' : 'en'
    const { os, surface, version } = this.deps
    const p = duePanel(this.list, { ...this.deps.facts(), lang: l, os, surface, version, firstVersion: install.firstVersion }, seen, this.now())
    return p ? panelIn(p, l) : null
  }

  went(id: string, what: 'shown' | 'finished' | 'closed'): void {
    if (!this.list.some((p) => p.id === id)) return
    this.deps.track(what, id)
    if (what === 'shown') this.save((all) => ({ ...all, [id]: { ...all[id], shows: (all[id]?.shows ?? 0) + 1, at: this.now() } }))
    if (what === 'finished') this.done(id)
  }
  private done(id: string, said: string[] = []): void {
    this.save((all) => {
      const was = all[id] ?? { shows: 1, at: this.now() }
      return { ...all, [id]: { ...was, done: true, ...(said.length || was.said ? { said: [...new Set([...(was.said ?? []), ...said])] } : {}) } }
    })
  }

  // Throws, in the person's words, when it didn't go.
  async answer(p: { id: string; step: string; value: string[]; lang: Lang }): Promise<void> {
    const panel = this.list.find((x) => x.id === p.id)
    const step = panel?.steps.find((s) => s.id === p.step)
    const value = p.value.map((v) => v.trim().slice(0, MAX_ANSWER)).filter(Boolean)
    if (!panel || !step || !value.length || !this.deps.url) return
    const pressed = value[0]!.startsWith('go:') && step.ask?.kind !== 'text'
    const { ask } = step
    const email = ask?.kind === 'email' && !pressed
    if (email && !EMAIL.test(value[0]!)) throw new Error(L('core.panels.couldntSend'))
    this.deps.track(pressed ? 'button' : 'answered', panel.id, step.id)
    this.done(panel.id, ask?.kind === 'choice' || ask?.kind === 'many' ? value.filter((v) => ask.options.some((o) => o.id === v)) : [])
    const about = { panel: panel.id, step: step.id, lang: p.lang === 'pt' ? 'pt' : 'en' }
    const body = email ? { ...about, email: value[0] } : { ...about, value, install: this.install().id, version: this.deps.version, os: this.deps.os }
    const r = await (this.deps.fetch ?? fetch)(`${this.deps.url}/paineis/resposta`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000)
    }).catch(() => undefined)
    if (!r?.ok) throw new Error(L('core.panels.couldntSend'))
  }
}
