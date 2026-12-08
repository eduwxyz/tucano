// What the Tuca has besides building agents: a look at how the workspace is doing (ver_estado),
// and proposals for what already exists (an agent's change, a routine, a channel). A proposal is a
// card, like his new agents: applied when his reply ends, with Desfazer, unless it grants access or
// that's turned off (src/core/tuca-apply.ts); then nothing changes until the person applies it.
// With ver_estado he sees settings, statuses and error messages, never what was said in a conversation
// (of the conversations he reads only what comes back from the requests he made: src/core/delegations.ts).
import { L } from '../shared/lang'
import { safeLimit } from '../shared/limits'
import { usedShare } from '../shared/limits'
import { RECOMMENDED_INSTRUCTION_LENGTH } from '../shared/instructions'
import { channelName, describeSchedule, reservesOf, cleanTimes, dateAt, ENGINES, MAX_TIMES, modelInfo, nextRun, timesOf, validTime, skillAgentsFor, lastFollower, lastFollowerError, type RoutinesAction, type Schedule, type Agent, type AgentChanges, type AgentColor, type Approval, type Connector, type Conversation, type Effort, type GrantLevel, type LentFolder, type Routine, type RoutineInput, type Settings, type Skill, type SkillAssignment, type Proposal, type AgentDraft, proposalsOf } from '../shared/types'
import type { ToolDef } from './gateway'
import { dateArg } from './routines'

const EFFORTS: Effort[] = ['low', 'medium', 'high', 'xhigh']
const AGENT_COLORS: AgentColor[] = ['sky', 'indigo', 'violet', 'rose', 'amber', 'green', 'teal', 'graphite']
const DAY = 24 * 3_600_000

// ---------- ver_estado ----------

// The areas ver_estado can be asked for, in English: the enum is in the model's prompt, and a
// Portuguese enum in an English workspace teaches the model Portuguese words for the app. The names
// that came before them keep working, so a memory or a prompt that already says "agentes" resolves.
const AREAS = ['all', 'harnesses', 'connectors', 'agents', 'routines', 'failures'] as const
type Area = (typeof AREAS)[number]
const AREA_ALIASES: Record<string, Area> = {
  tudo: 'all',
  motores: 'harnesses',
  conectores: 'connectors',
  agentes: 'agents',
  rotinas: 'routines',
  falhas: 'failures'
}

export const VER_ESTADO: ToolDef = {
  name: 'ver_estado',
  get description() {
    return L(
      'Mostra como este workspace está: motores e logins, conectores e seus erros, agentes (modelo, limite, acessos), rotinas (próxima, última, erro) e as respostas que falharam nos últimos 7 dias, com a mensagem de erro. Use antes de dizer por que algo não funciona. Não mostra o conteúdo das conversas.',
      "Shows how this workspace is doing: harnesses and sign-ins, connectors and their errors, agents (model, limit, access), routines (next, last, error) and the replies that failed in the last 7 days, with the error. Use it before saying why something doesn't work. It doesn't show what was said in conversations."
    )
  },
  get inputSchema() {
    return { type: 'object' as const, properties: { area: { type: 'string', enum: [...AREAS] } } }
  }
}

// ---------- propor_feedback ----------

export const FEEDBACK_MAX = 5_000 // what the "Enviar feedback" window takes (core/feedback.ts)

export const PROPOR_FEEDBACK: ToolDef = {
  name: 'propor_feedback',
  get description() {
    return L(
      'Escreve um feedback pra quem faz o Tucano: um bug do app, ou uma ideia pra ele. Aparece como um card; a pessoa revisa e envia ela mesma, você nunca envia. Só sobre o Tucano, não sobre o trabalho dos agentes dela. Escreva no idioma da pessoa, curto e concreto: o que ela fez, o que esperava, o que aconteceu (ou a ideia e pra quê). Sem o conteúdo das conversas, nomes ou dados pessoais.',
      "Writes feedback for the people who make Tucano: a bug in the app, or an idea for it. It shows as a card; the person reviews and sends it themselves, you never send it. Only about Tucano, not about her agents' work. Write in the person's language, short and concrete: what they did, what they expected, what happened (or the idea and what it's for). No conversation content, names or personal data."
    )
  },
  get inputSchema() {
    return { type: 'object' as const, properties: { tipo: { type: 'string', enum: ['bug', 'idea', 'other'] }, texto: { type: 'string' } }, required: ['tipo', 'texto'] }
  }
}

export function feedbackFrom(args: Record<string, unknown>): { draft?: { kind: 'bug' | 'idea' | 'other'; message: string }; error?: string } {
  const kind = args['tipo'] === 'idea' || args['tipo'] === 'other' ? args['tipo'] : 'bug'
  const message = typeof args['texto'] === 'string' ? args['texto'].trim() : ''
  if (!message) return { error: L('Escreva o texto do feedback em `texto`.', 'Write the feedback in `texto`.') }
  return { draft: { kind, message: message.slice(0, FEEDBACK_MAX) } }
}

export interface StateInput {
  settings: Settings
  connectors: Connector[]
  agents: Agent[] // the team, archived ones too (said so)
  conversations: Conversation[]
  routines: Routine[]
  approvals: Approval[]
  failures: { agentId: string; conversationId: string; at: number; status: string; error?: string }[]
  lastRun: (r: Routine) => { status?: string; error?: string } | undefined // the routine's last reply, how it ended
  now: number
}

const when = (at: number | undefined, now: number): string => {
  if (!at) return L('nunca', 'never')
  const d = new Date(at)
  const ago = now - at
  const rel = ago >= 0 ? (ago < 3_600_000 ? L(`há ${Math.max(1, Math.round(ago / 60_000))} min`, `${Math.max(1, Math.round(ago / 60_000))} min ago`) : ago < DAY ? L(`há ${Math.round(ago / 3_600_000)} h`, `${Math.round(ago / 3_600_000)} h ago`) : L(`há ${Math.round(ago / DAY)} dias`, `${Math.round(ago / DAY)} days ago`)) : ''
  return `${d.toISOString().slice(0, 16).replace('T', ' ')}${rel ? ` (${rel})` : ''}`
}

export function workspaceState(area: unknown, x: StateInput): string {
  const asked = String(area ?? '')
  const want = (AREAS as readonly string[]).includes(asked) ? (asked as Area) : (AREA_ALIASES[asked] ?? 'all')
  const show = (a: Area): boolean => want === 'all' || want === a
  const s = x.settings
  const agentName = (id: string): string => x.agents.find((a) => a.id === id)?.name ?? (id === 'router' ? 'router' : L('agente removido', 'removed agent'))
  const where = (id: string): string => {
    const c = x.conversations.find((c) => c.id === id)
    return !c ? L('conversa removida', 'removed conversation') : c.kind === 'dm' ? L(`DM com ${agentName(c.name)}`, `DM with ${agentName(c.name)}`) : `#${c.name}`
  }
  const out: string[] = [
    `${L('Workspace', 'Workspace')}: ${s.workspaceLabel || s.workspaceName}${s.paused ? L(' · PAUSADO: nenhum agente começa a trabalhar e nenhuma rotina roda', ' · PAUSED: no agent starts working and no routine runs') : ''}${s.quietHours ? L(` · horário de silêncio ${s.quietHours.from}–${s.quietHours.to}`, ` · quiet hours ${s.quietHours.from}–${s.quietHours.to}`) : ''}`
  ]
  if (show('harnesses')) {
    const lines = (Object.keys(s.engines) as (keyof typeof ENGINES)[]).map((e) => {
      const st = s.engines[e]
      const state = st.off ? L('desligado na introdução', 'turned off in the introduction') : !st.installed ? L('não instalado', 'not installed') : st.loggedIn ? L(`pronto${st.account ? ` (${st.account})` : ''}`, `ready${st.account ? ` (${st.account})` : ''}`) : L('instalado, sem login', 'installed, not signed in')
      return `- ${ENGINES[e].label}: ${state}${st.version ? ` · v${st.version}` : ''}${st.route === 'gateway' ? L(` · pelo gateway ${st.gateway ?? ''}`, ` · through gateway ${st.gateway ?? ''}`) : ''}${st.warning ? ` · ${st.warning}` : ''}`
    })
    const accounts = (s.accounts ?? []).map((a) => `- ${a.name} (${ENGINES[a.engine].label}): ${a.loggedIn ? L('com login', 'signed in') : L('sem login', 'not signed in')}`)
    out.push(`## ${L('Motores', 'Harnesses')}\n${lines.join('\n')}${accounts.length ? `\n${L('Contas extras', 'Extra accounts')}:\n${accounts.join('\n')}` : ''}\n${L('Roteador', 'Router')}: ${s.routerModel} · ${L('memória', 'memory')}: ${s.memoryModel} (${s.memoryLearning}) · ${L('reserva padrão dos agentes', "agents' default reserve")}: ${s.defaultFallbackModel ? reserveName(s.defaultFallbackModel) : L('nenhum (Configurações › Modelos)', 'none (Settings › Models)')}`)
  }
  if (show('connectors')) {
    const status: Record<Connector['status'], string> = { connected: L('conectado', 'connected'), connecting: L('conectando', 'connecting'), needs_auth: L('pede login', 'needs sign-in'), error: L('com erro', 'error'), disconnected: L('desconectado', 'disconnected') }
    const lines = x.connectors.map((c) => `- ${c.name}: ${status[c.status]}${c.error ? ` · ${c.error}` : ''}`)
    out.push(`## ${L('Conectores', 'Connectors')}\n${lines.join('\n') || L('nenhum adicionado', 'none added')}`)
  }
  if (show('agents')) {
    const lines = x.agents.filter((a) => !a.deleted).map((a) => {
      const m = modelInfo(a.modelId)
      const grants = Object.entries(a.grants).map(([id, g]) => `${x.connectors.find((c) => c.id === id)?.name ?? id} (${g === 'read_write' ? L('escrita', 'write') : g === 'read' ? L('leitura', 'read') : g})`)
      // With no monthly limit (0) there is no month to be a percentage of: say so, rather than "0%".
      const share = usedShare(a.used, a.limit)
      const pct = share === undefined ? undefined : Math.round(share * 100)
      const pending = x.approvals.filter((p) => p.agentId === a.id && p.state === 'pending').length
      return `- ${a.name} (@${a.handle}${a.role ? `, ${a.role}` : ''})${a.archived ? L(' · ARQUIVADO', ' · ARCHIVED') : ''}: ${m ? `${ENGINES[m.engine].label} · ${m.label}` : a.modelId} · ${L('esforço', 'effort')} ${a.effort} · ${pct === undefined ? L('sem limite do mês', 'no monthly limit') : L(`${pct}% do limite do mês`, `${pct}% of the month's limit`)}${pct !== undefined && pct >= 100 ? L(' (ESGOTADO)', ' (USED UP)') : ''} · ${grants.length ? grants.join(', ') : L('sem conectores', 'no connectors')} · ${a.web !== false ? 'web' : L('sem web', 'no web')}${a.computer ? ` · ${a.computerKind === 'mac' ? L('este computador', 'this computer') : 'Docker'}` : ''}${a.browser ? L(' · navegador', ' · browser') : ''}${a.fallbackModelId ? ` · ${L('reserva', 'reserve')} ${reservesOf(a).map((r) => reserveName(r.modelId)).join(' → ')}` : ''}${pending ? L(` · ${pending} aprovação(ões) esperando`, ` · ${pending} approval(s) waiting`) : ''}`
    })
    out.push(`## ${L('Agentes', 'Agents')}\n${lines.join('\n') || L('nenhum ainda', 'none yet')}`)
  }
  if (show('routines')) {
    const lines = x.routines.map((r) => {
      const last = x.lastRun(r)
      const t = r.trigger
      const kind = t?.kind === 'webhook' ? (t.outside ? L('chamada (webhook), neste computador e de fora', 'call (webhook), on this computer and from outside') : L('chamada local (webhook)', 'local call (webhook)')) : t?.kind === 'poll' ? L(`quando aparece algo em ${x.connectors.find((c) => c.id === t.connectorId)?.name ?? t.connectorId} · ${t.tool}, a cada ${t.everyMinutes} min`, `when something new shows in ${x.connectors.find((c) => c.id === t.connectorId)?.name ?? t.connectorId} · ${t.tool}, every ${t.everyMinutes} min`) : `${r.schedule.date ?? (r.schedule.monthDay !== undefined ? L(`dia ${r.schedule.monthDay} de todo mês`, `day ${r.schedule.monthDay} of every month`) : r.schedule.days.join(','))} ${(r.schedule.date === undefined && !r.schedule.once ? timesOf(r.schedule) : [r.schedule.time]).join(', ')}${r.schedule.once ? L(' (uma vez)', ' (once)') : ''}`
      return `- ${r.name} (${agentName(r.agentId)}, ${where(r.conversationId)}): ${r.enabled ? L('ligada', 'on') : L('desligada', 'off')} · ${kind} · ${L('próxima', 'next')} ${r.enabled && r.nextAt ? when(r.nextAt, x.now) : '—'} · ${L('última', 'last')} ${when(r.lastAt, x.now)}${last?.status ? ` (${last.status}${last.error ? `: ${last.error}` : ''})` : ''}${t?.kind === 'poll' && t.error ? L(` · erro ao checar: ${t.error}`, ` · check error: ${t.error}`) : ''}`
    })
    out.push(`## ${L('Rotinas', 'Routines')}\n${lines.join('\n') || L('nenhuma', 'none')}`)
  }
  if (show('failures')) {
    const lines = x.failures.map((f) => `- ${when(f.at, x.now)} · ${agentName(f.agentId)} · ${where(f.conversationId)} · ${f.status}${f.error ? `: ${f.error}` : ''}`)
    out.push(`## ${L('Respostas que falharam (7 dias)', 'Replies that failed (7 days)')}\n${lines.join('\n') || L('nenhuma', 'none')}`)
  }
  return out.join('\n\n')
}

// ---------- proposals ----------

const reasonProp = () => ({ motivo: { type: 'string', description: L('Por que, em uma frase. Aparece no card.', 'Why, in one sentence. It shows on the card.') } })
const agentProp = () => ({ agente: { type: 'string', description: L('O @handle do agente.', "The agent's @handle.") } })
// propor_rotina and propor_canal may also name an agent proposed just before, in the same reply.
const agentOrNewProp = () => ({ agente: { type: 'string', description: L('O @handle do agente, ou o nome de um agente proposto antes nesta mesma resposta (propor_agente ou propor_time): a rotina é criada depois dele.', "The agent's @handle, or the name of an agent proposed earlier in this same reply (propor_agente or propor_time): the routine is made after it.") } })

export const PROPOR_AJUSTE: ToolDef = {
  name: 'propor_ajuste',
  get description() {
    return L(
      'Propõe mudar um agente que já existe (você mesmo, inclusive), num card com o antes e o depois. Com "aplicar na hora", muda quando sua resposta termina e a pessoa pode desfazer; conectores, limite do mês, computador, navegador e pastas sempre esperam ela confirmar no card. É assim que se pede um acesso que falta: proponha no próprio agente, com o motivo. Mande só o que muda; instruções vão inteiras, partindo do texto atual.',
      'Proposes changing an agent that exists (yourself included), as a card with before and after. With "apply right away", it changes when your reply ends and the person can undo it; connectors, the monthly limit, the computer, the browser and folders always wait for them to confirm on the card. That is how to ask for access you lack: propose it on that agent, with the reason. Send only what changes; instructions go whole, starting from the current text.'
    )
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: {
        ...agentProp(),
        nome: { type: 'string' },
        handle: { type: 'string', description: L('Um @handle novo, livre (nem de um arquivado). O que chama o @ antigo passa a chamar o novo.', "A new, free @handle (not an archived one's either). What calls the old @ calls the new one.") },
        funcao: { type: 'string' },
        cor: { type: 'string', enum: AGENT_COLORS, description: L('A cor dele na lista.', 'Its color in the list.') },
        instrucoes: { type: 'string', description: L(`As instruções novas, inteiras. Até ${RECOMMENDED_INSTRUCTION_LENGTH.toLocaleString('pt-BR')} caracteres é a recomendação, não um limite.`, `The new instructions, whole. ${RECOMMENDED_INSTRUCTION_LENGTH.toLocaleString('en-US')} characters is a recommendation, not a limit.`) },
        modelo: { type: 'string', description: L('O id de um modelo da lista "Modelos que dá pra usar".', 'The id of a model from the "Models you can use" list.') },
        esforco: { type: 'string', enum: EFFORTS },
        modelo_reserva: { type: 'string', description: L('O modelo reserva: quando o principal fica sem limite, a resposta segue nele. O id de um modelo da lista, ou "nenhum" pra tirar (aí vale o reserva padrão do workspace, se houver).', 'The reserve model: when the main one runs out of quota, the reply goes on with it. The id of a model from the list, or "nenhum" to remove it (then the workspace default reserve applies, if any).') },
        web: { type: 'boolean' },
        conectores: {
          type: 'array',
          description: L('A lista inteira de conectores que ele passa a ter (os de fora saem). Leitura por padrão.', 'The whole list of connectors it gets (the ones left out go). Read-only by default.'),
          items: { type: 'object', properties: { conector: { type: 'string' }, nivel: { type: 'string', enum: ['leitura', 'escrita'] } }, required: ['conector'] }
        },
        limite: { type: 'number', description: L('O limite do mês, em tokens.', "The month's limit, in tokens.") },
        computador: {
          type: 'string',
          enum: ['nenhum', 'linux', 'mac'],
          description: L(
            'Um computador dá shell (terminal), instalar programas e rodar código. "linux": um container isolado, o certo quase sempre. "mac": direto na máquina onde o Tucano roda (este computador, rodando como a pessoa e com os arquivos dela; no Tucano Pro, o servidor); só quando precisar de algo que só existe ali, ou quando não houver Linux isolado. "nenhum" tira.',
            'A computer gives a shell (terminal), installing programs and running code. "linux": an isolated container, almost always the right one. "mac": right on the machine Tucano runs on (this computer, running as the person and with their files; on Tucano Pro, the server); only when something exists only there, or when there is no isolated Linux. "nenhum" takes it away.'
          )
        },
        navegador: { type: 'boolean', description: L('Um navegador próprio, que abre páginas, clica e digita.', 'A browser of its own, that opens pages, clicks and types.') },
        pastas: {
          type: 'array',
          description: L(
            'Pastas do computador da pessoa a emprestar pro computador do agente (aparecem em /projetos). Só dentro da pasta de usuário, como ~/Workspace/projeto. Só leitura, a não ser com escrita: true. Precisa de computador.',
            "Folders of the person's computer to lend to the agent's computer (they show in /projetos). Only inside the home folder, like ~/Workspace/project. Read-only unless escrita: true. Needs a computer."
          ),
          items: { type: 'object', properties: { caminho: { type: 'string' }, escrita: { type: 'boolean' } }, required: ['caminho'] }
        },
        skills: {
          type: 'array',
          description: L('As skills que ele passa a seguir (on: true) ou deixa de seguir (on: false), pelo nome da skill, como na tela do agente.', 'The skills it starts (on: true) or stops (on: false) following, by the skill name, as on the agent page.'),
          items: { type: 'object', properties: { skill: { type: 'string' }, on: { type: 'boolean' } }, required: ['skill', 'on'] }
        },
        ...reasonProp()
      },
      required: ['agente']
    }
  }
}

export const PROPOR_ROTINA: ToolDef = {
  name: 'propor_rotina',
  get description() {
    return L(
      'Cria uma rotina num horário pra um agente (um pedido que ele faz sozinho nos dias e na hora escolhidos, numa data específica ou todo mês num dia), ou muda uma que existe (substitui), num card: com "aplicar na hora", aplicada quando sua resposta termina, com Desfazer; senão, com Aplicar e Descartar. Use em vez de explicar como criar uma rotina. Mudar uma rotina é com substitui, nunca outra ao lado. Gatilhos (webhook, conector) a pessoa liga em Rotinas.',
      'Makes a scheduled routine for an agent (a request it does on its own on the chosen days and time, on a specific date, or every month on a day), or changes one that exists (substitui), as a card: with "apply right away", applied when your reply ends, with Undo; otherwise with Apply and Discard. Use it instead of explaining how to make a routine. Changing a routine is with substitui, never another one next to it. Triggers (webhook, connector) the person sets in Routines.'
    )
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: {
        substitui: { type: 'string', description: L('O id de uma rotina que existe: muda essa, no lugar. Mande só o que muda.', 'The id of a routine that exists: changes that one, in place. Send only what changes.') },
        ...agentOrNewProp(),
        nome: { type: 'string', description: L('Curto (ex.: "Resumo do dia").', 'Short (e.g. "Daily summary").') },
        pedido: { type: 'string', description: L('O que o agente faz a cada vez, como um pedido a ele. Mudando: o texto inteiro.', 'What the agent does each time, as a request to it. Changing it: the whole text.') },
        onde: { type: 'string', description: L('"dm" (a DM com o agente, o padrão) ou o nome de um canal de que ele participa.', '"dm" (the DM with the agent, the default) or the name of a channel it is in.') },
        dias: { type: 'array', items: { type: 'number' }, description: L('0 = domingo … 6 = sábado. Não precisa com data ou dia_do_mes.', '0 = Sunday … 6 = Saturday. Not needed with data or dia_do_mes.') },
        hora: { type: 'string', description: L('"HH:MM", hora deste computador. Pode faltar se data já traz a hora.', '"HH:MM", this computer\'s time. May be left out when data has the time.') },
        horas: { type: 'array', items: { type: 'string' }, description: L('Vários horários no mesmo dia, cada um "HH:MM" (ex.: ["09:00", "15:00"]): uma rotina só, que roda em cada um. No lugar de hora; não vale com data nem uma_vez.', 'Several times on the same day, each "HH:MM" (e.g. ["09:00", "15:00"]): one routine, which runs at each. Instead of hora; not with data or uma_vez.') },
        data: { type: 'string', description: L('Uma data específica, ISO ("2026-11-17" ou "2026-11-17T09:00"): roda uma vez só, nesse dia. Não pode ter passado.', 'A specific date, ISO ("2026-11-17" or "2026-11-17T09:00"): runs once, on that day. It can\'t be past.') },
        dia_do_mes: { type: 'number', description: L('1 a 31: todo mês nesse dia (num mês mais curto, no último).', '1 to 31: every month on that day (in a shorter month, on its last).') },
        uma_vez: { type: 'boolean', description: L('Roda na próxima vez e desliga.', 'Runs next time, then turns off.') },
        desligada: { type: 'boolean', description: L('true: nasce (ou fica) desligada. Com substitui, false liga.', 'true: made (or kept) off. With substitui, false turns it on.') },
        ...reasonProp()
      }
    }
  }
}

// What exists, read before changing it: the routines (each whole, with its id) and one agent.
export const LER_ROTINAS: ToolDef = {
  name: 'ler_rotinas',
  get description() {
    return L(
      'Lista as rotinas, de todos ou de um agente: id, agente, nome, pedido inteiro, regra, onde roda e se está ligada. Leia antes de mudar, apagar, ligar ou desligar uma.',
      'Lists the routines, for everyone or one agent: id, agent, name, whole request, rule, where it runs and whether it is on. Read it before changing, deleting, turning on or off one.'
    )
  },
  get inputSchema() {
    return { type: 'object' as const, properties: { agente: { type: 'string', description: L('Opcional: só as desse @handle.', "Optional: only this @handle's.") } } }
  }
}

export const LER_AGENTE: ToolDef = {
  name: 'ler_agente',
  get description() {
    return L(
      'Mostra um agente como está: instruções inteiras, @handle, modelo e reserva, esforço, skills, conectores com nível, computador, navegador, web, pastas, canais, se está arquivado. Leia antes de propor_ajuste.',
      "Shows an agent as it is: whole instructions, @handle, model and reserve, effort, skills, connectors with level, computer, browser, web, folders, channels, whether archived. Read it before propor_ajuste."
    )
  },
  get inputSchema() {
    return { type: 'object' as const, properties: { ...agentProp() }, required: ['agente'] }
  }
}

// Routines that exist, deleted or turned on or off at once; agents archived at once.
export const PROPOR_ROTINAS: ToolDef = {
  name: 'propor_rotinas',
  get description() {
    return L(
      'Apaga, liga ou desliga rotinas que existem, várias de uma vez (ids de ler_rotinas), num card só, com Desfazer (que traz até as apagadas). Rotinas repetidas: apague as que sobram.',
      'Deletes, turns on or off routines that exist, several at once (ids from ler_rotinas), on one card, with Undo (which brings back even deleted ones). Repeated routines: delete the extra ones.'
    )
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: {
        acao: { type: 'string', enum: ['apagar', 'ligar', 'desligar'] },
        rotinas: { type: 'array', items: { type: 'string' }, description: L('Os ids.', 'The ids.') },
        ...reasonProp()
      },
      required: ['acao', 'rotinas']
    }
  }
}

export const PROPOR_ARQUIVAR: ToolDef = {
  name: 'propor_arquivar',
  get description() {
    return L(
      'Arquiva agentes, vários de uma vez, num card só: param, e as rotinas desligam. Desfazer traz de volta, com as rotinas que estavam ligadas.',
      'Archives agents, several at once, on one card: they stop, and their routines turn off. Undo brings them back, with the routines that were on.'
    )
  },
  get inputSchema() {
    return { type: 'object' as const, properties: { agentes: { type: 'array', items: { type: 'string' }, description: L('Os @handles dos agentes.', "The agents' @handles.") }, ...reasonProp() }, required: ['agentes'] }
  }
}

export const PROPOR_CANAL: ToolDef = {
  name: 'propor_canal',
  get description() {
    return L('Propõe um canal novo, com os agentes que ficam nele, num card: com "aplicar na hora", criado quando sua resposta termina, com Desfazer; senão, com Aplicar e Descartar.', 'Proposes a new channel, with the agents in it, as a card: with "apply right away", made when your reply ends, with Undo; otherwise with Apply and Discard.')
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: {
        nome: { type: 'string' },
        tema: { type: 'string', description: L('Uma linha dizendo pra que ele serve.', 'One line saying what it is for.') },
        agentes: { type: 'array', items: { type: 'string' }, description: L('Os @handles dos agentes (ou o nome de um proposto antes nesta mesma resposta: entra quando for criado).', "The agents' @handles (or the name of one proposed earlier in this same reply: it joins once made).") },
        threads: { type: 'boolean', description: L('Se cada mensagem abre uma thread (o padrão é responder na conversa).', 'Whether each message opens a thread (by default they answer in the conversation).') },
        ...reasonProp()
      },
      required: ['nome', 'agentes']
    }
  }
}

// Where the app runs: whether an isolated Linux can be had (Docker is there), and what "mac", right on
// the machine, is there: this Mac, this computer (Windows, Linux), or the server (Tucano Pro, no Docker).
export interface Machine {
  linux: boolean
  here: 'mac' | 'computer' | 'server'
}

export interface ProposalCtx {
  agents: Agent[] // the team, not archived
  conversations: Conversation[]
  connectors: Connector[]
  skills?: Skill[] // active and pending, to resolve a skill asked for by name
  usable: (modelId: string) => boolean
  folder?: (path: string) => { path?: string; error?: string } // a folder asked for, checked as lending it: its real path
  machine?: Machine // which computers exist where the app runs; without it, both kinds can be asked for
  pending?: string[] // names of the agents proposed earlier in this same reply (a new-agent card, a team): not made yet
  routines?: Routine[] // the routines the person sees: what substitui and propor_rotinas name, and what a new one would repeat
  everyone?: Pick<Agent, 'id' | 'handle' | 'archived'>[] // every agent there is (archived, deleted and the Tuca too): whose @handle is taken
  renames?: { agentId: string; to: string }[] // the @handle changes proposed earlier in this same reply, in order: they go in before this one
}

// ---------- reading what exists ----------

export interface ReadCtx {
  agents: Agent[] // the agents the person sees: archived ones and the Tuca too
  routines: Routine[] // the routines the person sees
  conversations: Conversation[]
  connectors: Connector[]
  skills: Skill[]
}

const byHandle = (agents: Agent[], raw: unknown): Agent | undefined => {
  const h = String(raw ?? '').trim().replace(/^@/, '').toLowerCase()
  return h ? (agents.find((a) => a.handle.toLowerCase() === h) ?? agents.find((a) => a.name.toLowerCase() === h)) : undefined
}

// One routine as ler_rotinas shows it: the same words propor_rotina takes, and the request whole.
function routineView(r: Routine, x: ReadCtx): Record<string, unknown> {
  const a = x.agents.find((y) => y.id === r.agentId)
  const c = x.conversations.find((y) => y.id === r.conversationId)
  const t = r.trigger
  const times = timesOf(r.schedule)
  const at = times.length > 1 ? { horas: times } : { hora: r.schedule.time }
  const rule: Record<string, unknown> = t
    ? { gatilho: t.kind === 'webhook' ? 'webhook' : `${x.connectors.find((k) => k.id === t.connectorId)?.name ?? t.connectorId} · ${t.tool}, ${L(`a cada ${t.everyMinutes} min`, `every ${t.everyMinutes} min`)}` }
    : r.schedule.date !== undefined
      ? { data: r.schedule.date, hora: r.schedule.time }
      : r.schedule.monthDay !== undefined
        ? { dia_do_mes: r.schedule.monthDay, ...at }
        : { dias: r.schedule.days, ...at, ...(r.schedule.once ? { uma_vez: true } : {}) }
  return {
    id: r.id,
    nome: r.name,
    agente: a ? `@${a.handle}` : null,
    ...(a ? { agente_nome: a.name } : {}),
    ...(a?.archived ? { agente_arquivado: true } : {}),
    onde: c?.kind === 'channel' ? `#${c.name}` : 'dm',
    ligada: r.enabled,
    ...rule,
    ...(t ? {} : { quando: describeSchedule(r.schedule) }),
    ...(r.enabled && r.nextAt ? { proxima: new Date(r.nextAt).toISOString().slice(0, 16).replace('T', ' ') } : {}),
    pedido: r.prompt
  }
}

// ler_rotinas: every routine the person sees, or one agent's, each whole.
export function readRoutines(args: Record<string, unknown>, x: ReadCtx): { text: string; error?: boolean } {
  const asked = typeof args['agente'] === 'string' && args['agente'].trim() ? args['agente'] : undefined
  const agent = asked ? byHandle(x.agents, asked) : undefined
  if (asked && !agent) return { text: unknownAgent(asked), error: true }
  const list = x.routines.filter((r) => !agent || r.agentId === agent.id).sort((a, b) => a.agentId.localeCompare(b.agentId) || a.name.localeCompare(b.name) || a.createdAt - b.createdAt)
  if (!list.length) return { text: agent ? L(`${agent.name} não tem nenhuma rotina.`, `${agent.name} has no routines.`) : L('Não tem nenhuma rotina.', 'There are no routines.') }
  const head = L(
    `${list.length === 1 ? '1 rotina' : `${list.length} rotinas`}${agent ? ` de ${agent.name}` : ''}. Pra mudar uma, propor_rotina com substitui: "<id>"; pra apagar, ligar ou desligar, propor_rotinas com os ids.`,
    `${list.length === 1 ? '1 routine' : `${list.length} routines`}${agent ? ` of ${agent.name}` : ''}. To change one, propor_rotina with substitui: "<id>"; to delete, turn on or turn off, propor_rotinas with the ids.`
  )
  return { text: `${head}
${JSON.stringify(list.map((r) => routineView(r, x)), null, 2)}` }
}

// ler_agente: one agent as it is now, its instructions whole.
export function readAgent(args: Record<string, unknown>, x: ReadCtx): { text: string; error?: boolean } {
  const a = byHandle(x.agents, args['agente'])
  if (!a || a.deleted) return { text: unknownAgent(args['agente']), error: true }
  const mine = x.skills.filter((k) => k.state === 'active' && k.agents.includes(a.id)).map((k) => k.name)
  const all = x.skills.filter((k) => k.state === 'active' && k.agents.length === 0).map((k) => k.name)
  const boss = a.reportsTo ? x.agents.find((y) => y.id === a.reportsTo) : undefined
  const view = {
    id: a.id,
    nome: a.name,
    handle: `@${a.handle}`,
    funcao: a.role,
    cor: a.color,
    arquivado: a.archived,
    ...(a.kind === 'tuca' ? { tuca: true } : {}),
    modelo: a.modelId,
    modelo_reserva: reservesOf(a).map((r) => r.modelId)[0] ?? null,
    ...(reservesOf(a).length > 1 ? { mais_reservas: reservesOf(a).slice(1).map((r) => r.modelId) } : {}),
    esforco: a.effort,
    limite: a.limit,
    web: a.web !== false,
    computador: !a.computer ? 'nenhum' : a.computerKind === 'mac' ? 'mac' : 'linux',
    navegador: !!a.browser,
    pastas: (a.folders ?? []).map((f) => ({ caminho: f.path, escrita: !f.readOnly })),
    conectores: Object.entries(a.grants).map(([id, g]) => ({ conector: x.connectors.find((c) => c.id === id)?.name ?? id, nivel: g === 'read_write' ? 'escrita' : 'leitura' })),
    skills: mine,
    ...(all.length ? { skills_de_todo_o_time: all } : {}),
    canais: x.conversations.filter((c) => c.kind === 'channel' && c.members.includes(a.id)).map((c) => `#${c.name}`),
    ...(boss ? { responde_a: `@${boss.handle}` } : {}),
    rotinas: x.routines.filter((r) => r.agentId === a.id).length,
    instrucoes: a.instructions
  }
  return {
    text: `${L(
      'Pra mudar as instruções, parta de "instrucoes" e mande o texto inteiro em propor_ajuste, já com a mudança. Skills: "skills" são as que ele segue; as de "skills_de_todo_o_time" valem pra todos.',
      'To change the instructions, start from "instrucoes" and send the whole text in propor_ajuste, with the change in. Skills: "skills" are the ones it follows; those in "skills_de_todo_o_time" apply to everyone.'
    )}
${JSON.stringify(view, null, 2)}`
  }
}

// An @handle as the agent page takes it: lowercase letters, numbers, - and _ (accents and spaces turned into those).
export const HANDLE = /^[a-z0-9][a-z0-9_-]{1,31}$/
export const cleanHandle = (raw: string): string =>
  raw
    .trim()
    .replace(/^@/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '')

const text = (args: Record<string, unknown>, k: string, max: number): string => (typeof args[k] === 'string' ? (args[k] as string).trim().slice(0, max) : '')
const instructionsText = (args: Record<string, unknown>): string => (typeof args['instrucoes'] === 'string' ? (args['instrucoes'] as string) : '')
const findAgent = (ctx: ProposalCtx, raw: unknown): Agent | undefined => {
  const h = String(raw ?? '').trim().replace(/^@/, '').toLowerCase()
  return ctx.agents.find((a) => a.handle.toLowerCase() === h) ?? ctx.agents.find((a) => a.name.toLowerCase() === h)
}
// An agent proposed earlier in this reply, by name: it exists once its card is applied.
const pendingAgent = (ctx: ProposalCtx, raw: unknown): string | undefined => {
  const h = String(raw ?? '').trim().replace(/^@/, '').toLowerCase()
  return ctx.pending?.find((n) => n.toLowerCase() === h || n.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '-') === h)
}
const unknownAgent = (raw: unknown): string => L(`Não existe o agente "${String(raw ?? '')}". Use um @handle da lista do time.`, `There's no agent "${String(raw ?? '')}". Use a @handle from the team list.`)

function grantsFrom(raw: unknown, connectors: Connector[]): { grants?: Record<string, GrantLevel>; error?: string } {
  const grants: Record<string, GrantLevel> = {}
  const unknown: string[] = []
  for (const c of Array.isArray(raw) ? (raw as unknown[]) : []) {
    const r = (c ?? {}) as Record<string, unknown>
    const wanted = String(r['conector'] ?? '').trim()
    const found = connectors.find((x) => x.name.toLowerCase() === wanted.toLowerCase())
    if (!found) unknown.push(wanted)
    else grants[found.id] = r['nivel'] === 'escrita' ? 'read_write' : 'read'
  }
  if (unknown.length) return { error: L(`Não existe conector ${unknown.map((u) => `"${u}"`).join(', ')}. Use só os da lista.`, `There's no connector ${unknown.map((u) => `"${u}"`).join(', ')}. Use only the ones in the list.`) }
  return { grants }
}

// The agents a reply proposed so far that don't exist yet: its new-agent card, and its teams'.
export function pendingAgents(run: { agentDraft?: AgentDraft; proposal?: Proposal; proposals?: Proposal[] } | undefined): string[] {
  const teams = proposalsOf(run).flatMap((p) => (p.kind === 'team' && !p.state ? p.agents.map((a) => a.name) : []))
  return [...(run?.agentDraft && !run.agentDraft.state ? [run.agentDraft.name] : []), ...teams]
}

// The computer, browser and folders asked for on propor_ajuste: only what differs from now.
function accessFrom(agent: Agent, args: Record<string, unknown>, ctx: ProposalCtx): { changes: AgentChanges; error?: string } {
  const changes: AgentChanges = {}
  const pc = text(args, 'computador', 10).toLowerCase()
  if (pc && !['nenhum', 'none', 'linux', 'mac'].includes(pc)) return { changes, error: L('computador: "nenhum", "linux" ou "mac".', 'computador: "nenhum", "linux" or "mac".') }
  const wantKind = pc === 'linux' || pc === 'mac' ? pc : undefined
  const noLinux = ctx.machine && !ctx.machine.linux
  if (wantKind === 'linux' && noLinux)
    return {
      changes,
      error:
        ctx.machine!.here === 'server'
          ? L('Aqui não tem Linux isolado: o servidor não tem Docker. O computador daqui é "mac", que roda direto no servidor.', 'There is no isolated Linux here: the server has no Docker. The computer here is "mac", which runs right on the server.')
          : L('Aqui não tem Linux isolado: falta o Docker. Só dá pra pedir "mac", direto neste computador.', 'There is no isolated Linux here: Docker is missing. Only "mac", right on this computer, can be asked for.')
    }
  if ((pc === 'nenhum' || pc === 'none') && agent.computer) changes.computer = false
  if (wantKind) {
    if (!agent.computer) changes.computer = true
    if (wantKind !== (agent.computerKind === 'mac' ? 'mac' : 'linux')) changes.computerKind = wantKind
  }
  if (typeof args['navegador'] === 'boolean' && args['navegador'] !== !!agent.browser) changes.browser = args['navegador']
  if (Array.isArray(args['pastas']) && args['pastas'].length) {
    // Folders are lent to the isolated Linux (they show in /projetos): right on the machine, the agent already reaches them.
    if (noLinux) return { changes, error: L('Aqui não dá pra emprestar pastas: elas vão pro Linux isolado, e aqui não tem.', "Folders can't be lent here: they go to the isolated Linux, and there is none here.") }
    if ((wantKind ?? (agent.computerKind === 'mac' ? 'mac' : 'linux')) === 'mac') return { changes, error: L('Pastas são emprestadas pro Linux isolado. Direto no computador, o agente já alcança os arquivos da pessoa: não peça pastas.', "Folders are lent to the isolated Linux. Right on the computer, the agent already reaches the person's files: don't ask for folders.") }
    const hasComputer = changes.computer ?? agent.computer
    if (!hasComputer) return { changes, error: L('Pastas são emprestadas pro computador do agente: peça computador junto (computador: "linux").', 'Folders are lent to the agent\'s computer: ask for one too (computador: "linux").') }
    if (!ctx.folder) return { changes, error: L('Daqui não dá pra pedir pastas.', "Folders can't be asked for from here.") }
    let next: LentFolder[] = [...(agent.folders ?? [])]
    for (const item of (args['pastas'] as unknown[]).slice(0, 10)) {
      const o = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
      const raw = typeof o['caminho'] === 'string' ? o['caminho'] : ''
      if (!raw.trim()) return { changes, error: L('Cada pasta precisa do caminho.', 'Each folder needs its caminho.') }
      const r = ctx.folder(raw)
      if (!r.path) return { changes, error: r.error ?? L('Essa pasta não dá pra emprestar.', "That folder can't be lent.") }
      const readOnly = o['escrita'] !== true
      const had = next.find((f) => f.path === r.path)
      next = had ? next.map((f) => (f === had ? { ...f, readOnly } : f)) : [...next, { name: folderNameFor(r.path, next.map((f) => f.name)), path: r.path, readOnly }]
    }
    if (JSON.stringify(next) !== JSON.stringify(agent.folders ?? [])) changes.folders = next
  }
  return { changes }
}

// /projetos/<name>, as computer.ts names a lent folder (kept here: this file stays free of node:fs).
function folderNameFor(path: string, taken: string[]): string {
  const base = (path.split(/[\\/]/).filter(Boolean).at(-1) ?? '').toLowerCase().normalize('NFD').replace(/[^a-z0-9._-]+/g, '-').replace(/^[-.]+|-+$/g, '') || 'pasta'
  let name = base
  for (let i = 2; taken.includes(name); i++) name = `${base}-${i}`
  return name
}

// The skills asked for on propor_ajuste: which active skills the agent starts or stops following,
// only those that actually change (the same tick the agent page makes).
function skillsFrom(agent: Agent, args: Record<string, unknown>, ctx: ProposalCtx): { assignments: SkillAssignment[]; error?: string } {
  if (args['skills'] === undefined) return { assignments: [] }
  const everyone = ctx.agents.map((a) => a.id)
  const assignments: SkillAssignment[] = []
  for (const item of (Array.isArray(args['skills']) ? (args['skills'] as unknown[]) : []).slice(0, 50)) {
    const o = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
    const raw = typeof o['skill'] === 'string' ? o['skill'].trim() : ''
    if (!raw) return { assignments, error: L('Cada skill precisa do nome dela, em `skill`.', 'Each skill needs its name, in `skill`.') }
    if (typeof o['on'] !== 'boolean') return { assignments, error: L('Cada skill precisa de `on`: true pra seguir, false pra deixar de seguir.', 'Each skill needs `on`: true to follow it, false to stop following it.') }
    const k = (ctx.skills ?? []).find((s) => s.state === 'active' && (s.name.toLowerCase() === raw.toLowerCase() || s.id === raw))
    if (!k) return { assignments, error: L(`Não existe a skill "${raw}" ativa. Use o nome de uma da lista de Skills.`, `There's no active skill "${raw}". Use the name of one from the Skills list.`) }
    if (!o['on'] && lastFollower(k, agent.id)) return { assignments, error: lastFollowerError(agent.name, k.name) }
    const next = skillAgentsFor(k, agent.id, o['on'] as boolean, everyone)
    if (JSON.stringify(next) !== JSON.stringify(k.agents)) assignments.push({ skillId: k.id, on: o['on'] as boolean })
  }
  return { assignments }
}

// A reserve model as the state shows it: its harness and name, and its id to propose with.
const reserveName = (id: string): string => {
  const m = modelInfo(id)
  return m ? `${ENGINES[m.engine].label} · ${m.label} (${id})` : id
}

// A routine by its id, or by its name when only one has it.
function findRoutine(ctx: ProposalCtx, raw: string): Routine | undefined {
  const list = ctx.routines ?? []
  const byId = list.find((r) => r.id === raw)
  if (byId) return byId
  const named = list.filter((r) => r.name.trim().toLowerCase() === raw.trim().toLowerCase())
  return named.length === 1 ? named[0] : undefined
}

// The schedule a propor_rotina asks for. With `base` (a routine being changed), what isn't said stays as it was:
// a new time keeps the days, new days keep the times, and a date or a day of the month keeps its time.
function scheduleFrom(args: Record<string, unknown>, base?: Schedule): { schedule?: Schedule; error?: string } {
  const given = (k: string): boolean => args[k] !== undefined && args[k] !== ''
  const rawDays = Array.isArray(args['dias']) ? (args['dias'] as unknown[]) : []
  const days = [...new Set(rawDays.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort()
  const on = text(args, 'data', 40) ? dateArg(text(args, 'data', 40)) : undefined
  if (on === null) return { error: L('A data vai como "2026-11-17" ou "2026-11-17T09:00".', 'The date goes as "2026-11-17" or "2026-11-17T09:00".') }
  const askedMonthDay = given('dia_do_mes') ? Number(args['dia_do_mes']) : undefined
  if (askedMonthDay !== undefined && !(Number.isInteger(askedMonthDay) && askedMonthDay >= 1 && askedMonthDay <= 31)) return { error: L('O dia do mês vai de 1 a 31.', 'The day of the month goes from 1 to 31.') }
  // What it keeps from the routine it changes: a date only when no other rule is asked, the same for a day of the month.
  const keep = base && !on && askedMonthDay === undefined && !days.length
  const date = on ?? (keep && base!.date !== undefined ? { date: base!.date } : undefined)
  const monthDay = askedMonthDay ?? (keep && base!.date === undefined ? base!.monthDay : undefined)
  const weekDays = days.length ? days : base && !on && askedMonthDay === undefined && base.date === undefined && base.monthDay === undefined ? base.days : []
  if (!date && monthDay === undefined && !weekDays.length) return { error: L('Escolha pelo menos um dia (0 = domingo … 6 = sábado), uma data ou um dia do mês.', 'Pick at least one day (0 = Sunday … 6 = Saturday), a date or a day of the month.') }
  const once = typeof args['uma_vez'] === 'boolean' ? args['uma_vez'] : !!base?.once && !date && monthDay === undefined
  const several = Array.isArray(args['horas']) ? (args['horas'] as unknown[]).map((t) => String(t).trim().padStart(5, '0')) : []
  if (several.some((t) => !validTime(t))) return { error: L('Cada hora vai como "HH:MM".', 'Each time goes as "HH:MM".') }
  const hour = text(args, 'hora', 5)
  // The times it had, when no new one is asked (a date's own time wins).
  const kept = !several.length && !hour && !on?.time && base ? timesOf(base) : []
  const times = date || once ? [] : cleanTimes(several.length ? several : kept)
  if (times.length > MAX_TIMES) return { error: L(`Uma rotina roda em até ${MAX_TIMES} horários por dia.`, `A routine runs at up to ${MAX_TIMES} times a day.`) }
  const time = (times[0] || several[0] || hour || on?.time || kept[0] || '').padStart(5, '0')
  if (!validTime(time)) return { error: L('A hora vai como "HH:MM".', 'The time goes as "HH:MM".') }
  const many = times.length > 1 ? { times } : {}
  return {
    schedule: date
      ? { days: [new Date(dateAt(date.date, '12:00')).getDay()], time, once: true, date: date.date }
      : monthDay !== undefined
        ? { days: [0, 1, 2, 3, 4, 5, 6], time, ...many, monthDay }
        : { days: weekDays, time, ...many, ...(once ? { once: true } : {}) }
  }
}

// A routine as a card proposes it (what saving it takes), and whether two say the same.
const routineInput = (r: Routine): RoutineInput => ({ id: r.id, name: r.name, agentId: r.agentId, conversationId: r.conversationId, prompt: r.prompt, schedule: r.schedule, enabled: r.enabled, ...(r.trigger ? { trigger: r.trigger } : {}), ...(r.scope ? { scope: r.scope } : {}) })
const sameRoutine = (a: RoutineInput, b: RoutineInput): boolean => JSON.stringify([a.name, a.agentId, a.conversationId, a.prompt, a.schedule, a.enabled]) === JSON.stringify([b.name, b.agentId, b.conversationId, b.prompt, b.schedule, b.enabled])

export function proposalFrom(tool: string, args: Record<string, unknown>, ctx: ProposalCtx): { proposal?: Proposal; error?: string } {
  const reason = text(args, 'motivo', 300) || undefined
  if (tool === PROPOR_AJUSTE.name) {
    const agent = findAgent(ctx, args['agente'])
    const pending = agent ? undefined : pendingAgent(ctx, args['agente'])
    if (pending) return { error: L(`${pending} ainda não existe: está num card desta resposta. Pra mudar, proponha ele de novo com tudo.`, `${pending} doesn't exist yet: it's in a card of this reply. To change it, propose it again with everything.`) }
    if (!agent) return { error: unknownAgent(args['agente']) }
    const changes: AgentChanges = {}
    const name = text(args, 'nome', 40)
    if (name && name !== agent.name) changes.name = name
    if (typeof args['handle'] === 'string' && args['handle'].trim()) {
      const handle = cleanHandle(args['handle'])
      if (!HANDLE.test(handle)) return { error: L(`"${args['handle']}" não serve de @handle: de 2 a 32 letras minúsculas, números, - ou _, começando por letra ou número.`, `"${args['handle']}" can't be an @handle: 2 to 32 lowercase letters, numbers, - or _, starting with a letter or number.`) }
      if (handle !== agent.handle) {
        // One handle per agent, and an archived one keeps its own (its history is written under it). Taken as
        // the earlier cards of this reply leave them, since they go in first: one they free is free, one they take is taken.
        const earlier = (ctx.renames ?? []).filter((r) => r.agentId !== agent.id)
        const now = (x: Pick<Agent, 'id' | 'handle'>): string => (earlier.findLast((r) => r.agentId === x.id)?.to ?? x.handle).toLowerCase()
        const other = (ctx.everyone ?? ctx.agents).find((x) => x.id !== agent.id && now(x) === handle)
        if (other) {
          // Two agents trading their @s (a cycle) can't go in card by card: one goes through a temporary @ first.
          return {
            error: L(
              `Já existe um agente com o @${handle}${other.archived ? ' (arquivado: ele guarda o @ dele)' : ''}. Escolha outro.${other.archived ? '' : ` Pra trocar o @ entre dois agentes, passe antes o dono do @${handle} pra um @ provisório (um propor_ajuste antes deste, nesta mesma resposta) e, na próxima resposta, dê a ele o @ que ficou livre.`}`,
              `There's already an agent with @${handle}${other.archived ? ' (archived: it keeps its handle)' : ''}. Pick another.${other.archived ? '' : ` To trade @s between two agents, first move @${handle}'s owner to a temporary @ (a propor_ajuste before this one, in this same reply) and, in the next reply, give it the @ that was freed.`}`
            )
          }
        }
        changes.handle = handle
      }
    }
    const role = text(args, 'funcao', 40)
    if (role && role !== agent.role) changes.role = role
    const color = text(args, 'cor', 20)
    if (AGENT_COLORS.includes(color as AgentColor) && color !== agent.color) changes.color = color as AgentColor
    const instructions = instructionsText(args)
    if (instructions && instructions !== agent.instructions) changes.instructions = instructions
    const model = text(args, 'modelo', 200)
    if (model && model !== agent.modelId) {
      if (!modelInfo(model) || !ctx.usable(model)) return { error: L(`O modelo "${model}" não dá pra usar agora. Use um da lista.`, `The model "${model}" can't be used now. Use one from the list.`) }
      changes.modelId = model
    }
    if (EFFORTS.includes(args['esforco'] as Effort) && args['esforco'] !== agent.effort) changes.effort = args['esforco'] as Effort
    const reserve = text(args, 'modelo_reserva', 200)
    if (reserve) {
      // '' clears it (a key left undefined would be lost when the card is saved).
      const next = /^(nenhum|none|-)$/i.test(reserve) ? '' : reserve
      if (next && (!modelInfo(next) || !ctx.usable(next))) return { error: L(`O modelo "${reserve}" não dá pra usar agora. Use um da lista.`, `The model "${reserve}" can't be used now. Use one from the list.`) }
      if (next !== (agent.fallbackModelId ?? '')) changes.fallbackModelId = next
    }
    if (typeof args['web'] === 'boolean' && args['web'] !== (agent.web !== false)) changes.web = args['web']
    if (args['conectores'] !== undefined) {
      const g = grantsFrom(args['conectores'], ctx.connectors)
      if (g.error) return { error: g.error }
      if (JSON.stringify(g.grants) !== JSON.stringify(agent.grants)) changes.grants = g.grants!
    }
    if (args['limite'] !== undefined) {
      const asked = Math.round(Number(args['limite']))
      // A number too large to be a limit is someone asking for none: 0 (safeLimit).
      const n = safeLimit(asked)
      if (!Number.isFinite(asked) || asked < 0 || (n > 0 && n < 1000)) return { error: L('O limite é em tokens: no mínimo 1000, ou 0 para sem limite.', 'The limit is in tokens: at least 1000, or 0 for no limit.') }
      if (n !== agent.limit) changes.limit = n
    }
    const machine = accessFrom(agent, args, ctx)
    if (machine.error) return { error: machine.error }
    Object.assign(changes, machine.changes)
    const skills = skillsFrom(agent, args, ctx)
    if (skills.error) return { error: skills.error }
    if (!Object.keys(changes).length && !skills.assignments.length) return { error: L('Nada mudaria: mande só o que é diferente do que ele tem hoje.', 'Nothing would change: send only what differs from what it has now.') }
    const before = Object.fromEntries(Object.keys(changes).map((k) => [k, agent[k as keyof AgentChanges]])) as AgentChanges
    return { proposal: { kind: 'agent', agentId: agent.id, changes, before, ...(skills.assignments.length ? { skills: skills.assignments } : {}), ...(reason ? { reason } : {}) } }
  }
  if (tool === PROPOR_ROTINA.name) {
    // Changing one that exists: it, found by its id (or its name, when only one has it).
    const asked = text(args, 'substitui', 200)
    const replacing = asked ? findRoutine(ctx, asked) : undefined
    if (asked && !replacing) return { error: L(`Não existe a rotina "${asked}". Veja os ids com ler_rotinas.`, `There's no routine "${asked}". See the ids with ler_rotinas.`) }
    const named = args['agente'] !== undefined && String(args['agente']).trim() !== ''
    const agent = named ? findAgent(ctx, args['agente']) : replacing ? ctx.agents.find((a) => a.id === replacing.agentId) : undefined
    const pending = agent || !named ? undefined : pendingAgent(ctx, args['agente'])
    if (replacing && !agent) {
      if (pending) return { error: L(`${pending} ainda não existe: uma rotina que já existe não passa pra ele. Crie uma nova pra ${pending}, e apague esta com propor_rotinas se quiser.`, `${pending} doesn't exist yet: a routine that exists can't move to it. Make a new one for ${pending}, and delete this one with propor_rotinas if you want.`) }
      return { error: named ? unknownAgent(args['agente']) : L(`O agente da rotina “${replacing.name}” está arquivado: traga ele de volta antes, ou apague a rotina.`, `The agent of the routine “${replacing.name}” is archived: bring it back first, or delete the routine.`) }
    }
    if (!agent && !pending) return { error: unknownAgent(args['agente']) }
    const name = text(args, 'nome', 80) || replacing?.name || ''
    const prompt = text(args, 'pedido', 20_000) || replacing?.prompt || ''
    if (!name || !prompt) return { error: L('Faltou nome ou pedido.', 'Missing nome or pedido.') }
    // A second routine for the same agent with the same name: almost always the one there is, asked to change.
    const twin = !replacing && agent ? ctx.routines?.find((r) => r.agentId === agent.id && r.name.trim().toLowerCase() === name.toLowerCase()) : undefined
    if (twin) return { error: L(`${agent!.name} já tem a rotina “${twin.name}” (id ${twin.id}). Pra mudar essa, mande substitui: "${twin.id}"; pra ter outra ao lado, dê outro nome.`, `${agent!.name} already has the routine “${twin.name}” (id ${twin.id}). To change that one, send substitui: "${twin.id}"; to have another next to it, give it another name.`) }
    const asksTime = ['dias', 'hora', 'horas', 'data', 'dia_do_mes', 'uma_vez'].some((k) => args[k] !== undefined && args[k] !== '' && !(Array.isArray(args[k]) && !(args[k] as unknown[]).length))
    if (replacing?.trigger && asksTime) return { error: L(`A rotina “${replacing.name}” começa por um gatilho (${replacing.trigger.kind === 'webhook' ? 'webhook' : 'conector'}), não por um horário: o horário não vale pra ela. O gatilho a pessoa muda em Rotinas; daqui dá pra mudar o nome, o pedido e onde roda.`, `The routine “${replacing.name}” starts from a trigger (${replacing.trigger.kind === 'webhook' ? 'webhook' : 'connector'}), not a time: a time doesn't apply to it. The person changes the trigger in Routines; from here, the name, the request and where it runs can change.`) }
    const sched = replacing && (replacing.trigger || !asksTime) ? { schedule: replacing.schedule } : scheduleFrom(args, replacing?.schedule)
    if (!sched.schedule) return { error: sched.error! }
    const schedule = sched.schedule
    const enabled = typeof args['desligada'] === 'boolean' ? !args['desligada'] : (replacing?.enabled ?? true)
    if (enabled && !replacing?.trigger && schedule.date !== undefined && nextRun(schedule, Date.now()) === undefined) return { error: L(`Essa data já passou (${schedule.date} ${schedule.time}). Use um dia e horário que ainda vão chegar.`, `That date has already passed (${schedule.date} ${schedule.time}). Use a day and time still to come.`) }
    const where = text(args, 'onde', 80).replace(/^#/, '')
    // For an agent proposed in this reply: in its DM, opened once it's made (it's in no channel yet).
    if (!agent) {
      if (where && where.toLowerCase() !== 'dm') return { error: L(`${pending} ainda não existe, então não está em nenhum canal: use a DM.`, `${pending} doesn't exist yet, so it's in no channel: use the DM.`) }
      return { proposal: { kind: 'routine', routine: { name, agentId: '', conversationId: '', prompt, schedule, enabled }, needs: [pending!], ...(reason ? { reason } : {}) } }
    }
    let conversationId = '' // the agent's DM: opened when the routine is applied, if it isn't yet
    if (where && where.toLowerCase() !== 'dm') {
      const c = ctx.conversations.find((c) => c.kind === 'channel' && c.name === channelName(where))
      if (!c) return { error: L(`Não existe o canal #${where}.`, `There's no #${where} channel.`) }
      if (!c.members.includes(agent.id)) return { error: L(`${agent.name} não está em #${c.name}. Use a DM, ou um canal de que ele participa.`, `${agent.name} isn't in #${c.name}. Use the DM, or a channel it's in.`) }
      conversationId = c.id
    } else if (!where && replacing && replacing.agentId === agent.id) conversationId = replacing.conversationId
    else conversationId = ctx.conversations.find((c) => c.kind === 'dm' && c.name === agent.id)?.id ?? ''
    if (!replacing) return { proposal: { kind: 'routine', routine: { name, agentId: agent.id, conversationId, prompt, schedule, enabled }, ...(reason ? { reason } : {}) } }
    const was = routineInput(replacing)
    const routine = { ...was, name, agentId: agent.id, conversationId, prompt, schedule, enabled }
    if (sameRoutine(was, routine)) return { error: L('Nada mudaria: mande só o que é diferente do que a rotina tem hoje.', 'Nothing would change: send only what differs from what the routine has now.') }
    return { proposal: { kind: 'routine', routine, replaces: replacing.id, was, ...(reason ? { reason } : {}) } }
  }
  if (tool === PROPOR_ROTINAS.name) {
    const verb = text(args, 'acao', 20).toLowerCase()
    const action: RoutinesAction | undefined = ({ apagar: 'delete', delete: 'delete', ligar: 'enable', enable: 'enable', desligar: 'disable', disable: 'disable' } as Record<string, RoutinesAction>)[verb]
    if (!action) return { error: L('acao: "apagar", "ligar" ou "desligar".', 'acao: "apagar", "ligar" or "desligar".') }
    const found: Routine[] = []
    for (const raw of (Array.isArray(args['rotinas']) ? (args['rotinas'] as unknown[]) : []).slice(0, 100)) {
      const r = findRoutine(ctx, String(raw ?? '').trim())
      if (!r) return { error: L(`Não existe a rotina "${String(raw ?? '')}". Veja os ids com ler_rotinas.`, `There's no routine "${String(raw ?? '')}". See the ids with ler_rotinas.`) }
      if (!found.includes(r)) found.push(r)
    }
    if (!found.length) return { error: L('Diga quais rotinas, pelos ids de ler_rotinas.', 'Say which routines, by their ids from ler_rotinas.') }
    const change = action === 'delete' ? found : found.filter((r) => r.enabled !== (action === 'enable'))
    if (!change.length) return { error: L(`Nada mudaria: ${found.length === 1 ? 'ela já está' : 'elas já estão'} ${action === 'enable' ? 'ligada' : 'desligada'}${found.length === 1 ? '' : 's'}.`, `Nothing would change: ${found.length === 1 ? 'it is' : 'they are'} already ${action === 'enable' ? 'on' : 'off'}.`) }
    if (action === 'enable') {
      const off = change.find((r) => !ctx.agents.some((a) => a.id === r.agentId))
      if (off) return { error: L(`O agente da rotina “${off.name}” está arquivado: ela não liga até ele voltar.`, `The agent of the routine “${off.name}” is archived: it can't be turned on until it comes back.`) }
      const past = change.find((r) => !r.trigger && r.schedule.date !== undefined && nextRun(r.schedule, Date.now()) === undefined)
      if (past) return { error: L(`A data da rotina “${past.name}” já passou: mude a data com propor_rotina (substitui) em vez de ligar.`, `The date of the routine “${past.name}” has passed: change the date with propor_rotina (substitui) instead of turning it on.`) }
    }
    return { proposal: { kind: 'routines', action, ids: change.map((r) => r.id), names: change.map((r) => r.name), ...(reason ? { reason } : {}) } }
  }
  if (tool === PROPOR_ARQUIVAR.name) {
    const ids: string[] = []
    const names: string[] = []
    for (const raw of (Array.isArray(args['agentes']) ? (args['agentes'] as unknown[]) : []).slice(0, 50)) {
      const a = findAgent(ctx, raw)
      const pending = a ? undefined : pendingAgent(ctx, raw)
      if (pending) return { error: L(`${pending} ainda não existe: está num card desta resposta. Pra não criar, deixe ele de fora.`, `${pending} doesn't exist yet: it's in a card of this reply. To not make it, leave it out.`) }
      if (!a) return { error: unknownAgent(raw) }
      if (!ids.includes(a.id)) {
        ids.push(a.id)
        names.push(a.name)
      }
    }
    if (!ids.length) return { error: L('Diga quais agentes arquivar, pelos @handles.', 'Say which agents to archive, by their @handles.') }
    return { proposal: { kind: 'archive', agentIds: ids, names, ...(reason ? { reason } : {}) } }
  }
  if (tool === PROPOR_CANAL.name) {
    const name = channelName(text(args, 'nome', 80))
    if (!name) return { error: L('Dê um nome ao canal.', 'Give the channel a name.') }
    if (ctx.conversations.some((c) => c.kind === 'channel' && c.name === name)) return { error: L(`Já existe o canal #${name}.`, `There's already a #${name} channel.`) }
    const members: string[] = []
    const needs: string[] = [] // proposed in this reply: they join once made
    for (const raw of Array.isArray(args['agentes']) ? (args['agentes'] as unknown[]) : []) {
      const a = findAgent(ctx, raw)
      const pending = a ? undefined : pendingAgent(ctx, raw)
      if (!a && !pending) return { error: unknownAgent(raw) }
      if (a && !members.includes(a.id)) members.push(a.id)
      if (pending && !needs.includes(pending)) needs.push(pending)
    }
    if (!members.length && !needs.length) return { error: L('Diga quais agentes ficam no canal.', 'Say which agents are in the channel.') }
    const topic = text(args, 'tema', 200)
    return { proposal: { kind: 'channel', name, members, ...(topic ? { topic } : {}), ...(args['threads'] === true ? { threads: true } : {}), ...(needs.length ? { needs } : {}), ...(reason ? { reason } : {}) } }
  }
  return { error: 'unknown proposal' }
}

export const PROPOSAL_TOOLS = (): ToolDef[] => [PROPOR_AJUSTE, PROPOR_ROTINA, PROPOR_CANAL]
// The Tuca's own: reading what exists, and changing it in bulk (deleting or turning routines on and off, archiving agents).
export const READ_TOOLS = (): ToolDef[] => [LER_ROTINAS, LER_AGENTE]
export const TUCA_PROPOSAL_TOOLS = (): ToolDef[] => [PROPOR_ROTINAS, PROPOR_ARQUIVAR]
