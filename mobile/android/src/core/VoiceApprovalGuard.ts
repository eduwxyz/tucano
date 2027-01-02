export type VoiceRiskLevel = 'low' | 'medium' | 'highRisk'

export type VoiceConfirmationRequirement = 'previewAndTap' | 'holdToApprove' | 'holdAndBiometric'

export interface VoiceActionRequest {
  toolName?: string | null
  actionSummary?: string
  serverClass?: string | null
  serverHighRisk?: boolean
  approvalHash?: string | null
  originatedByVoice?: boolean
  alwaysRequested?: boolean
}

export interface VoiceApprovalDecision {
  risk: VoiceRiskLevel
  confirmation: VoiceConfirmationRequirement
  allowVoiceAutoApprove: boolean
  allowAlways: boolean
  requiresApprovalHash: boolean
  hasValidApprovalHash: boolean
  canProceed: boolean
  matchedSignals: string[]
}

const HIGH_RISK_TOOLS = new Set([
  'composio_remote_bash_tool',
  'composio_remote_workbench',
  'composio_proxy_execute',
  'node_approved',
  'node_bash',
  'shell',
  'exec',
  'eval',
])

const HIGH_RISK_WORDS = new Set([
  'delete', 'destroy', 'drop', 'revoke', 'purge', 'wipe', 'rm',
  'force_push', 'push', 'merge', 'deploy',
  'pay', 'transfer', 'charge', 'refund', 'wire', 'pix',
  'pagar', 'pagamento', 'transferir', 'excluir', 'deletar', 'apagar', 'destruir', 'revogar',
  'publicar_producao',
])

const READ_WORDS = new Set([
  'get', 'list', 'search', 'read', 'find', 'fetch', 'query', 'describe', 'show', 'view', 'count', 'lookup', 'retrieve',
  'listar', 'buscar', 'ler', 'ver', 'mostrar', 'pesquisar', 'consultar',
])

const OUTBOUND_WORDS = new Set([
  'send', 'publish', 'post', 'email', 'reply', 'forward', 'invite', 'share', 'comment', 'message', 'remove',
  'enviar', 'publicar', 'postar', 'compartilhar', 'convidar', 'encaminhar', 'responder', 'remover',
])

const DIRECT_OUTBOUND_WORDS = new Set(['send', 'publish', 'remove', 'enviar', 'publicar', 'remover'])

const MAKE_WORDS = new Set([
  'create', 'add', 'new', 'write', 'compose', 'submit', 'make', 'save',
  'criar', 'adicionar', 'escrever', 'salvar', 'novo',
])

const OTHER_VERBS = new Set(
  (
    'update set edit modify patch put insert upsert upload download move mark label unlabel assign unassign ' +
    'rename archive unarchive close open reopen star unstar pin unpin react resolve complete toggle enable ' +
    'disable apply attach detach link unlink copy duplicate import export sync generate summarize translate ' +
    'format convert parse schedule cancel start stop run execute restore trash untrash mute unmute block ' +
    'unblock watch unwatch subscribe unsubscribe approve reject lock unlock join leave install uninstall ' +
    'render validate check test preview draft unshare rascunho'
  ).split(' '),
)

const PREPOSITIONS = new Set([
  'to', 'for', 'on', 'in', 'into', 'from', 'with', 'by', 'of', 'at', 'as', 'via', 'para', 'com', 'em', 'no', 'na',
])

const OUTBOUND_THINGS: Record<string, string> = {
  replies: 'reply',
  posts: 'post',
  invites: 'invite',
  invitation: 'invite',
  invitations: 'invite',
  comments: 'comment',
  emails: 'email',
  messages: 'message',
}

const APPROVAL_HASH_RE = /^[a-fA-F0-9]{16,128}$/

function tokenize(input: string): string[] {
  if (!input) return []
  return input
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
}

function bigrams(tokens: string[]): string[] {
  const out: string[] = []
  for (let i = 0; i + 1 < tokens.length; i++) {
    out.push(`${tokens[i]}_${tokens[i + 1]}`)
  }
  return out
}

function outboundSignals(tokens: string[]): string[] {
  const direct = tokens.filter((t) => DIRECT_OUTBOUND_WORDS.has(t))
  if (direct.length > 0) return direct

  if (tokens.includes('draft') || tokens.includes('rascunho')) return []

  const idx = tokens.findIndex(
    (t) => READ_WORDS.has(t) || OUTBOUND_WORDS.has(t) || MAKE_WORDS.has(t) || OTHER_VERBS.has(t),
  )
  if (idx < 0) return []
  const verb = tokens[idx]!
  if (OUTBOUND_WORDS.has(verb)) {
    return tokens.slice(idx + 1).some((t) => READ_WORDS.has(t)) ? [] : [verb]
  }
  if (MAKE_WORDS.has(verb)) {
    const span = tokens.slice(idx + 1)
    const end = span.findIndex((t) => PREPOSITIONS.has(t))
    const slice = end < 0 ? span : span.slice(0, end)
    if (slice.length > 0) {
      const rawMade = slice[slice.length - 1]!
      const made = Object.prototype.hasOwnProperty.call(OUTBOUND_THINGS, rawMade)
        ? OUTBOUND_THINGS[rawMade]!
        : rawMade
      if (OUTBOUND_WORDS.has(made)) return [made]
    }
  }
  return []
}

/**
 * Security guard aligned with `src/shared/classify.ts` and `src/core/policy.ts`.
 * Voice is intent only: it never auto-approves actions and never grants "always allow".
 */
export const VoiceApprovalGuard = {
  allowVoiceAutoApprove: false as const,
  allowAlwaysFlagForVoice: false as const,

  isValidApprovalHash(hash: string | null | undefined): boolean {
    return typeof hash === 'string' && APPROVAL_HASH_RE.test(hash)
  },

  evaluate(req: VoiceActionRequest): VoiceApprovalDecision {
    const signals = new Set<string>()
    const normalizedTool = (req.toolName ?? '').trim()
    const lowerTool = normalizedTool.toLowerCase()
    const toolParts = lowerTool.split(/[:/]/).filter(Boolean)
    const baseTool = toolParts[toolParts.length - 1] ?? lowerTool
    const normalizedServerClass = (req.serverClass ?? '').trim().toLowerCase()
    const serverHighRisk = req.serverHighRisk === true
    const originatedByVoice = req.originatedByVoice !== false

    const toolTokens = tokenize(normalizedTool)
    const summaryTokens = tokenize(req.actionSummary ?? '')
    const allTokens = [...toolTokens, ...summaryTokens]
    const allBigrams = [...bigrams(toolTokens), ...bigrams(summaryTokens)]

    let isHighRisk = false
    if (serverHighRisk) {
      isHighRisk = true
      signals.add('server:highRisk')
    }
    if (baseTool && (HIGH_RISK_TOOLS.has(lowerTool) || HIGH_RISK_TOOLS.has(baseTool))) {
      isHighRisk = true
      signals.add(`tool:${baseTool}`)
    }
    for (const w of allTokens) {
      if (HIGH_RISK_WORDS.has(w)) {
        isHighRisk = true
        signals.add(`signal:${w}`)
      }
    }
    for (const bg of allBigrams) {
      if (HIGH_RISK_WORDS.has(bg)) {
        isHighRisk = true
        signals.add(`signal:${bg}`)
      }
    }

    let isMedium = false
    if (!isHighRisk) {
      if (normalizedServerClass === 'sensitive') {
        isMedium = true
        signals.add('server:sensitive')
      }
      if (toolTokens.length > 0) {
        for (const s of outboundSignals(toolTokens)) {
          isMedium = true
          signals.add(`signal:${s}`)
        }
      }
      if (summaryTokens.length > 0) {
        for (const s of outboundSignals(summaryTokens)) {
          isMedium = true
          signals.add(`signal:${s}`)
        }
      }
    }

    const risk: VoiceRiskLevel = isHighRisk ? 'highRisk' : isMedium ? 'medium' : 'low'
    const confirmation: VoiceConfirmationRequirement =
      risk === 'highRisk' ? 'holdAndBiometric' : risk === 'medium' ? 'holdToApprove' : 'previewAndTap'

    const requiresApprovalHash =
      (normalizedTool.length > 0 && risk !== 'low') ||
      normalizedServerClass === 'sensitive' ||
      serverHighRisk

    const hasValidApprovalHash = requiresApprovalHash
      ? VoiceApprovalGuard.isValidApprovalHash(req.approvalHash)
      : req.approvalHash == null || req.approvalHash === ''
        ? true
        : VoiceApprovalGuard.isValidApprovalHash(req.approvalHash)

    const canProceed = !requiresApprovalHash || hasValidApprovalHash
    const allowAlways = !originatedByVoice && risk !== 'highRisk'

    return {
      risk,
      confirmation,
      allowVoiceAutoApprove: false,
      allowAlways,
      requiresApprovalHash,
      hasValidApprovalHash,
      canProceed,
      matchedSignals: [...signals].sort(),
    }
  },
}
