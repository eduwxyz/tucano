// Settings › Computer, on both sides. On a server's page: this computer, lent and taken back right there, the others,
// and a link to open this Tucano on another computer. On the desktop app's own page: the Tucanos on servers, and what
// each one uses of this computer. One line per thing; what a line holds is on a page of its own.
import { useEffect, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { nodeOf } from '../../../shared/node-link'
import { pairProblem, type Lending, type LendingAsk } from '../../../shared/servers'
import { lentWords, PC } from '../lent'
import { amAdmin, removeConnector, shareComputer, toast, useStore } from '../store'
import { confirmDialog } from './Dialogs'
import { Block, Line } from './Lines'
import { lentComputers, Toggle } from './Pages'
import { OpenInAppButton, usePairCode } from './People'
import { lendTo, lendInternet, shortPath, useNodeInfo, useServers, type Server } from './Servers'
import { Faces } from './TeamRules'
import { AgentAvatar, Icon } from './ui'

// This computer's own page, whether or not the server has it on its list yet.
export const HERE = `${PC}here`
export const SRV = 'srv:' // …and, on the desktop, one server's

const Pill = ({ children, disabled, onClick }: { children: ReactNode; disabled?: boolean; onClick: () => void }): ReactNode => (
  <button type="button" className="cx-pill" disabled={disabled} onClick={onClick}>{children}</button>
)

// ---------- on a server's page ----------

// This computer as the desktop app says it is, live; null in a browser, or in an app from before it could be lent here.
function useLending(): Lending | null {
  const api = window.tucano.lending
  const [now, setNow] = useState<Lending | null>(null)
  useEffect(() => {
    if (!api) return
    let alive = true
    const load = (): void => void api.get().then((l) => alive && setNow(l), () => {})
    load()
    const off = api.onChanged(load)
    return () => {
      alive = false
      off()
    }
  }, [api])
  return now
}

// Asks the app, which asks the person. True when it was done.
async function ask(what: LendingAsk): Promise<boolean> {
  const r = await window.tucano.lending!.ask(what).catch(() => ({ done: false, error: undefined }))
  if (r.error) toast(r.error)
  return r.done
}

type Mine = ReturnType<typeof lentComputers>[number]
const uses = (a: { grants: Record<string, unknown> }, id: string): boolean => (a.grants[id] ?? 'none') !== 'none'
const useTeam = () => useStore((s) => s.agents.filter((a) => !a.archived && a.kind !== 'tuca'))
const deviceOf = (c: Mine): string | undefined => nodeOf(c.url)?.device
const names = (l: { name: string }[]): string => new Intl.ListFormat(L('ui.servers.enUs')).format(l.map((x) => x.name))

export function Computers({ open }: { open: (sub: string) => void }): ReactNode {
  const lent = useStore(lentComputers)
  const agents = useTeam()
  const admin = useStore(amAdmin)
  const here = useLending()
  const old = window.tucano.openLending // an app that lends only from its own page
  const mine = here && lent.find((c) => c.mine && !!here.device && deviceOf(c) === here.device)
  const others = lent.filter((c) => c.id !== mine?.id)
  // Of mine, off and with no one on them: most are this same computer from before it was set up again.
  const left = admin ? others.filter((c) => c.mine && c.status !== 'connected' && !agents.some((a) => uses(a, c.id))) : []
  const row = (c: Mine, to?: string): ReactNode => {
    const who = agents.filter((a) => uses(a, c.id))
    const about = [c.mine ? '' : L('ui.pages.lentByOwnername', { ownerName: c.ownerName }), lentWords(c)].filter(Boolean).join(' · ')
    const right = who.length ? <Faces agents={who} /> : <span className="set-none-yet">{L('ui.set.noOneUses')}</span>
    return <Line key={c.id} icon="laptop" name={c.name} about={about} {...(to ? { open: () => open(to) } : {})}>{right}</Line>
  }
  const clear = (): void =>
    void confirmDialog({ title: L('ui.computers.clearTitle', { n: left.length }), body: L('ui.computers.clearBody'), confirm: L('ui.computers.clear'), danger: true }).then((ok) => {
      if (ok) for (const c of left) removeConnector(c.id)
    })
  return (
    <>
      {here && (
        <Block title={L('ui.servers.thisComputer')}>
          {here.on ? (
            mine ? row(mine, HERE) : <Line icon="laptop" name={here.name} about={L('ui.servers.link.connecting')} open={() => open(HERE)} />
          ) : (
            <Line icon="laptop" name={here.name} about={L('ui.computers.agentsDontUseIt')}>
              <Pill onClick={() => void ask({ do: 'lend' }).then((done) => done && open(HERE))}>{L('ui.set.lend')}</Pill>
            </Line>
          )}
        </Block>
      )}
      <Block title={here ? L('ui.computers.others') : undefined}>
        <Line icon="server" name={L('ui.set.tucanosServer')} about={`${location.host} · ${L('ui.pages.alwaysOn')}`} />
        {others.filter((c) => !left.includes(c)).map((c) => row(c, c.mine ? `${PC}${c.id}` : undefined))}
        {left.length > 0 && (
          <Line icon="archive" name={L('ui.computers.oldOnes', { n: left.length })} about={L('ui.computers.oldOnesAbout')}>
            <Pill onClick={clear}>{L('ui.computers.clear')}</Pill>
          </Line>
        )}
        {!here && (
          <Line icon="plus" name={lent.some((c) => c.mine) ? L('ui.set.lendAnother') : L('ui.set.lendYours')} about={old ? L('ui.set.lendHere') : L('ui.set.lendFromTheApp')}>
            {old ? <Pill onClick={() => old()}>{L('ui.set.lend')}</Pill> : <OpenInAppButton />}
          </Line>
        )}
      </Block>
      <Block>
        <Line icon="link" name={L('ui.computers.elsewhere')} about={L('ui.computers.elsewhereAbout')} open={() => open('elsewhere')} />
      </Block>
    </>
  )
}

// One computer I lent: which agents use it and, when it is the one the person is at, what of it they reach.
export function LentComputer({ id, onGone }: { id: string; onGone: () => void }): ReactNode {
  const lent = useStore(lentComputers)
  const agents = useTeam()
  const admin = useStore(amAdmin)
  const lending = useLending()
  const mine = lent.filter((c) => c.mine)
  const own = lending?.device ? mine.find((c) => deviceOf(c) === lending.device) : undefined
  const c = `${PC}${id}` === HERE ? own : mine.find((x) => x.id === id)
  const here = lending && (`${PC}${id}` === HERE || (!!c && c.id === own?.id)) ? lending : null
  if (here && !here.on && !c) return null
  const on = c ? agents.filter((a) => uses(a, c.id)) : []
  const live = c?.status === 'connected'
  const set = (ids: string[]): void => shareComputer(c!.id, ids)
  // The same computer from before it was set up again, still with its agents: moved over in one click.
  const before = !c || !live ? undefined : mine.find((x) => x.id !== c.id && x.name === c.name && x.status !== 'connected' && agents.some((a) => uses(a, x.id)))
  const were = before ? agents.filter((a) => uses(a, before.id)) : []
  const take = (): void => {
    set([...new Set([...on, ...were].map((a) => a.id))])
    if (admin) removeConnector(before!.id)
    else shareComputer(before!.id, [])
  }
  const forget = (): void =>
    void confirmDialog({ title: L('ui.set.takeOffTitle', { name: c!.name }), body: L('ui.set.takeOffBody'), confirm: L('ui.set.takeOff'), danger: true }).then((ok) => {
      if (ok) (removeConnector(c!.id), onGone())
    })
  return (
    <>
      <p className={`set-lead ${live ? 'is-ok' : ''}`}>{here?.error ?? (c && (live || !here?.on) ? lentWords(c) : L('ui.servers.link.connecting'))}</p>
      {c && (
        <Block title={L('ui.set.whoUsesIt')} foot={L('ui.computers.howTheyUseIt')}>
          {before && (
            <Line icon="users" name={L('ui.computers.sameAsBefore')} about={names(were)}>
              <Pill onClick={take}>{L('ui.computers.useThem')}</Pill>
            </Line>
          )}
          {agents.map((a) => (
            <Line key={a.id} mark={<AgentAvatar agent={a} size={30} still />} name={a.name} about={a.role}>
              <Toggle on={on.includes(a)} label={L('ui.pages.nameUsesTheComputer', { name: a.name })} onChange={(v) => set(v ? [...on.map((x) => x.id), a.id] : on.filter((x) => x !== a).map((x) => x.id))} />
            </Line>
          ))}
        </Block>
      )}
      {here?.on && (
        <Block title={L('ui.set.whatTheyReach')}>
          {here.folders.map((f) => (
            <Line key={f} icon="folder" name={shortPath(f)}>
              <button type="button" className="icon-btn icon-btn--sm" title={L('ui.servers.stopLending')} aria-label={L('ui.servers.stopLendingShortpath', { shortPath: shortPath(f) })} onClick={() => void ask({ do: 'remove-folder', path: f })}>
                <Icon name="x" size={14} />
              </button>
            </Line>
          ))}
          <Line icon="plus" name={here.folders.length ? L('ui.servers.anotherFolder') : L('ui.computers.aFolder')} about={here.folders.length ? undefined : L('ui.computers.aFolderAbout')}>
            <Pill onClick={() => void ask({ do: 'add-folder' })}>{L('ui.computers.choose')}</Pill>
          </Line>
          <Line icon="globe" name={L('ui.computers.internet')} about={L('ui.computers.internetAbout')}>
            <Toggle on={here.net} label={L('ui.computers.internet')} onChange={(v) => void ask({ do: v ? 'net-on' : 'net-off' })} />
          </Line>
        </Block>
      )}
      {here?.on ? (
        <Block>
          <Line name={L('ui.computers.stop')} about={L('ui.computers.stopAbout')} danger open={() => void ask({ do: 'stop' }).then((done) => done && onGone())} />
        </Block>
      ) : (
        admin && c && !live && (
          <Block>
            <Line name={L('ui.set.takeOff')} about={L('ui.set.takeOffAbout')} danger open={forget} />
          </Block>
        )
      )}
    </>
  )
}

// This Tucano on another computer: one link, good once, that signs in as me there. It works in a browser and pasted
// in the app.
export function Elsewhere(): ReactNode {
  const { code, left, used, make, error } = usePairCode()
  const [copied, setCopied] = useState(false)
  useEffect(() => void make(), [])
  const copy = (): void =>
    void navigator.clipboard.writeText(code!.browser).then(
      () => (setCopied(true), setTimeout(() => setCopied(false), 1600)),
      () => toast(L('ui.people.iCouldntCopy'))
    )
  if (used) return <p className="set-lead is-ok">{L('ui.computers.cameIn')}</p>
  return (
    <>
      <p className="set-lead">{L('ui.computers.elsewhereLead')}</p>
      {code && left > 0 && (
        <Block foot={L('ui.computers.elsewhereFoot', { left: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` })}>
          <div className="set-line set-link">
            <code>{code.browser}</code>
            <button type="button" className="btn btn--primary btn--sm" onClick={copy}>
              <Icon name={copied ? 'check' : 'copy'} size={14} /> {copied ? L('ui.people.copied') : L('ui.computers.copyLink')}
            </button>
          </div>
        </Block>
      )}
      {code && left === 0 && (
        <Block>
          <Line name={L('ui.computers.expired')}><Pill onClick={() => void make()}>{L('ui.people.makeAnother')}</Pill></Line>
        </Block>
      )}
      {error && <p className="note note--error">{error}</p>}
    </>
  )
}

// ---------- on the desktop app's own page ----------

const called = (s: Server): string => s.label ?? s.name

export function ServersList({ open }: { open: (sub: string) => void }): ReactNode {
  const list = useServers()
  return (
    <Block title={L('ui.computers.onAServer')}>
      {list.map((s) => (
        <Line key={s.id} icon="server" name={called(s)} about={[s.label ? s.name : '', s.node ? L('ui.computers.usesThisComputer') : ''].filter(Boolean).join(' · ') || undefined} open={() => open(`${SRV}${s.id}`)} />
      ))}
      <Line icon="plus" name={L('ui.computers.enter')} about={L('ui.computers.enterAbout')} open={() => open('enter')} />
    </Block>
  )
}

export function serverTitle(list: Server[], id: string): string {
  const s = list.find((x) => x.id === id)
  return s ? called(s) : ''
}

// One server: opening it, and what it may use of this computer.
export function ServerPage({ id, open, onGone }: { id: string; open: (sub: string) => void; onGone: () => void }): ReactNode {
  const api = window.tucano.servers!
  const s = useServers().find((x) => x.id === id)
  const node = useNodeInfo()
  const main = useStore((st) => st.defaultWorkspace)
  const [error, setError] = useState('')
  if (!s) return null
  const line = s.node ? node?.links.find((l) => l.serverId === id) : undefined
  const connected = line?.state === 'connected'
  const net = s.net ? node?.nets?.find((n) => n.status.serverId === id) : undefined
  const sites = net?.pages ?? []
  // What went through this internet stays in sight: how much, and the last sites.
  const netAbout = net?.status.error ?? (sites.length ? L('ui.servers.net.used', { mb: (net!.bytes / 1e6).toFixed(net!.bytes < 1e7 ? 1 : 0), sites: sites.join(', ') }) : L('ui.computers.internetAbout'))
  const state = !s.node ? L('ui.computers.agentsDontUseIt') : (line?.error ?? (connected ? L('ui.lent.connectedNow') : L('ui.servers.link.connecting')))
  const forget = (): void =>
    void confirmDialog({ title: L('ui.servers.forgetTheTucanoAtName', { name: s.name }), body: L('ui.servers.removeAccessFromThisComputer'), confirm: L('ui.servers.forget'), danger: true }).then(async (ok) => {
      if (ok && (await api.forget(id))) onGone()
    })
  return (
    <>
      <p className="set-lead">{s.name}</p>
      <Block>
        <Line icon="server" name={L('ui.computers.openIt')} about={L('ui.computers.openItAbout')}>
          <Pill onClick={() => api.open(id)}>{L('ui.servers.open')}</Pill>
        </Line>
      </Block>
      <Block title={L('ui.servers.thisComputer')} foot={s.node && !main ? L('ui.servers.mainWorkspaceSharesThisComputer') : undefined}>
        <Line icon="laptop" name={L('ui.computers.itsAgentsUseThis')} about={state}>
          <Toggle on={s.node} label={L('ui.servers.letNameUseThisComputer', { name: s.name })} onChange={(on) => void lendTo(s, on, main && !node?.folders.length).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))} />
        </Line>
        {s.node && main && api.openAgents && (
          <Line icon="users" name={L('ui.set.whoUsesIt')} about={L('ui.computers.youPickThere')}>
            <Pill disabled={!connected} onClick={() => api.openAgents!(id)}>{L('ui.computers.choose')}</Pill>
          </Line>
        )}
        {s.node && main && <Line icon="folder" name={L('ui.computers.foldersAppsHistory')} about={node?.folders.length ? node.folders.map(shortPath).join(', ') : L('ui.computers.noFolderYet')} open={() => open('lent')} />}
        {api.setNet && (
          <Line icon="globe" name={L('ui.computers.internet')} about={netAbout}>
            <Toggle on={!!s.net} label={L('ui.servers.net.title')} onChange={(on) => void lendInternet(s, on)} />
          </Line>
        )}
      </Block>
      {error && <p className="note note--error">{error}</p>}
      <Block>
        <Line name={L('ui.computers.forget')} about={L('ui.servers.removeAccessFromThisComputer')} danger open={forget} />
      </Block>
    </>
  )
}

// Another Tucano on this computer, with the link it gave (its Settings › Computer, "Open on another computer").
export function EnterServer({ onDone }: { onDone: () => void }): ReactNode {
  const [link, setLink] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const enter = async (): Promise<void> => {
    setError('')
    setBusy(true)
    const r = await window.tucano.servers!.pair(link).finally(() => setBusy(false))
    if (r === 'paired') return onDone()
    if (r === 'invalid' || r === 'used' || r === 'unreachable') {
      const p = pairProblem(r)
      setError(`${p.title}. ${p.detail}`)
    }
  }
  return (
    <>
      <p className="set-lead">{L('ui.computers.enterLead')}</p>
      <Block foot={L('ui.computers.enterFoot')}>
        <form
          className="set-line set-link"
          onSubmit={(e) => {
            e.preventDefault()
            if (link.trim() && !busy) void enter()
          }}
        >
          <input type="password" autoComplete="off" spellCheck={false} autoFocus aria-label={L('ui.computers.pasteTheLink')} placeholder={L('ui.computers.pasteTheLink')} value={link} onChange={(e) => (setLink(e.target.value), setError(''))} />
          <button className="btn btn--sm btn--primary" type="submit" disabled={!link.trim() || busy}>{L('ui.computers.enterNow')}</button>
        </form>
      </Block>
      {error && <p className="note note--error">{error}</p>}
    </>
  )
}
