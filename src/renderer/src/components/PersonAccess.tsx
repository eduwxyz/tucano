// What a member sees of the team: the dialog behind "Editar acesso" in Settings › Pessoas, and the
// same choice (AccessChoice) inside a new invite. The server enforces it; this only picks.
import { useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { cleanAccess, EVERYTHING, visibleAgentIds } from '../../../shared/access'
import { headsOf, reportsOf, sectorName } from '../../../shared/org'
import { isTeam, setPersonAccess, toast, useStore, type Agent, type Person, type PersonAccess } from '../store'
import { message } from './Invite'
import { Modal } from './Modal'
import { AgentAvatar, Icon } from './ui'

const firstName = (name: string): string => name.trim().split(/\s+/)[0] ?? name
const sameAccess = (a: PersonAccess, b: PersonAccess): boolean => a.mode === b.mode && JSON.stringify([[...a.sectors].sort(), [...a.agents].sort(), [...a.channels].sort()]) === JSON.stringify([[...b.sectors].sort(), [...b.agents].sort(), [...b.channels].sort()])
const sentence = (xs: string[]): string => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} ${L('ui.personAccess.and')} ${xs[xs.length - 1]}`)
// A short list of names: the first few, then "e mais 3".
const some = (xs: string[], max = 4): string[] => (xs.length > max ? [...xs.slice(0, max), L('ui.personAccess.xscountMore', { xsCount: xs.length - max })] : xs)

function Box({ state }: { state: 'on' | 'part' | 'off' }): ReactNode {
  return <span className={`access-box ${state === 'off' ? '' : `access-box--${state}`}`}>{state === 'on' ? <Icon name="check" size={12} /> : state === 'part' ? '–' : ''}</span>
}

// The two big cards, and under "Só o que eu escolher" the pickers and the plain-words result.
// `who`: the person's first name; unset in an invite (nobody yet).
export function AccessChoice({ value, onChange, who }: { value: PersonAccess; onChange: (a: PersonAccess) => void; who?: string }): ReactNode {
  const agents = useStore((s) => s.agents.filter(isTeam))
  const channels = useStore((s) => s.conversations.filter((c) => c.kind === 'channel' && !c.people)) // a closed one is read by whoever is in it, whatever is picked here
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const picked = value.mode === 'picked'
  const heads = headsOf(agents)
  const sectors = heads.map((h) => ({ head: h, members: [h, ...reportsOf(agents, h.id)].filter(isTeam) }))
  const inSector = new Set(sectors.flatMap((s) => s.members.map((m) => m.id)))
  const loose = agents.filter((a) => !inSector.has(a.id))
  const set = (patch: Partial<PersonAccess>): void => onChange({ ...value, ...patch })

  const sectorOn = (head: Agent): boolean => value.sectors.includes(head.id)
  const agentOn = (head: Agent | undefined, a: Agent): boolean => value.agents.includes(a.id) || (!!head && sectorOn(head))
  const toggleSector = (head: Agent, members: Agent[]): void => {
    const ids = new Set(members.map((m) => m.id))
    if (sectorOn(head)) return set({ sectors: value.sectors.filter((x) => x !== head.id) })
    set({ sectors: [...value.sectors, head.id], agents: value.agents.filter((x) => !ids.has(x)) })
  }
  const toggleAgent = (head: Agent | undefined, members: Agent[], a: Agent): void => {
    if (head && sectorOn(head)) {
      // Unchecking one of a whole sector: the sector becomes its other agents, one by one.
      return set({ sectors: value.sectors.filter((x) => x !== head.id), agents: [...value.agents, ...members.filter((m) => m.id !== a.id).map((m) => m.id)] })
    }
    const next = value.agents.includes(a.id) ? value.agents.filter((x) => x !== a.id) : [...value.agents, a.id]
    // Every agent marked one by one is the whole sector: keep it as the sector, so newcomers are in too.
    if (head && members.every((m) => next.includes(m.id))) {
      const ids = new Set(members.map((m) => m.id))
      return set({ sectors: [...value.sectors, head.id], agents: next.filter((x) => !ids.has(x)) })
    }
    set({ agents: next })
  }
  const toggleChannel = (id: string): void => set({ channels: value.channels.includes(id) ? value.channels.filter((x) => x !== id) : [...value.channels, id] })

  // The result, in words, from the same rule the server applies.
  const seen = visibleAgentIds({ role: 'member', access: value }, agents)
  const seenAgents = agents.filter((a) => seen?.has(a.id)).map((a) => a.name)
  const hiddenAgents = agents.length - seenAgents.length
  const seenRooms = channels.filter((c) => value.channels.includes(c.id)).map((c) => `#${c.name}`)
  const hiddenRooms = channels.length - seenRooms.length
  const count = (n: number, one: string, many: string, oneEn: string, manyEn: string): string => (n === 1 ? L('ui.personAccess.n1Oneen', { one, oneEn }) : L('ui.personAccess.nManyen', { n, many, manyEn }))
  const hiddenText = [hiddenAgents > 0 ? count(hiddenAgents, 'agente', 'agentes', 'agent', 'agents') : '', hiddenRooms > 0 ? count(hiddenRooms, 'canal', 'canais', 'channel', 'channels') : ''].filter(Boolean)
  const seeing = [...seenAgents, ...seenRooms]

  const mode = (m: PersonAccess['mode'], title: string, text: string): ReactNode => (
    <button type="button" role="radio" aria-checked={value.mode === m} className={`access-mode ${value.mode === m ? 'is-on' : ''}`} onClick={() => set({ mode: m })}>
      <span className="access-radio" />
      <span className="access-mode__text">
        <strong>{title}</strong>
        <span>{text}</span>
      </span>
    </button>
  )

  const agentGrid = (head: Agent | undefined, members: Agent[]): ReactNode => (
    <div className="access-agents">
      {members.map((a) => (
        <button type="button" key={a.id} role="checkbox" aria-checked={agentOn(head, a)} className={`access-agent ${agentOn(head, a) ? 'is-on' : ''}`} onClick={() => toggleAgent(head, members, a)}>
          <Box state={agentOn(head, a) ? 'on' : 'off'} />
          <AgentAvatar agent={a} size={24} still />
          <span className="access-agent__text">
            <strong>{a.name}</strong>
            {a.role && <span>{a.role}</span>}
          </span>
        </button>
      ))}
    </div>
  )

  return (
    <div className="access">
      <div className="access-modes" role="radiogroup" aria-label={L('ui.personAccess.whatTheySee')}>
        {mode('all', L('ui.personAccess.seesEverything'), L('ui.personAccess.allAgentsAndChannels'))}
        {mode('picked', L('ui.personAccess.onlyWhatIPick'), L('ui.personAccess.theySeeOnlyWhatYouMark2', { hasWho: !!who, firstName: who ? firstName(who) : undefined }))}
      </div>

      {picked && (
        <>
          <section>
            <div className="access-label">{L('ui.personAccess.sectorsAndAgents')}</div>
            <div className="access-hint">{L('ui.personAccess.selectSectorsOrIndividual')}</div>
            {agents.length === 0 ? (
              <p className="access-empty">{L('ui.personAccess.noAgentsYetBuildTheTeamTo')}</p>
            ) : (
              <>
                {sectors.map(({ head, members }) => {
                  const marked = members.filter((m) => agentOn(head, m)).length
                  const state = sectorOn(head) ? 'on' : marked > 0 ? 'part' : 'off'
                  const isOpen = open[head.id] ?? false
                  const others = members.filter((m) => m.id !== head.id)
                  return (
                    <div key={head.id} className="access-sector">
                      <div className="access-sector__head">
                        <button type="button" role="checkbox" aria-checked={state === 'part' ? 'mixed' : state === 'on'} aria-label={sectorName(head, L('ui.personAccess.sectorOf'))} className="access-sector__check" onClick={() => toggleSector(head, members)}>
                          <Box state={state} />
                        </button>
                        <button type="button" className="access-sector__open" aria-expanded={isOpen} onClick={() => setOpen({ ...open, [head.id]: !isOpen })}>
                          <span className="access-sector__name">
                            <strong>{sectorName(head, L('ui.personAccess.sectorOf'))}</strong>
                            <span>{others.length === 0 ? head.name : others.length === 1 ? sentence([head.name, others[0]!.name]) : L('ui.personAccess.nameAndOtherscountMore', { name: head.name, othersCount: others.length })}</span>
                          </span>
                          <span className="access-count">{L('ui.personAccess.markedOfMemberscount', { marked, membersCount: members.length })}</span>
                          <span className={`access-chev ${isOpen ? 'is-open' : ''}`}><Icon name="down" size={14} /></span>
                        </button>
                      </div>
                      {isOpen && agentGrid(head, members)}
                    </div>
                  )
                })}
                {loose.length > 0 && (
                  <div className="access-sector">
                    <div className="access-sector__head">
                      <button type="button" className="access-sector__open" aria-expanded={open['_loose'] ?? false} onClick={() => setOpen({ ...open, _loose: !open['_loose'] })}>
                        <span className="access-sector__name">
                          <strong>{L('ui.personAccess.otherAgents')}</strong>
                          <span>{L('ui.personAccess.notInAnySector')}</span>
                        </span>
                        <span className="access-count">{L('ui.personAccess.loosecountOfLoosecount2', { looseCount: loose.filter((a) => agentOn(undefined, a)).length, looseCount2: loose.length })}</span>
                        <span className={`access-chev ${open['_loose'] ? 'is-open' : ''}`}><Icon name="down" size={14} /></span>
                      </button>
                    </div>
                    {open['_loose'] && agentGrid(undefined, loose)}
                  </div>
                )}
                {sectors.length === 0 && loose.length > 0 && <p className="access-hint">{L('ui.personAccess.thereAreNoSectorsYetMark')}</p>}
              </>
            )}
          </section>

          <section>
            <div className="access-label">{L('ui.personAccess.channels')}</div>
            <div className="access-hint">{who ? L('ui.personAccess.firstnameReadsEverything', { firstName: firstName(who) }) : L('ui.personAccess.theyReadEverythingSaidIn')}</div>
            {channels.length === 0 ? (
              <p className="access-empty">{L('ui.personAccess.thereAreNoChannelsYet')}</p>
            ) : (
              <div className="access-channels">
                {channels.map((c) => (
                  <button type="button" key={c.id} role="checkbox" aria-checked={value.channels.includes(c.id)} className={`access-channel ${value.channels.includes(c.id) ? 'is-on' : ''}`} onClick={() => toggleChannel(c.id)}>
                    <Box state={value.channels.includes(c.id) ? 'on' : 'off'} />#{c.name}
                  </button>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      <div className="access-result" aria-live="polite">
        {!picked ? (
          <span>{who ? L('ui.personAccess.firstnameSeesEverythingAs', { firstName: firstName(who) }) : L('ui.personAccess.whoeverJoinsSeesEverything')}</span>
        ) : (
          <>
            <span>
              {who ? firstName(who) : L('ui.personAccess.whoeverJoins')} {L('ui.personAccess.willSee')} {seeing.length ? <strong>{sentence(some(seeing, 5))}</strong> : <strong>{L('ui.personAccess.noAgentOrChannel')}</strong>}.
            </span>
            {hiddenText.length > 0 && (
              <span className="access-no">
                {L('ui.personAccess.wontSee')} {sentence(hiddenText)}. {L('ui.personAccess.excludedAgentsCannotBeCalled')} {L('ui.personAccess.theyAlsoCannotSeeWikiPages')}
              </span>
            )}
          </>
        )}
      </div>
      <p className="access-fine">{L('ui.personAccess.ownerAndAdminsAlwaysSeeEverything')}</p>
    </div>
  )
}

// "Editar acesso": one choice, one Save.
export function PersonAccessDialog({ person, onClose }: { person: Person; onClose: () => void }): ReactNode {
  const agentIds = useStore((s) => s.agents.filter(isTeam).map((a) => a.id)).join(',')
  const channelIds = useStore((s) => s.conversations.filter((c) => c.kind === 'channel' && !c.people).map((c) => c.id)).join(',')
  const start = cleanAccess(person.access ?? EVERYTHING, agentIds ? agentIds.split(',') : [], channelIds ? channelIds.split(',') : [])
  const [draft, setDraft] = useState<PersonAccess>(start)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const name = firstName(person.name)
  const save = (): void => {
    setBusy(true)
    const next = draft.mode === 'all' ? EVERYTHING : draft
    void setPersonAccess(person.id, next).then(
      () => (toast(L('ui.personAccess.nameSAccessSaved', { name })), onClose()),
      (e: unknown) => (setError(message(e)), setBusy(false))
    )
  }
  return (
    <Modal usage="person_access" title={L('ui.personAccess.whatNameSees', { name })} onClose={onClose} className="access-dialog">
      <AccessChoice value={draft} onChange={(a) => (setDraft(a), setError(''))} who={name} />
      {error && <p className="note note--error">{error}</p>}
      <footer className="modal__foot">
        <span className="grow" />
        <button className="btn btn--ghost btn--sm" onClick={onClose}>
          {L('ui.personAccess.cancel')}
        </button>
        <button className="btn btn--primary btn--sm" disabled={busy || sameAccess(draft, start)} onClick={save}>
          {L('ui.personAccess.save')}
        </button>
      </footer>
    </Modal>
  )
}
