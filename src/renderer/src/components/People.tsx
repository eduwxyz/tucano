// The people of a Tucano with a team: the first access's name, Settings › Pessoas and
// Settings › Atividade, and the "Só um admin…" note where an action is the admins'.
import qrcode from 'qrcode-generator'
import { useEffect, useState, type ReactNode } from 'react'
import { L, locale } from '../../../shared/lang'
import {
  accountEnabled,
  amAdmin,
  amOwner,
  createInvite,
  doneNaming,
  initials,
  inviteFor,
  inviteLink,
  myDevices,
  openDialog,
  pendingInvites,
  loadActivity,
  personById,
  purgePerson,
  removedPeople,
  removeDevice,
  removePerson,
  roleLabel,
  setDelegation,
  setMyName,
  setRole,
  toast,
  useInvites,
  useStore,
  windowless,
  youPerson,
  type ActivityEntry,
  type Device,
  type Invite,
  type Person,
  type State
} from '../store'
import { useStillThere } from '../still-there'
import { accessSummary, covers, restricted } from '../../../shared/access'
import { toolWords } from './Conversation'
import { confirmDialog } from './Dialogs'
import { Modal } from './Modal'
import { Card, Field } from './Pages'
import { PersonAvatar, useMyPicture } from './PersonPicture'
import { PersonEmail } from './PersonEmail'
import { message } from './Invite'
import { cancelInvite, inviteDates, inviteSummary, renewAndShow } from './InviteFlow'
import { PersonAccessDialog } from './PersonAccess'
import { ago, Icon, MeAvatar, time } from './ui'

// Where an action is the admins', a short line says so instead of a button that fails.
export function AdminOnly({ children }: { children: ReactNode }): ReactNode {
  return (
    <p className="admin-only muted small">
      <Icon name="shield" size={13} /> {children}
    </p>
  )
}

// ---------- the first access ----------

// A server's first access: what the agents call the owner, asked once (prefilled with the settings' name).
export function NameModal(): ReactNode {
  const show = useStore((s) => s.needsName)
  const prefill = useStore((s) => s.settings.workspaceName)
  const [name, setName] = useState(prefill)
  const [error, setError] = useState('')
  if (!show) return null
  const save = (): void => {
    if (!name.trim()) return setError(L('ui.people.tellUsYourName'))
    setMyName(name.trim()).then(doneNaming, (e: unknown) => setError(message(e)))
  }
  return (
    <Modal usage="name" title={L('ui.people.whatShouldTheAgentsCallYou')} onClose={doneNaming}>
      <p className="small modal__lead">{L('ui.people.itsTheNameTheAgentsUseWith')}</p>
      <label className="field">
        <span className="field__label">{L('ui.people.yourName')}</span>
        <input autoFocus value={name} maxLength={60} onChange={(e) => (setName(e.target.value), setError(''))} onKeyDown={(e) => e.key === 'Enter' && save()} />
      </label>
      {error && <p className="note note--error">{error}</p>}
      <footer className="modal__foot">
        <span className="grow" />
        <button className="btn btn--primary btn--sm" onClick={save}>
          {L('ui.people.save')}
        </button>
      </footer>
    </Modal>
  )
}

// ---------- Settings › Pessoas ----------

const seenLine = (p: Person): string => {
  const parts: string[] = []
  if (p.seenAt) parts.push(L('ui.people.seenAgo', { ago: ago(p.seenAt) }))
  if (p.devices) parts.push(L('ui.people.devicesDevices', { devices: p.devices }))
  return parts.join(' · ')
}

// Who may change a person's role or remove them: admins manage members; only the owner manages
// admins (or makes one); no one, the owner or themselves. The same rule as the core's.
const manages = (me: Person | undefined, p: Person): boolean => !!me && p.role !== 'owner' && p.id !== me.id && (me.role === 'owner' || (me.role === 'admin' && p.role === 'member'))

const dateInput = (t: number): string => {
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function PeoplePane(): ReactNode {
  const people = useStore((s) => s.people)
  const me = useStore(youPerson)
  const admin = useStore(amAdmin)
  const owner = useStore(amOwner)
  // The company's name, when it has one: never the owner's name ("Pessoas de Eduardo" reads as one person's people).
  const team = useStore((s) => s.settings.workspaceLabel?.trim() ?? '')
  const agents = useStore((s) => s.agents.filter((a) => !a.archived && a.kind !== 'tuca'))
  const conversations = useStore((s) => s.conversations)
  const [editing, setEditing] = useState<Person | null>(null)
  const invites = useInvites()
  const [removed, setRemoved] = useState<(Person & { removedAt: number })[]>([])
  const reload = (): void => {
    if (!admin) return
    void removedPeople().then(setRemoved, () => {})
  }
  useEffect(reload, [admin, people.length])
  const now = Date.now()
  const pending = pendingInvites(invites, now)
  const ownsAgents = (p: Person): string[] => agents.filter((a) => a.owner === p.id).map((a) => a.name)

  const remove = (p: Person): void =>
    void confirmDialog({
      title: L('ui.people.removeName', { name: p.name }),
      body: removalText(p.name),
      confirm: L('ui.people.removeName2', { name: p.name }),
      danger: true
    }).then((ok) => {
      if (ok) void removePerson(p.id).then(reload, (e: unknown) => toast(message(e)))
    })

  return (
    <>
      <MeCard />

      <Card
        title={L('ui.people.peopleInThisTucano', { hasTeam: !!team, team })}
        lead={L('ui.people.whoHasAccessToThisTucano')}
        action={
          admin ? (
            <button className="btn btn--primary btn--sm" onClick={() => openDialog({ kind: 'invite' })}>
              <Icon name="plus" size={14} /> {L('ui.people.invite')}
            </button>
          ) : undefined
        }
      >
        <div className="table people-list">
          {people.map((p) => {
            const owned = ownsAgents(p)
            return (
              <div key={p.id} className="table__row person-row">
                <MeAvatar initials={initials(p.name)} picture={p.picture} size={30} />
                <div className="grow person-row__who">
                  <span>
                    <strong>{p.name}</strong>
                    {p.id === me?.id && <span className="muted"> {L('ui.people.you')}</span>}
                    {p.about && <span className="muted"> · {p.about}</span>}
                  </span>
                  {accountEnabled() && (admin || p.id === me?.id) && <PersonEmail person={p} can={manages(me, p)} />}
                  <span className="muted small">
                    {[seenLine(p), owned.length ? L('ui.people.ownsOwned', { owned: owned.join(', ') }) : '', p.delegateTo && covers(p, personById({ people }, p.delegateTo)) ? L('ui.people.coveredBy', { name: personById({ people }, p.delegateTo)?.name, hasName: personById({ people }, p.delegateTo)?.name != null }) : '']
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>
                {/* What someone else sees is for admins (and themself) to know: a member isn't told. */}
                {(admin || p.id === me?.id) && <span className={`access-chip ${restricted(p) ? '' : 'access-chip--all'}`}>{accessSummary(p, agents, conversations.filter((c) => c.kind === 'channel'))}</span>}
                {manages(me, p) && p.role === 'member' && (
                  <button className="btn btn--sm" onClick={() => setEditing(p)}>
                    {L('ui.people.editAccess')}
                  </button>
                )}
                {manages(me, p) ? (
                  <select className="person-row__role" aria-label={L('ui.people.nameSRole', { name: p.name })} value={p.role} onChange={(e) => void setRole(p.id, e.target.value as 'admin' | 'member').catch((err: unknown) => toast(message(err)))}>
                    <option value="member">{roleLabel('member')}</option>
                    {/* Only the owner makes an admin. */}
                    {(owner || p.role === 'admin') && <option value="admin">{roleLabel('admin')}</option>}
                  </select>
                ) : (
                  <span className={`tag ${p.role === 'owner' ? 'tag--agent' : ''}`}>{roleLabel(p.role)}</span>
                )}
                {manages(me, p) && (
                  <button className="btn btn--ghost btn--sm" onClick={() => remove(p)}>
                    {L('ui.people.remove')}
                  </button>
                )}
              </div>
            )
          })}
        </div>
        {!admin && <AdminOnly>{L('ui.people.onlyAnAdminInvitesChanges')}</AdminOnly>}
      </Card>

      {editing && <PersonAccessDialog key={editing.id} person={people.find((x) => x.id === editing.id) ?? editing} onClose={() => setEditing(null)} />}

      {admin && pending.length > 0 && (
        <Card title={L('ui.people.pendingInvites')}>
          <div className="table">
            {pending.map((i) => {
              const back = i.restore ? removed.find((r) => r.id === i.restore)?.name : undefined
              const who = inviteFor(i)
              const by = personById({ people }, i.createdBy)?.name
              return (
                <div key={i.id} className="table__row">
                  <span className="avatar avatar--me invite-face" style={{ width: 26, height: 26, fontSize: 26 * 0.36 }} aria-hidden>
                    {who ? initials(who) : <Icon name="user" size={13} />}
                  </span>
                  <div className="grow person-row__who">
                    <span>
                      <strong>{back ? L('ui.people.inviteForBackToComeBack', { back }) : i.name?.trim() || (i.role === 'admin' ? L('ui.people.adminInvite') : L('ui.people.memberInvite'))}</strong>
                      {accountEnabled() && i.email && <span className="muted small"> · {i.email}</span>}
                      {i.about && !back ? <span className="muted"> · {i.about}</span> : null}
                    </span>
                    <span className="muted small">{[inviteDates(i, now), by ? L('ui.people.byName', { name: by }) : ''].filter(Boolean).join(' · ')}</span>
                  </div>
                  <span className="tag">{roleLabel(i.role)}</span>
                  {canRevoke(i, me) && (
                    <>
                      <button className="btn btn--sm" onClick={() => void renewAndShow(i)}>
                        {L('ui.invite.makeAnotherLink')}
                      </button>
                      <button className="btn btn--ghost btn--sm" onClick={() => void cancelInvite(i)}>
                        {L('ui.invite.cancelInvite')}
                      </button>
                    </>
                  )}
                </div>
              )
            })}
          </div>
        </Card>
      )}

      {admin && removed.length > 0 && (
        <Card title={L('ui.people.removed')} lead={L('ui.people.dmsAndMemoriesOfWhoLeftAre')}>
          <div className="table">
            {removed.map((p) => {
              const left = Math.max(0, 30 - Math.floor((now - p.removedAt) / 86_400_000))
              return (
                <div key={p.id} className="table__row">
                  <MeAvatar initials={initials(p.name)} picture={p.picture} size={26} />
                  <div className="grow person-row__who">
                    <strong>{p.name}</strong>
                    <span className="muted small">{L('ui.people.removedAgoDeletedInLeftDays', { ago: ago(p.removedAt), left })}</span>
                  </div>
                  <InviteBack person={p} owner={owner} onDone={reload} />
                  {owner && (
                    <button
                      className="btn btn--ghost btn--sm"
                      onClick={() =>
                        void confirmDialog({
                          title: L('ui.people.deleteNameSDataNow', { name: p.name }),
                          body: L('ui.people.nameSDmsAndMemoriesGoNow', { name: p.name }),
                          confirm: L('ui.people.deleteNow'),
                          danger: true
                        }).then((ok) => {
                          if (ok) void purgePerson(p.id).then(reload, (e: unknown) => toast(message(e)))
                        })
                      }
                    >
                      {L('ui.people.deleteNow')}
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        </Card>
      )}
    </>
  )
}

// A removed person back: an invite that restores them (same DMs and memories), ready to send.
function InviteBack({ person, owner, onDone }: { person: Person; owner: boolean; onDone: () => void }): ReactNode {
  if (person.role === 'admin' && !owner) return null
  const role = person.role === 'admin' ? 'admin' : 'member'
  return (
    <button
      className="btn btn--sm"
      onClick={() =>
        void createInvite({ role, about: person.about, name: person.name, restore: person.id }).then(
          (r) => (openDialog({ kind: 'invite-ready', link: inviteLink(r.code), name: person.name, summary: inviteSummary(role, person.about, restricted(person)) }), onDone()),
          (e: unknown) => toast(message(e))
        )
      }
    >
      {L('ui.people.inviteBack')}
    </button>
  )
}

// ---------- Conectar um celular ----------

type PairCode = { code: string; link: string; browser: string; expiresAt: number }

// A server's page in a browser, not in the desktop app (which has its own way back, openLending).
export const inBrowser = (): boolean => windowless() && !window.tucano?.openLending

// From a browser to this computer's Tucano app in one click: a one-time code of my own, as the
// tucano://connect link the system hands to the app (Mac, Windows, Linux), which asks before connecting.
// Without the app installed the browser does nothing, so the way by hand is said too.
export function openInApp(): void {
  void fetch('./pair/new', { method: 'POST' })
    .then((r) => (r.ok ? (r.json() as Promise<PairCode>) : Promise.reject(new Error(String(r.status)))))
    .then((c) => {
      location.href = c.link
      toast(
        L('ui.people.openingInTheTucanoAppIfIt')
      )
    })
    .catch(() => toast(L('ui.people.iCouldntMakeTheLinkForThe')))
}

export function OpenInAppButton({ primary }: { primary?: boolean }): ReactNode {
  if (!inBrowser()) return null
  return (
    <button className={`btn btn--sm${primary ? ' btn--primary' : ''}`} onClick={openInApp}>
      <Icon name="laptop" size={13} /> {L('ui.people.openInTheTucanoApp')}
    </button>
  )
}

// The link as a QR code, drawn here: nothing about it leaves the page.
export function Qr({ text }: { text: string }): ReactNode {
  const q = qrcode(0, 'M')
  q.addData(text)
  q.make()
  return <div className="device-qr" role="img" aria-label={L('ui.people.connectionQrCode')} dangerouslySetInnerHTML={{ __html: q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }) }} />
}

// A one-time link that signs another device in as me (src/server/pair-codes.ts), and the time it has left. Each device
// gets a key of its own; removing someone ends all of theirs. `used`: one came in with it.
export function usePairCode(): { code: PairCode | null; left: number; used: boolean; error: string; make: () => Promise<void>; drop: () => void } {
  const me = useStore(youPerson)
  const [code, setCode] = useState<PairCode | null>(null)
  const [now, setNow] = useState(Date.now())
  const [error, setError] = useState('')
  const [used, setUsed] = useState(false)
  const devices = me?.devices ?? 0
  const [before, setBefore] = useState(devices)
  useEffect(() => {
    if (!code) return
    const tick = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(tick)
  }, [code])
  // A new device of mine arrived (the people event counts keys): the code was used.
  useEffect(() => {
    if (code && devices > before) (setCode(null), setUsed(true))
  }, [devices])
  const make = (): Promise<void> => {
    setError('')
    setUsed(false)
    setBefore(devices)
    return fetch('./pair/new', { method: 'POST' })
      .then((r) => (r.ok ? (r.json() as Promise<PairCode>) : Promise.reject(new Error(String(r.status)))))
      .then((c) => (setCode(c), setNow(Date.now())))
      .catch(() => setError(L('ui.people.iCouldntMakeTheCodeTryAgain')))
  }
  return { code, left: code ? Math.max(0, Math.ceil((code.expiresAt - now) / 1000)) : 0, used, error, make, drop: () => setCode(null) }
}

// On a server: the Tucano app on a phone signs in as me. Another computer has its own page (Computers.tsx Elsewhere).
export function PairPhoneCard(): ReactNode {
  const devices = useStore(youPerson)?.devices ?? 0
  const { code, left, error, make, drop } = usePairCode()
  const copy = (text: string): void =>
    void navigator.clipboard.writeText(text).then(
      () => toast(L('ui.people.copied')),
      () => toast(L('ui.people.iCouldntCopy'))
    )
  return (
    <Card
      title={L('ui.people.connectAPhone')}
      lead={L('ui.people.useTucanoOnAnIphoneWithYour')}
      action={
        !code ? (
          <button className="btn btn--primary btn--sm" onClick={() => void make()}>
            <Icon name="plus" size={14} /> {L('ui.people.makeACode')}
          </button>
        ) : undefined
      }
    >
      {code &&
        (left === 0 ? (
          <div className="row">
            <span className="small grow">{L('ui.people.thisCodeHasExpired')}</span>
            <button className="btn btn--sm btn--primary" onClick={() => void make()}>
              {L('ui.people.makeAnother')}
            </button>
          </div>
        ) : (
          <div className="device-pair">
            <Qr text={code.link} />
            <div className="device-pair__text">
              <ol className="small steps-list">
                <li>{L('ui.people.onTheIphoneOpenTheCamera')}</li>
                <li>{L('ui.people.tapOpenInTucanoAndConfirm')}</li>
              </ol>
              <p className="muted small">
                {L('ui.people.goodOnceFor')} {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}.
              </p>
              <div className="device-pair__actions">
                <button className="btn btn--sm btn--ghost" onClick={() => copy(code.link)}>
                  <Icon name="copy" size={13} /> {L('ui.people.copyTheAppLink')}
                </button>
                <button className="btn btn--sm btn--ghost" onClick={drop}>
                  {L('ui.people.cancel')}
                </button>
              </div>
            </div>
          </div>
        ))}
      {!code && devices > 0 && <MyDevices count={devices} />}
      {error && <p className="note note--error">{error}</p>}
    </Card>
  )
}

// The browsers and phones signed in as me, each one disconnectable: on a server, under Conectar um
// celular; on a desktop, the iPhones paired over the home Wi-Fi, under Seu iPhone (HomePhone.tsx).
// One that never signed in was made by something that opened a pairing link before its person did
// (a chat's preview, say). `lead`: the line above the list; `refresh`: fetch again when it changes.
export function MyDevices({ count, lead, refresh }: { count: number; lead?: string; refresh?: unknown }): ReactNode {
  const [list, setList] = useState<Device[]>([])
  const reload = (): void => void myDevices().then(setList, () => {})
  useEffect(reload, [count, refresh])
  const disconnect = (d: Device): void => {
    const go = (): void => void removeDevice(d.id).then(reload, (e: unknown) => toast(message(e)))
    if (!d.current) return go()
    void confirmDialog({
      title: L('ui.people.disconnectThisBrowser'),
      body: L('ui.people.itSignsOutOfYourAccountNow'),
      confirm: L('ui.people.disconnect'),
      danger: true
    }).then((ok) => ok && go())
  }
  return (
    <>
      <p className="muted small">{lead ?? L('ui.people.youreSignedInOnCountDevices', { count })}</p>
      {list.length > 0 && (
        <div className="table">
          {list.map((d) => (
            <div key={d.id} className="table__row">
              <div className="grow person-row__who">
                <span>
                  <strong>{d.label === 'convite' ? L('ui.people.browserFromTheInvite') : d.label}</strong>
                  {d.current && <span className="muted"> {L('ui.people.thisOne')}</span>}
                </span>
                <span className="muted small">
                  {[L('ui.people.addedAgo', { ago: ago(d.createdAt) }), d.seenAt ? L('ui.people.seenAgo', { ago: ago(d.seenAt) }) : L('ui.people.neverUsed')].join(' · ')}
                </span>
              </div>
              <button className="btn btn--ghost btn--sm" onClick={() => disconnect(d)}>
                {L('ui.people.disconnect')}
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

// My own: the name the agents call me, what I do, and who covers for me while I'm away.
function MeCard(): ReactNode {
  const me = useStore(youPerson)
  const photo = useMyPicture()
  const people = useStore((s) => s.people)
  const [name, setName] = useState(me?.name ?? '')
  const [about, setAbout] = useState(me?.about ?? '')
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const others = people.filter((p) => p.id !== me?.id && !restricted(p)) // someone restricted covers for no one (see covers)
  const left = people.some((p) => p.id !== me?.id && restricted(p))
  const covering = me?.delegateTo && covers(me, personById({ people }, me.delegateTo)) ? personById({ people }, me.delegateTo) : undefined
  const { chosen: to, pick } = useStillThere(others.map((p) => p.id))
  const [until, setUntil] = useState(dateInput(Date.now() + 7 * 86_400_000))
  useEffect(() => {
    setName(me?.name ?? '')
    setAbout(me?.about ?? '')
  }, [me?.name, me?.about])
  if (!me) return null
  const dirty = name.trim() !== me.name || about.trim() !== me.about
  const save = (): void =>
    void setMyName(name.trim(), about.trim()).then(
      () => (setSaved(true), setError(''), setTimeout(() => setSaved(false), 1600)),
      (e: unknown) => setError(message(e))
    )
  const cover = (): void => {
    const end = new Date(`${until}T23:59:59`).getTime()
    void setDelegation(to, end).catch((e: unknown) => toast(message(e)))
  }
  return (
    <Card title={L('ui.people.you2')}>
      <div className="row row--center me-photo">
        <MeAvatar initials={initials(me.name)} picture={me.picture} size={52} />
        <div className="grow">
          <strong>{L('ui.people.yourPicture')}</strong>
          <p className="muted small">{L('ui.people.showsInPlaceOfYourInitials')}</p>
        </div>
        <button className="btn btn--sm" onClick={photo.pick}>
          {me.picture ? L('ui.people.change') : L('ui.people.pickAPicture')}
        </button>
        {me.picture && (
          <button className="btn btn--sm btn--ghost" onClick={photo.clear}>
            {L('ui.people.remove2')}
          </button>
        )}
        {photo.field}
      </div>
      <div className="grid2">
        <Field label={L('ui.people.whatTheAgentsCallYou')}>
          <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={L('ui.people.whatYouDo')} hint={L('ui.people.agentsReadThisToKnowWhoThey')}>
          <input value={about} maxLength={200} placeholder={L('ui.people.eGHandlesFinance')} onChange={(e) => setAbout(e.target.value)} />
        </Field>
      </div>
      <div className="row row--end">
        {error && <span className="note note--error">{error}</span>}
        {saved && <span className="note note--ok">{L('ui.people.saved')}</span>}
        <button className="btn btn--sm" disabled={!dirty || !name.trim()} onClick={save}>
          {L('ui.people.save')}
        </button>
      </div>
      {others.length > 0 && (
        <div className="key-row">
          <Icon name="users" />
          <div className="grow">
            <strong>{L('ui.people.whoCoversForMe')}</strong>
            <p className="muted small">
              {covering
                ? L('ui.people.nameAnswersAndApprovesFor', { name: covering.name, time: time(me.delegateUntil!) })
                : L('ui.people.chooseWhoHandlesYourQuestions')}
            </p>
            {!covering && left && <p className="access-cover-hint small">{L('ui.people.onlyPeopleWhoCanSeeTheWhole')}</p>}
            {!covering && (
              <div className="row row--center cover-row">
                <select value={to} aria-label={L('ui.people.who')} onChange={(e) => pick(e.target.value)}>
                  {others.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <span className="small muted">{L('ui.people.until')}</span>
                <input type="date" value={until} min={dateInput(Date.now())} onChange={(e) => setUntil(e.target.value)} />
              </div>
            )}
          </div>
          {covering ? (
            <button className="btn btn--sm" onClick={() => void setDelegation(null).catch((e: unknown) => toast(message(e)))}>
              {L('ui.people.imBack')}
            </button>
          ) : (
            <button className="btn btn--sm" disabled={!to || !until} onClick={cover}>
              {L('ui.people.set')}
            </button>
          )}
        </div>
      )}
    </Card>
  )
}

// ---------- Settings › Atividade ----------

const KINDS = (): [string, string][] => [
  ['', L('ui.people.everything')],
  ['person', L('ui.people.people')],
  ['invite', L('ui.people.invites')],
  ['approval', L('ui.people.approvals')],
  ['agent', L('ui.people.agents')],
  ['connector', L('ui.people.connectors')],
  ['skill', 'Skills'],
  ['routine', L('ui.people.routines')],
  ['channel', L('ui.people.channels')],
  ['document', L('ui.people.documents')],
  ['proposal', L('ui.people.proposals')]
]

// What removing someone does, said before it's done. A DM's routines stay with its person (off) for
// the 30 days, like the DM; the others go to the owner (db.handOver).
export const removalText = (name: string): string =>
  L('ui.people.nameSAccessEndsNowOnEvery', { name })

// "Ana aprovou um pedido de Leo", in words, from what the log kept. Tools as the approval card says them.
// Only the owner manages admins: an admin's invite is theirs to revoke.
export const canRevoke = (invite: Pick<Invite, 'role'>, me: Pick<Person, 'role'> | undefined): boolean => !!me && (me.role === 'owner' || (me.role === 'admin' && invite.role !== 'admin'))

export function activityText(e: ActivityEntry, s: Pick<State, 'people' | 'agents'>, removed: Map<string, string>): string {
  const d = e.detail ?? {}
  const who = (id: unknown): string => (typeof id === 'string' ? (personById(s, id)?.name ?? removed.get(id) ?? L('ui.people.someone')) : L('ui.people.someone'))
  const agent = (id: unknown): string => (typeof id === 'string' ? (s.agents.find((a) => a.id === id)?.name ?? L('ui.people.agent')) : L('ui.people.agent'))
  const named = typeof d['name'] === 'string' ? (d['name'] as string) : ''
  const role = (r: unknown): string => (r === 'admin' || r === 'member' || r === 'owner' ? roleLabel(r).toLocaleLowerCase(locale()) : String(r))
  const tool = toolWords(String(d['tool'] ?? ''))
  switch (e.kind) {
    case 'person.joined':
      return L('ui.people.joinedAsRole', { role: role(d['role']) })
    case 'person.restored':
      return L('ui.people.cameBack')
    case 'person.removed':
      return L('ui.people.removedNamed', { named: named || who(e.target) })
    case 'person.role':
      return L('ui.people.changedWhoSRoleToRole', { who: who(e.target), role: role(d['to']) })
    case 'person.access':
      return L('ui.people.changedWhatWhoSees', { who: who(e.target) })
    case 'person.email':
      return L('ui.people.setWhoSEmail', { who: who(e.target) })
    case 'person.email.refused':
      return L('ui.people.saidTheEmailWasntTheirs', { who: who(d['by']) })
    case 'person.delegation':
      return d['to'] ? L('ui.people.askedWhoToCoverUntil', { who: who(d['to']), until: typeof d['until'], time: (typeof d['until'] === 'number') ? time(d['until']) : undefined }) : L('ui.people.isAnsweringForThemselves')
    case 'person.purged':
      return L('ui.people.deletedNamedSData', { named: named || who(e.target) })
    case 'invite.created':
      return d['restore'] ? L('ui.people.invitedWhoBack', { who: who(d['restore']) }) : L('ui.people.createdARoleInvite', { role: role(d['role']) })
    case 'invite.revoked':
      return L('ui.people.revokedAnInvite')
    case 'approval.decided':
      return L('ui.people.refusedAgentUsingToolInConnector', { decision: d['decision'], agent: agent(d['agentId']), tool, connector: String(d['connector'] ?? '') })
    case 'approval.always':
      return L('ui.people.allowedToolInConnectorWithout', { tool, connector: String(d['connector'] ?? '') })
    case 'proposal.forwarded':
      return L('ui.people.askedAnAdminToApplyATuca')
    case 'team.imported':
      return L('ui.people.importedATeam')
    case 'wiki.source_removed':
      return typeof d['title'] === 'string' ? L('ui.people.deletedTheSourceTitleFrom', { title: d['title'] }) : d['private'] ? L('ui.people.deletedAWikiSourceThatCame') : L('ui.people.deletedAWikiSource')
    case 'channel.deleted':
      return named ? L('ui.people.deletedTheNamedChannel', { named }) : d['closed'] ? L('ui.people.deletedAClosedGroup') : L('ui.people.deletedAChannel')
    case 'channel.created':
      if (d['closed']) return L('ui.people.madeAClosedGroup')
      break
    case 'agent.owner':
      return L('ui.people.putTo2ToLookAfterAnAgent', { to: String(d['to'] ?? 'outra pessoa'), named, hasNamed: !!named, to2: String(d['to'] ?? 'someone else') })
    case 'document.to_personal':
      return named ? L('ui.people.tookTheDocumentNamedToTheir', { named, hasFolder: !!(typeof d['folder'] === 'string' && d['folder']), folder: (typeof d['folder'] === 'string' && d['folder']) ? d['folder'] : undefined }) : L('ui.people.tookADocumentToTheirPersonal')
    case 'document.folder_access':
      return named ? L('ui.people.changedWhoSeesTheFolderNamed', { named }) : L('ui.people.changedWhoSeesAFolderInDocuments')
    case 'message.deleted':
      return named ? L('ui.people.deletedAMessageInNamed', { named }) : L('ui.people.deletedAMessageInAClosedGroup')
    case 'dm.deleted':
      return L('ui.people.deletedAPrivateConversation')
    case 'vault_key.imported':
      return L('ui.people.importedCountKeysIntoThe', { count: String(d['count'] ?? '') })
    case 'document.deleted':
      return named ? L('ui.people.deletedTheDocumentNamedFor', { named, hasFolder: !!(typeof d['folder'] === 'string' && d['folder']), folder: (typeof d['folder'] === 'string' && d['folder']) ? d['folder'] : undefined }) : L('ui.people.deletedADocumentForGood')
    case 'channel.summary_edited':
      return L('ui.people.editedAChannelsSummary')
  }
  const [thing, verb] = e.kind.split('.')
  const noun = ({ vault_key: L('ui.people.vaultKey'), vault_login: L('ui.people.vaultLogin'), agent: L('ui.people.agent2'), connector: L('ui.people.connector'), skill: L('ui.people.skill'), routine: L('ui.people.routine'), channel: L('ui.people.channel') } as Record<string, string>)[thing ?? ''] ?? thing
  const did = ({ created: L('ui.people.created'), updated: L('ui.people.changed'), removed: L('ui.people.removed2'), archived: L('ui.people.archived'), deleted: L('ui.people.deleted'), restored: L('ui.people.restored'), decided: L('ui.people.decided') } as Record<string, string>)[verb ?? ''] ?? verb
  return `${did} ${noun}${named ? ` ${thing === 'channel' ? '#' : ''}${named}` : ''}`
}

export function ActivityPane(): ReactNode {
  const s = useStore((st) => ({ people: st.people, agents: st.agents }))
  const [personId, setPersonId] = useState('')
  const [kind, setKind] = useState('')
  const [entries, setEntries] = useState<ActivityEntry[]>([])
  const [more, setMore] = useState(false)
  const [removed, setRemoved] = useState<Map<string, string>>(new Map())
  const PAGE = 50
  const load = (before?: number): void =>
    void loadActivity({ ...(personId ? { personId } : {}), ...(kind ? { kind } : {}), ...(before ? { before } : {}) }).then(
      (page) => {
        setEntries((cur) => (before ? [...cur, ...page] : page))
        setMore(page.length >= PAGE)
      },
      (e: unknown) => toast(message(e))
    )
  useEffect(() => load(), [personId, kind])
  useEffect(() => void removedPeople().then((r) => setRemoved(new Map(r.map((p) => [p.id, p.name]))), () => {}), [])
  const name = (id?: string): string => (id ? (personById(s, id)?.name ?? removed.get(id) ?? L('ui.people.someone2')) : 'Tucano')
  return (
    <Card title={L('ui.people.activity')} lead={L('ui.people.whoDidWhatInThisTucanoWhats')}>
      <div className="row activity-filters">
        <select value={personId} aria-label={L('ui.people.person')} onChange={(e) => setPersonId(e.target.value)}>
          <option value="">{L('ui.people.everyone')}</option>
          {s.people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <select value={kind} aria-label={L('ui.people.kind')} onChange={(e) => setKind(e.target.value)}>
          {KINDS().map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {entries.length === 0 ? (
        <p className="muted small">{L('ui.people.nothingHereYet')}</p>
      ) : (
        <div className="table activity-list">
          {entries.map((e) => (
            <div key={e.id} className="table__row">
              {e.personId ? <PersonAvatar id={e.personId} initials={initials(name(e.personId))} size={24} /> : <span className="activity-list__app"><Icon name="clock" size={13} /></span>}
              <span className="grow">
                <strong>{name(e.personId)}</strong> {activityText(e, s, removed)}
              </span>
              <span className="muted small">{time(e.at)}</span>
            </div>
          ))}
        </div>
      )}
      {more && (
        <div className="row row--center">
          <button className="btn btn--ghost btn--sm" onClick={() => load(entries.at(-1)?.at)}>
            {L('ui.people.older')}
          </button>
        </div>
      )}
    </Card>
  )
}
