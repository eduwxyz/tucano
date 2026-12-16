import type { Agent } from './Models'

/**
 * Who answers to whom (the desktop's src/shared/org.ts, in the phone's words). An agent may answer to
 * another, which makes a tree: whoever is above hands work to anyone below, and what comes of it
 * goes back up. Each tree is a sector, headed by the agent at its top: an agent passes up to its own
 * boss or straight to its sector's head, and only heads ask another sector, through its head.
 * With no one answering to anyone there is no tree and everything works as before.
 * (Org.swift)
 */
export namespace Org {
  /**
   * The agent `a` answers to. An archived one is passed over: whoever answered to it answers to
   * its own boss meanwhile.
   */
  export function boss(a: Agent, agents: Agent[]): Agent | null {
    const seen = new Set([a.id])
    let id = a.reportsTo
    while (true) {
      const next = id
      if (next === null) return null
      if (seen.has(next)) return null
      seen.add(next)
      const b = agents.find((x) => x.id === next)
      if (b === undefined) return null
      if (!b.archived) return b
      id = b.reportsTo
    }
  }

  /** Those who answer straight to `id`, as they were made. */
  export function direct(id: string, agents: Agent[]): Agent[] {
    return agents.filter((a) => !a.archived && a.id !== id && boss(a, agents)?.id === id)
  }

  /** Everyone below `id`, nearest first. A loop left by hand is walked once. */
  export function below(id: string, agents: Agent[]): Agent[] {
    const out: Agent[] = []
    const seen = new Set([id])
    let level = direct(id, agents)
    while (level.length > 0) {
      const next: Agent[] = []
      for (const a of level) {
        if (seen.has(a.id)) continue
        seen.add(a.id)
        out.push(a)
        next.push(...direct(a.id, agents))
      }
      level = next
    }
    return out
  }

  /** How deep the tree goes below `id`: 0 with no one. */
  export function depth(id: string, agents: Agent[]): number {
    const seen = new Set<string>()
    const walk = (id: string): number => {
      if (seen.has(id)) return 0
      seen.add(id)
      const kids = direct(id, agents).filter((a) => !seen.has(a.id))
      return kids.reduce((deepest, a) => Math.max(deepest, 1 + walk(a.id)), 0)
    }
    return walk(id)
  }

  /** Whether `id` answering to `boss` would close a loop (or is itself, or is below itself). */
  export function loops(id: string, boss: string, agents: Agent[]): boolean {
    return id === boss || below(id, agents).some((a) => a.id === boss)
  }

  /** Who `id` may answer to: any other agent that isn't below it, nor the Tuca. */
  export function bosses(id: string, agents: Agent[]): Agent[] {
    return agents.filter((a) => !a.archived && a.kind !== 'tuca' && !loops(id, a.id, agents))
  }

  // MARK: sectors

  /** The tops of the trees: those who answer to no agent and have someone below, the Tuca aside. */
  function tops(agents: Agent[]): Agent[] {
    return agents.filter((a) => !a.archived && a.kind !== 'tuca' && boss(a, agents) === null && direct(a.id, agents).length > 0)
  }

  /**
   * The entry points: an agent the person chose as one that answers to no agent. It is over the
   * sectors and in none: the person talks to it, and those who answer to it and have someone below
   * head a sector each. A choice, never read off the tree: a deep sector has the same shape.
   */
  export function entries(agents: Agent[]): Agent[] {
    return agents.filter((a) => a.entry && !a.archived && a.kind !== 'tuca' && boss(a, agents) === null)
  }

  /**
   * The sector heads: under an entry point, those who answer to it and have someone below; any
   * other top of a tree heads its own tree.
   */
  export function heads(agents: Agent[]): Agent[] {
    const chosen = new Set(entries(agents).map((a) => a.id))
    return tops(agents).flatMap((t) => (chosen.has(t.id) ? direct(t.id, agents).filter((a) => direct(a.id, agents).length > 0) : [t]))
  }

  /**
   * The head of the sector `id` is in (itself, when it is one); none when it is in no sector: alone,
   * an entry point, or one who answers to an entry point with no team of its own.
   */
  export function sector(id: string, agents: Agent[]): Agent | null {
    const me = agents.find((a) => a.id === id)
    if (me === undefined || me.archived) return null
    const all = heads(agents)
    const seen = new Set<string>()
    let at: Agent | null = me
    while (at !== null && !seen.has(at.id)) {
      seen.add(at.id)
      const a: Agent = at
      const head = all.find((h) => h.id === a.id)
      if (head !== undefined) return head
      at = boss(a, agents)
    }
    return null
  }

  /** A sector's name as people read it: the one given on its head, or `of` and the head's name ("Setor de Rafa"). */
  export function sectorName(head: Agent, of: string): string {
    const given = (head.sectorName ?? '').trim()
    return given.length > 0 ? given : `${of} ${head.name}`
  }

  /**
   * How a request goes: down a branch, to a colleague, up (to its own boss or its sector's head),
   * or to another sector's head.
   */
  export type Way = 'down' | 'peer' | 'up' | 'sector'

  /** How `from` asking `to` goes. Between two that the tree no longer relates (it changed since), as between colleagues. */
  export function way(from: string, to: string, agents: Agent[]): Way {
    if (from === to) return 'peer' // a head and itself are not two sectors
    // To a sector's head from another head or from an entry point: a request to that sector, also
    // when it travels down the entry point's own line.
    const all = heads(agents)
    if (all.some((a) => a.id === to) && (all.some((a) => a.id === from) || entries(agents).some((a) => a.id === from))) return 'sector'
    if (below(from, agents).some((a) => a.id === to)) return 'down'
    if (shared(from, to, agents) !== null) return 'peer'
    const me = agents.find((a) => a.id === from)
    if (me !== undefined && (boss(me, agents)?.id === to || (to !== from && sector(from, agents)?.id === to))) return 'up'
    return all.some((a) => a.id === to) ? 'sector' : 'peer'
  }

  /** One row of the tree as a list draws it: the agent, and how far in it sits (0 at the top). */
  export class Row {
    constructor(
      readonly agent: Agent,
      readonly level: number,
      /** The last of those that answer to the same agent. */
      readonly last: boolean,
    ) {}

    get id(): string {
      return this.agent.id
    }
  }

  /** The tree top to bottom, each branch under its head, and apart those with no one above or below. */
  export class Rows {
    constructor(
      readonly tree: Row[],
      readonly loose: Agent[],
    ) {}
  }

  export function rows(all: Agent[]): Rows {
    const agents = all.filter((a) => a.isTeam)
    const placed = new Set<string>()
    const tree: Row[] = []
    const add = (a: Agent, level: number, last: boolean): void => {
      if (placed.has(a.id)) return
      placed.add(a.id)
      tree.push(new Row(a, level, last))
      const kids = direct(a.id, agents).filter((k) => !placed.has(k.id))
      kids.forEach((k, i) => add(k, level + 1, i === kids.length - 1))
    }
    const tops = agents.filter((a) => boss(a, agents) === null && direct(a.id, agents).length > 0)
    tops.forEach((t, i) => add(t, 0, i === tops.length - 1))
    return new Rows(tree, agents.filter((a) => !placed.has(a.id)))
  }

  /** Me, on the board: the one every line starts from. */
  export const me = 'me'

  /** Where someone sits on the board, in cells: `x` across (the middle of its cell), `y` down (0 is me). */
  export class Spot {
    constructor(
      readonly x: number,
      readonly y: number,
    ) {}

    copy(p: { x?: number; y?: number } = {}): Spot {
      return new Spot(p.x ?? this.x, p.y ?? this.y)
    }
  }

  /**
   * The team as a board draws it: me at the top, each agent centered over those who answer to it,
   * those with no one above or below in a row under everything, and a line for each one that
   * answers to someone (from me, to whoever is at the top).
   */
  export class Board {
    constructor(
      readonly spots: Map<string, Spot> = new Map(),
      readonly lines: Board.Line[] = [],
      /** In cells. */
      readonly width: number = 1,
      readonly rows: number = 1,
    ) {}
  }

  export namespace Board {
    export class Line {
      constructor(
        readonly from: string,
        readonly to: string,
      ) {}
    }
  }

  export function board(all: Agent[]): Board {
    const agents = all.filter((a) => a.isTeam)
    const spots = new Map<string, Spot>()
    const lines: Board.Line[] = []
    const placed = new Set<string>()
    let next = 0 // the next free cell at the bottom of a branch
    let deepest = 0
    const place = (a: Agent, level: number): number => {
      placed.add(a.id)
      deepest = Math.max(deepest, level)
      const kids = direct(a.id, agents).filter((k) => !placed.has(k.id))
      let x = next + 0.5
      if (kids.length === 0) {
        next += 1
      } else {
        const xs = kids.map((k) => {
          lines.push(new Board.Line(a.id, k.id))
          return place(k, level + 1)
        })
        x = (xs[0] + xs[xs.length - 1]) / 2
      }
      spots.set(a.id, new Spot(x, level))
      return x
    }
    const tops = agents.filter((a) => boss(a, agents) === null && direct(a.id, agents).length > 0)
    const xs = tops.map((t) => {
      lines.push(new Board.Line(me, t.id))
      return place(t, 1)
    })
    const loose = agents.filter((a) => !placed.has(a.id))
    const tree = Math.max(next, 1)
    const width = Math.max(tree, loose.length)
    // The narrower of the two (the tree, the row of those alone) sits in the middle of the other.
    const shift = (width - tree) / 2
    if (shift > 0) for (const id of [...spots.keys()]) spots.set(id, spots.get(id)!.copy({ x: spots.get(id)!.x + shift }))
    spots.set(me, new Spot(xs.length === 0 ? width / 2 : (xs[0] + xs[xs.length - 1]) / 2 + shift, 0))
    const row = deepest + 1
    loose.forEach((a, i) => spots.set(a.id, new Spot((width - loose.length) / 2 + i + 0.5, row)))
    return new Board(spots, lines, width, deepest + 1 + (loose.length === 0 ? 0 : 1))
  }

  /** The agent two colleagues both answer to, when they do: a request between them goes by it. */
  export function shared(a: string, b: string, agents: Agent[]): string | null {
    if (a === b) return null
    const x = agents.find((g) => g.id === a)
    if (x === undefined) return null
    const y = agents.find((g) => g.id === b)
    if (y === undefined) return null
    const bx = boss(x, agents)
    if (bx === null) return null
    const by = boss(y, agents)
    if (by === null) return null
    return bx.id === by.id ? bx.id : null
  }

  /** The agents a piece of handed work passes through, from whoever asked down to whoever does it. */
  export function path(from: string, to: string, agents: Agent[]): string[] {
    const ids = [to]
    const seen = new Set([to])
    let at: Agent | undefined = agents.find((a) => a.id === to)
    while (at !== undefined && at.id !== from) {
      const b = boss(at, agents)
      if (b === null) return []
      if (seen.has(b.id)) return []
      seen.add(b.id)
      ids.unshift(b.id)
      at = b
    }
    return ids
  }
}
