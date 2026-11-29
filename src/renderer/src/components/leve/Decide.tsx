// One approval on its own, as Leve shows it: who stopped and before what, the agent's browser when
// the step is a click there (the page as it is, the person can take over), what will be done in
// plain lines, and one bar with the buttons. A step that can't be undone says so, and has no
// "always allow": paying, buying, sending and deleting are always the person's.
import { useState, type ReactNode } from 'react'
import { L, lang, locale } from '../../../../shared/lang'
import { browserAction, browserOf, decideApproval, navigate, openExternal, sendMessage, useStore } from '../../store'
import type { Approval, ApprovalSource } from '../../../../shared/types'
import { toolWords } from '../Conversation'
import { BrowserCard } from '../Panel'
import { asksKey, leveApp, leveArgs, leveWhat, noWayBack, verbOf } from './what'
import { KeyRequestCard } from '../Vault'
import { Icon } from '../ui'
import { Face } from './Home'
import { Back } from './Leve'

// The usual fields by the words people use for them.
const KEYS = (): Record<string, string> => ({
  recipient_email: L('Para', 'To'),
  to: L('Para', 'To'),
  cc: L('Cópia', 'Cc'),
  subject: L('Assunto', 'Subject'),
  body: L('Texto', 'Text'),
  text: L('Texto', 'Text'),
  message: L('Mensagem', 'Message'),
  title: L('Título', 'Title'),
  summary: L('Título', 'Title'),
  start_datetime: L('Começa', 'Starts'),
  start_time: L('Começa', 'Starts'),
  end_datetime: L('Termina', 'Ends'),
  end_time: L('Termina', 'Ends'),
  location: L('Onde', 'Where'),
  description: L('Descrição', 'Description')
})

// What the call carries, as a few readable lines: the short text values, not ids or JSON.
export function argLines(args: Record<string, unknown>, max = 5): { key: string; value: string }[] {
  const out: { key: string; value: string }[] = []
  for (const [k, v] of Object.entries(args)) {
    if (out.length >= max) break
    if (typeof v !== 'string' && typeof v !== 'number') continue
    const value = String(v).trim()
    if (!value || /^[0-9a-f-]{20,}$/i.test(value)) continue
    out.push({ key: KEYS()[k.toLowerCase()] ?? toolWords(k), value: value.length > 160 ? `${value.slice(0, 159)}…` : value })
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

export function Decide({ id }: { id: string }): ReactNode {
  const approval = useStore((s) => s.approvals.find((a) => a.id === id) ?? s.inbox.approvals.find((a) => a.id === id))
  const name = useStore((s) => s.agents.find((a) => a.id === approval?.agentId)?.name ?? L('O agente', 'The agent'))
  const browser = useStore((s) => (approval ? browserOf(s, approval.agentId) : undefined))
  const [busy, setBusy] = useState(false)
  // A step with no way back, once allowed: what happened, said so, and the inverse when there is one.
  const [done, setDone] = useState<Approval | null>(null)
  if (done) return <Done approval={done} name={name} />
  if (!approval || approval.state !== 'pending')
    return (
      <div className="lv-solo">
        <Back to={{ kind: 'home' }} label={L('Início', 'Home')} />
        <div className="lv-solo__col">
          <p className="lv-calm">{approval ? L('Isso já foi decidido.', 'This was already decided.') : L('Esse pedido não está mais aqui.', 'This request is no longer here.')}</p>
        </div>
      </div>
    )
  // A key or a login: given on the Cofre's own card, never with a yes.
  if (asksKey(approval))
    return (
      <div className="lv-solo">
        <Back to={{ kind: 'home' }} label={L('Início', 'Home')} />
        <div className="lv-solo__col">
          <header className="lv-decide__who">
            <Face agentId={approval.agentId} size={52} />
            <div className="grow">
              <h1 className="lv-decide__h1">{typeof approval.args['nome'] === 'string' ? L(`${name} precisa de uma chave`, `${name} needs a key`) : L(`${name} precisa de um login`, `${name} needs a login`)}</h1>
              <p className="lv-decide__lead">{L('Cole aqui: fica guardado no Tucano, e ninguém do time vê o que você colar.', 'Paste it here: it is kept in Tucano, and no one on the team sees what you paste.')}</p>
            </div>
          </header>
          <KeyRequestCard approval={approval} />
        </div>
      </div>
    )
  const inBrowser = approval.connectorId === 'navegador' && !!browser?.url
  const args = leveArgs(approval)
  const lines = argLines(args).filter((l) => !/^(amount|valor|value|price|preco|preço|total|quantia|currency)$/i.test(l.key))
  const money = moneyOf(args)
  const app = leveApp(approval)
  const what = leveWhat(approval)
  const verb = verbOf(approval)
  const yes = verb ? L(`Pode ${verb}`, 'Go ahead') : L('Pode fazer', 'Go ahead')
  const no = verb ? L(`Não ${verb}`, `Don’t ${verb}`) : L('Não', 'No')
  const decide = (d: 'approved' | 'refused'): void => {
    setBusy(true)
    void decideApproval(approval.id, d).then((ok) => {
      setBusy(false)
      if (!ok) return
      if (d === 'approved' && (noWayBack(approval) || (!!verb && NO_WAY_BACK.includes(verb)))) setDone(approval)
      else navigate({ kind: 'home' })
    })
  }
  const card = (
    <section className="lv-card lv-decide__what">
      <div className="lv-decide__head">
        <h2 className="lv-decide__title">{app || what}</h2>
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
      {approval.sources?.length ? <Sources sources={approval.sources} /> : null}
    </section>
  )

  // A step with no way back (prototype "Clique sem volta"): the page wide, what's on screen, one bar.
  if (approval.highRisk)
    return (
      <div className="lv-solo lv-solo--wide">
        <div className="lv-solo__top">
          <Back to={{ kind: 'home' }} label={L('Início', 'Home')} />
          <button className="lv-solo__later" onClick={() => navigate({ kind: 'home' })}>
            {L('Decidir depois', 'Decide later')}
          </button>
        </div>
        <div className="lv-solo__col lv-solo__col--wide">
          <header className="lv-decide__who">
            <Face agentId={approval.agentId} size={48} />
            <div className="grow">
              <h1 className="lv-decide__h1 lv-decide__h1--risk">{verb ? L(`${name} parou antes de ${verb}.`, `${name} stopped before going ahead.`) : L(`${name} parou antes de continuar.`, `${name} stopped before going on.`)}</h1>
              <p className="lv-decide__lead">{L('Está tudo pronto. Esse passo não tem volta, então ele é seu.', 'Everything is ready. This step can’t be undone, so it’s yours.')}</p>
            </div>
          </header>
          {inBrowser ? (
            <section className="lv-decide__browser" aria-label={L('O navegador do agente, parado nesse passo', 'The agent’s browser, stopped at this step')}>
              <BrowserCard agentId={approval.agentId} big />
            </section>
          ) : (
            card
          )}
          <p className="lv-decide__lockline">
            <Icon name="lock" size={13} />
            {verb ? L(`${capital(verb)} é sempre com você. Depois do ok, desfazer só por fora do Tucano.`, `${capital(verb)} is always up to you. After your ok, undoing it is only outside Tucano.`) : L('Isso é sempre com você. Depois do ok, desfazer só por fora do Tucano.', 'This is always up to you. After your ok, undoing it is only outside Tucano.')}
          </p>
          <div className="lv-bar-actions">
            <span className="lv-bar-actions__what">
              <strong>{money ?? what}</strong>
              <span>{money ? what : app}</span>
            </span>
            {inBrowser && (
              <button className="lv-btn lv-btn--tall lv-btn--quiet" onClick={() => browserAction(approval.agentId, 'show')}>
                {L('Eu mesmo clico', 'I’ll click it myself')}
              </button>
            )}
            <button className="lv-btn lv-btn--tall" disabled={busy} onClick={() => decide('refused')}>
              {no}
            </button>
            <button className="lv-btn lv-btn--go lv-btn--tall lv-btn--yes" disabled={busy} onClick={() => decide('approved')}>
              {yes}
            </button>
          </div>
        </div>
      </div>
    )

  // Any other approval (prototype "Precisa de você: a conta de luz"): who wants what, the card, why, three buttons.
  return (
    <div className="lv-solo">
      <Back to={{ kind: 'home' }} label={L('Início', 'Home')} />
      <div className="lv-solo__col">
        <header className="lv-decide__who">
          <Face agentId={approval.agentId} size={52} />
          <div className="grow">
            <h1 className="lv-decide__h1">{L(`${name} quer ${what.charAt(0).toLowerCase()}${what.slice(1)}`, `${name} wants to ${what.charAt(0).toLowerCase()}${what.slice(1)}`)}</h1>
            <p className="lv-decide__lead">{approval.checked && approval.why ? approval.why : L('Precisa do seu ok pra seguir.', 'It needs your ok to go on.')}</p>
          </div>
        </header>
        {inBrowser && (
          <section className="lv-decide__browser" aria-label={L('O navegador do agente, parado nesse passo', 'The agent’s browser, stopped at this step')}>
            <BrowserCard agentId={approval.agentId} big />
          </section>
        )}
        {card}
        <p className="lv-why">
          <strong>{L('Por que espera você:', 'Why it waits for you:')}</strong>{' '}
          {(verb && ['pagar', 'comprar', 'enviar', 'apagar', 'transferir'].includes(verb)) || noWayBack(approval)
            ? L(`${verb ?? 'isso'} é sempre com você. ${name} confere e deixa pronto, mas isso só acontece com o seu ok.`, `that is always up to you. ${name} checks it and gets it ready, but it only happens with your ok.`)
            : L(`${name} pede o seu ok antes de mudar algo fora do Tucano, como vocês combinaram.`, `${name} asks for your ok before changing something outside Tucano, as you agreed.`)}
        </p>
        <div className="lv-decide__actions">
          <button className="lv-btn lv-btn--go lv-btn--tall lv-btn--yes" disabled={busy} onClick={() => decide('approved')}>
            {yes}
          </button>
          {inBrowser && (
            <button className="lv-btn lv-btn--tall" onClick={() => browserAction(approval.agentId, 'show')}>
              {L('Eu mesmo faço', 'I’ll do it myself')}
            </button>
          )}
          <button className="lv-btn lv-btn--tall lv-btn--no" disabled={busy} onClick={() => decide('refused')}>
            {no}
          </button>
        </div>
      </div>
    </div>
  )
}
const capital = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1)

// "De onde tirei": each source a chip; one with a page opens it in the browser, one with a document opens it
// in Meus arquivos, and one without a link is its name only.
function Sources({ sources }: { sources: ApprovalSource[] }): ReactNode {
  const open = (link: string): void => (/^https?:\/\//i.test(link) ? openExternal(link) : navigate({ kind: 'documents', doc: link }))
  return (
    <p className="lv-sources">
      <span className="lv-sources__lead">{L('De onde tirei:', 'Where I got it:')}</span>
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
const PAST: Record<string, [string, string]> = {
  pagar: ['Pago', 'Paid'],
  comprar: ['Comprado', 'Bought'],
  enviar: ['Enviado', 'Sent'],
  apagar: ['Apagado', 'Deleted'],
  transferir: ['Transferido', 'Transferred'],
  publicar: ['Publicado', 'Published']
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
  const lines = argLines(args).filter((l) => !/^(amount|valor|value|price|preco|preço|total|quantia|currency)$/i.test(l.key))
  const past = verb && PAST[verb] ? L(PAST[verb][0], PAST[verb][1]) : L('Feito', 'Done')
  const [asked, setAsked] = useState(false)
  const giveBack = (): void => {
    setAsked(true)
    sendMessage(approval.conversationId, L(`Quero devolver: ${what}${money ? ` (${money})` : ''}. Veja como pedir a devolução e me mostre antes de fazer.`, `I want to return it: ${what}${money ? ` (${money})` : ''}. See how to ask for a return and show me before doing it.`))
    navigate({ kind: 'conversation', id: approval.conversationId })
  }
  return (
    <div className="lv-solo">
      <Back to={{ kind: 'home' }} label={L('Início', 'Home')} />
      <div className="lv-solo__col">
        <header className="lv-decide__who">
          <span className={`lv-done-mark ${ended && ended !== 'done' ? 'is-bad' : ''}`} aria-hidden>
            <Icon name={ended && ended !== 'done' ? 'x' : 'check'} size={26} />
          </span>
          <div className="grow">
            {!ended ? (
              <>
                <h1 className="lv-decide__h1">{L('Fazendo agora…', 'Doing it now…')}</h1>
                <p className="lv-decide__lead">{L(`${name} recebeu o seu ok e está fazendo.`, `${name} got your ok and is doing it.`)}</p>
              </>
            ) : ended === 'done' ? (
              <>
                <h1 className="lv-decide__h1">{past}.</h1>
                <p className="lv-decide__lead">{L(`${name} seguiu com o seu ok.`, `${name} went ahead with your ok.`)}</p>
              </>
            ) : (
              <>
                <h1 className="lv-decide__h1">{L('Não deu certo.', 'It didn’t work.')}</h1>
                <p className="lv-decide__lead">{approval.outcome || L(`${name} tentou, mas não conseguiu. Veja na conversa o que aconteceu.`, `${name} tried, but couldn’t. See what happened in the conversation.`)}</p>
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
          <Icon name="lock" size={13} /> {L('Isso não se desfaz pelo Tucano.', 'This can’t be undone from Tucano.')}
          {verb === 'comprar' ? L(' Se mudar de ideia, dá pra pedir a devolução.', ' If you change your mind, you can ask for a return.') : ''}
        </p>
        <div className="lv-decide__actions">
          <button className="lv-btn lv-btn--go lv-btn--tall" onClick={() => navigate({ kind: 'home' })}>
            {L('Voltar pro Início', 'Back to Home')}
          </button>
          {verb === 'comprar' && (
            <button className="lv-btn lv-btn--tall" disabled={asked} onClick={giveBack}>
              {L('Pedir devolução', 'Ask for a return')}
            </button>
          )}
          <button className="lv-btn lv-btn--tall lv-btn--no" onClick={() => navigate({ kind: 'conversation', id: approval.conversationId, message: approval.messageId })}>
            {L('Ver na conversa', 'See in the conversation')}
          </button>
        </div>
      </div>
    </div>
  )
}
