import { createContext, useContext, useSyncExternalStore } from 'react'
import { deepEqual } from '../core/Models'

/** Where a tap goes, inside a tab. (Route in Screens.swift) */
export type Route =
  | { readonly kind: 'chat'; readonly id: string }
  /** A channel's thread: the conversation, its first message. */
  | { readonly kind: 'thread'; readonly conversationId: string; readonly rootId: string }
  | { readonly kind: 'agent'; readonly id: string }
  | { readonly kind: 'wiki'; readonly title: string }
  | { readonly kind: 'wikiChange'; readonly id: string }
  | { readonly kind: 'wikiHistory'; readonly title: string }
  | { readonly kind: 'connector'; readonly id: string }
  | { readonly kind: 'skill'; readonly id: string }
  /** Who answers to whom. */
  | { readonly kind: 'org' }
  | { readonly kind: 'routines' }
  | { readonly kind: 'memory' }
  | { readonly kind: 'approvals' }
  | { readonly kind: 'connectors' }
  | { readonly kind: 'wikiChanges' }
  | { readonly kind: 'skills' }
  | { readonly kind: 'settings' }
  | { readonly kind: 'inbox' }
  | { readonly kind: 'usage' }
  | { readonly kind: 'wikiReview' }
  | { readonly kind: 'wikiSources' }
  | { readonly kind: 'wikiSchema' }
  | { readonly kind: 'advanced' }
  | { readonly kind: 'people' }
  | { readonly kind: 'autonomy' }
  | { readonly kind: 'actionRules'; readonly agentId: string | null }
  | { readonly kind: 'browser'; readonly agentId: string }

/** Kotlin's constructors: `Route.Chat(id)`, `Route.Org`… */
export const Route = {
  Chat: (id: string): Route => ({ kind: 'chat', id }),
  Thread: (conversationId: string, rootId: string): Route => ({ kind: 'thread', conversationId, rootId }),
  Agent: (id: string): Route => ({ kind: 'agent', id }),
  Wiki: (title: string): Route => ({ kind: 'wiki', title }),
  WikiChange: (id: string): Route => ({ kind: 'wikiChange', id }),
  WikiHistory: (title: string): Route => ({ kind: 'wikiHistory', title }),
  Connector: (id: string): Route => ({ kind: 'connector', id }),
  Skill: (id: string): Route => ({ kind: 'skill', id }),
  Org: { kind: 'org' } as Route,
  Routines: { kind: 'routines' } as Route,
  Memory: { kind: 'memory' } as Route,
  Approvals: { kind: 'approvals' } as Route,
  Connectors: { kind: 'connectors' } as Route,
  WikiChanges: { kind: 'wikiChanges' } as Route,
  Skills: { kind: 'skills' } as Route,
  Settings: { kind: 'settings' } as Route,
  Inbox: { kind: 'inbox' } as Route,
  Usage: { kind: 'usage' } as Route,
  WikiReview: { kind: 'wikiReview' } as Route,
  WikiSources: { kind: 'wikiSources' } as Route,
  WikiSchema: { kind: 'wikiSchema' } as Route,
  Advanced: { kind: 'advanced' } as Route,
  People: { kind: 'people' } as Route,
  Autonomy: { kind: 'autonomy' } as Route,
  ActionRules: (agentId: string | null): Route => ({ kind: 'actionRules', agentId }),
  Browser: (agentId: string): Route => ({ kind: 'browser', agentId }),

  /** A conversation or a thread: their own bottom (the composer), no tab bar. */
  isConversation(r: Route | null | undefined): boolean {
    return r?.kind === 'chat' || r?.kind === 'thread'
  },

  equals(a: Route, b: Route): boolean {
    return deepEqual(a, b)
  },
}

/** One screen in a tab's stack: the route and an id of its own, so its state is kept while it's under another. */
export type Entry = { readonly id: number; readonly route: Route }

/**
 * The four places (Hoje, Conversas, Time, Você), each its own stack of screens, all kept (where you
 * were stays) and only the current one shown: the iPhone's Root, with Android's back.
 *
 * Observable: `useNavState(nav)` re-renders on any change.
 */
export class Nav {
  private _tab = 0
  private _stacks: Entry[][] = [[], [], [], []]
  private next = 1
  private listeners = new Set<() => void>()
  private version = 0

  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l)
    return () => this.listeners.delete(l)
  }
  getVersion = (): number => this.version
  private changed(): void {
    this.version++
    for (const l of [...this.listeners]) l()
  }

  get tab(): number {
    return this._tab
  }
  set tab(v: number) {
    if (this._tab === v) return
    this._tab = v
    this.changed()
  }

  get stacks(): readonly (readonly Entry[])[] {
    return this._stacks
  }

  get current(): readonly Entry[] {
    return this._stacks[this._tab]
  }

  /** A screen, on a tab: one already in its stack is gone back to, not opened twice. */
  open(route: Route, tab: number = this._tab): void {
    const stack = this._stacks[tab]
    let k = -1
    for (let i = stack.length - 1; i >= 0; i--) if (Route.equals(stack[i].route, route)) { k = i; break }
    this._stacks[tab] = k >= 0 ? stack.slice(0, k + 1) : [...stack, { id: this.next++, route }]
    this.changed()
  }

  /** Back one screen in the tab shown; false when it's already at its top. */
  back(): boolean {
    const stack = this.current
    if (stack.length === 0) return false
    this._stacks[this._tab] = stack.slice(0, -1)
    this.changed()
    return true
  }

  /** A delayed answer can close only the screen that asked, even if the same route has opened again. */
  closeEntry(entry: Entry): void {
    const tab = this._stacks.findIndex(stack => stack.includes(entry))
    if (tab < 0) return
    this._stacks[tab] = this._stacks[tab].filter(e => e !== entry)
    this.changed()
  }

  /** A tab's top: its own first screen. */
  top(tab: number): void {
    if (this._stacks[tab].length === 0) return
    this._stacks[tab] = []
    this.changed()
  }

  /** Only this, on that tab (a notification's conversation). */
  only(route: Route, tab: number): void {
    const stack = this._stacks[tab]
    const last = stack[stack.length - 1]
    if (last && Route.equals(last.route, route)) return
    this._stacks[tab] = [{ id: this.next++, route }]
    this.changed()
  }
}

/** The navigation of the tabs, for any screen to go back or open another. (LocalNav) */
export const LocalNav = createContext<Nav | null>(null)

export function useNav(): Nav {
  const nav = useContext(LocalNav)
  if (!nav) throw new Error('no Nav')
  return nav
}

/** Re-renders when the navigation changes. */
export function useNavState(nav: Nav): number {
  return useSyncExternalStore(nav.subscribe, nav.getVersion)
}

/** The screen a view is in is the one on screen (the others stay alive, hidden). (LocalTabShown) */
export const LocalTabShown = createContext(true)

export function useTabShown(): boolean {
  return useContext(LocalTabShown)
}
