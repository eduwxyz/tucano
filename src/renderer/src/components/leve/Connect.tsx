// A colleague asking the person to link their own account on a service that is each person's (pedir_conta), as
// Leve shows it: a card in the conversation, and a page of its own that says what the colleagues get to do with
// it and that it is only theirs. No one says yes to it: it settles by itself when the account links, and
// "Agora não" puts it off. Only that person gets it.
import { useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import type { Agent, Approval } from '../../../../shared/types'
import { decideApproval, navigate, personName, useStore } from '../../store'
import { useMyAccount, usesToken } from '../ConnectorStore'
import { Icon } from '../ui'
import { Face } from './Home'
import { Back } from './Leve'
import { partnerWords, serviceName, serviceParts } from './Services'
import { firstName } from './team/bits'
import { leveService, ownService } from './what'

// Whose account is asked for, and the service by the name the person knows it by.
function useRequest(approval: Approval): { name: string; mine: boolean; whose: string } {
  const name = useStore((s) => {
    const c = s.connectors.find((x) => x.id === approval.connectorId)
    return c ? serviceName(c) : leveService(approval.connectorName)
  })
  const mine = useStore((s) => !approval.account || approval.account === s.you)
  const whose = useStore((s) => (approval.account ? firstName(personName(s, approval.account)) : ''))
  return { name, mine, whose }
}

// How it ended, in one line: linked, left for later, or it ran out of time.
function settledWords(approval: Approval, name: string, mine: boolean, whose: string): string {
  if (approval.state === 'approved') return mine ? L(`Você ligou ${ownService(name, 'the')}`, `You linked ${ownService(name, 'the')}`) : L(`${whose} ligou a conta`, `${whose} linked the account`)
  if (approval.state === 'expired') return L(`O pedido pra ligar ${mine ? ownService(name, 'the') : `a conta de ${whose}`} venceu`, `The request to link ${mine ? ownService(name, 'the') : `${whose}’s account`} ran out`)
  return mine ? L(`Você deixou pra depois: ligar ${ownService(name, 'the')}`, `You left it for later: linking ${ownService(name, 'the')}`) : L(`${whose} deixou pra depois`, `${whose} left it for later`)
}

// In the conversation, where the colleague stopped: who needs which account and why, and the way to link it.
export function LeveConnect({ approval, agent }: { approval: Approval; agent?: Agent | undefined }): ReactNode {
  const { name, mine, whose } = useRequest(approval)
  const byToken = useStore((s) => {
    const c = s.connectors.find((x) => x.id === approval.connectorId)
    return !!c && usesToken(c)
  })
  const { busy, error, connect } = useMyAccount(approval.connectorId, approval.id)
  const [started, setStarted] = useState(false) // the sign-in is open in the browser: the card settles when it ends
  const who = agent?.name ?? L('Alguém do time', 'Someone on the team')
  const see = (): void => navigate({ kind: 'decide', id: approval.id })
  if (approval.state !== 'pending')
    return (
      <p className="lvm__decided">
        <Icon name={approval.state === 'approved' ? 'check' : 'x'} size={13} /> {settledWords(approval, name, mine, whose)}
      </p>
    )
  const kicker = <span className="lvq__kicker">{L(`${who} parou antes de continuar`, `${who} stopped before going on`)}</span>
  if (!mine)
    return (
      <div className="lvq lvq--connect">
        <div className="lvq__text">
          {kicker}
          <strong>{L(`${who} precisa da conta de ${whose}.`, `${who} needs ${whose}’s account.`)}</strong>
          <span className="lvq__why">{L(`Só ${whose} liga a própria conta.`, `Only ${whose} links their own account.`)}</span>
        </div>
      </div>
    )
  return (
    <div className="lvq lvq--connect" data-approval={approval.id}>
      <div className="lvq__text">
        {kicker}
        <strong>{L(`${who} precisa ${ownService(name, 'of')}.`, `${who} needs ${ownService(name, 'your')}.`)}</strong>
        {approval.why && <span className="lvq__why">{approval.why}</span>}
        <span className="lv-lock">
          <Icon name="lock" size={12} /> {L('É só sua: os colegas usam nos seus pedidos, nas suas conversas privadas.', 'It is only yours: the colleagues use it in your requests, in your private conversations.')}
        </span>
      </div>
      <div className="lvq__actions">
        {/* A token is pasted on the page; a sign-in opens the browser from here. */}
        <button className="lv-btn lv-btn--go" disabled={busy} onClick={() => (byToken ? see() : void connect().then((ok) => setStarted(ok)))}>
          {busy ? L('Ligando…', 'Connecting…') : L(`Ligar ${ownService(name, 'my')}`, `Connect ${ownService(name, 'my')}`)}
        </button>
        <button className="lv-btn" onClick={see}>
          {L('Ver', 'See')}
        </button>
        <button className="lv-btn" disabled={busy} onClick={() => void decideApproval(approval.id, 'refused')}>
          {L('Agora não', 'Not now')}
        </button>
      </div>
      {started && <span className="lvt-h-quiet">{L('Termine de entrar no navegador: aqui fecha sozinho quando a conta ligar.', 'Finish signing in in the browser: this settles by itself once the account links.')}</span>}
      {error && <p className="lv-draft__error">{error}</p>}
    </div>
  )
}

// The same request on its own page (prototype "A Ana precisa do seu Google"): the colleague's reason, what the
// colleagues get to do, that it is only theirs, and one button that links it.
export function ConnectPage({ approval }: { approval: Approval }): ReactNode {
  const { name, mine, whose } = useRequest(approval)
  const who = useStore((s) => s.agents.find((a) => a.id === approval.agentId)?.name ?? L('O colega', 'The colleague'))
  const c = useStore((s) => s.connectors.find((x) => x.id === approval.connectorId))
  const { busy, error, connect, saveToken } = useMyAccount(approval.connectorId, approval.id)
  const [token, setToken] = useState('')
  const [started, setStarted] = useState(false)
  const byToken = !!c && usesToken(c)
  const toTalk = (): void => navigate({ kind: 'conversation', id: approval.conversationId, message: approval.messageId })

  if (approval.state !== 'pending' || !mine) {
    const linked = approval.state === 'approved'
    return (
      <div className="lv-solo">
        <Back to={{ kind: 'home' }} label={L('Início', 'Home')} />
        <div className="lv-solo__col">
          <header className="lv-decide__who">
            {approval.state === 'pending' ? (
              <Face agentId={approval.agentId} size={52} />
            ) : (
              <span className={`lv-done-mark ${linked ? '' : 'is-bad'}`} aria-hidden>
                <Icon name={linked ? 'check' : 'x'} size={26} />
              </span>
            )}
            <div className="grow">
              <h1 className="lv-decide__h1">{approval.state === 'pending' ? L(`${who} precisa da conta de ${whose}.`, `${who} needs ${whose}’s account.`) : `${settledWords(approval, name, mine, whose)}.`}</h1>
              <p className="lv-decide__lead">
                {approval.state === 'pending'
                  ? L(`Só ${whose} liga a própria conta.`, `Only ${whose} links their own account.`)
                  : linked
                    ? L(`${who} segue com ela, nos seus pedidos.`, `${who} goes on with it, in your requests.`)
                    : L(`${who} segue sem a sua conta. Dá pra ligar quando quiser, em Ajustes › Suas contas.`, `${who} goes on without your account. You can link it whenever you want, in Settings › Your accounts.`)}
              </p>
            </div>
          </header>
          <div className="lv-decide__actions">
            <button className="lv-btn lv-btn--go lv-btn--tall" onClick={() => navigate({ kind: 'home' })}>
              {L('Voltar pro Início', 'Back to Home')}
            </button>
            {mine && (
              <button className="lv-btn lv-btn--tall lv-btn--no" onClick={toTalk}>
                {L('Ver na conversa', 'See in the conversation')}
              </button>
            )}
          </div>
        </div>
      </div>
    )
  }

  const go = (): void => {
    if (busy || (byToken && !token.trim())) return
    void (byToken ? saveToken(token) : connect()).then((ok) => setStarted(ok && !byToken))
  }
  const partner = c ? partnerWords(c) : undefined
  return (
    <div className="lv-solo">
      <Back to={{ kind: 'home' }} label={L('Início', 'Home')} />
      <form
        className="lv-solo__col"
        onSubmit={(e) => {
          e.preventDefault()
          go()
        }}
      >
        <header className="lv-decide__who">
          <Face agentId={approval.agentId} size={52} />
          <div className="grow">
            <h1 className="lv-decide__h1">{L(`${who} precisa ${ownService(name, 'of')}.`, `${who} needs ${ownService(name, 'your')}.`)}</h1>
            <p className="lv-decide__lead">
              {approval.why} {L('Aqui, cada pessoa liga a sua.', 'Here, each person links their own.')}
            </p>
          </div>
        </header>
        {c && (
          <section className="lv-set" aria-labelledby="lv-con-what">
            <h2 id="lv-con-what" className="lv-set__head">
              {L('O que os colegas vão poder fazer por você', 'What the colleagues will be able to do for you')}
            </h2>
            <div className="lv-card lv-set__card">
              {serviceParts(c).map((r) => (
                <div key={r.title} className="lv-set__row">
                  <span className="lv-set__text">
                    <span>{r.title}</span>
                    <span className="lv-muted lv-small">{r.text}</span>
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
        <p className="lv-why">
          <strong>{L('É só sua.', 'It is only yours.')}</strong>{' '}
          {L('Os colegas usam nos seus pedidos, nas suas conversas privadas. Ninguém mais do time usa nem vê, nem quem cuida do Tucano.', 'The colleagues use it in your requests, in your private conversations. No one else on the team uses or sees it, not even whoever looks after Tucano.')}
        </p>
        {partner && <p className="lvt-h-quiet">{partner}</p>}
        {byToken && <input className="lv-mine__token" type="password" autoComplete="new-password" spellCheck={false} aria-label={L(`Seu token de ${name}`, `Your ${name} token`)} value={token} placeholder={L('Cole o seu token', 'Paste your token')} onChange={(e) => setToken(e.target.value)} />}
        {error && <p className="lv-draft__error">{error}</p>}
        <div className="lv-decide__actions">
          <button type="submit" className="lv-btn lv-btn--go lv-btn--tall lv-btn--yes" disabled={busy || (byToken && !token.trim())}>
            {busy ? L('Ligando…', 'Connecting…') : L(`Ligar ${ownService(name, 'my')}`, `Connect ${ownService(name, 'my')}`)}
          </button>
          <button
            type="button"
            className="lv-btn lv-btn--tall lv-btn--no"
            disabled={busy}
            onClick={() => void decideApproval(approval.id, 'refused').then((ok) => ok && navigate({ kind: 'home' }))}
          >
            {L('Agora não', 'Not now')}
          </button>
        </div>
        <span className="lvt-h-quiet">
          {started
            ? L('Termine de entrar no navegador: esta página fecha sozinha quando a conta ligar.', 'Finish signing in in the browser: this page settles by itself once the account links.')
            : L('Dá pra desligar quando quiser, em Ajustes › Suas contas.', 'You can disconnect it whenever you want, in Settings › Your accounts.')}
        </span>
      </form>
    </div>
  )
}
