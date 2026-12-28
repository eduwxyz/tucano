// An agent's page, "Channels & skills": where this agent reads or replies on Slack via Socket Mode bots.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { ALL_DMS, isGroupChannel, type SlackAccess, type SlackBot, type SlackChannel, type SlackState, type SlackWake } from '../../../shared/slack'
import { call } from '../rpc'
import { amAdmin, navigate, setTab, useStore, type Agent } from '../store'
import { Section } from './Pages'
import { Select } from './Select'
import { SlackChannelBadge, SlackChannelPicker, SlackIcon, slackHolderName, slackLevelOf, slackModeOf } from './SlackBotAdd'
import { ModeChoice, errText } from './WhatsAppParts'
import { Icon } from './ui'

export function AgentSlackBot({ agent }: { agent: Agent }): ReactNode {
  const rev = useStore((s) => s.slackRev)
  const agents = useStore((s) => s.agents)
  const admin = useStore(amAdmin)
  const [state, setState] = useState<SlackState | null>(null)
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [pickOn, setPickOn] = useState<string | null>(null)
  const seq = useRef(0)

  const load = useCallback(async (): Promise<void> => {
    const mine = ++seq.current
    try {
      const next = await call('slackState')
      if (mine !== seq.current) return
      setState(next)
      setLoadError('')
    } catch (e) {
      if (mine === seq.current) setLoadError(errText(e))
    }
  }, [])
  useEffect(() => {
    void load()
  }, [rev, load])

  const latest = useRef(state)
  latest.current = state
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const replace = (b: SlackBot): void => {
    const next = latest.current ? { ...latest.current, bots: latest.current.bots.map((x) => (x.id === b.id ? b : x)) } : latest.current
    latest.current = next
    setState(next)
  }

  const save = (botId: string, edit: (rows: SlackAccess[]) => SlackAccess[], names: SlackChannel[] = []): Promise<void> => {
    const step = async (): Promise<void> => {
      const b = latest.current?.bots.find((x) => x.id === botId)
      if (!b) return
      const access = edit(b.access)
      replace({ ...b, access, channels: [...b.channels.filter((c) => !names.some((x) => x.id === c.id)), ...names] })
      try {
        replace(await call('slackSetAccess', { id: botId, access }))
      } catch (e) {
        void load()
        throw e
      }
    }
    const run = queue.current.then(step, step)
    queue.current = run.catch(() => undefined)
    return run
  }
  const go = (p: Promise<void>): void => {
    setError('')
    p.catch((e: unknown) => setError(errText(e)))
  }

  const title = L('ui.slackBotAgent.title')
  const help = (
    <>
      <p>{L('ui.slackBotAgent.help1')}</p>
      <p>{L('ui.slackBotAgent.help2')}</p>
    </>
  )

  if (!state)
    return loadError ? (
      <Section title={title} help={help}>
        <p className="note note--error" role="alert">{loadError}</p>
        <button className="btn btn--sm" onClick={() => void load()}>{L('ui.whatsApp.tryAgain')}</button>
      </Section>
    ) : null

  if (state.bots.length === 0)
    return (
      <Section title={title} help={help}>
        <p className="muted small">
          {L('ui.slackBotAgent.noBotYet')}{' '}
          {admin && (
            <button className="link" onClick={() => (setTab('settings', 'conexoes'), navigate({ kind: 'settings' }))}>
              {L('ui.slackBotAgent.connectOneInSettings')}
            </button>
          )}
        </p>
      </Section>
    )

  const uses = (b: SlackBot): boolean => b.access.some((a) => a.agentId === agent.id)
  const bots = [...state.bots.filter(uses), ...state.bots.filter((b) => !uses(b))]
  const picking = pickOn ? state.bots.find((b) => b.id === pickOn) : undefined

  return (
    <Section title={title} help={help}>
      {error && <p className="note note--error" role="alert">{error}</p>}
      {bots.map((b) => {
        const rows = b.access.filter((a) => a.agentId === agent.id)
        const ordered = [...rows.filter((r) => r.channel === ALL_DMS), ...rows.filter((r) => r.channel !== ALL_DMS)]
        const same = (x: SlackAccess, channel: string): boolean => x.agentId === agent.id && x.channel === channel
        return (
          <div className="wa-agent" key={b.id} data-slack-bot={b.id}>
            <div className="wa-agent__head">
              <span className={`wa-mark wa-mark--sm ${b.status === 'disconnected' ? 'wa-mark--off' : ''}`}><SlackIcon size={16} /></span>
              <div className="grow">
                <strong>{b.name}</strong> {b.botName && <span className="muted small mono">@{b.botName}</span>}
              </div>
              <span className={`tag ${b.status === 'connected' ? 'tag--ok' : 'tag--warn'}`}>
                {b.status === 'connected' ? L('ui.whatsAppParts.connected') : b.status === 'connecting' ? L('ui.whatsAppParts.connecting') : L('ui.whatsAppParts.disconnected')}
              </span>
              <button className="btn btn--sm btn--ghost" onClick={() => setPickOn(b.id)}>
                <Icon name="plus" size={14} />
                {L('ui.slackBot.allowChannel')}
              </button>
            </div>
            {ordered.length === 0 ? (
              <p className="wa-chat muted small">{L('ui.slackBotAgent.noChannelOnThisBotYet')}</p>
            ) : (
              ordered.map((a) => {
                const allDms = a.channel === ALL_DMS
                const ch = allDms ? undefined : b.channels.find((c) => c.id === a.channel)
                const chName = allDms ? L('ui.slackBotAdd.allDms') : ch ? (ch.kind === 'dm' ? ch.name : `#${ch.name}`) : a.channel
                const holder = slackHolderName(b.access, agents, agent.id, a.channel)
                return (
                  <div className="wa-chat" key={a.channel} data-slack-channel={a.channel}>
                    <div className="wa-chat__who">
                      <SlackChannelBadge ch={ch} allDms={allDms} />
                      <div className="grow">
                        <strong className="wa-chat__name">{chName}</strong>
                        {!allDms && <div className="muted small mono">{a.channel}</div>}
                        {holder && <div className="muted small">{L('ui.whatsAppParts.answeredByHolder', { holder })}</div>}
                      </div>
                    </div>
                    <div className="wa-chat__ctl">
                      {isGroupChannel(a.channel) && a.level === 'reply' && (
                        <div className="wa-select wa-select--wake">
                          <Select
                            aria-label={L('ui.slackBot.whenItAnswersInChannel')}
                            value={a.wake ?? 'called'}
                            onChange={(v) => go(save(b.id, (cur) => cur.map((r) => (same(r, a.channel) ? { ...r, wake: (v === 'every' ? 'every' : 'called') as SlackWake } : r))))}
                            options={[
                              { value: 'called', label: L('ui.whatsAppParts.onlyWhenCalled') },
                              { value: 'every', label: L('ui.whatsAppParts.atEveryMessage') }
                            ]}
                          />
                        </div>
                      )}
                      <ModeChoice value={slackModeOf(a)} holder={holder} onChange={(mode) => go(save(b.id, (cur) => cur.map((r) => (same(r, a.channel) ? { ...r, ...slackLevelOf(mode) } : r))))} />
                      <button className="icon-btn icon-btn--sm" title={L('ui.slackBot.removeChannel')} aria-label={L('ui.slackBot.removeChannel')} onClick={() => go(save(b.id, (cur) => cur.filter((r) => !same(r, a.channel))))}>
                        <Icon name="x" size={14} />
                      </button>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        )
      })}
      {picking && <SlackChannelPicker b={picking} agent={agent} mode="ask" onClose={() => setPickOn(null)} onSubmit={(rows, names) => save(picking.id, (cur) => [...cur, ...rows], names)} />}
    </Section>
  )
}
