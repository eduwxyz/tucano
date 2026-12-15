// Todo o time, in Leve with a team: every colleague by area. An area is the engine's sector (a colleague
// with others answering to them): its name, what it solves, who leads it, and a row per colleague saying what
// they do, who looks after them and what they are doing now. Whoever looks after the Tucano makes a new area
// out of the colleagues that are in none.
import { useMemo, useState, type ReactNode } from 'react'
import { L } from '../../../../../shared/lang'
import { requesterDecides } from '../../../../../shared/actions'
import { channelsOf } from '../../../../../shared/org'
import { isTeam, type Agent } from '../../../../../shared/types'
import { agentNow } from '../../../agent-card'
import { amAdmin, canDecide, chatWith, navigate, personName, saveAgent, useStore, type State } from '../../../store'
import { AgentAvatar, Icon, ownColor } from '../../ui'
import { message as errorText } from '../../Invite'
import { clock, dayStart, firstLine } from '../leve-data'
import { useNow } from '../hooks'
import { leveWhat } from '../what'
import { Pick, PersonFace, Sheet, firstName } from './bits'
import { studyingWords } from '../Specialist'
import { areaCandidates, keeperOf, newAreaPatches, newAreaReady, orgLead, orgOf, searchOrg } from './org-data'

type Doing = { text: string; kind: 'busy' | 'wait' | 'free' }

// What a colleague is doing now, in a line (as "O time agora" on the first page says it), and whose turn it
// is when they wait: mine, or the person's whose ok or answer it is.
function doingOf(s: State, a: Agent, all: State['messages'][string], now: number): Doing {
  // Studying (src/core/specialty.ts): at work, on its study, and answering no one meanwhile.
  if (a.specialty?.state === 'studying') return { text: studyingWords(a.specialty), kind: 'busy' }
  const n = agentNow(a, all)
  const first = (id: string): string => firstName(personName(s, id))
  if (n.kind === 'working') {
    // What it's on, in the words it was asked: the last thing a person said there before it began.
    const asked = (s.messages[n.conversationId] ?? []).findLast((m) => m.author.kind === 'person' && m.at <= n.since)
    if (!asked) return { text: L('ui.leve.team.team.workingNow'), kind: 'busy' }
    const what = firstLine(asked.text, 60)
    const who = asked.author.kind === 'person' && asked.author.id && asked.author.id !== s.you ? first(asked.author.id) : ''
    return { text: who ? L('ui.leve.team.team.doingWhatForWho', { what, who }) : L('ui.leve.team.team.doingWhat', { what }), kind: 'busy' }
  }
  if (n.kind === 'waiting') {
    if (n.on === 'input') {
      if (!n.askedTo) return { text: L('ui.leve.team.team.waitingForAnAnswer'), kind: 'wait' }
      return { text: n.askedTo === s.you ? L('ui.leve.team.team.waitingForYourAnswer') : L('ui.leve.team.team.waitingForFirstToAnswer', { first: first(n.askedTo) }), kind: 'wait' }
    }
    const pending = s.approvals.findLast((p) => p.agentId === a.id && p.state === 'pending')
    if (pending && canDecide(s, pending)) return { text: L('ui.leve.team.team.waitingForYouLevewhat', { leveWhat: leveWhat(pending) }), kind: 'wait' }
    const who = pending?.requestedBy && requesterDecides(a, pending) ? pending.requestedBy : keeperOf(a, s.people)
    if (!who) return { text: L('ui.leve.team.team.waitingForAnOk'), kind: 'wait' }
    return { text: who === s.you ? L('ui.leve.team.team.waitingForYourOk') : L('ui.leve.team.team.waitingForFirstSOk', { first: first(who) }), kind: 'wait' }
  }
  if (n.kind === 'limit') return { text: L('ui.leve.team.team.atTheMonthlyLimit'), kind: 'wait' }
  const next = s.routines.filter((r) => r.agentId === a.id && r.enabled && r.nextAt).sort((x, y) => x.nextAt! - y.nextAt!)[0]
  if (next?.nextAt) return { text: dayStart(next.nextAt) === dayStart(now) ? L('ui.leve.team.team.nameAtClock', { name: next.name, clock: clock(next.nextAt) }) : L('ui.leve.team.team.nextName', { name: next.name }), kind: 'free' }
  return { text: L('ui.leve.team.team.free'), kind: 'free' }
}

export function TeamPage(): ReactNode {
  const state = useStore((s) => s)
  const admin = amAdmin(state)
  const now = useNow()
  const [q, setQ] = useState('')
  const [making, setMaking] = useState(false)
  const all = useMemo(() => Object.values(state.messages).flat(), [state.messages])
  const org = useMemo(() => orgOf(state.agents), [state.agents])
  const found = searchOrg(org, q)
  const asking = !!q.trim()
  const none = asking && found.areas.length === 0 && found.loose.length === 0
  const row = (a: Agent): ReactNode => {
    const doing = doingOf(state, a, all, now)
    const keeper = keeperOf(a, state.people)
    return (
      <button key={a.id} type="button" role="listitem" className="lvt-mate" onClick={() => chatWith(a.id)}>
        <AgentAvatar agent={a} size={36} still />
        <span className="lvt-mate__who">
          <strong>{a.name}</strong>
          {a.role && <span>{a.role}</span>}
        </span>
        <span className={`lvt-mate__now is-${doing.kind}`}>{doing.text}</span>
        {keeper && (
          <span className="lvt-mate__keeper">
            {L('ui.leve.team.team.lookedAfterBy')}
            <PersonFace id={keeper} size={22} />
            <strong>{firstName(personName(state, keeper))}</strong>
          </span>
        )}
        <Icon name="chevron" size={14} />
      </button>
    )
  }
  return (
    <div className="lv-page lvt-org">
      <header className="lvt-org__head">
        <div className="lvt-org__title">
          <h1 className="lv-title">{L('ui.leve.team.team.wholeTeam')}</h1>
          <p className="lv-lead">{orgLead(org.count, org.areas.length)}</p>
        </div>
        {admin && (
          <button type="button" className="lv-btn" onClick={() => setMaking(true)}>
            {L('ui.leve.team.team.newArea')}
          </button>
        )}
        <button type="button" className="lv-btn lv-btn--go" onClick={() => navigate({ kind: 'new-agent' })}>
          <Icon name="plus" size={16} /> {L('ui.leve.team.team.someoneNew')}
        </button>
      </header>

      <label className="lvt-search lvt-org__search">
        <Icon name="search" size={17} />
        <span className="sr-only">{L('ui.leve.team.team.lookForAColleague')}</span>
        <input type="text" value={q} placeholder={L('ui.leve.team.team.searchByNameByWhatTheyDo')} onChange={(e) => setQ(e.target.value)} />
      </label>

      {found.areas.map((a) => (
        <section key={a.head.id} className="lv-card lvt-area" aria-label={a.name}>
          <div className="lvt-area__head">
            <span className={`lvt-area__bar c-${a.head.color}`} style={ownColor(a.head)} aria-hidden />
            <div className="lvt-area__text">
              <h2>{a.name}</h2>
              {a.solves && <span>{a.solves}</span>}
            </div>
            <span className="lvt-area__lead">
              {L('ui.leve.team.team.ledBy')} <strong>{a.head.name}</strong>
            </span>
          </div>
          <div role="list">{a.team.map(row)}</div>
        </section>
      ))}

      {none && <p className="lvt-org__none">{L('ui.leve.team.team.noOneOnTheTeamByThatName')}</p>}

      {!(asking && found.loose.length === 0) && (
        <section className="lvt-area lvt-area--loose" aria-label={L('ui.leve.team.team.colleaguesInNoArea')}>
          <div className="lvt-area__loose">
            <h2>{L('ui.leve.team.team.colleaguesInNoArea')}</h2>
            <span>
              {found.loose.length === 0
                ? org.count === 0
                  ? L('ui.leve.team.team.setUpSomeoneNewToStartThe')
                  : L('ui.leve.team.team.everyoneOnTheTeamIsInAnArea')
                : admin
                  ? L('ui.leve.team.team.makeAnAreaToBringTogether')
                  : L('ui.leve.team.team.whoeverLooksAfterTucanoCan')}
            </span>
          </div>
          {found.loose.length > 0 && <div role="list">{found.loose.map(row)}</div>}
        </section>
      )}

      <p className="lvt-org__foot">
        {L('ui.leve.team.team.areaIsAMapNotAFenceAColleague')}
      </p>

      {making && admin && <NewArea onClose={() => setMaking(false)} />}
    </div>
  )
}

// A new area: its name, what it solves, who leads it and who else is in it. In the engine that is the others
// answering to whoever leads, so it takes at least two colleagues that are in no area yet.
function NewArea({ onClose }: { onClose: () => void }): ReactNode {
  const agents = useStore((s) => s.agents)
  const conversations = useStore((s) => s.conversations)
  // Who was free when the sheet opened: saving moves them into the area one by one, and the list must not shrink under the person.
  const [free] = useState(() => areaCandidates(orgOf(agents)).filter(isTeam))
  const [name, setName] = useState('')
  const [solves, setSolves] = useState('')
  const [head, setHead] = useState('')
  const [others, setOthers] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const area = { name, solves, head, others: others.filter((id) => id !== head) }
  const ready = newAreaReady(area)
  const lead = free.find((a) => a.id === head)
  const save = (): void => {
    if (!ready || busy) return
    setBusy(true)
    setError('')
    void (async () => {
      try {
        // One colleague at a time, each as it is now with only what the area changes.
        for (const { id, patch } of newAreaPatches(area)) {
          const agent = agents.find((a) => a.id === id)
          if (agent) await saveAgent({ ...agent, ...patch }, channelsOf(conversations, id).map((c) => c.id))
        }
        onClose()
      } catch (e) {
        setError(errorText(e))
        setBusy(false)
      }
    })()
  }
  if (free.length < 2)
    return (
      <Sheet title={L('ui.leve.team.team.newArea')} lead={L('ui.leve.team.team.areaBringsTogetherAtLeast')} onClose={onClose}>
        <p className="lvt-sheet__hint">
          {free.length === 0 ? L('ui.leve.team.team.rightNowEveryoneOnTheTeam') : L('ui.leve.team.team.rightNowOnlyOneColleague')}
        </p>
        <div className="lv-sheet__actions">
          <button type="button" className="lv-btn lv-btn--tall" onClick={onClose}>
            {L('ui.leve.team.team.notNow')}
          </button>
          <button type="button" className="lv-btn lv-btn--go lv-btn--tall" onClick={() => (onClose(), navigate({ kind: 'new-agent' }))}>
            {L('ui.leve.team.team.someoneNew')}
          </button>
        </div>
      </Sheet>
    )
  return (
    <Sheet title={L('ui.leve.team.team.newArea')} lead={L('ui.leve.team.team.bringsTogetherColleagues')} onClose={onClose} wide form={save}>
      <label className="lv-field">
        <span>{L('ui.leve.team.team.name')}</span>
        <input autoFocus value={name} maxLength={40} placeholder={L('ui.leve.team.team.eGFinance')} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="lv-field">
        <span>{L('ui.leve.team.team.whatItSolves')}</span>
        <input value={solves} maxLength={200} placeholder={L('ui.leve.team.team.eGBillsCollectionsAndInvoices')} onChange={(e) => setSolves(e.target.value)} />
      </label>
      <div className="lvt-group">
        <span className="lvt-group__label">{L('ui.leve.team.team.whoLeads')}</span>
        <div className="lvt-picks" role="radiogroup" aria-label={L('ui.leve.team.team.whoLeads')}>
          {free.map((a) => (
            <button key={a.id} type="button" role="radio" aria-checked={head === a.id} className={`lvt-pick ${head === a.id ? 'is-on' : ''}`} onClick={() => setHead(a.id)}>
              <AgentAvatar agent={a} size={22} still /> {a.name}
            </button>
          ))}
        </div>
      </div>
      <div className="lvt-group">
        <span className="lvt-group__label">{L('ui.leve.team.team.whoElseIsInIt')}</span>
        <div className="lvt-picks">
          {free
            .filter((a) => a.id !== head)
            .map((a) => (
              <Pick key={a.id} on={others.includes(a.id)} onChange={(on) => setOthers(on ? [...others, a.id] : others.filter((x) => x !== a.id))}>
                <AgentAvatar agent={a} size={22} still /> {a.name}
              </Pick>
            ))}
        </div>
      </div>
      <p className="lvt-sheet__hint">
        {lead
          ? L('ui.leve.team.team.pickAtLeastOneMoreColleague', { name: lead.name })
          : L('ui.leve.team.team.pickWhoLeadsAndAtLeastOne')}
      </p>
      {error && <p className="lv-field__bad">{error}</p>}
      <div className="lv-sheet__actions">
        <button type="button" className="lv-btn lv-btn--tall" onClick={onClose}>
          {L('ui.leve.team.team.notNow')}
        </button>
        <button type="submit" className="lv-btn lv-btn--go lv-btn--tall" disabled={!ready || busy}>
          {L('ui.leve.team.team.makeTheArea')}
        </button>
      </div>
    </Sheet>
  )
}
