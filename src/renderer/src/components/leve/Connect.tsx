// A colleague asking the person to link their own account on a service that is each person's (request_account), as
// Leve shows it: a card in the conversation, and a page of its own that says what the colleagues get to do with
// it and that it is only theirs. No one says yes to it: it settles by itself when the account links, and
// "Agora não" puts it off. Only that person gets it.
import { useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import type { Agent, Approval } from '../../../../shared/types'
import { ownClick } from '../../repeat-click'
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
  if (approval.state === 'approved') return mine ? L('ui.leve.connect.youLinkedOwnservice', { ownService: ownService(name, 'the') }) : L('ui.leve.connect.whoseLinkedTheAccount', { whose })
  if (approval.state === 'expired') return L('ui.leve.connect.requestToLinkWhoseSAccount', { hasMine: !!mine, ownService: mine ? ownService(name, 'the') : undefined, whose })
  return mine ? L('ui.leve.connect.youLeftItForLaterLinking', { ownService: ownService(name, 'the') }) : L('ui.leve.connect.whoseLeftItForLater', { whose })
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
  const who = agent?.name ?? L('ui.leve.connect.someoneOnTheTeam')
  const see = (): void => navigate({ kind: 'decide', id: approval.id })
  if (approval.state !== 'pending')
    return (
      <p className="lvm__decided">
        <Icon name={approval.state === 'approved' ? 'check' : 'x'} size={13} /> {settledWords(approval, name, mine, whose)}
      </p>
    )
  const kicker = <span className="lvq__kicker">{L('ui.leve.connect.whoStoppedBeforeGoingOn', { who })}</span>
  if (!mine)
    return (
      <div className="lvq lvq--connect">
        <div className="lvq__text">
          {kicker}
          <strong>{L('ui.leve.connect.whoNeedsWhoseSAccount', { who, whose })}</strong>
          <span className="lvq__why">{L('ui.leve.connect.onlyWhoseLinksTheirOwnAccount', { whose })}</span>
        </div>
      </div>
    )
  return (
    <div className="lvq lvq--connect" data-approval={approval.id}>
      <div className="lvq__text">
        {kicker}
        <strong>{L('ui.leve.connect.whoNeedsOwnservice2', { who, ownService: ownService(name, 'of'), ownService2: ownService(name, 'your') })}</strong>
        {approval.why && <span className="lvq__why">{approval.why}</span>}
        <span className="lv-lock">
          <Icon name="lock" size={12} /> {L('ui.leve.connect.itIsOnlyYoursTheColleagues')}
        </span>
      </div>
      <div className="lvq__actions">
        {/* A token is pasted on the page; a sign-in opens the browser from here. */}
        <button className="lv-btn lv-btn--go" disabled={busy} onClick={() => (byToken ? see() : void connect().then((ok) => setStarted(ok)))}>
          {busy ? L('ui.leve.connect.connecting') : L('ui.leve.connect.connectOwnservice', { ownService: ownService(name, 'my') })}
        </button>
        <button className="lv-btn" onClick={see}>
          {L('ui.leve.connect.see')}
        </button>
        <button className="lv-btn" disabled={busy} onClick={ownClick(() => void decideApproval(approval.id, 'refused'))}>
          {L('ui.leve.connect.notNow')}
        </button>
      </div>
      {started && <span className="lvt-h-quiet">{L('ui.leve.connect.finishSigningInInTheBrowser')}</span>}
      {error && <p className="lv-draft__error">{error}</p>}
    </div>
  )
}

// The same request on its own page (prototype "A Ana precisa do seu Google"): the colleague's reason, what the
// colleagues get to do, that it is only theirs, and one button that links it.
export function ConnectPage({ approval }: { approval: Approval }): ReactNode {
  const { name, mine, whose } = useRequest(approval)
  const who = useStore((s) => s.agents.find((a) => a.id === approval.agentId)?.name ?? L('ui.leve.connect.colleague'))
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
        <Back to={{ kind: 'home' }} label={L('ui.leve.connect.home')} />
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
              <h1 className="lv-decide__h1">{approval.state === 'pending' ? L('ui.leve.connect.whoNeedsWhoseSAccount', { who, whose }) : `${settledWords(approval, name, mine, whose)}.`}</h1>
              <p className="lv-decide__lead">
                {approval.state === 'pending'
                  ? L('ui.leve.connect.onlyWhoseLinksTheirOwnAccount', { whose })
                  : linked
                    ? L('ui.leve.connect.whoGoesOnWithItInYourRequests', { who })
                    : L('ui.leve.connect.whoGoesOnWithoutYourAccount', { who })}
              </p>
            </div>
          </header>
          <div className="lv-decide__actions">
            <button className="lv-btn lv-btn--go lv-btn--tall" onClick={() => navigate({ kind: 'home' })}>
              {L('ui.leve.connect.backToHome')}
            </button>
            {mine && (
              <button className="lv-btn lv-btn--tall lv-btn--no" onClick={toTalk}>
                {L('ui.leve.connect.seeInTheConversation')}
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
      <Back to={{ kind: 'home' }} label={L('ui.leve.connect.home')} />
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
            <h1 className="lv-decide__h1">{L('ui.leve.connect.whoNeedsOwnservice2', { who, ownService: ownService(name, 'of'), ownService2: ownService(name, 'your') })}</h1>
            <p className="lv-decide__lead">
              {approval.why} {L('ui.leve.connect.hereEachPersonLinksTheir')}
            </p>
          </div>
        </header>
        {c && (
          <section className="lv-set" aria-labelledby="lv-con-what">
            <h2 id="lv-con-what" className="lv-set__head">
              {L('ui.leve.connect.whatTheColleaguesWillBeAble')}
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
          <strong>{L('ui.leve.connect.itIsOnlyYours')}</strong>{' '}
          {L('ui.leve.connect.colleaguesUseItInYourRequests')}
        </p>
        {partner && <p className="lvt-h-quiet">{partner}</p>}
        {byToken && <input className="lv-mine__token" type="password" autoComplete="new-password" spellCheck={false} aria-label={L('ui.leve.connect.yourNameToken', { name })} value={token} placeholder={L('ui.leve.connect.pasteYourToken')} onChange={(e) => setToken(e.target.value)} />}
        {error && <p className="lv-draft__error">{error}</p>}
        <div className="lv-decide__actions">
          <button type="submit" className="lv-btn lv-btn--go lv-btn--tall lv-btn--yes" disabled={busy || (byToken && !token.trim())}>
            {busy ? L('ui.leve.connect.connecting') : L('ui.leve.connect.connectOwnservice', { ownService: ownService(name, 'my') })}
          </button>
          <button
            type="button"
            className="lv-btn lv-btn--tall lv-btn--no"
            disabled={busy}
            onClick={ownClick(() => void decideApproval(approval.id, 'refused').then((ok) => ok && navigate({ kind: 'home' })))}
          >
            {L('ui.leve.connect.notNow')}
          </button>
        </div>
        <span className="lvt-h-quiet">
          {started
            ? L('ui.leve.connect.finishSigningInInTheBrowser2')
            : L('ui.leve.connect.youCanDisconnectItWhenever')}
        </span>
      </form>
    </div>
  )
}
