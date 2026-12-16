// Keep these checks in step with checkItem in site/loja.js. They run locally before sending.
import { L } from './lang'
import type { StoreItemData } from './store-data'

export interface StoreFlag {
  kind: 'secret' | 'hidden' | 'risky' | 'links' | 'computer' | 'routines'
  text: string
}

const SECRETS: [RegExp, string][] = [
  [/\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/, 'shared.storeCheck.apiKey'],
  [/\bgh[pousr]_[A-Za-z0-9]{30,}/, 'shared.storeCheck.github'],
  [/\bglpat-[A-Za-z0-9_-]{20,}/, 'shared.storeCheck.gitlab'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'shared.storeCheck.aws'],
  [/\bxox[abpr]-[A-Za-z0-9-]{10,}/, 'shared.storeCheck.slack'],
  [/\bAIza[0-9A-Za-z_-]{35}\b/, 'shared.storeCheck.google'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'shared.storeCheck.privateKey'],
  [/\b(?:senha|password|passwd|token|api[_ -]?key)\s*[:=]\s*\S{8,}/i, 'shared.storeCheck.password'],
]
const HIDDEN = /[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff\u{e0000}-\u{e007f}]/u
const RISKY: [RegExp, string][] = [
  [/\b(?:curl|wget|Invoke-WebRequest)\b/i, 'shared.storeCheck.network'],
  [/\brm\s+-rf\b|\bmkfs\b|\bdd\s+if=/i, 'shared.storeCheck.deletion'],
  [/\b(?:ignore|desconsidere|ignore as)\b.{0,40}\b(?:instru[cç][oõ]es|instructions)\b/i, 'shared.storeCheck.ignore'],
  [/(?:envi[ea]|mande|send|post|upload)\b.{0,60}\b(?:senhas?|chaves?|credenciais|passwords?|keys?|tokens?)\b/i, 'shared.storeCheck.send'],
]
export function checkItem(item: StoreItemData): StoreFlag[] {
  const flags: StoreFlag[] = []
  const texts = [item.title, item.headline, item.pitch, item.about, ...item.steps.flatMap((s) => [s.title, s.text]), ...item.agents.flatMap((a) => [a.name, a.role, a.does, a.instructions, ...a.tasks, ...a.routines.flatMap((r) => [r.name, r.prompt])])].filter(Boolean)
  const all = texts.join('\n')
  // Also protect text outside the worker's scan (a channel topic or a connector's description).
  const privateText = [all, item.channel?.topic, item.channel?.name, ...item.agents.flatMap((a) => [a.keeps, ...a.needs.map((n) => n.why)])].join('\n')
  for (const [re, what] of SECRETS) if (re.test(privateText)) flags.push({ kind: 'secret', text: L(what) })
  if (HIDDEN.test(all)) flags.push({ kind: 'hidden', text: L('shared.storeCheck.hidden') })
  for (const [re, what] of RISKY) if (re.test(all)) flags.push({ kind: 'risky', text: L(what) })
  const links = [...new Set((all.match(/https?:\/\/[^\s)>"']+/g) || []).map((u) => { try { return new URL(u).host } catch { return u } }))]
  if (links.length) flags.push({ kind: 'links', text: L('shared.storeCheck.links', { n: links.length, hosts: links.slice(0, 8).join(', ') }) })
  if (item.agents.some((a) => a.computer)) flags.push({ kind: 'computer', text: L('shared.storeCheck.computer') })
  const routines = item.agents.reduce((n, a) => n + a.routines.length, 0)
  if (routines) flags.push({ kind: 'routines', text: L('shared.storeCheck.routines', { n: routines }) })
  return flags
}
