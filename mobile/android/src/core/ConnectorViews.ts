import { arr, at, bool, obj, str, type JSON } from './Models'

const strings = (j: JSON | undefined): string[] => (arr(j) ?? []).filter((x): x is string => typeof x === 'string')

/** What was decided about a connector's views: shown or not, and the domains seen when saying yes. */
export interface ConnectorViews {
  readonly on: boolean
  readonly domains: string[]
}

export const ConnectorViews = {
  read(j: JSON | undefined): ConnectorViews | null {
    const o = obj(j)
    return o === undefined ? null : { on: bool(at(o, 'on')) ?? false, domains: strings(at(o, 'domains')) }
  },
}

/**
 * An interactive page a connector's tool has for its result (MCP Apps), under a reply. The server says
 * whether to ask first or to show it; one that isn't to be shown never gets here (src/core/connector-views.ts).
 */
export interface ConnectorView {
  readonly id: string
  readonly connectorId: string
  /** The connector's. */
  readonly name: string
  /** Where the page loads code or data from. */
  readonly domains: string[]
  /** Nobody allowed this connector's views yet, or this one reaches somewhere new. */
  readonly asking: boolean
}

export const ConnectorView = {
  /** Null when the server says there is nothing to show. */
  read(j: JSON | undefined): ConnectorView | null {
    const o = obj(j)
    const id = str(at(o, 'id'))
    if (id === undefined) return null
    return { id, connectorId: str(at(o, 'connectorId')) ?? '', name: str(at(o, 'name')) ?? '', domains: strings(at(o, 'domains')), asking: str(at(o, 'state')) !== 'on' }
  },

  /** One question per connector, however many views the reply has: on the last one, the newest. */
  cards(all: ConnectorView[]): ConnectorView[] {
    return all.filter((v, i) => !v.asking || !all.slice(i + 1).some((x) => x.asking && x.connectorId === v.connectorId))
  },

  /**
   * The server's own page with only this view on it. It holds the connector's page apart from Tucano and
   * asks before anything is changed: this app only opens it, signed in, as any page of the server's.
   */
  page(v: ConnectorView, origin: string): string {
    return `${origin.replace(/\/+$/, '')}/?view=${encodeURIComponent(v.id)}`
  },
}
