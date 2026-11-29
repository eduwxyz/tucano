// Pessoas, in Leve with a team. For whoever looks after the Tucano: everyone here, the invites waiting, and
// the person picked beside the list (their role, what they see, whom they look after, who answers for them,
// and the way out). For whoever works here: the same people, read only, with a way to talk to each.
// Both start with the "Você" card (PeopleYou.tsx), where a person sets who answers for them.
import { useEffect, useState, type ReactNode } from 'react'
import { L } from '../../../../../shared/lang'
import type { Invite, Person, PersonAccess } from '../../../../../shared/types'
import { amAdmin, amOwner, createInvite, inviteLink, listInvites, navigate, openPair, removedPeople, revokeInvite, setPersonAccess, setRole, toast, useStore, windowless, youPerson } from '../../../store'
import { AgentAvatar, Icon } from '../../ui'
import { message as errorText } from '../../Invite'
import { PageHead } from '../Leve'
import { useNow } from '../hooks'
import { PersonFace, firstName, roleLine, roleWords } from './bits'
import { FirstInviteSheet, InviteReady, InviteSheet } from './InviteSheets'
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
      <span className="sr-only">{L('Procurar uma pessoa', 'Look for a person')}</span>
      <input type="search" value={value} placeholder={L('Procurar pelo nome', 'Search by name')} onChange={(e) => onChange(e.target.value)} />
    </label>
  )
}

// ---------- for whoever looks after the Tucano ----------

function KeeperPage({ id }: { id?: string }): ReactNode {
  const all = useStore((s) => s.people)
  const you = useStore((s) => s.you)
  const me = useStore(youPerson)
  const owner = useStore(amOwner)
  const now = useNow()
  const [q, setQ] = useState('')
  const [area, setArea] = useState('')
  const [picked, setPicked] = useState(id ?? '')
  const [sheet, setSheet] = useState<'first' | 'invite' | null>(null)
  const [removing, setRemoving] = useState<Person | null>(null)
  const [back, setBack] = useState<{ link: string; summary: string } | null>(null)
  const [invites, setInvites] = useState<Invite[] | null>(null) // null: not read yet
  const [removed, setRemoved] = useState<Removed[]>([])
  const reload = (): void => {
    void listInvites().then(setInvites, () => setInvites([]))
    void removedPeople().then(setRemoved, () => {})
  }
  useEffect(reload, [all.length])
  useEffect(() => {
    if (id) setPicked(id)
  }, [id])

  const people = orderPeople(all)
  const areas = areasOf(people)
  const shown = findPeople(people, q, areas.includes(area) ? area : '')
  // The page opens on the person asked for, or on the first one that isn't me.
  const open = people.find((p) => p.id === picked) ?? people.find((p) => p.id !== you) ?? people[0]
  const waiting = waitingInvites(invites ?? [], now)
  const alone = people.length <= 1
  const server = windowless()
  // A team only exists on a server: on a computer alone the first sheet explains it, and ends there. On a
  // server it comes once, before the very first invite (the engine sets what was mine aside when that one is made).
  const call = (): void => setSheet(alone && (!server || invites?.length === 0) ? 'first' : 'invite')
  const inviteBack = (p: Removed): void =>
    void createInvite(p.role === 'admin' ? 'admin' : 'member', p.about, p.id).then(
      (r) => {
        setBack({ link: inviteLink(r.code), summary: L(`Convite pra ${p.name} voltar · as conversas voltam junto`, `Invite for ${p.name} to come back · their conversations come back too`) })
        reload()
      },
      (e: unknown) => toast(errorText(e))
    )

  return (
    <div className="lv-page lvt-ppl">
      <PageHead
        title={L('Pessoas', 'People')}
        lead={alone ? L('Só você por enquanto. Chame alguém pra trabalhar junto.', 'Only you for now. Invite someone to work together.') : L(`${people.length} pessoas. Cada uma tem o próprio Início.`, `${people.length} people. Each one has their own Home.`)}
        right={
          <button className="lv-btn lv-btn--go lv-btn--tall" onClick={call}>
            <Icon name="plus" size={15} /> {L('Chamar alguém', 'Invite someone')}
          </button>
        }
      />

      {!alone && (
        <div className="lvt-ppl__tools">
          <Search value={q} onChange={setQ} />
          {areas.length > 0 && (
            <div className="lvt-pchips" role="group" aria-label={L('Mostrar', 'Show')}>
              {['', ...areas].map((a) => (
                <button key={a} type="button" aria-pressed={(areas.includes(area) ? area : '') === a} className={`lvt-ppill ${(areas.includes(area) ? area : '') === a ? 'is-on' : ''}`} onClick={() => setArea(a)}>
                  {a || L('Todas', 'Everyone')}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {waiting.length > 0 && (
        <section className="lvt-pinv" aria-label={L('Convites esperando', 'Invites waiting')}>
          <h2>{waiting.length === 1 ? L('1 convite esperando', '1 invite waiting') : L(`${waiting.length} convites esperando`, `${waiting.length} invites waiting`)}</h2>
          {waiting.map((i) => {
            const words = inviteWords(i, removed)
            return (
              <div key={i.id} className="lvt-pinv__row">
                <span>
                  <strong>{words.what}</strong> · {roleWords(i.role)} · {L(`vale até ${words.until}`, `good until ${words.until}`)}
                </span>
                {canRevoke(i, me) && (
                  <button type="button" onClick={() => void revokeInvite(i.id).then(reload, (e: unknown) => toast(errorText(e)))}>
                    {L('Cancelar', 'Cancel')}
                  </button>
                )}
              </div>
            )
          })}
          <p>{L('O link foi mostrado quando você criou. Se ele se perdeu, cancele o convite e crie outro.', 'The link was shown when you made it. If it got lost, cancel the invite and make another.')}</p>
        </section>
      )}

      {!alone && (
        <div className="lvt-ppl__cols">
          <section className="lv-card lvt-ppl__list" aria-label={L('Quem trabalha aqui', 'Who works here')}>
            {shown.map((p) => (
              <button key={p.id} type="button" aria-pressed={open?.id === p.id} className={`lvt-prow ${open?.id === p.id ? 'is-on' : ''}`} onClick={() => setPicked(p.id)}>
                <PersonFace id={p.id} name={p.name} size={36} />
                <span className="lvt-prow__text">
                  <strong>{p.name}</strong>
                  <span>{rowLine(p, { you, people }, now)}</span>
                </span>
                <span className="lvt-ptag">{roleWords(p.role)}</span>
                <Icon name="chevron" size={14} />
              </button>
            ))}
            {shown.length === 0 && <p className="lvt-ppl__none">{L('Ninguém com esse nome nesta lista.', 'No one by that name in this list.')}</p>}
          </section>
          {open && <PersonDetail key={open.id} person={open} onRemove={() => setRemoving(open)} />}
        </div>
      )}

      {removed.length > 0 && (
        <section className="lv-sec">
          <div className="lvt-sec-head">
            <h2 className="lv-h2">{L('Quem saiu', 'Who left')}</h2>
            <span className="lvt-sec-note">{L('As conversas de cada pessoa ficam guardadas por 30 dias. Se a pessoa voltar, voltam junto.', "Each person's conversations are kept for 30 days. If they come back, so do the conversations.")}</span>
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
                    <span>{days === 1 ? L('conversas guardadas por mais 1 dia', 'conversations kept for 1 more day') : L(`conversas guardadas por mais ${days} dias`, `conversations kept for ${days} more days`)}</span>
                  </span>
                  {asked ? (
                    <span className="lvt-ptag">{L('Convite esperando', 'Invite waiting')}</span>
                  ) : (
                    (owner || p.role !== 'admin') && (
                      <button type="button" className="lv-btn lv-btn--small" onClick={() => inviteBack(p)}>
                        {L('Chamar de volta', 'Invite back')}
                      </button>
                    )
                  )}
                </div>
              )
            })}
          </div>
        </section>
      )}

      {sheet === 'first' && <FirstInviteSheet server={server} onClose={() => setSheet(null)} onContinue={() => setSheet('invite')} />}
      {sheet === 'invite' && <InviteSheet onClose={() => setSheet(null)} onMade={reload} />}
      {back && <InviteReady link={back.link} summary={back.summary} onClose={() => setBack(null)} />}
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
  const give = (role: 'admin' | 'member'): void => run(setRole(person.id, role), role === 'admin' ? L(`${name} agora cuida do Tucano.`, `${name} now looks after Tucano.`) : L(`${name} agora trabalha aqui, sem cuidar do Tucano.`, `${name} now works here, without looking after Tucano.`))
  const canSee = person.role === 'member' && manages(me, person)
  const dirty = canSee && !sameAccess(draft, stored)
  const cares = caredBy(agents, people, person.id)
  const cover = coverOf(person, people, now)
  const why =
    person.role === 'owner'
      ? L('O Tucano tem um Dono só. Isso não muda por aqui.', 'A Tucano has one Owner only. That does not change here.')
      : mine
        ? L('O seu papel, quem muda é quem é dono do Tucano.', "Your own role is for the Tucano's owner to change.")
        : me && me.role !== 'owner'
          ? person.role === 'admin'
            ? L('Só quem é dono do Tucano muda o papel de quem cuida dele.', "Only the Tucano's owner changes the role of someone who looks after it.")
            : L('Só quem é dono do Tucano põe alguém pra cuidar dele.', "Only the Tucano's owner puts someone to look after it.")
          : ''

  return (
    <section className="lv-card lvt-pdetail" aria-label={person.name}>
      <div className="lvt-pdetail__head">
        <PersonFace id={person.id} name={person.name} size={44} />
        <span className="lvt-pdetail__who">
          <strong>{person.name}</strong>
          <span>{[mine ? L('Você', 'You') : '', person.about.trim(), roleWords(person.role)].filter(Boolean).join(' · ')}</span>
        </span>
        {!mine && (
          <button type="button" className="lv-btn lv-btn--small" onClick={() => void openPair(person.id).catch((e: unknown) => toast(errorText(e)))}>
            <Icon name="bubble" size={14} /> {L('Conversar', 'Talk')}
          </button>
        )}
      </div>

      <div className="lvt-group">
        <span className="lvt-group__label">{L('Papel', 'Role')}</span>
        <div className="lvt-proles" role="radiogroup" aria-label={L('Papel', 'Role')}>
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
        <span className="lvt-group__label">{mine ? L('O que você vê', 'What you see') : L(`O que ${name} vê`, `What ${name} sees`)}</span>
        {canSee ? (
          <>
            <AccessPicker value={draft} onChange={setDraft} label={L(`O que ${name} vê`, `What ${name} sees`)} />
            {dirty && (
              <div className="lvt-pdetail__save">
                <button type="button" className="lv-btn lv-btn--go" disabled={busy} onClick={() => run(setPersonAccess(person.id, tidyAccess(draft)), L(`O que ${name} vê foi salvo.`, `What ${name} sees was saved.`))}>
                  {L('Salvar', 'Save')}
                </button>
                <button type="button" className="lv-btn lv-btn--quiet" disabled={busy} onClick={() => setDraft(stored)}>
                  {L('Desfazer', 'Undo')}
                </button>
              </div>
            )}
          </>
        ) : (
          <span className="lvt-plocked">
            {person.role === 'owner'
              ? L('Quem é dono sempre vê todas as áreas e todos os colegas.', 'The owner always sees every area and every colleague.')
              : L('Quem cuida do Tucano sempre vê todas as áreas e todos os colegas.', 'Whoever looks after Tucano always sees every area and every colleague.')}{' '}
            {L('Grupos fechados e conversas, só os que participa.', 'Closed groups and conversations, only the ones they are in.')}
          </span>
        )}
      </div>

      <div className="lvt-group">
        <span className="lvt-group__label">{L('Cuida de', 'Looks after')}</span>
        {cares.length ? (
          <>
            <div className="lvt-pchips">
              {cares.map((a) => (
                <button key={a.id} type="button" className="lvt-pcare" onClick={() => navigate({ kind: 'agent', id: a.id })}>
                  <AgentAvatar agent={a} size={22} still /> {a.name}
                </button>
              ))}
            </div>
            <span className="lvt-psees__note">{mine ? L('Os oks desses colegas chegam pra você.', "These colleagues' oks come to you.") : L(`Os oks desses colegas chegam pra ${name}.`, `These colleagues' oks go to ${name}.`)}</span>
          </>
        ) : (
          <span className="lvt-plocked">{L('Nenhum colega por enquanto.', 'No colleague for now.')}</span>
        )}
      </div>

      <div className="lvt-group">
        <span className="lvt-group__label">{mine ? L('Quem responde por mim', 'Who answers for me') : L(`Quem responde por ${name}`, `Who answers for ${name}`)}</span>
        {mine ? (
          <Cover key={`${person.delegateTo ?? ''}:${person.delegateUntil ?? 0}`} bare />
        ) : (
          <>
            <span className="lvt-plocked">{cover ? L(`${cover.by.name}, até ${dayWords(cover.until)}`, `${cover.by.name}, until ${dayWords(cover.until)}`) : L('Ninguém', 'No one')}</span>
            <span className="lvt-psees__note">{L(`Só ${name} escolhe isso, na própria página Pessoas.`, `Only ${name} picks this, on their own People page.`)}</span>
          </>
        )}
      </div>

      {error && <p className="lv-field__bad">{error}</p>}
      {manages(me, person) && (
        <div className="lvt-pdetail__foot">
          <button type="button" className="lvt-premove" onClick={onRemove}>
            {L('Tirar do Tucano', 'Remove from Tucano')}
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
      <PageHead title={L('Pessoas', 'People')} lead={place ? L(`Quem trabalha com você em ${place}.`, `Who works with you at ${place}.`) : L('Quem trabalha com você aqui.', 'Who works with you here.')} />

      <YouCard />

      <div className="lvt-ppl__tools">
        <h2 className="lv-h2 lvt-ppl__count">
          {L('Todo mundo', 'Everyone')} <span>{people.length}</span>
        </h2>
        <Search value={q} onChange={setQ} />
      </div>

      <section className="lv-card lvt-ppl__list" aria-label={L('Todo mundo', 'Everyone')}>
        {shown.map((p) => (
          <div key={p.id} className="lvt-prow lvt-prow--static">
            <PersonFace id={p.id} name={p.name} size={36} />
            <span className="lvt-prow__text">
              <strong>{p.name}</strong>
              <span>{rowLine(p, { you, people }, now)}</span>
            </span>
            <span className="lvt-ptag">{roleWords(p.role)}</span>
            {p.id !== you && (
              <button type="button" className="lv-btn lv-btn--small" onClick={() => void openPair(p.id).catch((e: unknown) => toast(errorText(e)))}>
                {L('Conversar', 'Talk')}
              </button>
            )}
          </div>
        ))}
        {shown.length === 0 && <p className="lvt-ppl__none">{L('Ninguém com esse nome.', 'No one by that name.')}</p>}
      </section>

      <p className="lvt-ppl__foot">{L('Pra falar com alguém daqui, abra uma conversa com a pessoa em Conversas, ou chame com @ num grupo.', 'To talk to someone here, open a conversation with them in Conversations, or call them with @ in a group.')}</p>
    </div>
  )
}
