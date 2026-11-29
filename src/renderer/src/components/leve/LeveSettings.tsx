// Ajustes in Leve: one column of plain groups (as an iPhone's settings), only what a person who
// isn't technical changes. "Mostrar tudo (modo Completo)" is the one place the mode's name shows;
// turning it on says first what appears and what stays the same.
import { useEffect, useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { windowNow } from '../../../../shared/quota-window'
import { amAdmin, amOwner, navigate, setViewMode, updateSettings, useStore, vaultLogins } from '../../store'
import { Toggle } from '../Pages'
import { Icon, type IconName } from '../ui'
import { PageHead } from './Leve'
import { startWithTuca } from './Home'
import { ServiceRows } from './Services'

function Row({ icon, color, title, sub, right, onClick }: { icon: IconName; color: string; title: string; sub?: string; right?: ReactNode; onClick?: () => void }): ReactNode {
  const body = (
    <>
      <span className="lv-set__icon" style={{ background: color }}>
        <Icon name={icon} size={16} />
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

// What the team calls you: the name and a chevron; a tap turns it into a field, Enter or leaving keeps it.
function NameRow(): ReactNode {
  const name = useStore((s) => s.settings.workspaceName)
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(name)
  const keep = (): void => {
    setEditing(false)
    if (text.trim() && text.trim() !== name) updateSettings({ workspaceName: text.trim() })
    else setText(name)
  }
  const body = (
    <>
      <span className="lv-set__icon" style={{ background: '#8e8e93' }}>
        <Icon name="user" size={16} />
      </span>
      <span className="lv-set__text">{L('Como o time te chama', 'What the team calls you')}</span>
    </>
  )
  if (editing)
    return (
      <div className="lv-set__row">
        {body}
        <input
          className="lv-set__input"
          autoFocus
          aria-label={L('Como o time te chama', 'What the team calls you')}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={keep}
          onKeyDown={(e) => {
            if (e.key === 'Enter') keep()
            if (e.key === 'Escape') (setText(name), setEditing(false))
          }}
        />
      </div>
    )
  return (
    <button className="lv-set__row" onClick={() => (setText(name), setEditing(true))}>
      {body}
      <span className="lv-set__value">{name}</span>
      <Icon name="chevron" size={13} />
    </button>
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
  const owner = useStore(amOwner)
  const admin = useStore(amAdmin)
  const [ask, setAsk] = useState(false)
  // How many site logins are kept, for the row's count (the Cofre lists names, never passwords).
  const [logins, setLogins] = useState(0)
  useEffect(() => {
    void vaultLogins().then((l) => setLogins(l.length), () => {})
  }, [])
  useEffect(() => {
    if (!ask) return
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setAsk(false)
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [ask])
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
        {owner && <NameRow />}
        <label className="lv-set__row lv-set__row--pick">
          <span className="lv-set__icon" style={{ background: '#5a7bd8' }}>
            <Icon name="globe" size={16} />
          </span>
          <span className="lv-set__text">{L('Idioma', 'Language')}</span>
          <span className="lv-set__value">{settings.language === 'en' ? 'English' : 'Português'}</span>
          <Icon name="chevron" size={13} />
          {/* the system's own menu, over the value: a tap opens it, as an iPhone list does */}
          <select className="lv-set__native" aria-label={L('Idioma', 'Language')} value={settings.language ?? 'pt'} onChange={(e) => updateSettings({ language: e.target.value as 'pt' | 'en' })}>
            <option value="pt">Português</option>
            <option value="en">English</option>
          </select>
        </label>
      </Group>

      <Group title={L('Serviços ligados', 'Connected services')} note={L('O Google é ligado pela Composio, um serviço parceiro. O que o time lê e envia passa por ela.', 'Google is connected through Composio, a partner service. What the team reads and sends goes through it.')}>
        <ServiceRows others="count" />
      </Group>

      <Group title={L('Avisos', 'Notifications')}>
        <Row icon="bell" color="var(--c-rose)" title={L('Som nos avisos', 'Sound on notifications')} sub={L('Quando alguém precisa de você ou termina um pedido', 'When someone needs you or finishes a request')} right={<Toggle on={settings.sounds !== false} label={L('Som nos avisos', 'Sound on notifications')} onChange={(v) => updateSettings({ sounds: v })} />} />
      </Group>

      <Group title={L('Aparência', 'Appearance')}>
        <div className="lv-set__row">
          <span className="lv-set__icon" style={{ background: '#f0a020' }}>
            <Icon name="sun" size={16} />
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
        <Row icon="key" color="#6e6e73" title={L('Logins guardados', 'Saved logins')} sub={L('Pra o time entrar nos sites sem ver a sua senha', 'So the team signs in to sites without seeing your password')} right={logins ? <span className="lv-set__value">{logins}</span> : undefined} onClick={() => navigate({ kind: 'vault', tab: 'logins' })} />
      </Group>

      {admin && (
        <Group title={L('Plano', 'Plan')}>
          {used.length ? (
            used.map((u) => (
              <button key={u.label} className="lv-set__row lv-set__row--use" onClick={() => navigate({ kind: 'usage' })}>
                <span className="lv-set__icon" style={{ background: '#0f8a86' }}>
                  <Icon name="chart" size={16} />
                </span>
                <span className="lv-set__text">
                  <span className="lv-set__use-head">
                    <span>{u.label}</span>
                    <span className="lv-muted">{u.pct}%</span>
                  </span>
                  <span className="lv-use" aria-hidden>
                    <span style={{ width: `${u.pct}%` }} />
                  </span>
                </span>
              </button>
            ))
          ) : (
            <Row icon="chart" color="#0f8a86" title={L('Uso deste mês', 'This month’s usage')} sub={L('O quanto o time usou da sua assinatura de IA', 'How much of your AI subscription the team used')} onClick={() => navigate({ kind: 'usage' })} />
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
