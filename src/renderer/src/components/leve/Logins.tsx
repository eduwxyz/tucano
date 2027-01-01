// Logins guardados, as Leve shows them: a site's username and password kept so a colleague can sign in
// without ever seeing the password. A list like Ajustes (site, the username, who uses it), and a sheet
// to keep or change one: the site, the username, the password and who may use it. Completo's Cofre has
// the rest (keys, 1Password references, notes, the log).
import { useEffect, useState, type ReactNode } from 'react'
import { L, locale } from '../../../../shared/lang'
import { isTeam, type Agent } from '../../../../shared/types'
import { loginOrigin, type VaultLogin } from '../../../../shared/vault'
import { ownClick } from '../../repeat-click'
import { amAdmin, removeVaultLogin, saveVaultLogin, teamMode, useStore, vaultLogins } from '../../store'
import { AgentAvatar, Icon } from '../ui'
import { Back, PageHead } from './Leve'

const host = (origin: string): string => origin.replace(/^https:\/\//, '')
const errorText = (e: unknown): string => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))
const day = (at: number): string => new Date(at).toLocaleDateString(locale(), { day: 'numeric', month: 'short' })

export function LeveLogins(): ReactNode {
  const agents = useStore((s) => s.agents)
  const admin = useStore(amAdmin)
  const team = useStore(teamMode)
  const [logins, setLogins] = useState<VaultLogin[] | null>(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<VaultLogin | 'new' | null>(null)
  const load = (): void => void vaultLogins().then(setLogins, (e: unknown) => setError(errorText(e)))
  useEffect(load, [])
  const who = (l: VaultLogin): Agent[] => l.agents.map((id) => agents.find((a) => a.id === id)).filter((a): a is Agent => !!a && !a.archived)
  return (
    <div className="lv-page lv-narrow lv-logins">
      <Back to={{ kind: 'settings' }} label={L('ui.leve.logins.settings')} />
      <PageHead
        title={L('ui.leve.logins.savedLogins')}
        lead={L('ui.leve.logins.soSomeoneOnTheTeamCanSign')}
        right={
          logins?.length ? (
            <button className="lv-btn lv-btn--go lv-btn--tall" onClick={() => setOpen('new')}>
              {L('ui.leve.logins.keepALogin')}
            </button>
          ) : undefined
        }
      />
      {error && <p className="lv-draft__error">{error}</p>}
      {logins === null ? null : logins.length === 0 ? (
        <div className="lv-card lv-logins__empty">
          <span className="lv-set__icon lv-logins__lock">
            <Icon name="key" size={20} />
          </span>
          <p>{L('ui.leve.logins.noSavedLoginsYet')}</p>
          <p className="lv-calm">{L('ui.leve.logins.whenSomeoneOnTheTeamNeeds')}</p>
          <button className="lv-btn lv-btn--go lv-btn--tall" onClick={() => setOpen('new')}>
            {L('ui.leve.logins.keepALogin')}
          </button>
        </div>
      ) : (
        <div className="lv-card lv-set__card">
          {logins.map((l) => {
            const users = who(l)
            return (
              <button key={l.id} className="lv-set__row" onClick={() => setOpen(l)}>
                <span className="lv-set__icon" style={{ background: '#8e8e93' }}>
                  <Icon name="key" size={16} />
                </span>
                <span className="lv-set__text">
                  <span>{host(l.origin)}</span>
                  <span className="lv-muted lv-small">
                    {l.username}
                    {' · '}
                    {users.length ? L('ui.leve.logins.usedByUsers', { users: users.map((a) => a.name).join(', ') }) : L('ui.leve.logins.noOneUsesItYet')}
                    {l.usedAt ? ` · ${L('ui.leve.logins.signedInDay', { day: day(l.usedAt) })}` : ''}
                  </span>
                </span>
                <span className="lv-logins__faces">
                  {users.slice(0, 4).map((a) => (
                    <AgentAvatar key={a.id} agent={a} size={22} still />
                  ))}
                </span>
                <Icon name="chevron" size={13} />
              </button>
            )
          })}
        </div>
      )}
      {open && <LoginSheet login={open === 'new' ? undefined : open} mine={team && !admin} onClose={() => setOpen(null)} onDone={() => (setOpen(null), load())} />}
    </div>
  )
}

// Keeping a login, or changing or deleting one. The username and password, when changing, stay as
// they were unless typed again: neither is ever shown back.
function LoginSheet({ login: l, mine, onClose, onDone }: { login?: VaultLogin; mine: boolean; onClose: () => void; onDone: () => void }): ReactNode {
  const team = useStore((s) => s.agents.filter((a) => isTeam(a) && !a.archived))
  const [site, setSite] = useState(l ? host(l.origin) : '')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [chosen, setChosen] = useState<string[]>(l?.agents ?? [])
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])
  const bad = site.trim() && !loginOrigin(site) ? L('ui.leve.logins.useTheSitesAddressLikeAccount') : ''
  const ready = !!site.trim() && !bad && (l ? true : !!username.trim() && !!password)
  const save = (): void => {
    setBusy(true)
    setError('')
    saveVaultLogin({ ...(l ? { id: l.id } : {}), site: site.trim(), ...(username.trim() ? { username: username.trim() } : {}), ...(password ? { password } : {}), ...(mine ? { mine } : {}), agents: chosen, ...(l?.note ? { note: l.note } : {}) })
      .then(onDone, (e: unknown) => setError(errorText(e)))
      .finally(() => setBusy(false))
  }
  const remove = (): void => {
    if (!l) return
    setBusy(true)
    removeVaultLogin(l.id)
      .then(onDone, (e: unknown) => setError(errorText(e)))
      .finally(() => setBusy(false))
  }
  const toggle = (id: string): void => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]))
  return (
    <div className="lv-sheet" role="presentation" onClick={onClose}>
      <form
        className="lv-sheet__box lv-login"
        role="dialog"
        aria-modal="true"
        aria-labelledby="lv-login-title"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault()
          if (ready && !busy) save()
        }}
      >
        <span className="lv-sheet__icon">
          <Icon name="key" size={20} />
        </span>
        <h2 id="lv-login-title" className="lv-h2">
          {l ? L('ui.leve.logins.loginForHost', { host: host(l.origin) }) : L('ui.leve.logins.keepALogin')}
        </h2>
        <label className="lv-field">
          <span>{L('ui.leve.logins.site')}</span>
          <input autoFocus={!l} spellCheck={false} autoComplete="off" value={site} placeholder="conta.exemplo.com.br" onChange={(e) => setSite(e.target.value)} />
          {bad && <em className="lv-field__bad">{bad}</em>}
        </label>
        <label className="lv-field">
          <span>{L('ui.leve.logins.usernameOrEmail')}</span>
          <input spellCheck={false} autoComplete="off" value={username} placeholder={l ? l.username : ''} onChange={(e) => setUsername(e.target.value)} />
        </label>
        <label className="lv-field">
          <span>{L('ui.leve.logins.password')}</span>
          <input type="password" spellCheck={false} autoComplete="new-password" value={password} placeholder={l ? L('ui.leve.logins.keptTypeAnotherToChangeIt') : ''} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {team.length > 0 && (
          <div className="lv-field">
            <span>{L('ui.leve.logins.whoMayUseIt')}</span>
            <div className="lv-login__who">
              {team.map((a) => (
                <label key={a.id} className={`lv-login__chip ${chosen.includes(a.id) ? 'is-on' : ''}`}>
                  <input type="checkbox" checked={chosen.includes(a.id)} onChange={() => toggle(a.id)} />
                  <AgentAvatar agent={a} size={20} still /> {a.name}
                </label>
              ))}
            </div>
          </div>
        )}
        <p className="lv-login__lock">
          <Icon name="lock" size={12} /> {L('ui.leve.logins.passwordStaysLockedNoOne')}
        </p>
        {error && <p className="lv-draft__error">{error}</p>}
        <div className="lv-sheet__actions lv-login__actions">
          {l &&
            (sure ? (
              <>
                {/* It comes where Delete was: the second click of a double click there lands on it. */}
                <button type="button" className="lv-btn lv-btn--bad" disabled={busy} onClick={ownClick(remove)}>
                  {L('ui.leve.logins.deleteIt')}
                </button>
                <button type="button" className="lv-link" onClick={() => setSure(false)}>
                  {L('ui.leve.logins.no')}
                </button>
              </>
            ) : (
              <button type="button" className="lv-link lv-login__delete" onClick={() => setSure(true)}>
                {L('ui.leve.logins.delete')}
              </button>
            ))}
          <span className="grow" />
          <button type="button" className="lv-btn" onClick={onClose}>
            {L('ui.leve.logins.cancel')}
          </button>
          <button type="submit" className="lv-btn lv-btn--go" disabled={busy || !ready}>
            {l ? L('ui.leve.logins.save') : L('ui.leve.logins.keep')}
          </button>
        </div>
      </form>
    </div>
  )
}
