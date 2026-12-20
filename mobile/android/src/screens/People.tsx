import { useEffect, useRef, useState, type ReactElement } from 'react'
import { ActivityIndicator, Pressable, ScrollView, Share, Text, View, type StyleProp, type ViewStyle } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import QRCodeSvg from 'react-native-qrcode-svg'
import { useNav } from '../app/Nav'
import { Servers } from '../app/Servers'
import { Refusal, type Store, useStore } from '../app/Store'
import { obj, plain, type Person } from '../core/Models'
import { PersonFace } from '../ui/Components'
import { BigButton, GroupLabel, Icon, IconTile, Icons, QuietButton, SoftButton, card } from '../ui/Design'
import { L10n, t } from '../ui/L10n'
import { Confirm, Screen, Sheet } from '../ui/Scaffolds'
import { alpha, body, display, useTheme } from '../ui/Theme'
import { LocalServersHolder } from './Home'
import { NameSheet } from './Join'
import { DropdownMenu, FormColumn, FormPicker, FormRow, FormSection, MenuChoice, Refreshable, rememberHaptics } from './TeamKit'
import { YouDateTimeDialog, youCopy } from './YouForms'

// A Tucano shared by several people (src/core/people.ts): who they are, covering for each other,
// and inviting someone. (People.swift; the questions agents ask people are in Asked.tsx.)

/** Who has access, who covers for me while I'm away, and (admins) inviting someone. (PeopleScreen) */
export function PeopleScreen() {
  const store = useStore()
  const nav = useNav()
  const T = useTheme()
  const [inviting, setInviting] = useState(false)
  const invite = t('Convidar')
  return (
    <Screen
      title={t('Pessoas')}
      onBack={() => nav.back()}
      actions={
        store.isAdmin ? (
          <Pressable
            onPress={() => setInviting(true)}
            accessibilityRole="button"
            accessibilityLabel={invite}
            android_ripple={{ color: alpha(T.text, 0.12) }}
            style={{ width: 44, height: 44, borderRadius: 22, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}
          >
            <Icon name={Icons.PersonAdd} size={22} color={T.actionText} />
          </Pressable>
        ) : null
      }
    >
      <Refreshable onRefresh={() => store.reload()} style={{ flex: 1 }}>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 32 }}>
          <PeopleContent inviting={inviting} onInviting={setInviting} />
        </ScrollView>
      </Refreshable>
    </Screen>
  )
}

/**
 * The people, as soft cards: me (and who covers for me), the team, and leaving. Its own sheets and
 * dialogs come with it, so a screen can show it inside its own scroll (the Team tab's Pessoas). (PeopleContent)
 */
export function PeopleContent({ inviting = false, onInviting = () => {} }: { inviting?: boolean; onInviting?: (on: boolean) => void }) {
  const store = useStore()
  const T = useTheme()
  const [leaving, setLeaving] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [covering, setCovering] = useState(false)
  const [editingMe, setEditingMe] = useState(false)
  const [removing, setRemoving] = useState<Person | null>(null)
  const [menuFor, setMenuFor] = useState<string | null>(null)

  const me = store.me
  const others = store.people.filter((p) => p.id !== store.you)
  const canCover = store.people.length >= 2
  const chevron = Icons.AutoMirrored.Rounded.KeyboardArrowRight

  return (
    <>
      <View style={{ gap: 10 }}>
        {me != null ? (
          <>
            <GroupLabel text={t('Você')} />
            <View style={card(T)}>
              <Pressable
                onPress={() => setEditingMe(true)}
                accessible
                accessibilityRole="button"
                accessibilityLabel={t('Mudar seu nome')}
                style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12 }}
              >
                <PersonFace person={me} size={44} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[body(17, 'bold'), { color: T.text }]}>{me.name.length > 0 ? me.name : t('Você')}</Text>
                  <Text numberOfLines={2} style={[body(13), { color: T.text3 }]}>
                    {[role(me.role), me.about.length > 0 ? me.about : null].filter((x): x is string => x != null).join(' · ')}
                  </Text>
                </View>
                <Icon name={chevron} size={20} color={T.text3} />
              </Pressable>
              <Pressable
                onPress={() => setCovering(true)}
                disabled={!canCover}
                accessibilityRole="button"
                accessibilityState={{ disabled: !canCover }}
                style={{ marginTop: 6, minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, opacity: canCover ? 1 : 0.5 }}
              >
                <IconTile icon={Icons.ManageAccounts} size={40} />
                <Text style={[body(15, 'semibold'), { color: T.text, flex: 1 }]}>{t('Quem me cobre')}</Text>
                <Text numberOfLines={1} style={[body(14), { color: T.text3, flexShrink: 1 }]}>{coverLine(store, me)}</Text>
                <Icon name={chevron} size={20} color={T.text3} />
              </Pressable>
            </View>
            <Text style={[body(13), { color: T.text3, paddingHorizontal: 4 }]}>
              {t('Enquanto você estiver fora, quem te cobre responde às perguntas e decide as aprovações que seriam suas.')}
            </Text>
          </>
        ) : null}

        <GroupLabel text={t('No time')} style={{ paddingTop: 14 }} />
        <View style={card(T)}>
          {others.map((p) => {
            // An admin takes someone out of the Tucano (abuse, or they left the company).
            const removable = store.isAdmin && p.role !== 'owner'
            const coverer = store.person(p.covering())
            const covered = coverer != null ? [t('coberto por %@', coverer.firstName), p.delegateUntil ? new Date(p.delegateUntil).toLocaleString(L10n.locale, {day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}) : null].filter(Boolean).join(' · ') : null
            return (
              <Pressable
                key={p.id}
                disabled={!removable}
                onPress={() => {}}
                onLongPress={removable ? () => setMenuFor(p.id) : undefined}
                style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12 }}
              >
                <PersonFace person={p} size={40} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[body(15, 'semibold'), { color: T.text }]}>{p.name}</Text>
                  <Text numberOfLines={2} style={[body(13), { color: T.text3 }]}>
                    {[role(p.role), p.about.length > 0 ? p.about : null, covered].filter((x): x is string => x != null).join(' · ')}
                  </Text>
                </View>
                {removable ? (
                  <View>
                    <Pressable
                      onPress={() => setMenuFor(p.id)}
                      accessibilityRole="button"
                      accessibilityLabel={t('Mais sobre %@', p.name)}
                      android_ripple={{ color: alpha(T.text, 0.12) }}
                      style={{ width: 44, height: 44, borderRadius: 22, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}
                    >
                      <Icon name={Icons.MoreHoriz} size={20} color={T.text2} />
                    </Pressable>
                    <DropdownMenu expanded={menuFor === p.id} onDismissRequest={() => setMenuFor(null)} containerColor={T.panel}>
                      <MenuChoice
                        title={t('Remover do Tucano')}
                        icon={Icons.PersonRemove}
                        destructive
                        onClick={() => {
                          setMenuFor(null)
                          setRemoving(p)
                        }}
                      />
                    </DropdownMenu>
                  </View>
                ) : null}
              </Pressable>
            )
          })}
          {others.length === 0 ? (
            <View style={{ minHeight: 44, justifyContent: 'center' }}>
              <Text style={[body(15), { color: T.text3 }]}>{t('Só você por enquanto.')}</Text>
            </View>
          ) : null}
          {store.isAdmin ? (
            <Pressable
              onPress={() => onInviting(true)}
              accessibilityRole="button"
              style={{ marginTop: others.length === 0 ? 2 : 6, minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12 }}
            >
              <IconTile icon={Icons.PersonAdd} size={40} />
              <Text style={[body(15, 'bold'), { color: T.actionText }]}>{t('Chamar alguém do time')}</Text>
            </Pressable>
          ) : null}
        </View>

        <View style={{ paddingTop: 18, gap: 8 }}>
          {store.isOwner ? (
            <Text style={[body(13), { color: T.text3, paddingHorizontal: 4 }]}>
              {t(
                'Este Tucano é seu: ele não tem como sair de você. Pra apagar tudo, desligue o servidor e apague a pasta de dados dele. Neste celular, dá pra só esquecer o servidor em Você › Trocar de servidor.',
              )}
            </Text>
          ) : (
            <>
              <SoftButton title={t('Sair deste Tucano')} style={{ alignSelf: 'stretch' }} color={T.chip} text={T.danger} onClick={() => setLeaving(true)} />
              <Text style={[body(13), { color: T.text3, paddingHorizontal: 4 }]}>
                {t('Seu acesso acaba na hora, em todos os aparelhos. Suas conversas diretas, memórias e rotinas são apagadas. O que você disse nos canais fica com o time.')}
              </Text>
            </>
          )}
          {problem != null ? <Text style={[body(13), { color: T.danger, paddingHorizontal: 4 }]}>{problem}</Text> : null}
        </View>
      </View>

      {leaving ? (
        <Confirm
          title={t('Sair deste Tucano?')}
          message={t('Suas conversas diretas, memórias e rotinas vão embora agora, e não dá pra desfazer. Pra voltar, só com um convite novo.')}
          action={t('Sair e apagar meus dados')}
          destructive
          onDismiss={() => setLeaving(false)}
          onConfirm={() =>
            store.launch(async () => {
              try {
                await store.leave()
                // This phone forgets the server: its key (the access is gone anyway).
                const servers = LocalServersHolder.servers ?? (await Servers.load())
                servers.forget(store.server)
              } catch (e) {
                if (e instanceof Refusal) setProblem(e.why)
                else throw e
              }
            })
          }
        />
      ) : null}
      {removing != null ? (
        <Confirm
          title={t('Remover %@ do Tucano?', removing.name)}
          message={t('O acesso acaba na hora, em todos os aparelhos dessa pessoa.')}
          action={t('Remover')}
          destructive
          onDismiss={() => setRemoving(null)}
          onConfirm={() => {
            const id = removing.id
            store.launch(async () => {
              try {
                await store.request('removePerson', { id })
              } catch (e) {
                if (e instanceof Refusal) setProblem(e.why)
                else throw e
              }
            })
          }}
        />
      ) : null}
      {inviting ? <InviteMaker onDismiss={() => onInviting(false)} /> : null}
      {covering ? <CoverSheet onDismiss={() => setCovering(false)} /> : null}
      {editingMe ? <NameSheet onDismiss={() => setEditingMe(false)} /> : null}
    </>
  )
}

function role(r: string): string | null {
  switch (r) {
    case 'owner': return t('dono')
    case 'admin': return t('admin')
    case 'member': return t('membro')
    default: return null
  }
}

/** A date as the phone writes it, with these parts (Android's getBestDateTimePattern). */
function dateText(ms: number, options: Intl.DateTimeFormatOptions): string {
  try {
    return new Intl.DateTimeFormat(L10n.locale, options).format(new Date(ms))
  } catch {
    return new Date(ms).toDateString()
  }
}

/** "15 de nov", "Nov 15": a day and its month, short. */
function dayMonth(ms: number): string {
  return dateText(ms, { day: 'numeric', month: 'short' })
}

function coverLine(store: Store, me: Person): string {
  const to = me.covering()
  if (to == null) return t('ninguém')
  const until = me.delegateUntil
  if (until == null) return t('ninguém')
  return t('%@ até %@', store.name(to), dayMonth(until))
}

/** A calendar day: that day's midnight, here. */
function dayOf(ms: number): Date {
  const d = new Date(ms)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

/** Someone answers and approves for me until a day; or no one. (CoverSheet) */
export function CoverSheet({ onDismiss }: { onDismiss: () => void }) {
  const store = useStore()
  const T = useTheme()
  const me = useRef(store.me).current
  const [who, setWho] = useState(me?.covering() ?? '')
  const [until, setUntil] = useState<Date>(() => {
    const ms = me != null && me.covering() != null ? me.delegateUntil : null
    if (ms != null) return dayOf(ms)
    const d = dayOf(Date.now())
    d.setDate(d.getDate() + 7)
    return d
  })
  const [problem, setProblem] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)

  const save = () => {
    store.launch(async () => {
      try {
        const end = new Date(until.getFullYear(), until.getMonth(), until.getDate(), 23, 59).getTime()
        await store.delegate(who.length > 0 ? who : null, who.length === 0 ? null : end)
        onDismiss()
      } catch (e) {
        if (e instanceof Refusal) setProblem(e.why)
        else throw e
      }
    })
  }

  const options: [string, string][] = [['', t('Ninguém')], ...store.people.filter((p) => p.id !== store.you).map((p): [string, string] => [p.id, p.name])]
  return (
    <Sheet onDismiss={onDismiss} title={t('Quem me cobre')} confirm={t('Salvar')} onConfirm={save}>
      <FormColumn>
        <FormSection>
          <FormPicker title={t('Quem')} selected={who} options={options} onSelect={setWho} />
          {who.length > 0 ? (
            <FormRow onClick={() => setPicking(true)}>
              <Text style={[body(16), { color: T.text, flex: 1 }]}>{t('Até')}</Text>
              <Text style={[body(16, 'medium'), { color: T.text, backgroundColor: T.chip, borderRadius: 999, overflow: 'hidden', paddingHorizontal: 12, paddingVertical: 6 }]}>
                {dateText(until.getTime(), { day: 'numeric', month: 'short', year: 'numeric' })}
              </Text>
            </FormRow>
          ) : null}
          {problem != null ? <Text style={[body(15), { color: T.danger, paddingVertical: 12 }]}>{problem}</Text> : null}
        </FormSection>
      </FormColumn>
      {picking ? (
        <YouDateTimeDialog
          mode="date"
          value={until}
          minimumDate={new Date(Date.now() - 1000)}
          onPick={(d) => setUntil(new Date(d.getFullYear(), d.getMonth(), d.getDate()))}
          onDismiss={() => setPicking(false)}
        />
      ) : null}
    </Sheet>
  )
}

/**
 * An admin invites someone: a link good once, for a week, to send however they like, or a QR code
 * for someone right there. The link is made as the sheet opens, and again for another role. (InviteMaker)
 */
export function InviteMaker({ onDismiss }: { onDismiss: () => void }) {
  const store = useStore()
  const T = useTheme()
  const insets = useSafeAreaInsets()
  const haptics = rememberHaptics()
  const [role, setRole] = useState('member')
  const [link, setLink] = useState<string | null>(null)
  const [qr, setQr] = useState<ReactElement | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [attempt, setAttempt] = useState(0)

  // The link, made for the role chosen: a new choice cancels the one on its way (that one's link loses).
  useEffect(() => {
    let active = true
    setLink(null)
    setQr(null)
    setProblem(null)
    void (async () => {
      try {
        const code = plain(obj(await store.request('createInvite', { role }))?.code)
        if (code === undefined) throw new Refusal(t('O servidor não devolveu o convite.'))
        if (!active) return
        const u = new URL(store.server.origin)
        u.pathname = '/'
        u.search = ''
        u.hash = ''
        u.searchParams.append('invite', code)
        const url = u.toString()
        setLink(url)
        setQr(QRCode.image(url))
      } catch (e) {
        if (active && e instanceof Refusal) setProblem(e.why)
      }
    })()
    return () => {
      active = false
    }
  }, [role, attempt, store])
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])

  return (
    <Sheet onDismiss={onDismiss} cancel={null} confirm={t('Fechar')} onConfirm={onDismiss}>
      <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 4, paddingBottom: 16 }}>
        <Text style={[display(30, 'black'), { color: T.text }]}>{t('Chame seu time')}</Text>
        <Text style={[body(15), { color: T.text2, paddingTop: 8 }]}>{t('Cada pessoa tem conversas próprias com os agentes, e as perguntas e aprovações que são dela.')}</Text>
        <Text style={[body(14, 'semibold'), { color: T.text2, paddingTop: 20 }]}>{t('Entra como')}</Text>
        <View style={{ paddingTop: 8, flexDirection: 'row', gap: 8 }}>
          <RoleCard
            id="member"
            title={t('Membro')}
            detail={t('Conversa e pede')}
            chosen={role}
            style={{ flex: 1 }}
            pick={(r) => {
              haptics.selection()
              setRole(r)
            }}
          />
          {store.isOwner ? (
            <RoleCard
              id="admin"
              title={t('Admin')}
              detail={t('Também cria agentes')}
              chosen={role}
              style={{ flex: 1 }}
              pick={(r) => {
                haptics.selection()
                setRole(r)
              }}
            />
          ) : null}
        </View>
        <View style={[card(T), { marginTop: 18, flexDirection: 'row', alignItems: 'center', gap: 16 }]}>
          <View style={{ width: 112, height: 112, alignItems: 'center', justifyContent: 'center' }}>
            {qr != null ? (
              <View accessible accessibilityRole="image" accessibilityLabel={t('QR code do convite')} style={{ width: 112, height: 112, borderRadius: 12, overflow: 'hidden' }}>
                {qr}
              </View>
            ) : problem == null ? (
              <ActivityIndicator color={T.text3} size="small" style={{ width: 24, height: 24 }} />
            ) : (
              <Pressable
                onPress={() => setAttempt((n) => n + 1)}
                accessibilityRole="button"
                accessibilityLabel={t('Tentar de novo')}
                android_ripple={{ color: alpha(T.text, 0.12) }}
                style={{ width: 44, height: 44, borderRadius: 22, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}
              >
                <Icon name={Icons.Refresh} size={26} color={T.actionText} />
              </Pressable>
            )}
          </View>
          <Text style={[body(14), { color: T.text2, flex: 1 }]}>{t('Do lado? Peça pra pessoa apontar a câmera do celular aqui.')}</Text>
        </View>
        {problem != null ? <Text style={[body(13), { color: T.danger, paddingTop: 10 }]}>{problem}</Text> : null}
      </ScrollView>
      <View style={{ alignSelf: 'stretch', backgroundColor: T.bg, paddingHorizontal: 22, paddingTop: 8, paddingBottom: 6 + insets.bottom, alignItems: 'center', gap: 4 }}>
        <BigButton
          title={t('Mandar o convite')}
          icon={Icons.IosShare}
          enabled={link != null}
          onClick={() => {
            const l = link
            if (l == null) return
            void Share.share({ message: t('Entre no nosso Tucano por este link (vale uma vez, por 7 dias)') + '\n' + l }).catch(() => {})
          }}
        />
        <QuietButton
          title={copied ? t('Link copiado') : t('Copiar o link')}
          color={T.text}
          enabled={link != null}
          onClick={() => {
            const l = link
            if (l == null) return
            youCopy(l)
            haptics.success()
            setCopied(true)
          }}
        />
        <Text style={[body(13), { color: T.text3 }]}>{t('Vale por 7 dias, pra uma pessoa.')}</Text>
      </View>
    </Sheet>
  )
}

function RoleCard({ id, title, detail, chosen, style, pick }: { id: string; title: string; detail: string; chosen: string; style?: StyleProp<ViewStyle>; pick: (id: string) => void }) {
  const T = useTheme()
  const on = chosen === id
  return (
    <Pressable
      onPress={() => {
        if (!on) pick(id)
      }}
      accessible
      accessibilityRole="radio"
      accessibilityState={{ selected: on, checked: on }}
      style={[{ minHeight: 56, borderRadius: 20, overflow: 'hidden', backgroundColor: on ? T.ink : T.sunk, paddingHorizontal: 14, paddingVertical: 12, gap: 2 }, style]}
    >
      <Text style={[body(15, 'bold'), { color: on ? T.onInk : T.text }]}>{title}</Text>
      <Text style={[body(12), { color: on ? alpha(T.onInk, 0.75) : T.text2 }]}>{detail}</Text>
    </Pressable>
  )
}

/** A QR code, drawn sharp: ink modules on the paper, so a camera reads it in dark mode too. (QRCode) */
export const QRCode = {
  INK: '#1d1a16',
  PAPER: '#fffdf9',

  /** The code of this text, `size` across (one module of margin), or null when it can't be made. */
  image(text: string, size = 112): ReactElement | null {
    if (text.length === 0) return null
    return <QRCodeSvg value={text} size={size} color={QRCode.INK} backgroundColor={QRCode.PAPER} ecl="M" quietZone={Math.max(1, Math.round(size / 35))} />
  },
}
