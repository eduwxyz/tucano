// Chamar alguém, in Leve with a team: the sheet that makes an invite (what the person does, the role, what
// they see) and then shows its link, once; and the sheet before the very first invite, which says what
// changes when a Tucano that was one person's gets a second one.
import { useState, type ReactNode } from 'react'
import { L } from '../../../../../shared/lang'
import { EVERYTHING } from '../../../../../shared/access'
import type { PersonAccess } from '../../../../../shared/types'
import { amOwner, createInvite, inviteLink, openExternal, toast, useStore } from '../../../store'
import { Icon, type IconName } from '../../ui'
import { message as errorText } from '../../Invite'
import { startWithTuca } from '../Home'
import { Sheet, roleLine, roleWords } from './bits'
import { AccessPicker } from './PeopleAccess'
import { tidyAccess } from './people-data'
import { inviteSubject, inviteText, mailtoUrl } from '../../../invite-share'

// Two steps: the invite, then its link. `onMade`: an invite exists now (the page lists it).
export function InviteSheet({ onClose, onMade }: { onClose: () => void; onMade: () => void }): ReactNode {
  const owner = useStore(amOwner)
  const [about, setAbout] = useState('')
  const [role, setRole] = useState<'member' | 'admin'>('member')
  const [access, setAccess] = useState<PersonAccess>(EVERYTHING)
  const [made, setMade] = useState<{ link: string; summary: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const make = (): void => {
    if (busy) return
    setBusy(true)
    setError('')
    const sees = tidyAccess(access)
    const cut = role === 'member' && sees.mode === 'picked'
    createInvite({ role, about: about.trim(), ...(cut ? { access: sees } : {}) })
      .then((r) => {
        const what = about.trim() || L('ui.leve.team.inviteSheets.noJobSaid')
        setMade({ link: inviteLink(r.code), summary: `${what} · ${roleWords(role)} · ${cut ? L('ui.leve.team.inviteSheets.seesOnlyWhatYouPicked') : L('ui.leve.team.inviteSheets.seesEverything')}` })
        onMade()
      })
      .catch((e: unknown) => setError(errorText(e)))
      .finally(() => setBusy(false))
  }
  if (made) return <InviteReady link={made.link} summary={made.summary} onClose={onClose} />
  return (
    <Sheet title={L('ui.leve.team.inviteSheets.inviteSomeone')} lead={L('ui.leve.team.inviteSheets.youMakeAnInviteAndSendIt')} onClose={onClose} wide form={make}>
      <label className="lv-field">
        <span>{L('ui.leve.team.inviteSheets.whatThePersonDoes')}</span>
        <input autoFocus value={about} maxLength={200} placeholder={L('ui.leve.team.inviteSheets.financeSalesSupport')} onChange={(e) => setAbout(e.target.value)} />
        <span>{L('ui.leve.team.inviteSheets.teamReadsThisToKnowWhoThey')}</span>
      </label>

      <div className="lvt-group">
        <span className="lvt-group__label">{L('ui.leve.team.inviteSheets.role')}</span>
        {owner ? (
          <div className="lvt-proles" role="radiogroup" aria-label={L('ui.leve.team.inviteSheets.role')}>
            {(['member', 'admin'] as const).map((r) => (
              <button key={r} type="button" role="radio" aria-checked={role === r} className={`lvt-prole ${role === r ? 'is-on' : ''}`} onClick={() => setRole(r)}>
                <strong>{roleWords(r)}</strong>
                <span>{roleLine(r)}</span>
              </button>
            ))}
          </div>
        ) : (
          <span className="lvt-psees__note">
            <strong>{roleWords('member')}.</strong> {roleLine('member')} {L('ui.leve.team.inviteSheets.onlyTheTucanosOwnerInvites')}
          </span>
        )}
      </div>

      <div className="lvt-group">
        <span className="lvt-group__label">{L('ui.leve.team.inviteSheets.whatThePersonSees')}</span>
        {role === 'member' ? (
          <AccessPicker value={access} onChange={setAccess} label={L('ui.leve.team.inviteSheets.whatThePersonSees')} />
        ) : (
          <span className="lvt-plocked">{L('ui.leve.team.inviteSheets.whoeverLooksAfterTucanoAlways')}</span>
        )}
      </div>

      {error && <p className="lv-field__bad">{error}</p>}
      <div className="lv-sheet__actions">
        <button type="button" className="lv-btn lv-btn--tall" onClick={onClose}>
          {L('ui.leve.team.inviteSheets.notNow')}
        </button>
        <button type="submit" className="lv-btn lv-btn--go lv-btn--tall" disabled={busy}>
          {L('ui.leve.team.inviteSheets.makeTheInvite')}
        </button>
      </div>
    </Sheet>
  )
}

// "O convite está pronto": the link, shown this once (the engine keeps only what proves it, not the link).
export function InviteReady({ link, summary, onClose }: { link: string; summary: string; onClose: () => void }): ReactNode {
  const place = useStore((s) => s.settings.workspaceLabel ?? '')
  const [copied, setCopied] = useState(false)
  const copy = (): void =>
    void navigator.clipboard.writeText(link).then(
      () => (setCopied(true), setTimeout(() => setCopied(false), 1600)),
      () => toast(L('ui.leve.team.inviteSheets.iCouldntCopySelectTheLink'))
    )
  return (
    <Sheet title={L('ui.leve.team.inviteSheets.inviteIsReady')} onClose={onClose} wide>
      <p className="lvt-pready">
        <span className="lvt-pready__check" aria-hidden>
          <Icon name="check" size={15} />
        </span>
        {summary}
      </p>
      <div className="lvt-plink">
        <input readOnly value={link} aria-label={L('ui.leve.team.inviteSheets.inviteLink')} onFocus={(e) => e.target.select()} />
        <button type="button" onClick={copy}>
          <Icon name={copied ? 'check' : 'copy'} size={15} /> {copied ? L('ui.leve.team.inviteSheets.copied') : L('ui.leve.team.inviteSheets.copy')}
        </button>
      </div>
      <p className="lvt-sheet__lead">{L('ui.leve.team.inviteSheets.itWorksOnceFor7DaysThePerson')}</p>
      <p className="lvt-sheet__hint">{L('ui.leve.team.inviteSheets.copyItNowTheLinkIsntShown')}</p>
      <div className="lv-sheet__actions">
        <button type="button" className="lv-btn lv-btn--tall" onClick={() => openExternal(mailtoUrl(inviteSubject(place), inviteText({ link, team: place, leve: true })))}>
          <Icon name="mail" size={15} /> {L('ui.leve.team.inviteSheets.sendByEMail')}
        </button>
        <button type="button" className="lv-btn lv-btn--go lv-btn--tall" onClick={onClose}>
          {L('ui.leve.team.inviteSheets.done')}
        </button>
      </div>
    </Sheet>
  )
}

function Point({ icon, tone, title, children }: { icon: IconName; tone: 'good' | 'blue' | 'go'; title: string; children: ReactNode }): ReactNode {
  return (
    <div className="lvt-point">
      <span className={`lvt-point__icon lvt-point__icon--${tone}`} aria-hidden>
        <Icon name={icon} size={17} />
      </span>
      <span className="lvt-point__text">
        <strong>{title}</strong>
        {children}
      </span>
    </div>
  )
}

// "Antes de chamar a primeira pessoa". `server`: this Tucano is on a server, so a team can exist here;
// on a computer alone it can't, and the sheet says so and ends there.
export function FirstInviteSheet({ server, onClose, onContinue }: { server: boolean; onClose: () => void; onContinue: () => void }): ReactNode {
  return (
    <Sheet
      title={L('ui.leve.team.inviteSheets.beforeInvitingTheFirstPerson')}
      lead={server ? L('ui.leve.team.inviteSheets.soFarThisTucanoWasYoursAlone') : L('ui.leve.team.inviteSheets.soFarThisTucanoWasYoursAlone2')}
      onClose={onClose}
      wide
      id="lvt-first-invite"
    >
      <div className="lvt-points">
        <Point icon="lock" tone="good" title={L('ui.leve.team.inviteSheets.yourConversationsStayYours')}>
          <span>{L('ui.leve.team.inviteSheets.whatYouSaidToTucaAndToEach')}</span>
        </Point>
        <Point icon="server" tone="blue" title={server ? L('ui.leve.team.inviteSheets.thisTucanoIsAlreadyOnAServer') : L('ui.leve.team.inviteSheets.teamNeedsTucanoOnAServer')}>
          <span>
            {server
              ? L('ui.leve.team.inviteSheets.teamOnlyExistsInATucanoOn')
              : L('ui.leve.team.inviteSheets.teamOnlyExistsInATucanoOn2')}
          </span>
          {!server && (
            <button type="button" className="lv-link lvt-point__link" onClick={() => (onClose(), void startWithTuca(L('ui.leve.team.inviteSheets.howDoIPutTucanoOnAServer')))}>
              {L('ui.leve.team.inviteSheets.askTucaHowToPutItOnAServer')}
            </button>
          )}
        </Point>
        {server && (
          <Point icon="book" tone="go" title={L('ui.leve.team.inviteSheets.whatTheTeamKnowsWhatCame')}>
            <span>
              {L('ui.leve.team.inviteSheets.nothingIsDeletedThePages')}
            </span>
            <span>{L('ui.leve.team.inviteSheets.forNowReleasingAPageIsIn')}</span>
          </Point>
        )}
      </div>
      <div className="lv-sheet__actions">
        {server ? (
          <>
            <button type="button" className="lv-btn lv-btn--tall" onClick={onClose}>
              {L('ui.leve.team.inviteSheets.notNow')}
            </button>
            <button type="button" className="lv-btn lv-btn--go lv-btn--tall" onClick={onContinue}>
              {L('ui.leve.team.inviteSheets.continue')}
            </button>
          </>
        ) : (
          <button type="button" className="lv-btn lv-btn--go lv-btn--tall" onClick={onClose}>
            {L('ui.leve.team.inviteSheets.gotIt')}
          </button>
        )}
      </div>
    </Sheet>
  )
}
