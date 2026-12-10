// WhatsApp for agents, what an approval card says for each WhatsApp tool: a send (text, answer to a
// message, file, poll), a correction of a sent message and a reaction.
// `args` come from the core, but an old approval or another version may have other shapes: every
// field is read defensively and a card that can't be understood falls back to a plain sentence.
import type { ReactNode } from 'react'
import { L } from '../../../shared/lang'
import type { Approval } from '../../../shared/types'
import { Icon } from './ui'

type Args = Record<string, unknown>

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : '')
const rec = (v: unknown): Args | undefined => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Args) : undefined)
const strings = (v: unknown): string[] => (Array.isArray(v) ? v : []).map(str).filter(Boolean)

// "Always send in this conversation" is for a plain send. A correction, anything marked high risk and a template
// opening a conversation on the official API (which always asks) are decided one by one.
export function whatsappCanAlways(a: Approval): boolean {
  const args = rec(a.args)
  return a.tool === 'whatsapp_send' && !a.highRisk && !(args?.['first_contact'] === true && args?.['template'] !== undefined)
}

// ---------- the title ----------

export function WhatsAppTitle({ approval, agent }: { approval: Approval; agent: string }): ReactNode {
  const a = rec(approval.args) ?? {}
  const number = str(a['number'])
  const where = number ? ` (${number})` : ''
  const chat = str(a['chat'])
  const who = chat ? <strong>{chat}</strong> : null

  if (approval.tool === 'whatsapp_edit') {
    return (
      <>
        {agent} {L('ui.whatsAppApproval.wantsToCorrectAMessage')} {who ? <>{L('ui.whatsAppApproval.in')} {who}</> : L('ui.whatsAppApproval.onWhatsapp')}
        {where}
      </>
    )
  }

  if (approval.tool === 'whatsapp_react') {
    return (
      <>
        {agent} {L('ui.whatsAppApproval.wantsToReactToAMessage')} {who ? <>{L('ui.whatsAppApproval.in')} {who}</> : L('ui.whatsAppApproval.onWhatsapp')}
        {where}
      </>
    )
  }

  if (approval.tool === 'whatsapp_send') {
    const kind = rec(a['poll']) ? 'poll' : rec(a['file']) ? 'file' : rec(a['reply_to']) ? 'reply' : 'text'
    const target = (words: ReactNode, noTarget: string): ReactNode =>
      who ? (
        <>
          {words} {who}
          {where}
        </>
      ) : (
        noTarget
      )
    return (
      <>
        {agent}{' '}
        {kind === 'poll'
          ? target(L('ui.whatsAppApproval.wantsToSendAPollOnWhatsapp'), L('ui.whatsAppApproval.wantsToSendAPollOnWhatsapp2'))
          : kind === 'file'
            ? target(L('ui.whatsAppApproval.wantsToSendAFileOnWhatsapp'), L('ui.whatsAppApproval.wantsToSendAFileOnWhatsapp2'))
            : kind === 'reply'
              ? target(L('ui.whatsAppApproval.wantsToAnswerAMessageOnWhatsapp'), L('ui.whatsAppApproval.wantsToAnswerAMessageOnWhatsapp2'))
              : target(L('ui.whatsAppApproval.wantsToSendOnWhatsappTo'), L('ui.whatsAppApproval.wantsToSendAMessageOnWhatsapp'))}
      </>
    )
  }

  return (
    <>
      {agent} {L('ui.whatsAppApproval.wantsToDoSomethingOnWhatsapp')}
      {who ? <> {L('ui.whatsAppApproval.in')} {who}</> : null}
      {where}
    </>
  )
}

// ---------- the body ----------

function Plain(): ReactNode {
  return <p className="muted small wa-plain">{L('ui.whatsAppApproval.iCouldntShowTheDetailsHere')}</p>
}

function SendBody({ a }: { a: Args }): ReactNode {
  const text = str(a['text'])
  const first = a['first_contact'] === true
  const quote = str(rec(a['reply_to'])?.['text'])
  const replying = rec(a['reply_to']) !== undefined
  const file = rec(a['file'])
  const fileName = str(file?.['name'])
  const poll = rec(a['poll'])
  const question = str(poll?.['question'])
  const options = strings(poll?.['options'])
  const template = rec(a['template'])
  const templateName = str(template?.['name'])
  // A template's parts, as the contact will read them (an older approval has only its filled text).
  const header = str(template?.['header'])
  const footer = str(template?.['footer'])
  const buttons = strings(template?.['buttons'])
  const templateBody = str(template?.['body'])
  const parts = templateName && templateBody ? { header, body: templateBody, footer, buttons } : undefined
  const hasBody = Boolean(text || file || poll || parts)
  return (
    <div className="wa-send">
      {templateName && (
        <p className="wa-send__first">
          <span className="tag">{L('ui.whatsAppApproval.metaTemplate')}</span>
          <span className="muted small mono">{templateName}{str(template?.['language']) ? ` · ${str(template?.['language'])}` : ''}</span>
        </p>
      )}
      {first && (
        <p className="wa-send__first">
          <span className="tag tag--warn">{L('ui.whatsAppApproval.firstContact')}</span>
          <span className="muted small">{L('ui.whatsAppApproval.thisPersonHasNeverWritten')}</span>
        </p>
      )}
      {replying && (
        <div className="wa-quote">
          <span className="wa-quote__label">{L('ui.whatsAppApproval.answering')}</span>
          <span className="wa-quote__text">{quote || L('ui.whatsAppApproval.messageInTheConversation')}</span>
        </div>
      )}
      {hasBody ? (
        <div className="wa-bubble">
          {poll ? (
            <>
              <span className="wa-poll__label"><Icon name="chart" size={13} />{poll['multiple'] === true ? L('ui.whatsAppApproval.pollSeveralAnswers') : L('ui.whatsAppApproval.pollOneAnswer')}</span>
              <strong className="wa-poll__q">{question || L('ui.whatsAppApproval.pollWithoutAQuestion')}</strong>
              {options.length > 0 && (
                <ul className="wa-poll__opts">
                  {options.map((o, i) => (
                    <li key={i}>{o}</li>
                  ))}
                </ul>
              )}
            </>
          ) : parts ? (
            <>
              {parts.header && <strong className="wa-send__part">{parts.header}</strong>}
              <span className="wa-send__part">{parts.body}</span>
              {parts.footer && <span className="wa-send__part muted small">{parts.footer}</span>}
              {parts.buttons.length > 0 && (
                <span className="wa-send__part row wa-wrap">
                  {parts.buttons.map((b, i) => (
                    <span className="tag" key={i}>{b}</span>
                  ))}
                </span>
              )}
            </>
          ) : (
            <>
              {file && (
                <span className="wa-file">
                  <Icon name="clip" size={14} />
                  <span className="wa-file__name">{fileName || L('ui.whatsAppApproval.file')}</span>
                </span>
              )}
              {text}
            </>
          )}
        </div>
      ) : (
        <Plain />
      )}
    </div>
  )
}

function EditBody({ a }: { a: Args }): ReactNode {
  const before = str(a['old_text'])
  const after = str(a['text'])
  if (!after) return <Plain />
  return (
    <div className="wa-send wa-edit">
      {before && (
        <>
          <span className="wa-edit__label">{L('ui.whatsAppApproval.itSaid')}</span>
          <div className="wa-bubble wa-bubble--old">{before}</div>
        </>
      )}
      <span className="wa-edit__label">{L('ui.whatsAppApproval.itWillSay')}</span>
      <div className="wa-bubble">{after}</div>
    </div>
  )
}

function ReactBody({ a }: { a: Args }): ReactNode {
  const emoji = str(a['emoji'])
  const about = str(a['message_text'])
  return (
    <div className="wa-send wa-edit">
      {about && <div className="wa-bubble wa-bubble--old">{about}</div>}
      <span className="wa-edit__label">{emoji ? L('ui.whatsAppApproval.reactionEmoji', { emoji }) : L('ui.whatsAppApproval.takesTheReactionBack')}</span>
    </div>
  )
}

export function WhatsAppBody({ approval }: { approval: Approval }): ReactNode {
  const a = rec(approval.args) ?? {}
  if (approval.tool === 'whatsapp_edit') return <EditBody a={a} />
  if (approval.tool === 'whatsapp_react') return <ReactBody a={a} />
  if (approval.tool === 'whatsapp_send') return <SendBody a={a} />
  return <Plain />
}
