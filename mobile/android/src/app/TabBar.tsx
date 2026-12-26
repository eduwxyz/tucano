import { type ReactNode } from 'react'
import { Pressable, type StyleProp, Text, type TextStyle, View } from 'react-native'
import Svg, { Line, Rect } from 'react-native-svg'
import type { Person } from '../core/Models'
import { personTint } from '../ui/Components'
import { Icon, Icons } from '../ui/Design'
import { t } from '../ui/L10n'
import { body, display, useTheme, alpha, softShadow } from '../ui/Theme'
import type { Store } from './Store'

/**
 * The app's four places, as the redesign draws them: a dark pill floating over the paper, the place
 * you're in a light capsule inside it. Hoje counts what waits on you; Conversas has a dot when
 * something's unread; Você is your own initial. (TabBar.swift)
 */
export function TabBar({ store, tab, select, reselect }: { store: Store; tab: number; select: (i: number) => void; reselect: (i: number) => void }) {
  const T = useTheme()
  const unread = store.conversations.reduce((n, c) => n + c.unread, 0)
  const waiting = store.waitingCount
  const pick = (i: number) => (tab === i ? reselect(i) : select(i))
  return (
    <View
      style={{
        marginHorizontal: 16,
        height: 66,
        borderRadius: 33,
        backgroundColor: T.ink,
        paddingHorizontal: 6,
        flexDirection: 'row',
        alignItems: 'center',
        ...softShadow(18, 0.14, 0),
      }}
    >
      <Item
        i={0}
        tab={tab}
        title={t('Hoje')}
        label={waiting > 0 ? t('%@, %lld esperando', t('Hoje'), waiting) : t('Hoje')}
        pick={pick}
        testID="tab-today"
        badge={
          waiting > 0 ? (
            <View
              style={{
                transform: [{ translateX: 14 }, { translateY: 2 }],
                minHeight: 18,
                minWidth: 18,
                borderRadius: 9,
                backgroundColor: T.action,
                borderWidth: 2,
                borderColor: T.ink,
                paddingHorizontal: 3, // Compose's 5, less the border (an RN border takes room)
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={[body(11, 'bold'), { color: T.onAction }]}>{`${waiting}`}</Text>
            </View>
          ) : null
        }
        icon={(selected, color) => <Icon name={selected ? Icons.WbSunny : Icons.Outlined.WbSunny} size={22} color={color} />}
      />
      <Item
        i={1}
        tab={tab}
        title={t('Conversas')}
        label={unread > 0 ? t('%@, mensagens novas', t('Conversas')) : t('Conversas')}
        pick={pick}
        testID="tab-chats"
        badge={unread > 0 ? <View style={{ transform: [{ translateX: 14 }, { translateY: 6 }], width: 9, height: 9, borderRadius: 4.5, backgroundColor: T.accent }} /> : null}
        icon={(selected, color) => <Icon name={selected ? Icons.Chat : Icons.ChatBubbleOutline} size={21} color={color} />}
      />
      <Item i={2} tab={tab} title={t('Time')} label={t('Time')} pick={pick} testID="tab-team" icon={(_, color) => <TeamGlyph color={color} />} />
      <Item i={3} tab={tab} title={t('Você')} label={t('Você')} pick={pick} testID="tab-you" icon={(_, color) => <YouGlyph person={store.me} color={color} />} />
    </View>
  )
}

function Item({
  i,
  tab,
  title,
  label,
  pick,
  badge = null,
  icon,
  testID,
}: {
  i: number
  tab: number
  title: string
  label: string
  pick: (i: number) => void
  badge?: ReactNode
  icon: (selected: boolean, color: string) => ReactNode
  testID?: string
}) {
  const T = useTheme()
  const selected = tab === i
  const color = selected ? T.ink : alpha(T.onInk, 0.74)
  return (
    <Pressable
      onPress={() => pick(i)}
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      testID={testID}
      style={{ flex: 1, height: 54, borderRadius: 27, backgroundColor: selected ? T.bg : 'transparent', alignItems: 'center', justifyContent: 'center' }}
    >
      <View style={{ alignItems: 'center', gap: 3 }}>
        <View style={{ height: 24, alignItems: 'center', justifyContent: 'center' }}>{icon(selected, color)}</View>
        <Text numberOfLines={1} style={[body(11, selected ? 'bold' : 'semibold'), { color }]}>
          {title}
        </Text>
      </View>
      {badge ? <View style={{ position: 'absolute', top: 0, left: 0, right: 0, alignItems: 'center' }} pointerEvents="none">{badge}</View> : null}
    </Pressable>
  )
}

/** The team: two rounded faces side by side over a line (the mockup's glyph). */
export function TeamGlyph({ size = 22, color }: { size?: number; color: string }) {
  const s = size / 24
  const w = 1.9 * s * 1.2
  return (
    <Svg width={size} height={size}>
      <Rect x={3 * s} y={7 * s} width={8 * s} height={8 * s} rx={2.5 * s} stroke={color} strokeWidth={w} fill="none" />
      <Rect x={13 * s} y={7 * s} width={8 * s} height={8 * s} rx={2.5 * s} stroke={color} strokeWidth={w} fill="none" />
      <Line x1={5 * s} y1={19 * s} x2={19 * s} y2={19 * s} stroke={color} strokeWidth={w} strokeLinecap="round" />
    </Svg>
  )
}

/** You, on the tab bar: your initial on your color (the same one PersonFace gives you). */
export function YouGlyph({ person, size = 22, color }: { person: Person | null; size?: number; color: string }) {
  const initial = person?.name?.[0]
  if (initial && person) {
    return (
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: personTint(person.id), alignItems: 'center', justifyContent: 'center' }}>
        <Text style={[display(Math.trunc(size * 0.46), 'black'), { color: '#FFFFFF' }]}>{initial.toUpperCase()}</Text>
      </View>
    )
  }
  return <Icon name={Icons.AccountCircle} size={size} color={color} />
}

/**
 * A sentence with names in bold, the way the redesign writes "**Lia** está trabalhando": the bold
 * parts in the text's own color, the rest quieter.
 */
export function Emphasized({ text, color, strong, style, numberOfLines }: { text: string; color?: string; strong?: string; style?: StyleProp<TextStyle>; numberOfLines?: number }) {
  const T = useTheme()
  return (
    <Text style={[body(16), style, { color: color ?? T.text2 }]} numberOfLines={numberOfLines}>
      {emphasized(text, strong ?? T.text)}
    </Text>
  )
}

/** The parts of a sentence with **names**, as nested Texts (Kotlin's AnnotatedString). */
export function emphasized(s: string, strong: string): ReactNode[] {
  return s.split('**').map((part, i) =>
    i % 2 === 1 ? (
      <Text key={i} style={{ color: strong, fontWeight: '600' }}>
        {part}
      </Text>
    ) : (
      part
    ),
  )
}

/** A name to put between ** in a sentence, without its own markdown getting in the way. */
export function markdownSafe(s: string): string {
  return s.replace(/[*_`[\]]/g, '')
}
