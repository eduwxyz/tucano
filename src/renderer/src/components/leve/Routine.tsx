// One routine, as Leve shows it (prototype "rotinas-2"): who does it, what was asked in their words,
// when it runs and the next time, the last times it ran with what came of each, and Fazer agora,
// Pausar and Apagar.
import { useEffect, useState, type ReactNode } from 'react'
import { L, locale } from '../../../../shared/lang'
import { amAdmin, loadOlder, messagesIn, navigate, removeRoutine, runRoutine, saveRoutine, toast, useStore } from '../../store'
import { RoutineOutside } from '../RoutineOutside'
import { RoutinePrompt } from '../RoutinePrompt'
import { scheduleWords } from '../routines-view'
import { AgentAvatar, Icon } from '../ui'
import { useNow } from './hooks'
import { clock, DAY, dayStart, firstLine } from './leve-data'
import { Back } from './Leve'

const when = (t: number, now: number): string =>
  dayStart(t) === dayStart(now) ? L(`hoje, ${clock(t)}`, `today, ${clock(t)}`) : dayStart(t) === dayStart(now) + DAY ? L(`amanhã, ${clock(t)}`, `tomorrow, ${clock(t)}`) : dayStart(t) === dayStart(now) - DAY ? L(`ontem, ${clock(t)}`, `yesterday, ${clock(t)}`) : `${new Date(t).toLocaleDateString(locale(), { weekday: 'short', day: '2-digit', month: '2-digit' }).replace('.', '')}, ${clock(t)}`

export function RoutinePage({ id }: { id: string }): ReactNode {
  const r = useStore((s) => s.routines.find((x) => x.id === id))
  const agent = useStore((s) => s.agents.find((a) => a.id === r?.agentId))
  const messages = useStore((s) => (r ? messagesIn(s, r.conversationId) : []))
  const now = useNow()
  const [sure, setSure] = useState(false)
  // Someone else's own routine, or the channel's for a member: its address is seen, not changed.
  const mayChange = useStore((s) => !r || amAdmin(s) || (r.scope !== 'channel' && (!r.owner || r.owner === s.you)))
  useEffect(() => {
    if (r) void loadOlder(r.conversationId)
  }, [r?.conversationId])
  const back = <Back to={{ kind: 'feito', tab: 'rotinas' }} label={L('Rotinas', 'Routines')} />
  if (!r)
    return (
      <div className="lv-page lv-narrow">
        {back}
        <p className="lv-calm">{L('Essa rotina não existe mais.', 'This routine no longer exists.')}</p>
      </div>
    )
  const off = !r.enabled
  const turn = (): void => void saveRoutine({ ...r, enabled: off }).catch((e: unknown) => toast(e instanceof Error ? e.message : String(e)))
  // Each time it ran: the routine's message, and what the agent answered to it.
  const runs = messages
    .filter((m) => m.author.kind === 'routine' && m.author.id === r.id)
    .map((m, i, all) => {
      // Its reply: the agent's, after it and before the next run (a routine's reply may not point back to it).
      const next = all[i + 1]?.at ?? Infinity
      const reply = messages.find((x) => x.author.kind === 'agent' && (x.run?.replyTo === m.id || (x.author.id === r.agentId && x.at >= m.at && x.at < next && !x.threadId)))
      return { at: m.at, id: m.id, reply }
    })
    .reverse()
    .slice(0, 5)
  const schedule = r.trigger ? L('Quando algo chega', 'When something arrives') : scheduleWords(r.schedule).replace(/^./, (c) => c.toUpperCase())
  return (
    <div className="lv-page lv-narrow lv-routine">
      {back}
      <header className="lv-routine__head">
        {agent && <AgentAvatar agent={agent} size={48} still />}
        <div className="grow">
          <h1 className="lv-title lv-routine__title">{r.name}</h1>
          <p className="lv-lead">
            {agent ? L(`Quem faz: ${agent.name}`, `Done by ${agent.name}`) : ''}
            {off && <span className="lv-tag lv-routine__tag">{L('pausada', 'paused')}</span>}
          </p>
        </div>
      </header>
      <section className="lv-card lv-draft lv-routine__card">
        <dl className="lv-draft__rows">
          <div>
            <dt>{L('O que você pediu', 'What you asked')}</dt>
            <dd>
              <RoutinePrompt text={r.prompt} className="lv-routine__prompt" buttonClass="lv-link" quote lines={8} perLine={64} />
            </dd>
          </div>
          <div>
            <dt>{L('Quando', 'When')}</dt>
            <dd>{schedule}</dd>
          </div>
          <div>
            <dt>{L('Próxima vez', 'Next time')}</dt>
            <dd>{off ? L('pausada: não roda até você voltar', 'paused: it won’t run until you resume it') : r.nextAt ? when(r.nextAt, now) : '—'}</dd>
          </div>
        </dl>
        <div className="lv-draft__foot">
          <span className="grow" />
          {sure ? (
            <>
              <span className="lv-draft__note">{L('Apagar essa rotina?', 'Delete this routine?')}</span>
              <button className="lv-btn" onClick={() => setSure(false)}>
                {L('Não', 'No')}
              </button>
              <button
                className="lv-btn lv-btn--bad"
                onClick={() => {
                  removeRoutine(r.id)
                  navigate({ kind: 'feito', tab: 'rotinas' })
                }}
              >
                {L('Apagar', 'Delete')}
              </button>
            </>
          ) : (
            <>
              <button className="lv-link lv-routine__delete" onClick={() => setSure(true)}>
                {L('Apagar', 'Delete')}
              </button>
              <button className="lv-btn" onClick={turn}>
                {off ? L('Voltar a fazer', 'Resume') : L('Pausar', 'Pause')}
              </button>
              <button className="lv-btn lv-btn--go" onClick={() => runRoutine(r.id)}>
                {L('Fazer agora', 'Do it now')}
              </button>
            </>
          )}
        </div>
      </section>
      {r.trigger?.kind === 'webhook' && (
        <section className="lv-sec">
          <RoutineOutside r={r} mayChange={mayChange} leve />
        </section>
      )}
      <section className="lv-sec">
        <h2 className="lv-h3">{L('Últimas vezes', 'Last times')}</h2>
        {runs.length === 0 ? (
          <p className="lv-calm">{r.lastAt ? L(`Rodou pela última vez ${when(r.lastAt, now)}.`, `Last ran ${when(r.lastAt, now)}.`) : L('Ainda não rodou.', 'It hasn’t run yet.')}</p>
        ) : (
          <div className="lv-list">
            {runs.map((x) => (
              <div key={x.id} className="lv-done">
                <span className="lv-done__at lv-routine__at">{when(x.at, now)}</span>
                <span className="lv-done__text">{x.reply ? firstLine(x.reply.text, 140) || L('Terminou.', 'Done.') : L('Sem resposta ainda.', 'No answer yet.')}</span>
                {x.reply?.run?.status === 'failed' && <span className="lv-dot" title={L('Não terminou', 'Did not finish')} />}
                <button className="lv-btn lv-btn--small" onClick={() => navigate({ kind: 'conversation', id: r.conversationId, message: x.reply?.id ?? x.id })}>
                  {L('Ver', 'See')}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
      <p className="lv-routine__tip">
        <Icon name="bubble" size={13} /> {L(`Pra mudar o que ela faz ou o horário, é só pedir ao Tuca: “muda a rotina ${r.name} pra sexta”.`, `To change what it does or when, just ask Tuca: “move the ${r.name} routine to Friday”.`)}
      </p>
    </div>
  )
}
