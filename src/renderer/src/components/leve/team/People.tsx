// Pessoas, in Leve with a team. For whoever looks after the Tucano: everyone here, the invites waiting, and
// the person picked beside the list (their role, what they see, whom they look after, who answers for them,
// and the way out). For whoever works here: the same people, read only, with a way to talk to each.
// Both start with the "Você" card (PeopleYou.tsx), where a person sets who answers for them.
import { useEffect, useState, type ReactNode } from 'react'
import { L } from '../../../../../shared/lang'
import type { Invite, Person, PersonAccess } from '../../../../../shared/types'
import { accountEnabled, amAdmin, amOwner, chatWith, createInvite, initials, inviteLink, openPair, personName, removedPeople, renewInvite, revokeInvite, setPersonAccess, setRole, toast, useInvites, useStore, youPerson } from '../../../store'
import { ownClick } from '../../../repeat-click'
import { AgentAvatar, Icon } from '../../ui'
import { PersonEmail } from '../../PersonEmail'
import { message as errorText } from '../../Invite'
import { PageHead } from '../Leve'
import { useNow } from '../hooks'
import { PersonFace, firstName, inviteLine, roleLine, roleWords } from './bits'
import { useInviteFlow, type Ready } from './InviteSheets'
import { AccessPicker } from './PeopleAccess'
import { RemoveSheet } from './PeopleRemove'
import { Cover, YouCard } from './PeopleYou'
import { accessOf, areasOf, canRevoke, caredBy, coverOf, dayWords, findPeople, inviteWords, keptDays, manages, orderPeople, rowLine, sameAccess, tidyAccess, waitingInvites } from './people-data'

type Removed = Person & { removedAt: number }

export function PeoplePage({ id }: { id?: string }): ReactNode {
  const keeper = useStore(amAdmin)
  return keeper ? <KeeperPage id={id} /> : <WorkerPage />
}

function Search({ value, onChange }: { value: string; onChange: (q: string) => void }): ReactNode {
  return (
    <label className="lvt-ppl__search">
      <Icon name="search" size={16} />
      <span className="sr-only">{L('ui.leve.team.people.lookForAPerson')}</span>
      <input type="search" value={value} placeholder={L('ui.leve.team.people.searchByName')} onChange={(e) => onChange(e.target.value)} />
    </label>
  )
}

// ---------- for whoever looks after the Tucano ----------

const INVITE = 'invite:' // a row of the list that is an invite waiting, not a person: `invite:<its id>`

function KeeperPage({ id }: { id?: string }): ReactNode {
  const all = useStore((s) => s.people)
  const you = useStore((s) => s.you)
  const owner = useStore(amOwner)
  const invitesRev = useStore((s) => s.invitesRev)
  const now = useNow()
  const [q, setQ] = useState('')
  const [area, setArea] = useState('')
  const [picked, setPicked] = useState(id ?? '')
  const [removing, setRemoving] = useState<Person | null>(null)
  const invites = useInvites()
  const flow = useInviteFlow(invites)
  const [removed, setRemoved] = useState<Removed[]>([])
  const reload = (): void => void removedPeople().then(setRemoved, () => {})
  // Whoever left changes when someone is removed or comes back with an invite.
  useEffect(reload, [all.length, invitesRev])
  useEffect(() => {
    if (id) setPicked(id)
  }, [id])

  const people = orderPeople(all)
  const areas = areasOf(people)
  const filtering = q.trim() !== '' || areas.includes(area)
  const shown = findPeople(people, q, areas.includes(area) ? area : '')
  const waiting = waitingInvites(invites ?? [], now)
  // The invites waiting are rows of the list too, under the people, while no filter narrows it.
  const rows = filtering ? [] : waiting
  // The page opens on the person (or invite) asked for, else on the first one that isn't me, else on an invite.
  const invite = picked.startsWith(INVITE) ? waiting.find((i) => i.id === picked.slice(INVITE.length)) : undefined
  const open = invite ? undefined : (people.find((p) => p.id === picked) ?? people.find((p) => p.id !== you) ?? (waiting[0] ? undefined : people[0]))
  const openInvite = invite ?? (open ? undefined : waiting[0])
  const alone = people.length <= 1
  const listed = !alone || waiting.length > 0
  const inviteBack = (p: Removed): void =>
    void createInvite({ role: p.role === 'admin' ? 'admin' : 'member', about: p.about, name: p.name, restore: p.id }).then(
      (r) => flow.show({ link: inviteLink(r.code), name: p.name, summary: L('ui.leve.team.people.inviteForNameToComeBackTheir', { name: p.name }) }),
      (e: unknown) => toast(errorText(e))
    )
  const lead = waiting.length
    ? L('ui.leve.team.people.peopleAndInvites', { people: people.length, invites: waiting.length })
    : alone
      ? L('ui.leve.team.people.onlyYouForNowInviteSomeone')
      : L('ui.leve.team.people.peoplecountPeopleEachOne', { peopleCount: people.length })

  return (
    <div className="lv-page lvt-ppl">
      <PageHead
        title={L('ui.leve.team.people.people')}
        lead={lead}
        right={
          <button className="lv-btn lv-btn--go lv-btn--tall" onClick={flow.call}>
            <Icon name="plus" size={15} /> {L('ui.leve.team.people.inviteSomeone')}
          </button>
        }
      />

      {!alone && (
        <div className="lvt-ppl__tools">
          <Search value={q} onChange={setQ} />
          {areas.length > 0 && (
            <div className="lvt-pchips" role="group" aria-label={L('ui.leve.team.people.show')}>
              {['', ...areas].map((a) => (
                <button key={a} type="button" aria-pressed={(areas.includes(area) ? area : '') === a} className={`lvt-ppill ${(areas.includes(area) ? area : '') === a ? 'is-on' : ''}`} onClick={() => setArea(a)}>
                  {a || L('ui.leve.team.people.everyone')}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {listed && (
        <div className="lvt-ppl__cols">
          <section className="lv-card lvt-ppl__list" aria-label={L('ui.leve.team.people.whoWorksHere')}>
            {shown.map((p) => (
              <button key={p.id} type="button" aria-pressed={open?.id === p.id} className={`lvt-prow ${open?.id === p.id ? 'is-on' : ''}`} onClick={() => setPicked(p.id)}>
                <PersonFace id={p.id} name={p.name} size={36} />
                <span className="lvt-prow__text">
                  <strong>{p.name}</strong>
                  {accountEnabled() && (p.email ? <span>{p.email}</span> : <span className="lvt-ptag">{L('ui.account.noEmail')}</span>)}
                  <span>{rowLine(p, { you, people }, now)}</span>
                </span>
                <span className="lvt-ptag">{roleWords(p.role)}</span>
                <Icon name="chevron" size={14} />
              </button>
            ))}
            {rows.map((i) => {
              const on = openInvite?.id === i.id
              return (
                <button key={i.id} type="button" aria-pressed={on} className={`lvt-prow lvt-prow--invite ${on ? 'is-on' : ''}`} onClick={() => setPicked(INVITE + i.id)}>
                  <InviteFace invite={i} removed={removed} />
                  <span className="lvt-prow__text">
                    <strong>{inviteWords(i, removed).what}</strong>
                    {accountEnabled() && i.email && <span>{i.email}</span>}
                    <span>{[i.name?.trim() && !i.restore ? i.about.trim() : '', L('ui.leve.team.people.notInYet')].filter(Boolean).join(' · ')}</span>
                  </span>
                  <span className="lvt-ptag lvt-ptag--invite">{L('ui.leve.team.people.inviteSent')}</span>
                  <Icon name="chevron" size={14} />
                </button>
              )
            })}
            {shown.length === 0 && <p className="lvt-ppl__none">{L('ui.leve.team.people.noOneByThatNameInThisList')}</p>}
          </section>
          {openInvite ? (
            <InviteDetail key={openInvite.id} invite={openInvite} removed={removed} onRenewed={(r) => (setPicked(INVITE + r.id), flow.show(r.ready))} onGone={() => setPicked('')} />
          ) : (
            open && <PersonDetail key={open.id} person={open} onRemove={() => setRemoving(open)} />
          )}
        </div>
      )}

      {removed.length > 0 && (
        <section className="lv-sec">
          <div className="lvt-sec-head">
            <h2 className="lv-h2">{L('ui.leve.team.people.whoLeft')}</h2>
            <span className="lvt-sec-note">{L('ui.leve.team.people.eachPersonsConversations')}</span>
          </div>
          <div className="lv-card lvt-ppl__list">
            {removed.map((p) => {
              const days = keptDays(p.removedAt, now)
              const asked = waiting.some((i) => i.restore === p.id)
              return (
                <div key={p.id} className="lvt-prow lvt-prow--static">
                  <PersonFace id={p.id} name={p.name} size={36} />
                  <span className="lvt-prow__text">
                    <strong>{p.name}</strong>
                    <span>{days === 1 ? L('ui.leve.team.people.conversationsKeptFor1More') : L('ui.leve.team.people.conversationsKeptForDays', { days })}</span>
                  </span>
                  {asked ? (
                    <span className="lvt-ptag">{L('ui.leve.team.people.inviteWaiting')}</span>
                  ) : (
                    (owner || p.role !== 'admin') && (
                      <button type="button" className="lv-btn lv-btn--small" onClick={() => inviteBack(p)}>
                        {L('ui.leve.team.people.inviteBack')}
                      </button>
                    )
                  )}
                </div>
              )
            })}
          </div>
        </section>
      )}

      {flow.sheets}
      {removing && (
        <RemoveSheet
          person={removing}
          onClose={() => setRemoving(null)}
          onDone={() => {
            setRemoving(null)
            setPicked('')
            reload()
          }}
        />
      )}
    </div>
  )
}

// An invite's face: the initials of whom it is for, in a dashed circle (no one is in yet).
function InviteFace({ invite, removed, size = 36 }: { invite: Invite; removed: Removed[]; size?: number }): ReactNode {
  const name = invite.name?.trim() || removed.find((r) => r.id === invite.restore)?.name || ''
  return (
    <span className="lvt-face lvt-face--invite" aria-hidden style={{ width: size, height: size, fontSize: Math.max(9.5, Math.round(size * 0.36)) }}>
      {name ? initials(name) : <Icon name="user" size={Math.round(size * 0.42)} />}
    </span>
  )
}

// The invite picked: who made it and when, what it says, until when it works, another link (the old one stops),
// and taking it back (asked once more, there).
function InviteDetail({ invite, removed, onRenewed, onGone }: { invite: Invite; removed: Removed[]; onRenewed: (r: { id: string; ready: Ready }) => void; onGone: () => void }): ReactNode {
  const me = useStore(youPerson)
  const names = useStore((s) => ({ you: s.you, people: s.people, me: s.me, former: s.former }))
  const now = useNow()
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState('')
  const words = inviteWords(invite, removed)
  const may = canRevoke(invite, me)
  const today = new Date(invite.createdAt).toDateString() === new Date(now).toDateString()
  const mine = invite.createdBy === names.you
  const by = mine ? '' : firstName(personName(names, invite.createdBy))
  const whom = invite.name?.trim() || (invite.restore ? removed.find((r) => r.id === invite.restore)?.name : undefined)
  const summary = invite.restore ? L('ui.leve.team.people.inviteForNameToComeBackTheir', { name: whom ?? '' }) : inviteLine(invite.role, invite.about, invite.access?.mode === 'picked')
  const run = (job: () => Promise<void>): void => {
    if (busy) return
    setBusy(true)
    setError('')
    job()
      .catch((e: unknown) => setError(errorText(e)))
      .finally(() => setBusy(false))
  }
  const renew = (): void =>
    run(() => renewInvite(invite.id).then((r) => onRenewed({ id: r.id, ready: { link: inviteLink(r.code), ...(whom ? { name: whom } : {}), summary } })))
  const cancel = (): void => run(() => revokeInvite(invite.id).then(onGone))
  return (
    <section className="lv-card lvt-pdetail lvt-pinvite" aria-label={words.what}>
      <div className="lvt-pdetail__head">
        <InviteFace invite={invite} removed={removed} size={44} />
        <span className="lvt-pdetail__who">
          <strong>{words.what}</strong>
          <span>{L('ui.leve.team.people.inviteMadeBy', { mine, by, today, day: dayWords(invite.createdAt) })}</span>
        </span>
      </div>
      <div className="lvt-pinvite__what">
        <span>{summary}</span>
        <span>{L('ui.leve.team.people.linkGoodUntil', { day: dayWords(invite.expiresAt) })}</span>
      </div>
      {may && (
        <div className="lvt-pinvite__renew">
          <button type="button" className="lv-btn lv-btn--tall lvt-pinvite__go" disabled={busy} onClick={renew}>
            <Icon name="retry" size={15} /> {L('ui.leve.team.people.makeAnotherLink')}
          </button>
          <span className="lvt-psees__note">{L('ui.leve.team.people.theLinkBeforeStopsWorking')}</span>
        </div>
      )}
      {error && <p className="lv-field__bad">{error}</p>}
      {may && (
        <div className="lvt-pdetail__foot">
          {asking ? (
            <div className="lvt-pinvite__ask">
              <span>{L('ui.leve.team.people.theLinkStopsWorkingCancel')}</span>
              {/* It comes over the button that asks: the second click of a double click there may land on it. */}
              <button type="button" className="lv-btn lv-btn--small lvt-pbad" disabled={busy} onClick={ownClick(cancel)}>
                {L('ui.leve.team.people.cancelTheInvite')}
              </button>
              <button type="button" className="lv-btn lv-btn--small lv-btn--quiet" onClick={() => setAsking(false)}>
                {L('ui.leve.team.people.keepIt')}
              </button>
            </div>
          ) : (
            <button type="button" className="lvt-premove" onClick={() => setAsking(true)}>
              {L('ui.leve.team.people.cancelTheInvite')}
            </button>
          )}
        </div>
      )}
    </section>
  )
}

// The person picked: what they are here and what can be changed about it.
function PersonDetail({ person, onRemove }: { person: Person; onRemove: () => void }): ReactNode {
  const me = useStore(youPerson)
  const people = useStore((s) => s.people)
  const agents = useStore((s) => s.agents)
  const conversations = useStore((s) => s.conversations)
  const now = useNow()
  const mine = person.id === me?.id
  const name = firstName(person.name)
  const stored = accessOf(person, agents, conversations)
  const storedKey = JSON.stringify(stored)
  const [draft, setDraft] = useState<PersonAccess>(stored)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Someone else changed it meanwhile: what is stored is what shows.
  useEffect(() => setDraft(JSON.parse(storedKey) as PersonAccess), [storedKey])

  const run = (job: Promise<unknown>, done?: string): void => {
    if (busy) return
    setBusy(true)
    setError('')
    job
      .then(() => done && toast(done))
      .catch((e: unknown) => setError(errorText(e)))
      .finally(() => setBusy(false))
  }
  const give = (role: 'admin' | 'member'): void => run(setRole(person.id, role), role === 'admin' ? L('ui.leve.team.people.nameNowLooksAfterTucano', { name }) : L('ui.leve.team.people.nameNowWorksHereWithoutLooking', { name }))
  const canSee = person.role === 'member' && manages(me, person)
  const dirty = canSee && !sameAccess(draft, stored)
  const cares = caredBy(agents, people, person.id)
  const cover = coverOf(person, people, now)
  const why =
    person.role === 'owner'
      ? L('ui.leve.team.people.tucanoHasOneOwnerOnlyThat')
      : mine
        ? L('ui.leve.team.people.yourOwnRoleIsForTheTucanos')
        : me && me.role !== 'owner'
          ? person.role === 'admin'
            ? L('ui.leve.team.people.onlyTheTucanosOwnerChanges')
            : L('ui.leve.team.people.onlyTheTucanosOwnerPutsSomeone')
          : ''

  return (
    <section className="lv-card lvt-pdetail" aria-label={person.name}>
      <div className="lvt-pdetail__head">
        <PersonFace id={person.id} name={person.name} size={44} />
        <span className="lvt-pdetail__who">
          <strong>{person.name}</strong>
          <span>{[mine ? L('ui.leve.team.people.you') : '', person.about.trim(), roleWords(person.role)].filter(Boolean).join(' · ')}</span>
        </span>
        {!mine && (
          <button type="button" className="lv-btn lv-btn--small" onClick={() => void openPair(person.id).catch((e: unknown) => toast(errorText(e)))}>
            <Icon name="bubble" size={14} /> {L('ui.leve.team.people.talk')}
          </button>
        )}
      </div>

      {accountEnabled() && me && (mine || me.role !== 'member') && (
        <div className="lvt-group">
          <span className="lvt-group__label">{L('ui.account.email')}</span>
          <PersonEmail person={person} can={manages(me, person)} leve />
        </div>
      )}

      <div className="lvt-group">
        <span className="lvt-group__label">{L('ui.leve.team.people.role')}</span>
        <div className="lvt-proles" role="radiogroup" aria-label={L('ui.leve.team.people.role')}>
          {(['owner', 'admin', 'member'] as const).map((r) => {
            const on = person.role === r
            const can = r !== 'owner' && !on && manages(me, person, r)
            return (
              <button key={r} type="button" role="radio" aria-checked={on} disabled={!can || busy} className={`lvt-prole ${on ? 'is-on' : ''}`} onClick={() => r !== 'owner' && can && give(r)}>
                <strong>{roleWords(r)}</strong>
                <span>{roleLine(r)}</span>
              </button>
            )
          })}
        </div>
        {why && <span className="lvt-psees__note">{why}</span>}
      </div>

      <div className="lvt-group">
        <span className="lvt-group__label">{mine ? L('ui.leve.team.people.whatYouSee') : L('ui.leve.team.people.whatNameSees', { name })}</span>
        {canSee ? (
          <>
            <AccessPicker value={draft} onChange={setDraft} label={L('ui.leve.team.people.whatNameSees', { name })} />
            {dirty && (
              <div className="lvt-pdetail__save">
                <button type="button" className="lv-btn lv-btn--go" disabled={busy} onClick={() => run(setPersonAccess(person.id, tidyAccess(draft)), L('ui.leve.team.people.whatNameSeesWasSaved', { name }))}>
                  {L('ui.leve.team.people.save')}
                </button>
                <button type="button" className="lv-btn lv-btn--quiet" disabled={busy} onClick={() => setDraft(stored)}>
                  {L('ui.leve.team.people.undo')}
                </button>
              </div>
            )}
          </>
        ) : (
          <span className="lvt-plocked">
            {person.role === 'owner'
              ? L('ui.leve.team.people.ownerAlwaysSeesEveryArea')
              : L('ui.leve.team.people.whoeverLooksAfterTucanoAlways')}{' '}
            {L('ui.leve.team.people.closedGroupsAndConversations')}
          </span>
        )}
      </div>

      <div className="lvt-group">
        <span className="lvt-group__label">{L('ui.leve.team.people.looksAfter')}</span>
        {cares.length ? (
          <>
            <div className="lvt-pchips">
              {cares.map((a) => (
                <button key={a.id} type="button" className="lvt-pcare" onClick={() => chatWith(a.id)}>
                  <AgentAvatar agent={a} size={22} still /> {a.name}
                </button>
              ))}
            </div>
            <span className="lvt-psees__note">{mine ? L('ui.leve.team.people.theseColleaguesOksComeTo') : L('ui.leve.team.people.theseColleaguesOksGoToName', { name })}</span>
          </>
        ) : (
          <span className="lvt-plocked">{L('ui.leve.team.people.noColleagueForNow')}</span>
        )}
      </div>

      <div className="lvt-group">
        <span className="lvt-group__label">{mine ? L('ui.leve.team.people.whoAnswersForMe') : L('ui.leve.team.people.whoAnswersForName', { name })}</span>
        {mine ? (
          <Cover key={`${person.delegateTo ?? ''}:${person.delegateUntil ?? 0}`} bare />
        ) : (
          <>
            <span className="lvt-plocked">{cover ? L('ui.leve.team.people.nameUntilDaywords', { name: cover.by.name, dayWords: dayWords(cover.until) }) : L('ui.leve.team.people.noOne')}</span>
            <span className="lvt-psees__note">{L('ui.leve.team.people.onlyNamePicksThisOnTheir', { name })}</span>
          </>
        )}
      </div>

      {error && <p className="lv-field__bad">{error}</p>}
      {manages(me, person) && (
        <div className="lvt-pdetail__foot">
          <button type="button" className="lvt-premove" onClick={onRemove}>
            {L('ui.leve.team.people.removeFromTucano')}
          </button>
        </div>
      )}
    </section>
  )
}

// ---------- for whoever works here ----------

function WorkerPage(): ReactNode {
  const all = useStore((s) => s.people)
  const you = useStore((s) => s.you)
  const place = useStore((s) => s.settings.workspaceLabel ?? '')
  const now = useNow()
  const [q, setQ] = useState('')
  const people = orderPeople(all)
  const shown = findPeople(people, q)
  return (
    <div className="lv-page lvt-ppl lvt-ppl--mine">
      <PageHead title={L('ui.leve.team.people.people')} lead={place ? L('ui.leve.team.people.whoWorksWithYouAtPlace', { place }) : L('ui.leve.team.people.whoWorksWithYouHere')} />

      <YouCard />

      <div className="lvt-ppl__tools">
        <h2 className="lv-h2 lvt-ppl__count">
          {L('ui.leve.team.people.everyone2')} <span>{people.length}</span>
        </h2>
        <Search value={q} onChange={setQ} />
      </div>

      <section className="lv-card lvt-ppl__list" aria-label={L('ui.leve.team.people.everyone2')}>
        {shown.map((p) => (
          <div key={p.id} className="lvt-prow lvt-prow--static">
            <PersonFace id={p.id} name={p.name} size={36} />
            <span className="lvt-prow__text">
              <strong>{p.name}</strong>
              {accountEnabled() && p.id === you && (p.email ? <span>{p.email}</span> : <span className="lvt-ptag">{L('ui.account.noEmail')}</span>)}
              <span>{rowLine(p, { you, people }, now)}</span>
            </span>
            <span className="lvt-ptag">{roleWords(p.role)}</span>
            {p.id !== you && (
              <button type="button" className="lv-btn lv-btn--small" onClick={() => void openPair(p.id).catch((e: unknown) => toast(errorText(e)))}>
                {L('ui.leve.team.people.talk')}
              </button>
            )}
          </div>
        ))}
        {shown.length === 0 && <p className="lvt-ppl__none">{L('ui.leve.team.people.noOneByThatName')}</p>}
      </section>

      <p className="lvt-ppl__foot">{L('ui.leve.team.people.toTalkToSomeoneHereOpenA')}</p>
    </div>
  )
}
