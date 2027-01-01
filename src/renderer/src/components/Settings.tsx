// Configurações, in a window over the conversation (the same as Conectores): a short menu at the left and one line
// per thing at the right, with its control always in the same place. What needs more room opens a page of its own.
// What is here goes for everyone; what is one agent's alone is on that agent's page (Pages.tsx AgentPage), and
// whoever is out of a team rule shows right under it (TeamRules.tsx). Every subject is declared once, in
// settings-structure.ts.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { L, LANGS, langName } from '../../../shared/lang'
import { AUTONOMY_LEVELS, actionMode, autonomyLabel, guardOf } from '../../../shared/actions'
import { classifierFor, classifierLabel } from '../../../shared/classifiers'
import { isHolidaySeason } from '../../../shared/holiday'
import { DEFAULT_SKIN } from '../../../shared/skins'
import { AUTO_CONTINUES, MODELS, modelInfo, REACH_PER_DAY, RUN_BUDGET_PCT, RUN_STALL_MINUTES, UNDO_HOURS, type Settings } from '../../../shared/types'
import { amAdmin, amOwner, ENGINES, getState, navigate, refreshEngines, removeConnector, setTab, setViewMode, shareComputer, teamMode, updateSettings, useStore, windowless, youPerson } from '../store'
import { searchSettings, settingsGroupLabel, settingsGroups, settingsStructure, settingsTabAliases, subOf, type SettingsPageId, type SettingsSection, type SettingsSectionId } from '../settings-structure'
import { AccountCard } from './Account'
import { AgentModelsPanel } from './AgentModelsPanel'
import { useDesktopLayout, type Density } from './DesktopBar'
import { openFeedback } from './Feedback'
import { AccountsCard, HarnessList, ModelPicker, onGateway, OutsideGateway, usableEngines } from './Harness'
import { HarnessesPane } from './HarnessKeys'
import { HomePhoneCard } from './HomePhone'
import { lentWords } from '../lent'
import { confirmDialog } from './Dialogs'
import { Block, Line, Pick } from './Lines'
import { Modal } from './Modal'
import { ActionRulesList, BackupCard, BrowserClickCard, Card, ClassifiersCard, ClassifierUsesCard, confirmNoGuardrails, lentComputers, notifyHint, PhoneCard, ServerPictureRow, TeamCard, Toggle, VoiceCard, WorkspaceDangerArea, WorkspaceTelegramNotice } from './Pages'
import { ActivityPane, AdminOnly, OpenInAppButton, PairPhoneCard, PeoplePane } from './People'
import { hasServers, NodeCard, ServersCard } from './Servers'
import { Subject } from './SettingsLayout'
import { SkinGrid, skinName } from './SkinPicker'
import { ExceptionList, Exceptions, Faces, levelAbout, LimitPick, ModelPick, ownTitle } from './TeamRules'
import { TracesPane } from './Traces'
import { AgentAvatar, Icon, NumberInput, type IconName } from './ui'
import { status as updateStatus, UpdateActions, useUpdate, useWorking, workingNote } from './Update'
import { UsageRow } from './UsageSetting'
import { WhatsAppPane } from './WhatsApp'
import { SidebarParts } from './Workspaces'
import type { NotifyState } from '../rpc'

const ICON: Record<SettingsPageId, IconName> = { geral: 'gear', voce: 'user', agentes: 'shield', modelos: 'spark', computador: 'laptop', celular: 'phone', pessoas: 'users', dados: 'archive', avancado: 'route' }
// The pages behind a line that belong to no subject of their own.
const LISTS = { 'ex-level': 'level', 'ex-model': 'model', 'ex-limit': 'limit' } as const
// The page behind a line stays while the window is up, and when an agent opened from it goes back.
const SUB = 'settings-sub'
const FOUND_MS = 1800
const PC = 'pc:' // …and one computer's, by its connector

export function SettingsWindow({ onClose }: { onClose: () => void }): ReactNode {
  return (
    <Modal usage="settings" variant="form" title={L('ui.pages.settings')} onClose={onClose} className="cx-window set-window">
      <SettingsView onClose={onClose} />
    </Modal>
  )
}

export function SettingsView({ onClose }: { onClose?: () => void }): ReactNode {
  const admin = useStore(amAdmin)
  const owner = useStore(amOwner)
  const team = useStore(teamMode)
  const agents = useStore((s) => s.agents)
  const kept = useStore((s) => s.tabs['settings'])
  const sub = useStore((s) => s.tabs[SUB]) || undefined
  const structure = settingsStructure({ admin, owner, team, servers: hasServers(), web: windowless() })
  const pages = settingsGroups(structure)
  // A link written for one subject (Settings › Servers) opens the page it is on, at it.
  const linked = kept && settingsTabAliases[kept] ? structure.find((s) => s.id === settingsTabAliases[kept] && s.visible) : undefined
  const page = linked?.page ?? pages.find((p) => p === kept) ?? pages[0]!
  const [query, setQuery] = useState('')
  // On a phone's width the menu comes first, and a page takes its place.
  const [inside, setInside] = useState(!!kept)
  const [landing, setLanding] = useState<SettingsSectionId | null>(null)
  const body = useRef<HTMLDivElement>(null)
  const searching = query.trim().length > 0
  const inSub = !searching && sub && (sub in LISTS || (sub.startsWith(PC) && page === 'computador') || structure.some((s) => subOf(s) === sub && s.page === page && s.visible)) ? sub : undefined

  const land = (section: SettingsSection): void => {
    setQuery('')
    setTab('settings', section.page)
    setTab(SUB, subOf(section) ?? '')
    setInside(true)
    setLanding(section.id)
  }
  useEffect(() => {
    if (linked) land(linked)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linked?.id])
  useEffect(() => {
    if (!landing) return
    const at = body.current?.querySelector<HTMLElement>(`[data-settings-section="${landing}"]`)
    setLanding(null)
    if (!at) return
    at.scrollIntoView?.({ block: 'center' })
    at.focus?.({ preventScroll: true })
    at.classList.add('is-found')
    const t = setTimeout(() => at.classList.remove('is-found'), FOUND_MS)
    return () => clearTimeout(t)
  }, [landing])
  // Another page starts at its top.
  useEffect(() => {
    if (body.current && !landing) body.current.scrollTop = 0
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, inSub, searching])
  // Closed, the next time starts on the page, not behind one of its lines; an agent opened from here comes back to it.
  useEffect(() => () => {
    const v = getState().view
    if (!(v?.kind === 'agent' && v.back === 'settings')) setTab(SUB, '')
  }, [])

  const open = (to: string): void => setTab(SUB, to)
  const pick = (to: SettingsPageId): void => {
    setQuery('')
    setTab('settings', to)
    setTab(SUB, '')
    setInside(true)
  }
  const back = (): void => (inSub ? setTab(SUB, '') : setInside(false))
  const section = structure.find((s) => subOf(s) === inSub && s.page === page)
  const computer = useStore((s) => (inSub?.startsWith(PC) ? s.connectors.find((c) => c.id === inSub.slice(PC.length))?.name : undefined))
  const title = searching ? L('ui.set.results') : inSub ? (inSub in LISTS ? ownTitle(LISTS[inSub as keyof typeof LISTS]) : section?.label ?? computer ?? '') : settingsGroupLabel(page)
  const close = onClose && (
    <button type="button" className="icon-btn" aria-label={L('ui.modal.close')} title={L('ui.modal.close')} onClick={onClose}>
      <Icon name="x" size={16} />
    </button>
  )
  const parts = { sections: structure, open }
  const words = fold(query)
  return (
    <div className={`set ${inside || searching ? 'is-inside' : ''} ${searching ? 'is-searching' : ''}`}>
      <nav className="set-menu" aria-label={L('ui.pages.settings')}>
        <div className="set-menu__head">
          <h1>{L('ui.pages.settings')}</h1>
          {close}
        </div>
        <label className="set-seek">
          <Icon name="search" size={15} />
          <input type="search" value={query} placeholder={L('ui.pages.search')} aria-label={L('ui.pages.searchSettings')} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <div className="set-menu__pages">
          {pages.map((p) => (
            <button key={p} type="button" className={p === 'avancado' ? 'is-last' : ''} aria-current={!searching && p === page ? 'page' : undefined} onClick={() => pick(p)}>
              <Icon name={ICON[p]} size={17} />
              <span>{settingsGroupLabel(p)}</span>
              <Icon name="chevron" size={14} />
            </button>
          ))}
        </div>
      </nav>
      <div className="set-pane">
        <header className="set-head">
          <button type="button" className={`icon-btn ${inSub ? '' : 'set-head__out'}`} aria-label={L('ui.connectors.back')} title={L('ui.connectors.back')} onClick={back}>
            <Icon name="chevronBack" size={16} />
          </button>
          <h2>{title}</h2>
          {close}
        </header>
        <div className="set-body" ref={body} key={`${page}-${inSub ?? ''}-${searching}`}>
          {searching ? (
            <Found
              hits={searchSettings(structure, query)}
              agents={agents.filter((a) => !a.archived && !a.deleted && fold(`${a.name} ${a.role}`).includes(words))}
              query={query}
              onPick={land}
            />
          ) : inSub ? (
            inSub in LISTS ? <ExceptionList rule={LISTS[inSub as keyof typeof LISTS]} /> : inSub.startsWith(PC) ? <LentComputer id={inSub.slice(PC.length)} onGone={back} /> : <Behind sub={inSub} {...parts} />
          ) : (
            <>
              {page === 'geral' && <General {...parts} admin={admin} owner={owner} />}
              {page === 'voce' && <You {...parts} />}
              {page === 'agentes' && <Team {...parts} />}
              {page === 'modelos' && <Ais {...parts} />}
              {page === 'computador' && <Computer {...parts} />}
              {page === 'celular' && <Phone {...parts} />}
              {page === 'pessoas' && <People {...parts} />}
              {page === 'dados' && <Data {...parts} />}
              {page === 'avancado' && <Advanced {...parts} admin={admin} />}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

const fold = (t: string): string => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

// What the search found: a subject, with the page it is on, and any agent by that name, whose own page it opens.
function Found({ hits, agents, query, onPick }: { hits: ReturnType<typeof searchSettings>; agents: ReturnType<typeof getState>['agents']; query: string; onPick: (s: SettingsSection) => void }): ReactNode {
  if (!hits.length && !agents.length) return <p className="set-none">{L('ui.settingsLayout.noResultsForQueryTryLimit', { query: query.trim() })}</p>
  return (
    <Block>
      {agents.slice(0, 5).map((a) => (
        <Line key={a.id} mark={<AgentAvatar agent={a} size={30} still />} name={a.name} about={L('ui.set.agentsPage')} open={() => navigate({ kind: 'agent', id: a.id, back: 'settings' })} />
      ))}
      {hits.map((h, i) => (
        <Line key={`${h.section.id}-${i}`} name={h.term} about={settingsGroupLabel(h.section.page)} open={() => onPick(h.section)} />
      ))}
    </Block>
  )
}

type Parts = { sections: readonly SettingsSection[]; open: (sub: string) => void }
// A switch that is one of the settings, on unless it says otherwise.
function Switch({ name, about, on, onChange }: { name: string; about?: ReactNode; on: boolean; onChange: (v: boolean) => void }): ReactNode {
  return (
    <Line name={name} about={about}>
      <Toggle on={on} onChange={onChange} label={name} />
    </Line>
  )
}

// ---------- Geral ----------

function General({ sections, open, admin, owner }: Parts & { admin: boolean; owner: boolean }): ReactNode {
  const settings = useStore((s) => s.settings)
  const layout = useDesktopLayout()
  const mode = settings.viewMode ?? 'completo'
  const update = useUpdate()
  const working = useWorking()
  return (
    <>
      <Subject id="app-appearance" sections={sections}>
        <Block title={L('ui.pages.appearance')}>
          <Line name={L('ui.pages.theme')}>
            <Pick name={L('ui.pages.theme')} value={settings.theme ?? 'system'} onChange={(theme) => updateSettings({ theme })} options={[{ value: 'system', label: L('ui.pages.system'), hint: L('ui.pages.systemFollowsTheComputers') }, { value: 'light', label: L('ui.pages.light') }, { value: 'dark', label: L('ui.pages.dark') }]} />
          </Line>
          {/* Leve has a look of its own, and no such sidebar. */}
          {mode !== 'leve' && <Line name={L('ui.set.colorAndLandscape')} open={() => open('skin')}>{skinName(settings.skin ?? DEFAULT_SKIN)}</Line>}
          <Line name={L('ui.settingsStructure.language')} about={L('ui.set.languageAbout')}>
            <Pick name="Idioma · Language" value={settings.language} onChange={(l) => updateSettings({ language: l })} options={LANGS.map((l) => ({ value: l, label: langName(l) }))} />
          </Line>
          {mode !== 'leve' && layout && (
            <Line name={L('ui.desktop.density')}>
              <Pick<Density> name={L('ui.desktop.density')} value={layout.density} onChange={layout.resize} options={[{ value: 'compact', label: L('ui.desktop.compact') }, { value: 'normal', label: L('ui.desktop.normal') }, { value: 'roomy', label: L('ui.desktop.roomy') }]} />
            </Line>
          )}
          <Line name={L('ui.pages.howItLooks')}>
            <Pick name={L('ui.pages.howItLooks')} value={mode} onChange={setViewMode} options={[{ value: 'completo', label: L('ui.pages.complete'), hint: L('ui.set.completeAbout') }, { value: 'leve', label: L('ui.pages.simple'), hint: L('ui.set.simpleAbout') }]} />
          </Line>
          {mode !== 'leve' && <Line name={L('ui.pages.inTheSidebar')} about={L('ui.set.sidebarAbout')} open={() => open('sidebar')} />}
          {/* Only while it lasts: out of season there's nothing to turn off. */}
          {isHolidaySeason(new Date()) && <Switch name={L('ui.pages.christmasDecoration')} on={settings.holidayDecor !== false} onChange={(holidayDecor) => updateSettings({ holidayDecor })} />}
        </Block>
      </Subject>
      <Subject id="app-notifications" sections={sections}>
        <Block title={L('ui.pages.notifications')}>
          <Switch name={L('ui.pages.sounds')} on={settings.sounds !== false} onChange={(sounds) => updateSettings({ sounds })} />
          <Switch name={L('ui.pages.agentsWriteToYouFirst')} about={L('ui.set.writeFirstAbout', { n: REACH_PER_DAY })} on={settings.reachOut !== false} onChange={(reachOut) => updateSettings({ reachOut })} />
          <NotifyLine />
        </Block>
      </Subject>
      <Subject id="app-conversation" sections={sections}>
        <Block title={L('ui.pages.conversations')}>
          <Switch name={L('ui.set.showEveryStep')} on={settings.stepsOpen === true} onChange={(stepsOpen) => updateSettings({ stepsOpen })} />
          <Switch name={L('ui.set.showThinking')} on={settings.showThinking === true} onChange={(showThinking) => updateSettings({ showThinking })} />
          {admin && <Line name={L('ui.set.speakInstead')} open={() => open('voice')}>{settings.voice?.hidden ? L('ui.set.off') : ''}</Line>}
        </Block>
      </Subject>
      <Subject id="workspace-name" sections={sections}>
        {(!!window.tucano.workspaces || windowless()) && (
          <Block title={L('ui.set.thisTucano')}>
            {window.tucano.workspaces && (
              <label className="set-line">
                <span className="set-line__text"><strong>{L('ui.pages.workspaceName')}</strong></span>
                <input className="set-field" value={settings.workspaceLabel ?? ''} placeholder={settings.workspaceName} maxLength={120} onChange={(e) => updateSettings({ workspaceLabel: e.target.value })} />
              </label>
            )}
            {windowless() && <ServerPictureRow />}
          </Block>
        )}
      </Subject>
      <Subject id="app-feedback" sections={sections}>
        <Block title={L('ui.pages.talkToThePeopleWhoMakeTucano')}>
          <Line name={L('ui.pages.sendFeedback')}>
            <button type="button" className="cx-pill" onClick={() => void openFeedback()}>{L('ui.pages.write2')}</button>
          </Line>
          {owner && (
            <Line name={L('ui.pages.surveys')} about={L('ui.pages.occasionallyShowsASidebar')} className="set-line--wrap">
              <Toggle on={settings.surveys !== false} onChange={(surveys) => updateSettings({ surveys })} label={L('ui.pages.surveys')} />
            </Line>
          )}
          {owner && <UsageRow />}
        </Block>
      </Subject>
      <Subject id="app-updates" sections={sections}>
        {update && (
          <Block>
            <Line name={L('ui.set.versionN', { version: update.version })} about={`${updateStatus(update)}${update.status === 'ready' && working > 0 ? ` ${workingNote(working)}` : ''}`} className="set-line--wrap">
              <UpdateActions />
            </Line>
          </Block>
        )}
      </Subject>
      {!admin && <AdminOnly>{L('ui.pages.onlyAnAdminChangesTheModels')}</AdminOnly>}
    </>
  )
}

// A notification to see whether they come: what to check when one was sent and didn't show is said on the line.
function NotifyLine(): ReactNode {
  const [state, setState] = useState<NotifyState | 'shown' | null>(() => window.tucano.notifyState?.() ?? null)
  if (!window.tucano.testNotify) return null
  const hint = state ? notifyHint(state, /Mac/i.test(navigator.userAgent)) : null
  return (
    <Line name={L('ui.set.testNotification')} about={hint} className="set-line--wrap">
      {state !== 'insecure' && state !== 'unsupported' && (
        <button type="button" className="cx-pill" onClick={() => void window.tucano.testNotify?.().then(setState, () => setState('unsupported'))}>
          {L('ui.pages.sendOne')}
        </button>
      )}
    </Line>
  )
}

// ---------- Você ----------

function You({ sections, open }: Parts): ReactNode {
  const settings = useStore((s) => s.settings)
  return (
    <>
      <Block>
        <Subject id="you-name" sections={sections}>
          <label className="set-line">
            <span className="set-line__text"><strong>{L('ui.pages.whatTheAgentsCallYou')}</strong></span>
            <input className="set-field" value={settings.workspaceName} onChange={(e) => updateSettings({ workspaceName: e.target.value })} />
          </label>
        </Subject>
        <Line name={L('ui.set.whatTheyNeedToKnow')} about={settings.context.trim().slice(0, 120) || L('ui.set.contextAbout')} open={() => open('context')} />
      </Block>
      <Subject id="app-account" sections={sections}><AccountCard /></Subject>
    </>
  )
}

// ---------- Regras do time ----------

function Team({ sections, open }: Parts): ReactNode {
  const settings = useStore((s) => s.settings)
  const team = useStore(teamMode)
  const level = settings.autonomy ?? 'normal'
  const guard = guardOf(undefined, settings)
  const rules = Object.keys(settings.actionRules ?? {}).length
  const pickLevel = async (next: typeof level): Promise<void> => {
    if (next === 'free' && level !== 'free' && !(await confirmNoGuardrails())) return
    updateSettings({ autonomy: next })
  }
  return (
    <>
      <p className="set-lead">{L('ui.set.teamLead')}</p>
      <Subject id="agents-permissions" sections={sections}>
        <section className="set-block">
          <h3 id="set-level">{L('ui.set.howFarTheyGo')}</h3>
          <div className="set-box">
            <div role="radiogroup" aria-labelledby="set-level" className="set-choices">
              {AUTONOMY_LEVELS.map((l) => (
                <button key={l} type="button" role="radio" aria-checked={level === l} className="set-line is-open" onClick={() => level !== l && void pickLevel(l)}>
                  <span className="set-line__text">
                    <strong>{autonomyLabel(l)}</strong>
                    <span>
                      {levelAbout(l)}
                      {l === 'free' && level === 'free' && team ? ` ${L('ui.pages.noGuardrailsForWhoLooksAfter')}` : ''}
                      {l === 'free' && level === 'free' && guard ? ` ${L('ui.pages.withTheGuardBelowEnabled')}` : ''}
                    </span>
                  </span>
                  <i className="set-dot" aria-hidden />
                </button>
              ))}
            </div>
            <Exceptions rule="level" onMany={() => open('ex-level')} />
          </div>
        </section>
        <Block title={L('ui.set.care')}>
          <Switch name={L('ui.set.guardName')} about={L('ui.set.guardAbout')} on={guard} onChange={(outsideGuard) => updateSettings({ outsideGuard })} />
          <Line name={L('ui.set.rulesByAction')} about={L('ui.set.rulesAbout')} open={() => open('rules')}>{rules ? L('ui.set.nChanged', { n: rules }) : ''}</Line>
        </Block>
      </Subject>
      <Subject id="agents-limits" sections={sections}>
        <Block title={L('ui.set.pace')}>
          <Line name={L('ui.pages.monthlyLimit')} about={L('ui.set.perAgent')}>
            <LimitPick value={settings.defaultLimit} onChange={(defaultLimit) => updateSettings({ defaultLimit })} />
          </Line>
          <Exceptions rule="limit" onMany={() => open('ex-limit')} />
          <Line name={L('ui.set.repliesAtOnce')} about={L('ui.set.inOneConversation')}>
            <Pick name={L('ui.set.repliesAtOnce')} value={String(settings.repliesAtOnce ?? 6)} onChange={(v) => updateSettings({ repliesAtOnce: Number(v) })} options={[['1', 'ui.pages.oneAtATime'], ['2', 'ui.pages.upTo2'], ['3', 'ui.pages.upTo3'], ['4', 'ui.pages.upTo4'], ['6', 'ui.set.upTo6']].map(([value, k]) => ({ value: value!, label: L(k!) }))} />
          </Line>
          <Switch name={L('ui.set.keepGoing')} about={L('ui.set.keepGoingAbout', { n: AUTO_CONTINUES })} on={settings.autoContinue !== false} onChange={(autoContinue) => updateSettings({ autoContinue })} />
        </Block>
      </Subject>
      <Subject id="agents-routines" sections={sections}>
        <Block title={L('ui.pages.routines')}>
          <Switch name={L('ui.pages.quietHours')} about={L('ui.set.quietAbout')} on={!!settings.quietHours} onChange={(v) => updateSettings({ quietHours: v ? { from: '22:00', to: '07:00' } : null })} />
          {settings.quietHours && (
            <Line name={L('ui.set.fromTo')}>
              <input type="time" aria-label={L('ui.pages.from')} value={settings.quietHours.from} onChange={(e) => updateSettings({ quietHours: { ...settings.quietHours!, from: e.target.value } })} />
              <input type="time" aria-label={L('ui.pages.to')} value={settings.quietHours.to} onChange={(e) => updateSettings({ quietHours: { ...settings.quietHours!, to: e.target.value } })} />
            </Line>
          )}
        </Block>
      </Subject>
      <Subject id="agents-tuca" sections={sections}>
        <Block title="Tuca">
          <Switch name={L('ui.set.tucaApplies')} about={L('ui.set.tucaAppliesAbout', { n: UNDO_HOURS })} on={settings.tucaApplyNow !== false} onChange={(tucaApplyNow) => updateSettings({ tucaApplyNow })} />
        </Block>
      </Subject>
    </>
  )
}

// ---------- Modelos de IA ----------

function Ais({ sections, open }: Parts): ReactNode {
  const settings = useStore((s) => s.settings)
  const ready = usableEngines(settings)
  const accounts = settings.accounts?.length ?? 0
  const [other, setOther] = useState(false)
  return (
    <>
      <Subject id="models-ready" sections={sections}>
        <Block title={L('ui.set.connectedAis')}>
          {ready.map((e) => (
            <Line key={e} name={ENGINES[e].label} about={settings.engines[e].account} open={() => open('harnesses')}>
              <span className="set-state is-ok">{L('ui.set.working')}</span>
            </Line>
          ))}
          <Line icon="plus" name={ready.length ? L('ui.set.addAnotherAi') : L('ui.set.connectAnAi')} about={L('ui.set.addAnotherAiAbout')} open={() => open('harnesses')} />
          <Line name={L('ui.set.moreAccounts')} about={L('ui.set.moreAccountsAbout')} open={() => open('accounts')}>{accounts || ''}</Line>
        </Block>
      </Subject>
      <Subject id="models-team" sections={sections}>
        <Block title={L('ui.pages.model')}>
          <Line name={L('ui.teamRules.teamModel')} about={L('ui.set.teamModelAbout')}>
            {settings.defaultModel ? <ModelPick value={settings.defaultModel} onChange={(defaultModel) => updateSettings({ defaultModel })} onOther={() => setOther(true)} /> : <span className="set-none-yet">{L('ui.set.noTeamModel')}</span>}
          </Line>
          {other && <OtherModel value={settings.defaultModel ?? ''} onPick={(defaultModel) => (updateSettings({ defaultModel }), setOther(false))} onCancel={() => setOther(false)} />}
          <Exceptions rule="model" onMany={() => open('ex-model')} />
          <Switch
            name={L('ui.pages.reserveModel')}
            about={L('ui.set.reserveAbout')}
            on={!!settings.defaultFallbackModel}
            onChange={(v) => updateSettings({ defaultFallbackModel: v ? (MODELS.find((m) => m.engine !== modelInfo(settings.defaultModel ?? settings.routerModel)?.engine && settings.engines[m.engine]?.loggedIn)?.id ?? MODELS[0]!.id) : null } as unknown as Partial<Settings>)}
          />
          {settings.defaultFallbackModel && <ModelLine name={L('ui.set.whichReserve')} value={settings.defaultFallbackModel} onChange={(defaultFallbackModel) => updateSettings({ defaultFallbackModel })} />}
          <Line name={L('ui.set.eachAgents')} about={L('ui.set.eachAgentsAbout')} open={() => open('each')} />
        </Block>
      </Subject>
    </>
  )
}

// A model of a job of the app's own, with the full picker one click away.
function ModelLine({ name, about, value, onChange }: { name: string; about?: string; value: string; onChange: (modelId: string) => void }): ReactNode {
  const [other, setOther] = useState(false)
  return (
    <>
      <Line name={name} about={about}>
        <ModelPick value={value} onChange={onChange} onOther={() => setOther(true)} />
      </Line>
      {other && <OtherModel value={value} onPick={(v) => (onChange(v), setOther(false))} onCancel={() => setOther(false)} />}
    </>
  )
}

// Every harness and a model by name, kept aside until it is one: a name half typed is no model.
export function OtherModel({ value, onPick, onCancel }: { value: string; onPick: (modelId: string) => void; onCancel: () => void }): ReactNode {
  const [draft, setDraft] = useState(value)
  return (
    <div className="set-other">
      <ModelPicker value={draft} onChange={setDraft} />
      <span className="row">
        <button type="button" className="btn btn--sm btn--ghost" onClick={onCancel}>{L('ui.pages.cancel')}</button>
        <button type="button" className="btn btn--sm btn--primary" disabled={!modelInfo(draft)?.id || draft === value} onClick={() => onPick(draft)}>{L('ui.set.useThisModel')}</button>
      </span>
    </div>
  )
}

// ---------- Computador, Celular, Pessoas, Seus dados ----------

// On a server: the server itself, every computer lent to it with who works there, and the way to lend this one.
function Computers({ open }: { open: (sub: string) => void }): ReactNode {
  const lent = useStore(lentComputers)
  const agents = useStore((s) => s.agents.filter((a) => !a.archived && a.kind !== 'tuca'))
  const lend = window.tucano.openLending
  return (
    <Block>
      <Line icon="server" name={L('ui.set.tucanosServer')} about={`${location.host} · ${L('ui.pages.alwaysOn')}`} />
      {lent.map((c) => {
        const users = agents.filter((a) => (a.grants[c.id] ?? 'none') !== 'none')
        const about = [c.mine ? '' : L('ui.pages.lentByOwnername', { ownerName: c.ownerName }), lentWords(c)].filter(Boolean).join(' · ')
        const right = users.length ? <Faces agents={users} /> : <span className="set-none-yet">{L('ui.set.noOneUses')}</span>
        return c.mine ? (
          <Line key={c.id} icon="laptop" name={c.name} about={about} open={() => open(`${PC}${c.id}`)}>{right}</Line>
        ) : (
          <Line key={c.id} icon="laptop" name={c.name} about={about}>{right}</Line>
        )
      })}
      <Line icon="plus" name={lent.some((c) => c.mine) ? L('ui.set.lendAnother') : L('ui.set.lendYours')} about={lend ? L('ui.set.lendHere') : L('ui.set.lendFromTheApp')}>
        {lend ? <button type="button" className="cx-pill" onClick={() => lend()}>{L('ui.set.lend')}</button> : <OpenInAppButton />}
      </Line>
    </Block>
  )
}

// One computer I lent: which agents use it. Its folders, apps and internet are chosen in the app there.
function LentComputer({ id, onGone }: { id: string; onGone: () => void }): ReactNode {
  const c = useStore(lentComputers).find((x) => x.id === id)
  const agents = useStore((s) => s.agents.filter((a) => !a.archived && a.kind !== 'tuca'))
  const admin = useStore(amAdmin)
  const lend = window.tucano.openLending
  if (!c) return null
  const on = agents.filter((a) => (a.grants[id] ?? 'none') !== 'none').map((a) => a.id)
  const live = c.status === 'connected'
  const forget = (): void =>
    void confirmDialog({ title: L('ui.set.takeOffTitle', { name: c.name }), body: L('ui.set.takeOffBody'), confirm: L('ui.set.takeOff'), danger: true }).then((ok) => {
      if (ok) (removeConnector(id), onGone())
    })
  return (
    <>
      <p className={`set-lead ${live ? 'is-ok' : ''}`}>{lentWords(c)}</p>
      <Block title={L('ui.set.whoUsesIt')} foot={L('ui.set.onlyForYou')}>
        {agents.map((a) => (
          <Line key={a.id} mark={<AgentAvatar agent={a} size={30} still />} name={a.name} about={a.role}>
            <Toggle on={on.includes(a.id)} label={L('ui.pages.nameUsesTheComputer', { name: a.name })} onChange={(v) => shareComputer(id, v ? [...on, a.id] : on.filter((x) => x !== a.id))} />
          </Line>
        ))}
      </Block>
      <Block title={L('ui.set.whatTheyReach')}>
        <Line icon="folder" name={L('ui.set.foldersAppsInternet')} about={lend ? L('ui.set.inTheAppHere') : L('ui.set.inTheAppThere')}>
          {lend && <button type="button" className="cx-pill" onClick={() => lend()}>{L('ui.pages.open')}</button>}
        </Line>
      </Block>
      {admin && !live && (
        <Block>
          <Line name={L('ui.set.takeOff')} about={L('ui.set.takeOffAbout')} danger open={forget} />
        </Block>
      )}
    </>
  )
}

function Computer({ sections, open }: Parts): ReactNode {
  const settings = useStore((s) => s.settings)
  const packaged = useStore((s) => s.packaged)
  const platform = useStore((s) => s.platform)
  const main = useStore((s) => s.defaultWorkspace)
  return (
    <>
      <p className="set-lead">{L('ui.set.computerLead')}</p>
      <Subject id="computer-lent" sections={sections}><Computers open={open} /></Subject>
      <Subject id="connections-servers" sections={sections}>
        <ServersCard />
        <NodeCard />
      </Subject>
      <Subject id="computer-start" sections={sections}>
        <Block title={L('ui.set.theApp')} foot={main ? undefined : L('ui.pages.openingAtLoginIsAnAppSetting')}>
          <Line name={L('ui.pages.openWhenTheComputerStarts')} about={packaged ? L('ui.pages.startsTucanoSoScheduledRoutines') : L('ui.pages.onlyInTheInstalledAppRunning')}>
            <Toggle label={L('ui.pages.openWhenTheComputerStarts')} disabled={!packaged || !main} on={!!settings.openAtLogin && packaged && main} onChange={(openAtLogin) => updateSettings({ openAtLogin })} />
          </Line>
          {/* A Mac's desktop app only: Linux and Windows have no Dock. */}
          {platform === 'mac' && main && !!window.tucano.workspaces && <Switch name={L('ui.pages.menuBarOnly')} about={L('ui.pages.takesTucanoOutOfTheDockThe')} on={!!settings.menuBarOnly} onChange={(menuBarOnly) => updateSettings({ menuBarOnly })} />}
        </Block>
      </Subject>
    </>
  )
}

function Phone({ sections, open }: Parts): ReactNode {
  const telegram = useStore((s) => s.settings.telegram)
  const devices = useStore(youPerson)?.devices ?? 0
  const shows = (id: SettingsSectionId): boolean => sections.some((s) => s.id === id && s.visible)
  const connected = <span className="set-state is-ok">{L('ui.set.connected')}</span>
  return (
    <Block>
      {shows('phone-app') && (windowless() || !!window.tucano.phone) && <Line icon="phone" name={L('ui.set.onTheIphone')} about={L('ui.set.onTheIphoneAbout')} open={() => open('iphone')}>{devices > 0 && connected}</Line>}
      {shows('connections-whatsapp') && <Line icon="bubble" name="WhatsApp" about={L('ui.set.whatsappAbout')} open={() => open('whatsapp')} />}
      {shows('connections-phone') && <Line icon="send" name="Telegram" about={L('ui.set.telegramAbout')} open={() => open('telegram')}>{telegram?.chat && connected}</Line>}
    </Block>
  )
}

function Telegram(): ReactNode {
  const settings = useStore((s) => s.settings)
  const main = useStore((s) => s.defaultWorkspace)
  return (
    <>
      {/* At work, Telegram stays: the person decides, told what leaves the gateway. */}
      {onGateway(settings) && <OutsideGateway what={L('ui.pages.approvalsTheAgentsQuestions')} />}
      {main ? <PhoneCard info={settings.telegram} /> : <WorkspaceTelegramNotice />}
    </>
  )
}

function People({ sections, open }: Parts): ReactNode {
  const activity = sections.some((s) => s.id === 'workspace-activity' && s.visible)
  return (
    <>
      <Subject id="workspace-people" sections={sections}><PeoplePane /></Subject>
      {activity && (
        <Block>
          <Line name={L('ui.settingsStructure.whoChangedWhat')} open={() => open('activity')} />
        </Block>
      )}
    </>
  )
}

function Data({ sections, open }: Parts): ReactNode {
  const shows = (id: SettingsSectionId): boolean => sections.some((s) => s.id === id && s.visible)
  return (
    <>
      <Block>
        {shows('workspace-backups') && <Line icon="archive" name={L('ui.set.fullCopy')} about={windowless() ? L('ui.set.fullCopyIn') : L('ui.set.fullCopyOut')} open={() => open('backup')} />}
        {shows('workspace-team') && <Line icon="users" name={L('ui.settingsStructure.moveTheTeam')} about={L('ui.set.moveTheTeamAbout')} open={() => open('team')} />}
      </Block>
      {shows('workspace-danger') && (
        <Block>
          <Line name={L('ui.settingsStructure.dataAndDeletion')} danger open={() => open('danger')} />
        </Block>
      )}
    </>
  )
}

// ---------- Avançado ----------

function Advanced({ sections, open, admin }: Parts & { admin: boolean }): ReactNode {
  const settings = useStore((s) => s.settings)
  const router = classifierFor(settings, 'routing')
  const intro = settings.onboarding
  return (
    <>
      <p className="set-lead">{L('ui.set.advancedLead')}</p>
      {admin && (
        <Block title={L('ui.set.behindTheReplies')}>
          <Subject id="models-router" sections={sections}>
            {router ? <Line name={L('ui.set.whoPicks')} about={L('ui.set.whoPicksAbout')}>{classifierLabel(router)}</Line> : <ModelLine name={L('ui.set.whoPicks')} about={L('ui.set.whoPicksAbout')} value={settings.routerModel} onChange={(routerModel) => updateSettings({ routerModel })} />}
          </Subject>
          <Subject id="knowledge-memory" sections={sections}>
            <ModelLine name={L('ui.set.whoKeepsMemories')} about={L('ui.set.whoKeepsMemoriesAbout')} value={settings.memoryModel} onChange={(memoryModel) => updateSettings({ memoryModel })} />
            <Line name={L('ui.pages.whatItLearnsAboutYou')}>
              <Pick name={L('ui.pages.whatItLearnsAboutYou')} value={settings.memoryLearning ?? 'approve'} onChange={(memoryLearning) => updateSettings({ memoryLearning })} options={[{ value: 'approve', label: L('ui.set.learnAsk') }, { value: 'auto', label: L('ui.set.learnAuto') }, { value: 'off', label: L('ui.set.learnOff') }]} />
            </Line>
          </Subject>
          <Line name={L('ui.pages.browser')} about={L('ui.set.browserAbout')} open={() => open('browser')} />
          <Line name={L('ui.pages.classifiers')} about={L('ui.set.classifiersAbout')} open={() => open('classifiers')}>{settings.classifiers?.length || ''}</Line>
        </Block>
      )}
      <Subject id="agents-brakes" sections={sections}>
        <Block title={L('ui.set.brakes')}>
          <Line name={L('ui.set.perReply')} about={L('ui.set.perReplyAbout')}>
            <span className="unit-input">
              <NumberInput aria-label={L('ui.set.perReply')} min={1} max={100} value={settings.runBudgetPct ?? RUN_BUDGET_PCT} onChange={(n) => updateSettings({ runBudgetPct: Math.min(100, Math.max(1, Math.round(n))) })} />
              <span className="unit-input__unit" aria-hidden>%</span>
            </span>
          </Line>
          <Line name={L('ui.set.stuckAfter')} about={L('ui.set.stuckAbout')}>
            <span className="unit-input">
              <NumberInput aria-label={L('ui.set.stuckAfter')} min={5} value={settings.runStallMinutes ?? RUN_STALL_MINUTES} onChange={(n) => updateSettings({ runStallMinutes: Math.max(5, Math.round(n)) })} />
              <span className="unit-input__unit" aria-hidden>min</span>
            </span>
          </Line>
          <Line name={L('ui.pages.approvalsExpireAfter')}>
            <Pick name={L('ui.pages.approvalsExpireAfter')} value={String(settings.approvalTtlHours || 24)} onChange={(v) => updateSettings({ approvalTtlHours: Number(v) })} options={[{ value: '1', label: L('ui.pages.n1Hour') }, { value: '24', label: L('ui.pages.n24Hours') }, { value: '168', label: L('ui.pages.n7Days') }]} />
          </Line>
        </Block>
      </Subject>
      <Block title={L('ui.set.otherPrograms')}>
        <Line name={L('ui.set.useFromClaudeCode')} about={L('ui.set.useFromClaudeCodeAbout')} open={() => open('mcp')} />
        {admin && <Line name={L('ui.set.sendTraces')} about="Langfuse, Grafana, Datadog" open={() => open('traces')} />}
      </Block>
      <Subject id="app-intro" sections={sections}>
        <Block>
          {/* What the person already set (the short sidebar, the tour) stays as it was. */}
          <Line name={L('ui.pages.seeTheIntroductionAgain')}>
            <button type="button" className="cx-pill" onClick={() => updateSettings({ onboarding: { ...intro, done: false } })}>{L('ui.set.see')}</button>
          </Line>
          {intro?.checklistHidden && (
            <Line name={L('ui.pages.showTheMissions')}>
              <button type="button" className="cx-pill" onClick={() => updateSettings({ onboarding: { ...intro, done: true, checklistHidden: false } })}>{L('ui.set.show')}</button>
            </Line>
          )}
          {intro?.fresh && !intro.showAll && (
            <Line name={L('ui.pages.showTheWholeSidebar')}>
              <button type="button" className="cx-pill" onClick={() => updateSettings({ onboarding: { ...intro, showAll: true } })}>{L('ui.set.show')}</button>
            </Line>
          )}
        </Block>
      </Subject>
    </>
  )
}

// ---------- the pages behind a line ----------

function Behind({ sub, sections }: { sub: string } & Parts): ReactNode {
  const settings = useStore((s) => s.settings)
  switch (sub) {
    case 'skin':
      return <Subject id="app-skin" sections={sections}><SkinGrid value={settings.skin ?? DEFAULT_SKIN} onPick={(skin) => updateSettings({ skin })} /></Subject>
    case 'sidebar':
      return <Subject id="app-sidebar" sections={sections}><p className="set-lead">{L('ui.pages.whatShowsInTheSidebarUnticked')}</p><SidebarParts /></Subject>
    case 'voice':
      return <Subject id="app-dictation" sections={sections}><VoiceCard /></Subject>
    case 'context':
      return (
        <Subject id="you-context" sections={sections}>
          <p className="set-lead">{L('ui.set.contextLead')}</p>
          <textarea className="set-text" aria-label={L('ui.set.whatTheyNeedToKnow')} placeholder={L('ui.set.contextExample')} value={settings.context} onChange={(e) => updateSettings({ context: e.target.value })} />
        </Subject>
      )
    case 'rules':
      return (
        <Subject id="agents-rules" sections={sections}>
          <p className="set-lead">{L('ui.set.rulesLead')}</p>
          <div className="set-box set-box--rules">
            <ActionRulesList rules={settings.actionRules ?? {}} fallback={(k) => actionMode(k, { globalLevel: settings.autonomy })} onChange={(actionRules) => updateSettings({ actionRules })} />
          </div>
        </Subject>
      )
    case 'harnesses':
      return (
        <Subject id="models-runtimes" sections={sections}>
          <Card title={L('ui.set.yourAis')} lead={L('ui.pages.useYourEndpointWithoutInstalling')} action={<button type="button" className="btn btn--ghost btn--sm" onClick={refreshEngines}>{L('ui.pages.checkAgain')}</button>}>
            <HarnessList />
          </Card>
        </Subject>
      )
    case 'accounts':
      return <Subject id="models-accounts" sections={sections}><Card title={L('ui.pages.accounts')} lead={L('ui.pages.moreThanOneClaudeCodeCodex')}><AccountsCard /></Card></Subject>
    case 'each':
      return <Subject id="models-agents" sections={sections}><AgentModelsPanel /></Subject>
    case 'browser':
      return <Subject id="agents-browser" sections={sections}><BrowserClickCard /></Subject>
    case 'classifiers':
      return (
        <Subject id="models-classifiers" sections={sections}>
          <Card title={L('ui.pages.classifiers')} lead={L('ui.pages.modelsThatAnswerClosedQuestions')}><ClassifiersCard /></Card>
          <Card title={L('ui.pages.classifierUses')} lead={L('ui.pages.whichJobEachClassifierDoes')}><ClassifierUsesCard /></Card>
        </Subject>
      )
    case 'mcp':
      return <Subject id="harnesses-keys" sections={sections}><HarnessesPane /></Subject>
    case 'traces':
      return <Subject id="connections-traces" sections={sections}><TracesPane /></Subject>
    case 'activity':
      return <Subject id="workspace-activity" sections={sections}><ActivityPane /></Subject>
    case 'iphone':
      return <Subject id="phone-app" sections={sections}>{windowless() ? <PairPhoneCard /> : <HomePhoneCard />}</Subject>
    case 'telegram':
      return <Subject id="connections-phone" sections={sections}><Telegram /></Subject>
    case 'whatsapp':
      return <Subject id="connections-whatsapp" sections={sections}><WhatsAppPane /></Subject>
    case 'backup':
      return <Subject id="workspace-backups" sections={sections}><BackupCard /></Subject>
    case 'team':
      return <Subject id="workspace-team" sections={sections}><TeamCard /></Subject>
    case 'danger':
      return <Subject id="workspace-danger" sections={sections}><WorkspaceDangerArea /></Subject>
  }
  return null
}
