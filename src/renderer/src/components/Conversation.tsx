import { useVisibleClock as useNow, useVisibleDay } from '../visible-clock'
import { useVirtualRows } from '../virtual-rows'
import { dayStarts } from '../day-dividers'
import { DayDivider } from './DayDivider'
import { readingPosition, rememberReading } from '../session'
import { captureThoughtLine, restoreThoughtLine, type ThoughtLine } from '../thought-reading'
import { L, lang, locale } from '../../../shared/lang'
import { overMonthlyLimit } from '../../../shared/limits'
import { sectorName } from '../../../shared/org'
import { actionLabel, innerActions, isRunner } from '../../../shared/composio'
import { alwaysRules, captchaAsked, whatsappAlways } from '../../../shared/always'
import { ruleTool, runnerRules } from '../../../shared/classify'
import { kindLabel, actionVerb, COMPUTADOR, shellActions, takenAway, toolActions } from '../../../shared/actions'
import { Fragment, isValidElement, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type DragEvent, type ReactNode, type RefObject } from 'react'
import { StreamingMarkdown } from './StreamingMarkdown'
import Markdown, { type ExtraProps } from 'react-markdown'
import { StudyScreen } from './SpecialtyParts'
import { createPortal } from 'react-dom'
import remarkBreaks from 'remark-breaks'
import { readable } from '../../../shared/reading'
import { DRAFT_LANGS, draftKind, parseDraft } from '../../../shared/draft'
import { ITEM_LANGS, parseItems, type ItemGroup, type ItemRow } from '../../../shared/items'
import { safeUrl } from '../links'
import { youtubeIds } from '../../../shared/video-preview'
import { YouTubePreviewCard } from './VideoPreview'
import { remarkLocalPaths } from '../../../shared/path-text'
import { remarkMentions, splitMentions } from '../../../shared/mention-text'
import { MAX_IMAGES_PER_MESSAGE, asSaid, saidAt, type Run, type SkillChange } from '../../../shared/types'
import { CUT, isWorkless, canContinue } from '../../../shared/run-progress'
import { countedOutput, doingNow, failedRows, lastSaid, recentRows, stepsSummary, stepViews, type StepRowView } from '../../../shared/step-view'
import { localLinkFor } from './LocalLink'
import remarkGfm from 'remark-gfm'
import { KeepInWiki, WikiChip, WikiLink, wikiLinks } from './Wiki'
import { WorkDrawer } from './WorkDrawer'
import { HowItWasDone, WorkCard } from './WorkCard'
import { carriesWork, isLive, useFollowed } from '../work'
import { useDesktopLayout } from './DesktopBar'
import { useWho, WhoButton, WhoColumn } from './Who'
import { FeedbackDraftCard } from './Feedback'
import { lentComputersOf, missingComputers, worksOnMine } from '../lent'
import { workplaceOf } from '../../../shared/workplace'
import { archiveSkill, archiveThread, canEditChannel, restoreSkill,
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
  serviceAsked,
  countedTokens,
  sendMessage,
  shortcut,
  toast,
  typing,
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
  stepOutput,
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
import { ownClick } from '../repeat-click'
import { askWay } from './OrgSectors'
import { runStep } from '../board'
import { ReachNote } from './Reach'
import { ReplyFiles, ResultCard, TestPictures } from './ResultCard'
import { LeftRunning } from './LeftRunning'
import { MiniAppCard } from './MiniApp'
import { LeveAnswered, LeveApproval, LeveArranged, LeveHanded, LeveThinking, LeveWork } from './leve/Message'
import { LeveReplyLink } from './leve/team/ReplyLink'
import { PersonAvatar } from './PersonPicture'
import { PersonFace } from './leve/team/bits'
import { AttachButton, AttachedList, DropOverlay, isFile, pastedFiles, touchScreen, MessageDraft, useAttachments, useFileDrop, type Attached } from './Attachments'
import { AgentAvatar, Icon, type IconName, MeAvatar, ago, ownColor, duration, roughly, time, tokens, usd, useJustEnded } from './ui'
import { WhatsAppBody, WhatsAppTitle } from './WhatsAppApproval'
import { KeyRequestCard } from './Vault'
import { ConnectAccountCard, isConnectRequest, ServiceRequestCard } from './ConnectorStore'
import { historyStatus } from '../approval-history'
import { COFRE } from '../../../shared/vault'
import { PanelResize } from './SidebarResize'
import { canRecord, NoSound, record, type Recording } from '../voice'
import { useVoice, VoicePopover } from './VoiceSetup'
import { ArtifactCard, BrowserCard, ServiceCard, SidePanel, WidenButton } from './Panel'
import { onComposerImages } from '../composer-attach'
import { describeRoutine, when } from './Routines'
import { finished } from './routines-view'
import { Popover } from './Pages'
import { idsOf, shownMessages, spanOf, type RoutineRunPair, type Shown } from '../routine-runs'
import { Proposals } from './Tuca'
import { FoldToggle } from './Fold'
import { AnswersSummary, AskCard, asShown, cardAnswers, NextStepsCard, ReplacedStepsCard } from './Decisions'
import { AskStrip } from './AskStrip'
import { hasOpenSteps, questionsOf, type Answer, type Decision } from '../../../shared/questions'
import { AgentCardButton } from './AgentCard'
import { RequestRow, isRequestRow, requestState } from './RequestRows'
import { DelegationActions } from './DelegationActions'
import { BackstageLine, WorkLine, lineOf, partsOfDelegations, partsOfSteps, useMine } from './Backstage'
import { foldBackstage, onlyWords, resultsIn, spokenIn, workIn } from '../backstage'
import { ArchivedThread, Edited, EditMessage, MessageMenu } from './MessageMenu'
import { firstSentence, plainText } from '../plain'
import { toolName } from '../../../shared/tool-aliases'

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

export const accountLabel = (label: string, account?: string): string => (account ? `${label} (${L('ui.conversation.account')} ${account})` : label)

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
  if (d.toDateString() === new Date().toDateString()) return L('ui.conversation.goodUntilHm', { hm })
  const day = d.toLocaleDateString(locale(), { day: 'numeric', month: 'short' }).replace('.', '')
  return L('ui.conversation.goodUntilDayHm', { day, hm })
}

export function ConversationView({ id }: { id: string }): ReactNode {
  const conv = useStore((s) => s.conversations.find((c) => c.id === id))
  const title = useStore((s) => (conv ? conversationTitle(s, conv) : ''))
  // An archived agent stays in the channel for when it comes back, but it isn't in
  // the room: out of the stack, the count and the @ list. A DM still shows whose it is.
  const members = useStore((s) => {
    if (!conv) return []
    const all = conv.members.map((m) => agentById(s, m)).filter((a): a is Agent => !!a)
    return conv.kind === 'dm' ? all : all.filter(isTeam)
  })
  const all = useStore((s) => timelineOf(s, id))
  // In a DM, what other agents asked this one is not the conversation with it: it lives with whoever asked
  // (their reply, its activity), in Execuções, and here only as a strip while it's being worked on (TeamWorkStrip).
  const askedKey = useStore((s) => (conv?.kind === 'dm' ? all.filter((m) => isRequestRow(s, m)).map((m) => m.id).join(',') : ''))
  const asked = useMemo(() => new Set(askedKey ? askedKey.split(',') : []), [askedKey])
  const ownTimeline = useMemo(() => (asked.size ? all.filter((m) => !asked.has(m.id)) : all), [all, asked])
  // The index, not its Map: useStore's shallow compare finds no keys in a Map and would keep the first one.
  const { replies } = useStore((s) => conversationIndex(s, id))
  // A DM reads as one chat: what went into a thread (a reply that handed work on, what came back, an old thread)
  // shows in it, in the order it was said, and no thread opens there.
  const chat = conv?.kind === 'dm'
  const timeline = useMemo(() => (chat ? asSaid([...ownTimeline, ...ownTimeline.flatMap((m) => replies.get(m.id) ?? [])]) : ownTimeline), [chat, ownTimeline, replies])
  const older = useStore((s) => !!s.history[id])
  const focus = useStore((s) => (s.view?.kind === 'conversation' && s.view.id === id ? s.view.message : undefined))
  // Opened on a message from before what's here (a routine's run, a report): it comes first.
  const focusHere = !!focus && timeline.some((m) => m.id === focus)
  useEffect(() => {
    if (focus && !focusHere) void loadOlder(id, focus)
  }, [id, focus, focusHere])
  const target = useStore((s) => s.panel?.kind === 'thread' ? s.panel : null)
  const thread = target?.id
  const wide = useStore((s) => s.panelWide)
  // Something above the field pressed to go to a reply: open its thread first when it lives in one.
  // The count is what makes pressing the same one again move again.
  const [jump, setJump] = useState<{ id: string; rootId?: string; n: number } | null>(null)
  const onJump = (messageId: string, threadId?: string): void => {
    // In a DM what went into a thread reads in the chat: the jump goes there, not into a thread.
    const into = chat ? undefined : threadId
    if (into) openThread(into)
    setJump((j) => ({ id: messageId, ...(into ? { rootId: into } : {}), n: (j?.n ?? 0) + 1 }))
  }
  // Opened on a message from elsewhere (a notification, the inbox): that's the newest place to be.
  useEffect(() => {
    if (focus) setJump(null)
  }, [focus])
  const [showSummary, setShowSummary] = useState(false)
  const [studyOpen, setStudyOpen] = useState(false)
  const layout = useDesktopLayout()
  const who = useWho(conv?.kind === 'channel' && !conv.pair)
  const platform = useStore((s) => s.platform)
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
        <p>{L('ui.conversation.thisConversationNoLonger')}</p>
        {firstChannel ? (
          <button className="btn btn--primary btn--sm" onClick={() => navigate({ kind: 'conversation', id: firstChannel.id })}>
            {L('ui.conversation.backToName', { name: firstChannel.name })}
          </button>
        ) : (
          <button className="btn btn--primary btn--sm" onClick={openTuca}>
            {L('ui.conversation.talkToTuca')}
          </button>
        )}
      </div>
    )
  const dmAgent = conv.kind === 'dm' ? members[0] : undefined
  const calledOnly = useStore(mentionsOnly) && conv.kind === 'channel'
  // Who here runs its commands right on this computer: said once, up top, not on every message. In a DM on a server,
  // not while the agent works on the computer I lent it.
  const onMine = useStore((s) => !!dmAgent && worksOnMine(s, dmAgent))
  const onMac = onMine ? [] : members.filter(isMac)
  // On a server an agent's "own computer" is the server: said as that, never as the person's laptop.
  const onServer = windowless()
  const names = onMac.map((a) => a.name).join(', ')
  const macTitle = onServer
    ? { one: L('ui.conversation.thisAgentsCommandsRunRight'), many: L('ui.conversation.namesSCommandsRunRightOn', { names }) }
    : { one: L('ui.conversation.thisAgentsCommandsRunRight2'), many: L('ui.conversation.namesSCommandsRunRightOn2', { names }) }
  const first = onMac[0]?.name ?? ''
  const macLabel = onServer
    ? { dm: L('ui.conversation.runsOnTheServer'), one: L('ui.conversation.firstRunsOnTheServer', { first }), many: L('ui.conversation.onmaccountRunOnTheServer', { onMacCount: onMac.length }) }
    : { dm: L('ui.conversation.runsOnYourComputer'), one: L('ui.conversation.firstRunsOnYourComputer', { first }), many: L('ui.conversation.onmaccountRunOnYourComputer', { onMacCount: onMac.length }) }

  return (
    <div className={`split ${wide ? 'is-wide' : ''}`}>
      <section className="conversation">
        <header className="topbar">
          <div className="topbar__title">
            {layout && (layout.collapsed || layout.focus) && (
              <button
                className="icon-btn topbar__peek"
                aria-label={layout.peek ? L('ui.desktop.collapse') : L('ui.desktop.expand')}
                title={`${layout.peek ? L('ui.desktop.collapse') : L('ui.desktop.expand')} · ${shortcut(platform, 'Shift+B')}`}
                onClick={layout.toggle}
              >
                <Icon name="panel" size={16} />
              </button>
            )}
            {/* A channel's name opens its settings; a DM's, like Slack, the agent's card. In a DM the gear on the right opens the agent's page. */}
            {dmAgent ? (
              <AgentCardButton agentId={dmAgent.id} below className="topbar__name" title={L('ui.conversation.nameSProfile', { name: dmAgent.name })}>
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
              <button className="topbar__name" title={L('ui.conversation.channelSettings')} onClick={() => openDialog({ kind: 'settings', id })}>
                <Icon name={conv.people ? 'lock' : 'hash'} />
                <h1>{title}</h1>
              </button>
            )}
            {conv.pair && <span className="tag">{L('ui.conversation.onlyTheTwoOfYouReadIt')}</span>}
            {conv.kind === 'channel' && !conv.pair && conv.people && (
              <button className="tag" title={L('ui.conversation.onlyThesePeopleReadThisChannel')} onClick={() => openDialog({ kind: 'channel-people', id })}>
                <Icon name="lock" size={12} /> {conv.people.length} {L('ui.conversation.people', { peopleCount: conv.people.length })}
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
            {dmAgent && routinesHere > 0 && (
              <button className="btn btn--ghost" title={L('ui.conversation.nameSRoutinesThatPostHere', { name: dmAgent.name })} onClick={() => navigate({ kind: 'routines' })}>
                <Icon name="clock" size={14} /> {L('ui.conversation.routineshereRoutines', { routinesHere })}
              </button>
            )}
            <button data-use="conversation_summary" className={`btn btn--ghost ${showSummary ? 'is-active' : ''}`} title={L('ui.conversation.whatThisConversationHasCovered')} onClick={() => setShowSummary(!showSummary)}>
              <Icon name="book" size={14} /> {L('ui.conversation.summary')}
            </button>
            {dmAgent && (
              <button className="icon-btn" title={L('ui.conversation.nameSSettings', { name: dmAgent.name })} aria-label={L('ui.conversation.nameSSettings', { name: dmAgent.name })} onClick={() => navigate({ kind: 'agent', id: dmAgent.id })}>
                <Icon name="gear" size={16} />
              </button>
            )}
            {conv.kind === 'channel' && !conv.pair && <WhoButton who={who} />}
            {layout && (
              <>
                <button
                  className="icon-btn topbar__find"
                  aria-label={L('ui.desktop.find')}
                  title={`${L('ui.desktop.find')} · ${shortcut(platform, 'F')}`}
                  onClick={() => openDialog({ kind: 'search', conversationId: id })}
                >
                  <Icon name="search" size={15} />
                </button>
                <button
                  className={`icon-btn topbar__focus ${layout.focus ? 'is-active' : ''}`}
                  aria-label={layout.focus ? L('ui.desktop.leaveFocus') : L('ui.desktop.focus')}
                  aria-pressed={layout.focus}
                  title={`${layout.focus ? L('ui.desktop.leaveFocus') : L('ui.desktop.focus')} · ${shortcut(platform, 'Shift+F')}`}
                  onClick={layout.concentrate}
                >
                  <Icon name={layout.focus ? 'shrink' : 'expand'} size={15} />
                </button>
              </>
            )}
          </div>
        </header>

        {showSummary && <SummaryPanel conv={conv} messages={timeline} onClose={() => setShowSummary(false)} />}

        <MessageList messages={timeline} replies={chat ? undefined : replies} older={older} conversationId={id} empty={conv.kind === 'channel' && !conv.pair && members.length === 0} focus={jump ? (jump.rootId ? undefined : jump.id) : focus} focusKey={jump && !jump.rootId ? jump.n : undefined} />
        {dmAgent?.kind === 'tuca' && <GuestStart conversationId={id} />}
        {gone ? (
          <p className="composer-off muted small">{L('ui.conversation.nameWasDeletedTheConversation', { name: gone.name })}</p>
        ) : dmAgent?.specialty?.state === 'studying' ? (
          // Still studying to be a specialist: it answers no one until it's done (src/core/specialty.ts).
          <div className="composer-off composer-off--study">
            <span className="spec-spin" aria-hidden />
            <span className="grow">{L('ui.specialty.nameIsStudyingFreeWhenDone', { name: dmAgent.name })}</span>
            <button className="btn btn--sm" onClick={() => setStudyOpen(true)}>
              {L('ui.specialty.watchItStudy')}
            </button>
            {studyOpen && createPortal(<StudyScreen agentId={dmAgent.id} onClose={() => setStudyOpen(false)} />, document.body)}
          </div>
        ) : (
          <Composer conversationId={id} members={members} onJump={onJump} placeholder={dmAgent ? L('ui.conversation.messageName', { name: dmAgent.name }) : conv.pair ? L('ui.conversation.messageName', { name: title }) : calledOnly ? L('ui.conversation.messageTitleAnAgentActsOnly', { title }) : L('ui.conversation.messageTitle', { title })} notice={dmAgent && (
            <>
              <TeamWorkStrip agent={dmAgent} />
              <ComputerOff agent={dmAgent} />
            </>
          )} />
        )}
      </section>
      {thread ? <ThreadPanel rootId={thread} focusId={target?.focus} focusKey={target?.token} conv={conv} title={conv.kind === 'channel' ? `#${title}` : title} members={members} onJump={onJump} {...(jump && jump.rootId === thread ? { focusId: jump.id, focusKey: jump.n } : {})} /> : <SidePanel />}
      {who.open && !layout?.focus && <WhoColumn conv={conv} agents={members} onClose={who.close} />}
    </div>
  )
}

// Someone who just came in with an invite, in their DM with the Tuca (his welcome waits there): three ways
// to start, until they say something. A click sends it, as the Tuca's other starting points do.
export function GuestStart({ conversationId }: { conversationId: string }): ReactNode {
  const guest = useStore((s) => !!s.settings.onboarding?.guest)
  const said = useStore((s) => messagesIn(s, conversationId).some((m) => m.author.kind === 'person'))
  const channel = useStore((s) => s.conversations.find((c) => c.kind === 'channel' && !c.pair && !c.archived)?.name)
  if (!guest || said) return null
  const ideas = [
    { label: L('ui.conversation.guestMeetTheAgents'), say: L('ui.conversation.guestMeetTheAgentsSay') },
    { label: L('ui.conversation.guestWhatTheTeamDoes'), say: L('ui.conversation.guestWhatTheTeamDoesSay') },
    ...(channel ? [{ label: L('ui.conversation.guestSumUpChannel', { channel }), say: L('ui.conversation.guestSumUpChannelSay', { channel }) }] : [])
  ]
  return (
    <div className="guest-start" aria-label={L('ui.conversation.guestIdeas')}>
      {ideas.map((i) => (
        <button key={i.label} className="guest-start__idea" onClick={() => sendMessage(conversationId, i.say)}>
          {i.label}
        </button>
      ))}
    </div>
  )
}

// In a DM, while a computer lent to the server that its agent uses isn't connected (the Tucano app is closed there): the
// agent still answers, but can't reach that computer until it's back. Nothing while every one is on.
export function ComputerOff({ agent }: { agent: Agent }): ReactNode {
  const connectors = useStore((s) => s.connectors)
  const people = useStore((s) => s.people)
  const you = useStore((s) => s.you)
  const isolated = useStore((s) => s.isolatedComputers)
  const lent = lentComputersOf({ connectors, people, you }, agent)
  const { off, instead } = missingComputers({ connectors, people, you }, agent)
  if (!off.length) return null
  const names = off.map((c) => c.name)
  const which = names.length === 1 ? names[0]! : `${names.slice(0, -1).join(', ')} ${L('ui.conversation.and')} ${names.at(-1)}`
  const one = names.length === 1
  // Connected again under the same name, as another connection: "it isn't connected, it is connected" would say nothing.
  const twin = off.every((c) => instead.some((i) => i.name === c.name))
  // What the agent does meanwhile (core/workplace.ts): nothing changes while another computer of mine is on, nor
  // for one that works on the server anyway.
  const where = workplaceOf(agent)
  const without = off.every((c) => c.mine) && !lent.some((c) => c.mine && c.on) && where !== 'server'
  const does = !without
    ? L('ui.conversation.areOffNameAnswersButOnly', { hasOne: !!one, name: agent.name })
    : where === 'computer_only'
      ? L('ui.conversation.worksOnlyThere', { hasOne: !!one, name: agent.name })
      : agent.computer && (agent.computerKind === 'mac' || isolated)
        ? L('ui.conversation.worksFromTheServerMeanwhile', { hasOne: !!one, name: agent.name })
        : L('ui.conversation.areOffNameAnswersButOnly', { hasOne: !!one, name: agent.name })
  return (
    <div className="computer-off" role="status" title={L('ui.conversation.tucanoIsClosedOnThisComputer')}>
      <Icon name="laptop" size={14} />
      <span className="grow">
        {L('ui.conversation.computers', { hasOne: !!one })}
        <b>{which}</b>
        {twin ? L('ui.lent.twinIsConnected', { hasOne: !!one, name: agent.name }) : does}
        {!twin && instead.length > 0 && L('ui.lent.anotherIsConnected', { others: instead.map((c) => c.name).join(', '), name: agent.name, n: instead.length })}
      </span>
      {off.some((c) => c.mine) && (
        <button className="text-btn small" onClick={() => navigate({ kind: 'connectors' })}>
          {L('ui.conversation.seeComputers')}
        </button>
      )}
    </div>
  )
}

const NO_REPLIES: Message[] = []
const isDmOf = (s: State, conversationId: string): boolean => s.conversations.find((c) => c.id === conversationId)?.kind === 'dm'
const NO_CHAIN = { hidden: new Set<string>(), earlier: new Map<string, Message[]>() }
const NO_DELEGATIONS: Delegation[] = []
const NOBODY = new Set<string>()

// `replies`: a timeline with threads, where each message can start one (its replies by its id).
// `older`: there's more before the first message, loaded as the scroll gets near the top.
// `focus` / `focusKey`: bring one message into view and flash it, and again every time the key changes
// (pressing the same drawer row twice moves again instead of doing nothing).
// An empty group with more than one person here (one rule, the same the field's hint and placeholder say):
// who is in it, and that an agent acts only when called with @, its answer in a thread (in the Leve, right
// below the message; between two people, in the conversation itself). In the Leve's words: colleagues, groups.
export function GroupStart({ conversationId }: { conversationId: string }): ReactNode {
  const conv = useStore((s) => s.conversations.find((c) => c.id === conversationId))
  const people = useStore((s) => s.people)
  const you = useStore((s) => s.you)
  const agents = useStore((s) => s.agents)
  const leve = useStore(isLeve)
  if (!conv) return null
  const list = (xs: string[]): string => new Intl.ListFormat(locale(), { type: 'conjunction' }).format(xs)
  const here = conv.people ? people.filter((p) => conv.people!.some((x) => x.id === p.id)) : people
  const others = here.filter((p) => p.id !== you).map((p) => p.name)
  const team = agents.filter((a) => conv.members.includes(a.id) && isTeam(a)).map((a) => a.name)
  const who = [...others, L('ui.conversation.groupStartYou'), ...(team.length ? [L('ui.conversation.groupStartAgents', { n: team.length, agents: list(team), leve })] : [])]
  const other = conv.pair ? others[0] : undefined
  const title = conv.pair
    ? L('ui.conversation.groupStartPairTitle', { name: other ?? '', hasName: !!other })
    : leve
      ? L('ui.conversation.groupStartLeveTitle', { open: !conv.people })
      : L('ui.conversation.groupStartTitle', { name: conv.name })
  const rule = conv.pair ? L('ui.conversation.groupStartPairRule', { leve }) : leve ? L('ui.conversation.groupStartLeveRule') : L('ui.conversation.groupStartRule')
  return (
    <div className="messages messages--empty">
      <div className="empty group-start">
        <span className="group-start__at" aria-hidden>
          @
        </span>
        <p className="group-start__title">{title}</p>
        <p className="muted">
          {L('ui.conversation.groupStartHere', { who: list(who) })} {rule}
        </p>
      </div>
    </div>
  )
}

// A snapshot may hold hundreds of rows. Mount a screenful plus a buffer, then
// prepend small batches as the reader approaches the top. A thread keeps its lead
// contiguous with its replies, and a jump must be able to find its row immediately.
const MESSAGE_BATCH = 16
const rowKey = (row: Shown): string => (row.kind === 'message' ? row.message.id : row.key)

type MessageListProps = { rootId?: string; messages: Message[]; replies?: Map<string, Message[]>; older?: boolean; conversationId: string; empty?: boolean; focus?: string; focusKey?: number; lead?: ReactNode; days?: boolean }

// `days`: a line where the day turns (off in the setup's chat with the Tuca, which starts and ends there).
export function MessageList(props: MessageListProps): ReactNode {
  return <ConversationRows key={props.conversationId} {...props} />
}

function ConversationRows({ rootId, messages: all, replies, older, conversationId, empty, focus, focusKey, lead, days = true }: MessageListProps): ReactNode {
  // An answer sent from a decisions card shows on the card, not again as a message (Decisions.asShown).
  const everything = useStore((s) => messagesIn(s, conversationId)) // a list: the store compares a Map as always equal
  const messages = useMemo(() => asShown(all, cardAnswers(everything)), [all, everything])
  // A routine's message rides on its reply, and its runs with nothing new fold into one line (routine-runs.ts).
  const routines = useStore((s) => s.routines)
  const whole = useMemo(() => shownMessages(messages, routines, replies ? (mid) => !!replies.get(mid)?.length : undefined), [messages, routines, replies])
  // In a thread, what the agents asked of each other and did about it is one line (backstage.ts).
  const leveRows = useStore(isLeve) // Leve draws its own replies: nothing folds there
  const delegations = useStore((s) => (rootId && !leveRows ? s.delegations : NO_DELEGATIONS))
  const { rows: shown, said } = useMemo(() => (rootId && !leveRows ? foldBackstage(whole, rootId, delegations) : { rows: whole, said: NOBODY }), [whole, rootId, leveRows, delegations])
  // The newest reply reads whole; the ones before it fold when long (ReadingText).
  const latestReply = useMemo(() => {
    for (let i = shown.length - 1; i >= 0; i--) {
      const item = shown[i]!
      if (item.kind === 'message' && item.message.author.kind === 'agent') return item.message.id
    }
    return undefined
  }, [shown])
  // Replies that go on from one before (an approval decided, handed work back) read as one message: the last
  // says it, the ones before it go into its activity (continuations).
  const chain = useMemo(() => (leveRows ? NO_CHAIN : continuations(shown, said)), [shown, leveRows, said])
  // The router's note when its pick was the obvious one (the agent already answering here, or the only one
  // in the conversation): the face that starts working says who it is. A change of agent keeps its line.
  const agents = useStore((s) => s.agents)
  const members = useStore((s) => s.conversations.find((c) => c.id === conversationId)?.members)
  const movedKey = useStore((s) => (rootId ? '' : [...new Set(messagesIn(s, conversationId).flatMap((m) => (m.threadId && m.run?.job === m.threadId ? [m.threadId] : [])))].join(',')))
  const obvious = useMemo(() => {
    const moved = new Set(movedKey.split(','))
    const out = new Set<string>()
    const nameOf = (id: string): string | undefined => agents.find((a) => a.id === id)?.name
    const only = members?.filter((id) => agents.some((a) => a.id === id)).length === 1
    let last: string | undefined // the last agent that answered here
    let asked: string | undefined // the last thing a person wrote here
    for (const item of shown) {
      if (item.kind !== 'message') continue
      const m = item.message
      if (m.author.kind === 'agent') last = nameOf(m.author.id)
      if (m.author.kind === 'person') asked = m.id
      if (m.author.kind !== 'system' || m.run) continue
      const called = routedNames(m.text)
      if (called?.length === 1 && (only || called[0] === last)) out.add(m.id)
      // Their work went on in the thread under the message, which its card shows: who was called is there already.
      else if (called && asked && moved.has(asked)) out.add(m.id)
    }
    return out
  }, [shown, agents, members, movedKey])
  // Where each day starts, over the first row of it that shows.
  const root = useStore((s) => (rootId ? messageById(s, rootId, conversationId) : undefined))
  const today = useVisibleDay(days) // past midnight, "Today" becomes "Yesterday" by itself
  const opens = useMemo(
    () => (days ? dayStarts(shown, (m) => obvious.has(m.id) || chain.hidden.has(m.id) || unsaid(m, leveRows), root) : undefined),
    [days, shown, obvious, chain, leveRows, root, today]
  )
  const editsChannel = useStore((s) => {
    const c = s.conversations.find((x) => x.id === conversationId)
    return !!c && canEditChannel(s, c)
  })
  const calledOnly = useStore((s) => mentionsOnly(s) && s.conversations.find((x) => x.id === conversationId)?.kind === 'channel')
  const ref = useRef<HTMLDivElement>(null)
  const readingKey = rootId ? 'thread/' + rootId : 'chat/' + conversationId
  const [saved] = useState(() => !focus && (!lead || rootId) ? readingPosition(readingKey) : undefined)
  const stick = useRef(!saved)
  const restored = useRef(false)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const remember = (): void => rememberReading(readingKey, el)
    window.addEventListener('pagehide', remember)
    return () => {
      remember()
      window.removeEventListener('pagehide', remember)
    }
  }, [readingKey, !!messages.length])
  useEffect(() => {
    if (saved && !rootId && older && !restored.current) void loadOlder(conversationId, saved.id)
  }, [saved, rootId, conversationId, older])
  const [farFromBottom, setFarFromBottom] = useState(false)
  const [loading, setLoading] = useState(false)
  const before = useRef<{ height: number; top: number; row?: HTMLElement; y?: number } | null>(null) // the list as it was, while older messages come
  // In a DM, whose it is (for the empty state).
  const dmAgent = useStore((s) => {
    const c = s.conversations.find((x) => x.id === conversationId)
    return c?.kind === 'dm' && c.members[0] ? agentById(s, c.members[0]) : undefined
  })
  const dmName = dmAgent?.name

  // Opened on a message (a routine's run, say): scroll to it and flash it once. It may come a moment
  // later, from further back. Folded into a routine's line, the line opens on it and is what flashes.
  const holder = focus ? shown.find((x) => idsOf(x).includes(focus)) : undefined
  const focusAt = holder && rowKey(holder)
  // Anchor by id, not distance from the end: arrivals must never push a row being read off the list.
  const [anchor, setAnchor] = useState(() => {
    const row = shown.at(-MESSAGE_BATCH)
    return row && !lead && !focus && !saved ? rowKey(row) : undefined
  })
  // Finishing a reply can reorder it. Never let a moving anchor hide the latest batch.
  const position = anchor && !focus && !lead ? shown.findIndex((row) => rowKey(row) === anchor) : 0
  const start = Math.max(0, Math.min(position, shown.length - MESSAGE_BATCH))
  const keys = useMemo(() => shown.map(rowKey), [shown])
  const windowed = useVirtualRows(ref, keys, start, focusAt, focusKey, saved?.id, stick)
  const visible = shown.slice(windowed.from, windowed.to)
  const first = keys[start]
  useEffect(() => {
    if (focus) setAnchor(undefined)
  }, [focus])
  useEffect(() => {
    const el = focusAt ? ref.current?.querySelector<HTMLElement>(`:scope > [data-id="${CSS.escape(focusAt)}"]`) : null
    if (!el) return
    stick.current = false
    // A long reply that waits on the person: to what it waits for, not to the middle of its text.
    const asks = el.offsetHeight > (ref.current?.clientHeight ?? Infinity) * 0.8 ? el.querySelector<HTMLElement>('.ask--answer, .approval--pending, .access-ask') : null
    ;(asks ?? el).scrollIntoView({ block: 'center' })
    el.classList.add('is-flash')
    const t = setTimeout(() => el.classList.remove('is-flash'), 1800)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, conversationId, focusAt, focusKey])

  useLayoutEffect(() => {
    const el = ref.current
    if (!saved || !el || restored.current || focus) return
    const row = el.querySelector<HTMLElement>(`:scope > [data-id="${CSS.escape(saved.id)}"]`)
    if (!row) {
      if (!older && !rootId) el.scrollTop = el.scrollHeight
      return
    }
    restored.current = true
    stick.current = false
    const restore = (): void => { el.scrollTop += row.getBoundingClientRect().top - el.getBoundingClientRect().top - saved.offset }
    restore()
    // Chromium replaces content-visibility estimates during the next layout. Its own scroll
    // anchoring runs after the first frame and can move the saved row a second time.
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(restore) })
    const cancel = (): void => cancelAnimationFrame(frame)
    el.addEventListener('wheel', cancel, { once: true, passive: true })
    el.addEventListener('pointerdown', cancel, { once: true })
    return () => {
      cancel()
      el.removeEventListener('wheel', cancel)
      el.removeEventListener('pointerdown', cancel)
    }
  }, [saved, shown, older, focus, rootId])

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
  }, [shown, windowed.from, windowed.to, lead, replies, loading])

  // Older messages came in above: what was on screen stays where it was (unless the browser kept it already).
  useLayoutEffect(() => {
    const el = ref.current
    const was = before.current
    before.current = null
    if (!el || !was) return
    if (was.row?.isConnected && was.y !== undefined) {
      el.scrollTop += was.row.getBoundingClientRect().top - was.y
      return
    }
    const grown = el.scrollHeight - was.height
    if (grown > 0 && Math.abs(el.scrollTop - was.top) < 2) el.scrollTop = was.top + grown
  }, [first])

  const more = (el: HTMLDivElement): void => {
    if (loading || windowed.top || el.scrollTop > 800 || (!start && !older)) return
    const row = el.querySelector<HTMLElement>(':scope > [data-id]') ?? undefined
    before.current = { height: el.scrollHeight, top: el.scrollTop, row, y: row?.offsetHeight ? row.getBoundingClientRect().top : undefined }
    if (start > 0) {
      setAnchor(rowKey(shown[Math.max(0, start - MESSAGE_BATCH)]!))
      return
    }
    setLoading(true)
    void loadOlder(conversationId).finally(() => setLoading(false))
  }
  // Too little to scroll: the page before comes without waiting for a scroll (once per page, so a
  // failure doesn't ask again and again).
  const tried = useRef<{ first?: string; oldest?: string } | null>(null)
  useEffect(() => {
    const el = ref.current
    const oldest = messages[0]?.id
    if (!el || loading || (tried.current?.first === first && tried.current?.oldest === oldest)) return
    tried.current = { first, oldest }
    more(el)
  })

  // A thread opens at its latest message, like Slack: the message that started it is a scroll up.
  // Once more on the next frame, for what lays out a little late (code blocks, images).
  useLayoutEffect(() => {
    const el = ref.current
    if (!lead || !el || focus || saved) return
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
          <p>{L('ui.conversation.noAgentsInThisChannelYet')}</p>
          <p className="muted">{L('ui.conversation.whoeverIsInTheChannelReads')}</p>
          {editsChannel && (
            <button className="btn btn--primary btn--sm" onClick={() => openDialog({ kind: 'members', id: conversationId })}>
              <Icon name="plus" size={14} /> {L('ui.conversation.addAgents')}
            </button>
          )}
        </div>
      </div>
    )
  }

  // With more than one person here, a group's agents act only when called with @: an empty one says so, and who is in it.
  if (messages.length === 0 && !lead && calledOnly) return <GroupStart conversationId={conversationId} />

  if (messages.length === 0 && !lead) {
    return (
      <div className="messages messages--empty">
        <div className={`empty ${dmAgent ? 'empty--agent' : ''}`}>
          {/* A DM starts with whose it is: their face and what they do, not a glyph that reads as loading. */}
          {dmAgent ? <AgentAvatar agent={dmAgent} size={48} still /> : <Icon name="spark" size={22} />}
          {dmAgent ? (
            <p className="empty__who">
              <b>{dmAgent.name}</b>
              {dmAgent.role && <span>{dmAgent.role}</span>}
            </p>
          ) : (
            <p>{L('ui.conversation.nothingHereYet')}</p>
          )}
          <p className="muted">{dmName ? L('ui.conversation.whatDoYouNeed') : L('ui.conversation.writeAndWhoeverIsInTheChannel')}</p>
        </div>
        {dmAgent && <AgentWorkList agent={dmAgent} />}
      </div>
    )
  }

  // One row, by where it is in `shown`. `opensDay`: right under a day's line, so it says who it is again.
  const row = (item: Shown, at: number, opensDay: boolean): ReactNode => {
    if (item.kind === 'no-news') return <NoNewsLine line={item} focus={holder === item ? focus : undefined} replies={replies} />
    if (item.kind === 'backstage') return <BackstageLine line={item} focus={holder === item ? focus : undefined} row={backstageRow} />
    const m = item.message
    if (obvious.has(m.id) || chain.hidden.has(m.id)) return null
    const shelved = replies && (m.threadArchivedAt ? m : item.ask?.threadArchivedAt ? item.ask : undefined)
    if (shelved) return <ArchivedThread root={shelved} rowId={m.id} />
    const above = shown[at - 1]
    const prev = above?.kind === 'message' ? above.message : undefined
    const grouped =
      !opensDay &&
      !!prev &&
      prev.author.kind === m.author.kind &&
      (m.author.kind !== 'agent' || (prev.author.kind === 'agent' && prev.author.id === m.author.id)) &&
      (m.author.kind !== 'person' || (prev.author.kind === 'person' && prev.author.id === m.author.id)) &&
      m.at - prev.at < 5 * 60_000 &&
      !m.run &&
      m.author.kind !== 'system' &&
      m.author.kind !== 'routine'
    return <MessageRow message={m} grouped={grouped} replies={replies && (replies.get(m.id) ?? NO_REPLIES)} ask={item.ask} askReplies={item.ask && replies?.get(item.ask.id)} fold={m.id !== latestReply} earlier={chain.earlier.get(m.id)} />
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
        windowed.track(el)
        more(el)
      }}
    >
      {loading && <div className="messages__older muted small">{L('ui.conversation.loadingEarlierMessages')}</div>}
      {lead}
      {windowed.top > 0 && <div aria-hidden="true" className="row-space" style={{ height: windowed.top }} />}
      {visible.map((item, i) => {
        const day = opens?.get(item)
        // Always in the same place beside its row: a line that comes or goes (older messages of that day arriving) never draws the row again.
        return (
          <Fragment key={rowKey(item)}>
            {day !== undefined && <DayDivider day={day} />}
            {row(item, windowed.from + i, day !== undefined)}
          </Fragment>
        )
      })}
      {windowed.bottom > 0 && <div aria-hidden="true" className="row-space" style={{ height: windowed.bottom }} />}
      {farFromBottom && (
        <div className="messages__jump">
          <button className="messages__jump-btn" title={L('ui.conversation.goToTheEnd')} aria-label={L('ui.conversation.goToTheEndOfTheConversation')} onClick={() => ref.current?.scrollTo({ top: ref.current.scrollHeight, behavior: windowed.bottom || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })}>
            <Icon name="down" size={15} />
          </button>
        </div>
      )}
    </div>
  )
}

// What came back from handed work, where it was asked, and draws nothing there: whoever asked says it. In Leve
// the Tuca always does; elsewhere an answer that came back, while a question still shows (ReturnedLine).
// (The word that a private hand-off ended is the agent's own fixed line: it shows.)
const cameBack = (m: Message): boolean => {
  const from = m.run?.delegation
  return m.author.kind === 'agent' && !!from && !from.private && from.to === m.author.id && m.conversationId !== from.conversationId
}
const unsaid = (m: Message, leve: boolean): boolean => cameBack(m) && (leve || m.run?.delegation?.back === 'result')

// Steps worth a card in Leve: what someone at work did, not the Tuca reading the request.
const shownSteps = (run: Message['run']): boolean => !!run?.steps.some((st) => st.kind !== 'steer')
// A line break is a line break: "Para: …" and "Assunto: …" on two lines stay on two lines.
const AGENT_PLUGINS = [remarkGfm, remarkBreaks, remarkMentions, remarkLocalPaths]
const PLAIN_PLUGINS = [remarkGfm, remarkBreaks, remarkMentions]

// Parsing is by far the most expensive part of drawing a message, so it only runs when the text changes.
// The synchronous Markdown parser returns an immutable element tree. The message identity
// scopes local-link components to their source. Avoid retaining partial streams and large trees.
const parsed = new Map<Message, { text: string; plugins: unknown; tree: ReactNode }>()
const MessageMarkdown = memo(function MessageMarkdown({ source, ...props }: ComponentProps<typeof Markdown> & { source?: Message }) {
  const text = props.children ?? ''
  // (Not with a plugin that carries something from one block to the next, as remarkLocalPaths does.)
  if (source?.run?.status === 'working' && props.remarkPlugins === PLAIN_PLUGINS) return <StreamingMarkdown {...props} />
  if (!source || text.length > 8192) return <Markdown {...props} />
  const cached = parsed.get(source)
  if (cached && cached.text === text && cached.plugins === props.remarkPlugins) return cached.tree
  const tree = Markdown(props)
  if (parsed.size >= 128) parsed.delete(parsed.keys().next().value!)
  parsed.set(source, { text, plugins: props.remarkPlugins, tree })
  return tree
})
const STREAM_MS = 80 // Coalesce words while keeping short replies responsive.
const NO_ATTACHED: Artifact[] = []

// `replies`: in a timeline with threads, the replies to this message (none yet: empty).
// `ask`: on a routine's run, the message the routine posted: a chip by the name that opens it (`askReplies`: its thread).
// Memoized because each word an agent streams redraws the list: only the row that changed should pay for it.
// A step that came back and finished, beyond the row that closes a cut reply: evidence that the words
// after it are an answer, not narration from a reply stopped while it was still thinking.
const answered = (run: Run): boolean =>
  (run.steps ?? []).some((s) => s.status === 'done' && s.kind !== 'steer' && !isWorkless(s))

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
      .catch(() => toast(L('ui.conversation.couldNotCopyTheReply')))
  }
  const label = L('ui.conversation.copyAsMarkdown')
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
          {L('ui.conversation.readAll')}
        </button>
      )}
    </>
  )
}

// Work a reply handed on that is done in the thread the reply is in.
const workedHere = (m: Message, d: DelegationRef): boolean => !!m.threadId && d.threadId === m.threadId
// A step's messages, opened from its line.
const backstageRow = (message: Message): ReactNode => <MessageRow message={message} grouped={false} plain fold />

// `fold`: a long reply shows its start and "Read all" (every reply in the timeline but the newest one).
// `plain`: as a thread's own heading, where a request reads whole.
// `earlier`: the replies this one goes on from (continuations), shown in its activity instead of on their own.
export const MessageRow = memo(function MessageRow({ message, grouped, replies, plain, ask, askReplies, fold = false, earlier = NO_REPLIES }: { message: Message; grouped: boolean; replies?: Message[]; plain?: boolean; ask?: Message; askReplies?: Message[]; fold?: boolean; earlier?: Message[] }): ReactNode {
  const { me, team, leve, agent, approval, folded, other, liveBrowser, threadOpen } = useStore((s) => ({
    me: s.me, team: teamMode(s), leve: isLeve(s),
    agent: message.author.kind === 'agent' ? agentById(s, message.author.id) : undefined,
    approval: message.run?.approvalId ? s.approvals.find((a) => a.id === message.run!.approvalId) : undefined,
    folded: !plain && isRequestRow(s, message),
    other: message.author.kind === 'person' && !isMine(s, message.author) ? personName(s, message.author.id) : undefined,
    liveBrowser: message.author.kind === 'agent' && liveBrowserOn(s, message),
    threadOpen: !!replies && s.panel?.kind === 'thread' && s.panel.id === message.id
  }))
  const attached = useStore((s) => (message.author.kind === 'person' ? attachedTo(s, message.id) : NO_ATTACHED))
  const inDm = useStore((s) => s.conversations.find((c) => c.id === message.conversationId)?.kind === 'dm')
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
    return asked?.author.kind === 'person' ? (isMine(s, asked.author) ? L('ui.conversation.yourRequest') : L('ui.conversation.askedBySplit', { split: personName(s, asked.author.id).split(' ')[0] })) : undefined
  })
  // Streamed words wake only this row; while they come, the Markdown is drawn a few times a second,
  // whole again once the reply ends.
  const said = useLiveText(message, message.run?.status === 'working' ? STREAM_MS : 0)
  // A request written before what counts as finished left the conversation still carries that line: not shown.
  const text = message.run?.delegation?.rootId === message.id ? said.replace(/\n\n\*\*(Pronto quando|Done when):\*\* [^\n]*/, '') : said
  // A reply that only handed work on says what's going on in the line under it, not in words: whatever it
  // wrote anyway is in its activity, and the agent speaks when the work comes back.
  const [showAsk, setShowAsk] = useState(false)
  const [editing, setEditing] = useState(false)
  // (One that carried on in its DM with whoever asked speaks: no answer of its comes back here to say it instead.)
  const handing = message.author.kind === 'agent' && !!message.run?.delegations?.some((d) => !d.private) && message.run.status === 'done' && questionsOf(message.run).length === 0
  // Each request once: a reply saved before follow-ups stopped being listed again may hold one twice.
  const handedTo = (message.run?.delegations ?? []).filter((d, i, all) => all.findIndex((x) => x.id === d.id) === i)
  // Work still out with someone stays under the reply, live; once it's back, it's part of the activity.
  const endedKey = useStore((s) => handedTo.filter((d) => s.delegations.some((x) => x.id === d.id && x.state !== 'open')).map((d) => d.id).join(','))
  const ended = useMemo(() => (endedKey ? endedKey.split(',') : []), [endedKey])
  // (One carried on in someone's DM stays: that line is all the others ever get of it.)
  // (Work done in this very thread has its line here already, BackstageLine.)
  const stillOut = handedTo.filter((d) => d.private || (!ended.includes(d.id) && !workedHere(message, d)))
  // While the work it handed on is out, the line under it says what's going on and its words wait in its activity;
  // once it's all back, a reply that wasn't followed by another speaks again (never an empty message).
  const quiet = handing && stillOut.some((d) => !d.private)
  // A longer piece of work is followed on one card, here where it was asked: it stands for the reply's live line, the
  // requests it handed on and what it left running, and once it's over, for its activity.
  const carries = useStore((s) => !leve && carriesWork(s, message))
  const followed = useFollowed(carries ? message.run?.job : undefined)
  const onCard = !!followed && isLive(followed.work)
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
    if (unsaid(message, true)) return null
    const words = text ? (
      <div className="md lvm__text">
        {agent && message.run?.status !== 'working' ? (
          <MessageMarkdown source={message} urlTransform={safeUrl} remarkPlugins={AGENT_PLUGINS} components={agentMarkdown}>{wikiLinks(readable(text))}</MessageMarkdown>
        ) : (
          <MessageMarkdown source={message} urlTransform={safeUrl} remarkPlugins={PLAIN_PLUGINS} components={plainMarkdown}>{wikiLinks(message.author.kind === 'agent' ? readable(text) : text)}</MessageMarkdown>
        )}
      </div>
    ) : null
    if (message.author.kind === 'person' && !other) {
      // "Alguém novo" asks with a lead-in the Tuca reads; the bubble shows only what the person wrote.
      const own = text.replace(/^(Quero alguém novo no time|I want someone new on the team): /, '')
      return (
        <div className="lvm lvm--me" data-id={message.id}>
          {editing && <EditMessage message={message} onDone={() => setEditing(false)} />}
          {own && !editing && (
            <div className="lvm__bubble">
              <MessageMenu message={message} alone onEdit={() => setEditing(true)} />
              <div className="md lvm__text">
                <MessageMarkdown source={message} urlTransform={safeUrl} remarkPlugins={PLAIN_PLUGINS} components={plainMarkdown}>{wikiLinks(own.charAt(0).toLocaleUpperCase(locale()) + own.slice(1))}</MessageMarkdown>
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
          {!editing && <Edited message={message} />}
          {replies && <LeveReplyLink message={message} replies={replies} />}
        </div>
      )
    }
    const run = message.run
    const working = run?.status === 'working'
    return (
      <div className={`lvm ${grouped ? 'lvm--grouped' : ''}`} data-id={message.id}>
        <MessageMenu message={message} alone onEdit={() => setEditing(true)} />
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
          {run?.reach && <ReachNote message={message} />}
          {run?.result && <ResultCard message={message} />}
          {run?.appId && <MiniAppCard appId={run.appId} />}
          {questionsOf(run).length > 0 && (hasOpenSteps(run) ? <NextStepsCard message={message} agentName={agent?.name} /> : run?.stepsReplaced ? null : run?.status === 'waiting_input' ? <AnswersSummary message={message} /> : <LeveAnswered message={message} />)}
          {approval?.state === 'pending' && <LeveApproval approval={approval} agent={agent} />}
          {(run?.agentDraft || proposalsOf(run).some((p) => p.state !== 'applied')) && <Proposals message={message} />}
          {run?.feedbackDraft && <FeedbackDraftCard message={message} />}
          {run && <LeveArranged message={message} />}
          {run?.artifactIds && <ReplyFiles message={message} leve />}
          {run?.artifactIds && <TestPictures message={message} />}
          {agent && run?.services?.map((name) => <ServiceCard key={name} agentId={agent.id} name={name} />)}
          {agent && run?.browser && <BrowserCard agentId={agent.id} conversationId={message.conversationId} big={liveBrowser} />}
          <LeftRunning message={message} />
          {run?.status === 'stopped' && <p className="lvm__note">{L('ui.conversation.youStoppedItHere')}</p>}
          {run?.status === 'interrupted' && <p className="lvm__note">{L('ui.conversation.itStoppedHalfwayTheAppClosed')}</p>}
          {run?.error && <p className="lvm__note lvm__note--bad">{run.error}</p>}
          {(resumable || retryable) && (
            <div className="lvm__again">
              {resumable && (
                <button className="lv-btn" onClick={() => continueRun(message.id)}>
                  {L('ui.conversation.continue')}
                </button>
              )}
              {retryable && (
                <button className="lv-btn" onClick={() => retryRun(message.id)}>
                  {L('ui.conversation.tryAgain')}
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
  // An answer goes without a line: the request's chip already says it ended, and whoever asked speaks next.
  // A question stays, open: it is the one thing here waiting on me.
  if (from && cameBack(message)) return unsaid(message, false) ? null : <ReturnedLine message={message} at={from} agent={agent} text={text} components={agentMarkdown} />

  if (folded) return <RequestRow message={message} replies={replies ?? NO_REPLIES} inThread={!!message.threadId} />

  // An agent the server hides from this member (restricted view): a neutral voice, never my own name.
  const ghost = message.author.kind === 'agent' && !agent
  const isMe = !agent && !ghost && !other
  const hasTeamReply = !plain && isMe && !message.threadId && !!replies && (askedHere.length > 0 || replies.some((m) => m.author.kind !== 'system'))
  const name = agent ? agent.name : ghost ? L('ui.conversation.agent') : (other ?? me.name)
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
            <AgentCardButton agentId={agent.id} className="msg__face" tabIndex={-1} label={L('ui.conversation.nameSProfile', { name: agent.name })}>
              <AgentAvatar agent={agent} size={34} busy={message.run?.status === 'working'} />
            </AgentCardButton>
          ) : (
            <PersonAvatar id={message.author.kind === 'person' ? message.author.id : undefined} initials={ghost ? 'A' : other ? initials(other) : me.initials} size={34} />
          ))}
      </div>
      <div className="msg__body">
        {/* On a run with a thread of its own, it rides beside the way into the thread (below). */}
        {!editing && !(message.run && replies) && <MessageMenu message={message} alone={!replies} onEdit={() => setEditing(true)} />}
        {!grouped && (
          <div className="msg__head">
            {agent?.deleted ? (
              <span className="msg__author is-deleted" title={L('ui.conversation.nameWasDeleted', { name: agent.name })}>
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
        {/* While it works, what it's doing now, live, where the answer will be. Once it's done, the steps (and the
            replies it went on from) are its activity, under the answer. */}
        {message.run?.status === 'working' && !onCard ? (
          replies ? (
            <div className="msg__anchor">
              <div className="msg__anchor-pin">
                <MessageMenu message={message} alone={false} onEdit={() => setEditing(true)} />
                <ThreadButton message={message} />
              </div>
              <RunBlock message={message} />
            </div>
          ) : (
            <RunBlock message={message} />
          )
        ) : message.run && replies ? (
          <div className="msg__anchor">
            <div className="msg__anchor-pin">
              <MessageMenu message={message} alone={false} onEdit={() => setEditing(true)} />
              <ThreadButton message={message} />
            </div>
          </div>
        ) : null}
        {/* A reply that only handed work on doesn't speak: the line under it says what's going on, and what it wrote is in its activity. */}
        {editing ? (
          <EditMessage message={message} onDone={() => setEditing(false)} />
        ) : text && quiet && !onCard ? null : text ? (
          <ReadingText fold={fold && message.author.kind === 'agent' && message.run?.status !== 'working'}>
            {agent && message.run?.status !== 'working' ? (
              <MessageMarkdown source={message} urlTransform={safeUrl} remarkPlugins={AGENT_PLUGINS} components={agentMarkdown}>{wikiLinks(readable(text))}</MessageMarkdown>
            ) : (
              <MessageMarkdown source={message} urlTransform={safeUrl} remarkPlugins={PLAIN_PLUGINS} components={plainMarkdown}>{wikiLinks(message.author.kind === 'agent' ? readable(text) : text)}</MessageMarkdown>
            )}
            {ytIds.length > 0 && (
              <div className="yt-cards">
                {ytIds.map((id) => <YouTubePreviewCard key={id} id={id} />)}
              </div>
            )}
          </ReadingText>
        ) : null}
        {message.run?.reach && <ReachNote message={message} />}
        {!editing && <Edited message={message} />}
        {onCard && <WorkCard work={followed.work} now={followed.now} />}
        {onCard && <WaitingApprovals refs={stillOut} />}
        {message.run?.result && <ResultCard message={message} />}
        {message.run?.appId && <MiniAppCard appId={message.run.appId} />}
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
          <span className="tag msg__queued" title={L('ui.conversation.startsWhenARunningReplyEnds')}>
            {L('ui.conversation.queuedUntilAReplyEnds')}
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
        {message.run?.memoryIds?.length ? <MemoryNotes ids={message.run.memoryIds} /> : null}
        {message.run?.skillChanges?.length ? <SkillNotes changes={message.run.skillChanges} /> : null}
        {message.run?.routineIds?.length ? <RoutineNotes ids={message.run.routineIds} /> : null}
        {stillOut.filter((d) => !onCard || d.private).map((d) => <DelegationChip key={d.id} at={d} from={agent?.id} asked />)}
        {message.run?.delegation && message.conversationId !== message.run.delegation.conversationId && <DelegationChip at={message.run.delegation} from={agent?.id} />}
        {message.run?.delegation && message.id === message.run.delegation.rootId && <RequestNote at={message.run.delegation} from={agent?.name} />}
        {message.run?.wikiChanges?.map((cid) => <WikiChip key={cid} id={cid} />)}
        {message.run?.artifactIds && <ReplyFiles message={message} onCard={onCard} />}
        {agent && message.run?.services?.map((name) => <ServiceCard key={name} agentId={agent.id} name={name} />)}
        {agent && message.run?.browser && <BrowserCard agentId={agent.id} conversationId={message.conversationId} big={liveBrowser} />}
        {!onCard && <LeftRunning message={message} />}
        {message.run?.status === 'stopped' && <div className="note">{L('ui.conversation.stoppedByYou')}</div>}
        {message.run?.status === 'interrupted' && <div className="note">{L('ui.conversation.interruptedTheAppClosedIn')}</div>}
        {message.run?.error && <div className="note note--error">{message.run.error}</div>}
        {message.run?.errorDetail && (
          <Details label={L('ui.conversation.details')}>
            <div className="mono small" style={{ whiteSpace: 'pre-wrap' }}>
              {message.run.errorDetail}
            </div>
          </Details>
        )}
        {message.run?.status === 'paused' && (
          <div className="note">
            {L('ui.conversation.pausedIHitThisReplysCeiling', { tokens: tokens(message.run.budget ?? 0) })}{' '}
            <span className="muted">{L('ui.conversation.ceilingPerReplyIsSetInSettings')}</span>
          </div>
        )}
        {message.run?.status === 'limit_reached' && agent && overMonthlyLimit(agent.used, agent.limit) && (
          <button className="steps__ask-pill retry msg__hire" onClick={() => navigate({ kind: 'agent', id: agent.id })}>
            {L('ui.conversation.raiseNameSLimit', { name: agent.name })}
          </button>
        )}
        {/* (Not while what it handed on is still out: the line above says that, and the work isn't over.) */}
        {message.run && (
          <div className="msg__record">
            {/* With a result, its card carries the way back into how it was done. */}
            {followed && !onCard ? !message.run.result && <HowItWasDone work={followed.work} now={followed.now} faces list={!message.threadId || inDm} /> : !quiet && !onCard && <Activity message={message} earlier={earlier} quiet={quiet} ended={ended} />}
            {message.run.artifactIds && <TestPictures message={message} />}
          </div>
        )}
        {(hasFooter || resumable || retryable) && (
          <div className="msg__meta">
            {resumable && (
              <button className="steps__ask-pill retry msg__hire" aria-label={L('ui.conversation.continue')} onClick={() => continueRun(message.id)}>
                <Icon name="play" size={11} /><span className="steps__ask-pill__word">{L('ui.conversation.continue')}</span>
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
        {/* In a DM the reply that asked carries the line: under my message it would say it twice. */}
        {!plain && !hasTeamReply && !inDm && message.author.kind === 'person' && !message.threadId && <AskedFromHere message={message} />}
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

const threadPreviewText = (raw: string): string => plainText(readable(raw))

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

  // What the agents did between themselves for it is one line, here as in the thread; the rest is said to the person.
  const steps = useMemo(() => workIn(replies, message.id, asked), [replies, message.id, asked])
  const spoken = useMemo(() => (steps.length ? spokenIn(replies, message.id, asked) : replies), [steps, replies, message.id, asked])
  const team = useStore(teamMode)
  const inbox = useStore((s) => s.inbox)
  const mineToAnswer = useMine()
  const elsewhere = useMemo(() => asked.filter((d) => d.threadId !== message.id), [asked, message.id])
  const line = useMemo(() => {
    const pending = (d: Delegation): 'you' | 'other' | undefined => {
      const asks = d.asking && !d.askingTold ? d.asking : undefined
      const approval = d.approval && approvals.some((a) => a.id === d.approval && a.state === 'pending') ? d.approval : undefined
      if (!asks && !approval) return undefined
      return !team || inbox.questions.some((q) => q.id === asks) || inbox.approvals.some((a) => a.id === approval) ? 'you' : 'other'
    }
    const parts = [...partsOfSteps(steps, mineToAnswer), ...partsOfDelegations(elsewhere, pending)]
    return parts.length ? lineOf(parts, (id) => agents.find((a) => a.id === id)?.name ?? L('ui.conversation.agent')) : undefined
  }, [steps, elsewhere, approvals, agents, team, inbox, mineToAnswer])
  const [showSteps, setShowSteps] = useState(false)

  const said = spoken.filter((m) => m.author.kind !== 'system')
  const done = said.filter((m) => m.run?.status !== 'working')
  const working = said.filter((m) => m.run?.status === 'working')
  const nameOf = (m: Message): string => {
    const a = m.author
    return a.kind === 'agent' ? (agents.find((x) => x.id === a.id)?.name ?? L('ui.conversation.agent')) : a.kind === 'person' ? (mine(a) ? L('ui.conversation.you') : someone(a.id)) : L('ui.conversation.routine')
  }
  const busy = [...new Set(working.map(nameOf))]
  const atWork = busy.length > 0 || line?.tone === 'is-live'
  const asks = said.findLast((m) => m.run?.status === 'waiting_input' || m.run?.status === 'waiting_approval')
  const last = done.at(-1)
  // What the work came to, by whoever asked for it; a thread with none shows the last thing said.
  const worded = done.filter((m) => threadPreviewText(m.text).length > 0)
  const closing = steps.length ? resultsIn(worded, steps) : []
  const lastWithText = worded.at(-1)
  const fresh = open ? 0 : done.filter((m) => !mine(m.author) && saidAt(m) > seen).length

  // Lead speaker: prefer the currently working agent, else the latest agent who spoke, else latest author, else delegator.
  // (On work done between agents, the one that brings the result, whoever else spoke after it.)
  const leadMsg = working.findLast((m) => m.author.kind === 'agent') ?? closing.at(-1) ?? said.findLast((m) => m.author.kind === 'agent') ?? said.at(-1)
  const leadAuthor = leadMsg?.author
  const leadAgent =
    leadAuthor?.kind === 'agent'
      ? agents.find((x) => x.id === leadAuthor.id)
      : asked[0]
        ? agents.find((x) => x.id === asked[0]!.from) ?? agents.find((x) => x.id === asked[0]!.to)
        : undefined
  const leadName = leadAgent?.name ?? (leadMsg ? nameOf(leadMsg) : L('ui.conversation.team'))
  const leadBusy = !!leadAgent && working.some((m) => m.author.kind === 'agent' && m.author.id === leadAgent.id)
  const liveStep = working.length === 1 ? runStep(working[0]!.run) : undefined
  const preview = (closing.length ? closing : lastWithText ? [lastWithText] : []).map((m) => threadPreviewText(m.text)).join(' ')

  const pendingApprovals = asked
    .map((d) => (d.state === 'open' && d.approval ? approvals.find((a) => a.id === d.approval && a.state === 'pending') : undefined))
    .filter((a): a is Approval => !!a)

  // How the whole piece of work stands, in one word on the card: what a person reads first.
  const anyOpen = asked.some((d) => d.state === 'open')
  const unfinished = asked.some((d) => d.state === 'failed')
  // One called off along the way (asked by mistake, no longer needed) didn't stop the work whoever asked went on to close.
  const stoppedShort = asked.some((d) => d.state === 'cancelled' && !(asked.some((x) => x.state === 'done') && replies.some((m) => m.run?.status === 'done' && !m.run.handed && !m.run.delegation && (m.run.startedAt ?? m.at) >= (d.endedAt ?? d.createdAt))))
  const standing = asks || pendingApprovals.length > 0
    ? { tone: 'is-warn', text: asks?.run?.status === 'waiting_input' ? L('ui.conversation.workNeedsYou') : L('ui.conversation.workWaitingApproval') }
    : atWork || anyOpen
      ? { tone: 'is-live', text: L('ui.conversation.workUnderWay') }
      : unfinished
        ? { tone: 'is-warn', text: L('ui.conversation.workNotFinished') }
        : stoppedShort
          ? { tone: '', text: L('ui.conversation.workStopped') }
        : asked.length > 0 || done.length > 0
          ? { tone: 'is-done', text: L('ui.conversation.workDone') }
          : null
  const tags = useMemo(() => [...asked].sort((a, b) => a.createdAt - b.createdAt), [asked])

  const go = (): void => openThread(message.id)
  const job = useMemo(() => replies.findLast((m) => m.author.kind === 'agent' && m.run?.job && !m.run.handed && !m.run.delegation)?.run?.job, [replies])
  const followed = useFollowed(job)
  const result = closing.findLast((m) => m.run?.result) ?? (lastWithText?.run?.result ? lastWithText : undefined)
  const aria = done.length > 0 ? L('ui.conversation.openTheThreadReplieslabel', { repliesLabel: repliesLabel(done.length) }) : L('ui.conversation.openTheThread')

  const count = done.length > 0 ? repliesLabel(done.length) : L('ui.conversation.viewThread')
  if (followed && isLive(followed.work))
    return (
      <div className="thread-reply-row">
        <WorkCard work={followed.work} now={followed.now}>
          <button type="button" className="work-card__thread" onClick={go} aria-label={aria}>
            {fresh > 0 && <span className="thread-link__dot" aria-label={L('ui.conversation.freshNew', { fresh })} />}
            {open ? L('ui.conversation.threadOpen') : count}
            <Icon name="chevron" size={12} />
          </button>
        </WorkCard>
        {pendingApprovals.map((a) => (
          <ApprovalCard key={a.id} approval={a} compact />
        ))}
      </div>
    )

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
            {message.title && (
              <span className="thread-reply__title-row">
                <span className="thread-reply__title">{message.title}</span>
                {standing && (
                  <span className={`work-state ${standing.tone}`}>
                    <i />
                    {standing.text}
                  </span>
                )}
              </span>
            )}
            <span className="thread-reply__head">
              {fresh > 0 && <span className="thread-link__dot" aria-label={L('ui.conversation.freshNew', { fresh })} />}
              <span className="thread-reply__name">{leadName}</span>
              {!atWork && last && <span className="thread-reply__ago">{ago(saidAt(last))}</span>}
              {!message.title && standing && (
                <span className={`work-state ${standing.tone}`}>
                  <i />
                  {standing.text}
                </span>
              )}
              <span className="thread-reply__cta">
                {open ? (
                  L('ui.conversation.threadOpen')
                ) : done.length > 0 ? (
                  <>
                    {repliesLabel(done.length)}
                    {fresh > 0 && <span className="thread-link__fresh">{L('ui.conversation.freshNew2', { fresh })}</span>}
                  </>
                ) : (
                  L('ui.conversation.viewThread')
                )}
                <Icon name="chevron" size={12} />
              </span>
            </span>
            {/* (A step that waits on the person says so on the work's line, right below.) */}
            {line?.waitsOnYou && (!asks || steps.some((x) => x.replies.includes(asks))) ? null : asks ? (
              <span className="thread-reply__status is-asking">
                {asks.run!.status === 'waiting_input'
                  ? asks.run!.askedTo && asks.run!.askedTo !== you
                    ? L('ui.conversation.nameofAskedSomeoneSomething', { nameOf: nameOf(asks), someone: someone(asks.run!.askedTo) })
                    : L('ui.conversation.nameofAskedYouSomething', { nameOf: nameOf(asks) })
                  : L('ui.conversation.nameofAsksForApproval', { nameOf: nameOf(asks) })}
              </span>
            ) : busy.length > 0 && line?.tone !== 'is-live' ? (
              <span className="thread-reply__status is-live">
                <i className="thread-reply__live-dot" aria-hidden />
                <span className="shimmer">
                  {busy.length === 1 && liveStep
                    ? `${L('ui.conversation.replying')} · ${lowerFirst(liveStep)}`
                    : L('ui.conversation.busy2AreReplying', { busy: busy.join(' e '), busyCount: busy.length, busy2: busy.join(' and ') })}
                </span>
              </span>
            ) : preview ? (
              <span className="thread-reply__preview">{preview}</span>
            ) : null}
          </span>
        </button>
        {followed && !result && <HowItWasDone work={followed.work} now={followed.now} faces list />}
        {line && !followed && (
          <div className="thread-reply__work">
            <WorkLine line={line} open={showSteps} {...(tags.length ? { onToggle: () => setShowSteps(!showSteps) } : {})} />
            {showSteps && (
              <ol className="thread-reply__dels asked-here work-steps">
                {tags.map((d) => (
                  <li className="delegation-row" key={d.id}>
                    <DelegationTag d={d} />
                    <DelegationActions delegation={d} />
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}
        {pendingApprovals.map((a) => (
          <div key={a.id} className="thread-reply__approval">
            <ApprovalCard approval={a} compact />
          </div>
        ))}
      </div>
      {result && <ResultCard message={result} />}
    </div>
  )
}

// What a request asked, in a few words, when it has no title yet: its first sentence, without the "@x, um pedido:".
const askedInShort = (text: string): string => firstSentence(text.replace(/^@\S+?,\s*(um pedido|a request):\s*/i, ''), 70)

function DelegationTag({ d }: { d: Delegation }): ReactNode {
  const to = useStore((s) => agentById(s, d.to))
  const channel = useStore((s) => s.conversations.find((c) => c.id === d.conversationId))
  const person = useStore((s) => (d.private && d.requestedBy ? personName(s, d.requestedBy).split(' ')[0] : undefined))
  const approval = useStore((s) => (d.state === 'open' && d.approval ? s.approvals.find((a) => a.id === d.approval && a.state === 'pending') : undefined))
  const step = useStore((s) => (d.state === 'open' ? runStep(repliesOf(s, d.conversationId, d.threadId ?? d.rootId).findLast((m) => m.author.kind === 'agent' && m.author.id === d.to)?.run) : undefined))
  const what = useStore((s) => messageById(s, d.rootId, d.conversationId)?.title) || askedInShort(d.text)

  if (d.private) {
    const mine = !!channel
    const label =
      d.state === 'open'
        ? L('ui.conversation.workingInTheDm')
        : d.state === 'done'
          ? L('ui.conversation.doneInTheDm')
          : d.state === 'cancelled'
            ? L('ui.conversation.cancelled')
            : L('ui.conversation.didNotFinish')
    const tone = d.state === 'open' ? 'is-live' : d.state === 'done' ? 'is-done' : d.state === 'cancelled' ? 'is-muted' : 'is-warn'
    const inner = (
      <>
        <Icon name="lock" size={12} />
        <span className="thread-reply__del-name">{to?.name ?? L('ui.conversation.agent')} → {person ?? L('ui.conversation.whoeverAsked')}</span>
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
        ? { tone: 'is-warn', text: L('ui.conversation.hasAQuestion') }
        : approval
          ? { tone: 'is-warn', text: L('ui.conversation.waitingForApproval') }
          : { tone: 'is-live', text: step ? capital(step) : L('ui.conversation.working') }
      : d.state === 'done'
        ? { tone: 'is-done', text: d.endedAt ? L('ui.conversation.doneInRoughly', { roughly: roughly(Math.max(1000, d.endedAt - d.createdAt)) }) : L('ui.conversation.done') }
        : d.state === 'cancelled'
          ? { tone: 'is-muted', text: L('ui.conversation.cancelled') }
          : d.blocked
            ? { tone: 'is-bad', text: `${L('ui.conversation.couldntDoIt')} · ${d.blocked}` }
            : { tone: 'is-warn', text: L('ui.conversation.didNotFinish') }

  return (
    <button
      type="button"
      className={`thread-reply__del is-clickable ${state.tone}`}
      title={d.state === 'open' ? L('ui.conversation.followAlong') : L('ui.conversation.seeWhatItDid')}
      onClick={() => {
        navigate({ kind: 'conversation', id: d.conversationId, message: d.threadId ?? d.rootId })
        openThread(d.threadId ?? d.rootId)
      }}
    >
      <span className={`work-step__mark ${state.tone}`} aria-hidden />
      {to ? <AgentAvatar agent={to} size={18} still /> : <Icon name="users" size={12} />}
      <span className="work-step__what">
        <span className="thread-reply__del-name">{to?.name ?? L('ui.conversation.agent2')}</span>
        {what && <span className="work-step__ask"> · {what}</span>}
        {channel.kind !== 'dm' && channel.id !== d.originConversationId && <span className="thread-reply__del-ch">#{channel.name}</span>}
      </span>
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
      <button className="steps__ask-pill retry msg__hire" aria-label={L('ui.conversation.tryAgain')} onClick={() => retry()}>
        <Icon name="retry" size={11} /><span className="steps__ask-pill__word">{L('ui.conversation.tryAgain')}</span>
      </button>
      <button className="steps__ask-pill retry msg__hire" aria-label={L('ui.conversation.tryWithInstructions')} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Icon name="edit" size={11} /><span className="steps__ask-pill__word">{L('ui.conversation.tryWithInstructions')}</span>
      </button>
      {open && (
        <div className="retry-note">
          <textarea
            aria-label={L('ui.conversation.instructionsForTheNewTry')}
            placeholder={L('ui.conversation.whatShouldBeDifferentThis')}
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
              {L('ui.conversation.tryAgainWithThis')}
            </button>
            <button className="link" onClick={() => { setOpen(false); setNote('') }}>
              {L('ui.conversation.cancel')}
            </button>
            <span className="muted small">{L('ui.conversation.ctrlEnterSends')}</span>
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
              {info?.name ?? L('ui.conversation.routine')}
            </button>
          ) : (
            <span className="msg__author">{info?.name ?? L('ui.conversation.routine')}</span>
          )}
          <span className="tag">{L('ui.conversation.routine2')}</span>
          {info?.late && <span className="tag tag--warn">{L('ui.conversation.lateWasDue')} {time(info.scheduledAt)}</span>}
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
      <button className={`routine-tag ${open ? 'is-open' : ''}`} aria-expanded={open} title={open ? L('ui.conversation.hideWhatTheRoutineAsked') : L('ui.conversation.seeWhatTheRoutineAsked')} onClick={onToggle}>
        <Icon name="clock" size={11} />
        <span className="routine-tag__name">{info?.name ?? L('ui.conversation.routine')}</span>
        <span className="routine-tag__chev">
          <Icon name="chevron" size={10} />
        </span>
      </button>
      {info?.late && (
        <span className="tag tag--warn" title={L('ui.conversation.itWasDueAtTime', { time: time(info.scheduledAt) })}>
          {L('ui.conversation.late')}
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
          {today ? L('ui.conversation.ranAtTime', { time: time(ask.at) }) : L('ui.conversation.ranOnTime', { time: time(ask.at) })}
        </span>
        {info?.late && (
          <span className="tag tag--warn">
            {L('ui.conversation.lateWasDue')} {time(info.scheduledAt)}
          </span>
        )}
        <span className="grow" />
        {r ? (
          <button className="link" onClick={() => navigate({ kind: 'routines' })}>
            {L('ui.conversation.editRoutine')}
          </button>
        ) : (
          <span>{L('ui.conversation.thisRoutineWasDeleted')}</span>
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
  const what = L('ui.conversation.quietRunsWithNothingNew', { quiet }) + (failed ? L('ui.conversation.failedFailed', { failed }) : '')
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
        <span className="no-news__said">{ok ? reply.text.trim().replace(/\*\*/g, '') : (reply.run?.error ?? L('ui.conversation.failed'))}</span>
        {steps > 0 && <span className="no-news__steps">{L('ui.conversation.stepsSteps', { steps })}</span>}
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
// In an agent's DM, while it works on something another agent asked: one line over the message box, so the person
// who opens the DM knows why it's busy, and a way in. Gone once it's done: the work lives with whoever asked, and in
// Execuções. An approval it waits on is the person's to give, so that one says so.
const DAY_MS = 24 * 60 * 60 * 1000

// In an agent's DM with nothing said in it yet, what it did for the team lately: each request it got, from
// where, how it stands, and a click to the thread where it was done. Without it, a DM where the agent worked
// all day read as empty ("O que você precisa?").
function AgentWorkList({ agent }: { agent: Agent }): ReactNode {
  const now = useNow(false)
  const work = useStore((s) => s.delegations.filter((d) => d.to === agent.id && !d.private && now - (d.endedAt ?? d.createdAt) < DAY_MS))
  const conversations = useStore((s) => s.conversations)
  const agents = useStore((s) => s.agents)
  const titles = useStore((s) => work.map((d) => messageById(s, d.rootId, d.conversationId)?.title))
  if (!work.length) return null
  const rows = work.map((d, i) => ({ d, title: titles[i] })).sort((a, b) => (b.d.endedAt ?? b.d.createdAt) - (a.d.endedAt ?? a.d.createdAt)).slice(0, 12)
  const placeOf = (d: Delegation): string => {
    const c = conversations.find((x) => x.id === d.originConversationId)
    if (!c) return ''
    if (c.kind !== 'dm') return `#${c.name}`
    const owner = agents.find((a) => a.id === c.members[0])
    return owner ? L('ui.conversation.dmOfName', { name: owner.name }) : ''
  }
  const stateOf = (d: Delegation): { tone: string; text: string } =>
    d.state === 'open'
      ? { tone: 'is-live', text: L('ui.conversation.workUnderWay') }
      : d.state === 'done'
        ? { tone: 'is-done', text: L('ui.conversation.workDone') }
        : d.state === 'cancelled'
          ? { tone: '', text: L('ui.conversation.cancelled') }
          : { tone: 'is-warn', text: L('ui.conversation.workNotFinished') }
  return (
    <section className="agent-work" aria-label={L('ui.conversation.whatNameDidLately', { name: agent.name })}>
      <h3 className="agent-work__head">
        {L('ui.conversation.whatNameDidLately', { name: agent.name })}
        <span>{L('ui.conversation.nRequests', { n: work.length })}</span>
      </h3>
      <ul className="agent-work__list">
        {rows.map(({ d, title }) => {
          const st = stateOf(d)
          return (
            <li key={d.id}>
              <button
                type="button"
                className="agent-work__row"
                onClick={() => {
                  navigate({ kind: 'conversation', id: d.conversationId, message: d.threadId ?? d.rootId })
                  openThread(d.threadId ?? d.rootId)
                }}
              >
                <span className="agent-work__what">
                  <b>{title || askedInShort(d.text)}</b>
                  {d.blocked && <small>{d.blocked}</small>}
                </span>
                {placeOf(d) && <span className="agent-work__from">{placeOf(d)}</span>}
                <span className={`work-state ${st.tone}`}>
                  <i />
                  {st.text}
                </span>
                <span className="agent-work__when">{time(d.endedAt ?? d.createdAt)}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function TeamWorkStrip({ agent }: { agent: Agent }): ReactNode {
  const open = useStore((s) => s.delegations.filter((d) => d.to === agent.id && d.state === 'open' && !d.private))
  const askers = useStore((s) => s.agents)
  const waiting = useStore((s) => open.find((d) => d.approval && s.approvals.some((a) => a.id === d.approval && a.state === 'pending')))
  const now = useNow(open.length > 0)
  if (!open.length) return null
  const first = waiting ?? open[0]!
  const from = askers.find((a) => a.id === first.from)?.name ?? L('ui.conversation.agent2')
  const go = (): void => openThread(first.threadId ?? first.rootId)
  const text = waiting
    ? L('ui.conversation.nameWaitsForYou', { name: agent.name })
    : open.length > 1
      ? L('ui.conversation.nameIsHelpingCount', { name: agent.name, count: open.length })
      : L('ui.conversation.nameIsHelpingFrom', { name: agent.name, from })
  return (
    <div className={`team-work ${waiting ? 'is-waiting' : ''}`} role="status">
      <i className="team-work__dot" />
      <span className="team-work__text">{text}</span>
      {!waiting && <span className="team-work__since">{duration(Math.max(0, now - first.createdAt))}</span>}
      <button className="link" onClick={go}>
        {L('ui.conversation.see')}
      </button>
    </div>
  )
}

// Replies that go on from one before it (`run.continues`: an approval decided, handed work back) fold into the
// last of them: `hidden` are the ones folded, `earlier` what each shown reply carries in its activity. Only a
// reply with nothing of its own left to show folds (no card, no question, no files), only by the same agent in
// the same place, and never across a message of a person's: what was said between them keeps its order.
// `said`: replies that already speak to the person in a thread where agents work: nothing folds those.
function continuations(shown: Shown[], said: Set<string>): { hidden: Set<string>; earlier: Map<string, Message[]> } {
  const hidden = new Set<string>()
  const earlier = new Map<string, Message[]>()
  const latest = new Map<string, Message>() // a chain's first reply → its newest
  const chainOf = new Map<string, string>() // a reply → its chain's first reply
  let personSince = new Set<string>() // chains a person's message came after
  for (const item of shown) {
    if (item.kind !== 'message') continue
    const m = item.message
    if (m.author.kind === 'person') {
      personSince = new Set(latest.keys())
      continue
    }
    if (m.author.kind !== 'agent' || !m.run) continue
    const head = m.run.continues ? (chainOf.get(m.run.continues) ?? m.run.continues) : undefined
    const prev = head ? latest.get(head) : undefined
    if (head && prev && !personSince.has(head) && prev.author.kind === 'agent' && prev.author.id === m.author.id && prev.threadId === m.threadId && !said.has(prev.id) && onlyWords(prev)) {
      hidden.add(prev.id)
      earlier.set(m.id, [...(earlier.get(prev.id) ?? []), prev])
      earlier.delete(prev.id)
      latest.set(head, m)
      chainOf.set(m.id, head)
      continue
    }
    latest.set(m.id, m)
    chainOf.set(m.id, m.id)
  }
  return { hidden, earlier }
}

// Steps that errored: red only when the reply itself didn't end well. On one that did, they were part of
// the way there (a command run again, a file looked for elsewhere), so they're said plainly, in grey.
function FailedNote({ failed, settled }: { failed: number; settled: boolean }): ReactNode {
  if (failed <= 0) return null
  if (settled) return <span className="steps__note">{L('ui.conversation.stepsErroredOnTheWay', { n: failed })}</span>
  return <span className="steps__failed">{failed} {L('ui.conversation.failed2')}</span>
}

// What a reply did to get there, one click under it: its steps, and the replies it went on from with what they
// wrote on the way and the work they handed on. Folded by default: the answer is what's read.
function Activity({ message, earlier, quiet, ended }: { message: Message; earlier: Message[]; quiet: boolean; ended: string[] }): ReactNode {
  const [open, setOpen] = useState(false)
  const run = message.run!
  const working = run.status === 'working'
  const turns = working ? earlier : [...earlier, message]
  const steps = turns.reduce((n, m) => n + stepViews(m.run?.steps ?? []).filter((v) => v.kind === 'step').length, 0)
  const failed = turns.reduce((n, m) => n + failedRows(stepViews(m.run?.steps ?? [])), 0)
  // While it works, the live line above is all there is to see; the record comes once it's done.
  if (working) return null
  if (!turns.length || (!steps && !earlier.length && !(quiet && message.text.trim()) && !ended.length)) return <Thought message={message} working={false} />
  const start = (earlier[0] ?? message).at
  const took = !working && run.endedAt ? run.endedAt - start : 0
  return (
    <div className={`activity ${open ? 'is-open' : ''}`}>
      <button type="button" className="activity__toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>{took > 0 ? L('ui.conversation.workedForTime', { time: roughly(took) }) : L('ui.conversation.seeActivity')}</span>
        <Icon name="chevron" size={11} />
        <FailedNote failed={failed} settled={run.status === 'done'} />
      </button>
      {open && (
        <ol className="activity__body">
          {turns.map((m) => (
            <ActivityTurn key={m.id} message={m} said={m !== message || quiet} ended={m === message ? ended : undefined} />
          ))}
        </ol>
      )}
      {!working && <Thought message={message} working={false} />}
    </div>
  )
}

function ActivityTurn({ message, said, ended }: { message: Message; said: boolean; ended?: string[] }): ReactNode {
  const agentId = message.author.kind === 'agent' ? message.author.id : undefined
  const handed = (message.run?.delegations ?? []).filter((d, i, all) => all.findIndex((x) => x.id === d.id) === i && !d.private && !workedHere(message, d) && (!ended || ended.includes(d.id)))
  const components = useMemo(() => ({ pre: CodeBlock, a: localLinkFor(message.id), span: MentionSpan }), [message.id])
  const hasSteps = stepViews(message.run?.steps ?? []).some((v) => v.kind === 'step')
  if (!hasSteps && !(said && message.text.trim()) && !handed.length) return null
  return (
    <li className="activity__turn">
      <span className="activity__time">{time(message.at)}</span>
      <div className="activity__what">
        {hasSteps && <RunSteps message={message} initiallyOpen />}
        {said && message.text.trim() && (
          <div className="md activity__said">
            <MessageMarkdown source={message} urlTransform={safeUrl} remarkPlugins={AGENT_PLUGINS} components={components}>{wikiLinks(readable(message.text))}</MessageMarkdown>
          </div>
        )}
        {handed.map((d) => <DelegationChip key={d.id} at={d} from={agentId} asked />)}
      </div>
    </li>
  )
}

function DecidedApproval({ approval }: { approval: Approval }): ReactNode {
  const [open, setOpen] = useState(false)
  const by = useStore((s) => (approval.decidedBy ? personName(s, approval.decidedBy) : undefined))
  const team = useStore(teamMode)
  // The same words as the card it opens: a call that failed never reads as a green "approved".
  const status = approvalStatus(approval, false)
  const what = approval.connectorId === COFRE ? (typeof approval.args['name'] === 'string' ? L('ui.conversation.nomeKey', { keyName: approval.args['name'] }) : L('ui.conversation.loginForSite', { site: String(approval.args['site'] ?? '') })) : approval.tool === ACCESS_REQUEST ? L('ui.conversation.accessToConnectorname', { connectorName: approval.connectorName }) : isConnectRequest(approval) ? L('ui.conversation.connectornameAccount', { connectorName: approval.connectorName }) : serviceAsked(approval) ? approval.connectorName : approval.connectorId === COMPUTADOR ? L('ui.conversation.commandOnTheComputer') : toolWords(approval.tool)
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
          {L('ui.conversation.continue')}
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
    const said = names.length === 1 ? L('ui.conversation.namesWillAnswer', { names: names[0] }) : L('ui.conversation.names2WillAnswer', { names: names.join(', depois '), names2: names.join(', then ') })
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

const repliesLabel = (n: number): string => L('ui.conversation.nReplies', { n })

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
  const label = L('ui.conversation.replyInThread')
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
    return a.kind === 'agent' ? (agents.find((x) => x.id === a.id)?.name ?? L('ui.conversation.agent3')) : a.kind === 'person' ? (mine(a) ? L('ui.conversation.you') : someone(a.id)) : L('ui.conversation.routine2')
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
        <button className={`thread-link ${open ? 'is-open' : ''} ${asks ? 'is-asking' : ''}`} onClick={go} aria-label={L('ui.conversation.openTheThreadReplieslabel', { repliesLabel: repliesLabel(done.length) })}>
          {fresh > 0 && <span className="thread-link__dot" aria-label={L('ui.conversation.freshNew', { fresh })} />}
          <Faces authors={authors} busy={new Set(working.flatMap((m) => (m.author.kind === 'agent' ? [m.author.id] : [])))} />
          {asks ? (
            <span className="thread-link__asks">
              {asks.run!.status === 'waiting_input' ? (asks.run!.askedTo && asks.run!.askedTo !== you ? L('ui.conversation.nameofAskedSomeoneSomething', { nameOf: nameOf(asks), someone: someone(asks.run!.askedTo) }) : L('ui.conversation.nameofAskedYouSomething', { nameOf: nameOf(asks) })) : L('ui.conversation.nameofAsksForApproval', { nameOf: nameOf(asks) })}
            </span>
          ) : busy.length > 0 ? (
            <span className="shimmer">{L('ui.conversation.busy2AreReplying', { busy: busy.join(' e '), busyCount: busy.length, busy2: busy.join(' and ') })}</span>
          ) : (
            <strong key={done.length} className="thread-link__count">
              {repliesLabel(done.length)}
              {fresh > 0 && <span className="thread-link__fresh">{L('ui.conversation.freshNew2', { fresh })}</span>}
            </strong>
          )}
          {!busy.length && !asks && last && (
            <span className="thread-link__when">
              <span className="thread-link__ago">{ago(saidAt(last))}</span>
              <span className="thread-link__see">{L('ui.conversation.viewThread')}</span>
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
// Something open over a thread that Esc closes first: a menu, a window, a popover (a reply's pill).
export const escTakenAbove = (): boolean => document.querySelector('.modal, .menu, .mention-menu, .lightbox, .popover__panel') != null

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
  const delegations = useStore((s) => s.delegations)
  const leve = useStore(isLeve)
  // Agents at work for each other are on their line (BackstageLine), not in the count or in who is replying.
  const spoken = useMemo(() => (leve ? replies : spokenIn(replies, rootId, delegations)), [leve, replies, rootId, delegations])
  const said = spoken.filter((m) => m.author.kind !== 'system' && m.run?.status !== 'working').length
  const replying = [...new Set(spoken.flatMap((m) => (m.run?.status === 'working' && m.author.kind === 'agent' ? [m.author.id] : [])))].map((id) => agents.find((a) => a.id === id)?.name ?? L('ui.conversation.agent3'))
  // Open, the thread is seen as it goes; closed, up to when it closed.
  const latest = replies.at(-1)?.at
  useEffect(() => {
    seeThread(rootId)
    return () => seeThread(rootId)
  }, [rootId, latest])
  // Esc closes it, unless something on top (a menu, a window) takes the key first.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented || escTakenAbove()) return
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
            {L('ui.conversation.replying2AreReplying', { replying: replying.join(' e '), replyingCount: replying.length, replying2: replying.join(' and ') })}
          </span>
        ) : (
          <span key={said}>{said > 0 ? repliesLabel(said) : L('ui.conversation.noRepliesYet')}</span>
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
        <strong className="side-panel__title">{L('ui.conversation.thread')}</strong>
        <span className="side-panel__where">{L('ui.conversation.inTitle', { title })}</span>
        <span className="grow" />
        {root && (
          <button
            className={`icon-btn ${showSummary ? 'is-active' : ''}`}
            title={L('ui.conversation.whatThisThreadHasCovered')}
            aria-label={L('ui.conversation.threadSummary')}
            aria-pressed={showSummary}
            onClick={() => setShowSummary(!showSummary)}
          >
            <Icon name="book" size={14} />
          </button>
        )}
        {root && replies.length > 0 && (
          <button
            className={`icon-btn ${root.threadArchivedAt ? 'is-active' : ''}`}
            title={root.threadArchivedAt ? L('ui.messageMenu.bringTheThreadBack') : L('ui.messageMenu.archiveTheThread')}
            aria-label={root.threadArchivedAt ? L('ui.messageMenu.bringTheThreadBack') : L('ui.messageMenu.archiveTheThread')}
            onClick={() => void archiveThread(root.id, !root.threadArchivedAt)}
          >
            <Icon name="archive" size={14} />
          </button>
        )}
        <WidenButton />
        <button className="icon-btn" title={L('ui.conversation.close')} aria-label={L('ui.conversation.closeTheThread')} onClick={() => openPanel(null)}>
          <Icon name="x" size={14} />
        </button>
      </header>
      {root?.conversationId === conv.id ? (
        <>
          {showSummary && <ThreadSummaryPanel root={root} replies={replies} onClose={() => setShowSummary(false)} />}
          <MessageList rootId={rootId} key={rootId} messages={replies} conversationId={conv.id} lead={lead} {...(focusId ? { focus: focusId } : {})} {...(focusKey ? { focusKey } : {})} />
          <Composer conversationId={conv.id} threadId={rootId} members={members} {...(onJump ? { onJump } : {})} placeholder={L('ui.conversation.replyInThread2')} />
        </>
      ) : looked === rootId || root ? (
        <p className="empty">{L('ui.conversation.thatMessageIsNoLongerHere')}</p>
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
        title={copied ? L('ui.conversation.copied') : L('ui.conversation.copy')}
        aria-label={copied ? L('ui.conversation.copied') : L('ui.conversation.copyCode')}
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
  const label = (g: ItemGroup): string => g.state || L('ui.conversation.other')
  return (
    <div className="items">
      <div className="items__head">
        <span className="items__title">{list.title ? <InlineMd text={list.title} /> : L('ui.conversation.totalItems', { total: list.total })}</span>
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
                      {L('ui.conversation.seeRowscountMore', { rowsCount: g.rows.length - ITEMS_SHOWN })}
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
  const kind = draftKind(d, L('ui.conversation.email'))
  return (
    <div className="draft">
      <div className="draft__head">
        <Icon name={d.subject || /e-?mail/i.test(d.via ?? '') ? 'mail' : 'send'} size={13} />
        <span className="draft__kind">{kind ? `${L('ui.conversation.draft')} · ${kind}` : L('ui.conversation.draft')}</span>
        <span className="draft__count">{L('ui.conversation.bodycountCharacters', { bodyCount: d.body.length })}</span>
        <button className={`btn btn--sm draft__copy ${copied === 'body' ? 'is-copied' : ''}`} onClick={() => copy('body', d.body)}>
          <Icon name={copied === 'body' ? 'check' : 'copy'} size={13} /> {copied === 'body' ? L('ui.conversation.copied') : L('ui.conversation.copyText')}
        </button>
      </div>
      {d.to && (
        <div className="draft__row">
          <span className="draft__label">{L('ui.conversation.to')}</span>
          <span>{d.to}</span>
        </div>
      )}
      {d.subject && (
        <div className="draft__row">
          <span className="draft__label">{L('ui.conversation.subject')}</span>
          <span className="draft__subject">{d.subject}</span>
          <button className="icon-btn icon-btn--sm draft__copy-subject" title={copied === 'subject' ? L('ui.conversation.copied') : L('ui.conversation.copyTheSubject')} aria-label={L('ui.conversation.copyTheSubject')} onClick={() => copy('subject', d.subject!)}>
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
      title={L('ui.conversation.conversationSummary')}
      summary={conv.summary}
      at={conv.summaryAt}
      ready={since > SUMMARY_WINDOW}
      notYet={L('ui.conversation.lastSummarywindowMessages', { summaryWindow: SUMMARY_WINDOW })}
      empty={L('ui.conversation.pastSummarymaxafterMessages', { summaryMaxAfter: SUMMARY_MAX_AFTER })}
      hint={L('ui.conversation.inAThreadAgentsReadOnlyThe', { hasSummary: !!conv.summary, since })}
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
      title={L('ui.conversation.threadSummary')}
      summary={s?.text}
      at={s?.at}
      ready={since > 0}
      notYet={L('ui.conversation.nothingNewSinceTheSummary')}
      empty={L('ui.conversation.afterAFewIdleMinutesThis')}
      hint={L('ui.conversation.agentsInOtherThreadsFind', { summaryMaxAfter: SUMMARY_MAX_AFTER })}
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
        <span className="muted small">{p.at ? L('ui.conversation.updatedTime', { time: time(p.at) }) : L('ui.conversation.noneYet')}</span>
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
          {busy ? L('ui.conversation.summarizing') : L('ui.conversation.summarizeNow')}
        </button>
        <button className="icon-btn" title={L('ui.conversation.close')} onClick={p.onClose}>
          <Icon name="x" size={14} />
        </button>
      </div>
      {p.summary !== undefined || changed ? <textarea rows={6} value={text} readOnly={!p.onSave} onChange={(e) => setText(e.target.value)} /> : <p className="muted small">{p.empty}</p>}
      <div className="row row--between">
        <span className="hint">{p.hint}</span>
        {changed && p.onSave && (
          <button className="btn btn--sm btn--primary" onClick={() => p.onSave?.(text)}>
            {L('ui.conversation.saveSummary')}
          </button>
        )}
      </div>
    </div>
  )
}

// What an agent kept or scheduled in a reply: one small pill, with what's in it (and its undo) a click away.
function NotePill({ icon, label, children }: { icon: IconName; label: string; children: ReactNode }): ReactNode {
  return (
    <div className="note-pill-row">
      <Popover label={<><Icon name={icon} size={12} />{label}</>} className="note-pill" panelClass="note-pop">
        {() => children}
      </Popover>
    </div>
  )
}

// The memories saved in this reply, under one pill. One waiting for my yes stays a card of its own:
// it needs me.
export function MemoryNotes({ ids }: { ids: string[] }): ReactNode {
  const all = useStore((s) => s.memories)
  const memories = ids.flatMap((id) => all.filter((m) => m.id === id)) // gone ones (discarded, deleted) drop out
  const kept = memories.filter((m) => m.state !== 'pending')
  return (
    <>
      {kept.length > 0 && (
        <NotePill icon="book" label={kept.every((m) => m.state === 'forgotten') ? L('ui.conversation.forgotNMemories', { n: kept.length }) : L('ui.conversation.keptNMemories', { n: kept.length })}>
          {kept.map((m) => (
            <div key={m.id} className={`note-pop__item note-pop__item--${m.state}`}>
              <p className="note-pop__text">{m.text}</p>
              {m.state === 'active' ? (
                <button className="link" onClick={() => forgetMemory(m.id)}>
                  {L('ui.conversation.undo')}
                </button>
              ) : (
                <span className="muted small">{m.state === 'archived' ? L('ui.conversation.laterUpdated') : L('ui.conversation.forgotten')}</span>
              )}
            </div>
          ))}
        </NotePill>
      )}
      {memories
        .filter((m) => m.state === 'pending')
        .map((m) => (
          <div key={m.id} className="memory-chip memory-chip--pending">
            <Icon name="book" size={13} />
            <span className="memory-chip__label">{L('ui.conversation.wantsToKeep')}:</span>
            <span className="memory-chip__text">{m.text}</span>
            <button className="btn btn--xs btn--primary" onClick={ownClick(() => decideMemory(m.id, true))}>
              {L('ui.conversation.keep')}
            </button>
            <button className="btn btn--xs btn--ghost" onClick={ownClick(() => decideMemory(m.id, false))}>
              {L('ui.conversation.discard')}
            </button>
          </div>
        ))}
    </>
  )
}

// The skills this reply made or changed on its own (Agent.skillsAuto), under one pill: what each is for, and Desfazer
// for an admin while nothing changed it since.
export function SkillNotes({ changes }: { changes: SkillChange[] }): ReactNode {
  const all = useStore((s) => s.skills)
  const admin = useStore(amAdmin)
  const shown = changes.flatMap((c) => all.filter((k) => k.id === c.id).map((k) => ({ c, k }))) // one deleted since drops out
  if (!shown.length) return null
  return (
    <NotePill icon="spark" label={shown.length === 1 ? L('ui.conversation.savedTheSkillName', { name: shown[0]!.k.name, isNew: shown[0]!.c.version === undefined }) : L('ui.conversation.savedNSkills', { n: shown.length })}>
      {shown.map(({ c, k }) => (
        <div key={k.id} className="note-pop__item">
          <p className="note-pop__text">
            <strong>{k.name}</strong> · {k.description}
          </p>
          <span className="row">
            <button className="link" onClick={() => navigate({ kind: 'skills' })}>
              {L('ui.conversation.seeInSkills')}
            </button>
            {k.state !== 'active' || k.updatedAt !== c.at ? (
              <span className="muted small">{k.state === 'archived' ? L('ui.conversation.archivedSkill') : L('ui.conversation.changedSince')}</span>
            ) : (
              admin && (
                <button className="link" onClick={() => (c.version === undefined ? archiveSkill(k.id, true) : restoreSkill(k.id, c.version))}>
                  {L('ui.conversation.undo')}
                </button>
              )
            )}
          </span>
        </div>
      ))}
    </NotePill>
  )
}

// Work handed to an agent below (src/shared/org.ts): where it went, and a way there. `asked`: on the
// Under a request, where it was delivered: how it stands, and where its answer goes. One quiet line.
function RequestNote({ at, from }: { at: DelegationRef; from?: string }): ReactNode {
  const d = useStore((s) => s.delegations.find((x) => x.id === at.id))
  const state = requestState(d)
  return (
    <div className="request-note" title={at.private ? L('ui.conversation.resultStaysHereThereOnly') : L('ui.conversation.whatThisThreadEndsWithGoes', { from, hasFrom: from != null })}>
      <Icon name="users" size={12} />
      <span>{from ? L('ui.conversation.requestFromFrom', { from }) : L('ui.conversation.request')}</span>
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
        <strong>{agent?.name ?? L('ui.conversation.agent')}</strong> {answer ? L('ui.conversation.answered') : L('ui.conversation.hasAQuestion2')}
      </p>
      <button className="link" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? L('ui.conversation.fold') : answer ? L('ui.conversation.seeTheAnswer') : L('ui.conversation.seeTheQuestion')}
      </button>
      {seen && (
        <button
          className="link"
          onClick={() => {
            navigate({ kind: 'conversation', id: at.conversationId, message: at.threadId ?? at.rootId })
            openThread(at.threadId ?? at.rootId)
          }}
        >
          {L('ui.conversation.openTheThread')}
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

// An agent carrying on, by itself, in its DM with whoever asked (continue_in_dm), for what needs that person's own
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
      ? { tone: 'is-live', text: L('ui.conversation.workingInTheDm') }
      : d.state === 'done'
        ? { tone: 'is-done', text: L('ui.conversation.doneInTheDm') }
        : d.state === 'cancelled'
          ? { tone: '', text: L('ui.conversation.cancelled') }
          : d.blocked
            ? { tone: 'is-bad', text: `${L('ui.conversation.couldntDoIt')} · ${d.blocked}` }
            : { tone: 'is-warn', text: L('ui.conversation.didNotFinish') }
  return (
    <div className="memory-chip delegation-chip delegation-chip--private">
      <Icon name="lock" size={13} />
      <span className="memory-chip__text">
        {agent?.name ?? L('ui.conversation.agent')} → {person ?? L('ui.conversation.whoeverAsked')}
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
          title={L('ui.conversation.onlyYouCanOpenItEveryone')}
          onClick={() => {
            navigate({ kind: 'conversation', id: at.conversationId, message: at.threadId ?? at.rootId })
            openThread(at.threadId ?? at.rootId)
          }}
        >
          {L('ui.conversation.open')}
        </button>
      ) : (
        <span className="muted small">{L('ui.conversation.onlyWhoeverAskedOpensIt', { person, hasPerson: person != null })}</span>
      )}
      <DelegationActions delegation={d} />
    </div>
  )
}

// Under the card of a piece of work: the approvals its colleagues stopped on, decided right here.
function WaitingApprovals({ refs }: { refs: DelegationRef[] }): ReactNode {
  const waiting = useStore((s) => refs.flatMap((r) => {
    const d = s.delegations.find((x) => x.id === r.id)
    return d?.state === 'open' && d.approval ? s.approvals.filter((a) => a.id === d.approval && a.state === 'pending') : []
  }))
  return waiting.map((a) => <ApprovalCard key={a.id} approval={a} compact />)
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
      ? asked ? L('ui.conversation.passedToTheHead') : L('ui.conversation.fromTheRequestToTheHead')
      : kind === 'sector' && to
        ? asked ? L('ui.conversation.askedSectorname2', { sectorName: sectorName(to, 'Setor de'), sectorName2: sectorName(to, 'Sector of') }) : L('ui.conversation.fromTheRequestToSectorname2', { sectorName: sectorName(to, 'Setor de'), sectorName2: sectorName(to, 'Sector of') })
        : undefined
  const channel = useStore((s) => s.conversations.find((c) => c.id === at.conversationId))
  if (!channel) return null // a channel this person doesn't see, or one that's gone
  const state = !d
    ? null
    : d.state === 'open'
      ? d.asking
        ? { tone: 'is-warn', text: L('ui.conversation.hasAQuestion') }
        : approval
          ? { tone: 'is-warn', text: L('ui.conversation.waitsForYou') }
          : { tone: 'is-live', text: step ? capital(step) : L('ui.conversation.working') }
      : d.state === 'done'
        ? { tone: 'is-done', text: d.endedAt ? L('ui.conversation.doneInRoughly', { roughly: roughly(Math.max(1000, d.endedAt - d.createdAt)) }) : L('ui.conversation.done') }
        : d.state === 'cancelled'
          ? { tone: '', text: L('ui.conversation.cancelled') }
          : d.blocked
            ? { tone: 'is-bad', text: `${L('ui.conversation.couldntDoIt')} · ${d.blocked}` }
            : { tone: 'is-warn', text: L('ui.conversation.didNotFinish') }
  const pill = (
    <div className="memory-chip delegation-chip">
      {to ? <AgentAvatar agent={to} size={16} still /> : <Icon name="users" size={13} />}
      {label ? (
        <>
          <span className="memory-chip__label">{label}</span>
          {kind === 'up' && <span className="memory-chip__text">{to?.name}</span>}
        </>
      ) : (
        <>
          {!asked && <span className="memory-chip__label">{L('ui.conversation.fromTheRequestTo')}</span>}
          <span className="memory-chip__text delegation-chip__who">{to?.name ?? L('ui.conversation.agent2')}</span>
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
        {d && d.state !== 'open' ? L('ui.conversation.seeTheConversation') : L('ui.conversation.followAlong2')}
      </button>
    </div>
  )
  return (
    <>
      {d?.state === 'open' ? (
        <div className="delegation-row delegation-row--chip">
          {pill}
          <DelegationActions delegation={d} />
        </div>
      ) : pill}
      {approval && <ApprovalCard approval={approval} compact />}
    </>
  )
}

// The routines scheduled in this reply, under one pill.
export function RoutineNotes({ ids }: { ids: string[] }): ReactNode {
  const all = useStore((s) => s.routines)
  const routines = ids.flatMap((id) => all.filter((r) => r.id === id)) // deleted ones drop out
  if (!routines.length) return null
  return (
    <NotePill icon="clock" label={L('ui.conversation.scheduledNRoutines', { n: routines.length })}>
      {routines.map((r) => (
        <div key={r.id} className="note-pop__item">
          <p className="note-pop__text">{r.name}</p>
          <span className="muted small">
            {describeSchedule(r.schedule)} · {r.enabled && r.nextAt ? L('ui.conversation.nextWhen', { when: when(r.nextAt) }) : finished(r, Date.now()) ? L('ui.conversation.alreadyRan') : L('ui.conversation.off')}
          </span>
          <span className="note-pop__actions">
            <button className="link" onClick={() => navigate({ kind: 'routines' })}>
              {L('ui.conversation.see')}
            </button>
            <button className="link" onClick={() => removeRoutine(r.id)}>
              {L('ui.conversation.undo')}
            </button>
          </span>
        </div>
      ))}
    </NotePill>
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
  const who = agentName ?? L('ui.conversation.agent4')
  if (!team || !target)
    return (
      <div className={`question ${answered ? 'is-answered' : ''}`}>
        <span className="question__label">{answered ? L('ui.conversation.asked') : L('ui.conversation.questionForYou')}</span>
        <p>{question}</p>
        {!answered && <span className="hint">{L('ui.conversation.yourNextMessageHereIsThe')}</span>}
      </div>
    )
  const toMe = target.id === you
  if (answered)
    return (
      <div className="question is-answered">
        <span className="question__label">
          {toMe ? L('ui.conversation.asked') : L('ui.conversation.askedName', { name: target.name })}
          {answerer && ` · ${L('ui.conversation.answeredByName', { name: answerer.name })}`}
        </span>
        <p>{question}</p>
        {/* Answered by someone else while this person was typing: what they wrote stays, and says why it didn't go. */}
        {text.trim() && (
          <>
            <input className="grow" readOnly value={text} aria-label={L('ui.conversation.yourAnswerNotSent')} />
            {!answerer && <span className="note note--error">{error || L('ui.conversation.thatQuestionWasAlreadyAnswered')}</span>}
          </>
        )}
      </div>
    )
  if (waiting?.confirm === 'pending')
    return (
      <div className="question">
        <span className="question__label">{L('ui.conversation.whoWantsToAskName', { who, name: target.name })}</span>
        <p>{question}</p>
        <span className="hint">{L('ui.conversation.nameSeesTheQuestionOnlyNever', { name: target.name })}</span>
        <div className="row question__actions">
          <button className="btn btn--primary btn--sm" onClick={ownClick(() => confirmQuestion(id, true))}>
            {L('ui.conversation.goAheadAndAskName', { name: target.name })}
          </button>
          <button className="btn btn--sm" onClick={ownClick(() => confirmQuestion(id, false))}>
            {L('ui.conversation.dontAsk')}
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
      <span className="question__label">{toMe ? L('ui.conversation.whoAsksYou', { who }) : L('ui.conversation.whoAsksName', { who, name: target.name })}</span>
      <p>{question}</p>
      {toMe && !inbox ? (
        <span className="hint">{L('ui.conversation.yourNextMessageHereIsThe')}</span>
      ) : mayAnswer ? (
        <form className="row question__answer" onSubmit={(e) => (e.preventDefault(), send())}>
          <input className="grow" value={text} placeholder={toMe ? L('ui.conversation.yourAnswer') : L('ui.conversation.answerForName', { name: target.name })} onChange={(e) => (setText(e.target.value), setError(''))} />
          <button className="btn btn--primary btn--sm" disabled={sending || !text.trim()}>
            {L('ui.conversation.answer')}
          </button>
        </form>
      ) : (
        <span className="hint">{L('ui.conversation.waitingForNameToAnswer', { name: target.name })}</span>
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
  const leve = useStore(isLeve)
  const [answering, setAnswering] = useState(false)
  const who = agentName ?? L('ui.conversation.agent4')
  const card = { id, questions: decisions, saved: answers }
  if (cancelled) return <AskCard {...card} mode="done" badge={L('ui.conversation.cancelled2')} cancelled />
  // Leve keeps its own short words over the card.
  const toAnswer = leve ? L('ui.conversation.waitingForYou') : L('ui.conversation.whoNeedsYourAnswer', { who })
  if (!team || !target) return <AskCard {...card} mode={answered ? 'done' : 'answer'} badge={answered ? L('ui.conversation.answered2') : toAnswer} answeredInText={!!answeredInText} />
  const toMe = target.id === you
  const asked = toMe ? L('ui.conversation.whoAsksYou', { who }) : L('ui.conversation.whoAsksName', { who, name: target.name })
  if (answered)
    return <AskCard {...card} mode="done" badge={answerer ? L('ui.conversation.answeredByName', { name: answerer.name }) : L('ui.conversation.answered2')} byline={toMe ? L('ui.conversation.whoAskedYou', { who }) : L('ui.conversation.whoAskedName', { who, name: target.name })} answeredInText={!!answeredInText} />
  if (waiting?.confirm === 'pending')
    return (
      <AskCard {...card} mode="view" badge={L('ui.conversation.whoWantsToAskName', { who, name: target.name })}>
        <p className="ask__note">{L('ui.conversation.nameSeesTheQuestionOnlyNever', { name: target.name })}</p>
        <div className="ask__foot">
          <button className="btn btn--sm" onClick={ownClick(() => confirmQuestion(id, false))}>
            {L('ui.conversation.dontAsk')}
          </button>
          <button className="btn btn--primary btn--sm" onClick={ownClick(() => confirmQuestion(id, true))}>
            {L('ui.conversation.goAheadAndAskName', { name: target.name })}
          </button>
        </div>
      </AskCard>
    )
  if (waiting || (admin && answering)) return <AskCard {...card} mode="answer" badge={waiting ? toAnswer : L('ui.conversation.answeringForName', { name: target.name })} {...(leve || !waiting || !toMe ? { byline: asked } : {})} />
  return (
    <AskCard {...card} mode="view" badge={L('ui.conversation.waitingForName', { name: target.name })} byline={asked}>
      {admin && !inbox && (
        <div className="ask__foot">
          <button className="btn btn--sm" onClick={() => setAnswering(true)}>
            {L('ui.conversation.answerForName', { name: target.name })}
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

// While the whole steps come (a finished reply sends them in brief): one muted line, and a retry if they did not.
export function StepsLoading({ failed, retry }: { failed: boolean; retry: () => void }): ReactNode {
  return failed ? (
    <p className="muted small">
      {L('ui.conversation.couldNotLoadTheSteps')}{' '}
      <button className="link" onClick={retry}>{L('ui.conversation.tryAgain')}</button>
    </p>
  ) : (
    <p className="muted small">{L('ui.conversation.loadingTheSteps')}</p>
  )
}

// A reply's run, quiet: while it works, one line with what it is doing now (in words), the last thing it
// said about its work and the last few things it did; once it's over, one line with what it touched.
// Every step opens on a click. What the run records that isn't something it did (each time the model
// thought, the reply itself, what already has a card) stays out (src/shared/step-view.ts).
// `initiallyOpen`: the whole list from the start (a reply's activity, opened by hand).
export function RunSteps({ message, initiallyOpen = false }: { message: Message; initiallyOpen?: boolean }): ReactNode {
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
  // Held on an approval of mine: it isn't thinking, it's waiting. The card under it says what for.
  const blocked = useStore((s) => working && !!run.approvalId && s.approvals.some((a) => a.id === run.approvalId && a.state === 'pending'))
  const open = toggled ?? (initiallyOpen || (working && stepsOpen))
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
  const total = run.endedAt ? Math.max(0, run.endedAt - (run.startedAt ?? message.at)) : run.steps.reduce((acc, st) => acc + (st.ms ?? 0), 0)
  const failed = failedRows(views)
  const current = working ? doingNow(run.steps) : undefined
  const said = working && !blocked ? lastSaid(views) : undefined
  const recent = working && !open && !blocked ? recentRows(views) : []
  const summary = stepsSummary(views)

  const list = (
    <div className="steps__body">
      {/* One click passes (dragging past the line never folds a run); a double-click folds, and
          so does Enter or Space, whose click carries no count, since a keyboard has no double-click. */}
      <button
        type="button"
        className="steps__rail"
        aria-label={L('ui.conversation.foldTheSteps')}
        title={L('ui.conversation.doubleClickToFoldTheSteps')}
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
          <div className={`steps__live ${blocked ? 'is-blocked' : ''}`}>
            <span className="steps__pulse" />
            <span className={`steps__now ${blocked ? '' : 'shimmer'}`}>
              {blocked ? (
                L('ui.conversation.waitingForYou')
              ) : current ? (
                <>
                  {current.label}
                  {current.tag && current.step.tool === 'bash' && !current.step.what && <code className="steps__now-tag">{current.tag}</code>}
                </>
              ) : (
                L('ui.conversation.thinking')
              )}
            </span>
            {!blocked && <span className="steps__elapsed">{duration(Math.max(0, now - (run.startedAt ?? message.at)))}</span>}
            <button
              type="button"
              className="steps__steer-pill"
              aria-expanded={steerOpen}
              title={L('ui.conversation.sayHowToGoOnWithoutStopping')}
              onClick={() => setSteerOpen((v) => !v)}
            >
              <Icon name="pointer" size={11} /> {L('ui.conversation.steer')}
            </button>
            <button type="button" className="btn btn--xs btn--ghost steps__stop" onClick={() => stopRun(message.id)}>
              <Icon name="stop" size={11} /> {L('ui.conversation.stop')}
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
              {leve ? `${L('ui.conversation.seeHowItWasDone')} · ${rows} ${L('ui.conversation.steps', { rows })}` : summary || L('ui.conversation.rowsSteps', { rows })}
              {total > 0 && !leve && ` · ${roughly(total)}`}
            </span>
            <FailedNote failed={failed} settled={run.status === 'done'} />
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
        {working && !open && !blocked && finished > recent.length && (
          <button type="button" className="link steps__all" onClick={() => setOpen(true)}>
            {L('ui.conversation.seeAllFinishedSteps', { finished })}
          </button>
        )}
        {open && list}
        <Thought message={message} working={working} />
      </div>
      {working && steerOpen && (
        <div className="steps__steer">
          <div className="steps__steer-note">
            <textarea
              aria-label={L('ui.conversation.instructionsForTheCurrent')}
              placeholder={L('ui.conversation.howShouldItGoOn')}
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
                {L('ui.conversation.steer')}
              </button>
              <button
                className="link"
                onClick={() => {
                  setSteerOpen(false)
                  setSteerNote('')
                }}
              >
                {L('ui.conversation.cancel')}
              </button>
              <span className="muted small">{L('ui.conversation.ctrlEnterSends')}</span>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

// "Rodou os testes" → "rodou os testes", after a " · "; a name that starts with capitals ("GitHub", "PR") stays.
const lowerFirst = (t: string): string => (/^\p{Lu}\p{Ll}/u.test(t) ? t.charAt(0).toLocaleLowerCase(locale()) + t.slice(1) : t)

// How long a finished reply took, to the minute once it's over one: "2 min", "40s".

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
    <div className={`thought${open ? ' is-open' : ''}${working ? ' is-working' : ''}`} aria-label={L('ui.conversation.whatTheAgentIsThinking')}>
      <button
        type="button"
        className="thought__head"
        aria-expanded={open}
        title={open ? L('ui.conversation.collapseReasoning') : L('ui.conversation.showReasoning')}
        onClick={() => setAsked(!open)}
      >
        {/* The word alone names the block, in both states: in English it is the same word while it
            thinks and once it is over, and the Portuguese keeps the pair it already had there. The
            chevron that opens the block comes after the word, never before it, so the line starts
            with what it is rather than with a control. */}
        <span className="thought__label">{L('ui.conversation.thinking2', { hasWorking: !!working })}</span>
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
// Kept while the reply's words stream: they aren't in the message, which is another object once its run
// changes; the clock, the approvals and the thinking wake the steps by themselves.
export const RunBlock = memo(function RunBlock({ message }: { message: Message }): ReactNode {
  return <RunSteps message={message} />
})

// Every tool of the agent's own browser is named browser_… (BROWSER_TOOL_NAMES, src/core/browser.ts).
const BROWSER_TOOL = 'browser_'

function StepRow({ view, message }: { view: StepRowView; message: Message }): ReactNode {
  const step = view.step
  // A call that ran on a person's own account (a connector each person connects) says whose: "sua conta" to them.
  // A step of the agent's browser that ran in a person's own profile says it the same way: "seu perfil".
  const inBrowser = !!step.tool && toolName(step.tool).startsWith(BROWSER_TOOL) // a step from before the tools moved to English too
  const you = useStore((s) => s.you)
  const account = useStore((s) => {
    if (!step.account) return undefined
    const theirs = personName(s, step.account).split(' ')[0]
    if (inBrowser) return step.account === s.you ? L('ui.conversation.yourProfile') : L('ui.conversation.theirsSProfile', { theirs })
    return step.account === s.you ? L('ui.conversation.yourAccount') : L('ui.conversation.theirsSAccount', { theirs })
  })
  // The approval this step waited on: by its id, or the reply's own when the step is from before steps said it.
  const approval = useStore((s) => (view.decision ? s.approvals.find((a) => a.id === (view.decision!.approvalId ?? message.run?.approvalId)) : undefined))
  const decidedBy = useStore((s) => (approval?.decidedBy && approval.decidedBy !== s.you ? personName(s, approval.decidedBy).split(' ')[0] : undefined))
  const [whole, setWhole] = useState(false)
  const [allInput, setAllInput] = useState(false)
  const [allOutput, setAllOutput] = useState(false)
  // The whole output is kept apart from the message and asked for on the click: it goes to whoever
  // the reply was for and to admins, so the button shows only for them.
  const [outputText, setOutputText] = useState<{ text?: string; error?: string }>({})
  const mayExpand = useStore((s) => !!step.outputMore && (amAdmin(s) || message.run?.by === s.you))
  const expandOutput = (): void => {
    setAllOutput(!allOutput)
    if (allOutput || outputText.text !== undefined) return
    void stepOutput(message.id, step.id).then(
      (r) => setOutputText({ text: r.text }),
      (e: unknown) => setOutputText({ error: e instanceof Error ? e.message : String(e) })
    )
  }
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
          <code className={`step__input${allInput ? ' is-whole' : ''}`} title={allInput ? undefined : L('ui.conversation.seeAll')} onClick={() => setAllInput(!allInput)}>
            <span className="step__clamp">{step.input}</span>
          </code>
        )}
        {step.error && <span className="step__output">{step.error}</span>}
      </li>
    )
  // What it asked and what came back wait behind a click on the row: a count of rows or items is the
  // only result that reads at a glance, so it alone shows beside the name.
  const counted = countedOutput(step.output)
  const hidden = !!step.input || (!!step.output && !counted) || mayExpand
  const decision = view.decision
  const mark = decision
    ? decision.state === 'pending'
      ? L('ui.conversation.waitingForApproval')
      : decision.state === 'approved'
        ? decidedBy ? L('ui.conversation.approvedByDecidedby', { decidedBy }) : approval?.decidedBy || approval ? L('ui.conversation.approvedByYou') : L('ui.conversation.approved')
        : decision.state === 'refused'
          ? decidedBy ? L('ui.conversation.refusedByDecidedby', { decidedBy }) : L('ui.conversation.refused')
          : L('ui.conversation.expiredWithNoDecision')
    : undefined
  return (
    <li className={`step step--${view.status}${step.error || (more && hidden) || card ? ' step--why' : ''}`}>
      <span className="step__icon">
        {view.status === 'running' ? <span className="spinner" /> : <Icon name={view.status === 'done' ? 'check' : 'x'} size={12} />}
      </span>
      {hidden ? (
        <button type="button" className="step__label step__open" aria-expanded={more} title={more ? L('ui.conversation.hideTheDetails') : L('ui.conversation.seeWhatItAskedAndWhatCame')} onClick={() => setMore(!more)}>
          {view.label}
        </button>
      ) : (
        <span className="step__label">{view.label}</span>
      )}
      {step.note ? <span className="step__note">{step.note}</span> : view.tag && <code className="step__detail">{view.tag}</code>}
      {step.keys?.map((k) => (
        <span key={k} className="step__key" title={L('ui.conversation.vaultKeyUsedInThisCommand')}>
          <Icon name="key" size={11} />
          {k}
        </span>
      ))}
      {account && (
        <span
          className="step__key step__account"
          title={
            !inBrowser
              ? L('ui.conversation.thisCallRanOnThePersonsOwn')
              : step.account === you
                ? L('ui.conversation.itRanInYourProfileOfTheBrowser')
                : L('ui.conversation.itRanInThePersonsOwnProfile')
          }
        >
          {account}
        </span>
      )}
      {view.unasked && (
        <span className="step__unasked" title={view.unasked === 'always' ? L('ui.conversation.changedSomethingWithoutAsking') : L('ui.conversation.changedSomethingWithoutAsking2')}>
          {L('ui.conversation.noAsk')}
        </span>
      )}
      {view.retried > 0 && (
        <span className="step__retried" title={L('ui.conversation.toolFailedAndTheAgentGot')}>
          {view.retried === 1 ? L('ui.conversation.n1Retry') : L('ui.conversation.retriedRetries', { retried: view.retried })}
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
        <code className={`step__input${allInput ? ' is-whole' : ''}`} title={allInput ? undefined : L('ui.conversation.seeAll')} onClick={() => setAllInput(!allInput)}>
          <span className="step__clamp">{step.input}</span>
        </code>
      )}
      {more && step.output && (!counted || mayExpand) && (
        <span className="step__output">
          → {step.output}
          {mayExpand && (
            <button type="button" className="step__expand" aria-expanded={allOutput} onClick={expandOutput}>
              {allOutput ? L('ui.conversation.hide') : L('ui.conversation.expand')}
            </button>
          )}
        </span>
      )}
      {more && allOutput && mayExpand && outputText.text !== undefined && (
        <pre className="step__output-full">{outputText.text}</pre>
      )}
      {more && allOutput && mayExpand && outputText.error && (
        <span className="step__error is-whole" role="alert">{outputText.error}</span>
      )}
      {step.error && (
        // Why it failed, in the tool's words: a few lines, the whole of it on a click.
        <span className={`step__error${whole ? ' is-whole' : ''}`} title={whole ? undefined : L('ui.conversation.seeAll')} onClick={() => setWhole(!whole)}>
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
      <button className="receipt__line" onClick={() => setOpen(!open)} title={L('ui.conversation.seeReceipt')}>
        {tokens(total)} tokens
      </button>
      {open && (
        <dl className="receipt__table">
          <dt>{L('ui.conversation.model')}</dt>
          <dd>{model?.label ?? receipt.model}</dd>
          <dt>{L('ui.conversation.time')}</dt>
          <dd>{duration(receipt.ms)}</dd>
          <dt>{L('ui.conversation.input')}</dt>
          <dd>{tokens(receipt.inputTokens - receipt.cacheReadTokens)}</dd>
          <dt title={L('ui.conversation.readingFromCacheCostsAbout')}>{L('ui.conversation.fromCacheCounts10')}</dt>
          <dd>{tokens(receipt.cacheReadTokens)}</dd>
          <dt>{L('ui.conversation.output')}</dt>
          <dd>{tokens(receipt.outputTokens)}</dd>
          <dt>{L('ui.conversation.engine')}</dt>
          <dd>{model ? ENGINES[model.engine].label : '—'}</dd>
          {receipt.apiCostUsd !== undefined && (
            <>
              <dt title={L('ui.conversation.whatThisUsageWouldCostOn')}>{L('ui.conversation.apiEquivalent')}</dt>
              <dd>{usd(receipt.apiCostUsd)}</dd>
            </>
          )}
        </dl>
      )}
    </div>
  )
}

const capital = (t: string): string => t.charAt(0).toLocaleUpperCase(locale()) + t.slice(1)

// What the card leads with (issue #252, direction A): the action, and the one thing it lands on.
// Where the app can't name a target reliably it says only the action — the exact arguments are
// still below, so nothing is invented to fill the line.
function approvalFace(approval: Approval): { action: string; target?: string } {
  const s = (k: string): string => (typeof approval.args[k] === 'string' ? String(approval.args[k]) : typeof approval.args[k] === 'number' ? String(approval.args[k]) : '')
  if (approval.tool === ACCESS_REQUEST) {
    const rw = approval.args['level'] === 'read_write'
    return { action: rw ? L('ui.conversation.readAndWriteIn') : L('ui.conversation.read'), target: approval.connectorName }
  }
  // A command it described ("Ler as assinaturas no Stripe"): the description is the action.
  if ((approval.connectorId === COMPUTADOR || approval.tool === 'node_bash') && s('description').trim()) return { action: capital(s('description').trim()) }
  if (approval.connectorId === COMPUTADOR) {
    const kinds = shellActions(s('command'))
    return { action: kinds.length ? capital(kinds.map(actionVerb).join(L('ui.conversation.and2'))) : L('ui.conversation.runACommand') }
  }
  if (approval.tool === 'open_pr') return { action: L('ui.conversation.openAPullRequestIn'), target: s('repo') || undefined }
  if (approval.connectorId === 'apps') {
    const app = s('app')
    if (s('text')) return { action: L('ui.conversation.confirm'), target: `“${s('text')}”${app ? ` ${L('ui.conversation.in')} ${app}` : ''}` }
    if (s('key')) return { action: L('ui.conversation.press'), target: `${s('key')}${app ? ` ${L('ui.conversation.in')} ${app}` : ''}` }
    const target = s('target')
    return { action: L('ui.conversation.click'), target: `${target ? `“${target}”` : L('ui.conversation.spotOnTheScreen')}${app ? ` ${L('ui.conversation.in')} ${app}` : ''}` }
  }
  if (captchaAsked(approval)) return { action: L('ui.conversation.solveTheCaptchasOf'), target: captchaAsked(approval)! }
  if (approval.connectorId === 'navegador') {
    // The page it lands on is part of what's being approved: the card has no other line that says it.
    const target = s('target')
    const page = s('url').replace(/^https?:\/\//, '').slice(0, 60)
    return { action: s('key') ? L('ui.conversation.press') : L('ui.conversation.click'), target: `${target ? `“${target}”` : L('ui.conversation.spotOnTheScreen')}${page ? ` ${L('ui.conversation.on')} ${page}` : ''}` }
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
  if (isConnectRequest(approval) && approval.state === 'approved') return { text: L('ui.conversation.accountConnected'), tone: 'ok' }
  if (isConnectRequest(approval) && approval.state === 'refused') return { text: L('ui.conversation.notNow'), tone: 'muted' }
  if (serviceAsked(approval) && approval.state === 'approved') return { text: L('ui.connectorStore.connected2'), tone: 'ok' }
  if (serviceAsked(approval) && approval.state === 'refused') return { text: L('ui.conversation.notNow'), tone: 'muted' }
  if (approval.state === 'pending') return { text: mayDecide ? L('ui.conversation.waitingForYou') : L('ui.conversation.waitingForApproval2'), tone: 'wait' }
  if (approval.state === 'refused') return { text: L('ui.conversation.refused2'), tone: 'error' }
  if (approval.state === 'expired') return { text: L('ui.conversation.expired'), tone: 'muted' }
  // No result but an outcome: a grant, a key, an app's action the agent makes next, or a row from
  // before this field (whose failures only its outcome can tell). Without either, it's on its way.
  if (!approval.result && historyStatus(approval) === 'failed') return { text: L('ui.conversation.failed3'), tone: 'error' }
  if (!approval.result) return { text: approval.outcome ? L('ui.conversation.approved2') : L('ui.conversation.approvedWaitingForResult'), tone: 'ok' }
  if (approval.result === 'done') return { text: L('ui.conversation.completed'), tone: 'ok' }
  if (approval.result === 'error') return { text: L('ui.conversation.failed3'), tone: 'error' }
  return { text: L('ui.conversation.approvedDidntRun'), tone: 'muted' }
}

export function ApprovalCard({ approval, compact }: { approval: Approval; compact?: boolean }): ReactNode {
  // A key or a login asked for (request_key): pasted in its own card, never approved like a call.
  if (approval.connectorId === COFRE) return <KeyRequestCard approval={approval} {...(compact ? { compact } : {})} />
  // A person asked to connect their own account (request_account): connected in its own card, never approved by hand.
  if (isConnectRequest(approval)) return <ConnectAccountCard approval={approval} {...(compact ? { compact } : {})} />
  if (serviceAsked(approval)) return <ServiceRequestCard approval={approval} {...(compact ? { compact } : {})} />
  if (approval.tool === ACCESS_REQUEST && approval.state === 'pending') return <AccessRequestCard approval={approval} {...(compact ? { compact } : {})} />
  if (approval.state === 'pending' && !approval.highRisk && !approval.account) return <UseRequestCard approval={approval} {...(compact ? { compact } : {})} />
  return <CallApprovalCard approval={approval} {...(compact ? { compact } : {})} />
}

// One use of a connector given "asking before each use" (Agent.askFirst): in words, like the access it came
// from. Who wants it, for what, what exactly would run one click away, and a way to stop being asked.
function UseRequestCard({ approval, compact }: { approval: Approval; compact?: boolean }): ReactNode {
  const agent = useStore((s) => agentById(s, approval.agentId))
  const asksFirst = !!agent?.askFirst?.includes(approval.connectorId)
  const mayDecide = useStore((s) => canDecide(s, approval))
  const team = useStore(teamMode)
  const own = useStore((s) => !!messageById(s, approval.messageId, approval.conversationId)?.run?.own) // nothing is allowed for good from work nobody asked for
  const [asking, setAsking] = useState(false)
  const [unconfirmed, setUnconfirmed] = useState(false)
  if (!asksFirst || !mayDecide || team || own) return <CallApprovalCard approval={approval} {...(compact ? { compact } : {})} />
  const name = agent?.name ?? L('ui.conversation.agent')
  const decide = (how: 'approved' | 'refused', always?: boolean): void => {
    if (asking) return
    setAsking(true)
    setUnconfirmed(false)
    void decideApproval(approval.id, how, undefined, always).then((ok) => {
      setAsking(false)
      setUnconfirmed(!ok)
    })
  }
  const command = typeof approval.args['command'] === 'string' ? approval.args['command'] : JSON.stringify(approval.args, null, 2)
  return (
    <div className={`access-ask ticket ${compact ? 'access-ask--compact' : ''}`} data-approval={approval.id}>
      <h3 className="access-ask__title" tabIndex={-1}>{L('ui.conversation.nameWantsToUseConnector', { name, connector: approval.connectorName })}</h3>
      {approval.why && <p className="access-ask__why">{approval.why}</p>}
      <Details label={L('ui.conversation.seeDetails')}>
        <pre className="access-ask__run">{command}</pre>
      </Details>
      <div className="access-ask__actions ticket__foot">
        <button className="btn btn--primary" disabled={asking} onClick={ownClick(() => decide('approved'))}>
          {L('ui.conversation.allowThisOnce')}
        </button>
        <button className="btn btn--ghost" disabled={asking} onClick={ownClick(() => decide('refused'))}>
          {L('ui.conversation.notNow')}
        </button>
        <span className="approval__grow" />
        <button className="link small" disabled={asking} title={L('ui.conversation.nameUsesItWithoutAsking', { name, connector: approval.connectorName })} onClick={ownClick(() => decide('approved', true))}>
          {L('ui.conversation.allowAlways')}
        </button>
        {unconfirmed && <span className="approval__unconfirmed">{L('ui.conversation.couldntConfirmTheDecision')}</span>}
      </div>
    </div>
  )
}

// An agent asking for a connector, in words: who wants it, for what, and what giving it lets it do. A connector
// that can't only read (PostHog's one `exec`) says reading and changing come together there, and offers it
// "asking before each use". Whoever may not decide here sees the full card, with who does.
function AccessRequestCard({ approval, compact }: { approval: Approval; compact?: boolean }): ReactNode {
  const agent = useStore((s) => agentById(s, approval.agentId))
  const mayDecide = useStore((s) => canDecide(s, approval))
  const team = useStore(teamMode)
  const [asking, setAsking] = useState(false)
  const [unconfirmed, setUnconfirmed] = useState(false)
  if (!mayDecide || team) return <CallApprovalCard approval={approval} {...(compact ? { compact } : {})} />
  const name = agent?.name ?? L('ui.conversation.agent')
  const rw = approval.args['level'] === 'read_write'
  const both = rw && approval.args['noReadOnly'] === true
  const decide = (how: 'approved' | 'refused', askEach?: boolean): void => {
    if (asking) return
    setAsking(true)
    setUnconfirmed(false)
    void decideApproval(approval.id, how, undefined, false, askEach).then((ok) => {
      setAsking(false)
      setUnconfirmed(!ok)
    })
  }
  return (
    <div className={`access-ask ticket ${compact ? 'access-ask--compact' : ''}`} data-approval={approval.id}>
      <h3 className="access-ask__title" tabIndex={-1}>{L('ui.conversation.nameWantsToUseConnector', { name, connector: approval.connectorName })}</h3>
      {approval.why && <p className="access-ask__why">{approval.why}</p>}
      {both ? (
        <p className="access-ask__warn">{L('ui.conversation.connectorHasNoReadOnlyMode', { name, connector: approval.connectorName })}</p>
      ) : (
        <p className="access-ask__level">{rw ? L('ui.conversation.toLookAndToChangeThere', { connector: approval.connectorName }) : L('ui.conversation.onlyToLookChangesNothing')}</p>
      )}
      <div className="access-ask__actions ticket__foot">
        {rw ? (
          <>
            <button className="btn btn--primary" disabled={asking} onClick={ownClick(() => decide('approved', true))}>
              {L('ui.conversation.askEachUse')}
            </button>
            <button className="btn" disabled={asking} onClick={ownClick(() => decide('approved'))}>
              {L('ui.conversation.allowAlways')}
            </button>
          </>
        ) : (
          <button className="btn btn--primary" disabled={asking} onClick={ownClick(() => decide('approved'))}>
            {L('ui.conversation.allowReading')}
          </button>
        )}
        <button className="btn btn--ghost" disabled={asking} onClick={ownClick(() => decide('refused'))}>
          {L('ui.conversation.notNow')}
        </button>
        {unconfirmed && <span className="approval__unconfirmed">{L('ui.conversation.couldntConfirmTheDecision')}</span>}
      </div>
    </div>
  )
}

// The command being approved: whole when it is short, its first lines and a way to all of it when it isn't, so the
// buttons are never a long scroll away on a phone.
function ApprovedCommand({ text }: { text: string }): ReactNode {
  const [all, setAll] = useState(false)
  const [long, setLong] = useState(false)
  const box = useRef<HTMLPreElement>(null)
  useLayoutEffect(() => {
    const el = box.current
    if (el && !all) setLong(el.scrollHeight > el.clientHeight + 2)
  }, [text, all])
  return (
    <div className="approval__run">
      <pre ref={box} className={`approval__command ${all ? 'is-all' : ''}`}>{text}</pre>
      {(long || all) && (
        <button type="button" className="link small" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? L('ui.conversation.seeLessOfTheCommand') : L('ui.conversation.seeTheWholeCommand')}
        </button>
      )}
    </div>
  )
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
  const gone = command ? takenAway(String(approval.args['command'] ?? '')) : []
  // "Sempre permitir": a connector tool for good, or, for a command, that kind of action on that computer.
  // A WhatsApp send: shown as the message itself. "Always" means that conversation's sends go alone, never for a first contact.
  const whatsapp = approval.connectorId === 'whatsapp'
  // It changes who answers alone on the number, which is the admins' to set (Configurações › Celular).
  const admin = useStore(amAdmin)
  // Work nobody asked for (Run.own): each thing it does asks, so nothing is allowed for good from here.
  const own = useStore((s) => !!messageById(s, approval.messageId, approval.conversationId)?.run?.own)
  const sends = whatsapp || (!command && toolActions(approval.tool).includes('send'))
  const canAlways = own ? false : whatsapp ? admin && whatsappAlways(approval) : !runner && alwaysRules(approval).length > 0
  // The agent answers every conversation of the number: "always" lets it answer all of them alone, and says so.
  const everyChat = whatsapp && approval.args['every_chat'] === true
  const alwaysTitle = everyChat
    ? L('ui.conversation.fromNowOnTheAgentSendsOnEvery', { name: agent?.name, hasName: agent?.name != null })
    : whatsapp
    ? L('ui.conversation.fromNowOnTheAgentSendsOn', { name: agent?.name, hasName: agent?.name != null })
    : captchaAsked(approval)
    ? L('ui.conversation.fromNowOnItSolvesTheCaptchasOf', { name: agent?.name, hasName: agent?.name != null, site: captchaAsked(approval) })
    : command
    ? L('ui.conversation.fromNowOnTheAgentDoesItAlone', { name: agent?.name, hasName: agent?.name != null, kinds: kinds.map((k) => kindLabel(k).toLocaleLowerCase(locale())).join(', ') })
    : L('ui.conversation.allowTheAgentToUseToolwords', { name: agent?.name, hasName: agent?.name != null, toolWords: toolWords(approval.tool), connectorName: approval.connectorName })
  const face = approvalFace(approval)
  const status = approvalStatus(approval, mayDecide)
  const idArg = typeof approval.args['id'] === 'string' || typeof approval.args['id'] === 'number' ? String(approval.args['id']) : ''
  // The same target without the quotation marks, with its id: what exactly, on the line under the title.
  const targetMeta = [face.target?.replace(/[“”]/g, ''), idArg ? `ID ${idArg}` : ''].filter(Boolean).join(', ')
  const bound = [
    L('ui.conversation.approvalCoversOnlyThisCall'),
    approval.state === 'pending' ? until(approval.expiresAt) : ''
  ].filter(Boolean).join(' ')
  const mine = !decided && mayDecide
  // An ordinary connector call leads with the reason, in the agent's words, and says the action and its target
  // right under it. Where the action is what must be read first (high risk, a command, a click, a runner, an
  // access), it is the title and the reason comes under it.
  const plain = !approval.highRisk && !whatsapp && !runner && !command && approval.tool !== ACCESS_REQUEST && approval.connectorId !== 'apps' && approval.connectorId !== 'navegador'
  // A long reason is a paragraph, not a title.
  const why = approval.why?.trim() ?? ''
  const reason1st = plain && !!why && why.length <= 140 && !why.includes('\n')
  const showArgs = approval.tool !== ACCESS_REQUEST && approval.connectorId !== 'apps' && approval.connectorId !== 'navegador' && !whatsapp && !runner && !command && summary.shown.length > 0
  // The rest waits behind "Ver detalhes", except when nothing on the card says what it is done to.
  const [open, setOpen] = useState(!decided && !command && (approval.highRisk || (showArgs && (own || !targetMeta))))
  const route = (team || !!approval.account) && <ApprovalRoute approval={approval} agent={agent} requester={requester} decider={decider} you={you} {...(approval.account ? { account: accountOf?.name ?? L('ui.conversation.someoneElse') } : {})} />
  // Mine to decide and asked by me: who it goes to is no news. Anything else is said on the card.
  const routeFolded = mine && !approval.account && !approval.behalf && approval.requestedBy === you

  return (
    <div className={`approval approval--${approval.state} ${mine ? 'ticket' : ''} ${status.tone === 'error' ? 'approval--error' : ''} ${approval.result === 'not_run' ? 'approval--not-run' : ''} ${compact ? 'approval--compact' : ''}`} data-approval={approval.id}>
      {/* Under a message the agent came with by itself, the message right above already says whose this is. */}
      {!(own && mine && !approval.highRisk) && <div className="approval__head">
        <span className="approval__badge">
          <Icon name="shield" size={mine ? 17 : 13} />
          {mine && agent ? L('ui.conversation.nameWaitsForYourApproval', { name: agent.name }) : status.text}
        </span>
        {agent && !mine && <span className="approval__who">{agent.name}</span>}
        <span className="approval__grow" />
        {approval.highRisk && <span className="tag tag--danger">{L('ui.conversation.highRisk')}</span>}
      </div>}
      {/* The heading is what Review focuses: it's where the decision starts. */}
      <h3 className="approval__title" tabIndex={-1}>
        {own && approval.tool === 'whatsapp_send' && typeof approval.args['chat'] === 'string' ? (
          L('ui.conversation.messageReadyFor', { who: approval.args['chat'] })
        ) : whatsapp ? (
          <WhatsAppTitle approval={approval} agent={agent?.name ?? L('ui.conversation.agent')} />
        ) : reason1st ? (
          why.replace(/\.$/, '')
        ) : (
          <>
            {face.action}
            {face.target && (
              <>
                {' '}
                <strong>{face.target}</strong>
              </>
            )}
          </>
        )}
      </h3>
      {approval.why && !reason1st && <p className="approval__why">{approval.why}</p>}
      {approval.checked && <p className="approval__why">{approval.checked}</p>}
      {approval.sources?.length ? (
        <p className="approval__meta">
          <span>
            <span className="muted">{L('ui.conversation.whereItGotIt')}</span>{' '}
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
      {runner && (
        <div className="approval__args small">
          {actions ? (
            <>
              <p className="muted">{L('ui.conversation.actionscountActionsThisCall', { actionsCount: actions.length })}</p>
              {actions.map((a, i) => (
                <p key={i}>
                  <code>{accountLabel(actionLabel(a), a.kind === 'tool' ? a.account : undefined)}</code>
                </p>
              ))}
            </>
          ) : (
            <p>{L('ui.conversation.callOutsideTheDocumented')}</p>
          )}
        </div>
      )}
      {whatsapp && <WhatsAppBody approval={approval} />}
      {/* A command that deletes says what goes, in a line of its own: its words are often about something else. */}
      {command && gone.length > 0 && (
        <p className="approval__gone">
          <span>{L('ui.conversation.takesAway')}</span>
          {gone.slice(0, 4).map((x) => (
            <code key={x}>{x}</code>
          ))}
          {gone.length > 4 && <span>{L('ui.conversation.andNMore', { n: gone.length - 4 })}</span>}
        </p>
      )}
      {command && <ApprovedCommand text={String(approval.args['command'] ?? '')} />}
      {!routeFolded && route}
      <div className="approval__ref">
        <Icon name={onComputer ? 'terminal' : 'plug'} size={16} />
        <span>
          {approval.connectorName}
          {reason1st && ` · ${face.action}`}
          {targetMeta && (
            <>
              {reason1st ? ' ' : ' · '}
              <strong>{targetMeta}</strong>
            </>
          )}
        </span>
        <button type="button" className="approval__more" data-use="ticket_details" aria-expanded={open} onClick={() => setOpen(!open)}>
          {L('ui.conversation.seeDetails')}
          <Icon name="caret" size={13} />
        </button>
      </div>
      {open && (
        <div className="approval__details">
          {showArgs && (
            <div className="approval__args">
              {summary.shown.map(([k, v], i) => (
                <p key={i}>
                  <span className="muted">{k}:</span> {v}
                </p>
              ))}
              {summary.more && !approval.highRisk && <p className="muted">{L('ui.conversation.theresMoreInTheExactDetails')}</p>}
            </div>
          )}
          {routeFolded && route}
          {/* High risk: the exact call shows in full from the start. */}
          {(!command || approval.highRisk) && (
            <Details label={L('ui.conversation.seeExactDetails')} initiallyOpen={approval.highRisk && !decided && !command}>
              <div className="approval__call">
                <code>
                  {approval.connectorName} · {approval.tool}
                </code>
                <pre>{JSON.stringify(approval.args, null, 2)}</pre>
              </div>
            </Details>
          )}
          <p className="approval__bound">{bound}</p>
        </div>
      )}
      {/* Only whose it is to decide stays in words on the card. */}
      {approval.account === you && !decided && <p className="approval__bound">{L('ui.conversation.noAdminAndNotTheAgentsOwner', { name: agent?.name, hasName: agent?.name != null })}</p>}

      {decided ? (
        <div className="approval__decided">
          {approval.state === 'expired' ? L('ui.conversation.expiredWithoutADecision') : L('ui.conversation.refusedByDecidedby2', { state: approval.state, decidedBy })}
          {approval.decidedAt ? ` · ${time(approval.decidedAt)}` : ''}
          {approval.reason ? ` · “${approval.reason}”` : ''}
          {approval.outcome ? ` · ${approval.outcome}` : ''}
        </div>
      ) : !mayDecide ? (
        <div className="approval__decided">
          {approval.account
            ? inProfile
              ? L('ui.conversation.itIsInSomeoneElsesProfile', { name: accountOf?.name, hasName: accountOf?.name != null })
              : L('ui.conversation.accountIsSomeoneElsesOnly', { name: accountOf?.name, hasName: accountOf?.name != null })
            : approval.requestedBy === you
            ? L('ui.conversation.youAskedWaitingForAnAdmin', { name: decider?.name, hasName: decider?.name != null })
            : L('ui.conversation.waitingForAnAdminToDecide', { name: decider?.name, hasName: decider?.name != null, hasDecider: !!decider, name2: decider ? decider.name : undefined })}
        </div>
      ) : refusing ? (
        <form
          className="approval__refuse ticket__foot"
          onSubmit={(e) => {
            e.preventDefault()
            decide('refused', reason.trim() || undefined)
          }}
        >
          <textarea
            autoFocus
            rows={2}
            value={reason}
            placeholder={own ? L('ui.conversation.whatShouldChange') : L('ui.conversation.whyNotTheAgentReadsItAnd', { name: agent?.name, hasName: agent?.name != null })}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="row">
            <button type="button" className="btn btn--ghost" disabled={asking} onClick={() => setRefusing(false)}>
              {L('ui.conversation.cancel')}
            </button>
            <button type="submit" className={`btn ${own ? 'btn--primary' : 'btn--danger'}`} disabled={asking || (own && !reason.trim())}>
              {asking ? L('ui.conversation.submitting') : own ? L('ui.conversation.askForTheChange') : L('ui.conversation.refuse')}
            </button>
          </div>
          {unconfirmed && <span className="approval__unconfirmed">{L('ui.conversation.couldntConfirmTheDecision')}</span>}
        </form>
      ) : (
        <div className="approval__actions ticket__foot">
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
              <span>{asking ? L('ui.conversation.submitting') : L('ui.conversation.holdToApproveHighRiskAction')}</span>
            </button>
          ) : (
            <>
              <button className="btn btn--primary approval__approve" disabled={asking} onClick={ownClick(() => decide('approved'))}>
                {asking ? L('ui.conversation.submitting') : own && sends ? L('ui.conversation.send') : L('ui.conversation.approve')}
              </button>
              <button className="btn approval__refuse-btn" disabled={asking} onClick={() => setRefusing(true)}>
                {own ? L('ui.conversation.changeTheText') : L('ui.conversation.refuse')}
              </button>
              {own && (
                <button className="btn btn--ghost" disabled={asking} onClick={ownClick(() => decide('refused'))}>
                  {L('ui.conversation.notNow')}
                </button>
              )}
              {(canAlways || (forGood && !own)) && <span className="approval__grow" />}
              {canAlways && (
                <button className="btn approval__allow" disabled={asking} title={alwaysTitle} onClick={ownClick(() => decide('approved', undefined, true))}>
                  <span className="approval__allow-label">{everyChat ? L('ui.conversation.approveAndAlwaysSendAlone') : whatsapp ? L('ui.conversation.approveAndAlwaysSendInThis') : L('ui.conversation.approveAndAlwaysAllow')}</span>
                </button>
              )}
              {forGood && !own && (
                <button
                  className="btn approval__allow"
                  disabled={asking}
                  title={L('ui.conversation.allowTheAgentToRunForgood', { name: agent?.name, hasName: agent?.name != null, forGood: forGood.join(', '), connectorName: approval.connectorName })}
                  onClick={ownClick(() => decide('approved', undefined, true))}
                >
                  <span className="approval__allow-label">{L('ui.conversation.approveAndAlwaysAllowForgood', { forGood: forGood.join(', ') })}</span>
                </button>
              )}
            </>
          )}
          {approval.highRisk && (
            <button className="btn approval__refuse-btn" disabled={asking} onClick={() => setRefusing(true)}>
              {L('ui.conversation.refuse')}
            </button>
          )}
          {unconfirmed && <span className="approval__unconfirmed">{L('ui.conversation.couldntConfirmTheDecision')}</span>}
        </div>
      )}
    </div>
  )
}

// "Ana Souza" → "ana" (or "anasouza" when another Ana is here): how the core finds a person by @.
const fold = (t: string): string => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
// Words in a name or a handle. Spaces, hyphens and underscores are all breaks a typed query can cross.
const words = (t: string): string[] => fold(t).split(/[\s_-]+/).filter(Boolean)
// "@mar sil" reaches "Maria Silva": every typed word starts the word in the same place.
const startsWithWords = (text: string, typed: string[]): boolean => {
  const have = words(text)
  return typed.length > 0 && typed.length <= have.length && typed.every((w, i) => have[i]!.startsWith(w))
}

type MentionOption = { key: string; handle: string; name: string; agent?: Agent; person?: Person; outsider?: boolean }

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
  const cap = (t: string): string => t.charAt(0).toLocaleUpperCase(locale()) + t.slice(1)
  const asked = approval.behalf ? cap(approval.behalf) : requester ? (requester.id === you ? L('ui.conversation.yourRequest2') : L('ui.conversation.askedByName', { name: requester.name })) : undefined
  const goes = approval.account
    ? approval.connectorId === 'navegador'
      ? approval.account === you ? L('ui.conversation.itIsInYourProfileOfTheBrowser') : L('ui.conversation.itIsInAccountSProfileOnly', { account })
      : approval.account === you ? L('ui.conversation.accountIsYoursOnlyYouDecide') : L('ui.conversation.accountIsAccountSOnlyAccount', { account })
    : decider ? (decider.id === you ? L('ui.conversation.goesToYouTheAgentsOwner', { name: agent?.name, hasName: agent?.name != null }) : L('ui.conversation.goesToNameTheAgentsOwner', { name: decider.name, name2: agent?.name, hasName: agent?.name != null })) : L('ui.conversation.goesToTheAdmins')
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
const drafts = new Map<string, MessageDraft>()
function draftFor(key: string): MessageDraft {
  let draft = drafts.get(key)
  if (!draft) {
    draft = new MessageDraft()
    drafts.set(key, draft)
  }
  return draft
}
// On a server the page reloads to reconnect (src/server's bridge): the texts are kept in this
// tab for that moment, and come back once. Images aren't: attach them again.
const RELOAD_KEY = 'tucano-drafts'
try {
  const kept = JSON.parse(sessionStorage.getItem(RELOAD_KEY) ?? '{}') as Record<string, string>
  for (const [k, text] of Object.entries(kept)) if (typeof text === 'string' && text.trim()) draftFor(k).setText(text)
  sessionStorage.removeItem(RELOAD_KEY)
} catch {}
// What a conversation's field starts with next time it opens (the introduction leaves the first message there, unsent).
export const setComposerDraft = (key: string, text: string): void => draftFor(key).setText(text)
export function dropOnChat(id: string, files: File[]): void {
  if (!files.length) return
  navigate({ kind: 'conversation', id })
  openPanel(null)
  void draftFor(id).add(files, window.tucano?.upload)
}
export function chatDrop(id: string) {
  return {
    'data-drop-chat': id,
    onDragOver(e: DragEvent<HTMLElement>) {
      if (!e.dataTransfer.types.includes('Files')) return
      e.preventDefault()
      e.currentTarget.classList.add('is-file-target')
    },
    onDragLeave(e: DragEvent<HTMLElement>) {
      e.currentTarget.classList.remove('is-file-target')
    },
    onDrop(e: DragEvent<HTMLElement>) {
      e.currentTarget.classList.remove('is-file-target')
      if (!e.dataTransfer.files.length) return
      e.preventDefault()
      dropOnChat(id, [...e.dataTransfer.files])
    }
  }
}
export const composerDraft = (key: string): string => drafts.get(key)?.read().text ?? ''
const keepForReload = (): void => {
  const texts: Record<string, string> = {}
  for (const [k, d] of drafts) if (d.read().text.trim()) texts[k] = d.read().text
  try {
    sessionStorage.setItem(RELOAD_KEY, JSON.stringify(texts))
  } catch {}
}

type DictationState = 'idle' | 'starting' | 'recording' | 'transcribing'
type DictationControls = { press: () => void; release: () => void; stop: () => void; cancel: () => void; startedAt: () => number }

const NOT_READY = (): string => L('ui.conversation.toDictateClickTheMicrophone')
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
      setNote(L('ui.conversation.tooShortClickSpeakAndClick'))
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
          else setNote(L('ui.conversation.iDidntHearAnythingInThat'))
        },
        (e: unknown) => {
          if (job.current !== id) return
          if (e instanceof NoSound)
            setNote(
              platform === 'mac'
                ? L('ui.conversation.noSoundCameFromTheMicrophone')
                : L('ui.conversation.noSoundCameFromTheMicrophone2')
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
                ? L('ui.conversation.microphoneIsBlockedAllow')
                : L('ui.conversation.microphoneIsBlockedAllow2')
            : name === 'NotFoundError' ? L('ui.conversation.iCouldntFindAMicrophone')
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
          aria-label={L('ui.conversation.dictateMessages')}
          aria-expanded={open}
          title={status.downloading ? L('ui.conversation.downloadingTheVoiceModel') : L('ui.conversation.dictateMessagesTurnOn')}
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
        <button className="icon-btn voice-btn" aria-label={L('ui.conversation.dictateMessages')} onClick={() => setOpen(false)}>
          <Icon name="mic" size={15} />
        </button>
        <VoicePopover status={status} onClose={() => setOpen(false)} />
      </span>
    )
  if (state === 'transcribing')
    return (
      <button className="btn btn--xs" title={L('ui.conversation.cancel')} onClick={controls.cancel}>
        {L('ui.conversation.transcribing')} <Icon name="x" size={11} />
      </button>
    )
  const on = state === 'recording'
  return (
    <span className="voice-wrap">
      <button
        className={`icon-btn voice-btn ${on ? 'is-recording' : ''}`}
        aria-label={on ? L('ui.conversation.finishAndTranscribe') : L('ui.conversation.speak')}
        aria-pressed={on}
        title={on ? L('ui.conversation.clickToFinishEscCancels') : L('ui.conversation.clickToSpeakAndAgainToFinish', { platform })}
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
      <span className="muted"> · {L('ui.conversation.clickToFinish')}</span>
    </span>
  )
}

// The field sizes itself to its text where CSS can (styles.css: field-sizing).
const FIELD_SIZING = typeof CSS !== 'undefined' && CSS.supports('field-sizing', 'content')
const TYPE = ['font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'word-spacing', 'tab-size', 'text-transform', 'text-indent', 'padding']
// Keys that change no text: pressing one while a handle rotates doesn't end the rotation.
const HELD_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Dead', 'Process', 'Unidentified'])

// Whether what the selector finds in this field's own list of messages is on the screen now. The list draws only
// the rows near what is read, so the card is looked for again as it scrolls and as rows come and go.
function useInSight(field: RefObject<HTMLElement | null>, selector: string | undefined): boolean {
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const list = field.current?.closest('.conversation, .side-panel')?.querySelector<HTMLElement>('.messages')
    if (!selector || !list || typeof ResizeObserver === 'undefined' || typeof MutationObserver === 'undefined') return setSeen(false)
    let frame = 0
    const look = (): void => {
      frame = 0
      const card = list.querySelector(selector)?.getBoundingClientRect()
      const view = list.getBoundingClientRect()
      setSeen(!!card && card.height > 0 && card.top < view.bottom - 60 && card.bottom > view.top + 60)
    }
    const ask = (): void => void (frame ||= requestAnimationFrame(look))
    const sizes = new ResizeObserver(ask)
    const rows = new MutationObserver(ask)
    sizes.observe(list)
    rows.observe(list, { childList: true, subtree: true })
    list.addEventListener('scroll', ask, { passive: true })
    look()
    return () => {
      cancelAnimationFrame(frame)
      sizes.disconnect()
      rows.disconnect()
      list.removeEventListener('scroll', ask)
    }
  }, [field, selector])
  return seen
}

// `threadId`: it answers in the thread that message started, not in the conversation.
// `tools`: a screen's own control in the bar (the Tuca's model, on his builder screen), in place of the hint.
// notice: one quiet line tucked above the field (a computer its agent uses is off).
// plain: Leve's field, one line with the send button at its end: no work drawer and no hint under it.
export function Composer({ conversationId, threadId, members, placeholder, tools, notice, onJump, plain = false }: { conversationId: string; threadId?: string; members: Agent[]; placeholder: string; tools?: ReactNode; notice?: ReactNode; onJump?: (messageId: string, threadId?: string) => void; plain?: boolean }): ReactNode {
  const key = threadId ?? conversationId // the draft's
  const draft = draftFor(key)
  const [mention, setMention] = useState<{ query: string; start: number; end: number } | null>(null)
  const [active, setActive] = useState(0)
  // While Tab rotates, the matches stay the ones the first Tab chose, whatever handle is in the field.
  const [rotation, setRotation] = useState<MentionOption[] | null>(null)
  // The handle a Tab or Enter committed: typing prose after its space must not reopen the menu.
  const committed = useRef<{ start: number; handle: string } | null>(null)
  const ref = useRef<HTMLTextAreaElement>(null)
  const focusField = useCallback((): void => void (touchScreen() || ref.current?.focus()), [])
  const { text, setText, items: images, setItems: setImages, note, setNote, add: addFiles, uploading } = useAttachments(focusField, draft)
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
  // In a DM whose last word is the agent's, the card is right there at the end: no strip saying it again.
  const cardInView = useStore((s) => isDmOf(s, conversationId) && !threadId && messagesIn(s, conversationId).at(-1)?.author.kind === 'agent')
  const waitingName = useStore((s) => (waiting[0] ? agentById(s, waiting[0].agentId)?.name : undefined))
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
  // The strip is the way back to a card that is out of sight: with the card on the screen it only repeats it.
  const wrap = useRef<HTMLDivElement>(null)
  const leve = useStore(isLeve)
  const calling = waiting.length > 0 && !plain && !cardInView
  const approvalInSight = useInSight(wrap, !leve && calling && waiting.length === 1 ? `[data-approval="${waiting[0]!.id}"]` : undefined)
  const askInSight = useInSight(wrap, !leve && !calling && asked && !plain ? `[data-id="${asked.id}"] .ask--answer` : undefined)
  const reminding = calling && !approvalInSight

  // What's typed but not sent, per conversation, so leaving a channel and coming
  // back keeps it (like a draft). In memory: closing the app drops the drafts.
  useEffect(() => {
    const save = (): void => keepForReload()
    window.addEventListener('tucano:reloading', save)
    return () => window.removeEventListener('tucano:reloading', save)
  }, [])
  // Opened: only a card a click answers gets the agent's process up already (src/core/runs.ts).
  useEffect(() => typing(conversationId, threadId, true), [conversationId, threadId])
  // Something to send in the field, however it got there (keys, a paste, dictation, a file, a draft left here):
  // what will answer gets ready.
  useEffect(() => {
    if (text.trim() || images.length > 0) typing(conversationId, threadId)
  }, [conversationId, threadId, text, images])
  // A picture right-clicked in a reply, "copy to prompt": it lands here as if it had been dropped,
  // and the draft keeps it from then on.
  useEffect(
    () =>
      onComposerImages(key, (arrived) => {
        setImages((cur) => {
          // Pictures only, and the ceiling is the pictures': a document already in the field keeps its place.
          const all = [...cur, ...(arrived as Attached[])]
          const pics = all.filter((a) => !isFile(a))
          if (pics.length > MAX_IMAGES_PER_MESSAGE) setNote(L('ui.conversation.upToMaximagespermessageImages', { maxImagesPerMessage: MAX_IMAGES_PER_MESSAGE }))
          const room = [...pics.slice(0, MAX_IMAGES_PER_MESSAGE), ...all.filter(isFile)]
          return room
        })
        ref.current?.focus()
      }),
    [key]
  )
  useEffect(() => {
    setMention(null)
    setRotation(null)
    committed.current = null
    if (!touchScreen()) ref.current?.focus()
  }, [key])

  // A file dropped anywhere in the window comes here (and never opens in place of the app).
  // With a thread open there are two fields: a drop on the thread goes to its own.
  const inThread = !!threadId
  const dragging = useFileDrop(
    (e) => !(e.target instanceof Element && e.target.closest('[data-drop-chat]')) && !!(e.target instanceof Element && e.target.closest('.side-panel--thread')) === inThread,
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

  // Members first, then people, then agents outside this conversation: one list, one Tab order.
  const memberIds = new Set(members.map((a) => a.id))
  const candidates: MentionOption[] = [
    ...members.map((a) => ({ key: a.id, handle: a.handle, name: a.name, agent: a })),
    ...(!isDm && team
      ? peopleHandles(people)
          .filter((x) => x.person.id !== you && (readers === undefined || readers.split(' ').includes(x.person.id)))
          .map((x) => ({ key: x.person.id, handle: x.handle, name: x.person.name, person: x.person }))
      : []),
    ...allAgents.filter((a) => !memberIds.has(a.id)).map((a) => ({ key: a.id, handle: a.handle, name: a.name, agent: a, outsider: true }))
  ]
  const matchesOf = (query: string): MentionOption[] => {
    const typed = words(query)
    if (!typed.length) return candidates
    return candidates.filter((o) => startsWithWords(o.name, typed) || startsWithWords(o.handle, typed))
  }
  const shown = rotation ?? (mention ? matchesOf(mention.query) : [])
  const hasOutsider = shown.some((o) => o.outsider)

  const updateMention = (value: string, caret: number): void => {
    const before = value.slice(0, caret)
    let at = -1
    for (let i = before.length - 1; i >= 0; i -= 1)
      if (before[i] === '@' && (i === 0 || /\s/.test(before[i - 1]!))) {
        at = i
        break
      }
    if (at < 0) {
      committed.current = null
      setMention(null)
      return
    }
    const typed = before.slice(at + 1)
    if (!/^[\p{L}\p{N}\s_-]*$/u.test(typed)) {
      setMention(null)
      return
    }
    const done = committed.current
    if (done && at === done.start && fold(typed.slice(0, done.handle.length)) === fold(done.handle) && /^\s/.test(typed.slice(done.handle.length))) {
      setMention(null)
      return
    }
    committed.current = null
    // Extend through a space only while the whole prefix still finds someone: "mar sil" reaches
    // Maria Silva, but "mar sil please" stops at the name and leaves the rest of the prose alone.
    let query = ''
    let matched = false
    for (const word of typed.matchAll(/\S+/g)) {
      const next = typed.slice(0, (word.index ?? 0) + word[0].length)
      if (!matchesOf(next).length) break
      query = next
      matched = true
    }
    if (!matched && typed.trim()) {
      setMention(null)
      return
    }
    setMention({ query, start: at, end: at + 1 + query.length })
    setActive(0)
    setRotation(null)
  }

  const pick = (o: MentionOption, rotate = false): void => {
    if (!mention) return
    const after = text.slice(mention.end)
    const glue = /^\s/.test(after) ? '' : ' '
    const next = `${text.slice(0, mention.start)}@${o.handle}${glue}${after}`
    // The @ and the space after the handle are both one character past the handle's own length.
    const caret = mention.start + o.handle.length + 2
    committed.current = { start: mention.start, handle: o.handle }
    setText(next)
    if (rotate) {
      setMention({ query: mention.query, start: mention.start, end: mention.start + 1 + o.handle.length })
      setRotation(shown)
    } else {
      setMention(null)
      setRotation(null)
    }
    requestAnimationFrame(() => {
      ref.current?.setSelectionRange(caret, caret)
      ref.current?.focus()
    })
  }

  const endRotation = (): void => {
    setMention(null)
    setRotation(null)
  }
  // A click anywhere but on a row ends a rotation, keeping the handle already in the field.
  useEffect(() => {
    if (!rotation) return
    const down = (e: MouseEvent): void => {
      const target = e.target as { closest?: (selector: string) => unknown } | null
      if (target?.closest?.('.mention-menu')) return
      endRotation()
    }
    document.addEventListener('mousedown', down)
    return () => document.removeEventListener('mousedown', down)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rotation])

  const rowContent = (o: MentionOption): ReactNode => (
    <>
      {o.agent ? <AgentAvatar agent={o.agent} size={20} /> : <MeAvatar initials={initials(o.person!.name)} picture={o.person!.picture} size={20} />}
      <strong>{o.name}</strong>
      <span className="muted">@{o.handle}</span>
    </>
  )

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
    if (uploading) return
    void draft.send((body, { images, files }) => sendMessage(conversationId, body, images, threadId, files))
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
    <div className="composer-wrap" ref={wrap}>
      {/* The work this conversation is carrying, attached to the field it belongs to. A thread has
          no drawer of its own: what runs inside one is a row of its conversation's. */}
      {/* One strip over the field at a time, the most pressing: an approval of mine, then a question, then the
          work this conversation carries. Three stacked bars read as a wall, and each says less. */}
      {/* (In a DM the chat itself is the list: what runs shows live where it'll answer.) */}
      {!threadId && !plain && !isDm && !calling && !(strip && onJump) && (
        <WorkDrawer
          key={conversationId}
          conversationId={conversationId}
          {...(onJump ? { onJump } : {})}
          onThread={(rootId) => openThread(rootId)}
        />
      )}
      {reminding && (
        <div className="approval-reminder">
          <Icon name="shield" size={13} />
          <span>{waiting.length === 1 && waitingName ? L('ui.conversation.nameWaitsForYourApproval', { name: waitingName }) : waiting.length === 1 ? L('ui.conversation.n1ApprovalNeedsYourDecision') : L('ui.conversation.waitingcountApprovalsNeed', { waitingCount: waiting.length })}</span>
          <button className="link" onClick={() => review(waiting[0]!)}>
            {L('ui.conversation.review')}
          </button>
        </div>
      )}
      {dragging && !inThread && <DropOverlay who={L('ui.conversation.agentsSeeTheContentAlong')} />}
      {mention && shown.length > 0 && (
        <div className="mention-menu" role="listbox">
          {shown.map((o, i) =>
            o.outsider ? (
              <div
                key={o.key}
                className={`mention-menu__item mention-menu__outsider ${i === active ? 'is-active' : ''}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => {
                  e.preventDefault()
                  pick(o)
                }}
              >
                {rowContent(o)}
                <span className="mention-menu__role">
                  <button
                    type="button"
                    className="link"
                    onMouseDown={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                    }}
                    onClick={() => {
                      endRotation()
                      void openDm(o.agent!.id)
                    }}
                  >
                    {L('ui.conversation.openDm')}
                  </button>
                </span>
              </div>
            ) : (
              <button
                key={o.key}
                className={`mention-menu__item ${i === active ? 'is-active' : ''}`}
                onMouseDown={(e) => {
                  e.preventDefault()
                  pick(o)
                }}
              >
                {rowContent(o)}
                <span className="mention-menu__role">{o.agent ? o.agent.role : o.person!.about || L('ui.conversation.person')}</span>
              </button>
            )
          )}
          {hasOutsider && (
            <div className="mention-menu__hint has-divider">
              {isDm
                ? L('ui.conversation.onlyTheAgentRepliesHereMentioning', { name: members[0]?.name, hasName: members[0]?.name != null })
                : L('ui.conversation.notInThisChannel')}
            </div>
          )}
        </div>
      )}
      {notice}
      {/* Only where it can take you to the card: the intro's short chats have it in plain sight. */}
      {strip && onJump && !calling && !cardInView && !askInSight && <AskStrip asked={strip.q} who={strip.who} inThread={!asked && !isDm} more={strip.n - 1} onOpen={() => onJump(strip.q.id, strip.q.threadId)} />}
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
            placeholder={asker ? L('ui.conversation.replyToAsker', { asker }) : placeholder}
            onChange={(e) => {
              setText(e.target.value)
              updateMention(e.target.value, e.target.selectionStart)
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
              if (mention && shown.length > 0) {
                if (e.key === 'ArrowDown') return (e.preventDefault(), setActive((active + 1) % shown.length))
                if (e.key === 'ArrowUp') return (e.preventDefault(), setActive((active - 1 + shown.length) % shown.length))
                if (e.key === 'Tab') {
                  e.preventDefault()
                  const list = rotation ?? shown
                  const next = rotation ? (active + 1) % list.length : active
                  setActive(next)
                  pick(list[next]!, true)
                  return
                }
                if (e.key === 'Enter') {
                  e.preventDefault()
                  if (rotation) endRotation()
                  else pick(shown[active]!)
                  return
                }
                if (e.key === 'Escape') return endRotation()
                // Another key commits the handle in the field, then does what it always does.
                if (rotation && !HELD_KEYS.has(e.key) && !e.nativeEvent.isComposing) endRotation()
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
            {note || (plain || tools ? '' : members[0]?.kind === 'tuca' ? L('ui.conversation.tucaPassesItToWhoeverOnThe') : threadId ? L('ui.conversation.staysInThisThreadCallsSomeone') : isDm ? '' : calledOnly ? (pair ? L('ui.conversation.agentRepliesOnlyWhenYouIt') : L('ui.conversation.agentRepliesOnlyWhenYouIt2')) : L('ui.conversation.whoeverIsInTheChannelReplies'))}
          </span>
          {working.length > 0 ? (
            <button className="btn btn--sm" onClick={() => working.forEach((id) => stopRun(id))}>
              <Icon name="stop" size={12} /> {L('ui.conversation.stop')}
            </button>
          ) : null}
          <button className="btn btn--primary btn--sm btn--icon composer__send" disabled={uploading || (!text.trim() && images.length === 0)} onClick={() => submit()} title={L('ui.conversation.sendEnter')}>
            <Icon name={plain ? 'up' : 'send'} size={plain ? 16 : 14} />
          </button>
        </div>
      </div>
    </div>
  )
}
