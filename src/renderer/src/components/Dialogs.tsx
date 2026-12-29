// Small windows over the app (a channel's members and settings) and the
// right-click menu. Which window is open lives in the store, so the sidebar's
// menu and the channel's header open the same ones.
import { L } from '../../../shared/lang'
import { Fragment, useLayoutEffect, useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent as KeyEvent, type ReactNode } from 'react'
import { canClearHistory, toast, pairOther, personName, conversationTitle, agentById, amAdmin, mentionsOnly, archiveAgent, canEditChannel, completoStart, deleteAgent, initials, isTeam, keepsChannel, leaveChannel, roleLabel, setChannelPeople, makeWithTuca, openPair, openThread, openTuca, createChannel, finishConnectorAuth, getState, navigate, openDialog, openDm, renameChannel, setChannelMembers, setThreads, setTopic, shortcut, teamMode, useStore, type Agent, type Conversation, type State, type View } from '../store'
import { AgentAvatar, Icon, MeAvatar, type IconName } from './ui'
import { searchClosed, used } from '../usage'
import { WorkspaceManager } from './WorkspaceManager'
import { WorkspacePage } from './WorkspacePage'
import { Modal } from './Modal'
import { LoginHost } from './LoginTerminal'
import { FeedbackDialog } from './Feedback'
import { STORE } from '../../../shared/store'
import { call } from '../rpc'
import type { MessageHit, Person } from '../../../shared/types'

const message = (e: unknown): string => (e instanceof Error ? e.message.replace(/^Error invoking.*?: /, '') : String(e))

export function Dialogs(): ReactNode {
  return (
    <>
      <DialogBody />
      <ConfirmHost />
      <LoginHost />
    </>
  )
}

// ---------- asking before something is deleted, archived or removed ----------
// confirmDialog({ title, body, confirm, danger }) opens a small window over the app and
// resolves true when the person clicks the confirm button (named with the verb and the
// thing: “Excluir #lancamento”), false on Cancelar, Esc or a click outside. danger is for
// what can't be undone: red button, and Cancelar holds the focus so Enter doesn't destroy.
// typeToConfirm: what has to be typed before the confirm button works (an agent's name, for a deletion for good).
// Given but blank, there is nothing to type and the button stays off: only leaving it out asks for nothing.
type Ask = { title: string; body?: string; confirm: string; danger?: boolean; typeToConfirm?: string; resolve: (ok: boolean) => void }
let asking: Ask | null = null
const askListeners = new Set<() => void>()
const setAsking = (a: Ask | null): void => {
  asking = a
  askListeners.forEach((l) => l())
}

export function confirmDialog(o: { title: string; body?: string; confirm: string; danger?: boolean; typeToConfirm?: string }): Promise<boolean> {
  asking?.resolve(false)
  return new Promise((resolve) => setAsking({ ...o, resolve }))
}

export async function confirmClearHistory(id: string): Promise<boolean> {
  const s = getState()
  const c = s.conversations.find((x) => x.id === id)
  if (!c || !canClearHistory(s, id)) return false
  const ok = await confirmDialog({
    title: L('ui.conversation.clearTitle', { name: conversationTitle(s, c) }),
    body: L('ui.conversation.clearBody'),
    confirm: L('ui.conversation.clearHistory'),
    danger: true
  })
  if (!ok) return false
  try {
    await call('clearConversation', { id })
    return true
  } catch (e) {
    toast(message(e))
    return false
  }
}

export function ClearHistoryButton({ id, className = 'btn btn--ghost btn--sm' }: { id: string; className?: string }): ReactNode {
  if (!useStore((s) => canClearHistory(s, id))) return null
  return <button type="button" className={className} onClick={() => void confirmClearHistory(id)}>{L('ui.conversation.clearHistory')}</button>
}

function ConfirmHost(): ReactNode {
  const ask = useSyncExternalStore(
    (l) => {
      askListeners.add(l)
      return () => askListeners.delete(l)
    },
    () => asking
  )
  if (!ask) return null
  return <ConfirmBody key={ask.title} ask={ask} />
}

function ConfirmBody({ ask }: { ask: Ask }): ReactNode {
  const [typed, setTyped] = useState('')
  const wanted = ask.typeToConfirm?.trim()
  const blocked = wanted !== undefined && (!wanted || typed.trim().toLowerCase() !== wanted.toLowerCase())
  const answer = (ok: boolean): void => {
    if (asking !== ask) return
    setAsking(null)
    ask.resolve(ok)
  }
  return (
    <Modal usage="confirm" title={ask.title} onClose={() => answer(false)}>
      {ask.body?.split('\n\n').map((p, i) => (
        <p key={i} className="small modal__lead">
          {p}
        </p>
      ))}
      {wanted && (
        <label className="field">
          <span className="small">{L('ui.dialogs.typeTypetoconfirmToConfirm', { typeToConfirm: wanted })}</span>
          <input autoFocus value={typed} spellCheck={false} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !blocked && answer(true)} />
        </label>
      )}
      <footer className="modal__foot">
        <span className="grow" />
        <button className="btn btn--ghost btn--sm" autoFocus={ask.danger && !wanted} onClick={() => answer(false)}>
          {L('ui.dialogs.cancel')}
        </button>
        <button className={`btn btn--sm ${ask.danger ? 'btn--danger' : 'btn--primary'}`} autoFocus={!ask.danger} disabled={blocked} onClick={() => answer(true)}>
          {ask.confirm}
        </button>
      </footer>
    </Modal>
  )
}

function DialogBody(): ReactNode {
  const dialog = useStore((s) => s.dialog)
  const conv = useStore((s) => (s.dialog && 'id' in s.dialog ? s.conversations.find((c) => c.id === (s.dialog as { id: string }).id) : undefined))
  const close = (): void => openDialog(null)
  if (dialog?.kind === 'workspaces') {
    const { edit, copy } = dialog
    if (edit) return <WorkspacePage key={edit} id={edit} onClose={close} />
    // Not copying after all goes back to the workspace it was asked from.
    return <WorkspaceManager onClose={copy ? () => openDialog({ kind: 'workspaces', edit: copy }) : close} create={dialog.create} copy={copy} />
  }
  if (dialog?.kind === 'shortcuts') return <Shortcuts onClose={close} />
  if (dialog?.kind === 'search') return <Search key={dialog.conversationId} conversationId={dialog.conversationId} onClose={close} />
  if (dialog?.kind === 'archived') return <Archived onClose={close} />
  if (dialog?.kind === 'oauth') return <OAuthDialog id={dialog.id} url={dialog.url} onClose={close} />
  if (dialog?.kind === 'feedback') return <FeedbackDialog {...(dialog.image ? { image: dialog.image } : {})} {...(dialog.draft ? { draft: dialog.draft } : {})} {...(dialog.from ? { from: dialog.from } : {})} onClose={close} />
  if (dialog?.kind === 'new-channel') return <SettingsDialog onClose={() => getState().dialog?.kind === 'new-channel' && close()} />
  if (!dialog || !conv) return null
  if (dialog.kind === 'members') return <MembersDialog id={conv.id} name={conv.name} members={conv.members} onClose={close} />
  if (dialog.kind === 'channel-people') return <ChannelPeopleDialog conv={conv} onClose={close} />
  return <SettingsDialog conv={conv} onClose={close} />
}

// A channel's name, topic and where its agents answer; a DM's, only where. Without `conv`, a new channel.
function SettingsDialog({ conv, onClose }: { conv?: Conversation; onClose: () => void }): ReactNode {
  const dmName = useStore((s) => (conv?.kind === 'dm' && conv.members[0] ? agentById(s, conv.members[0])?.name : undefined))
  const channel = conv?.kind !== 'dm'
  // A channel's name and topic are its maker's and the admins'; anyone else only sees them.
  // Where a DM's agent answers is up to whoever is in it.
  const editable = useStore((s) => !conv || conv.kind === 'dm' || canEditChannel(s, conv))
  // With more than one person, a channel's agents answer in a thread of the message that called them: no choice to make.
  const calledOnly = useStore(mentionsOnly) && channel
  const [name, setName] = useState(conv?.name ?? '')
  const [topic, setTopicText] = useState(conv?.topic ?? '')
  const [threads, setThreadsOn] = useState(!!conv?.threads)
  const [error, setError] = useState<string | null>(null)
  // Saving with no name: the field shakes and goes red, instead of nothing happening.
  const [invalid, setInvalid] = useState(false)
  const [shaking, setShaking] = useState(false)
  const save = (): void => {
    if (channel && !name.trim()) return void (setInvalid(true), setShaking(true))
    const done = !conv
      ? createChannel(name, threads)
      : Promise.all([
          channel && editable && name.trim() !== conv.name ? renameChannel(conv.id, name) : undefined,
          channel && editable && topic.trim() !== (conv.topic ?? '') ? setTopic(conv.id, topic) : undefined,
          editable && threads !== !!conv.threads ? setThreads(conv.id, threads) : undefined
        ])
    done.then(onClose, (e: unknown) => setError(message(e)))
  }
  const enter = (e: KeyEvent): void => void (e.key === 'Enter' && save())
  const choices = [
    { on: false, label: L('ui.dialogs.inTheConversationLikeAChat'), about: L('ui.dialogs.answersComeRightBelowThe') },
    { on: true, label: L('ui.dialogs.inThreadsOnePerMessage'), about: L('ui.dialogs.eachMessageOpensAThreadOn') }
  ]
  const title = !conv ? L('ui.dialogs.newChannel') : channel ? L('ui.dialogs.nameSettings', { name: conv.name }) : L('ui.dialogs.conversationWithTheAgent', { dmName, hasDmName: dmName != null })
  return (
    <Modal usage="channel" title={title} onClose={onClose}>
      {channel && (
        <label className="field">
          <span className="field__label">{L('ui.dialogs.name')}</span>
          <span className={`row row--center modal__input ${invalid ? 'is-invalid' : ''} ${shaking ? 'is-shaking' : ''}`} onAnimationEnd={() => setShaking(false)}>
            <span className="muted">#</span>
            <input autoFocus className="grow" value={name} readOnly={!editable} onChange={(e) => (setName(e.target.value), setInvalid(false))} onKeyDown={enter} />
          </span>
          <span className="hint">
            {conv
              ? L('ui.dialogs.lowercaseAndHyphensAppLaunch')
              : L('ui.dialogs.lowercaseAndHyphensPayments')}
          </span>
        </label>
      )}
      {channel && conv && (
        <label className="field">
          <span className="field__label">{L('ui.dialogs.topic')}</span>
          <span className="row row--center modal__input">
            <input className="grow" value={topic} readOnly={!editable} onChange={(e) => setTopicText(e.target.value)} onKeyDown={enter} />
          </span>
          <span className="hint">
            {editable
              ? L('ui.dialogs.oneLineChannelDescription')
              : L('ui.dialogs.nameTopicAndAgentsAreChanged')}
          </span>
        </label>
      )}
      {editable && calledOnly && (
        <div className="field">
          <span className="field__label">{L('ui.dialogs.whereTheAgentsAnswer')}</span>
          <span className="hint">{L('ui.dialogs.withMoreThanOnePersonInThe')}</span>
        </div>
      )}
      {editable && !calledOnly && <div className="field">
        <span className="field__label" id="answers-where">
          {L('ui.dialogs.whereTheAgentsAnswer')}
        </span>
        <div className="choices" role="radiogroup" aria-labelledby="answers-where">
          {choices.map((c) => (
            <button key={String(c.on)} type="button" role="radio" aria-checked={threads === c.on} className={`choice ${threads === c.on ? 'is-on' : ''}`} onClick={() => setThreadsOn(c.on)}>
              <b>{c.label}</b>
              <small>{c.about}</small>
            </button>
          ))}
        </div>
        <span className="hint">{L('ui.dialogs.youCanOpenAThreadOnAMessage')}</span>
      </div>}
      {error && <p className="field__error">{error}</p>}
      <footer className="modal__foot">
        {conv && <ClearHistoryButton id={conv.id} />}
        <span className="grow" />
        <button className="btn btn--ghost btn--sm" onClick={onClose}>
          {L('ui.dialogs.cancel')}
        </button>
        <button className="btn btn--primary btn--sm" disabled={channel && !name.trim()} onClick={save}>
          {conv ? L('ui.dialogs.save') : L('ui.dialogs.createChannel')}
        </button>
      </footer>
    </Modal>
  )
}

// Who is in the channel: a row per agent, on or off, saved together.
// Who reads a channel: everyone, or only the people picked (the owner and the admins too, unless they are in
// it). Whoever looks after it changes this; anyone in a closed one may leave, and its keeper says who looks
// after it next. The same rules Leve's groups have (components/leve/team/Group.tsx).
function ChannelPeopleDialog({ conv, onClose }: { conv: Conversation; onClose: () => void }): ReactNode {
  const people = useStore((s) => s.people)
  const you = useStore((s) => s.you)
  const mayEdit = useStore((s) => canEditChannel(s, conv))
  const keeper = useStore((s) => keepsChannel(s, conv))
  const keptBy = conv.createdBy ?? people.find((p) => p.role === 'owner')?.id
  const others = people.filter((p) => p.id !== you)
  const inIt = conv.people?.map((p) => p.id) ?? []
  const [everyone, setEveryone] = useState(!conv.people)
  const [picked, setPicked] = useState<string[]>(inIt.filter((p) => p !== you))
  const [next, setNext] = useState(conv.people?.find((p) => p.id !== you)?.id ?? '')
  const [error, setError] = useState<string | null>(null)
  // What was said to its people stays theirs: a closed channel that had someone else never opens again.
  const locked = !!conv.people && conv.people.length > 1
  const toggle = (id: string): void => setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id])
  const fail = (e: unknown): void => setError(message(e))
  // Whoever saves it stays in it: closing someone else's open channel doesn't shut them out of it.
  const save = (): void => void setChannelPeople(conv.id, everyone ? null : [you, ...picked]).then(onClose, fail)
  const rest = inIt.filter((p) => p !== you)
  const leave = (): void =>
    void leaveChannel(conv.id, keeper && rest.length ? next : undefined).then(() => {
      onClose()
      if (rest.length) navigate(completoStart(getState()))
    }, fail)
  return (
    <Modal usage="channel_people" title={L('ui.dialogs.whoReadsName', { name: conv.name })} onClose={onClose}>
      <p className="muted small modal__lead">
        {conv.people
          ? L('ui.dialogs.onlyThePeoplePickedReadThis')
          : L('ui.dialogs.wholeTeamReadsThisChannel')}
      </p>
      <div className="member-list">
        {mayEdit && (
          <button className={`member ${everyone ? 'is-on' : ''}`} disabled={locked} onClick={() => setEveryone(!everyone)}>
            <Icon name="users" size={18} />
            <span className="member__text grow">
              <strong>{L('ui.dialogs.wholeTeam')}</strong>
              {locked && <span className="muted small">{L('ui.dialogs.closedChannelThatHadOther')}</span>}
            </span>
            <span className="member__check">{everyone && <Icon name="check" size={13} />}</span>
          </button>
        )}
        {(mayEdit ? others : people.filter((p) => inIt.includes(p.id))).map((p) => {
          const on = mayEdit ? everyone || picked.includes(p.id) : true
          return (
            <button key={p.id} className={`member ${on ? 'is-on' : ''}`} disabled={!mayEdit || everyone} onClick={() => toggle(p.id)}>
              <MeAvatar initials={initials(p.name)} picture={p.picture} size={28} />
              <span className="member__text grow">
                <strong>{p.id === you ? L('ui.dialogs.you') : p.name}</strong>
                <span className="muted small">{[roleLabel(p.role), conv.people && p.id === keptBy ? L('ui.dialogs.looksAfterTheChannel') : ''].filter(Boolean).join(' · ')}</span>
              </span>
              <span className="member__check">{on && <Icon name="check" size={13} />}</span>
            </button>
          )
        })}
      </div>
      {conv.people && inIt.includes(you) && (
        <div className="field">
          {keeper && rest.length > 0 && (
            <label className="field">
              <span className="muted small">{L('ui.dialogs.toLeavePickWhoLooksAfter')}</span>
              <select value={next} onChange={(e) => setNext(e.target.value)}>
                {rest.map((p) => (
                  <option key={p} value={p}>
                    {people.find((x) => x.id === p)?.name ?? p}
                  </option>
                ))}
              </select>
            </label>
          )}
          {rest.length === 0 && <span className="muted small">{L('ui.dialogs.onlyYouAreHereLeavingSets')}</span>}
        </div>
      )}
      {error && <p className="field__error">{error}</p>}
      <footer className="modal__foot">
        {conv.people && inIt.includes(you) && (
          <button className="btn btn--ghost btn--sm" style={{ color: 'var(--danger)' }} onClick={leave}>
            {rest.length ? L('ui.dialogs.leaveTheChannel') : L('ui.dialogs.setTheChannelAside')}
          </button>
        )}
        <span className="grow" />
        <button className="btn btn--ghost btn--sm" onClick={onClose}>
          {mayEdit ? L('ui.dialogs.cancel') : L('ui.dialogs.close')}
        </button>
        {mayEdit && (
          <button className="btn btn--primary btn--sm" onClick={save}>
            {L('ui.dialogs.save')}
          </button>
        )}
      </footer>
    </Modal>
  )
}

function MembersDialog({ id, name, members, onClose }: { id: string; name: string; members: string[]; onClose: () => void }): ReactNode {
  const agents = useStore((s) => s.agents.filter(isTeam))
  const [picked, setPicked] = useState<string[]>(members)
  const [error, setError] = useState<string | null>(null)
  const toggle = (a: string): void => setPicked(picked.includes(a) ? picked.filter((x) => x !== a) : [...picked, a])
  const changed = picked.length !== members.length || picked.some((a) => !members.includes(a))
  // Archived agents can't be shown, so they don't show up in the count either (they stay picked: saving keeps them in the channel).
  const inRoom = picked.filter((a) => agents.some((x) => x.id === a))
  return (
    <Modal usage="channel_agents" title={L('ui.dialogs.agentsInName', { name })} onClose={onClose}>
      <p className="muted small modal__lead">{L('ui.dialogs.whoeverIsInTheChannelReads')}</p>
      <div className="member-list">
        {agents.map((a) => {
          const on = picked.includes(a.id)
          return (
            <button key={a.id} className={`member ${on ? 'is-on' : ''}`} onClick={() => toggle(a.id)}>
              <AgentAvatar agent={a} size={28} />
              <span className="member__text grow">
                <strong>{a.name}</strong>
                <span className="muted small">
                  @{a.handle}
                  {a.role ? ` · ${a.role}` : ''}
                </span>
              </span>
              <span className="member__check">{on && <Icon name="check" size={13} />}</span>
            </button>
          )
        })}
      </div>
      {error && <p className="field__error">{error}</p>}
      <footer className="modal__foot">
        <span className="muted small">
          {inRoom.length} {inRoom.length === 1 ? L('ui.dialogs.agent') : L('ui.dialogs.agents')}
        </span>
        <button className="btn btn--ghost btn--sm" onClick={onClose}>
          {L('ui.dialogs.cancel')}
        </button>
        <button className="btn btn--primary btn--sm" disabled={!changed} onClick={() => setChannelMembers(id, picked).then(onClose, (e: unknown) => setError(message(e)))}>
          {L('ui.dialogs.save')}
        </button>
      </footer>
    </Modal>
  )
}

// Signing a connector in on a server: the authorization page opens here, and its
// last stop (the server's loopback, which this browser can't reach) is pasted back.
function OAuthDialog({ id, url, onClose }: { id: string; url: string; onClose: () => void }): ReactNode {
  const name = useStore((s) => s.connectors.find((c) => c.id === id)?.name ?? L('ui.dialogs.connector'))
  // Connected some other way (the callback reached the server after all): nothing left to paste.
  // On a connector that is each person's, it is my own account that connects: the connector itself has none.
  const connected = useStore((s) => {
    const c = s.connectors.find((x) => x.id === id)
    return (c?.scope === 'person' ? c.mine?.status : c?.status) === 'connected'
  })
  useEffect(() => {
    if (connected) onClose()
  }, [connected, onClose])
  const [pasted, setPasted] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // A server on its https address gets the provider's answer itself (src/server's /oauth/callback):
  // nothing to paste, this closes when the connector is in.
  const automatic = (() => {
    try {
      return !!new URL(url).searchParams.get('redirect_uri')?.startsWith(`${location.origin}/oauth/callback`)
    } catch {
      return false
    }
  })()
  const finish = (): void => {
    if (!pasted.trim() || busy) return
    setBusy(true)
    setError(null)
    finishConnectorAuth(pasted).then(
      (ok) => (ok ? onClose() : (setError(L('ui.dialogs.thisAuthorizationRequest')), setBusy(false))),
      (e: unknown) => (setError(message(e)), setBusy(false))
    )
  }
  return (
    <Modal usage="sign_in" title={L('ui.dialogs.connectName', { name })} onClose={onClose}>
      <p className="small modal__lead">
        {L('ui.dialogs.n1OpenTheAuthorizationPage')}
      </p>
      <p>
        <a className="btn btn--primary btn--sm" href={url} target="_blank" rel="noopener noreferrer">
          {L('ui.dialogs.openTheAuthorizationPage')}
        </a>
      </p>
      {automatic ? (
        <p className="small muted">{L('ui.dialogs.n2OnceYouAllowItComeBackHere')}</p>
      ) : (
        <label className="field">
          <span className="field__label">{L('ui.dialogs.n2PasteTheAddressItEndedOn')}</span>
          <span className="row row--center modal__input">
            <input autoFocus className="grow" placeholder="http://127.0.0.1:…/oauth/callback?code=…" value={pasted} onChange={(e) => setPasted(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && finish()} />
          </span>
          <span className="hint">
            {L('ui.dialogs.afterYouAllowItA127001Page')}
          </span>
        </label>
      )}
      {error && <p className="field__error">{error}</p>}
      <footer className="modal__foot">
        <span className="grow" />
        <button className="btn btn--ghost btn--sm" onClick={onClose}>
          {L('ui.dialogs.cancel')}
        </button>
        {!automatic && (
          <button className="btn btn--primary btn--sm" disabled={!pasted.trim() || busy} onClick={finish}>
            {L('ui.dialogs.finish')}
          </button>
        )}
      </footer>
    </Modal>
  )
}

// Deleting an archived agent for good, asked with its name typed in: the agents page and the archived list both ask this.
// An imported agent can have no name: then its @handle, which every agent has, is shown and typed instead.
export function confirmDeleteAgent(agent: Pick<Agent, 'handle' | 'id' | 'name'>): Promise<boolean> {
  const handle = agent.handle.trim()
  const called = agent.name.trim() || (handle && `@${handle}`)
  const name = called || L('ui.pages.agent')
  return confirmDialog({
    title: L('ui.dialogs.deleteNameForGood', { name }),
    body: L('ui.dialogs.messagesWrittenByNameRemain', { name }),
    confirm: L('ui.dialogs.deleteName', { name }),
    danger: true,
    typeToConfirm: called
  }).then((ok) => {
    if (ok) void deleteAgent(agent.id)
    return ok
  })
}

// The agents taken out of the sidebar, to see, bring back or delete for good.
function Archived({ onClose }: { onClose: () => void }): ReactNode {
  const agents = useStore((s) => s.agents.filter((a) => a.archived && !a.deleted))
  const admin = useStore(amAdmin)
  return (
    <Modal usage="archived_agents" title={L('ui.dialogs.archivedAgents')} onClose={onClose}>
      <p className="muted small modal__lead">{L('ui.dialogs.theyDontReplyDontRunRoutines')}</p>
      {agents.length === 0 ? (
        <p className="muted small">{L('ui.dialogs.noArchivedAgents')}</p>
      ) : (
        <div className="member-list">
          {agents.map((a) => (
            <div key={a.id} className="member">
              <AgentAvatar agent={a} size={28} />
              <span className="member__text grow">
                <strong>{a.name}</strong>
                <span className="muted small">
                  @{a.handle}
                  {a.role ? ` · ${a.role}` : ''}
                </span>
              </span>
              <button
                className="btn btn--sm btn--ghost"
                onClick={() => {
                  onClose()
                  navigate({ kind: 'agent', id: a.id })
                }}
              >
                {L('ui.dialogs.see')}
              </button>
              <button className="btn btn--sm" onClick={() => void archiveAgent(a.id, false)}>
                {L('ui.dialogs.reactivate')}
              </button>
              {admin && a.kind !== 'tuca' && (
                <button className="btn btn--sm btn--ghost member__delete" title={L('ui.dialogs.deleteForGood')} aria-label={L('ui.dialogs.deleteNameForGood2', { name: a.name })} onClick={() => void confirmDeleteAgent(a)}>
                  <Icon name="trash" size={14} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </Modal>
  )
}

// ---------- ⌘K: go anywhere by typing ----------

// `group`: the heading over a run of hits (the messages found).
type Hit = { key: string; label: string; detail: string; icon?: IconName; agent?: string; person?: Person; go: () => void; group?: string }

const fold = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

// The report, the usage and the Loja are the admins' screens, as in the sidebar (the Loja, once it has something in it).
export const PAGES = (admin = true): { label: string; view: View; icon: IconName }[] => [
  { label: L('ui.dialogs.approvals'), view: { kind: 'approvals' }, icon: 'shield' },
  { label: L('ui.dialogs.board'), view: { kind: 'board' }, icon: 'board' },
  { label: L('ui.dialogs.memory'), view: { kind: 'memory' }, icon: 'book' },
  { label: 'Wiki', view: { kind: 'wiki' }, icon: 'layers' },
  { label: L('ui.dialogs.routines'), view: { kind: 'routines' }, icon: 'clock' },
  { label: 'Skills', view: { kind: 'skills' }, icon: 'layers' },
  { label: L('ui.dialogs.documents'), view: { kind: 'documents' }, icon: 'folder' },
  { label: L('ui.dialogs.team'), view: { kind: 'org' }, icon: 'users' },
  ...(admin
    ? ([
        { label: L('ui.dialogs.report'), view: { kind: 'report' }, icon: 'report' },
        { label: L('ui.dialogs.usageAndLimits'), view: { kind: 'usage' }, icon: 'chart' },
        ...(STORE.length ? ([{ label: L('ui.dialogs.store'), view: { kind: 'store' }, icon: 'store' }] as const) : [])
      ] as const)
    : []),
  { label: L('ui.dialogs.connectors'), view: { kind: 'connectors' }, icon: 'plug' },
  { label: L('ui.dialogs.vault'), view: { kind: 'vault' }, icon: 'key' },
  { label: L('ui.dialogs.settings'), view: { kind: 'settings' }, icon: 'gear' }
]

const ABOUT_SHOWN = 60
function hits(s: State): Hit[] {
  const agents = s.agents.filter(isTeam)
  return [
    ...s.conversations.filter((c) => c.kind === 'channel' && !c.pair && !c.archived).map((c): Hit => ({ key: c.id, label: `#${c.name}`, detail: c.topic ?? L('ui.dialogs.channel'), icon: 'hash', go: () => navigate({ kind: 'conversation', id: c.id }) })),
    ...agents.map((a): Hit => ({ key: `dm-${a.id}`, label: a.name, detail: `${L('ui.dialogs.conversation')}${a.role ? ` · ${a.role}` : ''}`, agent: a.id, go: () => void openDm(a.id) })),
    // In a team, everyone else here: our conversation, made the first time.
    ...s.people.filter((p) => p.id !== s.you).map((p): Hit => ({ key: `person-${p.id}`, label: p.name, detail: [L('ui.dialogs.conversation'), p.about.split('\n')[0]!.slice(0, ABOUT_SHOWN)].filter(Boolean).join(' · '), person: p, go: () => void openPair(p.id) })),
    // And what was said with someone no longer here, to read.
    ...s.conversations
      .filter((c) => c.pair && !s.people.some((p) => p.id === pairOther(s, c)))
      .map((c): Hit => ({ key: c.id, label: personName(s, pairOther(s, c) ?? ''), detail: L('ui.dialogs.conversation'), icon: 'user', go: () => navigate({ kind: 'conversation', id: c.id }) })),
    ...agents.map((a): Hit => ({ key: `agent-${a.id}`, label: L('ui.dialogs.nameSettings2', { name: a.name }), detail: `@${a.handle}`, icon: 'edit', go: () => navigate({ kind: 'agent', id: a.id }) })),
    ...PAGES(amAdmin(s)).map((p): Hit => ({ key: p.label, label: p.label, detail: L('ui.dialogs.page'), icon: p.icon, go: () => navigate(p.view) })),
    { key: 'new-channel', label: L('ui.dialogs.newChannel'), detail: shortcut(getState().platform, 'N'), icon: 'plus', go: () => openDialog({ kind: 'new-channel' }) },
    // Making agents is the admins'.
    ...(amAdmin(s)
      ? [
          { key: 'tuca-ask', label: L('ui.dialogs.tucaAskForSomething'), detail: L('ui.dialogs.conversation'), icon: 'ask' as const, go: openTuca },
          { key: 'tuca', label: L('ui.dialogs.tucaBuildAnAgent'), detail: L('ui.dialogs.conversation'), icon: 'plus' as const, go: makeWithTuca },
          { key: 'new-agent', label: L('ui.dialogs.newAgentForm'), detail: L('ui.dialogs.action'), icon: 'plus' as const, go: () => navigate({ kind: 'new-agent' }) }
        ]
      : [])
  ]
}

// Wiki pages, documents and messages I see, by their words: the core's own searches, asked a moment after the
// last key (the core takes one message search per person every 250 ms, so the wait is longer than that). What's
// in the trash stays out. A search that fails finds nothing; the rest of the list still shows. One held back
// ('busy': someone else's search was running) is asked again once. Hits are kept with the words they answer, so
// a quick Enter after more typing never opens what an older search found.
const FOUND_EACH = 6
const MESSAGES_SHOWN = 8
const FIND_WAIT_MS = 300
const messagesFor = (q: string, conversationId?: string): Promise<MessageHit[]> =>
  call('searchMessages', { q, ...(conversationId && { conversationId }) }).catch((e: unknown) =>
    e instanceof Error && /busy/.test(e.message) ? new Promise<MessageHit[]>((done) => setTimeout(() => done(call('searchMessages', { q, ...(conversationId && { conversationId }) }).catch(() => [])), 600)) : []
  )
export function useFoundHits(q: string, conversationId?: string): { hits: Hit[]; pending: boolean } {
  const cuts = useStore((s) => s.conversations.filter((c) => c.clearedAt !== undefined).map((c) => c.id + ':' + c.clearedAt).join(','))
  const [found, setFound] = useState<{ words: string; cuts: string; hits: Hit[] }>({ words: '', cuts: '', hits: [] })
  const words = q.trim()
  useEffect(() => {
    if (!words) return
    let live = true
    const t = setTimeout(() => {
      void Promise.all([conversationId ? [] : call('wikiSearch', { q: words }).catch(() => []), conversationId ? [] : call('docSearch', { q: words }).catch(() => []), words.length >= 2 ? messagesFor(words, conversationId) : Promise.resolve([])]).then(([pages, docs, messages]) => {
        if (!live) return
        const said = L('ui.dialogs.messages')
        setFound({
          words, cuts,
          hits: [
            ...(pages ?? []).slice(0, FOUND_EACH).map((p): Hit => ({ key: `wiki-${p.title}`, label: p.title, detail: L('ui.dialogs.wikiPage'), icon: 'layers', go: () => navigate({ kind: 'wiki', title: p.title }) })),
            ...(docs ?? [])
              .filter((h) => !h.doc.trashedAt)
              .slice(0, FOUND_EACH)
              .map((h): Hit => ({ key: `doc-${h.doc.id}`, label: h.doc.name, detail: L('ui.dialogs.document'), icon: 'folder', go: () => navigate({ kind: 'documents', folder: h.doc.folderId, doc: h.doc.id }) })),
            // A message opens its conversation on it; a reply in a thread opens the thread too.
            ...(messages ?? []).slice(0, MESSAGES_SHOWN).map(
              (h): Hit => ({
                key: `msg-${h.messageId}`,
                group: said,
                label: h.snippet,
                detail: [h.author, h.where].filter(Boolean).join(' · '),
                icon: 'bubble',
                go: () => {
                  navigate({ kind: 'conversation', id: h.conversationId, message: h.threadId ?? h.messageId })
                  if (h.threadId) openThread(h.threadId, h.messageId)
                }
              })
            )
          ]
        })
      })
    }, FIND_WAIT_MS)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [words, conversationId, cuts])
  const ready = !!words && found.words === words && found.cuts === cuts
  return { hits: ready ? found.hits : [], pending: !!words && !ready }
}

function Shortcuts({ onClose }: { onClose: () => void }): ReactNode {
  const platform = useStore((s) => s.platform)
  const groups = [
    {
      label: L('ui.desktop.navGroup'),
      keys: [
        ['K', L('ui.dialogs.goTo')],
        ['F', L('ui.desktop.find')],
        ['1–9', L('ui.desktop.number')],
        ['[ / ]', L('ui.desktop.history')]
      ] as const
    },
    {
      label: L('ui.desktop.workspaceGroup'),
      keys: [
        ['Shift+B', L('ui.desktop.collapse')],
        ['Shift+F', L('ui.desktop.focus')],
        ['N', L('ui.dialogs.newChannel')],
        [',', L('ui.dialogs.settings')],
        ['/', L('ui.desktop.keys')]
      ] as const
    }
  ]
  return (
    <Modal usage="shortcuts" title={L('ui.desktop.keys')} onClose={onClose}>
      <div className="desk-keys">
        {groups.map((g, gi) => (
          <section key={g.label} className="desk-keys__group">
            <h3 className="desk-keys__head">{g.label}</h3>
            {gi === 0 && (
              <div className="desk-key">
                <span>{L('ui.desktop.changeRecent')}</span>
                <kbd>Ctrl+Tab</kbd>
              </div>
            )}
            {g.keys.map(([key, title]) => (
              <div key={key} className="desk-key">
                <span>{title}</span>
                <kbd>{shortcut(platform, key)}</kbd>
              </div>
            ))}
          </section>
        ))}
      </div>
    </Modal>
  )
}

function Search({ onClose, conversationId }: { onClose: () => void; conversationId?: string }): ReactNode {
  const all = useStore(hits)
  const state = useStore((s) => s)
  const [scopeId, setScopeId] = useState(conversationId)
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0)
  const { hits: found, pending } = useFoundHits(q, scopeId)
  const scopedConv = scopeId ? state.conversations.find((c) => c.id === scopeId) : undefined
  const scopedName = scopedConv ? conversationTitle(state, scopedConv) : undefined
  const active = state.view?.kind === 'conversation' ? state.view.id : undefined
  const quick: Hit[] = [
    ...(active ? [{ key: 'find', label: L('ui.desktop.find'), detail: shortcut(state.platform, 'F'), icon: 'search' as IconName, go: () => openDialog({ kind: 'search', conversationId: active }) }] : []),
    { key: 'notices', label: L('ui.notices.notifications'), detail: '', icon: 'bell', go: () => window.dispatchEvent(new CustomEvent('tucano:open-notices')) },
    { key: 'keys', label: L('ui.desktop.keys'), detail: shortcut(state.platform, '/'), icon: 'keyboard', go: () => openDialog({ kind: 'shortcuts' }) }
  ]
  const recent = state.recents.flatMap((id): Hit[] => {
    const c = state.conversations.find((v) => v.id === id && !v.archived)
    return !c ? [] : [{ key: 'recent-' + id, label: conversationTitle(state, c), detail: c.topic ?? '', icon: 'clock', group: L('ui.desktop.recent'), go: () => navigate({ kind: 'conversation', id }) }]
  })
  const query = fold(q.trim().replace(/^[#@]/, ''))
  const near = (query ? [...quick, ...all].filter((h) => fold(`${h.label} ${h.detail}`).includes(query)).sort((a, b) => Number(!fold(a.label).replace(/^#/, '').startsWith(query)) - Number(!fold(b.label).replace(/^#/, '').startsWith(query))) : [...recent.slice(0, 5), ...quick.map((h) => ({ ...h, group: L('ui.desktop.actions') })), ...all.filter((h) => !recent.some((r) => r.key === 'recent-' + h.key)).map((h) => ({ ...h, group: h.group ?? L('ui.dialogs.goTo') }))]).slice(0, query && found.length ? 8 : 12)
  const list = scopeId ? found : query ? [...near, ...found] : near
  const input = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    input.current?.focus()
    return () => previous?.focus?.({ preventScroll: true })
  }, [])
  useLayoutEffect(() => {
    document.getElementById('hit-' + at)?.scrollIntoView?.({ block: 'nearest' })
  }, [at, q, list.length])
  // How the search ended, once it does: led somewhere, matched nothing, or was given up on (usage.ts).
  const ended = useRef<Parameters<typeof searchClosed>[0]>('empty')
  if (ended.current !== 'picked') ended.current = !q.trim() ? 'empty' : !list.length && !pending ? 'nothing' : 'left'
  useEffect(() => {
    used('search_open')
    return () => searchClosed(ended.current)
  }, [])
  const pick = (h: Hit | undefined): void => {
    if (!h) return
    ended.current = 'picked'
    onClose()
    h.go()
  }
  return (
    <div className="modal modal--top" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="search" role="dialog" aria-label={L('ui.dialogs.goTo')}>
        <div className="search__input">
          <Icon name={scopeId ? 'search' : 'spark'} size={16} />
          {scopedName && (
            <span className="desk-scope">
              <span>{scopedConv?.kind === 'channel' && !scopedConv.pair ? `#${scopedName}` : scopedName}</span>
              <button type="button" aria-label={L('ui.dialogs.goTo')} onClick={() => (setScopeId(undefined), input.current?.focus())}>
                <Icon name="x" size={11} />
              </button>
            </span>
          )}
          <input
            ref={input}
            role="combobox" aria-expanded="true" aria-controls="results" aria-activedescendant={list[at] ? 'hit-' + at : undefined}
            value={q}
            placeholder={scopeId ? L('ui.desktop.scope') : L('ui.dialogs.goToAChannelAgentPageWiki', { team: teamMode(state) })}
            onChange={(e) => {
              setQ(e.target.value)
              setAt(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Backspace' && !q && scopeId) setScopeId(undefined)
              else if (e.key === 'ArrowDown') setAt(Math.max(0, Math.min(at + 1, list.length - 1)))
              else if (e.key === 'ArrowUp') setAt(Math.max(at - 1, 0))
              else if (e.key === 'Enter') pick(list[at])
              else if (e.key === 'Escape') onClose()
              else return
              e.preventDefault()
            }}
          />
          <kbd>esc</kbd>
        </div>
        <div className="search__list" id="results" role="listbox">
          {list.length === 0 && <p className="muted small search__none">{scopeId && !query ? L('ui.desktop.scope') : pending ? L('ui.dialogs.searching') : `${L('ui.dialogs.nothingMatching')} “${q}”.`}</p>}
          {list.map((h, i) => {
            const agent = h.agent ? agentById(state, h.agent) : undefined
            const head = h.group && h.group !== list[i - 1]?.group ? h.group : null
            return (
              <Fragment key={h.key}>
                {head && <div className="search__group">{head}</div>}
                <button id={'hit-' + i} role="option" aria-selected={i === at} tabIndex={-1} className={`search__hit ${i === at ? 'is-on' : ''}`} onMouseEnter={() => setAt(i)} onClick={() => pick(h)}>
                  {agent ? <AgentAvatar agent={agent} size={18} /> : h.person ? <MeAvatar initials={initials(h.person.name)} picture={h.person.picture} size={18} /> : <Icon name={h.icon ?? 'hash'} size={15} />}
                  <span className="grow">{h.label}</span>
                  <span className="muted small">{h.detail}</span>
                </button>
              </Fragment>
            )
          })}
        </div>
      </div>
    </div>
  )
}

// ---------- the right-click menu ----------

// `checked`: an on/off item, ticked while on.
export type MenuItem = { label: string; icon?: IconName; danger?: boolean; checked?: boolean; onClick: () => void } | 'separator'
export type MenuState = { x: number; y: number; items: MenuItem[] } | null

export function ContextMenu({ menu, onClose }: { menu: MenuState; onClose: () => void }): ReactNode {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  useEffect(() => {
    if (!menu) return
    used('context_menu')
    // Keep it on screen.
    const r = ref.current?.getBoundingClientRect()
    setPos({ x: Math.min(menu.x, window.innerWidth - (r?.width ?? 220) - 8), y: Math.min(menu.y, window.innerHeight - (r?.height ?? 200) - 8) })
    const close = (): void => onClose()
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('mousedown', close)
    window.addEventListener('blur', close)
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('blur', close)
      window.removeEventListener('keydown', esc)
    }
  }, [menu, onClose])
  if (!menu) return null
  return (
    <div ref={ref} className="menu" role="menu" style={{ left: pos?.x ?? menu.x, top: pos?.y ?? menu.y }} onMouseDown={(e) => e.stopPropagation()}>
      {menu.items.map((it, i) =>
        it === 'separator' ? (
          <div key={i} className="menu__sep" />
        ) : (
          <button
            key={i}
            role={it.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
            aria-checked={it.checked}
            className={`menu__item ${it.danger ? 'is-danger' : ''}`}
            onClick={() => {
              onClose()
              it.onClick()
            }}
          >
            {it.icon && <Icon name={it.icon} size={14} />}
            {it.label}
            {it.checked && (
              <span className="menu__check">
                <Icon name="check" size={13} />
              </span>
            )}
          </button>
        )
      )}
    </div>
  )
}
