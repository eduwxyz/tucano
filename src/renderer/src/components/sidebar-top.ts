// The items at the top of the sidebar that a person may take out of it, from the item itself (a right
// click, or its "•••"), and bring back where they were (the "N escondidos" line under them, the toast's
// "Desfazer") or from Configurações › Aparência ("Na barra lateral"). It's only how the sidebar looks to
// that person: the page is still there, and so is what leads to it.
// Aprovações (Pra você) and Conhecimento may go too, but come back by themselves while something waits
// on the person in them (an approval; a memory suggested, a skill proposed).
// A channel may go the same way (kept as `channel:<id>` in the same list), and comes back by itself
// while something waits on the person in it or while it's the one open. The agents and the foot
// (Conectores, Configurações) always stay.
import { L } from '../../../shared/lang'
import { amAdmin, docsWaitingCount, getState, inboxCount, isTeam, pendingApprovals, teamMode, toast, updateSettings, useStore } from '../store'
import { STORE } from '../../../shared/store'
import { useHubTabs } from './Hubs'
import { useSidebarParts } from './Missions'

export type TopItem = 'tuca' | 'approvals' | 'board' | 'knowledge' | 'operations' | 'store'
export const TOP_ITEMS: readonly TopItem[] = ['tuca', 'approvals', 'board', 'knowledge', 'operations', 'store']

export const topLabel = (item: TopItem, team: boolean): string =>
  ({
    tuca: 'Tuca',
    approvals: team ? L('ui.sidebarTop.forYou') : L('ui.sidebarTop.approvals'),
    board: L('ui.sidebarTop.board'),
    knowledge: L('ui.sidebarTop.knowledge'),
    operations: L('ui.sidebarTop.operations'),
    store: L('ui.sidebarTop.store')
  })[item]

const isTop = (x: unknown): x is TopItem => (TOP_ITEMS as readonly unknown[]).includes(x)

// What the person took out, in the order of the sidebar. A string, so a list redraws only when it changes.
export function useHidden(): TopItem[] {
  const kept = useStore((s) => (s.settings.sidebarHidden ?? []).filter(isTop).join(' '))
  return kept ? (kept.split(' ') as TopItem[]) : []
}

// The items this sidebar has at all, hidden or not: the Quadro once there are agents (and a new
// install's missions brought it), a hub once one of its tabs shows, the Loja for whoever may add
// agents (with people here, the admins) once it has something in it.
export function useAvailable(): TopItem[] {
  const parts = useSidebarParts()
  const agents = useStore((s) => s.agents.filter(isTeam).length)
  const knowledge = useHubTabs('knowledge').length
  const operations = useHubTabs('operations').length
  const admin = useStore(amAdmin)
  const hasStore = useStore(() => STORE.length > 0)
  return TOP_ITEMS.filter((i) => (i === 'board' ? agents > 0 && parts.shows('board') : i === 'knowledge' ? knowledge > 0 : i === 'operations' ? operations > 0 : i === 'store' ? admin && hasStore : true))
}

// Takes an item out of the sidebar, or brings it back. Taking it out from the item says where it comes
// back from (`quiet`: done from that very place, the settings' list). The channels taken out stay as they are.
export function setHidden(item: TopItem, hide: boolean, quiet = false): void {
  const s = getState()
  const all = s.settings.sidebarHidden ?? []
  if (all.includes(item) === hide) return
  updateSettings({ sidebarHidden: hide ? [...all, item] : all.filter((i) => i !== item) })
  if (hide && !quiet) toast(L('ui.sidebarTop.toplabelLeftTheSidebar', { topLabel: topLabel(item, teamMode(s)) }), { label: L('ui.sidebarTop.undo'), run: () => setHidden(item, false) })
}

// The channels taken out, by id, as the list keeps them (`channel:<id>`).
const CHANNEL = 'channel:'
export function useHiddenChannels(): string[] {
  const kept = useStore((s) => (s.settings.sidebarHidden ?? []).filter((i) => i.startsWith(CHANNEL)).map((i) => i.slice(CHANNEL.length)).join(' '))
  return kept ? kept.split(' ') : []
}

// The same for a channel. Writing the list also drops the channels that no longer exist.
export function setChannelHidden(id: string, hide: boolean, quiet = false): void {
  const s = getState()
  const entry = CHANNEL + id
  const all = s.settings.sidebarHidden ?? []
  if (all.includes(entry) === hide) return
  const exists = new Set(s.conversations.map((c) => CHANNEL + c.id))
  const kept = all.filter((i) => i !== entry && (!i.startsWith(CHANNEL) || exists.has(i)))
  updateSettings({ sidebarHidden: hide ? [...kept, entry] : kept })
  const name = s.conversations.find((c) => c.id === id)?.name ?? ''
  if (hide && !quiet) toast(L('ui.sidebarTop.nameLeftTheSidebar', { name }), { label: L('ui.sidebarTop.undo'), run: () => setChannelHidden(id, false) })
}

// What waits on the person in an item that may come back by itself: Aprovações' approvals (Pra você's
// whole inbox, with people), Conhecimento's suggested memories and proposed skills.
export function useWaitingIn(): Partial<Record<TopItem, number>> {
  const approvals = useStore((s) => (teamMode(s) ? inboxCount(s) : pendingApprovals(s).length + docsWaitingCount(s)))
  const knowledge = useHubTabs('knowledge').reduce((n, t) => n + t.badge, 0)
  return { approvals, knowledge }
}
