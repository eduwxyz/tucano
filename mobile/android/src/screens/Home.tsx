import AsyncStorage from '@react-native-async-storage/async-storage'
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ActivityIndicator,
  Animated,
  AppState,
  BackHandler,
  Easing,
  Linking,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Clipboard from 'expo-clipboard'
import { Help } from '../app/Help'
import { Links, useArrived } from '../app/Links'
import { useOpening } from '../app/Notifications'
import { RootView } from '../app/Root'
import { redeemErrorWords, useServers, type Server, type Servers } from '../app/Servers'
import { Agent } from '../core/Models'
import { Pairing } from '../core/Pairing'
import { AgentFace } from '../ui/Components'
import { BigButton, Headline, Icon, IconTile, Icons, QuietButton, SoftButton, type IconName } from '../ui/Design'
import { t } from '../ui/L10n'
import { BarAction, Confirm, Notice, Sheet, TopBar } from '../ui/Scaffolds'
import { alpha, body, display, Theme, useTheme, type Color } from '../ui/Theme'
import { InviteSheet } from './Join'
import { StartScanner } from './StartScanner'
import { pullUp, reduceMotion, ToucanOnBlob, ToucanTile } from './StartPieces'

/** The servers on this phone, for the screens under Home that forget one (AccessGoneBanner, "Não é esse"). */
export const LocalServers = createContext<Servers | null>(null)

/** The phone's servers, for code that runs in a click (a screen leaving its Tucano): the same Home holds. */
export const LocalServersHolder: { servers: Servers | null } = { servers: null }

/** What went wrong, for the alert. */
type HomeProblem = { readonly title: string; readonly text: string }
const HomeProblem = (text: string, title: string = t('Não deu pra conectar')): HomeProblem => ({ title, text })

/** The Tucano open now, kept across launches (the iPhone's @AppStorage("current")): the "app" preferences. */
const CURRENT = 'app:current'

/**
 * The first screen: the Tucano (its tabs), the list to pick one, or how to connect one. Every way
 * in arrives here (the QR code, a paste, a tucano:// link from outside), so one connect runs at a
 * time, with a wait on screen, and a link from outside finds a screen to ask on. (Home.swift)
 */
export function Home({ servers }: { servers: Servers }) {
  LocalServersHolder.servers = servers
  const T = useTheme()
  const list = useServers(servers)
  // The Tucano open now, kept across launches (null until it's read).
  const [current, setCurrent] = useState<string | null>(null)
  const open = (id: string) => {
    setCurrent(id)
    void AsyncStorage.setItem(CURRENT, id).catch(() => {})
  }
  useEffect(() => {
    let alive = true
    AsyncStorage.getItem(CURRENT)
      .then((v) => alive && setCurrent((c) => c ?? v ?? ''))
      .catch(() => alive && setCurrent((c) => c ?? ''))
    return () => {
      alive = false
    }
  }, [])

  const [picking, setPicking] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [scanned, setScanned] = useState<string | null>(null) // what the scanner read, connected once it's closed
  const [pasteAfterScan, setPasteAfterScan] = useState(false) // or "Colar um link" there
  const [problem, setProblem] = useState<HomeProblem | null>(null)
  const [inviting, setInviting] = useState<Pairing | null>(null) // an invite: a name first, then in
  const [pending, setPending] = useState<Pairing | null>(null) // a link that came from outside: asked about first
  const [arrived, setArrived] = useState<string | null>(null) // a link from outside while a cover was up: read once it's closed
  const [busy, setBusy] = useState(false) // a code being traded at the server
  const busyNow = useRef(false) // the same, at once (two taps in one frame)

  const active = list.find((s) => s.id === current) ?? (list.length === 1 ? list[0] : null)

  /** The code traded for this phone's key, once at a time: a second scan of the same code would be refused as used. */
  const pair = (p: Pairing) => {
    if (busyNow.current) return
    busyNow.current = true
    setBusy(true)
    void (async () => {
      try {
        open((await servers.add(p)).id)
        setPicking(false)
      } catch (e) {
        setProblem(HomeProblem(e instanceof Error ? redeemErrorWords(e) : String(e)))
      } finally {
        busyNow.current = false
        setBusy(false)
      }
    })()
  }

  // Here the person chose to connect (read the code, pasted the link), with the warning on screen.
  const connect = (text: string) => {
    const p = Pairing.parse(text)
    if (p == null) {
      setProblem(HomeProblem(t('Esse não é um link do Tucano. Leia o QR que o seu Tucano mostra, ou cole o link de convite que te mandaram.') + '\n\n' + Help.whereToConnect))
      return
    }
    if (p.invite != null) {
      setInviting(p)
      return
    }
    pair(p)
  }

  const paste = () => {
    void (async () => {
      let has = false
      try {
        has = await Clipboard.hasStringAsync()
      } catch {}
      // Nothing copied: say what to copy, without reading it.
      if (!has) {
        setProblem(HomeProblem(t('Copie o link do convite que te mandaram (ou o de conexão do seu Tucano) e toque aqui de novo.')))
        return
      }
      let text = ''
      try {
        text = await Clipboard.getStringAsync()
      } catch {}
      connect(text)
    })()
  }

  /** A link from outside. Over the camera or an invite, that closes first, and the link is read after. */
  const opened = (url: string) => {
    if (busyNow.current) return
    if (scanning || inviting != null) {
      setArrived(url)
      setScanning(false)
      setInviting(null)
      return
    }
    setProblem(null)
    const p = Pairing.parse(url)
    if (p == null) {
      setProblem(HomeProblem(Help.whereToConnect, t('Esse não é um link de conexão do Tucano')))
      return
    }
    if (p.invite != null) setInviting(p)
    else setPending(p)
  }

  const openArrived = () => {
    const url = arrived
    if (url == null) return
    setArrived(null)
    opened(url)
  }

  // Forgetting one: its token, and its page's sign-in (Servers.forget does both: forgetServerPage).
  const forget = (s: Server) => {
    servers.forget(s)
  }

  // Development only (a debug build, an extra at launch): paired without asking; an invite shows its screen.
  useEffect(() => {
    if (!__DEV__) return
    const link = Links.debugPair
    if (link == null) return
    Links.debugPair = null
    const p = Pairing.parse(link)
    if (p == null) return
    if (p.invite != null) {
      setPicking(true)
      setInviting(p)
      return
    }
    servers
      .add(p)
      .then((s) => {
        open(s.id)
        setPicking(false)
      })
      .catch(() => {})
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // tucano://connect…, from a message, a QR code read by the camera app, a web page. Any page can
  // ask the system to open one, so it's never paired without asking.
  const fromOutside = useArrived()
  useEffect(() => {
    const url = fromOutside
    if (url == null) return
    Links.arrived = null
    opened(url)
  }, [fromOutside]) // eslint-disable-line react-hooks/exhaustive-deps
  // The scanner closed: what it read is connected now, so an alert or the invite has a screen to come up on.
  useEffect(() => {
    if (scanning) return
    if (scanned != null) {
      const it = scanned
      setScanned(null)
      connect(it)
    }
    if (pasteAfterScan) {
      setPasteAfterScan(false)
      paste()
    }
    openArrived()
  }, [scanning]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (inviting == null) openArrived()
  }, [inviting]) // eslint-disable-line react-hooks/exhaustive-deps
  // A server added or forgotten: with none open, the newest opens.
  const seen = useRef(list)
  useEffect(() => {
    if (list === seen.current) return
    seen.current = list
    if (active == null) {
      const last = list[list.length - 1]
      if (last != null) {
        open(last.id)
        setPicking(false)
      }
    }
  }, [list]) // eslint-disable-line react-hooks/exhaustive-deps
  // A tapped notification of another Tucano on this phone: that one opens.
  const opening = useOpening()
  const openingServer = opening?.server ?? null
  useEffect(() => {
    const id = openingServer
    if (id == null) return
    if (list.some((s) => s.id === id) && id !== current) {
      open(id)
      setPicking(false)
    }
  }, [openingServer]) // eslint-disable-line react-hooks/exhaustive-deps

  const s = active
  const token = s != null ? servers.token(s) : null
  let content: ReactNode
  if (current == null) {
    content = null // the one open last, still being read
  } else if (s != null && token != null && !picking) {
    // A new key for the same Tucano (connected again) starts it over, with the new key.
    content = <RootView key={`${s.id}\n${s.originText}\n${token}`} server={s} token={token} switchServer={() => setPicking(true)} />
  } else if (list.length === 0) {
    content = <Welcome scan={() => setScanning(true)} paste={paste} />
  } else {
    content = (
      <Picker
        servers={list}
        active={active}
        choose={(c) => {
          open(c.id)
          setPicking(false)
        }}
        close={() => setPicking(false)}
        scan={() => setScanning(true)}
        paste={paste}
        forget={forget}
      />
    )
  }

  return (
    <LocalServers.Provider value={servers}>
      <View style={{ flex: 1, alignSelf: 'stretch', backgroundColor: T.bg }}>
        {content}
        {/* Full screen, the camera; what it read is connected after it closes. */}
        <Appear visible={scanning} how="slide">
          <StartScanner
            found={(it) => {
              setScanned(it)
              setScanning(false)
            }}
            paste={() => {
              setPasteAfterScan(true)
              setScanning(false)
            }}
            close={() => setScanning(false)}
          />
        </Appear>
        {inviting != null ? (
          <InviteSheet
            key={inviting.toString() + (inviting.invite ?? '') + inviting.origin}
            pairing={inviting}
            servers={servers}
            joined={(j) => {
              open(j.id)
              setPicking(false)
            }}
            onDismiss={() => setInviting(null)}
          />
        ) : null}
        <Appear visible={busy} how="fade">
          <Connecting />
        </Appear>
      </View>
      {pending != null ? (
        <Confirm
          title={t('Conectar ao Tucano em %@?', pending.name)}
          message={t('Esse link dá acesso a um Tucano num servidor: quem tem o link controla os agentes de lá. Conecte só se foi você quem criou esse servidor ou se confia em quem mandou.')}
          action={t('Conectar')}
          onDismiss={() => setPending(null)}
          onConfirm={() => pair(pending)}
        />
      ) : null}
      {problem != null ? <Notice title={problem.title} message={problem.text} onDismiss={() => setProblem(null)} /> : null}
    </LocalServers.Provider>
  )
}

/**
 * Compose's AnimatedVisibility over the whole screen: "slide" rises from the bottom and fades in
 * (and goes back down), "fade" fades in 200 ms. Kept on screen while it goes away.
 */
function Appear({ visible, how, children }: { visible: boolean; how: 'slide' | 'fade'; children: ReactNode }) {
  const { height } = useWindowDimensions()
  const [shown, setShown] = useState(visible)
  const v = useRef(new Animated.Value(visible ? 1 : 0)).current
  useEffect(() => {
    if (visible) setShown(true)
    const anim =
      how === 'slide'
        ? Animated.spring(v, { toValue: visible ? 1 : 0, useNativeDriver: true, damping: 30, stiffness: 260 })
        : Animated.timing(v, { toValue: visible ? 1 : 0, duration: 200, easing: Easing.bezier(0.4, 0, 0.2, 1), useNativeDriver: true })
    anim.start(({ finished }) => {
      if (finished && !visible) setShown(false)
    })
    return () => anim.stop()
  }, [visible, how, v])
  if (!shown) return null
  const translateY = how === 'slide' ? v.interpolate({ inputRange: [0, 1], outputRange: [height, 0] }) : 0
  return (
    <Animated.View
      pointerEvents={visible ? 'auto' : 'none'}
      style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, opacity: v, transform: [{ translateY }] }}
    >
      {children}
    </Animated.View>
  )
}

/** While a code is traded (up to 20 s, more for a computer at home): a wait, and nothing to tap under it. */
function Connecting() {
  const T = useTheme()
  const label = t('Conectando ao seu Tucano…')
  return (
    <Pressable
      onPress={() => {}}
      accessible={false}
      accessibilityLiveRegion="polite"
      style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, backgroundColor: alpha('#000000', 0.28), alignItems: 'center', justifyContent: 'center' }}
    >
      <View
        accessible
        accessibilityLabel={label}
        style={{
          backgroundColor: T.panel,
          borderRadius: 26,
          paddingHorizontal: 28,
          paddingVertical: 24,
          alignItems: 'center',
          gap: 14,
          elevation: 18,
          shadowColor: '#000000',
          shadowOpacity: 0.2,
          shadowRadius: 18,
          shadowOffset: { width: 0, height: 6 },
        }}
      >
        <ActivityIndicator size={36} color={T.text2} />
        <Text style={[body(16, 'semibold'), { color: T.text }]}>{label}</Text>
      </View>
    </Pressable>
  )
}

/** Several Tucanos on this phone: which one. Swipe one away to forget it here. */
function Picker({
  servers,
  active,
  choose,
  close,
  scan,
  paste,
  forget,
}: {
  servers: readonly Server[]
  active: Server | null
  choose: (s: Server) => void
  close: () => void
  scan: () => void
  paste: () => void
  forget: (s: Server) => void
}) {
  const T = useTheme()
  const insets = useSafeAreaInsets()
  useEffect(() => {
    if (active == null) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      close()
      return true
    })
    return () => sub.remove()
  }, [active, close])
  return (
    <View style={{ flex: 1, backgroundColor: T.bg }}>
      <TopBar onBack={null} actions={active != null ? <BarAction title={t('Fechar')} onClick={close} /> : null} />
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingLeft: 16, paddingRight: 16, paddingBottom: 24 + insets.bottom }}>
        <Text style={[display(34, 'black'), { color: T.text, paddingLeft: 4, paddingBottom: 14 }]}>{t('Seus Tucanos')}</Text>
        <View style={{ alignSelf: 'stretch', borderRadius: 22, overflow: 'hidden', backgroundColor: T.panel }}>
          {servers.map((s) => (
            <PickerRow key={s.id} s={s} open={s.id === active?.id} choose={() => choose(s)} forget={() => forget(s)} />
          ))}
        </View>
        <Text style={[body(13), { color: T.text3, paddingHorizontal: 16, paddingVertical: 8 }]}>
          {t('Deslize pra esquerda pra esquecer um servidor neste celular. O Tucano dele continua lá, com tudo.')}
        </Text>
        <View style={{ paddingTop: 18, gap: 10 }}>
          <SoftButton title={t('Ler QR code')} style={{ alignSelf: 'stretch' }} icon={Icons.QrCodeScanner} onClick={scan} />
          <SoftButton title={t('Colar link')} style={{ alignSelf: 'stretch' }} icon={Icons.Link} onClick={paste} />
        </View>
      </ScrollView>
    </View>
  )
}

/** Material's SwipeToDismissBox, end to start only: past 56 (or flung), the row goes and is forgotten. */
function PickerRow({ s, open, choose, forget }: { s: Server; open: boolean; choose: () => void; forget: () => void }) {
  const T = useTheme()
  const x = useRef(new Animated.Value(0)).current
  const width = useRef(0)
  const latest = useRef(forget)
  latest.current = forget
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => g.dx < -6 && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderMove: (_e, g) => x.setValue(Math.min(0, g.dx)),
      onPanResponderRelease: (_e, g) => {
        if (g.dx < -56 || g.vx < -0.125 * 4) {
          Animated.timing(x, { toValue: -(width.current || 400), duration: 200, useNativeDriver: true }).start(() => latest.current())
        } else {
          Animated.spring(x, { toValue: 0, useNativeDriver: true, damping: 30, stiffness: 400 }).start()
        }
      },
      onPanResponderTerminate: () => Animated.spring(x, { toValue: 0, useNativeDriver: true }).start(),
    }),
  ).current
  return (
    <View onLayout={(e) => (width.current = e.nativeEvent.layout.width)} style={{ alignSelf: 'stretch' }}>
      <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, backgroundColor: T.danger, paddingHorizontal: 22, alignItems: 'flex-end', justifyContent: 'center' }}>
        <Icon name={Icons.DeleteOutline} color="#ffffff" accessibilityLabel={t('Esquecer')} />
      </View>
      <Animated.View {...pan.panHandlers} style={{ transform: [{ translateX: x }] }}>
        <Pressable
          onPress={choose}
          accessibilityRole="button"
          accessibilityActions={[{ name: 'forget', label: t('Esquecer') }]}
          onAccessibilityAction={(e) => {
            if (e.nativeEvent.actionName === 'forget') forget()
          }}
          android_ripple={{ color: alpha(T.text, 0.12) }}
          style={{ alignSelf: 'stretch', backgroundColor: T.panel, paddingHorizontal: 16, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 14 }}
        >
          <ToucanTile size={44} corner={14} />
          <Text numberOfLines={1} ellipsizeMode="tail" style={[body(16, 'semibold'), { color: T.text, flex: 1 }]}>
            {s.name}
          </Text>
          {open ? <Icon name={Icons.CheckCircle} size={22} color={T.actionText} accessibilityLabel={t('Aberto agora')} /> : null}
        </Pressable>
      </Animated.View>
    </View>
  )
}

// MARK: the very first screen

/** The very first screen: the toucan and its team, and the ways in (a QR code, an invite, a link already copied). */
function Welcome({ scan, paste }: { scan: () => void; paste: () => void }) {
  const T = useTheme()
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const [copiedLink, setCopiedLink] = useState(false) // the clipboard seems to hold a link (seen without reading it)
  const [noTucano, setNoTucano] = useState(false)

  // Looked at when it shows, when the app comes back, and when something is copied.
  useEffect(() => {
    let alive = true
    const look = () => {
      void clipboardLooksLikeLink().then((v) => alive && setCopiedLink(v))
    }
    look()
    const changed = Clipboard.addClipboardListener(look)
    const resumed = AppState.addEventListener('change', (state) => {
      if (state === 'active') look()
    })
    return () => {
      alive = false
      Clipboard.removeClipboardListener(changed)
      resumed.remove()
    }
  }, [])

  const maxWidth = width - insets.left - insets.right
  const maxHeight = height - insets.top - insets.bottom
  const scale = Math.min(1, (maxWidth - 48) / 342, Math.max(0.6, (maxHeight - (copiedLink ? 474 : 400)) / 330))
  const label = t('Ler o QR code do seu Tucano')

  return (
    <View style={{ flex: 1, backgroundColor: T.bg, paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }}>
      <View style={{ flex: 1, paddingHorizontal: 24, paddingTop: 10, paddingBottom: 8 }}>
        <View style={{ flexDirection: 'row' }}>
          <View style={{ flex: 1 }} />
          <Pressable
            onPress={scan}
            accessibilityRole="button"
            accessibilityLabel={label}
            style={{
              height: 44,
              borderRadius: 22,
              backgroundColor: T.panel,
              paddingHorizontal: 16,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              elevation: 6,
              shadowColor: '#000000',
              shadowOpacity: 0.12,
              shadowRadius: 6,
              shadowOffset: { width: 0, height: 2 },
            }}
          >
            <Icon name={Icons.QrCodeScanner} size={18} color={T.text} />
            <Text style={[body(15, 'semibold'), { color: T.text }]}>{t('Ler QR')}</Text>
          </Pressable>
        </View>
        <View style={{ alignSelf: 'stretch', marginTop: 6, height: 330 * scale, alignItems: 'center', justifyContent: 'center' }}>
          <WelcomeHero scale={scale} />
        </View>
        <Text style={[display(38, 'black', 42), { color: T.text, letterSpacing: -0.5, paddingTop: 8 }]}>{t('Seu time de IA,\nno seu bolso.')}</Text>
        <Text style={[body(17, 'normal', 24), { color: T.text2, paddingTop: 12 }]}>
          {t('Agentes que pesquisam, escrevem e organizam por você. Você só diz o que precisa.')}
        </Text>
        <View style={{ flex: 1, minHeight: 16 }} />
        <RiseIn visible={copiedLink}>
          <ClipboardCard paste={paste} style={{ marginBottom: 14 }} />
        </RiseIn>
        <BigButton title={t('Tenho um convite')} onClick={paste} />
        <QuietButton title={t('Ainda não tenho um Tucano')} style={{ minHeight: 52, marginTop: 6 }} color={T.text} onClick={() => setNoTucano(true)} />
      </View>
      {noTucano ? <NoTucanoSheet onDismiss={() => setNoTucano(false)} /> : null}
    </View>
  )
}

/** The card's AnimatedVisibility: up from its own height with a spring, fading in; back down to go. */
function RiseIn({ visible, children }: { visible: boolean; children: ReactNode }) {
  const [shown, setShown] = useState(visible)
  const [h, setH] = useState(0)
  const v = useRef(new Animated.Value(visible ? 1 : 0)).current
  useEffect(() => {
    if (visible) setShown(true)
    const anim = Animated.spring(v, { toValue: visible ? 1 : 0, useNativeDriver: false, damping: 26, stiffness: 300 })
    anim.start(({ finished }) => {
      if (finished && !visible) setShown(false)
    })
    return () => anim.stop()
  }, [visible, v])
  if (!shown) return null
  return (
    <Animated.View
      style={{
        opacity: v,
        transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [h, 0] }) }],
        maxHeight: h > 0 ? v.interpolate({ inputRange: [0, 1], outputRange: [0, h] }) : undefined,
      }}
    >
      <View onLayout={(e) => setH(e.nativeEvent.layout.height)}>{children}</View>
    </Animated.View>
  )
}

/**
 * Does the clipboard look like it holds a link? Looking doesn't read it where reading would show
 * the system's "pasted" note (Android 12+, iOS's paste prompt); it's read only on a tap.
 */
async function clipboardLooksLikeLink(): Promise<boolean> {
  try {
    if (Platform.OS === 'ios') return await Clipboard.hasUrlAsync()
    if (!(await Clipboard.hasStringAsync())) return false
    // Android 12+ would show its "pasted" note on a read, and only the system's own guess (not
    // reachable here) says it's a link without reading: nothing is shown.
    if (Platform.OS === 'android' && typeof Platform.Version === 'number' && Platform.Version >= 31) return false
    const text = await Clipboard.getStringAsync()
    return /\b(tucano|https?):\/\//i.test(text)
  } catch {
    return false
  }
}

/** "Link do Tucano copiado": shown when the clipboard looks like it holds a link. */
function ClipboardCard({ paste, style }: { paste: () => void; style?: StyleProp<ViewStyle> }) {
  const T = useTheme()
  return (
    <Pressable
      onPress={paste}
      accessibilityRole="button"
      android_ripple={{ color: alpha(T.text, 0.12) }}
      style={[{ alignSelf: 'stretch', borderRadius: 20, overflow: 'hidden', backgroundColor: T.panel, paddingHorizontal: 14, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 12 }, style]}
    >
      <IconTile icon={Icons.Link} size={36} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={[body(15, 'semibold'), { color: T.text }]}>{t('Link do Tucano copiado')}</Text>
        <Text style={[body(13), { color: T.text3 }]}>{t('Toque pra conectar com ele')}</Text>
      </View>
      <Text style={[body(15, 'bold'), { color: T.actionText }]}>{t('Conectar')}</Text>
    </Pressable>
  )
}

const heroBubble: ViewStyle = { borderTopLeftRadius: 16, borderTopRightRadius: 16, borderBottomRightRadius: 16, borderBottomLeftRadius: 4 }

/** The toucan on the blob, and three of the team floating around it. Drawn at 342×330, the mockup's size. */
function WelcomeHero({ scale }: { scale: number }) {
  const T = useTheme()
  const still = reduceMotion()
  const f = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (still) {
      f.setValue(0)
      return
    }
    const ease = Easing.bezier(0.4, 0, 0.2, 1)
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(f, { toValue: 1, duration: 2600, easing: ease, useNativeDriver: true }),
        Animated.timing(f, { toValue: 0, duration: 2600, easing: ease, useNativeDriver: true }),
      ]),
    )
    loop.start()
    return () => loop.stop()
  }, [f, still])
  const lerp = (a: number, b: number) => f.interpolate({ inputRange: [0, 1], outputRange: [a, b] })
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={{ width: 342, height: 330, transform: [{ scale }] }}
    >
      <View style={{ position: 'absolute', left: 46, top: 40 }}>
        <ToucanOnBlob blob={250} toucan={196} />
      </View>
      <HeroFace color="violet" size={62} rotation={-9} left={22} top={36} float={lerp(3, -5)} />
      <HeroFace color="amber" size={54} rotation={8} left={272} top={18} float={lerp(-4, 4)} />
      <HeroFace color="teal" size={66} rotation={-5} left={246} top={238} float={lerp(4, -4)} />
      <Animated.View
        style={[
          {
            position: 'absolute',
            left: 40,
            bottom: 0,
            transform: [{ translateY: lerp(-42, -38) }],
            backgroundColor: T.panel,
            paddingHorizontal: 12,
            paddingVertical: 8,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 5,
            elevation: 6,
            shadowColor: '#000000',
            shadowOpacity: 0.12,
            shadowRadius: 6,
            shadowOffset: { width: 0, height: 2 },
          },
          heroBubble,
        ]}
      >
        <Text style={[body(13, 'semibold'), { color: T.text }]}>{t('Pesquisei 12 fontes')}</Text>
        <Icon name={Icons.Check} size={13} color={T.good} />
      </Animated.View>
    </View>
  )
}

function HeroFace({ color, size, rotation, left, top, float }: { color: string; size: number; rotation: number; left: number; top: number; float: Animated.AnimatedInterpolation<number> }) {
  return (
    <Animated.View
      style={{
        position: 'absolute',
        left,
        top,
        transform: [{ translateY: float }, { rotate: `${rotation}deg` }],
        borderRadius: size * 0.3,
        elevation: 10,
        shadowColor: '#000000',
        shadowOpacity: 0.18,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 4 },
        // Android draws an elevation's shadow from the view's own fill: the face's color under it.
        backgroundColor: Theme.agent(color),
      }}
    >
      <AgentFace agent={new Agent({ id: color, name: '', color })} size={size} />
    </Animated.View>
  )
}

/** "Ainda não tenho um Tucano": where one comes from. What each way is, and the site. */
function NoTucanoSheet({ onDismiss }: { onDismiss: () => void }) {
  const T = useTheme()
  const close = t('Fechar')
  return (
    <Sheet onDismiss={onDismiss} cancel={null}>
      {/* Its own ×, up in the sheet's empty bar. */}
      <ScrollView style={[{ flex: 1 }, pullUp(44)]} contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 20 }}>
        <View style={{ flexDirection: 'row' }}>
          <View style={{ flex: 1 }} />
          <Pressable
            onPress={onDismiss}
            accessibilityRole="button"
            accessibilityLabel={close}
            style={{ width: 44, height: 44, borderRadius: 22, overflow: 'hidden', backgroundColor: T.chip, alignItems: 'center', justifyContent: 'center' }}
          >
            <Icon name={Icons.Close} size={18} color={T.text2} />
          </Pressable>
        </View>
        <Headline title={t('Ainda não tem um Tucano?')} subtitle={t('O app conecta num Tucano que já existe. Ele pode vir de dois lugares.')} size={30} style={{ marginTop: 4 }} />
        <View style={{ paddingTop: 26, gap: 18 }}>
          <WayRow
            icon={Icons.MailOutline}
            tint={T.actionText}
            fill={T.accentSoft}
            title={t('Tucano Pro')}
            text={t('A gente hospeda o seu Tucano. Entre nele pelo link do e-mail de boas-vindas, no navegador, e abra Configurações › Pessoas › Conectar um celular. Aí é só ler o QR.')}
          />
          <WayRow
            icon={Icons.Computer}
            tint={T.text2}
            fill={T.sunk}
            title={t('No seu computador ou servidor')}
            text={t('Instale o Tucano e abra Configurações › Celular › Seu iPhone › Conectar meu iPhone. Num servidor, é em Configurações › Pessoas › Conectar um celular. Aí é só ler o QR.')}
          />
        </View>
        <View style={{ height: 32 }} />
        <SoftButton
          title={t('Conhecer o Tucano em tucano.sh')}
          style={{ alignSelf: 'stretch' }}
          icon={Icons.NorthEast}
          onClick={() => {
            void Linking.openURL('https://tucano.sh').catch(() => {})
          }}
        />
      </ScrollView>
    </Sheet>
  )
}

function WayRow({ icon, tint, fill, title, text }: { icon: IconName; tint: Color; fill: Color; title: string; text: string }) {
  const T = useTheme()
  return (
    <View style={{ flexDirection: 'row', gap: 14 }}>
      <IconTile icon={icon} tint={tint} fill={fill} size={44} />
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={[body(17, 'bold'), { color: T.text }]}>{title}</Text>
        <Text style={[body(15, 'normal', 21), { color: T.text2 }]}>{text}</Text>
      </View>
    </View>
  )
}

// MARK: the key taken off

/**
 * The banner when this phone's key was taken off (RootView, signed out): connect again (the
 * servers, with the QR code and the paste) or forget this Tucano on this phone.
 */
export function AccessGoneBanner({ server, reconnect }: { server: Server; reconnect: () => void }) {
  const T = useTheme()
  const servers = useContext(LocalServers)
  const [asking, setAsking] = useState(false)
  return (
    <View style={{ marginTop: 4, backgroundColor: alpha(T.panel, 0.96), borderRadius: 22, paddingHorizontal: 16, paddingVertical: 10, alignItems: 'center', gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Icon name={Icons.KeyOff} size={16} color={T.danger} />
        <Text style={[body(13, 'semibold'), { color: T.danger }]}>{t('O acesso a este Tucano não vale mais')}</Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <SmallBordered title={t('Conectar de novo')} tint={T.actionText} onClick={reconnect} />
        <SmallBordered title={t('Esquecer')} tint={T.danger} onClick={() => setAsking(true)} />
      </View>
      {asking ? (
        <Confirm
          title={t('Esquecer %@ neste celular?', server.name)}
          message={t('O Tucano dele continua lá, com tudo.')}
          action={t('Esquecer')}
          destructive
          onDismiss={() => setAsking(false)}
          onConfirm={() => {
            // Its token and its page's sign-in (forgetServerPage, in Servers.forget).
            servers?.forget(server)
          }}
        />
      ) : null}
    </View>
  )
}

/** The iPhone's small bordered button: a tinted capsule. */
function SmallBordered({ title, tint, onClick }: { title: string; tint: Color; onClick: () => void }) {
  return (
    <Pressable
      onPress={onClick}
      accessibilityRole="button"
      android_ripple={{ color: alpha(tint, 0.12) }}
      style={{ minHeight: 32, borderRadius: 16, overflow: 'hidden', backgroundColor: alpha(tint, 0.14), paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' }}
    >
      <Text style={[body(13, 'semibold'), { color: tint }]}>{title}</Text>
    </Pressable>
  )
}
