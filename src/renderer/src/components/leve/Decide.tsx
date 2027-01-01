// One approval on its own, as Leve shows it: who stopped and before what, the agent's browser when
// the step is a click there (the page as it is, the person can take over), what will be done in
// plain lines, and one bar with the buttons. A step that can't be undone says so, and has no
// "always allow": paying, buying, sending and deleting are always the person's.
// With a team, an approval someone else asked for also shows their own words, why it waits for me (I look
// after the colleague, answer for whoever does, or look after the Tucano) and a way to ask them about it.
// An ok on the person's own account (a service each person links) is theirs alone: it says so, and names no one else.
// So is a click in the colleague's browser as the person has it, in their own conversation with it. Taking the
// browser over is theirs there; the company's browser, used in groups, only whoever looks after the Tucano takes.
import { useState, type ReactNode } from 'react'
import { L, lang, locale } from '../../../../shared/lang'
import { amAdmin, browserAction, browserOf, browserProfiles, browserWhose, decideApproval, navigate, openExternal, openPair, personById, sendMessage, teamMode, toast, useStore } from '../../store'
import type { Approval, ApprovalSource, Message, Person } from '../../../../shared/types'
import { requesterDecides } from '../../../../shared/actions'
import { ownValue } from '../../../../shared/own-value'
import { ownClick } from '../../repeat-click'
import { toolWords } from '../Conversation'
import { BrowserCard } from '../Panel'
import { message as errorText } from '../Invite'
import { ServiceRequestCard } from '../ConnectorStore'
import { serviceAsked } from '../../../../shared/types'
import { asksAccount, asksKey, leveApp, leveArgs, leveWhat, noWayBack, verbOf } from './what'
import { ConnectPage } from './Connect'
import { KeyRequestCard } from '../Vault'
import { Icon } from '../ui'
import { Face } from './Home'
import { Back } from './Leve'
import { askOf } from './leve-data'
import { useNow } from './hooks'
import { PersonFace, firstName } from './team/bits'
import { isPaying, keeperOf, otherThan, untilWords, whenWords, whyMine, type Why } from './team/home-data'

// The usual fields by the words people use for them.
const KEYS = (): Record<string, string> => ({
  recipient_email: L('ui.leve.decide.to'),
  to: L('ui.leve.decide.to'),
  cc: L('ui.leve.decide.cc'),
  subject: L('ui.leve.decide.subject'),
  body: L('ui.leve.decide.text'),
  text: L('ui.leve.decide.text'),
  message: L('ui.leve.decide.message'),
  title: L('ui.leve.decide.title'),
  summary: L('ui.leve.decide.title'),
  start_datetime: L('ui.leve.decide.starts'),
  start_time: L('ui.leve.decide.starts'),
  end_datetime: L('ui.leve.decide.ends'),
  end_time: L('ui.leve.decide.ends'),
  location: L('ui.leve.decide.where'),
  description: L('ui.leve.decide.description')
})

// What the call carries, as a few readable lines: the short text values, not ids or JSON.
export function argLines(args: Record<string, unknown>, max = 5): { key: string; value: string }[] {
  const out: { key: string; value: string }[] = []
  for (const [k, v] of Object.entries(args)) {
    if (out.length >= max) break
    if (typeof v !== 'string' && typeof v !== 'number') continue
    const value = String(v).trim()
    if (!value || /^[0-9a-f-]{20,}$/i.test(value)) continue
    out.push({ key: ownValue(KEYS(), k.toLowerCase()) ?? toolWords(k), value: value.length > 160 ? `${value.slice(0, 159)}…` : value })
  }
  return out
}

// A money value the call carries (amount, valor, price, total), to show big beside what it is.
export function moneyOf(args: Record<string, unknown>): string | undefined {
  for (const [k, v] of Object.entries(args)) {
    if (!/^(amount|valor|value|price|preco|preço|total|quantia)$/i.test(k)) continue
    const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+([.,]\d+)?$/.test(v.trim()) ? Number(v.replace(',', '.')) : NaN
    if (!Number.isFinite(n)) continue
    const currency = typeof args['currency'] === 'string' && /^[A-Z]{3}$/.test(args['currency']) ? args['currency'] : lang() === 'pt' ? 'BRL' : 'USD'
    return n.toLocaleString(locale(), { style: 'currency', currency })
  }
  return undefined
}

const MONEY = /^(amount|valor|value|price|preco|preço|total|quantia|currency)$/i

// What will be done, as a card: what it is, the money big beside it, the call's lines, what the colleague
// checked (or why it asks) and where it got that from. `by`: the colleague's name, where someone other
// than the one deciding reads it ("De onde Beto tirou").
export function ApprovalCard({ approval, by, label }: { approval: Approval; by?: string; label?: string }): ReactNode {
  const args = leveArgs(approval)
  const lines = argLines(args).filter((l) => !MONEY.test(l.key))
  const money = moneyOf(args)
  return (
    <section className="lv-card lv-decide__what" aria-label={label}>
      <div className="lv-decide__head">
        <h2 className="lv-decide__title">{leveApp(approval) || leveWhat(approval)}</h2>
        {money && <span className="lv-decide__money">{money}</span>}
      </div>
      {lines.length > 0 && (
        <dl className="lv-decide__lines">
          {lines.map((l) => (
            <div key={l.key}>
              <dt>{capital(l.key)}</dt>
              <dd>{l.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {/* What it checked, in its words, and where it got that from (prototype "aprovar-v2"). Without a note, the why. */}
      {(approval.checked || approval.why) && <p className="lv-quote">{approval.checked || approval.why}</p>}
      {approval.sources?.length ? <Sources sources={approval.sources} by={by} /> : null}
    </section>
  )
}

// Open my conversation with a person: to ask about what they asked for.
export const talkTo = (personId: string): void => void openPair(personId).catch((e: unknown) => toast(errorText(e)))

// With a team: the person whose request this was, in their own words when I read where they asked.
function Asked({ person, ask, now }: { person: Person; ask?: Message; now: number }): ReactNode {
  return (
    <div className="lvt-h-asked">
      <PersonFace id={person.id} name={person.name} size={32} />
      <div className="lvt-h-asked__body">
        <span className="lvt-h-asked__who">
          <strong>{firstName(person.name)}</strong> {ask ? L('ui.leve.decide.askedWhenwords', { whenWords: whenWords(ask.at, now) }) : L('ui.leve.decide.asked')}
        </span>
        {ask?.text.trim() && <p className="lvt-h-asked__words">{ask.text.trim()}</p>}
      </div>
    </div>
  )
}

// Why someone else's request waits for me, in the orange note.
function whyWords(why: Why, paying: boolean, colleague: string, keeper: Person | undefined, now: number): string {
  const lead = paying ? L('ui.leve.decide.payingIsAlwaysUpToWhoever') : L('ui.leve.decide.thisOkBelongsToWhoeverLooks')
  const who = keeper ? firstName(keeper.name) : ''
  if (why.why === 'cover')
    return L('ui.leve.decide.leadAndWhoLooksAfterColleague', { lead, colleague, who, hasDelegateUntil: !!keeper?.delegateUntil, untilWords: keeper?.delegateUntil ? untilWords(keeper.delegateUntil, now) : undefined })
  if (why.why === 'admin') return L('ui.leve.decide.leadAndWhoLooksAfterColleague2', { lead, colleague, who })
  return L('ui.leve.decide.leadAndYouLookAfterColleague', { lead, colleague })
}

export function Decide({ id }: { id: string }): ReactNode {
  const approval = useStore((s) => s.approvals.find((a) => a.id === id) ?? s.inbox.approvals.find((a) => a.id === id))
  const name = useStore((s) => s.agents.find((a) => a.id === approval?.agentId)?.name ?? L('ui.leve.decide.agent'))
  const browser = useStore((s) => (approval ? browserOf(s, approval.agentId, approval.conversationId) : undefined))
  // Whose profile of the browser the click waits in: mine when it was asked in my own conversation with the agent.
  const whose = useStore((s) => browserWhose(s, browser ?? (approval?.account ? { person: approval.account } : undefined)))
  // Taking it over: my own is mine alone. With more people here, the company's is for whoever looks after the Tucano
  // (the core refuses anyone else), and the browser's card says so in the button's place.
  const mayTake = useStore((s) => whose === 'mine' || !browserProfiles(s) || amAdmin(s))
  // With a team, and asked by someone else: who, what they wrote, and why it is mine to decide.
  const asker = useStore((s) => (teamMode(s) && approval ? personById(s, otherThan(approval.requestedBy, s.you)) : undefined))
  const ask = useStore((s) => {
    if (!approval || !teamMode(s)) return undefined
    const list = s.messages[approval.conversationId] ?? []
    const reply = list.find((m) => m.id === approval.messageId)
    const found = reply ? askOf(list, reply) : undefined
    return found?.author.kind === 'person' && found.author.id === approval.requestedBy ? found : undefined
  })
  const why = useStore((s) => (approval && teamMode(s) ? whyMine(s, approval) : undefined))
  const keeper = useStore((s) => (approval && teamMode(s) ? keeperOf(s, approval.agentId) : undefined))
  // A kind of action the colleague leaves to whoever asked: they can give this ok themselves.
  const theirsToo = useStore((s) => !!approval && teamMode(s) && requesterDecides(s.agents.find((a) => a.id === approval.agentId), approval))
  const now = useNow()
  const [busy, setBusy] = useState(false)
  // A step with no way back, once allowed: what happened, said so, and the inverse when there is one.
  const [done, setDone] = useState<Approval | null>(null)
  // The person's own account on a service, asked for by a colleague: linked on its page, never allowed with a yes.
  if (approval && asksAccount(approval)) return <ConnectPage approval={approval} />
  if (approval && serviceAsked(approval))
    return (
      <div className="lv-page lv-narrow">
        <ServiceRequestCard approval={approval} />
      </div>
    )
  if (done) return <Done approval={done} name={name} />
  if (!approval || approval.state !== 'pending')
    return (
      <div className="lv-solo">
        <Back to={{ kind: 'home' }} label={L('ui.leve.decide.home')} />
        <div className="lv-solo__col">
          <p className="lv-calm">{approval ? L('ui.leve.decide.thisWasAlreadyDecided') : L('ui.leve.decide.thisRequestIsNoLongerHere')}</p>
        </div>
      </div>
    )
  // A key or a login: given on the Cofre's own card, never with a yes.
  if (asksKey(approval))
    return (
      <div className="lv-solo">
        <Back to={{ kind: 'home' }} label={L('ui.leve.decide.home')} />
        <div className="lv-solo__col">
          <header className="lv-decide__who">
            <Face agentId={approval.agentId} size={52} />
            <div className="grow">
              <h1 className="lv-decide__h1">{typeof approval.args['name'] === 'string' ? L('ui.leve.decide.nameNeedsAKey', { name }) : L('ui.leve.decide.nameNeedsALogin', { name })}</h1>
              <p className="lv-decide__lead">{L('ui.leve.decide.pasteItHereItIsKeptInTucano')}</p>
            </div>
          </header>
          <KeyRequestCard approval={approval} />
        </div>
      </div>
    )
  const inBrowser = approval.connectorId === 'navegador' && !!browser?.url
  const money = moneyOf(leveArgs(approval))
  const app = leveApp(approval)
  const what = leveWhat(approval)
  const verb = verbOf(approval)
  const yes = verb ? L('ui.leve.decide.goAhead', { verb }) : L('ui.leve.decide.goAhead2')
  const no = verb ? L('ui.leve.decide.dontVerb', { verb }) : L('ui.leve.decide.no')
  const decide = (d: 'approved' | 'refused'): void => {
    setBusy(true)
    void decideApproval(approval.id, d).then((ok) => {
      setBusy(false)
      if (!ok) return
      if (d === 'approved' && (noWayBack(approval) || (!!verb && NO_WAY_BACK.includes(verb)))) setDone(approval)
      else navigate({ kind: 'home' })
    })
  }
  const card = <ApprovalCard approval={approval} />
  // An action on my own account: mine alone to allow, whoever looks after the colleague or the Tucano.
  const own = !!approval.account
  // …or a click in the colleague's browser as I have it: no account of a service, the browser of my own conversation.
  const ownBrowser = own && approval.connectorId === 'navegador'
  const ownWhy = (
    <p className="lv-why">
      <strong>{L('ui.leve.decide.onlyYouDecide')}</strong>{' '}
      {ownBrowser
        ? L('ui.leve.decide.itIsInNameSBrowserWithYou', { name })
        : L('ui.leve.decide.itIsAnActionOnYourAccount', { name })}
    </p>
  )
  const asked = asker ? <Asked person={asker} ask={ask} now={now} /> : null
  const askThem = asker ? (
    <button className="lv-btn lv-btn--tall" onClick={() => talkTo(asker.id)}>
      {L('ui.leve.decide.askFirstname', { firstName: firstName(asker.name) })}
    </button>
  ) : null
  // Whoever asked sees it on their Início; and who else could decide it, said without naming anyone's part twice.
  const after = own ? null : asker ? (
    <span className="lvt-h-quiet">
      {L('ui.leve.decide.firstnameSeesOnHomeWhatYou', { firstName: firstName(asker.name) })}{' '}
      {why?.why === 'admin' && keeper
        ? L('ui.leve.decide.firstnameWhoLooksAfterName', { firstName: firstName(keeper.name), name })
        : L('ui.leve.decide.whoeverLooksAfterTucanoCan')}
      {theirsToo && ` ${L('ui.leve.decide.soCanFirstnameNameLeaves', { firstName: firstName(asker.name), name })}`}
    </span>
  ) : null

  // A step with no way back (prototype "Clique sem volta"): the page wide, what's on screen, one bar.
  if (approval.highRisk)
    return (
      <div className="lv-solo lv-solo--wide">
        <div className="lv-solo__top">
          <Back to={{ kind: 'home' }} label={L('ui.leve.decide.home')} />
          <button className="lv-solo__later" onClick={() => navigate({ kind: 'home' })}>
            {L('ui.leve.decide.decideLater')}
          </button>
        </div>
        <div className="lv-solo__col lv-solo__col--wide">
          <header className="lv-decide__who">
            <Face agentId={approval.agentId} size={48} />
            <div className="grow">
              <h1 className="lv-decide__h1 lv-decide__h1--risk">{verb ? L('ui.leve.decide.nameStoppedBeforeGoingAhead', { name, verb }) : L('ui.leve.decide.nameStoppedBeforeGoingOn', { name })}</h1>
              <p className="lv-decide__lead">{L('ui.leve.decide.everythingIsReadyThisStep')}</p>
            </div>
          </header>
          {asked}
          {inBrowser ? (
            <section className="lv-decide__browser" aria-label={L('ui.leve.decide.nameSBrowserStoppedAtThis', { name })}>
              <BrowserCard agentId={approval.agentId} conversationId={approval.conversationId} big />
            </section>
          ) : (
            card
          )}
          {own && ownWhy}
          <p className="lv-decide__lockline">
            <Icon name="lock" size={13} />
            {verb ? L('ui.leve.decide.capitalIsAlwaysUpToYouAfter', { capital: capital(verb) }) : L('ui.leve.decide.thisIsAlwaysUpToYouAfter')}
          </p>
          <div className="lv-bar-actions">
            <span className="lv-bar-actions__what">
              <strong>{money ?? what}</strong>
              <span>{money ? what : app}</span>
            </span>
            {inBrowser && mayTake && (
              <button className="lv-btn lv-btn--tall lv-btn--quiet" onClick={() => browserAction(approval.agentId, 'show', whose)}>
                {L('ui.leve.decide.illClickItMyself')}
              </button>
            )}
            {askThem}
            <button className="lv-btn lv-btn--tall" disabled={busy} onClick={ownClick(() => decide('refused'))}>
              {no}
            </button>
            <button className="lv-btn lv-btn--go lv-btn--tall lv-btn--yes" disabled={busy} onClick={ownClick(() => decide('approved'))}>
              {yes}
            </button>
          </div>
          {after}
        </div>
      </div>
    )

  // Any other approval (prototype "Precisa de você: a conta de luz"): who wants what, the card, why, three buttons.
  return (
    <div className="lv-solo">
      <Back to={{ kind: 'home' }} label={L('ui.leve.decide.home')} />
      <div className="lv-solo__col">
        <header className="lv-decide__who">
          <Face agentId={approval.agentId} size={52} />
          <div className="grow">
            <h1 className="lv-decide__h1">{L('ui.leve.decide.nameWantsToCharatWhat', { name, charAt: what.charAt(0).toLocaleLowerCase(locale()), what: what.slice(1) })}</h1>
            <p className="lv-decide__lead">{approval.checked && approval.why ? approval.why : ownBrowser ? L('ui.leve.decide.inNameSBrowserWithYouItNeeds', { name }) : own ? L('ui.leve.decide.onYourAccountItNeedsYour') : L('ui.leve.decide.itNeedsYourOkToGoOn')}</p>
          </div>
        </header>
        {asked}
        {inBrowser && (
          <section className="lv-decide__browser" aria-label={L('ui.leve.decide.nameSBrowserStoppedAtThis', { name })}>
            <BrowserCard agentId={approval.agentId} conversationId={approval.conversationId} big />
          </section>
        )}
        {card}
        {own ? (
          ownWhy
        ) : asker && why ? (
          <p className="lv-why lvt-h-why">
            <strong>{L('ui.leve.decide.whyItWaitsForYou')}</strong> {whyWords(why, isPaying(approval), name, keeper, now)}
          </p>
        ) : (
          <p className="lv-why">
            <strong>{L('ui.leve.decide.whyItWaitsForYou')}</strong>{' '}
            {(verb && ['pagar', 'comprar', 'enviar', 'apagar', 'transferir'].includes(verb)) || noWayBack(approval)
              ? L('ui.leve.decide.thatIsAlwaysUpToYouNameChecks', { verb, hasVerb: verb != null, name })
              : L('ui.leve.decide.nameAsksForYourOkBeforeChanging', { name })}
          </p>
        )}
        <div className="lv-decide__actions">
          <button className="lv-btn lv-btn--go lv-btn--tall lv-btn--yes" disabled={busy} onClick={ownClick(() => decide('approved'))}>
            {yes}
          </button>
          {askThem}
          {inBrowser && mayTake && (
            <button className="lv-btn lv-btn--tall" onClick={() => browserAction(approval.agentId, 'show', whose)}>
              {L('ui.leve.decide.illDoItMyself')}
            </button>
          )}
          <button className="lv-btn lv-btn--tall lv-btn--no" disabled={busy} onClick={ownClick(() => decide('refused'))}>
            {no}
          </button>
        </div>
        {after}
      </div>
    </div>
  )
}
const capital = (t: string): string => t.charAt(0).toLocaleUpperCase(locale()) + t.slice(1)

// "De onde tirei": each source a chip; one with a page opens it in the browser, one with a document opens it
// in Meus arquivos, and one without a link is its name only.
function Sources({ sources, by }: { sources: ApprovalSource[]; by?: string | undefined }): ReactNode {
  const open = (link: string): void => (/^https?:\/\//i.test(link) ? openExternal(link) : navigate({ kind: 'documents', doc: link }))
  return (
    <p className="lv-sources">
      <span className="lv-sources__lead">{by ? L('ui.leve.decide.whereByGotIt', { by }) : L('ui.leve.decide.whereIGotIt')}</span>
      {sources.map((s, i) =>
        s.link ? (
          <button key={i} className="lv-sources__chip is-link" title={/^https?:/i.test(s.link) ? s.link : undefined} onClick={() => open(s.link!)}>
            {s.name}
          </button>
        ) : (
          <span key={i} className="lv-sources__chip">
            {s.name}
          </span>
        )
      )}
    </p>
  )
}

// Verbs whose step has no way back from Tucano, and how each reads once done.
const NO_WAY_BACK = ['pagar', 'comprar', 'enviar', 'apagar', 'transferir', 'publicar']
const PAST: Record<string, string> = {
  pagar: 'ui.leve.decide.past.pagar',
  comprar: 'ui.leve.decide.past.comprar',
  enviar: 'ui.leve.decide.past.enviar',
  apagar: 'ui.leve.decide.past.apagar',
  transferir: 'ui.leve.decide.past.transferir',
  publicar: 'ui.leve.decide.past.publicar'
}

// After the ok on a step with no way back (prototype "Comprado"): it's done, it can't be undone here, and
// the inverse as a request of its own when there is one ("Pedir devolução").
function Done({ approval: decided, name }: { approval: Approval; name: string }): ReactNode {
  // The ok is kept at once; the call runs after it. What it says waits for how that ended.
  const approval = useStore((s) => s.approvals.find((a) => a.id === decided.id)) ?? decided
  const ended = approval.result ?? (approval.outcome ? 'done' : undefined)
  const verb = verbOf(approval)
  const what = leveWhat(approval)
  const args = leveArgs(approval)
  const money = moneyOf(args)
  const lines = argLines(args).filter((l) => !MONEY.test(l.key))
  const past = verb && PAST[verb] ? L(PAST[verb]) : L('ui.leve.decide.done')
  const [asked, setAsked] = useState(false)
  const giveBack = (): void => {
    setAsked(true)
    sendMessage(approval.conversationId, L('ui.leve.decide.iWantToReturnItWhatSeeHow', { what, hasMoney: !!money, money }))
    navigate({ kind: 'conversation', id: approval.conversationId })
  }
  return (
    <div className="lv-solo">
      <Back to={{ kind: 'home' }} label={L('ui.leve.decide.home')} />
      <div className="lv-solo__col">
        <header className="lv-decide__who">
          <span className={`lv-done-mark ${ended && ended !== 'done' ? 'is-bad' : ''}`} aria-hidden>
            <Icon name={ended && ended !== 'done' ? 'x' : 'check'} size={26} />
          </span>
          <div className="grow">
            {!ended ? (
              <>
                <h1 className="lv-decide__h1">{L('ui.leve.decide.doingItNow')}</h1>
                <p className="lv-decide__lead">{L('ui.leve.decide.nameGotYourOkAndIsDoingIt', { name })}</p>
              </>
            ) : ended === 'done' ? (
              <>
                <h1 className="lv-decide__h1">{past}.</h1>
                <p className="lv-decide__lead">{L('ui.leve.decide.nameWentAheadWithYourOk', { name })}</p>
              </>
            ) : (
              <>
                <h1 className="lv-decide__h1">{L('ui.leve.decide.itDidntWork')}</h1>
                <p className="lv-decide__lead">{approval.outcome || L('ui.leve.decide.nameTriedButCouldntSeeWhat', { name })}</p>
              </>
            )}
          </div>
        </header>
        <section className="lv-card lv-decide__what">
          <div className="lv-decide__head">
            <h2 className="lv-decide__title">{leveApp(approval) || what}</h2>
            {money && <span className="lv-decide__money">{money}</span>}
          </div>
          {lines.length > 0 && (
            <dl className="lv-decide__lines">
              {lines.map((l) => (
                <div key={l.key}>
                  <dt>{capital(l.key)}</dt>
                  <dd>{l.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </section>
        <p className="lv-decide__lockline">
          <Icon name="lock" size={13} /> {L('ui.leve.decide.thisCantBeUndoneFromTucano')}
          {verb === 'comprar' ? L('ui.leve.decide.ifYouChangeYourMindYouCan') : ''}
        </p>
        <div className="lv-decide__actions">
          <button className="lv-btn lv-btn--go lv-btn--tall" onClick={() => navigate({ kind: 'home' })}>
            {L('ui.leve.decide.backToHome')}
          </button>
          {verb === 'comprar' && (
            <button className="lv-btn lv-btn--tall" disabled={asked} onClick={giveBack}>
              {L('ui.leve.decide.askForAReturn')}
            </button>
          )}
          <button className="lv-btn lv-btn--tall lv-btn--no" onClick={() => navigate({ kind: 'conversation', id: approval.conversationId, message: approval.messageId })}>
            {L('ui.leve.decide.seeInTheConversation')}
          </button>
        </div>
      </div>
    </div>
  )
}
