// What an approval asks, as Leve says it: the app's own words for its special actions (a key, a
// command, a click), else the service's action in plain Portuguese ("Apagar a tarefa"), else the tool's words.
import { lang } from '../../../../shared/lang'
import { CONNECT_ACCOUNT, type Approval } from '../../../../shared/types'
import { approvalWhat } from '../Pages'
import { innerActions, isRunner } from '../../../../shared/composio'
import { toolActions, type ActionKind } from '../../../../shared/actions'
import { COFRE } from '../../../../shared/vault'
import { ownValue } from '../../../../shared/own-value'
import { plainTool } from './leve-data'

// What signing in through Composio links, by the app's name: "Ligar o Gmail".
const LINKS: Record<string, [string, string]> = {
  gmail: ['Ligar o Gmail', 'Connect Gmail'],
  googlecalendar: ['Ligar a Agenda do Google', 'Connect Google Calendar'],
  googledrive: ['Ligar o Google Drive', 'Connect Google Drive'],
  googledocs: ['Ligar o Google Docs', 'Connect Google Docs'],
  googlesheets: ['Ligar o Google Planilhas', 'Connect Google Sheets']
}
function linkWords(a: Approval): string | undefined {
  if (a.tool !== 'COMPOSIO_MANAGE_CONNECTIONS') return undefined
  const kits = Array.isArray(a.args['toolkits']) ? (a.args['toolkits'] as unknown[]).map((k) => String((k as { name?: unknown } | null)?.name ?? k).toLowerCase()) : []
  const pt = lang() === 'pt'
  const tr = lang() === 'tr'
  const known = kits.map((k) => ownValue(LINKS, k)).filter(Boolean)
  if (known.length === 1) return pt ? known[0]![0] : tr ? `${known[0]![1].replace('Connect ', '')} hesabını bağla` : known[0]![1]
  return pt ? 'Ligar uma conta' : tr ? 'Bir hesap bağla' : 'Connect an account'
}

// A service by the name the person knows it by, from its connector's: "Google", "Microsoft", else its own.
export const leveService = (connectorName: string): string => (/composio|google|gmail/i.test(connectorName) ? 'Google' : /outlook|microsoft/i.test(connectorName) ? 'Microsoft' : connectorName)
// The reader's own account on a service, as each sentence needs it: "seu Google" ('your'), "o seu Google" ('the'),
// "do seu Google" ('of': "precisa do seu Google") and "o meu Google" ('my', on the buttons). "A Microsoft" is the one feminine.
export function ownService(name: string, form: 'your' | 'the' | 'of' | 'my'): string {
  if (lang() === 'tr') return name
  if (lang() !== 'pt') return form === 'my' ? `my ${name}` : `your ${name}`
  const f = name === 'Microsoft'
  const words = { your: f ? 'sua' : 'seu', the: f ? 'a sua' : 'o seu', of: f ? 'da sua' : 'do seu', my: f ? 'a minha' : 'o meu' }
  return `${words[form]} ${name}`
}

// A colleague asking the person to connect their own account (request_account): linked on its own card, never with a yes.
export const asksAccount = (a: Pick<Approval, 'tool'>): boolean => a.tool === CONNECT_ACCOUNT
function accountWords(a: Approval): string | undefined {
  if (!asksAccount(a)) return undefined
  if (lang() === 'tr') return `${leveService(a.connectorName)} hesabını bağla`
  return `${lang() === 'pt' ? 'Ligar' : 'Connect'} ${ownService(leveService(a.connectorName), 'the')}`
}

// A colleague asking for a service (request_access): which one, by the name the person knows, and for what.
function accessWords(a: Approval): string | undefined {
  if (a.tool !== 'request_access') return undefined
  const name = leveService(a.connectorName)
  const pt = lang() === 'pt'
  if (lang() === 'tr') return `${name} kullan: ${a.args['level'] === 'read_write' ? 'okuma ve değiştirme' : 'okuma'}`
  return a.args['level'] === 'read_write' ? (pt ? `Usar o ${name}, pra ler e mudar` : `Use ${name}, to read and change`) : pt ? `Usar o ${name}, pra ler` : `Use ${name}, to read`
}

// What a Composio runner runs, by its first action's words: "Enviar o e-mail", not "Composio multi execute tool".
function runnerWords(a: Approval): string | undefined {
  if (!isRunner(a.tool)) return undefined
  const first = innerActions(a.tool, a.args)?.find((x) => x.kind === 'tool')
  return first && first.kind === 'tool' ? plainTool(first.slug, lang()) : undefined
}

export function leveWhat(a: Approval): string {
  const link = linkWords(a) ?? accountWords(a) ?? accessWords(a) ?? runnerWords(a)
  if (link) return link
  const said = approvalWhat(a)
  const tool = a.tool.replace(/^mcp__[^_]+__/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_\-.]+/g, ' ').trim().toLowerCase()
  return said.toLowerCase() === tool ? (plainTool(a.tool, lang()) ?? said) : said
}

// The verb alone, lower case ("apagar"), for the buttons: Pode apagar, Não apagar.
export function verbOf(a: Approval): string | undefined {
  if (linkWords(a) || asksAccount(a)) return lang() === 'pt' ? 'ligar' : lang() === 'tr' ? 'bağlama' : 'connect'
  if (accessWords(a)) return lang() === 'pt' ? 'usar' : lang() === 'tr' ? 'kullanma' : 'use'
  const run = runnerWords(a)
  if (run) return run.split(' ')[0]!.toLowerCase()
  const said = leveWhat(a)
  const verb = plainTool(a.tool, lang())?.split(' ')[0]
  return verb && said.startsWith(verb) ? verb.toLowerCase() : undefined
}

// What a call carries, as Leve reads it: a Composio runner's first action's own arguments (the e-mail's
// recipient, subject and text), not the runner's notes (session_id and the like).
export function leveArgs(a: Approval): Record<string, unknown> {
  // A colleague asking for a service: the title already says which one and what for ("pra ler e mudar").
  if (a.tool === 'request_access' || asksAccount(a)) return {}
  if (!isRunner(a.tool)) return a.args
  const tools = a.args['tools']
  const first = Array.isArray(tools) ? (tools[0] as Record<string, unknown> | undefined) : undefined
  const inner = first?.['arguments'] ?? a.args['arguments']
  return inner && typeof inner === 'object' && !Array.isArray(inner) ? (inner as Record<string, unknown>) : {}
}

// The app a call goes to, by the name the person knows: "Gmail", "Google Agenda"; else the connector's.
const APPS: Record<string, string> = { gmail: 'Gmail', googlecalendar: 'Google Agenda', googledrive: 'Google Drive', googledocs: 'Google Docs', googlesheets: 'Google Planilhas', outlook: 'Outlook' }
export function leveApp(a: Approval): string {
  const first = isRunner(a.tool) ? innerActions(a.tool, a.args)?.find((x) => x.kind === 'tool') : undefined
  const kit = first && first.kind === 'tool' ? first.slug.split('_')[0]!.toLowerCase() : ''
  const app = ownValue(APPS, kit)
  if (app) return app
  return /composio/i.test(a.connectorName) ? 'Google' : a.connectorName
}

// What has no way back once done, in any language: paying, sending, deleting, publishing (by the action's own
// kind), or what the core holds as high risk. It never gets a one-click ok: its page shows what will be done.
const FINAL: readonly ActionKind[] = ['pay', 'send', 'delete', 'publish']
export function noWayBack(a: Approval): boolean {
  if (a.highRisk) return true
  const first = isRunner(a.tool) ? innerActions(a.tool, a.args)?.find((x) => x.kind === 'tool') : undefined
  const name = first && first.kind === 'tool' ? first.slug : a.tool
  return toolActions(name).some((k) => FINAL.includes(k))
}

// A key or a login a colleague asks for: given on its own card (the Cofre's), never with a yes.
export const asksKey = (a: Pick<Approval, 'connectorId'>): boolean => a.connectorId === COFRE
