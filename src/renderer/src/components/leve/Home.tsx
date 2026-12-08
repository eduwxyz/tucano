// Leve's Início: what needs me (one card each, with the buttons that settle it), the Tuca to ask
// anything, what the team did today, who is doing what now, and the team's numbers.
// With a team (more than one person), the same page says whose request each thing is, what of mine waits
// on someone else, who called me in a group, who asked today, and who I answer for.
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { isTeam, type Agent, type Approval } from '../../../../shared/types'
import { parseActor } from '../../../../shared/docs'
import { agentNow, type AgentNow } from '../../agent-card'
import { amAdmin, authorizeConnector, canDecide, channelTitle, chatWith, decideApproval, decideMemory, decideSkill, ensureTuca, navigate, personById, personName, sendMessage, teamMode, toast, useStore } from '../../store'
import { resetsIn } from '../../../../shared/quota-window'
import { asksAccount, asksKey, leveArgs, leveWhat, noWayBack, verbOf } from './what'
import { setComposerDraft, useDictation, VoiceButton } from '../Conversation'
import { AgentAvatar, Icon, TucaMark } from '../ui'
import { useDone, useNeeds, useNow, useWaiting } from './hooks'
import { ago, clock, dayStart, firstLine, greeting, longDate, stoppedWords, type Need } from './leve-data'
import { Numbers } from './Numbers'
import { moneyOf, talkTo } from './Decide'
import { PersonFace, firstName } from './team/bits'
import { askedToday, coveringFor, doneForMe, forLine, isPaying, keeperOf, otherThan, requestsWords, sinceWords, untilWords, whyMine } from './team/home-data'

// Ask the Tuca from anywhere: a new request of its own, and the page goes to it.
export async function askTuca(text: string): Promise<void> {
  const say = text.trim()
  if (!say) return
  const { conversationId } = await ensureTuca(undefined, true)
  sendMessage(conversationId, say)
  navigate({ kind: 'conversation', id: conversationId })
}

// A new request to the Tuca, nothing asked yet: his empty conversation (the one made before, if it is still
// empty), open and waiting for the first words. "+ Novo pedido" and "Nova conversa" both start here.
export function newRequest(): void {
  ensureTuca(undefined, true)
    .then(({ conversationId }) => navigate({ kind: 'conversation', id: conversationId }))
    .catch((e: unknown) => toast(`${L('Não consegui começar um pedido novo.', "I couldn't start a new request.")} ${e instanceof Error ? e.message : ''}`.trim()))
}

// A new conversation with the Tuca, the field already started: "Quero uma rotina: …".
export async function startWithTuca(start: string): Promise<void> {
  const { conversationId } = await ensureTuca(undefined, true)
  setComposerDraft(conversationId, start)
  navigate({ kind: 'conversation', id: conversationId })
}

// How many of what needs the person Início shows before "Ver as outras".
const FIRST_NEEDS = 5

// The kinds that always pass through the person, whatever the level: their lock says so on the card.
const ALWAYS = ['pagar', 'comprar', 'enviar', 'apagar', 'transferir']

const IDEAS = (): string[] => [L('Organiza a minha semana', 'Plan my week'), L('O que chegou de importante no meu e-mail?', 'What important came into my e-mail?'), L('Me lembra das contas que vencem este mês', 'Remind me of the bills due this month')]

export function Home(): ReactNode {
  const me = useStore((s) => s.me.name)
  const agents = useStore((s) => s.agents.filter(isTeam))
  const now = useNow()
  const needs = useNeeds()
  const { done } = useDone(1)
  // With a team: whoever looks after the Tucano reads what the whole company did (and can keep to their own
  // requests); everyone else, what was done for them.
  const team = useStore(teamMode)
  const admin = useStore(amAdmin)
  const you = useStore((s) => s.you)
  const routines = useStore((s) => s.routines)
  const conversations = useStore((s) => s.conversations)
  const names = useStore((s) => ({ you: s.you, people: s.people, me: s.me, former: s.former }))
  const waiting = useWaiting()
  const [onlyMine, setOnlyMine] = useState(false)
  // After months, dozens can wait: the first few here, the rest one click away, so what was done today
  // stays in sight.
  const [allNeeds, setAllNeeds] = useState(false)
  // "Precisa de você" folds: shut when nothing waits, open when something does. A click holds until it
  // goes from nothing to something (or back), and then the section opens or shuts again by itself.
  const [folded, setFolded] = useState<{ empty: boolean; open: boolean }>()
  const needsOpen = folded && folded.empty === (needs.length === 0) ? folded.open : needs.length > 0
  const shownNeeds = allNeeds ? needs : needs.slice(0, FIRST_NEEDS)
  const all = done.filter((d) => d.at >= dayStart(now))
  const today = team && (!admin || onlyMine) ? all.filter((d) => doneForMe(d, you, routines)) : all
  const forWhom = (d: (typeof done)[number]): string | undefined => {
    if (!team || (!admin && d.by === you)) return undefined
    return forLine(d, { you, routines, conversations }, (id) => firstName(personName(names, id)))
  }
  const fresh = agents.length > 0 && done.length === 0 && needs.length === 0 && waiting.pending.length + waiting.decided.length === 0
  return (
    <div className={`lv-page lv-home ${fresh ? 'is-first' : ''}`}>
      <header className="lv-hello">
        <span className="lv-kicker">{longDate(now)}</span>
        <h1 className="lv-title">{fresh ? L(`Boas-vindas, ${me.trim().split(/\s+/)[0] ?? ''}.`, `Welcome, ${me.trim().split(/\s+/)[0] ?? ''}.`) : greeting(now, me)}</h1>
        {fresh && <Newcomer agent={agents.at(-1)!} />}
      </header>
      <Ask ideas={!fresh} />
      {fresh ? (
        <FirstDay />
      ) : (
        <div className="lv-home__cols">
          <div className="lv-home__main">
            <section className={`lv-sec lv-acc ${needsOpen ? 'is-open' : ''} ${needs.length === 0 ? 'is-empty' : ''}`} aria-labelledby="lv-needs">
              <h2 id="lv-needs" className="lv-h2 lv-acc__h">
                <button type="button" className="lv-acc__head" aria-expanded={needsOpen} aria-controls="lv-needs-body" onClick={() => setFolded({ empty: needs.length === 0, open: !needsOpen })}>
                  <Icon name="chevron" size={13} />
                  <span>{L('Precisa de você', 'Needs you')}</span>
                  <span className="lv-count">{needs.length}</span>
                  {needs.length === 0 && !needsOpen && <span className="lv-acc__calm">{L('Nada esperando você', 'Nothing waiting on you')}</span>}
                </button>
              </h2>
              <div id="lv-needs-body" className="lv-acc__body" hidden={!needsOpen}>
                {needs.length === 0 ? (
                  <div className="lv-card lv-clear">
                    <span className="lv-clear__icon" aria-hidden>
                      <Icon name="check" size={16} />
                    </span>
                    <span className="lv-clear__text">
                      <b>{L('Nada esperando você', 'Nothing waiting on you')}</b>
                      <span>{L('O time segue sozinho. Quando alguém precisar de você, aparece aqui.', 'The team carries on. When someone needs you, it shows up here.')}</span>
                    </span>
                  </div>
                ) : (
                  <>
                    {shownNeeds.map((n) => (
                      <NeedCard key={n.key} need={n} now={now} />
                    ))}
                    {needs.length > FIRST_NEEDS && (
                      <button type="button" className="lv-more" aria-expanded={allNeeds} onClick={() => setAllNeeds(!allNeeds)}>
                        {allNeeds ? L('Mostrar só as primeiras', 'Show only the first ones') : L(`Ver as outras ${needs.length - FIRST_NEEDS}`, `See the other ${needs.length - FIRST_NEEDS}`)}
                      </button>
                    )}
                  </>
                )}
              </div>
            </section>
            {team && <WaitingOthers pending={waiting.pending} decided={waiting.decided} now={now} />}
            <section className="lv-sec lv-today" aria-labelledby="lv-today">
              <div className={`lv-sec__head ${team && admin ? 'lvt-h-today__head' : ''}`}>
                <h2 id="lv-today" className="lv-h3">
                  {!team ? L('Feito hoje', 'Done today') : admin ? L('Feito hoje na empresa', 'Done today in the company') : L('Feito hoje pra você', 'Done today for you')}
                </h2>
                {team && admin && (
                  <div className="lvt-h-filter" role="group" aria-label={L('Filtrar', 'Filter')}>
                    <button type="button" aria-pressed={!onlyMine} onClick={() => setOnlyMine(false)}>
                      {L('Todos', 'All')}
                    </button>
                    <button type="button" aria-pressed={onlyMine} onClick={() => setOnlyMine(true)}>
                      {L('Meus pedidos', 'My requests')}
                    </button>
                  </div>
                )}
              </div>
              {today.length === 0 ? (
                <p className="lv-calm">{L('Nada terminado hoje ainda.', 'Nothing finished today yet.')}</p>
              ) : (
                <div className="lv-list">
                  {today.slice(0, 6).map((d) => (
                    <DoneRow key={d.id} at={d.at} agentId={d.agentId} text={d.text} failed={d.failed} face={false} sub={forWhom(d)} onOpen={() => navigate({ kind: 'conversation', id: d.conversationId, message: d.id })} />
                  ))}
                </div>
              )}
            </section>
          </div>
          <aside className="lv-home__side">
            <TeamNow />
            {team && admin && <AskedToday now={now} />}
            {team && <Covering now={now} />}
            <Numbers />
          </aside>
        </div>
      )}
    </div>
  )
}

function Ask({ ideas = true }: { ideas?: boolean }): ReactNode {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const insert = (said: string): void => {
    setText((t) => (t.trim() ? `${t.trimEnd()} ${said}` : said))
    field.current?.focus()
  }
  const [voice, controls] = useDictation(insert, setNote, 'leve-ask')
  const go = (say: string): void => {
    if (!say.trim() || busy) return
    setBusy(true)
    void askTuca(say).finally(() => setBusy(false))
  }
  return (
    <div className="lv-ask">
      <form
        className="lv-ask__box"
        onSubmit={(e) => {
          e.preventDefault()
          go(text)
        }}
      >
        <TucaMark size={28} />
        <label className="sr-only" htmlFor="lv-ask">
          {L('Peça ao Tuca', 'Ask Tuca')}
        </label>
        <input id="lv-ask" ref={field} value={text} placeholder={L('Peça ao Tuca, do seu jeito', 'Ask Tuca, your way')} onChange={(e) => setText(e.target.value)} />
        <span className="lv-ask__voice">
          <VoiceButton controls={controls} state={voice} />
        </span>
        <button type="submit" className="lv-ask__go" aria-label={L('Enviar', 'Send')} disabled={!text.trim() || busy}>
          <Icon name="up" size={16} />
        </button>
      </form>
      {note && (
        <p className="lv-muted lv-ask__note" role="status">
          {note}
        </p>
      )}
      {ideas && (
        <div className="lv-chips">
          {IDEAS().map((i) => (
            <button key={i} className="lv-chip" onClick={() => go(i)}>
              {i}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function Face({ agentId, size = 40 }: { agentId?: string; size?: number }): ReactNode {
  const agent = useStore((s) => s.agents.find((a) => a.id === agentId))
  if (!agent) return <TucaMark size={size} />
  return <AgentAvatar agent={agent} size={size} still />
}

function NeedCard({ need, now }: { need: Need; now: number }): ReactNode {
  const name = useStore((s) => s.agents.find((a) => a.id === need.agentId)?.name ?? 'Tuca')
  const role = useStore((s) => s.agents.find((a) => a.id === need.agentId)?.role ?? '')
  const [busy, setBusy] = useState(false)
  // With a team: whose request it is (when not mine), why it is mine to decide, who called me and where.
  const team = useStore(teamMode)
  const you = useStore((s) => s.you)
  const asker = useStore((s) => (teamMode(s) ? personById(s, otherThan(need.approval?.requestedBy ?? need.question?.requestedBy, s.you)) : undefined))
  const why = useStore((s) => (teamMode(s) && need.approval ? whyMine(s, need.approval) : undefined))
  const caller = useStore((s) => (need.call ? firstName(personName(s, need.call.by)) : ''))
  const group = useStore((s) => (need.call ? s.conversations.find((c) => c.id === need.call!.conversationId) : undefined))
  const saver = need.file ? parseActor(need.file.doc.updatedBy) : undefined
  const saverName = useStore((s) => (saver?.kind === 'agent' ? (s.agents.find((a) => a.id === saver.id)?.name ?? '') : saver?.kind === 'person' ? firstName(personName(s, saver.id)) : ''))
  const open = (): void => (need.conversationId ? navigate({ kind: 'conversation', id: need.conversationId, message: need.messageId }) : undefined)
  const decide = (d: 'approved' | 'refused'): void => {
    if (!need.approval) return
    setBusy(true)
    void decideApproval(need.approval.id, d).finally(() => setBusy(false))
  }
  // Who, and what they look after: "Bia · Contas da casa". A service or the plan stops everyone: said by where it's fixed.
  const folderName = need.file?.folderPath.at(-1)
  const kicker =
    need.kind === 'service'
      ? L('Serviços ligados', 'Connected services')
      : need.kind === 'ai'
        ? L('Plano', 'Plan')
        : need.kind === 'call'
          ? L(`Grupo ${group ? channelTitle(group) : ''}`, `Group ${group ? channelTitle(group) : ''}`).trim()
          : need.kind === 'file'
            ? [saverName, L('Arquivos', 'Files'), folderName ? L(`pasta ${folderName}`, `folder ${folderName}`) : ''].filter(Boolean).join(' · ')
            : role
              ? `${name} · ${role}`
              : name
  let title = ''
  let text = need.text
  let actions: ReactNode = null
  let note: ReactNode = null
  const see = (): void => (need.approval ? navigate({ kind: 'decide', id: need.approval.id }) : open())
  if (need.kind === 'approval' && need.approval) {
    title = leveWhat(need.approval)
    // "Apagar a tarefa" → "apagar": the buttons and the lock say the verb, as the prototype does.
    const verb = verbOf(need.approval)
    const always = need.highRisk || noWayBack(need.approval) || (!!verb && ALWAYS.includes(verb))
    if (asksKey(need.approval)) {
      actions = (
        <button className="lv-btn lv-btn--go" onClick={see}>
          {L('Ver e responder', 'See and answer')}
        </button>
      )
    } else if (asksAccount(need.approval)) {
      // My own account on a service: its page says what linking it lets the colleagues do, and links it. Never a yes.
      actions = (
        <>
          <button className="lv-btn lv-btn--go" onClick={see}>
            {L('Ver e ligar', 'See and connect')}
          </button>
          <button className="lv-btn" disabled={busy} onClick={() => decide('refused')}>
            {L('Agora não', 'Not now')}
          </button>
        </>
      )
    } else if (asker) {
      // Someone else's request: their words and the reason are on the page, so the card goes there first.
      actions = (
        <>
          <button className="lv-btn lv-btn--go" onClick={see}>
            {L('Ver e decidir', 'See and decide')}
          </button>
          <button className="lv-btn" onClick={() => talkTo(asker.id)}>
            {L(`Perguntar pra ${firstName(asker.name)}`, `Ask ${firstName(asker.name)}`)}
          </button>
        </>
      )
    } else if (always) {
      actions = (
        <>
          <button className="lv-btn lv-btn--go" onClick={see}>
            {L('Ver e decidir', 'See and decide')}
          </button>
          <button className="lv-btn" disabled={busy} onClick={() => decide('refused')}>
            {verb ? L(`Não ${verb}`, `Don’t ${verb}`) : L('Não', 'No')}
          </button>
        </>
      )
    } else
      actions = (
        <>
          <button className="lv-btn lv-btn--go" disabled={busy} onClick={() => decide('approved')}>
            {verb ? L(`Pode ${verb}`, `Go ahead`) : L('Pode fazer', 'Go ahead')}
          </button>
          <button className="lv-btn" onClick={see}>
            {L('Ver', 'See')}
          </button>
        </>
      )
    if (asksAccount(need.approval) || need.approval.account)
      // On my own account: no one else's to link, or to allow, whoever looks after the colleague.
      note = (
        <span className="lv-lock">
          <Icon name="lock" size={12} /> {asksAccount(need.approval) ? L('A conta é só sua', 'The account is only yours') : L('Na sua conta: só você decide', 'On your account: only you decide')}
        </span>
      )
    else if (team && isPaying(need.approval))
      note = (
        <span className="lv-lock">
          <Icon name="lock" size={12} /> {L(`Pagar é com quem cuida de ${name}`, `Paying is up to whoever looks after ${name}`)}
        </span>
      )
    else if (team && why && (asker || why.why === 'asker'))
      note = (
        <span className="lv-lock">
          {why.why === 'asker'
            ? L('Você pediu, você decide', 'You asked, you decide')
            : why.why === 'cover'
              ? L(`Você responde por ${firstName(why.of.name)}`, `You answer for ${firstName(why.of.name)}`)
              : why.why === 'admin'
                ? L('Você cuida do Tucano', 'You look after Tucano')
                : L(`Você cuida de ${name}`, `You look after ${name}`)}
        </span>
      )
    else if (always)
      note = (
        <span className="lv-lock">
          <Icon name="lock" size={12} /> {verb ? L(`${verb.charAt(0).toUpperCase() + verb.slice(1)} é sempre com você`, `${verb} is always up to you`) : L('Isso é sempre com você', 'This is always up to you')}
        </span>
      )
  } else if (need.kind === 'question') {
    title = L(`${name} perguntou`, `${name} asked`)
    // Asked because of someone else's request, or where I don't read: it has a page of its own.
    const q = need.question
    const own = !!q && q.confirm !== 'pending' && (q.requestedBy !== you || !q.conversationId)
    actions = (
      <button className="lv-btn lv-btn--go" onClick={() => (own ? navigate({ kind: 'pergunta', id: q.id }) : open())}>
        {L('Responder', 'Answer')}
      </button>
    )
  } else if (need.kind === 'call' && need.call) {
    const call = need.call
    title = L(`${caller} chamou você`, `${caller} called you`)
    text = `“${firstLine(call.text, 200)}”`
    actions = (
      <button className="lv-btn lv-btn--go" onClick={() => navigate({ kind: 'conversation', id: call.conversationId, message: call.messageId })}>
        {L('Abrir o grupo', 'Open the group')}
      </button>
    )
  } else if (need.kind === 'file' && need.file) {
    const { doc, folderPath } = need.file
    const folder = folderPath.at(-1)
    title = doc.name
    const where = folder ? L(` na pasta ${folder}`, ` in the folder ${folder}`) : ''
    text = saverName ? L(`${saverName} guardou${where} e espera o seu sim.`, `${saverName} saved it${where} and waits for your yes.`) : L(`Guardado${where}, espera o seu sim.`, `Saved${where}, it waits for your yes.`)
    actions = (
      <button className="lv-btn lv-btn--go" onClick={() => navigate({ kind: 'documents', folder: doc.folderId, doc: doc.id })}>
        {L('Abrir o arquivo', 'Open the file')}
      </button>
    )
  } else if (need.kind === 'memory' && need.memory) {
    const memory = need.memory
    title = need.agentId ? L(`${name} percebeu`, `${name} noticed`) : L('Aprendi isto sobre você', 'I learned this about you')
    actions = (
      <>
        <button className="lv-btn lv-btn--go" onClick={() => decideMemory(memory.id, true)}>
          {L('Guardar', 'Keep')}
        </button>
        <button className="lv-btn" onClick={() => decideMemory(memory.id, false)}>
          {L('Não precisa', 'No need')}
        </button>
      </>
    )
  } else if (need.kind === 'skill' && need.skill) {
    const skill = need.skill
    title = L(`${name} aprendeu um jeito de fazer`, `${name} learned a way of doing it`)
    text = `${skill.name.replace(/-/g, ' ')}: ${skill.description}`
    actions = (
      <>
        <button className="lv-btn lv-btn--go" onClick={() => decideSkill(skill.id, true)}>
          {L('Guardar pra próxima vez', 'Keep it for next time')}
        </button>
        <button className="lv-btn" onClick={() => decideSkill(skill.id, false)}>
          {L('Não precisa', 'No need')}
        </button>
      </>
    )
  } else if (need.kind === 'service' && need.service) {
    const svc = need.service
    if (svc.status === 'needs_auth') {
      title = L(`Precisa entrar de novo no ${svc.name}`, `Sign in to ${svc.name} again`)
      text = L('Até você entrar, o time não consegue usar o que vem de lá.', 'Until you sign in, the team can’t use what comes from there.')
      actions = (
        <>
          <button className="lv-btn lv-btn--go" disabled={busy} onClick={() => { setBusy(true); authorizeConnector(svc.id); setTimeout(() => setBusy(false), 4000) }}>
            {L('Entrar de novo', 'Sign in again')}
          </button>
          <button className="lv-btn" onClick={() => navigate({ kind: 'connectors' })}>
            {L('Ver', 'See')}
          </button>
        </>
      )
    } else {
      title = L(`${svc.name} não está respondendo`, `${svc.name} isn’t answering`)
      text = L('O time tenta de novo sozinho. Se continuar assim, vale ligar de novo.', 'The team tries again by itself. If it stays like this, connect it again.')
      actions = (
        <button className="lv-btn lv-btn--go" onClick={() => navigate({ kind: 'connectors' })}>
          {L('Ver', 'See')}
        </button>
      )
    }
  } else if (need.kind === 'ai' && need.ai) {
    title = L(`A assinatura do ${need.ai.who} chegou no limite`, `Your ${need.ai.who} subscription hit its limit`)
    text = L(`O time para até ela voltar, ${resetsIn(need.ai.resetsAt, now)}.`, `The team waits until it’s back, ${resetsIn(need.ai.resetsAt, now)}.`)
    actions = (
      <button className="lv-btn lv-btn--go" onClick={() => navigate({ kind: 'settings' })}>
        {L('Ver o plano', 'See the plan')}
      </button>
    )
  } else if (need.kind === 'stopped') {
    title = L(`${name} parou no meio`, `${name} stopped halfway`)
    text = stoppedWords(need.status)
    actions = (
      <button className="lv-btn lv-btn--go" onClick={open}>
        {L('Ver o que houve', 'See what happened')}
      </button>
    )
  }
  return (
    <article className="lv-card lv-need">
      {need.call ? (
        <PersonFace id={need.call.by} size={40} />
      ) : saver?.kind === 'person' ? (
        <PersonFace id={saver.id} size={40} />
      ) : need.kind === 'file' && saver?.kind !== 'agent' ? (
        <span className="lvt-h-filetile" aria-hidden>
          <Icon name="doc" size={20} />
        </span>
      ) : (
        <Face agentId={saver?.kind === 'agent' ? saver.id : need.agentId} size={40} />
      )}
      <div className="lv-need__body">
        <div className="lv-need__meta">
          <span>
            {kicker}
            {asker && (
              <>
                {' · '}
                <span className="lvt-h-from">{L(`pedido de ${firstName(asker.name)}`, `${firstName(asker.name)}’s request`)}</span>
              </>
            )}
          </span>
          {need.kind !== 'service' && need.kind !== 'ai' && <span>{ago(need.at, now)}</span>}
        </div>
        <h3 className="lv-need__title">{title}</h3>
        {text && <p className="lv-need__text">{text}</p>}
        <div className="lv-need__actions">
          {actions}
          <span className="grow" />
          {note}
        </div>
      </div>
    </article>
  )
}

// `sub`: with a team, what it was for, under the line ("pedido de …", "rotina do grupo …").
export function DoneRow({ at, agentId, text, failed, face = true, sub, onOpen }: { at: number; agentId: string; text: string; failed?: boolean; face?: boolean; sub?: string | undefined; onOpen: () => void }): ReactNode {
  const name = useStore((s) => s.agents.find((a) => a.id === agentId)?.name ?? '')
  return (
    <div className={`lv-done ${sub ? 'lvt-h-done--for' : ''}`}>
      <span className="lv-done__at">{clock(at)}</span>
      {face && <Face agentId={agentId} size={20} />}
      <span className="lv-done__text">
        {sub ? (
          <>
            <span>
              <strong>{name}</strong> {text}
            </span>
            <span className="lvt-h-done__for">{sub}</span>
          </>
        ) : (
          <>
            <strong>{name}</strong> {text}
          </>
        )}
      </span>
      {failed && <span className="lv-dot" title={L('Não terminou', 'Did not finish')} />}
      <button className="lv-btn lv-btn--small" onClick={onOpen}>
        {L('Ver', 'See')}
      </button>
    </div>
  )
}

// Each one of the team, and what they're on now: working, waiting on me, or the next routine.
// With a team: for whom they work, who they wait on when it isn't me, and the way to the whole team.
const TEAM_ROWS = 6
function TeamNow(): ReactNode {
  const agents = useStore((s) => s.agents.filter(isTeam))
  const everyone = useStore((s) => s.agents)
  const messages = useStore((s) => s.messages)
  const routines = useStore((s) => s.routines)
  const approvals = useStore((s) => s.approvals)
  const team = useStore(teamMode)
  const names = useStore((s) => ({ you: s.you, people: s.people, me: s.me, former: s.former }))
  const all = useMemo(() => Object.values(messages).flat(), [messages])
  const now = useNow()
  if (!agents.length) return null
  const first = (id: string): string => firstName(personName(names, id))
  const doing = (a: Agent, n: AgentNow): string => {
    if (n.kind === 'working') {
      // What it's on, in the words it was asked: the last thing a person said there before it began.
      const asked = (messages[n.conversationId] ?? []).findLast((m) => m.author.kind === 'person' && m.at <= n.since)
      if (!asked) return L('Trabalhando agora', 'Working now')
      if (!team || asked.author.kind !== 'person') return L(`Fazendo: ${firstLine(asked.text, 60)}`, `Doing: ${firstLine(asked.text, 60)}`)
      return asked.author.id === names.you ? L(`Pra você: ${firstLine(asked.text, 60)}`, `For you: ${firstLine(asked.text, 60)}`) : L(`Pra ${first(asked.author.id)}: ${firstLine(asked.text, 60)}`, `For ${first(asked.author.id)}: ${firstLine(asked.text, 60)}`)
    }
    if (n.kind === 'waiting') {
      const pending = approvals.findLast((p) => p.agentId === a.id && p.state === 'pending')
      if (n.on === 'approval') {
        // With a team, an ok that isn't mine to give waits on whoever looks after the colleague.
        if (team && pending && !canDecide({ people: names.people, agents: everyone, you: names.you }, pending)) {
          const keeper = keeperOf({ agents: everyone, people: names.people }, a.id)
          return keeper ? L(`Esperando ${first(keeper.id)}: ${leveWhat(pending)}`, `Waiting for ${first(keeper.id)}: ${leveWhat(pending)}`) : L('Esperando um ok', 'Waiting for an ok')
        }
        return pending ? L(`Esperando você: ${leveWhat(pending)}`, `Waiting for you: ${leveWhat(pending)}`) : L('Esperando o seu ok', 'Waiting for your ok')
      }
      if (team && n.askedTo && n.askedTo !== names.you) return L(`Esperando a resposta de ${first(n.askedTo)}`, `Waiting for ${first(n.askedTo)}’s answer`)
      return L('Esperando a sua resposta', 'Waiting for your answer')
    }
    if (n.kind === 'limit') return L('No limite do mês', 'At the monthly limit')
    const next = routines.filter((r) => r.agentId === a.id && r.enabled && r.nextAt).sort((x, y) => x.nextAt! - y.nextAt!)[0]
    if (next?.nextAt) return dayStart(next.nextAt) === dayStart(now) ? L(`${next.name}, às ${clock(next.nextAt)}`, `${next.name}, at ${clock(next.nextAt)}`) : L(`Próxima: ${next.name}`, `Next: ${next.name}`)
    return L('Livre', 'Free')
  }
  const rows = agents.map((a) => ({ a, n: agentNow(a, all) }))
  // With a team the card holds a few: whoever is at work or waiting first, the rest behind "Ver todo o time".
  const rank = (n: AgentNow): number => (n.kind === 'working' ? 0 : n.kind === 'waiting' ? 1 : 2)
  const shown = team ? [...rows].sort((x, y) => rank(x.n) - rank(y.n)).slice(0, TEAM_ROWS) : rows
  return (
    <section className="lv-sec" aria-labelledby="lv-now">
      <h2 id="lv-now" className="lv-h2">
        {L('O time agora', 'The team now')}
      </h2>
      <div className="lv-card lv-rows">
        {shown.map(({ a, n }) => (
          <button key={a.id} className="lv-row" onClick={() => chatWith(a.id)}>
            <AgentAvatar agent={a} size={28} still />
            <span className="lv-row__text">
              <strong>{a.name}</strong>
              <span>{doing(a, n)}</span>
            </span>
            <Icon name="chevron" size={13} />
          </button>
        ))}
        {team && (
          <button className="lvt-h-more" onClick={() => navigate({ kind: 'time' })}>
            {L('Ver todo o time', 'See the whole team')}
            <span>{agents.length === 1 ? L('1 colega', '1 colleague') : L(`${agents.length} colegas`, `${agents.length} colleagues`)}</span>
          </button>
        )}
      </div>
    </section>
  )
}

// ---------- with a team ----------

const approvalTitle = (a: Approval): string => {
  const money = moneyOf(leveArgs(a))
  return money ? `${leveWhat(a)}: ${money}` : leveWhat(a)
}

// What I asked for that someone else has to allow: with whom it is and since when; and what they already
// decided today, so their answer shows where the wait was.
function WaitingOthers({ pending, decided, now }: { pending: Approval[]; decided: Approval[]; now: number }): ReactNode {
  const agents = useStore((s) => s.agents)
  const names = useStore((s) => ({ you: s.you, people: s.people, me: s.me, former: s.former }))
  if (pending.length + decided.length === 0) return null
  const first = (id: string): string => firstName(personName(names, id))
  const see = (a: Approval): ReactNode => (
    <button className="lv-btn lv-btn--small" onClick={() => navigate({ kind: 'espera', id: a.id })}>
      {L('Ver', 'See')}
    </button>
  )
  return (
    <section className="lv-sec" aria-labelledby="lvt-h-waiting">
      <div className="lv-sec__head">
        <h2 id="lvt-h-waiting" className="lv-h2">
          {pending.length ? L('Esperando outra pessoa', 'Waiting on someone else') : L('Decidido hoje nos seus pedidos', 'Decided today on your requests')}
        </h2>
        {pending.length > 0 && <span className="lv-count">{pending.length}</span>}
      </div>
      {pending.map((a) => {
        const keeper = keeperOf({ agents, people: names.people }, a.agentId)
        return (
          <div key={a.id} className="lv-card lvt-h-wait">
            <Face agentId={a.agentId} size={32} />
            <span className="lvt-h-wait__text">
              <strong>{approvalTitle(a)}</strong>
              <span>
                {L('Seu pedido, ', 'Your request, ')}
                <span className="lvt-h-from">{keeper ? L(`com ${first(keeper.id)}`, `with ${first(keeper.id)}`) : L('com quem cuida do Tucano', 'with whoever looks after Tucano')}</span>
                {`, ${sinceWords(a.createdAt, now)}.`}
              </span>
            </span>
            {see(a)}
          </div>
        )
      })}
      {decided.map((a) => (
        <div key={a.id} className="lv-card lvt-h-wait lvt-h-wait--decided">
          <Face agentId={a.agentId} size={32} />
          <span className="lvt-h-wait__text">
            <strong>{approvalTitle(a)}</strong>
            <span>
              <span className="lvt-h-from">{a.state === 'approved' ? L(`${first(a.decidedBy!)} deu o ok`, `${first(a.decidedBy!)} gave the ok`) : L(`${first(a.decidedBy!)} não deu o ok`, `${first(a.decidedBy!)} did not give the ok`)}</span>
              {a.decidedAt ? `, ${clock(a.decidedAt)}.` : '.'}
            </span>
          </span>
          {see(a)}
        </div>
      ))}
    </section>
  )
}

// Who asked the colleagues for something today, for whoever looks after the Tucano: only where they read.
function AskedToday({ now }: { now: number }): ReactNode {
  const messages = useStore((s) => s.messages)
  const names = useStore((s) => ({ you: s.you, people: s.people, me: s.me, former: s.former }))
  const rows = useMemo(() => askedToday(messages, now), [messages, now])
  const count = names.people.length
  return (
    <section className="lv-sec" aria-labelledby="lvt-h-asked-today">
      <h2 id="lvt-h-asked-today" className="lv-h2">
        {L('Quem pediu hoje', 'Who asked today')}
      </h2>
      <div className="lv-card lv-rows lvt-h-asked-today">
        {rows.length === 0 && <p className="lvt-h-asked-today__none">{L('Ninguém pediu nada hoje ainda.', 'No one asked for anything today yet.')}</p>}
        {rows.slice(0, 5).map((r) => (
          <div key={r.id} className="lvt-h-asked-today__row">
            <PersonFace id={r.id} name={personName(names, r.id)} size={28} />
            <span className="lvt-h-asked-today__name">{r.id === names.you ? L('Você', 'You') : firstName(personName(names, r.id))}</span>
            <span className="lvt-h-asked-today__n">{requestsWords(r.count)}</span>
          </div>
        ))}
        <button className="lvt-h-more" onClick={() => navigate({ kind: 'pessoas' })}>
          {L('Ver todas', 'See everyone')}
          <span>{count === 1 ? L('1 pessoa', '1 person') : L(`${count} pessoas`, `${count} people`)}</span>
        </button>
      </div>
    </section>
  )
}

// The people who left their questions and their oks with me, and until when.
function Covering({ now }: { now: number }): ReactNode {
  const people = useStore((s) => s.people)
  const you = useStore((s) => s.you)
  const of = coveringFor(people, you, now)
  if (!of.length) return null
  return (
    <>
      {of.map((p) => (
        <section key={p.id} className="lvt-h-cover">
          <div className="lvt-h-cover__head">
            <PersonFace id={p.id} name={p.name} size={28} />
            <h2>{L(`Você responde por ${firstName(p.name)} até ${untilWords(p.delegateUntil!, now)}`, `You answer for ${firstName(p.name)} until ${untilWords(p.delegateUntil!, now)}`)}</h2>
          </div>
          <p>{L(`As perguntas e os oks de ${firstName(p.name)} chegam aqui.`, `${firstName(p.name)}’s questions and oks come here.`)}</p>
          <button className="lvt-h-cover__see" onClick={() => navigate({ kind: 'pessoas' })}>
            {L('Ver', 'See')}
          </button>
        </section>
      ))}
    </>
  )
}

// ---------- the first day ----------

// The newest on the team, just arrived, under the greeting: their card opens with a click.
function Newcomer({ agent }: { agent: Agent }): ReactNode {
  return (
    <button className="lv-newcomer" onClick={() => navigate({ kind: 'agent', id: agent.id })}>
      <AgentAvatar agent={agent} size={40} still />
      <span className="lv-newcomer__text">
        <strong>{L(`${agent.name} acabou de chegar`, `${agent.name} just arrived`)}</strong>
        {agent.role && <span>{agent.role}</span>}
      </span>
      <Icon name="chevron" size={13} />
    </button>
  )
}

// The first day: three first requests, each one click from going to the Tuca, and where to connect
// the e-mail and the calendar the team will want.
function FirstDay(): ReactNode {
  const starts = [
    {
      t: L('Organizar a minha caixa de entrada', 'Sort my inbox'),
      s: L('Separa o que importa do resto e conta o que precisa de resposta.', 'Sets what matters apart and tells what needs an answer.'),
      ask: L('Organiza a minha caixa de entrada: separa o que importa e me diz o que precisa de resposta.', 'Sort my inbox: set apart what matters and tell me what needs an answer.'),
      icon: 'mail' as const
    },
    {
      t: L('Me contar a minha semana', 'Tell me my week'),
      s: L('Junta os compromissos e avisa do que está pra vencer.', 'Gathers the appointments and warns of what’s coming due.'),
      ask: L('Me conta a minha semana: os compromissos e o que está pra vencer.', 'Tell me my week: the appointments and what’s coming due.'),
      icon: 'calendar' as const
    },
    {
      t: L('Me lembrar de uma coisa', 'Remind me of something'),
      s: L('Na hora certa, do jeito que você pedir.', 'At the right time, the way you ask.'),
      ask: L('Me lembra de uma coisa: ', 'Remind me of something: '),
      icon: 'clock' as const,
      draft: true
    }
  ]
  return (
    <section className="lv-sec lv-first">
      <h2 className="lv-h2">{L('Comece por uma destas', 'Start with one of these')}</h2>
      <div className="lv-starts">
        {starts.map((x) => (
          <button key={x.t} className="lv-card lv-start" onClick={() => void (x.draft ? startWithTuca(x.ask) : askTuca(x.ask))}>
            <span className="lv-start__icon">
              <Icon name={x.icon} size={18} />
            </span>
            <strong>{x.t}</strong>
            <span className="lv-start__sub">{x.s}</span>
            <span className="lv-start__go">
              {L('Começar', 'Start')} <Icon name="forward" size={13} />
            </span>
          </button>
        ))}
      </div>
      <button className="lv-hint lv-hint--link" onClick={() => navigate({ kind: 'connectors' })}>
        <Icon name="link" size={13} /> {L('Pra o time ver o seu e-mail e a sua agenda, ligue os dois em Ajustes. Leva um minuto.', 'For the team to see your e-mail and calendar, connect them in Settings. It takes a minute.')}
      </button>
    </section>
  )
}
