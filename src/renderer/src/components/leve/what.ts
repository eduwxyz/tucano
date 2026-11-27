// What an approval asks, as Leve says it: the app's own words for its special actions (a key, a
// command, a click), else the service's action in plain Portuguese ("Apagar a tarefa"), else the tool's words.
import { lang } from '../../../../shared/lang'
import type { Approval } from '../../../../shared/types'
import { approvalWhat } from '../Pages'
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
  const known = kits.map((k) => LINKS[k]).filter(Boolean)
  if (known.length === 1) return pt ? known[0]![0] : known[0]![1]
  return pt ? 'Ligar uma conta' : 'Connect an account'
}

export function leveWhat(a: Approval): string {
  const link = linkWords(a)
  if (link) return link
  const said = approvalWhat(a)
  const tool = a.tool.replace(/^mcp__[^_]+__/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_\-.]+/g, ' ').trim().toLowerCase()
  return said.toLowerCase() === tool ? (plainTool(a.tool, lang()) ?? said) : said
}

// The verb alone, lower case ("apagar"), for the buttons: Pode apagar, Não apagar.
export function verbOf(a: Approval): string | undefined {
  if (linkWords(a)) return lang() === 'pt' ? 'ligar' : 'connect'
  const said = leveWhat(a)
  const verb = plainTool(a.tool, lang())?.split(' ')[0]
  return verb && said.startsWith(verb) ? verb.toLowerCase() : undefined
}
