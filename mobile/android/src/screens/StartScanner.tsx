import { useEffect, useRef, useState } from 'react'
import { Animated, AppState, BackHandler, Easing, Platform, Pressable, Text, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Camera, CameraView, type BarcodeScanningResult } from 'expo-camera'
import * as Haptics from 'expo-haptics'
import { StatusBar } from 'expo-status-bar'
import Svg, { Path } from 'react-native-svg'
import { inline } from '../ui/Components'
import { Icon, IconTile, Icons, SoftButton, type IconName } from '../ui/Design'
import { t } from '../ui/L10n'
import { alpha, body, display, useTheme, type Color } from '../ui/Theme'
import { onboardingBlob, openAppSettings, reduceMotion } from './StartPieces'

const WHITE = '#ffffff'
const BLACK = '#000000'

/**
 * The camera, full screen, reading the QR code the Tucano shows; under it, where that QR is, and a
 * way to paste a link instead. The first time, it asks for the camera; refused, it says so, points
 * to the phone's settings and to the paste. Where there's no camera, it says so. (Scanner.swift)
 */
export function StartScanner({ found, paste = null, close }: { found: (text: string) => void; paste?: (() => void) | null; close: () => void }) {
  const { width } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const [hasCamera, setHasCamera] = useState(true) // false once the camera can't start on this device
  const [granted, setGranted] = useState(false)
  const [refused, setRefused] = useState(false)
  const [torch, setTorch] = useState(false)
  const [camera, setCamera] = useState(false) // the camera is running (what the torch needs)
  const still = reduceMotion()
  const blob = onboardingBlob()

  const on = granted && hasCamera
  const asking = !granted && !refused && hasCamera
  const denied = !granted && refused
  // expo-camera doesn't say whether there's a flash unit: the torch shows once the camera runs.
  const hasTorch = on && camera

  // The system asks once; the answer turns the camera on (or the way to the settings).
  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const now = await Camera.getCameraPermissionsAsync()
        if (!alive) return
        if (now.granted) {
          setGranted(true)
          return
        }
        const ok = (await Camera.requestCameraPermissionsAsync()).granted
        if (!alive) return
        setGranted(ok)
        setRefused(!ok)
      } catch {
        if (alive) setRefused(true)
      }
    })()
    return () => {
      alive = false
    }
  }, [])
  // Back from the settings, where the camera may have been allowed.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return
      void Camera.getCameraPermissionsAsync()
        .then((p) => {
          if (p.granted) {
            setGranted(true)
            setRefused(false)
          }
        })
        .catch(() => {})
    })
    return () => sub.remove()
  }, [])
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      close()
      return true
    })
    return () => sub.remove()
  }, [close])

  const frame = Math.min(260, width - 130)

  return (
    <Pressable onPress={() => {}} accessible={false} style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, backgroundColor: BLACK }}>
      {/* White status bar icons on the camera, in both modes; the app's again when it closes. */}
      <StatusBar style="light" />
      {on ? (
        <QRReader
          found={(text) => {
            confirmHaptic()
            found(text)
          }}
          ready={() => setCamera(true)}
          torch={torch}
          unavailable={() => setHasCamera(false)}
        />
      ) : null}
      <View style={{ flex: 1, paddingTop: insets.top, paddingBottom: insets.bottom + 8, paddingLeft: insets.left, paddingRight: insets.right, alignItems: 'center' }}>
        <View style={{ alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 8 }}>
          <Round icon={Icons.Close} label={t('Fechar')} onClick={close} />
          <Text style={[body(16, 'bold'), { color: WHITE, textAlign: 'center', flex: 1 }]}>{t('Ler o QR do Tucano')}</Text>
          {hasTorch ? (
            <Round icon={torch ? Icons.FlashlightOn : Icons.FlashlightOff} label={t('Lanterna')} selected={torch} onClick={() => setTorch(!torch)} />
          ) : (
            <View style={{ width: 44, height: 44 }} />
          )}
        </View>
        <View style={{ flex: 1, minHeight: 16 }} />
        <Corners size={frame} still={still} color={blob} />
        <Text style={[body(15), { color: alpha(WHITE, 0.82), textAlign: 'center', paddingHorizontal: 40, paddingTop: 22 }]}>
          {on || asking
            ? t('Aponte pro QR que o seu Tucano mostra')
            : denied
              ? t('O Tucano não tem acesso à câmera. Libere nas configurações do celular, ou cole um link.')
              : t('Neste aparelho a câmera não está disponível. Use Colar um link.')}
        </Text>
        {denied ? (
          <Pressable
            onPress={() => openAppSettings()}
            accessibilityRole="button"
            style={{ minHeight: 44, borderRadius: 12, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={[body(15, 'semibold'), { color: blob }]}>{t('Abrir as configurações')}</Text>
          </Pressable>
        ) : null}
        <View style={{ flex: 1, minHeight: 16 }} />
        <WhereIsTheQR paste={paste} />
      </View>
    </Pressable>
  )
}

/** A confirmation under the thumb (Compose's HapticFeedbackType.Confirm). */
function confirmHaptic(): void {
  if (Platform.OS === 'android') void Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Confirm).catch(() => {})
  else void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
}

function Round({ icon, label, selected = false, onClick }: { icon: IconName; label: string; selected?: boolean; onClick: () => void }) {
  return (
    <Pressable
      onPress={onClick}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      style={{ width: 44, height: 44, borderRadius: 22, overflow: 'hidden', backgroundColor: alpha(WHITE, 0.14), alignItems: 'center', justifyContent: 'center' }}
    >
      <Icon name={icon} size={20} color={WHITE} />
    </Pressable>
  )
}

const fastOutSlowIn = Easing.bezier(0.4, 0, 0.2, 1)

/** The orange corners where the code goes, and a line that sweeps gently through them. */
function Corners({ size, still, color }: { size: number; still: boolean; color: Color }) {
  const at = useRef(new Animated.Value(0.22)).current
  useEffect(() => {
    if (still) return
    at.setValue(0.22)
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(at, { toValue: 0.78, duration: 1800, easing: fastOutSlowIn, useNativeDriver: true }),
        Animated.timing(at, { toValue: 0.22, duration: 1800, easing: fastOutSlowIn, useNativeDriver: true }),
      ]),
    )
    loop.start()
    return () => loop.stop()
  }, [at, still])

  const i = 2.5 // half the line, so it stays inside
  const arm = 52
  const r = 26
  const l = i
  const tp = i
  const rt = size - i
  const bt = size - i
  const d = [
    `M${l},${tp + arm} L${l},${tp + r} Q${l},${tp} ${l + r},${tp} L${l + arm},${tp}`,
    `M${rt - arm},${tp} L${rt - r},${tp} Q${rt},${tp} ${rt},${tp + r} L${rt},${tp + arm}`,
    `M${rt},${bt - arm} L${rt},${bt - r} Q${rt},${bt} ${rt - r},${bt} L${rt - arm},${bt}`,
    `M${l + arm},${bt} L${l + r},${bt} Q${l},${bt} ${l},${bt - r} L${l},${bt - arm}`,
  ].join(' ')
  const y = still ? size * 0.5 - 1.5 : Animated.add(Animated.multiply(at, size), -1.5)
  return (
    <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ width: size, height: size }}>
      <Svg width={size} height={size} style={{ position: 'absolute', left: 0, top: 0 }}>
        <Path d={d} stroke={color} strokeWidth={5} strokeLinecap="round" fill="none" />
      </Svg>
      <Animated.View
        style={{ position: 'absolute', left: 28, right: 28, top: 0, height: 3, borderRadius: 1.5, backgroundColor: alpha(color, 0.7), transform: [{ translateY: y }] }}
      />
    </View>
  )
}

/** "Onde está o QR?": on the paper, as the rest of the app. */
function WhereIsTheQR({ paste }: { paste: (() => void) | null }) {
  const T = useTheme()
  return (
    <View style={{ marginHorizontal: 12, alignSelf: 'stretch', backgroundColor: T.bg, borderRadius: 30, padding: 20 }}>
      <Text style={[display(20, 'black'), { color: T.text }]}>{t('Onde está o QR?')}</Text>
      <Spot
        icon={Icons.Computer}
        tint={T.text2}
        fill={T.sunk}
        text={t('**No computador:** Configurações › Celular › Seu iPhone › Conectar meu iPhone. Deixe o celular no mesmo Wi-Fi.')}
        top={14}
      />
      <Spot
        icon={Icons.Language}
        tint={T.actionText}
        fill={T.accentSoft}
        text={t('**Num servidor ou no Tucano Pro:** entre no navegador (no Pro, pelo link do e-mail de boas-vindas) e abra Configurações › Pessoas › Conectar um celular.')}
        top={12}
      />
      {paste != null ? <SoftButton title={t('Colar um link')} style={{ alignSelf: 'stretch', marginTop: 16 }} color={T.sunk} icon={Icons.Link} onClick={paste} /> : null}
    </View>
  )
}

function Spot({ icon, tint, fill, text, top }: { icon: IconName; tint: Color; fill: Color; text: string; top: number }) {
  const T = useTheme()
  return (
    <View style={{ alignSelf: 'stretch', flexDirection: 'row', gap: 12, marginTop: top }}>
      <IconTile icon={icon} tint={tint} fill={fill} size={36} />
      <Text style={[body(14, 'normal', 20), { color: T.text2, flex: 1 }]}>{inline(text, T.actionText, () => {})}</Text>
    </View>
  )
}

/** The camera's preview reading QR codes from it; the first one read is the one. */
function QRReader({ found, ready, torch, unavailable }: { found: (text: string) => void; ready: () => void; torch: boolean; unavailable: () => void }) {
  const done = useRef(false)
  const [reading, setReading] = useState(true)
  const onScanned = (r: BarcodeScanningResult) => {
    const text = r.data
    if (done.current || text == null || text.length === 0) return
    done.current = true
    setReading(false)
    found(text)
  }
  return (
    <CameraView
      style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}
      facing="back"
      enableTorch={torch}
      barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
      onBarcodeScanned={reading ? onScanned : undefined}
      onCameraReady={ready}
      onMountError={unavailable}
    />
  )
}
