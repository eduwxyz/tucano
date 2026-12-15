// The Loja: approved agents and teams, with bundled items available even on the first offline start.
// Adding always goes through a review. The agents, routines and channels become ordinary local ones.
import type { SocialLinks } from './social'
import { L } from './lang'
import type { AgentColor, GrantLevel, Schedule } from './types'
import { otto } from './store-items/otto'

// A cover's color, one per line of work (the store's own tints, not the agents' colors).
export type StoreTint = 'green' | 'indigo' | 'rose' | 'teal' | 'violet' | 'amber' | 'sky' | 'graphite'

// What an agent needs connected to do its job, by what it is for rather than by brand: any of the
// catalog entries listed in STORE_SERVICES serves it (src/shared/connector-catalog.ts). One that a
// catalog entry serves with no sign-in and nothing to fill in is added by the store itself (store-plan.ts).
export type StoreService = 'email' | 'calendar' | 'files' | 'sheets' | 'code' | 'vulnerabilities'

export const STORE_SERVICES: Record<StoreService, { name: () => string; entries: readonly string[] }> = {
  email: { name: () => L('shared.store.email'), entries: ['gmail', 'outlook', 'microsoft-365'] },
  calendar: { name: () => L('shared.store.calendar'), entries: ['google-calendar', 'outlook', 'microsoft-365'] },
  files: { name: () => L('shared.store.files'), entries: ['google-drive', 'outlook', 'microsoft-365'] },
  sheets: { name: () => L('shared.store.spreadsheets'), entries: ['google-sheets', 'microsoft-365'] },
  code: { name: () => L('shared.store.githubOrGitlab'), entries: ['github', 'gitlab'] },
  vulnerabilities: { name: () => L('shared.store.securityVulnerabilities'), entries: ['cve-now'] }
}

export interface StoreNeed {
  service: StoreService
  level: Exclude<GrantLevel, 'none'>
  why: () => string // a few words, on the page: "Ler os e-mails e escrever rascunhos"
}

export interface StoreRoutine {
  name: () => string
  prompt: () => string
  schedule: Schedule
}

export interface StoreAgent {
  handle: string // the @ it asks for; another is found when it is taken
  name: string
  role: () => string // also its name tag on a cover
  color: AgentColor
  does: () => string // two lines, on a team's page
  keeps: () => string // the short tag under it: what it asks before, or how far it goes ("Pede o seu ok pra enviar")
  asks?: boolean // the tag is about asking the person first (it reads as a warning)
  instructions: () => string // whole, as they arrive
  web?: boolean // searches and reads pages (on unless false)
  needs: StoreNeed[]
  routines: StoreRoutine[]
  tasks: (() => string)[] // requests to try on the first day, each starting with nothing (the @ is added where shown)
  computer?: boolean // arrives with its Linux computer on (turned on as by hand: the first time downloads the system); off when this machine can't run one
}

// A step of the work, on the page: when it happens (in a team's week or month) and who does it.
export interface StoreStep {
  when?: () => string // "Dia 1"; a single agent's steps are numbered instead
  agent: string // a handle of this item
  title: () => string
  text: () => string
}

export interface StoreItem {
  id: string // a slug, kept for good: it is the item's address
  kind: 'agent' | 'team'
  tint: StoreTint
  title: () => string // on the cover: the job (an agent) or the line of work (a team)
  headline: () => string // the promise, as a title
  pitch: () => string // one or two lines, on the card
  about: () => string // the page's opening paragraph
  agents: StoreAgent[] // one for an agent; a team's, in the order of its photo
  steps: StoreStep[]
  rhythm?: 'week' | 'month' // a team's: the shortest stretch that holds all its steps, for their heading ("Uma semana com esse time"); unset: no stretch is named
  channel?: { name: string; topic: () => string } // a team's channel, with everyone in it
  team?: string // an agent's: the id of a team it also comes in
  author?: string
  authorLinks?: SocialLinks // where a community author can be found (handles only: src/shared/social.ts)
  official?: boolean // bundled items are official
  verified?: boolean
  installs?: number
  lang?: 'pt' | 'en'
  version?: number // present for remote items only
  featured?: boolean // the one shown large above its kind's grid (the first, when several say so)
}

// The core and each window replace their own copy together. A remote slug wins over its bundle.
const bundled: readonly StoreItem[] = [otto]
export let STORE: readonly StoreItem[] = bundled
export function setStore(items: StoreItem[]): void {
  const remote = new Set(items.map((i) => i.id))
  STORE = [...items, ...bundled.filter((i) => !remote.has(i.id))]
}

export const storeItem = (id: string): StoreItem | undefined => STORE.find((i) => i.id === id)
export const storeItems = (kind: StoreItem['kind']): StoreItem[] => STORE.filter((i) => i.kind === kind)
