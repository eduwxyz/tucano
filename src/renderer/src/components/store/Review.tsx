// The review before anything from the Loja is made: who comes in (a team's agents can be unticked),
// what comes with them and what still has to be connected. The @ each one gets, the channel's #name,
// who can't come in and what is connected are the core's own answer (reviewFromStore): it knows what
// this page doesn't (a person's @, a closed channel's name), and the add then makes exactly that.
import { useEffect, useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { STORE_SERVICES, type StoreItem } from '../../../../shared/store'
import { storeNeeds, type StoreAdded, type StoreReview as Here } from '../../../../shared/store-plan'
import { describeSchedule } from '../../../../shared/types'
import { addFromStore, isLeve, navigate, reviewFromStore, toast, useStore, windowless } from '../../store'
import { composerDraft, setComposerDraft } from '../Conversation'
import { Modal } from '../Modal'
import { Face, ServiceIcon } from './parts'
import { agentsCount, countWord, firstTask, routinesCount } from './words'

const message = (e: unknown): string => (e instanceof Error ? e.message.replace(/^Error invoking.*?: /, '') : String(e))

// `picked`: the handles ticked when it opens (all of a team, or the one taken alone).
export function StoreReview({ item, picked, onClose }: { item: StoreItem; picked: string[]; onClose: () => void }): ReactNode {
  const team = item.kind === 'team'
  const [ticked, setTicked] = useState(() => new Set(team ? picked : item.agents.map((a) => a.handle)))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // What the core says the item would become here; until it answers, nothing can be created.
  const [here, setHere] = useState<Here | null>(null)
  useEffect(() => {
    let live = true
    reviewFromStore(item.id).then(
      (r) => live && setHere(r),
      (e: unknown) => live && setError(message(e))
    )
    return () => {
      live = false
    }
  }, [item.id])
  const leve = useStore(isLeve)
  const coming = item.agents.filter((a) => ticked.has(a.handle) && !here?.refused[a.handle]).map((agent) => ({ agent, handle: here?.handles[agent.handle] ?? agent.handle }))
  const plan = {
    channel: here?.channel && coming.length > 1 ? here.channel : undefined,
    routines: coming.flatMap(({ agent }) => agent.routines.map((routine) => ({ agent, routine }))),
    needs: storeNeeds(coming.map((a) => a.agent)).map((need) => ({ need, missing: !!here?.missing.includes(need.service) }))
  }
  const n = coming.length
  const one = n === 1 ? coming[0]!.agent : undefined
  const title = one ? L(`Adicionar ${one.name}`, `Add ${one.name}`) : L(`Montar o time de ${item.title()}`, `Set up the ${item.title()} team`)
  const go = one ? title : n ? L(`Criar ${agentsCount(n)}`, `Create ${agentsCount(n)}`) : L('Criar agentes', 'Create agents')
  const where = leve ? L('Serviços ligados', 'Connected services') : L('Conectores', 'Connectors')
  const connect = (): void => {
    onClose()
    navigate({ kind: 'connectors' })
  }
  const create = async (): Promise<void> => {
    if (!n || busy || !here) return
    setBusy(true)
    setError('')
    let made: StoreAdded
    try {
      made = await addFromStore(item.id, team ? coming.map((a) => a.agent.handle) : undefined)
    } catch (e) {
      setBusy(false)
      return setError(message(e))
    }
    // The first request, written and not sent, with the @ the agent really got.
    const ask = firstTask(coming.map((a) => ({ agent: a.agent, handle: made.handles[a.agent.handle] ?? a.agent.handle })))
    if (ask && !composerDraft(made.conversation).trim()) setComposerDraft(made.conversation, ask)
    onClose()
    navigate({ kind: 'conversation', id: made.conversation })
    const missing = made.missing.map((s) => STORE_SERVICES[s].name())
    toast(madeText(item, coming.map((a) => a.agent.name), made), missing.length ? { label: where, run: () => navigate({ kind: 'connectors' }) } : undefined)
  }
  return (
    <Modal title={title} variant="form" className="lj-review" onClose={onClose}>
      <header className={`lj-cover lj-t-${item.tint} lj-review__head`}>
        <div className="lj-review__faces" aria-hidden="true">
          {(n ? coming.map((a) => a.agent) : item.agents).map((a) => (
            <Face key={a.handle} agent={a} size={40} still />
          ))}
        </div>
        <div className="lj-review__title">
          <h2>{title}</h2>
          <span>{L('Confira o que vai ser criado no seu Tucano', 'Check what will be created in your Tucano')}</span>
        </div>
      </header>

      <div className="lj-review__body">
        <h3 className="lj-review__sec">{L('Quem entra', 'Who comes in')}</h3>
        {item.agents.map((a) => {
          const given = coming.find((x) => x.agent === a)?.handle
          const renamed = !!given && given !== a.handle
          // One the core won't let in (its name reads as a person's here): said why, and left out.
          const refused = here?.refused[a.handle]
          const text = (
            <span className="lj-line__text">
              <span>
                <b>{a.name}</b> · {a.role()}
              </span>
              <small>{refused ?? (renamed ? L(`Já existe @${a.handle} aqui. Entra como @${given}.`, `There's already an @${a.handle} here. This one comes in as @${given}.`) : a.does())}</small>
            </span>
          )
          const tag = refused ? <span className="tag tag--warn">{L('não entra', "can't come in")}</span> : renamed && <span className="tag tag--warn">{L('o @ muda', 'the @ changes')}</span>
          return team ? (
            <label key={a.handle} className="lj-line">
              <input
                type="checkbox"
                checked={ticked.has(a.handle) && !refused}
                disabled={busy || !!refused}
                onChange={(e) => {
                  const next = new Set(ticked)
                  if (e.target.checked) next.add(a.handle)
                  else next.delete(a.handle)
                  setTicked(next)
                }}
              />
              <Face agent={a} size={30} still />
              {text}
              {tag}
            </label>
          ) : (
            <div key={a.handle} className="lj-line">
              <Face agent={a} size={30} still />
              {text}
              {tag}
            </div>
          )
        })}

        {(plan.routines.length > 0 || plan.channel) && <h3 className="lj-review__sec">{L('Vem junto', 'Comes along')}</h3>}
        {plan.routines.length > 0 && (
          <div className="lj-line">
            <span className="lj-line__text">
              <b>{routinesCount(plan.routines.length)}</b>
              {plan.routines.map(({ agent, routine }) => (
                <small key={`${agent.handle} ${routine.name()}`}>
                  {routine.name()} · {describeSchedule(routine.schedule)}
                </small>
              ))}
            </span>
            <span className="tag">{plan.routines.length === 1 ? L('chega desligada', 'arrives off') : L('chegam desligadas', 'arrive off')}</span>
          </div>
        )}
        {plan.channel && (
          <div className="lj-line">
            <span className="lj-line__text">
              <b>{L(`Canal #${plan.channel}`, `Channel #${plan.channel}`)}</b>
              <small>
                {L(`Com os ${countWord(n)} dentro.`, `With the ${countWord(n)} in it.`)}
                {plan.channel !== item.channel?.name && L(` Já existe #${item.channel?.name} aqui: este é outro.`, ` There's already a #${item.channel?.name} here: this is another one.`)}
              </small>
            </span>
          </div>
        )}

        {here && plan.needs.length > 0 && <h3 className="lj-review__sec">{L('Pra funcionar', 'To work')}</h3>}
        {here &&
          plan.needs.map(({ need, missing }) => (
            <div key={need.service} className="lj-svc">
              <ServiceIcon service={need.service} />
              <div className="lj-svc__text">
                <b>{STORE_SERVICES[need.service].name()}</b>
                <small>{missing ? L('Falta ligar. Quando você ligar, o acesso entra sozinho.', 'Not connected yet. When you connect it, the access comes in by itself.') : need.why()}</small>
              </div>
              {missing ? (
                <button type="button" className="btn" disabled={busy} onClick={connect}>
                  {L('Ligar agora', 'Connect now')}
                </button>
              ) : (
                <span className="tag tag--ok">{L('já ligado aqui', 'connected here')}</span>
              )}
            </div>
          ))}

        <p className="lj-review__note">
          {n > 1 ? L(`Os ${countWord(n)} usam o modelo padrão daqui; você troca na página de cada um.`, `The ${countWord(n)} use the default model here; you change it on each one's page.`) : L('Usa o modelo padrão daqui; você troca na página do agente.', "It uses the default model here; you change it on the agent's page.")}{' '}
          {windowless() ? L('Nada do seu Tucano sai deste servidor.', 'Nothing of your Tucano leaves this server.') : L('Nada do seu Tucano sai deste computador.', 'Nothing of your Tucano leaves this computer.')}
        </p>
        {error && (
          <p className="field__error" role="alert">
            {error}
          </p>
        )}
      </div>

      <footer className="lj-review__foot">
        <button type="button" className="btn btn--ghost" onClick={onClose}>
          {L('Cancelar', 'Cancel')}
        </button>
        {/* The focus starts on what the review is for, not on its first checkbox. */}
        <button type="button" className="btn btn--primary" autoFocus disabled={!n || busy || !here} onClick={() => void create()}>
          {go}
        </button>
      </footer>
    </Modal>
  )
}

// The toast once it's made: who came in, what came with them, any @ that changed, and what is left to connect.
function madeText(item: StoreItem, names: string[], made: StoreAdded): string {
  const routines = made.routines.length
  const off = routines ? L(` ${routinesCount(routines)} (${routines === 1 ? 'desligada' : 'desligadas'})`, ` ${routinesCount(routines)} (off)`) : ''
  const who =
    names.length === 1
      ? L(`${names[0]} entrou no time${off ? `, com${off}` : ''}.`, `${names[0]} joined the team${off ? `, with${off}` : ''}.`)
      : L(
          `Criei ${agentsCount(names.length)}${made.channel ? `, o canal #${made.channel}` : ''}${off ? ` e${off}` : ''}.`,
          `Created ${agentsCount(names.length)}${made.channel ? `, the #${made.channel} channel` : ''}${off ? ` and${off}` : ''}.`
        )
  const renamed = Object.entries(made.handles).map(([asked, given]) => {
    const name = item.agents.find((a) => a.handle === asked)?.name ?? asked
    return L(` ${name} entrou como @${given}.`, ` ${name} came in as @${given}.`)
  })
  const missing = made.missing.map((s) => STORE_SERVICES[s].name())
  return `${who}${renamed.join('')}${missing.length ? L(` Falta ligar ${missing.join(', ')}: aí o acesso entra sozinho.`, ` Still to connect: ${missing.join(', ')}. The access then comes in by itself.`) : ''}`
}
