// Slack bots for agents, what an approval card shows for each Slack bot tool: sending a message
// (optionally inside a thread) or adding a reaction.
import type { ReactNode } from 'react'
import { L } from '../../../shared/lang'
import type { Approval } from '../../../shared/types'

type Args = Record<string, unknown>

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : '')
const rec = (v: unknown): Args | undefined => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Args) : undefined)

export function SlackBotTitle({ approval, agent }: { approval: Approval; agent: string }): ReactNode {
  const a = rec(approval.args) ?? {}
  const bot = str(a['bot'])
  const where = bot ? ` (${bot})` : ''
  const channel = str(a['channel'])
  const target = channel ? <strong>{channel}</strong> : null

  if (approval.tool === 'slack_react') {
    return (
      <>
        {agent} {L('ui.slackBotApproval.wantsToReact')} {target ? <>{L('ui.slackBotApproval.in')} {target}</> : L('ui.slackBotApproval.onSlack')}
        {where}
      </>
    )
  }

  if (approval.tool === 'slack_send') {
    const inThread = !!str(a['thread_ts'])
    return (
      <>
        {agent} {inThread ? L('ui.slackBotApproval.wantsToReplyInThread') : L('ui.slackBotApproval.wantsToSend')}{' '}
        {target ? <>{L('ui.slackBotApproval.in')} {target}</> : L('ui.slackBotApproval.onSlack')}
        {where}
      </>
    )
  }

  return (
    <>
      {agent} {L('ui.slackBotApproval.wantsToActOnSlack')}
      {target ? <> {L('ui.slackBotApproval.in')} {target}</> : null}
      {where}
    </>
  )
}

function Plain(): ReactNode {
  return <p className="muted small wa-plain">{L('ui.slackBotApproval.couldNotShowDetails')}</p>
}

function SendBody({ a }: { a: Args }): ReactNode {
  const text = str(a['text'])
  const threadTs = str(a['thread_ts'])
  const threadText = str(a['thread_text'])
  if (!text) return <Plain />
  return (
    <div className="wa-send">
      {threadTs && (
        <div className="wa-quote">
          <span className="wa-quote__label">{L('ui.slackBotApproval.inThread')}</span>
          <span className="wa-quote__text">{threadText || threadTs}</span>
        </div>
      )}
      <div className="wa-bubble">{text}</div>
    </div>
  )
}

function ReactBody({ a }: { a: Args }): ReactNode {
  const emoji = str(a['emoji'])
  const about = str(a['message_text'])
  return (
    <div className="wa-send wa-edit">
      {about && <div className="wa-bubble wa-bubble--old">{about}</div>}
      <span className="wa-edit__label">{emoji ? L('ui.slackBotApproval.reactionEmoji', { emoji }) : L('ui.slackBotApproval.reaction')}</span>
    </div>
  )
}

export function SlackBotBody({ approval }: { approval: Approval }): ReactNode {
  const a = rec(approval.args) ?? {}
  if (approval.tool === 'slack_react') return <ReactBody a={a} />
  if (approval.tool === 'slack_send') return <SendBody a={a} />
  return <Plain />
}
