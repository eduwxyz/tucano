// What the "Quanto falta" card says and draws: the sentence, the honest note under it, and the points of the
// chart. Two readings of the same drawing: the work left to accept going down to zero, and a number climbing
// (or falling) to its target. It never promises more than the points allow: too few points, no pace, a pace
// that goes the wrong way and a date too far to mean anything each have their own words.
import { L } from '../../../../shared/lang'
import { burnSeries, forecast, progressOf, type Epic, type Goal, type Reading } from '../../../../shared/goals'
import type { Task } from '../../../../shared/types'
import { dayLabel, fmt, withUnit } from './epics'

export interface ChartPoint {
  at: number
  value: number
  what: string // the hover's line
  more?: string
}
export interface ChartModel {
  kind: 'left' | 'climb'
  name: string
  points: ChartPoint[]
  target?: number // the goal line (a number goal)
  projection?: { at: number; what: string; more: string; far?: boolean } // where this pace lands (value: the target, or 0); far: past the chart's span, drawn to its edge
  marks: { n: number; at: number; title: string }[] // the day each epic was done
  nowLabel: string
  summary: string // for a screen reader
}
export interface Outlook {
  headline: string
  sub: string
  chart: ChartModel | null
}

const DAY = 86_400_000
const FAR = 365 * DAY // past this, a date means nothing
const SPAN = 120 * DAY // the chart shows at most this far past today; a later arrival is drawn at its edge
// A far arrival is said in the sub-line; the chart keeps its edge and its date only in words.
const farWords = (): string => L('Ainda longe: mais de 4 meses nesse ritmo', 'Still far: more than 4 months at this pace')
const dayOf = (at: number): number => {
  const d = new Date(at)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}
const none = (sub: string): Outlook => ({ headline: L('Ainda não dá para prever', "It's too early to tell"), sub, chart: null })

// What is left to accept in a group of tasks, day by day, and the day this pace reaches zero.
export function burnOutlook(tasks: Task[], now: number, who: string): Outlook {
  const series = burnSeries(tasks, now)
  if (!series.length) return none(L('Quando houver tarefas, o gráfico aparece aqui.', 'Once there are tasks, the chart shows up here.'))
  if (series.length < 2) return none(L('Com dois dias de trabalho já dá para ver o ritmo.', 'With two days of work the pace shows.'))
  const p = progressOf(tasks)
  const last = series[series.length - 1]!
  const days = series.length
  const points: ChartPoint[] = series.map((s) => ({ at: s.at, value: s.left, what: L(`${s.left} ${s.left === 1 ? 'tarefa falta' : 'tarefas faltam'}`, `${s.left} ${s.left === 1 ? 'task left' : 'tasks left'}`), more: dayLabel(s.at) }))
  const base: Omit<ChartModel, 'projection' | 'summary'> = { kind: 'left', name: L('Tarefas que faltam', 'Tasks left'), points, marks: [], nowLabel: L(`${last.left} ${last.left === 1 ? 'falta' : 'faltam'}`, `${last.left} left`) }
  const summaryBase = L(`Tarefas que faltam por dia: de ${series[0]!.left} em ${dayLabel(series[0]!.at)} para ${last.left} hoje.`, `Tasks left by day: from ${series[0]!.left} on ${dayLabel(series[0]!.at)} to ${last.left} today.`)
  if (last.left === 0) return { headline: L('Tudo aceito: o trabalho está pronto', 'All accepted: the work is done'), sub: L(`${p.accepted} ${p.accepted === 1 ? 'tarefa aceita' : 'tarefas aceitas'} em ${days} dias.`, `${p.accepted} ${p.accepted === 1 ? 'task' : 'tasks'} accepted in ${days} days.`), chart: { ...base, summary: summaryBase } }
  // The pace is what gets accepted per day, not the first day against today: an epic is rarely written in one
  // day, and the tasks added on the way would hide a pace that is there.
  const elapsed = last.at - series[0]!.at
  const at = p.accepted > 0 && elapsed > 0 ? last.at + (last.left * elapsed) / p.accepted : undefined
  const weak = days < 4 || p.accepted < 3
  const pace = weak ? L(`Estimativa ainda fraca: ${p.accepted} ${p.accepted === 1 ? 'aceita' : 'aceitas'} em ${days} dias.`, `Weak estimate for now: ${p.accepted} accepted in ${days} days.`) : L(`${p.accepted} aceitas em ${days} dias.`, `${p.accepted} accepted in ${days} days.`)
  if (at === undefined)
    return {
      headline: L('Ainda não dá para dizer quando termina', "It's too early to say when it ends"),
      sub: L('Nenhuma tarefa foi aceita ainda.', 'No task has been accepted yet.'),
      chart: { ...base, summary: summaryBase }
    }
  if (at - last.at > FAR) return { headline: L('Nesse ritmo, vai levar mais de um ano', 'At this pace it takes over a year'), sub: pace, chart: { ...base, summary: summaryBase } }
  const end = Math.max(last.at, dayOf(Math.ceil(at)))
  const far = end - last.at > SPAN
  return {
    headline: weak ? L(`Se continuar assim, ${who} chega por volta de ${dayLabel(end)}`, `If this pace holds, ${who} gets there around ${dayLabel(end)}`) : L(`Nesse ritmo, ${who} chega por volta de ${dayLabel(end)}`, `At this pace, ${who} arrives around ${dayLabel(end)}`),
    sub: far ? `${farWords()}. ${pace}` : pace,
    chart: { ...base, projection: { at: far ? last.at + SPAN : end, far, what: L('Chegada nesse ritmo', 'Arrival at this pace'), more: L('Muda a cada tarefa aceita', 'Changes with every accepted task') }, summary: L(`${summaryBase} Nesse ritmo chega a zero por volta de ${dayLabel(end)}.`, `${summaryBase} At this pace it reaches zero around ${dayLabel(end)}.`) }
  }
}

// A number goal: where the number has been, where it has to get, and when this pace gets there.
export function climbOutlook(goal: Goal, epics: Epic[], readings: Reading[]): Outlook {
  const target = goal.measure.target
  const name = goal.measure.label || L('O número', 'The number')
  if (target === undefined) return none(L('Falta dizer a meta para mostrar o caminho.', 'Set the target to show the way.'))
  if (readings.length < 2) return none(readings.length ? L('Falta mais uma medição para mostrar o ritmo.', 'One more reading shows the pace.') : L('Com duas medições do número, o gráfico aparece.', 'With two readings of the number, the chart shows up.'))
  const unit = goal.measure.unit
  const last = readings[readings.length - 1]!
  const first = readings[0]!
  const points: ChartPoint[] = readings.map((r) => ({ at: r.at, value: r.value, what: `${name}: ${withUnit(r.value, unit)}`, more: dayLabel(r.at) }))
  const marks = epics
    .map((e, i) => ({ e, n: i + 1 }))
    .filter(({ e }) => e.state === 'done' && e.doneAt !== undefined)
    .map(({ e, n }) => ({ n, at: e.doneAt!, title: e.title }))
  const from = goal.measure.start ?? first.value
  const reached = target >= from ? last.value >= target : last.value <= target
  const base: Omit<ChartModel, 'projection' | 'summary'> = { kind: 'climb', name, points, target, marks, nowLabel: L(`${fmt(last.value)} hoje`, `${fmt(last.value)} today`) }
  const summaryBase = L(`${name}: de ${fmt(first.value)} em ${dayLabel(first.at)} para ${fmt(last.value)} hoje. Meta ${fmt(target)}.`, `${name}: from ${fmt(first.value)} on ${dayLabel(first.at)} to ${fmt(last.value)} today. Target ${fmt(target)}.`)
  const weak = readings.length < 4 ? L(`Estimativa ainda fraca: só ${readings.length} medições.`, `Weak estimate for now: only ${readings.length} readings.`) : undefined
  const note = weak ?? (marks.length ? L('Os números marcam o dia em que cada épico foi concluído.', 'The numbers mark the day each epic was done.') : L('Cada ponto é uma medição.', 'Each point is a reading.'))
  if (reached) return { headline: L(`${name} chegou a ${withUnit(target, unit)}`, `${name} reached ${withUnit(target, unit)}`), sub: note, chart: { ...base, summary: summaryBase } }
  const at = forecast(points.map((x) => ({ at: x.at, value: x.value })), target)
  if (at === undefined) {
    const still = last.value === first.value
    return {
      headline: still ? L(`${name} está parado`, `${name} is standing still`) : L(`${name} está se afastando da meta`, `${name} is moving away from the target`),
      sub: L('Nesse ritmo a meta não chega. Vale olhar o que os épicos estão mudando.', "At this pace the target isn't reached. It's worth checking what the epics change."),
      chart: { ...base, summary: summaryBase }
    }
  }
  if (at - last.at > FAR) return { headline: L('Nesse ritmo, a meta ainda está longe: mais de um ano', 'At this pace the target is still far: over a year'), sub: note, chart: { ...base, summary: summaryBase } }
  const end = Math.max(last.at, dayOf(Math.ceil(at)))
  const far = end - last.at > SPAN
  const soft = readings.length < 4 // a few readings: the arrival is a guess, and the words say so
  return {
    headline: soft ? L(`Se continuar assim, ${name} chega a ${withUnit(target, unit)} por volta de ${dayLabel(end)}`, `If this pace holds, ${name} gets to ${withUnit(target, unit)} around ${dayLabel(end)}`) : L(`Nesse ritmo, ${name} chega a ${withUnit(target, unit)} por volta de ${dayLabel(end)}`, `At this pace, ${name} gets to ${withUnit(target, unit)} around ${dayLabel(end)}`),
    sub: far ? `${farWords()}. ${note}` : note,
    chart: { ...base, projection: { at: far ? last.at + SPAN : end, far, what: L('Chegada nesse ritmo', 'Arrival at this pace'), more: L('Muda a cada medição', 'Changes with every reading') }, summary: L(`${summaryBase} Nesse ritmo chega por volta de ${dayLabel(end)}.`, `${summaryBase} At this pace it arrives around ${dayLabel(end)}.`) }
  }
}
