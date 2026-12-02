// A conversation between people, in Leve: a group (people and colleagues together) or two people alone.
// The messages and the field are the same as everywhere; around them, who is here, who reads it, the
// group's routines, and the replies to one message on the side. Its sheets: the group's settings, who
// is in it, leaving it (and who looks after it next) and setting it aside.
import { useEffect, useState, type ReactNode } from 'react'
import { L } from '../../../../../shared/lang'
import { isTeam, type Agent, type Conversation } from '../../../../../shared/types'
import {
  canEditChannel,
  channelTitle,
  conversationIndex,
  keepsChannel,
  leaveChannel,
  loadThread,
  markRead,
  messageById,
  navigate,
  openPanel,
  pairOther,
  passChannel,
  personName,
  renameChannel,
  repliesOf,
  restoreChannel,
  seeThread,
  setChannelMembers,
  setChannelPeople,
  setThreads,
  setTopic,
  timelineOf,
  toast,
  mentionsOnly,
  useStore,
  watchRoutine
} from '../../../store'
import { AgentAvatar, Icon } from '../../ui'
import { Composer, MessageList, MessageRow } from '../../Conversation'
import { message as errorText } from '../../Invite'
import { scheduleWords } from '../../routines-view'
import { Toggle } from '../../Pages'
import { Back } from '../Leve'
import { Choice, Pick, PersonFace, Sheet, firstName, othersOf, personLine } from './bits'
import { NewGroup } from './Talks'
import { groupPeople, longestIn } from './talk-data'

type SheetKind = 'settings' | 'people' | 'leave' | 'pass' | 'group' | null

export function GroupTalk({ id, focus }: { id: string; focus?: string }): ReactNode {
  const conv = useStore((s) => s.conversations.find((c) => c.id === id))
  const state = useStore((s) => s)
  const timeline = useStore((s) => timelineOf(s, id))
  // The index, not its Map: the store compares a Map as always equal, and a reply that came in wouldn't show under its message.
  const { replies } = useStore((s) => conversationIndex(s, id))
  const thread = useStore((s) => (s.panel?.kind === 'thread' ? s.panel.id : undefined))
  const [side, setSide] = useState(true)
  const [sheet, setSheet] = useState<SheetKind>(null)
  const calledOnly = useStore(mentionsOnly) // with more than one person, a colleague acts only when @'d
  const count = useStore((s) => (s.messages[id] ?? []).length)
  useEffect(() => markRead(id), [id, count])
  // The replies on the side belong to the conversation that opened them.
  useEffect(() => () => openPanel(null), [id])
  if (!conv)
    return (
      <div className="lv-page lv-narrow">
        <Back to={{ kind: 'conversas' }} label={L('Conversas', 'Conversations')} />
        <p className="lv-calm">{L('Essa conversa não existe mais, ou você não está mais nela.', "This conversation no longer exists, or you aren't in it any more.")}</p>
      </div>
    )
  const other = conv.pair ? pairOther(state, conv) : undefined
  const otherPerson = state.people.find((p) => p.id === other)
  const members = state.agents.filter((a) => conv.members.includes(a.id) && isTeam(a))
  const keeper = keepsChannel(state, conv)
  const mayEdit = canEditChannel(state, conv)
  const people = groupPeople(conv, state.people)
  const title = conv.pair ? (other ? personName(state, other) : L('Alguém', 'Someone')) : channelTitle(conv)
  const threadHere = thread && messageById(state, thread, id) ? thread : undefined
  // Called once, a colleague keeps the conversation going without another @ (the field shows who).
  const hint = conv.pair
    ? L('Só vocês leem. Escreva @ pra chamar um colega.', 'Only the two of you read it. Type @ to call a colleague in.')
    : conv.people
      ? calledOnly
        ? L('Só quem participa lê o que for dito aqui. Escreva @ pra chamar um colega ou avisar uma pessoa. Depois de chamado, o colega segue a conversa.', 'Only whoever is in it reads what is said here. Type @ to call a colleague or let a person know. Once called, a colleague keeps the conversation going.')
        : L('Só quem participa lê o que for dito aqui. Escreva @ pra chamar um colega ou avisar uma pessoa.', 'Only whoever is in it reads what is said here. Type @ to call a colleague or let a person know.')
      : calledOnly
        ? L('Toda a empresa lê o que for dito aqui. Escreva @ pra chamar um colega ou avisar uma pessoa. Depois de chamado, o colega segue a conversa.', 'The whole company reads what is said here. Type @ to call a colleague or let a person know. Once called, a colleague keeps the conversation going.')
        : L('Toda a empresa lê o que for dito aqui. Escreva @ pra chamar um colega ou avisar uma pessoa.', 'The whole company reads what is said here. Type @ to call a colleague or let a person know.')

  return (
    <div className={`lv-chat lvt-group-page ${side || threadHere ? 'has-side' : ''}`}>
      <header className="lv-chat__head lvt-ghead">
        <Back to={{ kind: 'conversas' }} label={L('Conversas', 'Conversations')} />
        {conv.pair && other && <PersonFace id={other} size={36} />}
        <div className="lvt-ghead__title">
          <h1>{title}</h1>
          <span>{conv.pair ? (otherPerson ? personLine(otherPerson) : '') : conv.topic}</span>
        </div>
        {conv.pair ? (
          <span className="lvt-lockline">
            <Icon name="lock" size={13} /> {L('Só vocês leem', 'Only the two of you read it')}
          </span>
        ) : (
          <>
            <span className="lvt-stack" aria-hidden>
              {people.slice(0, 5).map((p) => (
                <PersonFace key={p} id={p} size={26} />
              ))}
            </span>
            <button className="lv-btn" aria-pressed={side} onClick={() => setSide(!side)}>
              <Icon name="users" size={16} /> {L('Quem está aqui', "Who's here")}
            </button>
          </>
        )}
      </header>

      <div className="lvt-gbody">
        <div className="lvt-gmain">
          {conv.archived ? (
            <div className="lvt-banner">
              <span className="lvt-banner__icon" aria-hidden>
                <Icon name="archive" size={20} />
              </span>
              <div className="lvt-banner__text">
                <h2>{L('Este grupo está guardado', 'This group is set aside')}</h2>
                <span>{L('Os colegas e as rotinas dele estão parados. Traga de volta pra continuar.', 'Its colleagues and routines are stopped. Bring it back to go on.')}</span>
              </div>
              <button className="lv-btn lv-btn--go" onClick={() => void restoreChannel(id).catch((e: unknown) => toast(errorText(e)))}>
                {L('Trazer de volta', 'Bring it back')}
              </button>
            </div>
          ) : (
            keeper && conv.people && conv.keptAt && <KeeperBanner conv={conv} onPass={() => setSheet('pass')} />
          )}
          <div className="lv-chat__body">
            <MessageList messages={timeline} replies={replies} conversationId={id} focus={focus} empty={false} />
          </div>
          {!conv.archived && (
            <div className="lv-chat__compose lvt-compose">
              <Composer conversationId={id} members={members} placeholder={conv.pair ? L(`Escreva pra ${firstName(title)}`, `Write to ${firstName(title)}`) : calledOnly ? L('Escreva pro grupo · pra um colega fazer algo, marque com @', 'Write to the group · to have a colleague do something, @ them') : L('Escreva pro grupo', 'Write to the group')} plain />
              <span className="lvt-compose__hint">{hint}</span>
            </div>
          )}
        </div>

        {threadHere ? (
          <Replies conv={conv} rootId={threadHere} members={members} />
        ) : (
          side &&
          (conv.pair ? (
            <PairSide conv={conv} other={other} members={members} onGroup={() => setSheet('group')} />
          ) : (
            <GroupSide conv={conv} people={people} members={members} mayEdit={mayEdit} keeper={keeper} open={setSheet} />
          ))
        )}
      </div>

      {sheet === 'settings' && <GroupSettings conv={conv} onClose={() => setSheet(null)} onLeave={() => setSheet('leave')} />}
      {sheet === 'people' && <GroupPeople conv={conv} onClose={() => setSheet(null)} />}
      {sheet === 'leave' && <LeaveGroup conv={conv} onClose={() => setSheet(null)} />}
      {sheet === 'pass' && <LeaveGroup conv={conv} pass onClose={() => setSheet(null)} />}
      {sheet === 'group' && <NewGroup onClose={() => setSheet(null)} {...(other ? { withPerson: other } : {})} />}
    </div>
  )
}

// A group that just became mine to look after (someone left, or passed it on): said once, until I say I saw it.
function KeeperBanner({ conv, onPass }: { conv: Conversation; onPass: () => void }): ReactNode {
  const key = `tucano.leve.kept.${conv.id}`
  const [seen, setSeen] = useState(() => {
    try {
      return Number(localStorage.getItem(key) ?? 0)
    } catch {
      return 0
    }
  })
  if (!conv.keptAt || seen >= conv.keptAt) return null
  const ok = (): void => {
    try {
      localStorage.setItem(key, String(conv.keptAt))
    } catch {
      /* a page that keeps nothing still closes it */
    }
    setSeen(conv.keptAt!)
  }
  const others = (conv.people?.length ?? 0) > 1
  return (
    <section className="lvt-banner" aria-labelledby="lvt-keeper">
      <span className="lvt-banner__icon" aria-hidden>
        <Icon name="user" size={20} />
      </span>
      <div className="lvt-banner__text">
        <h2 id="lvt-keeper">{L('Agora você cuida deste grupo', 'You look after this group now')}</h2>
        <span>{others ? L('Você põe e tira gente e muda os ajustes. Se preferir, passe pra outra pessoa do grupo.', 'You add and remove people and change its settings. If you would rather not, pass it to someone else in the group.') : L('Você põe e tira gente e muda os ajustes.', 'You add and remove people and change its settings.')}</span>
      </div>
      <div className="lvt-banner__actions">
        {others && (
          <button className="lv-btn" onClick={onPass}>
            {L('Passar pra outra pessoa', 'Pass it to someone else')}
          </button>
        )}
        <button className="lv-btn lv-btn--go" onClick={ok}>
          {L('Entendi', 'Got it')}
        </button>
      </div>
    </section>
  )
}

function GroupSide({ conv, people, members, mayEdit, keeper, open }: { conv: Conversation; people: string[]; members: Agent[]; mayEdit: boolean; keeper: boolean; open: (s: SheetKind) => void }): ReactNode {
  const state = useStore((s) => s)
  const routines = state.routines.filter((r) => r.conversationId === conv.id)
  const keptBy = conv.createdBy ?? state.people.find((p) => p.role === 'owner')?.id
  return (
    <aside className="lvt-gside" aria-label={L('Quem está aqui', "Who's here")}>
      <section className="lvt-card">
        <h2 className="lvt-card__title">{L('Quem está aqui', "Who's here")}</h2>
        <div className="lvt-list">
          <span className="lvt-list__head">{conv.people ? L(`Pessoas · ${people.length}`, `People · ${people.length}`) : L('Pessoas · toda a empresa', 'People · the whole company')}</span>
          {people.map((p) => {
            const person = state.people.find((x) => x.id === p)
            return (
              <div key={p} className="lvt-list__row">
                <PersonFace id={p} size={28} />
                <span className="lvt-list__text">
                  <span>{p === state.you ? L('Você', 'You') : firstName(personName(state, p))}</span>
                  {person && p !== state.you && <small>{personLine(person)}</small>}
                </span>
                {conv.people && p === keptBy && <span className="lvt-tag">{L('Cuida do grupo', 'Looks after it')}</span>}
              </div>
            )
          })}
        </div>
        <div className="lvt-list">
          <span className="lvt-list__head">{L(`Colegas · ${members.length}`, `Colleagues · ${members.length}`)}</span>
          {members.map((a) => (
            <button key={a.id} className="lvt-list__row lvt-list__row--go" onClick={() => navigate({ kind: 'agent', id: a.id })}>
              <AgentAvatar agent={a} size={28} still />
              <span className="lvt-list__text">
                <span>{a.name}</span>
                {a.role && <small>{a.role}</small>}
              </span>
            </button>
          ))}
          {members.length === 0 && <span className="lvt-list__none">{L('Nenhum colega neste grupo ainda.', 'No colleague in this group yet.')}</span>}
        </div>
        <span className="lvt-card__note">{conv.people ? L('Só quem está aqui lê este grupo.', "Only whoever is here reads this group.") : L('Toda a empresa lê este grupo.', 'The whole company reads this group.')}</span>
        {mayEdit && (
          <button className="lv-btn lvt-wide" onClick={() => open('people')}>
            {L('Pôr mais alguém', 'Add someone')}
          </button>
        )}
        {mayEdit && (
          <button className="lv-btn lvt-wide" onClick={() => open('settings')}>
            {L('Ajustes do grupo', 'Group settings')}
          </button>
        )}
        {conv.people && !keeper && (
          <button className="lv-btn lv-btn--quiet lvt-wide lvt-leave" onClick={() => open('leave')}>
            {L('Sair do grupo', 'Leave the group')}
          </button>
        )}
      </section>

      <section className="lvt-card">
        <h2 className="lvt-card__title">{L('Rotinas do grupo', "The group's routines")}</h2>
        {routines.length === 0 && <span className="lvt-card__note">{L('Nenhuma rotina aqui ainda. Peça a um colega: "toda sexta, mande o resumo aqui".', 'No routine here yet. Ask a colleague: "every Friday, send the summary here".')}</span>}
        {routines.map((r) => {
          const who = state.agents.find((a) => a.id === r.agentId)
          const mine = r.scope !== 'channel' && r.owner === state.you
          const watching = !!r.watchers?.includes(state.you)
          return (
            <div key={r.id} className="lvt-routine">
              <button className="lvt-routine__what" onClick={() => navigate({ kind: 'rotina', id: r.id })}>
                <small>{scheduleWords(r.schedule)}</small>
                <span>{who ? `${who.name}: ${r.name}` : r.name}</span>
              </button>
              {r.scope === 'channel' ? (
                <label className="lvt-routine__watch">
                  <span>{L('Me avise', 'Tell me')}</span>
                  <Toggle on={watching} onChange={(on) => watchRoutine(r.id, on)} label={L('Me avise', 'Tell me')} />
                </label>
              ) : (
                <small className="lvt-routine__note">{mine ? L('É sua: avisa só você.', 'It is yours: it tells only you.') : L('É de outra pessoa do grupo.', "It is someone else's in the group.")}</small>
              )}
            </div>
          )
        })}
      </section>
    </aside>
  )
}

function PairSide({ conv, other, members, onGroup }: { conv: Conversation; other?: string; members: Agent[]; onGroup: () => void }): ReactNode {
  const state = useStore((s) => s)
  const name = other ? firstName(personName(state, other)) : L('a outra pessoa', 'the other person')
  void conv
  return (
    <aside className="lvt-gside" aria-label={L('Sobre esta conversa', 'About this conversation')}>
      <section className="lvt-card">
        <h2 className="lvt-card__title">{L('Quem lê esta conversa', 'Who reads this conversation')}</h2>
        <div className="lvt-list">
          <div className="lvt-list__row">
            <PersonFace id={state.you} size={28} />
            <span className="lvt-list__text">
              <span>{L('Você', 'You')}</span>
            </span>
          </div>
          {other && (
            <div className="lvt-list__row">
              <PersonFace id={other} size={28} />
              <span className="lvt-list__text">
                <span>{name}</span>
              </span>
            </div>
          )}
        </div>
        <span className="lvt-card__note">{L('No Tucano, ninguém mais abre esta conversa. Nem quem é dono, nem quem cuida.', 'In Tucano, no one else opens this conversation. Not the owner, not whoever looks after it.')}</span>
      </section>
      <section className="lvt-card">
        <h2 className="lvt-card__title">{L('Quando você chama um colega', 'When you call a colleague in')}</h2>
        <span className="lvt-card__note">{L('Ele lê esta conversa pra responder, e a resposta fica aqui, só pra vocês. Se ele precisar de um ok de outra pessoa, ela vê só o que ele quer fazer.', 'They read this conversation to answer, and the answer stays here, for the two of you. If they need an ok from someone else, that person sees only what they want to do.')}</span>
        {members.length > 0 && (
          <div className="lvt-agents lvt-agents--wrap">
            {members.slice(0, 6).map((a) => (
              <span key={a.id} className="lvt-agent-chip">
                <AgentAvatar agent={a} size={20} still /> {a.name}
              </span>
            ))}
          </div>
        )}
        {members.length === 0 && <span className="lvt-card__note">{L('Vocês não têm nenhum colega em comum pra chamar aqui.', "You two have no colleague in common to call in here.")}</span>}
      </section>
      <section className="lvt-card">
        <h2 className="lvt-card__title">{L('Precisa de mais gente?', 'Need more people?')}</h2>
        <span className="lvt-card__note">{L('Esta conversa é sempre de duas pessoas. Com mais gente, comece um grupo: ele começa vazio.', 'This conversation is always two people. With more, start a group: it starts empty.')}</span>
        <button className="lv-btn lvt-wide" onClick={onGroup}>
          {L(`Criar um grupo com ${name}`, `Make a group with ${name}`)}
        </button>
      </section>
    </aside>
  )
}

// The replies to one message, on the side: the message, what was answered, and a field to answer.
function Replies({ conv, rootId, members }: { conv: Conversation; rootId: string; members: Agent[] }): ReactNode {
  const root = useStore((s) => messageById(s, rootId, conv.id))
  const replies = useStore((s) => repliesOf(s, conv.id, rootId))
  const calledOnly = useStore(mentionsOnly)
  const latest = replies.at(-1)?.at
  useEffect(() => {
    if (!root) void loadThread(rootId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rootId, !root])
  useEffect(() => {
    seeThread(rootId)
    return () => seeThread(rootId)
  }, [rootId, latest])
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('.lv-sheet, .mention-menu, .lightbox')) openPanel(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return (
    <aside className="lvt-gside lvt-replies" aria-label={L('Respostas', 'Replies')}>
      <header className="lvt-replies__head">
        <h2 className="lvt-card__title">{L('Respostas', 'Replies')}</h2>
        <button className="lv-round" aria-label={L('Fechar as respostas', 'Close the replies')} onClick={() => openPanel(null)}>
          <Icon name="x" size={15} />
        </button>
      </header>
      <div className="lvt-replies__body lv-chat">
        <MessageList
          key={rootId}
          messages={replies}
          conversationId={conv.id}
          lead={
            root && (
              <div className="lvt-replies__root">
                <MessageRow message={root} grouped={false} />
              </div>
            )
          }
        />
      </div>
      <div className="lvt-replies__compose">
        <Composer conversationId={conv.id} threadId={rootId} members={members} placeholder={L('Responder a esta mensagem', 'Reply to this message')} plain />
        <span className="lvt-compose__hint">
          {conv.pair
            ? L('Só vocês leem. Um colega chamado aqui lê só esta mensagem e as respostas dela.', 'Only the two of you read it. A colleague called in here reads only this message and its replies.')
            : calledOnly && !conv.threads
              ? L('Todo o grupo pode ler. Um colega chamado aqui lê esta mensagem, as respostas dela e o que o grupo disse antes.', 'The whole group can read it. A colleague called in here reads this message, its replies and what the group said before.')
              : L('Todo o grupo pode ler. Um colega chamado aqui lê só esta mensagem e as respostas dela.', 'The whole group can read it. A colleague called in here reads only this message and its replies.')}
        </span>
      </div>
    </aside>
  )
}

// ---------- the sheets ----------

function GroupSettings({ conv, onClose, onLeave }: { conv: Conversation; onClose: () => void; onLeave: () => void }): ReactNode {
  const [name, setName] = useState(channelTitle(conv))
  const [topic, setTopicText] = useState(conv.topic ?? '')
  const [way, setWay] = useState<'chat' | 'each'>(conv.threads ? 'each' : 'chat')
  const calledOnly = useStore(mentionsOnly)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = (): void => {
    if (!name.trim() || busy) return
    setBusy(true)
    const jobs: Promise<void>[] = []
    if (name.trim() !== channelTitle(conv)) jobs.push(renameChannel(conv.id, '', name.trim()))
    if (topic.trim() !== (conv.topic ?? '')) jobs.push(setTopic(conv.id, topic.trim()))
    if ((way === 'each') !== !!conv.threads) jobs.push(setThreads(conv.id, way === 'each'))
    Promise.all(jobs)
      .then(onClose)
      .catch((e: unknown) => {
        setError(errorText(e))
        setBusy(false)
      })
  }
  return (
    <Sheet title={L('Ajustes do grupo', 'Group settings')} onClose={onClose} wide form={save}>
      <label className="lv-field">
        <span>{L('Nome', 'Name')}</span>
        <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="lv-field">
        <span>{L('Do que é o grupo', 'What the group is about')}</span>
        <input value={topic} maxLength={200} onChange={(e) => setTopicText(e.target.value)} />
      </label>
      {calledOnly ? (
        <div className="lvt-group">
          <span className="lvt-group__label">{L('Onde as respostas aparecem', 'Where the replies show')}</span>
          <span className="lvt-sheet__hint">{L('Com mais de uma pessoa no Tucano, um colega só faz algo quando alguém marca ele com @, e responde dentro daquela mensagem.', 'With more than one person in the Tucano, a colleague does something only when someone @s them, and answers inside that message.')}</span>
        </div>
      ) : (
      <div className="lvt-group" role="radiogroup" aria-labelledby="lvt-where">
        <span id="lvt-where" className="lvt-group__label">
          {L('Onde as respostas aparecem', 'Where the replies show')}
        </span>
        <Choice on={way === 'chat'} pick={() => setWay('chat')} title={L('Na conversa, uma embaixo da outra', 'In the conversation, one under the other')} text={L('Como num bate-papo. Bom pra grupo pequeno, com pouca gente pedindo.', 'Like a chat. Good for a small group, with few people asking.')} />
        <Choice on={way === 'each'} pick={() => setWay('each')} title={L('Cada mensagem guarda as respostas dela', 'Each message keeps its own replies')} text={L('A lista mostra só o que foi pedido. O que os colegas fazem fica dentro de cada mensagem.', 'The list shows only what was asked. What the colleagues do stays inside each message.')} />
        <span className="lvt-sheet__hint">{L('Nos dois jeitos, qualquer pessoa pode responder a uma mensagem em separado.', 'Either way, anyone can reply to one message apart.')}</span>
      </div>
      )}
      {conv.people && (
        <div className="lvt-sheet__row">
          <span>{L('Pra sair, escolha antes quem fica cuidando do grupo.', 'To leave, first pick who looks after the group.')}</span>
          <button type="button" className="lvt-danger-link" onClick={onLeave}>
            {L('Sair do grupo', 'Leave the group')}
          </button>
        </div>
      )}
      {error && <p className="lv-field__bad">{error}</p>}
      <div className="lvt-sheet__foot lvt-sheet__foot--row">
        <span className="lvt-sheet__hint">{L('Só quem cuida do grupo muda isto.', 'Only whoever looks after the group changes this.')}</span>
        <div className="lv-sheet__actions">
          <button type="button" className="lv-btn lv-btn--tall" onClick={onClose}>
            {L('Agora não', 'Not now')}
          </button>
          <button type="submit" className="lv-btn lv-btn--go lv-btn--tall" disabled={!name.trim() || busy}>
            {L('Salvar', 'Save')}
          </button>
        </div>
      </div>
    </Sheet>
  )
}

// Who is in the group: its people (or the whole company) and its colleagues.
function GroupPeople({ conv, onClose }: { conv: Conversation; onClose: () => void }): ReactNode {
  const state = useStore((s) => s)
  const others = othersOf(state)
  const team = state.agents.filter((a) => isTeam(a) && !a.archived)
  const [everyone, setEveryone] = useState(!conv.people)
  const [people, setPeople] = useState<string[]>(conv.people ? conv.people.map((p) => p.id).filter((p) => p !== state.you) : [])
  const [agents, setAgents] = useState<string[]>(conv.members)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // What was said to its people stays theirs: a closed group that had someone else doesn't open again.
  const locked = !!conv.people && conv.people.length > 1
  const flip = (list: string[], id: string, on: boolean): string[] => (on ? [...list, id] : list.filter((x) => x !== id))
  const save = (): void => {
    if (busy) return
    setBusy(true)
    const jobs: Promise<void>[] = []
    const was = conv.people ? conv.people.map((p) => p.id).filter((p) => p !== state.you) : null
    const next = everyone ? null : people
    // Whoever saves it stays in it: closing someone else's open group doesn't shut them out of it.
    if (JSON.stringify(was ? [...was].sort() : null) !== JSON.stringify(next ? [...next].sort() : null)) jobs.push(setChannelPeople(conv.id, next && [state.you, ...next]))
    if (JSON.stringify([...conv.members].sort()) !== JSON.stringify([...agents].sort())) jobs.push(setChannelMembers(conv.id, agents))
    Promise.all(jobs)
      .then(onClose)
      .catch((e: unknown) => {
        setError(errorText(e))
        setBusy(false)
      })
  }
  return (
    <Sheet title={L('Quem participa', "Who's in it")} lead={channelTitle(conv)} onClose={onClose} wide form={save}>
      <div className="lvt-group">
        <span className="lvt-group__label">{L('Pessoas', 'People')}</span>
        <div className="lvt-picks">
          <Pick on={everyone} disabled={locked} onChange={setEveryone}>
            <Icon name="users" size={15} /> {L('Toda a empresa', 'The whole company')}
          </Pick>
          {others.map((p) => (
            <Pick key={p.id} on={everyone || people.includes(p.id)} disabled={everyone} onChange={(on) => setPeople(flip(people, p.id, on))}>
              <PersonFace id={p.id} name={p.name} size={22} /> {firstName(p.name)}
            </Pick>
          ))}
        </div>
        {locked && <span className="lvt-sheet__hint">{L('Um grupo fechado que já teve outras pessoas não vira de toda a empresa: o que foi dito aqui foi dito só pra quem estava. Pra isso, crie um grupo novo.', "A closed group that had other people in it doesn't become the whole company's: what was said here was said to whoever was in it. For that, make a new group.")}</span>}
      </div>
      <div className="lvt-group">
        <span className="lvt-group__label">{L('Colegas', 'Colleagues')}</span>
        <div className="lvt-picks">
          {team.map((a) => (
            <Pick key={a.id} on={agents.includes(a.id)} onChange={(on) => setAgents(flip(agents, a.id, on))}>
              <AgentAvatar agent={a} size={22} still /> {a.name}
            </Pick>
          ))}
        </div>
      </div>
      <p className="lvt-sheet__hint">{everyone ? L('Toda a empresa lê o que for dito aqui.', 'The whole company reads what is said here.') : L('Quem você tirar deixa de ler o grupo na hora. Quem entrar lê tudo o que já foi dito.', 'Whoever you take out stops reading the group at once. Whoever comes in reads everything already said.')}</p>
      {/* Said plainly: an ok goes to whoever looks after the colleague, who sees what will be done to decide it. */}
      {!everyone && <p className="lvt-sheet__hint">{L('Os pedidos de ok dos colegas daqui vão pra quem cuida deles, mesmo de fora do grupo: essa pessoa vê o que vai ser feito, pra poder decidir.', 'The colleagues’ requests for an ok go to whoever looks after them, even from outside the group: that person sees what will be done, to decide it.')}</p>}
      {error && <p className="lv-field__bad">{error}</p>}
      <div className="lv-sheet__actions">
        <button type="button" className="lv-btn lv-btn--tall" onClick={onClose}>
          {L('Agora não', 'Not now')}
        </button>
        <button type="submit" className="lv-btn lv-btn--go lv-btn--tall" disabled={busy}>
          {L('Pronto', 'Done')}
        </button>
      </div>
    </Sheet>
  )
}

// Leaving a group. Whoever looks after it picks who does next (the person there the longest comes picked);
// its only person sets it aside; anyone else just leaves. `pass`: hand it on without leaving.
function LeaveGroup({ conv, onClose, pass }: { conv: Conversation; onClose: () => void; pass?: boolean }): ReactNode {
  const state = useStore((s) => s)
  const keeper = keepsChannel(state, conv)
  const others = (conv.people ?? []).filter((p) => p.id !== state.you)
  const [to, setTo] = useState(longestIn(conv, state.you) ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const name = channelTitle(conv)
  const chosen = to ? firstName(personName(state, to)) : ''
  const since = (t: number): string => new Date(t).toLocaleDateString(state.settings.language === 'en' ? 'en-US' : 'pt-BR', { day: 'numeric', month: 'long' })
  const go = (job: Promise<void>, then: () => void): void => {
    if (busy) return
    setBusy(true)
    job.then(then).catch((e: unknown) => {
      setError(errorText(e))
      setBusy(false)
    })
  }
  const away = (): void => {
    onClose()
    navigate({ kind: 'conversas' })
  }

  // The only person there: the group is set aside, nothing is deleted.
  if (!pass && others.length === 0)
    return (
      <Sheet title={L(`Sair do grupo ${name}?`, `Leave the group ${name}?`)} lead={L('Só você está neste grupo. Se sair, ele fica guardado. Nada é apagado.', "You are the only one in this group. If you leave, it is set aside. Nothing is deleted.")} onClose={onClose}>
        <div className="lvt-points">
          <Point icon="archive" title={L('O grupo sai da sua lista de conversas.', 'The group leaves your list of conversations.')} text={L('Ele vai pra Grupos guardados, no fim da lista.', 'It goes to Groups set aside, at the end of the list.')} />
          <Point icon="pause" title={L('Os colegas param de trabalhar nele.', 'The colleagues stop working in it.')} text={L('As rotinas deste grupo ficam paradas até ele voltar.', "This group's routines stay stopped until it comes back.")} />
          <Point icon="lock" title={L('Só você abre de novo.', 'Only you open it again.')} text={L('Tudo o que foi dito continua lá. Ninguém mais lê.', 'Everything that was said is still there. No one else reads it.')} />
        </div>
        {error && <p className="lv-field__bad">{error}</p>}
        <div className="lv-sheet__actions">
          <button type="button" className="lv-btn lv-btn--tall" onClick={onClose}>
            {L('Agora não', 'Not now')}
          </button>
          <button type="button" className="lv-btn lv-btn--go lv-btn--tall" disabled={busy} onClick={() => go(leaveChannel(conv.id), away)}>
            {L('Guardar o grupo', 'Set the group aside')}
          </button>
        </div>
      </Sheet>
    )

  // Not its keeper: out, and that is all.
  if (!pass && !keeper)
    return (
      <Sheet title={L(`Sair do grupo ${name}?`, `Leave the group ${name}?`)} lead={L('Você deixa de ler o grupo agora. Pra voltar, quem cuida dele precisa pôr você de novo.', 'You stop reading the group now. To come back, whoever looks after it has to add you again.')} onClose={onClose}>
        {error && <p className="lv-field__bad">{error}</p>}
        <div className="lv-sheet__actions">
          <button type="button" className="lv-btn lv-btn--tall" onClick={onClose}>
            {L('Agora não', 'Not now')}
          </button>
          <button type="button" className="lv-btn lv-btn--go lv-btn--tall" disabled={busy} onClick={() => go(leaveChannel(conv.id), away)}>
            {L('Sair do grupo', 'Leave the group')}
          </button>
        </div>
      </Sheet>
    )

  return (
    <Sheet
      title={pass ? L('Passar o grupo pra outra pessoa', 'Pass the group to someone else') : L(`Sair do grupo ${name}?`, `Leave the group ${name}?`)}
      lead={pass ? L('Escolha quem fica cuidando dele. Você continua no grupo.', 'Pick who looks after it. You stay in the group.') : L('Você cuida deste grupo. Antes de sair, escolha quem fica cuidando dele.', 'You look after this group. Before leaving, pick who looks after it.')}
      onClose={onClose}
      wide
    >
      <div className="lvt-group" role="radiogroup" aria-labelledby="lvt-next">
        <span id="lvt-next" className="lvt-group__label">
          {L('Quem cuida do grupo agora', 'Who looks after the group now')}
        </span>
        {others.map((p, i) => {
          const person = state.people.find((x) => x.id === p.id)
          return (
            <button key={p.id} type="button" role="radio" aria-checked={to === p.id} className={`lvt-choice lvt-choice--person ${to === p.id ? 'is-on' : ''}`} onClick={() => setTo(p.id)}>
              <span className="lvt-choice__dot" aria-hidden>
                <span />
              </span>
              <PersonFace id={p.id} size={36} />
              <span className="lvt-choice__text">
                <strong>{personName(state, p.id)}</strong>
                <span>{[person ? personLine(person) : '', L(`desde ${since(p.since)}`, `since ${since(p.since)}`)].filter(Boolean).join(' · ')}</span>
              </span>
              {i === 0 && <span className="lvt-tag">{L('Há mais tempo aqui', 'Here the longest')}</span>}
            </button>
          )
        })}
      </div>
      <div className="lvt-points">
        <Point icon="user" text={L(`${chosen} passa a pôr e tirar gente e a mudar os ajustes, e recebe um aviso.`, `${chosen} gets to add and remove people and change the settings, and is told.`)} />
        {!pass && <Point icon="lock" text={L('Depois de sair, você não lê mais este grupo. Nem sendo quem é dono do Tucano.', "After leaving, you no longer read this group. Not even as the Tucano's owner.")} />}
      </div>
      {error && <p className="lv-field__bad">{error}</p>}
      <div className="lv-sheet__actions">
        <button type="button" className="lv-btn lv-btn--tall" onClick={onClose}>
          {L('Agora não', 'Not now')}
        </button>
        <button type="button" className="lv-btn lv-btn--go lv-btn--tall" disabled={!to || busy} onClick={() => (pass ? go(passChannel(conv.id, to), onClose) : go(leaveChannel(conv.id, to), away))}>
          {pass ? L(`Passar pra ${chosen}`, `Pass it to ${chosen}`) : L(`Passar pra ${chosen} e sair`, `Pass it to ${chosen} and leave`)}
        </button>
      </div>
    </Sheet>
  )
}

function Point({ icon, title, text }: { icon: 'archive' | 'pause' | 'lock' | 'user'; title?: string; text: string }): ReactNode {
  return (
    <div className="lvt-point">
      <span className="lvt-point__icon" aria-hidden>
        <Icon name={icon} size={17} />
      </span>
      <span className="lvt-point__text">
        {title && <strong>{title}</strong>}
        <span>{text}</span>
      </span>
    </div>
  )
}
