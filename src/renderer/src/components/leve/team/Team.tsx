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
import { amAdmin, canDecide, navigate, personName, saveAgent, useStore, type State } from '../../../store'
import { AgentAvatar, Icon, ownColor } from '../../ui'
import { message as errorText } from '../../Invite'
import { clock, dayStart, firstLine } from '../leve-data'
import { useNow } from '../hooks'
import { leveWhat } from '../what'
import { Pick, PersonFace, Sheet, firstName } from './bits'
import { areaCandidates, keeperOf, newAreaPatches, newAreaReady, orgLead, orgOf, searchOrg } from './org-data'

type Doing = { text: string; kind: 'busy' | 'wait' | 'free' }

// What a colleague is doing now, in a line (as "O time agora" on the first page says it), and whose turn it
// is when they wait: mine, or the person's whose ok or answer it is.
function doingOf(s: State, a: Agent, all: State['messages'][string], now: number): Doing {
  const n = agentNow(a, all)
  const first = (id: string): string => firstName(personName(s, id))
  if (n.kind === 'working') {
    // What it's on, in the words it was asked: the last thing a person said there before it began.
    const asked = (s.messages[n.conversationId] ?? []).findLast((m) => m.author.kind === 'person' && m.at <= n.since)
    if (!asked) return { text: L('Trabalhando agora', 'Working now'), kind: 'busy' }
    const what = firstLine(asked.text, 60)
    const who = asked.author.kind === 'person' && asked.author.id && asked.author.id !== s.you ? first(asked.author.id) : ''
    return { text: who ? L(`Fazendo: ${what}, pra ${who}`, `Doing: ${what}, for ${who}`) : L(`Fazendo: ${what}`, `Doing: ${what}`), kind: 'busy' }
  }
  if (n.kind === 'waiting') {
    if (n.on === 'input') {
      if (!n.askedTo) return { text: L('Esperando uma resposta', 'Waiting for an answer'), kind: 'wait' }
      return { text: n.askedTo === s.you ? L('Esperando a sua resposta', 'Waiting for your answer') : L(`Esperando ${first(n.askedTo)} responder`, `Waiting for ${first(n.askedTo)} to answer`), kind: 'wait' }
    }
    const pending = s.approvals.findLast((p) => p.agentId === a.id && p.state === 'pending')
    if (pending && canDecide(s, pending)) return { text: L(`Esperando você: ${leveWhat(pending)}`, `Waiting for you: ${leveWhat(pending)}`), kind: 'wait' }
    const who = pending?.requestedBy && requesterDecides(a, pending) ? pending.requestedBy : keeperOf(a, s.people)
    if (!who) return { text: L('Esperando um ok', 'Waiting for an ok'), kind: 'wait' }
    return { text: who === s.you ? L('Esperando o seu ok', 'Waiting for your ok') : L(`Esperando o ok de ${first(who)}`, `Waiting for ${first(who)}'s ok`), kind: 'wait' }
  }
  if (n.kind === 'limit') return { text: L('No limite do mês', 'At the monthly limit'), kind: 'wait' }
  const next = s.routines.filter((r) => r.agentId === a.id && r.enabled && r.nextAt).sort((x, y) => x.nextAt! - y.nextAt!)[0]
  if (next?.nextAt) return { text: dayStart(next.nextAt) === dayStart(now) ? L(`${next.name}, às ${clock(next.nextAt)}`, `${next.name}, at ${clock(next.nextAt)}`) : L(`Próxima: ${next.name}`, `Next: ${next.name}`), kind: 'free' }
  return { text: L('Livre', 'Free'), kind: 'free' }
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
      <button key={a.id} type="button" role="listitem" className="lvt-mate" onClick={() => navigate({ kind: 'agent', id: a.id })}>
        <AgentAvatar agent={a} size={36} still />
        <span className="lvt-mate__who">
          <strong>{a.name}</strong>
          {a.role && <span>{a.role}</span>}
        </span>
        <span className={`lvt-mate__now is-${doing.kind}`}>{doing.text}</span>
        {keeper && (
          <span className="lvt-mate__keeper">
            {L('quem cuida:', 'looked after by:')}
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
          <h1 className="lv-title">{L('Todo o time', 'The whole team')}</h1>
          <p className="lv-lead">{orgLead(org.count, org.areas.length)}</p>
        </div>
        {admin && (
          <button type="button" className="lv-btn" onClick={() => setMaking(true)}>
            {L('Nova área', 'New area')}
          </button>
        )}
        <button type="button" className="lv-btn lv-btn--go" onClick={() => navigate({ kind: 'new-agent' })}>
          <Icon name="plus" size={16} /> {L('Alguém novo', 'Someone new')}
        </button>
      </header>

      <label className="lvt-search lvt-org__search">
        <Icon name="search" size={17} />
        <span className="sr-only">{L('Procurar um colega', 'Look for a colleague')}</span>
        <input type="text" value={q} placeholder={L('Procure pelo nome, pelo que faz ou pela área', 'Search by name, by what they do or by area')} onChange={(e) => setQ(e.target.value)} />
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
              {L('lidera:', 'led by:')} <strong>{a.head.name}</strong>
            </span>
          </div>
          <div role="list">{a.team.map(row)}</div>
        </section>
      ))}

      {none && <p className="lvt-org__none">{L('Ninguém do time com esse nome. Tente outra palavra, ou monte alguém novo.', 'No one on the team by that name. Try another word, or set up someone new.')}</p>}

      {!(asking && found.loose.length === 0) && (
        <section className="lvt-area lvt-area--loose" aria-label={L('Colegas sem área', 'Colleagues in no area')}>
          <div className="lvt-area__loose">
            <h2>{L('Colegas sem área', 'Colleagues in no area')}</h2>
            <span>
              {found.loose.length === 0
                ? org.count === 0
                  ? L('Monte alguém novo pra começar o time.', 'Set up someone new to start the team.')
                  : L('Todo mundo do time está numa área.', 'Everyone on the team is in an area.')
                : admin
                  ? L('Crie uma área pra juntar quem trabalha no mesmo assunto.', 'Make an area to bring together those who work on the same subject.')
                  : L('Quem cuida do Tucano pode juntar estes colegas numa área.', 'Whoever looks after Tucano can bring these colleagues together in an area.')}
            </span>
          </div>
          {found.loose.length > 0 && <div role="list">{found.loose.map(row)}</div>}
        </section>
      )}

      <p className="lvt-org__foot">
        {L(
          'A área é um mapa, não uma cerca: um colega pode pedir ajuda a outro de qualquer área. Quem cuida de um colega recebe os oks desse colega.',
          'An area is a map, not a fence: a colleague can ask another one in any area for help. Whoever looks after a colleague gets that colleague’s oks.'
        )}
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
      <Sheet title={L('Nova área', 'New area')} lead={L('Uma área junta pelo menos dois colegas que ainda não estão em nenhuma: quem lidera e quem trabalha junto.', 'An area brings together at least two colleagues who are in none yet: the one who leads and those who work alongside.')} onClose={onClose}>
        <p className="lvt-sheet__hint">
          {free.length === 0 ? L('Hoje todo mundo do time já está numa área.', 'Right now everyone on the team is already in an area.') : L('Hoje só tem um colega sem área. Monte alguém novo pra formar uma.', 'Right now only one colleague is in no area. Set up someone new to form one.')}
        </p>
        <div className="lv-sheet__actions">
          <button type="button" className="lv-btn lv-btn--tall" onClick={onClose}>
            {L('Agora não', 'Not now')}
          </button>
          <button type="button" className="lv-btn lv-btn--go lv-btn--tall" onClick={() => (onClose(), navigate({ kind: 'new-agent' }))}>
            {L('Alguém novo', 'Someone new')}
          </button>
        </div>
      </Sheet>
    )
  return (
    <Sheet title={L('Nova área', 'New area')} lead={L('Junta colegas que trabalham no mesmo assunto. Quem lidera recebe o que chega pra área e passa pra quem faz.', 'Brings together colleagues who work on the same subject. The one who leads takes what comes to the area and hands it to whoever does it.')} onClose={onClose} wide form={save}>
      <label className="lv-field">
        <span>{L('Nome', 'Name')}</span>
        <input autoFocus value={name} maxLength={40} placeholder={L('Ex.: Financeiro', 'E.g. Finance')} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="lv-field">
        <span>{L('O que resolve', 'What it solves')}</span>
        <input value={solves} maxLength={200} placeholder={L('Ex.: Contas, cobranças e notas', 'E.g. Bills, collections and invoices')} onChange={(e) => setSolves(e.target.value)} />
      </label>
      <div className="lvt-group">
        <span className="lvt-group__label">{L('Quem lidera', 'Who leads')}</span>
        <div className="lvt-picks" role="radiogroup" aria-label={L('Quem lidera', 'Who leads')}>
          {free.map((a) => (
            <button key={a.id} type="button" role="radio" aria-checked={head === a.id} className={`lvt-pick ${head === a.id ? 'is-on' : ''}`} onClick={() => setHead(a.id)}>
              <AgentAvatar agent={a} size={22} still /> {a.name}
            </button>
          ))}
        </div>
      </div>
      <div className="lvt-group">
        <span className="lvt-group__label">{L('Quem mais está nela', 'Who else is in it')}</span>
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
          ? L(`Escolha pelo menos mais um colega. Quem entra passa a responder a ${lead.name}.`, `Pick at least one more colleague. Whoever joins answers to ${lead.name} from then on.`)
          : L('Escolha quem lidera e pelo menos mais um colega.', 'Pick who leads and at least one more colleague.')}
      </p>
      {error && <p className="lv-field__bad">{error}</p>}
      <div className="lv-sheet__actions">
        <button type="button" className="lv-btn lv-btn--tall" onClick={onClose}>
          {L('Agora não', 'Not now')}
        </button>
        <button type="submit" className="lv-btn lv-btn--go lv-btn--tall" disabled={!ready || busy}>
          {L('Criar a área', 'Make the area')}
        </button>
      </div>
    </Sheet>
  )
}
