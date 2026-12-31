import { planWindows } from '../core/PlanWindows';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Animated,
  PanResponder,
  PixelRatio,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type AccessibilityActionEvent,
} from 'react-native';
import Svg, { Line, Rect } from 'react-native-svg';
import { useNav } from '../app/Nav';
import { Refusal, useStore, type Store } from '../app/Store';
import { UsageReport, type Memory } from '../core/Models';
import { AgentFace } from '../ui/Components';
import { card, Icon, Icons, SoftButton, type IconName } from '../ui/Design';
import { L10n, t, tp } from '../ui/L10n';
import { Confirm, Empty, Screen } from '../ui/Scaffolds';
import { body, display, Theme, useTheme, type Color } from '../ui/Theme';
import { When } from '../ui/When';
import { Models } from './AgentEditor';
import { usageTokens } from './Team';
import { FormColumn, FormError, FormField, FormPicker, FormSection, FormSheet, rememberHaptics } from './TeamKit';

/** What the team remembers: what waits for a yes, what's in use (edit, "still valid", forget), and adding one. (MemoryScreen) */
export function MemoryScreen() {
  const store = useStore();
  const nav = useNav();
  const T = useTheme();
  const haptics = rememberHaptics();
  const [editing, setEditing] = useState<Memory | null>(null);
  const [adding, setAdding] = useState(false);
  const [purging, setPurging] = useState<Memory | null>(null); // "Apagar de vez", asked first: it can't be undone

  const newest = (a: Memory, b: Memory) => b.createdAt - a.createdAt;
  const pending = store.memories.filter((m) => m.state === 'pending').sort(newest);
  const active = store.memories.filter((m) => m.state === 'active').sort(newest);
  const forgotten = store.memories.filter((m) => m.state === 'forgotten').sort(newest);

  // One's own memories are theirs alone; an agent's notes are the admins' (src/core/policy-people.ts).
  const mayChange = (m: Memory) => m.person != null || m.privateTo != null || store.isAdmin;
  const confirm = (m: Memory) => store.launch(() => store.perform('confirmMemory', { id: m.id }, t('Não consegui confirmar.')));

  const add = t('Adicionar');
  return (
    <>
      <Screen
        title={t('Memória')}
        onBack={() => nav.back()}
        actions={
          <Pressable
            onPress={() => setAdding(true)}
            accessibilityRole="button"
            accessibilityLabel={add}
            style={{ width: 44, height: 44, borderRadius: 22, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}
          >
            <Icon name={Icons.Add} size={24} color={T.actionText} />
          </Pressable>
        }
      >
        <View style={{ flex: 1 }}>
          <FormColumn>
            <Text style={[body(14),{color:T.text2}]}>{t('Use a memória pessoal para preferências como “responda em português”. Escolha um agente para instruções do trabalho dele. Guarde referências do time na wiki.')}</Text>
            {pending.length > 0 ? (
              <FormSection header={t('Querem guardar')}>
                {pending.map((m) => (
                  <View key={m.id} style={{ paddingVertical: 10, gap: 10 }}>
                    <MemoryLine store={store} m={m} />
                    {mayChange(m) ? (
                      <View style={{ flexDirection: 'row', gap: 10 }}>
                        <SoftButton
                          title={t('Não guardar')}
                          style={{ flex: 1 }}
                          onClick={() => {
                            store.launch(() => store.perform('decideMemory', { id: m.id, accept: false }, t('Não consegui recusar.')));
                          }}
                        />
                        <SoftButton
                          title={t('Guardar')}
                          style={{ flex: 1 }}
                          color={T.action}
                          text="#ffffff"
                          onClick={() => {
                            haptics.success();
                            store.launch(() => store.perform('decideMemory', { id: m.id, accept: true }, t('Não consegui guardar.')));
                          }}
                        />
                      </View>
                    ) : null}
                  </View>
                ))}
              </FormSection>
            ) : null}
            {active.length > 0 ? (
              <FormSection header={t('Em uso')}>
                {active.map((m) => {
                  const may = mayChange(m);
                  return (
                    <Swiped
                      key={m.id}
                      enabled={may}
                      leading={{ title: t('Ainda vale'), icon: Icons.Check, color: T.good, run: () => confirm(m) }}
                      trailing={{ title: t('Esquecer'), icon: Icons.Delete, color: T.danger, run: () => store.launch(() => store.forget(m)) }}
                    >
                      <Pressable
                        disabled={!may}
                        onPress={() => setEditing(m)}
                        style={{ alignSelf: 'stretch', backgroundColor: T.panel, paddingVertical: 10 }}
                      >
                        <MemoryLine store={store} m={m} />
                      </Pressable>
                    </Swiped>
                  );
                })}
              </FormSection>
            ) : null}
            {active.length === 0 && pending.length === 0 ? (
              <Empty title={t('Nada guardado ainda')} icon={Icons.Psychology} detail={t('O que o time aprende sobre você e o trabalho aparece aqui.')} style={{ paddingTop: 40 + 32 }} />
            ) : null}
            {forgotten.length > 0 ? (
              <FormSection header={t('Esquecidas')} footer={t('Arraste pra apagar até o registro de que existiu.')}>
                {forgotten.map((m) => (
                  <Swiped key={m.id} trailing={{ title: t('Apagar de vez'), icon: Icons.Delete, color: T.danger, run: () => setPurging(m) }}>
                    <Text style={[body(15), { textDecorationLine: 'line-through', color: T.text3, alignSelf: 'stretch', backgroundColor: T.panel, paddingVertical: 12 }]}>
                      {m.text}
                    </Text>
                  </Swiped>
                ))}
              </FormSection>
            ) : null}
          </FormColumn>
        </View>
      </Screen>
      {editing != null ? <MemoryEditor memory={editing} onDismiss={() => setEditing(null)} /> : null}
      {adding ? <MemoryEditor memory={null} onDismiss={() => setAdding(false)} /> : null}
      {purging != null ? (
        <Confirm
          title={t('Apagar de vez?')}
          message={t('Some até o registro de que existiu. Não dá pra desfazer.')}
          action={t('Apagar de vez')}
          destructive
          onDismiss={() => setPurging(null)}
          onConfirm={() => {
            const m = purging;
            store.launch(() => store.perform('purgeMemory', { id: m.id }, t('Não consegui apagar.')));
          }}
        />
      ) : null}
    </>
  );
}

type SwipeAction = { readonly title: string; readonly icon: IconName; readonly color: Color; readonly run: () => void };

/** Material's SwipeToDismissBox: how far a row must go before it counts, and how fast a fling does. */
const POSITIONAL_THRESHOLD = 56;
const VELOCITY_THRESHOLD = 125 / 1000; // dp per ms

/**
 * A row with the iPhone's swipe actions: dragged far enough, it does the action and comes back.
 * The same actions are offered to TalkBack.
 */
function Swiped({ enabled = true, leading = null, trailing = null, children }: { enabled?: boolean; leading?: SwipeAction | null; trailing?: SwipeAction | null; children?: ReactNode }) {
  const offset = useRef(new Animated.Value(0)).current;
  const [direction, setDirection] = useState<0 | 1 | -1>(0); // 1: start to end (leading), -1: end to start (trailing)
  const width = useRef(1);
  // The gesture is made once: it reads the row's latest actions, not the first ones.
  const latest = useRef({ enabled, leading, trailing });
  latest.current = { enabled, leading, trailing };

  const allowed = (dx: number) => {
    const { enabled: on, leading: l, trailing: tr } = latest.current;
    if (!on) return 0;
    if (dx > 0 && l == null) return 0;
    if (dx < 0 && tr == null) return 0;
    return dx;
  };
  const reset = () => {
    Animated.spring(offset, { toValue: 0, useNativeDriver: true, bounciness: 0, speed: 20 }).start(() => setDirection(0));
  };

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5 && allowed(g.dx) !== 0,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_e, g) => {
        const x = allowed(g.dx);
        offset.setValue(x);
        setDirection(x > 0 ? 1 : x < 0 ? -1 : 0);
      },
      onPanResponderRelease: (_e, g) => {
        const x = allowed(g.dx);
        const fling = Math.abs(g.vx) > VELOCITY_THRESHOLD && Math.sign(g.vx) === Math.sign(x);
        if (x !== 0 && (Math.abs(x) > POSITIONAL_THRESHOLD || fling)) {
          const a = x > 0 ? latest.current.leading : latest.current.trailing;
          Animated.timing(offset, { toValue: Math.sign(x) * width.current, duration: 200, useNativeDriver: true }).start(() => {
            a?.run();
            reset();
          });
        } else {
          reset();
        }
      },
      onPanResponderTerminate: () => reset(),
    }),
  ).current;

  const a = direction === 1 ? leading : direction === -1 ? trailing : null;
  const actions = enabled ? [leading, trailing].filter((s): s is SwipeAction => s != null) : [];
  return (
    <View
      onLayout={(e) => { width.current = Math.max(e.nativeEvent.layout.width, 1); }}
      accessibilityActions={actions.map((s) => ({ name: s.title, label: s.title }))}
      onAccessibilityAction={(e: AccessibilityActionEvent) => actions.find((s) => s.title === e.nativeEvent.actionName)?.run()}
      style={{ alignSelf: 'stretch' }}
    >
      {a != null ? (
        <View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: a.color, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: a === leading ? 'flex-start' : 'flex-end' },
          ]}
        >
          <Icon name={a.icon} size={18} color="#ffffff" />
          <Text style={[body(14, 'semibold'), { color: '#ffffff', paddingLeft: 6 }]}>{a.title}</Text>
        </View>
      ) : null}
      <Animated.View {...pan.panHandlers} style={{ transform: [{ translateX: offset }] }}>
        {children}
      </Animated.View>
    </View>
  );
}

function MemoryLine({ store, m }: { store: Store; m: Memory }) {
  const T = useTheme();
  const scoped = store.agent(m.scope);
  const whose = m.person != null ? t('Sobre você') : scoped != null ? t('De %@', scoped.name) : m.privateTo != null ? t('Só sua') : null;
  const keeper = m.agentId != null ? store.agent(m.agentId)?.name ?? null : null;
  const by = keeper != null ? t('guardado por %@', keeper) : m.origin === 'me' ? t('você guardou') : t('aprendido nas conversas');
  return (
    <View style={{ gap: 4 }}>
      <Text style={[body(15), { color: T.text }]}>{m.text}</Text>
      <Text style={[body(12), { color: T.text3 }]}>{[whose, by].filter((s): s is string => s != null).join(' · ')}</Text>
    </View>
  );
}

/** A memory, written by hand: about you (the whole team knows) or for one agent only. (MemoryEditor) */
export function MemoryEditor({ memory, onDismiss }: { memory: Memory | null; onDismiss: () => void }) {
  const store = useStore();
  const haptics = rememberHaptics();
  const [text, setText] = useState(memory?.text ?? '');
  const [scope, setScope] = useState('me');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Closes once the server kept it; a refusal or no connection shows here, with the text still typed.
  const save = () => {
    setBusy(true);
    setError(null);
    store.launch(async () => {
      try {
        if (memory != null) await store.request('editMemory', { id: memory.id, text });
        else await store.request('addMemory', { scope, text });
        haptics.success();
        setBusy(false);
        onDismiss();
      } catch (e) {
        if (!(e instanceof Refusal)) throw e;
        setBusy(false);
        setError(e.why);
      }
    });
  };

  const options: [string, string][] = [
    ['me', store.isShared ? t('Sobre você') : t('O time todo (sobre você)')],
    ...(store.isAdmin ? store.team.map((a): [string, string] => [a.id, a.name]) : []),
  ];
  return (
    <FormSheet
      onDismiss={onDismiss}
      title={memory == null ? t('Nova memória') : t('Editar memória')}
      dirty={text !== (memory?.text ?? '')}
      busy={busy}
      confirm={t('Salvar')}
      confirmEnabled={text.trim().length > 0}
      onConfirm={save}
    >
      <FormColumn>
        <FormSection>
          <FormField value={text} onValueChange={setText} placeholder={t('Ex.: Prefiro respostas curtas, em português.')} singleLine={false} minLines={3} maxLines={8} />
        </FormSection>
        {memory == null ? (
          <FormSection>
            <FormPicker title={t('Pra quem')} selected={scope} options={options} onSelect={setScope} />
          </FormSection>
        ) : null}
        {error != null ? <FormError text={error} /> : null}
      </FormColumn>
    </FormSheet>
  );
}

/** How much the team spent this month: in all, by day, by agent, by model. (UsageScreen) */
export function UsageScreen() {
  const store = useStore();
  const nav = useNav();
  const T = useTheme();
  const [report, setReport] = useState<UsageReport | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = async () => {
    try { setReport(await store.request('usage', {}, UsageReport)); } catch (e) { if (e instanceof Refusal) setFailed(e.why); }
  };
  const live = store.phase === 'live';
  useEffect(() => { if (live) void load(); }, [live]);

  const color = (who: string): Color | null => {
    const a = store.agent(who);
    return a != null ? Theme.agent(a.color, a.customColor) : null;
  };

  const [clock, tick] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const r = report;
  let shown: ReactNode;
  if (r != null) {
    const last = r.monthBefore;
    const change = last != null && last > 0 ? ((r.month - last) / last) * 100 : null;
    const cache = r.cacheShare;
    const who = r.who;
    const top = who != null && who.length > 0 ? Math.max(...who.map((w) => w.tokens)) : 0;
    shown = (
      <View style={{ padding: 20, gap: 18 }}>
        {planWindows(store.settings.raw, clock).map((w, index) => (
          <View key={index} style={[card(T), { gap: 8 }]}>
            <Text style={[body(17, 'semibold'), { color: T.text }]}>{w.provider} · {w.minutes === 300 ? t('5 horas') : t('Semana')}</Text>
            <Text style={[body(16), { color: T.text }]}>{w.left}% {t('disponível')}</Text>
            <View style={{ backgroundColor: T.border, height: 7, borderRadius: 4 }}>
              <View style={{ width: `${w.left}%`, backgroundColor: T.action, height: 7, borderRadius: 4 }} />
            </View>
            <Text style={[body(14), { color: T.text2 }]}>{t('Renova em')} {new Date(w.reset).toLocaleString()}</Text>
          </View>
        ))}
        <View style={[card(T), { alignSelf: 'stretch', gap: 4 }]}>
          <Text style={[body(15, 'semibold'), { color: T.text3 }]}>{t('Este mês')}</Text>
          <Text style={[display(34, 'extrabold'), { color: T.text }]}>{t('%@ tokens', usageTokens(r.month))}</Text>
          {cache != null ? <Text style={[body(12), { color: T.text3 }]}>{t('%lld%% relido do cache', cache)}</Text> : null}
          <View style={{ flexDirection: 'row', gap: 14 }}>
            <UsageLabel icon={Icons.ChatBubbleOutline} text={tp('%lld respostas', Math.trunc(r.replies ?? 0))} />
            {r.avgMs != null && r.avgMs > 0 ? <UsageLabel icon={Icons.Schedule} text={t('%@ em média', When.duration(r.avgMs))} /> : null}
          </View>
          {r.apiUsd != null && r.apiUsd > 0 ? (
            <Text style={[body(12), { color: T.text3 }]}>{t(API_COST, money(r.apiUsd))}</Text>
          ) : null}
          {change != null ? (
            <Text style={[body(12), { color: change > 0 ? T.warn : T.good }]}>
              {t('%@%lld%% em relação ao mesmo período do mês passado', change >= 0 ? '+' : '', Math.trunc(change))}
            </Text>
          ) : null}
        </View>
        {r.days != null && r.days.length > 0 ? (
          <View style={[card(T), { alignSelf: 'stretch', gap: 10 }]}>
            <Text style={[body(17, 'semibold'), { color: T.text }]}>{t('Por dia')}</Text>
            <DayChart days={r.days} color={(id) => color(id) ?? T.text3} />
          </View>
        ) : null}
        {who != null && who.length > 0 ? (
          <View style={[card(T), { alignSelf: 'stretch', gap: 12 }]}>
            <Text style={[body(17, 'semibold'), { color: T.text }]}>{t('Por agente')}</Text>
            {who.map((w, k) => (
              <View key={`${k}:${w.id}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <AgentFace agent={store.agent(w.id)} size={28} />
                <View style={{ flex: 1, gap: 4 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Text style={[body(15, 'medium'), { color: T.text, flex: 1 }]}>{store.agent(w.id)?.name ?? t('Outro')}</Text>
                    <Text style={[body(12), { color: T.text2 }]}>{usageTokens(w.tokens)}</Text>
                  </View>
                  <View style={{ alignSelf: 'stretch', height: 6 }}>
                    <View
                      style={{
                        height: 6,
                        width: `${Math.min(Math.max(w.tokens / Math.max(top, 1), 0), 1) * 100}%`,
                        borderRadius: 3,
                        backgroundColor: color(w.id) ?? T.text3,
                      }}
                    />
                  </View>
                </View>
              </View>
            ))}
          </View>
        ) : null}
        {r.models != null && r.models.length > 0 ? (
          <View style={[card(T), { alignSelf: 'stretch', gap: 8 }]}>
            <Text style={[body(17, 'semibold'), { color: T.text }]}>{t('Por modelo')}</Text>
            {r.models.map((m, k) => (
              <View key={`${k}:${m.model}`} style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={[body(15), { color: T.text, flex: 1 }]}>{Models.label(m.model)}</Text>
                <Text style={[body(12), { color: T.text2 }]}>{usageTokens(m.tokens)}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>
    );
  } else if (failed != null) {
    shown = <Empty title={t('Não consegui abrir')} icon={Icons.BarChart} detail={failed} style={{ paddingTop: 60 + 32 }} />;
  } else {
    shown = (
      <View style={{ alignSelf: 'stretch', paddingTop: 80, alignItems: 'center', gap: 10 }}>
        <ActivityIndicator color={T.text3} size={Platform.OS === 'android' ? 24 : 'small'} />
        <Text style={[body(15), { color: T.text3 }]}>{t('Calculando o uso do mês…')}</Text>
        <Text style={[body(12), { color: T.text3 }]}>{t('Pode levar meio minuto.')}</Text>
      </View>
    );
  }

  return (
    <Screen title={t('Uso')} onBack={() => nav.back()}>
      {/* Pull down to load again (Refreshable). */}
      <ScrollView
        style={{ flex: 1 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void load().finally(() => setRefreshing(false));
            }}
            colors={[T.accent]}
            tintColor={T.accent}
            progressBackgroundColor={T.raised}
          />
        }
      >
        {shown}
      </ScrollView>
    </Screen>
  );
}

/** Two decimals, the phone's way (NumberFormat.getNumberInstance(Locale.getDefault())). */
function money(usd: number): string {
  try {
    return usd.toLocaleString(L10n.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  } catch {
    return usd.toFixed(2);
  }
}

function UsageLabel({ icon, text }: { icon: IconName; text: string }) {
  const T = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <Icon name={icon} size={13} color={T.text2} />
      <Text style={[body(12), { color: T.text2 }]}>{text}</Text>
    </View>
  );
}

/** The month by day: a bar per day, stacked by who spent it, with the tokens on the side. (The iPhone's Chart.) */
function DayChart({ days, color }: { days: readonly Record<string, number>[]; color: (id: string) => Color }) {
  const T = useTheme();
  const [width, setWidth] = useState(0);
  const height = 170;
  const totals = days.map((d) => Object.values(d).reduce((s, v) => s + v, 0));
  const top = Math.max(totals.length > 0 ? Math.max(...totals) : 0, 1);
  const stacks = days.map((day) =>
    Object.entries(day)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([id, tokens]) => [tokens, color(id)] as const),
  );
  const grid = T.border;
  // The Kotlin draws in pixels: a 1 px line, bars at least 1 px wide, corners of 3 px at most.
  const px = 1 / PixelRatio.get();
  const slot = days.length > 0 ? width / days.length : 0;
  const bar = Math.max(slot * 0.7, px);
  const bars: ReactNode[] = [];
  stacks.forEach((stack, i) => {
    let y = height;
    const x = i * slot + (slot - bar) / 2;
    stack.forEach(([tokens, c], k) => {
      const h = (tokens / top) * height;
      if (h <= 0) return;
      const corner = Math.min(bar / 4, 3 * px);
      bars.push(<Rect key={`${i}:${k}`} x={x} y={y - h} width={bar} height={h} rx={corner} ry={corner} fill={c} />);
      y -= h;
    });
  });
  return (
    <View style={{ alignSelf: 'stretch', height, flexDirection: 'row', gap: 6 }}>
      <View style={{ flex: 1, height }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {width > 0 ? (
          <Svg width={width} height={height}>
            {[0, 1, 2].map((k) => {
              const y = (height * k) / 2;
              return <Line key={k} x1={0} y1={y} x2={width} y2={y} stroke={grid} strokeWidth={px} />;
            })}
            {bars}
          </Svg>
        ) : null}
      </View>
      <View style={{ height, justifyContent: 'space-between' }}>
        <Text style={[body(10), { color: T.text3 }]}>{usageTokens(top)}</Text>
        <Text style={[body(10), { color: T.text3 }]}>{usageTokens(top / 2)}</Text>
        <Text style={[body(10), { color: T.text3 }]}>0</Text>
      </View>
    </View>
  );
}

// The iPhone's key, with English in its catalog; kept out of a t("…") literal because
// scripts/strings.py reads the "$" of "US$" as a Kotlin template.
const API_COST = 'Pela API custaria uns US' + '$ %@';
