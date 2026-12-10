// Documentos, as the agents' tools: look at the folders they reach, search, read, save a delivery, move it.
// Access is enforced inside Docs (agentMayFor: what the agent may AND the person it works for may); these
// tools only call it with the right agent and requester, and turn a refusal into a plain tool error.
// A folder or document that doesn't exist and one that isn't allowed read the same, on purpose.
import { basename, extname, join } from 'node:path'
import { readFileSync } from 'node:fs'
import { acceptsDoc, MAX_DOC_BYTES, parseActor, type Doc, type DocOrigin } from '../shared/docs'
import { L } from '../shared/lang'
import type { Agent, Artifact } from '../shared/types'
import { approvalNeeded, type Requester } from '../shared/doc-access'
import type { AgentDoc, AgentFolder, Docs } from './docs'
import type { ToolDef } from './gateway'

export const DOCS_LISTAR = 'docs_listar'
export const DOCS_BUSCAR = 'docs_buscar'
export const DOCS_LER = 'docs_ler'
export const DOCS_GUARDAR = 'docs_guardar'
export const DOCS_MOVER = 'docs_mover'

const str = (description: string, key: string, extra = {}) => ({ [key]: { type: 'string', description: L(description), ...extra } })

export const DOCS_TOOLS: ToolDef[] = [
  {
    name: DOCS_LISTAR,
    get description() {
      return L('core.docsTools.showsTheDocumentsFolders')
    },
    get inputSchema() {
      return { type: 'object' as const, properties: str('core.docsTools.arg.folderAPathLikeFinanceiro', 'pasta') }
    }
  },
  {
    name: DOCS_BUSCAR,
    get description() {
      return L('core.docsTools.searchesTheDocumentsInYour')
    },
    get inputSchema() {
      return { type: 'object' as const, properties: { ...str('core.docsTools.arg.wordsThatWouldBeInTheDocument', 'busca'), ...str('core.docsTools.arg.onlyInThisFolderAndTheOnes', 'pasta') }, required: ['busca'] }
    }
  },
  {
    name: DOCS_LER,
    get description() {
      return L('core.docsTools.opensADocumentAndBringsIts')
    },
    get inputSchema() {
      return { type: 'object' as const, properties: str('core.docsTools.arg.documentAPathLikeFinanceiro', 'documento'), required: ['documento'] }
    }
  },
  {
    name: DOCS_GUARDAR,
    get description() {
      return L('core.docsTools.savesAFileInDocumentsInA')
    },
    get inputSchema() {
      return {
        type: 'object' as const,
        properties: {
          ...str('core.docsTools.arg.folderToSaveInAPathOrAnId', 'pasta'),
          ...str('core.docsTools.arg.fileNameWithExtensionRequired', 'nome'),
          ...str('core.docsTools.arg.pathToAFileInYourComputer', 'arquivo'),
          ...str('core.docsTools.arg.idOfAFileAlreadyShownInThis', 'mostrado'),
          ...str('core.docsTools.arg.contentToSaveAsATextMarkdown', 'texto'),
          ...str('core.docsTools.arg.oneLineSayingWhatThisFile', 'resumo'),
          ...str('core.docsTools.arg.whatChangedWhenItIsANewVersion', 'nota'),
          ...str('core.docsTools.arg.idOrPathOfTheDocumentThis', 'substitui'),
          rascunho: { type: 'boolean', description: L('core.docsTools.setTrueWhenThisIsNotFinal') }
        },
        required: ['resumo']
      }
    }
  },
  {
    name: DOCS_MOVER,
    get description() {
      return L('core.docsTools.movesADocumentToAnotherFolder')
    },
    get inputSchema() {
      return { type: 'object' as const, properties: { ...str('core.docsTools.arg.documentAPathOrAnId', 'documento'), ...str('core.docsTools.arg.destinationFolderAPathOr', 'pasta'), ...str('core.docsTools.arg.newNameWithExtensionOptional', 'nome') }, required: ['documento', 'pasta'] }
    }
  }
]
export const DOCS_TOOL_NAMES = new Set(DOCS_TOOLS.map((t) => t.name))

const MAX_READ = 40_000
const MAX_LIST = 60
const MAX_FOLDERS = 80

// What the run lends these tools: who is asking, where the reply is, and how a file becomes a card in the chat.
export interface DocsCtx {
  docs: Docs
  agent: Agent
  requester: Requester // whom the agent works for: one person, a list (everyone who reads the reply), or nobody
  askedBy?: string // the one person who asked, kept on what is saved
  conversationId: string
  messageId: string
  routineId?: string
  threadId?: string // the thread this reply is posted in, when it is in one
  dataDir: string
  shown: (id: string) => Artifact | undefined // a file shown in this conversation (undefined for another one's)
  fromComputer?: (path: string, title: string) => Promise<{ artifact: Artifact } | { error: string }> // show_file: copies out of the agent's computer, attaches the card
  fromText: (name: string, data: Buffer, title: string) => Artifact | undefined // writes the bytes to the artifact store, attaches the card
  mask?: (text: string) => string // the Cofre's values out of a text the agent wrote, as they are out of a file it shows
}
export type DocsResult = { text: string; error?: boolean; step: { label: string; detail: string } }

const arg = (a: Record<string, unknown>, k: string): string => (typeof a[k] === 'string' ? a[k].trim() : '')
const one = (s: string): string => s.replace(/\s+/g, ' ').trim()
const where = (path: string): string => path.split('/').slice(0, -1).join(' › ')
const day = (t: number): string => new Date(t).toISOString().slice(0, 10)
const KINDS: Record<string, string> = {
  image: 'core.docsTools.kind.image',
  markdown: 'core.docsTools.kind.markdown',
  html: 'core.docsTools.kind.html',
  pdf: 'core.docsTools.kind.pdf',
  csv: 'core.docsTools.kind.csv',
  text: 'core.docsTools.kind.text',
  docx: 'core.docsTools.kind.docx',
  xlsx: 'core.docsTools.kind.xlsx'
}
const kindWord = (k: string): string => (KINDS[k] ? L(KINDS[k]) : k)
const notFolder = (): string => L('core.docsTools.iDidntFindThatFolderAmong')
const wrongType = (): string => L('core.docsTools.thatKindOfFileDoesntFitIn')

function who(docs: Docs, actor: string): string {
  const a = parseActor(actor)
  if (a.kind === 'person') return docs.deps.people().find((p) => p.id === a.id)?.name ?? L('core.docsTools.someoneWhoLeft')
  if (a.kind === 'agent') return docs.deps.agents().find((x) => x.id === a.id)?.name ?? L('core.docsTools.agent')
  return L('core.docsTools.outsideTucano')
}
const mark = (d: Pick<Doc, 'status' | 'filing'>): string =>
  (d.status === 'review' ? ` ${L('core.docsTools.waitingForApproval')}` : d.status === 'draft' ? ` ${L('core.docsTools.draft')}` : '') + (d.filing?.state === 'filed' ? ` ${L('core.docsTools.filedAutomatically')}` : '')
const docLine = (docs: Docs, d: AgentDoc): string => `- ${d.path} (${kindWord(d.kind)}, v${d.version}) · ${d.summary ? `${one(d.summary).slice(0, 140)} · ` : ''}${L('core.docsTools.updatedByWhoOnDay', { who: who(docs, d.updatedBy), day: day(d.updatedAt) })}${mark(d)}`

async function guardar(c: DocsCtx, a: Record<string, unknown>): Promise<DocsResult> {
  const label = L('core.docsTools.savedInDocuments')
  const fail = (text: string, detail = ''): DocsResult => ({ text, error: true, step: { label, detail } })
  const arquivo = arg(a, 'arquivo')
  const mostrado = arg(a, 'mostrado')
  // What is kept is read by everyone the folder is shared with: a value of the Cofre has no place in it.
  const textoRaw = typeof a['texto'] === 'string' ? (c.mask ? c.mask(a['texto']) : a['texto']) : ''
  const pasta = arg(a, 'pasta')
  const substitui = arg(a, 'substitui')
  const resumo = one(arg(a, 'resumo'))
  const given = [arquivo, mostrado, textoRaw.length ? 'x' : ''].filter(Boolean).length
  if (given !== 1) return fail(L('core.docsTools.giveExactlyOneSourceArquivo'))
  if (!pasta && !substitui) return fail(L('core.docsTools.missingTheFolderSeeTheFolders'))
  if (!resumo) return fail(L('core.docsTools.missingTheSummaryOneLine'))
  // The folder (or, with substitui, the document) must be one this person may save in. Checked before any card is made, so a refused save leaves none behind.
  // A path is walked through what the agent reads (a folder it saves in can sit under one it only reads), as docs_listar prints it.
  const writable = new Set(c.docs.foldersFor(c.agent, c.requester, 'write').map((x) => x.id))
  const readable = new Set(c.docs.foldersFor(c.agent, c.requester, 'read').map((x) => x.id))
  if (pasta && !c.docs.resolveFolder(pasta, writable, undefined, readable)) return fail(L('core.docsTools.iDidntFindThatFolderAmong2'))
  if (substitui && !c.docs.resolveDoc(substitui, writable, undefined, readable)) return fail(L('core.docsTools.iDidntFindThatDocumentAmong'))
  let name = arg(a, 'nome').replace(/[/\\]/g, '_')
  const sourceName = arquivo ? basename(arquivo) : ''
  let artifact: Artifact | undefined
  let data: Buffer
  let note = ''
  if (textoRaw.length) {
    if (!name) return fail(L('core.docsTools.withTextoAlsoGiveTheFile'))
    if (!acceptsDoc(name)) return fail(wrongType(), name)
    data = Buffer.from(textoRaw, 'utf8')
    if (data.length > MAX_DOC_BYTES) return fail(L('core.docsTools.fileIsTooBigForDocuments'))
    artifact = c.fromText(name, data, name)
    if (!artifact) note = L('core.docsTools.iCouldntShowTheFileInThe')
  } else if (mostrado) {
    artifact = c.shown(mostrado)
    if (!artifact) return fail(L('core.docsTools.iDidntFindThatShownFileIn'))
    if (!name) name = artifact.name
    else if (!extname(name)) name += extname(artifact.name)
    if (!acceptsDoc(name)) return fail(wrongType(), name)
    try {
      data = readFileSync(join(c.dataDir, 'artifacts', artifact.id, artifact.name))
    } catch {
      return fail(L('core.docsTools.iCouldntReadThatFile'))
    }
    if (data.length > MAX_DOC_BYTES) return fail(L('core.docsTools.fileIsTooBigForDocuments'))
  } else {
    if (!acceptsDoc(name || sourceName)) return fail(wrongType(), name || sourceName)
    if (!c.fromComputer) return fail(L('core.docsTools.youDontHaveAComputerHere'))
    const got = await c.fromComputer(arquivo, name || sourceName)
    if ('error' in got) return fail(got.error)
    artifact = got.artifact
    if (!name) name = sourceName
    else if (!extname(name)) name += extname(sourceName)
    if (!acceptsDoc(name)) return fail(wrongType(), name)
    try {
      data = readFileSync(join(c.dataDir, 'artifacts', artifact.id, artifact.name))
    } catch {
      return fail(L('core.docsTools.iCouldntReadThatFile'))
    }
    if (data.length > MAX_DOC_BYTES) return fail(L('core.docsTools.fileIsTooBigForDocuments2'))
  }
  const origin: DocOrigin = { conversationId: c.conversationId, messageId: c.messageId, agentId: c.agent.id, ...(c.askedBy ? { askedBy: c.askedBy } : {}), ...(c.routineId ? { routineId: c.routineId } : {}), ...(c.threadId ? { threadId: c.threadId } : {}), ...(artifact ? { artifactId: artifact.id } : {}) }
  try {
    const d = await c.docs.saveFor(c.agent, c.requester, { folderId: pasta, name, data, summary: resumo, note: arg(a, 'nota'), draft: a['rascunho'] === true, ...(substitui ? { replaces: substitui } : {}), origin })
    const folder = where(d.path)
    const text =
      d.status === 'review'
        ? L('core.docsTools.savedInFolderAsNameVersion', { folder, name: d.name, version: d.version, note })
        : d.status === 'draft'
          ? L('core.docsTools.savedAsADraftInFolderAsName', { folder, name: d.name, version: d.version, note })
          : L('core.docsTools.savedInFolderAsNameVersion2', { folder, name: d.name, version: d.version, note })
    return { text, step: { label: L('core.docsTools.savedInDocuments'), detail: `${d.name} · ${folder}` } }
  } catch (e) {
    return fail(c.docs.cleanError(e), name)
  }
}

// One call: the text for the agent, and the step the reply shows. Access is read again from the current data on every call.
export async function docsCall(c: DocsCtx, name: string, args: Record<string, unknown>): Promise<DocsResult> {
  const { docs, agent, requester } = c
  try {
    if (name === DOCS_GUARDAR) return await guardar(c, args)

    if (name === DOCS_LISTAR) {
      const pasta = arg(args, 'pasta')
      const label = L('core.docsTools.lookedAtTheDocumentsFolders')
      if (!pasta) {
        const folders = docs.foldersFor(agent, requester, 'read')
        if (!folders.length) return { text: L('core.docsTools.youDontReachAnyDocuments'), step: { label, detail: '' } }
        const writable = new Set(docs.foldersFor(agent, requester, 'write').map((f) => f.id))
        const count = new Map<string, number>()
        for (const d of docs.listFor(agent, requester).docs) count.set(d.folderId, (count.get(d.folderId) ?? 0) + 1)
        const line = (f: AgentFolder): string => {
          const n = count.get(f.id) ?? 0
          return `- ${f.path}${f.rule ? ` — ${one(f.rule).slice(0, 160)}` : ''} (${n === 1 ? L('core.docsTools.n1File') : L('core.docsTools.nFiles', { n })}${writable.has(f.id) ? L('core.docsTools.youMaySaveHere') : ''})`
        }
        const sorted = [...folders].sort((x, y) => x.path.localeCompare(y.path))
        const rest = sorted.length - MAX_FOLDERS
        return { text: `${sorted.slice(0, MAX_FOLDERS).map(line).join('\n')}${rest > 0 ? `\n${L('core.docsTools.andRestMoreFoldersGiveThe', { rest })}` : ''}`, step: { label, detail: L('core.docsTools.folderscountFolders', { foldersCount: folders.length }) } }
      }
      const reach = docs.foldersFor(agent, requester, 'read')
      const at = docs.resolveFolder(pasta, new Set(reach.map((f) => f.id)))
      if (!at) return { text: notFolder(), error: true, step: { label, detail: pasta } }
      const inside = docs.listFor(agent, requester, at.id)
      const canSave = docs.foldersFor(agent, requester, 'write').some((f) => f.id === at.id)
      const at2 = reach.find((f) => f.id === at.id)
      const asks = approvalNeeded(reach, at.id) ? [L('core.docsTools.inThisFolderWhatYouSaveWaits')] : []
      const head = [`# ${at2?.path ?? at.name}`, at.rule ? `${L('core.docsTools.thisFoldersRuleWrittenBy')}: ${at.rule.trim()}\n${L('core.docsTools.ruleOnlyAppliesToHowFiles')}` : L('core.docsTools.thisFolderHasNoWrittenRule'), canSave ? L('core.docsTools.youMaySaveHere2') : L('core.docsTools.youCanOnlyReadHereNotSave'), ...asks]
      const subs = inside.folders.length ? [`\n${L('core.docsTools.subfolders')}:`, ...inside.folders.map((f) => `- ${f.path}${f.rule ? ` — ${one(f.rule).slice(0, 160)}` : ''}`)] : []
      const shown = inside.docs.slice(0, MAX_LIST)
      const files = inside.docs.length ? [`\n${L('core.docsTools.files')}:`, ...shown.map((d) => docLine(docs, d)), ...(inside.docs.length > shown.length ? [L('core.docsTools.andDocscountMoreFilesThe', { docsCount: inside.docs.length - shown.length })] : [])] : [`\n${L('core.docsTools.noFilesYet')}`]
      return { text: [...head, ...subs, ...files].join('\n'), step: { label, detail: at2?.path ?? at.name } }
    }

    if (name === DOCS_BUSCAR) {
      const busca = arg(args, 'busca')
      const label = L('core.docsTools.searchedDocuments')
      if (!busca) return { text: L('core.docsTools.missingWhatToSearchFor'), error: true, step: { label, detail: '' } }
      const hits = docs.searchFor(agent, requester, busca, arg(args, 'pasta') || undefined)
      const step = { label, detail: `${busca} · ${hits.length === 1 ? L('core.docsTools.n1Document') : L('core.docsTools.hitscountDocuments', { hitsCount: hits.length })}` }
      if (!hits.length) return { text: L('core.docsTools.noDocumentWithBuscaInYour', { busca }), step }
      return { text: hits.map((h) => `- ${h.doc.path}${h.doc.summary ? ` · ${one(h.doc.summary).slice(0, 140)}` : ''}${mark(h.doc)}\n  ${one(h.snippet)}`).join('\n'), step }
    }

    if (name === DOCS_LER) {
      const ref = arg(args, 'documento')
      const label = L('core.docsTools.readInDocuments')
      if (!ref) return { text: L('core.docsTools.missingTheDocument'), error: true, step: { label, detail: '' } }
      const { doc, text, note } = await docs.readFor(agent, requester, ref)
      const cut = text.length > MAX_READ
      const body = text.trim() ? (cut ? text.slice(0, MAX_READ) : text) : doc.kind === 'image' ? L('core.docsTools.thisIsAPictureThereIsNoText') : L('core.docsTools.thisFileHasNoTextToRead')
      const state = doc.status === 'official' ? L('core.docsTools.official') : doc.status === 'review' ? L('core.docsTools.waitingForApproval2') : doc.status === 'draft' ? L('core.docsTools.draft2') : ''
      const ask = doc.status === 'draft' && doc.statusNote.trim() ? `\n${L('core.docsTools.changeAskedOne', { one: one(doc.statusNote) })}` : ''
      const head = `# ${doc.path}\n${kindWord(doc.kind)} · ${L('core.docsTools.versionVersionUpdatedByWho', { version: doc.version, who: who(docs, doc.updatedBy), day: day(doc.updatedAt) })}${state ? ` · ${state}` : ''}${ask}${note ? `\n${note}` : ''}`
      return { text: `${head}\n\n${body}${cut ? `\n…\n${L('core.docsTools.textCutShowedMaxreadOfTextcount', { maxRead: MAX_READ, textCount: text.length })}` : ''}`, step: { label, detail: doc.path } }
    }

    if (name === DOCS_MOVER) {
      const label = L('core.docsTools.movedInDocuments')
      const ref = arg(args, 'documento')
      const pasta = arg(args, 'pasta')
      if (!ref || !pasta) return { text: L('core.docsTools.missingTheDocumentOrTheDestination'), error: true, step: { label, detail: '' } }
      const d = docs.moveFor(agent, requester, ref, pasta, arg(args, 'nome') || undefined)
      return { text: L('core.docsTools.movedToWhereAsName', { where: where(d.path), name: d.name }), step: { label: L('core.docsTools.movedInDocuments'), detail: `${d.name} · ${where(d.path)}` } }
    }
  } catch (e) {
    return { text: docs.cleanError(e), error: true, step: { label: L('core.docsTools.documents'), detail: '' } }
  }
  return { text: L('core.docsTools.unknownTool'), error: true, step: { label: L('core.docsTools.documents'), detail: name } }
}
