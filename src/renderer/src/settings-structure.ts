import { L } from '../../shared/lang'
import type { Settings } from '../../shared/types'

export interface SettingsAccess {
  admin: boolean
  owner: boolean
  team: boolean
  servers: boolean // the desktop app, which can open and serve Tucanos on a server
  web: boolean // a server's own page: this person's computer may be lent to it
}

type Scope = 'personal' | 'workspace' | 'computer' | 'mixed'
// The pages of the window, in the menu on the left.
type PageId = 'geral' | 'voce' | 'agentes' | 'modelos' | 'computador' | 'celular' | 'pessoas' | 'dados' | 'avancado'
type Section = {
  id: string
  page: PageId
  // Where it is: on the page itself, or behind one of its lines, on a page of its own under that name.
  sub?: string
  label: string
  keys: readonly (keyof Settings)[]
  scope: Scope
  visible: boolean
}

// Every subject of the window, once: the page it sits in, its name, the settings keys it owns, its scope and who
// sees it. Settings.tsx draws each in a <Subject>, so moving a control means moving its keys with it. Labels are
// read again after locale changes.
export function settingsStructure({ admin, owner, team, servers, web }: SettingsAccess) {
  return [
    { id: 'app-appearance', page: 'geral', label: L('ui.settingsStructure.appearance'), keys: ['theme', 'holidayDecor', 'language', 'viewMode'], scope: 'mixed', visible: true },
    { id: 'app-skin', page: 'geral', sub: 'skin', label: L('ui.set.colorAndLandscape'), keys: ['skin'], scope: 'personal', visible: true },
    { id: 'app-sidebar', page: 'geral', sub: 'sidebar', label: L('ui.settingsStructure.inTheSidebar'), keys: ['sidebarHidden'], scope: 'personal', visible: true },
    { id: 'app-notifications', page: 'geral', label: L('ui.settingsStructure.notifications'), keys: ['sounds', 'reachOut'], scope: 'personal', visible: true },
    { id: 'app-conversation', page: 'geral', label: L('ui.settingsStructure.conversations'), keys: ['stepsOpen', 'showThinking'], scope: 'personal', visible: true },
    { id: 'app-dictation', page: 'geral', sub: 'voice', label: L('ui.settingsStructure.dictation'), keys: ['voice'], scope: 'mixed', visible: admin },
    { id: 'app-screen', page: 'geral', sub: 'screen', label: L('ui.settingsStructure.screen'), keys: [], scope: 'computer', visible: servers },
    { id: 'workspace-name', page: 'geral', label: L('ui.settingsStructure.workspace'), keys: ['workspaceLabel', 'workspacePicture'], scope: 'workspace', visible: admin },
    { id: 'app-feedback', page: 'geral', label: L('ui.settingsStructure.sendFeedback'), keys: ['surveys', 'telemetry'], scope: 'mixed', visible: true },
    { id: 'app-updates', page: 'geral', label: L('ui.settingsStructure.updates'), keys: [], scope: 'computer', visible: admin },
    { id: 'you-name', page: 'voce', label: L('ui.settingsStructure.whatTheAgentsCallYou'), keys: ['workspaceName'], scope: 'workspace', visible: owner },
    { id: 'you-context', page: 'voce', sub: 'context', label: L('ui.set.whatTheyNeedToKnow'), keys: ['context'], scope: 'workspace', visible: admin },
    { id: 'app-account', page: 'voce', label: L('ui.settingsStructure.tucanoAccount'), keys: [], scope: 'personal', visible: admin },
    { id: 'agents-permissions', page: 'agentes', label: L('ui.settingsStructure.autonomy'), keys: ['autonomy', 'outsideGuard'], scope: 'workspace', visible: admin },
    { id: 'agents-rules', page: 'agentes', sub: 'rules', label: L('ui.set.rulesByAction'), keys: ['actionRules'], scope: 'workspace', visible: admin },
    { id: 'agents-limits', page: 'agentes', label: L('ui.settingsStructure.limits'), keys: ['defaultLimit', 'repliesAtOnce', 'autoContinue'], scope: 'workspace', visible: admin },
    { id: 'agents-routines', page: 'agentes', label: L('ui.settingsStructure.routines'), keys: ['quietHours'], scope: 'workspace', visible: admin },
    { id: 'agents-tuca', page: 'agentes', label: L('ui.settingsStructure.tuca'), keys: ['tucaApplyNow'], scope: 'workspace', visible: admin },
    { id: 'models-ready', page: 'modelos', label: L('ui.set.connectedAis'), keys: [], scope: 'workspace', visible: admin },
    { id: 'models-runtimes', page: 'modelos', sub: 'harnesses', label: L('ui.set.yourAis'), keys: ['harnesses', 'endpoint'], scope: 'mixed', visible: admin },
    { id: 'models-accounts', page: 'modelos', sub: 'accounts', label: L('ui.settingsStructure.accounts'), keys: ['accounts'], scope: 'mixed', visible: admin },
    { id: 'models-team', page: 'modelos', label: L('ui.teamRules.teamModel'), keys: ['defaultModel', 'defaultFallbackModel'], scope: 'workspace', visible: admin },
    { id: 'models-agents', page: 'modelos', sub: 'each', label: L('ui.settingsStructure.agentModels'), keys: [], scope: 'workspace', visible: admin },
    { id: 'computer-lent', page: 'computador', label: L('ui.set.yourComputer'), keys: [], scope: 'personal', visible: web },
    { id: 'computer-elsewhere', page: 'computador', sub: 'elsewhere', label: L('ui.computers.elsewhere'), keys: [], scope: 'personal', visible: web },
    { id: 'connections-servers', page: 'computador', label: L('ui.settingsStructure.servers'), keys: ['paused', 'node'], scope: 'computer', visible: admin && servers },
    { id: 'servers-enter', page: 'computador', sub: 'enter', label: L('ui.computers.enter'), keys: [], scope: 'computer', visible: admin && servers },
    { id: 'servers-lent', page: 'computador', sub: 'lent', label: L('ui.servers.whatThisComputerLends'), keys: [], scope: 'computer', visible: admin && servers },
    { id: 'computer-start', page: 'computador', label: L('ui.settingsStructure.openWhenTheComputerStarts'), keys: ['openAtLogin', 'menuBarOnly'], scope: 'computer', visible: admin && !web },
    { id: 'phone-app', page: 'celular', sub: 'iphone', label: L('ui.set.onTheIphone'), keys: [], scope: 'personal', visible: web || owner },
    { id: 'connections-phone', page: 'celular', sub: 'telegram', label: 'Telegram', keys: ['telegram'], scope: 'mixed', visible: owner },
    { id: 'connections-whatsapp', page: 'celular', sub: 'whatsapp', label: 'WhatsApp', keys: [], scope: 'workspace', visible: owner },
    { id: 'workspace-people', page: 'pessoas', label: L('ui.settingsStructure.people'), keys: [], scope: 'mixed', visible: team },
    { id: 'workspace-activity', page: 'pessoas', sub: 'activity', label: L('ui.settingsStructure.activity'), keys: [], scope: 'workspace', visible: team && admin },
    { id: 'workspace-backups', page: 'dados', sub: 'backup', label: L('ui.set.fullCopy'), keys: [], scope: 'workspace', visible: owner },
    { id: 'workspace-team', page: 'dados', sub: 'team', label: L('ui.settingsStructure.moveTheTeam'), keys: [], scope: 'workspace', visible: admin },
    { id: 'workspace-danger', page: 'dados', sub: 'danger', label: L('ui.settingsStructure.dataAndDeletion'), keys: [], scope: 'workspace', visible: owner },
    { id: 'models-router', page: 'avancado', label: L('ui.settingsStructure.router'), keys: ['routerModel'], scope: 'workspace', visible: admin },
    { id: 'knowledge-memory', page: 'avancado', label: L('ui.settingsStructure.memory'), keys: ['memoryModel', 'memoryLearning'], scope: 'workspace', visible: admin },
    { id: 'agents-brakes', page: 'avancado', label: L('ui.set.brakes'), keys: ['runBudgetPct', 'runStallMinutes', 'approvalTtlHours'], scope: 'workspace', visible: admin },
    { id: 'agents-browser', page: 'avancado', sub: 'browser', label: L('ui.settingsStructure.browser'), keys: ['browserProxy', 'browserJev'], scope: 'workspace', visible: admin },
    { id: 'models-classifiers', page: 'avancado', sub: 'classifiers', label: L('ui.settingsStructure.classifiers'), keys: ['classifiers', 'classifierJobs', 'classifierKeys', 'jevKey'], scope: 'workspace', visible: admin },
    { id: 'harnesses-keys', page: 'avancado', sub: 'mcp', label: L('ui.settingsStructure.mcpAccess'), keys: [], scope: 'workspace', visible: true },
    { id: 'connections-traces', page: 'avancado', sub: 'traces', label: 'Traces', keys: [], scope: 'workspace', visible: admin },
    { id: 'app-intro', page: 'avancado', label: L('ui.settingsStructure.seeTheIntroductionAgain'), keys: ['onboarding'], scope: 'workspace', visible: admin }
  ] as const satisfies readonly Section[]
}

export type SettingsSection = ReturnType<typeof settingsStructure>[number]
export type SettingsSectionId = SettingsSection['id']
export type SettingsPageId = SettingsSection['page']
export const subOf = (section: SettingsSection): string | undefined => ('sub' in section ? section.sub : undefined)

// The pages in the menu's order, with their subjects in reading order.
const tabSections: Readonly<Record<string, readonly SettingsSectionId[]>> = {
  geral: ['app-appearance', 'app-skin', 'app-sidebar', 'app-notifications', 'app-conversation', 'app-dictation', 'app-screen', 'workspace-name', 'app-feedback', 'app-updates'],
  voce: ['you-name', 'you-context', 'app-account'],
  agentes: ['agents-permissions', 'agents-rules', 'agents-limits', 'agents-routines', 'agents-tuca'],
  modelos: ['models-ready', 'models-runtimes', 'models-accounts', 'models-team', 'models-agents'],
  computador: ['computer-lent', 'computer-elsewhere', 'connections-servers', 'servers-enter', 'servers-lent', 'computer-start'],
  celular: ['phone-app', 'connections-phone', 'connections-whatsapp'],
  pessoas: ['workspace-people', 'workspace-activity'],
  dados: ['workspace-backups', 'workspace-team', 'workspace-danger'],
  avancado: ['models-router', 'knowledge-memory', 'agents-brakes', 'agents-browser', 'models-classifiers', 'harnesses-keys', 'connections-traces', 'app-intro']
}

export const settingsGroupLabel = (page: SettingsPageId): string =>
  ({
    geral: L('ui.settingsStructure.general'),
    voce: L('ui.settingsStructure.you'),
    agentes: L('ui.set.teamRules'),
    modelos: L('ui.set.aiModels'),
    computador: L('ui.set.computer'),
    celular: L('ui.settingsStructure.phone'),
    pessoas: L('ui.settingsStructure.people'),
    dados: L('ui.set.yourData'),
    avancado: L('ui.pages.advanced')
  })[page]

// The pages this person has something in, in order: a member never sees an empty one.
export function settingsGroups(sections: readonly SettingsSection[]): readonly SettingsPageId[] {
  return (Object.keys(tabSections) as SettingsPageId[]).filter((page) => settingsTabStructure(page, sections).some((section) => section.visible))
}

// The subjects of one page, in its reading order, each one still owned — label, keys and access —
// by the structure above.
export function settingsTabStructure(tab: string, sections: readonly SettingsSection[]): readonly SettingsSection[] {
  return (tabSections[tab] ?? [])
    .map(id => sections.find(section => section.id === id))
    .filter((section): section is SettingsSection => section !== undefined)
}

// Names a link may open the window by: a subject's own, wherever it is now.
export const settingsTabAliases: Readonly<Record<string, SettingsSectionId>> = {
  integracoes: 'connections-phone',
  conexoes: 'connections-phone',
  whatsapp: 'connections-whatsapp',
  servidores: 'connections-servers',
  harnesses: 'harnesses-keys',
  workspace: 'workspace-team',
  atividade: 'workspace-activity',
  conta: 'app-account',
  aparencia: 'app-skin'
}

// What the search finds besides a subject's name: the controls in it, as a person would call them.
function settingsTerms(): Readonly<Record<SettingsSectionId, readonly string[]>> {
  return {
    'app-appearance': [L('ui.settingsStructure.lightOrDarkTheme'), L('ui.desktop.density'), L('ui.settingsStructure.christmasDecoration'), L('ui.settingsStructure.language'), L('ui.settingsStructure.howItLooksSimpleOrComplete'), L('ui.settingsStructure.simpleMode')],
    'app-skin': [L('ui.skins.title')],
    'app-sidebar': [L('ui.settingsStructure.takeOutOfTheSidebar'), L('ui.settingsStructure.hiddenItems')],
    'app-conversation': [L('ui.settingsStructure.showTheAgentsSteps'), L('ui.settingsStructure.showReasoning'), L('ui.settingsStructure.reasoning')],
    'workspace-name': [L('ui.settingsStructure.workspaceName'), L('ui.pages.workspacePicture')],
    'app-feedback': [L('ui.settingsStructure.surveys'), L('ui.settingsStructure.helpImproveTucano'), L('ui.settingsStructure.usageData')],
    'you-name': [L('ui.pages.name')],
    'you-context': [L('ui.settingsStructure.context')],
    'agents-permissions': [L('ui.settingsStructure.approvals'), L('ui.settingsStructure.carefulNormalOrNoLocks'), L('ui.settingsStructure.askFirstAfterReadingSomething')],
    'agents-rules': [L('ui.settingsStructure.adjustActionByAction')],
    'agents-limits': [L('ui.settingsStructure.limitPerAgent'), L('ui.settingsStructure.tokensPerMonth'), L('ui.settingsStructure.concurrentRepliesPerConversation'), L('ui.settingsStructure.parallel'), L('ui.settingsStructure.queue'), L('ui.settingsStructure.oneAtATime'), L('ui.settingsStructure.atOnce'), L('ui.settingsStructure.keepGoingOnItsOwn')],
    'agents-routines': [L('ui.settingsStructure.quietHours')],
    'models-ready': ['Claude Code', 'Codex', 'OpenCode', 'Antigravity', 'Cursor', 'Grok'],
    'models-runtimes': [L('ui.settingsStructure.endpoint'), 'OpenRouter', 'Ollama'],
    'models-team': [L('ui.pages.reserveModel')],
    'computer-lent': [L('ui.settingsStructure.lendThisComputer')],
    'computer-elsewhere': [L('ui.computers.linkToSignIn')],
    'servers-enter': [L('ui.computers.pasteTheLink')],
    'servers-lent': [L('ui.servers.foldersItLends'), L('ui.servers.appsItLends')],
    'computer-start': [L('ui.settingsStructure.menuBar'), 'Dock'],
    'agents-brakes': [L('ui.settingsStructure.limitPerReply'), L('ui.settingsStructure.treatAsStuck'), L('ui.settingsStructure.approvalsExpire')],
    'app-intro': [L('ui.settingsStructure.showTheMissions'), L('ui.settingsStructure.showTheWholeSidebar')],
    'app-account': [L('ui.settingsStructure.signIn2'), L('ui.settingsStructure.signOut'), L('ui.settingsStructure.email'), L('ui.settingsStructure.yourTucanos'), L('ui.settingsStructure.store'), L('ui.settingsStructure.publish')],
    'app-notifications': [L('ui.settingsStructure.agentsWriteToYouFirst'), L('ui.settingsStructure.reminders'), L('ui.settingsStructure.sounds'), L('ui.settingsStructure.testANotification')],
    'app-dictation': [L('ui.settingsStructure.dictationModel'), L('ui.settingsStructure.microphone'), L('ui.settingsStructure.detectTheLanguage'), 'whisper'],
    'app-screen': [L('ui.settingsStructure.screenKey'), L('ui.settingsStructure.screenAsk'), L('ui.settingsStructure.accessibility'), 'Ctrl+Space'],
    'agents-tuca': [L('ui.settingsStructure.applyTucasChangesRightAway'), L('ui.settingsStructure.undo')],
    'agents-browser': [L('ui.settingsStructure.agentsBrowser'), 'Jev', 'TypeSafe', L('ui.settingsStructure.proxy')],
    'models-agents': [L('ui.settingsStructure.eachAgentsModel'), L('ui.settingsStructure.changeModelsForSeveralAgents')],
    'models-accounts': [L('ui.settingsStructure.signIn'), L('ui.settingsStructure.workAndPersonalAccount')],
    'models-classifiers': [L('ui.settingsStructure.classifierUses'), 'Jev', 'TypeSafe', 'OpenRouter', 'OpenAI', 'Luna', 'Google', 'Gemini', L('ui.settingsStructure.classifierKey')],
    'models-router': [L('ui.settingsStructure.routerModel'), L('ui.settingsStructure.whoRepliesInChannels')],
    'knowledge-memory': [L('ui.settingsStructure.memoryModel'), L('ui.settingsStructure.whatItLearnsAboutYou')],
    'phone-app': ['iPhone', 'QR code'],
    'connections-phone': [L('ui.settingsStructure.approvals')],
    'connections-whatsapp': [L('ui.settingsStructure.whatsappNumbers')],
    'connections-servers': [L('ui.settingsStructure.server'), L('ui.settingsStructure.lendThisComputer'), L('ui.settingsStructure.apps')],
    'connections-traces': ['OpenTelemetry', 'OTLP', 'Langfuse', 'Grafana', 'Honeycomb', 'Datadog', L('ui.settingsStructure.observability'), L('ui.settingsStructure.latency')],
    'harnesses-keys': ['MCP', L('ui.settingsStructure.accessKey'), 'Cursor', 'Claude Code', 'Codex'],
    'workspace-people': [L('ui.settingsStructure.invite'), L('ui.settingsStructure.roles'), L('ui.settingsStructure.whoCoversForYou')],
    'workspace-activity': [L('ui.settingsStructure.log'), L('ui.settingsStructure.whoChangedWhat')],
    'workspace-team': [L('ui.settingsStructure.exportTheTeam'), L('ui.settingsStructure.importATeam'), 'Hermes', 'OpenBot', 'Grok Bot'],
    'workspace-backups': [L('ui.settingsStructure.backups'), L('ui.settingsStructure.restore')],
    'app-updates': [L('ui.settingsStructure.version'), L('ui.settingsStructure.releaseNotes'), L('ui.settingsStructure.checkForUpdates')],
    'workspace-danger': [L('ui.settingsStructure.deleteTheWorkspace'), L('ui.settingsStructure.dangerArea')]
  }
}

export type SettingsHit = { section: SettingsSection; term: string }

// The search at the top of the page: a subject's name or any of its terms, ignoring accents and
// case, among the subjects this person sees. A subject's own name comes first; at most three terms
// of one subject, so one word doesn't fill the list with a single place.
export function searchSettings(sections: readonly SettingsSection[], query: string): readonly SettingsHit[] {
  const fold = (text: string): string => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  const q = fold(query.trim())
  if (!q) return []
  const terms = settingsTerms()
  const hits: SettingsHit[] = []
  for (const page of Object.keys(tabSections)) {
    for (const section of settingsTabStructure(page, sections)) {
      if (!section.visible) continue
      const own = fold(section.label).includes(q) ? [section.label] : []
      const more = terms[section.id].filter((term) => fold(term).includes(q))
      for (const term of [...own, ...more].slice(0, 3)) hits.push({ section, term })
    }
  }
  return hits
}
