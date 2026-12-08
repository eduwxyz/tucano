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
import { describeRoutine } from './Routines'
import { LeveChange } from './leve/Change'
import { LeveDraft } from './leve/Draft'

export const EFFORT = (): Record<AgentDraft['effort'], string> => ({ low: L('esforço baixo', 'low effort'), medium: L('esforço médio', 'medium effort'), high: L('esforço alto', 'high effort'), xhigh: L('esforço máximo', 'max effort') })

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
        {busy ? L('Desfazendo…', 'Undoing…') : L('Desfazer', 'Undo')}
      </button>
      {error && <p className="note note--error proposal-undo-error">{error}</p>}
    </>
  )
}

export function draftAgent(d: AgentDraft): Agent {
  return { ...newAgentDraft(), name: d.name, handle: slug(d.name), role: d.role, color: d.color, instructions: d.instructions, modelId: d.modelId, effort: d.effort, web: d.web, grants: d.grants }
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
  const access = Object.entries(d.grants).map(([id, level]) => `${connectors.find((c) => c.id === id)?.name ?? L('conector', 'connector')} (${level === 'read_write' ? L('leitura e escrita', 'read and write') : L('leitura', 'read')})`)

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
    const id = await askAgent(created.id, d.task)
    navigate({ kind: 'conversation', id })
  }

  return (
    <div className={`draft-card ${d.state || replaced ? 'is-settled' : ''}`}>
      <div className="draft-card__head">
        <AgentAvatar agent={{ name: d.name, color: d.color }} size={40} />
        <div className="grow">
          <strong>{d.name}</strong>
          <span className="muted small">{d.role || L('Agente', 'Agent')}</span>
        </div>
        <span className="tag">{d.auto ? L(`feito por ${by}`, `done by ${by}`) : L(`proposta de ${by}`, `proposed by ${by}`)}</span>
      </div>
      {d.auto && d.state === 'created' && (
        <p className="proposal-receipt small">
          <Icon name="check" size={12} /> {L(`Criei ${d.name}. Dá pra desfazer por ${UNDO_HOURS} horas, enquanto ninguém mexer nele.`, `I made ${d.name}. It can be undone for ${UNDO_HOURS} hours, as long as no one changes it.`)}
        </p>
      )}
      <p className={`draft-card__instructions ${open ? 'is-open' : ''}`} onClick={() => setOpen(!open)} title={open ? undefined : L('Ver tudo', 'Show all')}>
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
          <Icon name="globe" size={12} /> {d.web ? L('Web ligada', 'Web on') : L('Sem web', 'No web')}
        </span>
        <span>
          <Icon name="plug" size={12} /> {access.length ? access.join(', ') : L('Sem conectores', 'No connectors')}
        </span>
      </div>
      {d.reason && <p className="hint">{d.reason}</p>}
      {d.task && <p className="hint">{L('Primeira tarefa', 'First task')}: “{d.task}”</p>}
      {d.rehearsal && <p className="hint">{L('Ensaio (nada foi enviado)', 'Rehearsal (nothing was sent)')}: “{d.rehearsal}”</p>}
      {error && <p className="note note--error">{error}</p>}
      <div className="draft-card__actions">
        {d.state === 'created' ? (
          <>
            <span className="tag tag--ok">{created ? L(`${created.name} entrou no time`, `${created.name} joined the team`) : L('criado', 'created')}</span>
            {created && (
              <>
                {d.auto && d.task && !tried ? (
                  <button className="btn btn--primary btn--sm" title={d.task} onClick={() => void tryIt()}>
                    {L('Testar com a primeira tarefa', 'Try the first task')}
                  </button>
                ) : (
                  <button className="btn btn--primary btn--sm" onClick={() => void openDm(created.id)}>
                    {L('Abrir conversa', 'Open conversation')}
                  </button>
                )}
                <button className="link" onClick={() => navigate({ kind: 'agent', id: created.id })}>
                  {L('Ver perfil', 'See profile')}
                </button>
                {admin && undoable(d.undo) && <UndoButton run={() => undoProposal(message.id, undefined, true)} />}
              </>
            )}
          </>
        ) : d.state === 'undone' ? (
          <span className="tag">{L('desfeito', 'undone')}</span>
        ) : d.state === 'dismissed' ? (
          <span className="tag">{L('descartado', 'discarded')}</span>
        ) : replaced ? (
          <span className="muted small">{L('Trocada por uma proposta mais nova.', 'Replaced by a newer proposal.')}</span>
        ) : use ? (
          <button className="btn btn--primary btn--sm" onClick={() => use(d, message.id)}>
            {L('Usar esse agente', 'Use this agent')}
          </button>
        ) : (
          <>
            <button className="btn btn--primary btn--sm" disabled={busy} onClick={() => void create()}>
              {d.task ? L('Criar e testar', 'Create and try it') : L('Criar', 'Create')}
            </button>
            <button className="btn btn--sm" onClick={() => navigate({ kind: 'new-agent', draft: draftAgent(d), fromMessage: message.id })}>
              {L('Editar antes', 'Edit first')}
            </button>
            <button className="btn btn--ghost btn--sm" onClick={() => settleDraft(message.id)}>
              {L('Descartar', 'Discard')}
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
    Object.entries(g).map(([id, level]) => `${connectors.find((c) => c.id === id)?.name ?? L('conector', 'connector')} (${level === 'read_write' ? L('leitura e escrita', 'read and write') : L('leitura', 'read')})`).join(', ') || L('nenhum', 'none')
  // "mac" is right on the machine the app runs on: this Mac, this computer, or the server (Tucano Pro), as the agent page names it.
  const here: 'mac' | 'computer' | 'server' = server ? 'server' : platform === 'mac' ? 'mac' : 'computer'
  const directly = here === 'server' ? L('direto no servidor', 'right on the server') : here === 'mac' ? L('este Mac (roda como você)', 'this Mac (runs as you)') : L('este computador (roda como você)', 'this computer (runs as you)')
  const computerText = (on: boolean | undefined, kind: Agent['computerKind']): string => (!on ? L('nenhum', 'none') : kind === 'mac' ? directly : L('Linux isolado', 'isolated Linux'))
  const folderList = (fs: LentFolder[]): string => fs.map((f) => `${f.path.replace(/^\/(Users|home)\/[^/]+/, '~')} (${f.readOnly ? L('leitura', 'read') : L('leitura e escrita', 'read and write')})`).join(', ') || L('nenhuma', 'none')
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
      if (forAdmin) setSent(L('Mandei pros admins aplicarem. Você recebe um aviso quando decidirem.', 'Sent to the admins to apply. You’ll hear when they decide.'))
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
    const level = (e: Agent['effort']): string => ({ low: L('baixo', 'low'), medium: L('médio', 'medium'), high: L('alto', 'high'), xhigh: L('máximo', 'max') })[e]
    if (agent) {
      if (c.name !== undefined) rows.push([L('Nome', 'Name'), was.name ?? '', c.name])
      if (c.handle !== undefined) rows.push(['@handle', `@${was.handle ?? ''}`, `@${c.handle}`])
      if (c.role !== undefined) rows.push([L('Função', 'Role'), was.role || '—', c.role])
      if (c.color !== undefined) rows.push([L('Cor', 'Color'), was.color ?? agent.color, c.color])
      if (c.modelId !== undefined) rows.push([L('Modelo', 'Model'), modelName(was.modelId ?? ''), modelName(c.modelId)])
      if (c.effort !== undefined) rows.push([L('Esforço', 'Effort'), level(was.effort ?? agent.effort), level(c.effort)])
      if (c.fallbackModelId !== undefined) rows.push([L('Modelo reserva', 'Reserve model'), was.fallbackModelId ? modelName(was.fallbackModelId) : L('nenhum', 'none'), c.fallbackModelId ? modelName(c.fallbackModelId) : L('nenhum', 'none')])
      if (c.web !== undefined) rows.push(['Web', was.web !== false ? L('ligada', 'on') : L('desligada', 'off'), c.web ? L('ligada', 'on') : L('desligada', 'off')])
      if (c.grants !== undefined) rows.push([L('Conectores', 'Connectors'), grantList(was.grants ?? {}), grantList(c.grants)])
      // 0 is no limit, so the card says that instead of a figure that reads as "set it to zero".
      if (c.limit !== undefined) rows.push([L('Limite do mês', "Month's limit"), monthlyLimitText(was.limit ?? agent.limit), monthlyLimitText(c.limit)])
      // A computer, a browser and folders, said plainly: what each lets the agent do.
      if (c.computer !== undefined || c.computerKind !== undefined)
        rows.push([L('Computador', 'Computer'), computerText(was.computer ?? agent.computer, was.computerKind ?? agent.computerKind), computerText(c.computer ?? agent.computer, c.computerKind ?? agent.computerKind)])
      if (c.browser !== undefined) rows.push([L('Navegador', 'Browser'), was.browser ? L('ligado', 'on') : L('desligado', 'off'), c.browser ? L('ligado', 'on') : L('desligado', 'off')])
      if (c.folders !== undefined) rows.push([L('Pastas', 'Folders'), folderList(was.folders ?? []), folderList(c.folders)])
    }
    // Skills follow/stop following, as the agent page's tick would do (one row per skill).
    for (const sc of p.skills ?? []) {
      const k = skillsList.find((x) => x.id === sc.skillId)
      const name = k?.name ?? sc.skillId
      rows.push([L('Skill', 'Skill'), sc.on ? L('não seguia', "wasn't following") : name, sc.on ? name : L('deixa de seguir', 'stops following')])
    }
    const onMac = (c.computer ?? agent?.computer) === true && (c.computerKind ?? agent?.computerKind) === 'mac' && (c.computer !== undefined || c.computerKind !== undefined)
    head = (
      <>
        {agent && <AgentAvatar agent={agent} size={40} />}
        <div className="grow">
          <strong>{L(`Ajustar ${agent?.name ?? 'agente'}`, `Change ${agent?.name ?? 'agent'}`)}</strong>
          <span className="muted small">{agent?.role || L('Agente', 'Agent')}</span>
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
              ? L('No Mac, o agente roda como você: vê e muda seus arquivos e usa os programas daqui. Se não precisar de algo que só existe neste Mac, prefira o Linux isolado.', 'On the Mac the agent runs as you: it sees and changes your files and uses the programs here. Unless it needs something only this Mac has, prefer the isolated Linux.')
              : L('Direto no computador, o agente roda como você: vê e muda seus arquivos e usa os programas daqui. Se não precisar de algo que só existe neste computador, prefira o Linux isolado.', 'Right on the computer the agent runs as you: it sees and changes your files and uses the programs here. Unless it needs something only this computer has, prefer the isolated Linux.')}
          </p>
        )}
        {mentionNote(p) && <p className="hint">{mentionNote(p)}</p>}
        {c.instructions !== undefined && (
          <>
            <span className="muted small">{L('Instruções novas', 'New instructions')}</span>
            <p className={`draft-card__instructions ${open ? 'is-open' : ''}`} onClick={() => setOpen(!open)} title={open ? undefined : L('Ver tudo', 'Show all')}>
              {c.instructions}
            </p>
            {instructionLengthNote(c.instructions.length) && <p className="hint hint--warn">{instructionLengthNote(c.instructions.length)}</p>}
          </>
        )}
      </>
    )
    done = agent && (
      <button className="link" onClick={() => navigate({ kind: 'agent', id: agent.id })}>
        {L('Ver perfil', 'See profile')}
      </button>
    )
  } else if (p.kind === 'routine') {
    // For an agent proposed in the same reply: its name, until it's made.
    const agent = agentOf(p.routine.agentId)
    const newName = !agent ? p.needs?.[0] : undefined
    const conv = conversations.find((c) => c.id === p.routine.conversationId)
    const where = (id: string): string => {
      const c = conversations.find((x) => x.id === id)
      return c && c.kind === 'channel' ? `#${c.name}` : L('na DM', 'in the DM')
    }
    // A routine that exists, changed in place: what changes, before and after.
    const w = p.replaces ? p.was : undefined
    const rows: [string, string, string][] = []
    if (w) {
      const r = p.routine
      if (w.name !== r.name) rows.push([L('Nome', 'Name'), w.name, r.name])
      if (w.agentId !== r.agentId) rows.push([L('Agente', 'Agent'), agentOf(w.agentId)?.name ?? '—', agent?.name ?? '—'])
      if (JSON.stringify(w.schedule) !== JSON.stringify(r.schedule)) rows.push([L('Quando', 'When'), describeRoutine(w), describeRoutine(r)])
      if (w.conversationId !== r.conversationId) rows.push([L('Onde', 'Where'), where(w.conversationId), where(r.conversationId)])
      if (w.enabled !== r.enabled) rows.push([L('Estado', 'State'), w.enabled ? L('ligada', 'on') : L('desligada', 'off'), r.enabled ? L('ligada', 'on') : L('desligada', 'off')])
    }
    head = (
      <>
        <span className="proposal-icon">
          <Icon name="clock" size={18} />
        </span>
        <div className="grow">
          <strong>{p.routine.name}</strong>
          <span className="muted small">{w ? L('Mudar a rotina', 'Change the routine') : p.routine.enabled ? L('Rotina nova', 'New routine') : L('Rotina nova, desligada', 'New routine, off')}</span>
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
            <span className="muted small">{L('Pedido novo', 'New request')}</span>
            <p className={`draft-card__instructions ${open ? 'is-open' : ''}`} onClick={() => setOpen(!open)} title={open ? undefined : L('Ver tudo', 'Show all')}>
              {p.routine.prompt}
            </p>
          </>
        )}
      </>
    ) : (
      <>
        <div className="draft-card__facts small">
          <span>{agent && <AgentAvatar agent={agent} size={14} />} {agent?.name ?? newName ?? L('agente', 'agent')}</span>
          <span>
            <Icon name="clock" size={12} /> {describeRoutine(p.routine)}
          </span>
          <span>{conv && conv.kind === 'channel' ? `#${conv.name}` : L('na DM', 'in the DM')}</span>
        </div>
        <p className={`draft-card__instructions ${open ? 'is-open' : ''}`} onClick={() => setOpen(!open)} title={open ? undefined : L('Ver tudo', 'Show all')}>
          {p.routine.prompt}
        </p>
      </>
    )
    done = (
      <button className="link" onClick={() => navigate({ kind: 'routines' })}>
        {L('Ver em Rotinas', 'See in Routines')}
      </button>
    )
  } else if (p.kind === 'routines') {
    // Routines that exist, deleted or turned on or off at once: their names, as they were.
    const title = { delete: L('Apagar rotinas', 'Delete routines'), enable: L('Ligar rotinas', 'Turn routines on'), disable: L('Desligar rotinas', 'Turn routines off') }[p.action]
    head = (
      <>
        <span className="proposal-icon">
          <Icon name="clock" size={18} />
        </span>
        <div className="grow">
          <strong>{title}</strong>
          <span className="muted small">{p.names.length === 1 ? L('1 rotina', '1 routine') : L(`${p.names.length} rotinas`, `${p.names.length} routines`)}</span>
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
        {L('Ver em Rotinas', 'See in Routines')}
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
          <strong>{list.length === 1 ? L(`Arquivar ${list[0]!.name}`, `Archive ${list[0]!.name}`) : L(`Arquivar ${list.length} agentes`, `Archive ${list.length} agents`)}</strong>
          <span className="muted small">{L('Para de trabalhar e as rotinas desligam; o histórico e o @ ficam.', 'Stops working and its routines turn off; the history and the @ stay.')}</span>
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
          <strong>{p.channel ? `#${p.channel.name}` : L(`Um time de ${p.agents.length}`, `A team of ${p.agents.length}`)}</strong>
          <span className="muted small">{p.channel?.topic || L(`Time de ${p.agents.length} agentes`, `Team of ${p.agents.length} agents`)}</span>
        </div>
      </>
    )
    body = (
      <div className="team-card">
        {p.agents.map((d) => {
          const m = modelInfo(d.modelId)
          return (
            <div key={d.name} className="team-card__agent">
              <AgentAvatar agent={{ name: d.name, color: d.color }} size={28} />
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
        {L('Abrir canal', 'Open channel')}
      </button>
    ) : undefined
  } else {
    const members = [...p.members.map(agentOf).filter((a): a is Agent => !!a).map((a) => a.name), ...(p.needs ?? [])]
    head = (
      <>
        <span className="proposal-icon">#</span>
        <div className="grow">
          <strong>#{p.name}</strong>
          <span className="muted small">{p.topic || L('Canal novo', 'New channel')}</span>
        </div>
      </>
    )
    body = (
      <div className="draft-card__facts small">
        <span>{members.join(', ')}</span>
        <span>{p.threads ? L('Em threads, uma por mensagem', 'In threads, one per message') : L('Na conversa, como um chat', 'In the conversation, like a chat')}</span>
      </div>
    )
    done = p.appliedId && (
      <button className="btn btn--primary btn--sm" onClick={() => navigate({ kind: 'conversation', id: p.appliedId! })}>
        {L('Abrir canal', 'Open channel')}
      </button>
    )
  }

  // What was done, in the first person, once it applied by itself: the card is its receipt.
  const receipt = (): string => {
    if (p.kind === 'agent') {
      const FIELDS: Record<string, string> = { name: L('nome', 'name'), handle: '@handle', role: L('função', 'role'), color: L('cor', 'color'), instructions: L('instruções', 'instructions'), modelId: L('modelo', 'model'), effort: L('esforço', 'effort'), web: 'web', grants: L('conectores', 'connectors'), limit: L('limite', 'limit'), computer: L('computador', 'computer'), computerKind: L('computador', 'computer'), browser: L('navegador', 'browser'), folders: L('pastas', 'folders'), fallbackModelId: L('modelo reserva', 'reserve model') }
      const what = [...Object.keys(p.changes).map((k) => FIELDS[k] ?? k), ...(p.skills?.length ? [L('skills', 'skills')] : [])]
      return L(`Mudei ${agentOf(p.agentId)?.name ?? 'o agente'}: ${what.join(', ')}.`, `I changed ${agentOf(p.agentId)?.name ?? 'the agent'}: ${what.join(', ')}.`)
    }
    if (p.kind === 'routine') return p.replaces ? L(`Mudei a rotina “${p.routine.name}”.`, `I changed the routine “${p.routine.name}”.`) : L(`Criei a rotina “${p.routine.name}”${p.routine.enabled ? '' : ', desligada'}.`, `I made the routine “${p.routine.name}”${p.routine.enabled ? '' : ', off'}.`)
    if (p.kind === 'routines') return routinesLine(p) + '.'
    if (p.kind === 'archive') return L(`Arquivei ${p.names.join(', ')}.`, `I archived ${p.names.join(', ')}.`)
    if (p.kind === 'channel') return L(`Criei o canal #${p.name}.`, `I made the #${p.name} channel.`)
    const names = p.agents.map((a) => a.name).join(', ')
    return p.channel ? L(`Criei o time: ${names}, no #${p.channel.name}.`, `I made the team: ${names}, in #${p.channel.name}.`) : L(`Criei o time: ${names}.`, `I made the team: ${names}.`)
  }

  return (
    <div className={`draft-card ${p.state || replaced ? 'is-settled' : ''}`}>
      <div className="draft-card__head">
        {head}
        <span className="tag">{p.auto ? L(`feito por ${by}`, `done by ${by}`) : L(`proposta de ${by}`, `proposed by ${by}`)}</span>
      </div>
      {p.auto && p.state === 'applied' && (
        <p className="proposal-receipt small">
          <Icon name="check" size={12} /> {receipt()} {L(`Dá pra desfazer por ${UNDO_HOURS} horas, enquanto ninguém mexer.`, `It can be undone for ${UNDO_HOURS} hours, as long as no one changes it.`)}
        </p>
      )}
      {accessOnly && !p.state && <p className="hint">{L('Isso dá acesso ou mexe no gasto: só vale quando você confirmar.', 'This grants access or changes spending. It takes effect only after you confirm it.')}</p>}
      {body}
      {p.reason && <p className="hint">{p.reason}</p>}
      {p.needs?.length && !p.state ? (
        <p className="hint proposal__needs">
          <Icon name="layers" size={12} />{' '}
          {missing.length
            ? L(`Depende de ${missing.join(', ')}, que não está em nenhum card desta resposta: crie antes (peça ao Tuca) e aplique esta depois.`, `Depends on ${missing.join(', ')}, which isn't in any card of this reply: create it first (ask Tuca), then apply this one.`)
            : fromReply.length
              ? L(`Depende de ${fromReply.join(', ')}, proposto nesta mesma resposta: é criado antes.`, `Depends on ${fromReply.join(', ')}, proposed in this same reply: it's made first.`)
              : L(`É de ${p.needs.join(', ')}, que já está no time.`, `It's for ${p.needs.join(', ')}, already on the team.`)}
        </p>
      ) : null}
      {(error || (!p.state && p.error)) && <p className="note note--error">{error || p.error}</p>}
      <div className="draft-card__actions">
        {p.state === 'applied' ? (
          <>
            <span className="tag tag--ok">{p.auto ? L('feito', 'done') : L('aplicado', 'applied')}</span>
            {done}
            {!forAdmin && undoable(p.undo) && <UndoButton run={() => undoProposal(message.id, index)} />}
          </>
        ) : p.state === 'undone' ? (
          <span className="tag">{L('desfeito', 'undone')}</span>
        ) : p.state === 'dismissed' ? (
          <span className="tag">{L('descartado', 'discarded')}</span>
        ) : replaced ? (
          <span className="muted small">{L('Trocada por uma proposta mais nova.', 'Replaced by a newer proposal.')}</span>
        ) : sent ? (
          <span className="muted small">{sent}</span>
        ) : (
          <>
            <button className="btn btn--primary btn--sm" disabled={busy} onClick={() => void apply()}>
              {forAdmin ? L('Pedir a um admin', 'Ask an admin') : p.kind === 'team' ? L('Criar time', 'Create team') : L('Aplicar', 'Apply')}
            </button>
            <button className="btn btn--ghost btn--sm" disabled={busy} onClick={() => dismissProposal(message.id, index)}>
              {L('Descartar', 'Discard')}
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
  if (todo) return { delete: L(`Apagar ${one ? 'a rotina' : 'as rotinas'} ${names}`, `Delete ${one ? 'the routine' : 'the routines'} ${names}`), enable: L(`Ligar ${one ? 'a rotina' : 'as rotinas'} ${names}`, `Turn on ${one ? 'the routine' : 'the routines'} ${names}`), disable: L(`Desligar ${one ? 'a rotina' : 'as rotinas'} ${names}`, `Turn off ${one ? 'the routine' : 'the routines'} ${names}`) }[p.action]
  return { delete: L(`Apaguei ${one ? 'a rotina' : 'as rotinas'} ${names}`, `I deleted ${one ? 'the routine' : 'the routines'} ${names}`), enable: L(`Liguei ${one ? 'a rotina' : 'as rotinas'} ${names}`, `I turned on ${one ? 'the routine' : 'the routines'} ${names}`), disable: L(`Desliguei ${one ? 'a rotina' : 'as rotinas'} ${names}`, `I turned off ${one ? 'the routine' : 'the routines'} ${names}`) }[p.action]
}

// What a new @handle rewrote elsewhere, once applied: the routine requests and instructions that called the old one.
function mentionNote(p: Extract<Proposal, { kind: 'agent' }>): string {
  const m = p.undo?.mentions
  if (!m || p.state !== 'applied') return ''
  const r = Object.keys(m.routines).length
  const a = Object.keys(m.agents).length
  if (!r && !a) return ''
  const parts = [r && L(r === 1 ? '1 rotina' : `${r} rotinas`, r === 1 ? '1 routine' : `${r} routines`), a && L(a === 1 ? 'as instruções de 1 agente' : `as instruções de ${a} agentes`, a === 1 ? "1 agent's instructions" : `${a} agents' instructions`)].filter(Boolean)
  return L(`O @ novo também entrou no lugar do antigo em ${parts.join(' e ')}.`, `The new @ also took the old one's place in ${parts.join(' and ')}.`)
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
      if (refused) setError(L(`${refused === 1 ? 'Uma não foi desfeita' : `${refused} não foram desfeitas`}: ${[...(r.draft?.error ? [r.draft.error] : []), ...r.failed.map((f) => f.error)].join(' ')}`, `${refused === 1 ? 'One was not undone' : `${refused} were not undone`}: ${[...(r.draft?.error ? [r.draft.error] : []), ...r.failed.map((f) => f.error)].join(' ')}`))
    } catch (e) {
      setError(reason(e))
    } finally {
      setUndoing(false)
    }
  }
  const nameOf = (id: string): string => agents.find((a) => a.id === id)?.name ?? L('um agente', 'an agent')
  const FIELDS = (): Record<string, string> => ({ name: L('nome', 'name'), handle: '@handle', role: L('função', 'role'), color: L('cor', 'color'), instructions: L('instruções', 'instructions'), modelId: L('modelo', 'model'), effort: L('esforço', 'effort'), web: 'web', grants: L('conectores', 'connectors'), limit: L('limite', 'limit'), computer: L('computador', 'computer'), computerKind: L('computador', 'computer'), browser: L('navegador', 'browser'), folders: L('pastas', 'folders'), fallbackModelId: L('modelo reserva', 'reserve model') })
  // One line per card, as "apply all" will do it.
  const line = (it: Item): string => {
    if (it.draft) return L(`Criar o agente ${draft!.name}`, `Create the agent ${draft!.name}`)
    const p = list[it.index]!
    if (p.kind === 'agent') {
      const what = [...Object.keys(p.changes).map((k) => FIELDS()[k] ?? k), ...(p.skills?.length ? [L('skills', 'skills')] : [])]
      return L(`Ajustar ${nameOf(p.agentId)}: ${what.join(', ')}`, `Change ${nameOf(p.agentId)}: ${what.join(', ')}`) + (admin ? '' : L(' (vai pros admins)', ' (goes to the admins)'))
    }
    if (p.kind === 'team') return L(`Criar o time ${p.agents.map((a) => a.name).join(', ')}${p.channel ? ` e #${p.channel.name}` : ''}`, `Create the team ${p.agents.map((a) => a.name).join(', ')}${p.channel ? ` and #${p.channel.name}` : ''}`) + (admin ? '' : L(' (vai pros admins)', ' (goes to the admins)'))
    if (p.kind === 'channel') return L(`Criar o canal #${p.name}`, `Create the #${p.name} channel`)
    if (p.kind === 'routines') return routinesLine(p, true)
    if (p.kind === 'archive') return L(`Arquivar ${p.names.join(', ')}`, `Archive ${p.names.join(', ')}`) + (admin ? '' : L(' (vai pros admins)', ' (goes to the admins)'))
    const who = p.routine.agentId ? nameOf(p.routine.agentId) : (p.needs?.[0] ?? L('um agente', 'an agent'))
    if (p.replaces) return L(`Mudar a rotina “${p.routine.name}” de ${who} (${describeRoutine(p.routine)})`, `Change the routine “${p.routine.name}” for ${who} (${describeRoutine(p.routine)})`)
    return L(`Criar a rotina “${p.routine.name}” de ${who} (${describeRoutine(p.routine)})`, `Create the routine “${p.routine.name}” for ${who} (${describeRoutine(p.routine)})`)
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
          ok > 0 && L(`${ok} ${ok === 1 ? 'aplicada' : 'aplicadas'}`, `${ok} applied`),
          result.failed.length + (result.draft?.error ? 1 : 0) > 0 && L(`${result.failed.length + (result.draft?.error ? 1 : 0)} não deu certo`, `${result.failed.length + (result.draft?.error ? 1 : 0)} didn't work`),
          result.forwarded.length > 0 && L(`${result.forwarded.length} ${result.forwarded.length === 1 ? 'enviada' : 'enviadas'} aos admins`, `${result.forwarded.length} sent to the admins`)
        ]
          .filter(Boolean)
          .join(' · ') || L('Nada a aplicar.', 'Nothing to apply.')}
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
    <div className="proposal-group" aria-label={L(`${items.length} propostas`, `${items.length} proposals`)}>
      <div className="proposal-group__bar">
        <span className="proposal-group__count small">
          <b>{L(`${items.length} propostas`, `${items.length} proposals`)}</b>
          {applied > 0 && <span className="muted"> · {L(`${applied} ${applied === 1 ? 'aplicada' : 'aplicadas'}`, `${applied} applied`)}</span>}
        </span>
        <div className="proposal-group__dots" role="tablist">
          {items.map((it, i) => (
            <button key={it.draft ? 'draft' : it.index} role="tab" aria-selected={i === now} className={`is-${stateOf(it)} ${i === now ? 'is-now' : ''}`} title={line(it)} onClick={() => setAt(i)} />
          ))}
        </div>
        <div className="proposal-group__pager">
          <button className="icon-btn icon-btn--sm" aria-label={L('Anterior', 'Previous')} disabled={now === 0} onClick={() => setAt(now - 1)}>
            ←
          </button>
          <span className="small">{L(`${now + 1} de ${items.length}`, `${now + 1} of ${items.length}`)}</span>
          <button className="icon-btn icon-btn--sm" aria-label={L('Próxima', 'Next')} disabled={now === items.length - 1} onClick={() => setAt(now + 1)}>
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
          <strong className="small">{L(`Aplicar ${open.length === 1 ? 'a proposta que falta' : `as ${open.length} propostas que faltam`}, nesta ordem:`, `Apply the ${open.length === 1 ? 'proposal left' : `${open.length} proposals left`}, in this order:`)}</strong>
          <ol className="small">
            {open.map((it) => (
              <li key={it.draft ? 'draft' : it.index}>{line(it)}</li>
            ))}
          </ol>
          <p className="hint">{L('Se uma não der certo, as outras seguem e você vê o porquê.', "If one doesn't work, the others go on and you see why.")}</p>
          {error && <p className="note note--error">{error}</p>}
          <div className="draft-card__actions">
            <button className="btn btn--primary btn--sm" disabled={busy} onClick={() => void applyAll()}>
              {busy ? L('Aplicando…', 'Applying…') : L('Confirmar', 'Confirm')}
            </button>
            <button className="btn btn--ghost btn--sm" disabled={busy} onClick={() => setConfirming(false)}>
              {L('Cancelar', 'Cancel')}
            </button>
          </div>
        </div>
      ) : (
        <>
          {open.length > 1 && (
            <div className="draft-card__actions proposal-group__all">
              <button className="btn btn--sm" onClick={() => (setConfirming(true), setResult(null))}>
                {L(`Aplicar todos (${open.length})`, `Apply all (${open.length})`)}
              </button>
              <button className="btn btn--ghost btn--sm" onClick={() => dismissProposals(message.id, withDraft)}>
                {L('Descartar todos', 'Discard all')}
              </button>
            </div>
          )}
          {undoables > 1 && (
            <div className="draft-card__actions proposal-group__all">
              <button className="btn btn--ghost btn--sm" disabled={undoing} onClick={() => void undoAll()}>
                {undoing ? L('Desfazendo…', 'Undoing…') : L(`Desfazer tudo (${undoables})`, `Undo all (${undoables})`)}
              </button>
            </div>
          )}
          {!confirming && error && <p className="note note--error">{error}</p>}
        </>
      )}
    </div>
  )
}
