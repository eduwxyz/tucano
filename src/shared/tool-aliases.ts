// The agents' tools had Portuguese names and arguments until they all moved to English. What was said
// under the old ones still arrives: a skill, an agent's instructions or a wiki page that names
// `navegador_abrir`, a model that remembers it, an approval or an "always allow" saved before. This is
// the one place that knows the old words, and it turns a call made with them into today's call.
import { ownValue } from './own-value'

// Old tool name → today's.
export const TOOL_RENAMES: Readonly<Record<string, string>> = {
  apps_listar: 'app_list',
  app_abrir: 'app_open',
  app_ver: 'app_read',
  app_clicar: 'app_click',
  app_escrever: 'app_type',
  app_tecla: 'app_key',
  navegador_abrir: 'browser_open',
  navegador_clicar: 'browser_click',
  navegador_digitar: 'browser_type',
  navegador_tecla: 'browser_key',
  navegador_rolar: 'browser_scroll',
  navegador_voltar: 'browser_back',
  navegador_ler: 'browser_read',
  navegador_ver: 'browser_screenshot',
  navegador_esperar: 'browser_wait',
  navegador_baixados: 'browser_downloads',
  navegador_anexar: 'browser_attach',
  navegador_login: 'browser_login',
  buscar_threads: 'search_threads',
  ler_thread: 'read_thread',
  pedir: 'delegate',
  responder_pedido: 'answer_delegation',
  cancelar_pedido: 'cancel_delegation',
  ler_guia: 'read_guide',
  buscar_memorias: 'search_memories',
  lembrar: 'remember',
  entregar_resultado: 'deliver_result',
  agendar_rotina: 'schedule_routine',
  cancelar_rotina: 'cancel_routine',
  ver_imagem: 'view_image',
  ler_anexo: 'read_attachment',
  ler_skill: 'read_skill',
  propor_skill: 'propose_skill',
  ver_estado: 'workspace_state',
  propor_feedback: 'propose_feedback',
  propor_ajuste: 'propose_agent_change',
  propor_rotina: 'propose_routine',
  ler_rotinas: 'read_routines',
  ler_agente: 'read_agent',
  propor_rotinas: 'propose_routine_action',
  propor_arquivar: 'propose_archive',
  propor_canal: 'propose_channel',
  fazer_eu_mesmo: 'do_it_myself',
  propor_agente: 'propose_agent',
  propor_time: 'propose_team',
  buscar_na_web: 'search_web',
  ler_pagina: 'read_web_page',
  wiki_indice: 'wiki_index',
  wiki_buscar: 'wiki_search',
  wiki_ler: 'wiki_read',
  docs_listar: 'docs_list',
  docs_buscar: 'docs_search',
  docs_ler: 'docs_read',
  docs_guardar: 'docs_save',
  docs_mover: 'docs_move',
  pedir_acesso: 'request_access',
  pedir_chave: 'request_key',
  pedir_conta: 'request_account',
  ligar_conta: 'connect_account',
  seguir_na_dm: 'continue_in_dm',
  abrir_pr: 'open_pr'
}

// Old argument → today's, the same word in every tool and at any depth (a row of a result card, a
// connector of a proposed agent, a team's channel).
const ARG_RENAMES: Readonly<Record<string, string>> = {
  _motivo: '_reason',
  _conferi: '_checked',
  _fontes: '_sources',
  acao: 'action',
  acoes: 'actions',
  agente: 'agent',
  agentes: 'agents',
  alvo: 'target',
  arquivo: 'file',
  botao_direito: 'right_click',
  busca: 'query',
  caminho: 'path',
  canal: 'channel',
  computador: 'computer',
  conector: 'connector',
  conectores: 'connectors',
  continuar: 'continues',
  cor: 'color',
  data: 'date',
  de: 'from',
  desligada: 'off',
  dia_do_mes: 'day_of_month',
  dias: 'days',
  direcao: 'direction',
  documento: 'document',
  ensaio: 'rehearsal',
  escrita: 'write',
  esforco: 'effort',
  funcao: 'role',
  hora: 'time',
  horario: 'time',
  horarios: 'times',
  horas: 'times',
  instrucoes: 'instructions',
  limite: 'limit',
  linhas: 'rows',
  modelo: 'model',
  modelo_reserva: 'reserve_model',
  mostrado: 'shown',
  mostrar: 'show',
  motivo: 'reason',
  navegador: 'browser',
  nivel: 'level',
  no_lugar_de: 'instead_of',
  nome: 'name',
  nota: 'note',
  o_que: 'what',
  onde: 'where',
  pagina: 'page',
  para: 'to',
  pasta: 'folder',
  pastas: 'folders',
  pedido: 'request',
  prazo_horas: 'due_hours',
  primeira_tarefa: 'first_task',
  pronto: 'done_when',
  quando_usar: 'when_to_use',
  quantos: 'count',
  rascunho: 'draft',
  receita: 'recipe',
  resposta: 'answer',
  resumo: 'summary',
  rotinas: 'routines',
  rotulo: 'label',
  segundos: 'seconds',
  selo: 'badge',
  senha: 'password',
  sobre: 'about',
  substitui: 'replaces',
  tecla: 'key',
  teclando: 'key_by_key',
  tema: 'topic',
  texto: 'text',
  tipo: 'kind',
  titulo: 'title',
  uma_vez: 'once',
  usuario: 'username',
  valor: 'value'
}

// Old fixed values → today's, by the (today's) argument they come in.
const VALUE_RENAMES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  direction: { baixo: 'down', cima: 'up' },
  level: { leitura: 'read', escrita: 'write' },
  about: { usuario: 'user', agente: 'agent' },
  computer: { nenhum: 'none' },
  action: { apagar: 'delete', ligar: 'enable', desligar: 'disable' },
  days: { dom: 'sun', seg: 'mon', ter: 'tue', qua: 'wed', qui: 'thu', sex: 'fri', sab: 'sat' },
  where: { 'menu de contexto': 'context_menu', 'barra de menus': 'menu_bar' } // an app click's approval
}

// Today's name for a tool, whether it was called by the old one or not.
export const toolName = (name: string): string => ownValue(TOOL_RENAMES, name) ?? name

// A connector:tool pair (an "always allow"), with the tool under today's name.
export const toolKey = (key: string): string => {
  const at = key.lastIndexOf(':')
  return at < 0 ? toolName(key) : `${key.slice(0, at)}:${toolName(key.slice(at + 1))}`
}

const renameValue = (key: string, v: unknown): unknown => {
  const values = ownValue(VALUE_RENAMES, key)
  if (!values) return v
  if (typeof v === 'string') return ownValue(values, v) ?? v
  if (Array.isArray(v)) return v.map((x) => (typeof x === 'string' ? (ownValue(values, x) ?? x) : x))
  return v
}

const renameArgs = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(renameArgs)
  if (!v || typeof v !== 'object') return v
  const out: Record<string, unknown> = {}
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    const key = ownValue(ARG_RENAMES, k) ?? k
    // Today's word wins when a call somehow has both.
    if (key !== k && Object.hasOwn(v as Record<string, unknown>, key)) continue
    // defineProperty, not out[key]: an argument named __proto__ must stay an own argument, not the prototype.
    Object.defineProperty(out, key, { value: renameValue(key, renameArgs(x)), enumerable: true, writable: true, configurable: true })
  }
  return out
}

// A call as it is made today. Only a call under an old name has its arguments renamed: today's tools
// take today's words, and an argument of today's that happens to look Portuguese is left alone.
export function upgradeCall(name: string, args: Record<string, unknown>): { name: string; args: Record<string, unknown> } {
  const now = ownValue(TOOL_RENAMES, name)
  return now ? { name: now, args: renameArgs(args) as Record<string, unknown> } : { name, args }
}
