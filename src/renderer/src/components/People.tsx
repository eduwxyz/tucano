// The people of a Tucano with a team: the first access's name, Settings › Pessoas and
// Settings › Atividade, and the "Só um admin…" note where an action is the admins'.
import qrcode from 'qrcode-generator'
import { useEffect, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import {
  amAdmin,
  amOwner,
  createInvite,
  doneNaming,
  initials,
  inviteLink,
  listInvites,
  myDevices,
  loadActivity,
  personById,
  purgePerson,
  removedPeople,
  removeDevice,
  removePerson,
  revokeInvite,
  roleLabel,
  setDelegation,
  setMyName,
  setRole,
  toast,
  useStore,
  windowless,
  youPerson,
  type ActivityEntry,
  type Device,
  type Invite,
  type Person,
  type State
} from '../store'
import { accessSummary, covers, restricted } from '../../../shared/access'
import { toolWords } from './Conversation'
import { confirmDialog } from './Dialogs'
import { Modal } from './Modal'
import { Card, Field } from './Pages'
import { PersonAvatar, useMyPicture } from './PersonPicture'
import { CopyLink, InviteCard, message } from './Invite'
import { PersonAccessDialog } from './PersonAccess'
import { ago, Icon, MeAvatar, time } from './ui'
import { WatchCard } from './WatchCard'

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
    if (!name.trim()) return setError(L('Diga seu nome.', 'Tell us your name.'))
    setMyName(name.trim()).then(doneNaming, (e: unknown) => setError(message(e)))
  }
  return (
    <Modal title={L('Como os agentes te chamam?', 'What should the agents call you?')} onClose={doneNaming}>
      <p className="small modal__lead">{L('É o nome que os agentes usam com você e que as outras pessoas do Tucano veem.', 'It’s the name the agents use with you, and the one the other people in this Tucano see.')}</p>
      <label className="field">
        <span className="field__label">{L('Seu nome', 'Your name')}</span>
        <input autoFocus value={name} maxLength={60} onChange={(e) => (setName(e.target.value), setError(''))} onKeyDown={(e) => e.key === 'Enter' && save()} />
      </label>
      {error && <p className="note note--error">{error}</p>}
      <footer className="modal__foot">
        <span className="grow" />
        <button className="btn btn--primary btn--sm" onClick={save}>
          {L('Salvar', 'Save')}
        </button>
      </footer>
    </Modal>
  )
}

// ---------- Settings › Pessoas ----------

const seenLine = (p: Person): string => {
  const parts: string[] = []
  if (p.seenAt) parts.push(L(`visto ${ago(p.seenAt)}`, `seen ${ago(p.seenAt)}`))
  if (p.devices) parts.push(L(`${p.devices} aparelho${p.devices > 1 ? 's' : ''}`, `${p.devices} device${p.devices > 1 ? 's' : ''}`))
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
  const team = useStore((s) => s.settings.workspaceLabel || s.settings.workspaceName)
  const agents = useStore((s) => s.agents.filter((a) => !a.archived && a.kind !== 'tuca'))
  const conversations = useStore((s) => s.conversations)
  const [inviting, setInviting] = useState(false)
  const [editing, setEditing] = useState<Person | null>(null)
  const [invites, setInvites] = useState<Invite[]>([])
  const [removed, setRemoved] = useState<(Person & { removedAt: number })[]>([])
  const reload = (): void => {
    if (!admin) return
    void listInvites().then(setInvites, () => {})
    void removedPeople().then(setRemoved, () => {})
  }
  useEffect(reload, [admin, people.length])
  const now = Date.now()
  const pending = invites.filter((i) => !i.usedAt && i.expiresAt > now)
  const ownsAgents = (p: Person): string[] => agents.filter((a) => a.owner === p.id).map((a) => a.name)

  const remove = (p: Person): void =>
    void confirmDialog({
      title: L(`Remover ${p.name}?`, `Remove ${p.name}?`),
      body: removalText(p.name),
      confirm: L(`Remover ${p.name}`, `Remove ${p.name}`),
      danger: true
    }).then((ok) => {
      if (ok) void removePerson(p.id).then(reload, (e: unknown) => toast(message(e)))
    })

  return (
    <>
      <MeCard />
      {windowless() && <PhoneCard />}
      {windowless() && <WatchCard />}

      <Card
        title={L(`Pessoas ${team ? `de ${team}` : 'do Tucano'}`, `People ${team ? `of ${team}` : 'in this Tucano'}`)}
        lead={L('Quem tem acesso a este Tucano e o que cada um pode fazer. As DMs de cada pessoa são só dela.', "Who has access to this Tucano and what each person can do. Each person’s DMs stay private.")}
        action={
          admin && !inviting ? (
            <button className="btn btn--primary btn--sm" onClick={() => setInviting(true)}>
              <Icon name="plus" size={14} /> {L('Convidar', 'Invite')}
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
                    {p.id === me?.id && <span className="muted"> {L('(você)', '(you)')}</span>}
                    {p.about && <span className="muted"> · {p.about}</span>}
                  </span>
                  <span className="muted small">
                    {[seenLine(p), owned.length ? L(`dono de ${owned.join(', ')}`, `owns ${owned.join(', ')}`) : '', p.delegateTo && covers(p, personById({ people }, p.delegateTo)) ? L(`coberto por ${personById({ people }, p.delegateTo)?.name ?? '…'}`, `covered by ${personById({ people }, p.delegateTo)?.name ?? '…'}`) : '']
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>
                {/* What someone else sees is for admins (and themself) to know: a member isn't told. */}
                {(admin || p.id === me?.id) && <span className={`access-chip ${restricted(p) ? '' : 'access-chip--all'}`}>{accessSummary(p, agents, conversations.filter((c) => c.kind === 'channel'))}</span>}
                {manages(me, p) && p.role === 'member' && (
                  <button className="btn btn--sm" onClick={() => setEditing(p)}>
                    {L('Editar acesso', 'Edit access')}
                  </button>
                )}
                {manages(me, p) ? (
                  <select className="person-row__role" aria-label={L(`Papel de ${p.name}`, `${p.name}'s role`)} value={p.role} onChange={(e) => void setRole(p.id, e.target.value as 'admin' | 'member').catch((err: unknown) => toast(message(err)))}>
                    <option value="member">{roleLabel('member')}</option>
                    {/* Only the owner makes an admin. */}
                    {(owner || p.role === 'admin') && <option value="admin">{roleLabel('admin')}</option>}
                  </select>
                ) : (
                  <span className={`tag ${p.role === 'owner' ? 'tag--agent' : ''}`}>{roleLabel(p.role)}</span>
                )}
                {manages(me, p) && (
                  <button className="btn btn--ghost btn--sm" onClick={() => remove(p)}>
                    {L('Remover', 'Remove')}
                  </button>
                )}
              </div>
            )
          })}
        </div>
        {!admin && <AdminOnly>{L('Só um admin convida, muda o papel ou remove alguém.', 'Only an admin invites, changes roles or removes someone.')}</AdminOnly>}
      </Card>

      {editing && <PersonAccessDialog key={editing.id} person={people.find((x) => x.id === editing.id) ?? editing} onClose={() => setEditing(null)} />}

      {admin && inviting && <InviteCard onClose={() => (setInviting(false), reload())} owner={owner} />}

      {admin && pending.length > 0 && (
        <Card title={L('Convites pendentes', 'Pending invites')}>
          <div className="table">
            {pending.map((i) => {
              const days = Math.max(1, Math.ceil((i.expiresAt - now) / 86_400_000))
              const back = i.restore ? removed.find((r) => r.id === i.restore)?.name : undefined
              return (
                <div key={i.id} className="table__row">
                  <div className="grow person-row__who">
                    <strong>{back ? L(`Convite pra ${back} voltar`, `Invite for ${back} to come back`) : i.role === 'admin' ? L('Convite de admin', 'Admin invite') : L('Convite de membro', 'Member invite')}{i.about ? <span className="muted"> · {i.about}</span> : null}</strong>
                    <span className="muted small">
                      {L(`criado por ${personById({ people }, i.createdBy)?.name ?? '…'} · expira em ${days} dia${days > 1 ? 's' : ''}`, `created by ${personById({ people }, i.createdBy)?.name ?? '…'} · expires in ${days} day${days > 1 ? 's' : ''}`)}
                    </span>
                  </div>
                  <span className="tag">{roleLabel(i.role)}</span>
                  {canRevoke(i, me) && (
                    <button className="btn btn--ghost btn--sm" onClick={() => void revokeInvite(i.id).then(reload, (e: unknown) => toast(message(e)))}>
                      {L('Revogar', 'Revoke')}
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        </Card>
      )}

      {admin && removed.length > 0 && (
        <Card title={L('Removidos', 'Removed')} lead={L('As DMs e as memórias de quem saiu ficam 30 dias, caso a pessoa volte. Depois são apagadas.', 'The DMs and memories of who left are kept 30 days, in case they come back. Then they’re deleted.')}>
          <div className="table">
            {removed.map((p) => {
              const left = Math.max(0, 30 - Math.floor((now - p.removedAt) / 86_400_000))
              return (
                <div key={p.id} className="table__row">
                  <MeAvatar initials={initials(p.name)} picture={p.picture} size={26} />
                  <div className="grow person-row__who">
                    <strong>{p.name}</strong>
                    <span className="muted small">{L(`removido ${ago(p.removedAt)} · apagado em ${left} dia${left === 1 ? '' : 's'}`, `removed ${ago(p.removedAt)} · deleted in ${left} day${left === 1 ? '' : 's'}`)}</span>
                  </div>
                  <InviteBack person={p} owner={owner} onDone={reload} />
                  {owner && (
                    <button
                      className="btn btn--ghost btn--sm"
                      onClick={() =>
                        void confirmDialog({
                          title: L(`Apagar os dados de ${p.name} agora?`, `Delete ${p.name}'s data now?`),
                          body: L(`As DMs e as memórias de ${p.name} somem agora, sem esperar os 30 dias. O que ${p.name} disse nos canais fica, com o nome. Não dá pra desfazer.`, `${p.name}'s DMs and memories go now, without waiting the 30 days. What ${p.name} said in channels stays, with their name. This can't be undone.`),
                          confirm: L('Apagar agora', 'Delete now'),
                          danger: true
                        }).then((ok) => {
                          if (ok) void purgePerson(p.id).then(reload, (e: unknown) => toast(message(e)))
                        })
                      }
                    >
                      {L('Apagar agora', 'Delete now')}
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

// A removed person back: an invite that restores them (same DMs and memories).
function InviteBack({ person, owner, onDone }: { person: Person; owner: boolean; onDone: () => void }): ReactNode {
  const [link, setLink] = useState('')
  if (person.role === 'admin' && !owner) return null
  if (link) return <CopyLink link={link} />
  return (
    <button
      className="btn btn--sm"
      onClick={() =>
        void createInvite(person.role === 'admin' ? 'admin' : 'member', person.about, person.id).then(
          (r) => (setLink(inviteLink(r.code)), onDone()),
          (e: unknown) => toast(message(e))
        )
      }
    >
      {L('Convidar de volta', 'Invite back')}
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
        L(
          'Abrindo no app do Tucano. Se não abriu, instale o app em tucano.sh, ou copie o link em Pessoas › Conectar um celular e cole no app, em Configurações › Servidores.',
          "Opening in the Tucano app. If it didn't open, install it from tucano.sh, or copy the link in People › Connect a phone and paste it in the app, in Settings › Servers."
        )
      )
    })
    .catch(() => toast(L('Não consegui gerar o link pro app. Tente de novo.', "I couldn't make the link for the app. Try again.")))
}

export function OpenInAppButton({ primary }: { primary?: boolean }): ReactNode {
  if (!inBrowser()) return null
  return (
    <button className={`btn btn--sm${primary ? ' btn--primary' : ''}`} onClick={openInApp}>
      <Icon name="laptop" size={13} /> {L('Abrir no app do Tucano', 'Open in the Tucano app')}
    </button>
  )
}

// The link as a QR code, drawn here: nothing about it leaves the page.
export function Qr({ text }: { text: string }): ReactNode {
  const q = qrcode(0, 'M')
  q.addData(text)
  q.make()
  return <div className="device-qr" role="img" aria-label={L('QR code de conexão', 'Connection QR code')} dangerouslySetInnerHTML={{ __html: q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }) }} />
}

// On a server: the Tucano app on a phone signs in as me with a one-time code (src/server/pair-codes.ts).
// Each phone gets a key of its own; removing someone ends all of theirs.
function PhoneCard(): ReactNode {
  const me = useStore(youPerson)
  const [code, setCode] = useState<PairCode | null>(null)
  const [now, setNow] = useState(Date.now())
  const [error, setError] = useState('')
  const devices = me?.devices ?? 0
  const [before, setBefore] = useState(devices)
  useEffect(() => {
    if (!code) return
    const tick = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(tick)
  }, [code])
  // A new device of mine arrived (the people event counts keys): the code was used.
  useEffect(() => {
    if (code && devices > before) setCode(null)
  }, [devices])
  const make = (): void => {
    setError('')
    setBefore(devices)
    void fetch('./pair/new', { method: 'POST' })
      .then((r) => (r.ok ? (r.json() as Promise<PairCode>) : Promise.reject(new Error(String(r.status)))))
      .then((c) => (setCode(c), setNow(Date.now())))
      .catch(() => setError(L('Não consegui gerar o código. Tente de novo.', "I couldn't make the code. Try again.")))
  }
  const left = code ? Math.max(0, Math.ceil((code.expiresAt - now) / 1000)) : 0
  const copy = (text: string): void =>
    void navigator.clipboard.writeText(text).then(
      () => toast(L('Copiado', 'Copied')),
      () => toast(L('Não consegui copiar.', "I couldn't copy."))
    )
  return (
    <Card
      title={L('Conectar um celular', 'Connect a phone')}
      lead={L('Use o Tucano no iPhone com a sua conta daqui: suas DMs, suas aprovações e as perguntas que os agentes fazem pra você.', 'Use Tucano on an iPhone with your account here: your DMs, your approvals and the questions agents ask you.')}
      action={
        !code ? (
          <button className="btn btn--primary btn--sm" onClick={make}>
            <Icon name="plus" size={14} /> {L('Gerar código', 'Make a code')}
          </button>
        ) : undefined
      }
    >
      {code &&
        (left === 0 ? (
          <div className="row">
            <span className="small grow">{L('Esse código passou do prazo.', 'This code has expired.')}</span>
            <button className="btn btn--sm btn--primary" onClick={make}>
              {L('Gerar outro', 'Make another')}
            </button>
          </div>
        ) : (
          <div className="device-pair">
            <Qr text={code.link} />
            <div className="device-pair__text">
              <ol className="small steps-list">
                <li>{L('No iPhone, abra a Câmera ou o app do Tucano e aponte pro código.', 'On the iPhone, open the Camera or the Tucano app and point it at the code.')}</li>
                <li>{L('Toque em Abrir no Tucano e confirme.', 'Tap Open in Tucano and confirm.')}</li>
              </ol>
              <p className="muted small">
                {L('Vale uma vez, por mais', 'Good once, for')} {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}.
              </p>
              <div className="device-pair__actions">
                <button className="btn btn--sm btn--ghost" onClick={() => copy(code.link)}>
                  <Icon name="copy" size={13} /> {L('Copiar link do app', 'Copy the app link')}
                </button>
                <button className="btn btn--sm btn--ghost" onClick={() => copy(code.browser)}>
                  <Icon name="globe" size={13} /> {L('Copiar link do navegador', 'Copy the browser link')}
                </button>
                <button className="btn btn--sm btn--ghost" onClick={() => setCode(null)}>
                  {L('Cancelar', 'Cancel')}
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
      title: L('Desconectar este navegador?', 'Disconnect this browser?'),
      body: L('Ele sai da sua conta agora. Pra voltar, gere um código em outro aparelho conectado ou peça um novo convite.', "It signs out of your account now. To come back, make a code on another connected device or ask for a new invite."),
      confirm: L('Desconectar', 'Disconnect'),
      danger: true
    }).then((ok) => ok && go())
  }
  return (
    <>
      <p className="muted small">{lead ?? L(`Você está conectado em ${count} aparelho${count > 1 ? 's' : ''}.`, `You're signed in on ${count} device${count > 1 ? 's' : ''}.`)}</p>
      {list.length > 0 && (
        <div className="table">
          {list.map((d) => (
            <div key={d.id} className="table__row">
              <div className="grow person-row__who">
                <span>
                  <strong>{d.label === 'convite' ? L('Navegador do convite', 'Browser from the invite') : d.label}</strong>
                  {d.current && <span className="muted"> {L('(este)', '(this one)')}</span>}
                </span>
                <span className="muted small">
                  {[L(`adicionado ${ago(d.createdAt)}`, `added ${ago(d.createdAt)}`), d.seenAt ? L(`visto ${ago(d.seenAt)}`, `seen ${ago(d.seenAt)}`) : L('nunca usado', 'never used')].join(' · ')}
                </span>
              </div>
              <button className="btn btn--ghost btn--sm" onClick={() => disconnect(d)}>
                {L('Desconectar', 'Disconnect')}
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
  const [to, setTo] = useState(others[0]?.id ?? '')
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
    <Card title={L('Você', 'You')}>
      <div className="row row--center me-photo">
        <MeAvatar initials={initials(me.name)} picture={me.picture} size={52} />
        <div className="grow">
          <strong>{L('Sua foto', 'Your picture')}</strong>
          <p className="muted small">{L('Aparece no lugar das suas iniciais: num círculo, onde um agente é um quadrado com olhos.', 'Shows in place of your initials: in a circle, where an agent is a square with eyes.')}</p>
        </div>
        <button className="btn btn--sm" onClick={photo.pick}>
          {me.picture ? L('Trocar', 'Change') : L('Escolher uma foto', 'Pick a picture')}
        </button>
        {me.picture && (
          <button className="btn btn--sm btn--ghost" onClick={photo.clear}>
            {L('Tirar', 'Remove')}
          </button>
        )}
        {photo.field}
      </div>
      <div className="grid2">
        <Field label={L('Como os agentes te chamam', 'What the agents call you')}>
          <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={L('O que você faz', 'What you do')} hint={L('Os agentes leem isso pra saber com quem falam.', 'The agents read this to know who they talk to.')}>
          <input value={about} maxLength={200} placeholder={L('Ex.: cuida do financeiro', 'E.g. handles finance')} onChange={(e) => setAbout(e.target.value)} />
        </Field>
      </div>
      <div className="row row--end">
        {error && <span className="note note--error">{error}</span>}
        {saved && <span className="note note--ok">{L('Salvo', 'Saved')}</span>}
        <button className="btn btn--sm" disabled={!dirty || !name.trim()} onClick={save}>
          {L('Salvar', 'Save')}
        </button>
      </div>
      {others.length > 0 && (
        <div className="key-row">
          <Icon name="users" />
          <div className="grow">
            <strong>{L('Quem me cobre', 'Who covers for me')}</strong>
            <p className="muted small">
              {covering
                ? L(`${covering.name} responde e aprova por você até ${time(me.delegateUntil!)}.`, `${covering.name} answers and approves for you until ${time(me.delegateUntil!)}.`)
                : L('Enquanto você estiver fora, alguém responde às perguntas e decide as aprovações que seriam suas.', "Choose who handles your questions and approvals while you are away.")}
            </p>
            {!covering && left && <p className="access-cover-hint small">{L('Quem não vê todo o time não aparece aqui: cobrir você é decidir aprovações de qualquer agente.', 'Only people who can see the whole team are listed; they may need to approve actions from any agent.')}</p>}
            {!covering && (
              <div className="row row--center cover-row">
                <select value={to} aria-label={L('Quem', 'Who')} onChange={(e) => setTo(e.target.value)}>
                  {others.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <span className="small muted">{L('até', 'until')}</span>
                <input type="date" value={until} min={dateInput(Date.now())} onChange={(e) => setUntil(e.target.value)} />
              </div>
            )}
          </div>
          {covering ? (
            <button className="btn btn--sm" onClick={() => void setDelegation(null).catch((e: unknown) => toast(message(e)))}>
              {L('Voltei', 'I’m back')}
            </button>
          ) : (
            <button className="btn btn--sm" disabled={!to || !until} onClick={cover}>
              {L('Combinar', 'Set')}
            </button>
          )}
        </div>
      )}
    </Card>
  )
}

// ---------- Settings › Atividade ----------

const KINDS = (): [string, string][] => [
  ['', L('Tudo', 'Everything')],
  ['person', L('Pessoas', 'People')],
  ['invite', L('Convites', 'Invites')],
  ['approval', L('Aprovações', 'Approvals')],
  ['agent', L('Agentes', 'Agents')],
  ['connector', L('Conectores', 'Connectors')],
  ['skill', 'Skills'],
  ['routine', L('Rotinas', 'Routines')],
  ['channel', L('Canais', 'Channels')],
  ['document', L('Documentos', 'Documents')],
  ['proposal', L('Propostas', 'Proposals')]
]

// What removing someone does, said before it's done. A DM's routines stay with its person (off) for
// the 30 days, like the DM; the others go to the owner (db.handOver).
export const removalText = (name: string): string =>
  L(
    `O acesso de ${name} acaba agora, em todos os aparelhos. Os agentes e as rotinas fora das DMs passam pro dono do Tucano; as aprovações pendentes ficam com os admins.\n\nAs DMs de ${name} (com as rotinas que estão nelas, paradas) e as memórias ficam guardadas por 30 dias: um novo convite que traz a pessoa de volta devolve tudo. Depois disso, são apagadas.`,
    `${name}'s access ends now, on every device. Their agents and the routines outside DMs go to the Tucano's owner; pending approvals go to the admins.\n\n${name}'s DMs (with the routines in them, stopped) and memories are kept for 30 days: an invite that brings them back restores everything. After that, they're deleted.`
  )

// "Ana aprovou um pedido de Leo", in words, from what the log kept. Tools as the approval card says them.
// Only the owner manages admins: an admin's invite is theirs to revoke.
export const canRevoke = (invite: Pick<Invite, 'role'>, me: Pick<Person, 'role'> | undefined): boolean => !!me && (me.role === 'owner' || (me.role === 'admin' && invite.role !== 'admin'))

export function activityText(e: ActivityEntry, s: Pick<State, 'people' | 'agents'>, removed: Map<string, string>): string {
  const d = e.detail ?? {}
  const who = (id: unknown): string => (typeof id === 'string' ? (personById(s, id)?.name ?? removed.get(id) ?? L('alguém', 'someone')) : L('alguém', 'someone'))
  const agent = (id: unknown): string => (typeof id === 'string' ? (s.agents.find((a) => a.id === id)?.name ?? L('um agente', 'an agent')) : L('um agente', 'an agent'))
  const named = typeof d['name'] === 'string' ? (d['name'] as string) : ''
  const role = (r: unknown): string => (r === 'admin' || r === 'member' || r === 'owner' ? roleLabel(r).toLowerCase() : String(r))
  const tool = toolWords(String(d['tool'] ?? ''))
  switch (e.kind) {
    case 'person.joined':
      return L(`entrou como ${role(d['role'])}`, `joined as ${role(d['role'])}`)
    case 'person.restored':
      return L('voltou ao Tucano', 'came back')
    case 'person.removed':
      return L(`removeu ${named || who(e.target)}`, `removed ${named || who(e.target)}`)
    case 'person.role':
      return L(`mudou o papel de ${who(e.target)} pra ${role(d['to'])}`, `changed ${who(e.target)}'s role to ${role(d['to'])}`)
    case 'person.access':
      return L(`mudou o que ${who(e.target)} vê`, `changed what ${who(e.target)} sees`)
    case 'person.delegation':
      return d['to'] ? L(`pediu pra ${who(d['to'])} cobrir até ${typeof d['until'] === 'number' ? time(d['until']) : '…'}`, `asked ${who(d['to'])} to cover until ${typeof d['until'] === 'number' ? time(d['until']) : '…'}`) : L('voltou a responder por si', 'is answering for themselves again')
    case 'person.purged':
      return L(`apagou os dados de ${named || who(e.target)}`, `deleted ${named || who(e.target)}'s data`)
    case 'invite.created':
      return d['restore'] ? L(`convidou ${who(d['restore'])} de volta`, `invited ${who(d['restore'])} back`) : L(`criou um convite de ${role(d['role'])}`, `created a ${role(d['role'])} invite`)
    case 'invite.revoked':
      return L('revogou um convite', 'revoked an invite')
    case 'approval.decided':
      return L(`${d['decision'] === 'approved' ? 'aprovou' : 'recusou'} ${agent(d['agentId'])} usar ${tool} no ${String(d['connector'] ?? '')}`, `${d['decision'] === 'approved' ? 'approved' : 'refused'} ${agent(d['agentId'])} using ${tool} in ${String(d['connector'] ?? '')}`)
    case 'approval.always':
      return L(`deixou usar ${tool} no ${String(d['connector'] ?? '')} sem pedir`, `allowed ${tool} in ${String(d['connector'] ?? '')} without asking`)
    case 'proposal.forwarded':
      return L('pediu a um admin pra aplicar uma proposta do Tuca', 'asked an admin to apply a Tuca proposal')
    case 'team.imported':
      return L('importou um time', 'imported a team')
    case 'wiki.source_removed':
      return typeof d['title'] === 'string' ? L(`apagou a fonte “${d['title']}” da wiki`, `deleted the source “${d['title']}” from the wiki`) : d['private'] ? L('apagou uma fonte da wiki que veio de uma conversa privada', 'deleted a wiki source that came from a private conversation') : L('apagou uma fonte da wiki', 'deleted a wiki source')
    case 'channel.deleted':
      return named ? L(`excluiu o canal #${named}`, `deleted the #${named} channel`) : d['closed'] ? L('excluiu um grupo fechado', 'deleted a closed group') : L('excluiu um canal', 'deleted a channel')
    case 'channel.created':
      if (d['closed']) return L('criou um grupo fechado', 'made a closed group')
      break
    case 'agent.owner':
      return L(`pôs ${String(d['to'] ?? 'outra pessoa')} pra cuidar de ${named || 'um agente'}`, `put ${String(d['to'] ?? 'someone else')} to look after ${named || 'an agent'}`)
    case 'document.to_personal':
      return named ? L(`levou o documento “${named}”${typeof d['folder'] === 'string' && d['folder'] ? `, de ${d['folder']},` : ''} para a pasta pessoal`, `took the document “${named}”${typeof d['folder'] === 'string' && d['folder'] ? `, from ${d['folder']},` : ''} to their personal folder`) : L('levou um documento para a pasta pessoal', 'took a document to their personal folder')
    case 'document.folder_access':
      return named ? L(`mudou quem vê a pasta “${named}” em Documentos`, `changed who sees the folder “${named}” in Documents`) : L('mudou quem vê uma pasta em Documentos', 'changed who sees a folder in Documents')
    case 'dm.deleted':
      return L('apagou uma conversa privada', 'deleted a private conversation')
    case 'vault_key.imported':
      return L(`importou ${String(d['count'] ?? '')} chaves pro Cofre`, `imported ${String(d['count'] ?? '')} keys into the Vault`)
    case 'document.deleted':
      return named ? L(`apagou de vez o documento “${named}”${typeof d['folder'] === 'string' && d['folder'] ? `, de ${d['folder']}` : ''}`, `deleted the document “${named}” for good${typeof d['folder'] === 'string' && d['folder'] ? `, from ${d['folder']}` : ''}`) : L('apagou um documento de vez', 'deleted a document for good')
    case 'channel.summary_edited':
      return L('editou o resumo de um canal', "edited a channel's summary")
  }
  const [thing, verb] = e.kind.split('.')
  const noun = ({ vault_key: L('a chave do Cofre', 'Vault key'), vault_login: L('o login do Cofre', 'Vault login'), agent: L('o agente', 'agent'), connector: L('o conector', 'connector'), skill: L('a skill', 'skill'), routine: L('a rotina', 'routine'), channel: L('o canal', 'channel') } as Record<string, string>)[thing ?? ''] ?? thing
  const did = ({ created: L('criou', 'created'), updated: L('mudou', 'changed'), removed: L('removeu', 'removed'), archived: L('arquivou', 'archived'), deleted: L('excluiu', 'deleted'), restored: L('reativou', 'restored'), decided: L('decidiu', 'decided') } as Record<string, string>)[verb ?? ''] ?? verb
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
  const name = (id?: string): string => (id ? (personById(s, id)?.name ?? removed.get(id) ?? L('Alguém', 'Someone')) : 'Tucano')
  return (
    <Card title={L('Atividade', 'Activity')} lead={L('Quem fez o quê no Tucano. O que se diz nas DMs nunca aparece aqui.', "Who did what in this Tucano. What’s said in DMs never shows here.")}>
      <div className="row activity-filters">
        <select value={personId} aria-label={L('Pessoa', 'Person')} onChange={(e) => setPersonId(e.target.value)}>
          <option value="">{L('Todas as pessoas', 'Everyone')}</option>
          {s.people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <select value={kind} aria-label={L('Tipo', 'Kind')} onChange={(e) => setKind(e.target.value)}>
          {KINDS().map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {entries.length === 0 ? (
        <p className="muted small">{L('Nada por aqui ainda.', 'Nothing here yet.')}</p>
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
            {L('Mais antigos', 'Older')}
          </button>
        </div>
      )}
    </Card>
  )
}
