import { captureThoughtLine, restoreThoughtLine, type ThoughtLine } from '../thought-reading'
import { L, lang, locale } from '../../../shared/lang'
import { overMonthlyLimit } from '../../../shared/limits'
import { sectorName } from '../../../shared/org'
import { actionLabel, innerActions, isRunner } from '../../../shared/composio'
import { neverAllowedForGood, ruleTool, runnerRules } from '../../../shared/classify'
import { kindLabel, actionVerb, COMPUTADOR, shellActions } from '../../../shared/actions'
import { isValidElement, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import Markdown, { type ExtraProps } from 'react-markdown'
import remarkBreaks from 'remark-breaks'
import { readable } from '../../../shared/reading'
import { DRAFT_LANGS, draftKind, parseDraft } from '../../../shared/draft'
import { ITEM_LANGS, parseItems, type ItemGroup, type ItemRow } from '../../../shared/items'
import { safeUrl } from '../links'
import { youtubeIds } from '../../../shared/video-preview'
import { YouTubePreviewCard } from './VideoPreview'
import { remarkLocalPaths } from '../../../shared/path-text'
import { remarkMentions, splitMentions } from '../../../shared/mention-text'
import { MAX_IMAGES_PER_MESSAGE, saidAt, type Run } from '../../../shared/types'
import { CUT, WORKLESS_LABELS, canContinue } from '../../../shared/run-progress'
import { countedOutput, doingNow, failedRows, lastSaid, recentRows, stepsSummary, stepViews, type StepRowView } from '../../../shared/step-view'
import { localLinkFor } from './LocalLink'
import remarkGfm from 'remark-gfm'
import { KeepInWiki, WikiChip, WikiLink, wikiLinks } from './Wiki'
import { WorkDrawer } from './WorkDrawer'
import { FeedbackDraftCard } from './Feedback'
import { lentComputersOf } from '../lent'
import { canEditChannel,
  agentById,
  approvalsIn,
  askerIn,
  threadAsksIn,
  messagesIn,
  attachedTo,
  conversationIndex,
  initials,
  isMine,
  personName,
  conversationTitle,
  liveBrowserOn,
  loadOlder,
  loadThread,
  messageById,
  repliesOf,
  timelineOf,
  useLiveText,
  useLiveThoughtState,
  workingIds,
  openDialog,
  decideApproval,
  decideMemory,
  describeSchedule,
  editSummary,
  editThreadSummary,
  ENGINES,
  forgetMemory,
  modelById,
  navigate,
  openExternal,
  openDm,
  openPanel,
  widenPanel,
  getState,
  windowless,
  openThread,
  seeThread,
  openTuca,
  proposalsOf,
  removeRoutine,
  retryRun,
  continueRun,
  continueJob,
  ACCESS_REQUEST,
  countedTokens,
  sendMessage,
  updateSettings,
  toast,
  typing,
  setTab,
  stopRun,
  summarizeNow,
  summarizeThreadNow,
  useStore,
  SUMMARY_MAX_AFTER,
  SUMMARY_WINDOW,
  type Agent,
  type Approval,
  type Artifact,
  type Conversation,
  type Author,
  type Delegation,
  type DelegationRef,
  type Message,
  isTeam,
  isMac,
  cancelTranscribe,
  transcribe,
  voiceStatus,
  amAdmin,
  isLeve,
  answerQuestion,
  canDecide,
  confirmQuestion,
  personById,
  mentionsOnly,
  teamMode,
  useWholeSteps,
  type Person,
  type State
} from '../store'
import { askWay } from './OrgSectors'
import { runStep } from '../board'
import { ResultCard } from './ResultCard'
import { LeveAnswered, LeveApproval, LeveArranged, LeveHanded, LeveThinking, LeveWork } from './leve/Message'
import { LeveReplyLink } from './leve/team/ReplyLink'
import { PersonAvatar } from './PersonPicture'
import { PersonFace } from './leve/team/bits'
import { AttachButton, AttachedList, DropOverlay, isFile, pastedFiles, touchScreen, uploadsOf, useAttachments, useFileDrop, type Attached } from './Attachments'
import { AgentAvatar, Icon, MeAvatar, ago, ownColor, duration, time, tokens, usd, useJustEnded } from './ui'
import { KeyRequestCard } from './Vault'
import { ConnectAccountCard, isConnectRequest } from './ConnectorStore'
import { historyStatus } from '../approval-history'
import { COFRE } from '../../../shared/vault'
import { PanelResize } from './SidebarResize'
import { canRecord, NoSound, record, type Recording } from '../voice'
import { useVoice, VoicePopover } from './VoiceSetup'
import { ArtifactCard, ArtifactGallery, BrowserCard, ServiceCard, SidePanel, WidenButton } from './Panel'
import { onComposerImages } from '../composer-attach'
import { describeRoutine, when } from './Routines'
import { idsOf, shownMessages, spanOf, type RoutineRunPair, type Shown } from '../routine-runs'
import { Proposals } from './Tuca'
import { FoldToggle } from './Fold'
import { AnswersSummary, AskCard, asShown, cardAnswers, NextStepsCard, ReplacedStepsCard } from './Decisions'
import { AskStrip } from './AskStrip'
import { hasOpenSteps, questionsOf, type Answer, type Decision } from '../../../shared/questions'
import { AgentCardButton } from './AgentCard'
import { RequestRow, isRequestRow, requestState } from './RequestRows'

// Something exact a person may want to check (the raw error, a tool's arguments), folded until asked.
export function Details({ label, initiallyOpen = false, children }: { label: string; initiallyOpen?: boolean; children: ReactNode }): ReactNode {
  const [open, setOpen] = useState(initiallyOpen)
  return (
    <div className="note">
      <FoldToggle open={open} onToggle={() => setOpen(!open)}>
        {label}
      </FoldToggle>
      {open && children}
    </div>
  )
}

// A tool's name as words: "create_issue" → "create issue", "getPullRequest" → "get pull request".
export const toolWords = (name: string): string =>
  name
    .replace(/^mcp__[^_]+__/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_\-.]+/g, ' ')
    .trim()
    .toLowerCase()

export const accountLabel = (label: string, account?: string): string => (account ? `${label} (${L('conta', 'account')} ${account})` : label)

// An approval's arguments a person can read at a glance: the plain values, named in words.
// Nested ones stay in the exact details.
function argSummary(args: Record<string, unknown>): { shown: [string, string][]; more: boolean } {
  const plain = (v: unknown): string | undefined =>
    typeof v === 'string' ? (v.length > 160 ? `${v.slice(0, 160)}…` : v) : typeof v === 'number' || typeof v === 'boolean' ? String(v) : Array.isArray(v) && v.every((x) => typeof x === 'string' || typeof x === 'number') ? v.join(', ') : undefined
  const all = Object.entries(args).filter(([, v]) => v !== undefined && v !== null && v !== '')
  const shown = all
    .map(([k, v]): [string, string | undefined] => [toolWords(k), plain(v)])
    .filter((e): e is [string, string] => !!e[1]?.trim())
    .slice(0, 5)
  // What the glance leaves out (a long text cut, a nested value, a sixth field) is said, not hidden.
  return { shown, more: shown.length < all.length || all.some(([, v]) => typeof v === 'string' && v.length > 160) }
}

// "Vale até as 14:30." / "Good until 2:30 PM.", with the day when it isn't today.
function until(at: number): string {
  const d = new Date(at)
  const hm = d.toLocaleTimeString(locale(), lang() === 'en' ? { hour: 'numeric', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit' })
  if (d.toDateString() === new Date().toDateString()) return L(`Vale até as ${hm}.`, `Good until ${hm}.`)
  const day = d.toLocaleDateString(locale(), { day: 'numeric', month: 'short' }).replace('.', '')
  return L(`Vale até ${day}, às ${hm}.`, `Good until ${day}, ${hm}.`)
}

export function ConversationView({ id }: { id: string }): ReactNode {
  const conv = useStore((s) => s.conversations.find((c) => c.id === id))
  const editsChannel = useStore((s) => !!conv && canEditChannel(s, conv))
  const title = useStore((s) => (conv ? conversationTitle(s, conv) : ''))
  // An archived agent stays in the channel for when it comes back, but it isn't in
  // the room: out of the stack, the count and the @ list. A DM still shows whose it is.
  const members = useStore((s) => {
    if (!conv) return []
    const all = conv.members.map((m) => agentById(s, m)).filter((a): a is Agent => !!a)
    return conv.kind === 'dm' ? all : all.filter(isTeam)
  })
  const timeline = useStore((s) => timelineOf(s, id))
  // The index, not its Map: useStore's shallow compare finds no keys in a Map and would keep the first one.
  const { replies } = useStore((s) => conversationIndex(s, id))
  const older = useStore((s) => !!s.history[id])
  const focus = useStore((s) => (s.view?.kind === 'conversation' && s.view.id === id ? s.view.message : undefined))
  // Opened on a message from before what's here (a routine's run, a report): it comes first.
  const focusHere = !!focus && timeline.some((m) => m.id === focus)
  useEffect(() => {
    if (focus && !focusHere) void loadOlder(id, focus)
  }, [id, focus, focusHere])
  const thread = useStore((s) => (s.panel?.kind === 'thread' ? s.panel.id : undefined))
  const wide = useStore((s) => s.panelWide)
  // Something above the field pressed to go to a reply: open its thread first when it lives in one.
  // The count is what makes pressing the same one again move again.
  const [jump, setJump] = useState<{ id: string; rootId?: string; n: number } | null>(null)
  const onJump = (messageId: string, threadId?: string): void => {
    if (threadId) openThread(threadId)
    setJump((j) => ({ id: messageId, ...(threadId ? { rootId: threadId } : {}), n: (j?.n ?? 0) + 1 }))
  }
  // Opened on a message from elsewhere (a notification, the inbox): that's the newest place to be.
  useEffect(() => {
    if (focus) setJump(null)
  }, [focus])
  const [showSummary, setShowSummary] = useState(false)
  const firstChannel = useStore((s) => s.conversations.find((c) => c.kind === 'channel'))
  // The DM's agent's routines that post here: a way to them from the top, instead of each run's prompt in the conversation.
  const dmAgentId = conv?.kind === 'dm' ? conv.members[0] : undefined
  const routinesHere = useStore((s) => (dmAgentId ? s.routines.filter((r) => r.conversationId === id && r.agentId === dmAgentId && r.enabled).length : 0))
  // A DM with an agent deleted for good: its history to read, nothing to write.
  const gone = useStore((s) => {
    const a = dmAgentId ? agentById(s, dmAgentId) : undefined
    return a?.deleted ? a : undefined
  })

  if (!conv)
    return (
      <div className="empty">
        <p>{L('Essa conversa não existe mais: pode ter sido apagada.', 'This conversation no longer exists: it may have been deleted.')}</p>
        {firstChannel ? (
          <button className="btn btn--primary btn--sm" onClick={() => navigate({ kind: 'conversation', id: firstChannel.id })}>
            {L(`Voltar pra #${firstChannel.name}`, `Back to #${firstChannel.name}`)}
          </button>
        ) : (
          <button className="btn btn--primary btn--sm" onClick={openTuca}>
            {L('Falar com o Tuca', 'Talk to Tuca')}
          </button>
        )}
      </div>
    )
  const dmAgent = conv.kind === 'dm' ? members[0] : undefined
  const calledOnly = useStore(mentionsOnly) && conv.kind === 'channel'
  // Who here runs its commands right on this computer: said once, up top, not on every message.
  const onMac = members.filter(isMac)
  // On a server an agent's "own computer" is the server: said as that, never as the person's laptop.
  const onServer = windowless()
  const names = onMac.map((a) => a.name).join(', ')
  const macTitle = onServer
    ? { one: L('Os comandos deste agente rodam direto no servidor', 'This agent’s commands run right on the server'), many: L(`Os comandos de ${names} rodam direto no servidor`, `${names}’s commands run right on the server`) }
    : { one: L('Os comandos deste agente rodam direto no seu computador', 'This agent’s commands run right on your computer'), many: L(`Os comandos de ${names} rodam direto no seu computador`, `${names}’s commands run right on your computer`) }
  const first = onMac[0]?.name ?? ''
  const macLabel = onServer
    ? { dm: L('roda no servidor', 'runs on the server'), one: L(`${first} roda no servidor`, `${first} runs on the server`), many: L(`${onMac.length} rodam no servidor`, `${onMac.length} run on the server`) }
    : { dm: L('roda no seu computador', 'runs on your computer'), one: L(`${first} roda no seu computador`, `${first} runs on your computer`), many: L(`${onMac.length} rodam no seu computador`, `${onMac.length} run on your computer`) }

  return (
    <div className={`split ${wide ? 'is-wide' : ''}`}>
      <section className="conversation">
        <header className="topbar">
          <div className="topbar__title">
            {/* A channel's name opens its settings; a DM's, like Slack, the agent's card. In a DM the gear on the right opens the agent's page. */}
            {dmAgent ? (
              <AgentCardButton agentId={dmAgent.id} settingsOf={id} below className="topbar__name" title={L(`Perfil de ${dmAgent.name}`, `${dmAgent.name}’s profile`)}>
                <AgentAvatar agent={dmAgent} size={22} />
                <h1>{title}</h1>
              </AgentCardButton>
            ) : conv.pair ? (
              // A conversation between two people has nothing to set: no name, topic or agents of its own.
              <span className="topbar__name">
                <Icon name="user" />
                <h1>{title}</h1>
              </span>
            ) : (
              <button className="topbar__name" title={L('Configurações do canal', 'Channel settings')} onClick={() => openDialog({ kind: 'settings', id })}>
                <Icon name={conv.people ? 'lock' : 'hash'} />
                <h1>{title}</h1>
              </button>
            )}
            {conv.pair && <span className="tag">{L('Só vocês leem', 'Only the two of you read it')}</span>}
            {conv.kind === 'channel' && !conv.pair && conv.people && (
              <button className="tag" title={L('Só essas pessoas leem este canal', 'Only these people read this channel')} onClick={() => openDialog({ kind: 'channel-people', id })}>
                <Icon name="lock" size={12} /> {conv.people.length} {L(conv.people.length === 1 ? 'pessoa' : 'pessoas', conv.people.length === 1 ? 'person' : 'people')}
              </button>
            )}
            {dmAgent?.role && (
              <span className="tag topbar__role" title={dmAgent.role}>
                {dmAgent.role}
              </span>
            )}
            {onMac.length > 0 && (
              <span className="tag tag--warn topbar__mac" title={dmAgent ? macTitle.one : macTitle.many}>
                <Icon name={onServer ? 'globe' : 'laptop'} size={12} />
                {dmAgent ? macLabel.dm : onMac.length === 1 ? macLabel.one : macLabel.many}
              </span>
            )}
            {conv.topic && <span className="topbar__topic">{conv.topic}</span>}
          </div>
          <div className="topbar__actions">
            {conv.kind === 'channel' && !conv.pair && (
              <div className="stack" title={L('Agentes no canal', 'Agents in the channel')}>
                {members.map((a) => (
                  <AgentCardButton key={a.id} agentId={a.id} below className="stack__item" title={a.name}>
                    <AgentAvatar agent={a} size={24} />
                  </AgentCardButton>
                ))}
                <span className="stack__count">{members.length} {L(`agente${members.length === 1 ? '' : 's'}`, `agent${members.length === 1 ? '' : 's'}`)}</span>
                {editsChannel && (
                  <button className="icon-btn stack__add" title={L('Adicionar ou remover agentes', 'Add or remove agents')} onClick={() => openDialog({ kind: 'members', id })}>
                    <Icon name="plus" size={14} />
                  </button>
                )}
              </div>
            )}
            {dmAgent && routinesHere > 0 && (
              <button className="btn btn--ghost" title={L(`As rotinas de ${dmAgent.name} que postam aqui`, `${dmAgent.name}’s routines that post here`)} onClick={() => navigate({ kind: 'routines' })}>
                <Icon name="clock" size={14} /> {L(`${routinesHere} rotina${routinesHere === 1 ? '' : 's'}`, `${routinesHere} routine${routinesHere === 1 ? '' : 's'}`)}
              </button>
            )}
            <button className={`btn btn--ghost ${showSummary ? 'is-active' : ''}`} title={L('O que esta conversa já cobriu', 'What this conversation has covered')} onClick={() => setShowSummary(!showSummary)}>
              <Icon name="book" size={14} /> {L('Resumo', 'Summary')}
            </button>
            {dmAgent && (
              <button className="icon-btn" title={L(`Configurações de ${dmAgent.name}`, `${dmAgent.name}’s settings`)} aria-label={L(`Configurações de ${dmAgent.name}`, `${dmAgent.name}’s settings`)} onClick={() => navigate({ kind: 'agent', id: dmAgent.id })}>
                <Icon name="gear" size={16} />
              </button>
            )}
          </div>
        </header>

        {showSummary && <SummaryPanel conv={conv} messages={timeline} onClose={() => setShowSummary(false)} />}

        <MessageList messages={timeline} replies={replies} older={older} conversationId={id} empty={conv.kind === 'channel' && !conv.pair && members.length === 0} focus={jump ? (jump.rootId ? undefined : jump.id) : focus} focusKey={jump && !jump.rootId ? jump.n : undefined} />
        {gone ? (
          <p className="composer-off muted small">{L(`${gone.name} foi excluído. A conversa fica aqui pra ler.`, `${gone.name} was deleted. The conversation remains available to read.`)}</p>
        ) : (
          <Composer conversationId={id} members={members} onJump={onJump} placeholder={dmAgent ? L(`Mensagem pra ${dmAgent.name}`, `Message ${dmAgent.name}`) : calledOnly ? L(`Mensagem em #${title} · um agente só age se você marcar com @`, `Message #${title} · an agent acts only when you @ it`) : L(`Mensagem em #${title}`, `Message #${title}`)} notice={dmAgent && <ComputerOff agent={dmAgent} />} />
        )}
      </section>
      {thread ? <ThreadPanel rootId={thread} conv={conv} title={conv.kind === 'channel' ? `#${title}` : title} members={members} onJump={onJump} {...(jump && jump.rootId === thread ? { focusId: jump.id, focusKey: jump.n } : {})} /> : <SidePanel />}
    </div>
  )
}

// In a DM, while a computer lent to the server that its agent uses is off (the Tucano app is closed there): the
// agent still answers, but can't reach that computer until it's back. Nothing while every one is on.
export function ComputerOff({ agent }: { agent: Agent }): ReactNode {
  const connectors = useStore((s) => s.connectors)
  const people = useStore((s) => s.people)
  const you = useStore((s) => s.you)
  const off = lentComputersOf({ connectors, people, you }, agent).filter((c) => !c.on)
  if (!off.length) return null
  const names = off.map((c) => c.name)
  const which = names.length === 1 ? names[0]! : `${names.slice(0, -1).join(', ')} ${L('e', 'and')} ${names.at(-1)}`
  const one = names.length === 1
  return (
    <div className="computer-off" role="status" title={L('Desligado: o app do Tucano está fechado lá. Ao abrir, volta sozinho.', "Tucano is closed on this computer. Open it to reconnect.")}>
      <Icon name="laptop" size={14} />
      <span className="grow">
        {L(`${one ? '' : 'Os computadores '}`, `${one ? '' : 'The computers '}`)}
        <b>{which}</b>
        {L(
          ` ${one ? 'está desligado' : 'estão desligados'}. ${agent.name} responde, mas só usa ${one ? 'esse computador' : 'eles'} quando ${one ? 'ele ligar' : 'ligarem'}.`,
          ` ${one ? 'is' : 'are'} off. ${agent.name} answers, but only uses ${one ? 'it' : 'them'} once ${one ? "it's" : "they're"} back on.`
        )}
      </span>
      {off.some((c) => c.mine) && (
        <button className="text-btn small" onClick={() => navigate({ kind: 'connectors' })}>
          {L('Ver computadores', 'See computers')}
        </button>
      )}
    </div>
  )
}

const NO_REPLIES: Message[] = []
const NO_DELEGATIONS: Delegation[] = []

// `replies`: a timeline with threads, where each message can start one (its replies by its id).
// `older`: there's more before the first message, loaded as the scroll gets near the top.
// `focus` / `focusKey`: bring one message into view and flash it, and again every time the key changes
// (pressing the same drawer row twice moves again instead of doing nothing).
export function MessageList({ messages: all, replies, older, conversationId, empty, focus, focusKey, lead }: { messages: Message[]; replies?: Map<string, Message[]>; older?: boolean; conversationId: string; empty?: boolean; focus?: string; focusKey?: number; lead?: ReactNode }): ReactNode {
  // An answer sent from a decisions card shows on the card, not again as a message (Decisions.asShown).
  const everything = useStore((s) => messagesIn(s, conversationId)) // a list: the store compares a Map as always equal
  const messages = useMemo(() => asShown(all, cardAnswers(everything)), [all, everything])
  // A routine's message rides on its reply, and its runs with nothing new fold into one line (routine-runs.ts).
  const routines = useStore((s) => s.routines)
  const shown = useMemo(() => shownMessages(messages, routines, replies ? (mid) => !!replies.get(mid)?.length : undefined), [messages, routines, replies])
  // The newest reply reads whole; the ones before it fold when long (ReadingText).
  const latestReply = useMemo(() => {
    for (let i = shown.length - 1; i >= 0; i--) {
      const item = shown[i]!
      if (item.kind === 'message' && item.message.author.kind === 'agent') return item.message.id
    }
    return undefined
  }, [shown])
  // The router's note when its pick was the obvious one (the agent already answering here, or the only one
  // in the conversation): the face that starts working says who it is. A change of agent keeps its line.
  const agents = useStore((s) => s.agents)
  const members = useStore((s) => s.conversations.find((c) => c.id === conversationId)?.members)
  const obvious = useMemo(() => {
    const out = new Set<string>()
    const nameOf = (id: string): string | undefined => agents.find((a) => a.id === id)?.name
    const only = members?.filter((id) => agents.some((a) => a.id === id)).length === 1
    let last: string | undefined // the last agent that answered here
    for (const item of shown) {
      if (item.kind !== 'message') continue
      const m = item.message
      if (m.author.kind === 'agent') last = nameOf(m.author.id)
      if (m.author.kind !== 'system' || m.run) continue
      const called = routedNames(m.text)
      if (called?.length === 1 && (only || called[0] === last)) out.add(m.id)
    }
    return out
  }, [shown, agents, members])
  const editsChannel = useStore((s) => {
    const c = s.conversations.find((x) => x.id === conversationId)
    return !!c && canEditChannel(s, c)
  })
  const ref = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const [farFromBottom, setFarFromBottom] = useState(false)
  const [loading, setLoading] = useState(false)
  const before = useRef<{ height: number; top: number } | null>(null) // the list as it was, while older messages come
  // In a DM, whose it is (for the empty state).
  const dmName = useStore((s) => {
    const c = s.conversations.find((x) => x.id === conversationId)
    return c?.kind === 'dm' && c.members[0] ? agentById(s, c.members[0])?.name : undefined
  })

  // Opened on a message (a routine's run, say): scroll to it and flash it once. It may come a moment
  // later, from further back. Folded into a routine's line, the line opens on it and is what flashes.
  const holder = focus ? shown.find((x) => idsOf(x).includes(focus)) : undefined
  const focusAt = holder ? (holder.kind === 'message' ? holder.message.id : holder.key) : undefined
  useEffect(() => {
    const el = focusAt ? ref.current?.querySelector<HTMLElement>(`:scope > [data-id="${CSS.escape(focusAt)}"]`) : null
    if (!el) return
    stick.current = false
    el.scrollIntoView({ block: 'center' })
    el.classList.add('is-flash')
    const t = setTimeout(() => el.classList.remove('is-flash'), 1800)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, conversationId, focusAt, focusKey])

  useEffect(() => {
    if (!lead) stick.current = true
    setFarFromBottom(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId])

  // To the end when a message arrives or changes there; the rows growing on their own (a reply
  // streaming, an image loading) are watched below, so a word streamed doesn't lay the list out again.
  const last = messages.at(-1)
  useLayoutEffect(() => {
    const el = ref.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [last, messages.length])
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const watch = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight
    })
    for (const row of el.children) watch.observe(row)
    return () => watch.disconnect()
  })

  // Older messages came in above: what was on screen stays where it was (unless the browser kept it already).
  const first = messages[0]?.id
  useLayoutEffect(() => {
    const el = ref.current
    const was = before.current
    before.current = null
    if (!el || !was) return
    const grown = el.scrollHeight - was.height
    if (grown > 0 && Math.abs(el.scrollTop - was.top) < 2) el.scrollTop = was.top + grown
  }, [first])

  const more = (el: HTMLDivElement): void => {
    if (!older || loading || el.scrollTop > 800) return
    setLoading(true)
    before.current = { height: el.scrollHeight, top: el.scrollTop }
    void loadOlder(conversationId).finally(() => setLoading(false))
  }
  // Too little to scroll: the page before comes without waiting for a scroll (once per page, so a
  // failure doesn't ask again and again).
  const tried = useRef<string | undefined>(undefined)
  useEffect(() => {
    const el = ref.current
    if (!el || tried.current === first) return
    tried.current = first
    more(el)
  })

  // A thread opens at its latest message, like Slack: the message that started it is a scroll up.
  // Once more on the next frame, for what lays out a little late (code blocks, images).
  useLayoutEffect(() => {
    const el = ref.current
    if (!lead || !el) return
    stick.current = true
    el.scrollTop = el.scrollHeight
    const frame = requestAnimationFrame(() => {
      if (stick.current) el.scrollTop = el.scrollHeight
    })
    return () => cancelAnimationFrame(frame)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (messages.length === 0 && empty && !lead) {
    return (
      <div className="messages messages--empty">
        <div className="empty">
          <Icon name="users" size={22} />
          <p>{L('Nenhum agente neste canal ainda.', 'No agents in this channel yet.')}</p>
          <p className="muted">{L('Quem está no canal lê a conversa e pode responder.', 'Whoever is in the channel reads the conversation and can reply.')}</p>
          {editsChannel && (
            <button className="btn btn--primary btn--sm" onClick={() => openDialog({ kind: 'members', id: conversationId })}>
              <Icon name="plus" size={14} /> {L('Adicionar agentes', 'Add agents')}
            </button>
          )}
        </div>
      </div>
    )
  }

  if (messages.length === 0 && !lead) {
    return (
      <div className="messages messages--empty">
        <div className="empty">
          <Icon name="spark" size={22} />
          <p>{L('Nada por aqui ainda.', 'Nothing here yet.')}</p>
          <p className="muted">{dmName ? L(`Escreva o que precisa: ${dmName} sempre responde aqui.`, `Write what you need: ${dmName} always replies here.`) : L('Escreva e quem estiver no canal responde. Pra chamar alguém, use @.', 'Write and whoever is in the channel replies. To call on someone, use @.')}</p>
        </div>
      </div>
    )
  }

  return (
    <div
      className="messages"
      ref={ref}
      onScroll={(e) => {
        const el = e.currentTarget
        const fromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
        stick.current = fromBottom < 60
        setFarFromBottom(fromBottom > el.clientHeight / 2)
        more(el)
      }}
    >
      {loading && <div className="messages__older muted small">{L('Carregando mensagens anteriores…', 'Loading earlier messages…')}</div>}
      {lead}
      {shown.map((item, i) => {
        if (item.kind === 'no-news') return <NoNewsLine key={item.key} line={item} focus={holder === item ? focus : undefined} replies={replies} />
        const m = item.message
        if (obvious.has(m.id)) return null
        const above = shown[i - 1]
        const prev = above?.kind === 'message' ? above.message : undefined
        const grouped =
          !!prev &&
          prev.author.kind === m.author.kind &&
          (m.author.kind !== 'agent' || (prev.author.kind === 'agent' && prev.author.id === m.author.id)) &&
          (m.author.kind !== 'person' || (prev.author.kind === 'person' && prev.author.id === m.author.id)) &&
          m.at - prev.at < 5 * 60_000 &&
          !m.run &&
          m.author.kind !== 'system' &&
          m.author.kind !== 'routine'
        return <MessageRow key={m.id} message={m} grouped={grouped} replies={replies && (replies.get(m.id) ?? NO_REPLIES)} ask={item.ask} askReplies={item.ask && replies?.get(item.ask.id)} fold={m.id !== latestReply} />
      })}
      {farFromBottom && (
        <div className="messages__jump">
          <button className="messages__jump-btn" title={L('Ir para o fim', 'Go to the end')} aria-label={L('Ir para o fim da conversa', 'Go to the end of the conversation')} onClick={() => ref.current?.scrollTo({ top: ref.current.scrollHeight, behavior: 'smooth' })}>
            <Icon name="down" size={15} />
          </button>
        </div>
      )}
    </div>
  )
}

// Steps worth a card in Leve: what someone at work did, not the Tuca reading the request.
const shownSteps = (run: Message['run']): boolean => !!run?.steps.some((st) => st.kind !== 'steer')
// A line break is a line break: "Para: …" and "Assunto: …" on two lines stay on two lines.
const AGENT_PLUGINS = [remarkGfm, remarkBreaks, remarkMentions, remarkLocalPaths]
const PLAIN_PLUGINS = [remarkGfm, remarkBreaks, remarkMentions]

// Parsing is by far the most expensive part of drawing a message, so it only runs when the text changes.
const MessageMarkdown = memo(Markdown)
const STREAM_MS = 140 // a streaming reply's Markdown, about 7 times a second
const NO_ATTACHED: Artifact[] = []

// `replies`: in a timeline with threads, the replies to this message (none yet: empty).
// `ask`: on a routine's run, the message the routine posted: a chip by the name that opens it (`askReplies`: its thread).
// Memoized because each word an agent streams redraws the list: only the row that changed should pay for it.
// A step that came back and finished, beyond the row that closes a cut reply: evidence that the words
// after it are an answer, not narration from a reply stopped while it was still thinking.
const answered = (run: Run): boolean =>
  (run.steps ?? []).some((s) => s.status === 'done' && s.kind !== 'steer' && !WORKLESS_LABELS.includes(s.label))

// The glyph is for a finished reply, and for a stopped one whose words came after work came back.
export const canCopyMarkdown = (message: Message): boolean =>
  message.author.kind === 'agent' && !!message.text.trim() && (message.run?.status === 'done' || (message.run?.status === 'stopped' && answered(message.run)))

// The reply as it was written, not as the screen drew it: its own Markdown, on the clipboard, for a
// note, a doc or another window. It sits at the head of a finished reply's footer, before its numbers.
export function CopyMarkdown({ text }: { text: string }): ReactNode {
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current) }, [])
  const copy = (): void => {
    void navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopied(true)
        if (timer.current) window.clearTimeout(timer.current)
        timer.current = window.setTimeout(() => setCopied(false), 1600)
      })
      .catch(() => toast(L('Não deu pra copiar a resposta.', 'Could not copy the reply.')))
  }
  const label = L('Copiar como Markdown', 'Copy as Markdown')
  return (
    <button type="button" className={`msg__copy${copied ? ' is-copied' : ''}`} title={label} aria-label={label} onPointerDown={(e) => e.preventDefault()} onClick={copy}>
      <Icon name={copied ? 'check' : 'copy'} size={16} />
    </button>
  )
}

// A reply set for reading. A long one, once it isn't the newest, shows its start and "Read all": whether
// it folds is settled when it first shows, so the reply someone is reading never folds under them.
const FOLD_PX = 520
function ReadingText({ fold, children }: { fold: boolean; children: ReactNode }): ReactNode {
  const ref = useRef<HTMLDivElement>(null)
  const [foldable] = useState(fold)
  const [tall, setTall] = useState(false)
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    const el = ref.current
    if (!foldable || open || !el) return
    // Only when a good part would hide: folding away three lines saves nothing.
    const measure = (): void => setTall(el.scrollHeight > FOLD_PX + 160)
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [foldable, open])
  const folded = foldable && tall && !open
  return (
    <>
      <div ref={ref} className={`md md--read${folded ? ' is-folded' : ''}`}>
        {children}
      </div>
      {folded && (
        <button className="md-fold" onClick={() => setOpen(true)}>
          {L('Ler tudo', 'Read all')}
        </button>
      )}
    </>
  )
}

// `fold`: a long reply shows its start and "Read all" (every reply in the timeline but the newest one).
// `plain`: as a thread's own heading, where a request reads whole.
export const MessageRow = memo(function MessageRow({ message, grouped, replies, plain, ask, askReplies, fold = false }: { message: Message; grouped: boolean; replies?: Message[]; plain?: boolean; ask?: Message; askReplies?: Message[]; fold?: boolean }): ReactNode {
  const me = useStore((s) => s.me)
  // In the timeline (not as the thread's own heading), lit while its thread is open on the side.
  const threadOpen = useStore((s) => !!replies && s.panel?.kind === 'thread' && s.panel.id === message.id)
  const agent = useStore((s) => (message.author.kind === 'agent' ? agentById(s, message.author.id) : undefined))
  const approval = useStore((s) => (message.run?.approvalId ? s.approvals.find((a) => a.id === message.run!.approvalId) : undefined))
  const team = useStore(teamMode)
  // In a DM, a request another agent made to this one: a folded line, not that agent's voice.
  const folded = useStore((s) => !plain && isRequestRow(s, message))
  // Someone else's message reads with their name and initials; mine, as always.
  const other = useStore((s) => (message.author.kind === 'person' && !isMine(s, message.author) ? personName(s, message.author.id) : undefined))
  const attached = useStore((s) => (message.author.kind === 'person' ? attachedTo(s, message.id) : NO_ATTACHED))
  // The browser shows live on the agent's latest message that used it while there is something to watch (store.ts).
  const liveBrowser = useStore((s) => !!agent && liveBrowserOn(s, message))
  const leve = useStore(isLeve) // Leve draws the same message its own way (leve/Message.tsx)
  const askedHere = useStore((s) =>
    !message.threadId && message.author.kind === 'person'
      ? s.delegations.filter((d) => d.originConversationId === message.conversationId && d.originThreadId === message.id)
      : NO_DELEGATIONS
  )
  // Among people (a group, or two of them), Leve says who each message is from, and whose request an answer is for.
  const among = useStore((s) => leve && teamMode(s) && s.conversations.find((c) => c.id === message.conversationId)?.kind === 'channel')
  const askedBy = useStore((s) => {
    if (!among || message.author.kind !== 'agent' || !message.run?.replyTo) return undefined
    const asked = messageById(s, message.run.replyTo, message.conversationId)
    return asked?.author.kind === 'person' ? (isMine(s, asked.author) ? L('pedido seu', 'your request') : L(`pedido de ${personName(s, asked.author.id).split(' ')[0]}`, `asked by ${personName(s, asked.author.id).split(' ')[0]}`)) : undefined
  })
  // Streamed words wake only this row; while they come, the Markdown is drawn a few times a second,
  // whole again once the reply ends.
  const said = useLiveText(message, message.run?.status === 'working' ? STREAM_MS : 0)
  // A request written before what counts as finished left the conversation still carries that line: not shown.
  const text = message.run?.delegation?.rootId === message.id ? said.replace(/\n\n\*\*(Pronto quando|Done when):\*\* [^\n]*/, '') : said
  // A reply that only handed work on says what's going on in the line under it, not in words: whatever it
  // wrote anyway waits behind a link, and the agent speaks when the work comes back.
  const [showSaid, setShowSaid] = useState(false)
  const [showAsk, setShowAsk] = useState(false)
  // (One that carried on in its DM with whoever asked speaks: no answer of its comes back here to say it instead.)
  const quiet = message.author.kind === 'agent' && !!message.run?.delegations?.some((d) => !d.private) && message.run.status === 'done' && questionsOf(message.run).length === 0
  // Each request once: a reply saved before follow-ups stopped being listed again may hold one twice.
  const handedTo = (message.run?.delegations ?? []).filter((d, i, all) => all.findIndex((x) => x.id === d.id) === i)
  const copyable = canCopyMarkdown(message)
  const stoppedAnswer = message.author.kind === 'agent' && message.run?.status === 'stopped' && !!message.text.trim() && answered(message.run)
  const hasFooter = stoppedAnswer || !!message.run?.receipt || (message.run?.status === 'done' && message.text.trim() && !message.run.wikiChanges?.length && !message.run.delegation)
  const resumable = !!message.run && (message.run.status === 'paused' || (CUT.includes(message.run.status) && canContinue(message.run)))
  const retryable = !!message.run && (['failed', 'stopped', 'interrupted'].includes(message.run.status) || (message.run.status === 'limit_reached' && (!agent || !overMonthlyLimit(agent.used, agent.limit))))

  // A decided approval reads on the step it was for (step-view.ts): the line under the reply would say it twice.
  const decidedInSteps = useMemo(
    () => !!message.run?.approvalId && stepViews(message.run.steps).some((v) => v.kind === 'step' && !!v.decision && v.decision.state !== 'pending' && (!v.decision.approvalId || v.decision.approvalId === message.run!.approvalId)),
    [message.run?.approvalId, message.run?.steps]
  )
  // The same object between renders, or every link would start over.
  const agentMarkdown = useMemo(() => ({ pre: CodeBlock, a: localLinkFor(message.id), span: MentionSpan }), [message.id])

  if (message.author.kind === 'system') {
    if (message.stop) return <StopNote message={message} />
    // Among people, Leve says it as a quiet line in the middle: no reason, no clock.
    if (among)
      return (
        <div className={`lvt-sysline ${message.run?.status === 'working' ? 'is-pending' : ''}`} data-id={message.id}>
          <Markdown urlTransform={safeUrl}>{message.text.split(' · ')[0] ?? ''}</Markdown>
        </div>
      )
    return (
      <div className={`system-line ${message.run?.status === 'working' ? 'is-pending' : ''}`} data-id={message.id}>
        <Icon name="spark" size={13} />
        <SystemText text={message.text} />
        <span className="muted">{time(message.at)}</span>
      </div>
    )
  }

  if (message.author.kind === 'routine') return <RoutineMessage message={message} replies={replies} />

  if (leve) {
    // What came back from handed work: the Tuca brings it in his own words; the card above says who did what.
    // (The word that a private hand-off ended is the colleague's own fixed line, and all the group gets of it: it shows.)
    const back = message.run?.delegation
    if (message.author.kind === 'agent' && back && !back.private && back.to === message.author.id && message.conversationId !== back.conversationId) return null
    const words = text ? (
      <div className="md lvm__text">
        {agent && message.run?.status !== 'working' ? (
          <MessageMarkdown urlTransform={safeUrl} remarkPlugins={AGENT_PLUGINS} components={agentMarkdown}>{wikiLinks(readable(text))}</MessageMarkdown>
        ) : (
          <MessageMarkdown urlTransform={safeUrl} remarkPlugins={PLAIN_PLUGINS} components={plainMarkdown}>{wikiLinks(message.author.kind === 'agent' ? readable(text) : text)}</MessageMarkdown>
        )}
      </div>
    ) : null
    if (message.author.kind === 'person' && !other) {
      // "Alguém novo" asks with a lead-in the Tuca reads; the bubble shows only what the person wrote.
      const own = text.replace(/^(Quero alguém novo no time|I want someone new on the team): /, '')
      return (
        <div className="lvm lvm--me" data-id={message.id}>
          {own && (
            <div className="lvm__bubble">
              <div className="md lvm__text">
                <MessageMarkdown urlTransform={safeUrl} remarkPlugins={PLAIN_PLUGINS} components={plainMarkdown}>{wikiLinks(own.charAt(0).toUpperCase() + own.slice(1))}</MessageMarkdown>
              </div>
            </div>
          )}
          {attached.length > 0 && (
            <div className="artifacts artifacts--mine">
              {attached.map((a) => (
                <ArtifactCard key={a.id} id={a.id} />
              ))}
            </div>
          )}
          {replies && <LeveReplyLink message={message} replies={replies} />}
        </div>
      )
    }
    const run = message.run
    const working = run?.status === 'working'
    return (
      <div className={`lvm ${grouped ? 'lvm--grouped' : ''}`} data-id={message.id}>
        <span className="lvm__face">{!grouped && (agent ? <AgentAvatar agent={agent} size={among ? 36 : 32} still /> : message.author.kind === 'person' ? <PersonFace id={message.author.id} size={36} /> : <MeAvatar initials={other ? initials(other) : 'A'} size={32} />)}</span>
        <div className="lvm__body">
          {other && !grouped && (
            <span className="lvm__who">
              {among ? other.split(' ')[0] : other}
              {among && <small>{time(message.at)}</small>}
            </span>
          )}
          {among && agent && !grouped && (
            <span className="lvm__who">
              {agent.name}
              <small>{[agent.role, time(message.at)].filter(Boolean).join(' · ')}</small>
              {askedBy && <em>{askedBy}</em>}
            </span>
          )}
          {working && !handedTo.length && (agent?.kind === 'tuca' || !shownSteps(run) ? !text && <LeveThinking /> : <LeveWork message={message} agent={agent} own />)}
          {/* Decided, the line goes first: the reply after it is what came of the yes (or the no). */}
          {approval && approval.state !== 'pending' && <LeveApproval approval={approval} agent={agent} />}
          {words}
          {handedTo.length > 0 && <LeveHanded refs={handedTo} />}
          {run?.result && <ResultCard message={message} />}
          {questionsOf(run).length > 0 && (hasOpenSteps(run) ? <NextStepsCard message={message} agentName={agent?.name} /> : run?.stepsReplaced ? null : run?.status === 'waiting_input' ? <AnswersSummary message={message} /> : <LeveAnswered message={message} />)}
          {approval?.state === 'pending' && <LeveApproval approval={approval} agent={agent} />}
          {(run?.agentDraft || proposalsOf(run).some((p) => p.state !== 'applied')) && <Proposals message={message} />}
          {run?.feedbackDraft && <FeedbackDraftCard message={message} />}
          {run && <LeveArranged message={message} />}
          {run?.artifactIds && (
            <div className="artifacts">
              {run.artifactIds.map((aid) => (
                <ArtifactCard key={aid} id={aid} plain />
              ))}
            </div>
          )}
          {agent && run?.services?.map((name) => <ServiceCard key={name} agentId={agent.id} name={name} />)}
          {agent && run?.browser && <BrowserCard agentId={agent.id} conversationId={message.conversationId} big={liveBrowser} />}
          {run?.status === 'stopped' && <p className="lvm__note">{L('Você parou aqui.', 'You stopped it here.')}</p>}
          {run?.status === 'interrupted' && <p className="lvm__note">{L('Parou no meio: o app fechou.', 'It stopped halfway: the app closed.')}</p>}
          {run?.error && <p className="lvm__note lvm__note--bad">{run.error}</p>}
          {(resumable || retryable) && (
            <div className="lvm__again">
              {resumable && (
                <button className="lv-btn" onClick={() => continueRun(message.id)}>
                  {L('Continuar', 'Continue')}
                </button>
              )}
              {retryable && (
                <button className="lv-btn" onClick={() => retryRun(message.id)}>
                  {L('Tentar de novo', 'Try again')}
                </button>
              )}
            </div>
          )}
          {replies && <LeveReplyLink message={message} replies={replies} />}
        </div>
      </div>
    )
  }

  // What came back from handed work, where it was asked: a line, not a voice. Whoever did it speaks in
  // its own channel; here only whoever I asked does.
  const from = message.run?.delegation
  // (The word that a private hand-off ended is the agent's own fixed line: it reads as a message, with the line under it.)
  // An answer goes without a line: the request's chip already says it ended, and whoever asked speaks next.
  // A question stays, open: it is the one thing here waiting on me.
  if (message.author.kind === 'agent' && from && !from.private && from.to === message.author.id && message.conversationId !== from.conversationId) return from.back === 'result' ? null : <ReturnedLine message={message} at={from} agent={agent} text={text} components={agentMarkdown} />

  if (folded) return <RequestRow message={message} replies={replies ?? NO_REPLIES} />

  // An agent the server hides from this member (restricted view): a neutral voice, never my own name.
  const ghost = message.author.kind === 'agent' && !agent
  const isMe = !agent && !ghost && !other
  const hasTeamReply = !plain && isMe && !message.threadId && !!replies && (askedHere.length > 0 || replies.some((m) => m.author.kind !== 'system'))
  const name = agent ? agent.name : ghost ? L('Agente', 'Agent') : (other ?? me.name)
  // Only finished messages build cards: a streaming reply would rebuild them several times a second.
  const ytIds = agent && message.run?.status === 'working' ? [] : youtubeIds(text)
  return (
    <>
    {/* Someone else's message reads like any other voice in the conversation: on the left, with their name. */}
    <article className={`msg ${agent || ghost ? 'msg--agent' : other ? 'msg--agent msg--person' : 'msg--me'} ${grouped ? 'msg--grouped' : ''} ${threadOpen && !hasTeamReply ? 'is-thread-open' : ''}`} data-id={message.id}>
      <div className="msg__gutter">
        {!grouped &&
          (agent?.deleted ? (
            <span className="msg__face is-deleted">
              <AgentAvatar agent={agent} size={34} />
            </span>
          ) : agent ? (
            <AgentCardButton agentId={agent.id} className="msg__face" tabIndex={-1} label={L(`Perfil de ${agent.name}`, `${agent.name}’s profile`)}>
              <AgentAvatar agent={agent} size={34} busy={message.run?.status === 'working'} />
            </AgentCardButton>
          ) : (
            <PersonAvatar id={message.author.kind === 'person' ? message.author.id : undefined} initials={ghost ? 'A' : other ? initials(other) : me.initials} size={34} />
          ))}
      </div>
      <div className="msg__body">
        {!grouped && (
          <div className="msg__head">
            {agent?.deleted ? (
              <span className="msg__author is-deleted" title={L(`${agent.name} foi excluído`, `${agent.name} was deleted`)}>
                {name}
              </span>
            ) : agent ? (
              <AgentCardButton agentId={agent.id} className="msg__author link">
                {name}
              </AgentCardButton>
            ) : (
              <span className="msg__author">{name}</span>
            )}
            {ask && <RoutineTag ask={ask} open={showAsk} onToggle={() => setShowAsk(!showAsk)} />}
            <span className="msg__time">{time(saidAt(message))}</span>
          </div>
        )}
        {ask && showAsk && <RoutineAsk ask={ask} />}
        {/* A run is taller than the screen, so the way into the thread can't sit at its start: it rides the
            top of the run here, in the same block, and leaves with the run's last line. Without threads, or
            without a run, it stays where it was, at the corner of the message (ThreadLink). */}
        {message.run ? (
          replies ? (
            <div className="msg__anchor">
              <div className="msg__anchor-pin">
                <ThreadButton message={message} />
              </div>
              <RunBlock message={message} />
            </div>
          ) : (
            <RunBlock message={message} />
          )
        ) : null}
        {text && quiet && !showSaid ? (
          <button className="link small msg__said" onClick={() => setShowSaid(true)}>
            {L('Ver o que escreveu', 'See what it wrote')}
          </button>
        ) : text ? (
          <ReadingText fold={fold && message.author.kind === 'agent' && message.run?.status !== 'working'}>
            {agent && message.run?.status !== 'working' ? (
              <MessageMarkdown urlTransform={safeUrl} remarkPlugins={AGENT_PLUGINS} components={agentMarkdown}>{wikiLinks(readable(text))}</MessageMarkdown>
            ) : (
              <MessageMarkdown urlTransform={safeUrl} remarkPlugins={PLAIN_PLUGINS} components={plainMarkdown}>{wikiLinks(message.author.kind === 'agent' ? readable(text) : text)}</MessageMarkdown>
            )}
            {ytIds.length > 0 && (
              <div className="yt-cards">
                {ytIds.map((id) => <YouTubePreviewCard key={id} id={id} />)}
              </div>
            )}
          </ReadingText>
        ) : null}
        {message.run?.result && <ResultCard message={message} />}
        {attached.length > 0 && (
          <div className="artifacts artifacts--mine">
            {attached.map((a) => (
              <ArtifactCard key={a.id} id={a.id} />
            ))}
          </div>
        )}
        {/* A prompt of mine waiting its turn (the conversation has all its replies at once running, or its
            agent goes one at a time; runs.ts): it says so until its own reply starts, and then the mark goes. */}
        {message.sendMode === 'queue' && (
          <span className="tag msg__queued" title={L('Começa quando uma resposta em curso terminar (Configurações › Agentes › Respostas)', 'Starts when a running reply ends (Settings › Agents › Replies)')}>
            {L('Na fila, esperando uma resposta terminar', 'Queued until a reply ends')}
          </span>
        )}
        {/* The question, as a card under the reply: alone, mine to answer there; with a team, it says whom it's for, and who
            may answer it does it there. One from before decisions, with a team, is the question card it was. */}
        {questionsOf(message.run).length > 0 &&
          (hasOpenSteps(message.run) ? (
            <NextStepsCard message={message} agentName={agent?.name} />
          ) : message.run?.stepsReplaced ? (
            <ReplacedStepsCard message={message} />
          ) : team && message.run?.askedTo ? (
            <QuestionCard id={message.id} agentName={agent?.name} askedTo={message.run.askedTo} question={message.run.question ?? ''} {...(message.run.questions?.length ? { decisions: message.run.questions } : {})} answers={message.run.answers} answeredInText={message.run.answeredInText} cancelled={message.run.cancelled} answered={message.run.status !== 'waiting_input'} answeredBy={message.run.answeredBy} />
          ) : (
            <AnswersSummary message={message} />
          ))}
        {approval && (approval.state === 'pending' ? <ApprovalCard approval={approval} /> : decidedInSteps ? null : <DecidedApproval approval={approval} />)}
        {(message.run?.agentDraft || proposalsOf(message.run).length > 0) && <Proposals message={message} />}
        {message.run?.feedbackDraft && <FeedbackDraftCard message={message} />}
        {message.run?.memoryIds?.map((mid) => <MemoryChip key={mid} id={mid} />)}
        {message.run?.routineIds?.map((rid) => <RoutineChip key={rid} id={rid} />)}
        {handedTo.map((d) => <DelegationChip key={d.id} at={d} from={agent?.id} asked />)}
        {message.run?.delegation && message.conversationId !== message.run.delegation.conversationId && <DelegationChip at={message.run.delegation} from={agent?.id} />}
        {message.run?.delegation && message.id === message.run.delegation.rootId && <RequestNote at={message.run.delegation} from={agent?.name} />}
        {message.run?.wikiChanges?.map((cid) => <WikiChip key={cid} id={cid} />)}
        {message.run?.artifactIds && (
          <div className="artifacts">
            <ArtifactGallery ids={message.run.artifactIds} />
          </div>
        )}
        {agent && message.run?.services?.map((name) => <ServiceCard key={name} agentId={agent.id} name={name} />)}
        {agent && message.run?.browser && <BrowserCard agentId={agent.id} conversationId={message.conversationId} big={liveBrowser} />}
        {message.run?.status === 'stopped' && <div className="note">{L('Interrompido por você.', 'Stopped by you.')}</div>}
        {message.run?.status === 'interrupted' && <div className="note">{L('Interrompido: o app fechou no meio da resposta.', 'Interrupted: the app closed in the middle of the reply.')}</div>}
        {message.run?.error && <div className="note note--error">{message.run.error}</div>}
        {message.run?.errorDetail && (
          <Details label={L('Detalhes', 'Details')}>
            <div className="mono small" style={{ whiteSpace: 'pre-wrap' }}>
              {message.run.errorDetail}
            </div>
          </Details>
        )}
        {message.run?.status === 'paused' && (
          <div className="note">
            {L(`Pausei: cheguei no teto desta resposta (${tokens(message.run.budget ?? 0)} tokens). Continuo de onde parei?`, `Paused: I hit this reply’s ceiling (${tokens(message.run.budget ?? 0)} tokens). Shall I pick up where I left off?`)}{' '}
            <span className="muted">{L('O teto por resposta muda em Configurações › Agentes › Limites; não é o limite mensal do agente.', 'The ceiling per reply is set in Settings › Agents › Limits; it isn’t the agent’s monthly limit.')}</span>
          </div>
        )}
        {message.run?.status === 'limit_reached' && agent && overMonthlyLimit(agent.used, agent.limit) && (
          <button className="steps__ask-pill retry msg__hire" onClick={() => (setTab('agent', 'perfil'), navigate({ kind: 'agent', id: agent.id }))}>
            {L(`Aumentar o limite de ${agent.name}`, `Raise ${agent.name}’s limit`)}
          </button>
        )}
        {(hasFooter || resumable || retryable) && (
          <div className="msg__meta">
            {resumable && (
              <button className="steps__ask-pill retry msg__hire" aria-label={L('Continuar', 'Continue')} onClick={() => continueRun(message.id)}>
                <Icon name="play" size={11} /><span className="steps__ask-pill__word">{L('Continuar', 'Continue')}</span>
              </button>
            )}
            {retryable && <TryAgain messageId={message.id} />}
            {hasFooter && (
              // Copy, the receipt and keeping it in the wiki show when the reply is pointed at (always on the last one).
              <span className="msg__tools">
                {copyable && <CopyMarkdown text={message.text} />}
                {message.run?.status === 'done' && message.text.trim() && !message.run.wikiChanges?.length && (!message.run.delegation || message.run.receipt) && <KeepInWiki messageId={message.id} icon />}
                {message.run?.receipt && <ReceiptLine receipt={message.run.receipt} />}
              </span>
            )}
          </div>
        )}
        {!plain && !hasTeamReply && message.author.kind === 'person' && !message.threadId && <AskedFromHere message={message} />}
        {hasTeamReply ? (
          replies && !message.run ? <ThreadButton message={message} /> : null
        ) : (
          replies && <ThreadLink message={message} replies={replies} noReply={!!message.run} />
        )}
        {/* The routine's message had a thread of its own: still there, under the reply that carries it. */}
        {ask && !!askReplies?.length && <ThreadLink message={ask} replies={askReplies} noReply />}
      </div>
    </article>
    {hasTeamReply && <ThreadResponseCard message={message} replies={replies ?? NO_REPLIES} asked={askedHere} />}
    </>
  )
})

function threadPreviewText(raw: string): string {
  return readable(raw)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_~>]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

// Left-aligned ping-pong card for the team's thread response and delegations under a person's message.
// Keeps the user's bubble on the right and brings the team's answer/activity to the left, with a
// 1-2 line preview of the latest reply and compact clickable delegation tags inside the same card.
function ThreadResponseCard({ message, replies, asked }: { message: Message; replies: Message[]; asked: Delegation[] }): ReactNode {
  const agents = useStore((s) => s.agents)
  const you = useStore((s) => s.you)
  const people = useStore((s) => s.people)
  const me = useStore((s) => s.me)
  const former = useStore((s) => s.former)
  const approvals = useStore((s) => s.approvals)
  const open = useStore((s) => s.panel?.kind === 'thread' && s.panel.id === message.id)
  const seen = useStore((s) => s.threadSeen[message.id] ?? 0)
  const mine = (a: Author): boolean => isMine({ you }, a)
  const someone = (id: string): string => personName({ you, people, me, former }, id)

  const said = replies.filter((m) => m.author.kind !== 'system')
  const done = said.filter((m) => m.run?.status !== 'working')
  const working = said.filter((m) => m.run?.status === 'working')
  const nameOf = (m: Message): string => {
    const a = m.author
    return a.kind === 'agent' ? (agents.find((x) => x.id === a.id)?.name ?? L('Agente', 'Agent')) : a.kind === 'person' ? (mine(a) ? L('você', 'you') : someone(a.id)) : L('Rotina', 'Routine')
  }
  const busy = [...new Set(working.map(nameOf))]
  const asks = said.findLast((m) => m.run?.status === 'waiting_input' || m.run?.status === 'waiting_approval')
  const last = done.at(-1)
  const lastWithText = [...done].reverse().find((m) => threadPreviewText(m.text).length > 0)
  const fresh = open ? 0 : done.filter((m) => !mine(m.author) && saidAt(m) > seen).length

  // Lead speaker: prefer the currently working agent, else the latest agent who spoke, else latest author, else delegator.
  const leadMsg = working.findLast((m) => m.author.kind === 'agent') ?? said.findLast((m) => m.author.kind === 'agent') ?? said.at(-1)
  const leadAuthor = leadMsg?.author
  const leadAgent =
    leadAuthor?.kind === 'agent'
      ? agents.find((x) => x.id === leadAuthor.id)
      : asked[0]
        ? agents.find((x) => x.id === asked[0]!.from) ?? agents.find((x) => x.id === asked[0]!.to)
        : undefined
  const leadName = leadAgent?.name ?? (leadMsg ? nameOf(leadMsg) : L('Time', 'Team'))
  const leadBusy = !!leadAgent && working.some((m) => m.author.kind === 'agent' && m.author.id === leadAgent.id)
  const liveStep = working.length === 1 ? runStep(working[0]!.run) : undefined
  const preview = lastWithText ? threadPreviewText(lastWithText.text) : ''

  const pendingApprovals = asked
    .map((d) => (d.state === 'open' && d.approval ? approvals.find((a) => a.id === d.approval && a.state === 'pending') : undefined))
    .filter((a): a is Approval => !!a)

  const go = (): void => openThread(message.id)
  const aria = done.length > 0 ? L(`Abrir a thread: ${repliesLabel(done.length)}`, `Open the thread: ${repliesLabel(done.length)}`) : L('Abrir a thread', 'Open the thread')

  return (
    <div className={`thread-reply-row ${open ? 'is-open' : ''}`}>
      <div className={`thread-reply ${open ? 'is-open' : ''} ${asks || pendingApprovals.length > 0 ? 'is-asking' : ''}`}>
        <button type="button" className="thread-reply__main" onClick={go} aria-label={aria}>
          <span className="thread-reply__avatar" aria-hidden>
            {leadAgent ? (
              <AgentAvatar agent={leadAgent} size={28} busy={leadBusy} />
            ) : leadMsg?.author.kind === 'person' ? (
              <PersonAvatar id={leadMsg.author.id} initials={mine(leadMsg.author) ? me.initials : initials(someone(leadMsg.author.id))} size={28} />
            ) : (
              <MeAvatar initials="T" size={28} />
            )}
          </span>
          <span className="thread-reply__body">
            <span className="thread-reply__head">
              {fresh > 0 && <span className="thread-link__dot" aria-label={L(`${fresh} nova${fresh === 1 ? '' : 's'}`, `${fresh} new`)} />}
              <span className="thread-reply__name">{leadName}</span>
              {!busy.length && last && <span className="thread-reply__ago">{ago(saidAt(last))}</span>}
              <span className="thread-reply__cta">
                {open ? (
                  L('Thread aberta', 'Thread open')
                ) : done.length > 0 ? (
                  <>
                    {repliesLabel(done.length)}
                    {fresh > 0 && <span className="thread-link__fresh">{L(` · ${fresh} nova${fresh === 1 ? '' : 's'}`, ` · ${fresh} new`)}</span>}
                  </>
                ) : (
                  L('Ver thread', 'View thread')
                )}
                <Icon name="chevron" size={12} />
              </span>
            </span>
            {asks ? (
              <span className="thread-reply__status is-asking">
                {asks.run!.status === 'waiting_input'
                  ? asks.run!.askedTo && asks.run!.askedTo !== you
                    ? L(`${nameOf(asks)} perguntou algo a ${someone(asks.run!.askedTo)}`, `${nameOf(asks)} asked ${someone(asks.run!.askedTo)} something`)
                    : L(`${nameOf(asks)} te perguntou algo`, `${nameOf(asks)} asked you something`)
                  : L(`${nameOf(asks)} pede aprovação`, `${nameOf(asks)} asks for approval`)}
              </span>
            ) : busy.length > 0 ? (
              <span className="thread-reply__status is-live">
                <i className="thread-reply__live-dot" aria-hidden />
                <span className="shimmer">
                  {busy.length === 1 && liveStep
                    ? `${L('Respondendo', 'Replying')} · ${lowerFirst(liveStep)}`
                    : L(`${busy.join(' e ')} ${busy.length === 1 ? 'está' : 'estão'} respondendo…`, `${busy.join(' and ')} ${busy.length === 1 ? 'is' : 'are'} replying…`)}
                </span>
              </span>
            ) : preview ? (
              <span className="thread-reply__preview">{preview}</span>
            ) : null}
          </span>
        </button>
        {asked.length > 0 && (
          <div className="thread-reply__dels asked-here">
            {asked.map((d) => (
              <DelegationTag key={d.id} d={d} />
            ))}
          </div>
        )}
        {pendingApprovals.map((a) => (
          <div key={a.id} className="thread-reply__approval">
            <ApprovalCard approval={a} compact />
          </div>
        ))}
      </div>
    </div>
  )
}

function DelegationTag({ d }: { d: Delegation }): ReactNode {
  const to = useStore((s) => agentById(s, d.to))
  const channel = useStore((s) => s.conversations.find((c) => c.id === d.conversationId))
  const person = useStore((s) => (d.private && d.requestedBy ? personName(s, d.requestedBy).split(' ')[0] : undefined))
  const approval = useStore((s) => (d.state === 'open' && d.approval ? s.approvals.find((a) => a.id === d.approval && a.state === 'pending') : undefined))
  const step = useStore((s) => (d.state === 'open' ? runStep(repliesOf(s, d.conversationId, d.threadId ?? d.rootId).findLast((m) => m.author.kind === 'agent' && m.author.id === d.to)?.run) : undefined))

  if (d.private) {
    const mine = !!channel
    const label =
      d.state === 'open'
        ? L('trabalhando na DM', 'working in the DM')
        : d.state === 'done'
          ? L('concluído na DM', 'done in the DM')
          : d.state === 'cancelled'
            ? L('cancelado', 'cancelled')
            : L('não terminou', 'did not finish')
    const tone = d.state === 'open' ? 'is-live' : d.state === 'done' ? 'is-done' : d.state === 'cancelled' ? 'is-muted' : 'is-warn'
    const inner = (
      <>
        <Icon name="lock" size={12} />
        <span className="thread-reply__del-name">{to?.name ?? L('Agente', 'Agent')} → {person ?? L('quem pediu', 'whoever asked')}</span>
        <span className={`thread-reply__del-state ${tone}`}><i />{label}</span>
        {mine && <span className="thread-reply__del-arrow" aria-hidden>↗</span>}
      </>
    )
    if (!mine) return <span className={`thread-reply__del ${tone}`}>{inner}</span>
    return (
      <button
        type="button"
        className={`thread-reply__del is-clickable ${tone}`}
        onClick={() => {
          navigate({ kind: 'conversation', id: d.conversationId, message: d.threadId ?? d.rootId })
          openThread(d.threadId ?? d.rootId)
        }}
      >
        {inner}
      </button>
    )
  }

  if (!channel) return null
  const state =
    d.state === 'open'
      ? d.asking
        ? { tone: 'is-warn', text: L('com uma dúvida', 'has a question') }
        : approval
          ? { tone: 'is-warn', text: L('esperando aprovação', 'waiting for approval') }
          : { tone: 'is-live', text: step ? `${L('trabalhando', 'working')} · ${lowerFirst(step)}` : L('trabalhando', 'working') }
      : d.state === 'done'
        ? { tone: 'is-done', text: d.endedAt ? L(`terminou em ${roughly(Math.max(1000, d.endedAt - d.createdAt))}`, `done in ${roughly(Math.max(1000, d.endedAt - d.createdAt))}`) : L('terminou', 'done') }
        : d.state === 'cancelled'
          ? { tone: 'is-muted', text: L('cancelado', 'cancelled') }
          : { tone: 'is-warn', text: L('não terminou', 'did not finish') }

  return (
    <button
      type="button"
      className={`thread-reply__del is-clickable ${state.tone}`}
      title={d.state === 'open' ? L('Acompanhar o que está fazendo', 'Follow along') : L('Ver o que fez', 'See what it did')}
      onClick={() => {
        navigate({ kind: 'conversation', id: d.conversationId, message: d.threadId ?? d.rootId })
        openThread(d.threadId ?? d.rootId)
      }}
    >
      {to ? <AgentAvatar agent={to} size={16} still /> : <Icon name="users" size={12} />}
      <span className="thread-reply__del-name">{to?.name ?? L('um agente', 'an agent')}</span>
      {channel.kind !== 'dm' && <span className="thread-reply__del-ch">#{channel.name}</span>}
      <span className={`thread-reply__del-state ${state.tone}`}><i />{state.text}</span>
      <span className="thread-reply__del-arrow" aria-hidden>↗</span>
    </button>
  )
}

// What was asked of the team because of a person's message, under it: a status line per request (whom,
// where, how it stands, an approval it waits on), while the asker's replies stay in the message's thread.
function AskedFromHere({ message }: { message: Message }): ReactNode {
  const asked = useStore((s) => s.delegations.filter((d) => d.originConversationId === message.conversationId && d.originThreadId === message.id))
  if (!asked.length) return null
  return (
    <div className="asked-here">
      {asked.map((d) => (
        <DelegationChip key={d.id} at={{ id: d.id, to: d.to, conversationId: d.conversationId, rootId: d.rootId, ...(d.threadId ? { threadId: d.threadId } : {}), ...(d.private ? { private: true as const, person: d.requestedBy } : {}) }} from={d.from} asked />
      ))}
    </div>
  )
}

// A reply that stopped — by the person, by the app closing, by a failure — has two ways back:
// "Try again" repeats what was asked, and "Try with instructions" repeats it in a new direction.
// The direction is written under the buttons and goes into the prompt, not into a new message, so
// the reply that comes back is the answer to the same ask, steered.
function TryAgain({ messageId }: { messageId: string }): ReactNode {
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const typed = note.trim()
  const retry = (withNote?: string): void => {
    retryRun(messageId, withNote)
    setOpen(false)
    setNote('')
  }
  return (
    <>
      <button className="steps__ask-pill retry msg__hire" aria-label={L('Tentar de novo', 'Try again')} onClick={() => retry()}>
        <Icon name="retry" size={11} /><span className="steps__ask-pill__word">{L('Tentar de novo', 'Try again')}</span>
      </button>
      <button className="steps__ask-pill retry msg__hire" aria-label={L('Tentar com instruções', 'Try with instructions')} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Icon name="edit" size={11} /><span className="steps__ask-pill__word">{L('Tentar com instruções', 'Try with instructions')}</span>
      </button>
      {open && (
        <div className="retry-note">
          <textarea
            aria-label={L('Instruções para a nova tentativa', 'Instructions for the new try')}
            placeholder={L('O que deve ser diferente nesta tentativa?', 'What should be different this time?')}
            rows={2}
            value={note}
            autoFocus
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && typed) retry(typed)
              if (e.key === 'Escape') setOpen(false)
            }}
          />
          <div className="retry-note__row">
            <button className="btn btn--primary btn--xs" disabled={!typed} onClick={() => retry(typed)}>
              {L('Tentar de novo com isso', 'Try again with this')}
            </button>
            <button className="link" onClick={() => { setOpen(false); setNote('') }}>
              {L('Cancelar', 'Cancel')}
            </button>
            <span className="muted small">{L('Ctrl+Enter envia', 'Ctrl+Enter sends')}</span>
          </div>
        </div>
      )}
    </>
  )
}

// What a routine asked, posted at its time; the agent's reply comes next.
function RoutineMessage({ message, replies }: { message: Message; replies?: Message[] }): ReactNode {
  const exists = useStore((s) => s.routines.some((r) => message.author.kind === 'routine' && r.id === message.author.id))
  const info = message.routine
  return (
    <article className="msg msg--routine" data-id={message.id}>
      <div className="msg__gutter">
        <span className="avatar avatar--routine" style={{ width: 34, height: 34 }}>
          <Icon name="clock" size={17} />
        </span>
      </div>
      <div className="msg__body">
        <div className="msg__head">
          {exists ? (
            <button className="msg__author link" onClick={() => navigate({ kind: 'routines' })}>
              {info?.name ?? L('Rotina', 'Routine')}
            </button>
          ) : (
            <span className="msg__author">{info?.name ?? L('Rotina', 'Routine')}</span>
          )}
          <span className="tag">{L('rotina', 'routine')}</span>
          {info?.late && <span className="tag tag--warn">{L('atrasada · era', 'late · was due')} {time(info.scheduledAt)}</span>}
          <span className="msg__time">{time(message.at)}</span>
        </div>
        {info?.event && (
          <div className="note routine-event">
            <Icon name="zap" size={12} /> {info.event.source}: <strong>{info.event.title}</strong>
          </div>
        )}
        <div className="md">
          <MessageMarkdown urlTransform={safeUrl} remarkPlugins={PLAIN_PLUGINS} components={plainMarkdown}>{wikiLinks(message.text)}</MessageMarkdown>
        </div>
        {replies && <ThreadLink message={message} replies={replies} />}
      </div>
    </article>
  )
}

// On a routine's reply, by the agent's name: which routine it ran for. It opens what the routine asked.
function RoutineTag({ ask, open, onToggle }: { ask: Message; open: boolean; onToggle: () => void }): ReactNode {
  const info = ask.routine
  return (
    <>
      <button className={`routine-tag ${open ? 'is-open' : ''}`} aria-expanded={open} title={open ? L('Esconder o que a rotina pediu', 'Hide what the routine asked') : L('Ver o que a rotina pediu', 'See what the routine asked')} onClick={onToggle}>
        <Icon name="clock" size={11} />
        <span className="routine-tag__name">{info?.name ?? L('Rotina', 'Routine')}</span>
        <span className="routine-tag__chev">
          <Icon name="chevron" size={10} />
        </span>
      </button>
      {info?.late && (
        <span className="tag tag--warn" title={L(`Era pra rodar às ${time(info.scheduledAt)}`, `It was due at ${time(info.scheduledAt)}`)}>
          {L('atrasada', 'late')}
        </span>
      )}
    </>
  )
}

// What the routine asked on that run, opened from its chip: its schedule in words, when it ran, what set
// it off (a trigger's event), the prompt as it was then, and the way to change it.
function RoutineAsk({ ask }: { ask: Message }): ReactNode {
  const routineId = ask.author.kind === 'routine' ? ask.author.id : ''
  const r = useStore((s) => s.routines.find((x) => x.id === routineId))
  const connectorName = useStore((s) => (r?.trigger?.kind === 'poll' ? s.connectors.find((c) => r.trigger?.kind === 'poll' && c.id === r.trigger.connectorId)?.name : undefined))
  const info = ask.routine
  const today = new Date(ask.at).toDateString() === new Date().toDateString()
  return (
    <div className="routine-ask">
      <div className="routine-ask__meta">
        <span>
          {r && `${describeRoutine(r, connectorName)} · `}
          {today ? L(`rodou às ${time(ask.at)}`, `ran at ${time(ask.at)}`) : L(`rodou em ${time(ask.at)}`, `ran on ${time(ask.at)}`)}
        </span>
        {info?.late && (
          <span className="tag tag--warn">
            {L('atrasada · era', 'late · was due')} {time(info.scheduledAt)}
          </span>
        )}
        <span className="grow" />
        {r ? (
          <button className="link" onClick={() => navigate({ kind: 'routines' })}>
            {L('Editar rotina', 'Edit routine')}
          </button>
        ) : (
          <span>{L('Esta rotina foi apagada.', 'This routine was deleted.')}</span>
        )}
      </div>
      {info?.event && (
        <div className="routine-ask__event">
          <Icon name="zap" size={12} /> {info.event.source}: <strong>{info.event.title}</strong>
        </div>
      )}
      <div className="md routine-ask__prompt">
        <MessageMarkdown urlTransform={safeUrl} remarkPlugins={PLAIN_PLUGINS} components={plainMarkdown}>
          {wikiLinks(ask.text)}
        </MessageMarkdown>
      </div>
    </div>
  )
}

const MAX_DOTS = 24
const hm = (at: number): string => new Date(at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })

// Runs in a row of one routine that found nothing new, as one line: how many, from when to when, a dot
// per run (a red square for one that failed and was got past). It opens to a row per run, and each
// row to that run's whole reply.
const NoNewsLine = memo(function NoNewsLine({ line, focus, replies }: { line: Extract<Shown, { kind: 'no-news' }>; focus?: string; replies?: Map<string, Message[]> }): ReactNode {
  // Opened on one of its runs (from the Rotinas page, say): the line opens on it.
  const target = focus ? line.runs.find((p) => p.reply.id === focus || p.ask.id === focus)?.reply.id : undefined
  const [open, setOpen] = useState(!!target)
  const [shownRun, setShownRun] = useState<string | undefined>(target)
  useEffect(() => {
    if (!target) return
    setOpen(true)
    setShownRun(target)
  }, [target])
  const quiet = line.runs.filter((p) => p.reply.run?.noNews).length
  const failed = line.runs.length - quiet
  const what = L(`${quiet} ${quiet === 1 ? 'execução' : 'execuções'} sem novidade`, `${quiet} ${quiet === 1 ? 'run' : 'runs'} with nothing new`) + (failed ? L(`, ${failed} com falha`, `, ${failed} failed`) : '')
  const dots = line.runs.slice(-MAX_DOTS)
  return (
    <div className={`no-news ${open ? 'is-open' : ''}`} data-id={line.key}>
      <div className="no-news__box">
        <button className="no-news__head" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name="clock" size={14} />
          <span className="no-news__name">{line.name}</span>
          <span className="no-news__what">
            {what} · {spanOf(line.runs.map((p) => p.ask.at))}
          </span>
          <span className="grow" />
          <span className="no-news__dots" aria-hidden>
            {line.runs.length > MAX_DOTS && <span className="no-news__more">+{line.runs.length - MAX_DOTS}</span>}
            {dots.map((p) => (
              <span key={p.reply.id} className={`no-news__dot ${p.reply.run?.noNews ? '' : 'is-failed'}`} />
            ))}
          </span>
          <span className="no-news__chev">
            <Icon name="chevron" size={13} />
          </span>
        </button>
        {open && (
          <div className="no-news__runs">
            {line.runs.map((p) => (
              <NoNewsRun key={p.reply.id} pair={p} open={shownRun === p.reply.id} onToggle={() => setShownRun(shownRun === p.reply.id ? undefined : p.reply.id)} replies={replies} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
})

// One run in a routine's line: when, what it said (or why it failed), how many steps; its whole reply on a click.
function NoNewsRun({ pair, open, onToggle, replies }: { pair: RoutineRunPair; open: boolean; onToggle: () => void; replies?: Map<string, Message[]> }): ReactNode {
  const { reply, ask } = pair
  const ok = !!reply.run?.noNews
  const steps = reply.run?.steps.length ?? 0
  return (
    <>
      <button className={`no-news__run ${open ? 'is-open' : ''}`} aria-expanded={open} onClick={onToggle}>
        <span className={`no-news__dot ${ok ? '' : 'is-failed'}`} />
        <span className="no-news__at">{hm(ask.at)}</span>
        <span className="no-news__said">{ok ? reply.text.trim().replace(/\*\*/g, '') : (reply.run?.error ?? L('Falhou.', 'Failed.'))}</span>
        {steps > 0 && <span className="no-news__steps">{L(`${steps} passo${steps === 1 ? '' : 's'}`, `${steps} step${steps === 1 ? '' : 's'}`)}</span>}
        <span className="no-news__chev">
          <Icon name="chevron" size={12} />
        </span>
      </button>
      {open && (
        <div className="no-news__reply">
          <MessageRow message={reply} grouped={false} replies={replies && (replies.get(reply.id) ?? NO_REPLIES)} ask={ask} askReplies={replies?.get(ask.id)} />
        </div>
      )}
    </>
  )
}

// An approval already decided, in the conversation: one line saying how it went. The whole card (what
// was asked, the exact call, who decided and why) opens on a click.
function DecidedApproval({ approval }: { approval: Approval }): ReactNode {
  const [open, setOpen] = useState(false)
  const by = useStore((s) => (approval.decidedBy ? personName(s, approval.decidedBy) : undefined))
  const team = useStore(teamMode)
  // The same words as the card it opens: a call that failed never reads as a green "approved".
  const status = approvalStatus(approval, false)
  const what = approval.connectorId === COFRE ? (typeof approval.args['nome'] === 'string' ? L(`a chave ${approval.args['nome']}`, `the ${approval.args['nome']} key`) : L(`o login de ${String(approval.args['site'] ?? '')}`, `the login for ${String(approval.args['site'] ?? '')}`)) : approval.tool === ACCESS_REQUEST ? L(`acesso ao ${approval.connectorName}`, `access to ${approval.connectorName}`) : isConnectRequest(approval) ? L(`a conta do ${approval.connectorName}`, `the ${approval.connectorName} account`) : approval.connectorId === COMPUTADOR ? L('comando no computador', 'command on the computer') : toolWords(approval.tool)
  return (
    <div className={`approval-line approval-line--${status.tone === 'error' ? 'refused' : status.tone === 'muted' ? 'expired' : approval.state} ${open ? 'is-open' : ''}`}>
      <button className="approval-line__head" aria-expanded={open} title={`${approval.connectorName} · ${approval.tool}`} onClick={() => setOpen(!open)}>
        <Icon name={status.tone === 'error' ? 'x' : status.tone === 'muted' ? 'clock' : 'check'} size={12} />
        <span className="approval-line__state">{status.text}</span>
        <span className="approval-line__what">
          · {what}
          {team && by ? ` · ${by}` : ''}
          {approval.decidedAt ? ` · ${time(approval.decidedAt)}` : ''}
          {approval.reason ? ` · “${approval.reason}”` : ''}
        </span>
        <span className="approval-line__chev">
          <Icon name="chevron" size={11} />
        </span>
      </button>
      {open && <ApprovalCard approval={approval} />}
    </div>
  )
}

// Where a piece of work stopped on its brakes: why, what got done, where it stopped, and Continuar. Once
// someone goes on, the core drops `stop` and the note says who did.
function StopNote({ message }: { message: Message }): ReactNode {
  return (
    <div className="system-line system-line--stop" data-id={message.id}>
      <Icon name="spark" size={13} />
      <div className="system-line__body md">
        <Markdown urlTransform={safeUrl}>{message.text}</Markdown>
        <button className="btn btn--xs retry" onClick={() => continueJob(message.id)}>
          {L('Continuar', 'Continue')}
        </button>
      </div>
      <span className="muted">{time(message.at)}</span>
    </div>
  )
}

// A system note says what happened first ("Chamei **Iris**"), then why, after " · ": the
// headline reads at a glance, the why stays quiet (and whole on hover).
function SystemText({ text }: { text: string }): ReactNode {
  const [head = '', ...why] = text.split(' · ')
  // Who the channel's router called: who will answer, the why behind a "?", and how the router got to it
  // (a classifier that failed, a reserve that decided, the seconds it took) nowhere: that is for the log.
  const called = routedNames(text)
  if (called) {
    const reason = why.filter((w) => !ROUTER_NOISE.test(w)).join(' · ').replace(/,\s*\d+(?:[.,]\d+)?\s*s$/, '').replace(/\*\*/g, '')
    const names = called.map((n) => `**${n}**`)
    const said = names.length === 1 ? L(`${names[0]} vai responder`, `${names[0]} will answer`) : L(`${names.join(', depois ')} vão responder`, `${names.join(', then ')} will answer`)
    return (
      <>
        <Markdown urlTransform={safeUrl}>{said}</Markdown>
        {reason && (
          <span className="system-line__help" tabIndex={0} role="note" aria-label={reason} title={reason}>
            ?
          </span>
        )}
      </>
    )
  }
  return (
    <>
      <Markdown urlTransform={safeUrl}>{head}</Markdown>
      {why.length > 0 && (
        <span className="system-line__why" title={why.join(' · ').replace(/\*\*/g, '')}>
          {why.join(' · ').replace(/\*\*/g, '')}
        </span>
      )}
    </>
  )
}

// The router's note ("Chamei **Iris**, depois **Bento** · why"): whom it called, or nothing for any other note.
const ROUTER_NOTE = /^(?:Chamei|Called) (\*\*[^*]+\*\*(?:(?:, depois |, then )\*\*[^*]+\*\*)*)/
export function routedNames(text: string): string[] | undefined {
  const head = ROUTER_NOTE.exec(text)?.[1]
  return head ? [...head.matchAll(/\*\*([^*]+)\*\*/g)].map((m) => m[1]!) : undefined
}
// How the pick was made, once part of the note: never for whoever is talking in the channel.
const ROUTER_NOISE = /falhou \(|failed \(|decidiu$|decided$|não pôde|couldn't/

const repliesLabel = (n: number): string => L(`${n} resposta${n === 1 ? '' : 's'}`, `${n} repl${n === 1 ? 'y' : 'ies'}`)

// Who took part in a thread, as faces: agents with their eyes (reading while they work), me with my initials.
function Faces({ authors, busy }: { authors: Author[]; busy: Set<string> }): ReactNode {
  const agents = useStore((s) => s.agents)
  const me = useStore((s) => s.me)
  const you = useStore((s) => s.you)
  const people = useStore((s) => s.people)
  const former = useStore((s) => s.former)
  const nameOf = (id: string): string | undefined => (isMine({ you }, { kind: 'person', id }) ? undefined : personName({ you, people, me, former }, id))
  return (
    <span className="thread-link__faces" aria-hidden>
      {authors.slice(0, 3).map((a) => {
        if (a.kind === 'agent') {
          const agent = agents.find((x) => x.id === a.id)
          return agent ? <AgentAvatar key={a.id} agent={agent} size={18} busy={busy.has(a.id)} /> : null
        }
        const other = a.kind === 'person' ? nameOf(a.id) : undefined
        return <PersonAvatar key={a.kind === 'person' ? a.id : 'me'} id={a.kind === 'person' ? a.id : (you ?? undefined)} initials={other ? initials(other) : me.initials} size={18} />
      })}
    </span>
  )
}

// The way into the thread. It is its own piece because where it lives depends on the message: at the
// corner of a short one (ThreadLink), or riding the top of a run too tall for the screen (MessageRow).
function ThreadButton({ message }: { message: Message }): ReactNode {
  const label = L('Responder na thread', 'Reply in thread')
  return (
    <button className="icon-btn icon-btn--sm msg__reply" title={label} aria-label={label} onClick={() => openThread(message.id)}>
      <Icon name="thread" size={13} />
    </button>
  )
}

// The reply button on a short message, and, under a message with replies, a small pill: who took part,
// how many replies and when the last came (or who's replying, or what waits on me). It opens the thread
// on the side. With no reply yet, the system's note says what happened. `noReply` when the button is
// already riding the run above (MessageRow).
function ThreadLink({ message, replies, noReply }: { message: Message; replies: Message[]; noReply?: boolean }): ReactNode {
  const agents = useStore((s) => s.agents)
  const you = useStore((s) => s.you)
  const people = useStore((s) => s.people)
  const me = useStore((s) => s.me)
  const former = useStore((s) => s.former)
  const mine = (a: Author): boolean => isMine({ you }, a)
  const someone = (id: string): string => personName({ you, people, me, former }, id)
  const open = useStore((s) => s.panel?.kind === 'thread' && s.panel.id === message.id)
  const said = replies.filter((m) => m.author.kind !== 'system')
  const done = said.filter((m) => m.run?.status !== 'working')
  const nameOf = (m: Message): string => {
    const a = m.author
    return a.kind === 'agent' ? (agents.find((x) => x.id === a.id)?.name ?? L('agente', 'agent')) : a.kind === 'person' ? (mine(a) ? L('você', 'you') : someone(a.id)) : L('rotina', 'routine')
  }
  const key = (a: Author): string => (a.kind === 'agent' || a.kind === 'person' ? `${a.kind}:${a.id}` : a.kind)
  // The latest to speak first: their face leads.
  const authors = [...new Map([...said].reverse().map((m) => [key(m.author), m.author])).values()]
  const working = said.filter((m) => m.run?.status === 'working')
  const busy = [...new Set(working.map(nameOf))]
  // What's waiting on me in there, now that answers live in threads: a question or an approval.
  const asks = said.findLast((m) => m.run?.status === 'waiting_input' || m.run?.status === 'waiting_approval')
  const note = said.length === 0 ? replies.findLast((m) => m.author.kind === 'system') : undefined
  const last = done.at(-1)
  // New: what others said after I last had the thread open (while it's open, nothing is).
  const seen = useStore((s) => s.threadSeen[message.id] ?? 0)
  const fresh = open ? 0 : done.filter((m) => !mine(m.author) && saidAt(m) > seen).length
  const go = (): void => openThread(message.id)
  return (
    <>
      {!noReply && <ThreadButton message={message} />}
      {note && (
        <button className={`thread-note ${note.run?.status === 'working' ? 'is-pending' : ''}`} onClick={go} title={note.text.replace(/\*\*/g, '')}>
          <Icon name="spark" size={12} />
          <span>{note.text.replace(/\*\*/g, '').split(' · ')[0]}</span>
        </button>
      )}
      {said.length > 0 && (
        <button className={`thread-link ${open ? 'is-open' : ''} ${asks ? 'is-asking' : ''}`} onClick={go} aria-label={L(`Abrir a thread: ${repliesLabel(done.length)}`, `Open the thread: ${repliesLabel(done.length)}`)}>
          {fresh > 0 && <span className="thread-link__dot" aria-label={L(`${fresh} nova${fresh === 1 ? '' : 's'}`, `${fresh} new`)} />}
          <Faces authors={authors} busy={new Set(working.flatMap((m) => (m.author.kind === 'agent' ? [m.author.id] : [])))} />
          {asks ? (
            <span className="thread-link__asks">
              {asks.run!.status === 'waiting_input' ? (asks.run!.askedTo && asks.run!.askedTo !== you ? L(`${nameOf(asks)} perguntou algo a ${someone(asks.run!.askedTo)}`, `${nameOf(asks)} asked ${someone(asks.run!.askedTo)} something`) : L(`${nameOf(asks)} te perguntou algo`, `${nameOf(asks)} asked you something`)) : L(`${nameOf(asks)} pede aprovação`, `${nameOf(asks)} asks for approval`)}
            </span>
          ) : busy.length > 0 ? (
            <span className="shimmer">{L(`${busy.join(' e ')} ${busy.length === 1 ? 'está' : 'estão'} respondendo…`, `${busy.join(' and ')} ${busy.length === 1 ? 'is' : 'are'} replying…`)}</span>
          ) : (
            <strong key={done.length} className="thread-link__count">
              {repliesLabel(done.length)}
              {fresh > 0 && <span className="thread-link__fresh">{L(` · ${fresh} nova${fresh === 1 ? '' : 's'}`, ` · ${fresh} new`)}</span>}
            </strong>
          )}
          {!busy.length && !asks && last && (
            <span className="thread-link__when">
              <span className="thread-link__ago">{ago(saidAt(last))}</span>
              <span className="thread-link__see">{L('Ver thread', 'View thread')}</span>
            </span>
          )}
          <Icon name="chevron" size={12} />
        </button>
      )}
    </>
  )
}

// A thread on the side: the message that started it, set apart, then its replies and a
// field that answers there.
function ThreadPanel({ rootId, conv, title, members, focusId, focusKey, onJump }: { rootId: string; conv: Conversation; title: string; members: Agent[]; focusId?: string; focusKey?: number; onJump?: (messageId: string, threadId?: string) => void }): ReactNode {
  const root = useStore((s) => messageById(s, rootId, conv.id))
  const replies = useStore((s) => repliesOf(s, conv.id, rootId))
  // A thread from before what's here comes from the core; only then is it gone if it isn't there.
  const [looked, setLooked] = useState<string | null>(null)
  useEffect(() => {
    if (!root) void loadThread(rootId).finally(() => setLooked(rootId))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rootId, !root])
  const agents = useStore((s) => s.agents)
  const [showSummary, setShowSummary] = useState(false)
  const said = replies.filter((m) => m.author.kind !== 'system' && m.run?.status !== 'working').length
  const replying = [...new Set(replies.flatMap((m) => (m.run?.status === 'working' && m.author.kind === 'agent' ? [m.author.id] : [])))].map((id) => agents.find((a) => a.id === id)?.name ?? L('agente', 'agent'))
  // Open, the thread is seen as it goes; closed, up to when it closed.
  const latest = replies.at(-1)?.at
  useEffect(() => {
    seeThread(rootId)
    return () => seeThread(rootId)
  }, [rootId, latest])
  // Esc closes it, unless something on top (a menu, a window) takes the key first.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('.modal, .menu, .mention-menu, .lightbox')) return
      // Over the whole page, the first Esc brings the conversation back; the next one closes it.
      if (getState().panelWide) widenPanel(false)
      else openPanel(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const lead = root && (
    <div className="thread__lead">
      <MessageRow message={root} grouped={false} plain />
      <div className="thread__divider">
        {replying.length > 0 ? (
          <span key="replying" className="shimmer">
            {L(`${replying.join(' e ')} ${replying.length === 1 ? 'está' : 'estão'} respondendo…`, `${replying.join(' and ')} ${replying.length === 1 ? 'is' : 'are'} replying…`)}
          </span>
        ) : (
          <span key={said}>{said > 0 ? repliesLabel(said) : L('Ainda sem respostas', 'No replies yet')}</span>
        )}
      </div>
    </div>
  )
  const wide = useStore((s) => s.panelWide)
  return (
    <aside className={`side-panel side-panel--thread ${wide ? 'is-wide' : ''}`}>
      {!wide && <PanelResize />}
      <header className="side-panel__head">
        <Icon name="thread" size={14} />
        <strong className="side-panel__title">{L('Thread', 'Thread')}</strong>
        <span className="side-panel__where">{L(`em ${title}`, `in ${title}`)}</span>
        <span className="grow" />
        {root && (
          <button
            className={`icon-btn ${showSummary ? 'is-active' : ''}`}
            title={L('O que esta thread já cobriu', 'What this thread has covered')}
            aria-label={L('Resumo da thread', 'Thread summary')}
            aria-pressed={showSummary}
            onClick={() => setShowSummary(!showSummary)}
          >
            <Icon name="book" size={14} />
          </button>
        )}
        <WidenButton />
        <button className="icon-btn" title={L('Fechar', 'Close')} aria-label={L('Fechar a thread', 'Close the thread')} onClick={() => openPanel(null)}>
          <Icon name="x" size={14} />
        </button>
      </header>
      {root?.conversationId === conv.id ? (
        <>
          {showSummary && <ThreadSummaryPanel root={root} replies={replies} onClose={() => setShowSummary(false)} />}
          <MessageList key={rootId} messages={replies} conversationId={conv.id} lead={lead} {...(focusId ? { focus: focusId } : {})} {...(focusKey ? { focusKey } : {})} />
          <Composer conversationId={conv.id} threadId={rootId} members={members} {...(onJump ? { onJump } : {})} placeholder={L('Responder na thread…', 'Reply in thread…')} />
        </>
      ) : looked === rootId || root ? (
        <p className="empty">{L('Essa mensagem não está mais aqui.', 'That message is no longer here.')}</p>
      ) : null}
    </aside>
  )
}

// Fenced code block in a chat message, with a copy button on the top right.
// The language a fenced block says it is (```rascunho → "rascunho"), and its text.
const fenced = (children: ReactNode): { lang?: string; text: string } | undefined => {
  if (!isValidElement<{ className?: string; children?: ReactNode }>(children)) return undefined
  const lang = /language-(\S+)/.exec(children.props.className ?? '')?.[1]?.toLowerCase()
  return { ...(lang ? { lang } : {}), text: String(children.props.children ?? '') }
}

function CodeBlock({ children }: { children?: ReactNode }): ReactNode {
  const ref = useRef<HTMLPreElement>(null)
  const [copied, setCopied] = useState(false)
  const block = fenced(children)
  if (block?.lang && DRAFT_LANGS.includes(block.lang)) return <DraftCard text={block.text} />
  if (block?.lang && ITEM_LANGS.includes(block.lang)) return <ItemsCard text={block.text} />
  return (
    <div className="md-code">
      <pre ref={ref}>{children}</pre>
      <button
        className={`icon-btn icon-btn--sm md-code__copy ${copied ? 'is-copied' : ''}`}
        title={L(copied ? 'Copiado' : 'Copiar', copied ? 'Copied' : 'Copy')}
        aria-label={L(copied ? 'Copiado' : 'Copiar código', copied ? 'Copied' : 'Copy code')}
        onClick={() =>
          void navigator.clipboard.writeText(ref.current?.textContent ?? '').then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)))
        }
      >
        <Icon name={copied ? 'check' : 'copy'} size={13} />
      </button>
    </div>
  )
}

const DRAFT_PLUGINS = [remarkGfm, remarkBreaks]

// A line of an item, its links and emphasis kept and nothing else (no paragraphs, no lists).
const INLINE = ['a', 'strong', 'em', 'code', 'del']
const InlineMd = ({ text }: { text: string }): ReactNode => (
  <Markdown urlTransform={safeUrl} remarkPlugins={DRAFT_PLUGINS} allowedElements={INLINE} unwrapDisallowed>
    {text}
  </Markdown>
)

const ItemLine = ({ row, tone, showState }: { row: ItemRow; tone: ItemGroup['tone']; showState: boolean }): ReactNode => (
  <li className="items__row">
    <span className={`items__dot is-${tone}`} aria-hidden />
    <span className="items__name">
      <InlineMd text={row.name} />
    </span>
    {(row.detail || (showState && row.state)) && (
      <span className="items__detail">
        {row.detail && (
          <span className="items__detail-text">
            <InlineMd text={row.detail} />
          </span>
        )}
        {showState && row.state && <span className="items__state">{row.state}</span>}
      </span>
    )}
  </li>
)

// A list of things that each stand somewhere (shared/items.ts): how many in each state at a glance, and
// each state's items a click away. A short one is just its lines.
const ITEMS_FLAT = 8
const ITEMS_SHOWN = 6
function ItemsCard({ text }: { text: string }): ReactNode {
  const list = parseItems(text)
  // The first state (what went wrong, when anything did) starts open, its first few items in sight.
  const [open, setOpen] = useState<Set<string>>(() => new Set(list.groups[0] ? [list.groups[0].state] : []))
  const [whole, setWhole] = useState<Set<string>>(() => new Set())
  const flat = list.total <= ITEMS_FLAT
  const toggle = (state: string): void =>
    setOpen((was) => {
      const next = new Set(was)
      if (next.has(state)) next.delete(state)
      else next.add(state)
      return next
    })
  const label = (g: ItemGroup): string => g.state || L('outros', 'other')
  return (
    <div className="items">
      <div className="items__head">
        <span className="items__title">{list.title ? <InlineMd text={list.title} /> : L(`${list.total} itens`, `${list.total} items`)}</span>
        <span className="items__counts">
          {list.groups.map((g) => (
            <button key={g.state} className={`items__count is-${g.tone} ${!flat && open.has(g.state) ? 'is-open' : ''}`} disabled={flat} onClick={() => toggle(g.state)} aria-expanded={flat ? undefined : open.has(g.state)}>
              <b>{g.rows.length}</b> {label(g)}
            </button>
          ))}
        </span>
      </div>
      {flat ? (
        <ul className="items__rows">
          {list.groups.flatMap((g) => g.rows.map((r, i) => <ItemLine key={`${g.state}-${i}`} row={r} tone={g.tone} showState={list.groups.length > 1} />))}
        </ul>
      ) : (
        list.groups.map((g) => (
          <div key={g.state} className={`items__group ${open.has(g.state) ? 'is-open' : ''}`}>
            <button className="items__group-head" onClick={() => toggle(g.state)} aria-expanded={open.has(g.state)}>
              <Icon name="chevron" size={12} />
              <span className={`items__dot is-${g.tone}`} aria-hidden />
              <span className="items__group-name">{label(g)}</span>
              <span className="items__group-n">{g.rows.length}</span>
            </button>
            {open.has(g.state) && (
              <ul className="items__rows">
                {(whole.has(g.state) || g.rows.length <= ITEMS_SHOWN + 1 ? g.rows : g.rows.slice(0, ITEMS_SHOWN)).map((r, i) => (
                  <ItemLine key={i} row={r} tone={g.tone} showState={false} />
                ))}
                {!whole.has(g.state) && g.rows.length > ITEMS_SHOWN + 1 && (
                  <li>
                    <button className="items__more" onClick={() => setWhole((was) => new Set(was).add(g.state))}>
                      {L(`Ver mais ${g.rows.length - ITEMS_SHOWN}`, `See ${g.rows.length - ITEMS_SHOWN} more`)}
                    </button>
                  </li>
                )}
              </ul>
            )}
          </div>
        ))
      )}
    </div>
  )
}

// A text for someone to send (shared/draft.ts): who it goes to, its subject, where, and the text itself
// set as it will read, with one button that copies it as it will be sent.
function DraftCard({ text }: { text: string }): ReactNode {
  const d = parseDraft(text)
  const [copied, setCopied] = useState<'body' | 'subject' | undefined>()
  const copy = (what: 'body' | 'subject', value: string): void =>
    void navigator.clipboard.writeText(value).then(() => (setCopied(what), setTimeout(() => setCopied(undefined), 1500)))
  const kind = draftKind(d, L('E-mail', 'Email'))
  return (
    <div className="draft">
      <div className="draft__head">
        <Icon name={d.subject || /e-?mail/i.test(d.via ?? '') ? 'mail' : 'send'} size={13} />
        <span className="draft__kind">{kind ? `${L('Rascunho', 'Draft')} · ${kind}` : L('Rascunho', 'Draft')}</span>
        <span className="draft__count">{L(`${d.body.length} caracteres`, `${d.body.length} characters`)}</span>
        <button className={`btn btn--sm draft__copy ${copied === 'body' ? 'is-copied' : ''}`} onClick={() => copy('body', d.body)}>
          <Icon name={copied === 'body' ? 'check' : 'copy'} size={13} /> {copied === 'body' ? L('Copiado', 'Copied') : L('Copiar texto', 'Copy text')}
        </button>
      </div>
      {d.to && (
        <div className="draft__row">
          <span className="draft__label">{L('Para', 'To')}</span>
          <span>{d.to}</span>
        </div>
      )}
      {d.subject && (
        <div className="draft__row">
          <span className="draft__label">{L('Assunto', 'Subject')}</span>
          <span className="draft__subject">{d.subject}</span>
          <button className="icon-btn icon-btn--sm draft__copy-subject" title={copied === 'subject' ? L('Copiado', 'Copied') : L('Copiar o assunto', 'Copy the subject')} aria-label={L('Copiar o assunto', 'Copy the subject')} onClick={() => copy('subject', d.subject!)}>
            <Icon name={copied === 'subject' ? 'check' : 'copy'} size={12} />
          </button>
        </div>
      )}
      <div className="draft__body md">
        <Markdown urlTransform={safeUrl} remarkPlugins={DRAFT_PLUGINS}>{d.body}</Markdown>
      </div>
    </div>
  )
}

function SummaryPanel({ conv, messages, onClose }: { conv: Conversation; messages: Message[]; onClose: () => void }): ReactNode {
  // The agents read it as the conversation so far: a channel's is written by whoever manages it.
  const editable = useStore((s) => conv.kind !== 'channel' || canEditChannel(s, conv))
  const since = messages.filter((m) => m.author.kind !== 'system' && m.text.trim() && m.at > (conv.summaryUntil ?? 0)).length
  return (
    <SummaryBox
      title={L('Resumo da conversa', 'Conversation summary')}
      summary={conv.summary}
      at={conv.summaryAt}
      ready={since > SUMMARY_WINDOW}
      notYet={L(`As últimas ${SUMMARY_WINDOW} mensagens sempre vão inteiras; ainda não há o que resumir.`, `The last ${SUMMARY_WINDOW} messages always go in full; nothing to summarize yet.`)}
      empty={L(`Quando passar de ${SUMMARY_MAX_AFTER} mensagens, o que sair da janela vira um resumo aqui.`, `Past ${SUMMARY_MAX_AFTER} messages, what leaves the window becomes a summary here.`)}
      hint={L(
        `Numa thread, os agentes leem só a thread. Este resumo vai pras respostas fora de threads, como as das rotinas: elas recebem ${conv.summary ? 'este resumo e ' : ''}as ${since} mensagens ${conv.summary ? 'desde ele' : 'da conversa'}.`,
        `In a thread, agents read only the thread. This summary goes to replies outside threads, like routines': they get ${conv.summary ? 'this summary and ' : ''}the ${since} messages ${conv.summary ? 'since it' : 'of the conversation'}.`
      )}
      onSummarize={() => summarizeNow(conv.id)}
      {...(editable ? { onSave: (text: string) => editSummary(conv.id, text) } : {})}
      onClose={onClose}
    />
  )
}

// A thread's own summary: made once it's quiet for a while (or grows long), and where the
// memories about me in it come from.
function ThreadSummaryPanel({ root, replies, onClose }: { root: Message; replies: Message[]; onClose: () => void }): ReactNode {
  const s = root.threadSummary
  const since = [root, ...replies].filter((m) => m.author.kind !== 'system' && m.text.trim() && m.at > (s?.until ?? 0)).length
  return (
    <SummaryBox
      title={L('Resumo da thread', 'Thread summary')}
      summary={s?.text}
      at={s?.at}
      ready={since > 0}
      notYet={L('Nada novo desde o resumo.', 'Nothing new since the summary.')}
      empty={L('Quando a thread ficar parada por alguns minutos, o que foi dito vira um resumo aqui, e as memórias sobre você saem dele.', "After a few idle minutes, this thread is summarized here and used to learn memories about you.")}
      hint={L(
        `Os agentes de outras threads acham esta por ele, quando procuram. Aqui, eles recebem a thread inteira até ${SUMMARY_MAX_AFTER} respostas; passando disso, este resumo e as mais recentes.`,
        `Agents in other threads find this one by it when they search. Here, they get the whole thread up to ${SUMMARY_MAX_AFTER} replies; past that, this summary and the newest ones.`
      )}
      onSummarize={() => summarizeThreadNow(root.id)}
      onSave={(text) => editThreadSummary(root.id, text)}
      onClose={onClose}
    />
  )
}

function SummaryBox(p: {
  title: string
  summary?: string
  at?: number
  ready: boolean // there's something new to summarize
  notYet: string // why not, when there isn't
  empty: string
  hint: string
  onSummarize: () => void
  onSave?: (text: string) => void // none: read only (a channel someone else manages)
  onClose: () => void
}): ReactNode {
  const [text, setText] = useState(p.summary ?? '')
  const [asked, setAsked] = useState<number | null>(null)
  useEffect(() => setText(p.summary ?? ''), [p.summary, p.at])
  useEffect(() => {
    if (asked === null) return
    const t = setTimeout(() => setAsked(null), 120_000) // give up waiting; the core logs failures
    return () => clearTimeout(t)
  }, [asked])
  const busy = asked !== null && (p.at ?? 0) < asked
  const changed = text.trim() !== (p.summary ?? '').trim()

  return (
    <div className="summary">
      <div className="summary__head">
        <strong>{p.title}</strong>
        <span className="muted small">{p.at ? L(`atualizado ${time(p.at)}`, `updated ${time(p.at)}`) : L('ainda não há', 'none yet')}</span>
        <span className="grow" />
        <button
          className="btn btn--sm"
          disabled={busy || !p.ready}
          title={p.ready ? undefined : p.notYet}
          onClick={() => {
            setAsked(Date.now())
            p.onSummarize()
          }}
        >
          {busy ? L('Resumindo…', 'Summarizing…') : L('Resumir agora', 'Summarize now')}
        </button>
        <button className="icon-btn" title={L('Fechar', 'Close')} onClick={p.onClose}>
          <Icon name="x" size={14} />
        </button>
      </div>
      {p.summary !== undefined || changed ? <textarea rows={6} value={text} readOnly={!p.onSave} onChange={(e) => setText(e.target.value)} /> : <p className="muted small">{p.empty}</p>}
      <div className="row row--between">
        <span className="hint">{p.hint}</span>
        {changed && p.onSave && (
          <button className="btn btn--sm btn--primary" onClick={() => p.onSave?.(text)}>
            {L('Salvar resumo', 'Save summary')}
          </button>
        )}
      </div>
    </div>
  )
}

// A memory saved or proposed in this reply, with what I can do about it.
function MemoryChip({ id }: { id: string }): ReactNode {
  const memory = useStore((s) => s.memories.find((m) => m.id === id))
  if (!memory) return null // discarded or deleted
  const label = { active: L('Guardou', 'Kept'), pending: L('Quer guardar', 'Wants to keep'), archived: L('Guardou (depois atualizada)', 'Kept (later updated)'), forgotten: L('Esquecida', 'Forgotten') }[memory.state]
  return (
    <div className={`memory-chip memory-chip--${memory.state}`}>
      <Icon name="book" size={13} />
      <span className="memory-chip__label">{label}:</span>
      <span className="memory-chip__text">{memory.text}</span>
      {memory.state === 'active' && (
        <button className="link" onClick={() => forgetMemory(id)}>
          {L('Desfazer', 'Undo')}
        </button>
      )}
      {memory.state === 'pending' && (
        <>
          <button className="btn btn--xs btn--primary" onClick={() => decideMemory(id, true)}>
            {L('Guardar', 'Keep')}
          </button>
          <button className="btn btn--xs btn--ghost" onClick={() => decideMemory(id, false)}>
            {L('Descartar', 'Discard')}
          </button>
        </>
      )}
    </div>
  )
}

// A routine the agent scheduled in this reply.
// Work handed to an agent below (src/shared/org.ts): where it went, and a way there. `asked`: on the
// Under a request, where it was delivered: how it stands, and where its answer goes. One quiet line.
function RequestNote({ at, from }: { at: DelegationRef; from?: string }): ReactNode {
  const d = useStore((s) => s.delegations.find((x) => x.id === at.id))
  const state = requestState(d)
  return (
    <div className="request-note" title={at.private ? L('O resultado fica aqui: lá só aparece que terminou.', 'The result stays here: there, only that it ended shows.') : L(`A resposta desta thread volta pra ${from ?? 'quem pediu'}.`, `What this thread ends with goes back to ${from ?? 'whoever asked'}.`)}>
      <Icon name="users" size={12} />
      <span>{from ? L(`Pedido de ${from}`, `Request from ${from}`) : L('Pedido', 'Request')}</span>
      {state && (
        <span className={`request-note__state ${state.tone}`}>
          <i />
          {state.text}
        </span>
      )}
    </div>
  )
}

// What came back from handed work, where it was asked: a line saying who answered (or asks), with a way
// to its thread, and whoever asked says what came of it right after. An answer reads folded, one click
// away; a question opens by itself — it is the one thing here waiting on me, and folding it would hide
// the only text that needs an answer.
function ReturnedLine({ message, at, agent, text, components }: { message: Message; at: DelegationRef; agent: Agent | undefined; text: string; components: ComponentProps<typeof MessageMarkdown>['components'] }): ReactNode {
  const answer = at.back === 'result'
  const [open, setOpen] = useState(!answer)
  const seen = useStore((s) => s.conversations.some((c) => c.id === at.conversationId))
  const cut = text.indexOf(':\n\n') // after "Sobre o pedido em #canal:"
  const body = cut < 0 ? text : text.slice(cut + 3)
  return (
    <div className={`system-line returned-line ${open ? 'is-open' : ''}`} data-id={message.id}>
      {agent ? <AgentAvatar agent={agent} size={16} /> : <MeAvatar initials="A" size={16} />}
      <p>
        <strong>{agent?.name ?? L('Agente', 'Agent')}</strong> {answer ? L('respondeu', 'answered') : L('tem uma pergunta', 'has a question')}
      </p>
      <button className="link" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? L('Recolher', 'Fold') : answer ? L('Ver resposta', 'See the answer') : L('Ver pergunta', 'See the question')}
      </button>
      {seen && (
        <button
          className="link"
          onClick={() => {
            navigate({ kind: 'conversation', id: at.conversationId, message: at.threadId ?? at.rootId })
            openThread(at.threadId ?? at.rootId)
          }}
        >
          {L('Abrir a thread', 'Open the thread')}
        </button>
      )}
      <span className="muted">{time(message.at)}</span>
      {open && (
        <div className="returned-line__body md">
          <MessageMarkdown urlTransform={safeUrl} remarkPlugins={AGENT_PLUGINS} components={components}>{wikiLinks(body)}</MessageMarkdown>
        </div>
      )}
    </div>
  )
}

// reply that handed it; otherwise on what came back from it (an answer, a question). Under the reply that
// handed it, it is the request's status line: how it stands now, the approval its work waits on (approved
// right there), and, once it's done, a way to the answer in the thread of what the person asked.
function DelegationChip({ at, asked, from }: { at: DelegationRef; asked?: boolean; from?: string }): ReactNode {
  if (at.private) return <PrivateHandoff at={at} />
  return <HandedChip at={at} {...(asked ? { asked } : {})} {...(from ? { from } : {})} />
}

// An agent carrying on, by itself, in its DM with whoever asked (seguir_na_dm), for what needs that person's own
// account: where it was asked, everyone reads that it is being worked on and that it ended, and nothing else.
// Only whoever asked, who reads that DM, gets the way in.
function PrivateHandoff({ at }: { at: DelegationRef }): ReactNode {
  const agent = useStore((s) => agentById(s, at.to))
  const person = useStore((s) => (at.person ? personName(s, at.person).split(' ')[0] : undefined))
  const d = useStore((s) => s.delegations.find((x) => x.id === at.id))
  // The DM is among my conversations only when it is mine.
  const mine = useStore((s) => s.conversations.some((c) => c.id === at.conversationId))
  const state = !d
    ? null
    : d.state === 'open'
      ? { tone: 'is-live', text: L('trabalhando na DM', 'working in the DM') }
      : d.state === 'done'
        ? { tone: 'is-done', text: L('concluído na DM', 'done in the DM') }
        : d.state === 'cancelled'
          ? { tone: '', text: L('cancelado', 'cancelled') }
          : { tone: 'is-warn', text: L('não terminou', 'did not finish') }
  return (
    <div className="memory-chip delegation-chip delegation-chip--private">
      <Icon name="lock" size={13} />
      <span className="memory-chip__text">
        {agent?.name ?? L('Agente', 'Agent')} → {person ?? L('quem pediu', 'whoever asked')}
      </span>
      {state && (
        <span className={`request-note__state ${state.tone}`}>
          <i />
          {state.text}
        </span>
      )}
      {mine ? (
        <button
          className="link"
          title={L('Só você abre. O resto da conversa vê esta linha e o aviso de pronto.', 'Only you can open it. Everyone else here sees this line and the word that it is done.')}
          onClick={() => {
            navigate({ kind: 'conversation', id: at.conversationId, message: at.threadId ?? at.rootId })
            openThread(at.threadId ?? at.rootId)
          }}
        >
          {L('Abrir', 'Open')}
        </button>
      ) : (
        <span className="muted small">{L(`só ${person ?? 'quem pediu'} abre`, `only ${person ?? 'whoever asked'} opens it`)}</span>
      )}
    </div>
  )
}

function HandedChip({ at, asked, from }: { at: DelegationRef; asked?: boolean; from?: string }): ReactNode {
  const to = useStore((s) => agentById(s, at.to))
  const agents = useStore((s) => s.agents)
  const d = useStore((s) => (asked ? s.delegations.find((x) => x.id === at.id) : undefined))
  const approval = useStore((s) => (d?.state === 'open' && d.approval ? s.approvals.find((a) => a.id === d.approval && a.state === 'pending') : undefined))
  // While it's worked on: what the doer is doing right now, from its newest reply in the request's thread.
  const step = useStore((s) => (d?.state === 'open' ? runStep(repliesOf(s, at.conversationId, at.threadId ?? at.rootId).findLast((m) => m.author.kind === 'agent' && m.author.id === at.to)?.run) : undefined))
  const kind = from && to ? askWay(agents, { from, to: at.to }) : undefined
  const label =
    kind === 'up'
      ? asked ? L('Passou ao chefe', 'Passed to the head') : L('Do pedido ao chefe', 'From the request to the head')
      : kind === 'sector' && to
        ? asked ? L(`Pediu para ${sectorName(to, 'Setor de')}`, `Asked ${sectorName(to, 'Sector of')}`) : L(`Do pedido para ${sectorName(to, 'Setor de')}`, `From the request to ${sectorName(to, 'Sector of')}`)
        : undefined
  const channel = useStore((s) => s.conversations.find((c) => c.id === at.conversationId))
  if (!channel) return null // a channel this person doesn't see, or one that's gone
  const state = !d
    ? null
    : d.state === 'open'
      ? d.asking
        ? { tone: 'is-warn', text: L('com uma dúvida', 'has a question') }
        : approval
          ? { tone: 'is-warn', text: L('esperando sua aprovação', 'waiting for your approval') }
          : { tone: 'is-live', text: step ? `${L('trabalhando', 'working')} · ${lowerFirst(step)}` : L('trabalhando', 'working') }
      : d.state === 'done'
        ? { tone: 'is-done', text: d.endedAt ? L(`terminou em ${roughly(Math.max(1000, d.endedAt - d.createdAt))}`, `done in ${roughly(Math.max(1000, d.endedAt - d.createdAt))}`) : L('terminou', 'done') }
        : d.state === 'cancelled'
          ? { tone: '', text: L('cancelado', 'cancelled') }
          : { tone: 'is-warn', text: L('não terminou', 'did not finish') }
  const answer = d && d.state !== 'open' && d.originThreadId ? d.originThreadId : undefined
  return (
    <>
      <div className="memory-chip delegation-chip">
        {to ? <AgentAvatar agent={to} size={16} still /> : <Icon name="users" size={13} />}
        {label ? (
          <>
            <span className="memory-chip__label">{label}</span>
            {kind === 'up' && <span className="memory-chip__text">{to?.name}</span>}
          </>
        ) : (
          <>
            {!asked && <span className="memory-chip__label">{L('Do pedido a', 'From the request to')}</span>}
            <span className="memory-chip__text delegation-chip__who">{to?.name ?? L('um agente', 'an agent')}</span>
          </>
        )}
        {channel.kind !== 'dm' && <span className="muted small">#{channel.name}</span>}
        {state && (
          <span className={`request-note__state ${state.tone}`}>
            <i />
            {state.text}
          </span>
        )}
        <button
          className="link"
          onClick={() => {
            navigate({ kind: 'conversation', id: at.conversationId, message: at.threadId ?? at.rootId })
            openThread(at.threadId ?? at.rootId)
          }}
        >
          {d && d.state !== 'open' ? L('Ver o que fez', 'See what it did') : L('Acompanhar', 'Follow along')}
        </button>
        {answer && (
          <button className="link" onClick={() => openThread(answer)}>
            {L('Ver a resposta', 'See the answer')}
          </button>
        )}
      </div>
      {approval && <ApprovalCard approval={approval} compact />}
    </>
  )
}

function RoutineChip({ id }: { id: string }): ReactNode {
  const r = useStore((s) => s.routines.find((x) => x.id === id))
  if (!r) return null // deleted
  const state = r.enabled && r.nextAt ? L(`próxima ${when(r.nextAt)}`, `next ${when(r.nextAt)}`) : r.schedule.once && r.lastAt ? L('já rodou', 'already ran') : L('desligada', 'off')
  return (
    <div className="memory-chip routine-chip">
      <Icon name="clock" size={13} />
      <span className="memory-chip__label">{L('Agendou:', 'Scheduled:')}</span>
      <span className="memory-chip__text">{r.name}</span>
      <span className="muted small">
        {describeSchedule(r.schedule)} · {state}
      </span>
      <button className="link" onClick={() => navigate({ kind: 'routines' })}>
        {L('Ver', 'See')}
      </button>
      <button className="link" onClick={() => removeRoutine(id)}>
        {L('Desfazer', 'Undo')}
      </button>
    </div>
  )
}

// A question an agent asked (ask_user). Alone (a desktop), it's mine: my next message answers it.
// With a team it says whom it's for; who may answer it (the person, whoever covers for them, an
// admin, or past the deadline the requester) gets a field; in my DM, a question to someone else
// first asks me whether it may go. With decisions (ask_user's options), it's their card
// (TeamAsk): answered on it by whoever may answer the question.
// What someone was typing to answer a question, kept by question: if someone else answers first,
// or the card moves (Pra você drops it), it's still there, with who answered.
export const questionDrafts = new Map<string, string>()

export function QuestionCard(props: { id: string; agentName?: string; askedTo?: string; question: string; decisions?: Decision[]; answers?: (Answer | null)[]; answeredInText?: boolean; cancelled?: boolean | undefined; answered: boolean; answeredBy?: string; inbox?: boolean }): ReactNode {
  return props.decisions?.length ? <TeamAsk {...props} decisions={props.decisions} /> : <TextQuestion {...props} />
}

function TextQuestion({ id, agentName, askedTo, question, answered, answeredBy, inbox }: { id: string; agentName?: string; askedTo?: string; question: string; answered: boolean; answeredBy?: string; inbox?: boolean }): ReactNode {
  const team = useStore(teamMode)
  const you = useStore((s) => s.you)
  const admin = useStore(amAdmin)
  const waiting = useStore((s) => s.inbox.questions.find((q) => q.id === id))
  const target = useStore((s) => personById(s, askedTo ?? waiting?.askedTo))
  const answerer = useStore((s) => (answeredBy && answeredBy !== s.you ? personById(s, answeredBy) : undefined))
  const [text, setTextState] = useState(() => questionDrafts.get(id) ?? '')
  const setText = (t: string): void => {
    if (t) questionDrafts.set(id, t)
    else questionDrafts.delete(id)
    setTextState(t)
  }
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const who = agentName ?? L('O agente', 'The agent')
  if (!team || !target)
    return (
      <div className={`question ${answered ? 'is-answered' : ''}`}>
        <span className="question__label">{answered ? L('Perguntou', 'Asked') : L('Pergunta pra você', 'A question for you')}</span>
        <p>{question}</p>
        {!answered && <span className="hint">{L('Sua próxima mensagem aqui é a resposta.', 'Your next message here is the answer.')}</span>}
      </div>
    )
  const toMe = target.id === you
  if (answered)
    return (
      <div className="question is-answered">
        <span className="question__label">
          {toMe ? L('Perguntou', 'Asked') : L(`Perguntou a ${target.name}`, `Asked ${target.name}`)}
          {answerer && ` · ${L(`Respondida por ${answerer.name}`, `Answered by ${answerer.name}`)}`}
        </span>
        <p>{question}</p>
        {/* Answered by someone else while this person was typing: what they wrote stays, and says why it didn't go. */}
        {text.trim() && (
          <>
            <input className="grow" readOnly value={text} aria-label={L('Sua resposta (não enviada)', 'Your answer (not sent)')} />
            {!answerer && <span className="note note--error">{error || L('Essa pergunta já foi respondida.', 'That question was already answered.')}</span>}
          </>
        )}
      </div>
    )
  if (waiting?.confirm === 'pending')
    return (
      <div className="question">
        <span className="question__label">{L(`${who} quer perguntar a ${target.name}`, `${who} wants to ask ${target.name}`)}</span>
        <p>{question}</p>
        <span className="hint">{L(`${target.name} vê só a pergunta, nunca esta conversa.`, `${target.name} sees the question only, never this conversation.`)}</span>
        <div className="row question__actions">
          <button className="btn btn--primary btn--sm" onClick={() => confirmQuestion(id, true)}>
            {L(`Pode perguntar a ${target.name}`, `Go ahead and ask ${target.name}`)}
          </button>
          <button className="btn btn--sm" onClick={() => confirmQuestion(id, false)}>
            {L('Não pergunte', "Don't ask")}
          </button>
        </div>
      </div>
    )
  const mayAnswer = !!waiting || admin
  const send = (): void => {
    if (!text.trim()) return
    setSending(true)
    answerQuestion(id, text.trim()).then(
      () => setText(''),
      (e: unknown) => (setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)), setSending(false))
    )
  }
  return (
    <div className="question">
      <span className="question__label">{toMe ? L(`${who} pergunta a você`, `${who} asks you`) : L(`${who} pergunta a ${target.name}`, `${who} asks ${target.name}`)}</span>
      <p>{question}</p>
      {toMe && !inbox ? (
        <span className="hint">{L('Sua próxima mensagem aqui é a resposta.', 'Your next message here is the answer.')}</span>
      ) : mayAnswer ? (
        <form className="row question__answer" onSubmit={(e) => (e.preventDefault(), send())}>
          <input className="grow" value={text} placeholder={toMe ? L('Sua resposta', 'Your answer') : L(`Responder no lugar de ${target.name}`, `Answer for ${target.name}`)} onChange={(e) => (setText(e.target.value), setError(''))} />
          <button className="btn btn--primary btn--sm" disabled={sending || !text.trim()}>
            {L('Responder', 'Answer')}
          </button>
        </form>
      ) : (
        <span className="hint">{L(`Esperando ${target.name} responder.`, `Waiting for ${target.name} to answer.`)}</span>
      )}
      {error && <span className="note note--error">{error}</span>}
    </div>
  )
}


// A question with decisions, with a team: whom it's for and who asked; answered on the card by
// whoever may (the person, whoever covers for them or, past the deadline, the requester: those
// who have it in For you; an admin, after choosing to answer for them); for anyone else, to read.
function TeamAsk({ id, agentName, askedTo, decisions, answers, answeredInText, cancelled, answered, answeredBy, inbox }: { id: string; agentName?: string; askedTo?: string; decisions: Decision[]; answers?: (Answer | null)[]; answeredInText?: boolean; cancelled?: boolean | undefined; answered: boolean; answeredBy?: string; inbox?: boolean }): ReactNode {
  const team = useStore(teamMode)
  const you = useStore((s) => s.you)
  const admin = useStore(amAdmin)
  const waiting = useStore((s) => s.inbox.questions.find((q) => q.id === id))
  const target = useStore((s) => personById(s, askedTo ?? waiting?.askedTo))
  const answerer = useStore((s) => (answeredBy && answeredBy !== s.you ? personById(s, answeredBy) : undefined))
  const [answering, setAnswering] = useState(false)
  const who = agentName ?? L('O agente', 'The agent')
  const card = { id, questions: decisions, saved: answers }
  if (cancelled) return <AskCard {...card} mode="done" badge={L('Cancelada', 'Cancelled')} cancelled />
  if (!team || !target) return <AskCard {...card} mode={answered ? 'done' : 'answer'} badge={answered ? L('Respondida', 'Answered') : L('Esperando você', 'Waiting for you')} answeredInText={!!answeredInText} />
  const toMe = target.id === you
  const asked = toMe ? L(`${who} pergunta a você`, `${who} asks you`) : L(`${who} pergunta a ${target.name}`, `${who} asks ${target.name}`)
  if (answered)
    return <AskCard {...card} mode="done" badge={answerer ? L(`Respondida por ${answerer.name}`, `Answered by ${answerer.name}`) : L('Respondida', 'Answered')} byline={toMe ? L(`${who} perguntou a você`, `${who} asked you`) : L(`${who} perguntou a ${target.name}`, `${who} asked ${target.name}`)} answeredInText={!!answeredInText} />
  if (waiting?.confirm === 'pending')
    return (
      <AskCard {...card} mode="view" badge={L(`${who} quer perguntar a ${target.name}`, `${who} wants to ask ${target.name}`)}>
        <p className="ask__note">{L(`${target.name} vê só a pergunta, nunca esta conversa.`, `${target.name} sees the question only, never this conversation.`)}</p>
        <div className="ask__foot">
          <button className="btn btn--sm" onClick={() => confirmQuestion(id, false)}>
            {L('Não pergunte', "Don't ask")}
          </button>
          <button className="btn btn--primary btn--sm" onClick={() => confirmQuestion(id, true)}>
            {L(`Pode perguntar a ${target.name}`, `Go ahead and ask ${target.name}`)}
          </button>
        </div>
      </AskCard>
    )
  if (waiting || (admin && answering)) return <AskCard {...card} mode="answer" badge={waiting ? L('Esperando você', 'Waiting for you') : L(`Respondendo no lugar de ${target.name}`, `Answering for ${target.name}`)} byline={asked} />
  return (
    <AskCard {...card} mode="view" badge={L(`Esperando ${target.name}`, `Waiting for ${target.name}`)} byline={asked}>
      {admin && !inbox && (
        <div className="ask__foot">
          <button className="btn btn--sm" onClick={() => setAnswering(true)}>
            {L(`Responder no lugar de ${target.name}`, `Answer for ${target.name}`)}
          </button>
        </div>
      )}
    </AskCard>
  )
}

// What remarkMentions marked: an agent's @handle becomes its chip, which opens its profile. A handle
// no agent has stays as it was written, in bold, as any @ always was.
function MentionSpan({ node: _, ...props }: ComponentProps<'span'> & ExtraProps): ReactNode {
  const handle = (props as Record<string, unknown>)['data-mention']
  if (typeof handle !== 'string') return <span {...props} />
  return <Mention handle={handle} />
}
function Mention({ handle }: { handle: string }): ReactNode {
  const agent = useStore((s) => s.agents.find((a) => a.handle.toLowerCase() === handle.toLowerCase()))
  if (!agent) return <strong>@{handle}</strong>
  return (
    <AgentCardButton agentId={agent.id} className={`mention c-${agent.color}`} style={ownColor(agent)} title={agent.role ? `${agent.name} · ${agent.role}` : agent.name}>
      <AgentAvatar agent={agent} size={16} />
      <span>@{agent.handle}</span>
    </AgentCardButton>
  )
}
// A reply's text as the conversation shows it, elsewhere (the board's open card): Markdown, mentions, links.
export function ReplyText({ text }: { text: string }): ReactNode {
  return <MessageMarkdown urlTransform={safeUrl} remarkPlugins={PLAIN_PLUGINS} components={plainMarkdown}>{wikiLinks(text)}</MessageMarkdown>
}
const plainMarkdown = { pre: CodeBlock, a: (p: { href?: string; children?: ReactNode }) => <WikiLink href={p.href}>{p.children}</WikiLink>, span: MentionSpan }

// Now, every second while `on`: the clock of a reply at work.
function useNow(on: boolean): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!on) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [on])
  return now
}

// While the whole steps come (a finished reply sends them in brief): one muted line, and a retry if they did not.
export function StepsLoading({ failed, retry }: { failed: boolean; retry: () => void }): ReactNode {
  return failed ? (
    <p className="muted small">
      {L('Não deu para carregar os passos.', 'Could not load the steps.')}{' '}
      <button className="link" onClick={retry}>{L('Tentar de novo', 'Try again')}</button>
    </p>
  ) : (
    <p className="muted small">{L('Carregando os passos…', 'Loading the steps…')}</p>
  )
}

// A reply's run, quiet: while it works, one line with what it is doing now (in words), the last thing it
// said about its work and the last few things it did; once it's over, one line with what it touched.
// Every step opens on a click. What the run records that isn't something it did (each time the model
// thought, the reply itself, what already has a card) stays out (src/shared/step-view.ts).
export function RunSteps({ message }: { message: Message }): ReactNode {
  const run = message.run!
  // The whole list open while it works: off unless the person turned it on in Settings (several agents at
  // once filled the screen); the line, what it said and the last few steps show either way.
  const stepsOpen = useStore((s) => s.settings.stepsOpen) === true
  const leve = useStore(isLeve) // "Ver como fez", without the timings
  const [toggled, setOpen] = useState<boolean | null>(null)
  const working = run.status === 'working'
  // The steer is a pill on the live line: it opens a field under the box, still held by this reply's id so
  // it cannot direct another reply of the same agent.
  const [steerOpen, setSteerOpen] = useState(false)
  const [steerNote, setSteerNote] = useState('')
  const steerTyped = steerNote.trim()
  const steer = (text: string): void => {
    sendMessage(message.conversationId, text, [], message.threadId, [], 'steer', message.id)
    setSteerOpen(false)
    setSteerNote('')
  }
  const views = useMemo(() => stepViews(run.steps), [run.steps])
  const open = toggled ?? (working && stepsOpen)
  const whole = useWholeSteps([message.id], open && !!run.brief)
  const now = useNow(working)
  // Just finished: the pulse turns into a green check for a moment, then the chevron is back.
  const justDone = useJustEnded(working, 1600) && run.status === 'done'
  // The line beside the steps is a handle. In a long run the toggle is scrolled away above, and the
  // line is where the eye already is, so a double-click on it folds the steps from there. Then the
  // block, now one line, is brought into view: otherwise folding looks like the steps vanishing.
  const box = useRef<HTMLDivElement>(null)
  const fold = (): void => {
    setOpen(false)
    requestAnimationFrame(() => box.current?.scrollIntoView({ block: 'nearest' }))
  }

  const rows = views.filter((v) => v.kind === 'step').length
  const finished = views.filter((v) => v.kind === 'step' && v.status !== 'running').length
  // Nothing it did out there (a reply that only thought and answered): no line at all.
  if (!working && rows === 0) return <Thought message={message} working={false} />
  const total = run.endedAt ? run.endedAt - message.at : run.steps.reduce((acc, st) => acc + (st.ms ?? 0), 0)
  const failed = failedRows(views)
  const current = working ? doingNow(run.steps) : undefined
  const said = working ? lastSaid(views) : undefined
  const recent = working && !open ? recentRows(views) : []
  const summary = stepsSummary(views)

  const list = (
    <div className="steps__body">
      {/* One click passes (dragging past the line never folds a run); a double-click folds, and
          so does Enter or Space, whose click carries no count, since a keyboard has no double-click. */}
      <button
        type="button"
        className="steps__rail"
        aria-label={L('Recolher os passos', 'Fold the steps')}
        title={L('Clique duas vezes para recolher os passos', 'Double-click to fold the steps')}
        onClick={(e) => {
          if (e.detail === 0) fold()
        }}
        onDoubleClick={fold}
      />
      {run.brief ? (
        <StepsLoading failed={whole.failed} retry={whole.retry} />
      ) : (
        <ol className="steps__list">
          {views.map((v) =>
            v.kind === 'say' ? (
              <li key={v.id} className="step step--say">
                {v.text}
              </li>
            ) : (
              <StepRow key={v.id} view={v} message={message} />
            )
          )}
        </ol>
      )}
    </div>
  )

  return (
    <>
      <div ref={box} className={`steps ${open ? 'is-open' : ''} ${working ? 'is-working' : ''}`}>
        {working ? (
          // One line: what it is doing now, for how long, and the two ways to act on it.
          <div className="steps__live">
            <span className="steps__pulse" />
            <span className="shimmer steps__now">
              {current ? (
                <>
                  {current.label}
                  {current.tag && current.step.tool === 'bash' && !current.step.what && <code className="steps__now-tag">{current.tag}</code>}
                </>
              ) : (
                L('Pensando', 'Thinking')
              )}
            </span>
            <span className="steps__elapsed">{duration(Math.max(0, now - message.at))}</span>
            <button
              type="button"
              className="steps__steer-pill"
              aria-expanded={steerOpen}
              title={L('Dizer como seguir, sem parar a resposta', 'Say how to go on without stopping the reply')}
              onClick={() => setSteerOpen((v) => !v)}
            >
              <Icon name="pointer" size={11} /> {L('Orientar', 'Steer')}
            </button>
            <button type="button" className="btn btn--xs btn--ghost steps__stop" onClick={() => stopRun(message.id)}>
              <Icon name="stop" size={11} /> {L('Parar', 'Stop')}
            </button>
          </div>
        ) : (
          <button className="steps__toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
            {justDone ? (
              <span className="steps__done">
                <Icon name="check" size={12} />
              </span>
            ) : (
              <span className="steps__chev">
                <Icon name="chevron" size={12} />
              </span>
            )}
            <span className="steps__summary">
              {leve ? `${L('Ver como fez', 'See how it was done')} · ${rows} ${L(`passo${rows === 1 ? '' : 's'}`, `step${rows === 1 ? '' : 's'}`)}` : summary || L(`${rows} passo${rows === 1 ? '' : 's'}`, `${rows} step${rows === 1 ? '' : 's'}`)}
              {total > 0 && !leve && ` · ${roughly(total)}`}
            </span>
            {failed > 0 && <span className="steps__failed">{failed} {L('com falha', 'failed')}</span>}
          </button>
        )}
        {said && !open && <p className="steps__said">{said}</p>}
        {recent.length > 0 && (
          <ol className="steps__trail">
            {recent.map(({ row, times }) => (
              <li key={row.id} className={`steps__trail-row is-${row.status}`}>
                <Icon name={row.status === 'error' ? 'x' : 'check'} size={11} />
                <span className="steps__trail-label">{row.label}</span>
                {row.tag && <code>{row.tag}</code>}
                {times > 1 && <span className="steps__times">×{times}</span>}
              </li>
            ))}
          </ol>
        )}
        {working && !open && finished > recent.length && (
          <button type="button" className="link steps__all" onClick={() => setOpen(true)}>
            {L(`Ver os ${finished} passos`, `See all ${finished} steps`)}
          </button>
        )}
        {open && list}
        <Thought message={message} working={working} />
      </div>
      {working && steerOpen && (
        <div className="steps__steer">
          <div className="steps__steer-note">
            <textarea
              aria-label={L('Orientação para a resposta em curso', "Instructions for the current reply")}
              placeholder={L('Como ele deve seguir?', 'How should it go on?')}
              rows={2}
              value={steerNote}
              autoFocus
              onChange={(e) => setSteerNote(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && steerTyped) steer(steerTyped)
                if (e.key === 'Escape') {
                  setSteerOpen(false)
                  setSteerNote('')
                }
              }}
            />
            <div className="steps__steer-row">
              <button className="btn btn--primary btn--xs" disabled={!steerTyped} onClick={() => steer(steerTyped)}>
                {L('Orientar', 'Steer')}
              </button>
              <button
                className="link"
                onClick={() => {
                  setSteerOpen(false)
                  setSteerNote('')
                }}
              >
                {L('Cancelar', 'Cancel')}
              </button>
              <span className="muted small">{L('Ctrl+Enter envia', 'Ctrl+Enter sends')}</span>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

// "Rodou os testes" → "rodou os testes", after a " · "; a name that starts with capitals ("GitHub", "PR") stays.
const lowerFirst = (t: string): string => (/^\p{Lu}\p{Ll}/u.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t)

// How long a finished reply took, to the minute once it's over one: "2 min", "40s".
const roughly = (ms: number): string => (ms >= 60_000 ? `${Math.round(ms / 60_000)} min` : duration(ms))

// How close to the end of the block counts as reading its end: a little over one line, so a wheel's
// fraction of a line and a subpixel scroll still count as the end.
const THOUGHT_END = 24

// Whether the block sits at the end of what it shows: the place a person is reading, not where the
// stream stopped. Content arriving below it does not move that place.
export function followsTheEnd(box: { scrollHeight: number; scrollTop: number; clientHeight: number }): boolean {
  return box.scrollHeight - box.scrollTop - box.clientHeight < THOUGHT_END
}

// What the model is thinking, dim and small, as it arrives: not what it said, and not a step. It
// sits under the steps of the run it belongs to, and above whatever the reply offers at its bottom.
// It follows the reply: open and scrolling while it works, and once that is over, folded to the last
// line it thought — the whole of it one click away. The window keeps it in memory so it can be read
// back. Off unless the person turned it on in Settings: a reply's reasoning is its own, and most
// people want the answer.
export function Thought({ message, working }: { message: Message; working: boolean }): ReactNode {
  const on = useStore((s) => s.settings.showThinking === true)
  const retained = useLiveThoughtState(message.id, STREAM_MS)
  const thought = retained?.text
  // null: follow the reply — open while it thinks, folded once it's done. A click says otherwise.
  const [asked, setAsked] = useState<boolean | null>(null)
  const open = asked ?? working
  const box = useRef<HTMLDivElement>(null)
  // The block follows what arrives only while the person is at its end. Someone who scrolled up to
  // read an earlier passage keeps that place while the rest streams in below it, and the block takes
  // the stream up again by itself once they are back at the end. Opened by a click, it starts there.
  const follow = useRef(true)
  const line = useRef<ThoughtLine | null>(null)
  const written = useRef<number | null>(null)
  useLayoutEffect(() => {
    if (open) {
      follow.current = true
      line.current = null
    }
  }, [open])
  useLayoutEffect(() => {
    const el = box.current
    if (!el || !retained || !open || !on) {
      line.current = null
      written.current = null
      follow.current = true
      return
    }
    if (working && follow.current) el.scrollTop = el.scrollHeight
    else if (line.current) restoreThoughtLine(el, line.current, retained.start)
    written.current = el.scrollTop
  }, [retained, open, working, on])
  if (!on || !thought) return null
  // Folded, it carries the line it is on now: what it is thinking, cut to the width of the block.
  const last = thought.trimEnd().split(/\r?\n/).filter((l) => l.trim() !== '').pop() ?? ''
  return (
    <div className={`thought${open ? ' is-open' : ''}${working ? ' is-working' : ''}`} aria-label={L('O que o agente está pensando', 'What the agent is thinking')}>
      <button
        type="button"
        className="thought__head"
        aria-expanded={open}
        title={open ? L('Recolher o que ele pensou', "Collapse reasoning") : L('Ler o que ele pensou', "Show reasoning")}
        onClick={() => setAsked(!open)}
      >
        {/* The word alone names the block, in both states: in English it is the same word while it
            thinks and once it is over, and the Portuguese keeps the pair it already had there. The
            chevron that opens the block comes after the word, never before it, so the line starts
            with what it is rather than with a control. */}
        <span className="thought__label">{L(working ? 'Pensando' : 'Pensou', 'Thinking')}</span>
        <Icon name="chevron" size={11} />
        {!open && <span className="thought__last">{last}</span>}
      </button>
      {open && (
        <div ref={box} className="thought__text" onScroll={(e) => {
          const el = e.currentTarget
          if (written.current !== null && Math.abs(el.scrollTop - written.current) < 0.5) return
          follow.current = followsTheEnd(el)
          line.current = !follow.current && retained ? captureThoughtLine(el, retained.start) : null
          written.current = el.scrollTop
        }}>
          {thought}
          {working && <span className="thought__caret" aria-hidden="true" />}
        </div>
      )}
    </div>
  )
}

// One reply's run as the conversation draws it: its steps, the steer sub-button beside Stop in
// the steps row, and the steer's field under the box. Anything the run says about itself — its steps
// and the thinking under them — still sits above the field.
export function RunBlock({ message }: { message: Message }): ReactNode {
  return <RunSteps message={message} />
}

// Every tool of the agent's own browser is named navegador_… (BROWSER_TOOL_NAMES, src/core/browser.ts).
const BROWSER_TOOL = 'navegador_'

function StepRow({ view, message }: { view: StepRowView; message: Message }): ReactNode {
  const step = view.step
  // A call that ran on a person's own account (a connector each person connects) says whose: "sua conta" to them.
  // A step of the agent's browser that ran in a person's own profile says it the same way: "seu perfil".
  const inBrowser = !!step.tool?.startsWith(BROWSER_TOOL)
  const you = useStore((s) => s.you)
  const account = useStore((s) => {
    if (!step.account) return undefined
    const theirs = personName(s, step.account).split(' ')[0]
    if (inBrowser) return step.account === s.you ? L('seu perfil', 'your profile') : L(`perfil de ${theirs}`, `${theirs}’s profile`)
    return step.account === s.you ? L('sua conta', 'your account') : L(`conta de ${theirs}`, `${theirs}’s account`)
  })
  // The approval this step waited on: by its id, or the reply's own when the step is from before steps said it.
  const approval = useStore((s) => (view.decision ? s.approvals.find((a) => a.id === (view.decision!.approvalId ?? message.run?.approvalId)) : undefined))
  const decidedBy = useStore((s) => (approval?.decidedBy && approval.decidedBy !== s.you ? personName(s, approval.decidedBy).split(' ')[0] : undefined))
  const [whole, setWhole] = useState(false)
  const [allInput, setAllInput] = useState(false)
  const [more, setMore] = useState(false)
  const [card, setCard] = useState(false)
  // A steer is not a prompt and not a tool: it is the person's direction for this reply, handed over
  // between two calls. In the chain it reads as a call of its own — the row a call gets — and what it
  // carries is their words, whole, two lines at a time and all of it on a click (runs.ts, `steerIn`).
  if (step.kind === 'steer')
    return (
      <li className={`step step--steer step--why step--${step.status}`}>
        <span className="step__icon">
          {step.status === 'running' ? <span className="spinner" /> : <Icon name={step.status === 'error' ? 'x' : 'pointer'} size={12} />}
        </span>
        <span className="step__label">{step.label}</span>
        {step.input && (
          <code className={`step__input${allInput ? ' is-whole' : ''}`} title={allInput ? undefined : L('Ver tudo', 'See all')} onClick={() => setAllInput(!allInput)}>
            <span className="step__clamp">{step.input}</span>
          </code>
        )}
        {step.error && <span className="step__output">{step.error}</span>}
      </li>
    )
  // What it asked and what came back wait behind a click on the row: a count of rows or items is the
  // only result that reads at a glance, so it alone shows beside the name.
  const counted = countedOutput(step.output)
  const hidden = !!step.input || (!!step.output && !counted)
  const decision = view.decision
  const mark = decision
    ? decision.state === 'pending'
      ? L('esperando aprovação', 'waiting for approval')
      : decision.state === 'approved'
        ? decidedBy ? L(`aprovado por ${decidedBy}`, `approved by ${decidedBy}`) : approval?.decidedBy || approval ? L('aprovado por você', 'approved by you') : L('aprovado', 'approved')
        : decision.state === 'refused'
          ? decidedBy ? L(`recusado por ${decidedBy}`, `refused by ${decidedBy}`) : L('recusado', 'refused')
          : L('expirou sem decisão', 'expired with no decision')
    : undefined
  return (
    <li className={`step step--${view.status}${step.error || (more && hidden) || card ? ' step--why' : ''}`}>
      <span className="step__icon">
        {view.status === 'running' ? <span className="spinner" /> : <Icon name={view.status === 'done' ? 'check' : 'x'} size={12} />}
      </span>
      {hidden ? (
        <button type="button" className="step__label step__open" aria-expanded={more} title={more ? L('Esconder os detalhes', 'Hide the details') : L('Ver o que pediu e o que voltou', 'See what it asked and what came back')} onClick={() => setMore(!more)}>
          {view.label}
        </button>
      ) : (
        <span className="step__label">{view.label}</span>
      )}
      {step.note ? <span className="step__note">{step.note}</span> : view.tag && <code className="step__detail">{view.tag}</code>}
      {step.keys?.map((k) => (
        <span key={k} className="step__key" title={L('Chave do Cofre usada neste comando', 'Vault key used in this command')}>
          <Icon name="key" size={11} />
          {k}
        </span>
      ))}
      {account && (
        <span
          className="step__key step__account"
          title={
            !inBrowser
              ? L('Esta chamada rodou na conta da própria pessoa, não na do time', 'This call ran on the person’s own account, not the team’s')
              : step.account === you
                ? L('Rodou no seu perfil do navegador, não no do time', 'It ran in your profile of the browser, not the team’s')
                : L('Rodou no perfil da própria pessoa no navegador, não no do time', 'It ran in the person’s own profile of the browser, not the team’s')
          }
        >
          {account}
        </span>
      )}
      {view.unasked && (
        <span className="step__unasked" title={view.unasked === 'always' ? L('Mudou algo sem pedir: você marcou “sempre permitir” pra esta ação.', 'Changed something without asking: you set “always allow” for this action.') : L('Mudou algo sem pedir: a autonomia do agente deixa.', 'Changed something without asking: the agent’s autonomy allows it.')}>
          {L('sem pedir', 'no ask')}
        </span>
      )}
      {view.retried > 0 && (
        <span className="step__retried" title={L('A ferramenta deu erro e o agente acertou na tentativa seguinte.', 'The tool failed and the agent got it right on the next try.')}>
          {view.retried === 1 ? L('1 tentativa refeita', '1 retry') : L(`${view.retried} tentativas refeitas`, `${view.retried} retries`)}
        </span>
      )}
      {mark && (
        <button type="button" className={`step__decision is-${decision!.state}`} aria-expanded={card} disabled={!approval} title={decision!.outcome} onClick={() => setCard(!card)}>
          <Icon name="shield" size={11} />
          {mark}
          {approval?.decidedAt ? ` · ${time(approval.decidedAt)}` : ''}
        </button>
      )}
      {counted && <span className="step__count">{step.output}</span>}
      {more && step.input && (
        // What it asked (the SQL, the path): two lines, the whole of it on a click.
        <code className={`step__input${allInput ? ' is-whole' : ''}`} title={allInput ? undefined : L('Ver tudo', 'See all')} onClick={() => setAllInput(!allInput)}>
          <span className="step__clamp">{step.input}</span>
        </code>
      )}
      {more && step.output && !counted && <span className="step__output">→ {step.output}</span>}
      {step.error && (
        // Why it failed, in the tool's words: a few lines, the whole of it on a click.
        <span className={`step__error${whole ? ' is-whole' : ''}`} title={whole ? undefined : L('Ver tudo', 'See all')} onClick={() => setWhole(!whole)}>
          {step.error}
        </span>
      )}
      {card && approval && (
        <div className="step__card">
          <ApprovalCard approval={approval} />
        </div>
      )}
    </li>
  )
}

function ReceiptLine({ receipt }: { receipt: NonNullable<NonNullable<Message['run']>['receipt']> }): ReactNode {
  const model = useStore((s) => modelById(s, receipt.model))
  const [open, setOpen] = useState(false)
  const leve = useStore(isLeve) // the model and tokens are Completo's
  const total = countedTokens(receipt)
  if (leve) return null
  return (
    <div className="receipt">
      <button className="receipt__line" onClick={() => setOpen(!open)} title={L('Ver recibo', 'See receipt')}>
        {tokens(total)} tokens
      </button>
      {open && (
        <dl className="receipt__table">
          <dt>{L('Modelo', 'Model')}</dt>
          <dd>{model?.label ?? receipt.model}</dd>
          <dt>{L('Tempo', 'Time')}</dt>
          <dd>{duration(receipt.ms)}</dd>
          <dt>{L('Entrada', 'Input')}</dt>
          <dd>{tokens(receipt.inputTokens - receipt.cacheReadTokens)}</dd>
          <dt title={L('Ler do cache custa cerca de um décimo: conta 10% no limite.', 'Reading from cache costs about a tenth: it counts 10% toward the limit.')}>{L('Do cache (conta 10%)', 'From cache (counts 10%)')}</dt>
          <dd>{tokens(receipt.cacheReadTokens)}</dd>
          <dt>{L('Saída', 'Output')}</dt>
          <dd>{tokens(receipt.outputTokens)}</dd>
          <dt>{L('Motor', 'Engine')}</dt>
          <dd>{model ? ENGINES[model.engine].label : '—'}</dd>
          {receipt.apiCostUsd !== undefined && (
            <>
              <dt title={L('O que esse uso custaria na API. Na assinatura, não é cobrado.', 'What this usage would cost on the API. On a subscription, you aren’t billed.')}>{L('Equivalente na API', 'API equivalent')}</dt>
              <dd>{usd(receipt.apiCostUsd)}</dd>
            </>
          )}
        </dl>
      )}
    </div>
  )
}

const capital = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1)

// What the card leads with (issue #252, direction A): the action, and the one thing it lands on.
// Where the app can't name a target reliably it says only the action — the exact arguments are
// still below, so nothing is invented to fill the line.
function approvalFace(approval: Approval): { action: string; target?: string } {
  const s = (k: string): string => (typeof approval.args[k] === 'string' ? String(approval.args[k]) : typeof approval.args[k] === 'number' ? String(approval.args[k]) : '')
  if (approval.tool === ACCESS_REQUEST) {
    const rw = approval.args['nivel'] === 'read_write'
    return { action: rw ? L('Ler e escrever em', 'Read and write in') : L('Ler', 'Read'), target: approval.connectorName }
  }
  // A command it described ("Ler as assinaturas no Stripe"): the description is the action.
  if ((approval.connectorId === COMPUTADOR || approval.tool === 'node_bash') && s('description').trim()) return { action: capital(s('description').trim()) }
  if (approval.connectorId === COMPUTADOR) {
    const kinds = shellActions(s('command'))
    return { action: kinds.length ? capital(kinds.map(actionVerb).join(L(' e ', ' and '))) : L('Rodar um comando', 'Run a command') }
  }
  if (approval.tool === 'abrir_pr') return { action: L('Abrir um pull request em', 'Open a pull request in'), target: s('repo') || undefined }
  if (approval.connectorId === 'apps') {
    const app = s('app')
    if (s('texto')) return { action: L('Confirmar', 'Confirm'), target: `“${s('texto')}”${app ? ` ${L('no', 'in')} ${app}` : ''}` }
    if (s('tecla')) return { action: L('Apertar', 'Press'), target: `${s('tecla')}${app ? ` ${L('no', 'in')} ${app}` : ''}` }
    const alvo = s('alvo')
    return { action: L('Clicar em', 'Click'), target: `${alvo ? `“${alvo}”` : L('um ponto da tela', 'a spot on the screen')}${app ? ` ${L('no', 'in')} ${app}` : ''}` }
  }
  if (approval.connectorId === 'navegador') {
    // The page it lands on is part of what's being approved: the card has no other line that says it.
    const alvo = s('alvo')
    const page = s('url').replace(/^https?:\/\//, '').slice(0, 60)
    return { action: s('tecla') ? L('Apertar', 'Press') : L('Clicar em', 'Click'), target: `${alvo ? `“${alvo}”` : L('um ponto da tela', 'a spot on the screen')}${page ? ` ${L('em', 'on')} ${page}` : ''}` }
  }
  // A connector's own tool names the action; the first argument that names a thing is the target.
  const named = ['title', 'name', 'subject', 'repo', 'query', 'path', 'to'].map(s).find((v) => v.trim())
  return { action: capital(toolWords(approval.tool)), ...(named ? { target: `“${named}”` } : {}) }
}

// The quiet status row: what's waiting, and once it's over, the one thing the person wants to know
// without reading the prose above it. "Approved" is not "completed": the decision is stored the
// moment it's made and the call finishes later, so the two are said apart.
function approvalStatus(approval: Approval, mayDecide: boolean): { text: string; tone: 'wait' | 'ok' | 'error' | 'muted' } {
  // A request to connect an account is neither approved nor refused: the account connected, or not for now.
  if (isConnectRequest(approval) && approval.state === 'approved') return { text: L('Conta conectada', 'Account connected'), tone: 'ok' }
  if (isConnectRequest(approval) && approval.state === 'refused') return { text: L('Agora não', 'Not now'), tone: 'muted' }
  if (approval.state === 'pending') return { text: mayDecide ? L('Esperando você', 'Waiting for you') : L('Esperando aprovação', 'Waiting for approval'), tone: 'wait' }
  if (approval.state === 'refused') return { text: L('Recusado', 'Refused'), tone: 'error' }
  if (approval.state === 'expired') return { text: L('Expirado', 'Expired'), tone: 'muted' }
  // No result but an outcome: a grant, a key, an app's action the agent makes next, or a row from
  // before this field (whose failures only its outcome can tell). Without either, it's on its way.
  if (!approval.result && historyStatus(approval) === 'failed') return { text: L('Falhou', 'Failed'), tone: 'error' }
  if (!approval.result) return { text: approval.outcome ? L('Aprovado', 'Approved') : L('Aprovado · esperando o resultado', 'Approved · waiting for result'), tone: 'ok' }
  if (approval.result === 'done') return { text: L('Concluído', 'Completed'), tone: 'ok' }
  if (approval.result === 'error') return { text: L('Falhou', 'Failed'), tone: 'error' }
  return { text: L('Aprovado · não rodou', 'Approved · didn’t run'), tone: 'muted' }
}

export function ApprovalCard({ approval, compact }: { approval: Approval; compact?: boolean }): ReactNode {
  // A key or a login asked for (pedir_chave): pasted in its own card, never approved like a call.
  if (approval.connectorId === COFRE) return <KeyRequestCard approval={approval} {...(compact ? { compact } : {})} />
  // A person asked to connect their own account (pedir_conta): connected in its own card, never approved by hand.
  if (isConnectRequest(approval)) return <ConnectAccountCard approval={approval} {...(compact ? { compact } : {})} />
  return <CallApprovalCard approval={approval} {...(compact ? { compact } : {})} />
}

function CallApprovalCard({ approval, compact }: { approval: Approval; compact?: boolean }): ReactNode {
  const agent = useStore((s) => agentById(s, approval.agentId))
  const me = useStore((s) => s.me)
  // With a team: who asked, whose decision it is, and who decided; only who may decide gets buttons.
  const team = useStore(teamMode)
  const you = useStore((s) => s.you)
  const mayDecide = useStore((s) => canDecide(s, approval))
  const decider = useStore((s) => personById(s, agent?.owner))
  const requester = useStore((s) => personById(s, approval.requestedBy))
  const decidedBy = useStore((s) => (approval.decidedBy ? personName(s, approval.decidedBy) : me.name))
  // A call on a person's own account (a connector each person connects): theirs alone to decide, and never
  // allowed for good (the core ignores "always" there, so the card doesn't offer it).
  const accountOf = useStore((s) => (approval.account ? personById(s, approval.account) : undefined))
  // A click in a person's own profile of the agent's browser is theirs the same way, and says so about the profile.
  const inProfile = !!approval.account && approval.connectorId === 'navegador'
  const [refusing, setRefusing] = useState(false)
  const [reason, setReason] = useState('')
  // One decision at a time: the controls stay disabled until the core acknowledges it, and when it
  // doesn't, they come back with a line saying so instead of a card that looks decided.
  const [asking, setAsking] = useState(false)
  const [unconfirmed, setUnconfirmed] = useState(false)
  const decide = (how: 'approved' | 'refused', why?: string, always?: boolean): void => {
    if (asking) return
    setAsking(true)
    setUnconfirmed(false)
    void decideApproval(approval.id, how, why, always).then((acknowledged) => {
      setAsking(false)
      setUnconfirmed(!acknowledged)
    })
  }
  const summary = argSummary(approval.args)
  // A runner's call (Composio's): the actions it runs are what's being approved.
  const runner = isRunner(approval.tool)
  const actions = runner ? innerActions(approval.tool, approval.args) : undefined
  // What "always allow" covers there: each inner tool that asked, on its own (none for a raw request or code).
  const forGood = runner && !approval.account
    ? runnerRules(approval.connectorId, approval.tool, approval.args)
        ?.map(ruleTool)
        .map(({ tool, account }) => accountLabel(tool, account))
    : undefined
  // Hold to approve: CSS fills a 3px track in 1.5s (.is-holding) and this timer approves, so the
  // approval no longer depends on a transitionend that a re-render or a throttled window can drop.
  // Letting go drains the fill back and clears the timer. Space or Enter hold too.
  const [holding, setHolding] = useState(false)
  const startHold = (): void => setHolding(true)
  const cancelHold = (): void => setHolding(false)
  // Decided on another device mid-hold: the button is gone, so its release never comes.
  const pendingNow = approval.state === 'pending'
  useEffect(() => {
    if (!holding) return
    if (!pendingNow) return setHolding(false)
    const t = setTimeout(() => {
      setHolding(false)
      decide('approved')
    }, 1500)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [holding, pendingNow, approval.id])

  const decided = approval.state !== 'pending'
  // A command on the agent's computer: what it does, in words.
  const onComputer = approval.connectorId === COMPUTADOR
  // A command on a lent computer goes as one on this computer's: only its kind of action is ever allowed for good.
  const command = onComputer || approval.tool === 'node_bash'
  const kinds = command ? shellActions(String(approval.args['command'] ?? '')) : []
  // "Sempre permitir": a connector tool for good, or, for a command or a PR, that kind of action on the agent's page.
  const canAlways = !approval.account && approval.tool !== ACCESS_REQUEST && approval.tool !== 'abrir_pr' && approval.connectorId !== 'navegador' && approval.connectorId !== 'apps' && !runner && !neverAllowedForGood(approval.tool) && (!command || kinds.length > 0)
  const alwaysTitle = command
    ? L(`Daqui pra frente ${agent?.name ?? 'o agente'} faz sozinho: ${kinds.map((k) => kindLabel(k).toLowerCase()).join(', ')}. Dá pra mudar na página dele.`, `From now on ${agent?.name ?? 'the agent'} does it alone: ${kinds.map((k) => kindLabel(k).toLowerCase()).join(', ')}. You can change it on its page.`)
    : L(`Daqui pra frente ${agent?.name ?? 'o agente'} usa “${toolWords(approval.tool)}” no ${approval.connectorName} sem pedir, em qualquer chamada, mesmo depois de ler algo de fora. Dá pra tirar na página dele.`, `Allow ${agent?.name ?? 'the agent'} to use “${toolWords(approval.tool)}” in ${approval.connectorName} without approval on any call, even after reading external content. Revoke this on its page.`)
  const face = approvalFace(approval)
  const status = approvalStatus(approval, mayDecide)
  const idArg = typeof approval.args['id'] === 'string' || typeof approval.args['id'] === 'number' ? String(approval.args['id']) : ''
  // The same target without the quotation marks, with its id: "what exactly" in the metadata row.
  const targetMeta = [face.target?.replace(/[“”]/g, ''), idArg ? `ID ${idArg}` : ''].filter(Boolean).join(', ')
  const bound = [
    L('A aprovação cobre só esta chamada, com estes valores. Se mudar qualquer coisa, o agente pede de novo.', 'The approval covers only this call, with these values. If anything changes, the agent asks again.'),
    approval.state === 'pending' ? until(approval.expiresAt) : ''
  ].filter(Boolean).join(' ')

  return (
    <div className={`approval approval--${approval.state} ${status.tone === 'error' ? 'approval--error' : ''} ${approval.result === 'not_run' ? 'approval--not-run' : ''} ${compact ? 'approval--compact' : ''}`} data-approval={approval.id}>
      <div className="approval__head">
        <span className="approval__badge">
          <Icon name="shield" size={13} />
          {status.text}
        </span>
        {agent && <span className="approval__who">{agent.name}</span>}
        <span className="approval__grow" />
        {approval.highRisk && <span className="tag tag--danger">{L('alto risco', 'high risk')}</span>}
        {/* What every approval says the same way waits behind a "?": the card leads with this one's own. */}
        <span className="approval__help" tabIndex={0} role="note" aria-label={bound} title={bound}>
          ?
        </span>
      </div>
      {/* The heading is what Review focuses: it's where the decision starts. */}
      <h3 className="approval__title" tabIndex={-1}>
        {face.action}
        {face.target && (
          <>
            {' '}
            <strong>{face.target}</strong>
          </>
        )}
      </h3>
      {approval.why && <p className="approval__why">{approval.why}</p>}
      {approval.checked && <p className="approval__why">{approval.checked}</p>}
      {approval.sources?.length ? (
        <p className="approval__meta">
          <span>
            <span className="muted">{L('De onde tirou:', 'Where it got it:')}</span>{' '}
            {approval.sources.map((src, i) => (
              <span key={i}>
                {i > 0 && ', '}
                {src.link ? (
                  <button className="link" onClick={() => (/^https?:\/\//i.test(src.link!) ? openExternal(src.link!) : navigate({ kind: 'documents', doc: src.link }))}>
                    {src.name}
                  </button>
                ) : (
                  src.name
                )}
              </span>
            ))}
          </span>
        </p>
      ) : null}
      {(!onComputer || targetMeta) && (
        <p className="approval__meta">
          {!onComputer && (
            <span>
              <span className="muted">{L('Conector:', 'Connector:')}</span> {approval.connectorName}
            </span>
          )}
          {targetMeta && (
            <span>
              <span className="muted">{L('Alvo:', 'Target:')}</span> {targetMeta}
            </span>
          )}
        </p>
      )}
      {runner && (
        <div className="approval__args small">
          {actions ? (
            <>
              <p className="muted">{L(`${actions.length === 1 ? 'Ação' : `${actions.length} ações`} que esta chamada roda:`, `${actions.length === 1 ? 'The action' : `${actions.length} actions`} this call runs:`)}</p>
              {actions.map((a, i) => (
                <p key={i}>
                  <code>{accountLabel(actionLabel(a), a.kind === 'tool' ? a.account : undefined)}</code>
                </p>
              ))}
            </>
          ) : (
            <p>{L('Chamada fora do formato documentado: confira os detalhes exatos antes de aprovar.', 'A call outside the documented shape: check the exact details before approving.')}</p>
          )}
        </div>
      )}
      {(team || approval.account) && <ApprovalRoute approval={approval} agent={agent} requester={requester} decider={decider} you={you} {...(approval.account ? { account: accountOf?.name ?? L('outra pessoa', 'someone else') } : {})} />}
      {/* The title already says it all for an access request, an app or the browser. */}
      {onComputer && <pre className="approval__command">{String(approval.args['command'] ?? '')}</pre>}
      {approval.tool !== ACCESS_REQUEST && approval.connectorId !== 'apps' && approval.connectorId !== 'navegador' && !runner && !onComputer && summary.shown.length > 0 && (
        <div className="approval__args small">
          {summary.shown.map(([k, v], i) => (
            <p key={i}>
              <span className="muted">{k}:</span> {v}
            </p>
          ))}
          {summary.more && <p className="muted">{L('Tem mais nos detalhes exatos.', 'There’s more in the exact details.')}</p>}
        </div>
      )}
      {/* High risk: what is being approved shows in full, not behind a click. */}
      {(!onComputer || approval.highRisk) && (
        <Details label={L('Ver detalhes exatos', 'See exact details')} initiallyOpen={approval.highRisk && !decided}>
          <div className="approval__call">
            <code>
              {approval.connectorName} · {approval.tool}
            </code>
            <pre>{JSON.stringify(approval.args, null, 2)}</pre>
          </div>
        </Details>
      )}
      {/* Only whose it is to decide stays in words on the card: the rest is the "?" above. */}
      {approval.account === you && !decided && <p className="approval__bound">{L(`Nenhum admin nem o dono de ${agent?.name ?? 'o agente'} aprova no seu lugar.`, `No admin and not ${agent?.name ?? 'the agent'}’s owner approves in your place.`)}</p>}

      {decided ? (
        <div className="approval__decided">
          {approval.state === 'expired' ? L('Expirou sem decisão', 'Expired without a decision') : L(`${approval.state === 'approved' ? 'Aprovado' : 'Recusado'} por ${decidedBy}`, `${approval.state === 'approved' ? 'Approved' : 'Refused'} by ${decidedBy}`)}
          {approval.decidedAt ? ` · ${time(approval.decidedAt)}` : ''}
          {approval.reason ? ` · “${approval.reason}”` : ''}
          {approval.outcome ? ` · ${approval.outcome}` : ''}
        </div>
      ) : !mayDecide ? (
        <div className="approval__decided">
          {approval.account
            ? inProfile
              ? L(`É no perfil de ${accountOf?.name ?? 'outra pessoa'}: só ${accountOf?.name ?? 'essa pessoa'} decide.`, `It is in ${accountOf?.name ?? 'someone else'}’s profile: only ${accountOf?.name ?? 'that person'} decides.`)
              : L(`A conta é de ${accountOf?.name ?? 'outra pessoa'}: só ${accountOf?.name ?? 'essa pessoa'} decide.`, `The account is ${accountOf?.name ?? 'someone else'}’s: only ${accountOf?.name ?? 'that person'} decides.`)
            : approval.requestedBy === you
            ? L(`Você pediu. Esperando ${decider?.name ?? 'um admin'} decidir.`, `You asked. Waiting for ${decider?.name ?? 'an admin'} to decide.`)
            : L(`Esperando ${decider?.name ?? 'um admin'} decidir. Só ${decider ? `${decider.name} e os admins aprovam` : 'os admins aprovam'}.`, `Waiting for ${decider?.name ?? 'an admin'} to decide. Only ${decider ? `${decider.name} and the admins approve` : 'the admins approve'}.`)}
        </div>
      ) : refusing ? (
        <form
          className="approval__refuse"
          onSubmit={(e) => {
            e.preventDefault()
            decide('refused', reason.trim() || undefined)
          }}
        >
          <textarea
            autoFocus
            rows={2}
            value={reason}
            placeholder={L(`Por que não? ${agent?.name ?? 'O agente'} lê e ajusta o plano.`, `Why not? ${agent?.name ?? 'The agent'} reads it and adjusts the plan.`)}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="row">
            <button type="button" className="btn btn--ghost" disabled={asking} onClick={() => setRefusing(false)}>
              {L('Cancelar', 'Cancel')}
            </button>
            <button type="submit" className="btn btn--danger" disabled={asking}>
              {asking ? L('Enviando…', 'Submitting…') : L('Recusar', 'Refuse')}
            </button>
          </div>
          {unconfirmed && <span className="approval__unconfirmed">{L('Não deu pra confirmar a decisão. Tente de novo.', 'Couldn’t confirm the decision. Try again.')}</span>}
        </form>
      ) : (
        <div className="approval__actions">
          {approval.highRisk ? (
            // The hold can't depend on the pointer staying inside the button: taking capture makes
            // the browser fire pointerout/pointerleave on the button at once, and a cursor that drifts
            // off fires them too. Capture keeps the release, and pointercancel is the real interruption.
            <button
              className={`btn btn--primary btn--hold approval__approve ${holding ? 'is-holding' : ''}`}
              disabled={asking}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId)
                startHold()
              }}
              onPointerUp={cancelHold}
              onPointerCancel={cancelHold}
              onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && !e.repeat && (e.preventDefault(), startHold())}
              onKeyUp={(e) => (e.key === ' ' || e.key === 'Enter') && cancelHold()}
              onBlur={cancelHold}
            >
              {/* One label for both states: swapping it to "Hold…" shrank the button under the
                  cursor, and the 3px track along its bottom is the feedback anyway. */}
              <span>{asking ? L('Enviando…', 'Submitting…') : L('Segure pra aprovar · ação de alto risco', 'Hold to approve · high-risk action')}</span>
            </button>
          ) : (
            <>
              <button className="btn btn--primary approval__approve" disabled={asking} onClick={() => decide('approved')}>
                {asking ? L('Enviando…', 'Submitting…') : L('Aprovar', 'Approve')}
              </button>
              <button className="btn approval__refuse-btn" disabled={asking} onClick={() => setRefusing(true)}>
                {L('Recusar', 'Refuse')}
              </button>
              {(canAlways || forGood) && <span className="approval__grow" />}
              {canAlways && (
                <button className="btn approval__allow" disabled={asking} title={alwaysTitle} onClick={() => decide('approved', undefined, true)}>
                  <span className="approval__allow-label">{L('Aprovar e sempre permitir', 'Approve and always allow')}</span>
                </button>
              )}
              {forGood && (
                <button
                  className="btn approval__allow"
                  disabled={asking}
                  title={L(
                    `Daqui pra frente ${agent?.name ?? 'o agente'} roda ${forGood.join(', ')} pelo ${approval.connectorName} sem pedir, em qualquer chamada, mesmo depois de ler algo de fora. As outras ações continuam pedindo. Dá pra tirar na página dele.`,
                    `Allow ${agent?.name ?? 'the agent'} to run ${forGood.join(', ')} through ${approval.connectorName} without approval on any call, even after reading external content. Other actions still require approval. Revoke this on its page.`
                  )}
                  onClick={() => decide('approved', undefined, true)}
                >
                  <span className="approval__allow-label">{L(`Aprovar e sempre permitir ${forGood.join(', ')}`, `Approve and always allow ${forGood.join(', ')}`)}</span>
                </button>
              )}
            </>
          )}
          {approval.highRisk && (
            <button className="btn approval__refuse-btn" disabled={asking} onClick={() => setRefusing(true)}>
              {L('Recusar', 'Refuse')}
            </button>
          )}
          {unconfirmed && <span className="approval__unconfirmed">{L('Não deu pra confirmar a decisão. Tente de novo.', 'Couldn’t confirm the decision. Try again.')}</span>}
        </div>
      )}
    </div>
  )
}

// "Ana Souza" → "ana" (or "anasouza" when another Ana is here): how the core finds a person by @.
const fold = (t: string): string => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
export function peopleHandles(people: Person[]): { person: Person; handle: string }[] {
  const words = people.map((p) => fold(p.name).split(/\s+/).map((w) => w.replace(/[^a-z0-9_-]/g, '')).filter(Boolean))
  return people.map((person, i) => {
    const first = words[i]![0] ?? ''
    const shared = words.filter((w) => w[0] === first).length > 1
    return { person, handle: shared ? words[i]!.join('') : first }
  })
}

// Whose request it is and whose decision: "Pedido do Bruno · Vai pro Edu, dono do Leo", or a routine's.
// On a person's own account (`account`: their name), it goes to no one else: "A conta é sua: só você decide".
// A click in their own profile of the agent's browser says the same of the profile.
function ApprovalRoute({ approval, agent, requester, decider, you, account }: { approval: Approval; agent?: Agent; requester?: Person; decider?: Person; you: string; account?: string }): ReactNode {
  const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1)
  const asked = approval.behalf ? cap(approval.behalf) : requester ? (requester.id === you ? L('Pedido seu', 'Your request') : L(`Pedido de ${requester.name}`, `Asked by ${requester.name}`)) : undefined
  const goes = approval.account
    ? approval.connectorId === 'navegador'
      ? approval.account === you ? L('É no seu perfil do navegador: só você decide', 'It is in your profile of the browser: only you decide') : L(`É no perfil de ${account}: só ${account} decide`, `It is in ${account}’s profile: only ${account} decides`)
      : approval.account === you ? L('A conta é sua: só você decide', 'The account is yours: only you decide') : L(`A conta é de ${account}: só ${account} decide`, `The account is ${account}’s: only ${account} decides`)
    : decider ? (decider.id === you ? L(`Vai pra você, dono de ${agent?.name ?? 'o agente'}`, `Goes to you, ${agent?.name ?? 'the agent'}'s owner`) : L(`Vai pra ${decider.name}, dono de ${agent?.name ?? 'o agente'}`, `Goes to ${decider.name}, ${agent?.name ?? 'the agent'}'s owner`)) : L('Vai pros admins', 'Goes to the admins')
  return (
    <div className="approval__route">
      {asked && <span className="tag">{asked}</span>}
      <span className="tag">{goes}</span>
    </div>
  )
}

// The paste rule lives with the attachments now; the composer's tests still reach it from here.
export { pastedFiles }

// One draft per conversation (and per thread), kept while the app runs: leaving a
// channel doesn't lose the message you were typing.
const drafts = new Map<string, { text: string; images: Attached[] }>()
// On a server the page reloads to reconnect (src/server's bridge): the texts are kept in this
// tab for that moment, and come back once. Images aren't: attach them again.
const RELOAD_KEY = 'tucano-drafts'
try {
  const kept = JSON.parse(sessionStorage.getItem(RELOAD_KEY) ?? '{}') as Record<string, string>
  for (const [k, text] of Object.entries(kept)) if (typeof text === 'string' && text.trim()) drafts.set(k, { text, images: [] })
  sessionStorage.removeItem(RELOAD_KEY)
} catch {}
// What a conversation's field starts with next time it opens (the introduction leaves the first message there, unsent).
export const setComposerDraft = (key: string, text: string): void => void drafts.set(key, { text, images: [] })
export const composerDraft = (key: string): string => drafts.get(key)?.text ?? ''
const keepForReload = (current?: { key: string; text: string }): void => {
  const texts: Record<string, string> = {}
  for (const [k, d] of drafts) if (d.text.trim()) texts[k] = d.text
  if (current?.text.trim()) texts[current.key] = current.text
  try {
    sessionStorage.setItem(RELOAD_KEY, JSON.stringify(texts))
  } catch {}
}

type DictationState = 'idle' | 'starting' | 'recording' | 'transcribing'
type DictationControls = { press: () => void; release: () => void; stop: () => void; cancel: () => void; startedAt: () => number }

const NOT_READY = (): string => L('Para ditar, clique no microfone e ative o ditado.', 'To dictate, click the microphone and turn dictation on.')
const SHORT_MS = 300
const HOLD_MS = 400 // held at least this long, letting go ends it (push to talk); a click starts it, the next one ends it

// Click to record, click again to transcribe (or hold and let go). The text goes to the field to be reviewed, never sent:
// dictation gets names wrong, and a message sets an agent working.
export function useDictation(insert: (text: string) => void, setNote: (note: string) => void, conversationId: string): [DictationState, DictationControls] {
  const [state, setState] = useState<DictationState>('idle')
  const rec = useRef<Recording | null>(null)
  const startedAt = useRef(0)
  const job = useRef<string | null>(null)
  const released = useRef(false)
  const attempt = useRef(0) // a microphone that opens after this one was given up on gets closed
  const platform = useStore((s) => s.platform)

  const cancel = (): void => {
    released.current = true
    rec.current?.cancel()
    rec.current = null
    if (job.current) void cancelTranscribe(job.current)
    job.current = null
    setState('idle')
  }

  const stop = (): void => {
    released.current = true
    const r = rec.current
    if (!r) return
    rec.current = null
    if (Date.now() - startedAt.current < SHORT_MS) {
      r.cancel()
      setState('idle')
      setNote(L('Curto demais: clique, fale e clique de novo.', 'Too short: click, speak, and click again.'))
      return
    }
    setState('transcribing')
    const id = crypto.randomUUID()
    job.current = id
    void r
      .stop()
      .then((audio) => transcribe(id, audio))
      .then(
        (said) => {
          if (job.current !== id) return
          if (said) insert(said)
          else setNote(L('Não ouvi nada nessa gravação.', "I didn't hear anything in that recording."))
        },
        (e: unknown) => {
          if (job.current !== id) return
          if (e instanceof NoSound)
            setNote(
              platform === 'mac'
                ? L('Não chegou som do microfone. Confira qual está em uso em Ajustes do Sistema › Som.', 'No sound came from the microphone. Check which one is in use in System Settings › Sound.')
                : L('Não chegou som do microfone. Confira qual está em uso nas configurações de som do sistema.', 'No sound came from the microphone. Check which one is in use in the system’s sound settings.')
            )
          else setNote(e instanceof Error ? e.message.replace(/^Error invoking.*?: /, '') : String(e))
        }
      )
      .finally(() => {
        if (job.current !== id) return
        job.current = null
        setState('idle')
      })
  }

  const start = (): void => {
    if (state !== 'idle') return
    released.current = false
    const mine = ++attempt.current
    setNote('')
    setState('starting')
    void voiceStatus()
      .then((status) => {
        if (!status.ready) throw new Error(NOT_READY())
        return record()
      })
      .then(
        (r) => {
          if (mine !== attempt.current) return r.cancel()
          // Let go while the microphone was still opening: nothing to record.
          if (released.current) {
            r.cancel()
            setState('idle')
            return
          }
          rec.current = r
          startedAt.current = Date.now()
          setState('recording')
        },
        (e: unknown) => {
          if (mine !== attempt.current) return
          setState('idle')
          const name = e instanceof Error ? e.name : ''
          setNote(
            name === 'NotAllowedError'
              ? platform === 'mac'
                ? L('O microfone está bloqueado. Libere o Tucano em Ajustes do Sistema › Privacidade e Segurança › Microfone.', 'The microphone is blocked. Allow Tucano in System Settings › Privacy & Security › Microphone.')
                : L('O microfone está bloqueado. Libere o Tucano nas configurações de privacidade do sistema.', 'The microphone is blocked. Allow Tucano in the system’s privacy settings.')
            : name === 'NotFoundError' ? L('Não encontrei um microfone.', "I couldn't find a microphone.")
            : e instanceof Error ? e.message.replace(/^Error invoking.*?: /, '') : String(e)
          )
        }
      )
  }

  useEffect(() => cancel, [conversationId]) // leaving the conversation drops what's going on

  // The key can be let go anywhere, and no event reaches the field after the window loses focus.
  // A press starts it, or ends one going on. Let go after holding it a while ends it too.
  const pressedAt = useRef(0)
  const toggled = useRef(false) // this press ended a recording: its release does nothing
  const press = (): void => {
    if (state === 'recording' || state === 'starting') return (toggled.current = true), stop()
    if (state !== 'idle') return
    toggled.current = false
    pressedAt.current = Date.now()
    start()
  }
  const release = (): void => {
    if (toggled.current || !pressedAt.current) return
    const held = Date.now() - pressedAt.current
    pressedAt.current = 0
    if (held >= HOLD_MS) stop()
  }

  const listening = state === 'starting' || state === 'recording'
  useEffect(() => {
    if (!listening) return
    // the key can be let go anywhere; Esc drops it from anywhere
    const up = (e: KeyboardEvent): void => {
      if (e.code === 'Space') release()
    }
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') cancel()
    }
    // held when the window lost focus: no release will come, so that's the end of it
    const blur = (): void => {
      if (pressedAt.current && Date.now() - pressedAt.current >= HOLD_MS) release()
    }
    document.addEventListener('keyup', up)
    document.addEventListener('keydown', esc)
    window.addEventListener('blur', blur)
    return () => {
      document.removeEventListener('keyup', up)
      document.removeEventListener('keydown', esc)
      window.removeEventListener('blur', blur)
    }
  }, [listening])

  return [state, { press, release, stop, cancel, startedAt: () => startedAt.current }]
}

// `clock={false}`: where the button sits inside a field, the time goes elsewhere (the decisions card's footer).
export function VoiceButton({ controls, state, clock = true }: { controls: DictationControls; state: DictationState; clock?: boolean }): ReactNode {
  const platform = useStore((s) => s.platform)
  const hidden = useStore((s) => !!s.settings.voice?.hidden)
  const status = useVoice()
  const [open, setOpen] = useState(false)
  // Once it's turned on from the balloon, the balloon says how to use it, then gets out of the way.
  if (!canRecord() || hidden || !status) return null // no secure context, or the person hid it
  if (!status.ready)
    return (
      <span className="voice-wrap">
        <button
          className={`icon-btn voice-btn is-off ${status.downloading ? 'is-loading' : ''}`}
          aria-label={L('Ditar mensagens', 'Dictate messages')}
          aria-expanded={open}
          title={status.downloading ? L('Baixando o modelo de voz…', 'Downloading the voice model…') : L('Ditar mensagens: ativar', 'Dictate messages: turn on')}
          onClick={() => setOpen(!open)}
        >
          <Icon name="mic" size={15} />
        </button>
        {open && <VoicePopover status={status} onClose={() => setOpen(false)} />}
      </span>
    )
  if (open)
    return (
      <span className="voice-wrap">
        <button className="icon-btn voice-btn" aria-label={L('Ditar mensagens', 'Dictate messages')} onClick={() => setOpen(false)}>
          <Icon name="mic" size={15} />
        </button>
        <VoicePopover status={status} onClose={() => setOpen(false)} />
      </span>
    )
  if (state === 'transcribing')
    return (
      <button className="btn btn--xs" title={L('Cancelar', 'Cancel')} onClick={controls.cancel}>
        {L('Transcrevendo…', 'Transcribing…')} <Icon name="x" size={11} />
      </button>
    )
  const on = state === 'recording'
  return (
    <span className="voice-wrap">
      <button
        className={`icon-btn voice-btn ${on ? 'is-recording' : ''}`}
        aria-label={on ? L('Terminar e transcrever', 'Finish and transcribe') : L('Falar', 'Speak')}
        aria-pressed={on}
        title={on ? L('Clique para terminar (Esc cancela)', 'Click to finish (Esc cancels)') : L(`Clique para falar, e de novo para terminar (${platform === 'mac' ? '⌥' : 'Ctrl+'}Espaço)`, `Click to speak, and again to finish (${platform === 'mac' ? '⌥' : 'Ctrl+'}Space)`)}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          controls.press()
        }}
        onPointerUp={controls.release}
        onPointerCancel={controls.cancel}
        onContextMenu={(e) => e.preventDefault()}
      >
        <Icon name="mic" size={15} />
      </button>
      {on && clock && <RecordingClock since={controls.startedAt()} />}
    </span>
  )
}

// While it records: for how long, and how to end it.
export function RecordingClock({ since }: { since: number }): ReactNode {
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 500)
    return () => clearInterval(t)
  }, [])
  const s = Math.max(0, Math.floor((Date.now() - since) / 1000))
  return (
    <span className="voice-clock" aria-live="off">
      <i />
      {Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}
      <span className="muted"> · {L('clique para terminar', 'click to finish')}</span>
    </span>
  )
}

// The field sizes itself to its text where CSS can (styles.css: field-sizing).
const FIELD_SIZING = typeof CSS !== 'undefined' && CSS.supports('field-sizing', 'content')
const TYPE = ['font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'word-spacing', 'tab-size', 'text-transform', 'text-indent', 'padding']

// `threadId`: it answers in the thread that message started, not in the conversation.
// `tools`: a screen's own control in the bar (the Tuca's model, on his builder screen), in place of the hint.
// notice: one quiet line tucked above the field (a computer its agent uses is off).
// plain: Leve's field, one line with the send button at its end: no work drawer and no hint under it.
export function Composer({ conversationId, threadId, members, placeholder, tools, notice, onJump, plain = false }: { conversationId: string; threadId?: string; members: Agent[]; placeholder: string; tools?: ReactNode; notice?: ReactNode; onJump?: (messageId: string, threadId?: string) => void; plain?: boolean }): ReactNode {
  const key = threadId ?? conversationId // the draft's
  // The field starts with the conversation's draft, not empty: StrictMode (in dev) unmounts
  // and mounts again at once, and saving an empty first render would wipe the draft.
  const [text, setText] = useState(() => drafts.get(key)?.text ?? '')
  const [mention, setMention] = useState<{ query: string; start: number } | null>(null)
  const [active, setActive] = useState(0)
  const ref = useRef<HTMLTextAreaElement>(null)
  const focusField = useCallback((): void => void (touchScreen() || ref.current?.focus()), [])
  const { items: images, setItems: setImages, note, setNote, add: addFiles } = useAttachments(focusField, setText, drafts.get(key)?.images)
  const mirror = useRef<HTMLDivElement>(null)
  const platform = useStore((s) => s.platform)
  const agents = useStore((s) => s.agents)
  const allAgents = useStore((s) => s.agents.filter(isTeam))
  const isDm = useStore((s) => s.conversations.find((c) => c.id === conversationId)?.kind === 'dm')
  // A closed channel or a conversation between two people: only its people can be called there.
  const readers = useStore((s) => s.conversations.find((c) => c.id === conversationId)?.people?.map((p) => p.id).join(' '))
  const team = useStore(teamMode)
  const people = useStore((s) => s.people)
  const calledOnly = useStore(mentionsOnly) && !isDm
  const pair = useStore((s) => !!s.conversations.find((c) => c.id === conversationId)?.pair)
  const you = useStore((s) => s.you)
  // Replies at work and questions asked here: in this thread, or outside threads. Ids, not the
  // messages, so a reply's steps don't redraw the field.
  const working = useStore((s) => workingIds(s, conversationId, threadId))
  // Requests still waiting on me in this conversation (or thread), oldest first: what the reminder
  // over the field counts, and where Review goes back to.
  const waiting = useStore((s) => approvalsIn(s, conversationId, threadId))
  // With a team, only a question my message would answer (mine, or one I may answer) asks me here.
  // The message itself, not just the name: the strip above the field needs what was asked.
  const mayAnswer = (s: State, q: Message): boolean => !(teamMode(s) && q.run?.askedTo && !s.inbox.questions.some((x) => x.id === q.id && x.confirm !== 'pending'))
  const asked = useStore((s) => {
    const q = askerIn(s, conversationId, threadId)
    return q && mayAnswer(s, q) ? q : undefined
  })
  const askerId = asked?.author.kind === 'agent' ? asked.author.id : undefined
  const asker = useStore((s) => (askerId ? agentById(s, askerId)?.name : undefined))
  // In the channel, a question left in one of its threads (but not in the thread already open beside
  // it, which shows its own): the oldest one, and how many there are. Only the strip points at it;
  // what's typed here still goes to the channel.
  const inThreads = useStore((s) => {
    if (threadId) return undefined
    const open = s.panel?.kind === 'thread' ? s.panel.id : undefined
    const qs = threadAsksIn(s, conversationId).filter((q) => q.threadId !== open && mayAnswer(s, q))
    const first = qs[0]
    return first ? { q: first, n: qs.length } : undefined
  })
  const threadAsker = useStore((s) => (inThreads?.q.author.kind === 'agent' ? agentById(s, inThreads.q.author.id)?.name : undefined))
  const strip = asked ? { q: asked, who: asker, n: 1 } : inThreads && { q: inThreads.q, who: threadAsker, n: inThreads.n }

  // What's typed but not sent, per conversation, so leaving a channel and coming
  // back keeps it (like a draft). In memory: closing the app drops the drafts.
  const live = useRef({ text, images })
  live.current = { text, images }
  useEffect(() => {
    const save = (): void => keepForReload({ key, text: live.current.text })
    window.addEventListener('tucano:reloading', save)
    return () => window.removeEventListener('tucano:reloading', save)
  }, [key])
  // Opened: the agent that answers here gets its process up while the person reads.
  useEffect(() => typing(conversationId, threadId, true), [conversationId, threadId])
  // A picture right-clicked in a reply, "copy to prompt": it lands here as if it had been dropped,
  // and the draft keeps it from then on.
  useEffect(
    () =>
      onComposerImages(key, (arrived) => {
        setImages((cur) => {
          // Pictures only, and the ceiling is the pictures': a document already in the field keeps its place.
          const all = [...cur, ...(arrived as Attached[])]
          const pics = all.filter((a) => !isFile(a))
          if (pics.length > MAX_IMAGES_PER_MESSAGE) setNote(L(`Até ${MAX_IMAGES_PER_MESSAGE} imagens por mensagem.`, `Up to ${MAX_IMAGES_PER_MESSAGE} images per message.`))
          const room = [...pics.slice(0, MAX_IMAGES_PER_MESSAGE), ...all.filter(isFile)]
          drafts.set(key, { text: live.current.text, images: room })
          return room
        })
        ref.current?.focus()
      }),
    [key]
  )
  useEffect(() => {
    const draft = drafts.get(key)
    setText(draft?.text ?? '')
    setImages(draft?.images ?? [])
    setNote('')
    if (!touchScreen()) ref.current?.focus()
    return () => {
      const { text, images } = live.current
      if (text.trim() || images.length) drafts.set(key, { text, images })
      else drafts.delete(key)
    }
  }, [key])

  // A file dropped anywhere in the window comes here (and never opens in place of the app).
  // With a thread open there are two fields: a drop on the thread goes to its own.
  const inThread = !!threadId
  const dragging = useFileDrop(
    (e) => !!(e.target instanceof Element && e.target.closest('.side-panel--thread')) === inThread,
    (files) => void addFiles(files)
  )

  // The field grows with its text, up to a point. With CSS field-sizing (Electron has it) that takes no
  // measuring on each key; elsewhere (a browser, on a server) the height is set from the text.
  const fit = (): void => {
    const el = ref.current
    if (!el || FIELD_SIZING) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`
  }
  useLayoutEffect(fit, [text])
  // The copy follows the field's size as it changes (a new line, a narrower window), and takes its
  // type again only when the width changes (a phone's breakpoint): not on every key.
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let width = -1
    const watch = new ResizeObserver(() => {
      if (el.clientWidth !== width) {
        width = el.clientWidth
        fit()
        copyType()
      }
      followField()
    })
    watch.observe(el)
    return () => watch.disconnect()
  }, [])

  // The text shows from a copy behind the field, where an agent's @handle wears its color; the field
  // on top keeps the caret and the selection. The copy takes the field's type as computed (a phone
  // gets 16 px, and a field doesn't inherit letter spacing), its width (a scrollbar takes some) and
  // its size and its scroll, so both break the lines in the same places and scroll as far.
  const copyType = (): void => {
    const el = ref.current
    const m = mirror.current
    if (!el || !m) return
    const field = getComputedStyle(el)
    for (const p of TYPE) m.style.setProperty(p, field.getPropertyValue(p))
  }
  const followField = (): void => {
    const el = ref.current
    const m = mirror.current
    if (!el || !m) return
    m.style.width = `${el.clientWidth}px`
    m.style.height = `${el.clientHeight}px`
    m.scrollTop = el.scrollTop
  }
  const painted = splitMentions(text).map((p, i) => {
    const a = 'handle' in p ? agents.find((x) => x.handle.toLowerCase() === p.handle.toLowerCase()) : undefined
    return a ? (
      <mark key={i} className={`c-${a.color}`} style={ownColor(a)}>
        {p.text}
      </mark>
    ) : (
      p.text
    )
  })

  const agentOptions = mention
    ? members.filter((a) => a.handle.startsWith(mention.query.toLowerCase()) || a.name.toLowerCase().startsWith(mention.query.toLowerCase()))
    : []
  // With a team, the people too (not in a DM: no one else reads it), by the handle the core knows them by.
  const personOptions = mention && !isDm && team ? peopleHandles(people).filter((x) => x.person.id !== you && (readers === undefined || readers.split(' ').includes(x.person.id)) && x.handle.startsWith(fold(mention.query))) : []
  const options: { key: string; handle: string; agent?: Agent; person?: Person }[] = [...agentOptions.map((a) => ({ key: a.id, handle: a.handle, agent: a })), ...personOptions.map((x) => ({ key: x.person.id, handle: x.handle, person: x.person }))]
  const outsiders = mention ? allAgents.filter((a) => !members.includes(a) && a.handle.startsWith(mention.query.toLowerCase())) : []

  const updateMention = (value: string, caret: number): void => {
    const before = value.slice(0, caret)
    const m = /(^|\s)@([a-z0-9_-]*)$/i.exec(before)
    if (m) {
      setMention({ query: m[2] ?? '', start: caret - (m[2]?.length ?? 0) - 1 })
      setActive(0)
    } else setMention(null)
  }

  const pick = (a: { handle: string }): void => {
    if (!mention) return
    const caret = ref.current?.selectionStart ?? text.length
    const next = `${text.slice(0, mention.start)}@${a.handle} ${text.slice(caret)}`
    setText(next)
    setMention(null)
    requestAnimationFrame(() => {
      const pos = mention.start + a.handle.length + 2
      ref.current?.setSelectionRange(pos, pos)
      ref.current?.focus()
    })
  }

  const insert = (said: string): void => {
    const el = ref.current
    const start = el?.selectionStart ?? text.length
    const end = el?.selectionEnd ?? start
    setText((cur) => {
      const before = cur.slice(0, start)
      const glue = before && !/\s$/.test(before) ? ' ' : ''
      return `${before}${glue}${said}${cur.slice(end)}`
    })
    if (!touchScreen()) el?.focus()
  }
  const [voice, voiceControls] = useDictation(insert, setNote, key)

  // A prompt starts its own reply beside what runs here, up to the replies at once the workspace allows;
  // past them it waits its turn (see `send` in src/core/runs.ts). A running reply is steered from its own pill.
  const submit = (): void => {
    if (!text.trim() && images.length === 0) return
    const { images: pics, files } = uploadsOf(images)
    sendMessage(conversationId, text, pics, threadId, files)
    drafts.delete(key)
    live.current = { text: '', images: [] } // gone with the message, even if the field goes before it draws again
    setText('')
    setImages([])
    setNote('')
    setMention(null)
  }

  // Review goes back to the oldest request, in this conversation, and puts the cursor's focus on the
  // card's heading — only for the person who asked for it, never on arrival.
  const review = (approval: Approval): void => {
    const cardOf = (): HTMLElement | null => document.querySelector<HTMLElement>(`[data-approval="${CSS.escape(approval.id)}"]`)
    const go = (): void => {
      const card = cardOf()
      if (!card) return
      card.scrollIntoView({ block: 'center', behavior: 'smooth' })
      card.querySelector<HTMLElement>('.approval__title')?.focus({ preventScroll: true })
    }
    if (cardOf()) return go()
    // Further back than what's loaded: the conversation opens on that message and loads the way back.
    navigate({ kind: 'conversation', id: approval.conversationId, message: approval.messageId })
    setTimeout(go, 400)
  }

  return (
    <div className="composer-wrap">
      {/* The work this conversation is carrying, attached to the field it belongs to. A thread has
          no drawer of its own: what runs inside one is a row of its conversation's. */}
      {!threadId && !plain && (
        <WorkDrawer
          key={conversationId}
          conversationId={conversationId}
          {...(onJump ? { onJump } : {})}
          onThread={(rootId) => openThread(rootId)}
        />
      )}
      {waiting.length > 0 && !plain && (
        <div className="approval-reminder">
          <Icon name="shield" size={13} />
          <span>{waiting.length === 1 ? L('1 aprovação espera a sua decisão', '1 approval needs your decision') : L(`${waiting.length} aprovações esperam a sua decisão`, `${waiting.length} approvals need your decision`)}</span>
          <button className="link" onClick={() => review(waiting[0]!)}>
            {L('Ver', 'Review')}
          </button>
        </div>
      )}
      {dragging && !inThread && <DropOverlay who={L('Os agentes veem o conteúdo junto com a mensagem.', 'Agents see the content along with the message.')} />}
      {mention && (options.length > 0 || outsiders.length > 0) && (
        <div className="mention-menu" role="listbox">
          {options.map((o, i) => (
            <button
              key={o.key}
              className={`mention-menu__item ${i === active ? 'is-active' : ''}`}
              onMouseDown={(e) => {
                e.preventDefault()
                pick(o)
              }}
            >
              {o.agent ? <AgentAvatar agent={o.agent} size={20} /> : <MeAvatar initials={initials(o.person!.name)} picture={o.person!.picture} size={20} />}
              <strong>{o.agent?.name ?? o.person!.name}</strong>
              <span className="muted">@{o.handle}</span>
              <span className="mention-menu__role">{o.agent ? o.agent.role : o.person!.about || L('pessoa', 'person')}</span>
            </button>
          ))}
          {outsiders.length > 0 && (
            <>
              <div className={`mention-menu__hint ${options.length > 0 ? 'has-divider' : ''}`}>
                {isDm
                  ? L(`Só ${members[0]?.name ?? 'o agente'} responde aqui; mencioná-los não chama ninguém.`, `Only ${members[0]?.name ?? 'the agent'} replies here; mentioning these won’t call them.`)
                  : L('Fora deste canal', 'Not in this channel')}
              </div>
              <div className="mention-menu__outsiders">
                {outsiders.map((a) => (
                  <div key={a.id} className="mention-menu__outsider">
                    <AgentAvatar agent={a} size={20} />
                    <span className="mention-menu__who">
                      <strong>{a.name}</strong> <span className="muted">@{a.handle}</span>
                    </span>
                    <button className="link" onMouseDown={(e) => e.preventDefault()} onClick={() => void openDm(a.id)}>
                      {L('Abrir DM', 'Open DM')}
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
      {notice}
      {/* Only where it can take you to the card: the intro's short chats have it in plain sight. */}
      {strip && onJump && <AskStrip asked={strip.q} who={strip.who} inThread={!asked} more={strip.n - 1} onOpen={() => onJump(strip.q.id, strip.q.threadId)} />}
      <div className={`composer ${plain ? 'composer--plain' : ''}`}>
        <AttachedList items={images} onRemove={(i) => setImages(images.filter((_, j) => j !== i))} />
        <div className="composer__field">
          <div ref={mirror} className="composer__mirror" aria-hidden>
            {painted}
            {'\n'}
          </div>
          <textarea
            ref={ref}
            rows={1}
            onScroll={followField}
            value={text}
            placeholder={asker ? L(`Responder a ${asker}`, `Reply to ${asker}`) : placeholder}
            onChange={(e) => {
              setText(e.target.value)
              updateMention(e.target.value, e.target.selectionStart)
              if (e.target.value.trim()) typing(conversationId, threadId)
            }}
            onPaste={(e) => {
              const files = pastedFiles([...e.clipboardData.files], e.clipboardData.getData('text/plain'), true)
              if (!files.length) return
              e.preventDefault()
              void addFiles(files)
            }}
            onKeyDown={(e) => {
              if (e.code === 'Space' && (platform === 'mac' ? e.altKey : e.ctrlKey) && canRecord()) {
                e.preventDefault()
                if (!e.repeat) voiceControls.press()
                return
              }
              if (e.key === 'Escape' && voice !== 'idle') return voiceControls.cancel()
              if (mention && options.length > 0) {
                if (e.key === 'ArrowDown') return (e.preventDefault(), setActive((active + 1) % options.length))
                if (e.key === 'ArrowUp') return (e.preventDefault(), setActive((active - 1 + options.length) % options.length))
                if (e.key === 'Enter' || e.key === 'Tab') return (e.preventDefault(), pick(options[active]!))
                if (e.key === 'Escape') return setMention(null)
              }
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                submit()
              }
            }}
          />
        </div>
        <div className="composer__bar">
          <VoiceButton controls={voiceControls} state={voice} />
          <AttachButton add={(files) => void addFiles(files)} />
          {tools}
          <span className={`composer__hint ${note ? 'composer__hint--warn' : ''}`}>
            {note || (plain || tools ? '' : members[0]?.kind === 'tuca' ? L('O Tuca passa pra quem do time faz', 'Tuca passes it to whoever on the team does it') : threadId ? L('Fica nesta thread · @ chama alguém', 'Stays in this thread · @ calls someone') : isDm ? L(`${members[0]?.name ?? 'O agente'} sempre responde aqui`, `${members[0]?.name ?? 'The agent'} always replies here`) : calledOnly ? (pair ? L('Um agente só responde se você marcar com @', 'An agent replies only when you @ it') : L('Um agente só responde se você marcar com @ · a resposta vem numa thread', 'An agent replies only when you @ it · the reply comes in a thread')) : L('Quem estiver no canal responde · pra chamar alguém, use @', 'Whoever is in the channel replies · to call on someone, use @'))}
          </span>
          {working.length > 0 ? (
            <button className="btn btn--sm" onClick={() => working.forEach((id) => stopRun(id))}>
              <Icon name="stop" size={12} /> {L('Parar', 'Stop')}
            </button>
          ) : null}
          <button className="btn btn--primary btn--sm btn--icon composer__send" disabled={!text.trim() && images.length === 0} onClick={() => submit()} title={L('Enviar (Enter)', 'Send (Enter)')}>
            <Icon name={plain ? 'up' : 'send'} size={plain ? 16 : 14} />
          </button>
        </div>
      </div>
    </div>
  )
}
