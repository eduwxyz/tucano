// Chamar alguém, in Leve with a team: the sheet that makes an invite (what the person does, the role, what
// they see) and then shows its link, once; and the sheet before the very first invite, which says what
// changes when a Tucano that was one person's gets a second one.
import { useState, type ReactNode } from 'react'
import { L } from '../../../../../shared/lang'
import { EVERYTHING } from '../../../../../shared/access'
import type { PersonAccess } from '../../../../../shared/types'
import { amOwner, createInvite, inviteLink, openExternal, toast, useStore } from '../../../store'
import { Icon, type IconName } from '../../ui'
import { message as errorText } from '../../Invite'
import { startWithTuca } from '../Home'
import { Sheet, roleLine, roleWords } from './bits'
import { AccessPicker } from './PeopleAccess'
import { inviteMail, tidyAccess } from './people-data'

// Two steps: the invite, then its link. `onMade`: an invite exists now (the page lists it).
export function InviteSheet({ onClose, onMade }: { onClose: () => void; onMade: () => void }): ReactNode {
  const owner = useStore(amOwner)
  const [about, setAbout] = useState('')
  const [role, setRole] = useState<'member' | 'admin'>('member')
  const [access, setAccess] = useState<PersonAccess>(EVERYTHING)
  const [made, setMade] = useState<{ link: string; summary: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const make = (): void => {
    if (busy) return
    setBusy(true)
    setError('')
    const sees = tidyAccess(access)
    const cut = role === 'member' && sees.mode === 'picked'
    createInvite(role, about.trim(), undefined, cut ? sees : undefined)
      .then((r) => {
        const what = about.trim() || L('Sem função dita', 'No job said')
        setMade({ link: inviteLink(r.code), summary: `${what} · ${roleWords(role)} · ${cut ? L('vê só o que você escolheu', 'sees only what you picked') : L('vê tudo', 'sees everything')}` })
        onMade()
      })
      .catch((e: unknown) => setError(errorText(e)))
      .finally(() => setBusy(false))
  }
  if (made) return <InviteReady link={made.link} summary={made.summary} onClose={onClose} />
  return (
    <Sheet title={L('Chamar alguém', 'Invite someone')} lead={L('Você cria um convite e manda pra pessoa. A pessoa abre, diz o nome e entra.', 'You make an invite and send it to the person. They open it, say their name and come in.')} onClose={onClose} wide form={make}>
      <label className="lv-field">
        <span>{L('O que a pessoa faz', 'What the person does')}</span>
        <input autoFocus value={about} maxLength={200} placeholder={L('Financeiro, vendas, atendimento…', 'Finance, sales, support…')} onChange={(e) => setAbout(e.target.value)} />
        <span>{L('O time lê isso pra saber com quem está falando.', 'The team reads this to know who they are talking to.')}</span>
      </label>

      <div className="lvt-group">
        <span className="lvt-group__label">{L('Papel', 'Role')}</span>
        {owner ? (
          <div className="lvt-proles" role="radiogroup" aria-label={L('Papel', 'Role')}>
            {(['member', 'admin'] as const).map((r) => (
              <button key={r} type="button" role="radio" aria-checked={role === r} className={`lvt-prole ${role === r ? 'is-on' : ''}`} onClick={() => setRole(r)}>
                <strong>{roleWords(r)}</strong>
                <span>{roleLine(r)}</span>
              </button>
            ))}
          </div>
        ) : (
          <span className="lvt-psees__note">
            <strong>{roleWords('member')}.</strong> {roleLine('member')} {L('Só quem é dono do Tucano chama alguém pra cuidar dele.', "Only the Tucano's owner invites someone to look after it.")}
          </span>
        )}
      </div>

      <div className="lvt-group">
        <span className="lvt-group__label">{L('O que a pessoa vê', 'What the person sees')}</span>
        {role === 'member' ? (
          <AccessPicker value={access} onChange={setAccess} label={L('O que a pessoa vê', 'What the person sees')} />
        ) : (
          <span className="lvt-plocked">{L('Quem cuida do Tucano sempre vê todas as áreas e todos os colegas. Grupos fechados e conversas, só os que participa.', 'Whoever looks after Tucano always sees every area and every colleague. Closed groups and conversations, only the ones they are in.')}</span>
        )}
      </div>

      {error && <p className="lv-field__bad">{error}</p>}
      <div className="lv-sheet__actions">
        <button type="button" className="lv-btn lv-btn--tall" onClick={onClose}>
          {L('Agora não', 'Not now')}
        </button>
        <button type="submit" className="lv-btn lv-btn--go lv-btn--tall" disabled={busy}>
          {L('Criar o convite', 'Make the invite')}
        </button>
      </div>
    </Sheet>
  )
}

// "O convite está pronto": the link, shown this once (the engine keeps only what proves it, not the link).
export function InviteReady({ link, summary, onClose }: { link: string; summary: string; onClose: () => void }): ReactNode {
  const place = useStore((s) => s.settings.workspaceLabel ?? '')
  const [copied, setCopied] = useState(false)
  const copy = (): void =>
    void navigator.clipboard.writeText(link).then(
      () => (setCopied(true), setTimeout(() => setCopied(false), 1600)),
      () => toast(L('Não consegui copiar. Selecione o link e copie.', "I couldn't copy. Select the link and copy it."))
    )
  return (
    <Sheet title={L('O convite está pronto', 'The invite is ready')} onClose={onClose} wide>
      <p className="lvt-pready">
        <span className="lvt-pready__check" aria-hidden>
          <Icon name="check" size={15} />
        </span>
        {summary}
      </p>
      <div className="lvt-plink">
        <input readOnly value={link} aria-label={L('Link do convite', 'Invite link')} onFocus={(e) => e.target.select()} />
        <button type="button" onClick={copy}>
          <Icon name={copied ? 'check' : 'copy'} size={15} /> {copied ? L('Copiado', 'Copied') : L('Copiar', 'Copy')}
        </button>
      </div>
      <p className="lvt-sheet__lead">{L('Vale uma vez, por 7 dias. A pessoa abre, diz o nome e entra.', 'It works once, for 7 days. The person opens it, says their name and comes in.')}</p>
      <p className="lvt-sheet__hint">{L('Copie agora: o link não aparece de novo. Enquanto ninguém usar, o convite fica em Pessoas, com Cancelar.', "Copy it now: the link isn't shown again. Until someone uses it, the invite stays in People, with Cancel.")}</p>
      <div className="lv-sheet__actions">
        <button type="button" className="lv-btn lv-btn--tall" onClick={() => openExternal(inviteMail(link, place))}>
          <Icon name="mail" size={15} /> {L('Mandar por e-mail', 'Send by e-mail')}
        </button>
        <button type="button" className="lv-btn lv-btn--go lv-btn--tall" onClick={onClose}>
          {L('Pronto', 'Done')}
        </button>
      </div>
    </Sheet>
  )
}

function Point({ icon, tone, title, children }: { icon: IconName; tone: 'good' | 'blue' | 'go'; title: string; children: ReactNode }): ReactNode {
  return (
    <div className="lvt-point">
      <span className={`lvt-point__icon lvt-point__icon--${tone}`} aria-hidden>
        <Icon name={icon} size={17} />
      </span>
      <span className="lvt-point__text">
        <strong>{title}</strong>
        {children}
      </span>
    </div>
  )
}

// "Antes de chamar a primeira pessoa". `server`: this Tucano is on a server, so a team can exist here;
// on a computer alone it can't, and the sheet says so and ends there.
export function FirstInviteSheet({ server, onClose, onContinue }: { server: boolean; onClose: () => void; onContinue: () => void }): ReactNode {
  return (
    <Sheet
      title={L('Antes de chamar a primeira pessoa', 'Before inviting the first person')}
      lead={server ? L('Até aqui o Tucano era só seu. Três coisas pra saber antes de mais alguém entrar.', 'So far this Tucano was yours alone. Three things to know before someone else comes in.') : L('Até aqui o Tucano era só seu. Duas coisas pra saber antes de mais alguém entrar.', 'So far this Tucano was yours alone. Two things to know before someone else comes in.')}
      onClose={onClose}
      wide
      id="lvt-first-invite"
    >
      <div className="lvt-points">
        <Point icon="lock" tone="good" title={L('Suas conversas continuam só suas', 'Your conversations stay yours alone')}>
          <span>{L('O que você falou com o Tuca e com cada colega até hoje, ninguém mais abre no Tucano. Nada é apagado.', 'What you said to Tuca and to each colleague so far, no one else opens in Tucano. Nothing is deleted.')}</span>
        </Point>
        <Point icon="server" tone="blue" title={server ? L('Este Tucano já está num servidor', 'This Tucano is already on a server') : L('Um time precisa do Tucano num servidor', 'A team needs Tucano on a server')}>
          <span>
            {server
              ? L('Um time só existe num Tucano num servidor, o seu ou na nuvem, porque ele precisa ficar ligado pra todos. Este já fica.', 'A team only exists in a Tucano on a server, your own or in the cloud, because it has to stay on for everyone. This one does.')
              : L('Um time só existe num Tucano num servidor, o seu ou na nuvem, porque ele precisa ficar ligado pra todos. O Tucano do computador é de uma pessoa só.', 'A team only exists in a Tucano on a server, your own or in the cloud, because it has to stay on for everyone. The Tucano on a computer is for one person only.')}
          </span>
          {!server && (
            <button type="button" className="lv-link lvt-point__link" onClick={() => (onClose(), void startWithTuca(L('Como eu ponho o Tucano num servidor pra chamar outras pessoas? ', 'How do I put Tucano on a server to invite other people? ')))}>
              {L('Perguntar pro Tuca como pôr num servidor', 'Ask Tuca how to put it on a server')}
            </button>
          )}
        </Point>
        {server && (
          <Point icon="book" tone="go" title={L('O que o time sabe: o que veio das suas conversas fica com você', 'What the team knows: what came from your conversations stays with you')}>
            <span>
              {L(
                'Nada é apagado. As páginas que vieram das suas conversas ficam guardadas só com você, até você liberar cada uma pro time. O que foi dito nos grupos até hoje e o histórico antigo das páginas também ficam só com você, e os resumos dos grupos são refeitos sem nada das suas conversas.',
                'Nothing is deleted. The pages that came from your conversations are kept for you alone, until you release each one to the team. What was said in the groups so far and the pages’ older history also stay with you alone, and the groups’ summaries are redone with nothing from your conversations.'
              )}
            </span>
            <span>{L('Por enquanto, liberar uma página é no modo Completo, em Wiki: Liberar pro time.', 'For now, releasing a page is in Complete mode, under Wiki: Release to the team.')}</span>
          </Point>
        )}
      </div>
      <div className="lv-sheet__actions">
        {server ? (
          <>
            <button type="button" className="lv-btn lv-btn--tall" onClick={onClose}>
              {L('Agora não', 'Not now')}
            </button>
            <button type="button" className="lv-btn lv-btn--go lv-btn--tall" onClick={onContinue}>
              {L('Continuar', 'Continue')}
            </button>
          </>
        ) : (
          <button type="button" className="lv-btn lv-btn--go lv-btn--tall" onClick={onClose}>
            {L('Entendi', 'Got it')}
          </button>
        )}
      </div>
    </Sheet>
  )
}
