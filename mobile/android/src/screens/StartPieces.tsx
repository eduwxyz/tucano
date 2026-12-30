import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useReducer, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Image,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import type { Server } from '../app/Servers';
import { StepDots } from '../ui/Design';
import { L10n, t } from '../ui/L10n';
import { body, useDark, useTheme, type Color } from '../ui/Theme';

// The pieces the first minutes share (Home, the scanner, Join, Onboarding, the first agent): the
// orange blob the toucan sits on, the bar with Voltar and the step dots, and what an invite leaves
// for the steps after it. (OnboardingPieces.swift)

const toucan = require('../../assets/toucan.png');

/** The warm orange the toucan sits on in the first minutes (the blob, the scanner's frame). Read while drawing, as the Kotlin's composable getter. */
export function onboardingBlob(): Color {
  return useDark() ? '#d9702a' : '#f08a3e';
}

/**
 * A soft, uneven round shape: each corner its own pair of radii, as a fraction of the size
 * (CSS `border-radius: 42% 58% 55% 45% / 48% 42% 58% 52%`).
 */
export class BlobShape {
  constructor(
    // horizontal radii: top-left, top-right, bottom-right, bottom-left; then the vertical ones
    private readonly h: readonly number[] = [0.42, 0.58, 0.55, 0.45],
    private readonly v: readonly number[] = [0.48, 0.42, 0.58, 0.52],
  ) {}

  /** The outline at that size, as an SVG path (Kotlin's createOutline). */
  path(w: number, hh: number): string {
    const k = 0.5523; // a quarter ellipse, as Bézier
    const h = this.h;
    const v = this.v;
    const tl = { width: h[0] * w, height: v[0] * hh };
    const tr = { width: h[1] * w, height: v[1] * hh };
    const br = { width: h[2] * w, height: v[2] * hh };
    const bl = { width: h[3] * w, height: v[3] * hh };
    const p: string[] = [];
    p.push(`M${tl.width},0`);
    p.push(`L${w - tr.width},0`);
    p.push(`C${w - tr.width * (1 - k)},0 ${w},${tr.height * (1 - k)} ${w},${tr.height}`);
    p.push(`L${w},${hh - br.height}`);
    p.push(`C${w},${hh - br.height * (1 - k)} ${w - br.width * (1 - k)},${hh} ${w - br.width},${hh}`);
    p.push(`L${bl.width},${hh}`);
    p.push(`C${bl.width * (1 - k)},${hh} 0,${hh - bl.height * (1 - k)} 0,${hh - bl.height}`);
    p.push(`L0,${tl.height}`);
    p.push(`C0,${tl.height * (1 - k)} ${tl.width * (1 - k)},0 ${tl.width},0`);
    p.push('Z');
    return p.join(' ');
  }

  /** The rounder one of the smaller toucans ("Achamos seu Tucano", the wait). */
  static readonly small = new BlobShape([0.44, 0.56, 0.52, 0.48], [0.50, 0.44, 0.56, 0.50]);
}

/** Compose's `Modifier.shadow(elevation, shape, spotColor)`: the phone's own elevation shadow. */
export function shadow(elevation: number, color: Color = '#000000'): ViewStyle {
  return {
    elevation,
    shadowColor: color,
    shadowOpacity: 0.22,
    shadowRadius: elevation / 2,
    shadowOffset: { width: 0, height: elevation / 3 },
  };
}

/** The toucan on its blob: the welcome's, smaller on "Achamos seu Tucano". */
export function ToucanOnBlob({
  blob = 250,
  toucan: size = 196,
  shape = new BlobShape(),
  style,
}: {
  blob?: number;
  toucan?: number;
  shape?: BlobShape;
  style?: ComponentProps<typeof Animated.View>['style'];
}) {
  const fill = onboardingBlob();
  const corner = size * 0.265;
  return (
    <Animated.View
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={[{ width: blob, height: blob, alignItems: 'center', justifyContent: 'center' }, style]}
    >
      <Svg width={blob} height={blob} style={StyleSheet.absoluteFill}>
        <Path d={shape.path(blob, blob)} fill={fill} />
      </Svg>
      {/* The image's corners are see-through, as in the Kotlin: the shadow shows under them. A background
          barely there gives the view its outline (RN casts no shadow without one) without hiding it. */}
      <View style={[{ width: size, height: size, borderRadius: corner, backgroundColor: 'rgba(0,0,0,0.004)' }, shadow(size * 0.1)]}>
        <View style={{ width: size, height: size, borderRadius: corner, overflow: 'hidden' }}>
          <Image source={toucan} resizeMode="cover" style={{ width: size, height: size }} />
        </View>
      </View>
    </Animated.View>
  );
}

/** The toucan as an app icon: a rounded square (the picker, the Tuca's header). */
export function ToucanTile({ size, corner }: { size: number; corner: number }) {
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={{ width: size, height: size, borderRadius: corner, overflow: 'hidden' }}
    >
      <Image source={toucan} resizeMode="cover" style={{ width: size, height: size }} />
    </View>
  );
}

/** The top of a step: Voltar on the left, the dots in the middle, and maybe Pular on the right. */
export function OnboardingBar({
  back = null,
  step = null,
  of = 3,
  skip = null,
  style,
}: {
  back?: (() => void) | null;
  step?: number | null;
  of?: number;
  skip?: (() => void) | null;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[{ alignSelf: 'stretch', height: 44, justifyContent: 'center' }, style]}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        {back != null ? <BarWord title={t('Voltar')} onClick={back} /> : null}
        <View style={{ flex: 1 }} />
        {skip != null ? <BarWord title={t('Pular')} onClick={skip} /> : null}
      </View>
      {step != null ? (
        <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
          <StepDots step={step} of={of} />
        </View>
      ) : null}
    </View>
  );
}

function BarWord({ title, onClick }: { title: string; onClick: () => void }) {
  const T = useTheme();
  return (
    <Pressable
      onPress={onClick}
      accessibilityRole="button"
      android_ripple={{ color: 'rgba(127,127,127,0.15)' }}
      style={{ minHeight: 44, borderRadius: 12, overflow: 'hidden', paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' }}
    >
      <Text style={[body(16, 'semibold'), { color: T.text2 }]}>{title}</Text>
    </Pressable>
  );
}

/**
 * What joining by an invite leaves for the first minutes on that Tucano, on this phone: that it
 * was an invite (the steps are the invitee's), and what the person said they do (saved as their
 * "about" once the Tucano is open and they agreed). The app's preferences ("app") are AsyncStorage
 * here, under "app:" (as Root keeps the agreement): reading them waits on the storage.
 */
export const OnboardingMemo = {
  key(what: string, server: Server): string {
    return `app:onboarding-${what}-${server.id}`;
  },

  async joined(server: Server, about: string): Promise<void> {
    const text = about.trim();
    try {
      await AsyncStorage.setItem(OnboardingMemo.key('invited', server), 'true');
      if (text.length === 0) await AsyncStorage.removeItem(OnboardingMemo.key('about', server));
      else await AsyncStorage.setItem(OnboardingMemo.key('about', server), text);
    } catch {}
  },

  async invited(server: Server): Promise<boolean> {
    try {
      return (await AsyncStorage.getItem(OnboardingMemo.key('invited', server))) === 'true';
    } catch {
      return false;
    }
  },

  async about(server: Server): Promise<string | null> {
    try {
      return await AsyncStorage.getItem(OnboardingMemo.key('about', server));
    } catch {
      return null;
    }
  },

  clear(server: Server): void {
    void AsyncStorage.multiRemove([OnboardingMemo.key('invited', server), OnboardingMemo.key('about', server)]).catch(() => {});
  },

  clearAbout(server: Server): void {
    void AsyncStorage.removeItem(OnboardingMemo.key('about', server)).catch(() => {});
  },
};

/** "Ana, Rafa e Bia": a list, in the app's language (ICU's standard list: "A, B, and C"; "A, B e C"). */
export function listAnd(items: readonly string[]): string {
  const and = L10n.isEnglish ? 'and' : 'e';
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} ${and} ${items[1]}`;
  const head = items.slice(0, -1).join(', ');
  return L10n.isEnglish ? `${head}, ${and} ${items[items.length - 1]}` : `${head} ${and} ${items[items.length - 1]}`;
}

/**
 * The phone asks for less motion (animations off): the floating and the sweeps stand still.
 * Called while drawing, as the Kotlin's composable (it follows the setting when it changes).
 */
export function reduceMotion(): boolean {
  const [still, setStill] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => {
        if (alive) setStill(v);
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (v) => setStill(v));
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return still;
}

/** The app's page in the phone's settings: where a permission said no to is turned back on. */
export function openAppSettings(_context?: unknown): void {
  void Linking.openSettings().catch(() => {});
}

/**
 * Drawn higher by that much, and that much shorter: into a sheet's empty bar. (Kotlin's
 * `Modifier.pullUp(by)` as a style: a negative top margin moves it up and takes that much off its height.)
 */
export function pullUp(by: number): ViewStyle {
  return { marginTop: -by };
}

// MARK: Compose's AnimatedVisibility and AnimatedContent, for the steps

/** How an animation runs: Compose's tween(ms) or spring(dampingRatio, stiffness). */
export type Motion = { kind: 'tween'; duration: number } | { kind: 'spring'; dampingRatio?: number; stiffness?: number };

/** Compose's fadeIn()/fadeOut()/scaleIn() default: spring(stiffness = StiffnessMediumLow). */
export const defaultFade: Motion = { kind: 'spring', dampingRatio: 1, stiffness: 400 };

const fastOutSlowIn = Easing.bezier(0.4, 0, 0.2, 1);

/** The animation of one value to `toValue`, by a Motion. */
export function animate(value: Animated.Value, toValue: number, m: Motion, native = true): Animated.CompositeAnimation {
  if (m.kind === 'tween') return Animated.timing(value, { toValue, duration: m.duration, easing: fastOutSlowIn, useNativeDriver: native });
  const stiffness = m.stiffness ?? 1500;
  const ratio = m.dampingRatio ?? 1;
  return Animated.spring(value, {
    toValue,
    stiffness,
    damping: 2 * ratio * Math.sqrt(stiffness),
    mass: 1,
    overshootClamping: ratio >= 1,
    restDisplacementThreshold: 0.001,
    restSpeedThreshold: 0.001,
    useNativeDriver: native,
  });
}

/**
 * Compose's AnimatedVisibility(visible, enter = fadeIn() + scaleIn(from), exit = fadeOut() + scaleOut(from)):
 * shown without an animation when it starts visible, kept on screen through its exit, then gone.
 */
export function AnimatedVisibility({ visible, scale = 1, style, children }: { visible: boolean; scale?: number; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const [shown, setShown] = useState(visible);
  const v = useRef(new Animated.Value(visible ? 1 : 0)).current;
  useEffect(() => {
    if (visible) setShown(true);
    const a = animate(v, visible ? 1 : 0, defaultFade);
    a.start(({ finished }) => {
      if (finished && !visible) setShown(false);
    });
    return () => a.stop();
  }, [visible, v]);
  if (!shown && !visible) return null;
  const transform = scale !== 1 ? [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [scale, 1] }) }] : [];
  return (
    <Animated.View pointerEvents={visible ? 'auto' : 'none'} style={[style, { opacity: v, transform }]}>
      {children}
    </Animated.View>
  );
}

/** One side of a content change: slid in from (or out to) a fraction of the width, and faded. */
export interface Side {
  readonly slide?: { readonly by: number; readonly motion: Motion } | null;
  readonly fade?: Motion | null;
}
/** Compose's `enter togetherWith exit`. */
export interface ContentTransform {
  readonly enter: Side;
  readonly exit: Side;
}

interface Layer<S> {
  key: string;
  state: S;
  x: Animated.Value;
  o: Animated.Value;
  leaving: boolean;
  pending: { side: Side; entering: boolean } | null;
}

/**
 * Compose's AnimatedContent(targetState, transitionSpec, contentKey): the content for each state,
 * the one going out still drawn (with its own state) while the new one comes in. Fills its parent.
 */
export function AnimatedContent<S>({
  targetState,
  contentKey = (s: S) => String(s),
  transitionSpec,
  style,
  children,
}: {
  targetState: S;
  contentKey?: (s: S) => string;
  transitionSpec: (initial: S, target: S) => ContentTransform;
  style?: StyleProp<ViewStyle>;
  children: (state: S) => ReactNode;
}) {
  const window = useWindowDimensions();
  const [width, setWidth] = useState(window.width);
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const key = contentKey(targetState);
  const layers = useRef<Layer<S>[] | null>(null);
  if (layers.current == null) {
    layers.current = [{ key, state: targetState, x: new Animated.Value(0), o: new Animated.Value(1), leaving: false, pending: null }];
  }
  const list = layers.current;
  const top = list[list.length - 1];
  if (top.key !== key) {
    const spec = transitionSpec(top.state, targetState);
    for (const l of list) {
      if (!l.leaving) {
        l.leaving = true;
        l.pending = { side: spec.exit, entering: false };
      }
    }
    // Back to one still going out: that one comes back, with what it had.
    const i = list.findIndex((l) => l.key === key);
    if (i >= 0) {
      const back = list.splice(i, 1)[0];
      back.state = targetState;
      back.leaving = false;
      back.pending = { side: spec.enter, entering: true };
      list.push(back);
    } else {
      list.push({
        key,
        state: targetState,
        x: new Animated.Value(spec.enter.slide?.by ?? 0),
        o: new Animated.Value(spec.enter.fade != null ? 0 : 1),
        leaving: false,
        pending: { side: spec.enter, entering: true },
      });
    }
  } else {
    top.state = targetState;
  }

  useEffect(() => {
    for (const l of list) {
      const p = l.pending;
      if (p == null) continue;
      l.pending = null;
      const runs: Animated.CompositeAnimation[] = [];
      if (p.entering) {
        if (p.side.slide != null) runs.push(animate(l.x, 0, p.side.slide.motion));
        else l.x.setValue(0);
        if (p.side.fade != null) runs.push(animate(l.o, 1, p.side.fade));
        else l.o.setValue(1);
        Animated.parallel(runs).start();
      } else {
        if (p.side.slide != null) runs.push(animate(l.x, p.side.slide.by, p.side.slide.motion));
        if (p.side.fade != null) runs.push(animate(l.o, 0, p.side.fade));
        const done = () => {
          const at = list.indexOf(l);
          if (at >= 0 && l.leaving) {
            list.splice(at, 1);
            rerender();
          }
        };
        if (runs.length === 0) done();
        else Animated.parallel(runs).start(({ finished }) => { if (finished) done(); });
      }
    }
  });

  return (
    <View style={[{ flex: 1, overflow: 'hidden' }, style]} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {list.map((l) => (
        <Animated.View
          key={l.key}
          pointerEvents={l.leaving ? 'none' : 'box-none'}
          importantForAccessibility={l.leaving ? 'no-hide-descendants' : 'auto'}
          accessibilityElementsHidden={l.leaving}
          style={[
            StyleSheet.absoluteFill,
            { opacity: l.o, transform: [{ translateX: l.x.interpolate({ inputRange: [-1, 1], outputRange: [-width, width] }) }] },
          ]}
        >
          {children(l.state)}
        </Animated.View>
      ))}
    </View>
  );
}
