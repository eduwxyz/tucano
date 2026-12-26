import AsyncStorage from '@react-native-async-storage/async-storage'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Animated, AppState, BackHandler, Easing, Keyboard, Linking, Pressable, Text, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ActionRulesScreen, AutonomyScreen } from '../screens/Autonomy'
import { AdvancedScreen } from '../screens/Advanced'
import { BrowserScreen } from '../screens/AgentPanels'
import { ApprovalsScreen } from '../screens/Approvals'
import { ServerPage } from '../screens/Artifacts'
import { ChatScreen } from '../screens/Chat'
import { ChatsScreen } from '../screens/Chats'
import { ConnectorScreen, ConnectorsScreen } from '../screens/Connectors'
import { AccessGoneBanner } from '../screens/Home'
import { NameSheet } from '../screens/Join'
import { MemoryScreen, UsageScreen } from '../screens/MemoryUsage'
import { MoreScreen } from '../screens/More'
import { OnboardingFlow } from '../screens/Onboarding'
import { OrgScreen } from '../screens/OrgScreen'
import { PeopleScreen } from '../screens/People'
import { SettingsScreen } from '../screens/Settings'
import { SkillScreen, SkillsScreen } from '../screens/Skills'
import { AgentScreen, RoutinesScreen, TeamScreen } from '../screens/Team'
import { InboxScreen, TodayScreen } from '../screens/Today'
import {
  WikiChangeScreen,
  WikiChangesScreen,
  WikiHistoryScreen,
  WikiPageScreen,
  WikiReviewScreen,
  WikiSchemaScreen,
  WikiSourcesScreen,
} from '../screens/Wiki'
import { LocalOpenUrl } from '../ui/Components'
import { Icon, Icons, type IconName } from '../ui/Design'
import { t } from '../ui/L10n'
import { SheetOverlay } from '../ui/Scaffolds'
import { alpha, body, useTheme } from '../ui/Theme'
import { Links } from './Links'
import { DEFAULT_SKIN } from '../core/Skins'
import { type Entry, LocalNav, LocalTabShown, Nav, Route, useNavState } from './Nav'
import { Notifications, useOpening } from './Notifications'
import type { Server } from './Servers'
import { LocalStore, Store, useStore } from './Store'
import { TabBar } from './TabBar'

/**
 * The app, once paired: four tabs on one Tucano, live (Hoje, Conversas, Time, Você). Before
 * anything, once per Tucano, the first minutes with what goes to the AI providers and a yes.
 * (Root.swift)
 */
export function RootView({ server, token, switchServer }: { server: Server; token: string; switchServer: () => void }) {
  const store = useMemo(() => new Store(server, token), [server.id, token]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    store.start()
    return () => store.close()
  }, [store])
  const consentKey = `app:ai-consent-${server.id}`
  const [aiConsent, setAiConsent] = useState<boolean | null>(null)
  useEffect(() => {
    let alive = true
    AsyncStorage.getItem(consentKey)
      .then((v) => alive && setAiConsent(v === 'true'))
      .catch(() => alive && setAiConsent(false))
    return () => {
      alive = false
    }
  }, [consentKey])
  if (aiConsent === null) return null
  return (
    <LocalStore.Provider value={store}>
      {aiConsent ? (
        <Tabs switchServer={switchServer} />
      ) : (
        // The first minutes (Onboarding.kt): ends with the agreement given, then the tabs.
        <OnboardingFlow
          done={() => {
            void AsyncStorage.setItem(consentKey, 'true').catch(() => {})
            setAiConsent(true)
          }}
          leave={switchServer}
        />
      )}
    </LocalStore.Provider>
  )
}

function useKeyboardShown(): boolean {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const a = Keyboard.addListener('keyboardDidShow', () => setShown(true))
    const b = Keyboard.addListener('keyboardDidHide', () => setShown(false))
    return () => {
      a.remove()
      b.remove()
    }
  }, [])
  return shown
}

function Tabs({ switchServer }: { switchServer: () => void }) {
  const store = useStore()
  const T = useTheme()
  const insets = useSafeAreaInsets()
  const nav = useRef(new Nav()).current
  useNavState(nav)
  const keyboard = useKeyboardShown()
  const [askName, setAskName] = useState(false)
  const askedName = useRef(false)
  const opening = useOpening()

  // Restore this server's cached look right away, before the live snapshot arrives.
  useEffect(() => {
    let alive = true
    void Links.cachedSkin(store.server.id).then((cached) => {
      if (alive && cached != null && !store.savingSkin && store.phase !== 'live') Links.setSkin(cached)
    })
    return () => {
      alive = false
    }
  }, [store.server.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the phone's look in sync with this person's settings on the server (snapshot + SSE).
  useEffect(() => {
    if (store.phase !== 'live' || store.savingSkin) return
    Links.setServerSkin(store.server.id, store.settings.skin ?? DEFAULT_SKIN)
  }, [store.server.id, store.phase, store.settings.skin, store.savingSkin])

  // A route asked for from anywhere (a card that made an agent, a reply's header): the open tab takes it.
  useEffect(() => {
    const r = store.route
    if (r === null) return
    store.route = null
    nav.open(r)
  }, [store.route, store, nav])

  // A tapped notification of this Tucano: its conversation, on Conversas, once the team is in. One of
  // no conversation (a document waiting for approval) opens Hoje, where what needs you is.
  useEffect(() => {
    const o = opening
    if (o === null) return
    if (o.server !== store.server.id || store.phase !== 'live') return
    const c = o.conversation
    if (c === null) {
      Notifications.opening = null
      nav.top(0)
      nav.tab = 0
      return
    }
    let alive = true
    void (async () => {
      if (store.conversation(c) === null) await store.reload()
      if (alive && o.thread && !store.messageById(o.thread)) await store.loadOlder(c, o.thread)
      if (!alive) return
      Notifications.opening = null
      nav.tab = 1
      if (store.conversation(c) !== null) nav.only(o.thread && store.messageById(o.thread)?.conversationId === c ? Route.Thread(c,o.thread) : Route.Chat(c), 1)
    })()
    return () => {
      alive = false
    }
  }, [opening, store.phase, store, nav])

  // Development only: a problem to show and a notification tapped, a few seconds in.
  useEffect(() => {
    if (!__DEV__) return
    const timers: ReturnType<typeof setTimeout>[] = []
    const p = Links.debugProblem
    if (p) {
      Links.debugProblem = null
      timers.push(setTimeout(() => (store.problem = p), 4000))
    }
    const name = Links.debugNotify
    if (name) {
      Links.debugNotify = null
      timers.push(
        setTimeout(() => {
          const c = store.conversations.find((x) => store.title(x).toLowerCase().includes(name.toLowerCase()))
          if (c) Notifications.opening = { server: store.server.id, conversation: c.id }
        }, 6000),
      )
    }
    return () => timers.forEach(clearTimeout)
  }, [store])

  // A server's owner, the first time: their name, before the team needs it.
  useEffect(() => {
    if (store.needsName && !askedName.current) {
      askedName.current = true
      setAskName(true)
    }
  }, [store.needsName])

  // The app away and back: the line checked, the conversation on screen read again.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        store.resume()
      } else if (state === 'background') {
        store.pause()
      }
    })
    return () => sub.remove()
  }, [store])

  // Android's back: a screen back in the tab, else to Hoje, else out of the app.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (nav.current.length > 0) return nav.back()
      if (nav.tab !== 0) {
        nav.tab = 0
        return true
      }
      return false
    })
    return () => sub.remove()
  }, [nav])

  const openUrl = useCallback(
    (url: string) => {
      const reach = store.reachable(url)
      let host: string | null = null
      let serverHost: string | null = null
      try {
        host = new URL(url).hostname
        serverHost = new URL(store.server.origin).hostname
      } catch {}
      if (reach !== null) store.page = reach
      else if (host !== null && host === serverHost) store.page = url
      else if (url.startsWith('tucano-wiki:')) nav.open(Route.Wiki(decodeURIComponent(url.slice('tucano-wiki:'.length))))
      else void Linking.openURL(url).catch(() => {})
    },
    [store, nav],
  )

  const Overlay = useMemo(() => () => <ProblemBanner store={store} />, [store])
  const top = nav.current[nav.current.length - 1]
  // The app's own bar: on every screen but a conversation (its composer sits there), and away while typing.
  const showBar = !keyboard && !Route.isConversation(top?.route)

  return (
    <LocalNav.Provider value={nav}>
      <LocalOpenUrl.Provider value={openUrl}>
        <SheetOverlay.Provider value={Overlay}>
          <View style={{ flex: 1, backgroundColor: T.bg }}>
            <View style={{ flex: 1 }}>
              {[0, 1, 2, 3].map((tab) => (
                <TabStack key={tab} tab={tab} nav={nav} switchServer={switchServer} />
              ))}
            </View>
            {showBar ? (
              <View style={{ paddingTop: 6, paddingBottom: 6 + insets.bottom, backgroundColor: alpha(T.bg, 0.92) }}>
                <TabBar store={store} tab={nav.tab} select={(i) => (nav.tab = i)} reselect={(i) => nav.top(i)} />
              </View>
            ) : null}
            <View style={{ position: 'absolute', top: insets.top, left: 0, right: 0, alignItems: 'center' }} pointerEvents="box-none">
              <Status store={store} switchServer={switchServer} />
              {store.notice !== null ? <NoticeBanner store={store} notice={store.notice} /> : null}
            </View>
            {/* Above everything here; each sheet draws it above itself too (SheetOverlay). */}
            <ProblemBanner store={store} />
          </View>
          {store.page !== null ? <ServerPage url={store.page} onDismiss={() => (store.page = null)} /> : null}
          {askName ? <NameSheet onDismiss={() => setAskName(false)} /> : null}
        </SheetOverlay.Provider>
      </LocalOpenUrl.Provider>
    </LocalNav.Provider>
  )
}

/** One tab: its first screen and the screens pushed on it, all kept alive, only the top one shown. */
function TabStack({ tab, nav, switchServer }: { tab: number; nav: Nav; switchServer: () => void }) {
  const stack = nav.stacks[tab]
  const tabShown = nav.tab === tab
  const topId = stack.length > 0 ? stack[stack.length - 1].id : 0
  const first = (() => {
    switch (tab) {
      case 0:
        return (
          <TodayScreen
            openConversation={(c: string) => {
              nav.tab = 0
              nav.open(Route.Chat(c), 0)
            }}
          />
        )
      case 1:
        return <ChatsScreen />
      case 2:
        return <TeamScreen />
      default:
        return <MoreScreen switchServer={switchServer} />
    }
  })()
  return (
    <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, display: tabShown ? 'flex' : 'none' }}>
      <Layer shown={tabShown && topId === 0} animate={false}>
        {first}
      </Layer>
      {stack.map((e) => (
        <Layer key={e.id} shown={tabShown && e.id === topId} animate>
          <Destination entry={e} />
        </Layer>
      ))}
    </View>
  )
}

/** A screen in a stack: hidden (but alive) when another is over it; a new one slides in from the side. */
function Layer({ shown, animate, children }: { shown: boolean; animate: boolean; children: ReactNode }) {
  const T = useTheme()
  const { width } = useWindowDimensions()
  const x = useRef(new Animated.Value(animate ? width : 0)).current
  useEffect(() => {
    if (!animate) return
    Animated.timing(x, { toValue: 0, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start()
  }, [animate, x])
  return (
    <LocalTabShown.Provider value={shown}>
      <Animated.View
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: T.bg, display: shown ? 'flex' : 'none', transform: [{ translateX: x }] }}
      >
        {children}
      </Animated.View>
    </LocalTabShown.Provider>
  )
}

/** The screen a route opens, in a tab's stack. */
function Destination({ entry }: { entry: Entry }) {
  const route = entry.route
  switch (route.kind) {
    case 'chat': return <ChatScreen conversationId={route.id} threadRootId={null} />
    case 'thread': return <ChatScreen conversationId={route.conversationId} threadRootId={route.rootId} />
    case 'agent': return <AgentScreen agentId={route.id} />
    case 'wiki': return <WikiPageScreen title={route.title} />
    case 'org': return <OrgScreen />
    case 'routines': return <RoutinesScreen />
    case 'memory': return <MemoryScreen />
    case 'approvals': return <ApprovalsScreen />
    case 'connectors': return <ConnectorsScreen />
    case 'connector': return <ConnectorScreen id={route.id} />
    case 'wikiChanges': return <WikiChangesScreen />
    case 'wikiChange': return <WikiChangeScreen id={route.id} />
    case 'skills': return <SkillsScreen />
    case 'skill': return <SkillScreen id={route.id} />
    case 'settings': return <SettingsScreen />
    case 'inbox': return <InboxScreen />
    case 'usage': return <UsageScreen />
    case 'wikiReview': return <WikiReviewScreen />
    case 'advanced': return <AdvancedScreen />
    case 'people': return <PeopleScreen />
    case 'wikiSources': return <WikiSourcesScreen />
    case 'wikiSchema': return <WikiSchemaScreen />
    case 'wikiHistory': return <WikiHistoryScreen title={route.title} />
    case 'autonomy': return <AutonomyScreen />
    case 'actionRules': return <ActionRulesScreen agentId={route.agentId} />
    case 'browser': return <BrowserScreen agentId={route.agentId} />
  }
}

/** How the line is: connecting, away from the computer, offline, the key taken off. */
function Status({ store, switchServer }: { store: Store; switchServer: () => void }) {
  const T = useTheme()
  if (store.phase === 'connecting' && store.agents.length === 0) return <Banner text={t('Conectando ao seu Tucano…')} icon={Icons.WifiTethering} color={T.text2} />
  if (store.phase === 'offline' && store.server.pin !== null)
    return <Banner text={t('Longe do computador: só no Wi-Fi de casa. Se ele mudou de rede, leia o QR de novo.')} icon={Icons.SignalWifiStatusbarConnectedNoInternet4} color={T.warn} />
  if (store.phase === 'offline') return <Banner text={t('Sem conexão: tentando de novo')} icon={Icons.SignalWifiStatusbarConnectedNoInternet4} color={T.warn} />
  if (store.phase === 'signedOut') return <AccessGoneBanner server={store.server} reconnect={switchServer} />
  return null
}

function NoticeBanner({ store, notice }: { store: Store; notice: string }) {
  const T = useTheme()
  useEffect(() => {
    const timer = setTimeout(() => {
      if (store.notice === notice) store.notice = null
    }, 3000)
    return () => clearTimeout(timer)
  }, [store, notice])
  return <Banner text={notice} icon={Icons.CheckCircle} color={T.good} />
}

/** A line on a soft pill, on top: how the line is, something that went well. */
export function Banner({ text, icon, color }: { text: string; icon: IconName; color: string }) {
  const T = useTheme()
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        marginTop: 4,
        marginHorizontal: 16,
        backgroundColor: alpha(T.panel, 0.96),
        borderRadius: 999,
        paddingHorizontal: 14,
        paddingVertical: 8,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
      }}
    >
      <Icon name={icon} size={16} color={color} />
      <Text style={[body(13, 'semibold'), { color, flexShrink: 1 }]}>{text}</Text>
    </View>
  )
}

/** What didn't go through, said above everything, sheets included; it goes by itself or with its ×. */
function ProblemBanner({ store }: { store: Store }) {
  const T = useTheme()
  const insets = useSafeAreaInsets()
  const p = useStoreProblem(store)
  useEffect(() => {
    if (p === null) return
    const timer = setTimeout(() => {
      if (store.problem === p) store.problem = null
    }, 7000)
    return () => clearTimeout(timer)
  }, [p, store])
  if (p === null) return null
  return (
    <View style={{ position: 'absolute', top: insets.top, left: 0, right: 0 }} pointerEvents="box-none">
      <View
        accessibilityLiveRegion="assertive"
        style={{
          marginHorizontal: 12,
          marginVertical: 4,
          backgroundColor: T.panel,
          borderRadius: 18,
          paddingLeft: 14,
          paddingRight: 4,
          paddingVertical: 10,
          flexDirection: 'row',
          alignItems: 'flex-start',
          gap: 10,
          elevation: 8,
          shadowColor: '#000',
          shadowOpacity: 0.12,
          shadowRadius: 12,
        }}
      >
        <Icon name={Icons.Warning} size={20} color={T.danger} />
        <Text style={[body(15), { color: T.text, flex: 1 }]}>{p}</Text>
        <Pressable onPress={() => (store.problem = null)} accessibilityLabel={t('Fechar')} style={{ width: 28, height: 28, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={Icons.Close} size={16} color={T.text3} />
        </Pressable>
      </View>
    </View>
  )
}

/** The problem, followed even where the store isn't (a sheet's own window). */
function useStoreProblem(store: Store): string | null {
  const [p, setP] = useState(store.problem)
  useEffect(() => store.subscribe(() => setP(store.problem)), [store])
  return p
}
