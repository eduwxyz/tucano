// The Tuca's proposals: a card under his message with Criar, Editar antes and
// Descartar. In the introduction the same card says "Usar esse" and fills the
// first agent instead (the introduction then sets its powers and first task).
// What he changes inside the app is applied by itself when his reply ends
// (Settings.tucaApplyNow): its card is then a receipt of what was done, with
// Desfazer for a while; what grants access stays a card to confirm.
import { L } from '../../../shared/lang'
import { onlyAccessChanges, type LentFolder } from '../../../shared/types'
import { createContext, useContext, useState, type ReactNode } from 'react'
import {
  ENGINES,
  applyProposal,
  createFromDraft,
  dismissProposal,
  modelInfo,
  navigate,
  newAgentDraft,
  openDm,
  sendMessage,
  settleDraft,
  slug,
  messagesIn,
  useStore,
  type Agent,
  type AgentDraft,
  type AgentChanges,
  type Message,
  type Proposal,
  type ProposalsResult,
  type State,
  amAdmin,
  isLeve,
  applyOrder,
  applyProposals,
  dismissProposals,
  proposalKey,
  proposalsOf,
  askAgent,
  undoProposal,
  undoProposals,
  UNDO_HOURS,
  windowless,
  type UndoInfo
} from '../store'
import { AgentAvatar, Icon, monthlyLimitText } from './ui'
import { instructionLengthNote } from '../../../shared/instructions'
import { FELT_LOOK } from '../../../shared/felt'
import { describeRoutine } from './Routines'
import { LeveChange } from './leve/Change'
import { membersPhrase } from '../members-change'
import { LeveDraft } from './leve/Draft'

export const EFFORT = (): Record<AgentDraft['effort'], string> => ({ low: L('ui.tuca.lowEffort'), medium: L('ui.tuca.mediumEffort'), high: L('ui.tuca.highEffort'), xhigh: L('ui.tuca.maxEffort') })

// Set by the introduction: a card there fills the first agent instead of creating one.
export const UseDraft = createContext<((draft: AgentDraft, messageId: string) => void) | null>(null)

// Whether what a card did can still be taken back: the core checks the rest, and says why not.
const undoable = (u: UndoInfo | undefined): boolean => !!u && Date.now() < u.until
const reason = (e: unknown): string => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))

// "Desfazer", with what it says while it works and why it was refused.
function UndoButton({ run }: { run: () => Promise<unknown> }): ReactNode {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <>
      <button
        className="btn btn--ghost btn--sm"
        disabled={busy}
        onClick={() => {
          setBusy(true)
          setError('')
          run()
            .catch((e: unknown) => setError(reason(e)))
            .finally(() => setBusy(false))
        }}
      >
        {busy ? L('ui.tuca.undoing') : L('ui.tuca.undo')}
      </button>
      {error && <p className="note note--error proposal-undo-error">{error}</p>}
    </>
  )
}

export function draftAgent(d: AgentDraft): Agent {
  return { ...newAgentDraft(), ...FELT_LOOK, name: d.name, handle: slug(d.name), role: d.role, color: d.color, instructions: d.instructions, modelId: d.modelId, effort: d.effort, web: d.web, grants: d.grants }
}

// In Leve the same proposal reads as "O combinado com …", without model or connector levels.
export function AgentProposal({ message }: { message: Message }): ReactNode {
  const leve = useStore(isLeve)
  return leve ? <LeveDraft message={message} /> : <FullProposal message={message} />
}

function FullProposal({ message }: { message: Message }): ReactNode {
  const d = message.run!.agentDraft!
  const use = useContext(UseDraft)
  const connectors = useStore((s) => s.connectors)
  const created = useStore((s) => (d.agentId ? s.agents.find((a) => a.id === d.agentId) : undefined))
  const by = useStore((s) => (message.author.kind === 'agent' && s.agents.find((a) => a.id === (message.author as { id: string }).id)?.name) || 'Tuca')
  // A newer proposal in the same conversation replaces this one.
  const replaced = useStore((s) => messagesIn(s, message.conversationId).some((m) => m.at > message.at && !!m.run?.agentDraft))
  const admin = useStore(amAdmin)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [tried, setTried] = useState(false)
  const model = modelInfo(d.modelId)
  const access = Object.entries(d.grants).map(([id, level]) => `${connectors.find((c) => c.id === id)?.name ?? L('ui.tuca.connector')} (${level === 'read_write' ? L('ui.tuca.readAndWrite') : L('ui.tuca.read')})`)

  async function create(): Promise<void> {
    setBusy(true)
    setError('')
    try {
      const { conversationId } = await createFromDraft(message.id)
      navigate({ kind: 'conversation', id: conversationId })
      if (d.task) sendMessage(conversationId, d.task)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  // Made by itself: its first task waits for a click, since it spends the agent's turn.
  async function tryIt(): Promise<void> {
    if (!created || !d.task) return
    setTried(true)
    try {
      navigate({ kind: 'conversation', id: await askAgent(created.id, d.task) })
    } catch {
      setTried(false) // the send already said why; the button comes back to try again
    }
  }

  return (
    <div className={`draft-card ${d.state || replaced ? 'is-settled' : ''}`}>
      <div className="draft-card__head">
        <AgentAvatar agent={{ name: d.name, color: d.color, ...FELT_LOOK }} size={40} />
        <div className="grow">
          <strong>{d.name}</strong>
          <span className="muted small">{d.role || L('ui.tuca.agent')}</span>
        </div>
        <span className="tag">{d.auto ? L('ui.tuca.doneByBy', { by }) : L('ui.tuca.proposedByBy', { by })}</span>
      </div>
      {d.auto && d.state === 'created' && (
        <p className="proposal-receipt small">
          <Icon name="check" size={12} /> {L('ui.tuca.iMadeNameItCanBeUndoneFor', { name: d.name, undoHours: UNDO_HOURS })}
        </p>
      )}
      <p className={`draft-card__instructions ${open ? 'is-open' : ''}`} onClick={() => setOpen(!open)} title={open ? undefined : L('ui.tuca.showAll')}>
        {d.instructions}
      </p>
      {instructionLengthNote(d.instructions.length) && <p className="hint hint--warn">{instructionLengthNote(d.instructions.length)}</p>}
      <div className="draft-card__facts small">
        {model && (
          <span>
            <Icon name="spark" size={12} /> {ENGINES[model.engine].label} · {model.label} · {EFFORT()[d.effort]}
          </span>
        )}
        <span>
          <Icon name="globe" size={12} /> {d.web ? L('ui.tuca.webOn') : L('ui.tuca.noWeb')}
        </span>
        <span>
          <Icon name="plug" size={12} /> {access.length ? access.join(', ') : L('ui.tuca.noConnectors')}
        </span>
      </div>
      {d.reason && <p className="hint">{d.reason}</p>}
      {d.task && <p className="hint">{L('ui.tuca.firstTask')}: “{d.task}”</p>}
      {d.rehearsal && <p className="hint">{L('ui.tuca.rehearsalNothingWasSent')}: “{d.rehearsal}”</p>}
      {error && <p className="note note--error">{error}</p>}
      <div className="draft-card__actions">
        {d.state === 'created' ? (
          <>
            <span className="tag tag--ok">{created ? L('ui.tuca.nameJoinedTheTeam', { name: created.name }) : L('ui.tuca.created')}</span>
            {created && (
              <>
                {d.auto && d.task && !tried ? (
                  <button className="btn btn--primary btn--sm" title={d.task} onClick={() => void tryIt()}>
                    {L('ui.tuca.tryTheFirstTask')}
                  </button>
                ) : (
                  <button className="btn btn--primary btn--sm" onClick={() => void openDm(created.id)}>
                    {L('ui.tuca.openConversation')}
                  </button>
                )}
                <button className="link" onClick={() => navigate({ kind: 'agent', id: created.id })}>
                  {L('ui.tuca.seeProfile')}
                </button>
                {admin && undoable(d.undo) && <UndoButton run={() => undoProposal(message.id, undefined, true)} />}
              </>
            )}
          </>
        ) : d.state === 'undone' ? (
          <span className="tag">{L('ui.tuca.undone')}</span>
        ) : d.state === 'dismissed' ? (
          <span className="tag">{L('ui.tuca.discarded')}</span>
        ) : replaced ? (
          <span className="muted small">{L('ui.tuca.replacedByANewerProposal')}</span>
        ) : use ? (
          <button className="btn btn--primary btn--sm" onClick={() => use(d, message.id)}>
            {L('ui.tuca.useThisAgent')}
          </button>
        ) : (
          <>
            <button className="btn btn--primary btn--sm" disabled={busy} onClick={() => void create()}>
              {d.task ? L('ui.tuca.createAndTryIt') : L('ui.tuca.create')}
            </button>
            <button className="btn btn--sm" onClick={() => navigate({ kind: 'new-agent', draft: draftAgent(d), fromMessage: message.id })}>
              {L('ui.tuca.editFirst')}
            </button>
            <button className="btn btn--ghost btn--sm" onClick={() => settleDraft(message.id)}>
              {L('ui.tuca.discard')}
            </button>
          </>
        )}
      </div>
    </div>
  )
}

// A change the Tuca proposes to what exists (an agent), or a new routine or channel: what it would
// be, with Aplicar and Descartar. Nothing changes until the person applies it.
// `index`: which of the reply's cards; `proposal`: the card itself, when it comes from elsewhere (the inbox).
export function ProposalCard({ message, index = 0, proposal }: { message: Message; index?: number; proposal?: Proposal }): ReactNode {
  const p = proposal ?? proposalsOf(message.run)[index]!
  // Leve says a change to someone on the team its own way: only what changes, in plain words.
  if (useStore(isLeve) && p.kind === 'agent') return <LeveChange message={message} index={index} proposal={p} />
  return <ProposalCardFull message={message} index={index} proposal={p} />
}

function ProposalCardFull({ message, index, proposal: p }: { message: Message; index: number; proposal: Proposal }): ReactNode {
  const agents = useStore((s) => s.agents)
  const connectors = useStore((s) => s.connectors)
  const conversations = useStore((s) => s.conversations)
  const skillsList = useStore((s) => s.skills)
  const replaced = useStore((s) => replacedLater(s, message, p))
  const platform = useStore((s) => s.platform)
  const server = windowless()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState('')
  const [open, setOpen] = useState(false)
  // Agents and teams are the admins': a member's card goes to them instead (the core tells them).
  const forAdmin = useStore((s) => (p.kind === 'agent' || p.kind === 'team' || p.kind === 'archive') && !amAdmin(s))
  const agentOf = (id: string): Agent | undefined => agents.find((a) => a.id === id)
  // Where each agent this card needs comes from: a card of this reply, the team as it is (made some
  // other way), or nowhere yet, and then it can't be applied (the core says the same: neededAgents).
  const source = (name: string): 'reply' | 'team' | 'missing' => {
    const same = (n: string): boolean => n.toLowerCase() === name.toLowerCase()
    const draft = message.run?.agentDraft
    if (draft && same(draft.name) && draft.state !== 'dismissed' && draft.state !== 'undone') return 'reply'
    if (proposalsOf(message.run).some((t) => t.kind === 'team' && t.state !== 'dismissed' && t.state !== 'undone' && t.agents.some((a) => same(a.name)))) return 'reply'
    return agents.some((a) => !a.archived && a.kind !== 'tuca' && same(a.name)) ? 'team' : 'missing'
  }
  // A card left from a change the app split: only what grants access, waiting to be confirmed.
  const accessOnly = p.kind === 'agent' && !p.skills?.length && onlyAccessChanges(p.changes)
  const missing = (p.needs ?? []).filter((n) => source(n) === 'missing')
  const fromReply = (p.needs ?? []).filter((n) => source(n) === 'reply')
  const by = (message.author.kind === 'agent' && agentOf(message.author.id)?.name) || 'Tuca'
  const grantList = (g: Record<string, string>): string =>
    Object.entries(g).map(([id, level]) => `${connectors.find((c) => c.id === id)?.name ?? L('ui.tuca.connector')} (${level === 'read_write' ? L('ui.tuca.readAndWrite') : L('ui.tuca.read')})`).join(', ') || L('ui.tuca.none')
  // "mac" is right on the machine the app runs on: this Mac, this computer, or the server (Tucano Pro), as the agent page names it.
  const here: 'mac' | 'computer' | 'server' = server ? 'server' : platform === 'mac' ? 'mac' : 'computer'
  const directly = here === 'server' ? L('ui.tuca.rightOnTheServer') : here === 'mac' ? L('ui.tuca.thisMacRunsAsYou') : L('ui.tuca.thisComputerRunsAsYou')
  const computerText = (on: boolean | undefined, kind: Agent['computerKind']): string => (!on ? L('ui.tuca.none') : kind === 'mac' ? directly : L('ui.tuca.isolatedLinux'))
  const folderList = (fs: LentFolder[]): string => fs.map((f) => `${f.path.replace(/^\/(Users|home)\/[^/]+/, '~')} (${f.readOnly ? L('ui.tuca.read') : L('ui.tuca.readAndWrite')})`).join(', ') || L('ui.tuca.none2')
  const modelName = (id: string): string => {
    const m = modelInfo(id)
    return m ? `${ENGINES[m.engine].label} · ${m.label}` : id
  }

  async function apply(): Promise<void> {
    setBusy(true)
    setError('')
    try {
      await applyProposal(message.id, index)
    } catch (e) {
      const why = e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)
      if (forAdmin) setSent(L('ui.tuca.sentToTheAdminsToApplyYoull'))
      else setError(why)
    } finally {
      setBusy(false)
    }
  }

  let head: ReactNode
  let body: ReactNode
  let done: ReactNode
  if (p.kind === 'agent') {
    const agent = agentOf(p.agentId)
    const rows: [string, string, string][] = []
    const c: AgentChanges = p.changes
    // As they were when proposed (once applied, the agent already has the new ones).
    const was = { ...agent, ...p.before }
    const level = (e: Agent['effort']): string => ({ low: L('ui.tuca.low'), medium: L('ui.tuca.medium'), high: L('ui.tuca.high'), xhigh: L('ui.tuca.max') })[e]
    if (agent) {
      if (c.name !== undefined) rows.push([L('ui.tuca.name'), was.name ?? '', c.name])
      if (c.handle !== undefined) rows.push(['@handle', `@${was.handle ?? ''}`, `@${c.handle}`])
      if (c.role !== undefined) rows.push([L('ui.tuca.role'), was.role || '—', c.role])
      if (c.color !== undefined) rows.push([L('ui.tuca.color'), was.color ?? agent.color, c.color])
      if (c.modelId !== undefined) rows.push([L('ui.tuca.model'), modelName(was.modelId ?? ''), modelName(c.modelId)])
      if (c.effort !== undefined) rows.push([L('ui.tuca.effort'), level(was.effort ?? agent.effort), level(c.effort)])
      if (c.fallbackModelId !== undefined) rows.push([L('ui.tuca.reserveModel'), was.fallbackModelId ? modelName(was.fallbackModelId) : L('ui.tuca.none'), c.fallbackModelId ? modelName(c.fallbackModelId) : L('ui.tuca.none')])
      if (c.web !== undefined) rows.push(['Web', was.web !== false ? L('ui.tuca.on') : L('ui.tuca.off'), c.web ? L('ui.tuca.on') : L('ui.tuca.off')])
      if (c.grants !== undefined) rows.push([L('ui.tuca.connectors'), grantList(was.grants ?? {}), grantList(c.grants)])
      // 0 is no limit, so the card says that instead of a figure that reads as "set it to zero".
      if (c.limit !== undefined) rows.push([L('ui.tuca.monthsLimit'), monthlyLimitText(was.limit ?? agent.limit), monthlyLimitText(c.limit)])
      // A computer, a browser and folders, said plainly: what each lets the agent do.
      if (c.computer !== undefined || c.computerKind !== undefined)
        rows.push([L('ui.tuca.computer'), computerText(was.computer ?? agent.computer, was.computerKind ?? agent.computerKind), computerText(c.computer ?? agent.computer, c.computerKind ?? agent.computerKind)])
      if (c.browser !== undefined) rows.push([L('ui.tuca.browser'), was.browser ? L('ui.tuca.on2') : L('ui.tuca.off2'), c.browser ? L('ui.tuca.on2') : L('ui.tuca.off2')])
      if (c.folders !== undefined) rows.push([L('ui.tuca.folders'), folderList(was.folders ?? []), folderList(c.folders)])
    }
    // Skills follow/stop following, as the agent page's tick would do (one row per skill).
    for (const sc of p.skills ?? []) {
      const k = skillsList.find((x) => x.id === sc.skillId)
      const name = k?.name ?? sc.skillId
      rows.push([L('ui.tuca.skill'), sc.on ? L('ui.tuca.wasntFollowing') : name, sc.on ? name : L('ui.tuca.stopsFollowing')])
    }
    const onMac = (c.computer ?? agent?.computer) === true && (c.computerKind ?? agent?.computerKind) === 'mac' && (c.computer !== undefined || c.computerKind !== undefined)
    head = (
      <>
        {agent && <AgentAvatar agent={agent} size={40} />}
        <div className="grow">
          <strong>{L('ui.tuca.changeAgent', { name: agent?.name, hasName: agent?.name != null })}</strong>
          <span className="muted small">{agent?.role || L('ui.tuca.agent')}</span>
        </div>
      </>
    )
    body = (
      <>
        {rows.length > 0 && (
          <div className="proposal-rows small">
            {rows.map(([label, before, after]) => (
              <div key={label}>
                <span className="muted">{label}</span>
                <span>
                  <s className="muted">{before}</s> → <b>{after}</b>
                </span>
              </div>
            ))}
          </div>
        )}
        {onMac && !p.state && here !== 'server' && (
          <p className="hint proposal__risk">
            <Icon name="shield" size={12} />{' '}
            {here === 'mac'
              ? L('ui.tuca.onTheMacTheAgentRunsAsYou')
              : L('ui.tuca.rightOnTheComputerTheAgent')}
          </p>
        )}
        {mentionNote(p) && <p className="hint">{mentionNote(p)}</p>}
        {c.instructions !== undefined && (
          <>
            <span className="muted small">{L('ui.tuca.newInstructions')}</span>
            <p className={`draft-card__instructions ${open ? 'is-open' : ''}`} onClick={() => setOpen(!open)} title={open ? undefined : L('ui.tuca.showAll')}>
              {c.instructions}
            </p>
            {instructionLengthNote(c.instructions.length) && <p className="hint hint--warn">{instructionLengthNote(c.instructions.length)}</p>}
          </>
        )}
      </>
    )
    done = agent && (
      <button className="link" onClick={() => navigate({ kind: 'agent', id: agent.id })}>
        {L('ui.tuca.seeProfile')}
      </button>
    )
  } else if (p.kind === 'routine') {
    // For an agent proposed in the same reply: its name, until it's made.
    const agent = agentOf(p.routine.agentId)
    const newName = !agent ? p.needs?.[0] : undefined
    const conv = conversations.find((c) => c.id === p.routine.conversationId)
    const where = (id: string): string => {
      const c = conversations.find((x) => x.id === id)
      return c && c.kind === 'channel' ? `#${c.name}` : L('ui.tuca.inTheDm')
    }
    // A routine that exists, changed in place: what changes, before and after.
    const w = p.replaces ? p.was : undefined
    const rows: [string, string, string][] = []
    if (w) {
      const r = p.routine
      if (w.name !== r.name) rows.push([L('ui.tuca.name'), w.name, r.name])
      if (w.agentId !== r.agentId) rows.push([L('ui.tuca.agent'), agentOf(w.agentId)?.name ?? '—', agent?.name ?? '—'])
      if (JSON.stringify(w.schedule) !== JSON.stringify(r.schedule)) rows.push([L('ui.tuca.when'), describeRoutine(w), describeRoutine(r)])
      if (w.conversationId !== r.conversationId) rows.push([L('ui.tuca.where'), where(w.conversationId), where(r.conversationId)])
      if (w.enabled !== r.enabled) rows.push([L('ui.tuca.state'), w.enabled ? L('ui.tuca.on') : L('ui.tuca.off'), r.enabled ? L('ui.tuca.on') : L('ui.tuca.off')])
    }
    head = (
      <>
        <span className="proposal-icon">
          <Icon name="clock" size={18} />
        </span>
        <div className="grow">
          <strong>{p.routine.name}</strong>
          <span className="muted small">{w ? L('ui.tuca.changeTheRoutine') : p.routine.enabled ? L('ui.tuca.newRoutine') : L('ui.tuca.newRoutineOff')}</span>
        </div>
      </>
    )
    body = w ? (
      <>
        {rows.length > 0 && (
          <div className="proposal-rows small">
            {rows.map(([label, before, after]) => (
              <div key={label}>
                <span className="muted">{label}</span>
                <span>
                  <s className="muted">{before}</s> → <b>{after}</b>
                </span>
              </div>
            ))}
          </div>
        )}
        {w.prompt !== p.routine.prompt && (
          <>
            <span className="muted small">{L('ui.tuca.newRequest')}</span>
            <p className={`draft-card__instructions ${open ? 'is-open' : ''}`} onClick={() => setOpen(!open)} title={open ? undefined : L('ui.tuca.showAll')}>
              {p.routine.prompt}
            </p>
          </>
        )}
      </>
    ) : (
      <>
        <div className="draft-card__facts small">
          <span>{agent && <AgentAvatar agent={agent} size={14} />} {agent?.name ?? newName ?? L('ui.tuca.agent2')}</span>
          <span>
            <Icon name="clock" size={12} /> {describeRoutine(p.routine)}
          </span>
          <span>{conv && conv.kind === 'channel' ? `#${conv.name}` : L('ui.tuca.inTheDm')}</span>
        </div>
        <p className={`draft-card__instructions ${open ? 'is-open' : ''}`} onClick={() => setOpen(!open)} title={open ? undefined : L('ui.tuca.showAll')}>
          {p.routine.prompt}
        </p>
      </>
    )
    done = (
      <button className="link" onClick={() => navigate({ kind: 'routines' })}>
        {L('ui.tuca.seeInRoutines')}
      </button>
    )
  } else if (p.kind === 'routines') {
    // Routines that exist, deleted or turned on or off at once: their names, as they were.
    const title = { delete: L('ui.tuca.deleteRoutines'), enable: L('ui.tuca.turnRoutinesOn'), disable: L('ui.tuca.turnRoutinesOff') }[p.action]
    head = (
      <>
        <span className="proposal-icon">
          <Icon name="clock" size={18} />
        </span>
        <div className="grow">
          <strong>{title}</strong>
          <span className="muted small">{p.names.length === 1 ? L('ui.tuca.n1Routine') : L('ui.tuca.namescountRoutines', { namesCount: p.names.length })}</span>
        </div>
      </>
    )
    body = (
      <ul className="small proposal-list">
        {p.names.map((n, i) => (
          <li key={`${p.ids[i] ?? i}`}>{n}</li>
        ))}
      </ul>
    )
    done = (
      <button className="link" onClick={() => navigate({ kind: 'routines' })}>
        {L('ui.tuca.seeInRoutines')}
      </button>
    )
  } else if (p.kind === 'archive') {
    const list = p.agentIds.map((id, i) => ({ id, name: agentOf(id)?.name ?? p.names[i] ?? '', agent: agentOf(id) }))
    head = (
      <>
        <span className="proposal-icon">
          <Icon name="users" size={18} />
        </span>
        <div className="grow">
          <strong>{list.length === 1 ? L('ui.tuca.archiveName', { name: list[0]!.name }) : L('ui.tuca.archiveListcountAgents', { listCount: list.length })}</strong>
          <span className="muted small">{L('ui.tuca.stopsWorkingAndItsRoutines')}</span>
        </div>
      </>
    )
    body = (
      <div className="draft-card__facts small">
        {list.map((a) => (
          <span key={a.id}>
            {a.agent && <AgentAvatar agent={a.agent} size={14} />} {a.name}
            {a.agent ? ` @${a.agent.handle}` : ''}
          </span>
        ))}
      </div>
    )
  } else if (p.kind === 'team') {
    const channel = p.appliedId ? conversations.find((c) => c.id === p.appliedId) : undefined
    head = (
      <>
        <span className="proposal-icon">
          <Icon name="users" size={18} />
        </span>
        <div className="grow">
          <strong>{p.channel ? `#${p.channel.name}` : L('ui.tuca.teamOfAgentscount', { agentsCount: p.agents.length })}</strong>
          <span className="muted small">{p.channel?.topic || L('ui.tuca.teamOfAgentscountAgents', { agentsCount: p.agents.length })}</span>
        </div>
      </>
    )
    body = (
      <div className="team-card">
        {p.agents.map((d) => {
          const m = modelInfo(d.modelId)
          return (
            <div key={d.name} className="team-card__agent">
              <AgentAvatar agent={{ name: d.name, color: d.color, ...FELT_LOOK }} size={28} />
              <div className="grow">
                <strong>{d.name}</strong> <span className="muted small">{d.role}</span>
                <p className="muted small">{d.instructions.split('\n')[0]}</p>
                {instructionLengthNote(d.instructions.length) && <p className="hint hint--warn">{instructionLengthNote(d.instructions.length)}</p>}
              </div>
              <span className="muted small">{m ? m.label : d.modelId}</span>
            </div>
          )
        })}
      </div>
    )
    done = channel ? (
      <button className="btn btn--primary btn--sm" onClick={() => navigate({ kind: 'conversation', id: channel.id })}>
        {L('ui.tuca.openChannel')}
      </button>
    ) : undefined
  } else if (p.kind === 'members') {
    // Channel by channel, only who changes; a channel renamed since shows as it is called now.
    const rows = p.channels.map((c) => ({ ...c, name: conversations.find((x) => x.id === c.channelId)?.name ?? c.name }))
    head = (
      <>
        <span className="proposal-icon">
          <Icon name="users" size={18} />
        </span>
        <div className="grow">
          <strong>{L('ui.tuca.changeWhoIsInChannels')}</strong>
          <span className="muted small">{L('ui.tuca.channelscountChannels', { channelsCount: rows.length })}</span>
        </div>
      </>
    )
    body = (
      <ul className="small proposal-list">
        {rows.map((c) => (
          <li key={c.channelId}>
            <b>#{c.name}</b> {membersPhrase(c, (id) => agentOf(id)?.name)}
          </li>
        ))}
      </ul>
    )
    done = rows.length === 1 && (
      <button className="btn btn--primary btn--sm" onClick={() => navigate({ kind: 'conversation', id: rows[0]!.channelId })}>
        {L('ui.tuca.openChannel')}
      </button>
    )
  } else {
    const members = [...p.members.map(agentOf).filter((a): a is Agent => !!a).map((a) => a.name), ...(p.needs ?? [])]
    head = (
      <>
        <span className="proposal-icon">#</span>
        <div className="grow">
          <strong>#{p.name}</strong>
          <span className="muted small">{p.topic || L('ui.tuca.newChannel')}</span>
        </div>
      </>
    )
    body = (
      <div className="draft-card__facts small">
        <span>{members.join(', ')}</span>
        <span>{p.threads ? L('ui.tuca.inThreadsOnePerMessage') : L('ui.tuca.inTheConversationLikeAChat')}</span>
      </div>
    )
    done = p.appliedId && (
      <button className="btn btn--primary btn--sm" onClick={() => navigate({ kind: 'conversation', id: p.appliedId! })}>
        {L('ui.tuca.openChannel')}
      </button>
    )
  }

  // What was done, in the first person, once it applied by itself: the card is its receipt.
  const receipt = (): string => {
    if (p.kind === 'agent') {
      const FIELDS: Record<string, string> = { name: L('ui.tuca.name2'), handle: '@handle', role: L('ui.tuca.role2'), color: L('ui.tuca.color2'), instructions: L('ui.tuca.instructions'), modelId: L('ui.tuca.model2'), effort: L('ui.tuca.effort2'), web: 'web', grants: L('ui.tuca.connectors2'), limit: L('ui.tuca.limit'), computer: L('ui.tuca.computer2'), computerKind: L('ui.tuca.computer2'), browser: L('ui.tuca.browser2'), folders: L('ui.tuca.folders2'), fallbackModelId: L('ui.tuca.reserveModel2') }
      const what = [...Object.keys(p.changes).map((k) => FIELDS[k] ?? k), ...(p.skills?.length ? [L('ui.tuca.skills')] : [])]
      return L('ui.tuca.iChangedTheAgentWhat', { name: agentOf(p.agentId)?.name, hasName: agentOf(p.agentId)?.name != null, what: what.join(', ') })
    }
    if (p.kind === 'routine') return p.replaces ? L('ui.tuca.iChangedTheRoutineName', { name: p.routine.name }) : L('ui.tuca.iMadeTheRoutineNameOff', { name: p.routine.name, hasEnabled: !!p.routine.enabled })
    if (p.kind === 'routines') return routinesLine(p) + '.'
    if (p.kind === 'archive') return L('ui.tuca.iArchivedNames', { names: p.names.join(', ') })
    if (p.kind === 'channel') return L('ui.tuca.iMadeTheNameChannel', { name: p.name })
    if (p.kind === 'members') return L('ui.tuca.iChangedWhoIsInNames', { names: p.channels.map((c) => `#${c.name}`).join(', ') })
    const names = p.agents.map((a) => a.name).join(', ')
    return p.channel ? L('ui.tuca.iMadeTheTeamNamesInName', { names, name: p.channel.name }) : L('ui.tuca.iMadeTheTeamNames', { names })
  }

  return (
    <div className={`draft-card ${p.state || replaced ? 'is-settled' : ''}`}>
      <div className="draft-card__head">
        {head}
        <span className="tag">{p.auto ? L('ui.tuca.doneByBy', { by }) : L('ui.tuca.proposedByBy', { by })}</span>
      </div>
      {p.auto && p.state === 'applied' && (
        <p className="proposal-receipt small">
          <Icon name="check" size={12} /> {receipt()} {L('ui.tuca.itCanBeUndoneForUndohours', { undoHours: UNDO_HOURS })}
        </p>
      )}
      {accessOnly && !p.state && <p className="hint">{L('ui.tuca.thisGrantsAccessOrChanges')}</p>}
      {body}
      {p.reason && <p className="hint">{p.reason}</p>}
      {p.needs?.length && !p.state ? (
        <p className="hint proposal__needs">
          <Icon name="layers" size={12} />{' '}
          {missing.length
            ? L('ui.tuca.dependsOnMissingWhichIsnt', { missing: missing.join(', ') })
            : fromReply.length
              ? L('ui.tuca.dependsOnFromreplyProposed', { fromReply: fromReply.join(', ') })
              : L('ui.tuca.itsForNeedsAlreadyOnTheTeam', { needs: p.needs.join(', ') })}
        </p>
      ) : null}
      {(error || (!p.state && p.error)) && <p className="note note--error">{error || p.error}</p>}
      <div className="draft-card__actions">
        {p.state === 'applied' ? (
          <>
            <span className="tag tag--ok">{p.auto ? L('ui.tuca.done') : L('ui.tuca.applied')}</span>
            {done}
            {!forAdmin && undoable(p.undo) && <UndoButton run={() => undoProposal(message.id, index)} />}
          </>
        ) : p.state === 'undone' ? (
          <span className="tag">{L('ui.tuca.undone')}</span>
        ) : p.state === 'dismissed' ? (
          <span className="tag">{L('ui.tuca.discarded')}</span>
        ) : replaced ? (
          <span className="muted small">{L('ui.tuca.replacedByANewerProposal')}</span>
        ) : sent ? (
          <span className="muted small">{sent}</span>
        ) : (
          <>
            <button className="btn btn--primary btn--sm" disabled={busy} onClick={() => void apply()}>
              {forAdmin ? L('ui.tuca.askAnAdmin') : p.kind === 'team' ? L('ui.tuca.createTeam') : L('ui.tuca.apply')}
            </button>
            <button className="btn btn--ghost btn--sm" disabled={busy} onClick={() => dismissProposal(message.id, index)}>
              {L('ui.tuca.discard')}
            </button>
          </>
        )}
      </div>
    </div>
  )
}

// Routines deleted or turned on or off at once, in one line: as a receipt ("Apaguei …") or as what a click does ("Apagar …").
function routinesLine(p: Extract<Proposal, { kind: 'routines' }>, todo = false): string {
  const names = p.names.map((n) => `“${n}”`).join(', ')
  const one = p.names.length === 1
  if (todo) return { delete: L('ui.tuca.deleteTheRoutinesNames', { hasOne: !!one, names }), enable: L('ui.tuca.turnOnTheRoutinesNames', { hasOne: !!one, names }), disable: L('ui.tuca.turnOffTheRoutinesNames', { hasOne: !!one, names }) }[p.action]
  return { delete: L('ui.tuca.iDeletedTheRoutinesNames', { hasOne: !!one, names }), enable: L('ui.tuca.iTurnedOnTheRoutinesNames', { hasOne: !!one, names }), disable: L('ui.tuca.iTurnedOffTheRoutinesNames', { hasOne: !!one, names }) }[p.action]
}

// What a new @handle rewrote elsewhere, once applied: the routine requests and instructions that called the old one.
function mentionNote(p: Extract<Proposal, { kind: 'agent' }>): string {
  const m = p.undo?.mentions
  if (!m || p.state !== 'applied') return ''
  const r = Object.keys(m.routines).length
  const a = Object.keys(m.agents).length
  if (!r && !a) return ''
  const parts = [r && L('ui.tuca.rRoutines', { r }), a && L('ui.tuca.agentsInstructions', { a })].filter(Boolean)
  return L('ui.tuca.newAlsoTookTheOldOnesPlace', { parts: parts.join(' e '), parts2: parts.join(' and ') })
}

// A newer card about the same thing (a later reply in the conversation) replaces this one.
const replacedLater = (s: State, message: Message, p: Proposal): boolean => {
  if (!message.conversationId) return false
  const key = proposalKey(p)
  return messagesIn(s, message.conversationId).some((m) => m.at > message.at && proposalsOf(m.run).some((x) => proposalKey(x) === key))
}

// What's under a reply: its new-agent card and its proposals. One card shows as it always did;
// several, as a group to go through ("1 de 5") and apply one by one or all at once. Where the
// new-agent card fills a form instead (the introduction, the builder), it stays out of the group,
// unless other cards need that agent: then "Aplicar todos" creates it as proposed, first.
export function Proposals({ message }: { message: Message }): ReactNode {
  const use = useContext(UseDraft)
  const list = proposalsOf(message.run)
  const draft = message.run?.agentDraft
  const inGroup = !!draft && (!use || list.some((p) => p.needs?.some((n) => n.toLowerCase() === draft.name.toLowerCase())))
  if (list.length + (inGroup ? 1 : 0) <= 1)
    return (
      <>
        {draft && <AgentProposal message={message} />}
        {list[0] && <ProposalCard message={message} index={0} />}
      </>
    )
  return (
    <>
      {draft && !inGroup && <AgentProposal message={message} />}
      <ProposalGroup message={message} withDraft={inGroup} />
    </>
  )
}

type Item = { draft: true } | { draft?: false; index: number }

function ProposalGroup({ message, withDraft }: { message: Message; withDraft: boolean }): ReactNode {
  const list = proposalsOf(message.run)
  const draft = message.run?.agentDraft
  const agents = useStore((s) => s.agents)
  const admin = useStore(amAdmin)
  const replaced = useStore((s) => list.map((p) => replacedLater(s, message, p)))
  const draftReplaced = useStore((s) => !!draft && messagesIn(s, message.conversationId).some((m) => m.at > message.at && !!m.run?.agentDraft))
  // In the order "apply all" goes: the new agent first, then teams, changes, channels, routines.
  const items: Item[] = [...(withDraft ? [{ draft: true } as const] : []), ...applyOrder(list).map((index) => ({ index }))]
  const [at, setAt] = useState(0)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<ProposalsResult | null>(null)
  const [error, setError] = useState('')
  const now = Math.min(at, items.length - 1)
  const item = items[now]!
  const stateOf = (it: Item): 'applied' | 'dismissed' | 'undone' | 'replaced' | 'failed' | 'open' => {
    if (it.draft) return draft?.state === 'created' ? 'applied' : draft?.state === 'dismissed' || draft?.state === 'undone' ? draft.state : draftReplaced ? 'replaced' : 'open'
    const p = list[it.index]!
    return p.state ?? (replaced[it.index] ? 'replaced' : p.error ? 'failed' : 'open')
  }
  const open = items.filter((it) => ['open', 'failed'].includes(stateOf(it)))
  const applied = items.filter((it) => stateOf(it) === 'applied').length
  // What "Desfazer tudo" would take back: the applied cards still in their time (agents', for admins).
  // The new-agent card goes too, even where it's shown apart (the builder).
  const undoables =
    items.filter((it) => !it.draft && list[it.index]!.state === 'applied' && undoable(list[it.index]!.undo) && (admin || !['agent', 'team', 'archive'].includes(list[it.index]!.kind))).length +
    (draft?.state === 'created' && admin && undoable(draft.undo) ? 1 : 0)
  const [undoing, setUndoing] = useState(false)
  async function undoAll(): Promise<void> {
    setUndoing(true)
    setError('')
    try {
      const r = await undoProposals(message.id)
      const refused = r.failed.length + (r.draft?.error ? 1 : 0)
      if (refused) setError(L('ui.tuca.refusedWereNotUndoneValue', { refused, value: [...(r.draft?.error ? [r.draft.error] : []), ...r.failed.map((f) => f.error)].join(' ') }))
    } catch (e) {
      setError(reason(e))
    } finally {
      setUndoing(false)
    }
  }
  const nameOf = (id: string): string => agents.find((a) => a.id === id)?.name ?? L('ui.tuca.agent3')
  const FIELDS = (): Record<string, string> => ({ name: L('ui.tuca.name2'), handle: '@handle', role: L('ui.tuca.role2'), color: L('ui.tuca.color2'), instructions: L('ui.tuca.instructions'), modelId: L('ui.tuca.model2'), effort: L('ui.tuca.effort2'), web: 'web', grants: L('ui.tuca.connectors2'), limit: L('ui.tuca.limit'), computer: L('ui.tuca.computer2'), computerKind: L('ui.tuca.computer2'), browser: L('ui.tuca.browser2'), folders: L('ui.tuca.folders2'), fallbackModelId: L('ui.tuca.reserveModel2') })
  // One line per card, as "apply all" will do it.
  const line = (it: Item): string => {
    if (it.draft) return L('ui.tuca.createTheAgentName', { name: draft!.name })
    const p = list[it.index]!
    if (p.kind === 'agent') {
      const what = [...Object.keys(p.changes).map((k) => FIELDS()[k] ?? k), ...(p.skills?.length ? [L('ui.tuca.skills')] : [])]
      return L('ui.tuca.changeNameofWhat', { nameOf: nameOf(p.agentId), what: what.join(', ') }) + (admin ? '' : L('ui.tuca.goesToTheAdmins'))
    }
    if (p.kind === 'team') return L('ui.tuca.createTheTeamAgents', { agents: p.agents.map((a) => a.name).join(', '), hasChannel: !!p.channel, name: p.channel ? p.channel.name : undefined }) + (admin ? '' : L('ui.tuca.goesToTheAdmins'))
    if (p.kind === 'channel') return L('ui.tuca.createTheNameChannel', { name: p.name })
    if (p.kind === 'members') return p.channels.map((c) => `#${c.name}: ${membersPhrase(c, (id) => agents.find((a) => a.id === id)?.name)}`).join('; ')
    if (p.kind === 'routines') return routinesLine(p, true)
    if (p.kind === 'archive') return L('ui.tuca.archiveNames', { names: p.names.join(', ') }) + (admin ? '' : L('ui.tuca.goesToTheAdmins'))
    const who = p.routine.agentId ? nameOf(p.routine.agentId) : (p.needs?.[0] ?? L('ui.tuca.agent3'))
    if (p.replaces) return L('ui.tuca.changeTheRoutineNameForWho', { name: p.routine.name, who, describeRoutine: describeRoutine(p.routine) })
    return L('ui.tuca.createTheRoutineNameForWho', { name: p.routine.name, who, describeRoutine: describeRoutine(p.routine) })
  }

  async function applyAll(): Promise<void> {
    setBusy(true)
    setError('')
    try {
      const r = await applyProposals(message.id, withDraft && open.some((it) => it.draft))
      setResult(r)
      setConfirming(false)
      // The first that didn't work, to see why.
      const failed = items.findIndex((it) => (it.draft ? !!r.draft?.error : r.failed.some((f) => f.index === it.index)))
      if (failed >= 0) setAt(failed)
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))
    } finally {
      setBusy(false)
    }
  }

  const ok = result ? result.applied.length + (result.draft?.agentId ? 1 : 0) : 0
  const outcome = result && (
    <div className={`proposal-group__result ${result.failed.length || result.draft?.error ? 'is-partial' : ''}`} role="status">
      <strong>
        {[
          ok > 0 && L('ui.tuca.okApplied', { ok }),
          result.failed.length + (result.draft?.error ? 1 : 0) > 0 && L('ui.tuca.failedcountDidntWork', { failedCount: result.failed.length + (result.draft?.error ? 1 : 0) }),
          result.forwarded.length > 0 && L('ui.tuca.forwardedcountSentToTheAdmins', { forwardedCount: result.forwarded.length })
        ]
          .filter(Boolean)
          .join(' · ') || L('ui.tuca.nothingToApply')}
      </strong>
      {(result.draft?.error || result.failed.length > 0) && (
        <ul>
          {result.draft?.error && (
            <li>
              {line({ draft: true })}: {result.draft.error}
            </li>
          )}
          {result.failed.map((f) => (
            <li key={f.index}>
              <button className="link" onClick={() => setAt(items.findIndex((it) => !it.draft && it.index === f.index))}>
                {line({ index: f.index })}
              </button>
              : {f.error}
            </li>
          ))}
        </ul>
      )}
    </div>
  )

  return (
    <div className="proposal-group" aria-label={L('ui.tuca.itemscountProposals', { itemsCount: items.length })}>
      <div className="proposal-group__bar">
        <span className="proposal-group__count small">
          <b>{L('ui.tuca.itemscountProposals', { itemsCount: items.length })}</b>
          {applied > 0 && <span className="muted"> · {L('ui.tuca.appliedApplied', { applied })}</span>}
        </span>
        <div className="proposal-group__dots" role="tablist">
          {items.map((it, i) => (
            <button key={it.draft ? 'draft' : it.index} role="tab" aria-selected={i === now} className={`is-${stateOf(it)} ${i === now ? 'is-now' : ''}`} title={line(it)} onClick={() => setAt(i)} />
          ))}
        </div>
        <div className="proposal-group__pager">
          <button className="icon-btn icon-btn--sm" aria-label={L('ui.tuca.previous')} disabled={now === 0} onClick={() => setAt(now - 1)}>
            ←
          </button>
          <span className="small">{L('ui.tuca.nowOfItemscount', { now: now + 1, itemsCount: items.length })}</span>
          <button className="icon-btn icon-btn--sm" aria-label={L('ui.tuca.next')} disabled={now === items.length - 1} onClick={() => setAt(now + 1)}>
            →
          </button>
        </div>
      </div>
      <div className="proposal-group__card" key={item.draft ? 'draft' : item.index}>
        {item.draft ? <AgentProposal message={message} /> : <ProposalCard message={message} index={item.index} />}
      </div>
      {outcome}
      {confirming ? (
        <div className="proposal-group__confirm">
          <strong className="small">{L('ui.tuca.applyTheOpencountProposals', { openCount: open.length })}</strong>
          <ol className="small">
            {open.map((it) => (
              <li key={it.draft ? 'draft' : it.index}>{line(it)}</li>
            ))}
          </ol>
          <p className="hint">{L('ui.tuca.ifOneDoesntWorkTheOthers')}</p>
          {error && <p className="note note--error">{error}</p>}
          <div className="draft-card__actions">
            <button className="btn btn--primary btn--sm" disabled={busy} onClick={() => void applyAll()}>
              {busy ? L('ui.tuca.applying') : L('ui.tuca.confirm')}
            </button>
            <button className="btn btn--ghost btn--sm" disabled={busy} onClick={() => setConfirming(false)}>
              {L('ui.tuca.cancel')}
            </button>
          </div>
        </div>
      ) : (
        <>
          {open.length > 1 && (
            <div className="draft-card__actions proposal-group__all">
              <button className="btn btn--sm" onClick={() => (setConfirming(true), setResult(null))}>
                {L('ui.tuca.applyAllOpencount', { openCount: open.length })}
              </button>
              <button className="btn btn--ghost btn--sm" onClick={() => dismissProposals(message.id, withDraft)}>
                {L('ui.tuca.discardAll')}
              </button>
            </div>
          )}
          {undoables > 1 && (
            <div className="draft-card__actions proposal-group__all">
              <button className="btn btn--ghost btn--sm" disabled={undoing} onClick={() => void undoAll()}>
                {undoing ? L('ui.tuca.undoing') : L('ui.tuca.undoAllUndoables', { undoables })}
              </button>
            </div>
          )}
          {!confirming && error && <p className="note note--error">{error}</p>}
        </>
      )}
    </div>
  )
}
