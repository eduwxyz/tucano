import { useMemo, useState } from 'react'
import { FlatList, Pressable, ScrollView, Text, View } from 'react-native'
import { Route } from '../app/Nav'
import { useStore } from '../app/Store'
import { Author, type Message } from '../core/Models'
import { AgentFace } from '../ui/Components'
import { Chip, Icon, Icons } from '../ui/Design'
import { t } from '../ui/L10n'
import { Sheet } from '../ui/Scaffolds'
import { body, display, useTheme } from '../ui/Theme'
import { When } from '../ui/When'

const filters = ['Tudo', 'Em andamento', 'Aguardando', 'Concluído', 'Interrompido'] as const
type Filter = (typeof filters)[number]
function status(m: Message): Filter {
  if (m.run?.isWorking) return 'Em andamento'
  if (m.run?.status === 'done') return 'Concluído'
  return m.run?.wasCut ? 'Interrompido' : 'Aguardando'
}

function useActivity() {
  const store = useStore()
  return useMemo(
    () =>
      Array.from(store.messages.values())
        .filter((m) => m.run && Author.agentId(m.author))
        .sort((a, b) => b.at - a.at),
    [store, store.revision],
  )
}
function midnight() {
  return new Date().setHours(0, 0, 0, 0)
}

export function WorkSummary() {
  const store = useStore()
  const rows = useActivity()
  const T = useTheme()
  const [filter, setFilter] = useState<Filter | null>(null)
  const start = midnight()
  const metrics = [
    { label: t('Pendências'), value: store.waitingCount, icon: Icons.Inbox, color: T.accent, open: () => store.go(Route.Inbox) },
    {
      label: t('Em curso'),
      value: store.working.length,
      icon: Icons.Schedule,
      color: T.text,
      open: () => setFilter('Em andamento'),
    },
    {
      label: t('Feitas hoje'),
      value: rows.filter((m) => m.at >= start && status(m) === 'Concluído').length,
      icon: Icons.CheckCircle,
      color: T.good,
      open: () => setFilter('Concluído'),
    },
  ]
  return (
    <View style={{ marginHorizontal: 20, paddingVertical: 14, backgroundColor: T.panel, borderRadius: 22, flexDirection: 'row' }}>
      {metrics.map((item, i) => (
        <Pressable
          key={item.label}
          accessibilityRole="button"
          onPress={item.open}
          style={{ flex: 1, alignItems: 'center', gap: 4, borderLeftWidth: i ? 1 : 0, borderColor: T.border }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Icon name={item.icon} size={17} color={item.color} />
            <Text style={[display(23, 'black'), { color: T.text }]}>{item.value}</Text>
          </View>
          <Text style={[body(12, 'semibold'), { color: T.text2, textAlign: 'center' }]}>{item.label}</Text>
        </Pressable>
      ))}
      {filter && <ActivityList rows={rows} initial={filter} close={() => setFilter(null)} />}
    </View>
  )
}

export function ActivityFeed() {
  const store = useStore()
  const rows = useActivity()
  const T = useTheme()
  const [showing, setShowing] = useState(false)
  const routine = store.upcomingRoutines[0]
  return (
    <View style={{ marginHorizontal: 20, gap: 12 }}>
      {rows.length > 0 && (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text accessibilityRole="header" style={[display(22, 'black'), { color: T.text }]}>
              {t('Atividade')}
            </Text>
            <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setShowing(true)}>
              <Text style={[body(14, 'semibold'), { color: T.accent }]}>{t('Ver tudo')}</Text>
            </Pressable>
          </View>
          <View style={{ backgroundColor: T.panel, borderRadius: 22, paddingHorizontal: 15 }}>
            {rows.slice(0, 3).map((m) => (
              <ActivityRow key={m.id} message={m} />
            ))}
          </View>
        </>
      )}
      {routine?.nextAt != null && (
        <Pressable
          accessibilityRole="button"
          onPress={() => store.go(Route.Routines)}
          style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}
        >
          <Icon name={Icons.Schedule} size={18} color={T.accent} />
          <Text numberOfLines={1} style={[body(14, 'semibold'), { flex: 1, color: T.text }]}>
            {routine.name}
          </Text>
          <Text style={[body(13), { color: T.text2 }]}>
            {new Date(routine.nextAt).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' })}
          </Text>
        </Pressable>
      )}
      {showing && <ActivityList rows={rows} initial="Tudo" close={() => setShowing(false)} />}
    </View>
  )
}

function ActivityList({ rows, initial, close }: { rows: Message[]; initial: Filter; close: () => void }) {
  const T = useTheme()
  const [selected, select] = useState(initial)
  const today = initial === 'Concluído'
  const start = midnight()
  const visible = rows.filter((m) => (selected === 'Tudo' || status(m) === selected) && (!today || m.at >= start))
  return (
    <Sheet title={today ? t('Atividade de hoje') : t('Atividade')} onDismiss={close}>
      <View style={{ flex: 1, paddingHorizontal: 18 }}>
        <View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {filters.map((f) => (
              <Chip key={f} title={t(f)} selected={selected === f} onClick={() => select(f)} />
            ))}
          </ScrollView>
        </View>
        <FlatList
          data={visible}
          keyExtractor={(m) => m.id}
          renderItem={({ item }) => <ActivityRow message={item} close={close} />}
          ListEmptyComponent={
            <Text style={[body(15), { color: T.text2, textAlign: 'center', padding: 24 }]}>
              {t('Nenhuma atividade nesse filtro.')}
            </Text>
          }
        />
      </View>
    </Sheet>
  )
}

function ActivityRow({ message: m, close }: { message: Message; close?: () => void }) {
  const store = useStore()
  const T = useTheme()
  const a = store.agent(Author.agentId(m.author))
  const state = status(m)
  const step = m.run?.steps.at(-1)?.label
  const color = state === 'Concluído' ? T.good : state === 'Interrompido' ? T.danger : T.accent
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        close?.()
        store.openResult(m)
      }}
      style={{ paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 11 }}
    >
      <AgentFace agent={a} size={36} />
      <View style={{ flex: 1, gap: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <Text numberOfLines={1} style={[body(14, 'bold'), { color: T.text, flexShrink: 1 }]}>
            {a?.name ?? 'Tucano'}
          </Text>
          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />
          <Text numberOfLines={1} style={[body(12, 'medium'), { color: T.text2, flex: 1 }]}>
            {t(state)}
          </Text>
          <Text style={[body(11), { color: T.text3 }]}>{When.ago(m.at)}</Text>
        </View>
        <Text numberOfLines={2} style={[body(14), { color: T.text2 }]}>
          {(m.run?.isWorking && step) || m.text || step || t(state)}
        </Text>
      </View>
    </Pressable>
  )
}
