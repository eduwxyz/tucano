// The days a person said something is due by ("mando a proposta até quinta", "I'll send it by Friday"),
// read with no model: it is how the app knows, for free, that a day someone set for themselves is here
// (src/core/reach.ts). It only points: whether it really was a commitment, and whether it was met, is for
// the model that reads the conversation after.
import { foldText } from '../shared/fold-text'

const DAY_WORDS: [RegExp, number][] = [
  [/\b(domingo|sunday|pazar)(ya|a)?\b/, 0],
  [/\b(segunda|monday|pazartesi)(ye|e)?\b/, 1],
  [/\b(terca|tuesday|sali)(ya|a)?\b/, 2],
  [/\b(quarta|wednesday|carsamba)(ya|a)?\b/, 3],
  [/\b(quinta|thursday|persembe)(ye|e)?\b/, 4],
  [/\b(sexta|friday|cuma)(ya|a)?\b/, 5],
  [/\b(sabado|saturday|cumartesi)(ye|e)?\b/, 6]
]
// "A segunda versão", "a quarta parte": an order, not a day.
const ORDINAL = /\b(segunda|terca|quarta|quinta|sexta) (versao|parte|vez|via|opcao|etapa|fase|rodada|tentativa|linha|pagina|coluna|pessoa|feature|tela|semana|mao)\b/g

const MONTHS = ['jan(?:eiro|uary)?|ocak', 'fev(?:ereiro)?|feb(?:ruary)?|subat', 'mar(?:co|ch|t)?', 'abr(?:il)?|apr(?:il)?|nisan', 'mai(?:o)?|may(?:is)?', 'jun(?:ho|e)?|haziran', 'jul(?:ho|y)?|temmuz', 'ago(?:sto)?|aug(?:ust)?|agustos', 'set(?:embro)?|sep(?:t(?:ember)?)?|eylul', 'out(?:ubro)?|oct(?:ober)?|ekim', 'nov(?:embro|ember)?|kasim', 'dez(?:embro)?|dec(?:ember)?|aralik']

// Words that make a day a deadline, or something its writer took on. A day alone ("sexta tem festa") isn't one.
const CUE = new RegExp(
  `\\b(${[
    'ate|prazo|venc\\w*|entreg\\w*|mand\\w*|envi\\w*|termin\\w*|fech\\w*|pag\\w*|precis\\w*|(?:tenho|temos) (?:que|de)|combine\\w*|combinamos|prometi|(?:pra|para|pro) (?:hoje|amanha|o? ?dia|segunda|terca|quarta|quinta|sexta|sabado|domingo)|fiquei de|antes d\\w+|respond\\w*|devolv\\w*|assin\\w*',
    'by|before|due|deadline|until|till|send\\w*|deliver\\w*|finish\\w*|submit\\w*|pay\\w*|need to|have to|must|promised|agreed|i\'?ll|we\'?ll|reply\\w*|sign\\w*',
    'kadar|teslim\\w*|gonder\\w*|bitir\\w*|ode\\w*|lazim|gerek\\w*|soz|son gun'
  ].join('|')})\\b`
)

export const dayStart = (at: number): number => {
  const d = new Date(at)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}
export const addDays = (day: number, n: number): number => {
  const d = new Date(day)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime()
}

// Told in confidence, or with a word against reminders: never brought up, whatever day it sets.
const NOT_TO_BRING_UP = new RegExp(
  `\\b(${[
    'nao (?:me )?(?:lembr|avis|cobr|coment|cont|fal)(?:a|e|ar|em)(?: nada)?|nao precis\\w* (?:me )?(?:lembrar|avisar|cobrar)|(?:e|em) segredo|sigilo|confidencial|(?:fica|so) entre (?:nos|a gente)|ninguem (?:pode )?sab\\w*',
    '(?:don\'?t|do not|no need to) (?:remind|tell|mention|share)|(?:it\'?s|this is|keep (?:it|this)) (?:a )?secret|confidential|between us|in confidence|(?:nobody|no one) (?:can )?knows?',
    'hatirlatma|kimseye soyleme|aramizda kalsin'
  ].join('|')})\\b`
)
export const inConfidence = (text: string): boolean => NOT_TO_BRING_UP.test(foldText(text).replace(/ı/g, 'i'))

// The moment whose clock here reads what `at` reads in `zone`: a server's own clock is often in UTC, and "nine in
// the morning" or "Thursday" are the person's. No zone, or one this Node doesn't know: the clock here.
export function wallClock(at: number, zone?: string): number {
  if (!zone) return at
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(at).map((x) => [x.type, Number(x.value)]))
    return new Date(p['year']!, p['month']! - 1, p['day'], p['hour'], p['minute'], p['second']).getTime()
  } catch {
    return at
  }
}
export function isZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

// Where a person on a server is: what their window said, or the zone the server was told (undefined: go by
// its own clock). UTC is what a container has when nobody chose, so it says nothing about anyone: null.
export function serverZone(theirs: string | null | undefined, told: string | undefined): string | null | undefined {
  if (theirs) return theirs
  return told && !/^(etc\/)?(utc|gmt)$/i.test(told) ? undefined : null
}

const LONGEST = 4_000 // past it, a message is something pasted, not something said

export interface Due {
  day: number // the start of that day, here
  quote: string // the sentence that says it
}

// Every day the text sets something for, with the sentence it says it in. `dayFirst`: 03/02 is February 3.
export function dueDays(text: string, saidAt: number, dayFirst = true): Due[] {
  if (text.length > LONGEST) return []
  const today = dayStart(saidAt)
  const year = new Date(saidAt).getFullYear()
  const out: Due[] = []
  for (const sentence of text.split(/(?<=[.!?;])\s+|\n+/)) {
    const quote = sentence.replace(/\s+/g, ' ').trim()
    let s = foldText(quote).replace(/ı/g, 'i').replace(ORDINAL, ' ')
    if (!CUE.test(s)) continue
    const days = new Set<number>()
    // A day of a month, this year or, when that is long gone, the next.
    const on = (month: number, date: number, y?: number): void => {
      if (month < 0 || month > 11 || date < 1 || date > 31) return
      const at = new Date(y ?? year, month, date)
      if (at.getMonth() !== month) return
      days.add(y === undefined && at.getTime() < addDays(today, -60) ? new Date(year + 1, month, date).getTime() : at.getTime())
    }
    const take = (re: RegExp, use: (m: RegExpMatchArray) => void): void => {
      for (const m of s.matchAll(re)) use(m)
      s = s.replace(re, ' ')
    }
    take(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (m) => on(+m[2]! - 1, +m[3]!, +m[1]!))
    take(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?\b/g, (m) => {
      const [date, month] = dayFirst ? [+m[1]!, +m[2]!] : [+m[2]!, +m[1]!]
      on(month - 1, date, m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : undefined)
    })
    MONTHS.forEach((name, i) => {
      take(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)? (?:de |of )?(?:${name})\\b`, 'g'), (m) => on(i, +m[1]!))
      take(new RegExp(`\\b(?:${name}) (\\d{1,2})(?:st|nd|rd|th)?\\b`, 'g'), (m) => on(i, +m[1]!))
    })
    // "Dia 20", "the 20th": this month's, or the next one's once it has passed.
    take(/\b(?:dia (\d{1,2})|the (\d{1,2})(?:st|nd|rd|th))\b/g, (m) => {
      const date = +(m[1] ?? m[2])!
      const d = new Date(saidAt)
      on((d.getMonth() + (date < d.getDate() ? 1 : 0)) % 12, date, date < d.getDate() && d.getMonth() === 11 ? year + 1 : year)
    })
    take(/\b(depois de amanha|day after tomorrow)\b/g, () => days.add(addDays(today, 2)))
    take(/\b(amanha|tomorrow|yarin)(a)?\b/g, () => days.add(addDays(today, 1)))
    take(/\b(hoje|today|tonight|bugun)\b/g, () => days.add(today))
    // A weekday is the coming one: said on a Thursday, "até quinta" is next week's (today is "hoje").
    for (const [re, weekday] of DAY_WORDS) if (re.test(s)) days.add(addDays(today, (weekday - new Date(saidAt).getDay() + 7) % 7 || 7))
    for (const day of days) out.push({ day, quote })
  }
  return out
}
