// A new invite: role, what they do, and what they will see; then the link to send.
import { useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { EVERYTHING } from '../../../shared/access'
import { createInvite, inviteLink, roleLabel, toast, type PersonAccess } from '../store'
import { Card, Field } from './Pages'
import { AccessChoice } from './PersonAccess'
import { Icon } from './ui'

export const message = (e: unknown): string => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))

export function CopyLink({ link }: { link: string }): ReactNode {
  const [copied, setCopied] = useState(false)
  const copy = (): void =>
    void navigator.clipboard.writeText(link).then(
      () => (setCopied(true), setTimeout(() => setCopied(false), 1600)),
      () => toast(L('ui.invite.iCouldntCopySelectTheLink'))
    )
  return (
    <div className="row invite-link">
      <input className="grow mono" readOnly value={link} onFocus={(e) => e.target.select()} aria-label={L('ui.invite.inviteLink')} />
      <button className="btn btn--sm" onClick={copy}>
        <Icon name={copied ? 'check' : 'copy'} size={14} /> {copied ? L('ui.invite.copied') : L('ui.invite.copyLink')}
      </button>
    </div>
  )
}

export function InviteCard({ onClose, owner }: { onClose: () => void; owner: boolean }): ReactNode {
  const [role, setRoleChoice] = useState<'member' | 'admin'>('member')
  const [about, setAbout] = useState('')
  const [access, setAccess] = useState<PersonAccess>(EVERYTHING)
  const [link, setLink] = useState('')
  const [error, setError] = useState('')
  const make = (): void =>
    void createInvite({ role, about: about.trim(), ...(role === 'member' && access.mode === 'picked' ? { access } : {}) }).then(
      (r) => setLink(inviteLink(r.code)),
      (e: unknown) => setError(message(e))
    )
  return (
    <Card title={L('ui.invite.inviteSomeone')} lead={L('ui.invite.linkWorksOnceAndExpiresIn')}>
      <div className="grid2">
        <Field label={L('ui.invite.role')} hint={role === 'admin' ? L('ui.invite.adminsHandleAgentsConnectors') : L('ui.invite.membersChatCreateChannels')}>
          <select value={role} disabled={!!link} onChange={(e) => setRoleChoice(e.target.value as 'member' | 'admin')}>
            <option value="member">{roleLabel('member')}</option>
            {owner && <option value="admin">{roleLabel('admin')}</option>}
          </select>
        </Field>
        <Field label={L('ui.invite.whatTheyDo')} hint={L('ui.invite.soTheAgentsKnowWhoTheyTalk')}>
          <input value={about} disabled={!!link} maxLength={200} placeholder={L('ui.invite.eGHandlesFinance')} onChange={(e) => setAbout(e.target.value)} />
        </Field>
      </div>
      {!link && (
        <Field group label={L('ui.invite.whatTheySee')}>
          {role === 'admin' ? <p className="muted small">{L('ui.invite.adminsAlwaysSeeEverything')}</p> : <AccessChoice value={access} onChange={setAccess} />}
        </Field>
      )}
      {link ? (
        <Field label={L('ui.invite.inviteLink')} hint={L('ui.invite.shareThisLinkBeforeClosing')}>
          <CopyLink link={link} />
        </Field>
      ) : null}
      {error && <p className="note note--error">{error}</p>}
      <div className="row row--end">
        <button className="btn btn--ghost btn--sm" onClick={onClose}>
          {link ? L('ui.invite.close') : L('ui.invite.cancel')}
        </button>
        {!link && (
          <button className="btn btn--primary btn--sm" onClick={make}>
            {L('ui.invite.createInvite')}
          </button>
        )}
      </div>
    </Card>
  )
}
