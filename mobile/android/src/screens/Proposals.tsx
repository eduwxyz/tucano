import { useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { Refusal, useStore, type Store } from '../app/Store'
import { adminCard, orderedIndexes, replacedCards, requirements, routineReview, strings, supported, target, type BatchAction, type BatchResult, type SingleAction } from '../core/Cards'
import { arr, deepEqual, obj, str, type InboxProposal, type JSON, type Message, type Proposal } from '../core/Models'
import { card, Field, Pill, QuietButton, SoftButton } from '../ui/Design'
import { t } from '../ui/L10n'
import { Confirm, Sheet } from '../ui/Scaffolds'
import { body, useTheme } from '../ui/Theme'
import { Models } from './AgentEditor'
import { FullAppButton } from './Approvals'

type Fields = Record<string, JSON>

function title(p: Proposal, store: Store): string {
  const o = p.raw
  switch (p.kind) {
    case 'agent': return t('Ajustar %@', store.agent(str(o.agentId))?.name ?? t('agente'))
    case 'routine': return (o.replaces ? t('Mudar a rotina') : t('Rotina nova')) + ' · ' + (str(obj(o.routine)?.name) ?? '')
    case 'routines': return o.action === 'delete' ? t('Apagar rotinas') : o.action === 'enable' ? t('Ligar rotinas') : t('Desligar rotinas')
    case 'archive': return t('Arquivar %@', strings(o.names).join(', '))
    case 'channel': return t('Criar o canal #%@', str(o.name) ?? '')
    case 'team': return t('Criar time')
    default: return t('Proposta')
  }
}

function label(key: string): string {
  const fields: Record<string, string> = {
    name: t('Nome'), handle: '@', role: t('Função'), color: t('Cor'), instructions: t('Instruções'),
    modelId: t('Modelo'), fallbackModelId: t('Modelo reserva'), effort: t('Esforço'), grants: t('Conectores'),
    limit: t('Limite mensal'), computer: t('Computador'), computerKind: t('Tipo de computador'), browser: t('Navegador'),
    folders: t('Pastas'), web: 'Web', agentId: t('Agente'), conversationId: t('Conversa'), prompt: t('Pedido'),
    enabled: t('Ativada'), when: t('Quando'), scope: t('Quem vê'), topic: t('Assunto'),
    threads: t('Respostas em threads'), maxRoutines: t('Rotinas simultâneas'), task: t('Primeira tarefa'),
    rehearsal: t('Exemplo'), reason: t('Motivo'), delegationLimits: t('Limites de delegação'),
  }
  return Object.prototype.hasOwnProperty.call(fields, key) ? fields[key] : key
}

function value(key: string, v: JSON | undefined, store: Store): string {
  if (key === 'conversationId' && v === '') return t('Conversa com o agente')
  if (v == null || v === '') return '—'
  if (typeof v === 'boolean') return v ? t('Sim') : t('Não')
  if (key === 'agentId' && typeof v === 'string') return store.agent(v)?.name ?? t('Agente')
  if (key === 'conversationId' && typeof v === 'string') {
    const c = store.conversation(v)
    return c ? store.title(c) : t('Conversa')
  }
  if (key === 'computerKind') return v === 'mac' ? t('Direto no servidor') : t('Linux isolado')
  if (key === 'modelId' || key === 'fallbackModelId') return Models.label(str(v) ?? '')
  if (key === 'effort') return Models.efforts.find(([id]) => id === v)?.[1] ?? String(v)
  if (key === 'scope') return v === 'channel' ? t('Canal') : t('Pessoal')
  if (key === 'limit' && v === 0) return t('Sem limite')
  const access = (write: boolean) => write ? t('leitura e escrita') : t('leitura')
  if (key === 'grants') return Object.entries(obj(v) ?? {}).map(([id, level]) =>
    (store.connectors.find((c) => c.id === id)?.name ?? t('conector')) + ' · ' +
    (level === 'none' ? t('Sem acesso') : access(level === 'read_write'))).join('\n') || t('Sem conectores')
  if (key === 'folders') return (arr(v) ?? []).map((x) =>
    (str(obj(x)?.path) ?? '') + ' · ' + access(obj(x)?.readOnly !== true)).join('\n') || t('Nenhuma')
  const o = obj(v)
  if (key === 'delegationLimits' && o)
    return t('Por resposta: %lld · Em aberto: %lld · Profundidade: %lld', o.perReply ?? 5, o.open ?? 12, o.depth ?? 5)
  if (key === 'when' && o && !o.kind) {
    const days = [t('dom'), t('seg'), t('ter'), t('qua'), t('qui'), t('sex'), t('sáb')]
    const when = str(o.date) ?? (typeof o.monthDay === 'number' ? t('Dia %lld de cada mês', o.monthDay)
      : (arr(o.days) ?? []).map((d) => days[Number(d)]).join(', '))
    const time = strings(o.times).join(', ') || str(o.time)
    return [when, time, o.once ? t('Uma vez') : null].filter(Boolean).join(' · ')
  }
  if (key === 'when' && o) {
    if (o.kind === 'quiet') return t('Após %lld min de silêncio', o.minutes)
    const context = typeof o.includeHistory !== 'boolean' ? null : o.includeHistory ? t('Com histórico da conversa') : t('Sem histórico da conversa')
    if (o.kind === 'webhook') return [o.outside ? t('Webhook externo') : t('Webhook local'), context].filter(Boolean).join(' · ')
    if (o.kind === 'poll') return [store.connectors.find((c) => c.id === o.connectorId)?.name, str(o.tool),
      t('A cada %lld min', o.everyMinutes), context, JSON.stringify(o.args)].filter(Boolean).join(' · ')
    return '—'
  }
  return typeof v === 'object' ? JSON.stringify(v) : String(v)
}

function Facts({ fields, before, only }: { fields: Fields; before?: Fields; only?: string[] }) {
  const store = useStore()
  const T = useTheme()
  const keys = only ?? Object.keys(fields)
  return <>{keys.map((k) => {
    const current = fields[k]
    const prior = before?.[k]
    if (current == null && prior == null) return null
    const changed = before && !deepEqual(prior, current)
    return (
      <View key={k} style={{ gap: 3 }}>
        <Text style={[body(13, 'semibold'), { color: T.text3 }]}>{label(k)}</Text>
        {changed && <Text selectable style={[body(14), { color: T.text2 }]}>{t('Antes: %@', value(k, prior, store))}</Text>}
        <Text selectable style={[body(15), { color: T.text }]}>{changed ? t('Depois: %@', value(k, current, store)) : value(k, current, store)}</Text>
      </View>
    )
  })}</>
}

const draftFields = ['name', 'role', 'color', 'instructions', 'modelId', 'effort', 'web', 'grants', 'maxRoutines', 'task', 'rehearsal', 'reason']

function Details({ proposal: p }: { proposal: Proposal }) {
  const store = useStore()
  const T = useTheme()
  const o = p.raw
  const changes = obj(o.changes) ?? {}
  const agent = store.agent(str(o.agentId))
  const before = { ...(!p.state ? agent?.raw : undefined), ...obj(o.before) }
  const team = arr(o.agents) ?? []
  const channel = obj(o.channel)
  const routine = routineReview(o.routine)
  const prior = routineReview(o.was)
  const row = [body(15), { color: T.text }]
  return (
    <View style={{ gap: 12 }}>
      {!!p.reason && <Text style={[body(15), { color: T.text2 }]}>{p.reason}</Text>}
      {p.kind === 'agent' && (
        <>
          <Facts fields={changes} before={before} />
          {(arr(o.skills) ?? []).map((entry, i) => {
            const skill = obj(entry)
            const name = store.skills.find((s) => s.id === skill?.skillId)?.name ?? str(skill?.skillId) ?? t('Skill')
            return <Text key={i} style={row}>{skill?.on ? t('Usar a skill %@', name) : t('Parar de usar a skill %@', name)}</Text>
          })}
        </>
      )}
      {p.kind === 'routine' && routine && (
        <Facts fields={routine} before={prior} only={['name', 'agentId', 'conversationId', 'prompt', 'when', 'scope', 'enabled']} />
      )}
      {p.kind === 'channel' && (
        <>
          <Facts fields={{ ...o, threads: o.threads === true }} only={['topic', 'threads']} />
          <Text style={row}>{t('Agentes: %@', strings(o.members).map((id) => store.agent(id)?.name ?? t('Agente')).join(', ') || '—')}</Text>
        </>
      )}
      {(p.kind === 'archive' || p.kind === 'routines') && strings(o.names).map((name, i) => <Text key={i} style={row}>• {name}</Text>)}
      {p.kind === 'team' && (
        <>
          {team.map((a, i) => <View key={i} style={{ gap: 8, backgroundColor: T.sunk, borderRadius: 16, padding: 12 }}>
            <Facts fields={obj(a) ?? {}} only={draftFields} />
          </View>)}
          {channel && <Facts fields={{ ...channel, threads: channel.threads === true }} only={['name', 'topic', 'threads']} />}
        </>
      )}
      {p.needs.length > 0 && <Text style={[body(14, 'semibold'), { color: T.text2 }]}>{t('Depende de %@', p.needs.join(', '))}</Text>}
    </View>
  )
}

function status(p: Proposal, replaced: boolean, sent: boolean): string | null {
  if (p.state === 'applied') return p.auto ? t('Aplicado automaticamente') : t('Aplicado')
  if (p.state === 'dismissed') return t('Descartado')
  if (p.state === 'undone') return t('Desfeito')
  if (replaced) return t('Trocada por uma proposta mais nova.')
  if (sent) return t('Enviado aos admins.')
  return null
}

// An admin's inbox may carry a card from someone else's DM. The id and index address only
// that card; fetching the message or presenting its siblings would cross the boundary.
export function ForwardedProposal({ item }: { item: InboxProposal }) {
  const store = useStore()
  if (!store.isAdmin) return null
  return <ProposalCard id={item.id} index={item.index} proposal={item.proposal} by={item.by} />
}

function ProposalCard({ id, index, proposal: p, by, replaced = false, blocked = [] }: {
  id: string; index: number; proposal: Proposal; by?: string; replaced?: boolean; blocked?: string[]
}) {
  const store = useStore()
  const T = useTheme()
  const [review, setReview] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [instructions, setInstructions] = useState<string>()
  const [error, setError] = useState<string>()
  const busy = store.isDeciding('proposal:' + id) || !!store.messageById(id)?.run?.isWorking
  const forward = adminCard(p) && !store.isAdmin
  const destructive = !forward && (p.kind === 'archive' || (p.kind === 'routines' && p.raw.action === 'delete'))
  const state = status(p, replaced, store.forwarded(id, index, p))
  const undo = !forward && p.state === 'applied' && p.undoUntil > Date.now()
  const known = supported(p) && index >= 0 && !!id
  const suggested = str(obj(p.raw.changes)?.instructions)
  const heading = title(p, store)
  const close = () => { setReview(false); setConfirming(false); setError(undefined); setInstructions(undefined) }
  const act = (action: SingleAction) => {
    if (busy) return
    setError(undefined)
    store.launch(async () => {
      try {
        await store.decideProposal(id, index, p, action, instructions)
        close()
      } catch (e) { setError(e instanceof Refusal ? e.why : String(e)) }
    })
  }
  return (
    <View style={[card(T), { alignSelf: 'stretch', gap: 10 }]}>
      {!!by && <Text style={[body(13), { color: T.text2 }]}>{t('a pedido de %@', store.name(by))}</Text>}
      <Text style={[body(17, 'bold'), { color: T.text }]}>{heading}</Text>
      {!!p.reason && <Text numberOfLines={3} style={[body(14), { color: T.text2 }]}>{p.reason}</Text>}
      {state && <Text style={[body(14, 'semibold'), { color: p.state === 'applied' ? T.good : T.text2 }]}>{state}</Text>}
      {!state && !!p.error && <Text style={[body(14), { color: T.danger }]}>{p.error}</Text>}
      {!known ? <FullAppButton /> : (
        <SoftButton title={state && !undo ? t('Ver detalhes') : t('Revisar proposta')} enabled={!busy} onClick={() => setReview(true)} />
      )}
      {review && known && (
        <Sheet title={t('Proposta')} cancel={t('Fechar')} dismissable={!busy} onDismiss={close}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24, gap: 16 }}>
            <Text style={[body(20, 'bold'), { color: T.text }]}>{heading}</Text>
            <Details proposal={p} />
            {state && <Text style={[body(16, 'semibold'), { color: T.text2 }]}>{state}</Text>}
            {!state && store.isAdmin && p.kind === 'agent' && suggested != null && (
              instructions === undefined
                ? <QuietButton title={t('Editar instruções')} enabled={!busy} onClick={() => setInstructions(suggested)} />
                : <Field value={instructions} onValueChange={setInstructions} editable={!busy} minLines={5} maxLength={20000}
                    accessibilityLabel={t('Editar instruções')} style={{ backgroundColor: T.sunk, borderRadius: 16, padding: 14 }} />
            )}
            {!state && blocked.length > 0 && <Text style={[body(14), { color: T.warn }]}>{t('Crie primeiro: %@', blocked.join(', '))}</Text>}
            {!!(error || (!state && p.error)) && <Text accessibilityRole="alert" style={[body(14), { color: T.danger }]}>{error || p.error}</Text>}
            {undo && <SoftButton title={t('Desfazer')} enabled={!busy} onClick={() => act('undoProposal')} />}
            {!state && (
              <>
                <SoftButton title={forward ? t('Pedir a um admin') : t('Aplicar')} color={T.action} text="#ffffff"
                  enabled={!busy && !blocked.length && (instructions === undefined || !!instructions.trim())}
                  onClick={() => destructive ? setConfirming(true) : act('applyProposal')} />
                <QuietButton title={t('Descartar')} enabled={!busy} color={T.danger} onClick={() => act('dismissProposal')} />
              </>
            )}
          </ScrollView>
          {confirming && destructive && !state && (
            <Confirm title={heading} action={t('Confirmar')} destructive
              message={p.kind === 'routines' ? strings(p.raw.names).join(', ') : null}
              onDismiss={() => setConfirming(false)} onConfirm={() => act('applyProposal')} />
          )}
        </Sheet>
      )}
    </View>
  )
}

export function ProposalGroup({ message }: { message: Message }) {
  const store = useStore()
  const T = useTheme()
  const [confirm, setConfirm] = useState<BatchAction>()
  const [error, setError] = useState<string>()
  const [result, setResult] = useState<BatchResult>()
  const [undone, setUndone] = useState(false)
  const cards = message.run?.proposals ?? []
  const draft = message.run?.agentDraft
  const order = orderedIndexes(cards)
  const replaced = replacedCards(message, store.messages.values())
  const names = store.team.map((a) => a.name)
  const needs = cards.map((p) => requirements(p, message, names))
  const busy = store.isDeciding('proposal:' + message.id)
  const pending = order.filter((i) => !cards[i].state)
  const withDraft = !!draft?.supported && !draft.state && !replaced.has('draft') && store.isAdmin
  const count = pending.length + Number(withDraft)
  const grouped = cards.length + Number(!!draft) > 1
  const safe = !!message.id && !message.run?.isWorking && cards.every(supported)
  const canGroup = safe && pending.every((i) => !replaced.has(target(cards[i])) && !store.forwarded(message.id, i, cards[i]))
  const canApply = canGroup && pending.every((i) => !needs[i].missing.length && needs[i].wait.every((name) => {
    if (draft && draft.name.toLowerCase() === name.toLowerCase()) return withDraft
    return store.isAdmin
  }))
  const undoable = order.filter((i) => cards[i].state === 'applied' && cards[i].undoUntil > 0).reverse()
  const undoDraft = !!draft && draft.state === 'created' && draft.undoUntil > 0
  const canUndo = safe && (!undoDraft || (store.isAdmin && draft.supported && draft.undoUntil > Date.now())) &&
    undoable.every((i) => cards[i].undoUntil > Date.now() && (store.isAdmin || !adminCard(cards[i])))
  const undoCount = undoable.length + Number(undoDraft)
  const labels: Record<BatchAction, string> = {
    applyProposals: t('Aplicar todos (%lld)', count),
    dismissProposals: t('Descartar todos'),
    undoProposals: t('Desfazer tudo (%lld)', undoCount),
  }
  const undoing = confirm === 'undoProposals'
  const send = () => {
    if (!confirm || busy) return
    setError(undefined)
    setResult(undefined)
    store.launch(async () => {
      try {
        const response = await store.decideProposals(message, confirm, withDraft)
        setUndone(undoing)
        setResult(response ?? undefined)
        setConfirm(undefined)
      } catch (e) { setError(e instanceof Refusal ? e.why : String(e)) }
    })
  }
  const applied = (result?.applied.length ?? 0) + Number(!!result?.draft && !result.draft.error)
  return (
    <View style={{ alignSelf: 'stretch', gap: 10 }}>
      {grouped && <Text accessibilityRole="header" style={[body(17, 'bold'), { color: T.text }]}>{t('Propostas')}</Text>}
      {result && (
        <View style={[card(T), { gap: 6 }]}>
          <Text style={[body(15, 'semibold'), { color: T.text }]}>{undone ? t('Desfeitas: %lld', applied) : t('Aplicadas: %lld', applied)}</Text>
          {!!result.forwarded.length && <Text style={[body(14), { color: T.text2 }]}>{t('Enviadas aos admins: %lld', result.forwarded.length)}</Text>}
          {!!result.draft?.error && <Text style={[body(14), { color: T.danger }]}>{draft?.name} · {result.draft.error}</Text>}
          {result.failed.map((f) => <Text key={f.index} style={[body(14), { color: T.danger }]}>
            {cards[f.index] ? title(cards[f.index], store) + ' · ' : ''}{f.error}
          </Text>)}
        </View>
      )}
      {order.map((index) => {
        const p = cards[index]
        return <ProposalCard key={index + ':' + (p.id ?? target(p))} id={message.id} index={index} proposal={p}
          replaced={replaced.has(target(p))} blocked={[...needs[index].wait, ...needs[index].missing]} />
      })}
      {canGroup && count > 1 && (
        <>
          <SoftButton title={labels.applyProposals} color={T.action} text="#ffffff" enabled={canApply && !busy} onClick={() => setConfirm('applyProposals')} />
          <QuietButton title={labels.dismissProposals} enabled={!busy} onClick={() => setConfirm('dismissProposals')} />
        </>
      )}
      {canUndo && undoCount > 1 && <SoftButton title={labels.undoProposals} enabled={!busy} onClick={() => setConfirm('undoProposals')} />}
      {confirm && (
        <Sheet title={labels[confirm]} onDismiss={() => { setConfirm(undefined); setError(undefined) }} dismissable={!busy}>
          <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }}>
            {draft && (undoing ? undoDraft : withDraft) && (
              <View style={[card(T), { gap: 10 }]}>
                <Text style={[body(17, 'bold'), { color: T.text }]}>{draft.name}</Text>
                <Facts fields={{ role: draft.role, modelId: draft.modelId, effort: draft.effort, instructions: draft.instructions,
                  web: draft.web, grants: draft.grants, maxRoutines: draft.maxRoutines, task: draft.task, reason: draft.reason }} />
              </View>
            )}
            {(undoing ? undoable : pending).map((i) => (
              <View key={i} style={[card(T), { gap: 10 }]}>
                <Text style={[body(17, 'bold'), { color: T.text }]}>{title(cards[i], store)}</Text>
                {confirm === 'applyProposals' && !store.isAdmin && adminCard(cards[i]) && <Pill text={t('Pedir a um admin')} />}
                <Details proposal={cards[i]} />
              </View>
            ))}
            {error && <Text accessibilityRole="alert" style={[body(14), { color: T.danger }]}>{error}</Text>}
            <SoftButton title={t('Confirmar')} color={confirm === 'dismissProposals' ? T.danger : T.action} text="#ffffff"
              enabled={!busy && (undoing ? canUndo && undoCount > 0 : count > 0 && (confirm === 'applyProposals' ? canApply : canGroup))}
              onClick={send} />
          </ScrollView>
        </Sheet>
      )}
    </View>
  )
}
