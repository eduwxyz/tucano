// A list of things that each stand somewhere (PRs, tasks, requests, clients), as an agent writes it in a
// reply: a ```itens (```items) block, one per line, "state | item | detail", with an optional "título:"
// first. The app counts them by state and folds each state's group, so ninety PRs read as three numbers
// and the few worth opening.
export type Tone = 'bad' | 'good' | 'wait' | 'none'

export interface ItemRow {
  state: string
  name: string
  detail?: string
}

export interface ItemGroup {
  state: string
  tone: Tone
  rows: ItemRow[]
}

export interface ItemList {
  title?: string
  groups: ItemGroup[] // in the order the states first appear, what's wrong first
  total: number
}

export const ITEM_LANGS = ['itens', 'items']
const TITLE = /^\s*(título|titulo|title)\s*:\s*(.+)$/i

// A state's color, from its words: what went wrong, what's done, what's still under way.
export function toneOf(state: string): Tone {
  const s = state.toLowerCase()
  if (/falh|erro|quebr|bloque|recus|atras|vencid|fail|error|broken|block|refus|late|overdue|\bred\b|vermelh/.test(s)) return 'bad'
  // Still under way: waiting, in review, or anything in the gerund ("gravando", "rodando").
  if (/pend|esper|andamento|revis|aberto|fila|rascunho|[aei]ndo\b|wait|pending|progress|running|review|open|queued|draft/.test(s)) return 'wait'
  if (/\bok\b|pass|verde|feit|pront|conclu|merg|entreg|pag[oa]|aprovad|ativ|done|ready|green|paid|approved|shipped|active|merged/.test(s)) return 'good'
  return 'none'
}

const ORDER: Record<Tone, number> = { bad: 0, wait: 1, none: 2, good: 3 }

export function parseItems(text: string): ItemList {
  let title: string | undefined
  const byState = new Map<string, ItemGroup>()
  let total = 0
  for (const raw of text.split('\n')) {
    const line = raw.replace(/^\s*[-*]\s+/, '').trim()
    if (!line) continue
    const t = TITLE.exec(line)
    if (t && total === 0 && !title) {
      title = t[2]!.trim()
      continue
    }
    const parts = line.split(/\s+\|\s+|\s*\|\s*(?=\S)/).map((p) => p.trim())
    const [state, name, ...rest] = parts.length >= 2 ? parts : ['', parts[0]!]
    if (!name) continue
    const key = state!.toLowerCase()
    let g = byState.get(key)
    if (!g) byState.set(key, (g = { state: state!, tone: toneOf(state!), rows: [] }))
    const detail = rest.join(' · ').trim()
    g.rows.push({ state: state!, name, ...(detail ? { detail } : {}) })
    total++
  }
  const groups = [...byState.values()].map((g, i) => ({ g, i })).sort((a, b) => ORDER[a.g.tone] - ORDER[b.g.tone] || a.i - b.i).map((x) => x.g)
  return { ...(title ? { title } : {}), groups, total }
}
