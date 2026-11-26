// Ajustes in Leve: one column of plain groups (as an iPhone's settings), only what a person who
// isn't technical changes. "Mostrar tudo (modo Completo)" is the one place the mode's name shows;
// turning it on says first what appears and what stays the same.
import { useEffect, useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { windowNow } from '../../../../shared/quota-window'
import { amAdmin, amOwner, navigate, setViewMode, updateSettings, useStore } from '../../store'
import { LanguagePicker, Toggle } from '../Pages'
import { Icon, type IconName } from '../ui'
import { PageHead } from './Leve'
import { startWithTuca } from './Home'

function Row({ icon, color, title, sub, right, onClick }: { icon: IconName; color: string; title: string; sub?: string; right?: ReactNode; onClick?: () => void }): ReactNode {
  const body = (
    <>
      <span className="lv-set__icon" style={{ background: color }}>
        <Icon name={icon} size={15} />
      </span>
      <span className="lv-set__text">
        <span>{title}</span>
        {sub && <span className="lv-muted lv-small">{sub}</span>}
      </span>
      {right}
    </>
  )
  return onClick ? (
    <button className="lv-set__row" onClick={onClick}>
      {body}
      <Icon name="chevron" size={13} />
    </button>
  ) : (
    <div className="lv-set__row">{body}</div>
  )
}

function Group({ title, note, children }: { title: string; note?: string; children: ReactNode }): ReactNode {
  return (
    <section className="lv-set">
      <h2 className="lv-set__head">{title}</h2>
      <div className="lv-card lv-set__card">{children}</div>
      {note && <p className="lv-set__note">{note}</p>}
    </section>
  )
}

export function LeveSettings(): ReactNode {
  const settings = useStore((s) => s.settings)
  const connectors = useStore((s) => s.connectors)
  const owner = useStore(amOwner)
  const admin = useStore(amAdmin)
  const [ask, setAsk] = useState(false)
  useEffect(() => {
    if (!ask) return
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setAsk(false)
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [ask])
  const on = connectors.filter((c) => c.status === 'connected')
  // How much of the person's AI subscription is used this week, as the subscription itself reports it.
  const used = [
    ...(settings.quota?.sevenDay ? [{ label: L('Assinatura do Claude, esta semana', 'Claude subscription, this week'), w: settings.quota.sevenDay }] : []),
    ...(settings.codexQuota?.windows.filter((w) => w.minutes === 10_080).map((w) => ({ label: L('Assinatura do ChatGPT, esta semana', 'ChatGPT subscription, this week'), w })) ?? [])
  ].map((u) => ({ label: u.label, pct: Math.round(windowNow(u.w).used * 100) }))
  const theme = settings.theme ?? 'system'
  return (
    <div className="lv-page lv-narrow lv-settings">
      <PageHead title={L('Ajustes', 'Settings')} />
      <Group title={L('Você', 'You')}>
        {owner && (
          <div className="lv-set__row">
            <span className="lv-set__icon" style={{ background: 'var(--c-graphite)' }}>
              <Icon name="user" size={15} />
            </span>
            <label className="lv-set__text" htmlFor="lv-name">
              {L('Como o time te chama', 'What the team calls you')}
            </label>
            <input id="lv-name" className="lv-set__input" value={settings.workspaceName} onChange={(e) => updateSettings({ workspaceName: e.target.value })} />
          </div>
        )}
        <div className="lv-set__row">
          <span className="lv-set__icon" style={{ background: 'var(--c-indigo)' }}>
            <Icon name="globe" size={15} />
          </span>
          <span className="lv-set__text">{L('Idioma', 'Language')}</span>
          <LanguagePicker />
        </div>
      </Group>

      <Group title={L('Serviços ligados', 'Connected services')} note={on.length ? L('O que o time lê e faz nesses serviços passa pelo seu ok, como sempre.', 'What the team reads and does in these services goes through your ok, as always.') : undefined}>
        {on.length === 0 && <Row icon="plug" color="var(--c-graphite)" title={L('Nenhum serviço ligado', 'No service connected')} sub={L('E-mail, agenda, documentos…', 'E-mail, calendar, documents…')} />}
        {on.map((c) => (
          <Row
            key={c.id}
            icon="plug"
            color="var(--c-teal)"
            title={c.name}
            right={
              <span className="lv-on">
                <span className="lv-on__dot" /> {L('ligado', 'connected')}
              </span>
            }
          />
        ))}
        {admin && <Row icon="plus" color="var(--accent)" title={L('Ligar um serviço', 'Connect a service')} onClick={() => navigate({ kind: 'connectors' })} />}
      </Group>

      <Group title={L('Avisos', 'Notifications')}>
        <Row icon="bell" color="var(--c-rose)" title={L('Som nos avisos', 'Sound on notifications')} sub={L('Quando alguém precisa de você ou termina um pedido', 'When someone needs you or finishes a request')} right={<Toggle on={settings.sounds !== false} label={L('Som nos avisos', 'Sound on notifications')} onChange={(v) => updateSettings({ sounds: v })} />} />
      </Group>

      <Group title={L('Aparência', 'Appearance')}>
        <div className="lv-set__row">
          <span className="lv-set__icon" style={{ background: 'var(--c-amber)' }}>
            <Icon name="sun" size={15} />
          </span>
          <span className="lv-set__text">{L('Tema', 'Theme')}</span>
          <div className="segmented" role="radiogroup" aria-label={L('Tema', 'Theme')}>
            {(['light', 'dark', 'system'] as const).map((t) => (
              <button key={t} type="button" role="radio" aria-checked={theme === t} className={theme === t ? 'is-active' : ''} onClick={() => updateSettings({ theme: t })}>
                {t === 'light' ? L('Claro', 'Light') : t === 'dark' ? L('Escuro', 'Dark') : L('Automático', 'Automatic')}
              </button>
            ))}
          </div>
        </div>
      </Group>

      <Group title={L('Segurança', 'Security')}>
        <Row icon="key" color="var(--c-graphite)" title={L('Logins guardados', 'Saved logins')} sub={L('Pra o time entrar nos sites sem ver a sua senha', 'So the team signs in to sites without seeing your password')} onClick={() => navigate({ kind: 'vault', tab: 'logins' })} />
      </Group>

      {admin && (
        <Group title={L('Plano', 'Plan')}>
          {used.length ? (
            used.map((u) => (
              <button key={u.label} className="lv-set__row lv-set__row--use" onClick={() => navigate({ kind: 'usage' })}>
                <span className="lv-set__icon" style={{ background: 'var(--c-teal)' }}>
                  <Icon name="gauge" size={15} />
                </span>
                <span className="lv-set__text">
                  <span className="lv-set__use-head">
                    <span>{u.label}</span>
                    <span className="lv-muted">{L(`${u.pct}% usado`, `${u.pct}% used`)}</span>
                  </span>
                  <span className="lv-use" aria-hidden>
                    <span style={{ width: `${u.pct}%` }} />
                  </span>
                </span>
              </button>
            ))
          ) : (
            <Row icon="gauge" color="var(--c-teal)" title={L('Uso deste mês', 'This month’s usage')} sub={L('O quanto o time usou da sua assinatura de IA', 'How much of your AI subscription the team used')} onClick={() => navigate({ kind: 'usage' })} />
          )}
        </Group>
      )}

      <Group title={L('Jeito de ver', 'How it looks')} note={L('O seu time, as rotinas e os arquivos continuam os mesmos. Dá pra voltar quando quiser.', 'Your team, routines and files stay the same. You can come back whenever you want.')}>
        <Row icon="layers" color="var(--text)" title={L('Mostrar tudo (modo Completo)', 'Show everything (Completo mode)')} sub={L('Canais, ferramentas e os detalhes técnicos', 'Channels, tools and the technical details')} right={<Toggle on={ask} label={L('Mostrar tudo (modo Completo)', 'Show everything (Completo mode)')} onChange={(v) => setAsk(v)} />} />
      </Group>

      <div className="lv-set__foot">
        {admin && (
          <button className="lv-link" onClick={() => updateSettings({ onboarding: { ...settings.onboarding, done: false } })}>
            {L('Rever a introdução', 'See the introduction again')}
          </button>
        )}
        <button className="lv-link" onClick={() => void startWithTuca(L('Preciso de ajuda com o Tucano: ', 'I need help with Tucano: '))}>
          {L('Ajuda', 'Help')}
        </button>
      </div>

      {ask && (
        <div className="lv-sheet" role="presentation" onClick={() => setAsk(false)}>
          <div className="lv-sheet__box" role="dialog" aria-modal="true" aria-labelledby="lv-full" onClick={(e) => e.stopPropagation()}>
            <span className="lv-sheet__icon">
              <Icon name="layers" size={22} />
            </span>
            <h2 id="lv-full" className="lv-h2">
              {L('Mostrar tudo?', 'Show everything?')}
            </h2>
            <p className="lv-muted">{L('O Tucano passa a mostrar o modo Completo, o mesmo que times técnicos usam.', 'Tucano switches to Completo mode, the one technical teams use.')}</p>
            <p className="lv-sheet__line">
              <b className="lv-sheet__plus">+</b>
              <span>
                <b>{L('Aparecem', 'Appearing:')}</b> {L('canais, aprovações em lista, as ferramentas e o modelo de cada um, e o uso em detalhe.', 'channels, approvals as a list, each one’s tools and model, and usage in detail.')}
              </span>
            </p>
            <p className="lv-sheet__line">
              <b className="lv-sheet__same">=</b>
              <span>
                <b>{L('Continua igual', 'Staying the same:')}</b> {L('o seu time, as rotinas, os arquivos e o que o time sabe.', 'your team, the routines, the files and what the team knows.')}
              </span>
            </p>
            <div className="lv-sheet__actions">
              <button className="lv-btn" autoFocus onClick={() => setAsk(false)}>
                {L('Agora não', 'Not now')}
              </button>
              <button className="lv-btn lv-btn--go" onClick={() => setViewMode('completo')}>
                {L('Mostrar tudo', 'Show everything')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
