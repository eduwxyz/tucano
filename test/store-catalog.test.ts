// The store's catalog (src/shared/store.ts), whatever it holds: every item can be shown and added,
// in both languages. An item written wrong fails here, before it reaches a page.
import { afterEach, describe, expect, it } from 'vitest'
import { CATALOG } from '../src/shared/connector-catalog'
import { setLang, type Lang } from '../src/shared/lang'
import { STORE, STORE_SERVICES, storeItem, storeItems, type StoreItem, type StoreService } from '../src/shared/store'
import { channelName, describeSchedule, nextRun, type AgentColor } from '../src/shared/types'
import { Db } from '../src/core/db'
import { Routines } from '../src/core/routines'
import { HANDLE } from '../src/core/tuca-help'
import { FIXTURE_STORE } from './fixtures/store'
import { featuredOf } from '../src/renderer/src/components/store/words'

const LANGS: Lang[] = ['pt', 'en']
const COLORS: AgentColor[] = ['sky', 'indigo', 'violet', 'rose', 'amber', 'green', 'teal', 'graphite']
const TINTS = ['green', 'indigo', 'rose', 'teal', 'violet', 'amber', 'sky', 'graphite']
const filled = (text: () => string, what: string): void => {
  for (const lang of LANGS) {
    setLang(lang)
    const said = text()
    expect(typeof said === 'string' && said.trim().length > 0, `${what} (${lang})`).toBe(true)
    expect(said, `${what} (${lang})`).toBe(said.trim())
  }
}
// What the store never names: the model or the harness an agent runs on (the pages hide them).
const NAMED = /\b(claude|sonnet|opus|haiku|gpt|codex|gemini|opencode|openai|anthropic|llm)\b/i

afterEach(() => setLang('pt'))

// Every check an item has to pass, over a catalog: the one the app ships, and the test one.
function checks(catalog: readonly StoreItem[]): void {
  const byId = (id: string): StoreItem | undefined => catalog.find((i) => i.id === id)
  const ofKind = (kind: StoreItem['kind']): StoreItem[] => catalog.filter((i) => i.kind === kind)

  it('gives each item an id of its own that reads as an address', () => {
    const ids = catalog.map((i) => i.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) {
      expect(id, id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
      expect(byId(id)?.id).toBe(id)
    }
    expect(ofKind('agent').length + ofKind('team').length).toBe(catalog.length)
  })

  it('sells one agent as an agent and two or more as a team', () => {
    for (const item of catalog) {
      if (item.kind === 'agent') {
        expect(item.agents, item.id).toHaveLength(1)
        expect(item.channel, `${item.id}: an agent has no channel`).toBeUndefined()
      } else {
        expect(item.agents.length, item.id).toBeGreaterThanOrEqual(2)
        expect(item.team, `${item.id}: only an agent points at a team`).toBeUndefined()
      }
      expect(TINTS, item.id).toContain(item.tint)
    }
  })

  it('names a stretch of time only for a team, and one of the two the page can head its steps with', () => {
    for (const item of catalog) {
      if (item.rhythm === undefined) continue
      expect(item.kind, `${item.id}: only a team's steps fill a week or a month`).toBe('team')
      expect(['week', 'month'], item.id).toContain(item.rhythm)
      // The heading is about the steps on the page: each says when it happens.
      expect(item.steps.every((s) => !!s.when), `${item.id}: every step says when`).toBe(true)
    }
  })

  it('gives every agent of an item its own @, valid as the app takes one, and a color the app has', () => {
    for (const item of catalog) {
      const handles = item.agents.map((a) => a.handle)
      expect(new Set(handles).size, item.id).toBe(handles.length)
      for (const a of item.agents) {
        expect(a.handle, `${item.id} @${a.handle}`).toMatch(HANDLE)
        expect(a.handle, `${item.id} @${a.handle}: the Tuca's`).not.toBe('tuca')
        expect(a.name.trim(), `${item.id} @${a.handle}`).toBe(a.name)
        expect(a.name.length, `${item.id} @${a.handle}`).toBeGreaterThan(0)
        expect(COLORS, `${item.id} @${a.handle}`).toContain(a.color)
      }
    }
  })

  it('names in each step an agent of that item', () => {
    for (const item of catalog) {
      expect(item.steps.length, item.id).toBeGreaterThan(0)
      for (const s of item.steps) expect(item.agents.map((a) => a.handle), `${item.id}: step by @${s.agent}`).toContain(s.agent)
    }
  })

  it('points an agent only at a team that has that very agent', () => {
    for (const item of catalog) {
      if (!item.team) continue
      const team = byId(item.team)
      // A team that isn't in the catalog yet is simply not linked on the page; one that is must hold the agent.
      if (!team) continue
      expect(team.kind, `${item.id} → ${item.team}`).toBe('team')
      expect(team.agents.includes(item.agents[0]!), `${item.id} → ${item.team}: the same agent object`).toBe(true)
    }
  })

  it('has one item to show large for each kind it sells: the first that says so, else the first there is', () => {
    for (const kind of ['agent', 'team'] as const) {
      const items = ofKind(kind)
      if (!items.length) continue
      const shown = featuredOf(items)!
      expect(shown.kind, kind).toBe(kind)
      expect(shown, kind).toBe(items.find((i) => i.featured) ?? items[0])
      // One that says so and isn't the one shown is only a card: said here, so it isn't a surprise.
      const also = items.filter((i) => i.featured && i !== shown).map((i) => i.id)
      if (also.length) console.warn(`store: ${also.join(', ')} ${also.length > 1 ? 'are' : 'is'} marked featured, but ${shown.id} is the ${kind} shown large`)
    }
  })

  it('writes every text in Portuguese and in English', () => {
    for (const item of catalog) {
      const at = (what: string): string => `${item.id}: ${what}`
      filled(item.title, at('title'))
      filled(item.headline, at('headline'))
      filled(item.pitch, at('pitch'))
      filled(item.about, at('about'))
      if (item.channel) filled(item.channel.topic, at('channel topic'))
      item.steps.forEach((s, i) => {
        filled(s.title, at(`step ${i + 1} title`))
        filled(s.text, at(`step ${i + 1} text`))
        if (s.when) filled(s.when, at(`step ${i + 1} when`))
      })
      for (const a of item.agents) {
        const of = (what: string): string => at(`@${a.handle} ${what}`)
        filled(a.role, of('role'))
        filled(a.does, of('does'))
        filled(a.keeps, of('keeps'))
        filled(a.instructions, of('instructions'))
        a.needs.forEach((n) => filled(n.why, of(`need ${n.service}`)))
        a.routines.forEach((r, i) => {
          filled(r.name, of(`routine ${i + 1} name`))
          filled(r.prompt, of(`routine ${i + 1} prompt`))
        })
        a.tasks.forEach((t, i) => filled(t, of(`task ${i + 1}`)))
      }
    }
  })

  it('never names a model or a harness', () => {
    for (const lang of LANGS) {
      setLang(lang)
      for (const item of catalog) {
        const texts = [item.title(), item.headline(), item.pitch(), item.about(), ...item.steps.flatMap((s) => [s.title(), s.text()]), ...item.agents.flatMap((a) => [a.role(), a.does(), a.keeps(), a.instructions(), ...a.needs.map((n) => n.why()), ...a.routines.flatMap((r) => [r.name(), r.prompt()]), ...a.tasks.map((t) => t())])]
        for (const t of texts) expect(t, `${item.id} (${lang})`).not.toMatch(NAMED)
      }
    }
  })

  it('asks only for services the connectors catalog can serve, at a level an agent can have', () => {
    const entries = new Set(CATALOG.map((e) => e.id))
    for (const [service, s] of Object.entries(STORE_SERVICES)) {
      filled(s.name, `service ${service}`)
      expect(s.entries.length, service).toBeGreaterThan(0)
      for (const e of s.entries) expect(entries.has(e), `${service}: ${e} is in the connectors catalog`).toBe(true)
    }
    for (const item of catalog)
      for (const a of item.agents) {
        const services = a.needs.map((n) => n.service)
        expect(new Set(services).size, `${item.id} @${a.handle}: each service once`).toBe(services.length)
        for (const n of a.needs) {
          expect(Object.keys(STORE_SERVICES), `${item.id} @${a.handle}`).toContain(n.service satisfies StoreService)
          expect(['read', 'read_write'], `${item.id} @${a.handle} ${n.service}`).toContain(n.level)
        }
      }
  })

  it('gives a team a channel name the app keeps as written', () => {
    for (const item of catalog) if (item.channel) expect(channelName(item.channel.name), item.id).toBe(item.channel.name)
  })

  it('schedules every routine the way the app accepts and keeps a schedule', () => {
    // The app's own validator: saving the routine (src/core/routines.ts), on a database thrown away.
    const db = new Db(':memory:')
    const routines = new Routines({ db, runner: { runRoutine: async () => undefined }, emit: () => {} })
    const check = (item: StoreItem): void => {
      for (const a of item.agents) {
        const id = `${item.id}:${a.handle}`
        db.saveAgent({ id, name: a.name, handle: id.replace(/[^a-z0-9]/g, '-'), role: '', color: a.color, instructions: '', modelId: 'sonnet', effort: 'medium', limit: 0, used: 0, grants: {}, memory: 'auto', computer: false, archived: false })
        db.createConversation({ id: `dm:${id}`, kind: 'dm', name: id, members: [id] })
        expect(a.routines.length, `${id}: within what an agent may have on`).toBeLessThanOrEqual(10)
        for (const r of a.routines) {
          const saved = routines.save({ name: r.name(), agentId: id, conversationId: `dm:${id}`, prompt: r.prompt(), schedule: r.schedule, enabled: false })
          // Kept as written: nothing the catalog says was dropped or changed on the way in.
          expect(saved.schedule, `${id}: ${r.name()}`).toEqual(r.schedule)
          expect(saved.schedule.once, `${id}: ${r.name()} repeats`).toBeFalsy()
          expect(saved.schedule.date, `${id}: ${r.name()} has no fixed date`).toBeUndefined()
          expect(nextRun(saved.schedule, Date.now()), `${id}: ${r.name()} has a next time`).toBeGreaterThan(Date.now())
          for (const lang of LANGS) {
            setLang(lang)
            expect(describeSchedule(saved.schedule).length, `${id}: ${r.name()} (${lang})`).toBeGreaterThan(0)
          }
          setLang('pt')
        }
      }
    }
    for (const item of catalog) check(item)
  })
}

describe("the store's catalog, as the app ships it", () => {
  // Empty while its items are chosen one at a time: every check below holds over it, and holds for
  // each item that comes into it.
  checks(STORE)
  it('is read by the app through storeItem and storeItems', () => {
    expect(storeItems('agent').length + storeItems('team').length).toBe(STORE.length)
    for (const item of STORE) expect(storeItem(item.id)).toBe(item)
  })
})

describe("the test catalog (test/fixtures/store.ts), so the checks keep checking something", () => {
  it('holds the fourteen items the Loja is tested with', () => {
    expect(FIXTURE_STORE).toHaveLength(14)
    expect(FIXTURE_STORE.filter((i) => i.kind === 'agent')).toHaveLength(8)
  })
  checks(FIXTURE_STORE)
})
