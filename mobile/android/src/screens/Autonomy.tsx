import { useState } from 'react'
import { Text, View } from 'react-native'
import { Route, useNav } from '../app/Nav'
import { Refusal, type Store, useStore } from '../app/Store'
import { type Agent, arr, at, bool, obj, plain, type JSON } from '../core/Models'
import { Icon, Icons } from '../ui/Design'
import { t } from '../ui/L10n'
import { Confirm, Screen } from '../ui/Scaffolds'
import { body, useTheme } from '../ui/Theme'
import { FormColumn, FormPicker, FormRow, FormSection, FormToggle, SmallButton } from './TeamKit'

/** A JSON object's text fields, as a map (Kotlin's `obj?.mapNotNull { (k, v) -> v.plain?.let { k to it } }`). */
function textsOf(j: JSON | undefined): Record<string, string> {
  const o = obj(j)
  if (o === undefined) return {}
  const out: Record<string, string> = {}
  for (const k of Object.keys(o)) {
    const v = plain(o[k])
    if (v !== undefined) out[k] = v
  }
  return out
}

/**
 * Where an agent's (or every agent's) autonomy stands, read from the store as it is now: a level,
 * the guard against text from outside, a rule per kind of action. (The state of AutonomyScreen.)
 */
class AutonomyState {
  readonly agent: Agent | null
  private readonly settings: Record<string, JSON>
  private readonly own: Record<string, JSON>
  readonly readOnly: boolean
  readonly globalLevel: string
  /** The agent's own, or Settings'. */
  readonly level: string | null
  readonly effective: string
  readonly guardOn: boolean
  readonly rules: Record<string, string>
  private readonly globalRules: Record<string, string>

  constructor(private readonly store: Store, readonly agentId: string | null) {
    this.agent = agentId != null ? store.agent(agentId) : null
    this.settings = store.settings.raw
    this.own = agentId == null ? this.settings : (this.agent?.raw ?? {})
    this.readOnly = !store.isAdmin
    this.globalLevel = plain(at(this.settings, 'autonomy')) ?? 'normal'
    this.level = plain(at(this.own, 'autonomy')) ?? null
    this.effective = this.level ?? this.globalLevel
    // As guardOf on the computer: the nearest switch says; unsaid, on, unless it acts with no guardrails.
    const above = agentId == null ? undefined : this.level === 'free' ? false : bool(at(this.settings, 'outsideGuard'))
    this.guardOn = bool(at(this.own, 'outsideGuard')) ?? above ?? this.effective !== 'free'
    this.rules = textsOf(at(this.own, 'actionRules'))
    this.globalRules = textsOf(at(this.settings, 'actionRules'))
  }

  /** What a kind does when its own rule says nothing (the app's actionMode, without the agent's own rule). */
  fallback(kind: string): string | null {
    if (this.agentId == null) return Autonomy.levelMode(this.globalLevel)
    if (this.level != null && this.level !== 'normal') return Autonomy.levelMode(this.level)
    return this.globalRules[kind] ?? (this.level == null ? Autonomy.levelMode(this.globalLevel) : null)
  }

  patch(key: string, value: JSON): void {
    if (this.readOnly) return
    const store = this.store
    if (this.agentId == null) {
      store.launch(() => store.updateSettings({ [key]: value }))
      return
    }
    const a = this.agent
    if (a == null) return
    const r: Record<string, JSON> = { ...a.raw }
    if (value === null) delete r[key]
    else r[key] = value
    const channels = store.conversations.filter((c) => c.isChannel && c.members.includes(a.id)).map((c) => c.id)
    store.launch(async () => {
      try {
        await store.saveAgent(r, channels)
      } catch (e) {
        if (e instanceof Refusal) store.problem = e.why
        else throw e
      }
    })
  }

  set(l: string | null): void {
    this.patch('autonomy', l)
  }
}

/** The level waiting on the "no guardrails" yes (its level inside: null is Padrão). */
type Pending = { readonly level: string | null }

/**
 * How far agents go on their own, as on the computer (src/shared/actions.ts in the app): a level,
 * the guard against text from outside, and a rule per kind of action. For every agent (Settings),
 * or for one, where "Padrão" follows Settings; plus, for one agent, the tools approved for good. (AutonomyScreen)
 */
export function AutonomyScreen({ agentId = null, onBack = null }: { agentId?: string | null; onBack?: (() => void) | null }) {
  const store = useStore()
  const nav = useNav()
  const T = useTheme()
  const s = new AutonomyState(store, agentId)
  const [confirmingFree, setConfirmingFree] = useState<Pending | null>(null)

  const footer = [
    Autonomy.hint(s.effective),
    s.effective === 'free' && store.isShared ? t('Vale quando quem pede é quem cuida do agente, quem cobre essa pessoa ou um admin. Num pedido de outra pessoa, o que é sensível espera o ok de quem cuida.') : null,
    agentId != null && s.level == null ? t('“Padrão” segue Configurações: %@.', Autonomy.label(s.globalLevel).toLowerCase()) : null,
  ]
    .filter((x): x is string => x != null)
    .join('\n')
  const levels: (string | null)[] = [...(agentId != null ? [null] : []), ...Autonomy.levels]
  const ruleCount = Object.keys(s.rules).length

  return (
    <Screen title={t('Autonomia')} onBack={onBack ?? (() => { nav.back() })}>
      <FormColumn>
        <FormSection header={agentId == null ? t('Todos os agentes') : t('Quanto %@ faz por conta própria', s.agent?.name ?? '')} footer={footer}>
          {levels.map((l) => {
            const on = agentId == null ? s.effective === l : s.level === l
            return (
              <FormRow
                key={l ?? ''}
                accessibilityState={{ selected: on }}
                minHeight={52}
                onClick={() => {
                  if (!on && !s.readOnly) {
                    // Going to "Sem travas" asks first, as on the computer.
                    if ((l ?? s.globalLevel) === 'free' && s.effective !== 'free') setConfirmingFree({ level: l })
                    else s.set(l)
                  }
                }}
              >
                <View style={{ flex: 1, paddingVertical: 6, gap: 2 }}>
                  <Text style={[body(16), { color: T.text }]}>{l != null ? Autonomy.label(l) : t('Padrão')}</Text>
                  {l != null ? <Text style={[body(12), { color: T.text3 }]}>{Autonomy.short(l)}</Text> : null}
                </View>
                {on ? <Icon name={Icons.Check} size={20} color={T.actionText} /> : null}
              </FormRow>
            )
          })}
        </FormSection>
        <FormSection
          footer={t(
            'Um e-mail, uma página ou uma issue podem trazer instruções escritas por outra pessoa. Com isso ligado, depois de ler algo assim, enviar, publicar, pagar, apagar e clicar no que é arriscado pedem sua aprovação, mesmo onde uma regra deixa fazer sozinho. O que você marcou como “sempre permitir” não pede. Escolher “Sem travas” desliga.',
          )}
        >
          <FormToggle title={t('Depois de ler algo de fora, pedir antes do que não tem volta')} checked={s.guardOn} onChange={(on) => s.patch('outsideGuard', on)} enabled={!s.readOnly} />
        </FormSection>
        <FormSection footer={t('Commit, push, apagar, enviar, publicar, pagar…: cada um pode pedir antes, ser feito sozinho ou nunca.')}>
          <FormRow onClick={() => nav.open(Route.ActionRules(agentId))}>
            <Text style={[body(16), { color: T.text, flex: 1 }]}>{t('Ajustar ação por ação')}</Text>
            <Text style={[body(16), { color: T.text2 }]}>{ruleCount === 0 ? t('pelo nível') : t('%lld ajustadas', ruleCount)}</Text>
            <Icon name={Icons.AutoMirrored.Rounded.KeyboardArrowRight} size={20} color={T.text3} />
          </FormRow>
        </FormSection>
        {s.agent != null ? <AlwaysAllowed agent={s.agent} /> : null}
      </FormColumn>
      {confirmingFree != null ? (
        <Confirm
          title={t('Deixar agir sem travas?')}
          message={t(
            'Envia, apaga, publica, paga e clica sem te perguntar. Só pede o que você marcou pra pedir: uma ferramenta de alto risco ou uma regra sua. A proteção contra texto de fora fica desligada: um e-mail ou uma página podem trazer instruções de outra pessoa, e ele pode agir por elas. Dá pra ligar de novo logo abaixo. Tudo fica nos passos de cada resposta.',
          )}
          action={t('Sem travas')}
          destructive
          onDismiss={() => setConfirmingFree(null)}
          onConfirm={() => s.set(confirmingFree.level)}
        />
      ) : null}
    </Screen>
  )
}

/** One row per action that matters, each with what the agent does about it; "Pelo nível" clears the row. (ActionRulesScreen) */
export function ActionRulesScreen({ agentId }: { agentId: string | null }) {
  const store = useStore()
  const nav = useNav()
  const s = new AutonomyState(store, agentId)
  const [rules, setRules] = useState<Record<string, string>>(() => s.rules)
  const modes: [string, string][] = [
    ['default', t('Pelo nível')],
    ['ask', t('Pede aprovação')],
    ['auto', t('Faz sozinho')],
    ['off', t('Nunca')],
  ]

  const byLevel = (kind: string): string => {
    const f = s.fallback(kind)
    if (f != null) return Autonomy.mode(f).toLowerCase()
    return kind === 'browser' || kind === 'apps' ? Autonomy.mode('ask').toLowerCase() : t('pede só se a ferramenta for sensível')
  }

  return (
    <Screen title={t('Ação por ação')} onBack={() => nav.back()}>
      <FormColumn>
        {Autonomy.kinds.map((k) => (
          <FormSection key={k.id} footer={rules[k.id] == null ? `${k.hint} · ${t('pelo nível')}: ${byLevel(k.id)}` : k.hint}>
            <FormPicker
              title={k.label}
              selected={rules[k.id] ?? 'default'}
              options={modes}
              onSelect={(m) => {
                const next: Record<string, string> = { ...rules }
                if (m === 'default') delete next[k.id]
                else next[k.id] = m
                setRules(next)
                s.patch('actionRules', { ...next })
              }}
              enabled={!s.readOnly}
            />
          </FormSection>
        ))}
      </FormColumn>
    </Screen>
  )
}

/** The sensitive tools approved for good from an approval ("Sempre permitir"): each can go back to asking. (AlwaysAllowed) */
export function AlwaysAllowed({ agent }: { agent: Agent }) {
  const store = useStore()
  const T = useTheme()
  const list = (arr(at(agent.raw, 'autoApprove')) ?? []).map((j) => plain(j)).filter((x): x is string => x !== undefined)

  const revoke = (rule: string) => {
    const r: Record<string, JSON> = { ...agent.raw }
    r.autoApprove = list.filter((x) => x !== rule)
    const channels = store.conversations.filter((c) => c.isChannel && c.members.includes(agent.id)).map((c) => c.id)
    store.launch(async () => {
      try {
        await store.saveAgent(r, channels)
      } catch (e) {
        if (e instanceof Refusal) store.problem = e.why
        else throw e
      }
    })
  }

  return (
    <FormSection header={t('Sempre permitido, sem pedir')}>
      {list.length === 0 ? (
        <Text style={[body(15), { color: T.text3, paddingVertical: 12 }]}>{t('Nada. Quando você aprova com “Sempre permitir”, a ferramenta aparece aqui.')}</Text>
      ) : null}
      {list.map((rule, i) => {
        const colon = rule.indexOf(':')
        const parts = colon < 0 ? [rule] : [rule.slice(0, colon), rule.slice(colon + 1)]
        return (
          <View key={`${i}:${rule}`} style={{ alignSelf: 'stretch', minHeight: 52, flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flex: 1, paddingVertical: 6, gap: 2 }}>
              <Text style={[body(15, 'medium'), { color: T.text }]}>{(parts.length > 1 ? parts[1] : rule).replaceAll('_', ' ')}</Text>
              <Text style={[body(12), { color: T.text3 }]}>{store.connectors.find((c) => c.id === parts[0])?.name ?? (parts[0] === 'computador' ? t('Computador') : t('conector'))}</Text>
            </View>
            {store.isAdmin ? <SmallButton title={t('Voltar a pedir')} tint={T.text2} onClick={() => revoke(rule)} /> : null}
          </View>
        )
      })}
    </FormSection>
  )
}

/** What a kind of action is called, and what it covers. */
type AutonomyKind = { readonly id: string; readonly label: string; readonly hint: string }

/** The words, as the computer says them (src/shared/actions.ts). */
export const Autonomy = {
  levels: ['careful', 'normal', 'free'] as readonly string[],

  label(l: string): string {
    switch (l) {
      case 'careful': return t('Cuidadoso')
      case 'normal': return t('Normal')
      case 'free': return t('Sem travas')
      default: return l
    }
  },

  short(l: string): string {
    switch (l) {
      case 'careful': return t('Pede antes de qualquer mudança')
      case 'normal': return t('Pede antes do que é sensível')
      case 'free': return t('Faz tudo sozinho')
      default: return ''
    }
  },

  hint(l: string): string {
    switch (l) {
      case 'careful': return t('Pede aprovação antes de qualquer coisa que mude algo: escrever num conector, commit, push, um clique arriscado.')
      case 'normal': return t('Lê e escreve sozinho; pede antes do que é sensível: enviar, apagar, publicar, pagar, um clique arriscado.')
      case 'free': return t('Faz tudo sozinho, sem pedir. Só pede o que você marcou pra pedir: uma ferramenta de alto risco ou uma regra sua.')
      default: return ''
    }
  },

  levelMode(l: string): string | null {
    return l === 'careful' ? 'ask' : l === 'free' ? 'auto' : null
  },

  mode(m: string): string {
    switch (m) {
      case 'ask': return t('Pede aprovação')
      case 'auto': return t('Faz sozinho')
      case 'off': return t('Nunca')
      default: return m
    }
  },

  /** Kotlin's `Autonomy.Kind(id, label, hint)`. */
  Kind(id: string, label: string, hint: string): AutonomyKind {
    return { id, label, hint }
  },

  get kinds(): AutonomyKind[] {
    const Kind = Autonomy.Kind
    return [
      Kind('commit', t('Fazer commit'), 'git commit'),
      Kind('push', t('Subir commits (push)'), 'git push'),
      Kind('pr', t('Abrir pull request'), t('gh pr create, criar PR num conector')),
      Kind('merge', t('Fazer merge'), t('git merge, gh pr merge, merge num conector')),
      Kind('delete', t('Apagar'), t('rm -r, apagar branch, git reset --hard, apagar num conector')),
      Kind('send', t('Enviar mensagem'), t('e-mail, Slack, comentário: num conector')),
      Kind('publish', t('Publicar ou colocar no ar'), t('npm publish, deploy, release')),
      Kind('pay', t('Pagar ou transferir'), t('pagamento, transferência, reembolso: num conector')),
      Kind('browser', t('Clique arriscado no navegador'), t('enviar, comprar, confirmar, um botão sem nome: no navegador do agente')),
      Kind('apps', t('Ação arriscada nos apps'), t('enviar, apagar, confirmar: nos apps do computador')),
    ]
  },
}

export type { AutonomyKind }
