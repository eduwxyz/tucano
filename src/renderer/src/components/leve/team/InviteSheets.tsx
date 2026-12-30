// Chamar alguém, in Leve with a team: the sheet that makes an invite (whom for, what they do, the role, what
// they see) and then the invite ready to send (its message, on WhatsApp, by e-mail or copied); and the sheet
// before the very first invite, which says what changes when a Tucano that was one person's gets a second one.
// useInviteFlow strings them together for Início and Pessoas.
import { accountEmail } from '../../../../../shared/account-email'
import { useState, type ReactNode } from 'react'
import { L } from '../../../../../shared/lang'
import { EVERYTHING } from '../../../../../shared/access'
import type { Invite, PersonAccess } from '../../../../../shared/types'
import { accountEnabled, amOwner, createInvite, inviteLink, openExternal, toast, useStore, windowless } from '../../../store'
import { Icon, type IconName } from '../../ui'
import { message as errorText } from '../../Invite'
import { startWithTuca } from '../Home'
import { Sheet, inviteLine, roleLine, roleWords } from './bits'
import { AccessPicker } from './PeopleAccess'
import { tidyAccess } from './people-data'
import { inviteSubject, inviteText, mailtoUrl, whatsappUrl } from '../../../invite-share'

// An invite ready to send: its link (shown this once: the engine keeps only what proves it), whom it is for,
// and what it says in a line.
export type Ready = { link: string; name?: string; summary: string }

// Chamar alguém, from wherever it starts: before the very first invite on a server (or always, on a computer
// alone) the sheet that says what changes; then the invite; then the invite ready to send. `show` opens an
// invite ready to send from elsewhere (another link, inviting back). `invites`: as useInvites reads them.
export function useInviteFlow(invites: Invite[] | null): { call: () => void; show: (r: Ready) => void; sheets: ReactNode } {
  const alone = useStore((s) => s.people.length <= 1)
  const server = windowless()
  const [sheet, setSheet] = useState<'first' | 'invite' | null>(null)
  const [ready, setReady] = useState<Ready | null>(null)
  // A team only exists on a server: on a computer alone the first sheet explains it, and ends there. On a
  // server it comes once, before the very first invite (the engine sets what was mine aside when that one is made).
  const call = (): void => setSheet(alone && (!server || !invites?.length) ? 'first' : 'invite')
  const sheets = (
    <>
      {sheet === 'first' && <FirstInviteSheet server={server} onClose={() => setSheet(null)} onContinue={() => setSheet('invite')} />}
      {sheet === 'invite' && <InviteSheet onClose={() => setSheet(null)} onMade={(r) => (setSheet(null), setReady(r))} />}
      {ready && <InviteReady {...ready} onClose={() => setReady(null)} />}
    </>
  )
  return { call, show: setReady, sheets }
}

// The invite: whom for, what they do, the role (the owner picks), and what they see, folded into "Tudo" with
// Mudar. `onMade`: it exists now, ready to send.
export function InviteSheet({ onClose, onMade }: { onClose: () => void; onMade: (r: Ready) => void }): ReactNode {
  const owner = useStore(amOwner)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const required = accountEnabled()
  const missing = required && !accountEmail(email)
  const [about, setAbout] = useState('')
  const [role, setRole] = useState<'member' | 'admin'>('member')
  const [access, setAccess] = useState<PersonAccess>(EVERYTHING)
  const [choosing, setChoosing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const make = (): void => {
    if (busy || missing) return
    setBusy(true)
    setError('')
    const sees = tidyAccess(access)
    const cut = role === 'member' && sees.mode === 'picked'
    const who = name.trim()
    createInvite({ role, ...(required ? { email: email.trim() } : {}), about: about.trim(), name: who, ...(cut ? { access: sees } : {}) })
      .then((r) => onMade({ link: inviteLink(r.code), ...(who ? { name: who } : {}), summary: inviteLine(role, about, cut) }))
      .catch((e: unknown) => (setError(errorText(e)), setBusy(false)))
  }
  return (
    <Sheet title={L('ui.leve.team.inviteSheets.inviteSomeone')} onClose={onClose} wide form={make}>
      <div className="lvt-pfields">
        {required && (
          <label className="lv-field">
            <span className="field__label">{L('ui.invite.email')}</span>
            <input autoFocus type="email" required value={email} maxLength={254} onChange={(e) => (setEmail(e.target.value), setError(''))} />
            <small className="hint">{L('ui.account.invite')}</small>
          </label>
        )}
        <div className="lvt-pfields__row">
          <label className="lv-field">
            <span>{L('ui.leve.team.inviteSheets.name')}</span>
            <input autoFocus={!required} value={name} maxLength={60} placeholder={L('ui.leve.team.inviteSheets.eGJulia')} onChange={(e) => (setName(e.target.value), setError(''))} />
          </label>
          <label className="lv-field">
            <span>{L('ui.leve.team.inviteSheets.whatTheyDo')}</span>
            <input value={about} maxLength={200} placeholder={L('ui.leve.team.inviteSheets.financeSalesSupport')} onChange={(e) => setAbout(e.target.value)} />
          </label>
        </div>
        <span className="lvt-psees__note">{L('ui.leve.team.inviteSheets.teamReadsThisToKnowWhoThey')}</span>
      </div>

      <div className="lvt-group">
        <span className="lvt-group__label">{L('ui.leve.team.inviteSheets.role')}</span>
        {owner ? (
          <div className="lvt-proles lvt-proles--row" role="radiogroup" aria-label={L('ui.leve.team.inviteSheets.role')}>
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

      {role === 'admin' ? (
        <div className="lvt-group lvt-psees-fold">
          <span className="lvt-group__label">{L('ui.leve.team.inviteSheets.whatThePersonSees')}</span>
          <span className="lvt-plocked">{L('ui.leve.team.inviteSheets.whoeverLooksAfterTucanoAlways')}</span>
        </div>
      ) : choosing ? (
        <div className="lvt-group lvt-psees-fold">
          <span className="lvt-group__label">{L('ui.leve.team.inviteSheets.whatThePersonSees')}</span>
          <AccessPicker value={access} onChange={setAccess} label={L('ui.leve.team.inviteSheets.whatThePersonSees')} />
        </div>
      ) : (
        <div className="lvt-psees-fold lvt-psees-fold--row">
          <span className="lvt-psees-fold__text">
            <span className="lvt-group__label">{L('ui.leve.team.inviteSheets.whatThePersonSees')}</span>
            <span>{L('ui.leve.team.inviteSheets.everythingEveryAreaAndColleague')}</span>
          </span>
          <button type="button" className="lv-link lvt-psees-fold__change" onClick={() => setChoosing(true)}>
            {L('ui.leve.team.inviteSheets.change')}
          </button>
        </div>
      )}

      {error && <p className="lv-field__bad">{error}</p>}
      <div className="lv-sheet__actions">
        <button type="button" className="lv-btn lv-btn--tall" onClick={onClose}>
          {L('ui.leve.team.inviteSheets.notNow')}
        </button>
        <button type="submit" className="lv-btn lv-btn--go lv-btn--tall" disabled={busy || missing}>
          {L('ui.leve.team.inviteSheets.makeTheInvite')}
        </button>
      </div>
    </Sheet>
  )
}

// "Agora é só mandar pra Júlia": the invite's message, written to the person and open to changes, sent on
// WhatsApp, by e-mail or copied; or just the link. The link shows this once; Pessoas makes another.
export function InviteReady({ link, name, summary, onClose }: Ready & { onClose: () => void }): ReactNode {
  const team = useStore((s) => s.settings.workspaceLabel?.trim() ?? '')
  const [text, setText] = useState(() => inviteText({ link, ...(name ? { name } : {}), team, leve: true }))
  const [copied, setCopied] = useState(false)
  const copy = (what: string, done: () => void): void => void navigator.clipboard.writeText(what).then(done, () => toast(L('ui.leve.team.inviteSheets.iCouldntCopySelectTheLink')))
  return (
    <Sheet title={L('ui.leve.team.inviteSheets.nowJustSendIt', { name: name ?? '', hasName: !!name })} lead={summary} onClose={onClose} wide>
      <label className="lvt-pmsg">
        <span className="sr-only">{L('ui.leve.team.inviteSheets.theMessage')}</span>
        <textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <div className="lvt-pshare">
        <button type="button" className="lv-btn lv-btn--tall" onClick={() => openExternal(whatsappUrl(text))}>
          <Icon name="bubble" size={15} /> {L('ui.leve.team.inviteSheets.whatsapp')}
        </button>
        <button type="button" className="lv-btn lv-btn--tall" onClick={() => openExternal(mailtoUrl(inviteSubject(team), text))}>
          <Icon name="mail" size={15} /> {L('ui.leve.team.inviteSheets.email')}
        </button>
        <button type="button" className="lv-btn lv-btn--go lv-btn--tall" onClick={() => copy(text, () => (setCopied(true), setTimeout(() => setCopied(false), 1600)))}>
          <Icon name={copied ? 'check' : 'copy'} size={15} /> {copied ? L('ui.leve.team.inviteSheets.copied') : L('ui.leve.team.inviteSheets.copy')}
        </button>
      </div>
      <p className="lvt-sheet__hint lvt-pready__note">
        {L('ui.leve.team.inviteSheets.goodFor7DaysUntilTheyJoin', { name: name ?? '', hasName: !!name })} <strong>{L('ui.leve.team.inviteSheets.makeAnotherLink')}</strong>
        {L('ui.leve.team.inviteSheets.ifThisOneGetsLost')}
      </p>
      <div className="lv-sheet__actions lvt-pready__foot">
        <button type="button" className="lv-link lvt-pready__link" onClick={() => copy(link, () => toast(L('ui.leve.team.inviteSheets.linkCopied')))}>
          <Icon name="link" size={13} /> {L('ui.leve.team.inviteSheets.copyJustTheLink')}
        </button>
        <button type="button" className="lv-btn lv-btn--tall" onClick={onClose}>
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
