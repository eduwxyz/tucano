// The store's small words: counts as the cards and pages say them, from the catalog's data.
import { L } from '../../../../shared/lang'
import { STORE, STORE_SERVICES, type StoreAgent, type StoreItem } from '../../../../shared/store'
import { storeNeeds } from '../../../../shared/store-plan'

export const agentsCount = (n: number): string => L(`${n} agente${n === 1 ? '' : 's'}`, `${n} agent${n === 1 ? '' : 's'}`)
export const routinesCount = (n: number): string => L(`${n} rotina${n === 1 ? '' : 's'}`, `${n} routine${n === 1 ? '' : 's'}`)
export const routinesOf = (agents: readonly StoreAgent[]): number => agents.reduce((n, a) => n + a.routines.length, 0)

// "os quatro", as a person would say it; a number past ten.
const WORDS_PT = ['dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez']
const WORDS_EN = ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
export const countWord = (n: number): string => (n >= 2 && n <= 10 ? L(WORDS_PT[n - 2]!, WORDS_EN[n - 2]!) : String(n))

export const lowerFirst = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1)

// What an agent works with, for its card: the services it needs, or the web when it needs none.
export const worksWith = (a: StoreAgent): string => {
  const services = storeNeeds([a]).map((n) => STORE_SERVICES[n.service].name())
  return services.length ? services.join(', ') : a.web !== false ? 'Web' : ''
}

// The one shown large above its kind's grid: the first that says so, else the first there is.
export const featuredOf = (items: readonly StoreItem[]): StoreItem | undefined => items.find((i) => i.featured) ?? items[0]

// The team an agent's item says it also comes in, when the store has it.
export const teamOf = (item: StoreItem): StoreItem | undefined => (item.kind === 'agent' && item.team ? STORE.find((i) => i.id === item.team && i.kind === 'team') : undefined)

// The first request to try, as it goes in the message box: "@duda, quais notas…".
export const firstTask = (agents: readonly { agent: StoreAgent; handle: string }[]): string => {
  const first = agents.find((a) => a.agent.tasks.length)
  return first ? `@${first.handle}, ${first.agent.tasks[0]!()}` : ''
}
