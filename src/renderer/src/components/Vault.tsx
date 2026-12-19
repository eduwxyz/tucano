// The Cofre: keys the agents use by name, one command at a time, and site logins the app types into
// their browsers (src/core/vault.ts). A value goes in once and never comes back to a screen: a key reads
// as its name, its last characters, the agents that may use it and whether each use asks first; a login
// as its site and username. In a team there are two drawers: the team's (an admin's to make and give
// out) and each person's own (theirs alone, used only in work they asked for). Sessões lists the sites
// each agent's browser is signed in to, to sign out of: with several people, those of my own profiles
// and, for an admin, the team's. And the card an agent's request_key leaves in the chat, where anyone
// in it pastes what's missing.
import { L, locale } from '../../../shared/lang'
import { keyNameError, loginOrigin, parseEnv, protonPlaceholder, type EnvLine, type KeyRequestAnswer, type VaultKey, type VaultLogin, type VaultUse } from '../../../shared/vault'
import type { Approval, BrowserSession, BrowserSessions } from '../../../shared/types'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { agentById, amAdmin, answerKeyRequest, browserSessions, browserSignOut, canDecide, decideApproval, importVaultKeys, isTeam, navigate, personById, personName, protonPassItems, removeVaultKey, removeVaultLogin, saveVaultKey, saveVaultLogin, setVaultKeyAgent, setVaultLoginAgent, teamMode, useStore, vaultKeys, vaultLogins, vaultUses, type Agent } from '../store'
import { confirmDialog } from './Dialogs'
import { Modal } from './Modal'
import { Field, Page, Toggle } from './Pages'
import { AgentAvatar, ago, Icon } from './ui'

type VaultTab = 'keys' | 'logins' | 'sessions' | 'log'
const errorOf = (e: unknown): string => (e instanceof Error ? e.message : String(e))
const when = (at: number): string => new Date(at).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

// `loginsOnly`: Leve's "Logins guardados", the site logins alone, without keys or the log.
export function VaultPage({ tab: asked = 'keys', loginsOnly = false }: { tab?: VaultTab; loginsOnly?: boolean }): ReactNode {
  const tab = loginsOnly ? 'logins' : asked
  const [keys, setKeys] = useState<VaultKey[] | null>(null)
  const [logins, setLogins] = useState<VaultLogin[] | null>(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<VaultKey | 'new' | 'new-mine' | null>(null)
  const [editingLogin, setEditingLogin] = useState<VaultLogin | 'new' | 'new-mine' | null>(null)
  const [importing, setImporting] = useState(false)
  const admin = useStore(amAdmin)
  const team = useStore(teamMode)
  const you = useStore((s) => s.you)
  const load = (): void => {
    void vaultKeys().then(setKeys, (e: unknown) => setError(errorOf(e)))
    void vaultLogins().then(setLogins, (e: unknown) => setError(errorOf(e)))
  }
  useEffect(load, [])

  // A member makes only their own; alone, everything is just "Cofre".
  const newKey = (): void => setEditing(team && !admin ? 'new-mine' : 'new')
  const newLogin = (): void => setEditingLogin(team && !admin ? 'new-mine' : 'new')
  const remove = (k: VaultKey): void =>
    void confirmDialog({
      title: L('ui.vault.deleteName', { name: k.name }),
      body: L('ui.vault.agentsCanNoLongerUseThis'),
      confirm: L('ui.vault.deleteName2', { name: k.name }),
      danger: true
    }).then((ok) => {
      if (ok) void removeVaultKey(k.id).then(load, (e: unknown) => setError(errorOf(e)))
    })
  const removeLogin = (l: VaultLogin): void =>
    void confirmDialog({
      title: L('ui.vault.deleteTheLoginForHost', { host: host(l.origin) }),
      body: L('ui.vault.agentsWillNoLongerSignIn'),
      confirm: L('ui.vault.delete'),
      danger: true
    }).then((ok) => {
      if (ok) void removeVaultLogin(l.id).then(load, (e: unknown) => setError(errorOf(e)))
    })

  const keyList = (items: VaultKey[], canChange: boolean): ReactNode =>
    items.length === 0 ? null : (
      <div className="table vault-keys">
        {items.map((k) => (
          <KeyRow key={k.id} k={k} canChange={canChange} onEdit={() => setEditing(k)} onRemove={() => remove(k)} />
        ))}
      </div>
    )
  const loginList = (items: VaultLogin[], canChange: boolean): ReactNode =>
    items.length === 0 ? null : (
      <div className="table vault-keys">
        {items.map((l) => (
          <LoginRow key={l.id} l={l} canChange={canChange} onEdit={() => setEditingLogin(l)} onRemove={() => removeLogin(l)} />
        ))}
      </div>
    )
  // The two drawers, in a team; alone, one list.
  const drawers = <T extends { owner?: string }>(items: T[], list: (items: T[], canChange: boolean) => ReactNode, empty: ReactNode, words: { none: string; noneMine: string; newMine: string }, onNewMine: () => void): ReactNode => {
    const teamItems = items.filter((k) => !k.owner)
    const mine = items.filter((k) => k.owner === you)
    if (!team) return teamItems.length ? list(teamItems, true) : empty
    return (
      <>
        <section className="vault-drawer">
          <header className="vault-drawer__head">
            <h3>{L('ui.vault.teams')}</h3>
            <span className="muted small">{admin ? L('ui.vault.youMakeAndGiveThemOutThe') : L('ui.vault.onlyAnAdminMakesAndGives')}</span>
          </header>
          {list(teamItems, admin) ?? <p className="muted small">{words.none}</p>}
        </section>
        <section className="vault-drawer">
          <header className="vault-drawer__head">
            <h3>{L('ui.vault.mine')}</h3>
            <span className="muted small">{L('ui.vault.onlyYouSeeThemAnAgentUses')}</span>
            <button className="link link--quiet" onClick={onNewMine}>
              {words.newMine}
            </button>
          </header>
          {list(mine, true) ?? <p className="muted small">{words.noneMine}</p>}
        </section>
      </>
    )
  }

  const tabButton = (id: VaultTab, label: string): ReactNode => (
    <button role="tab" aria-selected={tab === id} className={tab === id ? 'is-active' : ''} onClick={() => navigate({ kind: 'vault', tab: id })}>
      {label}
    </button>
  )
  return (
    <Page
      title={loginsOnly ? L('ui.vault.savedLogins') : L('ui.vault.vault')}
      subtitle={
        loginsOnly
          ? L('ui.vault.soTheTeamSignsInToSitesWithout')
          : L('ui.vault.keysAndLoginsTheAgentsUse')
      }
      actions={
        tab === 'keys' ? (
          <>
            <button className="btn btn--sm btn--ghost" onClick={() => setImporting(true)}>
              {L('ui.vault.importEnv')}
            </button>
            <button className="btn btn--sm btn--primary" onClick={newKey}>
              <Icon name="plus" size={14} /> {L('ui.vault.newKey')}
            </button>
          </>
        ) : tab === 'logins' ? (
          <button className="btn btn--sm btn--primary" onClick={newLogin}>
            <Icon name="plus" size={14} /> {L('ui.vault.newLogin')}
          </button>
        ) : undefined
      }
    >
      {!loginsOnly && (
        <div className="tabs" role="tablist">
          {tabButton('keys', L('ui.vault.keys'))}
          {tabButton('logins', L('ui.vault.logins'))}
          {tabButton('sessions', L('ui.vault.sessions'))}
          {tabButton('log', L('ui.vault.log'))}
        </div>
      )}
      {error && <p className="note note--error">{error}</p>}
      {tab === 'log' ? (
        <UsesLog />
      ) : tab === 'sessions' ? (
        <Sessions />
      ) : tab === 'logins' ? (
        logins === null ? null : (
          drawers(logins, loginList, <EmptyLogins onNew={newLogin} />, { none: L('ui.vault.noTeamLoginsYet'), noneMine: L('ui.vault.youHaveNoLoginsYet'), newMine: L('ui.vault.newPersonalLogin') }, () => setEditingLogin('new-mine'))
        )
      ) : keys === null ? null : (
        drawers(keys, keyList, <Empty onNew={newKey} />, { none: L('ui.vault.noTeamKeysYet'), noneMine: L('ui.vault.youHaveNoKeysYet'), newMine: L('ui.vault.newPersonalKey') }, () => setEditing('new-mine'))
      )}
      {editing && <KeyEditor k={typeof editing === 'string' ? undefined : editing} mine={editing === 'new-mine'} admin={admin} onClose={() => setEditing(null)} onSaved={() => (setEditing(null), load())} />}
      {editingLogin && <LoginEditor l={typeof editingLogin === 'string' ? undefined : editingLogin} mine={editingLogin === 'new-mine'} onClose={() => setEditingLogin(null)} onSaved={() => (setEditingLogin(null), load())} />}
      {importing && <ImportEnv have={keys ?? []} mine={team && !admin} onClose={() => setImporting(false)} onSaved={() => (setImporting(false), load())} />}
    </Page>
  )
}

const host = (origin: string): string => origin.replace(/^https:\/\//, '')

function EmptyLogins({ onNew }: { onNew: () => void }): ReactNode {
  return (
    <div className="empty-card">
      <Icon name="lock" size={22} />
      <p>{L('ui.vault.noLoginsYetSaveASitesUsername')}</p>
      <button className="btn btn--sm btn--primary" onClick={onNew}>
        {L('ui.vault.newLogin')}
      </button>
    </div>
  )
}

function LoginRow({ l, canChange, onEdit, onRemove }: { l: VaultLogin; canChange: boolean; onEdit: () => void; onRemove: () => void }): ReactNode {
  const agents = useStore((s) => l.agents.map((id) => agentById(s, id)).filter((a): a is Agent => !!a && !a.archived))
  return (
    <div className="table__row vault-key">
      <Icon name="lock" size={14} />
      <span className="grow vault-key__main">
        <span className="vault-key__name">{host(l.origin)}</span>
        <span className="muted small vault-key__hint">{l.username}</span>
        {l.note && <span className="muted small vault-key__note">{l.note}</span>}
      </span>
      <span className="vault-key__agents" title={agents.map((a) => a.name).join(', ')}>
        {agents.length ? agents.slice(0, 5).map((a) => <AgentAvatar key={a.id} agent={a} size={20} />) : <span className="muted small">{L('ui.vault.noAgent')}</span>}
        {agents.length > 5 && <span className="muted small">+{agents.length - 5}</span>}
      </span>
      <span className="muted small vault-key__used">{l.usedAt ? L('ui.vault.usedWhen', { when: when(l.usedAt) }) : L('ui.vault.neverUsed')}</span>
      {canChange && (
        <>
          <button className="btn btn--sm btn--ghost" onClick={onEdit}>
            {L('ui.vault.edit')}
          </button>
          <button className="icon-btn icon-btn--sm" title={L('ui.vault.delete')} aria-label={L('ui.vault.deleteTheLoginForHost2', { host: host(l.origin) })} onClick={onRemove}>
            <Icon name="trash" size={14} />
          </button>
        </>
      )}
    </div>
  )
}

export function LoginEditor({ l, mine, agentId, onClose, onSaved }: { l?: VaultLogin; mine: boolean; agentId?: string; onClose: () => void; onSaved: (l: VaultLogin) => void }): ReactNode {
  const agents = useStore((s) => s.agents.filter(isTeam))
  const [site, setSite] = useState(l ? host(l.origin) : '')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [chosen, setChosen] = useState<string[]>(l?.agents ?? (agentId ? [agentId] : []))
  const [note, setNote] = useState(l?.note ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const siteError = site.trim() && !loginOrigin(site) ? L('ui.vault.enterTheSiteAddressWithHttps') : undefined
  const save = (): void => {
    setBusy(true)
    setError('')
    saveVaultLogin({ ...(l ? { id: l.id } : {}), site: site.trim(), ...(username.trim() ? { username: username.trim() } : {}), ...(password ? { password } : {}), ...(mine ? { mine } : {}), agents: chosen, ...(note.trim() ? { note: note.trim() } : {}) })
      .then(onSaved, (e: unknown) => setError(errorOf(e)))
      .finally(() => setBusy(false))
  }
  const toggle = (id: string): void => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]))
  return (
    <Modal title={l ? L('ui.vault.editTheLoginForHost', { host: host(l.origin) }) : mine ? L('ui.vault.newPersonalLogin2') : L('ui.vault.newLogin')} onClose={onClose}>
      <form
        className="vault-editor"
        onSubmit={(e) => {
          e.preventDefault()
          if (!busy) save()
        }}
      >
        <Field label={L('ui.vault.site')} error={siteError} hint={L('ui.vault.appOnlyTypesItAtThisSites')}>
          <input autoFocus={!l} spellCheck={false} autoComplete="off" value={site} placeholder="conta.exemplo.com.br" onChange={(e) => setSite(e.target.value)} />
        </Field>
        <Field label={L('ui.vault.usernameOrEmail')} hint={l ? L('ui.vault.savedUsernameLeaveEmptyTo', { username: l.username }) : undefined}>
          <input spellCheck={false} autoComplete="off" value={username} placeholder={l?.username} onChange={(e) => setUsername(e.target.value)} />
        </Field>
        <Field label={L('ui.vault.password')} hint={l ? L('ui.vault.leaveEmptyToKeepItTypeAnother') : L('ui.vault.passwordStaysEncryptedIn')}>
          <input type="password" spellCheck={false} autoComplete="new-password" value={password} placeholder={L('ui.vault.passwordOrOp')} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Field label={L('ui.vault.agentsThatMayUseIt')} group hint={L('ui.vault.eachAgentCanHaveOneLogin')}>
          <div className="vault-editor__agents">
            {agents.map((a) => (
              <label key={a.id} className={`chip ${chosen.includes(a.id) ? 'is-on' : ''}`}>
                <input type="checkbox" checked={chosen.includes(a.id)} onChange={() => toggle(a.id)} />
                <AgentAvatar agent={a} size={16} /> {a.name}
                {!a.browser && <span className="muted small"> · {L('ui.vault.noBrowser')}</span>}
              </label>
            ))}
          </div>
        </Field>
        <Field label={L('ui.vault.noteOptional')}>
          <input value={note} maxLength={300} placeholder={L('ui.vault.eGTheCompanysAccount')} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {error && <p className="note note--error">{error}</p>}
        <footer className="modal__foot">
          <span className="grow" />
          <button type="button" className="btn btn--ghost btn--sm" onClick={onClose}>
            {L('ui.vault.cancel')}
          </button>
          <button type="submit" className="btn btn--primary btn--sm" disabled={busy || !site.trim() || !!siteError || (!l && (!username.trim() || !password))}>
            {l ? L('ui.vault.save') : L('ui.vault.keepInTheVault')}
          </button>
        </footer>
      </form>
    </Modal>
  )
}

function Empty({ onNew }: { onNew: () => void }): ReactNode {
  return (
    <div className="empty-card">
      <Icon name="key" size={22} />
      <p>{L('ui.vault.noKeysYetSaveAnApiKeyHere')}</p>
      <button className="btn btn--sm btn--primary" onClick={onNew}>
        {L('ui.vault.newKey')}
      </button>
    </div>
  )
}

function KeyRow({ k, canChange, onEdit, onRemove }: { k: VaultKey; canChange: boolean; onEdit: () => void; onRemove: () => void }): ReactNode {
  const agents = useStore((s) => k.agents.map((id) => agentById(s, id)).filter((a): a is Agent => !!a && !a.archived))
  return (
    <div className="table__row vault-key">
      <Icon name="key" size={14} />
      <span className="grow vault-key__main">
        <code className="vault-key__name">{k.name}</code>
        <span className="muted small vault-key__hint">{k.hint}</span>
        {k.approve && <span className="tag tag--warn">{L('ui.vault.asksApproval')}</span>}
        {k.note && <span className="muted small vault-key__note">{k.note}</span>}
      </span>
      <span className="vault-key__agents" title={agents.map((a) => a.name).join(', ')}>
        {agents.length ? agents.slice(0, 5).map((a) => <AgentAvatar key={a.id} agent={a} size={20} />) : <span className="muted small">{L('ui.vault.noAgent')}</span>}
        {agents.length > 5 && <span className="muted small">+{agents.length - 5}</span>}
      </span>
      <span className="muted small vault-key__used">{k.usedAt ? L('ui.vault.usedWhen2', { when: when(k.usedAt) }) : L('ui.vault.neverUsed2')}</span>
      {canChange && (
        <>
          <button className="btn btn--sm btn--ghost" onClick={onEdit}>
            {L('ui.vault.edit')}
          </button>
          <button className="icon-btn icon-btn--sm" title={L('ui.vault.delete')} aria-label={L('ui.vault.deleteName2', { name: k.name })} onClick={onRemove}>
            <Icon name="trash" size={14} />
          </button>
        </>
      )}
    </div>
  )
}

function KeyEditor({ k, mine, admin, onClose, onSaved }: { k?: VaultKey; mine: boolean; admin: boolean; onClose: () => void; onSaved: () => void }): ReactNode {
  const agents = useStore((s) => s.agents.filter(isTeam))
  const [name, setName] = useState(k?.name ?? '')
  const [value, setValue] = useState('')
  const [chosen, setChosen] = useState<string[]>(k?.agents ?? [])
  const [approve, setApprove] = useState(k?.approve ?? false)
  const [note, setNote] = useState(k?.note ?? '')
  const [source, setSource] = useState<'keychain' | 'proton'>(k?.source === 'proton' ? 'proton' : 'keychain')
  const [items, setItems] = useState<string[]>([])
  const [item, setItem] = useState(k?.protonItem ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const nameError = name.trim() ? keyNameError(name.trim()) : undefined
  useEffect(() => {
    if (source !== 'proton' || !admin) return
    void protonPassItems().then((titles) => {
      setItems(titles)
      setItem((current) => (current && titles.includes(current) ? current : (titles[0] ?? current)))
    }, (e: unknown) => setError(errorOf(e)))
  }, [source, admin])
  const save = (): void => {
    setBusy(true)
    setError('')
    saveVaultKey({ ...(k ? { id: k.id } : {}), name: name.trim(), ...(source === 'proton' ? { source: 'proton' as const, protonItem: item, value: protonPlaceholder(item) } : { source: 'keychain' as const, ...(value ? { value } : {}) }), ...(mine ? { mine } : {}), agents: chosen, approve, ...(note.trim() ? { note: note.trim() } : {}) })
      .then(onSaved, (e: unknown) => setError(errorOf(e)))
      .finally(() => setBusy(false))
  }
  const toggle = (id: string): void => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]))
  return (
    <Modal title={k ? L('ui.vault.editName', { name: k.name }) : mine ? L('ui.vault.newPersonalKey2') : L('ui.vault.newKey')} onClose={onClose}>
      <form
        className="vault-editor"
        onSubmit={(e) => {
          e.preventDefault()
          if (!busy) save()
        }}
      >
        <Field label={L('ui.vault.name')} error={nameError} hint={L('ui.vault.whatTheAgentCallsTheKeyLike')}>
          <input autoFocus={!k} spellCheck={false} autoComplete="off" value={name} placeholder="STRIPE_KEY" onChange={(e) => setName(e.target.value.toUpperCase().replace(/[\s-]+/g, '_'))} />
        </Field>
        <Field label={L('ui.vault.source')} hint={L('ui.vault.sourceHint')}>
          <select aria-label={L('ui.vault.keySource')} value={source} onChange={(e) => setSource(e.target.value === 'proton' ? 'proton' : 'keychain')}>
            <option value="keychain">{L('ui.vault.systemKeychain')}</option>
            <option value="proton">Proton Pass</option>
          </select>
        </Field>
        {source === 'proton' ? (
          <Field label={L('ui.vault.protonPassItem')} hint={L('ui.vault.protonItemHint')}>
            <select aria-label={L('ui.vault.protonPassItem')} value={item} onChange={(e) => setItem(e.target.value)}>
              <option value="">{L('ui.vault.chooseAnItem')}</option>
              {[...new Set([...(item ? [item] : []), ...items])].map((title) => <option key={title} value={title}>{title}</option>)}
            </select>
          </Field>
        ) : (
          <Field label={L('ui.vault.value')} hint={k ? L('ui.vault.savedHintLeaveEmptyToKeep', { hint: k.hint }) : L('ui.vault.itStaysEncryptedInTheSystem')}>
            <input type="password" autoFocus={!!k} spellCheck={false} autoComplete="new-password" value={value} placeholder={k ? k.hint : L('ui.vault.pasteTheKey')} onChange={(e) => setValue(e.target.value)} />
          </Field>
        )}
        <Field label={L('ui.vault.agentsThatMayUseIt')} group hint={chosen.length ? undefined : L('ui.vault.noAgentsSelectedTheKeyRemains')}>
          <div className="vault-editor__agents">
            {agents.map((a) => (
              <label key={a.id} className={`chip ${chosen.includes(a.id) ? 'is-on' : ''}`}>
                <input type="checkbox" checked={chosen.includes(a.id)} onChange={() => toggle(a.id)} />
                <AgentAvatar agent={a} size={16} /> {a.name}
                {!a.computer && <span className="muted small"> · {L('ui.vault.noComputer')}</span>}
              </label>
            ))}
          </div>
        </Field>
        <label className="lrow">
          <span className="lrow__label">
            <span className="lrow__name">{L('ui.vault.askForApprovalEachUse')}</span>
            <span className="lrow__sub">{L('ui.vault.commandWaitsForApprovalAnd')}</span>
          </span>
          <Toggle on={approve} onChange={setApprove} label={L('ui.vault.askForApprovalEachUse')} />
        </label>
        <Field label={L('ui.vault.noteOptional')}>
          <input value={note} maxLength={300} placeholder={L('ui.vault.eGTheStoresProductionAccount')} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {error && <p className="note note--error">{error}</p>}
        <footer className="modal__foot">
          <span className="grow" />
          <button type="button" className="btn btn--ghost btn--sm" onClick={onClose}>
            {L('ui.vault.cancel')}
          </button>
          <button type="submit" className="btn btn--primary btn--sm" disabled={busy || !name.trim() || !!nameError || (source === 'proton' ? !item : !k && !value)}>
            {k ? L('ui.vault.save') : L('ui.vault.keepInTheVault')}
          </button>
        </footer>
      </form>
    </Modal>
  )
}

// An .env pasted here is read here: the core gets only the lines to save. Each new name goes in for no
// agent; a name already saved is left alone unless its box is checked.
function ImportEnv({ have, mine, onClose, onSaved }: { have: VaultKey[]; mine: boolean; onClose: () => void; onSaved: () => void }): ReactNode {
  const you = useStore((s) => s.you)
  const [text, setText] = useState('')
  const [replace, setReplace] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lines: EnvLine[] = useMemo(() => parseEnv(text), [text])
  const drawer = have.filter((k) => (mine ? k.owner === you : !k.owner))
  const exists = (n: string): boolean => drawer.some((k) => k.name === n)
  const good = lines.filter((l) => !l.error)
  const saving = good.filter((l) => !exists(l.name) || replace.includes(l.name))
  const save = (): void => {
    setBusy(true)
    setError('')
    importVaultKeys(
      saving.map((l) => ({ name: l.name, value: l.value })),
      replace,
      mine
    )
      .then(onSaved, (e: unknown) => setError(errorOf(e)))
      .finally(() => setBusy(false))
  }
  return (
    <Modal title={L('ui.vault.importEnv')} onClose={onClose}>
      <p className="small modal__lead">{L('ui.vault.pasteTheFileContentsEach')}</p>
      <textarea className="vault-import__text" rows={6} spellCheck={false} autoFocus value={text} placeholder={'STRIPE_KEY=sk_live_…\nDATABASE_URL=postgres://…'} onChange={(e) => setText(e.target.value)} />
      {lines.length > 0 && (
        <div className="table vault-import__lines">
          {lines.map((l) => (
            <div key={l.name} className="table__row">
              <code className="grow">{l.name}</code>
              {l.error ? (
                <span className="tag tag--danger" title={l.error}>
                  {L('ui.vault.skipped')}
                </span>
              ) : exists(l.name) ? (
                <label className="row small">
                  <input type="checkbox" checked={replace.includes(l.name)} onChange={(e) => setReplace((r) => (e.target.checked ? [...r, l.name] : r.filter((x) => x !== l.name)))} />
                  {L('ui.vault.alreadySavedReplaceTheValue')}
                </label>
              ) : (
                <span className="tag tag--ok">{L('ui.vault.new')}</span>
              )}
            </div>
          ))}
        </div>
      )}
      {error && <p className="note note--error">{error}</p>}
      <footer className="modal__foot">
        <span className="grow" />
        <button className="btn btn--ghost btn--sm" onClick={onClose}>
          {L('ui.vault.cancel')}
        </button>
        <button className="btn btn--primary btn--sm" disabled={busy || !saving.length} onClick={save}>
          {saving.length === 1 ? L('ui.vault.keep1Key') : L('ui.vault.keepSavingcountKeys', { savingCount: saving.length })}
        </button>
      </footer>
    </Modal>
  )
}

// Sessões: the sites the agents' browsers are signed in to (browserSessions in the core), each to sign out of.
// Alone, one list. With several people an agent's browser has a profile per person and one for the team: mine,
// which only my own requests use, and the team's, which an admin reads and closes (anyone else, how many).
// "Sair" takes one site out of one profile; "Sair de todas" clears those profiles whole.
type Whose = 'only' | 'mine' | 'team'

function Sessions(): ReactNode {
  const [data, setData] = useState<BrowserSessions | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const rev = useStore((s) => s.browserSessionsRev)
  const asked = useRef(0)
  const load = (): void => {
    const n = ++asked.current // the latest answer is the one kept
    void browserSessions().then(
      (d) => n === asked.current && setData(d),
      (e: unknown) => n === asked.current && setError(errorOf(e))
    )
  }
  useEffect(load, [rev])
  // One at a time: every button waits while a sign-out runs, and the list is read again when it ends.
  const signOut = (p: { agentId?: string; site?: string; team?: boolean }): void => {
    if (busy) return
    setBusy(true)
    setError('')
    browserSignOut(p)
      .then(load, (e: unknown) => setError(errorOf(e)))
      .finally(() => setBusy(false))
  }
  const signOutAll = (whose: Whose): void =>
    void confirmDialog(
      whose === 'team'
        ? {
            title: L('ui.vault.signOutOfAllTheTeamsSessions'),
            body: L('ui.vault.thisClearsTheTeamsProfile'),
            confirm: L('ui.vault.signOutOfAll'),
            danger: true
          }
        : whose === 'mine'
          ? {
              title: L('ui.vault.signOutOfAllYourSessions'),
              body: L('ui.vault.thisClearsYourProfileInEach'),
              confirm: L('ui.vault.signOutOfAll'),
              danger: true
            }
          : {
              title: L('ui.vault.signOutOfAllSessions'),
              body: L('ui.vault.thisClearsEachAgentsBrowser'),
              confirm: L('ui.vault.signOutOfAll'),
              danger: true
            }
    ).then((ok) => {
      if (ok) signOut(whose === 'team' ? { team: true } : {})
    })

  if (!data) return error ? <p className="note note--error">{error}</p> : null
  // The core says which it is: with several people it sends the team's list, or how many there are.
  const several = data.team !== undefined || data.teamCount !== undefined
  const list = (items: BrowserSession[], whose: Whose): ReactNode =>
    items.length === 0 ? (
      <p className="muted small vault-sessions__none">
        {L('ui.vault.noSiteOpenYetItShowsHere')}
      </p>
    ) : (
      <div className="table vault-sessions">
        <div className="table__row vault-sessions__head" aria-hidden="true">
          <span className="vault-sessions__site">{L('ui.vault.site')}</span>
          <span className="vault-sessions__agent">{L('ui.vault.agent')}</span>
          <span className="vault-sessions__when">{sinceLabel(whose)}</span>
          <span className="vault-sessions__when">{L('ui.vault.lastUsed')}</span>
          <span className="vault-sessions__out" />
        </div>
        {items.map((x) => (
          <SessionRow key={`${x.agentId} ${x.site}`} session={x} since={sinceLabel(whose)} busy={busy} onSignOut={() => signOut({ agentId: x.agentId, site: x.site, ...(whose === 'team' ? { team: true } : {}) })} />
        ))}
      </div>
    )
  const all = (whose: Whose): ReactNode => (
    <button type="button" className="link link--quiet" disabled={busy} onClick={() => signOutAll(whose)}>
      {L('ui.vault.signOutOfAll')}
    </button>
  )
  const count = data.teamCount
  return (
    <>
      {error && <p className="note note--error">{error}</p>}
      {several ? (
        <>
          <section className="vault-drawer" aria-label={L('ui.vault.mySessions')}>
            <header className="vault-drawer__head">
              <h3>
                {L('ui.vault.mine')} <span className="muted vault-sessions__count">{data.mine.length}</span>
              </h3>
              <span className="muted small">{L('ui.vault.sitesYouSignedInToThrough')}</span>
              {all('mine')}
            </header>
            {list(data.mine, 'mine')}
          </section>
          <section className="vault-drawer" aria-label={L('ui.vault.teamsSessions')}>
            <header className="vault-drawer__head">
              <h3>
                {L('ui.vault.teams')} <span className="muted vault-sessions__count">{data.team ? data.team.length : (count?.sites ?? 0)}</span>
              </h3>
              <span className="muted small">{L('ui.vault.eachAgentsTeamProfileUsed')}</span>
              {data.team && all('team')}
            </header>
            {data.team ? list(data.team, 'team') : <p className="muted small vault-sessions__none">{teamCountLine(count?.sites ?? 0, count?.agents ?? 0)}</p>}
          </section>
        </>
      ) : (
        <section className="vault-drawer" aria-label={L('ui.vault.sessions')}>
          <header className="vault-drawer__head">
            <h3>
              {L('ui.vault.sessions')} <span className="muted vault-sessions__count">{data.mine.length}</span>
            </h3>
            <span className="muted small">{L('ui.vault.sitesWhereAnAgentsBrowser')}</span>
            {all('only')}
          </header>
          {list(data.mine, 'only')}
        </section>
      )}
      <p className="hint vault-sessions__foot">
        {L('ui.vault.signOutClosesTheAccountOn')}
      </p>
    </>
  )
}

// When that profile got in: mine says "Você entrou"; the team's was opened by whoever of the admins did.
const sinceLabel = (whose: Whose): string => (whose === 'team' ? L('ui.vault.opened') : L('ui.vault.youSignedIn'))

// What anyone who isn't an admin reads of the team's sessions: how many, never which.
const teamCountLine = (sites: number, agents: number): string =>
  sites === 0
    ? L('ui.vault.noSessionsOnTheTeamsAccount')
    : L('ui.vault.sitesSessionsOnTheTeamsAccount', { sites, agents })

function SessionRow({ session, since, busy, onSignOut }: { session: BrowserSession; since: string; busy: boolean; onSignOut: () => void }): ReactNode {
  const agent = useStore((s) => agentById(s, session.agentId))
  const name = agent?.name ?? L('ui.vault.removedAgent')
  return (
    <div className="table__row">
      <span className="vault-sessions__site">{session.site}</span>
      <span className="vault-sessions__agent">
        {agent && <AgentAvatar agent={agent} size={18} />}
        {/* The avatar already says the name to a screen reader. */}
        <span className="truncate" aria-hidden={agent ? true : undefined}>
          {name}
        </span>
      </span>
      {/* The column's name comes with the value where the header is hidden (a narrow page). */}
      <span className="vault-sessions__when small" title={when(session.since)}>
        <span className="vault-sessions__label">{since}: </span>
        {ago(session.since)}
      </span>
      <span className="vault-sessions__when small" title={when(session.used)}>
        <span className="vault-sessions__label">{L('ui.vault.lastUsed')}: </span>
        {ago(session.used)}
      </span>
      <span className="vault-sessions__out">
        <button type="button" className="btn btn--sm" disabled={busy} aria-label={L('ui.vault.signOutOfSiteInNameSBrowser', { site: session.site, name })} onClick={onSignOut}>
          {L('ui.vault.signOut')}
        </button>
      </span>
    </div>
  )
}

function UsesLog(): ReactNode {
  const [uses, setUses] = useState<VaultUse[] | null>(null)
  const s = useStore((st) => ({ agents: st.agents, people: st.people }))
  useEffect(() => void vaultUses().then(setUses, () => setUses([])), [])
  if (!uses) return null
  if (!uses.length) return <p className="muted">{L('ui.vault.noVaultItemsHaveBeenUsed')}</p>
  const via = { bash: L('ui.vault.command'), service: L('ui.vault.service'), connector: L('ui.vault.connector'), login: L('ui.vault.browserSignIn') }
  return (
    <div className="table vault-log">
      {uses.map((u) => {
        const agent = s.agents.find((a) => a.id === u.agentId)
        const person = personById(s, u.personId)
        return (
          <div key={u.id} className="table__row">
            <span className="muted small vault-log__at">{when(u.at)}</span>
            {u.via === 'login' ? <span>{host(u.name)}</span> : <code>{u.name}</code>}
            <span className="grow small">
              {agent ? agent.name : L('ui.vault.removedAgent')} · {via[u.via]}
              {person ? L('ui.vault.forName', { name: person.name }) : ''}
            </span>
            {u.conversationId && (
              <button className="link link--quiet small" onClick={() => navigate({ kind: 'conversation', id: u.conversationId!, ...(u.messageId ? { message: u.messageId } : {}) })}>
                {L('ui.vault.seeInTheConversation')}
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}

// On an agent's page: the keys of the Cofre it may use, each to give or take back (the person's own
// keys and, for an admin, the team's). The values stay in the Cofre.
export function AgentVaultKeys({ agentId, name }: { agentId: string; name: string }): ReactNode {
  const [keys, setKeys] = useState<VaultKey[] | null>(null)
  const [error, setError] = useState('')
  const admin = useStore(amAdmin)
  const you = useStore((s) => s.you)
  useEffect(() => void vaultKeys().then(setKeys, () => setKeys([])), [agentId])
  if (!keys) return null
  const mayChange = (k: VaultKey): boolean => (k.owner ? k.owner === you : admin)
  const flip = (k: VaultKey, on: boolean): void => {
    setError('')
    void setVaultKeyAgent(k.id, agentId, on).then(
      (next) => setKeys((ks) => ks?.map((x) => (x.id === next.id ? next : x)) ?? null),
      (e: unknown) => setError(errorOf(e))
    )
  }
  return (
    <div className="vault-agent">
      {keys.length === 0 ? (
        <p className="muted small">
          {L('ui.vault.noKeysInTheVaultYet')}{' '}
          <button type="button" className="link" onClick={() => navigate({ kind: 'vault' })}>
            {L('ui.vault.openTheVault')}
          </button>
        </p>
      ) : (
        <div className="vault-editor__agents">
          {keys.map((k) => {
            const on = k.agents.includes(agentId)
            return (
              <label key={k.id} className={`chip ${on ? 'is-on' : ''}`} title={k.owner ? L('ui.vault.yourKeyOnlyInWorkYouAskFor') : undefined}>
                <input type="checkbox" checked={on} disabled={!mayChange(k)} onChange={(e) => flip(k, e.target.checked)} />
                <code>{k.name}</code>
                {k.owner && <span className="muted small"> · {L('ui.vault.yours')}</span>}
                {k.approve && <span className="muted small"> · {L('ui.vault.asksApproval')}</span>}
              </label>
            )
          })}
        </div>
      )}
      {error && <p className="note note--error">{error}</p>}
      <p className="hint">{L('ui.vault.nameUsesThemByNameInACommand', { name })}</p>
    </div>
  )
}

// On an agent's page, by its browser: the Cofre's logins it may use, each to give or take back, and a
// new one saved straight for it.
export function AgentVaultLogins({ agentId, name }: { agentId: string; name: string }): ReactNode {
  const [logins, setLogins] = useState<VaultLogin[] | null>(null)
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')
  const admin = useStore(amAdmin)
  const team = useStore(teamMode)
  const you = useStore((s) => s.you)
  const load = (): void => void vaultLogins().then(setLogins, () => setLogins([]))
  useEffect(load, [agentId])
  if (!logins) return null
  const mayChange = (l: VaultLogin): boolean => (l.owner ? l.owner === you : admin)
  const flip = (l: VaultLogin, on: boolean): void => {
    setError('')
    void setVaultLoginAgent(l.id, agentId, on).then(load, (e: unknown) => setError(errorOf(e)))
  }
  return (
    <div className="vault-agent">
      {logins.length > 0 && (
        <div className="vault-editor__agents">
          {logins.map((l) => {
            const on = l.agents.includes(agentId)
            return (
              <label key={l.id} className={`chip ${on ? 'is-on' : ''}`} title={l.owner ? L('ui.vault.yourLoginOnlyInWorkYouAsk') : undefined}>
                <input type="checkbox" checked={on} disabled={!mayChange(l)} onChange={(e) => flip(l, e.target.checked)} />
                {host(l.origin)}
                <span className="muted small"> · {l.username}</span>
                {l.owner && <span className="muted small"> · {L('ui.vault.yours2')}</span>}
              </label>
            )
          })}
        </div>
      )}
      <button type="button" className="link link--quiet" onClick={() => setAdding(true)}>
        {L('ui.vault.saveALogin')}
      </button>
      {error && <p className="note note--error">{error}</p>}
      <p className="hint">{L('ui.vault.nameSignsInToTheseSitesOn', { name })}</p>
      {adding && <LoginEditor mine={team && !admin} agentId={agentId} onClose={() => setAdding(false)} onSaved={() => (setAdding(false), load())} />}
    </div>
  )
}

// The card request_key leaves in the chat: anyone in the conversation pastes the key (or the site's login)
// there, into the Cofre, without it passing through the agent or the chat; or gives one already saved
// (the team's: an admin). Pasted, it's the person's own unless an admin keeps it for the team.
export function KeyRequestCard({ approval, compact }: { approval: Approval; compact?: boolean }): ReactNode {
  const agent = useStore((s) => agentById(s, approval.agentId))
  const admin = useStore(amAdmin)
  const team = useStore(teamMode)
  const you = useStore((s) => s.you)
  const mayRefuse = useStore((s) => canDecide(s, approval))
  const requester = useStore((s) => (approval.requestedBy ? personName(s, approval.requestedBy) : ''))
  const decidedBy = useStore((s) => (approval.decidedBy ? personName(s, approval.decidedBy) : ''))
  const keyName = typeof approval.args['name'] === 'string' ? approval.args['name'] : undefined
  const site = typeof approval.args['site'] === 'string' ? approval.args['site'] : ''
  const [saved, setSaved] = useState<{ id: string; owner?: string; label: string }[]>([])
  const [value, setValue] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [forTeam, setForTeam] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = approval.state === 'pending'
  useEffect(() => {
    if (!pending) return
    if (keyName) void vaultKeys().then((ks) => setSaved(ks.filter((k) => k.name === keyName && !k.agents.includes(approval.agentId)).map((k) => ({ id: k.id, ...(k.owner ? { owner: k.owner } : {}), label: k.hint }))), () => {})
    else void vaultLogins().then((ls) => setSaved(ls.filter((l) => l.origin === site && !l.agents.includes(approval.agentId)).map((l) => ({ id: l.id, ...(l.owner ? { owner: l.owner } : {}), label: l.username }))), () => {})
  }, [pending, keyName, site, approval.agentId])
  const send = (answer: Omit<KeyRequestAnswer, 'id'>): void => {
    setBusy(true)
    setError('')
    answerKeyRequest({ id: approval.id, ...answer })
      .catch((e: unknown) => setError(errorOf(e)))
      .finally(() => setBusy(false))
  }
  const who = agent?.name ?? L('ui.vault.agent2')
  const ready = keyName ? !!value.trim() : !!username.trim() && !!password
  const ownWords = !team ? '' : admin && forTeam ? L('ui.vault.savedWithTheTeamsItems') : approval.requestedBy && approval.requestedBy !== you ? L('ui.vault.savedWithYourItemsWhoCan', { who, requester }) : L('ui.vault.savedWithYourItemsWhoCan2', { who })
  return (
    <div className={`approval approval--${approval.state} key-request ${compact ? 'approval--compact' : ''}`}>
      <div className="approval__head">
        <span className="approval__badge">
          <Icon name={keyName ? 'key' : 'lock'} size={13} />
          {pending ? L('ui.vault.waitingForAKey') : approval.state === 'approved' ? L('ui.vault.inTheVault') : approval.state === 'refused' ? L('ui.vault.refused') : L('ui.vault.expired')}
        </span>
      </div>
      <div className="approval__title">
        {who} {L('ui.vault.asksFor')} {keyName ? <>{L('ui.vault.key')} <code>{keyName}</code></> : <>{L('ui.vault.loginFor')} <strong>{host(site)}</strong></>}
      </div>
      {approval.why && <p className="approval__why">{approval.why}</p>}
      {pending ? (
        <>
          {saved.map((k) =>
            (k.owner ? k.owner === you : admin) ? (
              <div key={k.id} className="row key-request__saved">
                <span className="grow small">
                  {k.owner ? L('ui.vault.youAlreadyHaveOneInTheVault') : L('ui.vault.teamItemIsAlreadyInTheVault')} <span className="muted">({k.label})</span>
                </span>
                <button className="btn btn--sm" disabled={busy} onClick={() => send({ existing: k.id })}>
                  {L('ui.vault.giveItToWho', { who })}
                </button>
              </div>
            ) : (
              <p key={k.id} className="muted small">
                {L('ui.vault.teamItemIsAlreadyInTheVault2')}
              </p>
            )
          )}
          <form
            className="key-request__form"
            onSubmit={(e) => {
              e.preventDefault()
              if (!busy && ready) send(keyName ? { value, ...(forTeam ? { team: true } : {}) } : { username, password, ...(forTeam ? { team: true } : {}) })
            }}
          >
            {keyName ? (
              <input type="password" aria-label={L('ui.vault.valueOfNome', { keyName })} spellCheck={false} autoComplete="new-password" placeholder={L('ui.vault.pasteTheKeyOrOp')} value={value} onChange={(e) => setValue(e.target.value)} />
            ) : (
              <>
                <input aria-label={L('ui.vault.usernameOrEmail')} spellCheck={false} autoComplete="off" placeholder={L('ui.vault.usernameOrEmail')} value={username} onChange={(e) => setUsername(e.target.value)} />
                <input type="password" aria-label={L('ui.vault.password')} autoComplete="new-password" placeholder={L('ui.vault.passwordOrOp2')} value={password} onChange={(e) => setPassword(e.target.value)} />
              </>
            )}
            {team && admin && (
              <label className="row small">
                <input type="checkbox" checked={forTeam} onChange={(e) => setForTeam(e.target.checked)} /> {L('ui.vault.keepItForTheTeam')}
              </label>
            )}
            <div className="row approval__buttons">
              <button type="submit" className="btn btn--primary btn--sm" disabled={busy || !ready}>
                {L('ui.vault.saveInTheVaultAndAssign')}
              </button>
              {mayRefuse && (
                <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => decideApproval(approval.id, 'refused')}>
                  {L('ui.vault.refuse')}
                </button>
              )}
            </div>
          </form>
          <p className="approval__bound">
            {L('ui.vault.savedDirectlyInTheVaultEncrypted', { who })} {ownWords}
          </p>
          {error && <p className="note note--error">{error}</p>}
        </>
      ) : (
        <div className="approval__decided">
          {approval.state === 'expired' ? L('ui.vault.expiredWithoutAnAnswer') : approval.state === 'approved' ? L('ui.vault.keptByDecidedby', { decidedBy }) : L('ui.vault.refusedByDecidedby', { decidedBy })}
          {approval.outcome ? ` · ${approval.outcome}` : ''}
        </div>
      )}
    </div>
  )
}
