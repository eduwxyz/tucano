import {
  Children,
  cloneElement,
  createContext,
  isValidElement,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactElement,
  type ReactNode,
  type Ref,
} from 'react';
import {
  ActivityIndicator,
  Animated,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type KeyboardTypeOptions,
  type LayoutChangeEvent,
  type RefreshControlProps,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import * as ExpoHaptics from 'expo-haptics';
import { Field, GroupLabel, Icon, Icons, type Capitalization, type IconName, type ImeAction } from '../ui/Design';
import { Confirm, Sheet } from '../ui/Scaffolds';
import { alpha, body, useTheme, type Color } from '../ui/Theme';
import { t } from '../ui/L10n';

// The pieces group C's screens share: the iPhone's Form (sections on the paper, rows of fields,
// toggles and pickers), a sheet whose changes aren't lost by a swipe (Forms.swift), pull to
// refresh, the round ink button by a tab's title, and the haptics.

const WHITE = '#ffffff'; // Kotlin's Color.White

/** The iPhone's feedback generators, as Android's haptics. */
export class Haptics {
  /** UISelectionFeedbackGenerator: a chip, a toggle in a list. */
  selection(): void {
    if (Platform.OS === 'android') void ExpoHaptics.performAndroidHapticsAsync(ExpoHaptics.AndroidHaptics.Segment_Tick).catch(() => {});
    else void ExpoHaptics.selectionAsync().catch(() => {});
  }
  /** UINotificationFeedbackGenerator(.success): a save that went through. */
  success(): void {
    if (Platform.OS === 'android') void ExpoHaptics.performAndroidHapticsAsync(ExpoHaptics.AndroidHaptics.Confirm).catch(() => {});
    else void ExpoHaptics.notificationAsync(ExpoHaptics.NotificationFeedbackType.Success).catch(() => {});
  }
  /** UIImpactFeedbackGenerator: a big tap (Conversar), a tap on the browser's picture. */
  impact(): void {
    if (Platform.OS === 'android') void ExpoHaptics.performAndroidHapticsAsync(ExpoHaptics.AndroidHaptics.Context_Click).catch(() => {});
    else void ExpoHaptics.impactAsync(ExpoHaptics.ImpactFeedbackStyle.Medium).catch(() => {});
  }
}

const haptics = new Haptics();

/** Kotlin's `rememberHaptics()`: the feedback generators (one for the whole app; they hold nothing). */
export function rememberHaptics(): Haptics {
  return haptics;
}

/** `rememberHaptics()` by the name a hook takes. */
export const useHaptics = rememberHaptics;

/** The pull-to-refresh a `Refreshable` around a scrolling list gives it (for a list deeper inside). */
const RefreshContext = createContext<ReactElement | null>(null);

/** The pull-to-refresh of the `Refreshable` around this view, for its ScrollView/FlatList's `refreshControl`. */
export function useRefreshControl(): ReactElement | undefined {
  return useContext(RefreshContext) ?? undefined;
}

/** A form's page: its sections one under the other, scrolling. */
export function FormColumn({
  modifier,
  style,
  refreshControl,
  children,
}: {
  modifier?: StyleProp<ViewStyle>;
  style?: StyleProp<ViewStyle>;
  refreshControl?: ReactElement;
  children?: ReactNode;
}) {
  const around = useRefreshControl();
  const control = refreshControl ?? around;
  return (
    <ScrollView
      style={[{ alignSelf: 'stretch', flex: 1 }, modifier, style]}
      contentContainerStyle={{ paddingTop: 8, paddingBottom: 32, gap: 18 }}
      keyboardShouldPersistTaps="handled"
      refreshControl={control as ReactElement<RefreshControlProps> | undefined}
    >
      {children}
    </ScrollView>
  );
}

/** A Form's Section: a label over it, its rows on the panel, a line under it. */
export function FormSection({
  header = null,
  footer = null,
  footerColor,
  background,
  children,
}: {
  header?: string | null;
  footer?: string | null;
  footerColor?: Color;
  background?: Color;
  children?: ReactNode;
}) {
  const T = useTheme();
  return (
    <View style={{ alignSelf: 'stretch', paddingHorizontal: 16, gap: 6 }}>
      {header != null && header.length > 0 ? <GroupLabel text={header} style={{ paddingLeft: 4, paddingTop: 2 }} /> : null}
      <View style={{ alignSelf: 'stretch', backgroundColor: background ?? T.panel, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 4 }}>{children}</View>
      {footer != null && footer.length > 0 ? <Text style={[body(13), { color: footerColor ?? T.text3, paddingHorizontal: 4 }]}>{footer}</Text> : null}
    </View>
  );
}

/** A row of a section: at least a finger tall. */
export function FormRow({
  modifier,
  style,
  minHeight = 48,
  onClick = null,
  enabled = true,
  accessibilityLabel,
  accessibilityRole,
  accessibilityState,
  testID,
  children,
}: {
  modifier?: StyleProp<ViewStyle>;
  style?: StyleProp<ViewStyle>;
  minHeight?: number;
  onClick?: (() => void) | null;
  enabled?: boolean;
  accessibilityLabel?: string;
  accessibilityRole?: 'button' | 'switch' | 'none';
  accessibilityState?: { checked?: boolean; disabled?: boolean; selected?: boolean };
  testID?: string;
  children?: ReactNode;
}) {
  const T = useTheme();
  const row: ViewStyle = { alignSelf: 'stretch', minHeight, flexDirection: 'row', alignItems: 'center', gap: 8 };
  if (onClick == null) {
    return (
      <View style={[row, modifier, style]} testID={testID}>
        {children}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onClick}
      disabled={!enabled}
      accessibilityRole={accessibilityRole ?? 'button'}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !enabled, ...accessibilityState }}
      android_ripple={{ color: alpha(T.text, 0.12) }}
      testID={testID}
      style={[row, modifier, style]}
    >
      {children}
    </Pressable>
  );
}

/** Kotlin's KeyboardType, lower-case. */
export type KeyboardType = 'text' | 'ascii' | 'number' | 'phone' | 'uri' | 'email' | 'password' | 'numberPassword' | 'decimal';

function keyboardOf(k: KeyboardType): KeyboardTypeOptions {
  switch (k) {
    case 'ascii': return Platform.OS === 'ios' ? 'ascii-capable' : 'default';
    case 'number': return 'number-pad';
    case 'phone': return 'phone-pad';
    case 'uri': return Platform.OS === 'ios' ? 'url' : 'default';
    case 'email': return 'email-address';
    case 'password': return Platform.OS === 'android' ? 'visible-password' : 'default';
    case 'numberPassword': return 'number-pad';
    case 'decimal': return 'decimal-pad';
    default: return 'default';
  }
}

/** A text field in a row: plain, with its placeholder. */
export function FormField({
  value,
  onValueChange,
  placeholder,
  modifier,
  style,
  singleLine = true,
  minLines = 1,
  maxLines,
  capitalization = 'sentences',
  autoCorrect = true,
  keyboardType = 'text',
  imeAction = 'default',
  onSubmit = null,
  enabled = true,
  color,
  inputRef,
  autoFocus,
  testID,
}: {
  value: string;
  onValueChange: (v: string) => void;
  placeholder: string;
  /** The field's own box (Kotlin's `modifier`). */
  modifier?: StyleProp<TextStyle>;
  /** The text's style (Kotlin's `style: TextStyle`), body(16) unless given. */
  style?: TextStyle;
  singleLine?: boolean;
  minLines?: number;
  maxLines?: number;
  capitalization?: Capitalization;
  autoCorrect?: boolean;
  keyboardType?: KeyboardType;
  imeAction?: ImeAction;
  onSubmit?: (() => void) | null;
  enabled?: boolean;
  color?: Color;
  inputRef?: Ref<ComponentRef<typeof TextInput>>;
  autoFocus?: boolean;
  testID?: string;
}) {
  const T = useTheme();
  const textStyle = style ?? body(16);
  const ime: ImeAction = onSubmit != null && imeAction === 'default' ? 'done' : imeAction;
  const lines = maxLines ?? (singleLine ? 1 : undefined);
  return (
    <Field
      value={value}
      onValueChange={onValueChange}
      placeholder={placeholder}
      placeholderColor={T.text3}
      textStyle={[textStyle, { color: enabled ? (color ?? T.text) : T.text3 }]}
      singleLine={singleLine}
      minLines={singleLine ? undefined : minLines}
      maxLines={singleLine ? undefined : lines}
      capitalization={capitalization}
      autoCorrect={autoCorrect}
      keyboardType={keyboardOf(keyboardType)}
      imeAction={ime}
      onDone={onSubmit ?? undefined}
      editable={enabled}
      inputRef={inputRef}
      autoFocus={autoFocus}
      testID={testID}
      style={[{ alignSelf: 'stretch', paddingVertical: 12 }, modifier]}
    />
  );
}

/** Material's Switch, in the toucan's orange: the thumb white, the track off a soft gray. */
export function TucanoSwitch({ checked, onChange, enabled = true, on }: { checked: boolean; onChange: ((v: boolean) => void) | null; enabled?: boolean; on?: Color }) {
  const T = useTheme();
  const track = on ?? T.accent;
  return (
    <View pointerEvents={onChange == null ? 'none' : 'auto'} importantForAccessibility={onChange == null ? 'no-hide-descendants' : 'auto'}>
      <Switch
        value={checked}
        onValueChange={onChange ?? undefined}
        disabled={!enabled}
        trackColor={{ false: T.track, true: track }}
        thumbColor={WHITE}
        ios_backgroundColor={T.track}
        style={enabled ? undefined : { opacity: 0.38 }}
      />
    </View>
  );
}

/** A toggle row: its words, and the switch in the toucan's orange. */
export function FormToggle({
  title,
  checked,
  onChange,
  enabled = true,
  detail = null,
}: {
  title: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  enabled?: boolean;
  detail?: string | null;
}) {
  const T = useTheme();
  return (
    <FormRow
      onClick={() => onChange(!checked)}
      enabled={enabled}
      accessibilityRole="switch"
      accessibilityLabel={detail != null ? `${title}, ${detail}` : title}
      accessibilityState={{ checked }}
    >
      <View style={{ flex: 1, paddingVertical: 8 }}>
        <Text style={[body(16), { color: enabled ? T.text : T.text3 }]}>{title}</Text>
        {detail != null ? <Text style={[body(13), { color: T.text3 }]}>{detail}</Text> : null}
      </View>
      <TucanoSwitch checked={checked} onChange={onChange} enabled={enabled} />
    </FormRow>
  );
}

/**
 * Material's DropdownMenu: a panel of choices over everything, by what it's in (the view around
 * it is its anchor: put it next to the button, inside the same view). It opens below the anchor,
 * from its start; it moves to the anchor's end, or above it, when it would leave the screen.
 */
export function DropdownMenu({
  expanded,
  onDismissRequest,
  containerColor,
  shape = 4,
  offset,
  modifier,
  style,
  children,
}: {
  expanded: boolean;
  onDismissRequest: () => void;
  containerColor?: Color;
  /** The corners' radius (Compose's `shape`: extraSmall, 4, unless given). */
  shape?: number;
  /** Compose's DpOffset: moved this much from where it would open. */
  offset?: { x: number; y: number };
  modifier?: StyleProp<ViewStyle>;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}) {
  const T = useTheme();
  const probe = useRef<ComponentRef<typeof View>>(null);
  const screen = useWindowDimensions();
  const [anchor, setAnchor] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    if (!expanded) { setAnchor(null); setSize(null); return; }
    probe.current?.measureInWindow((x: number, y: number, w: number, h: number) => setAnchor({ x, y, w, h }));
  }, [expanded]);

  const margin = 48; // Compose keeps a menu this far from the window's edges, when it can
  let left = 0;
  let top = 0;
  if (anchor != null && size != null) {
    const dx = offset?.x ?? 0;
    const dy = offset?.y ?? 0;
    left = anchor.x + dx;
    if (left + size.w > screen.width - 8) left = anchor.x + anchor.w - size.w - dx;
    left = Math.max(8, Math.min(left, screen.width - size.w - 8));
    top = anchor.y + anchor.h + dy;
    if (top + size.h > screen.height - margin) {
      const above = anchor.y - size.h - dy;
      top = above >= margin ? above : Math.max(margin, screen.height - margin - size.h);
    }
  }
  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (size == null || Math.abs(size.w - width) > 0.5 || Math.abs(size.h - height) > 0.5) setSize({ w: width, h: height });
  };

  return (
    <>
      <View ref={probe} collapsable={false} pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }} />
      {expanded ? (
        <Modal visible transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onDismissRequest}>
          <Pressable style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }} onPress={onDismissRequest} accessible={false} />
          {anchor != null ? (
            <View
              onLayout={onLayout}
              style={[
                {
                  position: 'absolute',
                  left,
                  top,
                  opacity: size == null ? 0 : 1,
                  minWidth: 112,
                  maxWidth: 280,
                  maxHeight: screen.height - margin * 2,
                  backgroundColor: containerColor ?? T.panel,
                  borderRadius: shape,
                  paddingVertical: 8,
                  elevation: 3,
                  shadowColor: '#000000',
                  shadowOpacity: 0.18,
                  shadowRadius: 6,
                  shadowOffset: { width: 0, height: 2 },
                },
                modifier,
                style,
              ]}
            >
              <ScrollView bounces={false} style={{ flexGrow: 0 }}>{children}</ScrollView>
            </View>
          ) : null}
        </Modal>
      ) : null}
    </>
  );
}

/** Material's DropdownMenuItem: a choice of a menu, its words between an icon and a trailing one. */
export function DropdownMenuItem({
  text,
  onClick,
  leadingIcon,
  trailingIcon,
  enabled = true,
}: {
  text: ReactNode;
  onClick: () => void;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
  enabled?: boolean;
}) {
  const T = useTheme();
  return (
    <Pressable
      onPress={onClick}
      disabled={!enabled}
      accessibilityRole="menuitem"
      android_ripple={{ color: alpha(T.text, 0.12) }}
      style={{ minHeight: 48, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 12, opacity: enabled ? 1 : 0.38 }}
    >
      {leadingIcon != null ? leadingIcon : null}
      <View style={{ flexShrink: 1, flexGrow: 1 }}>{text}</View>
      {trailingIcon != null ? trailingIcon : null}
    </Pressable>
  );
}

/** A picker row (the iPhone's menu Picker): the title, the choice, a menu of the others. */
export function FormPicker({
  title,
  selected,
  options, // id to label
  onSelect,
  enabled = true,
}: {
  title: string;
  selected: string;
  options: readonly (readonly [string, string])[];
  onSelect: (id: string) => void;
  enabled?: boolean;
}) {
  const T = useTheme();
  const [open, setOpen] = useState(false);
  const label = options.find((o) => o[0] === selected)?.[1] ?? '';
  return (
    <View style={{ alignSelf: 'stretch' }}>
      <FormRow onClick={() => setOpen(true)} enabled={enabled} accessibilityLabel={`${title}, ${label}`}>
        <Text numberOfLines={1} ellipsizeMode="tail" style={[body(16), { color: enabled ? T.text : T.text3, flex: 1 }]}>{title}</Text>
        <Text numberOfLines={1} ellipsizeMode="tail" style={[body(16), { color: enabled ? T.text2 : T.text3, flexShrink: 1, maxWidth: '50%' }]}>{label}</Text>
        <Icon name={Icons.UnfoldMore} size={18} color={T.text3} />
      </FormRow>
      <View style={{ position: 'absolute', top: 0, right: 0, width: 0, height: 0 }}>
        <DropdownMenu expanded={open} onDismissRequest={() => setOpen(false)} containerColor={T.panel}>
          {options.map(([id, text]) => (
            <DropdownMenuItem
              key={id}
              text={<Text style={[body(16), { color: T.text }]}>{text}</Text>}
              trailingIcon={id === selected ? <Icon name={Icons.Check} size={24} color={T.actionText} /> : null}
              onClick={() => { setOpen(false); onSelect(id); }}
            />
          ))}
        </DropdownMenu>
      </View>
    </View>
  );
}

/** A row that's a button: its words in the orange, or red when it destroys. */
export function FormButton({
  title,
  destructive = false,
  enabled = true,
  icon = null,
  busy = false,
  onClick,
}: {
  title: string;
  destructive?: boolean;
  enabled?: boolean;
  icon?: IconName | null;
  busy?: boolean;
  onClick: () => void;
}) {
  const T = useTheme();
  const color = destructive ? T.danger : T.actionText;
  return (
    <FormRow onClick={onClick} enabled={enabled && !busy} accessibilityLabel={title}>
      {icon != null ? <Icon name={icon} size={20} color={enabled ? color : T.text3} /> : null}
      <Text style={[body(16, 'medium'), { color: enabled ? color : T.text3, flex: 1 }]}>{title}</Text>
      {busy ? <ActivityIndicator color={T.text3} size="small" style={{ width: 18, height: 18 }} /> : null}
    </FormRow>
  );
}

/** A line in red, inside a form: what went wrong there. */
export function FormError({ text }: { text: string }) {
  const T = useTheme();
  return (
    <FormSection>
      <Text style={[body(15), { color: T.danger, paddingVertical: 12 }]}>{text}</Text>
    </FormSection>
  );
}

/**
 * A form in a sheet, as Forms.swift guards it: Cancelar with changes not saved asks "Descartar as
 * mudanças?", a swipe down waits, and while a save goes nothing closes it.
 */
export function FormSheet({
  onDismiss,
  title,
  dirty,
  busy = false,
  confirm = null,
  confirmEnabled = true,
  onConfirm = () => {},
  children,
}: {
  onDismiss: () => void;
  title: string;
  dirty: boolean;
  busy?: boolean;
  confirm?: string | null;
  confirmEnabled?: boolean;
  onConfirm?: () => void;
  children?: ReactNode;
}) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Sheet
        onDismiss={onDismiss}
        title={title}
        onCancel={() => { if (!busy) { if (dirty) setAsking(true); else onDismiss(); } }}
        confirm={confirm}
        confirmEnabled={confirmEnabled}
        busy={busy}
        onConfirm={onConfirm}
        dismissable={!dirty && !busy}
      >
        {children}
      </Sheet>
      {asking ? (
        <Confirm
          title={t('Descartar as mudanças?')}
          action={t('Descartar')}
          destructive
          cancel={t('Continuar editando')}
          onDismiss={() => setAsking(false)}
          onConfirm={onDismiss}
        />
      ) : null}
    </>
  );
}

/**
 * Pull down to load again (`.refreshable`). The list inside gets the pull: a single ScrollView or
 * FlatList child is given it as its `refreshControl`; one deeper inside takes it with
 * `useRefreshControl()`; or `children` can be a function of it.
 */
export function Refreshable({
  onRefresh,
  modifier,
  style,
  children,
}: {
  onRefresh: () => Promise<unknown> | void;
  modifier?: StyleProp<ViewStyle>;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode | ((refreshControl: ReactElement) => ReactNode);
}) {
  const T = useTheme();
  const [refreshing, setRefreshing] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  const latest = useRef(onRefresh);
  latest.current = onRefresh;
  const control = useMemo(
    () => (
      <RefreshControl
        refreshing={refreshing}
        onRefresh={() => {
          setRefreshing(true);
          void (async () => {
            try { await latest.current(); } catch {} finally { if (alive.current) setRefreshing(false); }
          })();
        }}
        colors={[T.accent]}
        tintColor={T.accent}
        progressBackgroundColor={T.panel}
      />
    ),
    [refreshing, T],
  );
  let content: ReactNode;
  if (typeof children === 'function') {
    content = children(control);
  } else {
    const kids = Children.toArray(children);
    const only = kids.length === 1 ? kids[0] : null;
    content = only != null && isValidElement(only) && typeof only.type !== 'string'
      ? cloneElement(only as ReactElement<{ refreshControl?: ReactElement }>, { refreshControl: control })
      : children;
  }
  return (
    <View style={[{ flex: 1, alignSelf: 'stretch' }, modifier, style]}>
      <RefreshContext.Provider value={control}>{content}</RefreshContext.Provider>
    </View>
  );
}

/** The round ink button by a tab's big title: "+", invite. */
export function RoundInkButton({ icon, label, onClick }: { icon: IconName; label: string; onClick: () => void }) {
  const T = useTheme();
  return (
    <Pressable
      onPress={onClick}
      accessibilityRole="button"
      accessibilityLabel={label}
      android_ripple={{ color: alpha(T.onInk, 0.2) }}
      style={{ width: 44, height: 44, borderRadius: 22, overflow: 'hidden', backgroundColor: T.ink, alignItems: 'center', justifyContent: 'center' }}
    >
      <Icon name={icon} size={22} color={T.onInk} />
    </Pressable>
  );
}

/** One choice of a menu: an icon and its words, red when it destroys. */
export function MenuChoice({
  title,
  icon = null,
  destructive = false,
  onClick,
}: {
  title: string;
  icon?: IconName | null;
  destructive?: boolean;
  onClick: () => void;
}) {
  const T = useTheme();
  const color = destructive ? T.danger : T.text;
  return (
    <DropdownMenuItem
      text={<Text style={[body(16), { color }]}>{title}</Text>}
      leadingIcon={icon != null ? <Icon name={icon} size={24} color={color} /> : null}
      onClick={onClick}
    />
  );
}

function Segment({ title, on, onSelect }: { title: string; on: boolean; onSelect: () => void }) {
  const T = useTheme();
  const v = useRef(new Animated.Value(on ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(v, { toValue: on ? 1 : 0, duration: 300, useNativeDriver: false }).start();
  }, [on, v]);
  const fill = v.interpolate({ inputRange: [0, 1], outputRange: [alpha(T.panel, 0), T.panel] });
  return (
    <Pressable onPress={onSelect} accessibilityRole="tab" accessibilityState={{ selected: on }} style={{ flex: 1 }}>
      <Animated.View
        style={[
          { minHeight: 38, borderRadius: 999, backgroundColor: fill, alignItems: 'center', justifyContent: 'center' },
          on ? { elevation: 1.5, shadowColor: '#000000', shadowOpacity: 0.12, shadowRadius: 1.5, shadowOffset: { width: 0, height: 1 } } : null,
        ]}
      >
        <Text numberOfLines={1} style={[body(14, on ? 'bold' : 'semibold'), { color: on ? T.text : T.text2 }]}>{title}</Text>
      </Animated.View>
    </Pressable>
  );
}

/** A segmented choice on a track: the chosen one a light capsule (Agentes · Pessoas · Wiki). */
export function SegmentedTrack({
  titles,
  selected,
  onSelect,
  modifier,
  style,
}: {
  titles: readonly string[];
  selected: number;
  onSelect: (i: number) => void;
  modifier?: StyleProp<ViewStyle>;
  style?: StyleProp<ViewStyle>;
}) {
  const T = useTheme();
  return (
    <View style={[{ alignSelf: 'stretch', flexDirection: 'row', backgroundColor: T.sunk, borderRadius: 999, padding: 4 }, modifier, style]}>
      {titles.map((title, i) => (
        <Segment key={i} title={title} on={selected === i} onSelect={() => onSelect(i)} />
      ))}
    </View>
  );
}

/** A small bordered capsule button (`.bordered`, `.controlSize(.small)`). */
export function SmallButton({
  title,
  icon = null,
  prominent = false,
  tint,
  destructive = false,
  enabled = true,
  onClick,
  style,
}: {
  title: string;
  icon?: IconName | null;
  prominent?: boolean;
  tint?: Color;
  destructive?: boolean;
  enabled?: boolean;
  onClick: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const T = useTheme();
  const c = tint ?? T.actionText;
  const text = prominent ? T.onAction : destructive ? T.danger : c;
  const fill = prominent ? T.action : destructive ? alpha(T.danger, 0.12) : alpha(c, 0.12);
  return (
    <Pressable
      onPress={onClick}
      disabled={!enabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !enabled }}
      android_ripple={{ color: alpha(text, 0.16) }}
      style={[
        {
          minHeight: 32,
          borderRadius: 999,
          overflow: 'hidden',
          backgroundColor: enabled ? fill : alpha(fill, 0.06),
          paddingHorizontal: 12,
          flexDirection: 'row',
          alignItems: 'center',
        },
        style,
      ]}
    >
      {icon != null ? (
        <>
          <Icon name={icon} size={14} color={enabled ? text : T.text3} />
          <View style={{ width: 5 }} />
        </>
      ) : null}
      <Text style={[body(13, 'semibold'), { color: enabled ? text : T.text3 }]}>{title}</Text>
    </Pressable>
  );
}
