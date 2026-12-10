// One item of the Loja: an agent or a team. Who comes, how the work goes, what has to be connected
// for it to work and what stays with the person. Adding goes through the review (Review.tsx), from
// the buttons here; "Levar só …" opens it with that one agent picked.
import { useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { STORE_SERVICES, type StoreAgent, type StoreItem } from '../../../../shared/store'
import { freeEntry, servedBy, storeNeeds } from '../../../../shared/store-plan'
import { describeSchedule } from '../../../../shared/types'
import { amAdmin, navigate, useStore } from '../../store'
import { RoutinePrompt } from '../RoutinePrompt'
import { Icon } from '../ui'
import { Face, Lineup, ServiceIcon } from './parts'
import { StoreReview } from './Review'
import { agentsCount, lowerFirst, routinesOf, teamOf } from './words'

export function StoreItemPage({ item }: { item: StoreItem }): ReactNode {
  const team = item.kind === 'team'
  const solo = item.agents[0]!
  const admin = useStore(amAdmin)
  // The review, open on these handles (a team's whole, or the one taken alone); null: closed.
  const [review, setReview] = useState<string[] | null>(null)
  const add = (): void => setReview(item.agents.map((a) => a.handle))
  const cta = team ? L('Montar esse time', 'Set up this team') : L(`Adicionar ${solo.name}`, `Add ${solo.name}`)
  const byHandle = (h: string): StoreAgent | undefined => item.agents.find((a) => a.handle === h)
  const routines = routinesOf(item.agents)
  const also = teamOf(item)
  return (
    <div className="lj-page lj-item">
      <button type="button" className="lj-crumb" onClick={() => navigate({ kind: 'store', ...(team ? { tab: 'teams' as const } : {}) })}>
        <Icon name="chevronBack" size={14} />
        {L('Loja', 'Store')}
      </button>

      <section className={`lj-cover lj-t-${item.tint} lj-hero`}>
        <div className="lj-hero__text">
          <span className="lj-cover__eyebrow">{team ? L(`${item.title()} · time oficial do Tucano`, `${item.title()} · official Tucano team`) : L('Agente · feito pelo Tucano', 'Agent · made by Tucano')}</span>
          <h1 className="lj-cover__title">{item.headline()}</h1>
          <p className="lj-cover__text">{item.about()}</p>
          <div className="lj-hero__act">
            <button type="button" className="lj-cta lj-cta--ink" disabled={!admin} onClick={add}>
              {cta}
            </button>
            <span>{admin ? (team ? L('Gratuito · você revisa tudo antes de criar', 'Free · you review everything before creating') : L('Gratuito · você revisa antes de criar', 'Free · you review before creating')) : L('Gratuito · só um admin adiciona agentes aqui', 'Free · only an admin adds agents here')}</span>
          </div>
        </div>
        <Lineup agents={item.agents} size={team ? 92 : 148} />
      </section>

      <div className="lj-cols">
        <div className="lj-cols__main">
          {item.steps.length > 0 && (
            <section className="lj-sec">
              <h2 className="lj-h2">{team ? stepsHeading(item) : L('Como trabalha', 'How it works')}</h2>
              <div className={`lj-tl ${team ? 'lj-tl--team' : ''}`}>
                {item.steps.map((s, i) => {
                  const who = byHandle(s.agent)
                  return (
                    <div key={i} className="lj-tl__row">
                      {s.when ? <span className={`lj-day lj-t-${item.tint}`}>{s.when()}</span> : <span className={`lj-num lj-t-${item.tint}`}>{i + 1}</span>}
                      {team && who && <Face agent={who} size={32} still />}
                      <div className="lj-tl__text">
                        <b>{s.title()}</b>
                        <p>{s.text()}</p>
                      </div>
                    </div>
                  )
                })}
              </div>
              {routines > 0 && <p className="lj-note">{routinesNote(item)}</p>}
            </section>
          )}

          {team && (
            <section className="lj-sec">
              <div className="lj-sec__head">
                <h2 className="lj-h2">{L('Quem é quem', "Who's who")}</h2>
                <p>{L('Não precisa do time todo? Cada um também vem sozinho.', "Don't need the whole team? Each one also comes alone.")}</p>
              </div>
              <div className="lj-whos">
                {item.agents.map((a) => (
                  <div key={a.handle} className="lj-who">
                    <div className="lj-who__head">
                      <Face agent={a} size={48} still />
                      <div>
                        <b>{a.name}</b>
                        <small>{a.role()}</small>
                      </div>
                    </div>
                    <p>{a.does()}</p>
                    <div className="lj-who__foot">
                      <span className={`tag ${a.asks ? 'tag--warn' : ''}`}>{a.keeps()}</span>
                      {admin && (
                        <button type="button" className="lj-link" onClick={() => setReview([a.handle])}>
                          {L(`Levar só ${a.name}`, `Take only ${a.name}`)}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {!team && <Instructions text={solo.instructions()} />}

          <Tasks item={item} />

          {also && (
            <section className="lj-sec lj-sec--tight">
              <h2 className="lj-h2">{L('Também vem num time', 'Also comes in a team')}</h2>
              <button type="button" className="lj-solo" onClick={() => navigate({ kind: 'store', item: also.id })}>
                <span className="lj-solo__faces" aria-hidden="true">
                  {also.agents.map((a) => (
                    <Face key={a.handle} agent={a} size={36} still />
                  ))}
                </span>
                <span>
                  <b>
                    {also.title()} · {also.headline()}
                  </b>
                  <small>
                    {also.pitch()} {agentsCount(also.agents.length)}.
                  </small>
                </span>
              </button>
            </section>
          )}
        </div>

        <aside className="lj-cols__side">
          <Needs item={item} />
          <div className="lj-box">
            <h2>{L('Fica com você', 'Stays with you')}</h2>
            {keeps(item).map((line) => (
              <div key={line} className="lj-keep">
                <Icon name="check" size={16} />
                <span>{line}</span>
              </div>
            ))}
          </div>
          <button type="button" className="lj-cta lj-cta--primary lj-cta--wide" disabled={!admin} onClick={add}>
            {cta}
          </button>
        </aside>
      </div>

      {review && <StoreReview key={review.join()} item={item} picked={review} onClose={() => setReview(null)} />}
    </div>
  )
}

// Over a team's steps: the stretch of time they fill, as the item says it; none said, no stretch is named.
const stepsHeading = (item: StoreItem): string =>
  item.rhythm === 'week' ? L('Uma semana com esse time', 'A week with this team') : item.rhythm === 'month' ? L('Um mês com esse time', 'A month with this team') : L('Como esse time trabalha', 'How this team works')

// Under the steps: the routines that come, said from the data. Whether they arrive on is the person's
// to say in the review (and only those whose agent has everything connected can), so nothing here
// promises either way.
function routinesNote(item: StoreItem): string {
  const all = item.agents.flatMap((a) => a.routines)
  const when = (i: number): string => lowerFirst(describeSchedule(all[i]!.schedule))
  const one = L('Você escolhe na revisão se ela já chega ligada, e muda o dia quando quiser.', 'You choose in the review whether it arrives on, and change the day whenever you like.')
  const many = L('Você escolhe na revisão se já chegam ligadas, e muda o dia quando quiser.', 'You choose in the review whether they arrive on, and change the day whenever you like.')
  if (item.kind === 'team') {
    if (all.length === 1) return L(`Vem com 1 rotina. ${one}`, `It comes with 1 routine. ${one}`)
    const each = item.agents.every((a) => a.routines.length === 1)
    return L(`São ${all.length} rotinas${each ? ', uma de cada agente' : ''}. ${many}`, `There are ${all.length} routines${each ? ', one from each agent' : ''}. ${many}`)
  }
  if (all.length === 1) return L(`Vem com 1 rotina, “${all[0]!.name()}”, ${when(0)}. ${one}`, `Comes with 1 routine, “${all[0]!.name()}”, ${when(0)}. ${one}`)
  const list = all.map((r, i) => `“${r.name()}” (${when(i)})`).join(', ')
  return L(`Vem com ${all.length} rotinas: ${list}. ${many}`, `Comes with ${all.length} routines: ${list}. ${many}`)
}

// What the design promises on every item, said for what this one has.
function keeps(item: StoreItem): string[] {
  const team = item.kind === 'team'
  const routines = routinesOf(item.agents)
  return [
    ...(storeNeeds(item.agents).some((n) => n.service === 'email') ? [L('Nenhum e-mail sai sem o seu ok.', 'No email goes out without your OK.')] : []),
    ...(routines > 1 ? [L('Você escolhe se as rotinas já chegam ligadas.', 'You choose whether the routines arrive on.')] : routines === 1 ? [L('Você escolhe se a rotina já chega ligada.', 'You choose whether the routine arrives on.')] : []),
    L('Nenhuma conta sua vem ligada.', 'None of your accounts comes connected.'),
    team ? L('Você troca nome, instruções e modelo de cada um.', 'You change the name, instructions and model of each one.') : L('Você troca nome, instruções e modelo.', 'You change the name, instructions and model.')
  ]
}

// What an agent's item arrives with, as it is: the first lines, and the rest on "Ver tudo" (the app's
// own way of showing a long text, RoutinePrompt).
function Instructions({ text }: { text: string }): ReactNode {
  return (
    <section className="lj-sec lj-sec--tight">
      <div className="lj-sec__head">
        <h2 className="lj-h2">{L('As instruções', 'The instructions')}</h2>
        <p>{L('É o que chega no seu Tucano. Você muda o que quiser depois.', 'This is what arrives in your Tucano. You change whatever you like afterwards.')}</p>
      </div>
      <div className="lj-instr">
        <RoutinePrompt text={text} className="lj-instr__text" buttonClass="lj-link" lines={4} perLine={110} />
      </div>
    </section>
  )
}

// Requests to try: an agent's own, or the first of each one of a team. The first goes into the message
// box when the item is added (Review.tsx).
function Tasks({ item }: { item: StoreItem }): ReactNode {
  const team = item.kind === 'team'
  const asks = team ? item.agents.flatMap((a) => (a.tasks[0] ? [{ a, task: a.tasks[0] }] : [])) : item.agents[0]!.tasks.map((task) => ({ a: item.agents[0]!, task }))
  if (!asks.length) return null
  return (
    <section className="lj-sec lj-sec--tight">
      <div className="lj-sec__head">
        <h2 className="lj-h2">{L('Pra testar no primeiro dia', 'To try on the first day')}</h2>
        <p>{team && item.channel ? L('O primeiro já chega escrito no canal do time, é só enviar.', "The first one arrives written in the team's channel, ready to send.") : L('O primeiro já chega escrito na conversa, é só enviar.', 'The first one arrives written in the conversation, ready to send.')}</p>
      </div>
      {asks.map(({ a, task }, i) => (
        <div key={i} className="lj-say">
          @{a.name}, {task()}
        </div>
      ))}
    </section>
  )
}

// "Pra funcionar": each service the item needs, by what it is for, and whether a connector here serves it already.
function Needs({ item }: { item: StoreItem }): ReactNode {
  const connectors = useStore((s) => s.connectors)
  const needs = storeNeeds(item.agents)
  return (
    <div className="lj-box">
      <h2>{L('Pra funcionar', 'To work')}</h2>
      {needs.map((n) => {
        const here = servedBy(n.service, connectors)
        // Nothing here serves it, but a connector with no sign-in does: the Loja adds it when the agent comes.
        const free = here.length ? undefined : freeEntry(n.service)
        return (
          <div key={n.service} className="lj-svc">
            <ServiceIcon service={n.service} />
            <div className="lj-svc__text">
              <div className="lj-svc__name">
                <b>{STORE_SERVICES[n.service].name()}</b>
                <span className={`tag ${here.length || free ? 'tag--ok' : ''}`} title={here.map((c) => c.name).join(', ') || undefined}>
                  {here.length ? L('já ligado aqui', 'connected here') : free ? L('sem login', 'no sign-in') : L('falta ligar', 'not connected')}
                </span>
              </div>
              <small>{n.why()}</small>
            </div>
          </div>
        )
      })}
      {item.agents.some((a) => a.computer) && (
        <div className="lj-svc">
          <span className="lj-svc__ic" aria-hidden="true">
            <Icon name="laptop" size={18} />
          </span>
          <div className="lj-svc__text">
            <b>{L('Computador próprio', 'A computer of its own')}</b>
            <small>{L('Liga sozinho: um Linux isolado do seu computador. Na primeira vez, baixa o sistema.', 'Turns on by itself: a Linux isolated from your computer. The first time, it downloads the system.')}</small>
          </div>
        </div>
      )}
      <p className="lj-box__note">
        {needs.length
          ? L('Cada serviço entra com o seu login. O que faltar, ligue quando quiser: o acesso entra sozinho.', 'Each service comes in with your sign-in. Connect what is missing whenever you like: the access comes in by itself.')
          : item.agents.some((a) => a.web !== false)
            ? L('Nada pra ligar: trabalha com a web.', 'Nothing to connect: it works with the web.')
            : L('Nada pra ligar.', 'Nothing to connect.')}
      </p>
    </div>
  )
}
