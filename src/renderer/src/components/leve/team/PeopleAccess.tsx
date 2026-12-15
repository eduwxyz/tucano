// What someone who works here sees: "Tudo", or "Só o que eu escolher" with pills of areas, colleagues and
// open groups. The same choice in a person's detail and in a new invite; the engine enforces it, this only picks.
import type { ReactNode } from 'react'
import { L } from '../../../../../shared/lang'
import type { PersonAccess } from '../../../../../shared/types'
import { channelTitle, useStore } from '../../../store'
import { AgentAvatar } from '../../ui'
import { flipArea, flipColleague, flipGroup, looseColleagues, openGroups, teamAreas } from './people-data'

export function AccessPicker({ value, onChange, label }: { value: PersonAccess; onChange: (a: PersonAccess) => void; label: string }): ReactNode {
  const agents = useStore((s) => s.agents)
  const conversations = useStore((s) => s.conversations)
  const areas = teamAreas(agents)
  const loose = looseColleagues(agents, value)
  const groups = openGroups(conversations)
  const picked = value.mode === 'picked'
  const mode = (m: PersonAccess['mode'], text: string): ReactNode => (
    <button type="button" role="radio" aria-checked={value.mode === m} className={`lvt-ppill ${value.mode === m ? 'is-on' : ''}`} onClick={() => onChange({ ...value, mode: m })}>
      {text}
    </button>
  )
  return (
    <div className="lvt-psees">
      <div className="lvt-pchips" role="radiogroup" aria-label={label}>
        {mode('all', L('ui.leve.team.peopleAccess.everything'))}
        {mode('picked', L('ui.leve.team.peopleAccess.onlyWhatIPick'))}
      </div>
      {picked && (
        <>
          {areas.length > 0 && (
            <div className="lvt-psees__set">
              <span>{L('ui.leve.team.peopleAccess.areas')}</span>
              <div className="lvt-pchips">
                {areas.map((a) => (
                  <button key={a.head.id} type="button" aria-pressed={value.sectors.includes(a.head.id)} className={`lvt-pchip ${value.sectors.includes(a.head.id) ? 'is-on' : ''}`} onClick={() => onChange(flipArea(value, a))}>
                    {a.name}
                  </button>
                ))}
              </div>
            </div>
          )}
          {loose.length > 0 && (
            <div className="lvt-psees__set">
              <span>{areas.length ? L('ui.leve.team.peopleAccess.colleaguesOfOtherAreas') : L('ui.leve.team.peopleAccess.colleagues')}</span>
              <div className="lvt-pchips">
                {loose.map((a) => (
                  <button key={a.id} type="button" aria-pressed={value.agents.includes(a.id)} className={`lvt-pchip lvt-pchip--face ${value.agents.includes(a.id) ? 'is-on' : ''}`} onClick={() => onChange(flipColleague(value, a.id))}>
                    <AgentAvatar agent={a} size={22} still /> {a.name}
                  </button>
                ))}
              </div>
            </div>
          )}
          {groups.length > 0 && (
            <div className="lvt-psees__set">
              <span>{L('ui.leve.team.peopleAccess.groupsOpenToTheWholeCompany')}</span>
              <div className="lvt-pchips">
                {groups.map((c) => (
                  <button key={c.id} type="button" aria-pressed={value.channels.includes(c.id)} className={`lvt-pchip ${value.channels.includes(c.id) ? 'is-on' : ''}`} onClick={() => onChange(flipGroup(value, c.id))}>
                    {channelTitle(c)}
                  </button>
                ))}
              </div>
            </div>
          )}
          {areas.length + loose.length + groups.length === 0 && <span className="lvt-psees__note">{L('ui.leve.team.peopleAccess.thereAreNoColleaguesOrOpen')}</span>}
        </>
      )}
      <span className="lvt-psees__note">
        {picked
          ? L('ui.leve.team.peopleAccess.colleagueWhoJoinsAMarked')
          : L('ui.leve.team.peopleAccess.everyAreaAndColleagueAnd')}{' '}
        {L('ui.leve.team.peopleAccess.closedGroupsAndConversations')}
      </span>
    </div>
  )
}
