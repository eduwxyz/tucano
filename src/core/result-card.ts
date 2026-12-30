// What an agent hands over, as a person reads it: a result card (deliver_result) at the end of the
// work, and on an approval, what it checked and where it got that from (two more fields next to
// _motivo). Both are the agent's words, kept short and plain, and only shown: nothing here runs. The one
// thing on the card that isn't its word is the proof, which has to be something the app saw (Seen).
import { cut } from '../shared/cut'
import { L } from '../shared/lang'
import type { Decision, DecisionOption } from '../shared/questions'
import { isWorkless } from '../shared/run-progress'
import type { ApprovalSource, Artifact, Message, ResultCard, ResultProof, Step } from '../shared/types'
import type { Db } from './db'
import type { ToolDef } from './gateway'

const TITLE_MAX = 80
const BADGE_MAX = 40
const ROWS_MAX = 8
const LABEL_MAX = 30
const VALUE_MAX = 200
const ACTIONS_MAX = 3
const ACTION_MAX = 60
const STEP_MAX = 100
const CHECKED_MAX = 500
const SOURCES_MAX = 5
const SOURCE_NAME_MAX = 60
const LINK_MAX = 500

export const DELIVER_RESULT: ToolDef = {
  name: 'deliver_result',
  get description() {
    return L('core.resultCard.showsWhatYouSettledInACard')
  },
  get inputSchema() {
    const text = (maxLength: number, description?: string): object => ({ type: 'string', maxLength, ...(description ? { description } : {}) })
    return {
      type: 'object' as const,
      properties: {
        title: text(TITLE_MAX, L('core.resultCard.whatGotSettledShortAppointment')),
        state: { type: 'string', enum: ['done', 'stopped'] },
        badge: text(BADGE_MAX, L('core.resultCard.optionalWhereItStandsNow')),
        proof: {
          type: 'object',
          description: L('core.resultCard.proofOfIt'),
          properties: {
            image: { type: 'string', description: L('core.resultCard.proofImage') },
            image_before: { type: 'string', description: L('core.resultCard.proofImageBefore') },
            ran: { type: 'string', description: L('core.resultCard.proofRan') },
            before: { type: 'string', description: L('core.resultCard.proofBefore') },
            now: { type: 'string', description: L('core.resultCard.proofNow') },
            not_checked: { type: 'string', description: L('core.resultCard.proofNotChecked') }
          }
        },
        rows: {
          type: 'array',
          maxItems: ROWS_MAX,
          items: {
            type: 'object',
            properties: {
              label: text(LABEL_MAX, L('core.resultCard.whenWithWhomWhereAmount')),
              value: text(VALUE_MAX, L('core.resultCard.thursdayDec32pm'))
            },
            required: ['label', 'value']
          }
        },
        needs: text(VALUE_MAX, L('core.resultCard.whatIsLeftForThem')),
        link: {
          type: 'object',
          description: L('core.resultCard.linkToOpen'),
          properties: { url: { type: 'string' }, label: { type: 'string' } },
          required: ['url']
        },
        actions: { type: 'array', maxItems: ACTIONS_MAX, items: text(ACTION_MAX), description: L('core.resultCard.optionalUpTo3NextStepsThe') }
      },
      required: ['title', 'state'] // the proof too, when it's done: parseResult asks for it, saying what it could be
    }
  }
}

const clip = (v: unknown, max: number): string => (typeof v === 'string' ? cut(v.replace(/\s+/g, ' ').trim(), max).text.trim() : '')

// What the app itself saw happen in the work a card ends: the pictures shown and the steps that ran. A
// proof points at one of these, so it is never only the agent's word.
export interface Seen {
  images: Artifact[] // oldest first
  steps: { messageId: string; step: Step }[] // in the order they ran
}
const NOTHING: Seen = { images: [], steps: [] }

// This reply, the ones it goes on from (woken by an approval, or by work coming back), which the
// conversation shows as one, and the replies that work ended with.
export function seenIn(db: Pick<Db, 'message' | 'delegation' | 'artifactsOf'>, msg: Message): Seen {
  const own: Message[] = []
  for (let m: Message | undefined = msg; m && own.length < 20 && !own.includes(m); m = m.run?.continues ? db.message(m.run.continues) : undefined) own.unshift(m)
  const all = own.flatMap((m) => [
    m,
    ...(m.run?.delegations ?? []).flatMap((d) => {
      const ended = d.private ? undefined : db.delegation(d.id)?.result
      const reply = ended ? db.message(ended) : undefined
      return reply ? [reply] : []
    })
  ]).filter((m, i, list) => list.findIndex((x) => x.id === m.id) === i)
  return {
    images: all.flatMap((m) => db.artifactsOf(m.id)).filter((a) => a.kind === 'image').sort((a, b) => a.createdAt - b.createdAt),
    steps: all.flatMap((m) => (m.run?.steps ?? []).filter((s) => s.kind !== 'steer' && !s.card && s.status !== 'running' && !isWorkless(s) && !m.run?.background?.some((b) => b.step === s.id && b.state === 'running')).map((step) => ({ messageId: m.id, step })))
  }
}

const plain = (t: string): string => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

// The pictures a name could mean: by its file name, title or path, or, with none, the ones that contain it.
export function imagesNamed(images: Artifact[], name: string): Artifact[] {
  const want = plain(name)
  if (!want) return []
  const names = (a: Artifact): string[] => [a.name, a.title, a.source, a.source.split(/[\\/]/).pop() ?? ''].map(plain)
  const exact = images.filter((a) => a.id === name || names(a).includes(want))
  return exact.length || want.length < 3 ? exact : images.filter((a) => names(a).some((n) => n.includes(want)))
}

// The options of a question that are pictures, by the name the agent gave them: what it showed in this work.
export function withPictures(questions: Decision[], images: Artifact[]): { questions: Decision[] } | { error: string } {
  const out: Decision[] = []
  for (const q of questions) {
    const options: DecisionOption[] = []
    for (const o of q.options ?? []) {
      if (!o.image) {
        options.push(o)
        continue
      }
      const hit = imagesNamed(images, o.image).at(-1)
      if (!hit) return { error: L('core.resultCard.noSuchImage', { name: o.image, names: imageNames(images) }) }
      options.push({ ...o, image: hit.id })
    }
    out.push(q.options ? { ...q, options } : q)
  }
  return { questions: out }
}

// The last step that ran what it names: a piece of the command, or the tool.
function stepNamed(steps: Seen['steps'], name: string): Seen['steps'][number] | undefined {
  const want = plain(name)
  if (want.length < 2) return undefined
  return steps.findLast(({ step: s }) => ` ${plain([s.tool, s.what, s.input, s.label, s.detail].filter(Boolean).join(' '))} `.includes(` ${want} `)) ??
    steps.findLast(({ step: s }) => [s.input, s.what].some((t) => !!t && plain(t).length > 3 && ` ${want} `.includes(` ${plain(t)} `)))
}
// A step in a few words: what the agent said the command does, the command, or the tool and what it was about
// ("Google Agenda · create_event" already says both).
const SCREENS = new Set(['screenshot', 'node_screenshot', 'browser_screenshot'])
const stepWords = (s: Step): string => clip(SCREENS.has(s.tool ?? '') ? [s.label, s.detail?.split(' · ').pop()].filter(Boolean).join(': ') : s.what || s.input || (s.tool && s.detail?.includes(' · ') ? s.detail : [s.label, s.detail].filter(Boolean).join(' · ')), STEP_MAX)

export const imageNames = (images: Artifact[]): string => [...new Set(images.map((a) => `"${a.title || a.name}"`))].slice(-8).join(', ') || '-'
const stepNames = (steps: Seen['steps']): string => [...new Set(steps.map((x) => `"${stepWords(x.step).slice(0, 60)}"`))].slice(-6).join(', ') || '-'

function parseProof(raw: unknown, seen: Seen): { proof?: ResultProof; unchecked?: string } | { error: string } {
  const p = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const text = (k: string): string => clip(p[k], VALUE_MAX)
  const [image, imageBefore, ran, before, now, unchecked] = ['image', 'image_before', 'ran', 'before', 'now', 'not_checked'].map(text) as [string, string, string, string, string, string]
  const proof: ResultProof = {}
  if (image) {
    const hit = imagesNamed(seen.images, image).at(-1)
    if (!hit) return { error: L('core.resultCard.noSuchImage', { name: image, names: imageNames(seen.images) }) }
    proof.image = hit.id
  }
  if (imageBefore) {
    if (!image) return { error: L('core.resultCard.beforeNeedsAfter') }
    // Two pictures of one page often share a title: the older one is the before.
    const hit = imagesNamed(seen.images, imageBefore).find((a) => a.id !== proof.image)
    if (!hit) return { error: L('core.resultCard.noSuchImage', { name: imageBefore, names: imageNames(seen.images.filter((a) => a.id !== proof.image)) }) }
    proof.imageBefore = hit.id
  }
  if (ran) {
    const hit = stepNamed(seen.steps, ran)
    if (!hit) return { error: L('core.resultCard.nothingLikeThatRan', { name: ran, names: stepNames(seen.steps) }) }
    proof.step = { messageId: hit.messageId, id: hit.step.id, what: stepWords(hit.step), ...(hit.step.status === 'error' ? { failed: true as const } : {}) }
  }
  // What came out is told only next to what it came out of.
  if ((before || now) && !proof.image && !proof.step && !unchecked) return { error: L('core.resultCard.sayWhereItCameFrom', { names: stepNames(seen.steps) }) }
  if (before) proof.before = before
  if (now) proof.now = now
  return { ...(Object.keys(proof).length ? { proof } : {}), ...(unchecked ? { unchecked } : {}) }
}

// A page to open: only the web's own addresses, and never one that carries a login in it.
function parseLink(raw: unknown): ResultCard['link'] | { error: string } {
  if (!raw || typeof raw !== 'object') return undefined
  const { url, label } = raw as Record<string, unknown>
  if (typeof url !== 'string' || !url.trim()) return undefined
  const href = webAddress(url.trim())
  if (!href || new URL(href).username) return { error: L('core.resultCard.linkIsAWebAddress') }
  const words = clip(label, BADGE_MAX)
  return { url: href, ...(words ? { label: words } : {}) }
}

// What deliver_result sent, as kept: text cut short, empty lines left out, at most what the card holds,
// and a proof that is something the app saw (`seen`), or the agent saying it didn't check.
export function parseResult(args: Record<string, unknown>, seen: Seen = NOTHING): ResultCard | { error: string } {
  const title = clip(args['title'], TITLE_MAX)
  if (!title) return { error: L('core.resultCard.cardNeedsATitleInTitulo') }
  const state = args['state'] === 'stopped' ? 'stopped' : 'done'
  const raw = Array.isArray(args['rows']) ? (args['rows'] as unknown[]) : []
  const rows = raw
    .flatMap((r) => (r && typeof r === 'object' ? [{ label: clip((r as Record<string, unknown>)['label'], LABEL_MAX), value: clip((r as Record<string, unknown>)['value'], VALUE_MAX) }] : []))
    .filter((r) => r.label && r.value)
    .slice(0, ROWS_MAX)
  const checked = parseProof(args['proof'], seen)
  if ('error' in checked) return checked
  if (!rows.length && !checked.proof?.now) return { error: L('core.resultCard.cardNeedsAtLeastOneLineWith') }
  if (state === 'done' && !checked.unchecked && !checked.proof) return { error: L('core.resultCard.cardNeedsAProof', { images: imageNames(seen.images), steps: stepNames(seen.steps) }) }
  const needs = clip(args['needs'], VALUE_MAX)
  const link = parseLink(args['link'])
  if (link && 'error' in link) return link
  const badge = clip(args['badge'], BADGE_MAX)
  const actions = (Array.isArray(args['actions']) ? (args['actions'] as unknown[]) : [])
    .map((a) => clip(a, ACTION_MAX))
    .filter((a, i, all) => a && all.indexOf(a) === i)
    .slice(0, ACTIONS_MAX)
  if (state === 'stopped' && !needs && !actions.length) return { error: L('core.resultCard.stoppedNeedsWhatIsLeft') }
  return { title, state, ...(badge ? { badge } : {}), rows, ...checked, ...(needs ? { needs } : {}), ...(link ? { link } : {}), ...(actions.length ? { actions } : {}) }
}

// The tools that change a file, on its own computer and on a lent one.
const CHANGES = new Set(['write_file', 'edit_file', 'node_write_file', 'node_edit_file'])

// The last file changed after what the card gives as its proof, in words: the check says nothing of how things are now.
export function changedSince(card: ResultCard, seen: Seen): string | undefined {
  const { step, image } = card.proof ?? {}
  const after = step ? seen.steps.slice(seen.steps.findIndex((x) => x.step.id === step.id) + 1) : []
  const shown = !step && image ? seen.images.find((a) => a.id === image)?.createdAt : undefined
  const late = step ? after : shown === undefined ? [] : seen.steps.filter((x) => (x.step.at ?? 0) > shown)
  const changed = late.findLast((x) => x.step.status === 'done' && CHANGES.has(x.step.tool ?? ''))
  return changed && stepWords(changed.step)
}

// What the agent should know about the card it just made, beyond that it's there: a file it changed after
// what it calls the proof, and the pictures that went out of sight.
// `before`: the card this reply had already handed over, which this one takes the place of.
export function resultHints(card: ResultCard, seen: Seen, msg: Message, before?: ResultCard): string[] {
  const changed = changedSince(card, seen)
  const folded = seen.images.filter((a) => a.messageId === msg.id && a.id !== card.proof?.image && a.id !== card.proof?.imageBefore)
  return [
    ...(before ? [L('core.resultCard.tookThePlaceOf', { title: before.title })] : []),
    ...(changed ? [L('core.resultCard.changedAfterTheCheck', { what: changed })] : []),
    ...(card.proof?.step?.failed ? [L('core.resultCard.checkEndedInError')] : []),
    ...(folded.length ? [L('core.resultCard.otherImagesAreFolded', { names: imageNames(folded) })] : [])
  ]
}

// The two fields an approval carries beyond _motivo, on every tool that may turn into one.
export const CHECKED_PARAM = '_checked'
export const SOURCES_PARAM = '_sources'

export function approvalContextSchema(person: string): Record<string, unknown> {
  return {
    [CHECKED_PARAM]: {
      type: 'string',
      maxLength: CHECKED_MAX,
      description: L('core.resultCard.optionalIfItBecomesAnApproval', { person })
    },
    [SOURCES_PARAM]: {
      type: 'array',
      maxItems: SOURCES_MAX,
      description: L('core.resultCard.optionalIfItBecomesAnApproval2'),
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', maxLength: SOURCE_NAME_MAX, description: L('core.resultCard.shortEnelEMailOfNov18The') },
          link: { type: 'string', description: L('core.resultCard.optionalThePagesAddressHttps') }
        },
        required: ['name']
      }
    }
  }
}

// A web page's address as it is kept, or undefined for anything else.
function webAddress(t: string): string | undefined {
  if (t.length > LINK_MAX || !/^https?:\/\/[^\s]+$/i.test(t)) return undefined
  try {
    return new URL(t).href
  } catch {
    return undefined
  }
}

// A link kept: a web page's address, or what could be a document's id (no spaces, no scheme). Anything else
// (a file path, javascript:, a made-up scheme) goes, and the source stays a name only.
function cleanLink(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined
  const t = v.trim()
  if (!t || t.length > LINK_MAX) return undefined
  if (/^https?:\/\//i.test(t)) return webAddress(t)
  return /^[A-Za-z0-9_-]{6,80}$/.test(t) ? t : undefined
}

// What an approval keeps of the two fields: the note cut short, sources with a name, at most five.
export function approvalContext(args: Record<string, unknown>): { checked?: string; sources?: ApprovalSource[] } {
  const checked = typeof args[CHECKED_PARAM] === 'string' ? cut((args[CHECKED_PARAM] as string).trim(), CHECKED_MAX).text.trim() : ''
  const raw = Array.isArray(args[SOURCES_PARAM]) ? (args[SOURCES_PARAM] as unknown[]) : []
  const sources = raw
    .flatMap((s): ApprovalSource[] => {
      if (typeof s === 'string') return clip(s, SOURCE_NAME_MAX) ? [{ name: clip(s, SOURCE_NAME_MAX) }] : []
      if (!s || typeof s !== 'object') return []
      const o = s as Record<string, unknown>
      const name = clip(o['name'], SOURCE_NAME_MAX)
      const link = cleanLink(o['link'])
      return name ? [{ name, ...(link ? { link } : {}) }] : []
    })
    .slice(0, SOURCES_MAX)
  return { ...(checked ? { checked } : {}), ...(sources.length ? { sources } : {}) }
}

// The call without the fields that are only for the person (_motivo and these two): what is judged and run.
export function withoutContext(args: Record<string, unknown>, reasonParam: string): Record<string, unknown> {
  const { [reasonParam]: _why, [CHECKED_PARAM]: _checked, [SOURCES_PARAM]: _sources, ...call } = args
  return call
}
