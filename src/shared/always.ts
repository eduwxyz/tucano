// "Aprovar e sempre permitir": what a card's button saves, and whether there is anything to save. The core
// saves with it and every client offers the button by it, so none is offered that would be ignored.
import { ACTION_KINDS, COMPUTADOR, kindLabel, policyOf, shellActions, toolActions, verdict, type ActionKind } from './actions'
import { neverAllowedForGood, runnerRules } from './classify'
import { isRunner } from './composio'
import { L } from './lang'
import { ACCESS_REQUEST, CONNECT_ACCOUNT, CONNECT_SERVICE, type Agent, type Approval, type ConnectorTool, type Settings } from './types'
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
export const kindOfRule = (tool: string): string | undefined => tool.startsWith(CAPTCHA_RULE) ? L('shared.always.captchaOf', { site: tool.slice(CAPTCHA_RULE.length) }) : ((ACTION_KINDS as readonly string[]).includes(tool) ? kindLabel(tool as ActionKind) : undefined)
// The captchas of a site in the agent's browser, allowed for good: "navegador:captcha/example.com".
const CAPTCHA_RULE = 'captcha/'
export const captchaRule = (site: string): string => `navegador:${CAPTCHA_RULE}${site}`
export const captchaAsked = (a: Pick<Approval, 'connectorId' | 'args'>): string | undefined => (a.connectorId === 'navegador' && typeof a.args['captcha'] === 'string' && a.args['captcha'] ? a.args['captcha'] : undefined)

export const computerOfRule = (connectorId: string): string | undefined => (connectorId === COMPUTADOR ? L('shared.always.computer') : connectorId === 'navegador' ? L('shared.always.browser') : undefined)

// What asks each time by design: the browser and the apps (each click is its own), a key, an access, an account.
const EACH_TIME_IN = new Set(['navegador', 'apps', COFRE, 'github', 'whatsapp']) // WhatsApp's is the number's: whatsappAlways
const EACH_TIME = new Set([ACCESS_REQUEST, CONNECT_ACCOUNT, CONNECT_SERVICE, 'open_pr'])

// The rules "always allow" saves on the agent; none when this can't be allowed for good.
export function alwaysRules(a: Asked, runner = isRunner(a.tool)): string[] {
  const captcha = captchaAsked(a)
  if (captcha && !a.account && !a.highRisk) return [captchaRule(captcha)]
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

// Whether a connector's tool waits for an ok when whoever looks after the agent asks for it, with nothing from
// outside read yet: what the agent's page counts, by the same verdict its calls get (src/core/runs.ts).
export function toolAsks(t: Pick<ConnectorTool, 'name' | 'cls' | 'highRisk'>, connectorId: string, agent: Pick<Agent, 'autonomy' | 'actionRules' | 'outsideGuard' | 'autoApprove' | 'askFirst'>, settings: Pick<Settings, 'autonomy' | 'actionRules' | 'outsideGuard'>): boolean {
  if (t.cls === 'read') return false
  const alwaysAllowed = !t.highRisk && !neverAllowedForGood(t.name) && !!agent.autoApprove?.includes(`${connectorId}:${t.name}`)
  const v = verdict({ cls: t.cls, kinds: toolActions(t.name), p: policyOf(agent, settings), highRisk: t.highRisk, alwaysAllowed })
  return v.run ? !alwaysAllowed && !!agent.askFirst?.includes(connectorId) : !v.off
}
