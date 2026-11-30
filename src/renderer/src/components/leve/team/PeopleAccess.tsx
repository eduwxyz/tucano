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
        {mode('all', L('Tudo', 'Everything'))}
        {mode('picked', L('Só o que eu escolher', 'Only what I pick'))}
      </div>
      {picked && (
        <>
          {areas.length > 0 && (
            <div className="lvt-psees__set">
              <span>{L('Áreas', 'Areas')}</span>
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
              <span>{areas.length ? L('Colegas de outras áreas', 'Colleagues of other areas') : L('Colegas', 'Colleagues')}</span>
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
              <span>{L('Grupos abertos a toda a empresa', 'Groups open to the whole company')}</span>
              <div className="lvt-pchips">
                {groups.map((c) => (
                  <button key={c.id} type="button" aria-pressed={value.channels.includes(c.id)} className={`lvt-pchip ${value.channels.includes(c.id) ? 'is-on' : ''}`} onClick={() => onChange(flipGroup(value, c.id))}>
                    {channelTitle(c)}
                  </button>
                ))}
              </div>
            </div>
          )}
          {areas.length + loose.length + groups.length === 0 && <span className="lvt-psees__note">{L('Ainda não tem colegas nem grupos abertos pra escolher.', 'There are no colleagues or open groups to pick yet.')}</span>}
        </>
      )}
      <span className="lvt-psees__note">
        {picked
          ? L('Um colega que entrar depois numa área marcada aparece junto. O Tuca aparece pra todo mundo.', 'A colleague who joins a marked area later comes with it. Tuca shows up for everyone.')
          : L('Todas as áreas e colegas, e os grupos abertos a toda a empresa.', 'Every area and colleague, and the groups open to the whole company.')}{' '}
        {L('Grupos fechados e conversas: só os que a pessoa participa.', 'Closed groups and conversations: only the ones the person is in.')}
      </span>
    </div>
  )
}
