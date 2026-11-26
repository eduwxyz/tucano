// A team member's card in Leve: who they are, how much they do alone, what is always allowed
// (whole kinds of action, the only rules the engine guarantees), what they know how to do (their
// skills), their routines and what they noted to work better. Nothing about models or tools.
import type { ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { autonomyChosen, storedAutonomy } from '../../../../shared/onboarding'
import { amAdmin, navigate, openDm, patchAgent, useStore } from '../../store'
import { AutonomyPick } from '../AutonomyPick'
import { toolWords } from '../Conversation'
import { scheduleWords } from '../routines-view'
import { AgentAvatar, Icon } from '../ui'
import { Back } from './Leve'

export function Colleague({ id }: { id: string }): ReactNode {
  const agent = useStore((s) => s.agents.find((a) => a.id === id))
  const connectors = useStore((s) => s.connectors)
  const routines = useStore((s) => s.routines.filter((r) => r.agentId === id))
  const skills = useStore((s) => s.skills.filter((k) => k.state === 'active' && (k.agents.length === 0 || k.agents.includes(id))))
  const notes = useStore((s) => s.memories.filter((m) => m.scope === id && m.state === 'active'))
  const settingsLevel = useStore((s) => s.settings.autonomy)
  const guard = useStore((s) => s.settings.outsideGuard ?? true)
  const admin = useStore(amAdmin)
  if (!agent)
    return (
      <div className="lv-page lv-narrow">
        <Back to={{ kind: 'home' }} label={L('Início', 'Home')} />
        <p className="lv-calm">{L('Essa pessoa não está mais no time.', 'This one is no longer on the team.')}</p>
      </div>
    )
  const always = agent.autoApprove ?? []
  const label = (rule: string): string => {
    const [cid, ...rest] = rule.split(':')
    const tool = rest.join(':')
    const name = connectors.find((c) => c.id === cid)?.name
    return name ? `${toolWords(tool)} · ${name}` : toolWords(tool)
  }
  return (
    <div className="lv-page lv-narrow">
      <Back to={{ kind: 'home' }} label={L('Início', 'Home')} />
      <header className="lv-who">
        <AgentAvatar agent={agent} size={64} />
        <div className="grow">
          <h1 className="lv-title">{agent.name}</h1>
          {agent.role && <p className="lv-lead">{agent.role}</p>}
        </div>
        <button className="lv-btn lv-btn--go" onClick={() => void openDm(agent.id)}>
          {L(`Pedir algo pra ${agent.name}`, `Ask ${agent.name} something`)}
        </button>
      </header>

      <section className="lv-sec" aria-label={L('Quanto faz sozinho', 'How much it does alone')}>
        {admin ? (
          <AutonomyPick name={agent.name} value={autonomyChosen(agent.autonomy, settingsLevel)} guard={guard} onPick={(level) => patchAgent(agent.id, { autonomy: storedAutonomy(level, settingsLevel) })} />
        ) : (
          <>
            <h2 className="lv-h2">{L('Quanto faz sozinho', 'How much it does alone')}</h2>
            <p className="lv-muted">{L('Quem cuida do Tucano decide isso.', 'Whoever runs the Tucano decides this.')}</p>
          </>
        )}
        <p className="lv-lock">
          <Icon name="lock" size={12} /> {L('Pagar, comprar, enviar e apagar sempre passam por você.', 'Paying, buying, sending and deleting always go through you.')}
        </p>
      </section>

      <section className="lv-sec">
        <h2 className="lv-h2">{L('Sempre permitido, sem pedir', 'Always allowed, without asking')}</h2>
        {always.length === 0 ? (
          <p className="lv-calm">{L(`Nada ainda. Quando ${agent.name} pedir algo, “Aprovar e sempre permitir” traz pra cá.`, `Nothing yet. When ${agent.name} asks for something, “Approve and always allow” brings it here.`)}</p>
        ) : (
          <div className="lv-card lv-rows">
            {always.map((rule) => (
              <div key={rule} className="lv-row lv-row--static">
                <span className="lv-row__text">
                  <strong>{label(rule)}</strong>
                </span>
                {admin && (
                  <button className="lv-link" onClick={() => patchAgent(agent.id, { autoApprove: always.filter((r) => r !== rule) })}>
                    {L('Voltar a pedir', 'Ask again')}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="lv-sec">
        <h2 className="lv-h2">{L('O que sabe fazer', 'What it knows how to do')}</h2>
        {skills.length === 0 ? (
          <p className="lv-calm">{L('Quando aprender um jeito seu de fazer algo, pergunta se pode guardar, e aparece aqui.', 'When it learns your way of doing something, it asks to keep it, and it shows up here.')}</p>
        ) : (
          <div className="lv-card lv-rows">
            {skills.map((k) => (
              <div key={k.id} className="lv-row lv-row--static">
                <span className="lv-row__text">
                  <strong>{k.name.replace(/-/g, ' ')}</strong>
                  <span>{k.description}</span>
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="lv-sec">
        <div className="lv-sec__head">
          <h2 className="lv-h2">{L('Rotinas', 'Routines')}</h2>
          <button className="lv-link" onClick={() => navigate({ kind: 'feito', tab: 'rotinas' })}>
            {L('Ver a semana', 'See the week')}
          </button>
        </div>
        {routines.length === 0 ? (
          <p className="lv-calm">{L(`Nenhuma. Peça: “${agent.name}, toda segunda faz isso pra mim”.`, `None. Ask: “${agent.name}, do this for me every Monday”.`)}</p>
        ) : (
          <div className="lv-card lv-rows">
            {routines.map((r) => (
              <button key={r.id} className="lv-row" onClick={() => navigate({ kind: 'conversation', id: r.conversationId })}>
                <span className="lv-row__text">
                  <strong>{r.name}</strong>
                  <span>{r.enabled ? (r.trigger ? L('Quando algo chega', 'When something arrives') : scheduleWords(r.schedule)) : L('Pausada', 'Paused')}</span>
                </span>
                <Icon name="chevron" size={13} />
              </button>
            ))}
          </div>
        )}
      </section>

      {notes.length > 0 && (
        <section className="lv-sec">
          <h2 className="lv-h2">{L('Do jeito que você gosta', 'The way you like it')}</h2>
          <p className="lv-muted">{L(`O que ${agent.name} anotou pra trabalhar melhor com você.`, `What ${agent.name} noted to work better with you.`)}</p>
          <div className="lv-list">
            {notes.map((m) => (
              <div key={m.id} className="lv-fact">
                <span className="grow">{m.text}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
