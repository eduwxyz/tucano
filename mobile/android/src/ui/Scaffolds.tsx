import { createContext, useContext, useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  Easing,
  Keyboard,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  Text,
  View,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { alpha, body, useTheme, type Color } from './Theme';
import { Icon, Icons, type IconName } from './Design';
import { t } from './L10n';

// How screens are framed, the iPhone's way: a pushed screen has a bar on top with back and its
// title in the middle (the system back gesture also goes back); a sheet rises from the bottom with
// Cancelar on the left and its action on the right; a question is a small dialog.

/** The bar on top of a pushed screen: back, the title (or a header of its own), actions on the right. */
export function TopBar({
  title = '',
  onBack,
  background,
  center,
  actions,
}: {
  title?: string;
  onBack: (() => void) | null | undefined;
  background?: Color;
  center?: ReactNode;
  actions?: ReactNode;
}) {
  const T = useTheme();
  const insets = useSafeAreaInsets();
  const back = t('Voltar');
  const hasCenter = center != null && center !== false;
  return (
    <View style={{ alignSelf: 'stretch', backgroundColor: background ?? T.bg, paddingTop: insets.top }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingHorizontal: 8 }}>
        {onBack != null ? (
          <Pressable
            onPress={onBack}
            accessibilityRole="button"
            accessibilityLabel={back}
            android_ripple={{ color: alpha(T.text, 0.12), borderless: false }}
            style={{ width: 44, height: 44, borderRadius: 22, overflow: 'hidden', backgroundColor: alpha(T.panel, 0.9), alignItems: 'center', justifyContent: 'center' }}
          >
            <Icon name={Icons.AutoMirrored.Rounded.ArrowBack} size={22} color={T.text} />
          </Pressable>
        ) : (
          <View style={{ width: 8 }} />
        )}
        <View style={{ flex: 1, paddingHorizontal: 8, alignItems: hasCenter ? 'flex-start' : 'center', justifyContent: 'center' }}>
          {hasCenter ? center : title.length > 0 ? (
            <Text accessibilityRole="header" numberOfLines={1} ellipsizeMode="tail" style={[body(17, 'bold'), { color: T.text }]}>
              {title}
            </Text>
          ) : null}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>{actions}</View>
        {onBack != null && !hasCenter ? <View style={{ width: 4 }} /> : null}
      </View>
    </View>
  );
}

/** A pushed screen: the bar on top, the paper, the content under it. */
export function Screen({
  title,
  onBack,
  actions,
  children,
  style,
}: {
  title: string;
  onBack: (() => void) | null | undefined;
  actions?: ReactNode;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const T = useTheme();
  return (
    <View style={[{ flex: 1, backgroundColor: T.bg }, style]}>
      <TopBar title={title} onBack={onBack} actions={actions} />
      {children}
    </View>
  );
}

/** An action in a bar: a word in the orange ("Salvar"), or a spinner while it runs. */
export function BarAction({
  title,
  enabled = true,
  busy = false,
  color,
  onClick,
  testID,
}: {
  title: string;
  enabled?: boolean;
  busy?: boolean;
  color?: Color;
  onClick: () => void;
  testID?: string;
}) {
  const T = useTheme();
  const c = color ?? T.actionText;
  if (busy) {
    return <ActivityIndicator size="small" color={c} style={{ marginHorizontal: 14, width: 20, height: 20 }} />;
  }
  // Material's TextButton: 58 × 40 at least, 12 to the sides, a ripple.
  return (
    <Pressable
      onPress={onClick}
      disabled={!enabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !enabled }}
      testID={testID}
      android_ripple={{ color: alpha(c, 0.12) }}
      style={{ minWidth: 58, minHeight: 40, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}
    >
      <Text style={[body(16, 'semibold'), { color: enabled ? c : T.text3 }]}>{title}</Text>
    </Pressable>
  );
}

/**
 * How much of the bottom of the screen the keyboard covers while it's up: what a screen or a sheet
 * pads its bottom with (Compose's imePadding / WindowInsets.ime). Measured from the keyboard's top
 * to the screen's bottom: on Android, edge to edge, the keyboard's own height leaves out the
 * navigation bar under it, and a composer would sit partly behind the keys.
 */
export function useKeyboardHeight(): number {
  const [h, setH] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (e) => {
      const screen = Dimensions.get('screen').height;
      const covered = Platform.OS === 'android' ? screen - e.endCoordinates.screenY : e.endCoordinates.height;
      setH(Math.max(0, Math.max(covered, e.endCoordinates.height)));
    });
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setH(0));
    return () => { show.remove(); hide.remove(); };
  }, []);
  return h;
}

const SCRIM = 'rgba(0,0,0,0.32)';

/**
 * A sheet, as the iPhone's: it rises over the screen, the whole height, with its own bar
 * (Cancelar on the left, the title, the action on the right). A sheet with changes that would be
 * lost passes `dismissable = false` and asks before closing (see DiscardGuard).
 *
 * Shown by being there (`{open && <Sheet …/>}`) or by `visible`. Back, a tap on the dim around it
 * or a pull down close it (`onDismiss`), or ask (`onCancel`) when it isn't `dismissable`.
 */
export function Sheet({
  visible = true,
  onDismiss,
  title = '',
  cancel,
  onCancel,
  confirm = null,
  confirmEnabled = true,
  busy = false,
  onConfirm = () => {},
  dismissable = true,
  children,
  testID,
}: {
  visible?: boolean;
  onDismiss: () => void;
  title?: string;
  /** "Cancelar" unless given; null for none. */
  cancel?: string | null;
  onCancel?: () => void;
  confirm?: string | null;
  confirmEnabled?: boolean;
  busy?: boolean;
  onConfirm?: () => void;
  dismissable?: boolean;
  children?: ReactNode;
  testID?: string;
}) {
  const T = useTheme();
  const Overlay = useContext(SheetOverlay);
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const keyboard = useKeyboardHeight();
  const cancelWord = cancel === undefined ? t('Cancelar') : cancel;
  const cancelNow = onCancel ?? onDismiss;
  const y = useRef(new Animated.Value(height)).current;
  const scrim = useRef(new Animated.Value(0)).current;
  const closing = useRef(false);

  // The latest callbacks, for the gesture made once.
  const latest = useRef({ dismissable, onDismiss, cancelNow, height });
  latest.current = { dismissable, onDismiss, cancelNow, height };

  useEffect(() => {
    if (!visible) return;
    closing.current = false;
    y.setValue(latest.current.height);
    scrim.setValue(0);
    Animated.parallel([
      Animated.spring(y, { toValue: 0, useNativeDriver: true, damping: 30, stiffness: 300, mass: 1 }),
      Animated.timing(scrim, { toValue: 1, duration: 250, useNativeDriver: true }),
    ]).start();
  }, [visible, y, scrim]);

  const settle = () => Animated.spring(y, { toValue: 0, useNativeDriver: true, damping: 30, stiffness: 400 }).start();

  /** Down and away, then `onDismiss`; or, when it can't go without asking, back up and `onCancel`. */
  const requestDismiss = () => {
    const { dismissable: canGo, onDismiss: done, cancelNow: ask, height: h } = latest.current;
    if (!canGo) { settle(); ask(); return; }
    if (closing.current) return;
    closing.current = true;
    Animated.parallel([
      Animated.timing(y, { toValue: h, duration: 220, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
      Animated.timing(scrim, { toValue: 0, duration: 220, useNativeDriver: true }),
    ]).start(() => done());
  };
  const request = useRef(requestDismiss);
  request.current = requestDismiss;

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderMove: (_e, g) => y.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_e, g) => {
        if (g.dy > latest.current.height * 0.25 || g.vy > 1.2) request.current();
        else settle();
      },
      onPanResponderTerminate: () => settle(),
    }),
  ).current;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => request.current()}
    >
      <Animated.View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: SCRIM, opacity: scrim }}>
        <Pressable style={{ flex: 1 }} onPress={() => request.current()} accessible={false} />
      </Animated.View>
      <Animated.View
        testID={testID}
        style={{
          position: 'absolute', left: 0, right: 0, top: 0, bottom: 0,
          backgroundColor: T.bg,
          borderTopLeftRadius: 28, borderTopRightRadius: 28,
          paddingTop: insets.top,
          paddingBottom: keyboard,
          transform: [{ translateY: y }],
        }}
      >
        <View {...pan.panHandlers}>
          <View style={{ alignSelf: 'stretch', paddingTop: 8, alignItems: 'center' }}>
            <View style={{ width: 36, height: 5, borderRadius: 2.5, backgroundColor: T.track }} />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingHorizontal: 4 }}>
            <View style={{ flex: 1, alignItems: 'flex-start' }}>
              {cancelWord != null ? <BarAction title={cancelWord} enabled={!busy} color={T.actionText} onClick={cancelNow} /> : null}
            </View>
            <Text accessibilityRole="header" numberOfLines={1} ellipsizeMode="tail" style={[body(17, 'bold'), { color: T.text, flex: 2, textAlign: 'center' }]}>
              {title}
            </Text>
            <View style={{ flex: 1, alignItems: 'flex-end' }}>
              {confirm != null ? <BarAction title={confirm} enabled={confirmEnabled} busy={busy} onClick={onConfirm} /> : null}
            </View>
          </View>
        </View>
        <View style={{ flex: 1 }}>{children}</View>
      </Animated.View>
      {Overlay ? <Overlay /> : null}
    </Modal>
  );
}

/**
 * What shows above every sheet (each is a window of its own): the Root's problem banner. The
 * Kotlin app draws it in a Popup made after the sheets; here each sheet draws it on top of itself.
 */
export const SheetOverlay = createContext<ComponentType | null>(null);

/** Material's AlertDialog: the panel, round corners, a title, a line, the buttons at the end. */
function Dialog({ visible, onDismiss, title, message, buttons }: { visible: boolean; onDismiss: () => void; title: string; message?: string | null; buttons: ReactNode }) {
  const T = useTheme();
  const { width } = useWindowDimensions();
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onDismiss}>
      <Pressable onPress={onDismiss} accessible={false} style={{ flex: 1, backgroundColor: SCRIM, alignItems: 'center', justifyContent: 'center' }}>
        <Pressable
          onPress={() => {}}
          accessible={false}
          style={{ width: Math.min(560, Math.max(280, width - 48)), backgroundColor: T.panel, borderRadius: 28, padding: 24 }}
        >
          <Text accessibilityRole="header" style={[body(18, 'bold'), { color: T.text }]}>{title}</Text>
          {message != null ? <Text style={[body(15), { color: T.text2, marginTop: 16 }]}>{message}</Text> : null}
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8, marginTop: 24 }}>{buttons}</View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** A dialog's button: Material's TextButton. */
function DialogButton({ title, color, onClick }: { title: string; color: Color; onClick: () => void }) {
  return (
    <Pressable
      onPress={onClick}
      accessibilityRole="button"
      android_ripple={{ color: alpha(color, 0.12) }}
      style={{ minWidth: 58, minHeight: 40, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}
    >
      <Text style={[body(16, 'semibold'), { color }]}>{title}</Text>
    </Pressable>
  );
}

/** A question before something happens: a title, a line, and the choices ("Apagar", "Cancelar"). */
export function Confirm({
  visible = true,
  title,
  message = null,
  action,
  destructive = false,
  cancel,
  onDismiss,
  onConfirm,
}: {
  visible?: boolean;
  title: string;
  message?: string | null;
  action: string;
  destructive?: boolean;
  cancel?: string;
  onDismiss: () => void;
  onConfirm: () => void;
}) {
  const T = useTheme();
  return (
    <Dialog
      visible={visible}
      onDismiss={onDismiss}
      title={title}
      message={message}
      buttons={
        <>
          <DialogButton title={cancel ?? t('Cancelar')} color={T.text2} onClick={onDismiss} />
          <DialogButton title={action} color={destructive ? T.danger : T.actionText} onClick={() => { onDismiss(); onConfirm(); }} />
        </>
      }
    />
  );
}

/** Something to say, with one OK. */
export function Notice({ visible = true, title, message = null, ok = 'OK', onDismiss }: { visible?: boolean; title: string; message?: string | null; ok?: string; onDismiss: () => void }) {
  const T = useTheme();
  return <Dialog visible={visible} onDismiss={onDismiss} title={title} message={message} buttons={<DialogButton title={ok} color={T.actionText} onClick={onDismiss} />} />;
}

/** Nothing here yet: an icon, a line, maybe a way to start. */
export function Empty({ title, icon = null, detail = null, style }: { title: string; icon?: IconName | null; detail?: string | null; style?: StyleProp<ViewStyle> }) {
  const T = useTheme();
  return (
    <View style={[{ alignSelf: 'stretch', padding: 32, alignItems: 'center', gap: 10 }, style]}>
      {icon != null ? <Icon name={icon} size={40} color={T.text3} /> : null}
      <Text style={[body(17, 'semibold'), { color: T.text2, textAlign: 'center' }]}>{title}</Text>
      {detail != null ? <Text style={[body(15), { color: T.text3, textAlign: 'center' }]}>{detail}</Text> : null}
    </View>
  );
}
