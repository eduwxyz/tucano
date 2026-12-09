// The store ("Loja"): agents and teams made by Tucano, ready to add. Each item ships with the app
// (no account, nothing fetched): a page shows who comes and what each one does, and adding one goes
// through a review first. What comes in is an ordinary agent, routine and channel, the person's to
// change. No account comes connected; routines come in off unless the review asks for them on, and then
// only those of an agent that has everything it works with connected (src/core/store.ts).
import { L } from './lang'
import type { AgentColor, GrantLevel, Schedule } from './types'
import { advocacia } from './store-items/advocacia'
import { agenciaDeMarketing } from './store-items/agencia-de-marketing'
import { autonomoMei } from './store-items/autonomo-mei'
import { contabilidade } from './store-items/contabilidade'
import { duda } from './store-items/duda'
import { gil } from './store-items/gil'
import { imobiliaria } from './store-items/imobiliaria'
import { iris } from './store-items/iris'
import { leo } from './store-items/leo'
import { lojaOnline } from './store-items/loja-online'
import { mel } from './store-items/mel'
import { nina } from './store-items/nina'
import { teo } from './store-items/teo'
import { tom } from './store-items/tom'

// A cover's color, one per line of work (the store's own tints, not the agents' colors).
export type StoreTint = 'green' | 'indigo' | 'rose' | 'teal' | 'violet' | 'amber' | 'sky' | 'graphite'

// What an agent needs connected to do its job, by what it is for rather than by brand: any of the
// catalog entries listed in STORE_SERVICES serves it (src/shared/connector-catalog.ts).
export type StoreService = 'email' | 'calendar' | 'files' | 'sheets' | 'github'

export const STORE_SERVICES: Record<StoreService, { name: () => string; entries: readonly string[] }> = {
  email: { name: () => L('E-mail', 'Email'), entries: ['gmail', 'outlook', 'microsoft-365'] },
  calendar: { name: () => L('Agenda', 'Calendar'), entries: ['google-calendar', 'outlook', 'microsoft-365'] },
  files: { name: () => L('Arquivos', 'Files'), entries: ['google-drive', 'outlook', 'microsoft-365'] },
  sheets: { name: () => L('Planilhas', 'Spreadsheets'), entries: ['google-sheets', 'microsoft-365'] },
  github: { name: () => 'GitHub', entries: ['github'] }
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
  featured?: boolean // the one shown large above its kind's grid (the first, when several say so)
}

// In the order they show. A team's member that is also sold alone is the same StoreAgent object.
export const STORE: readonly StoreItem[] = [duda, teo, gil, nina, iris, mel, tom, leo, contabilidade, advocacia, lojaOnline, imobiliaria, agenciaDeMarketing, autonomoMei]

export const storeItem = (id: string): StoreItem | undefined => STORE.find((i) => i.id === id)
export const storeItems = (kind: StoreItem['kind']): StoreItem[] => STORE.filter((i) => i.kind === kind)
