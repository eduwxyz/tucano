// Ajustes in Leve: one column of plain groups (as an iPhone's settings), only what a person who
// isn't technical changes. "Mostrar tudo (modo Completo)" is the one place the mode's name shows;
// turning it on says first what appears and what stays the same.
// With a team, two groups: "Você" (what is each person's own: their name, language, notices, theme,
// devices and how the app looks to them) and "Da empresa", which only whoever looks after the Tucano sees.
import { useEffect, useState, type ReactNode } from 'react'
import { L, LANGS, langName } from '../../../../shared/lang'
import { REACH_PER_DAY } from '../../../../shared/types'
import { windowNow } from '../../../../shared/quota-window'
import { windowless, amAdmin, amOwner, browserSessions, isPersonal, myAccountOn, navigate, setMyName, setViewMode, sharesConnectors, teamMode, toast, updateSettings, useStore, vaultLogins, youPerson } from '../../store'
import { message as errorText } from '../Invite'
import { Toggle } from '../Pages'
import { sendsNumbersOnly, UsageToggle } from '../UsageSetting'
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
      <span className="lv-set__text">{L('ui.leve.leveSettings.whatTheTeamCallsYou')}</span>
    </>
  )
  if (editing)
    return (
      <div className="lv-set__row">
        {body}
        <input
          className="lv-set__input"
          autoFocus
          aria-label={L('ui.leve.leveSettings.whatTheTeamCallsYou')}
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
      <span className="lv-set__text">{L('ui.leve.leveSettings.language')}</span>
      <span className="lv-set__value">{langName(language ?? 'pt')}</span>
      <Icon name="chevron" size={13} />
      {/* the system's own menu, over the value: a tap opens it, as an iPhone list does */}
      <select className="lv-set__native" aria-label={L('ui.leve.leveSettings.language')} value={language ?? 'pt'} onChange={(e) => updateSettings({ language: e.target.value })}>
        {LANGS.map((l) => (
          <option key={l} value={l} lang={l}>
            {langName(l)}
          </option>
        ))}
      </select>
    </label>
  )
}

// "Ajudar a melhorar o Tucano": the owner's switch for the usage data (components/UsageSetting.tsx).
function ShareUsageRow(): ReactNode {
  const owner = useStore(amOwner)
  const numbersOnly = useStore(sendsNumbersOnly)
  if (!owner) return null
  return <Row icon="chart" color="#0f8a86" title={L('ui.leve.leveSettings.helpImproveTucano')} sub={numbersOnly ? L('ui.leve.leveSettings.usageNumbersNeverWhatYou') : L('ui.leve.leveSettings.screensAndButtonsInOrder')} right={<UsageToggle />} />
}

function SoundRow(): ReactNode {
  const sounds = useStore((s) => s.settings.sounds)
  return <Row icon="bell" color="var(--c-rose)" title={L('ui.leve.leveSettings.soundOnNotifications')} sub={L('ui.leve.leveSettings.whenSomeoneNeedsYouOrFinishes')} right={<Toggle on={sounds !== false} label={L('ui.leve.leveSettings.soundOnNotifications')} onChange={(v) => updateSettings({ sounds: v })} />} />
}

// Whether a colleague may write first, about something stopped on this person (src/core/reach.ts).
function ReachRow(): ReactNode {
  const on = useStore((s) => s.settings.reachOut)
  return <Row icon="thread" color="var(--c-indigo)" title={L('ui.leve.leveSettings.teamWritesToYouFirst')} sub={L('ui.leve.leveSettings.atMostNADay', { n: REACH_PER_DAY })} right={<Toggle on={on !== false} label={L('ui.leve.leveSettings.teamWritesToYouFirst')} onChange={(v) => updateSettings({ reachOut: v })} />} />
}

function ThemeRow(): ReactNode {
  const theme = useStore((s) => s.settings.theme ?? 'system')
  return (
    <div className="lv-set__row">
      <span className="lv-set__icon" style={{ background: '#f0a020' }}>
        <Icon name="sun" size={16} />
      </span>
      <span className="lv-set__text">{L('ui.leve.leveSettings.theme')}</span>
      <div className="segmented" role="radiogroup" aria-label={L('ui.leve.leveSettings.theme')}>
        {(['light', 'dark', 'system'] as const).map((t) => (
          <button key={t} type="button" role="radio" aria-checked={theme === t} className={theme === t ? 'is-active' : ''} onClick={() => updateSettings({ theme: t })}>
            {t === 'light' ? L('ui.leve.leveSettings.light') : t === 'dark' ? L('ui.leve.leveSettings.dark') : L('ui.leve.leveSettings.automatic')}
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
    ...(settings.quota?.sevenDay ? [{ label: L('ui.leve.leveSettings.claudeSubscriptionThisWeek'), w: settings.quota.sevenDay }] : []),
    ...(settings.codexQuota?.windows.filter((w) => w.minutes === 10_080).map((w) => ({ label: L('ui.leve.leveSettings.chatgptSubscriptionThisWeek'), w })) ?? [])
  ].map((u) => ({ label: u.label, pct: Math.round(windowNow(u.w).used * 100) }))
  if (!used.length) return <Row icon="chart" color="#0f8a86" title={L('ui.leve.leveSettings.thisMonthsUsage')} sub={L('ui.leve.leveSettings.howMuchOfYourAiSubscription')} onClick={() => navigate({ kind: 'usage' })} />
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
      title={L('ui.leve.leveSettings.yourAccounts')}
      sub={L('ui.leve.leveSettings.whatYouLinkedForTheColleagues')}
      right={mine.length ? <span className="lv-set__value">{L('ui.leve.leveSettings.onOfMinecount', { on, mineCount: mine.length })}</span> : undefined}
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
      title={L('ui.leve.leveSettings.whereYouSignedIn')}
      sub={L('ui.leve.leveSettings.sitesOpenInEachColleagues')}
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
      <PageHead title={L('ui.leve.leveSettings.settings')} />
      <Group title={L('ui.leve.leveSettings.you')}>
        {owner && <NameRow />}
        <LanguageRow />
        <AccountsRow />
      </Group>

      <Group title={L('ui.leve.leveSettings.connectedServices')} note={L('ui.leve.leveSettings.googleIsConnectedThrough')}>
        <ServiceRows others="count" />
      </Group>

      <Group title={L('ui.leve.leveSettings.notifications')}>
        <SoundRow />
        <ReachRow />
      </Group>

      <Group title={L('ui.leve.leveSettings.appearance')}>
        <ThemeRow />
      </Group>

      {updates && (
        <Group title={L('ui.leve.leveSettings.updates')}>
          <VersionRow />
        </Group>
      )}

      <Group title={L('ui.leve.leveSettings.security')}>
        <Row icon="key" color="#6e6e73" title={L('ui.leve.leveSettings.savedLogins')} sub={L('ui.leve.leveSettings.soTheTeamSignsInToSitesWithout')} right={logins ? <span className="lv-set__value">{logins}</span> : undefined} onClick={() => navigate({ kind: 'vault', tab: 'logins' })} />
        <SignedInRow />
        <ShareUsageRow />
      </Group>

      {admin && (
        <Group title={L('ui.leve.leveSettings.plan')}>
          <UsageRows />
        </Group>
      )}

      <Group title={L('ui.leve.leveSettings.howItLooks')} note={L('ui.leve.leveSettings.yourTeamRoutinesAndFiles')}>
        <Row icon="layers" color="var(--text)" title={L('ui.leve.leveSettings.showEverythingCompleteMode')} sub={L('ui.leve.leveSettings.channelsToolsAndTheTechnical')} right={<Toggle on={ask} label={L('ui.leve.leveSettings.showEverythingCompleteMode')} onChange={(v) => setAsk(v)} />} />
      </Group>

      <div className="lv-set__foot">
        {admin && (
          <button className="lv-link" onClick={() => updateSettings({ onboarding: { ...settings.onboarding, done: false } })}>
            {L('ui.leve.leveSettings.seeTheIntroductionAgain')}
          </button>
        )}
        <button className="lv-link" onClick={() => void startWithTuca(L('ui.leve.leveSettings.iNeedHelpWithTucano'))}>
          {L('ui.leve.leveSettings.help')}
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
          {L('ui.leve.leveSettings.showEverything')}
        </h2>
        <p className="lv-muted">{L('ui.leve.leveSettings.tucanoSwitchesToComplete')}</p>
        <p className="lv-sheet__line">
          <b className="lv-sheet__plus">+</b>
          <span>
            <b>{L('ui.leve.leveSettings.appearing')}</b> {L('ui.leve.leveSettings.channelsApprovalsAsAList')}
          </span>
        </p>
        <p className="lv-sheet__line">
          <b className="lv-sheet__same">=</b>
          <span>
            <b>{L('ui.leve.leveSettings.stayingTheSame')}</b> {L('ui.leve.leveSettings.yourTeamTheRoutinesTheFiles')}
          </span>
        </p>
        <div className="lv-sheet__actions">
          <button className="lv-btn" autoFocus onClick={onClose}>
            {L('ui.leve.leveSettings.notNow')}
          </button>
          <button className="lv-btn lv-btn--go" onClick={() => setViewMode('completo')}>
            {L('ui.leve.leveSettings.showEverything2')}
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
            <Icon name="lock" size={13} /> {L('ui.leve.leveSettings.onlyWhoLooksAfterTucano')}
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
  const full = L('ui.leve.leveSettings.showEverythingCompleteMode')
  return (
    <div className="lv-page lv-narrow lv-settings lvt-settings">
      <PageHead title={L('ui.leve.leveSettings.settings')} />

      <TeamGroup title={L('ui.leve.leveSettings.you')} lead={L('ui.leve.leveSettings.onlyForYouOnThisAndYourOther')}>
        <div className="lv-set__row lv-set__photo">
          {you ? <PersonFace id={you} name={name} size={40} /> : null}
          <span className="lv-set__text">
            <span>{L('ui.leve.leveSettings.picture')}</span>
            <span className="lv-muted lv-small">{L('ui.leve.leveSettings.inPlaceOfYourInitialsSoThe')}</span>
          </span>
          <button className="lv-btn lv-btn--quiet lv-btn--small" onClick={photo.pick}>
            {photo.picture ? L('ui.leve.leveSettings.change') : L('ui.leve.leveSettings.pickOne')}
          </button>
          {photo.picture && (
            <button className="lv-link lv-small" onClick={photo.clear}>
              {L('ui.leve.leveSettings.remove')}
            </button>
          )}
          {photo.field}
        </div>
        <EditRow icon="user" color="#8e8e93" title={L('ui.leve.leveSettings.name')} sub={L('ui.leve.leveSettings.whatTheTeamAndTheOtherPeople')} value={name} save={rename} />
        <LanguageRow />
        <SoundRow />
        <ReachRow />
        <ThemeRow />
        <Row
          icon="laptop"
          color="#48484d"
          title={L('ui.leve.leveSettings.yourDevices')}
          sub={devices?.length ? devices.map(deviceName).join(', ') : L('ui.leve.leveSettings.whereYouAreSignedIn')}
          right={devices?.length ? <span className="lv-set__value">{devices.length}</span> : undefined}
          onClick={() => setShowDevices(true)}
        />
        <AccountsRow />
        <VersionRow />
        {!admin && <Row icon="key" color="#6e6e73" title={L('ui.leve.leveSettings.savedLogins')} sub={L('ui.leve.leveSettings.yoursSoTheTeamSignsInToSites')} right={logins?.mine ? <span className="lv-set__value">{logins.mine}</span> : undefined} onClick={openLogins} />}
        <SignedInRow />
        <Row icon="layers" color="var(--text)" title={L('ui.leve.leveSettings.howItLooks')} sub={L('ui.leve.leveSettings.simpleWithoutTheTechnical')} right={<span className="lv-set__value">{L('ui.leve.leveSettings.simple')}</span>} onClick={() => setAsk(true)} />
      </TeamGroup>

      {admin && (
        <TeamGroup title={L('ui.leve.leveSettings.companys')} lead={place ? L('ui.leve.leveSettings.forEveryoneAtPlace', { place }) : L('ui.leve.leveSettings.forEveryoneInTheCompany')} only>
          <EditRow icon="home" color="#1f5a96" title={L('ui.leve.leveSettings.companyName')} sub={L('ui.leve.leveSettings.showsAtTheTopAndOnInvites')} value={place} empty={L('ui.leve.leveSettings.giveItAName')} save={(text) => updateSettings({ workspaceLabel: text })} />
          {windowless() && <CompanyPictureRow name={place} />}
          <Row
            icon="link"
            color="#2f7a4d"
            title={L('ui.leve.leveSettings.connectedServices')}
            sub={L('ui.leve.leveSettings.teamUsesThemByEachColleagues')}
            right={<span className="lv-set__value">{services === 1 ? L('ui.leve.leveSettings.n1Connected') : L('ui.leve.leveSettings.servicesConnected', { services })}</span>}
            onClick={() => navigate({ kind: 'connectors' })}
          />
          <Row
            icon="key"
            color="#6e6e73"
            title={L('ui.leve.leveSettings.savedLogins')}
            sub={logins ? L('ui.leve.leveSettings.mineMineTheCompanysCompany', { mine: logins.mine, company: logins.company }) : L('ui.leve.leveSettings.soTheTeamSignsInToSitesWithout2')}
            right={logins && logins.mine + logins.company > 0 ? <span className="lv-set__value">{logins.mine + logins.company}</span> : undefined}
            onClick={openLogins}
          />
          <UsageRows />
          <ShareUsageRow />
        </TeamGroup>
      )}

      {admin && (
        <section className="lv-set">
          <div className="lv-card lv-set__card">
            <Row icon="layers" color="var(--text)" title={full} sub={L('ui.leve.leveSettings.toolsAndTheTechnicalDetails')} right={<Toggle on={ask} label={full} onChange={(v) => setAsk(v)} />} />
          </div>
          <p className="lv-set__note">{L('ui.leve.leveSettings.eachPersonPicksHowItLooks')}</p>
        </section>
      )}

      <Calm>
        {admin
          ? L('ui.leve.leveSettings.whoeverWorksHereSeesOnly')
          : L('ui.leve.leveSettings.whoeverWorksHereSeesOnly2')}
      </Calm>

      <div className="lv-set__foot">
        {admin && (
          <button className="lv-link" onClick={() => updateSettings({ onboarding: { ...settings.onboarding, done: false } })}>
            {L('ui.leve.leveSettings.seeTheIntroductionAgain')}
          </button>
        )}
        <button className="lv-link" onClick={() => void startWithTuca(L('ui.leve.leveSettings.iNeedHelpWithTucano'))}>
          {L('ui.leve.leveSettings.help')}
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
        <span>{L('ui.leve.leveSettings.companyPicture')}</span>
        <span className="lv-muted lv-small">{L('ui.leve.leveSettings.atTheTopOfEveryonesSidebar')}</span>
      </span>
      <button className="lv-btn lv-btn--quiet lv-btn--small" onClick={pic.pick}>
        {pic.picture ? L('ui.leve.leveSettings.change') : L('ui.leve.leveSettings.pickOne')}
      </button>
      {pic.picture && (
        <button className="lv-link lv-small" onClick={pic.clear}>
          {L('ui.leve.leveSettings.remove')}
        </button>
      )}
      {pic.field}
    </div>
  )
}
