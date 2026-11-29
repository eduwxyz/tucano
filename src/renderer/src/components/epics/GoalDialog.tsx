// A new goal (or editing one): one sentence, then "how will we know", in the person's words. The three ways
// of knowing are written as sentences, never named; the optional "without letting it get worse" is a guard.
import { useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { MAX_GOAL_TITLE, type Goal, type GoalInput, type Measure, type MeasureHow } from '../../../../shared/goals'
import type { Schedule } from '../../../../shared/types'
import { call } from '../../rpc'
import { toast, type Agent } from '../../store'
import { act } from './epics'
import { LeaveAsk, useLeaveAsk } from './LeaveAsk'
import { WhenPick } from './WhenPick'

type Errors = Partial<Record<'title' | 'label' | 'start' | 'target' | 'agent' | 'glabel' | 'glimit', string>>

const num = (s: string): number | undefined => {
  const n = Number(s.trim().replace(',', '.'))
  return s.trim() && Number.isFinite(n) ? n : undefined
}

export function GoalDialog({ goal, team, onClose, onSaved }: { goal?: Goal; team: Agent[]; onClose: () => void; onSaved: (g: Goal) => void }): ReactNode {
  const m = goal?.measure
  const [title, setTitle] = useState(goal?.title ?? '')
  const [how, setHow] = useState<MeasureHow>(m?.how ?? 'work')
  const [label, setLabel] = useState(m?.label ?? '')
  const [start, setStart] = useState(m?.start !== undefined ? String(m.start) : '')
  const [target, setTarget] = useState(m?.target !== undefined ? String(m.target) : '')
  const [agentMeasures, setAgentMeasures] = useState(!!m?.agentId)
  const [agentId, setAgentId] = useState(m?.agentId ?? team[0]?.id ?? '')
  const [schedule, setSchedule] = useState<Schedule>(m?.schedule ?? { days: [1], time: '09:00' })
  const [guardOn, setGuardOn] = useState(!!goal?.guard)
  const [glabel, setGlabel] = useState(goal?.guard?.label ?? '')
  const [gdir, setGdir] = useState<'below' | 'above'>(goal?.guard?.direction ?? 'below')
  const [glimit, setGlimit] = useState(goal?.guard ? String(goal.guard.limit) : '')
  const [errors, setErrors] = useState<Errors>({})
  const [busy, setBusy] = useState(false)
  const noAgents = team.length === 0
  const byAgent = how === 'check' || (how === 'number' && agentMeasures)
  // Typed text counts as unsaved once any field differs from how the dialog opened.
  const fields = JSON.stringify([title, how, label, start, target, agentMeasures, agentId, schedule, guardOn, glabel, gdir, glimit])
  const [opened] = useState(fields)
  const { asking, tryClose, stay } = useLeaveAsk(fields !== opened, busy, onClose)

  const submit = async (): Promise<void> => {
    const err: Errors = {}
    if (!title.trim()) err.title = L('Escreva em uma frase o que você quer alcançar.', 'Write in one sentence what you want to reach.')
    if (how !== 'work' && !label.trim()) err.label = how === 'number' ? L('Diga qual é o número, por exemplo “vendas do mês”.', 'Say which number it is, for example “sales this month”.') : L('Escreva a condição com suas palavras.', 'Write the condition in your own words.')
    if (how === 'number') {
      if (num(start) === undefined) err.start = L('Escreva um número.', 'Type a number.')
      if (num(target) === undefined) err.target = L('Escreva um número.', 'Type a number.')
      else if (num(start) === num(target)) err.target = L('A meta precisa ser diferente de onde está hoje.', 'The target has to differ from where it is today.')
    }
    if (byAgent && !agentId) err.agent = L('Escolha quem vai medir.', 'Pick who will measure it.')
    if (guardOn && how !== 'work') {
      if (!glabel.trim()) err.glabel = L('Diga o que não pode piorar.', "Say what can't get worse.")
      if (num(glimit) === undefined) err.glimit = L('Escreva o limite, só com números.', 'Type the limit, numbers only.')
    }
    setErrors(err)
    if (Object.keys(err).length) return
    const measure: Measure =
      how === 'work'
        ? { how }
        : { how, label: label.trim(), ...(m?.unit ? { unit: m.unit } : {}), ...(how === 'number' ? { start: num(start)!, target: num(target)! } : {}), ...(byAgent ? { agentId, schedule } : {}), ...(m?.routineId && byAgent ? { routineId: m.routineId } : {}) }
    const input: GoalInput = {
      ...(goal ? { id: goal.id } : {}),
      title: title.trim(),
      measure,
      ...(guardOn && how !== 'work' ? { guard: { label: glabel.trim(), limit: num(glimit)!, direction: gdir } } : goal ? { guard: null } : {})
    }
    setBusy(true)
    const r = await act(() => call('saveGoal', input), L('Não consegui salvar o objetivo.', "I couldn't save the goal."))
    setBusy(false)
    if (!r) return
    const name = byAgent ? (team.find((a) => a.id === agentId)?.name ?? '') : ''
    toast(goal ? L('Objetivo salvo.', 'Goal saved.') : name ? L(`Objetivo criado. ${name} faz as medições no horário combinado.`, `Goal created. ${name} takes the readings at the time you set.`) : L('Objetivo criado. Agora crie os épicos que levam até ele.', 'Goal created. Now add the epics that lead to it.'))
    onSaved(r.value)
  }

  const opt = (id: MeasureHow, head: string, small: string, disabled = false): ReactNode => (
    <button type="button" className="ng-opt" role="radio" aria-checked={how === id} disabled={disabled} onClick={() => setHow(id)}>
      <span className="rd" />
      <span><b>{head}</b><small>{small}</small></span>
    </button>
  )
  const agentSelect = (
    <>
      <label htmlFor="ng-agent">{L('Quem mede?', 'Who measures it?')}</label>
      <select id="ng-agent" value={agentId} onChange={(e) => setAgentId(e.target.value)} aria-invalid={!!errors.agent}>
        {team.map((a) => <option key={a.id} value={a.id}>{a.name}{a.role ? ` · ${a.role}` : ''}</option>)}
      </select>
      {errors.agent && <div className="ng-err" role="alert">{errors.agent}</div>}
      <div className="lbl">{L('Quando?', 'When?')}</div>
      <WhenPick value={schedule} onChange={setSchedule} />
    </>
  )

  return (
    <>
      <div className="rv-shade" onClick={tryClose} />
      <div className="ng" role="dialog" aria-modal="true" aria-label={goal ? L('Editar objetivo', 'Edit goal') : L('Novo objetivo', 'New goal')}>
        <div className="ng-body">
          <h3>{goal ? L('Editar objetivo', 'Edit goal') : L('Novo objetivo', 'New goal')}</h3>
          <label htmlFor="ng-what">{L('O que você quer alcançar?', 'What do you want to reach?')}</label>
          <input id="ng-what" type="text" value={title} maxLength={MAX_GOAL_TITLE} autoFocus aria-invalid={!!errors.title} placeholder={L('Ex.: clientes saem satisfeitos do atendimento', 'E.g.: customers leave support satisfied')} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && void submit()} />
          {errors.title && <div className="ng-err" role="alert">{errors.title}</div>}

          <div className="lbl" id="ng-how">{L('Como vamos saber que chegamos?', 'How will we know we got there?')}</div>
          <div className="ng-opts" role="radiogroup" aria-labelledby="ng-how">
            {opt('work', L('Quando os épicos deste objetivo estiverem aceitos', "When this goal's epics are accepted"), L('O Quadro conta sozinho, a cada entrega aceita.', 'The board counts by itself, with every delivery accepted.'))}
            {opt('number', L('Quando um número chegar à meta', 'When a number reaches the target'), L('Você ou um agente anota o número de tempos em tempos.', 'You or an agent write the number down every so often.'))}
            {how === 'number' && (
              <div className="ng-sub">
                <label htmlFor="ng-label">{L('Qual é o número?', 'Which number is it?')}</label>
                <input id="ng-label" type="text" value={label} maxLength={120} aria-invalid={!!errors.label} placeholder={L('Ex.: nota do atendimento', 'E.g.: support score')} onChange={(e) => setLabel(e.target.value)} />
                {errors.label && <div className="ng-err" role="alert">{errors.label}</div>}
                <div className="ng-row">
                  <div>
                    <label htmlFor="ng-start">{L('Onde está hoje?', 'Where is it today?')}</label>
                    <input id="ng-start" type="number" step="any" inputMode="decimal" value={start} aria-invalid={!!errors.start} onChange={(e) => setStart(e.target.value)} />
                    {errors.start && <div className="ng-err" role="alert">{errors.start}</div>}
                  </div>
                  <div>
                    <label htmlFor="ng-target">{L('Qual é a meta?', 'What is the target?')}</label>
                    <input id="ng-target" type="number" step="any" inputMode="decimal" value={target} aria-invalid={!!errors.target} onChange={(e) => setTarget(e.target.value)} />
                    {errors.target && <div className="ng-err" role="alert">{errors.target}</div>}
                  </div>
                </div>
                <div className="lbl">{L('Quem anota o número?', 'Who writes the number down?')}</div>
                <div className="ng-guard">
                  <button type="button" className="ng-tag" aria-pressed={!agentMeasures} onClick={() => setAgentMeasures(false)}>{L('Eu mesmo', 'Me')}</button>
                  <button type="button" className="ng-tag" aria-pressed={agentMeasures} disabled={noAgents} onClick={() => setAgentMeasures(true)}>{L('Um agente, no horário', 'An agent, on a schedule')}</button>
                </div>
                {agentMeasures && agentSelect}
              </div>
            )}
            {opt('check', L('Quando uma condição valer', 'When a condition holds'), noAgents ? L('Precisa de um agente no time para conferir.', 'Needs an agent on the team to check it.') : L('Um agente confere de tempos em tempos e mostra a prova.', 'An agent checks every so often and shows the proof.'), noAgents)}
            {how === 'check' && (
              <div className="ng-sub">
                <label htmlFor="ng-cond">{L('Qual é a condição?', 'What is the condition?')}</label>
                <input id="ng-cond" type="text" value={label} maxLength={160} aria-invalid={!!errors.label} placeholder={L('Ex.: nenhum cliente espera mais de 1 dia por resposta', 'E.g.: no customer waits over 1 day for an answer')} onChange={(e) => setLabel(e.target.value)} />
                {errors.label && <div className="ng-err" role="alert">{errors.label}</div>}
                {agentSelect}
              </div>
            )}
          </div>

          {how !== 'work' && (
            <>
              <div className="lbl">{L('Sem deixar piorar', "Without letting it get worse")}<small>{L('Opcional. O objetivo não conta como alcançado se isto piorar.', "Optional. The goal doesn't count as reached if this gets worse.")}</small></div>
              {guardOn ? (
                <>
                  <input type="text" value={glabel} maxLength={120} aria-label={L('O que não pode piorar', "What can't get worse")} aria-invalid={!!errors.glabel} placeholder={L('Ex.: tempo de resposta', 'E.g.: response time')} onChange={(e) => setGlabel(e.target.value)} />
                  {errors.glabel && <div className="ng-err" role="alert">{errors.glabel}</div>}
                  <div className="ng-row" style={{ marginTop: 10 }}>
                    <select value={gdir} onChange={(e) => setGdir(e.target.value as 'below' | 'above')} aria-label={L('Direção', 'Direction')}>
                      <option value="below">{L('Precisa ficar abaixo de', 'Has to stay below')}</option>
                      <option value="above">{L('Precisa ficar acima de', 'Has to stay above')}</option>
                    </select>
                    <div>
                      <input type="number" step="any" inputMode="decimal" value={glimit} aria-label={L('Limite', 'Limit')} aria-invalid={!!errors.glimit} onChange={(e) => setGlimit(e.target.value)} />
                      {errors.glimit && <div className="ng-err" role="alert">{errors.glimit}</div>}
                    </div>
                  </div>
                  <div className="ng-guard" style={{ marginTop: 10 }}><button type="button" className="ng-tag" onClick={() => setGuardOn(false)}>{L('Tirar a proteção', 'Remove the guard')}</button></div>
                </>
              ) : (
                <div className="ng-guard"><button type="button" className="ng-tag" onClick={() => setGuardOn(true)}>+ {L('Adicionar uma proteção', 'Add a guard')}</button></div>
              )}
            </>
          )}
        </div>
        <div className="ng-foot">
          {asking ? (
            <LeaveAsk onStay={stay} onLeave={onClose} />
          ) : (
            <>
              <button className="bd-btn quiet" disabled={busy} onClick={tryClose}>{L('Cancelar', 'Cancel')}</button>
              <button className="bd-btn ink" disabled={busy} onClick={() => void submit()}>{goal ? L('Salvar', 'Save') : L('Criar objetivo', 'Create goal')}</button>
            </>
          )}
        </div>
      </div>
    </>
  )
}
