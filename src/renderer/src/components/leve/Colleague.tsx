// A team member's card in Leve: what they do (in their own instructions' words), the way you like
// it (what they noted), when they work (their routines), what they know (their skills) and what they
// use. Beside it, the two lists the Tucano guarantees: what they always ask you first and what they
// do alone (whole kinds of action, from how much they do on their own plus each "sempre permitir"),
// and how the month went, and which harness and model it runs on (an admin changes them there). No tool lists.
// With a team (more than one person), the card also says where the colleague is (their area), who looks
// after them, and whose ok each kind of action waits for (team/KeeperCards.tsx), in place of the two lists.
// With more people here the colleague's browser is one per person and one for the company: its row says so.
import { useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { autonomyChosen, storedAutonomy } from '../../../../shared/onboarding'
import { ENGINES, customModel, modelInfo, type EngineId } from '../../../../shared/types'
import { amAdmin, browserProfiles, navigate, openDm, patchAgent, setAgentModels, teamMode, useStore, type View } from '../../store'
import { DelegationSettings } from '../DelegationSettings'
import { AutonomyPick } from '../AutonomyPick'
import { usableEngines, useEngineModels } from '../Harness'
import { message as errorText } from '../Invite'
import { toolWords } from '../Conversation'
import { scheduleWords } from '../routines-view'
import { AgentAvatar, Icon } from '../ui'
import { useDone } from './hooks'
import { dayStart, firstLine, rulesOf } from './leve-data'
import { Back } from './Leve'
import { startWithTuca } from './Home'
import { KeeperCard, OkRulesCard } from './team/KeeperCards'
import { guardOf } from '../../../../shared/actions'
import { computerOfRule, kindOfRule } from '../../../../shared/always'
import { whereLine } from './team/org-data'
import { isStudying, SpecialtyCard, SpecializeSheet } from './Specialist'

export function Colleague({ id, from }: { id: string; from?: string }): ReactNode {
  const agent = useStore((s) => s.agents.find((a) => a.id === id))
  const connectors = useStore((s) => s.connectors)
  const routines = useStore((s) => s.routines.filter((r) => r.agentId === id))
  // What this one knows: the skills made for it, and the team's own written for everyone. Not the ones linked
  // from a Claude Code or Codex folder for every agent (a developer's tooling, not what this colleague does).
  const skills = useStore((s) => s.skills.filter((k) => k.state === 'active' && (k.agents.includes(id) || (k.agents.length === 0 && !k.source))))
  const notes = useStore((s) => s.memories.filter((m) => m.scope === id && m.state === 'active'))
  const settingsLevel = useStore((s) => s.settings.autonomy)
  const settings = useStore((s) => s.settings)
  const globalRules = useStore((s) => s.settings.actionRules)
  const admin = useStore(amAdmin)
  // With a team: the way back is the whole team, and the card says who looks after this one.
  const team = useStore(teamMode)
  const everyone = useStore((s) => s.agents)
  // With more people here, each has their own browser of this colleague, and the company has one.
  const profiles = useStore(browserProfiles)
  // Opened from their conversation: the way back is that conversation.
  const cameFrom = useStore((s) => (from && s.conversations.some((c) => c.id === from) ? from : undefined))
  const back: { to: View; label: string } = cameFrom
    ? { to: { kind: 'conversation', id: cameFrom }, label: L('ui.leve.colleague.conversation') }
    : team
      ? { to: { kind: 'time' }, label: L('ui.leve.colleague.wholeTeam') }
      : { to: { kind: 'home' }, label: L('ui.leve.colleague.home') }
  const asked = useStore((s) => s.approvals.filter((a) => a.agentId === id))
  const { done } = useDone(31)
  const [whole, setWhole] = useState(false)
  const [rules, setRules] = useState(false)
  const [specializing, setSpecializing] = useState(false)
  const studied = new Set((agent?.specialty?.topics ?? []).flatMap((t) => (t.skillId ? [t.skillId] : [])))
  if (!agent)
    return (
      <div className="lv-page lv-narrow">
        <Back to={back.to} label={back.label} />
        <p className="lv-calm">{L('ui.leve.colleague.thisOneIsNoLongerOnTheTeam')}</p>
      </div>
    )
  const level = autonomyChosen(agent.autonomy, settingsLevel)
  // The rules for a kind of action over the level: the colleague's own, else the Tucano's (when it follows its level).
  const kindRules = { ...(agent.autonomy ? {} : globalRules), ...agent.actionRules }
  const { asks, alone, never } = rulesOf(level, guardOf(agent, settings), kindRules)
  const always = agent.autoApprove ?? []
  const allowed = (rule: string): string => {
    const [cid, ...rest] = rule.split(':')
    const name = connectors.find((c) => c.id === cid)?.name ?? computerOfRule(cid ?? '')
    const what = kindOfRule(rest.join(':')) ?? toolWords(rest.join(':'))
    return name ? `${what} · ${name}` : what
  }
  const paragraphs = agent.instructions.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
  const does = whole ? agent.instructions.trim() : (paragraphs[0] ?? '')
  const uses: { name: string; how: string; note?: string; to?: View }[] = [
    ...connectors.flatMap((c) => {
      const g = agent.grants[c.id] ?? 'none'
      return g === 'none' ? [] : [{ name: c.name, how: g === 'read_write' ? L('ui.leve.colleague.readsAndWrites') : L('ui.leve.colleague.onlyReads') }]
    }),
    ...(agent.web !== false ? [{ name: L('ui.leve.colleague.web'), how: L('ui.leve.colleague.searchesAndReadsPages') }] : []),
    ...(agent.browser
      ? [
          {
            name: L('ui.leve.colleague.browser'),
            how: L('ui.leve.colleague.opensSitesAndClicks'),
            // Where the reader signed in through it is theirs to see and close: the row leads there.
            ...(profiles ? { note: L('ui.leve.colleague.whereYouSignInStaysOnlyFor'), to: { kind: 'vault', tab: 'sessions' } as const } : {})
          }
        ]
      : []),
    ...(agent.computer ? [{ name: L('ui.leve.colleague.computer'), how: L('ui.leve.colleague.runsPrograms') }] : [])
  ]
  const month = new Date(dayStart(Date.now())).setDate(1)
  const mine = done.filter((d) => d.agentId === id && d.at >= month && !d.failed)
  const neededMonth = asked.filter((a) => a.createdAt >= month).length
  const she = agent.name
  // Under the name: what they do and, with a team, their area ("Financeiro, lidera a área").
  const lead = team ? whereLine(everyone, agent) : agent.role
  // What was allowed for good from a card ("sempre permitir"), each with the way to ask again.
  const allowedRows = always.map((rule) => (
    <li key={rule}>
      {allowed(rule)} · <span className="lv-rule__note">{team ? L('ui.leve.colleague.allowedForGood') : L('ui.leve.colleague.youAllowedIt')}</span>
      {admin && (
        <>
          {' '}
          <button className="lv-link" onClick={() => patchAgent(agent.id, { autoApprove: always.filter((r) => r !== rule) })}>
            {L('ui.leve.colleague.askAgain')}
          </button>
        </>
      )}
    </li>
  ))
  return (
    <div className="lv-cornered">
    <Back to={back.to} label={back.label} />
    <div className={`lv-page lv-colleague ${team ? 'lvt-colleague' : ''}`}>
      <header className="lv-who">
        <AgentAvatar agent={agent} size={64} still />
        <div className="grow">
          <h1 className="lv-title">{agent.name}</h1>
          {lead && <p className="lv-lead">{lead}</p>}
        </div>
        {/* Never studied: "Especializar" beside the way to ask. Studying, they answer no one: the way in is the study. */}
        {admin && !agent.specialty && (
          <button className="lv-btn" onClick={() => setSpecializing(true)}>
            {L('ui.specialty.specialize')}
          </button>
        )}
        {isStudying(agent) ? (
          <button className="lv-btn lv-btn--go" onClick={() => navigate({ kind: 'agent', id: agent.id, study: true })}>
            {L('ui.specialty.watchItStudy')}
          </button>
        ) : (
          <button className="lv-btn lv-btn--go" onClick={() => void openDm(agent.id)}>
            {L('ui.leve.colleague.askSheSomething', { she })}
          </button>
        )}
      </header>
      {specializing && <SpecializeSheet agent={agent} onClose={() => setSpecializing(false)} />}

      <div className="lv-colleague__cols">
        <div className="lv-colleague__main">
          <section className="lv-sec">
            <span className="lv-kicker">{L('ui.leve.colleague.whatItDoes')}</span>
            {does ? (
              <p className={`lv-colleague__does ${whole ? 'is-whole' : ''}`}>{does}</p>
            ) : (
              <p className="lv-calm">{L('ui.leve.colleague.noDescriptionYet')}</p>
            )}
            <div className="lv-row-actions">
              {paragraphs.length > 1 && (
                <button className="lv-link" onClick={() => setWhole(!whole)}>
                  {whole ? L('ui.leve.colleague.showLess') : L('ui.leve.colleague.seeAll')}
                </button>
              )}
              <button className="lv-btn lv-btn--small" onClick={() => void startWithTuca(L('ui.leve.colleague.iWantToChangeHowSheWorks', { she }))}>
                {L('ui.leve.colleague.changeHowItWorks')}
              </button>
            </div>
          </section>

          <SpecialtyCard agent={agent} />

          {notes.length > 0 && (
            <Group roomy title={L('ui.leve.colleague.wayYouLikeIt')} foot={L('ui.leve.colleague.theseArePreferencesSheTries', { she })}>
              {notes.map((m) => (
                <div key={m.id} className="lv-grow-row">
                  <span className="grow">{m.text}</span>
                </div>
              ))}
            </Group>
          )}

          <Group title={L('ui.leve.colleague.whenItWorks')} empty={L('ui.leve.colleague.whenYouAskForSheToDoSomething', { she })}>
            {routines.map((r) => (
              <button key={r.id} className="lv-grow-row" onClick={() => navigate({ kind: 'rotina', id: r.id })}>
                <span className="grow">{firstLine(r.prompt, 90) || r.name}</span>
                <span className="lv-grow-row__side">{r.enabled ? (r.trigger ? L('ui.leve.colleague.whenSomethingArrives') : scheduleWords(r.schedule)) : L('ui.leve.colleague.paused')}</span>
                <Icon name="chevron" size={15} />
              </button>
            ))}
          </Group>

          <Group title={L('ui.leve.colleague.whatItKnowsHowToDo')} empty={L('ui.leve.colleague.whenItLearnsYourWayOfDoing')}>
            {/* What it studied is on its specialty's card, once. */}
            {skills.filter((k) => !studied.has(k.id)).map((k) => (
              <div key={k.id} className="lv-grow-row">
                <span className="grow">{k.name.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase())}</span>
                {k.description && <span className="lv-grow-row__side lv-grow-row__clip">{k.description}</span>}
              </div>
            ))}
          </Group>

          <Group title={L('ui.leve.colleague.whatItUses')} empty={L('ui.leve.colleague.onlyWhatYouSendInTheConversation')}>
            {uses.map((u) => (
              <button key={u.name} className="lv-grow-row" onClick={() => navigate(u.to ?? { kind: 'connectors' })}>
                <span className={`grow ${u.note ? 'lv-grow-row__text' : ''}`}>
                  {u.name}
                  {u.note && <small>{u.note}</small>}
                </span>
                <span className="lv-grow-row__side">{u.how}</span>
                <Icon name="chevron" size={15} />
              </button>
            ))}
          </Group>
        </div>

        <aside className="lv-colleague__side">
          {team ? (
            <>
              <KeeperCard agent={agent} />
              <OkRulesCard agent={agent} />
              {always.length > 0 && (
                <section className="lv-rule lv-rule--alone">
                  <h2>{L('ui.leve.colleague.doesWithoutAsking')}</h2>
                  <ul>{allowedRows}</ul>
                </section>
              )}
              <p className="lv-colleague__foot">{L('ui.leve.colleague.whoeverAskedAlwaysFollows')}</p>
            </>
          ) : (
          <>
          <section className="lv-rule lv-rule--asks">
            <h2>{L('ui.leve.colleague.alwaysAsksYou')}</h2>
            <ul>
              {asks.map((a) => (
                <li key={a}>{a}</li>
              ))}
              {never.map((a) => (
                <li key={a} className="lv-rule__never">
                  {a}
                </li>
              ))}
            </ul>
          </section>
          <section className="lv-rule lv-rule--alone">
            <h2>{L('ui.leve.colleague.doesWithoutAsking')}</h2>
            <ul>
              {alone.map((a) => (
                <li key={a}>{a}</li>
              ))}
              {allowedRows}
            </ul>
            {admin && (
              <button className="lv-btn lv-btn--small lv-btn--white" aria-expanded={rules} onClick={() => setRules(!rules)}>
                {L('ui.leve.colleague.changeTheRules')}
              </button>
            )}
            {rules && admin && (
              <div className="lv-rule__pick">
                <AutonomyPick name={she} value={level} guard={guardOf(agent, settings)} compact onPick={(l) => patchAgent(agent.id, { autonomy: storedAutonomy(l, settingsLevel) })} />
              </div>
            )}
            <p className="lv-rule__foot">{L('ui.leve.colleague.tucanoGuaranteesTheseTwo', { she })}</p>
          </section>
          </>
          )}
          <section className="lv-rule lv-rule--month">
            <h2>{L('ui.leve.colleague.thisMonth')}</h2>
            <p>
              {mine.length === 0
                ? L('ui.leve.colleague.nothingFinishedYetThisMonth')
                : team
                  ? L('ui.leve.colleague.didMinecountThingsNeeded', { mineCount: mine.length, neededMonth })
                  : L('ui.leve.colleague.didMinecountThingsNeeded2', { mineCount: mine.length, neededMonth })}
            </p>
            <button className="lv-link lv-link--under" onClick={() => navigate({ kind: 'feito', agent: id })}>
              {L('ui.leve.colleague.seeEverythingItDid')}
            </button>
          </section>
          {admin && !agent.deleted && (
            <div className="lv-card">
              <DelegationSettings agent={agent} onChange={(delegationLimits) => patchAgent(agent.id, { delegationLimits })} />
            </div>
          )}
          <BrainRow agentId={agent.id} modelId={agent.modelId} name={she} admin={admin} />
        </aside>
      </div>
    </div>
    </div>
  )
}

// Which harness and model this colleague runs on. For an admin, "Trocar" opens the choice the Leve way: the
// programs ready on this computer as chips, then that program's models as a list (name and one line), a tap
// on one saves it. Same lists as Completo's picker and the same call as its agent models panel.
function BrainRow({ agentId, modelId, name, admin }: { agentId: string; modelId: string; name: string; admin: boolean }): ReactNode {
  const usable = useStore((s) => usableEngines(s.settings))
  const m = modelInfo(modelId)
  const [open, setOpen] = useState(false)
  const [engine, setEngine] = useState<EngineId | undefined>(m?.engine)
  const [find, setFind] = useState('')
  const [typing, setTyping] = useState(false)
  const [custom, setCustom] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const shown = engine && usable.includes(engine) ? engine : usable[0]
  const { options, loading } = useEngineModels(open ? shown : undefined)
  const q = find.trim().toLocaleLowerCase()
  const list = q ? options.filter((o) => `${o.label} ${o.hint ?? ''}`.toLocaleLowerCase().includes(q)) : options
  const close = (): void => {
    setOpen(false)
    setFind('')
    setTyping(false)
    setError('')
  }
  const use = async (value: string): Promise<void> => {
    if (busy || !modelInfo(value)?.id) return
    if (value === modelId) return close()
    setBusy(value)
    setError('')
    try {
      await setAgentModels([agentId], value)
      close()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy('')
    }
  }
  return (
    <section className="lv-rule lv-brain">
      <h2>{L('ui.leve.colleague.intelligence')}</h2>
      {!open && (
        <div className="lv-brain__now">
          <span className="lv-brain__text">
            <b>{m?.label ?? L('ui.leve.colleague.noModel')}</b>
            <span>{m ? ENGINES[m.engine].label : L('ui.leve.colleague.pickOneToStart')}</span>
          </span>
          {admin && (
            <button className="lv-btn lv-btn--small lv-btn--white" onClick={() => { setEngine(m?.engine); setOpen(true) }}>
              {L('ui.leve.colleague.change')}
            </button>
          )}
        </div>
      )}
      {open && (
        <div className="lv-brain__pick">
          {usable.length > 1 && (
            <div className="lv-chips" role="radiogroup" aria-label={L('ui.leve.colleague.program')}>
              {usable.map((e) => (
                <button key={e} role="radio" aria-checked={e === shown} className={`lv-chip ${e === shown ? 'is-on' : ''}`} onClick={() => { setEngine(e); setFind(''); setTyping(false) }}>
                  {ENGINES[e].label}
                </button>
              ))}
            </div>
          )}
          {!shown && <p className="lv-muted lv-small">{L('ui.leve.colleague.noAiProgramReadyOnThisComputer')}</p>}
          {shown && options.length > 8 && (
            <input className="lv-brain__find" value={find} placeholder={L('ui.leve.colleague.findAModel')} spellCheck={false} onChange={(e) => setFind(e.target.value)} />
          )}
          {shown && (
            <div className="lv-brain__list" role="radiogroup" aria-label={L('ui.leve.colleague.model')}>
              {loading && <p className="lv-muted lv-small">{L('ui.leve.colleague.fetchingTheModels')}</p>}
              {list.map((o) => {
                const on = o.value === modelId
                return (
                  <button key={o.value} role="radio" aria-checked={on} className={`lv-brain__opt ${on ? 'is-on' : ''}`} disabled={!!busy} onClick={() => void use(o.value)}>
                    <span className="lv-brain__text">
                      <b>{o.label}</b>
                      {o.hint && <span>{o.hint}</span>}
                    </span>
                    {busy === o.value ? <span className="lv-muted lv-small">{L('ui.leve.colleague.switching')}</span> : on && <Icon name="check" size={16} />}
                  </button>
                )
              })}
              {!typing ? (
                <button className="lv-brain__opt lv-brain__opt--other" onClick={() => setTyping(true)}>
                  <span className="lv-brain__text">
                    <b>{L('ui.leve.colleague.otherModel')}</b>
                  </span>
                </button>
              ) : (
                <form className="lv-brain__custom" onSubmit={(e) => { e.preventDefault(); if (custom.trim()) void use(customModel(shown, custom)) }}>
                  <input autoFocus value={custom} spellCheck={false} placeholder={L('ui.leve.colleague.exactModelName')} onChange={(e) => setCustom(e.target.value)} />
                  <button className="lv-btn lv-btn--go lv-btn--small" disabled={!custom.trim() || !!busy}>
                    {L('ui.leve.colleague.use')}
                  </button>
                </form>
              )}
            </div>
          )}
          {shown && m && shown !== m.engine && <p className="lv-muted lv-small">{L('ui.leve.colleague.switchingProgramsNameUses', { name })}</p>}
          {error && <p className="lv-brain__error lv-small">{error}</p>}
          <button className="lv-link lv-brain__close" onClick={close}>
            {L('ui.leve.colleague.notNow')}
          </button>
        </div>
      )}
    </section>
  )
}

function Group({ title, foot, empty, roomy, children }: { title: string; foot?: string; empty?: string; roomy?: boolean; children: ReactNode[] }): ReactNode {
  return (
    <section className={`lv-card lv-group ${roomy ? 'is-roomy' : ''}`}>
      <h2 className="lv-group__title">{title}</h2>
      {children.length ? children : <p className="lv-group__empty">{empty}</p>}
      {foot && <p className="lv-group__foot">{foot}</p>}
    </section>
  )
}
