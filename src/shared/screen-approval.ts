// An approval the balloon of Tucano on screen can take (src/renderer/src/ask/): an ordinary call of a
// connector, said whole. What the app shows in a card of its own (a command, a click, a key, an access, a
// call marked high risk, one on someone's account) or can't be said in plain lines is decided in Tucano.
import { COMPUTADOR } from './actions'
import { isRunner } from './composio'
import { toolWords } from './tool-words'
import { ACCESS_REQUEST, CONNECT_ACCOUNT, CONNECT_SERVICE, type Approval, type ScreenApproval } from './types'
import { COFRE } from './vault'

const OWN_CARD = new Set([COFRE, COMPUTADOR, 'apps', 'navegador', 'whatsapp'])
const LONG = 90 // a value longer than this is read as a text, not as a line

export function screenApproval(a: Approval): ScreenApproval | undefined {
  if (a.state !== 'pending' || a.highRisk || a.account) return undefined
  if (OWN_CARD.has(a.connectorId) || [ACCESS_REQUEST, CONNECT_ACCOUNT, CONNECT_SERVICE, 'node_bash'].includes(a.tool) || isRunner(a.tool)) return undefined
  const lines: ScreenApproval['lines'] = []
  const texts: ScreenApproval['texts'] = []
  for (const [k, v] of Object.entries(a.args)) {
    if (v === undefined || v === null || v === '') continue
    const plain = typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : Array.isArray(v) && v.every((x) => typeof x === 'string' || typeof x === 'number') ? v.join(', ') : undefined
    // A nested value would be approved unread.
    if (plain === undefined) return undefined
    if (plain.length > LONG || plain.includes('\n')) texts.push({ label: toolWords(k), value: plain })
    else lines.push({ label: toolWords(k), value: plain })
  }
  if (lines.length > 6 || texts.length > 2) return undefined
  return { id: a.id, action: toolWords(a.tool), connector: a.connectorName, ...(a.why?.trim() ? { why: a.why.trim() } : {}), lines, texts }
}
