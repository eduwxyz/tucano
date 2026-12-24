// Shown once to whoever had Tucano before it had looks: this Tucano, small, with its own channels and agents,
// and the eight looks beside it. A click tries one on, the whole app behind included, and only "keep" saves it.
// Then the way back to it in Settings, for whenever they want another.
import { useEffect, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { NEW_INSTALL_SKIN, type Skin } from '../../../shared/skins'
import { isTeam } from '../../../shared/types'
import { useOmarchy } from '../omarchy'
import { trySkin, useDark } from '../skin'
import { conversationTitle, isLeve, navigate, setTab, toast, updateSettings, useStore, type State } from '../store'
import { used } from '../usage'
import { Landscape } from './Landscape'
import { Modal } from './Modal'
import { SkinGrid, skinName } from './SkinPicker'
import { AgentAvatar, Icon, TucaMark } from './ui'

export const LOOKS_AFTER_MS = 900 // the app is seen as it was first, then the window
const LOOKS_RETRY_MS = 1_500
const OVERLAYS = '.modal, .lightbox, .search, .coach__card, [role="dialog"]'

// Whoever is in Completo with the introduction behind them, and was never shown the looks. A new install, and
// whoever joins a team now, starts knowing them (looksSeen, src/core/seed.ts and people.ts).
export const looksDue = (s: Pick<State, 'ready' | 'settings'>): boolean => s.ready && !isLeve(s) && s.settings.onboarding?.done !== false && !s.settings.looksSeen
export function useLooksDue(): boolean {
  const omarchy = useOmarchy() // following the desktop's own colors, there is no look to pick
  return useStore(looksDue) && !omarchy?.on
}

export function openAppearance(): void {
  setTab('settings', 'aparencia')
  navigate({ kind: 'settings' })
}

export function LooksWindow(): ReactNode {
  const due = useLooksDue()
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!due) return void setOpen(false)
    let timer: ReturnType<typeof setTimeout>
    const tryOpen = (): void => {
      if (document.querySelector(OVERLAYS)) timer = setTimeout(tryOpen, LOOKS_RETRY_MS)
      else setOpen(true)
    }
    timer = setTimeout(tryOpen, LOOKS_AFTER_MS)
    return () => clearTimeout(timer)
  }, [due])
  return due && open ? <Looks /> : null
}

function Looks(): ReactNode {
  const [skin, setSkin] = useState<Skin>(NEW_INSTALL_SKIN)
  const [kept, setKept] = useState(false)
  const dark = useDark()
  // The app wears the one being tried for as long as this window is open.
  useEffect(() => trySkin(skin), [skin])
  useEffect(() => () => trySkin(null), [])
  const seen = (): void => updateSettings({ looksSeen: true })
  const later = (): void => {
    used('look_later')
    seen()
    toast(L('ui.looks.theyAreInSettings'), { label: L('ui.looks.open'), run: openAppearance })
  }
  const keep = (): void => {
    used('look_keep')
    updateSettings({ skin })
    setKept(true)
  }
  const title = kept ? L('ui.looks.nameIsYourLook', { name: skinName(skin) }) : L('ui.looks.tucanoNowHasLooks')
  return (
    <Modal usage="looks" title={title} variant="form" className="looks" onClose={kept ? seen : later}>
      <Stage skin={skin} />
      {kept ? (
        <div className="looks__side looks__side--kept">
          <h2>{title}</h2>
          <p>{L('ui.looks.wantAnotherLater')}</p>
          <ol className="looks__way">
            <li>
              <span><Icon name="gear" size={19} /></span>
              <div>
                <strong>{L('ui.pages.settings')}</strong>
                <small>{L('ui.looks.theGearAtTheFoot')}</small>
              </div>
            </li>
            <li>
              <span><Icon name="user" size={19} /></span>
              <div>
                <strong>{L('ui.settingsStructure.you')}</strong>
                <small>{L('ui.looks.theFirstTab')}</small>
              </div>
            </li>
            <li>
              <span><Icon name="sun" size={19} /></span>
              <div>
                <strong>{L('ui.settingsStructure.appearance')}</strong>
                <small>{L('ui.looks.looksLightDarkAndTheSidebar')}</small>
              </div>
            </li>
          </ol>
          <footer className="looks__foot">
            <button className="btn" data-use="look_settings" onClick={() => (seen(), openAppearance())}>{L('ui.looks.openAppearance')}</button>
            <button className="btn btn--primary" autoFocus onClick={seen}>{L('ui.looks.done')}</button>
          </footer>
        </div>
      ) : (
        <div className="looks__side">
          <h2>{title}</h2>
          <p>{L('ui.looks.clickOneAndWatch')}</p>
          <SkinGrid value={skin} onPick={(s) => (used('look_try'), setSkin(s))} />
          <div className="looks__light" role="group" aria-label={L('ui.pages.theme')}>
            {[false, true].map((d) => (
              <button key={String(d)} type="button" aria-pressed={dark === d} onClick={() => updateSettings({ theme: d ? 'dark' : 'light' })}>
                <Icon name={d ? 'moon' : 'sun'} size={14} /> {d ? L('ui.pages.dark') : L('ui.pages.light')}
              </button>
            ))}
          </div>
          <footer className="looks__foot">
            <button className="btn btn--ghost" onClick={later}>{L('ui.looks.notNow')}</button>
            <button className="btn btn--primary" autoFocus onClick={keep}>{L('ui.looks.keepName', { name: skinName(skin) })}</button>
          </footer>
        </div>
      )}
    </Modal>
  )
}

// This Tucano, small: its first channels and agents, and a conversation with something waiting. Only to look at.
function Stage({ skin }: { skin: Skin }): ReactNode {
  const agents = useStore((s) => s.agents.filter(isTeam)).slice(0, 4)
  const channels = useStore((s) => s.conversations.filter((c) => c.kind === 'channel' && !c.pair && !c.archived).slice(0, 3).map((c) => conversationTitle(s, c)).join('\n')).split('\n').filter(Boolean)
  const first = agents[0]
  return (
    <div className="looks-stage" aria-hidden inert>
      <div className={`looks-stage__bar ${skin === 'papel' ? 'is-plain' : ''}`}>
        <Landscape skin={skin} />
        <div className="looks-stage__brand">
          <TucaMark size={25} />
          <span>tucano</span>
        </div>
        <div className="looks-stage__rows">
          {channels.map((name, i) => (
            <span key={name} className={i ? '' : 'is-on'}>
              <Icon name="hash" size={13} />
              <b>{name}</b>
              {i === 1 && <i />}
            </span>
          ))}
          <small>{L('ui.looks.agents')}</small>
          {agents.map((a) => (
            <span key={a.id} className="looks-stage__agent">
              <AgentAvatar agent={a} size={26} still />
              <b>{a.name}</b>
            </span>
          ))}
        </div>
      </div>
      <div className="looks-stage__page">
        <header>
          <Icon name="hash" size={14} /> {channels[0] ?? L('ui.looks.agents')}
          <span>
            {agents.slice(0, 3).map((x) => (
              <AgentAvatar key={x.id} agent={x} size={20} still />
            ))}
          </span>
        </header>
        <p className="looks-stage__me">{L('ui.looks.howDoILook')}</p>
        {first && (
          <div className="looks-stage__say">
            <AgentAvatar agent={first} size={30} still />
            <div>
              <strong>{first.name}</strong>
              <p>{L('ui.looks.likeYou')}</p>
            </div>
          </div>
        )}
        <div className="ticket looks-stage__ticket">
          <em><Icon name="shield" size={13} /> {L('ui.looks.waitsForYou')}</em>
          <strong>{L('ui.looks.publishTheNews')}</strong>
          <div className="ticket__foot">
            <span className="btn btn--primary btn--sm">{L('ui.looks.approve')}</span>
            <span className="btn btn--sm">{L('ui.looks.refuse')}</span>
          </div>
        </div>
      </div>
    </div>
  )
}
