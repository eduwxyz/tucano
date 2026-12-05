// A team member's card in Leve: what they do (in their own instructions' words), the way you like
// it (what they noted), when they work (their routines), what they know (their skills) and what they
// use. Beside it, the two lists the Tucano guarantees: what they always ask you first and what they
// do alone (whole kinds of action, from how much they do on their own plus each "sempre permitir"),
// and how the month went, and which harness and model it runs on (an admin changes them there). No tool lists.
// With a team (more than one person), the card also says where the colleague is (their area), who looks
// after them, and whose ok each kind of action waits for (team/KeeperCards.tsx), in place of the two lists.
// With more people here the colleague's browser is one per person and one for the company: its row says so.
import { useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { autonomyChosen, storedAutonomy } from '../../../../shared/onboarding'
import { ENGINES, customModel, modelInfo, type EngineId } from '../../../../shared/types'
import { amAdmin, browserProfiles, navigate, openDm, patchAgent, setAgentModels, teamMode, useStore, type View } from '../../store'
import { AutonomyPick } from '../AutonomyPick'
import { usableEngines, useEngineModels } from '../Harness'
import { message as errorText } from '../Invite'
import { toolWords } from '../Conversation'
import { scheduleWords } from '../routines-view'
import { AgentAvatar, Icon } from '../ui'
import { useDone } from './hooks'
import { dayStart, firstLine, rulesOf } from './leve-data'
import { Back } from './Leve'
import { startWithTuca } from './Home'
import { KeeperCard, OkRulesCard } from './team/KeeperCards'
import { whereLine } from './team/org-data'

export function Colleague({ id, from }: { id: string; from?: string }): ReactNode {
  const agent = useStore((s) => s.agents.find((a) => a.id === id))
  const connectors = useStore((s) => s.connectors)
  const routines = useStore((s) => s.routines.filter((r) => r.agentId === id))
  // What this one knows: the skills made for it, and the team's own written for everyone. Not the ones linked
  // from a Claude Code or Codex folder for every agent (a developer's tooling, not what this colleague does).
  const skills = useStore((s) => s.skills.filter((k) => k.state === 'active' && (k.agents.includes(id) || (k.agents.length === 0 && !k.source))))
  const notes = useStore((s) => s.memories.filter((m) => m.scope === id && m.state === 'active'))
  const settingsLevel = useStore((s) => s.settings.autonomy)
  const guard = useStore((s) => s.settings.outsideGuard ?? true)
  const globalRules = useStore((s) => s.settings.actionRules)
  const admin = useStore(amAdmin)
  // With a team: the way back is the whole team, and the card says who looks after this one.
  const team = useStore(teamMode)
  const everyone = useStore((s) => s.agents)
  // With more people here, each has their own browser of this colleague, and the company has one.
  const profiles = useStore(browserProfiles)
  // Opened from their conversation: the way back is that conversation.
  const cameFrom = useStore((s) => (from && s.conversations.some((c) => c.id === from) ? from : undefined))
  const back: { to: View; label: string } = cameFrom
    ? { to: { kind: 'conversation', id: cameFrom }, label: L('Conversa', 'Conversation') }
    : team
      ? { to: { kind: 'time' }, label: L('Todo o time', 'The whole team') }
      : { to: { kind: 'home' }, label: L('Início', 'Home') }
  const asked = useStore((s) => s.approvals.filter((a) => a.agentId === id))
  const { done } = useDone(31)
  const [whole, setWhole] = useState(false)
  const [rules, setRules] = useState(false)
  if (!agent)
    return (
      <div className="lv-page lv-narrow">
        <Back to={back.to} label={back.label} />
        <p className="lv-calm">{L('Essa pessoa não está mais no time.', 'This one is no longer on the team.')}</p>
      </div>
    )
  const level = autonomyChosen(agent.autonomy, settingsLevel)
  // The rules for a kind of action over the level: the colleague's own, else the Tucano's (when it follows its level).
  const kindRules = { ...(agent.autonomy ? {} : globalRules), ...agent.actionRules }
  const { asks, alone, never } = rulesOf(level, agent.outsideGuard ?? guard, kindRules)
  const always = agent.autoApprove ?? []
  const allowed = (rule: string): string => {
    const [cid, ...rest] = rule.split(':')
    const name = connectors.find((c) => c.id === cid)?.name
    const what = toolWords(rest.join(':'))
    return name ? `${what} · ${name}` : what
  }
  const paragraphs = agent.instructions.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
  const does = whole ? agent.instructions.trim() : (paragraphs[0] ?? '')
  const uses: { name: string; how: string; note?: string; to?: View }[] = [
    ...connectors.flatMap((c) => {
      const g = agent.grants[c.id] ?? 'none'
      return g === 'none' ? [] : [{ name: c.name, how: g === 'read_write' ? L('lê e escreve', 'reads and writes') : L('só lê', 'only reads') }]
    }),
    ...(agent.web !== false ? [{ name: L('A internet', 'The web'), how: L('pesquisa e lê páginas', 'searches and reads pages') }] : []),
    ...(agent.browser
      ? [
          {
            name: L('Um navegador', 'A browser'),
            how: L('entra nos sites e clica', 'opens sites and clicks'),
            // Where the reader signed in through it is theirs to see and close: the row leads there.
            ...(profiles ? { note: L('Onde você entra fica só pra você. Nos grupos, usa o da empresa.', 'Where you sign in stays only for you. In groups, it uses the company’s.'), to: { kind: 'vault', tab: 'sessions' } as const } : {})
          }
        ]
      : []),
    ...(agent.computer ? [{ name: L('Um computador', 'A computer'), how: L('roda programas', 'runs programs') }] : [])
  ]
  const month = new Date(dayStart(Date.now())).setDate(1)
  const mine = done.filter((d) => d.agentId === id && d.at >= month && !d.failed)
  const neededMonth = asked.filter((a) => a.createdAt >= month).length
  const she = agent.name
  // Under the name: what they do and, with a team, their area ("Financeiro, lidera a área").
  const lead = team ? whereLine(everyone, agent) : agent.role
  // What was allowed for good from a card ("sempre permitir"), each with the way to ask again.
  const allowedRows = always.map((rule) => (
    <li key={rule}>
      {allowed(rule)} · <span className="lv-rule__note">{team ? L('liberado pra sempre', 'allowed for good') : L('você liberou', 'you allowed it')}</span>
      {admin && (
        <>
          {' '}
          <button className="lv-link" onClick={() => patchAgent(agent.id, { autoApprove: always.filter((r) => r !== rule) })}>
            {L('Voltar a pedir', 'Ask again')}
          </button>
        </>
      )}
    </li>
  ))
  return (
    <div className="lv-cornered">
    <Back to={back.to} label={back.label} />
    <div className={`lv-page lv-colleague ${team ? 'lvt-colleague' : ''}`}>
      <header className="lv-who">
        <AgentAvatar agent={agent} size={64} still />
        <div className="grow">
          <h1 className="lv-title">{agent.name}</h1>
          {lead && <p className="lv-lead">{lead}</p>}
        </div>
        <button className="lv-btn lv-btn--go" onClick={() => void openDm(agent.id)}>
          {L(`Pedir algo pra ${she}`, `Ask ${she} something`)}
        </button>
      </header>

      <div className="lv-colleague__cols">
        <div className="lv-colleague__main">
          <section className="lv-sec">
            <span className="lv-kicker">{L('O que faz', 'What it does')}</span>
            {does ? (
              <p className={`lv-colleague__does ${whole ? 'is-whole' : ''}`}>{does}</p>
            ) : (
              <p className="lv-calm">{L('Ainda sem uma descrição.', 'No description yet.')}</p>
            )}
            <div className="lv-row-actions">
              {paragraphs.length > 1 && (
                <button className="lv-link" onClick={() => setWhole(!whole)}>
                  {whole ? L('Mostrar menos', 'Show less') : L('Ver tudo', 'See all')}
                </button>
              )}
              <button className="lv-btn lv-btn--small" onClick={() => void startWithTuca(L(`Quero mudar o jeito de trabalhar de ${she}: `, `I want to change how ${she} works: `))}>
                {L('Mudar o jeito de trabalhar', 'Change how it works')}
              </button>
            </div>
          </section>

          {notes.length > 0 && (
            <Group roomy title={L('Do jeito que você gosta', 'The way you like it')} foot={L(`São preferências. ${she} tenta seguir, mas não são garantia como as regras ao lado.`, `These are preferences. ${she} tries to follow them, but they’re not guaranteed like the rules beside.`)}>
              {notes.map((m) => (
                <div key={m.id} className="lv-grow-row">
                  <span className="grow">{m.text}</span>
                </div>
              ))}
            </Group>
          )}

          <Group title={L('Quando trabalha', 'When it works')} empty={L(`Quando você pedir. Pra ${she} fazer algo sem você pedir, toda semana: “${she}, toda segunda faz isso pra mim”.`, `When you ask. For ${she} to do something every week, ask: “${she}, do this for me every Monday”.`)}>
            {routines.map((r) => (
              <button key={r.id} className="lv-grow-row" onClick={() => navigate({ kind: 'rotina', id: r.id })}>
                <span className="grow">{firstLine(r.prompt, 90) || r.name}</span>
                <span className="lv-grow-row__side">{r.enabled ? (r.trigger ? L('quando algo chega', 'when something arrives') : scheduleWords(r.schedule)) : L('pausada', 'paused')}</span>
                <Icon name="chevron" size={15} />
              </button>
            ))}
          </Group>

          <Group title={L('O que sabe fazer', 'What it knows how to do')} empty={L('Quando aprender um jeito seu de fazer algo, pergunta se pode guardar, e aparece aqui.', 'When it learns your way of doing something, it asks to keep it, and it shows up here.')}>
            {skills.map((k) => (
              <div key={k.id} className="lv-grow-row">
                <span className="grow">{k.name.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase())}</span>
                {k.description && <span className="lv-grow-row__side lv-grow-row__clip">{k.description}</span>}
              </div>
            ))}
          </Group>

          <Group title={L('O que usa', 'What it uses')} empty={L('Só o que você mandar na conversa.', 'Only what you send in the conversation.')}>
            {uses.map((u) => (
              <button key={u.name} className="lv-grow-row" onClick={() => navigate(u.to ?? { kind: 'connectors' })}>
                <span className={`grow ${u.note ? 'lv-grow-row__text' : ''}`}>
                  {u.name}
                  {u.note && <small>{u.note}</small>}
                </span>
                <span className="lv-grow-row__side">{u.how}</span>
                <Icon name="chevron" size={15} />
              </button>
            ))}
          </Group>
        </div>

        <aside className="lv-colleague__side">
          {team ? (
            <>
              <KeeperCard agent={agent} />
              <OkRulesCard agent={agent} />
              {always.length > 0 && (
                <section className="lv-rule lv-rule--alone">
                  <h2>{L('Faz sem pedir', 'Does without asking')}</h2>
                  <ul>{allowedRows}</ul>
                </section>
              )}
              <p className="lv-colleague__foot">{L('Quem pediu sempre acompanha: o pedido aparece no Início de quem pediu, esperando o ok.', 'Whoever asked always follows it: the request shows on their Home, waiting for the ok.')}</p>
            </>
          ) : (
          <>
          <section className="lv-rule lv-rule--asks">
            <h2>{L('Sempre pede pra você', 'Always asks you')}</h2>
            <ul>
              {asks.map((a) => (
                <li key={a}>{a}</li>
              ))}
              {never.map((a) => (
                <li key={a} className="lv-rule__never">
                  {a}
                </li>
              ))}
            </ul>
          </section>
          <section className="lv-rule lv-rule--alone">
            <h2>{L('Faz sem pedir', 'Does without asking')}</h2>
            <ul>
              {alone.map((a) => (
                <li key={a}>{a}</li>
              ))}
              {allowedRows}
            </ul>
            {admin && (
              <button className="lv-btn lv-btn--small lv-btn--white" aria-expanded={rules} onClick={() => setRules(!rules)}>
                {L('Mudar as regras', 'Change the rules')}
              </button>
            )}
            {rules && admin && (
              <div className="lv-rule__pick">
                <AutonomyPick name={she} value={level} guard={guard} compact onPick={(l) => patchAgent(agent.id, { autonomy: storedAutonomy(l, settingsLevel) })} />
              </div>
            )}
            <p className="lv-rule__foot">{L(`Estas duas listas o Tucano garante. ${she} não passa por cima.`, `Tucano guarantees these two lists. ${she} can’t go around them.`)}</p>
          </section>
          </>
          )}
          <section className="lv-rule lv-rule--month">
            <h2>{L('Este mês', 'This month')}</h2>
            <p>
              {mine.length === 0
                ? L('Nada terminado ainda este mês.', 'Nothing finished yet this month.')
                : team
                  ? L(`Fez ${mine.length} ${mine.length === 1 ? 'coisa' : 'coisas'}. Precisou de um ok ${neededMonth} ${neededMonth === 1 ? 'vez' : 'vezes'}.`, `Did ${mine.length} ${mine.length === 1 ? 'thing' : 'things'}. Needed an ok ${neededMonth} ${neededMonth === 1 ? 'time' : 'times'}.`)
                  : L(`Fez ${mine.length} ${mine.length === 1 ? 'coisa' : 'coisas'}. Precisou de você ${neededMonth} ${neededMonth === 1 ? 'vez' : 'vezes'}.`, `Did ${mine.length} ${mine.length === 1 ? 'thing' : 'things'}. Needed you ${neededMonth} ${neededMonth === 1 ? 'time' : 'times'}.`)}
            </p>
            <button className="lv-link lv-link--under" onClick={() => navigate({ kind: 'feito', agent: id })}>
              {L('Ver tudo o que fez', 'See everything it did')}
            </button>
          </section>
          <BrainRow agentId={agent.id} modelId={agent.modelId} name={she} admin={admin} />
        </aside>
      </div>
    </div>
    </div>
  )
}

// Which harness and model this colleague runs on. For an admin, "Trocar" opens the choice the Leve way: the
// programs ready on this computer as chips, then that program's models as a list (name and one line), a tap
// on one saves it. Same lists as Completo's picker and the same call as its agent models panel.
function BrainRow({ agentId, modelId, name, admin }: { agentId: string; modelId: string; name: string; admin: boolean }): ReactNode {
  const usable = useStore((s) => usableEngines(s.settings))
  const m = modelInfo(modelId)
  const [open, setOpen] = useState(false)
  const [engine, setEngine] = useState<EngineId | undefined>(m?.engine)
  const [find, setFind] = useState('')
  const [typing, setTyping] = useState(false)
  const [custom, setCustom] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const shown = engine && usable.includes(engine) ? engine : usable[0]
  const { options, loading } = useEngineModels(open ? shown : undefined)
  const q = find.trim().toLocaleLowerCase()
  const list = q ? options.filter((o) => `${o.label} ${o.hint ?? ''}`.toLocaleLowerCase().includes(q)) : options
  const close = (): void => {
    setOpen(false)
    setFind('')
    setTyping(false)
    setError('')
  }
  const use = async (value: string): Promise<void> => {
    if (busy || !modelInfo(value)?.id) return
    if (value === modelId) return close()
    setBusy(value)
    setError('')
    try {
      await setAgentModels([agentId], value)
      close()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy('')
    }
  }
  return (
    <section className="lv-rule lv-brain">
      <h2>{L('Inteligência', 'Intelligence')}</h2>
      {!open && (
        <div className="lv-brain__now">
          <span className="lv-brain__text">
            <b>{m?.label ?? L('Nenhum modelo', 'No model')}</b>
            <span>{m ? ENGINES[m.engine].label : L('Escolha um pra começar', 'Pick one to start')}</span>
          </span>
          {admin && (
            <button className="lv-btn lv-btn--small lv-btn--white" onClick={() => { setEngine(m?.engine); setOpen(true) }}>
              {L('Trocar', 'Change')}
            </button>
          )}
        </div>
      )}
      {open && (
        <div className="lv-brain__pick">
          {usable.length > 1 && (
            <div className="lv-chips" role="radiogroup" aria-label={L('Programa', 'Program')}>
              {usable.map((e) => (
                <button key={e} role="radio" aria-checked={e === shown} className={`lv-chip ${e === shown ? 'is-on' : ''}`} onClick={() => { setEngine(e); setFind(''); setTyping(false) }}>
                  {ENGINES[e].label}
                </button>
              ))}
            </div>
          )}
          {!shown && <p className="lv-muted lv-small">{L('Nenhum programa de IA pronto neste computador.', 'No AI program ready on this computer.')}</p>}
          {shown && options.length > 8 && (
            <input className="lv-brain__find" value={find} placeholder={L('Procurar um modelo', 'Find a model')} spellCheck={false} onChange={(e) => setFind(e.target.value)} />
          )}
          {shown && (
            <div className="lv-brain__list" role="radiogroup" aria-label={L('Modelo', 'Model')}>
              {loading && <p className="lv-muted lv-small">{L('Buscando os modelos…', 'Fetching the models…')}</p>}
              {list.map((o) => {
                const on = o.value === modelId
                return (
                  <button key={o.value} role="radio" aria-checked={on} className={`lv-brain__opt ${on ? 'is-on' : ''}`} disabled={!!busy} onClick={() => void use(o.value)}>
                    <span className="lv-brain__text">
                      <b>{o.label}</b>
                      {o.hint && <span>{o.hint}</span>}
                    </span>
                    {busy === o.value ? <span className="lv-muted lv-small">{L('Trocando…', 'Switching…')}</span> : on && <Icon name="check" size={16} />}
                  </button>
                )
              })}
              {!typing ? (
                <button className="lv-brain__opt lv-brain__opt--other" onClick={() => setTyping(true)}>
                  <span className="lv-brain__text">
                    <b>{L('Outro modelo…', 'Other model…')}</b>
                  </span>
                </button>
              ) : (
                <form className="lv-brain__custom" onSubmit={(e) => { e.preventDefault(); if (custom.trim()) void use(customModel(shown, custom)) }}>
                  <input autoFocus value={custom} spellCheck={false} placeholder={L('O nome exato do modelo', 'The exact model name')} onChange={(e) => setCustom(e.target.value)} />
                  <button className="lv-btn lv-btn--go lv-btn--small" disabled={!custom.trim() || !!busy}>
                    {L('Usar', 'Use')}
                  </button>
                </form>
              )}
            </div>
          )}
          {shown && m && shown !== m.engine && <p className="lv-muted lv-small">{L(`Trocando de programa, ${name} passa a usar o login padrão dele.`, `Switching programs, ${name} uses its default login.`)}</p>}
          {error && <p className="lv-brain__error lv-small">{error}</p>}
          <button className="lv-link lv-brain__close" onClick={close}>
            {L('Agora não', 'Not now')}
          </button>
        </div>
      )}
    </section>
  )
}

function Group({ title, foot, empty, roomy, children }: { title: string; foot?: string; empty?: string; roomy?: boolean; children: ReactNode[] }): ReactNode {
  return (
    <section className={`lv-card lv-group ${roomy ? 'is-roomy' : ''}`}>
      <h2 className="lv-group__title">{title}</h2>
      {children.length ? children : <p className="lv-group__empty">{empty}</p>}
      {foot && <p className="lv-group__foot">{foot}</p>}
    </section>
  )
}
