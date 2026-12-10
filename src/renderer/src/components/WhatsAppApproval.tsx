// WhatsApp for agents, what an approval card says for each WhatsApp tool: a send (text, answer to a
// message, file, poll, template), a correction of a sent message, and a group change.
// `args` come from the core, but an old approval or another version may have other shapes: every
// field is read defensively and a card that can't be understood falls back to a plain sentence.
import type { ReactNode } from 'react'
import { L } from '../../../shared/lang'
import type { Approval } from '../../../shared/types'
import { Icon } from './ui'

type Args = Record<string, unknown>

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : '')
const rec = (v: unknown): Args | undefined => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Args) : undefined)
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const strings = (v: unknown): string[] => list(v).map(str).filter(Boolean)

// "Always send in this conversation" only makes sense for a plain send to someone who already wrote.
// A correction, a group change, a first contact and anything marked high risk are decided one by one.
export function whatsappCanAlways(a: Approval): boolean {
  return a.tool === 'whatsapp_enviar' && rec(a.args)?.['primeiro_contato'] !== true && !a.highRisk
}

type Person = { name: string; phone: string }

// The people of a group change. A phone is shown only when the id really is one: other ids are
// internal and would look like a random number.
function peopleOf(v: unknown): Person[] {
  return list(v).flatMap((p): Person[] => {
    const o = rec(p)
    const raw = typeof p === 'string' ? p : str(o?.['id'])
    const digits = /^\d{6,15}(@s\.whatsapp\.net)?$/.test(raw) ? raw.replace(/\D/g, '') : ''
    const name = str(o?.['nome'])
    if (!name && !digits) return []
    return [{ name: name && name !== digits ? name : '', phone: digits ? `+${digits}` : '' }]
  })
}

const countText = (n: number): string => (n === 1 ? L('ui.whatsAppApproval.n1Person') : L('ui.whatsAppApproval.nPeople', { n }))

// ---------- the title ----------

export function WhatsAppTitle({ approval, agent }: { approval: Approval; agent: string }): ReactNode {
  const a = rec(approval.args) ?? {}
  const number = str(a['numero'])
  const where = number ? ` (${number})` : ''
  const chat = str(a['conversa'])
  const who = chat ? <strong>{chat}</strong> : null

  if (approval.tool === 'whatsapp_corrigir') {
    return (
      <>
        {agent} {L('ui.whatsAppApproval.wantsToCorrectAMessage')} {who ? <>{L('ui.whatsAppApproval.in')} {who}</> : L('ui.whatsAppApproval.onWhatsapp')}
        {where}
      </>
    )
  }

  if (approval.tool === 'whatsapp_grupo') {
    const action = str(a['acao'])
    const group = str(a['grupo'])
    const name = str(a['nome'])
    const count = peopleOf(a['pessoas']).length
    const groupTag = group ? <strong>{group}</strong> : L('ui.whatsAppApproval.group')
    let sentence: ReactNode
    if (action === 'criar') sentence = name ? <>{L('ui.whatsAppApproval.wantsToCreateTheGroup')} <strong>{name}</strong></> : L('ui.whatsAppApproval.wantsToCreateAGroup')
    else if (action === 'adicionar') sentence = <>{count ? L('ui.whatsAppApproval.wantsToAddCounttextTo', { countText: countText(count) }) : L('ui.whatsAppApproval.wantsToAddPeopleTo')} {groupTag}</>
    else if (action === 'remover') sentence = <>{count ? L('ui.whatsAppApproval.wantsToRemoveCounttextFrom', { countText: countText(count) }) : L('ui.whatsAppApproval.wantsToRemovePeopleFrom')} {groupTag}</>
    else if (action === 'convite') sentence = <>{L('ui.whatsAppApproval.wantsToMakeTheInviteLink')} {groupTag}</>
    else sentence = L('ui.whatsAppApproval.wantsToChangeAGroupOnWhatsapp')
    return (
      <>
        {agent} {sentence}
        {where}
      </>
    )
  }

  if (approval.tool === 'whatsapp_enviar') {
    const kind = rec(a['enquete']) ? 'poll' : rec(a['arquivo']) ? 'file' : rec(a['responder_a']) ? 'reply' : 'text'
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
  const text = str(a['texto'])
  const model = rec(a['modelo'])
  const values = strings(model?.['variaveis']).join(', ')
  const first = a['primeiro_contato'] === true
  const quote = str(rec(a['responder_a'])?.['texto'])
  const replying = rec(a['responder_a']) !== undefined
  const file = rec(a['arquivo'])
  const fileName = str(file?.['nome'])
  const poll = rec(a['enquete'])
  const question = str(poll?.['pergunta'])
  const options = strings(poll?.['opcoes'])
  const mentions = strings(a['mencionar'])
  const hasBody = Boolean(text || model || file || poll)
  return (
    <div className="wa-send">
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
          {model ? (
            <>
              <strong>{L('ui.whatsAppApproval.templateMessage')} “{str(model['nome'])}”</strong>
              {values && <div>{values}</div>}
            </>
          ) : poll ? (
            <>
              <span className="wa-poll__label"><Icon name="chart" size={13} />{poll['multipla'] === true ? L('ui.whatsAppApproval.pollSeveralAnswers') : L('ui.whatsAppApproval.pollOneAnswer')}</span>
              <strong className="wa-poll__q">{question || L('ui.whatsAppApproval.pollWithoutAQuestion')}</strong>
              {options.length > 0 && (
                <ul className="wa-poll__opts">
                  {options.map((o, i) => (
                    <li key={i}>{o}</li>
                  ))}
                </ul>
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
      {mentions.length > 0 && (
        <p className="wa-mentions">
          <span className="muted small">{L('ui.whatsAppApproval.tags')}</span>
          {mentions.map((m, i) => (
            <span className="tag" key={i}>@{m.replace(/^@/, '')}</span>
          ))}
        </p>
      )}
    </div>
  )
}

function EditBody({ a }: { a: Args }): ReactNode {
  const before = str(a['texto_antigo'])
  const after = str(a['texto'])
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

function GroupBody({ a }: { a: Args }): ReactNode {
  const action = str(a['acao'])
  const people = peopleOf(a['pessoas'])
  const name = str(a['nome'])
  if (!['criar', 'adicionar', 'remover', 'convite'].includes(action)) return <Plain />
  return (
    <div className="wa-send wa-group">
      {action === 'criar' && name && <p className="wa-group__line"><span className="muted small">{L('ui.whatsAppApproval.groupName')}</span> <strong>{name}</strong></p>}
      {action === 'convite' && <p className="muted small wa-group__line">{L('ui.whatsAppApproval.anyoneWhoGetsTheLinkCanJoin')}</p>}
      {action !== 'convite' && people.length > 0 && (
        <>
          <span className="wa-edit__label">{action === 'remover' ? L('ui.whatsAppApproval.whoLeaves') : action === 'adicionar' ? L('ui.whatsAppApproval.whoJoins') : L('ui.whatsAppApproval.whoIsIn')}</span>
          <ul className="wa-people">
            {people.map((p, i) => (
              <li key={i}>
                <span className="wa-people__name">{p.name || p.phone}</span>
                {p.name && p.phone && <span className="muted small">{p.phone}</span>}
              </li>
            ))}
          </ul>
        </>
      )}
      {action !== 'convite' && people.length === 0 && action !== 'criar' && <Plain />}
    </div>
  )
}

export function WhatsAppBody({ approval }: { approval: Approval }): ReactNode {
  const a = rec(approval.args) ?? {}
  if (approval.tool === 'whatsapp_corrigir') return <EditBody a={a} />
  if (approval.tool === 'whatsapp_grupo') return <GroupBody a={a} />
  if (approval.tool === 'whatsapp_enviar') return <SendBody a={a} />
  return <Plain />
}
