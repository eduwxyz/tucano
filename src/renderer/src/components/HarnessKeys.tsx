// Configurações › Harnesses: the person's own harness (Claude Code, Codex, Cursor…) connected to this
// Tucano over MCP (src/core/mcp.ts). Each key acts as this person, up to its level; it's shown once.
// On the desktop, one click writes the connection into the harness's config (core/harness-connect.ts).
import { useEffect, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { CONNECTABLE, CONNECTABLE_LABEL, DEFAULT_HARNESS_LEVEL, harnessSnippets, HARNESS_LEVELS, MAX_HARNESS_NAME, type Connectable, type HarnessKey, type HarnessLevel, type McpInfo } from '../../../shared/harness-keys'
import { connectHarness, createHarnessKey, harnessKeys, mcpInfo, removeHarnessKey, toast } from '../store'
import { confirmDialog } from './Dialogs'
import { message } from './Invite'
import { Card, Field } from './Pages'
import { ago, Icon } from './ui'

export const levelLabel = (l: HarnessLevel): string => ({ read: L('ui.harnessKeys.read'), talk: L('ui.harnessKeys.talk'), configure: L('ui.harnessKeys.configure') })[l]
const levelHint = (l: HarnessLevel): string =>
  ({
    read: L('ui.harnessKeys.understandsTucanoAndSees'),
    talk: L('ui.harnessKeys.alsoSendsMessagesToTheAgents'),
    configure: L('ui.harnessKeys.alsoCreatesAndChangesAgents')
  })[l]

function Copy({ text, label }: { text: string; label: string }): ReactNode {
  const [copied, setCopied] = useState(false)
  const copy = (): void =>
    void navigator.clipboard.writeText(text).then(
      () => (setCopied(true), setTimeout(() => setCopied(false), 1600)),
      () => toast(L('ui.harnessKeys.couldntCopySelectTheText'))
    )
  return (
    <button className="btn btn--sm" onClick={copy} aria-label={label}>
      <Icon name={copied ? 'check' : 'copy'} size={14} /> {copied ? L('ui.harnessKeys.copied') : L('ui.harnessKeys.copy')}
    </button>
  )
}

// The address: the core's, or (a server with no public address set) the one this page came from.
const addressOf = (info: McpInfo | null): string | undefined => info?.url ?? (info && !info.local && typeof location !== 'undefined' && /^https?:$/.test(location.protocol) ? `${location.origin}/mcp` : undefined)

export function HarnessesPane(): ReactNode {
  const [info, setInfo] = useState<McpInfo | null>(null)
  const [keys, setKeys] = useState<HarnessKey[]>([])
  const reload = (): void => void harnessKeys().then(setKeys, () => {})
  useEffect(() => {
    void mcpInfo().then(setInfo, () => setInfo({ local: false }))
    reload()
  }, [])
  const url = addressOf(info)
  return (
    <>
      <Card
        title="Harnesses"
        lead={L('ui.harnessKeys.connectYourHarnessClaude')}
      >
        {info?.error && <p className="field__error">{info.error}</p>}
        {url && (
          <div className="field">
            <span className="field__label">{L('ui.harnessKeys.mcpAddress')}</span>
            <div className="row">
              <input className="grow mono" readOnly value={url} onFocus={(e) => e.target.select()} aria-label={L('ui.harnessKeys.mcpAddress')} />
              <Copy text={url} label={L('ui.harnessKeys.copyTheAddress')} />
            </div>
            <span className="hint">
              {info?.local
                ? L('ui.harnessKeys.onlyProgramsOnThisComputer')
                : url.startsWith('https://')
                  ? L('ui.harnessKeys.anyHarnessWithAKeyCanReach')
                  : L('ui.harnessKeys.harnessesOnTheSameNetwork')}
            </span>
          </div>
        )}
        {info?.local && url && <OneClick onDone={reload} />}
      </Card>
      <NewKey url={url} onMade={reload} />
      {keys.length > 0 && <KeyList keys={keys} onChange={reload} />}
    </>
  )
}

// The desktop: the connection written into the harness's own config, with a key made for it.
function OneClick({ onDone }: { onDone: () => void }): ReactNode {
  const [busy, setBusy] = useState<Connectable | null>(null)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const go = async (h: Connectable, replace = false): Promise<void> => {
    setBusy(h)
    setNote(null)
    try {
      const r = await connectHarness(h, replace)
      if (r.exists && !replace) {
        const ok = await confirmDialog({
          title: L('ui.harnessKeys.replaceConnectablelabelSConnection', { connectableLabel: CONNECTABLE_LABEL[h] }),
          body: L('ui.harnessKeys.theresAlreadyAnEntryName', { name: r.name, where: r.where }),
          confirm: L('ui.harnessKeys.replace')
        })
        if (ok) return void (await go(h, true))
      } else if (r.done) setNote({ ok: true, text: L('ui.harnessKeys.doneConnectablelabelNowSees', { connectableLabel: CONNECTABLE_LABEL[h], where: r.where }) })
      else setNote({ ok: false, text: r.error ?? L('ui.harnessKeys.couldntWriteTheConfiguration') })
    } catch (e) {
      setNote({ ok: false, text: message(e) })
    } finally {
      setBusy(null)
      onDone()
    }
  }
  return (
    <div className="field">
      <span className="field__label">{L('ui.harnessKeys.connect')}</span>
      <div className="row row--wrap">
        {CONNECTABLE.map((h) => (
          <button key={h} className="btn btn--sm" disabled={!!busy} onClick={() => void go(h)}>
            {busy === h ? L('ui.harnessKeys.connecting') : CONNECTABLE_LABEL[h]}
          </button>
        ))}
      </div>
      {note ? <span className={note.ok ? 'hint' : 'field__error'}>{note.text}</span> : <span className="hint">{L('ui.harnessKeys.writesTheAddressAndANewKey')}</span>}
    </div>
  )
}

function NewKey({ url, onMade }: { url: string | undefined; onMade: () => void }): ReactNode {
  const [name, setName] = useState('')
  const [level, setLevel] = useState<HarnessLevel>(DEFAULT_HARNESS_LEVEL)
  const [error, setError] = useState('')
  const [made, setMade] = useState<{ key: string; name: string } | null>(null)
  const [tab, setTab] = useState(0)
  const make = (): void =>
    void createHarnessKey(name.trim(), level).then(
      (r) => (setMade({ key: r.key, name: r.harness.name }), setName(''), setError(''), onMade()),
      (e: unknown) => setError(message(e))
    )
  const snippets = made && url ? harnessSnippets(url, made.key) : []
  const shown = snippets[tab]
  return (
    <Card title={L('ui.harnessKeys.createAKey')} lead={L('ui.harnessKeys.oneKeyPerHarnessItActsAs')}>
      {!made && (
        <>
          <Field label={L('ui.harnessKeys.name')} hint={L('ui.harnessKeys.harnessAndWhereItRunsClaude')} error={error || null}>
            <input value={name} maxLength={MAX_HARNESS_NAME} placeholder={L('ui.harnessKeys.claudeCodeOnTheLaptop')} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && name.trim() && make()} />
          </Field>
          <Field label={L('ui.harnessKeys.whatItCanDo')} hint={levelHint(level)} group>
            <div className="segmented" role="radiogroup" aria-label={L('ui.harnessKeys.whatItCanDo')}>
              {[...HARNESS_LEVELS].reverse().map((l) => (
                <button key={l} type="button" role="radio" aria-checked={level === l} className={level === l ? 'is-active' : ''} onClick={() => setLevel(l)}>
                  {levelLabel(l)}
                </button>
              ))}
            </div>
          </Field>
          <div className="row">
            <button className="btn btn--primary btn--sm" disabled={!name.trim()} onClick={make}>
              {L('ui.harnessKeys.createKey')}
            </button>
          </div>
        </>
      )}
      {made && (
        <>
          <div className="field">
            <span className="field__label">{L('ui.harnessKeys.keyForName', { name: made.name })}</span>
            <div className="row">
              <input className="grow mono" readOnly value={made.key} onFocus={(e) => e.target.select()} aria-label={L('ui.harnessKeys.key')} />
              <Copy text={made.key} label={L('ui.harnessKeys.copyTheKey')} />
            </div>
            <span className="hint">{L('ui.harnessKeys.thisKeyIsShownOnlyOncePaste')}</span>
          </div>
          {shown && (
            <div className="field">
              <div className="segmented" role="tablist">
                {snippets.map((sn, i) => (
                  <button key={sn.id} type="button" role="tab" aria-selected={tab === i} className={tab === i ? 'is-active' : ''} onClick={() => setTab(i)}>
                    {sn.label}
                  </button>
                ))}
              </div>
              <span className="field__label">{shown.where === 'terminal' ? L('ui.harnessKeys.runInTheTerminal') : L('ui.harnessKeys.inWhere', { where: shown.where })}</span>
              <pre className="mono small harness-snippet">{shown.text}</pre>
              <div className="row">
                <Copy text={shown.text} label={L('ui.harnessKeys.copyTheConfiguration')} />
              </div>
            </div>
          )}
          <div className="row">
            <button className="btn btn--ghost btn--sm" onClick={() => (setMade(null), setTab(0))}>
              {L('ui.harnessKeys.done')}
            </button>
          </div>
        </>
      )}
    </Card>
  )
}

function KeyList({ keys, onChange }: { keys: HarnessKey[]; onChange: () => void }): ReactNode {
  const remove = (k: HarnessKey): void =>
    void confirmDialog({
      title: L('ui.harnessKeys.removeTheKeyName', { name: k.name }),
      body: L('ui.harnessKeys.harnessUsingThisKeyLoses'),
      confirm: L('ui.harnessKeys.remove'),
      danger: true
    }).then((ok) => ok && void removeHarnessKey(k.id).then(onChange, (e: unknown) => toast(message(e))))
  return (
    <Card title={L('ui.harnessKeys.yourKeys')}>
      <div className="table">
        {keys.map((k) => (
          <div key={k.id} className="table__row">
            <div className="grow person-row__who">
              <span>
                <strong>{k.name}</strong> <span className="tag">{levelLabel(k.level)}</span>
              </span>
              <span className="muted small">{[L('ui.harnessKeys.createdAgo', { ago: ago(k.createdAt) }), k.seenAt ? L('ui.harnessKeys.usedAgo', { ago: ago(k.seenAt) }) : L('ui.harnessKeys.neverUsed')].join(' · ')}</span>
            </div>
            <button className="btn btn--ghost btn--sm" onClick={() => remove(k)}>
              {L('ui.harnessKeys.remove')}
            </button>
          </div>
        ))}
      </div>
    </Card>
  )
}
