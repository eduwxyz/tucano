// What an approval asks, as Leve says it: the app's own words for its special actions (a key, a
// command, a click), else the service's action in plain Portuguese ("Apagar a tarefa"), else the tool's words.
import { lang } from '../../../../shared/lang'
import type { Approval } from '../../../../shared/types'
import { approvalWhat } from '../Pages'
import { plainTool } from './leve-data'

export function leveWhat(a: Approval): string {
  const said = approvalWhat(a)
  const tool = a.tool.replace(/^mcp__[^_]+__/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_\-.]+/g, ' ').trim().toLowerCase()
  return said.toLowerCase() === tool ? (plainTool(a.tool, lang()) ?? said) : said
}

// The verb alone, lower case ("apagar"), for the buttons: Pode apagar, Não apagar.
export function verbOf(a: Approval): string | undefined {
  const said = leveWhat(a)
  const verb = plainTool(a.tool, lang())?.split(' ')[0]
  return verb && said.startsWith(verb) ? verb.toLowerCase() : undefined
}
