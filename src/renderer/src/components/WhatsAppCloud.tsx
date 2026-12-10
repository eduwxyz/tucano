// A number on Meta's official API, on its screen: its connection (the keys Meta accepted), where Meta
// sends what arrives (the webhook, told to Meta by itself or pasted by hand), and its approved templates,
// a list made to hold many: each one a single line, its whole text on a click.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import type { WhatsAppNumber, WhatsAppTemplate } from '../../../shared/whatsapp'
import { call } from '../rpc'
import { toast } from '../store'
import { Card } from './Pages'
import { errText, phoneText, StatusTag } from './WhatsAppParts'
import { Icon } from './ui'

function CopyField({ label, value, secret }: { label: string; value: string; secret?: boolean }): ReactNode {
  const [copied, setCopied] = useState(false)
  const copy = (): void =>
    void navigator.clipboard.writeText(value).then(
      () => (setCopied(true), setTimeout(() => setCopied(false), 1600)),
      () => toast(L('ui.whatsAppCloud.iCouldntCopySelectTheText'))
    )
  return (
    <label className="field">
      <span className="field__label">{label}</span>
      <div className="row">
        <input className="grow mono" readOnly type={secret ? 'password' : 'text'} value={value} onFocus={(e) => e.target.select()} />
        <button type="button" className="btn btn--sm" onClick={copy}>
          <Icon name={copied ? 'check' : 'copy'} size={14} /> {copied ? L('ui.whatsAppCloud.copied') : L('ui.whatsAppCloud.copy')}
        </button>
      </div>
    </label>
  )
}

export function CloudCard({ n, busy, onCheck, onSubscribe }: { n: WhatsAppNumber; busy: string; onCheck: () => void; onSubscribe: () => void }): ReactNode {
  const c = n.cloud
  const hook = c?.webhook
  const working = busy === 'connect' || busy === 'subscribe'
  return (
    <Card title={L('ui.whatsAppCloud.connectionToMeta')}>
      <div className="row wa-wrap wa-conn">
        <StatusTag n={n} />
        <span className="tag">{L('ui.whatsAppCloud.officialApi')}</span>
        {n.phone && <span className="num mono muted small">{phoneText(n.phone)}</span>}
        {c?.verifiedName && <span className="muted small">{c.verifiedName}</span>}
        <span className="grow" />
        <button className="btn btn--sm" disabled={working} onClick={onCheck}>
          {busy === 'connect' ? L('ui.whatsAppCloud.checking') : L('ui.whatsAppCloud.checkAgain')}
        </button>
      </div>
      {n.error ? <p className="note note--error">{n.error}</p> : <p className="muted small wa-conn__text">{L('ui.whatsAppCloud.keysWorkTheAllowedAgents')}</p>}
      {c && <p className="muted small mono wa-conn__text">Phone number ID {c.phoneId} · WABA {c.wabaId}</p>}

      <div className="wa-hook">
        <div className="row wa-wrap">
          <strong className="grow">{L('ui.whatsAppCloud.webhookWhatArrives')}</strong>
          {hook?.state === 'ok' ? (
            <span className="tag tag--ok">{L('ui.whatsAppCloud.metaTold')}</span>
          ) : hook?.state === 'manual' ? (
            <span className="tag tag--warn">{L('ui.whatsAppCloud.oneStepLeft')}</span>
          ) : (
            <span className="tag">{L('ui.whatsAppCloud.notYet')}</span>
          )}
          {hook?.via === 'relay' && <span className={`tag ${hook.online ? 'tag--ok' : 'tag--warn'}`}>{hook.online ? L('ui.whatsAppCloud.tucanoShOn') : L('ui.whatsAppCloud.tucanoShOff')}</span>}
          <button className="btn btn--sm btn--ghost" disabled={working} onClick={onSubscribe}>
            {busy === 'subscribe' ? L('ui.whatsAppCloud.tellingMeta') : L('ui.whatsAppCloud.tellMetaAgain')}
          </button>
        </div>
        {hook?.state === 'ok' && (
          <p className="muted small">
            {hook.via === 'relay'
              ? L('ui.whatsAppCloud.messagesArriveThroughTucano')
              : L('ui.whatsAppCloud.messagesArriveStraightAt')}
          </p>
        )}
        {hook?.state !== 'ok' && (
          <>
            {hook?.error && <p className="note note--error">{hook.error}</p>}
            <ol className="small steps-list">
              <li>{L('ui.whatsAppCloud.inTheAppsPanelAtMetaOpen')}</li>
              <li>{L('ui.whatsAppCloud.pasteTheAddressAndTheVerify')}</li>
              <li>{L('ui.whatsAppCloud.underWebhookFieldsSubscribe')}</li>
            </ol>
            {hook?.url ? <CopyField label={L('ui.whatsAppCloud.addressCallbackUrl')} value={hook.url} /> : <p className="muted small">{L('ui.whatsAppCloud.noAddressYetTryTellingMeta')}</p>}
            {hook?.verifyToken && <CopyField label={L('ui.whatsAppCloud.verifyToken')} value={hook.verifyToken} secret />}
          </>
        )}
      </div>
      <Templates numberId={n.id} />
    </Card>
  )
}

const SEARCH_FROM = 6 // fewer than this fit in a glance: no search field
const fold = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const keyOf = (t: WhatsAppTemplate): string => `${t.name}/${t.language}`

function Templates({ numberId }: { numberId: string }): ReactNode {
  const [templates, setTemplates] = useState<WhatsAppTemplate[] | null>(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState('')
  const seq = useRef(0)
  const load = async (fresh = false): Promise<void> => {
    const mine = ++seq.current
    setError('')
    try {
      const list = await call('whatsappTemplates', { id: numberId, ...(fresh ? { fresh: true } : {}) })
      if (mine === seq.current) setTemplates(list)
    } catch (e) {
      if (mine === seq.current) setError(errText(e))
    }
  }
  useEffect(() => {
    void load()
  }, [numberId])

  const all = templates ?? []
  const needle = fold(q.trim())
  const shown = needle ? all.filter((t) => fold(`${t.name} ${t.body}`).includes(needle)) : all
  return (
    <div className="wa-templates">
      <div className="wa-templates__head">
        <div className="grow">
          <strong>
            {L('ui.whatsAppCloud.approvedTemplates')}
            {all.length > 0 && <span className="tag wa-templates__count">{all.length}</span>}
          </strong>
          <p className="muted small">{L('ui.whatsAppCloud.withThemAnAgentOpensAConversation')}</p>
        </div>
        {all.length >= SEARCH_FROM && (
          <input className="wa-templates__search" type="search" value={q} placeholder={L('ui.whatsAppCloud.searchATemplate')} aria-label={L('ui.whatsAppCloud.searchATemplate')} onChange={(e) => setQ(e.target.value)} />
        )}
        <button className="icon-btn icon-btn--sm" title={L('ui.whatsAppCloud.fetchFromMetaAgain')} aria-label={L('ui.whatsAppCloud.fetchFromMetaAgain')} onClick={() => void load(true)}>
          <Icon name="retry" size={14} />
        </button>
      </div>
      {error ? (
        <div className="note note--error">
          <p>{error}</p>
          <button className="btn btn--sm" onClick={() => void load(true)}>{L('ui.whatsAppCloud.tryAgain')}</button>
        </div>
      ) : templates === null ? (
        <p className="muted small"><span className="spinner wa-inline-spinner" />{L('ui.whatsAppCloud.fetchingFromMeta')}</p>
      ) : all.length === 0 ? (
        <p className="muted small">{L('ui.whatsAppCloud.noApprovedTemplateYetCreate')}</p>
      ) : shown.length === 0 ? (
        <p className="muted small">{L('ui.whatsAppCloud.noTemplateWithQ', { q: q.trim() })}</p>
      ) : (
        <div className="table wa-templates__list">
          {shown.map((t) => {
            const key = keyOf(t)
            const on = open === key
            return (
              <div className={`wa-template ${on ? 'is-open' : ''}`} key={key}>
                <button type="button" className="wa-template__row" aria-expanded={on} onClick={() => setOpen(on ? '' : key)}>
                  <Icon name="chevron" size={14} />
                  <strong className="mono wa-template__name">{t.name}</strong>
                  <span className="muted small wa-template__preview">{on ? '' : t.body.replace(/\s+/g, ' ').trim()}</span>
                  <span className="tag">{t.language}</span>
                  {t.variables.length > 0 && <span className="tag">{L('ui.whatsAppCloud.variablescountVar', { variablesCount: t.variables.length })}</span>}
                </button>
                {on && <div className="small wa-template__body">{t.body || L('ui.whatsAppCloud.thisTemplateHasNoText')}</div>}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
