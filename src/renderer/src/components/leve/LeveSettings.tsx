// Ajustes in Leve: one column of plain groups (as an iPhone's settings), only what a person who
// isn't technical changes. "Mostrar tudo (modo Completo)" is the one place the mode's name shows;
// turning it on says first what appears and what stays the same.
// With a team, two groups: "Você" (what is each person's own: their name, language, notices, theme,
// devices and how the app looks to them) and "Da empresa", which only whoever looks after the Tucano sees.
import { useEffect, useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { windowNow } from '../../../../shared/quota-window'
import { windowless, amAdmin, amOwner, browserSessions, isPersonal, myAccountOn, navigate, setMyName, setViewMode, sharesConnectors, teamMode, toast, updateSettings, useStore, vaultLogins, youPerson } from '../../store'
import { message as errorText } from '../Invite'
import { Toggle } from '../Pages'
import { Icon, type IconName } from '../ui'
import { PageHead } from './Leve'
import { startWithTuca } from './Home'
import { ServiceRows } from './Services'
import { VersionRow } from './NewVersion'
import { useUpdate } from '../Update'
import { Calm, PersonFace } from './team/bits'
import { useMyPicture, useWorkspacePicture } from '../PersonPicture'
import { WorkspaceMark } from '../Workspaces'
import { SharedDevicesSheet, deviceName, useDevices } from './team/SharedDevices'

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

// The app's language, and the one the team answers in: the system's own menu over the value.
function LanguageRow(): ReactNode {
  const language = useStore((s) => s.settings.language)
  return (
    <label className="lv-set__row lv-set__row--pick">
      <span className="lv-set__icon" style={{ background: '#5a7bd8' }}>
        <Icon name="globe" size={16} />
      </span>
      <span className="lv-set__text">{L('Idioma', 'Language')}</span>
      <span className="lv-set__value">{language === 'en' ? 'English' : 'Português'}</span>
      <Icon name="chevron" size={13} />
      {/* the system's own menu, over the value: a tap opens it, as an iPhone list does */}
      <select className="lv-set__native" aria-label={L('Idioma', 'Language')} value={language ?? 'pt'} onChange={(e) => updateSettings({ language: e.target.value as 'pt' | 'en' })}>
        <option value="pt">Português</option>
        <option value="en">English</option>
      </select>
    </label>
  )
}

function SoundRow(): ReactNode {
  const sounds = useStore((s) => s.settings.sounds)
  return <Row icon="bell" color="var(--c-rose)" title={L('Som nos avisos', 'Sound on notifications')} sub={L('Quando alguém precisa de você ou termina um pedido', 'When someone needs you or finishes a request')} right={<Toggle on={sounds !== false} label={L('Som nos avisos', 'Sound on notifications')} onChange={(v) => updateSettings({ sounds: v })} />} />
}

function ThemeRow(): ReactNode {
  const theme = useStore((s) => s.settings.theme ?? 'system')
  return (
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
  )
}

// How much of the AI subscription is used this week, as the subscription itself reports it; a tap opens Uso.
function UsageRows(): ReactNode {
  const settings = useStore((s) => s.settings)
  const used = [
    ...(settings.quota?.sevenDay ? [{ label: L('Assinatura do Claude, esta semana', 'Claude subscription, this week'), w: settings.quota.sevenDay }] : []),
    ...(settings.codexQuota?.windows.filter((w) => w.minutes === 10_080).map((w) => ({ label: L('Assinatura do ChatGPT, esta semana', 'ChatGPT subscription, this week'), w })) ?? [])
  ].map((u) => ({ label: u.label, pct: Math.round(windowNow(u.w).used * 100) }))
  if (!used.length) return <Row icon="chart" color="#0f8a86" title={L('Uso deste mês', 'This month’s usage')} sub={L('O quanto o time usou da sua assinatura de IA', 'How much of your AI subscription the team used')} onClick={() => navigate({ kind: 'usage' })} />
  return (
    <>
      {used.map((u) => (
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
      ))}
    </>
  )
}

// With more people here: the services each person links for themselves, the reader's own. One row, for everyone:
// someone who only works here has no other way to their accounts.
function AccountsRow(): ReactNode {
  const shared = useStore(sharesConnectors)
  const mine = useStore((s) => s.connectors.filter(isPersonal))
  if (!shared) return null
  const on = mine.filter(myAccountOn).length
  return (
    <Row
      icon="plug"
      color="#2a7bd1"
      title={L('Suas contas', 'Your accounts')}
      sub={L('O que você ligou pros colegas usarem por você', 'What you linked for the colleagues to use for you')}
      right={mine.length ? <span className="lv-set__value">{L(`${on} de ${mine.length}`, `${on} of ${mine.length}`)}</span> : undefined}
      onClick={() => navigate({ kind: 'connectors', mine: true })}
    />
  )
}

// Onde você entrou: the sites the colleagues' browsers have an account open on, the reader's own (alone, all of
// them). One row, for everyone, with how many there are; it counts again when one opens or closes.
function SignedInRow(): ReactNode {
  const rev = useStore((s) => s.browserSessionsRev)
  const [sites, setSites] = useState(0)
  useEffect(() => {
    void browserSessions()
      .then((d) => setSites(d.mine.length))
      .catch(() => {})
  }, [rev])
  return (
    <Row
      icon="globe"
      color="#7a5af5"
      title={L('Onde você entrou', 'Where you signed in')}
      sub={L('Os sites abertos no navegador de cada colega', 'The sites open in each colleague’s browser')}
      right={sites ? <span className="lv-set__value">{sites}</span> : undefined}
      onClick={() => navigate({ kind: 'vault', tab: 'sessions' })}
    />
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
  const team = useStore(teamMode)
  return team ? <TeamSettings /> : <SoloSettings />
}

function SoloSettings(): ReactNode {
  const settings = useStore((s) => s.settings)
  const owner = useStore(amOwner)
  const admin = useStore(amAdmin)
  const updates = useUpdate() !== null
  const [ask, setAsk] = useState(false)
  // How many site logins are kept, for the row's count (the Cofre lists names, never passwords).
  const [logins, setLogins] = useState(0)
  useEffect(() => {
    void vaultLogins().then((l) => setLogins(l.length), () => {})
  }, [])
  return (
    <div className="lv-page lv-narrow lv-settings">
      <PageHead title={L('Ajustes', 'Settings')} />
      <Group title={L('Você', 'You')}>
        {owner && <NameRow />}
        <LanguageRow />
        <AccountsRow />
      </Group>

      <Group title={L('Serviços ligados', 'Connected services')} note={L('O Google é ligado pela Composio, um serviço parceiro. O que o time lê e envia passa por ela.', 'Google is connected through Composio, a partner service. What the team reads and sends goes through it.')}>
        <ServiceRows others="count" />
      </Group>

      <Group title={L('Avisos', 'Notifications')}>
        <SoundRow />
      </Group>

      <Group title={L('Aparência', 'Appearance')}>
        <ThemeRow />
      </Group>

      {updates && (
        <Group title={L('Atualizações', 'Updates')}>
          <VersionRow />
        </Group>
      )}

      <Group title={L('Segurança', 'Security')}>
        <Row icon="key" color="#6e6e73" title={L('Logins guardados', 'Saved logins')} sub={L('Pra o time entrar nos sites sem ver a sua senha', 'So the team signs in to sites without seeing your password')} right={logins ? <span className="lv-set__value">{logins}</span> : undefined} onClick={() => navigate({ kind: 'vault', tab: 'logins' })} />
        <SignedInRow />
      </Group>

      {admin && (
        <Group title={L('Plano', 'Plan')}>
          <UsageRows />
        </Group>
      )}

      <Group title={L('Jeito de ver', 'How it looks')} note={L('O seu time, as rotinas e os arquivos continuam os mesmos. Dá pra voltar quando quiser.', 'Your team, routines and files stay the same. You can come back whenever you want.')}>
        <Row icon="layers" color="var(--text)" title={L('Mostrar tudo (modo Completo)', 'Show everything (Complete mode)')} sub={L('Canais, ferramentas e os detalhes técnicos', 'Channels, tools and the technical details')} right={<Toggle on={ask} label={L('Mostrar tudo (modo Completo)', 'Show everything (Complete mode)')} onChange={(v) => setAsk(v)} />} />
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

      {ask && <FullSheet onClose={() => setAsk(false)} />}
    </div>
  )
}

// "Mostrar tudo?": what appears and what stays the same, said before the mode changes.
function FullSheet({ onClose }: { onClose: () => void }): ReactNode {
  useEffect(() => {
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  return (
    <div className="lv-sheet" role="presentation" onClick={onClose}>
      <div className="lv-sheet__box" role="dialog" aria-modal="true" aria-labelledby="lv-full" onClick={(e) => e.stopPropagation()}>
        <span className="lv-sheet__icon">
          <Icon name="layers" size={22} />
        </span>
        <h2 id="lv-full" className="lv-h2">
          {L('Mostrar tudo?', 'Show everything?')}
        </h2>
        <p className="lv-muted">{L('O Tucano passa a mostrar o modo Completo, o mesmo que times técnicos usam.', 'Tucano switches to Complete mode, the one technical teams use.')}</p>
        <p className="lv-sheet__line">
          <b className="lv-sheet__plus">+</b>
          <span>
            <b>{L('Aparecem', 'Appearing:')}</b> {L('canais, aprovações em lista, as ferramentas de cada um e o uso em detalhe.', 'channels, approvals as a list, each one’s tools, and usage in detail.')}
          </span>
        </p>
        <p className="lv-sheet__line">
          <b className="lv-sheet__same">=</b>
          <span>
            <b>{L('Continua igual', 'Staying the same:')}</b> {L('o seu time, as rotinas, os arquivos e o que o time sabe.', 'your team, the routines, the files and what the team knows.')}
          </span>
        </p>
        <div className="lv-sheet__actions">
          <button className="lv-btn" autoFocus onClick={onClose}>
            {L('Agora não', 'Not now')}
          </button>
          <button className="lv-btn lv-btn--go" onClick={() => setViewMode('completo')}>
            {L('Mostrar tudo', 'Show everything')}
          </button>
        </div>
      </div>
    </div>
  )
}

// ---------- with a team ----------

// A name and a chevron; a tap turns it into a field, Enter or leaving keeps it.
function EditRow({ icon, color, title, sub, value, empty, save }: { icon: IconName; color: string; title: string; sub?: string; value: string; empty?: string; save: (text: string) => void }): ReactNode {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(value)
  const keep = (): void => {
    setEditing(false)
    if (text.trim() && text.trim() !== value) save(text.trim())
    else setText(value)
  }
  const body = (
    <>
      <span className="lv-set__icon" style={{ background: color }}>
        <Icon name={icon} size={16} />
      </span>
      <span className="lv-set__text">
        <span>{title}</span>
        {sub && <span className="lv-muted lv-small">{sub}</span>}
      </span>
    </>
  )
  if (editing)
    return (
      <div className="lv-set__row">
        {body}
        <input
          className="lv-set__input"
          autoFocus
          aria-label={title}
          value={text}
          maxLength={60}
          onChange={(e) => setText(e.target.value)}
          onBlur={keep}
          onKeyDown={(e) => {
            if (e.key === 'Enter') keep()
            if (e.key === 'Escape') (setText(value), setEditing(false))
          }}
        />
      </div>
    )
  return (
    <button className="lv-set__row" onClick={() => (setText(value), setEditing(true))}>
      {body}
      <span className="lv-set__value">{value || empty}</span>
      <Icon name="chevron" size={13} />
    </button>
  )
}

function TeamGroup({ title, lead, only, note, children }: { title: string; lead: string; only?: boolean; note?: string; children: ReactNode }): ReactNode {
  return (
    <section className="lv-set lvt-set">
      <div className="lvt-set__head">
        <div className="lvt-sec-text">
          <h2 className="lv-h2">{title}</h2>
          <p>{lead}</p>
        </div>
        {only && (
          <span className="lvt-only">
            <Icon name="lock" size={13} /> {L('Só quem cuida do Tucano', 'Only who looks after Tucano')}
          </span>
        )}
      </div>
      <div className="lv-card lv-set__card">{children}</div>
      {note && <p className="lv-set__note">{note}</p>}
    </section>
  )
}

function TeamSettings(): ReactNode {
  const settings = useStore((s) => s.settings)
  const admin = useStore(amAdmin)
  const you = useStore((s) => s.you)
  const name = useStore((s) => youPerson(s)?.name ?? s.me.name)
  const place = useStore((s) => s.settings.workspaceLabel ?? '')
  // One that is each person's has no account of its own to be linked or not: added, it counts.
  const services = useStore((s) => s.connectors.filter((c) => isPersonal(c) || c.status === 'connected').length)
  const [ask, setAsk] = useState(false)
  const [showDevices, setShowDevices] = useState(false)
  const { devices, reload } = useDevices()
  // The logins kept: mine (each person's own) and the company's (no one's in particular). Names, never passwords.
  const [logins, setLogins] = useState<{ mine: number; company: number } | null>(null)
  useEffect(() => {
    void vaultLogins().then((l) => setLogins({ mine: l.filter((x) => x.owner === you).length, company: l.filter((x) => !x.owner).length }), () => {})
  }, [you])
  const rename = (text: string): void => void setMyName(text).catch((e: unknown) => toast(errorText(e)))
  const photo = useMyPicture()
  const openLogins = (): void => navigate({ kind: 'vault', tab: 'logins' })
  const full = L('Mostrar tudo (modo Completo)', 'Show everything (Complete mode)')
  return (
    <div className="lv-page lv-narrow lv-settings lvt-settings">
      <PageHead title={L('Ajustes', 'Settings')} />

      <TeamGroup title={L('Você', 'You')} lead={L('Vale só pra você, neste e nos seus outros aparelhos.', 'Only for you, on this and your other devices.')}>
        <div className="lv-set__row lv-set__photo">
          {you ? <PersonFace id={you} name={name} size={40} /> : null}
          <span className="lv-set__text">
            <span>{L('Foto', 'Picture')}</span>
            <span className="lv-muted lv-small">{L('No lugar das suas iniciais, pro time saber quem é você', 'In place of your initials, so the team knows who you are')}</span>
          </span>
          <button className="lv-btn lv-btn--quiet lv-btn--small" onClick={photo.pick}>
            {photo.picture ? L('Trocar', 'Change') : L('Escolher', 'Pick one')}
          </button>
          {photo.picture && (
            <button className="lv-link lv-small" onClick={photo.clear}>
              {L('Tirar', 'Remove')}
            </button>
          )}
          {photo.field}
        </div>
        <EditRow icon="user" color="#8e8e93" title={L('Nome', 'Name')} sub={L('Como o time e as outras pessoas te chamam', 'What the team and the other people call you')} value={name} save={rename} />
        <LanguageRow />
        <SoundRow />
        <ThemeRow />
        <Row
          icon="laptop"
          color="#48484d"
          title={L('Seus aparelhos', 'Your devices')}
          sub={devices?.length ? devices.map(deviceName).join(', ') : L('Onde você está com a sua conta', 'Where you are signed in')}
          right={devices?.length ? <span className="lv-set__value">{devices.length}</span> : undefined}
          onClick={() => setShowDevices(true)}
        />
        <AccountsRow />
        <VersionRow />
        {!admin && <Row icon="key" color="#6e6e73" title={L('Logins guardados', 'Saved logins')} sub={L('Os seus, pra o time entrar nos sites sem ver a sua senha', 'Yours, so the team signs in to sites without seeing your password')} right={logins?.mine ? <span className="lv-set__value">{logins.mine}</span> : undefined} onClick={openLogins} />}
        <SignedInRow />
        <Row icon="layers" color="var(--text)" title={L('Jeito de ver', 'How it looks')} sub={L('Leve, sem as partes técnicas', 'Simple, without the technical parts')} right={<span className="lv-set__value">{L('Leve', 'Simple')}</span>} onClick={() => setAsk(true)} />
      </TeamGroup>

      {admin && (
        <TeamGroup title={L('Da empresa', 'The company’s')} lead={place ? L(`Vale pra todo mundo em ${place}.`, `For everyone at ${place}.`) : L('Vale pra todo mundo na empresa.', 'For everyone in the company.')} only>
          <EditRow icon="home" color="#1f5a96" title={L('Nome da empresa', 'Company name')} sub={L('Aparece no topo e nos convites', 'Shows at the top and on invites')} value={place} empty={L('Dar um nome', 'Give it a name')} save={(text) => updateSettings({ workspaceLabel: text })} />
          {windowless() && <CompanyPictureRow name={place} />}
          <Row
            icon="link"
            color="#2f7a4d"
            title={L('Serviços ligados', 'Connected services')}
            sub={L('O time usa com as regras de cada colega', 'The team uses them by each colleague’s rules')}
            right={<span className="lv-set__value">{services === 1 ? L('1 ligado', '1 connected') : L(`${services} ligados`, `${services} connected`)}</span>}
            onClick={() => navigate({ kind: 'connectors' })}
          />
          <Row
            icon="key"
            color="#6e6e73"
            title={L('Logins guardados', 'Saved logins')}
            sub={logins ? L(`Meus ${logins.mine} · Da empresa ${logins.company}. O time entra nos sites sem ver a senha`, `Mine ${logins.mine} · The company’s ${logins.company}. The team signs in to sites without seeing the password`) : L('Pra o time entrar nos sites sem ver a senha', 'So the team signs in to sites without seeing the password')}
            right={logins && logins.mine + logins.company > 0 ? <span className="lv-set__value">{logins.mine + logins.company}</span> : undefined}
            onClick={openLogins}
          />
          <UsageRows />
        </TeamGroup>
      )}

      {admin && (
        <section className="lv-set">
          <div className="lv-card lv-set__card">
            <Row icon="layers" color="var(--text)" title={full} sub={L('As ferramentas e os detalhes técnicos de cada colega. Muda só pra você.', 'The tools and the technical details of each colleague. It changes only for you.')} right={<Toggle on={ask} label={full} onChange={(v) => setAsk(v)} />} />
          </div>
          <p className="lv-set__note">{L('Cada pessoa escolhe o seu jeito de ver. O time, os grupos e os arquivos são os mesmos nos dois.', 'Each person picks how it looks to them. The team, the groups and the files are the same in both.')}</p>
        </section>
      )}

      <Calm>
        {admin
          ? L('Quem trabalha aqui vê só o que é seu. O que é da empresa aparece só pra quem cuida do Tucano.', 'Whoever works here sees only what is theirs. What is the company’s shows only to who looks after Tucano.')
          : L('Quem trabalha aqui vê só o que é seu. O que é da empresa fica com quem cuida do Tucano.', 'Whoever works here sees only what is theirs. What is the company’s stays with who looks after Tucano.')}
      </Calm>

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

      {ask && <FullSheet onClose={() => setAsk(false)} />}
      {showDevices && <SharedDevicesSheet devices={devices ?? []} reload={reload} onClose={() => setShowDevices(false)} />}
    </div>
  )
}

// On a server, the company's picture at the top of everyone's sidebar (in place of its initial).
function CompanyPictureRow({ name }: { name: string }): ReactNode {
  const pic = useWorkspacePicture()
  return (
    <div className="lv-set__row lv-set__photo">
      <WorkspaceMark className="workspace__logo lv-set__mark" name={name || 'T'} picture={pic.picture} />
      <span className="lv-set__text">
        <span>{L('Imagem da empresa', 'Company picture')}</span>
        <span className="lv-muted lv-small">{L('No topo da barra lateral de todo mundo, no lugar da inicial', "At the top of everyone's sidebar, in place of the initial")}</span>
      </span>
      <button className="lv-btn lv-btn--quiet lv-btn--small" onClick={pic.pick}>
        {pic.picture ? L('Trocar', 'Change') : L('Escolher', 'Pick one')}
      </button>
      {pic.picture && (
        <button className="lv-link lv-small" onClick={pic.clear}>
          {L('Tirar', 'Remove')}
        </button>
      )}
      {pic.field}
    </div>
  )
}
