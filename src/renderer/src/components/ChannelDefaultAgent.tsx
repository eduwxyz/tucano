import type { ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { eligibleChannelDefault, type Conversation } from '../../../shared/types'
import { useStore } from '../store'
import { Select } from './Select'

// Shared by the channel settings in Completo and Leve. Keep an unavailable choice clearable
// without showing its id, or silently changing it on an unrelated edit.
export function ChannelDefaultAgent({ conv, value, onChange }: { conv: Conversation; value?: string | null; onChange: (value: string | null) => void }): ReactNode {
  const agents = useStore((s) => s.agents.filter((agent) => eligibleChannelDefault(conv, agent)))
  const selected = value === undefined ? conv.defaultAgentId : value
  if (!agents.length && !conv.defaultAgentId) return null
  return (
    <Select
      id="channel-default-agent"
      label={L('ui.dialogs.defaultAgent')}
      hint={L('ui.dialogs.defaultAgentHint')}
      placeholder={L('ui.dialogs.defaultAgentUnavailable')}
      value={!selected ? '' : agents.some((a) => a.id === selected) ? selected : null}
      options={[{ value: '', label: L('ui.dialogs.noDefaultAgent') }, ...agents.map((a) => ({ value: a.id, label: `${a.name} (@${a.handle})` }))]}
      onChange={(id) => onChange(id || null)}
    />
  )
}
