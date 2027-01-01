// The site's routes (site/paineis.js, site/conta.js). Signed in by a code in the email; the session is a cookie of
// tucano.sh this page never sees.
import type { PanelDoc } from '../shared/panels'

export type PanelState = 'draft' | 'live' | 'ended'
export interface Row { id: string; panel: PanelDoc; state: PanelState; liveAt: string | null; people: number; emails: number }
export interface Results { results: { step: string; value: string; answers: number }[]; emails: { email: string; lang: string; created_on: string }[] }

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly fields: string[] = []) {
    super(message)
  }
}
async function ask<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(`/api/${path}`, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const got = (await r.json().catch(() => ({}))) as T & { error?: string; fields?: string[] }
  if (!r.ok) throw new ApiError(got.error ?? String(r.status), r.status, got.fields)
  return got
}

export const sendCode = (email: string): Promise<unknown> => ask('conta/codigo', { email, lang: 'pt' })
export const enter = (email: string, code: string): Promise<unknown> => ask('conta/entrar', { email, code, lang: 'pt', web: true })
export const leave = (): Promise<unknown> => ask('conta/sair', {})
export const list = (): Promise<Row[]> => ask<{ panels: Row[] }>('paineis/todos').then((r) => r.panels)
export const results = (id: string): Promise<Results> => ask(`paineis/respostas?id=${encodeURIComponent(id)}`)
export const save = (panel: PanelDoc, fresh: boolean): Promise<{ state: PanelState }> => ask('paineis/salvar', { panel, ...(fresh ? { fresh: true } : {}) })
export const setState = (id: string, state: 'live' | 'ended'): Promise<unknown> => ask('paineis/estado', { id, state })
export const erase = (id: string): Promise<unknown> => ask('paineis/apagar', { id })
