import { WorkSummary, ActivityFeed } from './ActivityFeed'
import { resolveTarget, type RequestTarget } from '../core/Workflows'
import { Sheet } from '../ui/Scaffolds'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useKeyboardHeight } from '../ui/Scaffolds'
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react'
import {
  ActivityIndicator,
  Animated,
  AppState,
  Easing,
  Keyboard,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Application from 'expo-application'
import * as Haptics from 'expo-haptics'
import * as N from 'expo-notifications'
import { Route, useNav } from '../app/Nav'
import { Notifications } from '../app/Notifications'
import { Refusal, useStore, type Store } from '../app/Store'
import { emphasized, markdownSafe } from '../app/TabBar'
import { Agent, Approval, Author, Message, Question, Routine, WaitingDocument } from '../core/Models'
import { DocumentReview } from './Documents'
import { AgentFace } from '../ui/Components'
import { Landscape } from '../ui/Landscape'
import { card, Field, Icon, IconTile, Icons, Pill } from '../ui/Design'
import { L10n, t } from '../ui/L10n'
import { Activity, activeRun } from '../ui/Presence'
import { Screen } from '../ui/Scaffolds'
import { alpha, body, display, softShadow, useTheme, type Color } from '../ui/Theme'
import { When } from '../ui/When'
import { ApprovalCard, ApprovalSheet } from './Approvals'
import { AnswerSheet, AskedRow } from './Asked'
import { StoreAskCard } from './Decisions'
import { FirstSteps } from './StartFirstSteps'
import { rememberDictation, type Dictation } from './TalkDictation'

// The first tab, quiet on purpose (Hoje.dc.html, Today.swift): a greeting, the team at work in one
// line, the first steps while they matter, what needs you one card at a time, and a field to ask
// the team.

/** Something that waits on this person, as a card on Hoje. */
type Need =
  | { readonly kind: 'ask'; readonly q: Question }
  | { readonly kind: 'approve'; readonly a: Approval }
  | { readonly kind: 'legacy'; readonly m: Message }
  | { readonly kind: 'document'; readonly d: WaitingDocument }

function needId(n: Need): string {
  switch (n.kind) {
    case 'approve':
      return 'a' + n.a.id
    case 'legacy':
      return 'q' + n.m.id
    case 'ask':
      return 'k' + n.q.id
    case 'document':
      return 'd' + n.d.id
  }
}

const WHITE = '#ffffff'
const BLACK = '#000000'

export function TodayScreen({ openConversation }: { openConversation: (id: string) => void }) {
  const store = useStore()
  const T = useTheme()
  const insets = useSafeAreaInsets()
  const keyboard = useKeyboardHeight() // the keyboard's room (Kotlin's WindowInsets.ime): edge to edge, the window doesn't shrink for it
  const [deciding, setDeciding] = useState<Approval | null>(null)
  const [refusingAtStart, setRefusingAtStart] = useState(false)
  const [answering, setAnswering] = useState<Question | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const dictation = rememberDictation()

  // Dictation that couldn't start says why (a permission, the microphone in a call).
  useEffect(() => {
    const p = dictation.problem
    if (p != null) {
      store.problem = p
      dictation.problem = null
    }
  }, [dictation.problem]) // eslint-disable-line react-hooks/exhaustive-deps

  // Questions first: an agent is paused until someone answers. Documents last: nothing waits on them to go on.
  const needs: Need[] = [
    ...store.asked.map((q): Need => ({ kind: 'ask', q })),
    ...store.pendingApprovals.map((a): Need => ({ kind: 'approve', a })),
    ...store.questions.map((m): Need => ({ kind: 'legacy', m })),
    ...store.waitingDocuments.map((d): Need => ({ kind: 'document', d })),
  ]
  const anyoneWorking = store.team.some((a) => store.isWorking(a.id))

  const scenic = T.art != null

  return (
    <View style={{ flex: 1, backgroundColor: T.bg, paddingBottom: keyboard }}>
      <ScrollView
        style={{ flex: 1, alignSelf: 'stretch' }}
        contentContainerStyle={{ paddingTop: scenic ? 0 : insets.top + 8, paddingBottom: 24, gap: 22 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            progressViewOffset={insets.top}
            tintColor={T.art != null ? T.art.logo : T.text2}
            colors={[T.accent]}
            progressBackgroundColor={T.panel}
            onRefresh={() => {
              setRefreshing(true)
              store.launch(async () => {
                try {
                  await store.reload()
                } finally {
                  setRefreshing(false)
                }
              })
            }}
          />
        }
      >
        <View style={{ gap: 22 }}>
          <Hello topInset={insets.top} />
          {store.phase === 'live' && store.team.length > 0 ? (
            <View style={{ paddingHorizontal: 20 }}>
              <TeamLine openConversation={openConversation} />
            </View>
          ) : null}
        </View>
        {store.phase === 'live' ? <WorkSummary /> : store.phase !== 'signedOut' && store.conversations.length > 0 ?
          <View style={[card(T), {marginHorizontal:20, gap:12}]}>
            <Text style={[body(17,'bold'),{color:T.text}]}>{t('Conversas recentes')}</Text>
            <Text style={[body(15),{color:T.text2}]}>{t('Dados salvos no aparelho. As pendências serão atualizadas quando a conexão voltar.')}</Text>
            {store.recentConversations.slice(0,5).map(c =>
              <Pressable key={c.id} accessibilityRole="button" onPress={()=>openConversation(c.id)} style={{flexDirection:'row',paddingVertical:8,justifyContent:'space-between'}}>
                <Text style={[body(15,'semibold'),{color:T.actionText}]}>{store.title(c)}</Text>
                <Icon name={Icons.ChevronRight} size={17} color={T.text2}/>
              </Pressable>)}
          </View> : null}
        {needs.length > 0 ? (
          <NeedsYou
            all={needs}
            style={{ marginTop: 8 }}
            openConversation={openConversation}
            decide={(a, refusing) => {
              setRefusingAtStart(refusing)
              setDeciding(a)
            }}
            answer={setAnswering}
          />
        ) : !anyoneWorking && store.phase === 'live' ? (
          <AllClear style={{ marginHorizontal: 20 }} />
        ) : null}
        {store.phase === 'live' && <ActivityFeed />}
        {store.phase === 'live' && <View style={{ paddingHorizontal: 20 }}><FirstSteps /></View>}
        {store.phase === 'live' && !store.isAdmin ? <AlertsCard style={{ marginHorizontal: 20 }} /> : null}
      </ScrollView>
      <AskBar dictation={dictation} openConversation={openConversation} />
      {deciding != null ? (
        <ApprovalSheet approval={deciding} refusingAtStart={refusingAtStart} openConversation={openConversation} onDismiss={() => setDeciding(null)} />
      ) : null}
      {answering != null ? <AnswerSheet question={answering} openConversation={openConversation} onDismiss={() => setAnswering(null)} /> : null}
    </View>
  )
}

// MARK: the greeting

/** "Sunday, November 29" / "Domingo, 29 de novembro". */
function today(): string {
  const now = new Date()
  let s: string
  try {
    if (L10n.isEnglish) {
      s = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' }).format(now)
    } else {
      const weekday = new Intl.DateTimeFormat('pt-BR', { weekday: 'long' }).format(now)
      const month = new Intl.DateTimeFormat('pt-BR', { month: 'long' }).format(now)
      s = `${weekday}, ${now.getDate()} de ${month}`
    }
  } catch {
    s = now.toDateString()
  }
  return s.charAt(0).toUpperCase() + s.slice(1)
}

function Hello({ topInset }: { topInset: number }) {
  const store = useStore()
  const T = useTheme()
  const date = today()
  const h = new Date().getHours()
  const name = store.me?.firstName
  const greeting =
    name == null || name.length === 0
      ? h < 12
        ? t('Bom dia')
        : h < 18
          ? t('Boa tarde')
          : t('Boa noite')
      : h < 12
        ? t('Bom dia, %@', name)
        : h < 18
          ? t('Boa tarde, %@', name)
          : t('Boa noite, %@', name)
  const art = T.art
  if (art != null) {
    return (
      <View style={{ backgroundColor: art.sky, paddingTop: topInset + 12, minHeight: topInset + 168, justifyContent: 'flex-start' }}>
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: -1 }}>
          <Landscape skin={T.skin} dark={T.dark} ground={T.bg} height={144} />
        </View>
        <View style={{ paddingHorizontal: 20, paddingBottom: 72, gap: 2 }}>
          <Text style={[body(14, 'semibold'), { color: alpha(art.logo, 0.78) }]}>{date}</Text>
          <Text accessibilityRole="header" style={[display(34, 'black'), { color: art.logo }]}>
            {greeting}
          </Text>
        </View>
      </View>
    )
  }
  return (
    <View style={{ paddingHorizontal: 20, gap: 2 }}>
      <Text style={[body(14, 'semibold'), { color: T.text3 }]}>{date}</Text>
      <Text accessibilityRole="header" style={[display(34, 'black'), { color: T.text }]}>
        {greeting}
      </Text>
    </View>
  )
}

// MARK: the team, in one line

function TeamLine({ openConversation }: { openConversation: (id: string) => void }) {
  const store = useStore()
  const T = useTheme()
  // Who's working first: they're the news.
  const team = [...store.team].sort((a, b) => Number(store.isWorking(b.id)) - Number(store.isWorking(a.id)))
  const busy = store.team.filter((a) => store.isWorking(a.id))
  const sentence = teamSentence(store, busy)
  const spoken = sentence.split('**').join('')

  // Into whoever's working (where they're working), or the first one's conversation.
  const open = () => {
    const a = busy[0] ?? null
    const m = a != null ? store.working.find((x) => Author.agentId(x.author) === a.id) : undefined
    if (m != null) {
      openConversation(m.conversationId)
      return
    }
    const first = team[0]
    if (first == null) return
    store.launch(async () => {
      const id = await store.dm(first)
      if (id != null) openConversation(id)
    })
  }

  return (
    <Pressable onPress={open} accessible accessibilityRole="button" accessibilityLabel={spoken} style={{ alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 4 }}>
      {/* the working ring */}
      <View style={{ paddingLeft: 4, flexDirection: 'row', gap: 8 }}>
        {team.slice(0, 4).map((a) => {
          const working = store.isWorking(a.id)
          const asks = store.pendingApprovals.some((p) => p.agentId === a.id) || store.asked.some((q) => q.agentId === a.id)
          return <AgentFace key={a.id} agent={a} size={44} working={working} asks={asks} style={{ opacity: working || asks ? 1 : 0.55 }} />
        })}
        {team.length > 4 ? (
          <View style={{ width: 44, height: 44, backgroundColor: T.chip, borderRadius: 15, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={[body(14, 'bold'), { color: T.text2 }]}>+{team.length - 4}</Text>
          </View>
        ) : null}
      </View>
      <FadeOnChange id={sentence} style={{ flex: 1 }}>
        <Text style={[body(14, 'normal', 19), { color: T.text2 }]}>{emphasized(sentence, T.text)}</Text>
      </FadeOnChange>
    </Pressable>
  )
}

/** Compose's AnimatedContent with a fade: the new content fades in when `id` changes. */
function FadeOnChange({ id, style, children }: { id: string; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const v = useRef(new Animated.Value(1)).current
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    v.setValue(0)
    Animated.timing(v, { toValue: 1, duration: 220, useNativeDriver: true }).start()
  }, [id, v])
  return <Animated.View style={[style, { opacity: v }]}>{children}</Animated.View>
}

/** One sentence: who's working on what, or that the team is free. */
function teamSentence(store: Store, busy: Agent[]): string {
  const names = busy.map((a) => markdownSafe(a.name))
  switch (busy.length) {
    case 0:
      return t('Seu time está livre')
    case 1: {
      if (Activity.searching(activeRun(store, busy[0].id))) return t('**%@** está pesquisando na web', names[0])
      const step = currentStep(store, busy[0])
      if (step != null) return t('**%@** está trabalhando · %@', names[0], step)
      return t('**%@** está trabalhando', names[0])
    }
    case 2:
      return t('**%@** e **%@** estão trabalhando', names[0], names[1])
    default:
      return t('**%@**, **%@** e mais %lld estão trabalhando', names[0], names[1], busy.length - 2)
  }
}

/** What it's doing now, as its reply's steps say it ("leu relatorio.md"), when it says something. */
function currentStep(store: Store, agent: Agent): string | null {
  const run = store.working.find((m) => Author.agentId(m.author) === agent.id)?.run
  if (run == null) return null
  const s = [...run.steps].reverse().find((x) => x.status === 'running') ?? run.steps[run.steps.length - 1]
  if (s == null) return null
  if (s.label.length === 0 || s.label.includes('_') || s.label === 'Pensando' || s.label === 'Thinking') return null
  const label = s.label.slice(0, 1).toLowerCase() + s.label.slice(1)
  const detail = s.detail?.split('\n').join(' ') ?? null
  if (detail == null || detail.length === 0 || detail.length > 40) return markdownSafe(label)
  return markdownSafe(`${label} ${detail}`)
}

// MARK: notifications

/** Notifications are on for this app: allowed (Android 13+ asks) and not switched off in Settings. */
async function notificationsOn(): Promise<boolean> {
  return Notifications.allowed()
}

/**
 * Knowing when an agent finishes: the card that asks for Android's notification permission (13+),
 * or opens the app's notification settings when it was said no or switched off. It goes once
 * they're on, or when hidden. (The "alerts" step of FirstSteps.swift.)
 */
function AlertsCard({ style }: { style?: StyleProp<ViewStyle> }) {
  const store = useStore()
  const T = useTheme()
  const hiddenKey = `app:alerts-hidden-${store.server.id}`
  const [hidden, setHidden] = useState<boolean | null>(null) // null until it's read
  const [on, setOn] = useState<boolean | null>(null)

  useEffect(() => {
    let alive = true
    AsyncStorage.getItem(hiddenKey)
      .then((v) => alive && setHidden(v === 'true'))
      .catch(() => alive && setHidden(false))
    return () => {
      alive = false
    }
  }, [hiddenKey])
  // Read now, and again back from Settings.
  useEffect(() => {
    let alive = true
    const read = () => {
      void notificationsOn().then((v) => alive && setOn(v))
    }
    read()
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') read()
    })
    return () => {
      alive = false
      sub.remove()
    }
  }, [])
  if (hidden !== false || on !== false) return null

  const go = () => {
    void (async () => {
      const asked = (await AsyncStorage.getItem('app:alerts-asked').catch(() => null)) === 'true'
      let again = false
      let allowed = false
      try {
        const p = await N.getPermissionsAsync()
        allowed = p.granted
        again = p.canAskAgain
      } catch {}
      const ask = Platform.OS === 'ios' || (Platform.OS === 'android' && typeof Platform.Version === 'number' && Platform.Version >= 33)
      if (ask && !allowed && (!asked || again)) {
        void AsyncStorage.setItem('app:alerts-asked', 'true').catch(() => {})
        try {
          await Notifications.request()
          store.registerPush()
        } catch {}
        setOn(await notificationsOn())
      } else {
        // Said no before, or switched off: only Settings can change it now.
        try {
          if (Platform.OS === 'android') {
            await Linking.sendIntent('android.settings.APP_NOTIFICATION_SETTINGS', [{ key: 'android.provider.extra.APP_PACKAGE', value: Application.applicationId ?? '' }])
          } else {
            await Linking.openSettings()
          }
        } catch {}
      }
    })()
  }

  const hide = t('Esconder')
  return (
    <Pressable
      onPress={go}
      accessibilityRole="button"
      android_ripple={{ color: alpha(T.text, 0.12) }}
      style={[{ alignSelf: 'stretch', borderRadius: 28, overflow: 'hidden', backgroundColor: T.panel, paddingLeft: 18, paddingTop: 14, paddingBottom: 14, paddingRight: 4, flexDirection: 'row', alignItems: 'center', gap: 12 }, style]}
    >
      <IconTile icon={Icons.NotificationsActive} size={40} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={[body(15, 'bold'), { color: T.text }]}>{t('Saber quando um agente terminar')}</Text>
        <Text style={[body(13), { color: T.text2 }]}>{t('Um aviso no celular quando a resposta chegar')}</Text>
      </View>
      <Pressable
        onPress={() => {
          setHidden(true)
          void AsyncStorage.setItem(hiddenKey, 'true').catch(() => {})
        }}
        accessibilityRole="button"
        accessibilityLabel={hide}
        style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
      >
        <View style={{ width: 28, height: 28, backgroundColor: T.chip, borderRadius: 14, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={Icons.Close} size={14} color={T.text3} />
        </View>
      </Pressable>
    </Pressable>
  )
}

// MARK: what needs you, one card at a time

function NeedsYou({
  all,
  style,
  openConversation,
  decide,
  answer,
}: {
  all: Need[]
  style?: StyleProp<ViewStyle>
  openConversation: (id: string) => void
  decide: (a: Approval, refusing: boolean) => void
  answer: (q: Question) => void
}) {
  const T = useTheme()
  const { width: screen } = useWindowDimensions()
  const [width, setWidth] = useState(screen)
  const pager = useRef<ComponentRef<typeof ScrollView>>(null)
  const [current, setCurrent] = useState<string | null>(null) // the card on screen, by its need's id
  const ids = all.map(needId)
  const idsKey = ids.join('\n')
  const index = Math.max(0, current != null ? ids.indexOf(current) : 0)
  const [tallest, setTallest] = useState(0) // every card as tall as the tallest, as the iPhone's
  const page = useRef(0)

  const scrollTo = (i: number, animated: boolean) => {
    page.current = i
    pager.current?.scrollTo({ x: i * width, y: 0, animated })
  }

  // The card on screen gone (answered, decided): the first one.
  useEffect(() => {
    setTallest(0)
    let c = current
    if (c == null || !ids.includes(c)) {
      c = ids[0] ?? null
      setCurrent(c)
    }
    const i = c != null ? ids.indexOf(c) : -1
    if (i >= 0 && i !== page.current) scrollTo(i, true)
  }, [idsKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const settled = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const i = Math.round(e.nativeEvent.contentOffset.x / Math.max(1, width))
    page.current = i
    const n = all[i]
    if (n != null) setCurrent(needId(n))
  }

  const label = t('%lld de %lld, ver a próxima', index + 1, all.length)
  return (
    <View style={[{ alignSelf: 'stretch', gap: 12 }, style]} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <View style={{ alignSelf: 'stretch', paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center' }}>
        <Text accessibilityRole="header" style={[display(22, 'black'), { color: T.text, flex: 1 }]}>
          {t('Precisa de você')}
        </Text>
        {all.length > 1 ? (
          <Pressable
            onPress={() => {
              const next = (index + 1) % all.length
              scrollTo(next, true)
              const n = all[next]
              if (n != null) setCurrent(needId(n))
            }}
            accessible
            accessibilityRole="button"
            accessibilityLabel={label}
            style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={[body(14, 'semibold'), { color: T.text3, fontVariant: ['tabular-nums'] }]}>{t('%lld de %lld', index + 1, all.length)}</Text>
          </Pressable>
        ) : null}
      </View>
      <ScrollView
        ref={pager}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={settled}
        contentOffset={{ x: index * width, y: 0 }}
        style={{ alignSelf: 'stretch' }}
        contentContainerStyle={{ alignItems: 'flex-start' }}
      >
        {all.map((n) => (
          <View key={needId(n)} style={{ width, paddingHorizontal: 20, paddingBottom: 16 }}>
            <View
              onLayout={(e) => {
                const h = e.nativeEvent.layout.height
                if (h > tallest) setTallest(h)
              }}
              style={{
                alignSelf: 'stretch',
                minHeight: tallest,
                backgroundColor: T.panel,
                borderRadius: 30,
                padding: 20,
                ...softShadow(12, 0.1, 6),
              }}
            >
              {n.kind === 'ask' ? (
                <QuestionCard q={n.q} openConversation={openConversation} answer={answer} />
              ) : n.kind === 'legacy' ? (
                <LegacyQuestionCard m={n.m} openConversation={openConversation} />
              ) : n.kind === 'document' ? (
                <DocumentReview document={n.d} big />
              ) : (
                <ApprovalNeedCard a={n.a} decide={decide} />
              )}
            </View>
          </View>
        ))}
      </ScrollView>
      {all.length > 1 ? (
        <Text importantForAccessibility="no" accessibilityElementsHidden style={[body(13), { color: T.text3, textAlign: 'center', alignSelf: 'stretch', paddingTop: 2 }]}>
          {t('Arraste pro lado pra ver a próxima')}
        </Text>
      ) : null}
    </View>
  )
}

function Who({ agentId, sentence, style }: { agentId: string | null; sentence: string; style?: StyleProp<ViewStyle> }) {
  const store = useStore()
  const T = useTheme()
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 10 }, style]}>
      <AgentFace agent={store.agent(agentId)} size={34} />
      <Text numberOfLines={2} ellipsizeMode="tail" style={[body(14), { color: T.text2, flexShrink: 1 }]}>
        {emphasized(sentence, T.text)}
      </Text>
    </View>
  )
}

function agentName(store: Store, id: string | null): string {
  return markdownSafe(store.agent(id)?.name ?? t('Um agente'))
}

function Big({ text }: { text: string }) {
  const T = useTheme()
  return (
    <Text numberOfLines={7} ellipsizeMode="tail" style={[display(22, 'extrabold', 28), { color: T.text, paddingTop: 14 }]}>
      {text}
    </Text>
  )
}

function InkButton({ title, disabled = false, onClick }: { title: string; disabled?: boolean; onClick: () => void }) {
  const T = useTheme()
  return (
    <Pressable
      onPress={onClick}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      android_ripple={{ color: alpha(T.onInk, 0.12) }}
      style={{ alignSelf: 'stretch', minHeight: 48, opacity: disabled ? 0.6 : 1, borderRadius: 999, overflow: 'hidden', backgroundColor: T.ink, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' }}
    >
      <Text style={[body(15, 'semibold'), { color: T.onInk, textAlign: 'center' }]}>{title}</Text>
    </Pressable>
  )
}

function SoftChoice({ title, color, disabled = false, onClick }: { title: string; color?: Color; disabled?: boolean; onClick: () => void }) {
  const T = useTheme()
  return (
    <Pressable
      onPress={onClick}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      android_ripple={{ color: alpha(T.text, 0.12) }}
      style={{ alignSelf: 'stretch', minHeight: 48, borderRadius: 999, overflow: 'hidden', backgroundColor: T.chip, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' }}
    >
      <Text style={[body(15, 'semibold'), { color: color ?? T.text }]}>{title}</Text>
    </Pressable>
  )
}

/** A confirmation under the thumb (Compose's HapticFeedbackType.Confirm). */
function confirmHaptic(): void {
  if (Platform.OS === 'android') void Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Confirm).catch(() => {})
  else void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
}

function QuestionCard({ q, openConversation, answer }: { q: Question; openConversation: (id: string) => void; answer: (q: Question) => void }) {
  const store = useStore()
  const [busy, setBusy] = useState(false) // answered with one tap, on its way
  const name = agentName(store, q.agentId)
  const parts = QuickAnswers.split(q.text)

  const reply = (text: string) => {
    setBusy(true)
    store.launch(async () => {
      try {
        await store.answer(q, text)
        confirmHaptic()
      } catch (e) {
        if (e instanceof Refusal) store.problem = e.why
        else throw e
      } finally {
        setBusy(false)
      }
    })
  }

  const confirm = (ok: boolean) => {
    setBusy(true)
    store.launch(async () => {
      try {
        await store.confirm(q, ok)
      } catch (e) {
        if (e instanceof Refusal) store.problem = e.why
        else throw e
      } finally {
        setBusy(false)
      }
    })
  }

  const who = <Who agentId={q.agentId} sentence={q.needsConfirm ? t('**%@** quer perguntar a %@', name, store.name(q.askedTo)) : t('**%@** pergunta', name)} />
  // With decisions (ask_user's options): the conversation's card, answered right here.
  if (q.decisions.length > 0 && !q.needsConfirm) {
    return (
      <>
        {who}
        <View style={{ paddingTop: 14 }}>
          <StoreAskCard id={q.id} questions={q.decisions} saved={q.answers} mode="answer" badge={null} fill="transparent" padding={0} />
        </View>
      </>
    )
  }
  const c = q.conversationId
  return (
    <>
      {who}
      <Big text={plain(parts[0])} />
      <View style={{ paddingTop: 18, gap: 8 }}>
        {q.needsConfirm ? (
          <>
            <InkButton title={t('Pode perguntar')} disabled={busy} onClick={() => confirm(true)} />
            <SoftChoice title={t('Não')} disabled={busy} onClick={() => confirm(false)} />
          </>
        ) : parts[1].length > 0 ? (
          <>
            {parts[1].map((o, i) => (
              <InkButton key={i} title={o} disabled={busy} onClick={() => reply(o)} />
            ))}
            <SoftChoice title={t('Responder do meu jeito')} onClick={() => answer(q)} />
          </>
        ) : (
          <>
            <InkButton title={t('Responder')} onClick={() => answer(q)} />
            {c != null && store.conversation(c) != null ? <SoftChoice title={t('Abrir a conversa')} onClick={() => openConversation(c)} /> : null}
          </>
        )}
      </View>
    </>
  )
}

function LegacyQuestionCard({ m, openConversation }: { m: Message; openConversation: (id: string) => void }) {
  const store = useStore()
  const agentId = Author.agentId(m.author)
  return (
    <>
      <Who agentId={agentId} sentence={t('**%@** pergunta', agentName(store, agentId))} />
      <Big text={plain(m.run?.question ?? m.text)} />
      <View style={{ paddingTop: 18 }}>
        <InkButton title={t('Responder')} onClick={() => openConversation(m.conversationId)} />
      </View>
    </>
  )
}

function ApprovalNeedCard({ a, decide }: { a: Approval; decide: (a: Approval, refusing: boolean) => void }) {
  const store = useStore()
  const T = useTheme()
  const name = store.agent(a.agentId)?.name ?? t('Um agente')
  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Who agentId={a.agentId} sentence={t('**%@** pede sua aprovação', markdownSafe(name))} style={{ flex: 1 }} />
        <View style={{ width: 4, height: 4 }} />
        {a.highRisk ? <Pill text={t('alto risco')} color={T.danger} /> : null}
      </View>
      <Big text={t('%@ quer %@', name, a.toolWords)} />
      {a.why.length > 0 ? (
        <Text numberOfLines={3} ellipsizeMode="tail" style={[body(15), { color: T.text2, paddingTop: 6 }]}>
          {a.why}
        </Text>
      ) : null}
      <View style={{ paddingTop: 18, gap: 8 }}>
        <InkButton title={t('Ver e aprovar')} onClick={() => decide(a, false)} />
        <SoftChoice title={t('Recusar')} color={T.danger} onClick={() => decide(a, true)} />
      </View>
    </>
  )
}

/** Markdown read as plain words, on one line: a question in a card. */
function plain(md: string): string {
  return md
    .replace(/[*_`#>[\]]/g, '')
    .replace(/\(https?:\/\/[^)]+\)/g, '')
    .replace(/\s*\n+\s*/g, ' ')
    .trim()
}

// MARK: nothing to do

function AllClear({ style }: { style?: StyleProp<ViewStyle> }) {
  const T = useTheme()
  return (
    <View style={[{ alignSelf: 'stretch', paddingTop: 4, flexDirection: 'row', alignItems: 'center', gap: 10 }, style]}>
      <View style={{ width: 28, height: 28, backgroundColor: alpha(T.good, 0.14), borderRadius: 14, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={Icons.Check} size={16} color={T.good} />
      </View>
      <Text style={[body(15, 'semibold'), { color: T.text2 }]}>{t('Nada precisa de você agora')}</Text>
    </View>
  )
}

// MARK: asking the team

/** A gentle pulse while something goes on (the iPhone's symbol pulse; TalkComposer's pulse). */
function usePulse(on: boolean): Animated.Value {
  const a = useRef(new Animated.Value(1)).current
  useEffect(() => {
    if (!on) {
      a.setValue(1)
      return
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(a, { toValue: 0.35, duration: 700, easing: Easing.bezier(0.4, 0, 0.2, 1), useNativeDriver: true }),
        Animated.timing(a, { toValue: 1, duration: 700, easing: Easing.bezier(0.4, 0, 0.2, 1), useNativeDriver: true }),
      ]),
    )
    loop.start()
    return () => loop.stop()
  }, [on, a])
  return a
}

/** Compose's AnimatedContent with a scale and a fade: the new content grows in when `id` changes. */
function ScaleOnChange({ id, children }: { id: string; children: ReactNode }) {
  const v = useRef(new Animated.Value(1)).current
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    v.setValue(0)
    Animated.timing(v, { toValue: 1, duration: 220, easing: Easing.bezier(0.4, 0, 0.2, 1), useNativeDriver: true }).start()
  }, [id, v])
  return <Animated.View style={{ opacity: v, transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1] }) }] }}>{children}</Animated.View>
}

function AskBar({ dictation, openConversation }: { dictation: Dictation; openConversation: (id: string) => void }) {
  const store = useStore()
  const T = useTheme()
  const [ask, setAsk] = useState('')
  const [sending, setSending] = useState(false)
  const [focused, setFocused] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [choosing, setChoosing] = useState(false)
  const channels = store.conversations.filter(c => c.isChannel && c.members.some(id => store.team.some(a => a.id === id)))
  const target = resolveTarget(ask, selected, store.team, channels)
  const label = target.kind === 'invalid' ? t('Menção inválida. Escolha o destino') :
    t('Enviar para %@', target.kind === 'agent' ? target.agent.name : target.kind === 'channel' ? '#' + target.channel.name : 'Tuca')
  const choose = (key: string) => {
    setSelected(key)
    setAsk(ask.trimStart().replace(/^@[^\s,:;!?]*[,:;!?]?\s*/, ''))
    setChoosing(false)
  }
  const empty = ask.trim().length === 0
  const placeholder = store.team.length === 1 ? t('Peça algo pra %@…', store.team[0].name) : t('Peça algo ao time…')
  const pulse = usePulse(dictation.listening)

  const send = () => {
    const text = ask.trim()
    if (text.length === 0 || sending) return
    if (target.kind === 'invalid') { store.problem = label; return }
    if (dictation.listening) dictation.stop()
    setSending(true)
    store.launch(async () => {
      try {
        const id = await destination(store, target)
        if (id != null) {
          if (await store.send(text, id)) {
            setAsk('')
            Keyboard.dismiss()
            openConversation(id)
          }
        } else {
          store.problem = t('Não achei uma conversa pra mandar o pedido.')
        }
      } finally {
        setSending(false)
      }
    })
  }

  return (
    <View
      style={{
        alignSelf: 'stretch',
        backgroundImage: `linear-gradient(to bottom, ${alpha(T.bg, 0)} 0%, ${T.bg} 50%)`,
        paddingHorizontal: 16,
        paddingTop: 8,
        paddingBottom: focused ? 8 : 0,
      }}
    >
      {(focused || !empty) && <Pressable disabled={sending} accessibilityRole="button" onPress={() => setChoosing(true)}
        style={{minHeight: 42, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6}}>
        <Text style={[body(14,'semibold'), {color: T.accent}]}>{label}</Text><Icon name={Icons.ExpandMore} size={18} color={T.accent}/>
      </Pressable>}
      {choosing && <Sheet title={t('Escolher destino')} onDismiss={() => setChoosing(false)}>
        <ScrollView>{[...store.team.map(a => ['@'+a.id, a.name]), ...channels.map(c => ['#'+c.id, '#'+c.name])].map(([key,name]) =>
          <Pressable key={key} accessibilityRole="button" onPress={() => choose(key)} style={{padding: 18}}><Text style={[body(16,'bold'), {color:T.text}]}>{name}</Text></Pressable>)}</ScrollView>
      </Sheet>}
      <View
        style={{
          alignSelf: 'stretch',
          minHeight: 54,
          backgroundColor: T.panel,
          borderRadius: 27,
          paddingLeft: 18,
          paddingRight: 7,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          ...softShadow(10, 0.12, 4),
        }}
      >
        <Field
          value={ask}
          editable={!sending}
          onValueChange={setAsk}
          placeholder={dictation.listening ? t('Ouvindo…') : placeholder}
          singleLine
          numberOfLines={1}
          textStyle={[body(16), { color: T.text }]}
          capitalization="sentences"
          imeAction="send"
          onDone={send}
          onFocusChange={setFocused}
          style={{ flex: 1, minHeight: 40 }}
        />
        <ScaleOnChange id={empty ? 'empty' : 'text'}>
          {empty ? (
            <Pressable
              onPress={() => dictation.toggle((text: string) => setAsk(text))}
              accessibilityRole="button"
              accessibilityLabel={dictation.listening ? t('Parar de ditar') : t('Ditar')}
              style={{ width: 40, height: 40, borderRadius: 20, overflow: 'hidden', backgroundColor: dictation.listening ? T.danger : T.action, alignItems: 'center', justifyContent: 'center' }}
            >
              <Animated.View style={{ opacity: pulse }}>
                <Icon name={dictation.listening ? Icons.Stop : Icons.Mic} size={20} color={dictation.listening ? WHITE : T.onAction} />
              </Animated.View>
            </Pressable>
          ) : (
            <Pressable
              onPress={send}
              disabled={sending}
              accessibilityRole="button"
              accessibilityLabel={t('Enviar')}
              style={{ width: 40, height: 40, borderRadius: 20, overflow: 'hidden', backgroundColor: T.action, alignItems: 'center', justifyContent: 'center' }}
            >
              {sending ? <ActivityIndicator size={18} color={T.onAction} /> : <Icon name={Icons.ArrowUpward} size={20} color={T.onAction} />}
            </Pressable>
          )}
        </ScaleOnChange>
      </View>
    </View>
  )
}

/**
 * Where a request goes: @someone's conversation; the one agent's; the team's channel (#geral
 * first); the first agent's; with no team yet, the Tuca's (who makes agents).
 */
async function destination(store: Store, target: RequestTarget): Promise<string | null> {
  if (target.kind === 'agent') return store.dm(target.agent)
  if (target.kind === 'channel') return target.channel.id
  if (target.kind === 'invalid') return null
  try {
    return await store.tuca()
  } catch {
    return null
  }
}

/**
 * A question that ends in a short list of choices ("- Lançar o app / - Contratar"): the choices
 * become one-tap answers, the rest is the question.
 */
export const QuickAnswers = {
  split(text: string): [string, string[]] {
    const lines = text.split('\n')
    while (lines.length > 0 && lines[lines.length - 1].trim().length === 0) lines.pop()
    const options: string[] = []
    while (lines.length > 0) {
      const o = option(lines[lines.length - 1])
      if (o == null) break
      options.unshift(o)
      lines.pop()
    }
    const question = lines.join('\n').trim()
    if (options.length < 2 || options.length > 4 || question.length === 0 || options.some((o) => o.length > 48)) return [text, []]
    return [question, options]
  },
}

const marker = /^([-*•]|\d{1,2}[.)]|[a-dA-D]\))\s+/

/** "- x", "* x", "• x", "1. x", "1) x", "a) x" → "x". */
function option(line: string): string | null {
  const l = line.trim()
  const m = marker.exec(l)
  if (m == null) return null
  const o = l.slice(m[0].length).replace(/[*_`]/g, '').trim()
  return o.length > 0 ? o : null
}

/** Everything that needs you, in full: each approval to decide here, each question to answer in its conversation. */
export function InboxScreen() {
  const store = useStore()
  const nav = useNav()
  const T = useTheme()
  const [answering, setAnswering] = useState<Question | null>(null)
  return (
    <Screen title={t('Precisa de você')} onBack={() => nav.back()}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 20, gap: 14 }}>
        {store.asked.map((q) => (
          <Pressable key={'k' + q.id} onPress={() => setAnswering(q)} accessibilityRole="button" style={[{ alignSelf: 'stretch', overflow: 'hidden' }, card(T)]}>
            <AskedRow question={q} />
          </Pressable>
        ))}
        {store.pendingApprovals.map((a) => (
          <ApprovalCard key={'a' + a.id} approval={a} />
        ))}
        {store.waitingDocuments.map((d) => (
          <View key={'d' + d.id} style={[{ alignSelf: 'stretch' }, card(T)]}>
            <DocumentReview document={d} />
          </View>
        ))}
        {store.questions.map((m) => {
          const a = store.agent(Author.agentId(m.author))
          return (
            <Pressable
              key={'q' + m.id}
              onPress={() => nav.open(Route.Chat(m.conversationId))}
              accessibilityRole="button"
              style={[{ alignSelf: 'stretch', overflow: 'hidden', flexDirection: 'row', alignItems: 'flex-start', gap: 12 }, card(T)]}
            >
              <AgentFace agent={a} size={32} />
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={[body(15, 'semibold'), { color: T.text }]}>{t('%@ perguntou', a?.name ?? t('Um agente'))}</Text>
                <Text numberOfLines={5} ellipsizeMode="tail" style={[body(16), { color: T.text }]}>
                  {m.run?.question ?? m.text}
                </Text>
                <Text style={[body(12, 'semibold'), { color: T.accent }]}>{t('Responder')}</Text>
              </View>
            </Pressable>
          )
        })}
        <View style={{ height: 12 }} />
      </ScrollView>
      {answering != null ? <AnswerSheet question={answering} openConversation={(id: string) => store.go(Route.Chat(id))} onDismiss={() => setAnswering(null)} /> : null}
    </Screen>
  )
}

/** A routine in a line: whose, its name, when it runs next. */
export function RoutineLine({ routine }: { routine: Routine }) {
  const store = useStore()
  const T = useTheme()
  return (
    <View style={{ alignSelf: 'stretch', padding: 12, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <AgentFace agent={store.agent(routine.agentId)} size={32} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text numberOfLines={1} ellipsizeMode="tail" style={[body(15, 'semibold'), { color: T.text }]}>
          {routine.name}
        </Text>
        <Text style={[body(12), { color: T.text3 }]}>
          {routine.nextAt != null ? When.ahead(routine.nextAt) : routine.trigger != null ? t('quando acontecer') : t('desligada')}
        </Text>
      </View>
    </View>
  )
}
