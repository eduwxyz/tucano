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
import { ENGINES, modelInfo } from '../../../../shared/types'
import { amAdmin, browserProfiles, navigate, openDm, patchAgent, setAgentModels, teamMode, useStore, type View } from '../../store'
import { AutonomyPick } from '../AutonomyPick'
import { ModelPicker } from '../Harness'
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

export function Colleague({ id }: { id: string }): ReactNode {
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
  const back: { to: View; label: string } = team ? { to: { kind: 'time' }, label: L('Todo o time', 'The whole team') } : { to: { kind: 'home' }, label: L('Início', 'Home') }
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

// Which harness and model this colleague runs on, and for an admin the same picker Completo has. The change
// is the same call as Completo's agent models panel: it applies to the next replies.
function BrainRow({ agentId, modelId, name, admin }: { agentId: string; modelId: string; name: string; admin: boolean }): ReactNode {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState(modelId)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const m = modelInfo(modelId)
  const now = m ? `${ENGINES[m.engine].label} · ${m.label}` : L('Escolha um modelo', 'Pick a model')
  const save = async (): Promise<void> => {
    if (busy || !modelInfo(value)?.id) return
    setBusy(true)
    setError('')
    try {
      await setAgentModels([agentId], value)
      setOpen(false)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="lv-rule lv-brain">
      <h2>{L('Inteligência', 'Intelligence')}</h2>
      <p>{now}</p>
      {admin && !open && (
        <button className="lv-btn lv-btn--small lv-btn--white" onClick={() => { setValue(modelId); setOpen(true) }}>
          {L('Trocar', 'Change')}
        </button>
      )}
      {admin && open && (
        <div className="lv-brain__pick">
          <ModelPicker value={value} onChange={setValue} />
          <p className="lv-muted lv-small">{L(`Vale pras próximas respostas de ${name}. Trocar de programa usa o login padrão dele.`, `Applies to ${name}’s next replies. Switching programs uses its default login.`)}</p>
          {error && <p className="lv-brain__error lv-small">{error}</p>}
          <div className="lv-brain__acts">
            <button className="lv-btn lv-btn--go lv-btn--small" disabled={busy || !modelInfo(value)?.id || value === modelId} onClick={() => void save()}>
              {L('Usar este', 'Use this one')}
            </button>
            <button className="lv-btn lv-btn--small" onClick={() => setOpen(false)}>
              {L('Agora não', 'Not now')}
            </button>
          </div>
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
