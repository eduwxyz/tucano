import { CLASSIFIER_FORMATS, CLASSIFIER_JOBS, classifierFor, classifierJobsOf, classifierLabel, classifierList, formatLabel, formatOf, gatewayUrl, JEV_CLASSIFIER, jobAbout, jobLabel, jobNotice, keyOptional, PROVIDERS, providerSpec, vendorName, type ClassifierConfig, type ClassifierFormat, type ClassifierJob, type ClassifierProvider } from '../../../shared/classifiers'
import { squarePicture } from '../picture-file'
import { useWorkspacePicture } from './PersonPicture'
import { SidebarParts, WorkspaceMark } from './Workspaces'
import { useDesktopLayout, type Density } from './DesktopBar'
import { isHolidaySeason } from '../../../shared/holiday'
import { L, LANGS, langName, locale, lang } from '../../../shared/lang'
import { nodeOf } from '../../../shared/node-link'
import { hasMonthlyLimit, safeLimit, SUGGESTED_LIMIT } from '../../../shared/limits'
import { instructionLengthNote } from '../../../shared/instructions'
import { skillGroup, skillOrigin } from '../../../shared/skill-groups'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { parseQuestionsText } from '../../../shared/questions'
import type { Answer, Decision } from '../../../shared/questions'
import type { AskEntry } from '../../../shared/types'
import { dismissQuestion, questionsHistory } from '../store'
import { Fragment, useContext, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { InHub } from './hub-context'
import { DocInboxSections } from './docs/DocInbox'
import { AgentVaultKeys, AgentVaultLogins } from './Vault'
import { COFRE } from '../../../shared/vault'
import {
  agentById,
  harnessNoticeSeen,
  getState,
  navigate,
  newAgentDraft,
  openDm,
  refreshEngines,
  saveAgent,
  settleDraft,
  toast,
  slug,
  computerAction,
  computerOf,
  folderAction,
  lendFolder,
  openExternal,
  stopService,
  addConnector,
  authorizeConnector,
  reconnectConnector,
  setConnectorGitHub, setConnectorToken,
  setConnectorScope,
  setConnectorTimeout,
  isPersonal,
  sharesConnectors,
  removeConnector,
  updateTool,
  shareComputer,
  updateSettings,
  setViewMode,
  setClassifierKey,
  browserAction,
  browserProfiles,
  setTelegramToken,
  unpairTelegram,
  exportTeam,
  importAgents,
  importTeam,
  backupNow,
  openBackups,
  type TelegramInfo,
  useStore,
  EFFORTS,
  ENGINES,
  MAX_AGENT_ROUTINES,
  RUN_BUDGET_PCT,
  AUTO_CONTINUES,
  routineCap,
  RUN_STALL_MINUTES,
  archiveAgent,
  setGrant,
  setTab,
  saveSkill,
  skillApplies,
  modelInfo,
  MODELS,
  type Agent,
  type AgentColor,
  type Message,
  type Connector,
  type ConnectorAuth,
  type EngineId,
  type GrantLevel,
  type MemoryMode,
  type Skill,
  type ToolClass,
  isTeam,
  reachable,
  voiceDownload,
  voiceRemoveModel,
  type VoiceSettings,
  amAdmin,
  amOwner,
  teamMode,
  windowless,
  exportBackup,
  restoreCheck,
  restoreApply,
  restoreCancel,
  restoreInfo,
  UNDO_HOURS,
  type BackupSummary,
  type RestorePreview
} from '../store'
import { ActivityPane, AdminOnly, OpenInAppButton, PeoplePane } from './People'
import { WhatsAppPane } from './WhatsApp'
import { UsageRow } from './UsageSetting'
import { AgentWhatsApp } from './WhatsAppAgent'
import { HarnessesPane } from './HarnessKeys'
import { TracesPane } from './Traces'
import { voiceRefusal } from '../../../shared/voice'
import { ACTION_KINDS, actionHint, actionMode, AUTONOMY_LEVELS, autonomyHint, autonomyLabel, COMPUTADOR, kindLabel, modeLabel, shellActions, type ActionKind, type ActionMode, type ActionRules, type Autonomy, type Policy } from '../../../shared/actions'
import { useVoice, VOICE_CHOICES, VOICE_WHERE, VoiceSetup } from './VoiceSetup'
import { HermesImport } from './HermesImport'
import { AccountPicker, AccountsCard, HarnessList, HarnessMcps, ModelPicker, onGateway, OutsideGateway, usableEngines } from './Harness'
import { AppsCard } from './Apps'
import { AgentModelsPanel } from './AgentModelsPanel'
import { emptyChoice, specialistIn, specialize, SpecialtyFields, SpecialtyStatus, SpecializeDialog, StudyScreen, type SpecialtyChoice } from './SpecialtyParts'
import { connectedCount, ConnectedServices, ConnectorIconPicker, ConnectorMarket, ConnectorTile, MemberConnectors, MyAccount, OwnAppSetup, ThirdPartyWarning } from './ConnectorStore'
import { entryOf, GITHUB_APP, isBuiltin, MS365_VERSION } from '../../../shared/connector-catalog'
import { GitHubSignIn } from './GitHubSignIn'
import { CONNECTOR_TIMEOUT_DEFAULT_S, CONNECTOR_TIMEOUT_MAX_S, CONNECTOR_TIMEOUT_MIN_S } from '../../../shared/types'
import { directReports, possibleBosses } from '../../../shared/org'
import { ruleTool } from '../../../shared/classify'
import { perCallTool } from '../../../shared/composio'
import { accountLabel, ApprovalCard, QuestionCard, questionDrafts, toolWords } from './Conversation'
import { ProposalCard } from './Tuca'
import { confirmDeleteAgent, confirmDialog, ContextMenu, type MenuItem, type MenuState } from './Dialogs'
import { Modal } from './Modal'
import { AgentAvatar, AVATARS, Icon, type IconName, NumberInput, SleepingToucan, time, tokens, UsageBar } from './ui'
import { Select } from './Select'
import { AccessPill, type PillOption, type PillTone } from './AccessPill'
import { UpdateSettings } from './Update'
import { openFeedback } from './Feedback'
import { STORE_SERVICES, type StoreService } from '../../../shared/store'
import type { NotifyState } from '../rpc'
import { hasServers, NodeCard, ServersCard } from './Servers'
import { HomePhoneCard } from './HomePhone'
import { useWorkspaceList } from './Workspaces'
import { AccountCard } from './Account'
import { SettingsGroups, SettingsJumps, SettingsResults, SettingsSubject, SettingsSubjectTitle, glideTo } from './SettingsLayout'
import { searchSettings, settingsGroups, settingsGroupLabel, settingsStructure, settingsTabAliases, settingsTabStructure, type SettingsPageId, type SettingsSection, type SettingsSectionId } from '../settings-structure'
import { workspaceLabel } from '../../../shared/workspaces'
import exportSkill from '../assets/tucano-export-skill.md?raw'
import { dayLabel, daySummary, exceptionCount, groupHistory, type HistoryGroup, type HistoryStatus } from '../approval-history'
import { ACCESS_REQUEST, CONNECT_ACCOUNT, MAX_RESERVES, lastFollower, reservesOf, skillAgentsFor, type Approval, type AvatarFinish, type ConnectorScope, type Reserve } from '../../../shared/types'

// Every page's head, the same on all of them: the title big, inside the content and at the same
// place; the actions on its line, at the right; one line under it. Tabs, when a page has them,
// are its first child, right below. Inside a hub (Conhecimento, Operação) the hub draws the title
// and the tabs, so the page keeps only its actions (and its way back, when it has one).
export function PageHead({ title, lede, actions, back }: { title: ReactNode; lede?: ReactNode; actions?: ReactNode; back?: { label: string; onClick: () => void } }): ReactNode {
  const hub = useContext(InHub)
  if (hub)
    return back || actions ? (
      <header className="phead phead--hub">
        {back && (
          <button className="phead__back" onClick={back.onClick}>
            ‹ {back.label}
          </button>
        )}
        {actions && <div className="phead__actions">{actions}</div>}
      </header>
    ) : null
  return (
    <header className="phead">
      {back && (
        <button className="phead__back" onClick={back.onClick}>
          ‹ {back.label}
        </button>
      )}
      <div className="phead__row">
        <h1 className="phead__title">{title}</h1>
        {actions && <div className="phead__actions">{actions}</div>}
      </div>
      {lede && <p className="phead__lede">{lede}</p>}
    </header>
  )
}

// A page: no bar on top any more (a strip still drags the window), the head in the content.
// Lists and forms keep to a readable width, left-aligned at the same place on every page.
export function Page({ title, subtitle, actions, back, children }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; back?: { label: string; onClick: () => void }; children: ReactNode }): ReactNode {
  const hub = useContext(InHub)
  return (
    <section className={`page page--head ${hub ? 'is-in-hub' : ''}`}>
      {!hub && <div className="page__drag" />}
      <div className="page__scroll">
        <div className="page-body">
          <PageHead title={title} lede={subtitle} actions={actions} back={back} />
          {children}
        </div>
      </div>
    </section>
  )
}

// The same page with a lede instead of a subtitle (same place, same look). `wide` lets the content
// take the room a board or a chart needs; `fill` gives it the rest of the height instead of
// scrolling the page.
export function Sheet({
  title,
  lede,
  actions,
  back,
  fill,
  wide,
  children
}: {
  title: ReactNode
  lede?: ReactNode
  actions?: ReactNode
  back?: { label: string; onClick: () => void } // a page inside the page: the way out, above the title
  fill?: boolean
  wide?: boolean
  children: ReactNode
}): ReactNode {
  const hub = useContext(InHub)
  const head = <PageHead title={title} lede={lede} actions={actions} back={back} />
  return (
    <section className={`page page--head sheet ${fill ? 'sheet--fill' : ''} ${hub ? 'is-in-hub' : ''}`}>
      {!hub && <div className="page__drag" />}
      {fill ? (
        <>
          <div className="page-body page-body--fill">{head}</div>
          {children}
        </>
      ) : (
        <div className="page__scroll">
          <div className={`page-body ${wide ? 'is-wide' : ''}`}>
            {head}
            {children}
          </div>
        </div>
      )}
    </section>
  )
}

// ---------- Agent profile / creation ----------

// A square of 128 px: enough for any place it shows.
const pictureFrom = squarePicture

const COLORS: AgentColor[] = ['sky', 'indigo', 'violet', 'rose', 'amber', 'green', 'teal', 'graphite']

// The eight colors and one of the person's own, here and in the onboarding.
export function ColorPicker({ agent, patch }: { agent: Pick<Agent, 'color' | 'customColor'>; patch: (p: Partial<Agent>) => void }): ReactNode {
  return (
    <div className="swatches">
      {COLORS.map((c) => (
        <button key={c} className={`swatch c-${c} ${!agent.customColor && agent.color === c ? 'is-active' : ''}`} onClick={() => patch({ color: c, customColor: undefined })} aria-label={c} />
      ))}
      <label className={`swatch swatch--custom ${agent.customColor ? 'is-active' : ''}`} style={agent.customColor ? ({ '--agent': agent.customColor } as CSSProperties) : undefined} title={L('ui.pages.anotherColor')}>
        <input type="color" aria-label={L('ui.pages.anotherColor')} value={agent.customColor ?? '#888888'} onChange={(e) => patch({ customColor: e.target.value })} />
      </label>
    </div>
  )
}

// How an agent looks, in words: its color and its face (a drawn character's name, a picture, or the default).
export function lookSummary(agent: Pick<Agent, 'color' | 'customColor' | 'picture' | 'avatar'>): [color: string, face: string] {
  return [agent.customColor ? L('ui.pages.ownColor') : COLOR_NAME()[agent.color], agent.picture ? L('ui.pages.picture') : agent.avatar ? agent.avatar.name : L('ui.pages.defaultFace')]
}

// How an agent looks, here and in the onboarding: the face, a drawn character or a picture
// of the person's own (scaled down here). One at a time. `tile`: the upload is a "+" at the end of
// the faces (the new-agent screen) instead of a button under them.
export function LookPicker({ agent, patch, tile = false }: { agent: Pick<Agent, 'name' | 'color' | 'customColor' | 'picture' | 'avatar'> & Partial<Pick<Agent, 'avatarFinish'>>; patch: (p: Partial<Agent>) => void; tile?: boolean }): ReactNode {
  const [error, setError] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)
  const tipId = useId()
  const base = { name: agent.name || '?', color: agent.color, customColor: agent.customColor }
  // What squarePicture takes: any size, cut to a square from the middle.
  const upload = (
    <input
      ref={fileInput}
      type="file"
      accept="image/png,image/jpeg,image/webp"
      hidden
      onChange={(e) => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (file) pictureFrom(file).then((picture) => (setError(''), patch({ picture, avatar: undefined })), () => setError(L('ui.pages.thatImageDidntOpenTryAnother')))
      }}
    />
  )
  // A drawn character's finish, each shown on the character itself: flat (as always), fur or glass.
  const finishes: { finish?: AvatarFinish; label: string }[] = [
    { label: L('ui.pages.flat') },
    { finish: 'fluffy', label: L('ui.pages.fluffy') },
    { finish: 'glass', label: L('ui.pages.glass') }
  ]
  return (
    <>
      <div className="looks">
        <button type="button" className={`look ${!agent.picture && !agent.avatar ? 'is-active' : ''}`} title={L('ui.pages.defaultFace2')} onClick={() => patch({ avatar: undefined, picture: undefined })}>
          <AgentAvatar agent={base} size={30} />
        </button>
        {AVATARS.map((a) => (
          <button key={a.id} type="button" className={`look ${!agent.picture && agent.avatar?.id === a.id ? 'is-active' : ''}`} title={a.name} onClick={() => patch({ avatar: a, picture: undefined })}>
            <AgentAvatar agent={{ ...base, avatar: a }} size={30} />
          </button>
        ))}
        {tile && agent.picture && (
          <span className="look is-active" title={L('ui.pages.yourPicture')}>
            <AgentAvatar agent={{ ...base, picture: agent.picture }} size={30} />
          </span>
        )}
        {tile && (
          <span className="look-add">
            <button type="button" className="look look--add" aria-label={L('ui.pages.uploadAnImage')} aria-describedby={tipId} onClick={() => fileInput.current?.click()}>
              <Icon name="plus" size={15} />
            </button>
            <span className="look-add__tip" role="tooltip" id={tipId}>
              <strong>{L('ui.pages.uploadAnImage')}</strong>
              {L('ui.pages.pngJpgOrWebpAnySizeItUses')}
            </span>
            {upload}
          </span>
        )}
      </div>
      {agent.avatar && !agent.picture && (
        <>
          <span className="field__label">{L('ui.pages.finish')}</span>
          <div className="looks" role="group" aria-label={L('ui.pages.finish')}>
            {finishes.map(({ finish, label }) => (
              <button key={label} type="button" aria-label={label} title={label} className={`look ${agent.avatarFinish === finish ? 'is-active' : ''}`} onClick={() => patch({ avatarFinish: finish })}>
                <AgentAvatar agent={{ ...base, avatar: agent.avatar, avatarFinish: finish }} size={30} />
              </button>
            ))}
          </div>
        </>
      )}
      {!tile && (
        <div className="row row--center">
          <label className="btn btn--sm">
            {L('ui.pages.uploadImage')}
            {upload}
          </label>
          {agent.picture && (
            <>
              <AgentAvatar agent={{ ...base, picture: agent.picture }} size={30} />
              <button type="button" className="btn btn--sm btn--ghost" onClick={() => patch({ picture: undefined })}>
                {L('ui.pages.removeTheImage')}
              </button>
            </>
          )}
        </div>
      )}
      {error && <span className="field__error">{error}</span>}
    </>
  )
}
const MEMORY_MODES = (): { value: MemoryMode; label: string; hint: string }[] => [
  { value: 'auto', label: L('ui.pages.savesOnItsOwn'), hint: L('ui.pages.keepsItAndSaysSoInTheMessage') },
  { value: 'approve', label: L('ui.pages.asksForApproval'), hint: L('ui.pages.eachNewMemoryWaitsForYou') },
  { value: 'read', label: L('ui.pages.readOnly'), hint: L('ui.pages.usesMemoriesButDoesntKeep') }
]
const LEVELS = (): PillOption<GrantLevel>[] => [
  { value: 'none', label: L('ui.pages.noAccess'), hint: L('ui.pages.levelNoneHint'), tone: 'off' },
  { value: 'read', label: L('ui.pages.read'), hint: L('ui.pages.levelReadHint'), tone: 'read' },
  { value: 'read_write', label: L('ui.pages.readAndWrite'), hint: L('ui.pages.levelWriteHint'), tone: 'write' }
]

// A section of a settings page: its title with a "?" that holds what used to be the paragraph
// under it, then its rows in one box. `bare`: what's inside draws its own box (a text area, a list).
export function Section({ title, help, aside, lead, bare, children }: { title: string; help?: ReactNode; aside?: ReactNode; lead?: ReactNode; bare?: boolean; children: ReactNode }): ReactNode {
  return (
    <section className="lgroup">
      <div className="lgroup__head">
        <h2>{title}</h2>
        {help && <Help about={title}>{help}</Help>}
        {aside && <span className="lgroup__aside">{aside}</span>}
      </div>
      {lead && <p className="lgroup__lead">{lead}</p>}
      <div className={bare ? 'lgroup__bare' : 'lgroup__box'}>{children}</div>
    </section>
  )
}

// The "?" by a title: the explanation in a small bubble, opened by click (or keyboard) and closed by
// a click elsewhere or Escape. A summary isn't a form control, so it opens for someone who only looks.
export function Help({ about, children }: { about: string; children: ReactNode }): ReactNode {
  const box = useRef<HTMLDetailsElement>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    const out = (e: MouseEvent): void => {
      if (!box.current?.contains(e.target as Node)) box.current!.open = false
    }
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') box.current!.open = false
    }
    window.addEventListener('mousedown', out)
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('mousedown', out)
      window.removeEventListener('keydown', esc)
    }
  }, [open])
  return (
    <details ref={box} className="help-tip" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary aria-label={L('ui.pages.aboutAbout', { about })}>?</summary>
      <div className="help-tip__pop" role="note">
        {children}
      </div>
    </details>
  )
}

// One row of a section: what it is (and a line on what it does), and its control at the right.
function Row({ label, sub, help, children, className = '' }: { label: ReactNode; sub?: ReactNode; help?: ReactNode; children?: ReactNode; className?: string }): ReactNode {
  return (
    <div className={`lrow ${className}`}>
      <div className="lrow__label">
        <div className="lrow__name">
          {label}
          {help && typeof label === 'string' && <Help about={label}>{help}</Help>}
        </div>
        {sub && <div className="lrow__sub">{sub}</div>}
      </div>
      {children !== undefined && <div className="lrow__ctl">{children}</div>}
    </div>
  )
}

// A row that opens what's under it (the rules, action by action).
function Disclosure({ label, value, open, onToggle, children, id }: { label: string; value?: ReactNode; open: boolean; onToggle: (open: boolean) => void; children: ReactNode; id?: string }): ReactNode {
  return (
    <details id={id} className="lrow-fold" open={open} onToggle={(e) => onToggle(e.currentTarget.open)}>
      <summary className="lrow">
        <span className="lrow__label">
          <span className="lrow__name">{label}</span>
        </span>
        <span className="lrow__ctl lrow__value">
          {value} <Icon name="chevron" size={13} />
        </span>
      </summary>
      <div className="lrow-fold__body">{children}</div>
    </details>
  )
}

const COLOR_NAME = (): Record<AgentColor, string> => ({
  sky: L('ui.pages.blue'),
  indigo: L('ui.pages.indigo'),
  violet: L('ui.pages.violet'),
  rose: L('ui.pages.rose'),
  amber: L('ui.pages.amber'),
  green: L('ui.pages.green'),
  teal: L('ui.pages.teal'),
  graphite: L('ui.pages.graphite')
})

type Handles = readonly (readonly [string, string])[]
// What's wrong with an @handle, or nothing.
const handleProblem = (d: Pick<Agent, 'id' | 'handle'>, handles: Handles): string | null =>
  !/^[a-z0-9][a-z0-9_-]{1,31}$/.test(d.handle)
    ? L('ui.pages.use2To32LowercaseLetters')
    : handles.some(([aid, h]) => h === d.handle && aid !== d.id)
      ? L('ui.pages.handleAlreadyExists', { handle: d.handle })
      : null
// Why an agent can't be saved as it is, or nothing.
function agentProblem(d: Agent, handles: Handles): string | null {
  if (!d.name.trim()) return L('ui.pages.enterAName')
  const handle = handleProblem(d, handles)
  if (handle) return handle
  if (!modelInfo(d.modelId)?.id) return L('ui.pages.selectAModel')
  return null
}

// Fields typed into wait for a pause before saving; the rest (switches, picks) save at once.
const TYPING_SAVE_MS = 900
const typing = (): boolean => {
  const el = typeof document === 'undefined' ? null : (document.activeElement as HTMLInputElement | null)
  return !!el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'button'].includes(el.type)))
}
// What the person types, kept as typed while they're on the page: the core trims the name, and
// putting that back mid-word would eat the space they just typed.
const TYPED: (keyof Agent)[] = ['name', 'handle', 'role', 'instructions']

type SaveState = 'idle' | 'saving' | 'saved' | 'blocked'

export function AgentPage({ id, draft: proposed, fromMessage }: { id?: string; draft?: Agent; fromMessage?: string }): ReactNode {
  const existing = useStore((s) => (id ? agentById(s, id) : undefined))
  const agents = useStore((s) => s.agents)
  const engines = useStore((s) => s.settings.engines)
  const connectors = useStore((s) => s.connectors)
  // With people, each connector says whose its account is: the team's, or each person's.
  const whose = useStore(sharesConnectors)
  // …and the agent's browser has a profile per person and one for the team.
  const profiles = useStore(browserProfiles)
  const everyone = useStore((s) => s.people.length)
  const channels = useStore((s) => s.conversations.filter((c) => c.kind === 'channel'))
  const handles = agents.map((a) => [a.id, a.handle] as const)
  const notes = useStore((s) => (id ? s.memories.filter((m) => m.scope === id && m.state === 'active').length : 0))
  // An agent from the Loja waiting for a service: its routines came off and stay off when the access arrives.
  const routinesOff = useStore((s) => !!id && s.routines.some((r) => r.agentId === id && !r.enabled))
  const globalRules = useStore((s) => s.settings.actionRules)
  const globalAutonomy = useStore((s) => s.settings.autonomy)
  const globalGuard = useStore((s) => s.settings.outsideGuard)

  const memberOf = (agentId: string): string[] => channels.filter((c) => c.members.includes(agentId)).map((c) => c.id)
  const [draft, setDraft] = useState<Agent>(() => existing ?? proposed ?? newAgentDraft())
  const [chosen, setChosen] = useState<string[]>(() => (id ? memberOf(id) : []))
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const [saveError, setSaveError] = useState('') // why the core refused it (a person's name, a taken @)
  const [handleTyped, setHandleTyped] = useState(false)
  const [menu, setMenu] = useState<MenuState>(null)
  // Specializing: on a new agent, what it studies once created (null: it isn't); on one there is, the window.
  const [spec, setSpec] = useState<SpecialtyChoice | null>(null)
  const [specOpen, setSpecOpen] = useState(false)
  const [studyOpen, setStudyOpen] = useState(false)
  const isNew = !existing

  // Saving by itself: what changed waits in `pending` and goes out merged over the stored agent,
  // so a change made elsewhere meanwhile (a rule from an approval, the month's usage) isn't undone.
  const pending = useRef<Partial<Agent>>({})
  const channelsChanged = useRef(false)
  const inflight = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const latest = useRef({ draft, chosen, agents, channels })
  latest.current = { ...latest.current, agents, channels }
  const flush = async (): Promise<void> => {
    clearTimeout(timer.current)
    timer.current = undefined
    const { draft: d, chosen: ch, agents: all, channels: chs } = latest.current
    const p = pending.current
    if (!Object.keys(p).length && !channelsChanged.current) return
    if (agentProblem(d, all.map((a) => [a.id, a.handle] as const))) return setSaveState('blocked')
    const stored = all.find((a) => a.id === d.id)
    if (!stored) return
    const memberships = channelsChanged.current ? ch : chs.filter((c) => c.members.includes(d.id)).map((c) => c.id)
    pending.current = {}
    channelsChanged.current = false
    inflight.current++
    setSaveState('saving')
    try {
      await saveAgent({ ...stored, ...p }, memberships)
      setSaveError('')
    } catch (e) {
      pending.current = { ...p, ...pending.current } // still to save, with anything changed since
      setSaveError(e instanceof Error ? e.message : String(e))
    } finally {
      inflight.current--
      if (!inflight.current && !timer.current) setSaveState((s) => (s === 'saving' ? 'saved' : s))
    }
  }
  const flushRef = useRef(flush)
  flushRef.current = flush
  const schedule = (now: boolean): void => {
    clearTimeout(timer.current)
    setSaveState('saving')
    timer.current = setTimeout(() => void flushRef.current(), now ? 0 : TYPING_SAVE_MS)
  }

  const patch = (p: Partial<Agent>, now = !typing()): void => {
    latest.current.draft = { ...latest.current.draft, ...p }
    setDraft((d) => ({ ...d, ...p }))
    setSaveError('')
    if (isNew) return
    pending.current = { ...pending.current, ...p }
    schedule(now)
  }
  const pickChannels = (next: string[]): void => {
    latest.current.chosen = next
    setChosen(next)
    if (isNew) return
    channelsChanged.current = true
    schedule(true)
  }

  // Another agent: what was waiting for the last one goes first.
  useEffect(() => {
    if (existing) {
      void flushRef.current()
      latest.current.draft = existing
      latest.current.chosen = memberOf(existing.id)
      setDraft(existing)
      setChosen(memberOf(existing.id))
      setSaveState('idle')
      setSaveError('')
    }
    // Only reset when switching agents, not on every store change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])
  // Leaving the page saves what was still waiting.
  useEffect(() => () => void flushRef.current(), [])
  // What changed elsewhere shows here, once nothing of ours is on its way.
  const memberKey = id ? memberOf(id).join() : ''
  useEffect(() => {
    if (!existing || existing.id !== latest.current.draft.id || timer.current || inflight.current || Object.keys(pending.current).length) return
    const keep = Object.fromEntries(TYPED.map((k) => [k, latest.current.draft[k]]))
    const next = { ...existing, ...keep } as Agent
    latest.current.draft = next
    setDraft(next)
    if (!channelsChanged.current) {
      latest.current.chosen = memberOf(existing.id)
      setChosen(memberOf(existing.id))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existing, memberKey])

  const handleError = draft.handle ? handleProblem(draft, handles) : null
  const problem = agentProblem(draft, handles)
  const create = async (): Promise<void> => {
    if (problem) return
    setSaveError('')
    try {
      await saveAgent(draft, chosen)
    } catch (e) {
      return setSaveError(e instanceof Error ? e.message : String(e))
    }
    // Made: the study starts, and its page shows it going.
    if (spec?.area.trim()) await specialize(draft.id, spec).catch((e: unknown) => toast(`${L('ui.specialty.couldntStart')} ${e instanceof Error ? e.message : ''}`.trim()))
    if (fromMessage) settleDraft(fromMessage, draft.id) // the Tuca's card shows it was created
    navigate({ kind: 'agent', id: draft.id })
  }

  const model = modelInfo(draft.modelId)
  const engine: EngineId = model?.engine ?? 'claude'
  const engineStatus = engines[engine]

  // A new agent shows everything at once; an existing one, a tab at a time.
  const tab = useTab('agent', AGENT_TABS())
  const pane = (t: string): boolean => isNew || tab === t
  const archived = !!existing?.archived
  // Agents are the admins': a member sees the page, changes nothing.
  const admin = useStore(amAdmin)
  const name = draft.name || L('ui.pages.agent')

  // Opened from Aprovações' "always allow" link: those rules open and come into view.
  const [rulesOpen, setRulesOpen] = useState(() => !!id && rulesFor === id)
  const [finerOpen, setFinerOpen] = useState(() => !!id && rulesFor === id && Object.values(existing?.actionRules ?? {}).includes('auto'))
  useEffect(() => {
    if (!id || rulesFor !== id) return
    rulesFor = null
    setRulesOpen(true)
    requestAnimationFrame(() => document.getElementById('agent-rules')?.scrollIntoView?.({ block: 'center' }))
  }, [id])

  // Another tab starts at its top. Once the head (with "Salvando…") scrolls away, the tabs bar,
  // which stays on top, says it instead.
  const below = useRef<HTMLSpanElement>(null)
  const [headAway, setHeadAway] = useState(false)
  useEffect(() => {
    below.current?.closest('.page__scroll')?.scrollTo?.({ top: 0 })
  }, [tab])
  useEffect(() => {
    const el = below.current
    const root = el?.closest('.page__scroll')
    if (!el || !root || typeof IntersectionObserver === 'undefined') return
    const watch = new IntersectionObserver(([e]) => setHeadAway(!!e && !e.isIntersecting && e.boundingClientRect.top < (e.rootBounds?.top ?? 0)), { root })
    watch.observe(el)
    return () => watch.disconnect()
  }, [isNew])

  const archive = (): void =>
    void confirmDialog({
      title: L('ui.pages.archiveName', { name: draft.name }),
      body: L('ui.pages.itLeavesTheSidebarAndStops'),
      confirm: L('ui.pages.archiveName2', { name: draft.name })
    }).then((ok) => {
      if (ok) void archiveAgent(draft.id, true)
    })
  const menuItems: MenuItem[] = [
    ...(!isNew && !archived ? [{ label: L('ui.pages.openDm'), icon: 'thread' as const, onClick: () => void openDm(draft.id) }] : []),
    ...(admin && !isNew && !archived && existing?.kind !== 'tuca' && existing?.specialty?.state !== 'studying' ? [{ label: L('ui.specialty.specialize'), icon: 'book' as const, onClick: () => setSpecOpen(true) }] : []),
    ...(admin && !isNew && !archived ? [{ label: L('ui.pages.archive'), icon: 'archive' as const, onClick: archive }] : [])
  ]
  const used = existing?.used ?? 0
  const limit = existing?.limit ?? draft.limit
  const month = new Date().toLocaleDateString(locale(), { month: 'long' })

  const saveLine =
    saveError ? (
      <span className="save-state is-error" role="alert">
        {saveError}
      </span>
    ) : saveState === 'blocked' && problem ? (
      <span className="save-state is-warn" role="status">
        {L('ui.pages.notSaved')} {problem}
      </span>
    ) : saveState === 'saving' ? (
      <span className="save-state" role="status">
        {L('ui.pages.saving')}
      </span>
    ) : saveState === 'saved' ? (
      <span className="save-state is-saved" role="status">
        ✓ {L('ui.pages.saved')}
      </span>
    ) : null

  const always = draft.autoApprove ?? []
  return (
    <Page
      back={!isNew && !archived ? { label: L('ui.pages.chatWithName', { name: draft.name }), onClick: () => void openDm(draft.id) } : undefined}
      title={
        <span className="agent-head">
          <AgentAvatar agent={{ ...draft, name: draft.name || '?' }} size={36} />
          <span className="agent-head__name">{isNew ? draft.name || L('ui.pages.newAgent') : draft.name}</span>
          {!isNew && (
            <span className="agent-head__sub">
              @{draft.handle}
              {draft.role ? ` · ${draft.role}` : ''}
            </span>
          )}
          {existing?.specialty && existing.specialty.state !== 'stopped' && (
            <span className={`spec-badge ${existing.specialty.state === 'studying' ? 'is-studying' : ''}`}>
              {existing.specialty.state === 'studying' ? L('ui.specialty.studying') : specialistIn(existing.specialty.area)}
            </span>
          )}
        </span>
      }
      actions={
        <>
          {!isNew && (
            <span className="agent-head__model" title={L('ui.pages.whereItRunsAndTheModelUnder')}>
              {ENGINES[engine].label}
              {model?.label ? ` · ${model.label}` : ''}
            </span>
          )}
          {!isNew && (
            <span className="agent-head__usage" title={hasMonthlyLimit(limit) ? L('ui.pages.usageInMonthTokensOfTokens2', { month, tokens: tokens(used), tokens2: tokens(limit) }) : L('ui.pages.usageInMonthTokensTokens', { month, tokens: tokens(used) })}>
              {hasMonthlyLimit(limit) && <UsageBar used={used} limit={limit} />}
              {hasMonthlyLimit(limit) ? L('ui.pages.tokensOfTokens2', { tokens: tokens(used), tokens2: tokens(limit) }) : L('ui.pages.tokensThisMonth', { tokens: tokens(used) })}
            </span>
          )}
          {admin && !isNew && saveLine}
          {isNew && saveError && (
            <span className="field__error" role="alert">
              {saveError}
            </span>
          )}
          {isNew && admin && (
            <button className="btn btn--primary" disabled={!!problem} onClick={() => void create()}>
              {L('ui.pages.createAgent')}
            </button>
          )}
          {menuItems.length > 0 && (
            <button
              className="agent-head__more"
              aria-label={L('ui.pages.moreActions')}
              aria-haspopup="menu"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect()
                setMenu({ x: r.right - 230, y: r.bottom + 4, items: menuItems })
              }}
            >
              •••
            </button>
          )}
          {/* On the page's body, not in the head: the tabs bar, on top, would cover it. */}
          {menu && createPortal(<ContextMenu menu={menu} onClose={() => setMenu(null)} />, document.body)}
          {specOpen && existing && createPortal(<SpecializeDialog agent={existing} onClose={() => (setSpecOpen(false), setStudyOpen(true))} />, document.body)}
          {studyOpen && existing?.specialty && createPortal(<StudyScreen agentId={existing.id} onClose={() => setStudyOpen(false)} />, document.body)}
        </>
      }
    >
      <span ref={below} aria-hidden />
      {!isNew && <Tabs page="agent" tabs={AGENT_TABS()} aside={admin && headAway ? saveLine : undefined} />}
      {existing?.deleted ? (
        <div className="archived-banner">
          <Icon name="trash" size={15} />
          <span className="grow">
            <strong>{L('ui.pages.nameWasDeleted', { name: draft.name })}</strong> {L('ui.pages.itsMessagesRemainInConversations')}
          </span>
        </div>
      ) : archived && (
        <div className="archived-banner">
          <Icon name="archive" size={15} />
          <span className="grow">
            <strong>{L('ui.pages.nameIsArchived', { name: draft.name })}</strong> {L('ui.pages.itDoesntReplyDoesntRunRoutines')}
          </span>
          {admin && existing?.kind !== 'tuca' && (
            <button className="btn btn--sm btn--ghost" onClick={() => void confirmDeleteAgent(draft)}>
              {L('ui.pages.deleteForGood')}
            </button>
          )}
          {admin && (
            <button className="btn btn--sm btn--primary" onClick={() => void archiveAgent(draft.id, false)}>
              {L('ui.pages.reactivate')}
            </button>
          )}
        </div>
      )}
      {!admin && <div className="admin-only--lead"><AdminOnly>{L('ui.pages.onlyAnAdminChangesTheAgents')}</AdminOnly></div>}
      <fieldset className="member-lock" disabled={!admin || !!existing?.deleted}>
        <div className="agent-sections">
          {pane('perfil') && (
            <Section title={L('ui.pages.identity')} help={L('ui.pages.agentsNameAndAppearanceIdentify')}>
              <label className="lrow lrow--field">
                <span className="lrow__key">{L('ui.pages.name')}</span>
                {/* A new agent's @handle follows the name until you type one yourself. */}
                <input value={draft.name} placeholder={L('ui.pages.eGLia')} onChange={(e) => patch({ name: e.target.value, ...(isNew && !handleTyped ? { handle: slug(e.target.value) } : {}) })} onBlur={() => timer.current && void flush()} />
              </label>
              <label className={`lrow lrow--field ${handleError ? 'has-error' : ''}`}>
                <span className="lrow__key">@handle</span>
                <span className="lrow__input">
                  <input value={draft.handle} placeholder={L('ui.pages.eGLia2')} onChange={(e) => (setHandleTyped(true), patch({ handle: e.target.value.toLowerCase().replace(/\s/g, '') }))} onBlur={() => timer.current && void flush()} />
                  {handleError && <span className="field__error">{handleError}</span>}
                </span>
              </label>
              <label className="lrow lrow--field">
                <span className="lrow__key">{L('ui.pages.role')}</span>
                <input value={draft.role} placeholder={L('ui.pages.eGEngineering')} onChange={(e) => patch({ role: e.target.value })} onBlur={() => timer.current && void flush()} />
              </label>
              <div className="lrow lrow--field">
                <span className="lrow__key">{L('ui.pages.look')}</span>
                <span className="look-sum">
                  <AgentAvatar agent={{ ...draft, name: draft.name || '?' }} size={24} still />
                  <span>{lookSummary(draft).join(' · ')}</span>
                </span>
                <Popover label={L('ui.pages.change')} title={L('ui.pages.look')} className="text-btn" panelClass="popover__panel--end look-pop" disabled={!admin}>
                  {() => (
                    <>
                      <span className="field__label">{L('ui.pages.color')}</span>
                      <ColorPicker agent={draft} patch={patch} />
                      <span className="field__label">{L('ui.pages.face')}</span>
                      <LookPicker agent={draft} patch={patch} />
                    </>
                  )}
                </Popover>
              </div>
            </Section>
          )}

          {pane('perfil') && (
            <Section bare title={L('ui.pages.instructions')} help={L('ui.pages.writeItAsYouWouldForANew')}>
              <textarea
                className="instructions"
                rows={9}
                value={draft.instructions}
                aria-label={L('ui.pages.instructions')}
                placeholder={L('ui.pages.eGAnswersQuestionsInSupport')}
                onChange={(e) => patch({ instructions: e.target.value })}
                onBlur={() => timer.current && void flush()}
              />
              <p className="hint">{L('ui.pages.workspaceContextIsIncluded', { hasName: !!draft.name, name: draft.name, hasName2: !!draft.name })}</p>
              {instructionLengthNote(draft.instructions.length) && <p className="hint hint--warn">{instructionLengthNote(draft.instructions.length)}</p>}
            </Section>
          )}

          {pane('perfil') && existing?.kind !== 'tuca' && (isNew ? admin : !!existing?.specialty) && (
            <Section
              title={L('ui.specialty.title')}
              help={L('ui.specialty.help', { name })}
              aside={isNew ? <Toggle label={L('ui.specialty.specializeBeforeStarting')} on={!!spec} onChange={(v) => setSpec(v ? emptyChoice(draft.role) : null)} /> : undefined}
              lead={isNew && !spec ? L('ui.specialty.newLead', { name }) : undefined}
              bare={isNew && !spec}
            >
              {isNew ? spec && <SpecialtyFields value={spec} onChange={setSpec} role={draft.role} instructions={draft.instructions} /> : <SpecialtyStatus agent={existing!} onOpen={() => setStudyOpen(true)} />}
            </Section>
          )}

          {pane('perfil') && (
            <Section
              title={L('ui.pages.whereItRunsAndModel')}
              help={L('ui.pages.agentRunsInClaudeCodeCodex')}
            >
              <Row label={L('ui.pages.model')} className="lrow--wide">
                <ModelPicker value={draft.modelId} onChange={(modelId) => patch({ modelId })} />
              </Row>
              <div className="lrow lrow--picker">
                <AccountPicker draft={draft} patch={patch} />
              </div>
              {!engineStatus.loggedIn && !draft.accountId && (
                <p className="lrow-note hint hint--warn">
                  <Icon name="lock" size={13} />{' '}
                  {engineStatus.soon
                    ? L('ui.pages.labelDoesntRunAgentsYetChange', { label: ENGINES[engine].label, name })
                    : L('ui.pages.labelIsntReadyNameWontReply', { label: ENGINES[engine].label, hasOff: !!engineStatus.off, name })}{' '}
                  {!engineStatus.soon && admin && (
                    <button className="link" onClick={() => (setTab('settings', 'modelos'), navigate({ kind: 'settings' }))}>
                      {L('ui.pages.openModels')}
                    </button>
                  )}
                </p>
              )}
              {/* Cursor's models carry the effort in the name (…-high, …-xhigh): no separate pick. */}
              {engine !== 'cursor' && (
                <Row label={L('ui.pages.reasoningEffort')} sub={L('ui.pages.moreEffortMeansLongerReasoning')}>
                  <Select
                    aria-label={L('ui.pages.reasoningEffort')}
                    value={draft.effort ?? null}
                    onChange={(v) => {
                      if (v) patch({ effort: v as Agent['effort'] }, true)
                    }}
                    options={EFFORTS.map((ef) => ({ value: ef.id, label: ef.label }))}
                    placeholder={L('ui.pages.pickAnEffort')}
                  />
                </Row>
              )}
              <Row label={L('ui.pages.monthlyLimit')} sub={hasMonthlyLimit(draft.limit) ? L('ui.pages.checkedBeforeEveryTurnAt', { name }) : L('ui.pages.noLimitNameUsesWhatItNeeds', { name })}>
                {/* No limit unless the person sets one: a switch, and the figure only once it's on. */}
                <span className="limit-field">
                  <Toggle label={L('ui.pages.capTheMonth')} on={hasMonthlyLimit(draft.limit)} onChange={(v) => patch({ limit: v ? SUGGESTED_LIMIT : 0 }, true)} />
                  {hasMonthlyLimit(draft.limit) && (
                    <span className="unit-input">
                      <NumberInput aria-label={L('ui.pages.monthlyLimitMillionsOfTokens')} min={0.1} step={0.5} value={draft.limit / 1_000_000} onChange={(n) => n > 0 && patch({ limit: safeLimit(n * 1_000_000) })} onBlur={() => timer.current && void flush()} />
                      <span className="unit-input__unit" aria-hidden>
                        {L('ui.pages.mTokens')}
                      </span>
                    </span>
                  )}
                </span>
              </Row>
              <Row label={L('ui.pages.maxEnabledRoutines')} sub={L('ui.pages.howManyRoutinesItCanHave')}>
                <NumberInput aria-label={L('ui.pages.maxEnabledRoutines')} min={1} step={1} value={draft.maxRoutines ?? MAX_AGENT_ROUTINES} onChange={(n) => patch({ maxRoutines: routineCap(n) })} onBlur={() => timer.current && void flush()} className="input--short" />
              </Row>
              {/* On: its replies never run two at once, in any conversation (src/core/runs.ts, enqueue); stored only when on. */}
              <Row
                label={L('ui.pages.oneReplyAtATime')}
                sub={L('ui.pages.newPromptsForNameWaitUntil', { name })}
              >
                <Toggle label={L('ui.pages.oneReplyAtATime')} on={draft.oneAtATime === true} onChange={(v) => patch({ oneAtATime: v ? true : undefined }, true)} />
              </Row>
              <ReserveModel draft={draft} patch={patch} />
            </Section>
          )}

          {pane('canais') && (
            <Section title={L('ui.pages.whereItTakesPart')} help={L('ui.pages.inEnabledChannelsNameReads', { name, handle: draft.handle, hasHandle: !!draft.handle })}>
              {channels.length === 0 && <Row label={<span className="muted">{L('ui.pages.noChannelsYet')}</span>} />}
              {channels.map((c) => (
                <Row
                  key={c.id}
                  label={
                    <span className="lrow__channel">
                      <Icon name="hash" size={14} /> {c.name}
                    </span>
                  }
                >
                  <Toggle label={`#${c.name}`} on={chosen.includes(c.id)} onChange={(on) => pickChannels(on ? [...chosen, c.id] : chosen.filter((x) => x !== c.id))} />
                </Row>
              ))}
              {/* Off: the router never calls it in on its own (src/core/router.ts chimeIn); stored only when off. */}
              {draft.kind !== 'tuca' && (
                <Row
                  label={L('ui.pages.joinsRelevantConversationsAutomatically')}
                  sub={L('ui.pages.inAChannelAfterAnotherAgents')}
                >
                  <Toggle label={L('ui.pages.joinsRelevantConversationsAutomatically')} on={draft.proactive !== false} onChange={(v) => patch({ proactive: v ? undefined : false }, true)} />
                </Row>
              )}
            </Section>
          )}

          {pane('canais') && draft.kind !== 'tuca' && <ReportsTo draft={draft} patch={patch} />}

          {!isNew && pane('canais') && <AgentSkills agentId={draft.id} name={draft.name} />}

          {/* Where it answers on WhatsApp: read and saved through admin-only calls, so only an admin sees it. */}
          {!isNew && admin && pane('canais') && existing && !existing.deleted && isTeam(existing) && <AgentWhatsApp agent={existing} />}

          {pane('ferramentas') && (
            <Section
              title={L('ui.pages.connectors')}
              help={
                <>
                  <p>{L('ui.pages.setEachConnectorsAccessLevel')}</p>
                  <p>
                    {L('ui.pages.sensitiveToolsPublishing')}
                  </p>
                </>
              }
            >
              {connectors.length === 0 && !existing?.awaits?.length && (
                <Row label={<span className="muted">{L('ui.pages.noConnectorsYet')}</span>}>
                  {admin && (
                    <button className="link" onClick={() => navigate({ kind: 'connectors' })}>
                      {L('ui.pages.addInConnectors')}
                    </button>
                  )}
                </Row>
              )}
              {connectors.map((c) => {
                const level = draft.grants[c.id] ?? 'none'
                const sensitive = c.tools.filter((t) => t.cls === 'sensitive' && t.enabled && !draft.autoApprove?.includes(`${c.id}:${t.name}`))
                // With people: whose account each one is. One that is each person's has no state of its own to show.
                const personal = isPersonal(c)
                return (
                  <Row
                    key={c.id}
                    label={
                      <span className="lrow__channel">
                        <ConnectorTile c={c} size={18} /> {c.name}
                        {whose && <span className={`tag ${personal ? 'tag--agent' : ''}`}>{personal ? L('ui.pages.eachPersons') : L('ui.pages.teams')}</span>}
                      </span>
                    }
                    sub={
                      personal ? (
                        `${L('ui.pages.accountOfWhoeverAsked')}${c.people ? ` · ${connectedCount(c, everyone)}` : ''}`
                      ) : c.status === 'needs_auth' ? (
                        <span className="lrow__warn">
                          {L('ui.pages.needsAuthorization')}
                          {admin && (
                            <>
                              {' · '}
                              <button className="link" onClick={() => authorizeConnector(c.id)}>
                                {L('ui.pages.authorizeInTheBrowser')}
                              </button>
                            </>
                          )}
                        </span>
                      ) : level === 'none' ? (
                        L('ui.pages.noToolsExposed')
                      ) : level === 'read' ? (
                        L('ui.pages.toolscountReadTools', { toolsCount: c.tools.filter((t) => t.cls === 'read' && t.enabled).length })
                      ) : (
                        L('ui.pages.toolscountTools', { toolsCount: c.tools.filter((t) => t.enabled).length, hasSensitiveCount: !!sensitive.length, sensitiveCount: sensitive.length })
                      )
                    }
                  >
                    <AccessPill value={level} options={LEVELS()} label={c.name} onChange={(v) => patch({ grants: { ...draft.grants, [c.id]: v } }, true)} />
                  </Row>
                )
              })}
              {/* An agent from the Loja: what it works with and nothing here serves yet. Its access comes by itself when a connector for it does. */}
              {(existing?.awaits ?? []).map((w) => (
                <Row
                  key={w.service}
                  label={<span className="muted">{STORE_SERVICES[w.service as StoreService]?.name() ?? w.service}</span>}
                  sub={
                    routinesOff
                      ? L('ui.pages.notConnectedYetWhenYouConnect')
                      : L('ui.pages.notConnectedYetWhenYouConnect2')
                  }
                >
                  {admin && (
                    <button className="link" onClick={() => navigate({ kind: 'connectors' })}>
                      {L('ui.pages.connectInConnectors')}
                    </button>
                  )}
                </Row>
              ))}
              {connectors.some(isPersonal) && (
                <p className="lrow-note hint">
                  {L('ui.pages.onAConnectorThatIsEachPersons', { name })}
                </p>
              )}
            </Section>
          )}

          {pane('ferramentas') && (
            <Section
              title={L('ui.pages.autonomy')}
              help={L('ui.pages.howFarNameGoesOnItsOwnAnd', { name })}
            >
              <AutonomyRows
                own={{ autonomy: draft.autonomy, actionRules: draft.actionRules, outsideGuard: draft.outsideGuard }}
                inherited={{ autonomy: globalAutonomy, actionRules: globalRules, outsideGuard: globalGuard }}
                readOnly={!admin}
                onChange={(p) => patch(p, true)}
                finerOpen={finerOpen}
                onFiner={setFinerOpen}
              >
                {!isNew && (
                  <Disclosure id="agent-rules" label={L('ui.pages.alwaysAllowedWithoutApproval')} value={always.length ? L('ui.pages.alwayscountRules', { alwaysCount: always.length }) : L('ui.pages.none')} open={rulesOpen} onToggle={setRulesOpen}>
                    {always.length === 0 ? (
                      <p className="muted small">{L('ui.pages.noneYetOnAnApprovalRequest')}</p>
                    ) : (
                      <div className="always">
                        {always.map((rule) => {
                          const cid = rule.slice(0, rule.indexOf(':'))
                          const { tool, account } = ruleTool(rule)
                          return (
                            <span key={rule} className="chip is-on always__rule">
                              {connectors.find((c) => c.id === cid)?.name ?? L('ui.pages.connector')} · {accountLabel(toolWords(tool), account)}
                              {admin && (
                                <button className="always__x" title={L('ui.pages.askForApprovalAgain')} aria-label={L('ui.pages.askForApprovalAgain')} onClick={() => patch({ autoApprove: always.filter((r) => r !== rule) }, true)}>
                                  <Icon name="x" size={11} />
                                </button>
                              )}
                            </span>
                          )
                        })}
                      </div>
                    )}
                  </Disclosure>
                )}
              </AutonomyRows>
            </Section>
          )}

          {pane('ferramentas') && (
            <Section
              title={L('ui.pages.webAndBrowser')}
              help={
                <>
                  <p>{L('ui.pages.webSearchUsesClaudeCodes')}</p>
                  <p>{L('ui.pages.ownBrowserAChromeOfItsOwn')}</p>
                  <p>{L('ui.pages.whatItDownloadsStaysInAFolder')}</p>
                </>
              }
            >
              <Row label={L('ui.pages.webSearch')}>
                <Toggle label={L('ui.pages.webSearch')} on={draft.web !== false} onChange={(v) => patch({ web: v }, true)} />
              </Row>
              <Row
                label={L('ui.pages.ownBrowser')}
                sub={
                  !isNew && draft.browser ? (
                    profiles ? (
                      // With several people: a profile per person and one for the team. Mine is mine to open; the
                      // team's, to open and to clear, is the admins'. Each person signs out of theirs in the Cofre.
                      <>
                        {L('ui.pages.profileForEachPersonInTheir')}
                        <br />
                        {admin && (
                          <>
                            <button className="link link--quiet" title={L('ui.pages.opensTheTeamsProfileTheOne')} onClick={() => browserAction(draft.id, 'show', 'team')}>
                              {L('ui.pages.openTheTeamsProfile')}
                            </button>
                            {' · '}
                          </>
                        )}
                        <button className="link link--quiet" title={L('ui.pages.opensYourProfileTheOneYour')} onClick={() => browserAction(draft.id, 'show', 'mine')}>
                          {L('ui.pages.openMyProfile')}
                        </button>
                        {admin && (
                          <>
                            {' · '}
                            <button
                              className="link link--quiet"
                              onClick={() =>
                                void confirmDialog({
                                  title: L('ui.pages.deleteTheTeamsLoginsInName', { name: draft.name }),
                                  body: L('ui.pages.onlyTheTeamsProfileIsCleared', { name: draft.name }),
                                  confirm: L('ui.pages.deleteTheTeamsLogins'),
                                  danger: true
                                }).then((ok) => ok && browserAction(draft.id, 'clear', 'team'))
                              }
                            >
                              {L('ui.pages.deleteTheTeamsLogins')}
                            </button>
                          </>
                        )}
                      </>
                    ) : (
                      <>
                        <button className="link link--quiet" title={L('ui.pages.opensItsBrowserWindowSoYou')} onClick={() => browserAction(draft.id, 'show')}>
                          {L('ui.pages.openItsBrowser')}
                        </button>
                        {' · '}
                        <button
                          className="link link--quiet"
                          onClick={() =>
                            void confirmDialog({
                              title: L('ui.pages.deleteTheLoginsInNameSBrowser', { name: draft.name }),
                              body: L('ui.pages.loginsCookiesHistoryAndDownloaded', { name: draft.name }),
                              confirm: L('ui.pages.deleteLogins'),
                              danger: true
                            }).then((ok) => ok && browserAction(draft.id, 'clear'))
                          }
                        >
                          {L('ui.pages.deleteLogins')}
                        </button>
                      </>
                    )
                  ) : undefined
                }
              >
                <Toggle label={L('ui.pages.ownBrowser')} on={!!draft.browser} onChange={(v) => patch({ browser: v }, true)} />
              </Row>
              {!isNew && draft.browser && (
                <div className="lrow lrow--stack">
                  <span className="lrow__label">
                    <span className="lrow__name">{L('ui.pages.vaultLogins')}</span>
                  </span>
                  <AgentVaultLogins agentId={draft.id} name={draft.name} />
                </div>
              )}
            </Section>
          )}

          {pane('ferramentas') && (
            <Section
              title={L('ui.pages.computerApps')}
              help={L('ui.pages.yourAppsNotesCalendarMail')}
            >
              <div className="lgroup__pad">
                <AppsCard apps={draft.apps ?? []} onChange={(apps) => patch({ apps }, true)} />
              </div>
            </Section>
          )}

          {!isNew && pane('ferramentas') && (
            <ComputerCard
              agentId={draft.id}
              name={draft.name || L('ui.pages.it')}
              kind={draft.computer ? (draft.computerKind ?? 'linux') : 'none'}
              onChange={(k) => patch({ computer: k !== 'none', computerKind: k === 'none' ? (draft.computerKind ?? 'linux') : k }, true)}
              grants={draft.grants}
              onGrant={(id, on) => {
                const next = { ...draft.grants }
                if (on) next[id] = 'read_write'
                else delete next[id]
                // An admin's page saves the agent itself (its draft keeps the change); anyone else's computer goes through the core.
                if (admin) patch({ grants: next }, true)
                else shareComputer(id, agentsWith(id, draft.id, on))
              }}
            />
          )}
          {!isNew && pane('ferramentas') && draft.computer && (
            <Section title={L('ui.pages.vaultKeys')} help={L('ui.pages.keysNameMayUseInItsCommands', { name })}>
              <div className="lgroup__pad">
                <AgentVaultKeys agentId={draft.id} name={draft.name} />
              </div>
            </Section>
          )}

          {pane('memoria') && (
            <Section title={L('ui.pages.memory')} help={L('ui.pages.memoriesAboutYouApplyToEvery')}>
              <Row label={L('ui.pages.newMemories')} sub={MEMORY_MODES().find((m) => m.value === draft.memory)?.hint}>
                <Select aria-label={L('ui.pages.newMemories')} value={draft.memory} onChange={(v) => v && patch({ memory: v as MemoryMode }, true)} options={MEMORY_MODES().map((m) => ({ value: m.value, label: m.label }))} />
              </Row>
              {!isNew && (
                <Row label={L('ui.pages.workNotes')} sub={notes ? L('ui.pages.notesWorkNotes', { notes }) : L('ui.pages.noWorkNotesYet')}>
                  <button className="link link--quiet" onClick={() => navigate({ kind: 'memory' })}>
                    {L('ui.pages.seeInMemory')}
                  </button>
                </Row>
              )}
            </Section>
          )}

          {pane('memoria') && (
            <Section title="Wiki" help={L('ui.pages.wikiHoldsYourTeamsShared')}>
              <Row label={L('ui.pages.readsTheWiki')}>
                <Toggle label={L('ui.pages.readsTheWiki')} on={(draft.wiki ?? 'read') === 'read'} onChange={(v) => patch({ wiki: v ? 'read' : 'none' }, true)} />
              </Row>
              <Row label={L('ui.pages.pages')}>
                <button className="link link--quiet" onClick={() => navigate({ kind: 'wiki' })}>
                  {L('ui.pages.openTheWiki')}
                </button>
              </Row>
            </Section>
          )}
        </div>
      </fieldset>
    </Page>
  )
}

const COMPUTER_STATE = (): Record<string, { label: string; tone: string }> => ({
  off: { label: L('ui.pages.off'), tone: '' },
  stopped: { label: L('ui.pages.stopped'), tone: 'tag--warn' },
  starting: { label: L('ui.pages.starting'), tone: 'tag--warn' },
  running: { label: L('ui.pages.running'), tone: 'tag--ok' },
  no_docker: { label: L('ui.pages.noDocker'), tone: 'tag--warn' },
  error: { label: L('ui.pages.didntStart'), tone: 'tag--danger' }
})

type ComputerChoice = 'none' | 'linux' | 'mac'
// The machine's own row: on a server it's the server; a person's own computer comes lent to it (LentRows).
const COMPUTER_CHOICES = (server = windowless()): { value: ComputerChoice; label: string }[] => [
  { value: 'none', label: L('ui.pages.no') },
  { value: 'linux', label: L('ui.pages.isolatedLinux') },
  { value: 'mac', label: server ? L('ui.pages.rightOnTheServer') : L('ui.pages.rightOnTheComputer') }
]

// One place an agent may work: the machine itself, or a computer someone lent the server.
function WhereRow({ icon, name, sub, children }: { icon: IconName; name: ReactNode; sub?: ReactNode; children?: ReactNode }): ReactNode {
  return (
    <div className="lrow where-row">
      <span className="where-row__icon" aria-hidden>
        <Icon name={icon} size={15} />
      </span>
      <div className="lrow__label">
        <div className="lrow__name">{name}</div>
        {sub && <div className="lrow__sub">{sub}</div>}
      </div>
      {children !== undefined && <div className="lrow__ctl">{children}</div>}
    </div>
  )
}

// "Nina trabalha no servidor e no MacBook de Ana.": where its commands run, in one line, over the rows that change it.
export function whereSummary(o: { name: string; server: boolean; kind: ComputerChoice; runs: boolean; lent: { name: string; on: boolean }[] }): string {
  const places: string[] = []
  if (o.runs && o.kind === 'linux') places.push(o.server ? L('ui.pages.inAnIsolatedLinuxOnTheServer') : L('ui.pages.inAnIsolatedLinuxOnThisComputer'))
  if (o.runs && o.kind === 'mac') places.push(o.server ? L('ui.pages.rightOnTheServer2') : L('ui.pages.rightOnThisComputer'))
  for (const c of o.lent) places.push(L('ui.pages.onName', { name: c.name }) + (c.on ? '' : L('ui.pages.offRightNow')))
  const and = L('ui.pages.and')
  const list = places.length > 1 ? `${places.slice(0, -1).join(', ')}${and}${places[places.length - 1]}` : places[0]
  const head = list
    ? L('ui.pages.nameWorksList', { name: o.name, list })
    : L('ui.pages.nameRunsCommandsOnNoComputer', { name: o.name })
  const lent = o.lent.length ? L('ui.pages.onALentComputerOnlyWhenWorking') : ''
  const brain = o.server ? L('ui.pages.itsConversationsAndMemory') : ''
  return head + lent + brain
}

function ComputerCard({ agentId, name, kind, onChange, grants, onGrant }: { agentId: string; name: string; kind: ComputerChoice; onChange: (k: ComputerChoice) => void; grants: Agent['grants']; onGrant: (connectorId: string, on: boolean) => void }): ReactNode {
  const info = useStore((s) => computerOf(s, agentId))
  // Looking is anyone's; starting, stopping, erasing and opening its folder, the admins'.
  const admin = useStore(amAdmin)
  const [confirmErase, setConfirmErase] = useState(false)
  const [confirmMac, setConfirmMac] = useState(false)
  useEffect(() => computerAction(agentId, 'refresh'), [agentId])
  // "Este computador" picked but not let yet: the choice shows picked, and only its confirmation
  // shows under it. Before, the card kept the last kind's panel (Linux's Docker, folders, erase)
  // under the confirmation, with Linux still picked, and that mix read as this computer's full card.
  const confirming = confirmMac && kind !== 'mac'
  const shown: ComputerChoice = confirming ? 'mac' : kind
  const isolated = useStore((s) => s.isolatedComputers)
  const server = windowless()
  // On a server without Docker (Tucano Pro's) an isolated Linux can't run: checking again changes nothing.
  const dockerless = kind === 'linux' && !isolated && !confirming
  const on = kind === 'linux' && !confirming && !dockerless
  const state = on ? (info && info.state !== 'off' ? info.state : 'stopped') : 'off'
  const st = COMPUTER_STATE()[state]!
  const lent = useStore(lentComputers)
  const summary = whereSummary({ name, server, kind, runs: kind !== 'none' && !(kind === 'linux' && !isolated), lent: server ? lent.filter((c) => (grants[c.id] ?? 'none') !== 'none').map((c) => ({ name: c.name, on: c.status === 'connected' })) : [] })

  return (
    <Section
      title={L('ui.pages.whereItWorks')}
      lead={summary}
      help={
        server
          ? L('ui.pages.whereItRunsCommandsInstalls')
          : L('ui.pages.whereItRunsCommandsInstalls2')
      }
    >
      <WhereRow
        icon={server ? 'globe' : 'laptop'}
        name={server ? L('ui.pages.server') : L('ui.pages.thisComputer')}
        sub={server ? `${location.host} · ${L('ui.pages.alwaysOn')}` : undefined}
      >
      <div className="segmented segmented--quiet" role="radiogroup" aria-label={server ? L('ui.pages.server') : L('ui.pages.thisComputer')}>
        {COMPUTER_CHOICES()
          .filter((c) => c.value !== 'linux' || isolated || kind === 'linux') // on a server without Docker there's none to have
          .map((c) => (
            <button
              key={c.value}
              role="radio"
              aria-checked={shown === c.value}
              className={shown === c.value ? 'is-active' : ''}
              onClick={() => {
                if (kind === c.value) return setConfirmMac(false)
                if (c.value === 'mac') return setConfirmMac(true)
                setConfirmMac(false)
                onChange(c.value)
              }}
            >
              {c.label}
            </button>
          ))}
      </div>
      </WhereRow>
      {dockerless && (
        <div className="lgroup__pad computer-body">
          <div className="computer">
            <span className="tag tag--warn">{L('ui.pages.noDocker')}</span>
            <span className="muted small grow">
              {L('ui.pages.dockerIsUnavailableOnThis')}
            </span>
            <button className="btn btn--sm" onClick={() => onChange('none')}>
              {L('ui.pages.switchToNo')}
            </button>
          </div>
        </div>
      )}
      {(confirming || kind === 'mac' || on) && <div className="lgroup__pad computer-body">
      {confirming && (
        <div className="mac-confirm">
          <p>
            {server ? (
              <>
                <strong>{L('ui.pages.itsCommandsWillRunRightOn')}</strong>{' '}
                {L('ui.pages.itCanAccessTucanosFilesAnd')}
              </>
            ) : (
              <>
                <strong>{L('ui.pages.itsCommandsWillRunRightOn2')}</strong>{' '}
                {L('ui.pages.itCanReachYourFilesYourOther')}
              </>
            )}
          </p>
          <p className="muted small">
            {L('ui.pages.stillTrueEveryCommandShows')}
          </p>
          <div className="row">
            <button className="btn btn--sm btn--danger" onClick={() => (setConfirmMac(false), onChange('mac'))}>
              {server ? L('ui.pages.letItUseTheServer') : L('ui.pages.letItUseThisComputer')}
            </button>
            <button className="btn btn--sm btn--ghost" onClick={() => setConfirmMac(false)}>
              {L('ui.pages.cancel')}
            </button>
          </div>
        </div>
      )}
      {kind === 'mac' && (
        <>
          <div className="computer">
            <span className="tag tag--warn">{server ? L('ui.pages.onTheServer') : L('ui.pages.onYourComputer')}</span>
            <span className="muted small grow">
              {server
                ? L('ui.pages.allowedItsCommandsRunRight')
                : L('ui.pages.allowedItsCommandsRunRight2')}
            </span>
          </div>
          <Services agentId={agentId} />
          {admin && (
            <div className="row computer__actions">
              <button className="btn btn--sm btn--ghost" onClick={() => computerAction(agentId, 'open_folder')}>
                {L('ui.pages.openItsFolder')}
              </button>
              <button className="btn btn--sm btn--ghost" disabled={!info?.services.some((x) => x.running)} onClick={() => computerAction(agentId, 'restart')}>
                {L('ui.pages.stopServices')}
              </button>
            </div>
          )}
        </>
      )}
      {on && (
        <>
          <div className="computer">
            <span className={`tag ${st.tone}`}>{st.label}</span>
            <span className="muted small grow">
              {state === 'no_docker'
                ? `${info?.detail ?? L('ui.pages.itNeedsDockerOpenOpenDocker')} ${L('ui.pages.thenClickCheckAgain')}`
                : state === 'error'
                  ? `${info?.detail ? `${info.detail} ` : ''}${L('ui.pages.tryStartingItAgainIfItKeeps')}`
                  : (info?.detail ?? (state === 'running' ? L('ui.pages.readyWorkFolderWork') : state === 'stopped' ? L('ui.pages.startsOnItsOwnWhenItNeeds') : ''))}
            </span>
            {admin && (state === 'stopped' || state === 'error') && (
              <button className="btn btn--sm" onClick={() => computerAction(agentId, 'start')}>
                {L('ui.pages.startNow')}
              </button>
            )}
            {state === 'no_docker' && (
              <button className="btn btn--sm" onClick={() => computerAction(agentId, 'refresh')}>
                {L('ui.pages.checkAgain')}
              </button>
            )}
          </div>
          <Services agentId={agentId} />
          <LentFolders agentId={agentId} />
          {admin && <div className="row computer__actions">
            <button className="btn btn--sm btn--ghost" onClick={() => computerAction(agentId, 'open_folder')}>
              {L('ui.pages.openFolder')}
            </button>
            <button className="btn btn--sm btn--ghost" disabled={state !== 'running'} onClick={() => computerAction(agentId, 'restart')}>
              {L('ui.pages.restart')}
            </button>
            {confirmErase ? (
              <>
                <button className="btn btn--sm btn--danger" onClick={() => (computerAction(agentId, 'erase'), setConfirmErase(false))}>
                  {L('ui.pages.eraseEverythingIncludingWork')}
                </button>
                <button className="btn btn--sm btn--ghost" onClick={() => setConfirmErase(false)}>
                  {L('ui.pages.cancel')}
                </button>
              </>
            ) : (
              <button className="btn btn--sm btn--ghost" onClick={() => setConfirmErase(true)}>
                {L('ui.pages.eraseComputer')}
              </button>
            )}
          </div>}
        </>
      )}
      </div>}
      {server && <LentRows grants={grants} onGrant={onGrant} />}
    </Section>
  )
}

// On a server, the computers people lent it from the desktop app (docs/local-node.md): each is a connector of
// its person's (an unset owner is the Tucano owner), named by who lent it; the viewer's own first.
type Lent = Omit<Connector, 'mine'> & { owner: string; ownerName: string; mine: boolean } // `mine` here: lent by the viewer (a computer has no account of one's own)
const lentComputers = (s: { connectors: Connector[]; people: { id: string; name: string; role: string }[]; you: string }): Lent[] => {
  const boss = s.people.find((p) => p.role === 'owner')?.id
  return s.connectors.flatMap((c) => {
    const node = nodeOf(c.url)
    if (!node) return []
    const owner = node.owner ?? boss ?? ''
    return [{ ...c, owner, ownerName: s.people.find((p) => p.id === owner)?.name ?? L('ui.pages.someone'), mine: owner === s.you }]
  }).sort((a, b) => Number(b.mine) - Number(a.mine)) // the viewer's own first
}
// The ones the viewer lent: theirs to give to agents.
const myComputers = (s: Parameters<typeof lentComputers>[0]): Lent[] => lentComputers(s).filter((c) => c.mine)
// The agents that would use a computer once one is turned on or off: the ones that have it now, give or take one.
const agentsWith = (connectorId: string, agentId: string, on: boolean): string[] => {
  const ids = getState()
    .agents.filter((a) => !a.archived && a.kind !== 'tuca' && (a.grants[connectorId] ?? 'none') !== 'none')
    .map((a) => a.id)
    .filter((id) => id !== agentId)
  return on ? [...ids, agentId] : ids
}

// How to lend a computer, where the person is: in the desktop app, one click to its Settings › Servers;
// in a browser, what to open on the computer.
function LendHint(): ReactNode {
  const open = typeof window === 'undefined' ? undefined : window.tucano?.openLending
  return (
    <div className="computer">
      <span className="muted small grow">
        {open
          ? L('ui.pages.forTheAgentsToUseYourComputer')
          : L('ui.pages.forTheAgentsToUseYourComputer2')}
      </span>
      {open && (
        <button className="btn btn--sm btn--primary" onClick={() => open()}>
          {L('ui.pages.lendThisComputer')}
        </button>
      )}
      {!open && <OpenInAppButton primary />}
    </div>
  )
}

// A lent computer's agents: each one on or off, or all at once. Its person decides (shareComputer), even without
// being an admin, since an agent reaches it only when working for them.
export function ComputerAgents({ connectorId }: { connectorId: string }): ReactNode {
  const agents = useStore((s) => s.agents.filter((a) => !a.archived && a.kind !== 'tuca'))
  const on = agents.filter((a) => (a.grants[connectorId] ?? 'none') !== 'none').map((a) => a.id)
  if (!agents.length) return <p className="muted small">{L('ui.pages.noAgentsHereYetTheComputer')}</p>
  const set = (ids: string[]): void => shareComputer(connectorId, ids)
  return (
    <div className="computer-agents">
      <div className="row row--between">
        <span className="small muted">
          {on.length === 0
            ? L('ui.pages.noAgentUsesItYet')
            : on.length === agents.length
              ? L('ui.pages.everyAgentUsesIt')
              : L('ui.pages.oncountOfAgentscountAgents', { onCount: on.length, agentsCount: agents.length })}
        </span>
        {on.length < agents.length ? (
          <button className="btn btn--sm btn--primary" onClick={() => set(agents.map((a) => a.id))}>
            {L('ui.pages.giveAllOfThemAccess')}
          </button>
        ) : (
          <button className="btn btn--sm btn--ghost" onClick={() => set([])}>
            {L('ui.pages.takeItFromAll')}
          </button>
        )}
      </div>
      <div className="computer-agents__list">
        {agents.map((a) => {
          const has = on.includes(a.id)
          return (
            <div key={a.id} className="computer-agents__row">
              <AgentAvatar agent={a} size={22} still />
              <span className="grow">{a.name}</span>
              <Toggle on={has} label={L('ui.pages.nameUsesTheComputer', { name: a.name })} onChange={(v) => set(v ? [...on, a.id] : on.filter((id) => id !== a.id))} />
            </div>
          )
        })}
      </div>
    </div>
  )
}

// Connectors, on a server: the viewer's lent computers first, with the agents that use each, or how to lend one.
function MyComputers(): ReactNode {
  const mine = useStore(myComputers)
  if (!windowless()) return null
  return (
    <section className="my-computers">
      <div className="row row--between">
        <strong>{L('ui.pages.yourComputer')}</strong>
      </div>
      {mine.length === 0 ? (
        <LendHint />
      ) : (
        mine.map((c) => (
          <div key={c.id} className="my-computers__one">
            <div className="row">
              <Icon name="laptop" size={15} />
              <strong className="grow">{c.name}</strong>
              <span className={`tag ${c.status === 'connected' ? 'tag--ok' : ''}`}>{c.status === 'connected' ? L('ui.pages.connected') : L('ui.pages.offTheTucanoAppIsClosedThere')}</span>
            </div>
            <ComputerAgents connectorId={c.id} />
          </div>
        ))
      )}
    </section>
  )
}

// On a server, in an agent's "Onde trabalha": every computer lent to the server, connected or off. The viewer's own
// turn on and off for this agent; someone else's only show, since only whoever lent one picks its agents
// (core/people.ts shareComputer). With none of the viewer's lent, how to lend it.
function LentRows({ grants, onGrant }: { grants: Agent['grants']; onGrant: (connectorId: string, on: boolean) => void }): ReactNode {
  const lent = useStore(lentComputers)
  const mine = lent.some((c) => c.mine)
  return (
    <>
      {lent.map((c) => {
        const has = (grants[c.id] ?? 'none') !== 'none'
        const live = c.status === 'connected'
        return (
          <WhereRow
            key={c.id}
            icon="laptop"
            name={c.name}
            sub={
              <>
                {c.mine ? L('ui.pages.lentByYou') : L('ui.pages.lentByOwnername', { ownerName: c.ownerName })} ·{' '}
                <span className={`where-row__dot ${live ? 'is-on' : ''}`} aria-hidden /> {live ? L('ui.pages.connected2') : L('ui.pages.off')}
              </>
            }
          >
            {!c.mine && <span className="muted small">{L('ui.pages.onlyOwnernameCanChange', { ownerName: c.ownerName })}</span>}
            <Toggle on={has} disabled={!c.mine} label={L('ui.pages.usesName', { name: c.name })} onChange={(v) => onGrant(c.id, v)} />
          </WhereRow>
        )
      })}
      {mine ? (
        <div className="where-foot muted small">
          <Icon name="laptop" size={13} />
          {L('ui.pages.forItToUseAnotherComputer')}
        </div>
      ) : (
        <div className="lgroup__pad computer-body">
          <LendHint />
        </div>
      )}
    </>
  )
}

// What the agent left running (servers, dashboards), on its computer or on the Mac.
function Services({ agentId }: { agentId: string }): ReactNode {
  const info = useStore((s) => computerOf(s, agentId))
  const admin = useStore(amAdmin)
  return (
    <>
      {info && info.services.length > 0 && (
        <div className="table computer__services">
          {info.services.map((svc) => (
            <div key={svc.name} className="table__row">
              <Icon name="globe" size={14} />
              <span className="grow">
                <strong>{svc.name}</strong> <span className="muted small">{L('ui.pages.port')} {svc.port} · {svc.running ? L('ui.pages.live') : L('ui.pages.stopped')}</span>
              </span>
              {svc.running && svc.url && (
                <>
                  <button className="btn btn--sm btn--ghost" onClick={() => openExternal(reachable(svc.url!))}>
                    {L('ui.pages.open')}
                  </button>
                  {admin && (
                    <button className="btn btn--sm btn--ghost" onClick={() => stopService(agentId, svc.name)}>
                      {L('ui.pages.stop')}
                    </button>
                  )}
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  )
}

// Folders of the Mac this agent's computer sees at /projetos/<name>.
function LentFolders({ agentId }: { agentId: string }): ReactNode {
  const folders = useStore((s) => agentById(s, agentId)?.folders ?? [])
  const [error, setError] = useState<string | null>(null)
  const home = useStore((s) => s.computers.find((c) => c.agentId === agentId)?.folder.match(/^\/(?:Users|home)\/[^/]+/)?.[0])
  const short = (p: string): string => (home && p.startsWith(home) ? `~${p.slice(home.length)}` : p)
  return (
    <div className="folders">
      <div className="row row--between">
        <strong className="small">{windowless() ? L('ui.pages.foldersOnTheServer') : L('ui.pages.foldersFromYourComputer')}</strong>
        <button className="btn btn--sm" onClick={() => void lendFolder(agentId).then(setError)}>
          {L('ui.pages.lendAFolder')}
        </button>
      </div>
      {folders.length === 0 ? (
        <p className="muted small">{L('ui.pages.lendAProjectFolderForThe')}</p>
      ) : (
        <>
          <div className="table">
            {folders.map((f) => (
              <div key={f.name} className="table__row folder">
                <Icon name="folder" size={14} />
                <span className="grow folder__body">
                  <code>/projetos/{f.name}</code>
                  <span className="muted small">{short(f.path)}</span>
                </span>
                <AccessPill
                  value={f.readOnly ? 'read_only' : 'read_write'}
                  label={L('ui.pages.accessToName', { name: f.name })}
                  options={[
                    { value: 'read_write', label: L('ui.pages.canChange'), tone: 'write' },
                    { value: 'read_only', label: L('ui.pages.readOnly2'), tone: 'read' }
                  ]}
                  onChange={(a) => folderAction(agentId, f.name, a)}
                />
                <button className="btn btn--sm btn--ghost" onClick={() => folderAction(agentId, f.name, 'return')}>
                  {L('ui.pages.giveBack')}
                </button>
              </div>
            ))}
          </div>
          <p className="hint">{L('ui.pages.lendingOrReturningAFolder')}</p>
        </>
      )}
      {error && <p className="field__error">{error}</p>}
    </div>
  )
}

// Before an agent (or every agent) goes with no guardrails: here, in Settings and in the introduction.
export const confirmNoGuardrails = (): Promise<boolean> =>
  confirmDialog({
    title: L('ui.pages.letItActWithNoGuardrails'),
    body: L('ui.pages.itSendsDeletesPublishesPays'),
    confirm: L('ui.pages.noGuardrails'),
    danger: true
  })

// How far an agent goes on its own (in Settings, every agent): a level, the outside-content guard, and a rule
// per kind of action for whoever wants it finer. On an agent's page, `inherited` is Settings and "Padrão"
// follows them. `readOnly`: someone who only looks at the agent.
type Autonomous = { autonomy?: Autonomy; actionRules?: ActionRules; outsideGuard?: boolean }

function AutonomyControls({ own, inherited, perAgent, readOnly, onChange }: { own: Autonomous; inherited?: Autonomous; perAgent?: boolean; readOnly?: boolean; onChange: (patch: Autonomous) => void }): ReactNode {
  const level = own.autonomy
  const effective: Autonomy = level ?? inherited?.autonomy ?? 'normal'
  const guard = own.outsideGuard ?? inherited?.outsideGuard ?? true
  const pick = async (next: Autonomy | undefined): Promise<void> => {
    if ((next ?? inherited?.autonomy) === 'free' && effective !== 'free') {
      if (!(await confirmNoGuardrails())) return
    }
    onChange({ autonomy: next })
  }
  const options: (Autonomy | 'default')[] = perAgent ? ['default', ...AUTONOMY_LEVELS] : [...AUTONOMY_LEVELS]
  const value = perAgent ? (level ?? 'default') : effective
  // What a kind does when its own row says nothing: the level (the agent's or Settings'), then Settings' rule.
  const base: Policy = perAgent ? { agentLevel: level, globalRules: inherited?.actionRules, globalLevel: inherited?.autonomy } : { globalLevel: own.autonomy }
  return (
    <div className="autonomy">
      <div className="segmented segmented--wide" role="radiogroup" aria-label={L('ui.pages.autonomy')}>
        {options.map((o) => (
          <button key={o} role="radio" aria-checked={value === o} className={value === o ? 'is-active' : ''} disabled={readOnly} onClick={() => value !== o && void pick(o === 'default' ? undefined : o)}>
            {o === 'default' ? L('ui.pages.default') : autonomyLabel(o)}
          </button>
        ))}
      </div>
      <p className="muted small">
        {autonomyHint(effective)}
        {effective === 'free' && guard ? ` ${L('ui.pages.withTheGuardBelowEnabled')}` : ''}
        {perAgent && !level ? ` ${L('ui.pages.defaultFollowsSettingsAgents', { autonomyLabel: autonomyLabel(effective).toLocaleLowerCase(locale()) })}` : ''}
      </p>
      <div className="key-row">
        <Icon name="shield" />
        <div className="grow">
          <strong>{L('ui.pages.requireApprovalForIrreversible')}</strong>
          <p className="muted small">
            {L('ui.pages.emailAPageOrAnIssueCanCarry')}
          </p>
        </div>
        <Toggle on={guard} onChange={(v) => !readOnly && onChange({ outsideGuard: v })} />
      </div>
      <details className="autonomy__rules">
        <summary>{L('ui.pages.fineTuneActionByAction')}</summary>
        <ActionRulesList rules={own.actionRules ?? {}} fallback={(k) => actionMode(k, base)} readOnly={readOnly} onChange={(actionRules) => onChange({ actionRules })} />
      </details>
    </div>
  )
}

// The same choices on an agent's page, as rows: the level as a pick with what it means under its name
// ("Padrão" follows Settings), the outside-content guard as a switch, then (children) the tools allowed
// for good, and the rules action by action folded under a row.
function AutonomyRows({ own, inherited, readOnly, onChange, finerOpen, onFiner, children }: { own: Autonomous; inherited: Autonomous; readOnly?: boolean; onChange: (patch: Autonomous) => void; finerOpen: boolean; onFiner: (open: boolean) => void; children?: ReactNode }): ReactNode {
  const level = own.autonomy
  const effective: Autonomy = level ?? inherited.autonomy ?? 'normal'
  const guard = own.outsideGuard ?? inherited.outsideGuard ?? true
  // A "no guardrails" turned down puts the pick back (the menu would keep showing what was clicked).
  const [asked, setAsked] = useState(0)
  const pick = async (next: Autonomy | undefined): Promise<void> => {
    if ((next ?? inherited.autonomy) === 'free' && effective !== 'free' && !(await confirmNoGuardrails())) return setAsked((n) => n + 1)
    onChange({ autonomy: next })
  }
  const base: Policy = { agentLevel: level, globalRules: inherited.actionRules, globalLevel: inherited.autonomy }
  const own_ = Object.keys(own.actionRules ?? {}).length
  const label = L('ui.pages.requireApprovalForIrreversible2')
  return (
    <>
      <Row
        label={L('ui.pages.level')}
        sub={
          <>
            {autonomyHint(effective)}
            {effective === 'free' && guard ? ` ${L('ui.pages.withTheGuardBelowEnabled')}` : ''}
            {!level ? ` ${L('ui.pages.defaultFollowsSettingsAgents', { autonomyLabel: autonomyLabel(effective).toLocaleLowerCase(locale()) })}` : ''}
          </>
        }
      >
        <Select
          key={asked}
          aria-label={L('ui.pages.autonomyLevel')}
          disabled={readOnly}
          value={level ?? 'default'}
          onChange={(v) => v && v !== (level ?? 'default') && void pick(v === 'default' ? undefined : (v as Autonomy))}
          options={[{ value: 'default', label: L('ui.pages.default') }, ...AUTONOMY_LEVELS.map((a) => ({ value: a, label: autonomyLabel(a) }))]}
        />
      </Row>
      <Row
        label={label}
        help={L('ui.pages.emailAPageOrAnIssueCanCarry')}
      >
        <Toggle label={label} on={guard} disabled={readOnly} onChange={(v) => onChange({ outsideGuard: v })} />
      </Row>
      {children}
      <Disclosure label={L('ui.pages.fineTuneActionByAction')} value={own_ ? L('ui.pages.ownWithTheirOwnRule', { own: own_ }) : L('ui.pages.byTheLevel')} open={finerOpen} onToggle={onFiner}>
        <ActionRulesList rules={own.actionRules ?? {}} fallback={(k) => actionMode(k, base)} readOnly={readOnly} onChange={(actionRules) => onChange({ actionRules })} />
      </Disclosure>
    </>
  )
}

const MODE_TONE: Record<ActionMode | 'default', PillTone> = { default: 'off', ask: 'ask', auto: 'write', off: 'never' }

// One row per action that matters, each with what the agent does about it. "Pelo nível" clears the row's own
// rule: then the level decides, and where it says nothing (normal), the tool's class, as always.
function ActionRulesList({ rules, fallback, readOnly, onChange }: { rules: ActionRules; fallback: (k: ActionKind) => ActionMode | undefined; readOnly?: boolean; onChange: (r: ActionRules) => void }): ReactNode {
  const set = (k: ActionKind, m: ActionMode | undefined): void => {
    const next: ActionRules = { ...rules }
    if (m) next[k] = m
    else delete next[k]
    onChange(next)
  }
  return (
    <div className="grants rules">
      {ACTION_KINDS.map((k) => {
        const own = rules[k]
        const by = fallback(k)
        const value: ActionMode | 'default' = own ?? 'default'
        const options: (ActionMode | 'default')[] = ['default', 'ask', 'auto', 'off']
        return (
          <div key={k} className="grant">
            <div className="grant__name">
              <Icon name="shield" size={15} />
              <div>
                <strong>{kindLabel(k)}</strong>
                <span className="muted small">
                  {actionHint(k)}
                  {!own ? ` · ${L('ui.pages.byTheLevel')}: ${by ? modeLabel(by).toLocaleLowerCase(locale()) : k === 'browser' || k === 'apps' ? modeLabel('ask').toLocaleLowerCase(locale()) : L('ui.pages.asksOnlyIfTheToolIsSensitive')}` : ''}
                </span>
              </div>
            </div>
            <AccessPill
              value={value}
              label={kindLabel(k)}
              disabled={readOnly}
              options={options.map((o) => ({ value: o, label: o === 'default' ? L('ui.pages.byLevel') : modeLabel(o), tone: MODE_TONE[o], hint: o === 'default' ? L('ui.pages.byLevelHint') : undefined }))}
              onChange={(o) => set(k, o === 'default' ? undefined : o)}
            />
          </div>
        )
      })}
    </div>
  )
}

export function Card({ title, lead, action, section, children }: { title: string; lead?: string; action?: ReactNode; section?: SettingsSectionId; children: ReactNode }): ReactNode {
  // Inside a settings subject the card is one of its groups: a small heading (left out when it only
  // repeats the subject's name), its lead, and the rows in one box. The subject carries the anchor.
  const subject = useContext(SettingsSubjectTitle)
  if (subject !== null) {
    const named = title !== subject
    return (
      <div className="settings-group">
        {(named || action) && (
          <div className="settings-group__head">
            {named ? <h3>{title}</h3> : <span />}
            {action}
          </div>
        )}
        {lead && <p className="settings-group__lead">{lead}</p>}
        <div className="settings-group__box">{children}</div>
      </div>
    )
  }
  return (
    <div className="card" id={section ? `settings-${section}` : undefined} data-settings-section={section} tabIndex={section ? -1 : undefined}>
      <div className="card__head">
        <div className="row row--between">
          <h2>{title}</h2>
          {action}
        </div>
        {lead && <p className="muted">{lead}</p>}
      </div>
      {children}
    </div>
  )
}

// `group`: what's inside is a set of buttons (a segmented choice). A label around buttons would name
// each one with the whole field and click the first on any click; a named group names the set only.
export function Field({ label, hint, error, group, children }: { label: string; hint?: string; error?: string | null; group?: boolean; children: ReactNode }): ReactNode {
  const id = useId()
  if (group)
    return (
      <div className={`field ${error ? 'has-error' : ''}`} role="group" aria-labelledby={`${id}-label`} aria-describedby={error || hint ? `${id}-hint` : undefined}>
        <span className="field__label" id={`${id}-label`}>
          {label}
        </span>
        {children}
        {error ? <span className="field__error" id={`${id}-hint`}>{error}</span> : hint ? <span className="hint" id={`${id}-hint`}>{hint}</span> : null}
      </div>
    )
  return (
    <label className={`field ${error ? 'has-error' : ''}`}>
      <span className="field__label">{label}</span>
      {children}
      {error ? <span className="field__error">{error}</span> : hint ? <span className="hint">{hint}</span> : null}
    </label>
  )
}

// ---------- Asks ----------

// Every agent's question to the person, in one place, the way Approvals gathers the approvals:
// without it a question only exists as a card inside the reply that made it, which in a long
// session is pages up (see the placement issue) or on a DM nobody opened.
type InboxQuestion = AskEntry & { decisions?: Decision[]; answers?: (Answer | null)[]; recommended?: (number | null)[] }

// Bilingual helper for this ported component (0.7.x L() is key-based).
const t = (pt: string, en: string): string => (lang() === 'pt-BR' ? pt : en)


export function AsksPage(): ReactNode {
  const inbox = useStore((s) => s.inbox)
  const conversations = useStore((s) => s.conversations)
  const agents = useStore((s) => s.agents)
  // Which one is being dismissed, and the two steps it takes: an ask left unanswered is gone for
  // good, and the only list that showed it was this one.
  const [dropping, setDropping] = useState<string | null>(null)
  // The one history row whose text is open. One at a time: the list is for scanning, the text for
  // reading the one you picked.
  const [opened, setOpened] = useState<string | null>(null)
  const [past, setPast] = useState<InboxQuestion[]>([])
  const questions = inbox.questions
  // What left the list: answered and closed asks, newest first. Reloaded when the open ones change,
  // which is exactly when one of them moved down here.
  const open = questions.length
  useEffect(() => {
    let live = true
    questionsHistory(30).then(
      (rows) => live && setPast(rows),
      () => {}
    )
    return () => {
      live = false
    }
  }, [open])
  const where = (conversationId: string | undefined, agentId: string): string => {
    const conv = conversations.find((c) => c.id === conversationId)
    const who = agents.find((x) => x.id === agentId)?.name
    if (!conv) return t('numa conversa que você não vê', "in a conversation you don't see")
    if (conv.kind === 'channel') return t(`em #${conv.name}`, `in #${conv.name}`)
    return who ? t(`na sua DM com ${who}`, `in your DM with ${who}`) : t('na sua DM', 'in your DM')
  }

  return (
    <Page
      title={t('Perguntas', 'Asks')}
      subtitle={t('O que os agentes perguntaram a você e ainda espera resposta, de todos eles, num lugar só.', 'What the agents asked you and is still waiting for an answer, from all of them, in one place.')}
    >
      {questions.length === 0 ? (
        <div className="empty empty--rest">
          <SleepingToucan />
          <p>{t('Nenhuma pergunta esperando.', 'No questions waiting.')}</p>
          <p className="muted">{t('Quando um agente precisar de uma decisão sua, a pergunta aparece aqui e na conversa.', 'When an agent needs a decision from you, the question shows up here and in the conversation.')}</p>
        </div>
      ) : (
        <div className="stack-list">
          {questions.map((q) => (
            <div key={q.id}>
              <div className="row row--between small muted list-meta">
                <span>
                  {where(q.conversationId, q.agentId)} · {time(q.createdAt)}
                </span>
                <span className="row">
                  {q.conversationId && conversations.some((c) => c.id === q.conversationId) && (
                    <button className="link" onClick={() => navigate({ kind: 'conversation', id: q.conversationId! })}>
                      {t('Ver na conversa', 'See in the conversation')}
                    </button>
                  )}
                  {dropping === q.id ? (
                    <>
                      <span>{t('Deixar sem resposta?', 'Leave it unanswered?')}</span>
                      <button className="link" onClick={() => (setDropping(null), dismissQuestion(q.id))}>
                        {t('Sim, dispensar', 'Yes, dismiss')}
                      </button>
                      <button className="link" onClick={() => setDropping(null)}>
                        {t('Manter', 'Keep it')}
                      </button>
                    </>
                  ) : (
                    <button className="link" onClick={() => setDropping(q.id)} title={t('Some perguntas não precisam de resposta: esta some daqui, fecha, e o agente segue sem ela.', "Some questions don't need an answer: this one leaves the page, closes, and the agent goes on without it.")}>
                      {t('Dispensar', 'Dismiss')}
                    </button>
                  )}
                </span>
              </div>
              <QuestionCard
                id={q.id}
                agentName={agents.find((x) => x.id === q.agentId)?.name}
                askedTo={q.askedTo}
                question={q.text}
                {...(q.decisions ? { decisions: q.decisions, ...(q.answers ? { answers: q.answers } : {}) } : {})}
                answered={false}
                inbox
              />
            </div>
          ))}
        </div>
      )}
      {past.length > 0 && (
        <>
          <h3 className="section-title">{t('Histórico', 'History')}</h3>
          <div className="table">
            {past.map((q) => (
              <AskedRow
                key={q.id}
                q={q}
                place={where(q.conversationId, q.agentId)}
                open={opened === q.id}
                onToggle={() => setOpened(opened === q.id ? null : q.id)}
              />
            ))}
          </div>
        </>
      )}
    </Page>
  )
}

// One answered or closed ask, in the same table the approvals keep their history in: the agent, the
// ask flattened to a single line, how it ended, when. Clicking the row opens the ask itself, which
// is stored as numbered lines whose options sit behind pipes and reads as a wall of text unshaped.
const askSummary = (text: string): string =>
  parseQuestionsText(text)
    .map((q) => q.question)
    .join(' · ')
    .replace(/\s+/g, ' ')
    .trim()

// The same text as markdown: one bullet per question, and one under it per option it offered.
const askMarkdown = (text: string): string =>
  parseQuestionsText(text)
    .map((q) =>
      q.options && q.options.length > 0 ? [`- ${q.question}`, ...q.options.map((o) => `  - ${o.label}`)].join('\n') : `- ${q.question}`
    )
    .join('\n')

export function AskedRow({
  q,
  place,
  open,
  onToggle
}: {
  q: InboxQuestion
  place: string
  open: boolean
  onToggle: () => void
}): ReactNode {
  const agent = useStore((s) => s.agents.find((x) => x.id === q.agentId))
  const you = useStore((s) => s.you)
  const people = useStore((s) => s.people)
  const by = q.answeredBy ? people.find((p) => p.id === q.answeredBy) : undefined
  const there = useStore((s) => s.conversations.some((c) => c.id === q.conversationId))
  const ended =
    q.state !== 'answered'
      ? t('sem resposta', 'no answer')
      : q.answeredBy === you
        ? t('por você', 'by you')
        : by
          ? t(`por ${by.name}`, `by ${by.name}`)
          : t('respondida', 'answered')
  const line = askSummary(q.text)
  return (
    <div className={`history-row ${q.state === 'answered' ? 'history-row--approved' : ''} ${open ? 'is-open' : ''}`}>
      <button type="button" className="history-row__line" onClick={onToggle} aria-expanded={open}>
        {agent ? <AgentAvatar agent={agent} size={20} /> : <span className="history-row__noone" />}
        <span className="history-row__what">
          <span className="grow truncate" title={line}>
            {line}
          </span>
          <span className="history-row__who">{agent?.name ?? t('Agente', 'Agent')}</span>
        </span>
        <span className="history-row__at">{time(q.answeredAt ?? q.createdAt)}</span>
        <span className="history-row__state">{ended}</span>
      </button>
      {open && (
        <ul className="history-row__more">
          <li>
            <div className="grow">
              {q.decisions?.length ? (
                <div className="history-questions">
                  {q.decisions.map((question, i) => {
                    const answer = q.answers?.[i] ?? undefined
                    const taken = answer?.chosen ?? []
                    return (
                      <div key={i} className="history-question">
                        <p className="history-question__title">{question.question}</p>
                        <div className="history-question__options">
                          {(question.options ?? []).map((option, j) => (
                            <span
                              key={j}
                              className={`history-question__option ${taken.includes(j) ? 'is-answered' : ''} ${q.recommended?.[i] === j ? 'is-recommended' : ''}`}
                            >
                              <span className="history-question__number">{j + 1}</span>
                              {/* The answer is running text beside the number, not a row of items:
                                  a long label wraps inside the card, and the agent's tag follows the
                                  last line of it instead of being pinned to the right of one line. */}
                              <span className="history-question__body">
                                <span className="history-question__label">{option.label}</span>
                                {option.description && (
                                  <>
                                    {' '}
                                    <span className="history-question__detail">{option.description}</span>
                                  </>
                                )}
                                {q.recommended?.[i] === j && (
                                  <>
                                    {' '}
                                    <span className="history-question__pill">{t('Recomendado', 'Recommended')}</span>
                                  </>
                                )}
                              </span>
                            </span>
                          ))}
                          {answer?.other && (
                            <span className="history-question__option history-question__option--said is-answered">
                              <span className="history-question__number">…</span>
                              <span className="history-question__label">{answer.other}</span>
                            </span>
                          )}
                          {answer?.text && (
                            <span className="history-question__option history-question__option--said is-answered">
                              <span className="history-question__number">…</span>
                              <span className="history-question__label">{answer.text}</span>
                            </span>
                          )}
                          {!answer?.other && !answer?.text && (answer?.skipped || !(question.options?.length ?? 0)) && (
                            <span className="history-question__option history-question__option--none">{t('sem resposta', 'no answer')}</span>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <Markdown remarkPlugins={[remarkGfm]}>{askMarkdown(q.text)}</Markdown>
              )}
              <span className="hint">
                {place} · {time(q.createdAt)}
              </span>
            </div>
            {there && (
              <button className="link link--quiet" onClick={() => navigate({ kind: 'conversation', id: q.conversationId! })}>
                {t('Ver na conversa', 'See in the conversation')}
              </button>
            )}
          </li>
        </ul>
      )}
    </div>
  )
}


// ---------- Approvals ----------

export function ApprovalsPage(): ReactNode {
  const team = useStore(teamMode)
  if (team) return <InboxPage />
  return <MyApprovals />
}

// A small panel under its button: open on click, gone on a click outside or Escape.
export function Popover({ label, title, className = '', panelClass = '', disabled, children }: { label: ReactNode; title?: string; className?: string; panelClass?: string; disabled?: boolean; children: (close: () => void) => ReactNode }): ReactNode {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const id = useId()
  useEffect(() => {
    if (!open) return
    // Opened near the bottom of a scrolled list (the last message, over the composer), it scrolls in whole.
    panel.current?.scrollIntoView?.({ block: 'nearest' })
    const out = (e: MouseEvent): void => {
      // A select's menu opens in a portal, outside the box: picking from it isn't a click away.
      if (e.target instanceof Element && e.target.closest('.select__menu')) return
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', out)
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('mousedown', out)
      window.removeEventListener('keydown', esc)
    }
  }, [open])
  return (
    <span ref={box} className="popover">
      <button type="button" className={className} title={title} disabled={disabled} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        {label}
      </button>
      {open && (
        <div ref={panel} id={id} role="dialog" aria-label={title} className={`popover__panel ${panelClass}`}>
          {children(() => setOpen(false))}
        </div>
      )}
    </span>
  )
}

// The agent page's Ferramentas tab, with its "always allowed" rules open: where they're seen and taken back.
let rulesFor: string | null = null
export function openAgentRules(agentId: string): void {
  rulesFor = agentId
  setTab('agent', 'ferramentas')
  navigate({ kind: 'agent', id: agentId })
}

// How many "do it without asking" an agent has: tools allowed for good, and kinds of action set to "sozinho".
const ruleCount = (a: Pick<Agent, 'autoApprove' | 'actionRules'>): number => (a.autoApprove?.length ?? 0) + Object.values(a.actionRules ?? {}).filter((m) => m === 'auto').length

// "Sempre permitir" lives on each agent (its tools, and its rules action by action): this lists who has any.
function AlwaysRulesLink(): ReactNode {
  const agents = useStore((s) => s.agents)
  const withRules = agents.filter((a) => !a.archived && ruleCount(a) > 0)
  return (
    <Popover label={L('ui.pages.alwaysAllowRules')} title={L('ui.pages.alwaysAllowRules')} className="text-btn" panelClass="popover__panel--end rules-pop">
      {(close) => (
        <>
          <p className="rules-pop__lead">{L('ui.pages.reviewAndRemoveEachAgents')}</p>
          {withRules.length === 0 ? (
            <p className="rules-pop__none">{L('ui.pages.noRulesYetApproveAndAlways')}</p>
          ) : (
            withRules.map((a) => (
              <button key={a.id} className="rules-pop__item" onClick={() => (close(), openAgentRules(a.id))}>
                <AgentAvatar agent={a} size={20} still />
                <span className="grow">{a.name}</span>
                <span className="muted">
                  {L('ui.pages.rulecountRules', { ruleCount: ruleCount(a) })} ›
                </span>
              </button>
            ))
          )}
        </>
      )}
    </Popover>
  )
}

// A request waiting: the same card as in the conversation, with where it came from and the way
// to it on the card's own top line.
function PendingApproval({ approval, where }: { approval: Approval; where: string }): ReactNode {
  const there = useStore((s) => s.conversations.some((c) => c.id === approval.conversationId))
  return (
    <div className="approval-slot">
      <ApprovalCard approval={approval} />
      <div className="approval-slot__meta">
        <span>
          {where} · {time(approval.createdAt)}
        </span>
        {there && (
          <button className="link" onClick={() => navigate({ kind: 'conversation', id: approval.conversationId })}>
            {L('ui.pages.seeInTheConversation')}
          </button>
        )}
      </div>
    </div>
  )
}

// Nothing waiting: the toucan asleep, small, on one line.
function NothingWaiting({ why }: { why: string }): ReactNode {
  return (
    <div className="rest-line">
      <SleepingToucan size={44} />
      <div>
        <p className="rest-line__title">{L('ui.pages.nothingWaitingForYou')}</p>
        <p className="rest-line__why">{why}</p>
      </div>
    </div>
  )
}

// What an approval was for, in a few words: "Rodar um comando", "Abrir pull request", "Send email".
export function approvalWhat(a: Approval): string {
  const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1)
  if (a.connectorId === COFRE) return typeof a.args['name'] === 'string' ? L('ui.pages.keyNome', { keyName: a.args['name'] }) : L('ui.pages.siteLogin')
  if (a.tool === ACCESS_REQUEST) return L('ui.pages.askForAccess')
  if (a.tool === CONNECT_ACCOUNT) return L('ui.pages.connectTheConnectornameAccount', { connectorName: a.connectorName })
  if (a.connectorId === COMPUTADOR) return shellActions(String(a.args['command'] ?? '')).map(kindLabel).join(', ') || L('ui.pages.runACommand')
  if (a.tool === 'open_pr') return L('ui.pages.openAPullRequest')
  if (a.connectorId === 'navegador') return L('ui.pages.clickInTheBrowser')
  if (a.connectorId === 'apps') return L('ui.pages.clickInApp2', { app: String(a.args['app'] ?? 'app'), app2: String(a.args['app'] ?? 'an app') })
  return cap(toolWords(a.tool))
}

const STATUS_WORD = (): Record<HistoryStatus, string> => ({
  approved: L('ui.pages.approved'),
  refused: L('ui.pages.refused'),
  failed: L('ui.pages.failed'),
  expired: L('ui.pages.expired')
})

// The times of a folded row: all of them up to four; past that, the first three and the last.
const timesOf = (items: Approval[]): string => {
  const hm = items.map((a) => new Date(a.decidedAt ?? a.createdAt).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }))
  return hm.length > 4 ? `${hm.slice(0, 3).join(', ')} … ${hm.at(-1)}` : hm.join(', ')
}

// One row of the history (one action, or the same one folded ×N). Opened, each time with what came
// of it, the reason, who decided and the way to the conversation.
export function HistoryRow({ group }: { group: HistoryGroup }): ReactNode {
  const agent = useStore((s) => agentById(s, group.agentId))
  const conversations = useStore((s) => s.conversations)
  const people = useStore((s) => s.people)
  const [open, setOpen] = useState(false)
  const n = group.items.length
  return (
    <div className={`history-row history-row--${group.status} ${open ? 'is-open' : ''}`}>
      <button className="history-row__line" aria-expanded={open} onClick={() => setOpen(!open)}>
        {agent ? <AgentAvatar agent={agent} size={20} still /> : <span className="history-row__noone" />}
        <span className="history-row__what">
          {group.what}
          {n > 1 && <span className="history-row__times">×{n}</span>}
          <span className="history-row__who">
            {agent?.name ?? L('ui.pages.agent2')} · {group.connectorName}
          </span>
        </span>
        <span className="history-row__at">{timesOf(group.items)}</span>
        <span className="history-row__state">{STATUS_WORD()[group.status]}</span>
      </button>
      {open && (
        <ul className="history-row__more">
          {group.items.map((a) => {
            const by = a.decidedBy ? people.find((p) => p.id === a.decidedBy)?.name : undefined
            return (
              <li key={a.id}>
                <span className="history-row__more-at">{time(a.decidedAt ?? a.createdAt)}</span>
                <span className="grow">
                  {a.outcome ?? (a.state === 'expired' ? L('ui.pages.expiredWithoutADecision') : '')}
                  {a.reason ? ` “${a.reason}”` : ''}
                  {by && a.state !== 'expired' && <span className="muted"> · {a.state === 'approved' ? L('ui.pages.approvedByBy', { by }) : L('ui.pages.refusedByBy', { by })}</span>}
                </span>
                {conversations.some((c) => c.id === a.conversationId) && (
                  <button className="link link--quiet" onClick={() => navigate({ kind: 'conversation', id: a.conversationId })}>
                    {L('ui.pages.seeInTheConversation')}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

// What was decided, by day, with the same action folded; "Só exceções" keeps what didn't go through.
function ApprovalHistory({ approvals }: { approvals: Approval[] }): ReactNode {
  const [only, setOnly] = useState(false)
  if (!approvals.some((a) => a.state !== 'pending')) return null
  const exceptions = exceptionCount(approvals)
  const days = groupHistory(approvals, approvalWhat, only)
  return (
    <section className="approvals-history">
      <div className="caps-title">
        <span className="grow">{L('ui.pages.history')}</span>
        <div className="segmented segmented--quiet" role="radiogroup" aria-label={L('ui.pages.show')}>
          <button role="radio" aria-checked={!only} className={!only ? 'is-active' : ''} onClick={() => setOnly(false)}>
            {L('ui.pages.all')}
          </button>
          <button role="radio" aria-checked={only} className={only ? 'is-active' : ''} onClick={() => setOnly(true)}>
            {L('ui.pages.exceptionsOnlyExceptions', { exceptions })}
          </button>
        </div>
      </div>
      {days.length === 0 && <p className="muted small approvals-history__none">{L('ui.pages.noneRefusedExpiredOrFailed')}</p>}
      {days.map((d) => (
        <div key={d.day} className="history-day">
          <div className="history-day__head">
            <strong>{dayLabel(d.day)}</strong> · {daySummary(d.counts)}
          </div>
          {d.rows.map((g) => (
            <HistoryRow key={g.key} group={g} />
          ))}
        </div>
      ))}
    </section>
  )
}

// What the person's harnesses did over MCP since they last looked (src/core/mcp.ts), one line each.
function HarnessNotices(): ReactNode {
  const harness = useStore((s) => s.inbox.harness) ?? []
  if (!harness.length) return null
  return (
    <>
      <div className="caps-title">{L('ui.pages.doneByYourHarnesses')}</div>
      <div className="stack-list">
        {harness.map((h) => (
          <div key={h.name} className="card row row--between">
            <span>
              {h.text} <span className="muted small">· {time(h.at)}</span>
            </span>
          </div>
        ))}
      </div>
      <div className="row">
        <button className="btn btn--ghost btn--sm" onClick={() => void harnessNoticeSeen()}>
          {L('ui.pages.seen')}
        </button>
        <button className="link small" onClick={() => (setTab('settings', 'harnesses'), navigate({ kind: 'settings' }))}>
          {L('ui.pages.seeTheKeys')}
        </button>
      </div>
    </>
  )
}

function MyApprovals(): ReactNode {
  const approvals = useStore((s) => s.approvals)
  const pending = approvals.filter((a) => a.state === 'pending')
  const conversations = useStore((s) => s.conversations)
  const agents = useStore((s) => s.agents)
  // On my own there is no "Pra você", so the documents that wait on me and the dates found in them show here.
  const docsWaiting = useStore((s) => s.inbox.documents) ?? []
  const docDates = useStore((s) => s.inbox.docDates) ?? []
  const where = (a: Approval): string => {
    const conv = conversations.find((c) => c.id === a.conversationId)
    const who = agents.find((x) => x.id === a.agentId)?.name
    return conv?.kind === 'channel' ? L('ui.pages.inName', { name: conv.name }) : who ? L('ui.pages.inTheDmWithWho', { who }) : L('ui.pages.inTheDm')
  }

  return (
    <Page title={L('ui.pages.approvals')} subtitle={L('ui.pages.reviewRequestsForSensitive')} actions={<AlwaysRulesLink />}>
      <HarnessNotices />
      {pending.length === 0 ? (
        docsWaiting.length + docDates.length > 0 ? null : <NothingWaiting why={L('ui.pages.requestsToPublishDeleteOr')} />
      ) : (
        <>
          <div className="caps-title">{L('ui.pages.waitingForYouPendingcount', { pendingCount: pending.length })}</div>
          <div className="stack-list">
            {pending.map((a) => (
              <PendingApproval key={a.id} approval={a} where={where(a)} />
            ))}
          </div>
        </>
      )}
      <DocInboxSections docs={docsWaiting} dates={docDates} />
      <ApprovalHistory approvals={approvals} />
    </Page>
  )
}

// With a team, "Pra você": what waits on me (approvals I decide, questions to me, and for admins the
// cards members sent), then what I asked that waits on someone else, then the history.
export function InboxPage(): ReactNode {
  const inbox = useStore((s) => s.inbox)
  const you = useStore((s) => s.you)
  const conversations = useStore((s) => s.conversations)
  const agents = useStore((s) => s.agents)
  const people = useStore((s) => s.people)
  const approvals = useStore((s) => s.approvals)
  const mine = new Set(inbox.approvals.map((a) => a.id))
  const asked = approvals.filter((a) => a.state === 'pending' && !mine.has(a.id) && a.requestedBy === you)
  const proposals = inbox.proposals ?? []
  const docsWaiting = inbox.documents ?? []
  const docDates = inbox.docDates ?? []
  // One answered by someone else while I was typing stays, with what I typed and who answered.
  const gone = (inbox.answered ?? []).filter((q) => questionDrafts.get(q.id)?.trim() && !inbox.questions.some((x) => x.id === q.id))
  const questions = [...inbox.questions.map((q) => ({ q, done: false })), ...gone.map((q) => ({ q, done: true }))]
  const nothing = inbox.approvals.length + questions.length + proposals.length + (inbox.harness?.length ?? 0) + docsWaiting.length + docDates.length === 0
  const where = (conversationId: string | undefined, agentId: string): string => {
    const conv = conversations.find((c) => c.id === conversationId)
    const who = agents.find((x) => x.id === agentId)?.name
    return conv?.kind === 'channel' ? L('ui.pages.inName', { name: conv.name }) : conv ? (who ? L('ui.pages.inYourDmWithWho', { who }) : L('ui.pages.inYourDm')) : L('ui.pages.inAConversationYouDontSee')
  }
  const meta = (conversationId: string | undefined, agentId: string, at: number): ReactNode => (
    <div className="row row--between small muted list-meta">
      <span>
        {where(conversationId, agentId)} · {time(at)}
      </span>
      {conversationId && conversations.some((c) => c.id === conversationId) && (
        <button className="link" onClick={() => navigate({ kind: 'conversation', id: conversationId })}>
          {L('ui.pages.seeInTheConversation')}
        </button>
      )}
    </div>
  )
  return (
    <Page title={L('ui.pages.forYou')} subtitle={L('ui.pages.approvalsQuestionsDocuments')} actions={<AlwaysRulesLink />}>
      {nothing && <NothingWaiting why={L('ui.pages.whenAnAgentNeedsYourApproval')} />}
      <HarnessNotices />
      {inbox.approvals.length > 0 && (
        <>
          <div className="caps-title">{L('ui.pages.approvalsApprovalscount', { approvalsCount: inbox.approvals.length })}</div>
          <div className="stack-list">
            {inbox.approvals.map((a) => (
              <PendingApproval key={a.id} approval={approvals.find((x) => x.id === a.id) ?? a} where={where(a.conversationId, a.agentId)} />
            ))}
          </div>
        </>
      )}
      {questions.length > 0 && (
        <>
          <div className="caps-title">{L('ui.pages.questionsQuestionscount', { questionsCount: questions.length })}</div>
          <div className="stack-list">
            {questions.map(({ q, done }) => (
              <div key={q.id}>
                {meta(q.conversationId, q.agentId, q.createdAt)}
                <QuestionCard id={q.id} agentName={agents.find((x) => x.id === q.agentId)?.name} askedTo={q.askedTo} question={q.text} {...(q.decisions ? { decisions: q.decisions, ...(q.answers ? { answers: q.answers } : {}) } : {})} answered={done} {...(q.answeredBy ? { answeredBy: q.answeredBy } : {})} inbox />
              </div>
            ))}
          </div>
        </>
      )}
      {proposals.length > 0 && (
        <>
          <div className="caps-title">{L('ui.pages.requestsForAnAdminToApply', { proposalsCount: proposals.length })}</div>
          <div className="stack-list">
            {proposals.map((p) => (
              <div key={`${p.id}:${p.index ?? 0}`}>
                <div className="row row--between small muted list-meta">
                  <span>
                    {L('ui.pages.someoneAsked', { name: people.find((x) => x.id === p.by)?.name, hasName: people.find((x) => x.id === p.by)?.name != null })} · {time(p.at)}
                  </span>
                </div>
                <ProposalCard message={{ id: p.id, conversationId: '', author: { kind: 'agent', id: p.agentId }, text: '', at: p.at, run: { status: 'done' } } as Message} index={p.index ?? 0} proposal={p.proposal} />
              </div>
            ))}
          </div>
        </>
      )}
      <DocInboxSections docs={docsWaiting} dates={docDates} />
      {asked.length > 0 && (
        <>
          <div className="caps-title">{L('ui.pages.youAskedWaitingOnSomeone')}</div>
          <div className="stack-list">
            {asked.map((a) => (
              <PendingApproval key={a.id} approval={a} where={where(a.conversationId, a.agentId)} />
            ))}
          </div>
        </>
      )}
      <ApprovalHistory approvals={approvals} />
    </Page>
  )
}

// ---------- Connectors ----------

const CLASS_ORDER: ToolClass[] = ['read', 'write', 'sensitive']
const CLASS_TONE: Record<ToolClass, PillTone> = { read: 'read', write: 'write', sensitive: 'ask' }
const CLASS_HINT = (): Record<ToolClass, string> => ({ read: L('ui.pages.classReadHint'), write: L('ui.pages.classWriteHint'), sensitive: L('ui.pages.classSensitiveHint') })
const CLASS_LABEL = (): Record<ToolClass, string> => ({ read: L('ui.pages.read2'), write: L('ui.pages.write'), sensitive: L('ui.pages.sensitive') })

export const STATUS = (): Record<Connector['status'], { label: string; tone: string }> => ({
  connected: { label: L('ui.pages.connected2'), tone: 'tag--ok' },
  connecting: { label: L('ui.pages.connecting'), tone: '' },
  needs_auth: { label: L('ui.pages.needsAuthorization2'), tone: 'tag--warn' },
  error: { label: L('ui.pages.didntConnect'), tone: 'tag--danger' },
  disconnected: { label: L('ui.pages.disconnected'), tone: 'tag--warn' }
})

// A server that comes inside Tucano has no command of its own to show: its name and version.
const address = (c: Connector): string =>
  c.kind === 'remote' ? (c.url ?? '') : isBuiltin(c.command) ? [`ms-365-mcp-server ${MS365_VERSION}`, ...(c.args ?? [])].join(' ') : [c.command, ...(c.args ?? [])].join(' ')

// Parses an optional custom timeout input (in seconds); blank means the 120 s default.
function parseTimeoutInput(raw: string): number | null {
  const s = raw.trim()
  if (!s) return null
  if (!/^\d+$/.test(s))
    throw new Error(
      L('ui.pages.timeoutMustBeAWholeNumber', { connectorTimeoutMinS: CONNECTOR_TIMEOUT_MIN_S, connectorTimeoutMaxS: CONNECTOR_TIMEOUT_MAX_S })
    )
  const n = Number(s)
  if (n < CONNECTOR_TIMEOUT_MIN_S || n > CONNECTOR_TIMEOUT_MAX_S)
    throw new Error(
      L('ui.pages.timeoutMustBeAWholeNumber', { connectorTimeoutMinS: CONNECTOR_TIMEOUT_MIN_S, connectorTimeoutMaxS: CONNECTOR_TIMEOUT_MAX_S })
    )
  return n
}

// Per-call timeout on a custom connector, editable without removing and re-adding it.
function ConnectorTimeout({ c }: { c: Connector }): ReactNode {
  const inputId = useId()
  const current = c.timeoutSeconds !== undefined ? String(c.timeoutSeconds) : ''
  const [value, setValue] = useState(current)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    setValue(c.timeoutSeconds !== undefined ? String(c.timeoutSeconds) : '')
    setError(null)
    setSaved(false)
  }, [c.id, c.timeoutSeconds])
  const dirty = value.trim() !== current
  const apply = async (next: number | null): Promise<void> => {
    setBusy(true)
    setError(null)
    setSaved(false)
    try {
      await setConnectorTimeout(c.id, next)
      setValue(next !== null ? String(next) : '')
      setSaved(true)
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^Error invoking.*?: /, '').replace(/^Error: /, '') : String(e))
    } finally {
      setBusy(false)
    }
  }
  const submit = (): void => {
    try {
      const parsed = parseTimeoutInput(value)
      void apply(parsed)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <form
      className="connector-timeout"
      onSubmit={(e) => {
        e.preventDefault()
        if (!busy && dirty) submit()
      }}
    >
      <label className="small" htmlFor={inputId}>
        <strong>{L('ui.pages.callTimeoutS')}</strong>
      </label>
      <div className="row connector-timeout__row">
        <input
          id={inputId}
          className="connector-timeout__input"
          type="number"
          min={CONNECTOR_TIMEOUT_MIN_S}
          max={CONNECTOR_TIMEOUT_MAX_S}
          step={1}
          inputMode="numeric"
          value={value}
          placeholder={String(CONNECTOR_TIMEOUT_DEFAULT_S)}
          onChange={(e) => (setValue(e.target.value), setError(null), setSaved(false))}
        />
        <button type="submit" className="btn btn--sm" disabled={busy || !dirty}>
          {L('ui.pages.save')}
        </button>
        {c.timeoutSeconds !== undefined && (
          <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => void apply(null)}>
            {L('ui.pages.useDefault')}
          </button>
        )}
        {saved && <span className="saved">{L('ui.pages.saved')}</span>}
      </div>
      <p className="muted small">
        {L('ui.pages.defaultConnectortimeoutdefaults', { connectorTimeoutDefaultS: CONNECTOR_TIMEOUT_DEFAULT_S, connectorTimeoutMinS: CONNECTOR_TIMEOUT_MIN_S, connectorTimeoutMaxS: CONNECTOR_TIMEOUT_MAX_S })}
      </p>
      {error && <p className="note note--error">{error}</p>}
    </form>
  )
}

// The token of a connector, set or replaced without removing it (which would lose the agents' access).
// A GitHub one can also sign in again by code, with Tucano's app.
function ConnectorToken({ id, github = false }: { id: string; github?: boolean }): ReactNode {
  const [pasting, setPasting] = useState(false)
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const save = (): void => {
    setBusy(true)
    setError(null)
    setConnectorToken(id, token)
      .then(() => setToken(''))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false))
  }
  const field = (
    <div className="row">
      <input className="grow" type="password" value={token} placeholder={L('ui.pages.tokenOrOpReplacesTheCurrent')} onChange={(e) => setToken(e.target.value)} />
      <button className="btn btn--sm" disabled={busy || !token.trim()} onClick={save}>
        {L('ui.pages.saveToken')}
      </button>
      {error && <span className="note note--error">{error}</span>}
    </div>
  )
  if (!github) return field
  // Signed in by code (or by a token): signing in again and choosing the repositories on GitHub side by side, the token behind a link.
  return (
    <div className="gh-sign-in__stack">
      <div className="row gh-sign-in__actions">
        <GitHubSignIn secondary label={L('ui.pages.signInWithGithubAgain')} finish={(attempt) => setConnectorGitHub(id, attempt)} />
        <button type="button" className="btn btn--sm" onClick={() => openExternal(GITHUB_APP.install)}>
          {L('ui.pages.chooseRepositories')}
        </button>
        {!pasting && (
          <button type="button" className="link small" onClick={() => setPasting(true)}>
            {L('ui.pages.useAToken')}
          </button>
        )}
      </div>
      {pasting && field}
    </div>
  )
}

export function ConnectorsPage(): ReactNode {
  const connectors = useStore((s) => s.connectors)
  const [openId, setOpenId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [importing, setImporting] = useState(false)
  const [agentId, setAgentId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const kept = useStore((s) => s.tabs['connectors'])
  const open = connectors.find((c) => c.id === openId)
  const admin = useStore(amAdmin)
  const personal = connectors.some(isPersonal)

  // Three ways into the same connectors: what's added (by service), who uses what (by agent), and the whole
  // store to add more (Marketplace). With nothing added yet, the Marketplace is where the page starts.
  const tab = kept === 'services' || kept === 'agents' || kept === 'market' ? kept : connectors.length || windowless() ? 'services' : 'market'
  // Kept once chosen, so connecting the first service from the Marketplace doesn't move the page under the person.
  useEffect(() => {
    if (admin && kept !== tab) setTab('connectors', tab)
  }, [admin, kept, tab])

  // Connectors are the admins': a member sees which the agents have, and how they are. The ones that are
  // each person's are theirs to connect too: "Minhas", on top, then the team's to read.
  if (!admin)
    return (
      <Page
        title={L('ui.pages.connectors')}
        subtitle={
          personal
            ? L('ui.pages.servicesTheAgentsWorkWith')
            : L('ui.pages.servicesTheTeamsAgentsWork')
        }
      >
        <MyComputers />
        {personal ? (
          <MemberConnectors status={STATUS()} />
        ) : connectors.length === 0 ? (
          <p className="muted">{L('ui.pages.noConnectorsYet')}</p>
        ) : (
          <div className="table">
            {connectors.map((c) => (
              <div key={c.id} className="table__row">
                <ConnectorTile c={c} size={20} />
                <span className="grow">
                  <strong>{c.name}</strong> <span className="muted small">· {L('ui.pages.toolscountTools2', { toolsCount: c.tools.filter((t) => t.enabled).length })}</span>
                </span>
                <span className={`tag ${STATUS()[c.status].tone}`}>{STATUS()[c.status].label}</span>
              </div>
            ))}
          </div>
        )}
        <AdminOnly>{L('ui.pages.onlyAnAdminAddsAuthorizes')}</AdminOnly>
      </Page>
    )

  const go = (t: string): void => (setTab('connectors', t), setQuery(''))
  const market = tab === 'market'
  return (
    <Page
      title={L('ui.pages.connectors')}
      subtitle={market ? L('ui.pages.findNewServicesForYourTeam') : L('ui.pages.manageTheServicesYourAgentsUse')}
      actions={
        market ? (
          <div className="row conn-actions">
            <button className="btn" onClick={() => setImporting(true)}>
              <Icon name="down" size={14} /> {L('ui.pages.importMcp')}
            </button>
            {!adding && (
              <button className="btn" onClick={() => setAdding(true)}>
                <Icon name="plus" size={14} /> {L('ui.pages.addCustom')}
              </button>
            )}
          </div>
        ) : (
          <button className="btn btn--primary" onClick={() => go('market')}>
            <Icon name="plus" size={14} /> {L('ui.pages.connect')}
          </button>
        )
      }
    >
      <div className="tabs conn-tabs" role="tablist">
        {(
          [
            ['services', L('ui.pages.byService')],
            ['agents', L('ui.pages.byAgent')],
            ['market', L('ui.pages.marketplace')]
          ] as const
        ).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'is-active' : ''} onClick={() => go(id)}>
            {label}
          </button>
        ))}
        {!market && (
          <label className="tabs__aside catalog__search conn-search">
            <Icon name="search" size={14} />
            <input type="text" value={query} placeholder={L('ui.pages.search')} aria-label={L('ui.pages.search')} onChange={(e) => setQuery(e.target.value)} />
          </label>
        )}
      </div>
      {adding && (
        <AddConnector
          onDone={(id) => {
            setAdding(false)
            if (id) setOpenId(id)
          }}
        />
      )}
      {tab === 'services' && (
        <>
          <MyComputers />
          <ConnectedServices status={STATUS()} onManage={setOpenId} query={query} faces={(ids) => <AgentFaces ids={ids} />} onBrowse={() => go('market')} />
        </>
      )}
      {tab === 'agents' && <AgentsAccess query={query} onOpen={setAgentId} onBrowse={() => go('market')} />}
      {market && <ConnectorMarket onManage={setOpenId} />}
      {importing && (
        <Modal title={L('ui.pages.importMcp')} onClose={() => setImporting(false)} className="connector-modal">
          <HarnessMcps onAdded={(id) => (setImporting(false), setOpenId(id))} />
        </Modal>
      )}
      {open && <ConnectorDetails c={open} onClose={() => setOpenId(null)} />}
      {agentId && <AgentAccessModal agentId={agentId} onOpen={(id) => (setAgentId(null), setOpenId(id))} onClose={() => setAgentId(null)} />}
    </Page>
  )
}

// The agents that can use something, as faces in a row: four at most, then "+n".
function AgentFaces({ ids, max = 4 }: { ids: string[]; max?: number }): ReactNode {
  const agents = useStore((s) => s.agents)
  const shown = ids.map((id) => agents.find((a) => a.id === id)).filter((a): a is Agent => !!a)
  if (!shown.length) return null
  return (
    <span className="conn-faces">
      {shown.slice(0, max).map((a) => (
        <span key={a.id} title={a.name}>
          <AgentAvatar agent={a} size={22} still />
        </span>
      ))}
      {shown.length > max && <span className="conn-faces__more">+{shown.length - max}</span>}
    </span>
  )
}

const liveAgents = (agents: Agent[]): Agent[] => agents.filter((a) => !a.archived && a.kind !== 'tuca')
// The connectors an agent's access is set on here: a lent computer is chosen where the agent works, not here.
const accessConnectors = (connectors: Connector[]): Connector[] => connectors.filter((c) => !nodeOf(c.url))

// "Por agente": one tile per agent, with the services it can use. A click opens its access to each one.
function AgentsAccess({ query, onOpen, onBrowse }: { query: string; onOpen: (id: string) => void; onBrowse: () => void }): ReactNode {
  const agents = useStore((s) => liveAgents(s.agents))
  const connectors = useStore((s) => accessConnectors(s.connectors))
  const words = query.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
  const usesOf = (a: Agent): Connector[] => connectors.filter((c) => (a.grants[c.id] ?? 'none') !== 'none')
  const shown = agents.filter((a) => !words || `${a.name} ${a.role} ${usesOf(a).map((c) => c.name).join(' ')}`.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().includes(words))
  if (!agents.length) return <p className="muted">{L('ui.pages.noAgentsYet')}</p>
  if (!connectors.length)
    return (
      <div className="conn-empty">
        <p className="muted">{L('ui.connectorStore.noServicesYet')}</p>
        <button className="btn btn--primary" onClick={onBrowse}>
          {L('ui.connectorStore.browseMarketplace')}
        </button>
      </div>
    )
  if (!shown.length) return <p className="muted small">{L('ui.connectorStore.nothingMatches', { query })}</p>
  return (
    <div className="conn-grid">
      {shown.map((a) => {
        const uses = usesOf(a)
        return (
          <div key={a.id} className="catalog__card is-mine conn-tile" role="button" tabIndex={0} onClick={() => onOpen(a.id)} onKeyDown={(e) => e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onOpen(a.id))}>
            <span className="conn-tile__head">
              <AgentAvatar agent={a} size={40} still />
              <span className="catalog__text">
                <strong>{a.name}</strong>
                <span className="small muted catalog__state">{L('ui.connectorStore.servicesCount', { n: uses.length })}</span>
              </span>
              <Icon name="chevron" size={14} />
            </span>
            <span className="conn-tile__foot small">
              <span className="conn-faces">
                {uses.slice(0, 5).map((c) => (
                  <span key={c.id} title={c.name}>
                    <ConnectorTile c={c} size={22} />
                  </span>
                ))}
                {uses.length > 5 && <span className="conn-faces__more">+{uses.length - 5}</span>}
                {!uses.length && <span className="muted">{L('ui.pages.noAccessYet')}</span>}
              </span>
              <span className="muted">{L('ui.connectorStore.manage')}</span>
            </span>
          </div>
        )
      })}
    </div>
  )
}

// One agent's access to every connector, changed in place: no access, read, or read and write.
function AccessLevel({ agent, c }: { agent: Agent; c: Connector }): ReactNode {
  return <AccessPill value={agent.grants[c.id] ?? 'none'} options={LEVELS()} label={`${agent.name} · ${c.name}`} onChange={(v) => setGrant(agent.id, c.id, v)} />
}

function AgentAccessModal({ agentId, onOpen, onClose }: { agentId: string; onOpen: (connectorId: string) => void; onClose: () => void }): ReactNode {
  const agent = useStore((s) => s.agents.find((a) => a.id === agentId))
  const connectors = useStore((s) => accessConnectors(s.connectors))
  if (!agent) return null
  return (
    <Modal title={agent.name} onClose={onClose} className="connector-modal">
      <div className="connector-modal__body">
        <p className="muted small">{L('ui.pages.whatNameCanUseInEachService', { name: agent.name })}</p>
        <div className="conn-access">
          {connectors.map((c) => (
            <div key={c.id} className="conn-access__row">
              <button className="conn-access__who" onClick={() => onOpen(c.id)}>
                <ConnectorTile c={c} size={24} />
                <span className="truncate">{c.name}</span>
                {c.status === 'needs_auth' && <span className="tag tag--warn">{STATUS().needs_auth.label}</span>}
              </button>
              <AccessLevel agent={agent} c={c} />
            </div>
          ))}
        </div>
      </div>
    </Modal>
  )
}

// A connector's state, who uses it and its tools, in a window over the page.
export function ConnectorDetails({ c, onClose }: { c: Connector; onClose: () => void }): ReactNode {
  const users = useStore((s) => s.agents.filter((a) => (a.grants[c.id] ?? 'none') !== 'none'))
  const agents = useStore((s) => liveAgents(s.agents))
  const entry = entryOf(c)
  const own = entry?.app // signs in with the person's own app: it can be changed here
  const [changing, setChanging] = useState(false)
  // With people: whose its account is. One that is each person's has no team account, so nothing of the
  // connector's own state (always disconnected), sign-in or token shows: only the reader's own account.
  const shared = useStore(sharesConnectors)
  const personal = isPersonal(c)
  const node = !!nodeOf(c.url)
  // Three tabs over one connector: who uses it, its tools, and how it's set up. All three stay in the
  // window (the hidden ones only hidden), so what's typed in one isn't lost by looking at another.
  const [tab, setTab] = useState<'agents' | 'tools' | 'settings'>('agents')
  const on = c.tools.filter((t) => t.enabled).length
  const needsSignIn = !personal && !c.setupRequired && (c.status === 'needs_auth' || (c.status === 'error' && c.auth === 'oauth'))
  return (
    <Modal title={c.name} onClose={onClose} className="connector-modal">
      <div className="connector-modal__body">
        <div className="conn-head">
          <ConnectorTile c={c} size={42} />
          <span className="conn-head__text">
            {personal ? (
              <span className="tag tag--agent">{L('ui.pages.eachPersons')}</span>
            ) : (
              <span className="catalog__state small">
                <span className={`catalog__dot ${STATUS()[c.status].tone}`} />
                {STATUS()[c.status].label}
              </span>
            )}
            <span className="muted small">
              {c.kind === 'stdio' ? L('ui.pages.localServer') : L('ui.pages.onlineServer')} · {L('ui.connectorStore.toolsCount', { n: on })}
            </span>
          </span>
          {needsSignIn && (
            // An OAuth renewal that failed "for a passing reason" leaves it in error, where Reconnect never opens the browser.
            <button className="btn btn--primary btn--sm" onClick={() => authorizeConnector(c.id)}>
              {L('ui.pages.authorizeInTheBrowser')}
            </button>
          )}
        </div>
        {!personal && c.error && (
          <div className="note note--error">
            {c.error}
            {c.status === 'error' && !c.setupRequired && ` ${L('ui.pages.clickReconnectIfItKeepsHappening')}`}
            {c.errorDetail && c.errorDetail !== c.error && (
              <details className="engine-problem__more note__more">
                <summary>{L('ui.pages.seeDetails')}</summary>
                <pre>{c.errorDetail}</pre>
              </details>
            )}
          </div>
        )}
        <div className="tabs conn-modal__tabs" role="tablist">
          {(
            [
              ['agents', L('ui.pages.agentsTab'), node ? '' : `${users.length}`],
              ['tools', L('ui.pages.toolsTab'), `${c.tools.length}`],
              ['settings', L('ui.pages.settingsTab'), '']
            ] as const
          ).map(([id, label, n]) => (
            <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'is-active' : ''} onClick={() => setTab(id)}>
              {label}
              {n && <span className="tabs__n">{n}</span>}
            </button>
          ))}
        </div>
        <div className="conn-modal__pane" hidden={tab !== 'agents'}>
          {shared && !node && <ConnectorWhose c={c} />}
          {node ? (
            <ComputerAgents connectorId={c.id} />
          ) : agents.length ? (
            <div className="conn-access">
              <p className="muted small">{users.length ? L('ui.pages.chooseWhatEachAgentCanDo') : L('ui.pages.noAgentUsesItYetGiveAccess')}</p>
              {agents.map((a) => (
                <div key={a.id} className="conn-access__row">
                  <span className="conn-access__who">
                    <AgentAvatar agent={a} size={26} still />
                    <span className="truncate">{a.name}</span>
                  </span>
                  <AccessLevel agent={a} c={c} />
                </div>
              ))}
            </div>
          ) : (
            <p className="muted small">{L('ui.pages.noAgentUsesItYetGiveAccess')}</p>
          )}
        </div>
        <div className="conn-modal__pane" hidden={tab !== 'tools'}>
          {c.tools.length > 0 && (
            <div className="tools__head small muted">
              <span>{L('ui.pages.tool')}</span>
              <span>{L('ui.pages.class')}</span>
              <span>{L('ui.pages.highRisk')}</span>
              <span>{L('ui.pages.on')}</span>
            </div>
          )}
          {c.tools.map((t) => {
            // A runner (Composio's) has no class of its own: each call counts as what it runs.
            const runner = perCallTool(c.url, t.name)
            return (
              <div key={t.name} className={`tools__row ${t.enabled ? '' : 'is-off'}`} title={t.description}>
                <code>
                  {t.name}
                  {t.isNew && <span className="tag tag--warn tools__new">{L('ui.pages.new')}</span>}
                </code>
                {runner ? (
                  <span className="small muted" title={L('ui.pages.readsRunRightAwayWritesNeed')}>
                    {L('ui.pages.perCall')}
                  </span>
                ) : (
                  <AccessPill
                    value={t.cls ?? null}
                    label={t.name}
                    onChange={(v) => updateTool(c.id, t.name, { cls: v })}
                    // The server's floor (a node's command or file write): the classes under it aren't offered.
                    options={CLASS_ORDER.slice(t.floor ? CLASS_ORDER.indexOf(t.floor) : 0).map((k) => ({ value: k, label: CLASS_LABEL()[k], tone: CLASS_TONE[k], hint: CLASS_HINT()[k] }))}
                    placeholder={L('ui.pages.pickAClass')}
                  />
                )}
                <input
                  type="checkbox"
                  // Marked by the computer's owner (a node): it stays on.
                  disabled={t.lockedHighRisk || (t.cls !== 'sensitive' && !runner)}
                  checked={t.lockedHighRisk || (t.highRisk && (t.cls === 'sensitive' || runner))}
                  title={t.lockedHighRisk ? L('ui.pages.computersOwnerMarkedItHigh') : undefined}
                  onChange={(e) => updateTool(c.id, t.name, { highRisk: e.target.checked })}
                />
                <Toggle on={t.enabled} onChange={(v) => updateTool(c.id, t.name, { enabled: v })} />
              </div>
            )
          })}
          <p className="hint">{L('ui.pages.newToolsTheServerPublishes')}</p>
          {personal && (
            <p className="hint">
              {L('ui.pages.classesAndWhatIsOnHoldFor')}
            </p>
          )}
        </div>
        <div className="conn-modal__pane conn-modal__settings" hidden={tab !== 'settings'}>
          <div className="conn-modal__how">
            <strong className="small">{L('ui.pages.pictureTitle')}</strong>
            <ConnectorIconPicker c={c} />
          </div>
          {!personal && c.kind === 'remote' && c.auth === 'token' && <ConnectorToken id={c.id} github={entryOf(c)?.id === 'github'} />}
          {!entry && !node && <ConnectorTimeout c={c} />}
          {own && (
            <div>
              <button className="btn btn--sm" onClick={() => setChanging(true)}>
                {own.provider === 'google' ? L('ui.pages.yourGoogleApp') : L('ui.pages.yourSlackApp')}
              </button>
            </div>
          )}
          <div className="conn-modal__how">
            <strong className="small">{L('ui.pages.howItRuns')}</strong>
            <span className="mono small conn-modal__address">{address(c)}</span>
            {c.kind === 'stdio' && <span className="muted small">{L('ui.pages.localConnectorRunsAProcess')}</span>}
          </div>
          {entry?.warning && <ThirdPartyWarning text={entry.warning()} />}
        </div>
      </div>
      <div className="conn-modal__foot">
        <button
          className="btn btn--ghost btn--sm conn-modal__remove"
          onClick={() =>
            void confirmDialog({
              title: L('ui.pages.removeName', { name: c.name }),
              body: L('ui.pages.agentsLoseAccessToItsTools'),
              confirm: L('ui.pages.removeName2', { name: c.name })
            }).then((ok) => ok && (removeConnector(c.id), onClose()))
          }
        >
          {L('ui.pages.remove')}
        </button>
        {!personal && c.status !== 'connecting' && (
          <button className="btn btn--sm" onClick={() => reconnectConnector(c.id)}>
            {c.status === 'connected' ? L('ui.pages.refreshTools') : L('ui.pages.reconnect')}
          </button>
        )}
      </div>
      {changing && own && <OwnAppSetup provider={own.provider} onClose={() => setChanging(false)} />}
    </Modal>
  )
}

// Whose a connector's account is, on its page: the team's (one account, an admin connects it) or each person's.
// An admin picks, and the core says why when it can't be each person's (a command with its own variables).
// On one that is each person's: who connected theirs (never the account), and the reader's own account.
function ConnectorWhose({ c }: { c: Connector }): ReactNode {
  const people = useStore((s) => s.people)
  const personal = isPersonal(c)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pick = (scope: ConnectorScope): void => {
    if (busy || scope === (personal ? 'person' : 'team')) return
    setBusy(true)
    setError(null)
    setConnectorScope(c.id, scope)
      .catch((e: unknown) => setError(e instanceof Error ? e.message.replace(/^Error invoking.*?: /, '').replace(/^Error: /, '') : String(e)))
      .finally(() => setBusy(false))
  }
  const names = (list: string[]): string => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} ${L('ui.pages.and2')} ${list.at(-1)}`)
  const done = people.filter((p) => c.people?.includes(p.id))
  const missing = people.filter((p) => !c.people?.includes(p.id))
  return (
    <div className="connector-whose">
      <div className="row row--between connector-whose__head">
        <strong>{L('ui.pages.whoseAccountItIs')}</strong>
        <div className="segmented segmented--quiet" role="radiogroup" aria-label={L('ui.pages.whoseAccountItIs')}>
          <button role="radio" aria-checked={!personal} disabled={busy} className={personal ? '' : 'is-active'} onClick={() => pick('team')}>
            {L('ui.pages.teams2')}
          </button>
          <button role="radio" aria-checked={personal} disabled={busy} className={personal ? 'is-active' : ''} onClick={() => pick('person')}>
            {L('ui.pages.eachPersons2')}
          </button>
        </div>
      </div>
      <p className="muted small">
        {personal
          ? L('ui.pages.eachPersonConnectsTheirOwn')
          : L('ui.pages.oneAccountTheAgentsUseThe')}
      </p>
      {error && <p className="note note--error">{error}</p>}
      {personal && (
        <>
          <p className="muted small">
            {L('ui.pages.inChannelsTheAgentsUseOnly')}
          </p>
          <div className="connector-whose__block">
            <div className="row row--between">
              <strong>{L('ui.pages.whoConnectedTheirs')}</strong>
              <span className="muted small">{L('ui.pages.donecountOfPeoplecount', { doneCount: done.length, peopleCount: people.length })}</span>
            </div>
            {done.length > 0 && (
              <div className="connector-whose__people">
                {done.map((p) => (
                  <span key={p.id} className="tag">
                    {p.name}
                  </span>
                ))}
              </div>
            )}
            {/* Who is missing is named only while they are few: a long list of who did nothing says little. */}
            <p className="muted small">
              {done.length === 0
                ? `${L('ui.pages.noOneConnectedYet')} `
                : missing.length > 5
                  ? `${L('ui.pages.missingcountPeopleStillTo', { missingCount: missing.length })} `
                  : missing.length > 0 && `${L('ui.pages.stillToConnect', { missingCount: missing.length })} ${names(missing.map((p) => p.name))}. `}
              {L('ui.pages.agentAsksEachOneToConnect')}
              {done.length > 0 && ` ${L('ui.pages.youSeeWhoConnectedNeverThe')}`}
            </p>
          </div>
          <div className="connector-whose__block">
            <strong>{L('ui.pages.myAccount')}</strong>
            <MyAccount c={c} />
          </div>
        </>
      )}
    </div>
  )
}

// "a b 'c d'" -> ["a", "b", "c d"]
const splitArgs = (line: string): string[] => [...line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]!)

export function AddConnector({ onDone }: { onDone: (id?: string) => void }): ReactNode {
  const demo = useStore((s) => s.demoServer)
  const [kind, setKind] = useState<'remote' | 'stdio'>('remote')
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [auth, setAuth] = useState<ConnectorAuth>('oauth')
  const [token, setToken] = useState('')
  const [command, setCommand] = useState('')
  const [args, setArgs] = useState('')
  const [env, setEnv] = useState('')
  const [timeoutSecs, setTimeoutSecs] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const timeoutSeconds = parseTimeoutInput(timeoutSecs)
      const envMap = Object.fromEntries(
        env
          .split('\n')
          .map((l) => l.trim())
          .filter((l) => l.includes('='))
          .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()])
      )
      const id = await addConnector(
        kind === 'remote'
          ? { kind, name, url, auth, token: auth === 'token' ? token : undefined, ...(timeoutSeconds !== null ? { timeoutSeconds } : {}) }
          : { kind, name, command, args: splitArgs(args), env: envMap, ...(timeoutSeconds !== null ? { timeoutSeconds } : {}) }
      )
      onDone(id)
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^Error: /, '') : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title={L('ui.pages.newConnector')} lead={L('ui.pages.credentialsAreEncryptedIn')}>
      <div className="segmented segmented--wide" role="radiogroup" aria-label={L('ui.pages.type')}>
        <button role="radio" aria-checked={kind === 'remote'} className={kind === 'remote' ? 'is-active' : ''} onClick={() => setKind('remote')}>
          {L('ui.pages.remoteUrl')}
        </button>
        <button role="radio" aria-checked={kind === 'stdio'} className={kind === 'stdio' ? 'is-active' : ''} onClick={() => setKind('stdio')}>
          {L('ui.pages.localCommand')}
        </button>
      </div>
      <Field label={L('ui.pages.name')}>
        <input value={name} placeholder={kind === 'remote' ? L('ui.pages.eGLinear') : L('ui.pages.eGPostgres')} onChange={(e) => setName(e.target.value)} />
      </Field>
      {kind === 'remote' ? (
        <>
          <Field label={L('ui.pages.mcpServerUrl')}>
            <input value={url} placeholder="https://mcp.linear.app/mcp" onChange={(e) => setUrl(e.target.value)} />
          </Field>
          <Field label={L('ui.pages.authentication')}>
            <Select
              value={auth ?? null}
              onChange={(v) => { if (v) setAuth(v as ConnectorAuth) }}
              options={[
                { value: 'oauth', label: L('ui.pages.oauthOpensTheBrowserToAuthorize') },
                { value: 'token', label: L('ui.pages.tokenAuthorizationBearerHeader') },
                { value: 'none', label: L('ui.pages.none2') }
              ]}
              placeholder={L('ui.pages.pickAnAuthentication')}
            />
          </Field>
          {auth === 'token' && (
            <Field label="Token" hint={L('ui.pages.orA1passwordReferenceOpVault')}>
              <input type="password" value={token} onChange={(e) => setToken(e.target.value)} />
            </Field>
          )}
        </>
      ) : (
        <>
          <p className="warn-box">
            <Icon name="terminal" size={14} /> {L('ui.pages.itWillRunAProcessOnYourComputer')}
          </p>
          <div className="grid2">
            <Field label={L('ui.pages.command')}>
              <input value={command} placeholder="npx" onChange={(e) => setCommand(e.target.value)} />
            </Field>
            <Field label={L('ui.pages.arguments')}>
              <input value={args} placeholder="-y @modelcontextprotocol/server-postgres postgres://…" onChange={(e) => setArgs(e.target.value)} />
            </Field>
          </div>
          <Field label={L('ui.pages.environmentVariables')} hint={L('ui.pages.onePerLineNameValueValues')}>
            <textarea rows={2} value={env} onChange={(e) => setEnv(e.target.value)} />
          </Field>
        </>
      )}
      <Field
        label={L('ui.pages.callTimeoutSeconds')}
        hint={L('ui.pages.optionalDefaultConnectortimeoutdefaults', { connectorTimeoutDefaultS: CONNECTOR_TIMEOUT_DEFAULT_S, connectorTimeoutMinS: CONNECTOR_TIMEOUT_MIN_S, connectorTimeoutMaxS: CONNECTOR_TIMEOUT_MAX_S })}
      >
        <input
          type="number"
          min={CONNECTOR_TIMEOUT_MIN_S}
          max={CONNECTOR_TIMEOUT_MAX_S}
          step={1}
          inputMode="numeric"
          value={timeoutSecs}
          placeholder={String(CONNECTOR_TIMEOUT_DEFAULT_S)}
          onChange={(e) => setTimeoutSecs(e.target.value)}
        />
      </Field>
      {kind === 'stdio' && demo && (
        <button
          className="link small"
          onClick={() => {
            setName(L('ui.pages.tasksDemo'))
            setCommand(demo.command)
            setArgs(demo.args.map((a) => (a.includes(' ') ? `"${a}"` : a)).join(' '))
          }}
        >
          {L('ui.pages.fillInWithTheDemoServerA')}
        </button>
      )}
      {error && <p className="note note--error">{error}</p>}
      <div className="row connector__actions">
        <span className="grow" />
        <button className="btn btn--ghost" onClick={() => onDone()}>
          {L('ui.pages.cancel')}
        </button>
        <button className="btn btn--primary" disabled={busy || !name.trim()} onClick={() => void submit()}>
          {busy ? L('ui.pages.connecting2') : L('ui.pages.connect')}
        </button>
      </div>
    </Card>
  )
}

// The skills this agent follows: a box per active skill. Changes save right away.
function AgentSkills({ agentId, name }: { agentId: string; name: string }): ReactNode {
  const skills = useStore((s) => s.skills.filter((k) => k.state === 'active'))
  const everyone = useStore((s) => s.agents.filter(isTeam).map((a) => a.id))
  const [q, setQ] = useState('')
  const [group, setGroup] = useState<string | null>(null)
  const [onlyMine, setOnlyMine] = useState(false)
  const [error, setError] = useState('')
  const toggle = (k: Skill, on: boolean): void => {
    setError('')
    // The same list the Tuca's card computes (shared/types.ts), so the two never drift.
    // A refused save leaves the box as it was, so the reason has to show, or the click looks lost.
    saveSkill({ id: k.id, name: k.name, description: k.description, body: k.body, agents: skillAgentsFor(k, agentId, on, everyone), source: k.source }).catch((e: unknown) =>
      setError(e instanceof Error ? e.message.replace(/^Error invoking.*?: /, '').replace(/^Error: /, '') : String(e))
    )
  }
  // One this agent can't be taken off (shared/types.ts, the same rule the Tuca's card checks) stays ticked
  // here. Archiving it in Skills is the way out, and the tooltip says so.
  const last = (k: Skill): boolean => skillApplies(k, agentId) && lastFollower(k, agentId, everyone)
  const groupOf = (k: Skill): string => skillGroup(k.source)
  const counts = new Map<string, number>()
  for (const k of skills) counts.set(groupOf(k), (counts.get(groupOf(k)) ?? 0) + 1)
  const needles = q.trim().toLowerCase()
  const shown = skills
    .filter((k) => (group ? groupOf(k) === group : true))
    .filter((k) => (onlyMine ? skillApplies(k, agentId) : true))
    .filter((k) => (needles ? `${k.name} ${k.description} ${groupOf(k)}`.toLowerCase().includes(needles) : true))
  // What this agent carries into every message: the descriptions of the ones that apply to it,
  // counted as the prompt does (~4 characters per token).
  const cost = Math.round(skills.filter((k) => skillApplies(k, agentId)).reduce((n, k) => n + k.name.length + 2 + k.description.length, 0) / 4)
  const bulk = (on: boolean): void => {
    for (const k of shown) {
      if (on ? skillApplies(k, agentId) : !skillApplies(k, agentId) || last(k)) continue
      toggle(k, on)
    }
  }
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  return (
    <Section bare title="Skills" help={L('ui.pages.recipesTheAgentFollowsIt', { name, hasName: !!name })}>
      {skills.length === 0 ? (
        <p className="muted small">
          {L('ui.pages.noSkillsYet')}{' '}
          <button className="link" onClick={() => navigate({ kind: 'skills' })}>
            {L('ui.pages.createOneOrBringItFromClaude')}
          </button>
        </p>
      ) : (
        <>
          <div className="skill-filter">
            <div className="skill-filter__search">
              <Icon name="search" size={14} />
              <input
                value={q}
                placeholder={L('ui.pages.findASkillByNameOrDescription')}
                aria-label={L('ui.pages.findASkill')}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
            <label className="check check--inline">
              <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} />
              <span className="small">{L('ui.pages.onlyThisAgents')}</span>
            </label>
          </div>
          <div className="skill-groups">
            <button className={`chip ${group === null ? 'is-on' : ''}`} onClick={() => setGroup(null)}>
              {L('ui.pages.all2')} <span className="muted">{skills.length}</span>
            </button>
            {groups.map(([id, n]) => (
              <button key={id} className={`chip ${group === id ? 'is-on' : ''}`} onClick={() => setGroup(group === id ? null : id)}>
                {id} <span className="muted">{n}</span>
              </button>
            ))}
          </div>
          <div className="row row--between small muted skill-filter__meta">
            <span>
              {L('ui.pages.showncountOfSkillscount', { shownCount: shown.length, skillsCount: skills.length })} ·{' '}
              {L('ui.pages.tokensTokensPerMessage', { tokens: tokens(cost) })}
            </span>
            <span className="row">
              <button className="link" onClick={() => bulk(true)}>
                {L('ui.pages.tickTheShownOnes')}
              </button>
              <button className="link" onClick={() => bulk(false)}>
                {L('ui.pages.untickTheShownOnes')}
              </button>
            </span>
          </div>
          {error && <p className="note note--error">{error}</p>}
          {shown.length === 0 ? (
            <p className="muted small">{L('ui.pages.noSkillMatchesThatFilter')}</p>
          ) : (
            <div className="checks checks--skills">
              {shown.map((k) => {
                const on = skillApplies(k, agentId)
                const only = last(k)
                const origin = skillOrigin(k.source)
                return (
                  <label key={k.id} className="check check--skill" title={only ? L('ui.pages.onlyThisAgentUsesItToHave', { name, hasName: !!name }) : undefined}>
                    <input type="checkbox" checked={on} disabled={only} onChange={(e) => toggle(k, e.target.checked)} />
                    <span>
                      <strong>{k.name}</strong>
                      {origin && <span className="tag">{L('ui.pages.fromYour')} {origin === 'codex' ? 'Codex' : origin === 'claude' ? 'Claude Code' : 'Hermes'}</span>}
                      <span className="muted small">{k.agents.length === 0 ? L('ui.pages.allAgents') : `${k.agents.length} ${k.agents.length === 1 ? L('ui.pages.agent3') : L('ui.pages.agents')}`}</span>
                      <span className="small skill__desc">{k.description}</span>
                    </span>
                  </label>
                )
              })}
            </div>
          )}
        </>
      )}
    </Section>
  )
}

// ---------- tabs ----------

type TabList = readonly (readonly [string, string])[]
// The groups at the top of Settings, from settings-structure.ts: only those this person has something
// in. A member sees only what's theirs to change; the phone (Telegram) is the owner's alone.
export const SETTINGS_TABS = (team = false, admin = true, owner = true): TabList =>
  settingsGroups(settingsStructure({ admin, owner, team, servers: hasServers() })).map((group) => [group, settingsGroupLabel(group)])
const AGENT_TABS = (): TabList => [
  ['perfil', L('ui.pages.profile')],
  ['canais', L('ui.pages.channelsAndSkills')],
  ['ferramentas', L('ui.pages.tools')],
  ['memoria', L('ui.pages.memory')]
]

// The page's open tab, kept while the app is open; the first one when the kept one isn't there.
function useTab(page: string, tabs: TabList): string {
  const kept = useStore((s) => s.tabs[page])
  return tabs.some(([id]) => id === kept) ? kept! : tabs[0]![0]
}

// `aside`: what shows at the bar's right end (an agent's "Salvando…" once its head scrolled away).
function Tabs({ page, tabs, aside }: { page: string; tabs: TabList; aside?: ReactNode }): ReactNode {
  const active = useTab(page, tabs)
  return (
    <div className="tabs" role="tablist">
      {tabs.map(([id, label]) => (
        <button key={id} role="tab" aria-selected={active === id} className={active === id ? 'is-active' : ''} onClick={() => setTab(page, id)}>
          {label}
        </button>
      ))}
      {aside && <span className="tabs__aside">{aside}</span>}
    </div>
  )
}

// Whom the agent answers to (src/shared/org.ts). With that set, the one above hands it work in its own
// channel and gets the answer back; with no one answering to anyone, nothing changes.
function ReportsTo({ draft, patch }: { draft: Agent; patch: (p: Partial<Agent>, now?: boolean) => void }): ReactNode {
  const agents = useStore((s) => s.agents)
  const bosses = possibleBosses(agents, draft.id)
  const below = directReports(agents, draft.id)
  const boss = bosses.find((a) => a.id === draft.reportsTo)
  const none = L('ui.pages.noOne')
  return (
    <Section
      title={L('ui.pages.team')}
      help={L('ui.pages.agentsDelegateToThoseBelow')}
    >
      <Row
        label={L('ui.pages.answersTo')}
        sub={
          boss
            ? L('ui.pages.nameCanAskThisAgentForWork', { name: boss.name, name2: draft.name, hasName: !!draft.name })
            : undefined
        }
      >
        <Select
          aria-label={L('ui.pages.answersTo')}
          value={boss?.id ?? null}
          onChange={(v) => patch({ reportsTo: v || undefined }, true)}
          options={[{ value: '', label: none }, ...bosses.map((a) => ({ value: a.id, label: a.role ? `${a.name} · ${a.role}` : a.name }))]}
          placeholder={none}
        />
      </Row>
      {below.length > 0 && <Row label={L('ui.pages.answeringToIt')} sub={below.map((a) => a.name).join(', ')} />}
    </Section>
  )
}

// A model to run with, from what each harness in use offers, or another by name.
// Where the agent's replies go when its model's subscription is out (a 5-hour or weekly limit, a 429).
// Off by default. Turned on, it starts on another login of the same harness when there is one (the
// limit is the account's), else on another harness, since the same subscription is out for both.
// More can follow, up to MAX_RESERVES, each tried in order when the ones before are out too.
function ReserveModel({ draft, patch }: { draft: Agent; patch: (p: Partial<Agent>, now?: boolean) => void }): ReactNode {
  const usable = useStore((s) => usableEngines(s.settings))
  const accounts = useStore((s) => s.settings.accounts) ?? []
  const main = modelInfo(draft.modelId)?.engine
  const mainAccount = accounts.find((a) => a.id === draft.accountId && a.engine === main)
  const list = reservesOf(draft)
  const on = list.length > 0
  const save = (next: Reserve[], now?: boolean): void => {
    const [first, ...more] = next
    patch({ fallbackModelId: first?.modelId, fallbackAccountId: first?.accountId, moreReserves: more.length ? more : undefined }, now)
  }
  // A reserve not in the list yet: the main model, then each reserve's, on a login of its harness not used so
  // far (the limit is the account's); else a model of a ready harness no one in the list runs on.
  const another = (): Reserve => {
    const used = new Set([`${draft.modelId}|${mainAccount?.id ?? ''}`, ...list.map((r) => `${r.modelId}|${r.accountId ?? ''}`)])
    for (const modelId of [draft.modelId, ...list.map((r) => r.modelId)]) {
      const engine = modelInfo(modelId)?.engine
      const logins = ['', ...accounts.filter((a) => a.engine === engine).map((a) => a.id)] // '': the usual login
      const login = logins.length > 1 ? logins.find((id) => !used.has(`${modelId}|${id}`)) : undefined
      if (login !== undefined) return { modelId, ...(login ? { accountId: login } : {}) }
    }
    const taken = new Set([main, ...list.map((r) => modelInfo(r.modelId)?.engine)])
    const engine = usable.find((e) => !taken.has(e)) ?? usable.find((e) => e !== main) ?? usable[0]
    return { modelId: MODELS.find((m) => m.engine === engine)?.id ?? draft.modelId }
  }
  const change = (i: number, r: Reserve, now?: boolean): void => save(list.map((x, j) => (j === i ? r : x)), now)
  const label = L('ui.pages.fallbackModel')
  return (
    <>
      <Row
        label={label}
        help={L('ui.pages.atTheMainModels5HourOrWeekly', { name: draft.name, hasName: !!draft.name })}
        sub={L('ui.pages.usedWhenTheMainModelReaches')}
      >
        <Toggle label={label} on={on} onChange={(v) => (v ? save([another()], true) : patch({ fallbackModelId: undefined, fallbackAccountId: undefined, moreReserves: undefined }, true))} />
      </Row>
      {list.map((r, i) => {
        const reserve = modelInfo(r.modelId)
        const reserveAccounts = accounts.filter((a) => a.engine === reserve?.engine)
        const reserveAccount = reserveAccounts.find((a) => a.id === r.accountId)
        const sameLogin = !!reserve && reserve.engine === main && reserveAccount?.id === mainAccount?.id
        const name = list.length > 1 ? L('ui.pages.fallbackI', { i: i + 1 }) : L('ui.pages.fallback')
        const accountName = list.length > 1 ? L('ui.pages.fallbackIAccount', { i: i + 1 }) : L('ui.pages.fallbackAccount')
        return (
          <Fragment key={i}>
            <Row label={name} className="lrow--wide">
              <ModelPicker value={r.modelId} onChange={(modelId) => change(i, { modelId, ...(modelInfo(modelId)?.engine === reserve?.engine && r.accountId ? { accountId: r.accountId } : {}) })} />
              {list.length > 1 && (
                <button className="btn btn--ghost btn--sm" aria-label={L('ui.pages.removeFallbackI', { i: i + 1 })} onClick={() => save(list.filter((_, j) => j !== i), true)}>
                  {L('ui.pages.remove2')}
                </button>
              )}
            </Row>
            {reserve && reserveAccounts.length > 0 && (
              <Row label={accountName} sub={reserveAccount && !reserveAccount.loggedIn ? <span className="lrow__warn">{L('ui.pages.thisAccountIsNotSignedIn')}</span> : undefined}>
                <Select
                  aria-label={accountName}
                  value={reserveAccount?.id ?? null}
                  onChange={(v) => change(i, { modelId: r.modelId, ...(v ? { accountId: v } : {}) }, true)}
                  options={[
                    { value: '', label: L('ui.pages.labelSUsualOne', { label: ENGINES[reserve.engine].label }) },
                    ...reserveAccounts.map((a) => ({ value: a.id, label: a.name + (a.loggedIn ? '' : L('ui.pages.notSignedIn')) }))
                  ]}
                  placeholder={L('ui.pages.labelSUsualOne', { label: ENGINES[reserve.engine].label })}
                />
              </Row>
            )}
            {sameLogin && (
              <p className="lrow-note hint hint--warn">
                {r.modelId === draft.modelId
                  ? L('ui.pages.fallbackUsesTheSameModel')
                  : L('ui.pages.fallbackUsesTheSameRuntime')}
                {reserveAccounts.length > 0 ? L('ui.pages.chooseAnotherAccountUnder') : ''}
              </p>
            )}
          </Fragment>
        )
      })}
      {on && list.length < MAX_RESERVES && (
        <Row label="" className="lrow--wide">
          <button className="btn btn--ghost btn--sm" onClick={() => save([...list, another()], true)}>
            {L('ui.pages.anotherFallback')}
          </button>
        </Row>
      )}
    </>
  )
}

export function ModelSelect(p: { value: string; onChange: (v: string) => void; jev?: boolean; engines?: EngineId[] }): ReactNode {
  return <ModelPicker {...p} />
}

// `label` names it for a screen reader when no text sits next to it (a card's action, say).
export function Toggle({ on, onChange, disabled, label }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }): ReactNode {
  return <button className={`toggle ${on ? 'is-on' : ''}`} role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)} />
}

// ---------- Settings ----------

// Português or English: the app's, and the language agents answer in. Labeled in both, so anyone finds it.
export function LanguagePicker({ className = '' }: { className?: string }): ReactNode {
  const language = useStore((s) => s.settings.language)
  return (
    <div className={`segmented lang-picker ${className}`} role="radiogroup" aria-label="Idioma · Language">
      {LANGS.map((l) => (
        <button key={l} type="button" role="radio" lang={l} aria-checked={language === l} className={language === l ? 'is-active' : ''} onClick={() => language !== l && updateSettings({ language: l })}>
          {langName(l)}
        </button>
      ))}
    </div>
  )
}

// Issue to PR (spec §22): the token the app pushes agent/* branches and opens PRs with.
// The team as a file, and backups of everything.
const MAX_UPLOAD = 40_000_000 // a browser's request has a cap (64 MB) and base64 grows a third
function TeamCard(): ReactNode {
  const [note, setNote] = useState('')
  const [hermes, setHermes] = useState(false)
  const owner = useStore(amOwner) // Hermes reads the server's folder: the owner's
  const settings = useStore((s) => s.settings)
  // Grok Bot has no export: one of the person's agents there runs this skill and writes our .zip.
  const grokSkill = (): void => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([exportSkill], { type: 'text/markdown' }))
    a.download = 'SKILL.md'
    a.click()
    URL.revokeObjectURL(a.href)
    setNote(
      L('ui.pages.iDownloadedSkillMdInGrok')
    )
  }
  const download = (): void => {
    setNote('')
    exportTeam().then((md) => {
      const safe = workspaceLabel(settings)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/gi, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'workspace'
      const file = `${L('ui.pages.tucanoTeam')}-${safe}-${new Date().toISOString().slice(0, 10)}.md`
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([md], { type: 'text/markdown' }))
      a.download = file
      a.click()
      URL.revokeObjectURL(a.href)
      setNote(L('ui.pages.exportedFile', { file }))
    }).catch((e: unknown) => setNote(e instanceof Error ? e.message : String(e)))
  }
  const failed = (e: unknown): void => setNote(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))
  const upload = (file?: File): void => {
    if (!file) return
    void file.text().then(importTeam).then(setNote, failed)
  }
  // Another app's export: on the desktop the core reads the file where it is; in a browser it goes up whole.
  const fromApp = (file?: File): void => {
    if (!file) return
    setNote(L('ui.pages.readingTheFile'))
    const path = window.tucano.pathOf?.(file)
    if (path) return void importAgents({ path }).then(setNote, failed)
    if (file.size > MAX_UPLOAD) return setNote(L('ui.pages.fileTooBigToSendThroughThe'))
    void file
      .arrayBuffer()
      .then((b) => {
        const bytes = new Uint8Array(b)
        let bin = ''
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
        return importAgents({ data: btoa(bin) })
      })
      .then(setNote, failed)
  }
  return (
    <Card title={L('ui.pages.team')} lead={L('ui.pages.exportAgentsSkillsChannels')}>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <button className="btn btn--sm" onClick={download}>
          {L('ui.pages.exportTeam')}
        </button>
        <label className="btn btn--sm">
          {L('ui.pages.importTeam')}
          <input type="file" accept=".md,text/markdown" hidden onChange={(e) => upload(e.target.files?.[0])} />
        </label>
        <label
          className="btn btn--sm"
          title={L('ui.pages.openbotServerSettingsTransfer')}
        >
          {L('ui.pages.importFromAnotherApp')}
          <input
            type="file"
            accept=".zip,application/zip"
            hidden
            onChange={(e) => {
              fromApp(e.target.files?.[0])
              e.target.value = ''
            }}
          />
        </label>
        {owner && <button
          className="btn btn--sm"
          onClick={() => (setNote(''), setHermes(true))}
          title={L('ui.pages.readsTheHermesAgentFolder')}
        >
          {L('ui.pages.importFromHermes')}
        </button>}
        <button
          className="btn btn--sm"
          onClick={grokSkill}
          title={L('ui.pages.experimentalTheSkillThat')}
        >
          {L('ui.pages.skillForGrokBotExperimental')}
        </button>
      </div>
      {note && <p className="small muted" style={{ whiteSpace: 'pre-line' }}>{note}</p>}
      {owner && hermes && <HermesImport onClose={() => setHermes(false)} onDone={setNote} />}
    </Card>
  )
}

// A whole Tucano, taken somewhere else: the desktop app exports it in one .zip, and a Tucano on a
// server (its owner) restores it, replacing what's there (src/core/restore.ts).
export function BackupCard(): ReactNode {
  const owner = useStore(amOwner)
  const web = windowless()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [found, setFound] = useState<RestorePreview | null>(null)
  const [info, setInfo] = useState<{ at: number; routines: number } | null>(null)
  useEffect(() => {
    if (web && owner) void restoreInfo().then(setInfo).catch(() => {})
  }, [web, owner])
  if (!owner) return null
  const failed = (e: unknown): void => setNote(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))
  const what = (s: BackupSummary): string =>
    L('ui.pages.nAgentsNChannelsNMessages', { agents: s.agents, channels: s.channels, messages: s.messages, memories: s.memories, wikiPages: s.wikiPages, files: s.files })
  const day = (at: number): string => new Date(at).toLocaleDateString(locale())
  const exportAll = (): void => {
    setBusy(true)
    setNote(L('ui.pages.preparingTheFile'))
    exportBackup()
      .then((r) => {
        const name = r.path.split(/[\\/]/).pop() ?? r.path
        const left = r.filesLeftOut ? L('ui.pages.filesleftoutOfTheAgentsFiles', { filesLeftOut: r.filesLeftOut }) : ''
        setNote(
          L('ui.pages.doneNameInDownloadsWithWhat', { name, what: what(r), left })
        )
      })
      .catch(failed)
      .finally(() => setBusy(false))
  }
  const pick = (file?: File): void => {
    const upload = window.tucano.upload
    if (!file || !upload) return
    setFound(null)
    setBusy(true)
    setNote(L('ui.pages.sendingNameMaxMb', { name: file.name, max: Math.max(1, Math.round(file.size / 1e6)) }))
    upload(file)
      .then((path) => restoreCheck(path))
      .then((s) => {
        setFound(s)
        setNote('')
      })
      .catch(failed)
      .finally(() => setBusy(false))
  }
  // The server restarts with the backup; the page comes back once it answers again.
  const back = (): void => {
    void fetch('./', { cache: 'no-store' })
      .then((r) => (r.ok ? location.reload() : setTimeout(back, 2000)))
      .catch(() => setTimeout(back, 2000))
  }
  const apply = async (): Promise<void> => {
    if (!found) return
    const ok = await confirmDialog({
      title: L('ui.pages.replaceEverythingWithThis'),
      body: found.databaseOnly ? L('ui.pages.restoreDatabaseOnly') : L('ui.pages.thisTucanosAgentsConversations'),
      confirm: L('ui.pages.restore'),
      danger: true
    })
    if (!ok) return
    setBusy(true)
    try {
      await restoreApply(found.restoreId)
      setNote(L('ui.pages.restoringTucanoRestartsAnd'))
      setTimeout(back, 4000)
    } catch (e) {
      setFound(null)
      failed(e)
      setBusy(false)
    }
  }
  return (
    <Card
      title={L('ui.pages.fullBackup')}
      lead={
        web
          ? L('ui.pages.useExportEverythingInThe')
          : L('ui.pages.exportAgentsConversations')
      }
    >
      {web && info && (
        <p className="small" style={{ whiteSpace: 'pre-line' }}>
          {L('ui.pages.backupRestoredOnValueLeft', { value: new Date(info.at).toLocaleString(locale()), hasRoutines: !!info.routines, routines: info.routines })}
        </p>
      )}
      {!web && (
        <div className="row">
          <button className="btn btn--sm" disabled={busy} onClick={exportAll}>
            {L('ui.pages.exportEverything')}
          </button>
        </div>
      )}
      {web && window.tucano.upload && !found && (
        <div className="row">
          <label className="btn btn--sm">
            {L('ui.pages.restoreABackup')}
            <input
              type="file"
              accept=".zip,.db,application/zip"
              hidden
              disabled={busy}
              onChange={(e) => {
                pick(e.target.files?.[0])
                e.target.value = ''
              }}
            />
          </label>
        </div>
      )}
      {found && (
        <>
          <p className="small">
            {L('ui.pages.thisBackupFromDayHasWhat', { hasWorkspace: !!found.workspace, workspace: found.workspace, hasApp: !!found.app, app: found.app, day: day(found.madeAt), what: what(found) })}
            {found.filesLeftOut > 0 && L('ui.pages.backupOmissions', { count: found.filesLeftOut })}
          </p>
          <div className="row">
            <button className="btn btn--sm btn--danger" disabled={busy} onClick={() => void apply()}>
              {L('ui.pages.restoreThisBackup')}
            </button>
            <button
              className="btn btn--sm btn--ghost"
              disabled={busy}
              onClick={() => {
                setFound(null)
                void restoreCancel(found.restoreId).catch(failed)
              }}
            >
              {L('ui.pages.cancel')}
            </button>
          </div>
        </>
      )}
      {note && <p className="small muted" style={{ whiteSpace: 'pre-line' }}>{note}</p>}
    </Card>
  )
}

function WorkspaceDangerArea(): ReactNode {
  const name = useStore((s) => workspaceLabel(s.settings))
  const defaultWorkspace = useStore((s) => s.defaultWorkspace)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const remove = async (): Promise<void> => {
    setBusy(true)
    setError('')
    try { await window.tucano.workspaces?.delete() }
    catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { setBusy(false) }
  }
  return <section className="workspace-danger" aria-label={L('ui.pages.dangerZone')}>
    <Card title={L('ui.pages.dangerZone')}>
      <div className="workspace-danger__section">
        <h3>{L('ui.pages.backups')}</h3>
        <p className="small muted">{L('ui.pages.makeACopyBeforeDeletingData')}</p>
        <div className="row">
          <button className="btn btn--sm" disabled={busy} onClick={() => { backupNow().then((file) => setNote(L('ui.pages.backupDonePop', { pop: file.split('/').pop() }))).catch((e: unknown) => setError(String(e))) }}>{L('ui.pages.backUpNow')}</button>
          <button className="btn btn--sm btn--ghost" onClick={openBackups}>{L('ui.pages.openFolder')}</button>
        </div>
        {note && <p className="small muted">{note}</p>}
      </div>
      {window.tucano.workspaces && <div className="workspace-danger__section">
        <h3>{L('ui.pages.deleteWorkspace')}</h3>
        <p className="small muted">{defaultWorkspace ? L('ui.pages.defaultWorkspaceCannotBe') : L('ui.pages.deletingNameAlsoDeletesIts', { name })}</p>
        <button className="btn btn--danger btn--sm" disabled={busy || defaultWorkspace} onClick={() => void remove()}>{busy ? L('ui.pages.pleaseWait') : L('ui.pages.deleteWorkspaceAndAllData')}</button>
      </div>}
      {error && <p className="field__error" role="alert">{error}</p>}
    </Card>
  </section>
}

function WorkspaceTelegramNotice(): ReactNode {
  const { list, error: loadError } = useWorkspaceList()
  const workspace = list?.workspaces.find((w) => w.isDefault)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const switchWorkspace = async (): Promise<void> => {
    if (!workspace || !window.tucano.workspaces) return
    setBusy(true)
    setError('')
    try { await window.tucano.workspaces.switch(workspace.id) }
    catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { setBusy(false) }
  }
  return <Card title="Telegram" lead={L('ui.pages.telegramBotStaysInTheDefault')}>
    {workspace ? <p className="muted small">
      {L('ui.pages.toConfigureTelegramOpenWorkspace')}
      <button className="link" disabled={busy} title={L('ui.pages.switchToName', { name: workspace.name })} onClick={() => void switchWorkspace()}>{workspace.name}</button>.
    </p> : !loadError && <p className="muted small">{L('ui.pages.loadingTheDefaultWorkspace')}</p>}
    {(error || loadError) && <p className="field__error" role="alert">{error || loadError}</p>}
  </Card>
}

// The phone (spec §19): a Telegram bot of the user's own, paired with a code.
function PhoneCard({ info }: { info?: TelegramInfo }): ReactNode {
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = (value: string | null): void => {
    setBusy(true)
    setError('')
    setTelegramToken(value)
      .then(() => setToken(''))
      .catch((e: unknown) => setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)))
      .finally(() => setBusy(false))
  }
  return (
    <Card title={L('ui.pages.phoneTelegram')} lead={L('ui.pages.receiveApprovalRequestsWith')}>
      {!info?.bot ? (
        <>
          <ol className="small steps-list">
            <li>
              {L('ui.pages.inTelegramOpen')} <strong>@BotFather</strong>, {L('ui.pages.send')} <code>/newbot</code> {L('ui.pages.andPickAName')}
            </li>
            <li>
              {L('ui.pages.itGivesYouATokenSomething')} <code>123456:ABC…</code>{L('ui.pages.pasteItHere')}
            </li>
          </ol>
          <div className="row">
            <input className="grow" type="password" value={token} placeholder={L('ui.pages.botToken')} onChange={(e) => setToken(e.target.value)} />
            <button className="btn" disabled={busy || !token.trim()} onClick={() => save(token)}>
              {busy ? L('ui.pages.checking') : L('ui.pages.save')}
            </button>
          </div>
        </>
      ) : !info.chat ? (
        <div className="stack">
          <p className="small">
            {L('ui.pages.nowOpen')} <strong>{info.bot}</strong> {L('ui.pages.inTelegramAndSend')}
          </p>
          <p>
            <code className="phone-code">/start {info.code}</code>
          </p>
          <p className="muted small">{L('ui.pages.onlyThePersonWhoSendsThis')}</p>
          <button className="btn btn--sm btn--ghost" onClick={() => save(null)}>
            {L('ui.pages.changeBot')}
          </button>
        </div>
      ) : (
        <div className="row row--center">
          <span className="tag tag--ok">{L('ui.pages.paired')}</span>
          <span className="small grow">
            {info.bot} {L('ui.pages.sendsTo')} <strong>{info.chat}</strong>.
          </span>
          <button className="btn btn--sm btn--ghost" onClick={() => unpairTelegram()}>
            {L('ui.pages.disconnectThisChat')}
          </button>
          <button className="btn btn--sm btn--ghost" onClick={() => save(null)}>
            {L('ui.pages.removeBot')}
          </button>
        </div>
      )}
      {error ? (
        <p className="note note--error">{error}</p>
      ) : (
        info?.error && (
          <div className="note note--error">
            <p>{L('ui.pages.telegramDidntRespondCheck')}</p>
            <p className="small muted mono">{info.error}</p>
          </div>
        )
      )}
      <p className="hint">
        <Icon name="shield" size={13} /> {L('ui.pages.telegramReceivesTheTextOf')}
      </p>
    </Card>
  )
}

// A classifier's key where a job is chosen: checked by the core with that provider, kept encrypted,
// never shown again.
function ClassifierKey({ classifier, saved }: { classifier: ClassifierConfig; saved: boolean }): ReactNode {
  const spec = providerSpec(classifier.provider)
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = (value: string | null): void => {
    setBusy(true)
    setError('')
    setClassifierKey(classifier.id, value)
      .then(() => setKey(''))
      .catch((e: unknown) => setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)))
      .finally(() => setBusy(false))
  }
  return (
    <>
      {saved ? (
        <div className="row">
          <span className="tag tag--ok">{L('ui.pages.keySaved')}</span>
          <span className="muted small grow">{L('ui.pages.keptInTheSystemsVault')}</span>
          <button className="btn btn--sm btn--ghost" disabled={busy} onClick={() => save(null)}>
            {L('ui.pages.removeKey')}
          </button>
        </div>
      ) : (
        <Field label={L('ui.pages.labelKey', { label: vendorName(classifier) })} hint={`${spec.keyHint()} ${L('ui.pages.appChecksItBeforeSaving')}`}>
          <div className="row">
            <input className="grow" type="password" value={key} placeholder={L('ui.pages.pasteTheKeyHere')} onChange={(e) => setKey(e.target.value)} />
            <button className="btn" disabled={busy || !key.trim()} onClick={() => save(key)}>
              {busy ? L('ui.pages.checking') : L('ui.pages.save')}
            </button>
          </div>
        </Field>
      )}
      {error && <p className="note note--error">{error}</p>}
    </>
  )
}

// What a chosen job sends out, and to which provider. On a company gateway it's the stronger notice.
function ClassifierNotice({ job, classifier, work }: { job: ClassifierJob; classifier: ClassifierConfig; work: boolean }): ReactNode {
  const what = jobNotice(job, classifier)
  if (work) return <OutsideGateway what={what} />
  return (
    <p className="hint">
      <Icon name="shield" size={13} /> {what.charAt(0).toLocaleUpperCase(locale()) + what.slice(1)}
    </p>
  )
}

// Settings › Classifiers: the model pairs that answer typed questions, and which job each one
// serves. TypeSafe's Jev was the only one; Luna (OpenAI's Decisions API) and Gemini Decision 1 do
// the same job, and Jev is also sold through OpenRouter, on the same key as the other models there.
// One key per row, so two accounts of one provider never share one.
export function ClassifiersCard(): ReactNode {
  const settings = useStore((s) => s.settings)
  const list = settings.classifiers ?? []
  const jobs = settings.classifierJobs ?? {}
  const keys = settings.classifierKeys ?? {}
  const [adding, setAdding] = useState(false)
  const [provider, setProvider] = useState<ClassifierProvider>('typesafe')
  const [name, setName] = useState('')
  const [model, setModel] = useState('')
  const [baseUrl, setBaseUrl] = useState('') // a gateway of the person's own: where it answers
  const [format, setFormat] = useState<ClassifierFormat>('typesafe') // …and which API it speaks
  const [open, setOpen] = useState<string | null>(null) // the row whose key field is open
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const startAdd = (): void => {
    const spec = providerSpec(provider)
    setAdding(true)
    setName(spec.defaultName)
    setModel(spec.model)
    setError('')
  }
  const pickProvider = (p: ClassifierProvider): void => {
    const spec = providerSpec(p)
    setProvider(p)
    setName(spec.defaultName)
    setModel(spec.model)
    setError('')
  }
  const custom = provider === 'custom'
  const add = (): void => {
    const spec = providerSpec(provider)
    const url = custom ? gatewayUrl(baseUrl) : undefined
    if (custom && !url) return setError(L('ui.pages.gatewayAddressInvalid'))
    const id = `c-${Math.random().toString(36).slice(2, 10)}`
    const made: ClassifierConfig = { id, name: name.trim() || spec.defaultName, provider, model: model.trim() || spec.model, ...(url ? { baseUrl: url, format } : {}) }
    updateSettings({ classifiers: [...list, made] })
    setAdding(false)
    setName('')
    setModel('')
    setBaseUrl('')
    setFormat('typesafe')
    setError('')
    setOpen(id) // the key is the next thing it needs (a gateway's, if it asks for one)
  }
  const remove = async (c: ClassifierConfig): Promise<void> => {
    const ok = await confirmDialog({
      title: L('ui.pages.removeName', { name: c.name }),
      body: L('ui.pages.itsKeyIsDeletedAndTheJobs'),
      confirm: L('ui.pages.remove'),
      danger: true
    })
    if (!ok) return
    const left = Object.fromEntries(Object.entries(jobs).filter(([, v]) => v !== c.id)) as Partial<Record<ClassifierJob, string>>
    updateSettings({ classifiers: list.filter((x) => x.id !== c.id), classifierJobs: left })
    if (open === c.id) setOpen(null)
  }
  const saveKey = (id: string, value: string | null): void => {
    setBusy(true)
    setError('')
    setClassifierKey(id, value)
      .then(() => {
        setKey('')
        setOpen(null)
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)))
      .finally(() => setBusy(false))
  }
  const serves = (id: string): string =>
    CLASSIFIER_JOBS.filter((j) => jobs[j] === id)
      .map((j) => jobLabel(j))
      .join(', ')

  return (
    <>
      {list.length === 0 && (
        <p className="muted small">
          {L('ui.pages.noClassifierYetAddOneSoThe')}
        </p>
      )}
      {list.map((c) => {
        const spec = providerSpec(c.provider)
        const on = serves(c.id)
        return (
          <div className="key-row" key={c.id}>
            <Icon name="spark" />
            <div className="grow">
              <strong>{classifierLabel(c)}</strong>
              <p className="muted small">
                {c.provider === 'custom' ? `${vendorName(c)} · ${formatLabel(formatOf(c))}` : spec.label} · {c.model}
                {on ? ` · ${on}` : ` · ${L('ui.pages.notUsed')}`}
              </p>
              {open === c.id ? (
                <div className="row">
                  <input className="grow" type="password" value={key} placeholder={L('ui.pages.pasteTheKeyHere')} onChange={(e) => setKey(e.target.value)} />
                  <button className="btn btn--sm" disabled={busy || !key.trim()} onClick={() => saveKey(c.id, key)}>
                    {busy ? L('ui.pages.checking') : L('ui.pages.save')}
                  </button>
                  <button className="btn btn--sm btn--ghost" disabled={busy} onClick={() => setOpen(null)}>
                    {L('ui.pages.cancel')}
                  </button>
                </div>
              ) : keys[c.id] ? (
                <div className="row">
                  <span className="tag tag--ok">{L('ui.pages.keySaved')}</span>
                  <button
                    className="btn btn--sm btn--ghost"
                    disabled={busy}
                    onClick={() => {
                      setOpen(c.id)
                      setKey('')
                    }}
                  >
                    {L('ui.pages.change2')}
                  </button>
                  <button className="btn btn--sm btn--ghost" disabled={busy} onClick={() => saveKey(c.id, null)}>
                    {L('ui.pages.removeKey')}
                  </button>
                </div>
              ) : (
                <div className="row">
                  <button
                    className="btn btn--sm"
                    onClick={() => {
                      setOpen(c.id)
                      setKey('')
                    }}
                  >
                    {L('ui.pages.saveKey')}
                  </button>
                  <span className="muted small grow">{spec.keyHint()}</span>
                </div>
              )}
            </div>
            <button className="btn btn--sm btn--ghost" title={L('ui.pages.removeThisClassifier')} aria-label={L('ui.pages.removeName2', { name: c.name })} onClick={() => void remove(c)}>
              ×
            </button>
          </div>
        )
      })}

      {adding ? (
        <div className="key-row key-row--form">
          <Icon name="spark" />
          <div className="grow">
            <div className="grid2">
              <Field label={L('ui.pages.provider')}>
                <Select value={provider} onChange={(v) => pickProvider(v as ClassifierProvider)} options={PROVIDERS.map((p) => ({ value: p.provider, label: p.label, hint: p.model || L('ui.pages.yourAddress') }))} />
              </Field>
              {custom && (
                <>
                  <Field label={L('ui.pages.gatewayAddress')} hint={L('ui.pages.gatewayAddressHint')}>
                    <input value={baseUrl} placeholder="https://gateway.example.com/v1" onChange={(e) => setBaseUrl(e.target.value)} />
                  </Field>
                  <Field label={L('ui.pages.gatewayApi')} hint={L('ui.pages.gatewayApiHint')}>
                    <Select value={format} onChange={(v) => setFormat(v as ClassifierFormat)} options={CLASSIFIER_FORMATS.map((f) => ({ value: f, label: formatLabel(f) }))} />
                  </Field>
                </>
              )}
              <Field label={L('ui.pages.name')} hint={L('ui.pages.howItReadsInTheChoicesBelow')}>
                <input value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
              <Field label={L('ui.pages.model')} hint={L('ui.pages.modelPairThatAnswersPinning')}>
                <input value={model} onChange={(e) => setModel(e.target.value)} />
              </Field>
              <div className="row">
                <button className="btn" onClick={add} disabled={!model.trim() || (custom && !baseUrl.trim())}>
                  {L('ui.pages.add')}
                </button>
                <button className="btn btn--ghost" onClick={() => setAdding(false)}>
                  {L('ui.pages.cancel')}
                </button>
              </div>
            </div>
          </div>
          <span className="key-row__glyph" aria-hidden="true" />
        </div>
      ) : (
        <div className="row">
          <button className="btn btn--sm" onClick={startAdd}>
            {L('ui.pages.addClassifier')}
          </button>
          <span className="muted small grow">{L('ui.pages.typesafeOpenrouterOpenai')}</span>
        </div>
      )}

      {error && <p className="note note--error">{error}</p>}
      <p className="hint">
        <Icon name="shield" size={13} /> {L('ui.pages.classifierWritesNoTextIt')}
      </p>
    </>
  )
}

// Which job each classifier serves: who replies in a channel, and what an agent clicks in a page. It sits in its own card, apart from the list, because
// an assignment is a decision of its own — and the settings rail needs a section of its own to link to it.
export function ClassifierUsesCard(): ReactNode {
  const settings = useStore((s) => s.settings)
  const work = onGateway(settings)
  const list = settings.classifiers ?? []
  const jobs = settings.classifierJobs ?? {}
  const assign = (job: ClassifierJob, id: string | null): void => {
    const next = { ...jobs }
    if (id) next[job] = id
    else delete next[job]
    updateSettings({ classifierJobs: next })
  }
  return (
    <>
      {list.length === 0 && <p className="muted small">{L('ui.pages.addAClassifierAboveToChoose')}</p>}
      {list.length > 0 && (
        <>
          {CLASSIFIER_JOBS.map((job) => {
            const c = list.find((x) => x.id === jobs[job])
            return (
              <Fragment key={job}>
                <Field label={jobLabel(job)} hint={jobAbout(job)}>
                  <Select
                    value={jobs[job] ?? ''}
                    onChange={(v) => assign(job, v)}
                    options={[{ value: '', label: L('ui.pages.off2') }, ...list.map((c) => ({ value: c.id, label: classifierLabel(c), hint: vendorName(c) }))]}
                  />
                </Field>
                {c && <ClassifierNotice job={job} classifier={c} work={work} />}
                {c && !settings.classifierKeys?.[c.id] && !keyOptional(c) && (
                  <p className="hint hint--warn">
                    {L('ui.pages.joblabelNameHasNoKeyYetUntil', { jobLabel: jobLabel(job), name: c.name, label: providerSpec(c.provider).label })}
                  </p>
                )}
              </Fragment>
            )
          })}
        </>
      )}
    </>
  )
}

// Settings › Agents: who finds the element an agent asks to click. A card of its own, beside the
// other things agents do, because the choice is about the browser and not about a classifier row —
// but it writes the same `classifierJobs.browser` as Classifier Uses, so either surface shows the
// other's answer. Jev is offered on an install with no classifier rows: a fresh install has none to
// pick from, and picking it makes the row the rest of the app reads.
export function BrowserClickCard(): ReactNode {
  const settings = useStore((s) => s.settings)
  const work = onGateway(settings)
  // Read through the migration: an install from before the section has no list, only the old
  // browserJev switch, and the card shows that as its choice until it is changed here.
  const list = classifierList(settings)
  const jobs = classifierJobsOf(settings)
  const chosen = jobs.browser ? list.find((c) => c.id === jobs.browser) : undefined
  const choose = (id: string): void => {
    const next = { ...jobs }
    if (!id) {
      delete next.browser
      updateSettings({ classifierJobs: next })
      return
    }
    // The id is one of the rows the selector was built from, or TypeSafe's Jev before there is a
    // row: the job may only point at a classifier the list holds, so the row is written with it.
    const known = list.some((c) => c.id === id)
    updateSettings({ ...(known ? {} : { classifiers: [...list, { ...JEV_CLASSIFIER }] }), classifierJobs: { ...next, browser: id } })
  }
  return (
    <Card
      title={L('ui.pages.browser')}
      section="agents-browser"
      lead={L('ui.pages.findsTheElementAnAgentAsks')}
    >
      <div className="browser-choice">
        <div className="segmented segmented--wide" role="radiogroup" aria-label={L('ui.pages.agentsBrowser')}>
          <button type="button" role="radio" aria-checked={!jobs.browser} className={jobs.browser ? '' : 'is-active'} onClick={() => choose('')}>
            {L('ui.pages.onlyByThePagesText')}
          </button>
          <button type="button" role="radio" aria-checked={!!jobs.browser} className={jobs.browser ? 'is-active' : ''} onClick={() => choose(jobs.browser || JEV_CLASSIFIER.id)}>
            {L('ui.pages.withAClassifier')}
          </button>
        </div>
        {jobs.browser && (
          <Select
            value={jobs.browser}
            onChange={(v) => choose(v ?? JEV_CLASSIFIER.id)}
            options={[
              { value: JEV_CLASSIFIER.id, label: 'Jev (TypeSafe)', hint: providerSpec(JEV_CLASSIFIER.provider).label },
              ...list.filter((c) => c.id !== JEV_CLASSIFIER.id).map((c) => ({ value: c.id, label: classifierLabel(c), hint: vendorName(c) }))
            ]}
          />
        )}
      </div>
      {chosen && <ClassifierNotice job="browser" classifier={chosen} work={work} />}
      {chosen && <ClassifierKey key={chosen.id} classifier={chosen} saved={!!settings.classifierKeys?.[chosen.id]} />}
    </Card>
  )
}

function VoiceCard(): ReactNode {
  const voice = useStore((s) => s.settings.voice)
  const status = useVoice()
  const [error, setError] = useState('')
  const [advanced, setAdvanced] = useState(false)
  const save = (patch: VoiceSettings): void => {
    const next = { ...voice, ...patch }
    const why = voiceRefusal(next)
    setError(why ?? '')
    if (!why) updateSettings({ voice: next })
  }
  const advancedToggle = (
    <button type="button" className="voice-advanced__toggle small muted" aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}>
      {L('ui.pages.advanced')}
    </button>
  )
  const micLabel = (
    <label className="row row--center small">
      <input type="checkbox" checked={!voice?.hidden} onChange={(e) => save({ hidden: !e.target.checked })} />
      {L('ui.pages.showTheMicrophoneInTheMessage')}
    </label>
  )
  return (
    <Card title={L('ui.pages.dictation')} section="app-dictation" lead={`${L('ui.pages.useTheMicrophoneOrSpaceMac')} ${VOICE_WHERE()} ${L('ui.pages.reviewTextInTheFieldBefore')}`}>
      {status && !status.ready && <VoiceSetup status={status} after={<>{micLabel}{advancedToggle}</>} />}
      <div className="voice-prefs">
        {status?.ready && (
          <div className="voice-on">
            {status.downloading ? (
              <VoiceSetup status={status} />
            ) : (
              <>
                {/* Both models stay on offer once dictation is on: the one in use reads as the
                    picked one, and the other is a click away. */}
                <div className="voice-setup__choices" role="radiogroup" aria-label={L('ui.pages.dictationModel')}>
                  {VOICE_CHOICES().map((c) => (
                    <button key={c.id} type="button" role="radio" aria-checked={status.ownModel === c.id} className={`voice-choice ${status.ownModel === c.id ? 'is-on' : ''}`} onClick={() => void voiceDownload(c.id)}>
                      <span>
                        <b>{c.name}</b> <span className="muted">· {c.size}</span>
                      </span>
                      <small>{c.about}</small>
                    </button>
                  ))}
                </div>
                {status.ownModel && (
                  <button className="btn btn--ghost btn--sm" onClick={() => void voiceRemoveModel(status.ownModel!)}>
                    {L('ui.pages.removeTheModel')}
                  </button>
                )}
              </>
            )}
            {status.error && <p className="field__error">{status.error}</p>}
          </div>
        )}
        {status?.ready && (<div className="voice-prefs__row">{micLabel}{advancedToggle}</div>)}
        {advanced && (
          <div className="voice-advanced__body">
            <label className="row row--center small">
              <input type="checkbox" checked={!!voice?.detect} onChange={(e) => save({ detect: e.target.checked })} />
              {L('ui.pages.detectLanguageInsteadOfUsing')}
            </label>
            <Field label={L('ui.pages.pathToWhisperCli')} hint={status?.bin && !voice?.bin ? L('ui.pages.inUseBin', { bin: status.bin }) : L('ui.pages.optionalIfOmittedTheAppUses')}>
              <input defaultValue={voice?.bin ?? ''} placeholder="/opt/homebrew/bin/whisper-cli" onBlur={(e) => save({ bin: e.target.value.trim() || undefined })} />
            </Field>
            <Field label={L('ui.pages.pathToTheModel')} hint={status?.model && !voice?.model ? L('ui.pages.inUseModel', { model: status.model }) : L('ui.pages.optionalAGgmlModelBinYou')} error={error}>
              <input defaultValue={voice?.model ?? ''} placeholder={L('ui.pages.pathToGgmlLargeV3TurboBin')} onBlur={(e) => save({ model: e.target.value.trim() || undefined })} />
            </Field>
          </div>
        )}
      </div>
    </Card>
  )
}

// One subject of the page, from settings-structure.ts: its tile and name over its cards. A part that
// lives in another component or file is wrapped the same way, so the jump row and the search can
// take the page to it.
function SectionAnchor({ id, sections, children }: { id: SettingsSectionId; sections: readonly SettingsSection[]; children: ReactNode }): ReactNode {
  const section = sections.find((s) => s.id === id)
  return section ? <SettingsSubject section={section}>{children}</SettingsSubject> : null
}

// The search at the top right of the page: Esc clears it.
function SettingsSearchField({ value, onChange }: { value: string; onChange: (value: string) => void }): ReactNode {
  return (
    <label className="settings-search">
      <Icon name="search" size={14} />
      <input type="search" value={value} placeholder={L('ui.pages.search')} aria-label={L('ui.pages.searchSettings')} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && onChange('')} />
      {value && (
        <button type="button" className="settings-search__clear" aria-label={L('ui.pages.clearTheSearch')} onClick={() => onChange('')}>
          <Icon name="x" size={10} />
        </button>
      )}
    </label>
  )
}

export function SettingsPage(): ReactNode {
  const settings = useStore((s) => s.settings)
  const packaged = useStore((s) => s.packaged)
  const platform = useStore((s) => s.platform)
  const defaultWorkspace = useStore((s) => s.defaultWorkspace)
  // At work, Jev and Telegram stay: the person decides, told what leaves the gateway.
  const work = onGateway(settings)
  const routingClassifier = classifierFor(settings, 'routing')
  const team = useStore(teamMode)
  const admin = useStore(amAdmin)
  const owner = useStore(amOwner)
  const kept = useStore((s) => s.tabs.settings)
  const tabs = SETTINGS_TABS(team, admin, owner)
  // The subjects this page shows, from settings-structure.ts: the groups, the jump row and the search
  // are built from them, and every subject below is one of them.
  const structure = settingsStructure({ admin, owner, team, servers: hasServers() })
  // A link written for one of the old tabs (Settings › Servers) opens its group at that subject.
  const aliased = kept && settingsTabAliases[kept] ? structure.find((s) => s.id === settingsTabAliases[kept!]) : undefined
  const open = useTab('settings', tabs)
  const tab = aliased ? aliased.page : open
  const [query, setQuery] = useState('')
  const [landing, setLanding] = useState<SettingsSectionId | null>(null)
  const body = useRef<HTMLDivElement>(null)
  const glide = useRef<number | null>(null)
  useEffect(() => {
    if (!aliased) return
    setTab('settings', aliased.page)
    setLanding(aliased.id)
  }, [aliased?.id])
  // After a search pick or an old link, the group opens at that subject.
  useEffect(() => {
    if (!landing) return
    const scroller = body.current?.closest<HTMLElement>('.page__scroll')
    if (scroller) glideTo(scroller, landing, false, glide)
    setLanding(null)
  }, [landing, tab])
  const pickGroup = (group: SettingsPageId): void => {
    setQuery('')
    setTab('settings', group)
    const scroller = body.current?.closest<HTMLElement>('.page__scroll')
    if (scroller) scroller.scrollTop = 0
  }
  const pickHit = (section: SettingsSection): void => {
    setQuery('')
    setTab('settings', section.page)
    setLanding(section.id)
  }
  const searching = query.trim().length > 0
  const on = (group: SettingsPageId): boolean => !searching && tab === group
  const [numberOpen, setNumberOpen] = useState(false)
  return (
    <Page title={L('ui.pages.settings')} actions={<SettingsSearchField value={query} onChange={setQuery} />}>
      <div className="settings-page" ref={body}>
        <div className="settings-sticky">
          <SettingsGroups groups={tabs.map(([id]) => id as SettingsPageId)} current={searching ? null : tab} onPick={pickGroup} />
          {!searching && <SettingsJumps key={tab} sections={settingsTabStructure(tab, structure)} />}
        </div>
        {searching && <SettingsResults hits={searchSettings(structure, query)} query={query} onPick={pickHit} />}
        {windowless() && <SettingsWhere />}

        {/* ---------- You ---------- */}
        {on('geral') && admin && (
          <SectionAnchor id="workspace-context" sections={structure}>
            <Card title={L('ui.pages.workspace')} section="workspace-context" lead={L('ui.pages.agentsConversationsConnectors')}>
              <div className="settings-pair">
                {window.tucano.workspaces && (
                  <Field label={L('ui.pages.workspaceName')}>
                    <input value={settings.workspaceLabel ?? ''} placeholder={settings.workspaceName} maxLength={120} onChange={(e) => updateSettings({ workspaceLabel: e.target.value })} />
                  </Field>
                )}
                {owner && (
                  <Field label={L('ui.pages.whatTheAgentsCallYou')}>
                    <input value={settings.workspaceName} onChange={(e) => updateSettings({ workspaceName: e.target.value })} />
                  </Field>
                )}
              </div>
              {windowless() && <ServerPictureRow />}
              <div className="field">
                <span className="field__label">Idioma · Language</span>
                <LanguagePicker />
                <span className="hint">{L('ui.pages.appLanguageAndTheAgentsReply')}</span>
              </div>
              <Field label={L('ui.pages.context')} hint={L('ui.pages.includedInEveryAgentConversation')}>
                <textarea rows={5} value={settings.context} onChange={(e) => updateSettings({ context: e.target.value })} />
              </Field>
              <div className="row">
                {/* What the person already set (the short sidebar, the tour) stays as it was. */}
                <button className="btn btn--sm" onClick={() => updateSettings({ onboarding: { ...settings.onboarding, done: false } })}>
                  {L('ui.pages.seeTheIntroductionAgain')}
                </button>
                {settings.onboarding?.checklistHidden && (
                  <button className="btn btn--sm" onClick={() => updateSettings({ onboarding: { ...settings.onboarding, done: true, checklistHidden: false } })}>
                    {L('ui.pages.showTheMissions')}
                  </button>
                )}
                {settings.onboarding?.fresh && !settings.onboarding.showAll && (
                  <button className="btn btn--sm" onClick={() => updateSettings({ onboarding: { ...settings.onboarding!, showAll: true } })}>
                    {L('ui.pages.showTheWholeSidebar')}
                  </button>
                )}
              </div>
            </Card>
          </SectionAnchor>
        )}

        {on('geral') && admin && <SectionAnchor id="app-account" sections={structure}><AccountCard /></SectionAnchor>}
        {on('geral') && (
          <SectionAnchor id="app-appearance" sections={structure}>
            <Card title={L('ui.pages.appearance')} section="app-appearance" lead={L('ui.pages.tucanosAppearanceForYouOnly')}>
              <div className="key-row">
                <Icon name="sun" />
                <div className="grow">
                  <strong>{L('ui.pages.theme')}</strong>
                  <p className="muted small">{L('ui.pages.systemFollowsTheComputers')}</p>
                </div>
                <div className="segmented" role="radiogroup" aria-label={L('ui.pages.theme')}>
                  {(['system', 'light', 'dark'] as const).map((t) => (
                    <button key={t} type="button" role="radio" aria-checked={(settings.theme ?? 'system') === t} className={(settings.theme ?? 'system') === t ? 'is-active' : ''} onClick={() => updateSettings({ theme: t })}>
                      {t === 'system' ? L('ui.pages.system') : t === 'light' ? L('ui.pages.light') : L('ui.pages.dark')}
                    </button>
                  ))}
                </div>
              </div>
              {settings.viewMode !== 'leve' && <DensityRow />}
              {/* Only while it lasts: out of season there's nothing to turn off. */}
              {isHolidaySeason(new Date()) && (
                <div className="key-row">
                  <Icon name="spark" />
                  <div className="grow">
                    <strong>{L('ui.pages.christmasDecoration')}</strong>
                    <p className="muted small">{L('ui.pages.hatOnTucaAndTheAgentsLights')}</p>
                  </div>
                  <Toggle on={settings.holidayDecor !== false} onChange={(v) => updateSettings({ holidayDecor: v })} label={L('ui.pages.christmasDecoration')} />
                </div>
              )}
              <div className="key-row">
                <Icon name="eye" />
                <div className="grow">
                  <strong>{L('ui.pages.howItLooks')}</strong>
                  <p className="muted small">{L('ui.pages.simpleShowsOnlyTheDayToDay')}</p>
                </div>
                <div className="segmented" role="radiogroup" aria-label={L('ui.pages.howItLooks')}>
                  {(['leve', 'completo'] as const).map((m) => (
                    <button key={m} type="button" role="radio" aria-checked={(settings.viewMode ?? 'completo') === m} className={(settings.viewMode ?? 'completo') === m ? 'is-active' : ''} onClick={() => setViewMode(m)}>
                      {m === 'leve' ? L('ui.pages.simple') : L('ui.pages.complete')}
                    </button>
                  ))}
                </div>
              </div>
              {/* The Completo sidebar's parts, taken out and brought back (sidebar-top.ts): Leve has no such sidebar. */}
              {settings.viewMode !== 'leve' && (
                <div className="key-row sidebar-parts-row">
                  <Icon name="panel" />
                  <div className="grow">
                    <strong>{L('ui.pages.inTheSidebar')}</strong>
                    <p className="muted small">{L('ui.pages.whatShowsInTheSidebarUnticked')}</p>
                    <SidebarParts />
                  </div>
                </div>
              )}
              {settings.viewMode !== 'leve' && (
                <>
                  <div className="key-row">
                    <Icon name="ask" />
                    <div className="grow">
                      <strong>{L('ui.pages.hideAsksWhenEmpty')}</strong>
                      <p className="muted small">{L('ui.pages.hideAsksWhenEmptyHint')}</p>
                    </div>
                    <Toggle on={!!settings.hideEmptyAsks} onChange={(v) => updateSettings({ hideEmptyAsks: v })} label={L('ui.pages.hideAsksWhenEmpty')} />
                  </div>
                  <div className="key-row">
                    <Icon name="shield" />
                    <div className="grow">
                      <strong>{L('ui.pages.hideApprovalsWhenEmpty')}</strong>
                      <p className="muted small">{L('ui.pages.hideApprovalsWhenEmptyHint')}</p>
                    </div>
                    <Toggle on={!!settings.hideEmptyApprovals} onChange={(v) => updateSettings({ hideEmptyApprovals: v })} label={L('ui.pages.hideApprovalsWhenEmpty')} />
                  </div>
                </>
              )}
              {/* A Mac's desktop app only: the server's page and Linux or Windows have no Dock. */}
              {platform === 'mac' && defaultWorkspace && !!window.tucano.workspaces && (
                <div className="key-row">
                  <Icon name="eye" />
                  <div className="grow">
                    <strong>{L('ui.pages.menuBarOnly')}</strong>
                    <p className="muted small">{L('ui.pages.takesTucanoOutOfTheDockThe')}</p>
                  </div>
                  <Toggle on={!!settings.menuBarOnly} onChange={(v) => updateSettings({ menuBarOnly: v })} />
                </div>
              )}
              {/* A member's language is their own; an admin's is the workspace's, in Geral. */}
              {!admin && (
                <div className="field">
                  <span className="field__label">Idioma · Language</span>
                  <LanguagePicker />
                  <span className="hint">{L('ui.pages.yourAppLanguageAgentsReply')}</span>
                </div>
              )}
              {!admin && <AdminOnly>{L('ui.pages.onlyAnAdminChangesTheModels')}</AdminOnly>}
            </Card>
          </SectionAnchor>
        )}

        {on('geral') && (
          <SectionAnchor id="app-notifications" sections={structure}>
            <Card title={L('ui.pages.notifications')} section="app-notifications">
              <div className="key-row">
                <Icon name="volume" />
                <div className="grow">
                  <strong>{L('ui.pages.sounds')}</strong>
                  <p className="muted small">{L('ui.pages.playsASoundWhenAnAgentNeeds')}</p>
                </div>
                <Toggle on={settings.sounds !== false} onChange={(v) => updateSettings({ sounds: v })} />
              </div>
              <NotifyTest />
            </Card>
          </SectionAnchor>
        )}

        {on('geral') && admin && <SectionAnchor id="app-dictation" sections={structure}><VoiceCard /></SectionAnchor>}

        {on('geral') && (
          <SectionAnchor id="app-conversation" sections={structure}>
            <Card title={L('ui.pages.conversations')} section="app-conversation">
              <div className="key-row">
                <Icon name="layers" />
                <div className="grow">
                  <strong>{L('ui.pages.showEveryStepWhileTheAgent')}</strong>
                  <p className="muted small">{L('ui.pages.opensTheWholeListOfWhatThe')}</p>
                </div>
                <Toggle on={settings.stepsOpen === true} onChange={(v) => updateSettings({ stepsOpen: v })} />
              </div>
              <div className="key-row">
                <Icon name="spark" />
                <div className="grow">
                  <strong>{L('ui.pages.showReasoning')}</strong>
                  <p className="muted small">
                    {L('ui.pages.showsReasoningBelowTheSteps')}
                  </p>
                </div>
                <Toggle on={settings.showThinking === true} onChange={(v) => updateSettings({ showThinking: v })} />
              </div>
            </Card>
            <Card title={L('ui.pages.talkToThePeopleWhoMakeTucano')}>
              {owner && (
                <div className="key-row">
                  <Icon name="ask" />
                  <div className="grow">
                    <strong>{L('ui.pages.surveys')}</strong>
                    <p className="muted small">{L('ui.pages.occasionallyShowsASidebar')}</p>
                  </div>
                  <Toggle on={settings.surveys !== false} onChange={(v) => updateSettings({ surveys: v })} label={L('ui.pages.surveys')} />
                </div>
              )}
              {owner && <UsageRow />}
              <div className="key-row">
                <Icon name="send" />
                <div className="grow">
                  <strong>{L('ui.pages.sendFeedback')}</strong>
                  <p className="muted small">{L('ui.pages.sendABugReportIdeaOrOther')}</p>
                </div>
                <button className="btn btn--sm" onClick={() => void openFeedback()}>
                  {L('ui.pages.write2')}
                </button>
              </div>
            </Card>
          </SectionAnchor>
        )}

        {/* ---------- Agents ---------- */}
        {on('agentes') && admin && (
          <SectionAnchor id="agents-permissions" sections={structure}>
            <Card
              title={L('ui.pages.autonomy')}
              section="agents-permissions"
              lead={L('ui.pages.setDefaultAutonomyAndApprovals')}
            >
              <AutonomyControls own={{ autonomy: settings.autonomy, actionRules: settings.actionRules, outsideGuard: settings.outsideGuard }} onChange={(p) => updateSettings(p)} />
            </Card>
          </SectionAnchor>
        )}

        {on('agentes') && admin && (
          <SectionAnchor id="agents-replies" sections={structure}>
            <Card title={L('ui.pages.replies')} section="agents-replies">
              <Field
                label={L('ui.pages.concurrentRepliesPerConversation')}
                hint={L('ui.pages.newPromptsStartSeparateReplies')}
              >
                <Select
                  aria-label={L('ui.pages.concurrentRepliesPerConversation')}
                  value={String(settings.repliesAtOnce ?? 6)}
                  onChange={(v) => { if (v) updateSettings({ repliesAtOnce: Number(v) }) }}
                  options={[
                    { value: '1', label: L('ui.pages.oneAtATime') },
                    { value: '2', label: L('ui.pages.upTo2') },
                    { value: '3', label: L('ui.pages.upTo3') },
                    { value: '4', label: L('ui.pages.upTo4') },
                    { value: '6', label: L('ui.pages.upTo6AppMaximum') }
                  ]}
                  placeholder={L('ui.pages.pick')}
                />
              </Field>
            </Card>
          </SectionAnchor>
        )}

        {on('agentes') && admin && (
          <SectionAnchor id="agents-limits" sections={structure}>
            <Card title={L('ui.pages.limits')} section="agents-limits">
              <div className="grid2">
                <Field label={L('ui.pages.monthlyLimitForNewAgents')} hint={L('ui.pages.forAgentsCreatedFromNowOn')}>
                  <span className="limit-field">
                    <Toggle label={L('ui.pages.capTheMonth')} on={hasMonthlyLimit(settings.defaultLimit)} onChange={(v) => updateSettings({ defaultLimit: v ? SUGGESTED_LIMIT : 0 })} />
                    {hasMonthlyLimit(settings.defaultLimit) ? (
                      <span className="unit-input">
                        <NumberInput aria-label={L('ui.pages.monthlyLimitMillionsOfTokens')} min={0.1} step={0.5} value={settings.defaultLimit / 1_000_000} onChange={(n) => n > 0 && updateSettings({ defaultLimit: safeLimit(n * 1_000_000) })} />
                        <span className="unit-input__unit" aria-hidden>
                          {L('ui.pages.mTokens')}
                        </span>
                      </span>
                    ) : (
                      <span className="limit-field__none">{L('ui.ui.noLimit')}</span>
                    )}
                  </span>
                </Field>
                <Field label={L('ui.pages.limitPerReplyOfTheMonthly')} hint={L('ui.pages.pausesAtTheLimitWithNoMonthly')}>
                  <NumberInput
                    min={1}
                    max={100}
                    value={settings.runBudgetPct ?? RUN_BUDGET_PCT}
                    onChange={(n) => updateSettings({ runBudgetPct: Math.min(100, Math.max(1, Math.round(n))) })}
                  />
                </Field>
                <Field label={L('ui.pages.treatAsStuckAfterMinutes')} hint={L('ui.pages.noTextAppearsAndNoToolFinishes')}>
                  <NumberInput
                    min={5}
                    value={settings.runStallMinutes ?? RUN_STALL_MINUTES}
                    onChange={(n) => updateSettings({ runStallMinutes: Math.max(5, Math.round(n)) })}
                  />
                </Field>
                <Field label={L('ui.pages.approvalsExpireAfter')}>
                  <Select
                    value={settings.approvalTtlHours ? String(settings.approvalTtlHours) : null}
                    onChange={(v) => { if (v) updateSettings({ approvalTtlHours: Number(v) }) }}
                    options={[
                      { value: '1', label: L('ui.pages.n1Hour') },
                      { value: '24', label: L('ui.pages.n24Hours') },
                      { value: '168', label: L('ui.pages.n7Days') }
                    ]}
                    placeholder={L('ui.pages.pick')}
                  />
                </Field>
              </div>
              <div className="key-row">
                <Icon name="play" />
                <div className="grow">
                  <strong>{L('ui.pages.keepGoingOnItsOwn')}</strong>
                  <p className="muted small">
                    {L('ui.pages.atTheReplyLimitProgressAllows', { autoContinues: AUTO_CONTINUES })}
                  </p>
                </div>
                <Toggle on={settings.autoContinue !== false} onChange={(v) => updateSettings({ autoContinue: v })} />
              </div>
            </Card>
          </SectionAnchor>
        )}

        {on('agentes') && admin && (
          <SectionAnchor id="agents-routines" sections={structure}>
            <Card title={L('ui.pages.routines')} section="agents-routines" lead={L('ui.pages.routinesRunWhileTheAppIs')}>
              <div className="key-row">
                <Icon name="clock" />
                <div className="grow">
                  <strong>{L('ui.pages.openWhenTheComputerStarts')}</strong>
                  <p className="muted small">{packaged ? L('ui.pages.startsTucanoSoScheduledRoutines') : L('ui.pages.onlyInTheInstalledAppRunning')}</p>
                </div>
                <Toggle on={!!settings.openAtLogin && packaged && defaultWorkspace} onChange={(v) => packaged && defaultWorkspace && updateSettings({ openAtLogin: v })} />
              </div>
              {!defaultWorkspace && <p className="muted small">{L('ui.pages.openingAtLoginIsAnAppSetting')}</p>}
              <div className="key-row">
                <Icon name="moon" />
                <div className="grow">
                  <strong>{L('ui.pages.quietHours')}</strong>
                  <p className="muted small">{L('ui.pages.routinesAndTriggersWaitUntil')}</p>
                  {settings.quietHours && (
                    <div className="row row--center quiet">
                      <span className="small">{L('ui.pages.from')}</span>
                      <input type="time" value={settings.quietHours.from} onChange={(e) => updateSettings({ quietHours: { ...settings.quietHours!, from: e.target.value } })} />
                      <span className="small">{L('ui.pages.to')}</span>
                      <input type="time" value={settings.quietHours.to} onChange={(e) => updateSettings({ quietHours: { ...settings.quietHours!, to: e.target.value } })} />
                    </div>
                  )}
                </div>
                <Toggle on={!!settings.quietHours} onChange={(v) => updateSettings({ quietHours: v ? { from: '22:00', to: '07:00' } : null })} />
              </div>
            </Card>
          </SectionAnchor>
        )}

        {on('agentes') && admin && (
          <SectionAnchor id="agents-tuca" sections={structure}>
            <Card title="Tuca" section="agents-tuca" lead={L('ui.pages.whatTucaChangesInsideThe')}>
              <div className="key-row">
                <Icon name="spark" />
                <div className="grow">
                  <strong>{L('ui.pages.applyTucasChangesRightAway')}</strong>
                  <p className="muted small">
                    {L('ui.pages.tucasChangesApplyAfterHis', { undoHours: UNDO_HOURS })}
                  </p>
                </div>
                <Toggle on={settings.tucaApplyNow !== false} onChange={(v) => updateSettings({ tucaApplyNow: v })} />
              </div>
            </Card>
          </SectionAnchor>
        )}

        {on('agentes') && admin && (
          <SectionAnchor id="agents-browser" sections={structure}>
            <BrowserClickCard />
          </SectionAnchor>
        )}

        {/* ---------- Models ---------- */}
        {on('modelos') && admin && <SectionAnchor id="models-agents" sections={structure}><AgentModelsPanel /></SectionAnchor>}

        {on('modelos') && admin && (
          <SectionAnchor id="models-runtimes" sections={structure}>
            <Card
              title="Harnesses"
              section="models-runtimes"
              lead={L('ui.pages.useYourEndpointWithoutInstalling')}
              action={
                <button className="btn btn--ghost btn--sm" onClick={refreshEngines}>
                  {L('ui.pages.checkAgain')}
                </button>
              }
            >
              <HarnessList />
            </Card>
          </SectionAnchor>
        )}

        {on('modelos') && admin && (
          <SectionAnchor id="models-accounts" sections={structure}>
            <Card
              title={L('ui.pages.accounts')}
              section="models-accounts"
              lead={L('ui.pages.moreThanOneClaudeCodeCodex')}
            >
              <AccountsCard />
            </Card>
          </SectionAnchor>
        )}

        {on('modelos') && admin && (
          <SectionAnchor id="models-classifiers" sections={structure}>
            <Card
              title={L('ui.pages.classifiers')}
              section="models-classifiers"
              lead={L('ui.pages.modelsThatAnswerClosedQuestions')}
            >
              <ClassifiersCard />
            </Card>
            <Card
              title={L('ui.pages.classifierUses')}
              lead={L('ui.pages.whichJobEachClassifierDoes')}
            >
              <ClassifierUsesCard />
            </Card>
          </SectionAnchor>
        )}

        {on('modelos') && admin && (
          <SectionAnchor id="models-router" sections={structure}>
            <Card title={L('ui.pages.router')} section="models-router" lead={L('ui.pages.whatReadsTheConversation')}>
              {routingClassifier ? (
                <div className="key-row">
                  <Icon name="spark" />
                  <div className="grow">
                    <strong>{classifierLabel(routingClassifier)}</strong>
                    <p className="muted small">
                      {L('ui.pages.classifierPicksWhoReplies')}
                    </p>
                  </div>
                </div>
              ) : (
                <Field label={L('ui.pages.routerModel')} hint={L('ui.pages.chooseAFastModelItRunsBefore')}>
                  <ModelSelect value={settings.routerModel} onChange={(routerModel) => updateSettings({ routerModel })} />
                </Field>
              )}
            </Card>
            {/* One reserve for the whole team, instead of setting it agent by agent. */}
            <Card
              title={L('ui.pages.reserveModel')}
              lead={L('ui.pages.whenAnAgentsModelRunsOut')}
            >
              <div className="key-row">
                <Toggle
                  label={L('ui.pages.defaultReserveModel')}
                  on={!!settings.defaultFallbackModel}
                  onChange={(v) => updateSettings({ defaultFallbackModel: v ? (MODELS.find((m) => m.engine !== modelInfo(settings.routerModel)?.engine && settings.engines[m.engine]?.loggedIn)?.id ?? MODELS[0]!.id) : null } as unknown as Partial<typeof settings>)}
                />
                <div className="grow">
                  {settings.defaultFallbackModel ? (
                    <ModelSelect value={settings.defaultFallbackModel} onChange={(defaultFallbackModel) => updateSettings({ defaultFallbackModel })} />
                  ) : (
                    <span className="muted small">{L('ui.pages.offOnlyAgentsWithAReserve')}</span>
                  )}
                </div>
              </div>
            </Card>
          </SectionAnchor>
        )}

        {on('modelos') && admin && (
          <SectionAnchor id="knowledge-memory" sections={structure}>
            <Card title={L('ui.pages.memory')} section="knowledge-memory" lead={L('ui.pages.smallModelSummarizesWhat')}>
              <div className="grid2">
                <Field label={L('ui.pages.memoryModel')} hint={L('ui.pages.runsEvery20MessagesInALong')}>
                  <ModelSelect value={settings.memoryModel} onChange={(memoryModel) => updateSettings({ memoryModel })} />
                </Field>
                <Field label={L('ui.pages.whatItLearnsAboutYou')} hint={L('ui.pages.onlyWhatYouSaidCountsNever')}>
                  <Select
                    value={settings.memoryLearning ?? null}
                    onChange={(v) => { if (v) updateSettings({ memoryLearning: v as typeof settings.memoryLearning }) }}
                    options={[
                      { value: 'approve', label: L('ui.pages.suggestionForYouToApprove') },
                      { value: 'auto', label: L('ui.pages.savedOnItsOwn') },
                      { value: 'off', label: L('ui.pages.nothingJustSummarizes') }
                    ]}
                    placeholder={L('ui.pages.pick')}
                  />
                </Field>
              </div>
            </Card>
          </SectionAnchor>
        )}

        {/* ---------- Connections ---------- */}
        {on('conexoes') && owner && (
          <SectionAnchor id="connections-phone" sections={structure}>
            {work && !numberOpen && <OutsideGateway what={L('ui.pages.approvalsTheAgentsQuestions')} />}
            {!numberOpen && window.tucano.phone && <HomePhoneCard />}
            {!numberOpen && (defaultWorkspace ? <PhoneCard info={settings.telegram} /> : <WorkspaceTelegramNotice />)}
            {/* One number's screen takes the whole group: the owner's own phone cards step aside while it is open. */}
            <WhatsAppPane onOpen={setNumberOpen} />
          </SectionAnchor>
        )}
        {on('conexoes') && admin && hasServers() && (
          <SectionAnchor id="connections-servers" sections={structure}>
            <ServersCard />
            <NodeCard />
          </SectionAnchor>
        )}
        {on('conexoes') && admin && <SectionAnchor id="connections-traces" sections={structure}><TracesPane /></SectionAnchor>}
        {on('conexoes') && <SectionAnchor id="harnesses-keys" sections={structure}><HarnessesPane /></SectionAnchor>}

        {/* ---------- Workspace ---------- */}
        {on('workspace') && team && <SectionAnchor id="workspace-people" sections={structure}><PeoplePane /></SectionAnchor>}
        {on('workspace') && team && admin && <SectionAnchor id="workspace-activity" sections={structure}><ActivityPane /></SectionAnchor>}
        {on('workspace') && admin && <SectionAnchor id="workspace-team" sections={structure}><TeamCard /></SectionAnchor>}
        {on('workspace') && owner && <SectionAnchor id="workspace-backups" sections={structure}><BackupCard /></SectionAnchor>}
        {on('workspace') && admin && (
          <SectionAnchor id="app-updates" sections={structure}>
            <Card title={L('ui.pages.updates')} section="app-updates">
              <UpdateSettings />
            </Card>
          </SectionAnchor>
        )}
        {on('workspace') && owner && <SectionAnchor id="workspace-danger" sections={structure}><WorkspaceDangerArea /></SectionAnchor>}
      </div>
    </Page>
  )
}

// On a server, over its settings: whose they are, and that what belongs to the person's own computer
// (lending it to the agents) is set in the Tucano app there. In the desktop app, one click to it.
export function SettingsWhere(): ReactNode {
  const host = typeof location === 'undefined' ? '' : location.host
  const open = typeof window === 'undefined' ? undefined : window.tucano?.openLending
  return (
    <div className="settings-where" role="note">
      <Icon name="laptop" size={16} />
      <span className="grow">
        {L('ui.pages.settingsForServer')}
        <b>{host}</b>
        {L('ui.pages.manageLocalSettingsAndAgent')}
      </span>
      {open && (
        <button className="btn btn--sm" onClick={() => open()}>
          {L('ui.pages.openComputerSettings')}
        </button>
      )}
      {!open && <OpenInAppButton />}
    </div>
  )
}

// Why notifications can't come here, or what to check when one was sent and didn't show.
export function notifyHint(state: NotifyState | 'shown', mac: boolean): string | null {
  const elsewhere = L('ui.pages.orUseTheDesktopAppSettings')
  if (state === 'insecure') return L('ui.pages.browsersDontShowNotifications') + elsewhere
  if (state === 'blocked') return L('ui.pages.unblockSiteNotifications') + elsewhere
  if (state === 'unsupported') return L('ui.pages.notificationsCantBeShown') + elsewhere
  if (state === 'shown')
    return mac
      ? L('ui.pages.notificationSentIfItDidNot')
      : L('ui.pages.notificationSentIfItDidNot2')
  return null
}

function NotifyTest(): ReactNode {
  const [state, setState] = useState<NotifyState | 'shown' | null>(() => window.tucano.notifyState?.() ?? null)
  if (!window.tucano.testNotify) return null
  const hint = state ? notifyHint(state, /Mac/i.test(navigator.userAgent)) : null
  const off = state === 'insecure' || state === 'unsupported'
  return (
    <div className="key-row">
      <Icon name="send" />
      <div className="grow">
        <strong>{L('ui.pages.test')}</strong>
        <p className="muted small">{hint ?? L('ui.pages.sendATestNotification')}</p>
      </div>
      {!off && (
        <button className="btn btn--sm" onClick={() => void window.tucano.testNotify?.().then(setState, () => setState('unsupported'))}>
          {L('ui.pages.sendOne')}
        </button>
      )}
    </div>
  )
}

// On a server: the picture at the top of everyone's sidebar, in place of the workspace's initial.
function ServerPictureRow(): ReactNode {
  const name = useStore((s) => workspaceLabel(s.settings))
  const pic = useWorkspacePicture()
  return (
    <div className="key-row server-picture">
      <WorkspaceMark className="workspace__logo server-picture__mark" name={name} picture={pic.picture} />
      <div className="grow">
        <strong>{L('ui.pages.workspacePicture')}</strong>
        <p className="muted small">{L('ui.pages.showsAtTheTopOfEveryones')}</p>
      </div>
      <button className="btn btn--sm" onClick={pic.pick}>
        {pic.picture ? L('ui.pages.change2') : L('ui.pages.pickAPicture')}
      </button>
      {pic.picture && (
        <button className="btn btn--sm btn--ghost" onClick={pic.clear}>
          {L('ui.pages.remove2')}
        </button>
      )}
      {pic.field}
    </div>
  )
}

function DensityRow(): ReactNode {
  const layout = useDesktopLayout()
  if (!layout) return null
  const options: { value: Density; label: string }[] = [
    { value: 'compact', label: L('ui.desktop.compact') },
    { value: 'normal', label: L('ui.desktop.normal') },
    { value: 'roomy', label: L('ui.desktop.roomy') }
  ]
  return (
    <div className="key-row">
      <Icon name="lines" />
      <div className="grow">
        <strong>{L('ui.desktop.density')}</strong>
        <p className="muted small">{L('ui.desktop.densityHint')}</p>
      </div>
      <div className="segmented" role="radiogroup" aria-label={L('ui.desktop.density')}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={layout.density === o.value}
            className={layout.density === o.value ? 'is-active' : ''}
            onClick={() => layout.resize(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}
