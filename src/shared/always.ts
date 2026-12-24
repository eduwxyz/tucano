// "Aprovar e sempre permitir": what a card's button saves, and whether there is anything to save. The core
// saves with it and every client offers the button by it, so none is offered that would be ignored.
import { ACTION_KINDS, COMPUTADOR, kindLabel, shellActions, type ActionKind } from './actions'
import { neverAllowedForGood, runnerRules } from './classify'
import { isRunner } from './composio'
import { L } from './lang'
import { ACCESS_REQUEST, CONNECT_ACCOUNT, type Approval } from './types'
import { COFRE } from './vault'

type Asked = Pick<Approval, 'connectorId' | 'tool' | 'args' | 'highRisk' | 'account'>

// A command on the agent's computer, or on one lent to the server.
export const isCommand = (a: Pick<Approval, 'connectorId' | 'tool'>): boolean => a.connectorId === COMPUTADOR || a.tool === 'node_bash'

// A command is never allowed for good itself, only the kind of action in it, on that computer:
// "computador:publish", beside the connectors' "<connector>:<tool>".
export const commandRule = (connectorId: string, kind: ActionKind): string => `${connectorId}:${kind}`
export const commandsAllowed = (connectorId: string, rules: readonly string[] | undefined): ActionKind[] => ACTION_KINDS.filter((k) => k !== 'delete' && !!rules?.includes(commandRule(connectorId, k)))

// How the agent's page names a rule of a command: the kind of action, and this computer (one lent is a connector
// with a name of its own). Undefined: a connector tool's, named by its words.
export const kindOfRule = (tool: string): string | undefined => ((ACTION_KINDS as readonly string[]).includes(tool) ? kindLabel(tool as ActionKind) : undefined)
export const computerOfRule = (connectorId: string): string | undefined => (connectorId === COMPUTADOR ? L('shared.always.computer') : undefined)

// What asks each time by design: the browser and the apps (each click is its own), a key, an access, an account.
const EACH_TIME_IN = new Set(['navegador', 'apps', COFRE, 'github', 'whatsapp']) // WhatsApp's is the number's: whatsappAlways
const EACH_TIME = new Set([ACCESS_REQUEST, CONNECT_ACCOUNT, 'open_pr'])

// The rules "always allow" saves on the agent; none when this can't be allowed for good.
export function alwaysRules(a: Asked, runner = isRunner(a.tool)): string[] {
  if (a.highRisk || a.account || EACH_TIME_IN.has(a.connectorId) || EACH_TIME.has(a.tool)) return []
  if (isCommand(a)) {
    const kinds = shellActions(String(a.args['command'] ?? ''))
    return kinds.includes('delete') ? [] : kinds.map((k) => commandRule(a.connectorId, k))
  }
  if (runner) return runnerRules(a.connectorId, a.tool, a.args) ?? []
  return neverAllowedForGood(a.tool) ? [] : [`${a.connectorId}:${a.tool}`]
}

// "Always send in this conversation" is for a plain send. A correction, anything marked high risk and a template
// opening a conversation on the official API (which always asks) are decided one by one.
export const whatsappAlways = (a: Pick<Approval, 'connectorId' | 'tool' | 'args' | 'highRisk'>): boolean =>
  a.connectorId === 'whatsapp' && a.tool === 'whatsapp_send' && !a.highRisk && !(a.args['first_contact'] === true && a.args['template'] !== undefined)

export const canAlways = (a: Asked): boolean => alwaysRules(a).length > 0 || whatsappAlways(a)
