import { Fragment, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react'
import {
  ActivityIndicator,
  Animated,
  Easing,
  Linking,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native'
import * as Clipboard from 'expo-clipboard'
import * as DocumentPicker from 'expo-document-picker'
import { File } from 'expo-file-system'
import * as Haptics from 'expo-haptics'
import * as WebBrowser from 'expo-web-browser'
import RNDateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker'
import { Refusal } from '../app/Store'
import { Empty, Confirm, Sheet } from '../ui/Scaffolds'
import { Field, GroupLabel, Icon, Icons, PillButton, type Capitalization, type IconName, type ImeAction } from '../ui/Design'
import { t } from '../ui/L10n'
import { alpha, body, useTheme, type Color, type Weight } from '../ui/Theme'

// The iPhone's grouped lists and forms (List, Form, Section, Toggle, Picker…), the redesign's way:
// soft panels on the paper, a small label over each group, a quiet line under it. Shared by the
// Você tab's screens (settings, accounts, connectors, skills, the wiki).

const MONO = Platform.OS === 'ios' ? 'Menlo' : 'monospace'

/** The haptic Compose's `HapticFeedbackType.SegmentTick` is (the iPhone's selection tick). */
function segmentTick(): void {
  if (Platform.OS === 'android') void Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Segment_Tick).catch(() => {})
  else void Haptics.selectionAsync().catch(() => {})
}

/** The haptic Compose's `HapticFeedbackType.Confirm` is (the iPhone's success). */
function confirmTap(): void {
  if (Platform.OS === 'android') void Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Confirm).catch(() => {})
  else void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
}

/**
 * A list of groups that scrolls; pulled down, it loads again when `refresh` is given.
 *
 * Kotlin's YouList is a LazyColumn whose content adds items (`youSection { … }`); here it's a
 * ScrollView, and its children are the groups: `<YouSection>` elements, or what `youSection(…)`
 * returns (the same element, keyed), one after the other.
 */
export function YouList({
  style,
  refresh,
  children,
}: {
  style?: StyleProp<ViewStyle>
  refresh?: (() => Promise<unknown>) | null
  children?: ReactNode
}) {
  const T = useTheme()
  const [refreshing, setRefreshing] = useState(false)
  const alive = useRef(true)
  useEffect(() => () => { alive.current = false }, [])
  const onRefresh = refresh
    ? () => {
        setRefreshing(true)
        void (async () => {
          try {
            await refresh()
          } catch {
            // What failed says so where it's shown (the screen's own error line).
          } finally {
            if (alive.current) setRefreshing(false)
          }
        })()
      }
    : undefined
  return (
    <ScrollView
      style={[{ flex: 1, backgroundColor: T.bg }, style]}
      contentContainerStyle={{ paddingTop: 4, paddingBottom: 28 }}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[T.accent]} tintColor={T.accent} progressBackgroundColor={T.raised} /> : undefined
      }
    >
      {children}
    </ScrollView>
  )
}

/** What a group is given (Kotlin's `youSection(header, footer, key)`). */
export type YouSectionOptions = { header?: string | null; footer?: string | null; key?: string | number | null }

/**
 * A group in a list: its label, its rows on a panel, a line under it. Kotlin's
 * `LazyListScope.youSection(header, footer, key) { rows }`: it returns the `<YouSection>` element,
 * keyed, to put among a `<YouList>`'s children (or to return from a FlatList's `renderItem`):
 *
 *     <YouList>
 *       {youSection(<YouToggle … />)}
 *       {youSection({ header: t('Contas'), footer: … }, <>…rows…</>)}
 *     </YouList>
 */
export function youSection(content: ReactNode): ReactNode
export function youSection(options: YouSectionOptions, content: ReactNode): ReactNode
export function youSection(a: YouSectionOptions | ReactNode, b?: ReactNode): ReactNode {
  const two = arguments.length >= 2
  const o: YouSectionOptions = two ? ((a as YouSectionOptions | null) ?? {}) : {}
  const content = two ? b : (a as ReactNode)
  return (
    <YouSection key={o.key ?? undefined} header={o.header} footer={o.footer}>
      {content}
    </YouSection>
  )
}

export function YouSection({ header = null, footer = null, style, children }: { header?: string | null; footer?: string | null; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const T = useTheme()
  return (
    <View style={[{ alignSelf: 'stretch', paddingHorizontal: 16, paddingVertical: 8 }, style]}>
      {header != null && header.length > 0 ? <GroupLabel text={header} style={{ paddingLeft: 8, paddingBottom: 8 }} /> : null}
      <View style={{ alignSelf: 'stretch', borderRadius: 22, overflow: 'hidden', backgroundColor: T.panel, paddingVertical: 4 }}>{children}</View>
      {footer != null && footer.length > 0 ? <Text style={[body(13), { color: T.text3, paddingLeft: 8, paddingRight: 8, paddingTop: 8 }]}>{footer}</Text> : null}
    </View>
  )
}

/** A hairline between two rows of a group. */
export function YouDivider() {
  const T = useTheme()
  return <View style={{ height: 0.5, marginLeft: 16, backgroundColor: T.border }} />
}

/** YouRows of a group, a hairline between each. */
export function YouRows<T>({ items, row, keyOf }: { items: readonly T[]; row: (item: T, index: number) => ReactNode; keyOf?: (item: T, index: number) => string | number }) {
  return (
    <>
      {items.map((item, i) => (
        <Fragment key={keyOf ? keyOf(item, i) : i}>
          {i > 0 ? <YouDivider /> : null}
          {row(item, i)}
        </Fragment>
      ))}
    </>
  )
}

/** A row of a group: its content in a line, tappable when it does something. (Kotlin's `weight(1f)` on a child is `flex: 1` here.) */
export function YouRow({
  style,
  onClick,
  enabled = true,
  vertical = 10,
  accessibilityLabel,
  testID,
  children,
}: {
  style?: StyleProp<ViewStyle>
  onClick?: (() => void) | null
  enabled?: boolean
  vertical?: number
  accessibilityLabel?: string
  testID?: string
  children?: ReactNode
}) {
  const T = useTheme()
  const row: ViewStyle = { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingHorizontal: 16, paddingVertical: vertical, gap: 10 }
  if (onClick == null) {
    return (
      <View style={[row, style]} accessibilityLabel={accessibilityLabel} testID={testID}>
        {children}
      </View>
    )
  }
  return (
    <Pressable
      onPress={onClick}
      disabled={!enabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !enabled }}
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      android_ripple={{ color: alpha(T.text, 0.12) }}
      style={({ pressed }) => [row, Platform.OS === 'ios' && pressed ? { backgroundColor: alpha(T.text, 0.06) } : null, style]}
    >
      {children}
    </Pressable>
  )
}

/** A line of text in a group (an explanation, an error). */
export function YouText({
  text,
  color,
  size = 15,
  weight = 'normal',
  mono = false,
  selectable = false,
}: {
  text: string
  color?: Color
  size?: number
  weight?: Weight
  mono?: boolean
  /** Kotlin's SelectionContainer around it. */
  selectable?: boolean
}) {
  const T = useTheme()
  return (
    <Text selectable={selectable} style={[body(size, weight), mono ? { fontFamily: MONO } : null, { color: color ?? T.text2, alignSelf: 'stretch', paddingHorizontal: 16, paddingVertical: 10 }]}>
      {text}
    </Text>
  )
}

/** A button in a group, as the iPhone's in a List: the word in the orange (red when it destroys). */
export function YouAction({ title, icon = null, enabled = true, color, onClick }: { title: string; icon?: IconName | null; enabled?: boolean; color?: Color; onClick: () => void }) {
  const T = useTheme()
  const c = enabled ? (color ?? T.actionText) : T.text3
  return (
    <YouRow onClick={onClick} enabled={enabled}>
      {icon != null ? <Icon name={icon} size={20} color={c} /> : null}
      <Text style={[body(16), { color: c, flex: 1 }]}>{title}</Text>
    </YouRow>
  )
}

/** A title and its value, opening another screen (LabeledContent in a NavigationLink). */
export function YouLink({ title, value = '', onClick }: { title: string; value?: string; onClick: () => void }) {
  const T = useTheme()
  return (
    <YouRow onClick={onClick}>
      <Text style={[body(16), { color: T.text, flex: 1 }]}>{title}</Text>
      {value.length > 0 ? <Text numberOfLines={1} style={[body(15), { color: T.text3, flexShrink: 1 }]}>{value}</Text> : null}
      <Icon name={Icons.ChevronRight} size={18} color={T.text3} />
    </YouRow>
  )
}

/** An on/off, with a line under its title. */
export function YouToggle({
  title,
  checked,
  onChange,
  subtitle = null,
  icon = null,
  iconTint,
  enabled = true,
  titleContent,
}: {
  title: string
  checked: boolean
  onChange: (on: boolean) => void
  subtitle?: string | null
  icon?: IconName | null
  iconTint?: Color
  enabled?: boolean
  titleContent?: (() => ReactNode) | null
}) {
  const T = useTheme()
  return (
    <YouRow onClick={() => onChange(!checked)} enabled={enabled}>
      {icon != null ? <Icon name={icon} size={24} color={iconTint ?? T.accent} /> : null}
      <View style={{ flex: 1, gap: 1 }}>
        {titleContent != null ? titleContent() : <Text style={[body(16), { color: T.text }]}>{title}</Text>}
        {subtitle != null ? <Text style={[body(12), { color: T.text3 }]}>{subtitle}</Text> : null}
      </View>
      <YouSwitch checked={checked} onChange={onChange} enabled={enabled} />
    </YouRow>
  )
}

/**
 * Material 3's Switch, in the Tucano's colors: a 52 × 32 track (green when on), a white thumb that
 * grows from 16 to 24 as it slides over.
 */
export function YouSwitch({ checked, onChange, enabled = true }: { checked: boolean; onChange: (on: boolean) => void; enabled?: boolean }) {
  const T = useTheme()
  const v = useRef(new Animated.Value(checked ? 1 : 0)).current
  useEffect(() => {
    Animated.timing(v, { toValue: checked ? 1 : 0, duration: 150, easing: Easing.bezier(0.4, 0, 0.2, 1), useNativeDriver: true }).start()
  }, [checked, v])
  const translateX = v.interpolate({ inputRange: [0, 1], outputRange: [4, 24] })
  const scale = v.interpolate({ inputRange: [0, 1], outputRange: [16 / 24, 1] })
  const track = checked ? T.good : T.track
  return (
    <Pressable
      onPress={() => onChange(!checked)}
      disabled={!enabled}
      accessibilityRole="switch"
      accessibilityState={{ checked, disabled: !enabled }}
      hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
      style={{ width: 52, height: 32, borderRadius: 16, backgroundColor: track, borderWidth: 2, borderColor: track, justifyContent: 'center', opacity: enabled ? 1 : 0.38 }}
    >
      <Animated.View style={{ position: 'absolute', left: -2, top: 2, width: 24, height: 24, borderRadius: 12, backgroundColor: '#ffffff', transform: [{ translateX }, { scale }] }} />
    </Pressable>
  )
}

/** Where a menu hangs from: the anchor's box, in the window. */
export type YouAnchor = { x: number; y: number; width: number; height: number }

/**
 * Material's DropdownMenu around its anchor (the Box the Kotlin puts both in): `children` is the
 * anchor; while `expanded`, the menu (`menu`, its items) hangs under it, start-aligned, flipping
 * over it or to its end edge when it doesn't fit, on the given color.
 */
export function YouMenuAnchor({
  expanded,
  onDismiss,
  menu,
  containerColor,
  style,
  children,
}: {
  expanded: boolean
  onDismiss: () => void
  menu: ReactNode
  containerColor?: Color
  style?: StyleProp<ViewStyle>
  children?: ReactNode
}) {
  const ref = useRef<ComponentRef<typeof View>>(null)
  const [anchor, setAnchor] = useState<YouAnchor | null>(null)
  useEffect(() => {
    if (!expanded) {
      setAnchor(null)
      return
    }
    ref.current?.measureInWindow((x, y, width, height) => setAnchor({ x, y, width, height }))
  }, [expanded])
  return (
    <View ref={ref} collapsable={false} style={style}>
      {children}
      {expanded && anchor != null ? (
        <YouDropdown anchor={anchor} onDismiss={onDismiss} containerColor={containerColor}>
          {menu}
        </YouDropdown>
      ) : null}
    </View>
  )
}

const MENU_MARGIN = 48 // Material's MenuVerticalMargin

/** The menu itself, over everything (a popup): a tap outside or back closes it. */
export function YouDropdown({ anchor, onDismiss, containerColor, children }: { anchor: YouAnchor; onDismiss: () => void; containerColor?: Color; children?: ReactNode }) {
  const T = useTheme()
  const { width: W, height: H } = useWindowDimensions()
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  const fade = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (size == null) return
    Animated.timing(fade, { toValue: 1, duration: 120, useNativeDriver: true }).start()
  }, [size, fade])
  let left = 0
  let top = 0
  if (size != null) {
    // Start-aligned under the anchor; else its end edge; else in the window.
    left = anchor.x + size.w <= W ? anchor.x : anchor.x + anchor.width - size.w >= 0 ? anchor.x + anchor.width - size.w : Math.max(0, W - size.w)
    const below = anchor.y + anchor.height
    const above = anchor.y - size.h
    top = below + size.h <= H - MENU_MARGIN ? below : above >= MENU_MARGIN ? above : Math.max(MENU_MARGIN, H - MENU_MARGIN - size.h)
  }
  return (
    <Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={onDismiss}>
      <Pressable style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }} onPress={onDismiss} accessible={false} />
      <Animated.View
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout
          if (size == null || size.w !== width || size.h !== height) setSize({ w: width, h: height })
        }}
        style={{
          position: 'absolute',
          left,
          top,
          minWidth: 112,
          maxWidth: 280,
          maxHeight: H - 2 * MENU_MARGIN,
          paddingVertical: 8,
          borderRadius: 4,
          backgroundColor: containerColor ?? T.raised,
          elevation: 3,
          shadowColor: '#000',
          shadowOpacity: 0.18,
          shadowRadius: 6,
          shadowOffset: { width: 0, height: 2 },
          opacity: size == null ? 0 : fade,
        }}
      >
        <ScrollView bounces={false} style={{ flexGrow: 0 }}>{children}</ScrollView>
      </Animated.View>
    </Modal>
  )
}

/** One item of a menu (Material's DropdownMenuItem): its words, an icon before, one after. */
export function YouDropdownItem({
  text,
  color,
  leadingIcon = null,
  trailingIcon = null,
  trailingColor,
  onClick,
}: {
  text: string
  color?: Color
  leadingIcon?: IconName | null
  trailingIcon?: IconName | null
  trailingColor?: Color
  onClick: () => void
}) {
  const T = useTheme()
  const c = color ?? T.text
  return (
    <Pressable
      onPress={onClick}
      accessibilityRole="menuitem"
      android_ripple={{ color: alpha(T.text, 0.12) }}
      style={({ pressed }) => [{ minHeight: 48, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 12 }, Platform.OS === 'ios' && pressed ? { backgroundColor: alpha(T.text, 0.08) } : null]}
    >
      {leadingIcon != null ? <Icon name={leadingIcon} size={24} color={c} /> : null}
      <Text style={[body(16), { color: c, flexGrow: 1, flexShrink: 1 }]}>{text}</Text>
      {trailingIcon != null ? <Icon name={trailingIcon} size={24} color={trailingColor ?? c} /> : null}
    </Pressable>
  )
}

/** A choice among a few (the iPhone's Picker in a Form): the title, the chosen one, a menu. Options are (value, label) pairs. */
export function YouPicker({
  title,
  options,
  selected,
  enabled = true,
  onSelect,
}: {
  title: string
  options: readonly (readonly [string, string])[]
  selected: string
  enabled?: boolean
  onSelect: (value: string) => void
}) {
  const T = useTheme()
  const [open, setOpen] = useState(false)
  const label = options.find(([v]) => v === selected)?.[1] ?? selected
  return (
    <YouMenuAnchor
      expanded={open}
      onDismiss={() => setOpen(false)}
      containerColor={T.raised}
      menu={options.map(([value, label]) => (
        <YouDropdownItem
          key={value}
          text={label}
          trailingIcon={value === selected ? Icons.Check : null}
          trailingColor={T.actionText}
          onClick={() => {
            setOpen(false)
            if (value !== selected) onSelect(value)
          }}
        />
      ))}
    >
      <YouRow onClick={() => setOpen(true)} enabled={enabled}>
        <Text style={[body(16), { color: T.text, flex: 1 }]}>{title}</Text>
        <Text numberOfLines={1} style={[body(15), { color: T.text2, flexShrink: 1 }]}>{label}</Text>
        <Icon name={Icons.UnfoldMore} size={16} color={T.text3} />
      </YouRow>
    </YouMenuAnchor>
  )
}

/** Kotlin's KeyboardType, lower-case. */
export type YouKeyboard = 'text' | 'decimal' | 'number' | 'email' | 'uri' | 'password' | 'phone'

const keyboards: Record<YouKeyboard, TextInputProps['keyboardType']> = {
  text: 'default',
  decimal: 'decimal-pad',
  number: 'number-pad',
  email: 'email-address',
  uri: 'url',
  password: 'default',
  phone: 'phone-pad',
}

/** Compose's PaddingValues: all around, or each way. */
export type YouPadding = number | { horizontal?: number; vertical?: number }

/** A text field in a group: a placeholder in grey, a line or several, secret when it's a token. */
export function YouField({
  placeholder,
  value,
  onChange,
  style,
  secret = false,
  mono = false,
  singleLine = true,
  minLines = 1,
  size = 16,
  enabled = true,
  keyboard = 'text',
  capitalization = 'sentences',
  autocorrect = true,
  imeAction = 'done',
  onDone,
  align = 'start',
  padding = { horizontal: 16, vertical: 13 },
  autoFocus,
  testID,
}: {
  placeholder: string
  value: string
  onChange: (v: string) => void
  style?: StyleProp<TextStyle>
  secret?: boolean
  mono?: boolean
  singleLine?: boolean
  minLines?: number
  size?: number
  enabled?: boolean
  keyboard?: YouKeyboard
  capitalization?: Capitalization
  autocorrect?: boolean
  imeAction?: ImeAction
  onDone?: (() => void) | null
  align?: 'start' | 'end' | 'center'
  padding?: YouPadding
  autoFocus?: boolean
  testID?: string
}) {
  const T = useTheme()
  const pad: TextStyle = typeof padding === 'number' ? { padding } : { paddingHorizontal: padding.horizontal ?? 0, paddingVertical: padding.vertical ?? 0 }
  const textStyle: TextStyle = {
    ...body(size),
    color: enabled ? T.text : T.text3,
    textAlign: align === 'end' ? 'right' : align === 'center' ? 'center' : 'left',
    ...(mono ? { fontFamily: MONO } : null),
  }
  return (
    <Field
      value={value}
      onValueChange={onChange}
      placeholder={placeholder}
      textStyle={textStyle}
      singleLine={singleLine}
      minLines={singleLine ? 1 : minLines}
      capitalization={secret ? 'none' : capitalization}
      autoCorrect={autocorrect && !secret}
      secureTextEntry={secret}
      keyboardType={keyboards[secret ? 'password' : keyboard]}
      imeAction={singleLine ? imeAction : 'default'}
      onDone={onDone ? () => onDone() : undefined}
      editable={enabled}
      autoFocus={autoFocus}
      testID={testID}
      style={[{ alignSelf: 'stretch' }, pad, style]}
    />
  )
}

/** A small round button on a row ("Entrar", "Testar"), the iPhone's bordered small one. */
export function YouSmallButton({ title, enabled = true, icon = null, color, onClick }: { title: string; enabled?: boolean; icon?: IconName | null; color?: Color; onClick: () => void }) {
  const T = useTheme()
  return <PillButton title={title} icon={icon} fill={T.chip} text={enabled ? (color ?? T.actionText) : T.text3} enabled={enabled} onClick={onClick} />
}

/** Waiting for something: the toucan's orange, turning. */
export function YouSpinner({ style, size = 22 }: { style?: StyleProp<ViewStyle>; size?: number }) {
  const T = useTheme()
  return <ActivityIndicator color={T.accent} size={Platform.OS === 'android' ? size : 'small'} style={[{ width: size, height: size }, style]} />
}

/** A spinner in the middle of what's left of the screen. */
export function YouLoading({ style }: { style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }, style]} pointerEvents="none">
      <YouSpinner />
    </View>
  )
}

/** Nothing here, or it didn't open: the word, maybe a way out (ContentUnavailableView). */
export function YouUnavailable({
  title,
  icon = null,
  detail = null,
  action = null,
  onAction = () => {},
  style,
}: {
  title: string
  icon?: IconName | null
  detail?: string | null
  action?: string | null
  onAction?: () => void
  style?: StyleProp<ViewStyle>
}) {
  const T = useTheme()
  return (
    <View style={[{ alignSelf: 'stretch', alignItems: 'center' }, style]}>
      <Empty title={title} icon={icon} detail={detail} />
      {action != null ? <PillButton title={action} icon={null} fill={T.action} text={T.onAction} onClick={onAction} /> : null}
    </View>
  )
}

/** An item of a bar's menu (the iPhone's Menu): a word, an icon, maybe red. */
export type YouMenuItem = { readonly title: string; readonly icon: IconName | null; readonly destructive: boolean; readonly onClick: () => void }

type YouMenuItemArgs =
  | [init: { title: string; icon?: IconName | null; destructive?: boolean; onClick: () => void }]
  | [title: string, icon: IconName | null | undefined, onClick: () => void]
  | [title: string, icon: IconName | null | undefined, destructive: boolean, onClick: () => void]
  | [title: string, onClick: () => void]

function menuItem(...a: YouMenuItemArgs): YouMenuItem {
  if (typeof a[0] === 'object') {
    const o = a[0]
    return { title: o.title, icon: o.icon ?? null, destructive: o.destructive ?? false, onClick: o.onClick }
  }
  if (a.length === 2) return { title: a[0], icon: null, destructive: false, onClick: a[1] as () => void }
  if (a.length === 3) return { title: a[0], icon: (a[1] as IconName | null | undefined) ?? null, destructive: false, onClick: a[2] }
  const b = a as [string, IconName | null | undefined, boolean, () => void]
  return { title: b[0], icon: b[1] ?? null, destructive: b[2], onClick: b[3] }
}

/**
 * Kotlin's `YouMenuItem(title, icon, destructive) { onClick }`: called or with `new`, the trailing
 * lambda last — `YouMenuItem(t('Editar'), Icons.Edit, () => …)`,
 * `new YouMenuItem(t('Apagar'), Icons.Delete, true, () => …)`, or `YouMenuItem({ title, icon, destructive, onClick })`.
 */
export const YouMenuItem = function (this: unknown, ...a: YouMenuItemArgs): YouMenuItem {
  return menuItem(...a)
} as unknown as { new (...a: YouMenuItemArgs): YouMenuItem; (...a: YouMenuItemArgs): YouMenuItem }

/** A round icon in a bar that opens a menu (the "+" or "…" of the iPhone's toolbars). */
export function YouBarMenu({ icon, label, items, onTap = null }: { icon: IconName; label: string; items: readonly YouMenuItem[]; onTap?: (() => void) | null }) {
  const T = useTheme()
  const [open, setOpen] = useState(false)
  return (
    <YouMenuAnchor
      expanded={open}
      onDismiss={() => setOpen(false)}
      containerColor={T.raised}
      menu={items.map((item, i) => {
        const color = item.destructive ? T.danger : T.text
        return (
          <YouDropdownItem
            key={i}
            text={item.title}
            color={color}
            leadingIcon={item.icon}
            onClick={() => {
              setOpen(false)
              item.onClick()
            }}
          />
        )
      })}
    >
      {/* A primary action (onTap): a tap does it, a long press shows the menu, as the iPhone's Menu. */}
      <YouBarIcon icon={icon} label={label} onLongClick={onTap != null ? () => setOpen(true) : null} onClick={() => (onTap != null ? onTap() : setOpen(true))} />
    </YouMenuAnchor>
  )
}

/** A round icon button in a bar, with its words for TalkBack. */
export function YouBarIcon({ icon, label, onLongClick = null, onClick }: { icon: IconName; label: string; onLongClick?: (() => void) | null; onClick: () => void }) {
  const T = useTheme()
  return (
    <Pressable
      onPress={onClick}
      onLongPress={onLongClick ?? undefined}
      accessibilityRole="button"
      accessibilityLabel={label}
      android_ripple={{ color: alpha(T.text, 0.12) }}
      style={{ width: 44, height: 44, borderRadius: 22, overflow: 'hidden', backgroundColor: alpha(T.panel, 0.9), alignItems: 'center', justifyContent: 'center' }}
    >
      <Icon name={icon} size={22} color={T.text} />
    </Pressable>
  )
}

/** A row's swipe (the iPhone's swipeActions): past a third of the way, it does it and springs back. */
export type YouSwipe = { readonly title: string; readonly icon: IconName; readonly color: Color; readonly action: () => void }

type YouSwipeArgs = [init: { title: string; icon: IconName; color: Color; action: () => void }] | [title: string, icon: IconName, color: Color, action: () => void]

/** Kotlin's `YouSwipe(title, icon, color) { action }`: called or with `new`, the action last, or one object. */
export const YouSwipe = function (this: unknown, ...a: YouSwipeArgs): YouSwipe {
  if (typeof a[0] === 'object') return { title: a[0].title, icon: a[0].icon, color: a[0].color, action: a[0].action }
  const b = a as [string, IconName, Color, () => void]
  return { title: b[0], icon: b[1], color: b[2], action: b[3] }
} as unknown as { new (...a: YouSwipeArgs): YouSwipe; (...a: YouSwipeArgs): YouSwipe }

/**
 * A row that swipes to the side to act (without react-native-gesture-handler: a PanResponder
 * that takes a drag mostly sideways, so the list around it still scrolls up and down).
 */
export function YouSwipeRow({ start = null, end = null, children }: { start?: YouSwipe | null; end?: YouSwipe | null; children?: ReactNode }) {
  const T = useTheme()
  // The gesture outlives a render: it reads the row's latest actions, not the first ones.
  const latest = useRef({ start, end })
  latest.current = { start, end }
  const offset = useRef(new Animated.Value(0)).current
  const value = useRef(0)
  const width = useRef(1)
  const wasPast = useRef(false)
  const [side, setSide] = useState<0 | 1 | -1>(0)
  const [past, setPast] = useState(false)

  const springBack = (then?: () => void) => {
    value.current = 0
    Animated.spring(offset, { toValue: 0, useNativeDriver: true, damping: 30, stiffness: 400 }).start(() => {
      if (value.current === 0) {
        setSide(0)
        setPast(false)
      }
      then?.()
    })
  }

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
      onMoveShouldSetPanResponderCapture: (_e, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        offset.stopAnimation()
        wasPast.current = false
      },
      onPanResponderMove: (_e, g) => {
        const next = g.dx
        const allowed = next > 0 && latest.current.start == null ? 0 : next < 0 && latest.current.end == null ? 0 : next
        value.current = allowed
        offset.setValue(allowed)
        setSide(allowed > 0 ? 1 : allowed < 0 ? -1 : 0)
        const isPast = Math.abs(allowed) > width.current / 3
        if (isPast !== wasPast.current) {
          wasPast.current = isPast
          setPast(isPast)
          if (isPast) segmentTick()
        }
      },
      onPanResponderRelease: () => {
        const v = value.current
        const action = Math.abs(v) > width.current / 3 ? (v > 0 ? latest.current.start : latest.current.end) : null
        wasPast.current = false
        springBack()
        action?.action()
      },
      onPanResponderTerminate: () => {
        wasPast.current = false
        springBack()
      },
    }),
  ).current

  if (start == null && end == null) return <>{children}</>
  const shown = side > 0 ? start : side < 0 ? end : null
  const actions = [start, end].filter((s): s is YouSwipe => s != null)
  return (
    <View
      style={{ alignSelf: 'stretch' }}
      onLayout={(e) => (width.current = Math.max(e.nativeEvent.layout.width, 1))}
      accessibilityActions={actions.map((s, i) => ({ name: `swipe${i}`, label: s.title }))}
      onAccessibilityAction={(e) => {
        const i = Number(e.nativeEvent.actionName.replace('swipe', ''))
        actions[i]?.action()
      }}
    >
      {shown != null ? (
        <View
          style={{
            position: 'absolute', left: 0, top: 0, right: 0, bottom: 0,
            backgroundColor: past ? shown.color : alpha(shown.color, 0.75),
            paddingHorizontal: 20,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: side > 0 ? 'flex-start' : 'flex-end',
          }}
        >
          <Icon name={shown.icon} size={20} color="#ffffff" />
          <View style={{ width: 6 }} />
          <Text style={[body(14, 'semibold'), { color: '#ffffff' }]}>{shown.title}</Text>
        </View>
      ) : null}
      <Animated.View {...pan.panHandlers} style={{ backgroundColor: T.panel, transform: [{ translateX: offset }] }}>
        {children}
      </Animated.View>
    </View>
  )
}

/** The iPhone's success tap (UINotificationFeedbackGenerator.success). */
export function useYouSuccess(): () => void {
  return confirmTap
}

/** Kotlin's name for it: `const success = rememberYouSuccess()`. */
export const rememberYouSuccess = useYouSuccess

/** What a failed call says: the server's own words, or the line's. (Kotlin's `Throwable.youWords`) */
export function youWords(e: unknown): string {
  if (e instanceof Refusal) return e.why
  if (e instanceof Error && e.message.length > 0) return e.message
  return t('Sem conexão com o seu Tucano.')
}

/** A page inside the app, with the browser's own sign-ins (the iPhone's SFSafariViewController): a Custom Tab. */
export function youOpenInApp(url: string, toolbar?: Color | null): void {
  void (async () => {
    try {
      await WebBrowser.openBrowserAsync(url, { showTitle: true, ...(toolbar != null ? { toolbarColor: toolbar } : null) })
    } catch {
      try {
        await Linking.openURL(url)
      } catch {}
    }
  })()
}

/** Out of the app, to the browser (or mail). */
export function youOpenOutside(url: string): void {
  void Linking.openURL(url).catch(() => {})
}

export function youCopy(text: string): void {
  void Clipboard.setStringAsync(text).catch(() => {})
}

/** What's on the clipboard, as text (async here: the system hands it over when asked). */
export async function youPaste(): Promise<string | null> {
  try {
    if (!(await Clipboard.hasStringAsync())) return null
    return await Clipboard.getStringAsync()
  } catch {
    return null
  }
}

/** A file picked: the document picker's asset, or its uri. */
export type YouPicked = { uri: string; name?: string | null } | string

/** A file the person picked: its name and its bytes (`const [name, data] = …`). */
export async function youReadPicked(picked: YouPicked): Promise<[string, Uint8Array] | null> {
  try {
    const uri = typeof picked === 'string' ? picked : picked.uri
    const given = typeof picked === 'string' ? null : (picked.name ?? null)
    const file = new File(uri)
    let name = given
    if (name == null || name.length === 0) {
      try {
        name = file.name
      } catch {
        name = null
      }
    }
    if (name == null || name.length === 0) name = decodeURIComponent(uri.split('/').filter((s) => s.length > 0).pop() ?? '') || 'file'
    const data = await file.bytes()
    return [name, data]
  } catch {
    return null
  }
}

/**
 * The system's file picker (Kotlin's ActivityResultContracts.OpenDocument), for these types:
 * the file picked, or null when the person came back without one.
 */
export async function youPickDocument(types: readonly string[]): Promise<DocumentPicker.DocumentPickerAsset | null> {
  try {
    const r = await DocumentPicker.getDocumentAsync({ type: [...types], copyToCacheDirectory: true, multiple: false })
    if (r.canceled) return null
    return r.assets[0] ?? null
  } catch {
    return null
  }
}

/**
 * The system's time or date dialog (Kotlin's TimePickerDialog / DatePickerDialog): shown while
 * this is there (`{picking && <YouDateTimeDialog …/>}`); `onPick` with the moment chosen, then
 * `onDismiss` either way. On Android it's the system's own dialog; elsewhere, a sheet with a wheel.
 */
export function YouDateTimeDialog({
  mode,
  value,
  minimumDate,
  onPick,
  onDismiss,
}: {
  mode: 'date' | 'time'
  value: Date
  minimumDate?: Date
  onPick: (d: Date) => void
  onDismiss: () => void
}) {
  const latest = useRef({ onPick, onDismiss })
  latest.current = { onPick, onDismiss }
  const [chosen, setChosen] = useState(value)
  useEffect(() => {
    if (Platform.OS !== 'android') return
    DateTimePickerAndroid.open({
      value,
      mode,
      minimumDate,
      onValueChange: (_e, d) => {
        latest.current.onPick(d)
        latest.current.onDismiss()
      },
      onDismiss: () => latest.current.onDismiss(),
    })
    // Opened once, as the Kotlin's .show(): the dialog keeps the value it started with.
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  if (Platform.OS === 'android') return null
  return (
    <Sheet onDismiss={onDismiss} confirm="OK" onConfirm={() => { onPick(chosen); onDismiss() }}>
      <View style={{ alignItems: 'center', paddingTop: 16 }}>
        <RNDateTimePicker value={chosen} mode={mode} display="spinner" minimumDate={minimumDate} onValueChange={(_e, d) => setChosen(d)} />
      </View>
    </Sheet>
  )
}

/** "Descartar as mudanças?": a form with changes, closed by Cancel or a swipe. (DiscardGuard, Forms.swift) */
export function YouDiscardAsk({ onDiscard, onDismiss }: { onDiscard: () => void; onDismiss: () => void }) {
  return <Confirm title={t('Descartar as mudanças?')} action={t('Descartar')} destructive cancel={t('Continuar editando')} onDismiss={onDismiss} onConfirm={onDiscard} />
}

/** An error inside a sheet or a form, in red. */
export function YouErrorLine({ text, style }: { text: string; style?: StyleProp<TextStyle> }) {
  const T = useTheme()
  return <Text style={[body(14), { color: T.danger, alignSelf: 'stretch', paddingHorizontal: 16, paddingVertical: 8 }, style]}>{text}</Text>
}

/** One of two buttons side by side (Recusar · Aprovar): the strong one filled with the orange. (Kotlin's `weight(1f)` is `style={{ flex: 1 }}`.) */
export function YouHalfButton({ title, prominent, style, enabled = true, onClick }: { title: string; prominent: boolean; style?: StyleProp<ViewStyle>; enabled?: boolean; onClick: () => void }) {
  const T = useTheme()
  const fill = prominent ? T.action : T.chip
  return (
    <Pressable
      onPress={onClick}
      disabled={!enabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !enabled }}
      android_ripple={{ color: alpha(prominent ? T.onAction : T.text, 0.16) }}
      style={[{ minHeight: 48, borderRadius: 999, overflow: 'hidden', backgroundColor: enabled ? fill : alpha(fill, 0.45), alignItems: 'center', justifyContent: 'center' }, style]}
    >
      <Text style={[body(16, 'semibold'), { color: prominent ? T.onAction : enabled ? T.actionText : T.text3 }]}>{title}</Text>
    </Pressable>
  )
}

/** A few choices side by side on a soft track, the chosen one a light capsule (the iPhone's segmented Picker). Options are (value, label) pairs. */
export function YouSegmented({ options, selected, style, onSelect }: { options: readonly (readonly [string, string])[]; selected: string; style?: StyleProp<ViewStyle>; onSelect: (value: string) => void }) {
  const T = useTheme()
  return (
    <View accessibilityRole="tablist" style={[{ alignSelf: 'stretch', flexDirection: 'row', borderRadius: 999, backgroundColor: T.sunk, padding: 4 }, style]}>
      {options.map(([value, label]) => {
        const chosen = value === selected
        return (
          <Pressable
            key={value}
            onPress={() => {
              if (!chosen) {
                segmentTick()
                onSelect(value)
              }
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected: chosen }}
            style={{ flex: 1, minHeight: 36, borderRadius: 999, backgroundColor: chosen ? T.panel : 'transparent', alignItems: 'center', justifyContent: 'center' }}
          >
            <Text numberOfLines={1} style={[body(14, chosen ? 'bold' : 'semibold'), { color: chosen ? T.text : T.text2 }]}>{label}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}
