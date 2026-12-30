// Meta's official WhatsApp Cloud API: plain HTTPS calls to the Graph API, and the three things the
// webhook needs (the handshake, the signature check and reading what Meta sends). Nothing here keeps
// state: the service (index.ts) holds the keys and calls these with them. Every refusal from Meta
// becomes a sentence (UserError) that says what to do next; the token never appears in one.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { rm } from 'node:fs/promises'
import { cut } from '../../shared/cut'
import { L } from '../../shared/lang'
import { UserError } from '../../shared/errors'
import { MEDIA_IN_MAX, MEDIA_OUT_MAX, type WhatsAppMediaKind, type WhatsAppTemplate } from '../../shared/whatsapp'
import { cleanName, placeholder } from './wire'

// The Graph API version every call uses (https://developers.facebook.com/docs/graph-api/changelog/versions).
export const GRAPH_VERSION = 'v27.0'
export const GRAPH_URL = `https://graph.facebook.com/${GRAPH_VERSION}`

const TIMEOUT_MS = 15_000
const FILE_TIMEOUT_MS = 60_000 // a file goes up or comes down slower than a text
// Where Meta keeps the files people send. The token is only ever shown to these hosts (and to the Graph API itself).
const MEDIA_HOSTS = ['fbsbx.com', 'facebook.com', 'fbcdn.net', 'whatsapp.net', 'whatsapp.com']
export const WEBHOOK_MAX = 1024 * 1024 // a webhook body past this is not read
const MAX_HOPS = 3 // redirects a file download may follow, each to one of Meta's hosts

// Where the calls go: Meta's Graph API, or a fake one in the tests.
export interface Graph {
  base: string // up to and including the version: GRAPH_URL
  fetch: typeof fetch
}
export const realGraph = (): Graph => ({ base: GRAPH_URL, fetch: (input, init) => fetch(input, init) })

export interface CloudCreds {
  phoneId: string
  wabaId: string
  token: string
  appSecret: string
}

// ---------- Meta's answers, in words ----------

interface MetaError {
  error?: { message?: string; code?: number; error_subcode?: number; error_user_msg?: string; error_data?: { details?: string } }
}

// A Meta error code (from an answer or a failed status) as a sentence that says what to do next.
export function metaText(code: number | undefined, status: number, detail?: string): string {
  // The app secret was sent as a proof (appsecret_proof) and Meta found it isn't the secret of the token's app.
  if (/appsecret_proof/i.test(detail ?? '')) return L('core.whatsapp.cloud.appSecretIsntTheSecretOf')
  if (code === 190 || status === 401) return L('core.whatsapp.cloud.metasAccessTokenExpiredOr')
  if (code === 131047 || code === 131051) return L('core.whatsapp.cloud.itsBeenOver24HoursSinceThat')
  if (code === 131026) return L('core.whatsapp.cloud.thatNumberCouldntReceive')
  if (code === 131030) return L('core.whatsapp.cloud.thatNumberIsntOnMetasTest')
  if (code === 130429 || code === 131048 || code === 131056 || code === 80007 || status === 429) return L('core.whatsapp.cloud.metaAskedToSlowDownSending')
  if (code === 131052 || code === 131053) return L('core.whatsapp.cloud.metaDidntAcceptThatFileIts')
  if (code === 132001) return L('core.whatsapp.cloud.thatTemplateDoesntExistIn')
  if (code === 132000 || code === 132005 || code === 132012) return L('core.whatsapp.cloud.variablesDontMatchTheTemplate')
  if (code === 131042) return L('core.whatsapp.cloud.metaRefusedBecauseOfAPayment')
  if (code === 100 || status === 404) return L('core.whatsapp.cloud.metaCouldntFindThatNumber')
  if (code === 10 || code === 200 || status === 403) return L('core.whatsapp.cloud.accessTokenIsntAllowedTo')
  const said = cut((detail ?? '').replace(/\s+/g, ' ').trim(), 200).text
  return said ? L('core.whatsapp.cloud.metaRefusedSaid', { said }) : L('core.whatsapp.cloud.metaRefusedTheRequest')
}

// Meta's refusal, with its code: an expired token makes the number say so on its screen.
export class MetaRefusal extends UserError {
  constructor(
    text: string,
    readonly code: number | undefined,
    readonly status: number
  ) {
    super(text)
  }
  get badToken(): boolean {
    return this.code === 190 || this.status === 401
  }
}

export function metaError(status: number, body: unknown): MetaRefusal {
  const e = (body as MetaError | null)?.error
  return new MetaRefusal(metaText(e?.code, status, e?.error_data?.details ?? e?.error_user_msg ?? e?.message), e?.code, status)
}

const unreachable = (): UserError => new UserError(L('core.whatsapp.cloud.iCouldntReachMetaCheckThe'))

// `form` is a file upload: fetch sets its own content type (with the boundary).
async function call(g: Graph, path: string, token: string, init: { method?: 'GET' | 'POST'; body?: unknown; form?: FormData; timeoutMs?: number } = {}): Promise<unknown> {
  let res: Response
  try {
    res = await g.fetch(`${g.base}${path}`, {
      method: init.method ?? 'GET',
      headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
      ...(init.body ? { body: JSON.stringify(init.body) } : init.form ? { body: init.form } : {}),
      signal: AbortSignal.timeout(init.timeoutMs ?? TIMEOUT_MS)
    })
  } catch {
    throw unreachable()
  }
  const body: unknown = await res.json().catch(() => null)
  if (!res.ok) throw metaError(res.status, body)
  return body
}

const part = (v: string): string => encodeURIComponent(v)

// The proof that whoever calls knows the app secret: an HMAC-SHA256 of the access token with the app secret as
// its key, in hex (https://developers.facebook.com/docs/graph-api/securing-requests). Meta refuses a call whose
// proof doesn't match the token's app, so a wrong app secret is found here instead of in every webhook.
export const appSecretProof = (token: string, appSecret: string): string => createHmac('sha256', appSecret).update(token).digest('hex')

// The number's display phone and verified name, proving the id, the token and the app secret belong together.
export async function check(g: Graph, c: Pick<CloudCreds, 'phoneId' | 'token' | 'appSecret'>): Promise<{ phone: string; name?: string }> {
  const body = (await call(g, `/${part(c.phoneId)}?fields=display_phone_number,verified_name&appsecret_proof=${appSecretProof(c.token, c.appSecret)}`, c.token)) as { display_phone_number?: string; verified_name?: string } | null
  if (!body?.display_phone_number) throw new UserError(L('core.whatsapp.cloud.metaDidntReturnThatNumbers'))
  return { phone: body.display_phone_number, ...(body.verified_name ? { name: body.verified_name } : {}) }
}

// Tells Meta to send this business account's webhooks to `url` (an override of the app's callback).
// Meta checks the address with a GET handshake before it says yes.
export async function subscribe(g: Graph, c: CloudCreds, url: string, verifyToken: string): Promise<void> {
  const body = (await call(g, `/${part(c.wabaId)}/subscribed_apps`, c.token, { method: 'POST', body: { override_callback_uri: url, verify_token: verifyToken } })) as { success?: boolean } | null
  if (body?.success !== true) throw new UserError(L('core.whatsapp.cloud.metaDidntConfirmTheWebhook'))
}

// Where Meta delivers this number's webhooks now: the number's own override first, then its business account's,
// then the app's callback (https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/override).
export async function deliversTo(g: Graph, c: CloudCreds): Promise<string | undefined> {
  const body = (await call(g, `/${part(c.phoneId)}?fields=webhook_configuration`, c.token)) as { webhook_configuration?: { phone_number?: unknown; whatsapp_business_account?: unknown; application?: unknown } } | null
  const w = body?.webhook_configuration
  const first = [w?.phone_number, w?.whatsapp_business_account, w?.application].find((u) => typeof u === 'string' && u.trim())
  return typeof first === 'string' ? first.trim() : undefined
}

// Takes this app's override off the business account: subscribing again with no body puts back the app's own
// callback (DELETE would stop every webhook of the account for the app).
export async function unsubscribe(g: Graph, c: CloudCreds): Promise<void> {
  const body = (await call(g, `/${part(c.wabaId)}/subscribed_apps`, c.token, { method: 'POST' })) as { success?: boolean } | null
  if (body?.success !== true) throw new UserError(L('core.whatsapp.cloud.metaDidntConfirmTheWebhook'))
}

const sentId = (body: unknown): string => {
  const id = (body as { messages?: { id?: string }[] } | null)?.messages?.[0]?.id
  if (!id) throw new UserError(L('core.whatsapp.cloud.metaDidntConfirmTheSendCheck'))
  return id
}

const send = async (g: Graph, c: CloudCreds, to: string, message: Record<string, unknown>, replyTo?: string): Promise<string> =>
  sentId(await call(g, `/${part(c.phoneId)}/messages`, c.token, { method: 'POST', body: { messaging_product: 'whatsapp', recipient_type: 'individual', to, ...message, ...(replyTo ? { context: { message_id: replyTo } } : {}) } }))

// `replyTo`: the id of the message being answered (Meta shows it quoted).
export const sendText = (g: Graph, c: CloudCreds, to: string, text: string, replyTo?: string): Promise<string> => send(g, c, to, { type: 'text', text: { body: text, preview_url: false } }, replyTo)

// Puts a file in Meta's storage and returns its media id (what `sendMedia` sends).
export async function upload(g: Graph, c: CloudCreds, data: Buffer, mime: string, name: string): Promise<string> {
  if (data.length === 0) throw new UserError(L('core.whatsapp.cloud.thatFileIsEmpty'))
  if (data.length > MEDIA_OUT_MAX) throw new UserError(L('core.whatsapp.cloud.fileIsOverRoundMbTheMost', { round: Math.round(MEDIA_OUT_MAX / 1048576) }))
  const form = new FormData()
  form.append('messaging_product', 'whatsapp')
  form.append('type', mime)
  form.append('file', new Blob([new Uint8Array(data)], { type: mime }), name.replace(/[\r\n"]/g, '_').slice(0, 120) || 'file')
  const id = ((await call(g, `/${part(c.phoneId)}/media`, c.token, { method: 'POST', form, timeoutMs: FILE_TIMEOUT_MS })) as { id?: string } | null)?.id
  if (!id) throw new UserError(L('core.whatsapp.cloud.metaDidntConfirmItReceived'))
  return id
}

// A caption only exists for image, video and document; a file name only for a document (Meta refuses them elsewhere).
export function sendMedia(g: Graph, c: CloudCreds, to: string, kind: 'image' | 'audio' | 'document' | 'video', mediaId: string, caption?: string, fileName?: string, replyTo?: string): Promise<string> {
  const file = { id: mediaId, ...(caption && kind !== 'audio' ? { caption } : {}), ...(fileName && kind === 'document' ? { filename: fileName } : {}) }
  return send(g, c, to, { type: kind, [kind]: file }, replyTo)
}

// An empty emoji takes the reaction back.
export const react = (g: Graph, c: CloudCreds, to: string, messageId: string, emoji: string): Promise<string> => send(g, c, to, { type: 'reaction', reaction: { message_id: messageId, emoji } })

// The blue ticks for a message they wrote (and every one before it); with `typing`, "typing…" too, until the
// next message goes or about 25 seconds pass.
export async function markRead(g: Graph, c: CloudCreds, messageId: string, typing = false): Promise<void> {
  await call(g, `/${part(c.phoneId)}/messages`, c.token, { method: 'POST', body: { messaging_product: 'whatsapp', status: 'read', message_id: messageId, ...(typing ? { typing_indicator: { type: 'text' } } : {}) } })
}

export interface TemplateSend {
  name: string
  language: string
  variables: string[]
}

// Named variables ({{first_name}}) go with their names; numbered ones ({{1}}) in order.
export function sendTemplate(g: Graph, c: CloudCreds, to: string, t: TemplateSend, names: readonly string[] = []): Promise<string> {
  const named = names.length > 0 && names.every((n) => !/^\d+$/.test(n))
  const parameters = t.variables.map((text, i) => ({ type: 'text', text, ...(named && names[i] ? { parameter_name: names[i] } : {}) }))
  return send(g, c, to, { type: 'template', template: { name: t.name, language: { code: t.language }, ...(parameters.length ? { components: [{ type: 'body', parameters }] } : {}) } })
}

interface TemplateButton {
  type?: string
  text?: string
  url?: string
  phone_number?: string
}
interface TemplateRow {
  name?: string
  language?: string
  status?: string
  components?: { type?: string; format?: string; text?: string; buttons?: TemplateButton[] }[]
}

// Buttons that go as they are; any other kind needs a value at send time (a link's variable, a code to copy).
const PLAIN_BUTTONS = new Set(['QUICK_REPLY', 'PHONE_NUMBER', 'VOICE_CALL', 'URL'])

// A template as Meta keeps it, read into what agents send and what an approval shows. Only the body's variables
// are filled here: one with a variable or a picture in its header, a button that needs a value, or parts such as a
// carousel is listed with why it can't be sent.
function templateOf(t: TemplateRow & { name: string; language: string }): WhatsAppTemplate {
  const parts = t.components ?? []
  const text = parts.find((x) => x.type === 'BODY')?.text ?? ''
  const head = parts.find((x) => x.type === 'HEADER')
  const header = head && (head.format ?? 'TEXT') === 'TEXT' && typeof head.text === 'string' && head.text.trim() ? head.text : undefined
  const footer = parts.find((x) => x.type === 'FOOTER')?.text?.trim() || undefined
  const raw = parts.find((x) => x.type === 'BUTTONS')?.buttons ?? []
  const buttons = raw.map((b) => (typeof b?.text === 'string' ? b.text.trim() : '')).filter(Boolean)
  let unsupported: string | undefined
  if (head && (head.format ?? 'TEXT') !== 'TEXT') unsupported = L('core.whatsapp.cloud.itsHeaderIsAnImageVideoDocument')
  else if (header && variablesOf(header).length) unsupported = L('core.whatsapp.cloud.itsHeaderHasAVariable')
  else if (raw.some((b) => !PLAIN_BUTTONS.has(b?.type ?? '') || (b?.type === 'URL' && /\{\{/.test(b.url ?? ''))))
    unsupported = L('core.whatsapp.cloud.buttonNeedsAValueALinkWith')
  else if (parts.some((x) => !['HEADER', 'BODY', 'FOOTER', 'BUTTONS'].includes(x.type ?? ''))) unsupported = L('core.whatsapp.cloud.itHasPartsTucanoDoesntFill')
  // What Meta has now, every part the contact reads: an approved send goes only while this is the same.
  const shown = { header: head ? { format: head.format ?? 'TEXT', text: head.text ?? '' } : null, body: text, footer: footer ?? '', buttons: raw.map((b) => [b?.type ?? '', b?.text ?? '', b?.url ?? '', b?.phone_number ?? '']) }
  const hash = createHash('sha256').update(JSON.stringify(shown)).digest('hex').slice(0, 32)
  return { name: t.name, language: t.language, body: text, variables: variablesOf(text), ...(header ? { header } : {}), ...(footer ? { footer } : {}), ...(buttons.length ? { buttons } : {}), hash, ...(unsupported ? { unsupported } : {}) }
}

// What the contact reads of a template once its body is filled: its header, body, footer and buttons.
export function preview(t: Pick<WhatsAppTemplate, 'header' | 'footer' | 'buttons'>, body: string): string {
  return [t.header, body, t.footer, t.buttons?.length ? t.buttons.map((b) => `[${b}]`).join(' ') : undefined].filter((x) => x && x.trim()).join('\n\n')
}

// The names between a template's braces, in the order they first appear.
export function variablesOf(body: string): string[] {
  const out: string[] = []
  for (const m of body.matchAll(/\{\{\s*([\w]+)\s*\}\}/g)) if (!out.includes(m[1]!)) out.push(m[1]!)
  return out
}

// A template's text with its variables in place.
export function fill(t: WhatsAppTemplate, values: readonly string[]): string {
  return t.body.replace(/\{\{\s*([\w]+)\s*\}\}/g, (all, name: string) => {
    const i = t.variables.indexOf(name)
    return i >= 0 && values[i] !== undefined ? values[i]! : all
  })
}

// The approved templates of the business account: the only ones that can be sent.
export async function templates(g: Graph, c: CloudCreds): Promise<WhatsAppTemplate[]> {
  const out: WhatsAppTemplate[] = []
  let path: string | undefined = `/${part(c.wabaId)}/message_templates?fields=name,language,status,components&limit=100`
  for (let page = 0; path && page < 5; page++) {
    const body = (await call(g, path, c.token)) as { data?: TemplateRow[]; paging?: { next?: string } } | null
    for (const t of body?.data ?? []) {
      if (t.status !== 'APPROVED' || !t.name || !t.language) continue
      out.push(templateOf({ ...t, name: t.name, language: t.language }))
    }
    // Meta's next link is a full address; only its path and query are followed, on our own base.
    const next = body?.paging?.next
    const at = next ? next.indexOf(`/${part(c.wabaId)}/message_templates`) : -1
    path = at >= 0 ? next!.slice(at) : undefined
  }
  return out
}

const tooBig = (): UserError => new UserError(L('core.whatsapp.cloud.fileIsOverRoundMbAndWasNot', { round: Math.round(MEDIA_IN_MAX / 1048576) }))
const notDownloaded = (): UserError => new UserError(L('core.whatsapp.cloud.iCouldntDownloadThatFile'))

// A file someone sent: Meta gives an address for the media id, and the file comes from there with the token,
// written to `path` as it arrives and stopped past `maxBytes`. Returns its size.
export async function download(g: Graph, c: CloudCreds, mediaId: string, path: string, maxBytes = MEDIA_IN_MAX): Promise<number> {
  const meta = (await call(g, `/${part(mediaId)}`, c.token)) as { url?: string; file_size?: number } | null
  if (typeof meta?.file_size === 'number' && meta.file_size > maxBytes) throw tooBig()
  let url: URL
  try {
    url = new URL(meta?.url ?? '')
  } catch {
    throw notDownloaded()
  }
  // Only Meta's own storage ever sees the token: the address Meta gave, and every address it sends on to.
  const graphOrigin = new URL(g.base).origin
  const atMeta = (u: URL): boolean => (u.protocol === 'https:' && MEDIA_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`))) || u.origin === graphOrigin
  let res: Response | undefined
  for (let hop = 0; ; hop++) {
    if (!atMeta(url)) throw new UserError(L('core.whatsapp.cloud.metaPointedToAFileAddress'))
    try {
      res = await g.fetch(url, { headers: { Authorization: `Bearer ${c.token}` }, redirect: 'manual', signal: AbortSignal.timeout(FILE_TIMEOUT_MS) })
    } catch {
      throw notDownloaded()
    }
    if (res.status < 300 || res.status >= 400) break
    // Sent on: followed by hand, so the token goes with it only to another of Meta's hosts.
    void res.body?.cancel().catch(() => {})
    const next = res.headers.get('location')
    if (!next || hop >= MAX_HOPS) throw notDownloaded()
    try {
      url = new URL(next, url)
    } catch {
      throw notDownloaded()
    }
  }
  if (!res.ok || !res.body) throw notDownloaded()
  if (Number(res.headers.get('content-length')) > maxBytes) throw tooBig()
  const out = createWriteStream(path, { mode: 0o600 })
  const closed = new Promise<void>((resolve, reject) => {
    out.on('close', resolve)
    out.on('error', reject)
  })
  let total = 0
  try {
    const reader = res.body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.length
      // Counted as it arrives: a missing or wrong length can't make a huge file land on disk.
      if (total > maxBytes) {
        void reader.cancel().catch(() => {})
        throw tooBig()
      }
      if (!out.write(value)) await new Promise<void>((resolve) => out.once('drain', resolve))
    }
    out.end()
    await closed
    return total
  } catch (e) {
    out.destroy()
    await closed.catch(() => {})
    await rm(path, { force: true }).catch(() => {})
    throw e instanceof UserError ? e : notDownloaded()
  }
}

// ---------- the webhook ----------

const safeEqual = (a: string, b: string): boolean => {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

// Meta's GET handshake: echoes the challenge only for our token.
export function verify(query: URLSearchParams, token: string): { status: number; body: string } {
  const mode = query.get('hub.mode') ?? ''
  const given = query.get('hub.verify_token') ?? ''
  const challenge = query.get('hub.challenge') ?? ''
  // The challenge is a number in practice; anything else is not echoed back (it would be reflected text).
  if (mode === 'subscribe' && token && safeEqual(given, token) && /^[\w-]{1,200}$/.test(challenge)) return { status: 200, body: challenge }
  return { status: 403, body: 'forbidden' }
}

// `X-Hub-Signature-256: sha256=<hmac of the raw body with the app secret>`.
export function signed(appSecret: string, raw: Buffer, signature: string | undefined): boolean {
  if (!appSecret || !signature) return false
  const match = /^sha256=([0-9a-f]{64})$/i.exec(signature.trim())
  if (!match) return false
  return safeEqual(createHmac('sha256', appSecret).update(raw).digest('hex'), match[1]!.toLowerCase())
}

// What Meta delivered for one number: a message someone wrote (or, `fromMe`, one its owner sent from the
// WhatsApp Business app on the phone: "coexistence").
export interface CloudIncoming {
  phoneId: string
  peer: string // the contact's number, digits only
  fromMe: boolean
  name: string // the name on their profile, when Meta sends it
  id: string
  at: number
  text: string
  media?: { kind: WhatsAppMediaKind; mime: string; id: string; fileName?: string } // `id`: Meta's media id
  quotedId?: string // the message this one answers (Meta's id)
}

export interface CloudReaction {
  phoneId: string
  peer: string
  fromMe: boolean
  at: number
  target: string // the message reacted to
  emoji: string // empty: taken back
}

// What became of a message the number sent: only failures matter here.
export interface CloudFailure {
  phoneId: string
  id: string // the message that failed
  peer: string
  code?: number
  text: string // why, in words
}

// A message fixed or taken back. On `smb_message_echoes` (`fromMe`) it is the owner doing it from the WhatsApp
// Business app; on `messages`, the contact.
export interface CloudEdit {
  phoneId: string
  peer: string
  fromMe: boolean
  at: number
  target: string // the message changed
  kind: 'edit' | 'delete'
  text?: string // 'edit': its new text
}

export interface CloudEvents {
  messages: CloudIncoming[]
  reactions: CloudReaction[]
  edits: CloudEdit[]
  failures: CloudFailure[]
}

interface MediaPart {
  id?: string
  mime_type?: string
  caption?: string
  filename?: string
}

interface WebhookMessage {
  from?: string
  to?: string
  id?: string
  timestamp?: string
  type?: string
  text?: { body?: string }
  image?: MediaPart
  video?: MediaPart
  audio?: MediaPart
  sticker?: MediaPart
  document?: MediaPart
  context?: { id?: string }
  reaction?: { message_id?: string; emoji?: string }
  edit?: { original_message_id?: string; message?: WebhookMessage } // the message as it reads now
  revoke?: { original_message_id?: string }
  button?: { text?: string }
  interactive?: { type?: string; button_reply?: { title?: string }; list_reply?: { title?: string; description?: string } }
  location?: { name?: string; address?: string; latitude?: number; longitude?: number }
  contacts?: { name?: { formatted_name?: string }; phones?: { phone?: string }[] }[]
}

const oneLine = (s: string | undefined, max = 300): string => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

function textOf(m: WebhookMessage): string | undefined {
  const caption = (label: string, c: string | undefined): string => (c?.trim() ? `${label} ${c.trim()}` : label)
  switch (m.type) {
    case 'text':
      return m.text?.body?.trim() ? m.text.body : undefined
    case 'image':
      return caption(placeholder('image'), m.image?.caption)
    case 'video':
      return caption(placeholder('video'), m.video?.caption)
    case 'document':
      return caption(placeholder('document'), m.document?.caption ?? cleanName(m.document?.filename))
    case 'audio':
      return placeholder('audio')
    case 'sticker':
      return placeholder('sticker')
    case 'location': {
      const l = m.location
      const where = [oneLine(l?.name, 100), oneLine(l?.address, 200), typeof l?.latitude === 'number' && typeof l.longitude === 'number' ? `${l.latitude}, ${l.longitude}` : ''].filter(Boolean).join(' · ')
      return caption(placeholder('location'), where)
    }
    case 'contacts': {
      const who = (m.contacts ?? []).slice(0, 5).map((c) => [oneLine(c.name?.formatted_name, 80), ...(c.phones ?? []).slice(0, 2).map((p) => oneLine(p.phone, 30))].filter(Boolean).join(' ')).filter(Boolean)
      return caption(placeholder('contact'), who.join('; '))
    }
    case 'button':
      return m.button?.text?.trim() || undefined
    case 'interactive':
      return (m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title)?.trim() || undefined
    default:
      return undefined // reactions, system notices, and kinds not known yet
  }
}

const DEFAULT_MIME: Record<WhatsAppMediaKind, string> = { image: 'image/jpeg', audio: 'audio/ogg', video: 'video/mp4', document: 'application/octet-stream', sticker: 'image/webp' }

function mediaOf(m: WebhookMessage): CloudIncoming['media'] {
  const kind = m.type === 'image' || m.type === 'video' || m.type === 'audio' || m.type === 'document' || m.type === 'sticker' ? m.type : undefined
  const p = kind ? m[kind] : undefined
  if (!kind || !p || typeof p.id !== 'string' || !p.id) return undefined
  const fileName = kind === 'document' ? cleanName(p.filename) : undefined
  return { kind, mime: typeof p.mime_type === 'string' && p.mime_type ? p.mime_type : DEFAULT_MIME[kind], id: p.id, ...(fileName ? { fileName } : {}) }
}

const digits = (v: unknown): string => (typeof v === 'string' ? v.replace(/\D/g, '') : '')
const when = (ts: unknown): number => {
  const secs = Number(ts)
  return Number.isFinite(secs) && secs > 0 ? secs * 1000 : Date.now()
}

interface ChangeValue {
  metadata?: { phone_number_id?: string }
  contacts?: { wa_id?: string; profile?: { name?: string } }[]
  messages?: WebhookMessage[]
  message_echoes?: WebhookMessage[]
  statuses?: { id?: string; status?: string; recipient_id?: string; errors?: { code?: number; title?: string; message?: string; error_data?: { details?: string } }[] }[]
}

// Who a webhook body says it is for, read before any signature is checked: the phone number ids of its changes
// and the business accounts of its entries. Only the app secrets of those numbers are tried on it.
export function addressees(body: unknown): { phoneIds: Set<string>; wabaIds: Set<string> } {
  const phoneIds = new Set<string>()
  const wabaIds = new Set<string>()
  const entries = (body as { entry?: unknown } | null)?.entry
  if (!Array.isArray(entries)) return { phoneIds, wabaIds }
  for (const entry of entries.slice(0, 100) as { id?: unknown; changes?: unknown }[]) {
    if (typeof entry?.id === 'string') wabaIds.add(entry.id)
    if (!Array.isArray(entry?.changes)) continue
    for (const change of entry.changes.slice(0, 100) as { value?: ChangeValue }[]) {
      const id = change?.value?.metadata?.phone_number_id
      if (typeof id === 'string' && id) phoneIds.add(id)
    }
  }
  return { phoneIds, wabaIds }
}

// Everything a webhook body carries; whatever is shaped differently is skipped, never an error.
export function parse(body: unknown): CloudEvents {
  const out: CloudEvents = { messages: [], reactions: [], edits: [], failures: [] }
  const entries = (body as { entry?: unknown } | null)?.entry
  if (!Array.isArray(entries)) return out
  for (const entry of entries as { changes?: unknown }[]) {
    if (!Array.isArray(entry?.changes)) continue
    for (const change of entry.changes as { field?: string; value?: ChangeValue }[]) {
      const v = change?.value
      const phoneId = v?.metadata?.phone_number_id
      if (!phoneId || typeof phoneId !== 'string') continue
      const one = (m: WebhookMessage, fromMe: boolean): void => {
        if (!m || typeof m.id !== 'string' || !m.id) return
        const peer = digits(fromMe ? m.to : m.from)
        if (peer.length < 8 || peer.length > 15) return // a contact known only by a username (no phone) isn't kept here
        const at = when(m.timestamp)
        if (m.type === 'reaction') {
          if (typeof m.reaction?.message_id === 'string' && m.reaction.message_id) out.reactions.push({ phoneId, peer, fromMe, at, target: m.reaction.message_id, emoji: typeof m.reaction.emoji === 'string' ? m.reaction.emoji : '' })
          return
        }
        // https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/smb_message_echoes
        if (m.type === 'edit' || m.type === 'revoke') {
          const target = m.type === 'edit' ? m.edit?.original_message_id : m.revoke?.original_message_id
          if (typeof target !== 'string' || !target) return
          const text = m.type === 'edit' && m.edit?.message ? textOf(m.edit.message) : undefined
          out.edits.push({ phoneId, peer, fromMe, at, target, kind: m.type === 'edit' ? 'edit' : 'delete', ...(text ? { text } : {}) })
          return
        }
        const text = textOf(m)
        if (text === undefined) return
        const media = mediaOf(m)
        const quotedId = typeof m.context?.id === 'string' && m.context.id ? m.context.id : undefined
        const name = fromMe ? '' : oneLine(v.contacts?.find((c) => digits(c?.wa_id) === peer)?.profile?.name, 120)
        out.messages.push({ phoneId, peer, fromMe, name, id: m.id, at, text, ...(media ? { media } : {}), ...(quotedId ? { quotedId } : {}) })
      }
      if (Array.isArray(v.messages)) for (const m of v.messages) one(m, false)
      if (Array.isArray(v.message_echoes)) for (const m of v.message_echoes) one(m, true)
      if (Array.isArray(v.statuses))
        for (const s of v.statuses) {
          if (s?.status !== 'failed' || typeof s.id !== 'string') continue
          const e = Array.isArray(s.errors) ? s.errors[0] : undefined
          out.failures.push({ phoneId, id: s.id, peer: digits(s.recipient_id), ...(typeof e?.code === 'number' ? { code: e.code } : {}), text: metaText(e?.code, 400, e?.error_data?.details ?? e?.message ?? e?.title) })
        }
    }
  }
  return out
}
