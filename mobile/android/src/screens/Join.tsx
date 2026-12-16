import { useEffect, useRef, useState } from 'react'
import { useKeyboardHeight } from '../ui/Scaffolds'
import { Animated, BackHandler, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Image } from 'expo-image'
import type { Server, Servers } from '../app/Servers'
import { redeemErrorWords } from '../app/Servers'
import { useStore } from '../app/Store'
import { Person } from '../core/Models'
import { Pairing } from '../core/Pairing'
import { PersonFace } from '../ui/Components'
import { BigButton, BigField, Chip, Field, Flow, Icon, Icons } from '../ui/Design'
import { t } from '../ui/L10n'
import { Sheet } from '../ui/Scaffolds'
import { alpha, body, display, useTheme } from '../ui/Theme'
import { OnboardingBar, OnboardingMemo } from './StartPieces'

const toucan = require('../../assets/toucan.png')

/**
 * "Eduardo te chamou pro time": the first of the invitee's three steps (then O combinado and the
 * team, in OnboardingFlow). A name and what they do, and in: the server makes this person and a key
 * of theirs, kept on this phone like any other. What they do is saved as their "about" once the
 * Tucano is open (OnboardingMemo). Full screen, over Home. (Join.swift)
 */
export function InviteSheet({ pairing, servers, joined, onDismiss }: { pairing: Pairing; servers: Servers; joined: (server: Server) => void; onDismiss: () => void }) {
  const T = useTheme()
  const insets = useSafeAreaInsets()
  const keyboard = useKeyboardHeight() // the keyboard's room (Kotlin's WindowInsets.ime): edge to edge, the window doesn't shrink for it
  const [owner, setOwner] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [role, setRole] = useState<string | null>(null) // one of the chips
  const [other, setOther] = useState('') // or their own words
  const [otherFocused, setOtherFocused] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const roles = [t('Atendimento'), t('Vendas'), t('Marketing'), t('Financeiro')]
  const ready = name.trim().length > 0
  const busyNow = useRef(false)
  const alive = useRef(true)
  useEffect(
    () => () => {
      alive.current = false
    },
    [],
  )

  useEffect(() => {
    let live = true
    void (async () => {
      const invite = pairing.invite
      const info = invite != null ? await Pairing.inviteInfo(pairing.origin, invite) : null
      if (!live) return
      if (info == null) {
        setOwner((o) => o ?? '')
        return
      }
      setOwner(info.owner)
      setName((n) => (n.length === 0 && info.name != null ? info.name : n))
    })()
    return () => {
      live = false
    }
  }, [pairing])

  const join = () => {
    const invite = pairing.invite
    if (invite == null) return
    if (busyNow.current || busy || !ready) return
    busyNow.current = true
    setBusy(true)
    setProblem(null)
    Keyboard.dismiss()
    const about = (role ?? other).trim()
    void (async () => {
      try {
        const key = await Pairing.join(pairing.origin, invite, name.trim())
        const s = servers.keep(pairing.origin, key)
        await OnboardingMemo.joined(s, about)
        onDismiss()
        joined(s)
      } catch (e) {
        if (!alive.current) return
        if (e instanceof Pairing.RedeemError) {
          setProblem(e instanceof Pairing.RedeemError.Refused ? t('Esse convite já foi usado ou passou do prazo. Peça um novo a quem te convidou.') : redeemErrorWords(e))
        } else {
          setProblem(e instanceof Error ? e.message : String(e))
        }
      }
      busyNow.current = false
      if (alive.current) setBusy(false)
    })()
  }

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onDismiss()
      return true
    })
    return () => sub.remove()
  }, [onDismiss])

  // The "Outro…" field grows when something is written in it.
  const otherWidth = useRef(new Animated.Value(other.length === 0 ? 96 : 180)).current
  useEffect(() => {
    Animated.spring(otherWidth, { toValue: other.length === 0 ? 96 : 180, useNativeDriver: false, damping: 20, stiffness: 300 }).start()
  }, [other.length === 0, otherWidth]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Pressable
      onPress={() => {}}
      accessible={false}
      style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, backgroundColor: T.bg, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }}
    >
      <View style={{ flex: 1, paddingBottom: Math.max(insets.bottom, keyboard) }}>
        <OnboardingBar back={onDismiss} step={1} of={3} style={{ paddingHorizontal: 24, marginTop: 8 }} />
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
          <Invitation pairing={pairing} owner={owner} top={22} />

          <Text style={[display(30, 'black'), { color: T.text, paddingTop: 34 }]}>{t('Como te chamam?')}</Text>
          <Text style={[body(15), { color: T.text2, paddingTop: 8 }]}>{t('É assim que o time e os agentes vão falar com você.')}</Text>
          <BigField placeholder={t('Seu nome')} value={name} onValueChange={setName} style={{ marginTop: 18 }} imeAction="go" onDone={join} />

          <Text style={[body(14, 'semibold'), { color: T.text2, paddingTop: 22 }]}>
            {t('O que você faz no time?')}
            {' '}
            <Text style={{ fontWeight: '400' }}>{t('(opcional)')}</Text>
          </Text>
          <Flow spacing={8} style={{ marginTop: 10 }}>
            {roles.map((r) => (
              <Chip
                key={r}
                title={r}
                selected={role === r}
                onClick={() => {
                  const next = role === r ? null : r
                  setRole(next)
                  if (next != null) {
                    setOther('')
                    Keyboard.dismiss()
                  }
                }}
              />
            ))}
            <Animated.View
              style={{
                width: otherWidth,
                height: 40,
                backgroundColor: other.length === 0 ? T.chip : T.panel,
                borderRadius: 20,
                borderWidth: 2,
                borderColor: otherFocused || other.length > 0 ? T.ink : 'transparent',
                paddingHorizontal: 14, // Compose's 16, less the border (an RN border takes room)
                justifyContent: 'center',
              }}
            >
              <Field
                value={other}
                onValueChange={(v) => {
                  setOther(v)
                  if (v.length > 0) setRole(null)
                }}
                placeholder={t('Outro…')}
                singleLine
                numberOfLines={1}
                textStyle={[body(14, 'semibold'), { color: T.text }]}
                capitalization="sentences"
                imeAction="done"
                onDone={() => Keyboard.dismiss()}
                onFocusChange={setOtherFocused}
              />
            </Animated.View>
          </Flow>

          {problem != null ? <ProblemLine text={problem} style={{ marginTop: 18 }} /> : null}
        </ScrollView>
        <View style={{ alignSelf: 'stretch', backgroundColor: T.bg, paddingHorizontal: 24, paddingTop: 10, paddingBottom: 8, alignItems: 'center', gap: 12 }}>
          <BigButton title={t('Entrar no time')} style={{ opacity: ready ? 1 : 0.5 }} enabled={!busy && ready} busy={busy} onClick={join} />
          <Text style={[body(13), { color: T.text3, textAlign: 'center' }]}>{t('Seu acesso é só seu. Dá pra sair e apagar seus dados quando quiser.')}</Text>
        </View>
      </View>
    </Pressable>
  )
}

/** Who invited, to where: the dark card. */
function Invitation({ pairing, owner, top }: { pairing: Pairing; owner: string | null; top: number }) {
  const T = useTheme()
  const line = owner != null && owner.length > 0 ? t('%@ te chamou pro time', owner) : owner == null ? t('Convite pro time') : t('Você foi convidado pro time')
  // The invite tells only who owns it: "Tucano de Eduardo", and where it runs, smaller.
  const title = owner != null ? (owner.length === 0 ? t('Um Tucano') : t('Tucano de %@', owner)) : pairing.name
  const all = [line, title, owner != null ? pairing.name : null].filter((x): x is string => x != null).join('. ')
  return (
    <View accessible accessibilityLabel={all} style={{ marginTop: top, alignSelf: 'stretch', backgroundColor: T.ink, borderRadius: 30, padding: 22, gap: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        {owner != null && owner.length > 0 ? (
          <PersonFace person={new Person({ id: owner, name: owner })} size={34} />
        ) : (
          <Image source={toucan} contentFit="cover" style={{ width: 34, height: 34, borderRadius: 17 }} />
        )}
        {/* Still asking the server: a placeholder's look. */}
        <Text style={[body(15), { color: alpha(T.onInk, owner == null ? 0.35 : 0.78), flexShrink: 1 }]}>{line}</Text>
      </View>
      <View style={{ gap: 4 }}>
        <Text numberOfLines={2} ellipsizeMode="tail" style={[display(30, 'black'), { color: T.onInk }]}>
          {title}
        </Text>
        {owner != null ? (
          <Text numberOfLines={1} ellipsizeMode="tail" style={[body(14), { color: alpha(T.onInk, 0.6) }]}>
            {pairing.name}
          </Text>
        ) : null}
      </View>
    </View>
  )
}

/** A form's refusal, under its fields: the red circle and the server's words. */
export function ProblemLine({ text, style }: { text: string; style?: import('react-native').StyleProp<import('react-native').ViewStyle> }) {
  const T = useTheme()
  return (
    <View accessible accessibilityLabel={text} style={[{ alignSelf: 'stretch', flexDirection: 'row', gap: 8 }, style]}>
      <Icon name={Icons.Error} size={20} color={T.danger} />
      <Text style={[body(15, 'medium'), { color: T.danger, flex: 1 }]}>{text}</Text>
    </View>
  )
}

/** The owner's first time on a server: their name, so the team and the agents know who they are. */
export function NameSheet({ onDismiss }: { onDismiss: () => void }) {
  const T = useTheme()
  const store = useStore()
  const [name, setName] = useState(store.me?.name ?? '')
  const [about, setAbout] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <Sheet
      onDismiss={onDismiss}
      title={t('Como te chamam?')}
      cancel={t('Agora não')}
      confirm={t('Salvar')}
      confirmEnabled={name.trim().length > 0}
      busy={busy}
      onConfirm={() => {
        setBusy(true)
        store.launch(async () => {
          try {
            await store.setMyName(name.trim(), about)
            onDismiss()
          } catch (e) {
            setProblem(e instanceof Error ? e.message : String(e))
          }
          setBusy(false)
        })
      }}
    >
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 24 }}>
        <View style={{ alignSelf: 'stretch', backgroundColor: T.panel, borderRadius: 16 }}>
          <FormField placeholder={t('Seu nome')} value={name} onChange={setName} capitalization="words" singleLine />
          <View style={{ height: 1, marginLeft: 16, backgroundColor: T.border }} />
          <FormField placeholder={t('O que você faz (opcional)')} value={about} onChange={setAbout} capitalization="sentences" singleLine={false} />
        </View>
        <Text style={[body(13), { color: T.text3, paddingHorizontal: 16, paddingVertical: 8 }]}>
          {t('É como as pessoas e os agentes vão te chamar. "O que você faz" ajuda os agentes a saber quando perguntar pra você.')}
        </Text>
        {problem != null ? (
          <Text style={[body(15), { color: T.danger, marginTop: 12, alignSelf: 'stretch', backgroundColor: T.panel, borderRadius: 16, padding: 16 }]}>{problem}</Text>
        ) : null}
      </ScrollView>
    </Sheet>
  )
}

/** A row of a form: a field on the panel, its placeholder in the third gray. */
function FormField({
  placeholder,
  value,
  onChange,
  capitalization,
  singleLine,
}: {
  placeholder: string
  value: string
  onChange: (v: string) => void
  capitalization: 'words' | 'sentences'
  singleLine: boolean
}) {
  const T = useTheme()
  return (
    <View style={{ alignSelf: 'stretch', minHeight: 48, paddingHorizontal: 16, paddingVertical: 12, justifyContent: 'center' }}>
      <Field
        value={value}
        onValueChange={onChange}
        placeholder={placeholder}
        placeholderColor={T.text3}
        singleLine={singleLine}
        maxLines={singleLine ? 1 : 5}
        textStyle={[body(17), { color: T.text }]}
        capitalization={capitalization}
        accessibilityLabel={placeholder}
      />
    </View>
  )
}
