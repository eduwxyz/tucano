import type { Agent, Conversation } from './Models'

export type RequestTarget =
  | { kind: 'agent'; agent: Agent }
  | { kind: 'channel'; channel: Conversation }
  | { kind: 'invalid'; handle: string }
  | { kind: 'assistant' }

export function resolveTarget(text: string, selected: string | null, team: Agent[], channels: Conversation[]): RequestTarget {
  const trimmed = text.trim()
  if (trimmed.startsWith('@')) {
    const handle = trimmed
      .slice(1)
      .split(/[\s,:;!?]/)[0]
      .toLowerCase()
    const matches = team.filter((a) => a.handle.toLowerCase() === handle || a.name.toLowerCase() === handle)
    if (!handle || matches.length !== 1) return { kind: 'invalid', handle }
    return { kind: 'agent', agent: matches[0] }
  }
  if (selected) {
    const agent = team.find((a) => '@' + a.id === selected)
    if (agent) return { kind: 'agent', agent }
    const channel = channels.find((c) => '#' + c.id === selected)
    if (channel) return { kind: 'channel', channel }
    return { kind: 'invalid', handle: selected }
  }
  if (team.length === 1) return { kind: 'agent', agent: team[0] }
  const channel = channels.find((c) => ['geral', 'general'].includes(c.name.toLowerCase())) ?? channels[0]
  if (channel) return { kind: 'channel', channel }
  return team[0] ? { kind: 'agent', agent: team[0] } : { kind: 'assistant' }
}
