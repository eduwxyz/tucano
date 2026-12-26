import { useEffect, useId, useMemo, useRef, useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { MaterialIconsRound } from './IconFont';
import * as Haptics from 'expo-haptics';
import Svg, { Defs, G, Mask, Path, Rect } from 'react-native-svg';
import { alpha, body, display, sp, useTheme, type Color, type Palette } from './Theme';
import { t } from './L10n';
import { roundGlyphs } from '../generated/icons';

// The pieces the redesign repeats (the "nova proposta" canvas): the big pill buttons, the chips,
// the step dots, a title and its line under it. Screens use these instead of Material's styles, so
// the app keeps one look with the iPhone's: the paper, the ink, the toucan's orange, round everything.

/** A glyph of Material Icons Round, or the one outlined icon the Kotlin uses (Today's tab, off). */
export type IconName = keyof typeof roundGlyphs | 'wb-sunny-outlined';

const rounded = {
  AccountCircle: 'account-circle', AccountTree: 'account-tree', Add: 'add', AdminPanelSettings: 'admin-panel-settings',
  Apps: 'apps', Archive: 'archive', ArrowBack: 'arrow-back', ArrowCircleUp: 'arrow-circle-up', ArrowDownward: 'arrow-downward',
  ArrowForward: 'arrow-forward', ArrowUpward: 'arrow-upward', Article: 'article', AutoAwesome: 'auto-awesome',
  AutoFixHigh: 'auto-fix-high', BarChart: 'bar-chart', Bolt: 'bolt', Brush: 'brush', CalendarMonth: 'calendar-month',
  Cancel: 'cancel', Chat: 'chat', ChatBubble: 'chat-bubble', ChatBubbleOutline: 'chat-bubble-outline', Check: 'check',
  CheckCircle: 'check-circle', ChevronRight: 'chevron-right', Close: 'close', Code: 'code',
  CollectionsBookmark: 'collections-bookmark', Computer: 'computer', ContactSupport: 'contact-support',
  ContentCopy: 'content-copy', ContentPaste: 'content-paste', Contrast: 'contrast', Delete: 'delete',
  DeleteOutline: 'delete-outline', Description: 'description', DesktopWindows: 'desktop-windows', Download: 'download',
  Edit: 'edit', EditNote: 'edit-note', Error: 'error', ExpandLess: 'expand-less', ExpandMore: 'expand-more',
  Explore: 'explore', Extension: 'extension', FilterNone: 'filter-none', Flag: 'flag', Folder: 'folder', FlashlightOff: 'flashlight-off',
  FlashlightOn: 'flashlight-on', FolderZip: 'folder-zip', FormatQuote: 'format-quote', Forum: 'forum',
  GppMaybe: 'gpp-maybe', Group: 'group', Groups: 'groups', Help: 'help', History: 'history', Image: 'image',
  Inbox: 'inbox', Info: 'info', InsertDriveFile: 'insert-drive-file', IosShare: 'ios-share', Key: 'key',
  KeyOff: 'key-off', KeyboardArrowLeft: 'keyboard-arrow-left', KeyboardArrowRight: 'keyboard-arrow-right',
  KeyboardReturn: 'keyboard-return', KeyboardTab: 'keyboard-tab', Language: 'language', Layers: 'layers',
  LibraryBooks: 'library-books', Link: 'link', LinkOff: 'link-off', ListAlt: 'list-alt', Lock: 'lock',
  MailOutline: 'mail-outline', ManageAccounts: 'manage-accounts', ManageSearch: 'manage-search', MenuBook: 'menu-book',
  Mic: 'mic', MicOff: 'mic-off', MonitorHeart: 'monitor-heart', MoreHoriz: 'more-horiz', MoreTime: 'more-time',
  NorthEast: 'north-east', Notes: 'notes', Notifications: 'notifications', NotificationsActive: 'notifications-active',
  PushPin: 'push-pin', NotificationsNone: 'notifications-none', NotificationsOff: 'notifications-off', OpenInNew: 'open-in-new', Palette: 'palette', PanTool: 'pan-tool', PauseCircle: 'pause-circle',
  Person: 'person', PersonAdd: 'person-add', PersonOff: 'person-off', PersonRemove: 'person-remove',
  PhotoLibrary: 'photo-library', PlayArrow: 'play-arrow', PowerSettingsNew: 'power-settings-new',
  PriorityHigh: 'priority-high', Psychology: 'psychology', QrCodeScanner: 'qr-code-scanner',
  QuestionMark: 'question-mark', RadioButtonUnchecked: 'radio-button-unchecked', Refresh: 'refresh', Remove: 'remove',
  Save: 'save', Schedule: 'schedule', Search: 'search', Send: 'send', SentimentSatisfied: 'sentiment-satisfied',
  Settings: 'settings', Share: 'share', Shield: 'shield',
  SignalWifiStatusbarConnectedNoInternet4: 'signal-wifi-statusbar-connected-no-internet-4',
  SmartDisplay: 'smart-display', Stop: 'stop', TableChart: 'table-chart', Tag: 'tag', TextSnippet: 'text-snippet',
  TouchApp: 'touch-app', TripOrigin: 'trip-origin', Undo: 'undo', UnfoldMore: 'unfold-more', Update: 'update',
  Upload: 'upload', Verified: 'verified', VerifiedUser: 'verified-user', VpnKey: 'vpn-key', Warning: 'warning',
  WbSunny: 'wb-sunny', Web: 'web', WifiOff: 'wifi-off', WifiTethering: 'wifi-tethering',
  WorkspacePremium: 'workspace-premium', ZoomOutMap: 'zoom-out-map',
} as const satisfies Record<string, keyof typeof roundGlyphs>;

/**
 * The SF Symbols the screens use, as Material's: Kotlin's `Icons.Check` is `Icons.Check` here
 * (a MaterialIcons glyph name). The fully written Kotlin forms work too:
 * `Icons.Rounded.Cancel`, `Icons.AutoMirrored.Rounded.ArrowBack`, `Icons.Outlined.WbSunny`.
 */
export const Icons = {
  ...rounded,
  Rounded: rounded,
  AutoMirrored: { Rounded: rounded },
  Outlined: { WbSunny: 'wb-sunny-outlined' as IconName },
};

/** Compose's `Icon(icon, contentDescription, tint, Modifier.size(n))`. */
export function Icon({ name, size = 24, color, style, accessibilityLabel }: { name: IconName; size?: number; color?: Color; style?: StyleProp<TextStyle>; accessibilityLabel?: string | null }) {
  const T = useTheme();
  if (name === 'wb-sunny-outlined') return <OutlinedSun size={size} color={color ?? T.text} accessibilityLabel={accessibilityLabel} />;
  return (
    <MaterialIconsRound
      name={name}
      // dp, not sp: Compose's icons don't grow with the system's font size.
      size={sp(size, false)}
      allowFontScaling={false}
      color={color ?? T.text}
      style={style}
      accessible={accessibilityLabel != null}
      accessibilityLabel={accessibilityLabel ?? undefined}
      importantForAccessibility={accessibilityLabel != null ? 'auto' : 'no-hide-descendants'}
    />
  );
}

/** `Icons.Outlined.WbSunny`, from Material's own SVG (the round font has only the filled sun). */
function OutlinedSun({ size, color, accessibilityLabel }: { size: number; color: Color; accessibilityLabel?: string | null }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      accessible={accessibilityLabel != null}
      accessibilityLabel={accessibilityLabel ?? undefined}
      importantForAccessibility={accessibilityLabel != null ? 'auto' : 'no-hide-descendants'}
    >
      <Path
        fill={color}
        d="M6.76 4.84l-1.8-1.79-1.41 1.41 1.79 1.79zM1 10.5h3v2H1zM11 .55h2V3.5h-2zm8.04 2.495l1.408 1.407-1.79 1.79-1.407-1.408zm-1.8 15.115l1.79 1.8 1.41-1.41-1.8-1.79zM20 10.5h3v2h-3zm-8-5c-3.31 0-6 2.69-6 6s2.69 6 6 6 6-2.69 6-6-2.69-6-6-6zm0 10c-2.21 0-4-1.79-4-4s1.79-4 4-4 4 1.79 4 4-1.79 4-4 4zm-1 4h2v2.95h-2zm-7.45-.96l1.41 1.41 1.79-1.8-1.41-1.41z"
      />
    </Svg>
  );
}

/** A card: the panel on the paper, big soft corners, no hairline. (`Modifier.card(padding, color)`) */
export function card(T: Palette, padding = 16, color: Color = T.panel): ViewStyle {
  return { backgroundColor: color, borderRadius: 26, padding };
}

/** `Modifier.card()` as a view: `<Card>…</Card>`. */
export function Card({ padding = 16, color, style, children }: { padding?: number; color?: Color; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const T = useTheme();
  return <View style={[card(T, padding, color ?? T.panel), style]}>{children}</View>;
}

/**
 * Pressed: a touch dimmer and smaller, as the iPhone's buttons are. `outer` is what's drawn under
 * the press (the size, the fill, the clip); the content in `inner` dims and shrinks.
 */
function Press({
  enabled,
  onClick,
  dim = 0.85,
  shrink = true,
  outer,
  inner,
  children,
  testID,
  label,
}: {
  enabled: boolean;
  onClick: () => void;
  dim?: number;
  shrink?: boolean;
  outer: StyleProp<ViewStyle>;
  inner?: StyleProp<ViewStyle>;
  children?: ReactNode;
  testID?: string;
  label?: string;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const [pressed, setPressed] = useState(false);
  const to = (v: number) => Animated.spring(scale, { toValue: v, useNativeDriver: true, speed: 40, bounciness: 0 }).start();
  return (
    <Pressable
      disabled={!enabled}
      onPress={onClick}
      onPressIn={() => { setPressed(true); if (shrink) to(0.98); }}
      onPressOut={() => { setPressed(false); if (shrink) to(1); }}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled }}
      testID={testID}
      style={[{ overflow: 'hidden' }, outer]}
    >
      <Animated.View style={[{ flexGrow: 1 }, inner, { transform: [{ scale }] }]}>
        {children}
        {pressed ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(255,255,255,${+(1 - dim).toFixed(3)})` }]} /> : null}
      </Animated.View>
    </Pressable>
  );
}

const PILL = 999;

/** The one big action of a screen: an orange pill, full width. */
export function BigButton({
  title,
  style,
  enabled = true,
  color,
  text,
  icon,
  busy = false,
  onClick,
  testID,
}: {
  title: string;
  style?: StyleProp<ViewStyle>;
  enabled?: boolean;
  color?: Color;
  text?: Color;
  icon?: IconName | null;
  busy?: boolean;
  onClick: () => void;
  testID?: string;
}) {
  const T = useTheme();
  const fill = color ?? T.action;
  const fg = text ?? (color == null ? T.onAction : '#ffffff');
  return (
    <Press
      enabled={enabled && !busy}
      onClick={onClick}
      testID={testID}
      outer={[{ alignSelf: 'stretch', minHeight: 58, borderRadius: PILL, backgroundColor: enabled ? fill : alpha(fill, 0.45) }, style]}
      inner={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center' }}
    >
      {busy ? (
        <ActivityIndicator color={fg} size="small" />
      ) : (
        <>
          {icon != null ? <View style={{ marginRight: 8 }}><Icon name={icon} size={20} color={fg} /></View> : null}
          <Text style={[body(18, 'bold'), { color: fg }]}>{title}</Text>
        </>
      )}
    </Press>
  );
}

/** A second way out under the big one: no fill, quieter text. */
export function QuietButton({ title, style, color, enabled = true, onClick, testID }: { title: string; style?: StyleProp<ViewStyle>; color?: Color; enabled?: boolean; onClick: () => void; testID?: string }) {
  const T = useTheme();
  const c = color ?? T.text2;
  return (
    <Press
      enabled={enabled}
      onClick={onClick}
      dim={0.6}
      shrink={false}
      testID={testID}
      outer={[{ alignSelf: 'stretch', minHeight: 48 }, style]}
      inner={{ justifyContent: 'center', alignItems: 'center' }}
    >
      <Text style={[body(16, 'semibold'), { color: enabled ? c : alpha(c, 0.4) }]}>{title}</Text>
    </Press>
  );
}

/** A soft pill: a secondary action with a fill (Pedir ajuste, Copiar o link). */
export function SoftButton({
  title,
  style,
  color,
  text,
  icon,
  enabled = true,
  onClick,
  testID,
}: {
  title: string;
  style?: StyleProp<ViewStyle>;
  color?: Color;
  text?: Color;
  icon?: IconName | null;
  enabled?: boolean;
  onClick: () => void;
  testID?: string;
}) {
  const T = useTheme();
  const tx = text ?? T.text;
  return (
    <Press
      enabled={enabled}
      onClick={onClick}
      testID={testID}
      outer={[{ minHeight: 50, borderRadius: PILL, backgroundColor: color ?? T.chip }, style]}
      inner={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 18 }}
    >
      {icon != null ? <View style={{ marginRight: 8 }}><Icon name={icon} size={18} color={tx} /></View> : null}
      <Text style={[body(16, 'semibold'), { color: enabled ? tx : alpha(tx, 0.4) }]}>{title}</Text>
    </Press>
  );
}

/** A small pill button: an icon and a word ("Parar", "Tentar de novo"). */
export function PillButton({
  title,
  icon,
  fill,
  text,
  style,
  enabled = true,
  onClick,
  testID,
}: {
  title: string;
  icon: IconName | null | undefined;
  fill: Color;
  text: Color;
  style?: StyleProp<ViewStyle>;
  enabled?: boolean;
  onClick: () => void;
  testID?: string;
}) {
  return (
    <Press
      enabled={enabled}
      onClick={onClick}
      testID={testID}
      outer={[{ minHeight: 34, borderRadius: PILL, backgroundColor: fill }, style]}
      inner={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14 }}
    >
      {icon != null ? <View style={{ marginRight: 6 }}><Icon name={icon} size={14} color={text} /></View> : null}
      <Text style={[body(13, 'semibold'), { color: text }]}>{title}</Text>
    </Press>
  );
}

/** A choice in a row of them: ink when chosen, a soft fill when not. */
export function Chip({ title, selected = false, style, onClick = () => {}, testID }: { title: string; selected?: boolean; style?: StyleProp<ViewStyle>; onClick?: () => void; testID?: string }) {
  const T = useTheme();
  return (
    <Pressable
      onPress={onClick}
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      testID={testID}
      android_ripple={{ color: alpha(selected ? T.onInk : T.text, 0.12) }}
      style={[{ minHeight: 40, borderRadius: PILL, overflow: 'hidden', backgroundColor: selected ? T.ink : T.chip, paddingHorizontal: 16, justifyContent: 'center', alignItems: 'center' }, style]}
    >
      <Text style={[body(14, 'semibold'), { color: selected ? T.onInk : T.text }]}>{title}</Text>
    </Pressable>
  );
}

/** Where you are in a few steps: the current one a longer dash. */
export function StepDots({ step, of, style }: { step: number; of: number; style?: StyleProp<ViewStyle> }) {
  const T = useTheme();
  const label = t('Passo %lld de %lld', step, of);
  const dots: ReactNode[] = [];
  for (let i = 1; i <= Math.max(of, 1); i++) {
    dots.push(<View key={i} style={{ width: i === step ? 22 : 6, height: 6, borderRadius: 3, backgroundColor: i <= step ? T.action : T.track }} />);
  }
  return (
    <View accessible accessibilityLabel={label} style={[{ flexDirection: 'row', gap: 6 }, style]}>
      {dots}
    </View>
  );
}

/** A screen's big title and the line under it, as every onboarding step opens. */
export function Headline({ title, subtitle, size = 34, style }: { title: string; subtitle?: string | null; size?: number; style?: StyleProp<ViewStyle> }) {
  const T = useTheme();
  return (
    <View style={[{ alignSelf: 'stretch', gap: 10 }, style]}>
      <Text style={[display(size, 'black'), { color: T.text }]}>{title}</Text>
      {subtitle != null ? <Text style={[body(16), { color: T.text2 }]}>{subtitle}</Text> : null}
    </View>
  );
}

/** A small label over a group: "PODE USAR", "ESTE MÊS". */
export function GroupLabel({ text, style }: { text: string; style?: StyleProp<TextStyle> }) {
  const T = useTheme();
  return <Text style={[body(12, 'bold'), { letterSpacing: 0.6, color: T.text3, alignSelf: 'stretch' }, style]}>{text.toUpperCase()}</Text>;
}

/** Kotlin's KeyboardCapitalization, lower-case. */
export type Capitalization = 'none' | 'characters' | 'words' | 'sentences';
/** Kotlin's ImeAction, lower-case. */
export type ImeAction = 'default' | 'done' | 'go' | 'next' | 'previous' | 'search' | 'send' | 'none';

const returnKey = (ime: ImeAction): TextInputProps['returnKeyType'] =>
  ime === 'previous' ? 'previous' : ime === 'none' || ime === 'default' ? 'default' : ime;

/**
 * Compose's BasicTextField: a bare text field (no box, no padding), the cursor in the orange, the
 * text in the theme's ink. The screens draw their own box around it, as the Kotlin does.
 */
export function Field({
  value,
  onValueChange,
  placeholder,
  placeholderColor,
  textStyle,
  singleLine = false,
  minLines,
  maxLines,
  capitalization = 'none',
  imeAction = 'default',
  onDone,
  onFocusChange,
  style,
  inputRef,
  ...rest
}: Omit<TextInputProps, 'value' | 'onChangeText' | 'style' | 'placeholderTextColor'> & {
  value: string;
  onValueChange: (v: string) => void;
  placeholder?: string;
  placeholderColor?: Color;
  textStyle?: StyleProp<TextStyle>;
  singleLine?: boolean;
  minLines?: number;
  maxLines?: number;
  capitalization?: Capitalization;
  imeAction?: ImeAction;
  onDone?: () => void;
  onFocusChange?: (focused: boolean) => void;
  style?: StyleProp<TextStyle>;
  inputRef?: Ref<ComponentRef<typeof TextInput>>;
}) {
  const T = useTheme();
  // A line of the field's text, for its min/max height as lines.
  const flat = StyleSheet.flatten(textStyle) ?? {};
  const line = (flat.lineHeight as number | undefined) ?? Math.round(((flat.fontSize as number | undefined) ?? 16) * 1.35);
  return (
    <TextInput
      ref={inputRef}
      value={value}
      onChangeText={onValueChange}
      placeholder={placeholder}
      placeholderTextColor={placeholderColor ?? T.text3}
      multiline={!singleLine}
      autoCapitalize={capitalization}
      returnKeyType={returnKey(imeAction)}
      submitBehavior={singleLine || imeAction !== 'default' ? 'blurAndSubmit' : 'newline'}
      onSubmitEditing={onDone ? () => onDone() : undefined}
      onFocus={() => onFocusChange?.(true)}
      onBlur={() => onFocusChange?.(false)}
      selectionColor={Platform.OS === 'ios' ? T.action : alpha(T.action, 0.35)}
      cursorColor={T.action}
      underlineColorAndroid="transparent"
      textAlignVertical={singleLine ? 'center' : 'top'}
      style={[
        { color: T.text, padding: 0, margin: 0 },
        textStyle,
        minLines != null && !singleLine ? { minHeight: line * minLines } : null,
        maxLines != null && !singleLine ? { maxHeight: line * maxLines } : null,
        style,
      ]}
      {...rest}
    />
  );
}

/** A big text field on the paper: rounded type, a fill, the orange ring when focused. */
export function BigField({
  placeholder,
  value,
  onValueChange,
  style,
  capitalization = 'words',
  imeAction = 'done',
  onDone = () => {},
  testID,
  autoFocus,
}: {
  placeholder: string;
  value: string;
  onValueChange: (v: string) => void;
  style?: StyleProp<ViewStyle>;
  capitalization?: Capitalization;
  imeAction?: ImeAction;
  onDone?: () => void;
  testID?: string;
  autoFocus?: boolean;
}) {
  const T = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View
      style={[
        { alignSelf: 'stretch', minHeight: 58, backgroundColor: T.panel, borderRadius: 20, borderWidth: 2, borderColor: focused ? T.action : 'transparent', paddingHorizontal: 16 /* 18 less the border */, justifyContent: 'center' },
        style,
      ]}
    >
      <Field
        value={value}
        onValueChange={onValueChange}
        placeholder={placeholder}
        singleLine
        textStyle={display(22, 'extrabold')}
        capitalization={capitalization}
        imeAction={imeAction}
        onDone={onDone}
        onFocusChange={setFocused}
        testID={testID}
        autoFocus={autoFocus}
      />
    </View>
  );
}

/** A round icon tile: the colored square an option or a row starts with. */
export function IconTile({ icon, tint, fill, size = 44 }: { icon: IconName; tint?: Color; fill?: Color; size?: number }) {
  const T = useTheme();
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.34, backgroundColor: fill ?? T.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} size={size * 0.46} color={tint ?? T.actionText} />
    </View>
  );
}

/** A small colored label: what state something is in. */
export function Pill({ text, color }: { text: string; color?: Color }) {
  const T = useTheme();
  const c = color ?? T.text2;
  return (
    <View style={{ backgroundColor: alpha(c, 0.12), borderRadius: PILL, paddingHorizontal: 8, paddingVertical: 3 }}>
      <Text style={[body(12, 'semibold'), { color: c }]}>{text}</Text>
    </View>
  );
}

/**
 * A chat bubble: round, with the bottom corner by the speaker tighter (on the last of a group).
 * Kotlin's `BubbleShape(mine, tail)` is a shape; here it's the corners as a style.
 */
export function BubbleShape(mine: boolean, tail = true): ViewStyle {
  const r = 22;
  const tt = tail ? 6 : r;
  return {
    borderTopLeftRadius: r,
    borderTopRightRadius: r,
    borderBottomLeftRadius: mine ? r : tt,
    borderBottomRightRadius: mine ? tt : r,
  };
}

const standard = Easing.bezier(0.4, 0, 0.2, 1); // Compose's FastOutSlowIn, a tween's default

/** One value going from → to and back, forever, after a delay each way (Compose's infiniteRepeatable(tween(…, delay), Reverse)). */
function useBounce(from: number, to: number, duration: number, delay: number, easing = standard, native = true): Animated.Value {
  const v = useRef(new Animated.Value(from)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(delay),
        Animated.timing(v, { toValue: to, duration, easing, useNativeDriver: native }),
        Animated.timing(v, { toValue: from, duration, easing, useNativeDriver: native }),
        Animated.delay(delay),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [v, from, to, duration, delay, easing, native]);
  return v;
}

function HopDot({ i, color }: { i: number; color: Color }) {
  const y = useBounce(2, -3, 420, i * 140);
  return <Animated.View style={{ width: 7, height: 7, borderRadius: 3.5, backgroundColor: color, transform: [{ translateY: y }] }} />;
}

/** "Writing…", as a chat says it: three dots hopping in a bubble, and what it's doing now. */
export function TypingBubble({ label }: { label?: string | null }) {
  const T = useTheme();
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: T.panel, paddingHorizontal: 16, paddingVertical: 14, alignSelf: 'flex-start' }, BubbleShape(false)]}>
      <View style={{ flexDirection: 'row', gap: 5 }}>
        {[0, 1, 2].map((i) => <HopDot key={i} i={i} color={T.text3} />)}
      </View>
      {label != null ? <Text numberOfLines={1} style={[body(15), { color: T.text2, flexShrink: 1 }]}>{label}</Text> : null}
    </View>
  );
}

function BreathDot({ i, color }: { i: number; color: Color }) {
  const a = useBounce(0.25, 1, 600, i * 200);
  return <Animated.View style={{ width: 5, height: 5, borderRadius: 2.5, backgroundColor: color, opacity: a }} />;
}

/** Dots that breathe while something works. */
export function WorkingDots() {
  const T = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 3 }}>
      {[0, 1, 2].map((i) => <BreathDot key={i} i={i} color={T.accent} />)}
    </View>
  );
}

function mix(a: [number, number, number, number], b: [number, number, number, number], f: number): [number, number, number, number] {
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] + (b[3] - a[3]) * f];
}

function rgbaOf(c: Color): [number, number, number, number] {
  if (c.startsWith('#') && c.length >= 7) {
    const v = parseInt(c.slice(1, 7), 16);
    return [(v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff, c.length === 9 ? parseInt(c.slice(7, 9), 16) / 255 : 1];
  }
  const m = c.match(/rgba?\(([^)]+)\)/);
  if (m) { const p = m[1].split(',').map((x) => parseFloat(x)); return [p[0], p[1], p[2], p[3] ?? 1]; }
  return [0, 0, 0, 1];
}

const WEDGES = 72;

/**
 * A ring that turns around whoever's working: the toucan's orange chasing the agent's color.
 * `size` is the ring's side (Kotlin's `Modifier.requiredSize(…)`). SVG has no sweep gradient, so
 * it's drawn as thin wedges of the gradient, seen through the ring (a mask).
 */
export function WorkingRing({ color, corner = 14, width = 2.5, size, style }: { color?: Color; corner?: number; width?: number; size: number; style?: StyleProp<ViewStyle> }) {
  const T = useTheme();
  const accent = T.accent;
  const c = color ?? accent;
  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 1600, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [spin]);
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const id = 'ring' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const wedges = useMemo(() => {
    const stops = [rgbaOf(accent), rgbaOf(c), rgbaOf(alpha(accent, 0.1)), rgbaOf(accent)];
    const cx = size / 2, cy = size / 2, r = size;
    const out: { d: string; fill: string; opacity: number }[] = [];
    for (let i = 0; i < WEDGES; i++) {
      const f = (i + 0.5) / WEDGES;
      const seg = Math.min(2, Math.floor(f * 3));
      const [cr, cg, cb, ca] = mix(stops[seg], stops[seg + 1], f * 3 - seg);
      // A hair over its share, so no seam shows between two wedges.
      const a0 = (i / WEDGES) * Math.PI * 2;
      const a1 = ((i + 1.15) / WEDGES) * Math.PI * 2;
      const d = `M${cx},${cy}L${cx + r * Math.cos(a0)},${cy + r * Math.sin(a0)}L${cx + r * Math.cos(a1)},${cy + r * Math.sin(a1)}Z`;
      out.push({ d, fill: `rgb(${Math.round(cr)},${Math.round(cg)},${Math.round(cb)})`, opacity: ca });
    }
    return out;
  }, [accent, c, size]);
  return (
    <Animated.View pointerEvents="none" style={[{ width: size, height: size, transform: [{ rotate }] }, style]}>
      <Svg width={size} height={size}>
        <Defs>
          <Mask id={id} maskUnits="userSpaceOnUse" x={0} y={0} width={size} height={size}>
            <Rect x={width / 2} y={width / 2} width={size - width} height={size - width} rx={corner} ry={corner} stroke="#ffffff" strokeWidth={width} fill="none" />
          </Mask>
        </Defs>
        <G mask={`url(#${id})`}>
          {wedges.map((w, i) => <Path key={i} d={w.d} fill={w.fill} fillOpacity={w.opacity} />)}
        </G>
      </Svg>
    </Animated.View>
  );
}

/**
 * Approve by holding, for what can't be undone (an e-mail sent, a payment): a slip of the thumb
 * doesn't count. The fill takes 1.2 s; letting go before resets it.
 */
export function HoldToApprove({ onApprove }: { onApprove: () => void }) {
  const T = useTheme();
  const [holding, setHolding] = useState(false);
  const [past, setPast] = useState(false); // progress > 0.5: the words turn white
  const progress = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const label = t('Segure pra aprovar');
  const approve = useRef(onApprove);
  approve.current = onApprove;

  useEffect(() => {
    const sub = progress.addListener(({ value }) => setPast(value > 0.5));
    return () => progress.removeListener(sub);
  }, [progress]);

  useEffect(() => {
    Animated.timing(progress, holding ? { toValue: 1, duration: 1200, easing: Easing.linear, useNativeDriver: false } : { toValue: 0, duration: 300, easing: standard, useNativeDriver: false }).start();
    if (!holding) return;
    if (Platform.OS === 'android') void Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Long_Press).catch(() => {});
    else void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    timer.current = setTimeout(() => {
      timer.current = null;
      setHolding(false);
      if (Platform.OS === 'android') void Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Confirm).catch(() => {});
      else void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      approve.current();
    }, 1200);
    return () => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } };
  }, [holding, progress]);

  const fg = past ? '#ffffff' : T.danger;
  return (
    <Pressable
      onPressIn={() => setHolding(true)}
      onPressOut={() => setHolding(false)}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === 'activate') onApprove(); }}
      style={{ alignSelf: 'stretch', height: 58, borderRadius: PILL, overflow: 'hidden', backgroundColor: alpha(T.danger, 0.15), justifyContent: 'center' }}
    >
      <Animated.View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: T.danger, width: progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }} />
      <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center' }}>
        <Icon name={Icons.TouchApp} size={20} color={fg} />
        <View style={{ width: 8 }} />
        <Text style={[body(18, 'bold'), { color: fg }]}>{holding ? t('Segure…') : label}</Text>
      </View>
    </Pressable>
  );
}

/** A row of things that wrap to the next line when they don't fit (Flow on the iPhone). */
export function Flow({ spacing = 8, style, children }: { spacing?: number; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  return <View style={[{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing }, style]}>{children}</View>;
}
