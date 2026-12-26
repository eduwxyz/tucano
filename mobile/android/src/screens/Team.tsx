import { useEffect, useRef, useState } from 'react';
import {
  BackHandler,
  FlatList,
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import Svg, { Rect } from 'react-native-svg';
import { Route, useNav, useTabShown } from '../app/Nav';
import { Refusal, useStore, type Store } from '../app/Store';
import { delay } from '../core/L';
import { Author, arr, at, obj, plain, type Agent, type Connector, type Routine } from '../core/Models';
import { AgentFace } from '../ui/Components';
import { GroupLabel, Icon, IconTile, Icons, WorkingRing, type IconName } from '../ui/Design';
import { L10n, t } from '../ui/L10n';
import { avatarIdOf, hasPlush } from '../core/Plush';
import { DrawnAgent } from '../ui/Avatars';
import { Presence, feminine, presence as presenceOf } from '../ui/Presence';
import { Empty, Screen, TopBar } from '../ui/Scaffolds';
import { alpha, body, display, useTheme, type Color } from '../ui/Theme';
import { When } from '../ui/When';
import { AgentEditor, Models } from './AgentEditor';
import { BrowserCard, ComputerCard } from './AgentPanels';
import { Autonomy, AutonomyScreen } from './Autonomy';
import { OrgEntry } from './OrgScreen';
import { PeopleContent } from './People';
import { RoutineEditor } from './RoutineEditor';
import { DropdownMenu, MenuChoice, Refreshable, RoundInkButton, SegmentedTrack, SmallButton, TucanoSwitch, rememberHaptics } from './TeamKit';
import { TeamMeeting, TeamWikiAdd, TeamWikiPart } from './TeamPending';

const toucan = require('../../assets/toucan.png');

/** The team: its agents as cards of their color, the people, and what the team knows (the wiki). (TeamScreen) */
export function TeamScreen() {
  const store = useStore();
  const T = useTheme();
  const insets = useSafeAreaInsets();
  const haptics = rememberHaptics();
  const { width } = useWindowDimensions();
  const [part, setPart] = useState(0); // 0 Agentes, 1 Pessoas, 2 Wiki
  const [creating, setCreating] = useState(false);
  const [meeting, setMeeting] = useState(false); // the Tuca making a new agent with you
  const [inviting, setInviting] = useState(false);
  const [menu, setMenu] = useState(false);

  type Cell = { key: string; agent: Agent | null };
  const cells: Cell[] = store.team.map((a) => ({ key: a.id, agent: a }));
  if (store.isAdmin) cells.push({ key: 'new', agent: null });
  const cellWidth = (width - 40 - 12) / 2;

  return (
    <View style={{ flex: 1, backgroundColor: T.bg, paddingTop: insets.top }}>
      <View style={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: part === 0 ? 0 : 10, gap: 16 }}>
        <View style={{ flexDirection: 'row', minHeight: 44, alignItems: 'center' }}>
          <Text accessibilityRole="header" style={[display(34, 'black'), { color: T.text, flex: 1 }]}>{t('Time')}</Text>
          {/* The round button by the title: what to add in the part you're in. */}
          {part === 1 ? (
            store.isAdmin ? <RoundInkButton icon={Icons.PersonAdd} label={t('Convidar')} onClick={() => setInviting(true)} /> : null
          ) : part === 2 ? (
            <TeamWikiAdd />
          ) : (
            <View>
              <RoundInkButton icon={Icons.Add} label={t('Novo agente')} onClick={() => setMenu(true)} />
              <DropdownMenu expanded={menu} onDismissRequest={() => setMenu(false)} containerColor={T.panel}>
                {store.isAdmin ? <MenuChoice title={t('Novo agente com a Tuca')} icon={Icons.AutoAwesome} onClick={() => { setMenu(false); setMeeting(true); }} /> : null}
                <MenuChoice
                  title={t('Criar conversando com a Tuca')}
                  icon={Icons.Forum}
                  onClick={() => {
                    setMenu(false);
                    store.launch(async () => {
                      try {
                        const c = await store.tuca();
                        if (c != null) store.go(Route.Chat(c));
                      } catch (e) {
                        if (e instanceof Refusal) store.problem = e.why;
                        else throw e;
                      }
                    });
                  }}
                />
                {store.isAdmin ? <MenuChoice title={t('Criar do zero')} icon={Icons.EditNote} onClick={() => { setMenu(false); setCreating(true); }} /> : null}
              </DropdownMenu>
            </View>
          )}
        </View>
        <SegmentedTrack
          titles={[t('Agentes'), t('Pessoas'), t('Wiki')]}
          selected={part}
          onSelect={(i: number) => {
            if (part !== i) { haptics.selection(); setPart(i); }
          }}
        />
      </View>
      {part === 1 ? (
        <Refreshable onRefresh={() => store.reload()} style={{ flex: 1 }}>
          {(refresh) => (
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 32 }} refreshControl={refresh}>
              <PeopleContent inviting={inviting} onInviting={(v: boolean) => setInviting(v)} />
            </ScrollView>
          )}
        </Refreshable>
      ) : part === 2 ? (
        <View style={{ flex: 1 }}><TeamWikiPart /></View>
      ) : (
        <Refreshable onRefresh={() => store.reload()} style={{ flex: 1 }}>
          {(refresh) => (
            <FlatList
              style={{ flex: 1 }}
              data={cells}
              keyExtractor={(c) => c.key}
              numColumns={2}
              refreshControl={refresh}
              contentContainerStyle={{ paddingLeft: 20, paddingRight: 20, paddingTop: 18, paddingBottom: 20 }}
              columnWrapperStyle={{ gap: 12, alignItems: 'flex-start' }}
              ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
              // Who answers to whom, on top of the cards, once there are two to arrange.
              ListHeaderComponent={store.org && store.team.length > 1 ? <View style={{ marginBottom: 12 }}><OrgEntry /></View> : undefined}
              renderItem={({ item }) => (
                <View style={{ width: cellWidth }}>
                  {item.agent != null ? <AgentCard store={store} a={item.agent} /> : <NewAgentCard onClick={() => setMeeting(true)} />}
                </View>
              )}
            />
          )}
        </Refreshable>
      )}
      {creating ? <AgentEditor existing={null} created={(id: string) => store.go(Route.Agent(id))} onDismiss={() => setCreating(false)} /> : null}
      {meeting ? <TeamMeeting done={() => setMeeting(false)} /> : null}
    </View>
  );
}

function AgentCard({ store, a }: { store: Store; a: Agent }) {
  const T = useTheme();
  const nav = useNav();
  const presence = presenceOf(store, a.id);
  const waiting = presence.kind === 'waiting';
  return (
    <Pressable
      onPress={() => nav.open(Route.Agent(a.id))}
      accessible
      android_ripple={{ color: alpha(T.text, 0.12) }}
      style={{ alignSelf: 'stretch', minHeight: 196, borderRadius: 28, overflow: 'hidden', backgroundColor: T.agentSoft(a.color, a.customColor), padding: 16, justifyContent: 'space-between' }}
    >
      <View>
        <AgentFace agent={a} size={64} working={Presence.isWorking(presence)} />
        <Text numberOfLines={1} ellipsizeMode="tail" style={[display(22, 'black'), { color: T.text, marginTop: 14 }]}>{a.name}</Text>
        <Text numberOfLines={2} ellipsizeMode="tail" style={[body(13, 'semibold'), { color: T.agentText(a.color, a.customColor) }]}>{a.role}</Text>
        <View style={{ height: 8 }} />
      </View>
      <Text numberOfLines={1} style={[body(13, waiting ? 'semibold' : 'normal'), { color: waiting ? T.actionText : T.text2 }]}>
        {Presence.line(presence)}
      </Text>
    </Pressable>
  );
}

/** A new one, made with the Tuca. */
function NewAgentCard({ onClick }: { onClick: () => void }) {
  const T = useTheme();
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const w = 2;
  return (
    <Pressable
      onPress={onClick}
      accessible
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      android_ripple={{ color: alpha(T.text, 0.12) }}
      style={{ alignSelf: 'stretch', minHeight: 196, borderRadius: 28, overflow: 'hidden', padding: 16, alignItems: 'center', justifyContent: 'center', gap: 12 }}
    >
      {box != null ? (
        <Svg width={box.w} height={box.h} style={{ position: 'absolute', left: 0, top: 0 }} pointerEvents="none">
          <Rect x={w / 2} y={w / 2} width={box.w - w} height={box.h - w} rx={28 - w / 2} ry={28 - w / 2} fill="none" stroke={T.track} strokeWidth={w} strokeDasharray={[7, 5]} />
        </Svg>
      ) : null}
      <Image source={toucan} contentFit="cover" style={{ width: 52, height: 52, borderRadius: 17 }} />
      <View style={{ alignItems: 'center', gap: 4 }}>
        <Text style={[body(15, 'bold'), { color: T.text }]}>{t('Novo agente')}</Text>
        <Text style={[body(13), { color: T.text2, textAlign: 'center' }]}>{t('A Tuca monta com você')}</Text>
      </View>
    </Pressable>
  );
}

/** A month's use as a bar: how much of the limit, and the words under it. (UsageBar) */
export function UsageBar({ used, limit, style }: { used: number; limit: number; style?: StyleProp<ViewStyle> }) {
  const T = useTheme();
  const share = limit > 0 ? Math.min(used / limit, 1.0) : 0;
  return (
    <View style={[{ gap: 4 }, style]}>
      <View style={{ alignSelf: 'stretch', height: 5, backgroundColor: T.border, borderRadius: 999, overflow: 'hidden' }}>
        <View style={{ height: '100%', minHeight: 5, width: `${share * 100}%`, backgroundColor: share > 0.85 ? T.danger : T.accent, borderRadius: 999 }} />
      </View>
      <Text style={[body(11), { color: T.text3 }]}>{t('%@ de %@ no mês', usageTokens(used), usageTokens(limit))}</Text>
    </View>
  );
}

/** DecimalFormat("0.#"): one decimal at most (half-even, as Java rounds), in the phone's locale. */
function oneDecimal(v: number): string {
  const scaled = v * 10;
  const f = Math.floor(scaled);
  const diff = scaled - f;
  const r = diff > 0.5 ? f + 1 : diff < 0.5 ? f : f % 2 === 0 ? f : f + 1;
  try {
    return new Intl.NumberFormat(L10n.locale, { maximumFractionDigits: 1, useGrouping: false }).format(r / 10);
  } catch {
    return String(r / 10);
  }
}

/** 190k, 20,2 mi, 20 bi: the way the desktop says it (20.2M in English). (UsageBar.tokens) */
export function usageTokens(n: number): string {
  if (n >= 1_000_000_000) return t('%@ bi', oneDecimal(n / 1_000_000_000));
  if (n >= 1_000_000) return t('%@ mi', oneDecimal(n / 1_000_000));
  if (n >= 1000) return `${Math.trunc(n / 1000)}k`;
  return `${Math.trunc(n)}`;
}

/**
 * One agent: who it is and what it's doing, a conversation a tap away; what it did this month, what
 * it may use, what it does on its own; its computer and browser. (AgentScreen)
 */
export function AgentScreen({ agentId }: { agentId: string }) {
  const store = useStore();
  const T = useTheme();
  const nav = useNav();
  const shown = useTabShown();
  const [editing, setEditing] = useState(false);
  const [routine, setRoutine] = useState<Routine | null>(null);
  // Its own autonomy, pushed over this page (Route.Autonomy has no agent: see the report).
  const [autonomy, setAutonomy] = useState(false);
  const a = store.agent(agentId);
  const gone = a == null;

  // Removed while its page was open: said, and back.
  useEffect(() => {
    if (!gone || !shown) return;
    let alive = true;
    void delay(1200).then(() => { if (alive) nav.back(); });
    return () => { alive = false; };
  }, [gone, shown, nav]);

  useEffect(() => {
    if (!autonomy || !shown) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setAutonomy(false); return true; });
    return () => sub.remove();
  }, [autonomy, shown]);

  if (a == null) {
    return (
      <Screen title="" onBack={() => nav.back()}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Empty title={t('Esse agente não está mais no time')} icon={Icons.PersonOff} />
        </View>
      </Screen>
    );
  }
  if (autonomy) {
    return <AutonomyScreen agentId={a.id} onBack={() => setAutonomy(false)} />;
  }
  const latest = Array.from(store.messages.values()).filter(m => Author.agentId(m.author) === a.id && m.run?.status === 'done' && m.text.length)
    .sort((u,v) => v.at - u.at)[0];
  const editLabel = t('Editar %@', a.name);
  return (
    <View style={{ flex: 1, backgroundColor: T.bg }}>
      <ScrollView style={{ flex: 1 }}>
        <AgentHero store={store} a={a} />
        <View style={{ paddingHorizontal: 20, paddingTop: 20, paddingBottom: 28, gap: 22 }}>
          {latest && <Pressable accessibilityRole="button" onPress={()=>store.openResult(latest)} style={{backgroundColor:T.panel,borderRadius:20,padding:16,gap:8}}>
            <Text style={[body(15,'semibold'),{color:T.actionText}]}>{t('Última entrega')} · {When.ago(latest.at)}</Text>
            <Text numberOfLines={3} style={[body(15),{color:T.text2}]}>{latest.text}</Text>
          </Pressable>}
          {a.limit > 0 && a.used >= a.limit && store.isAdmin && <Pressable accessibilityRole="button" onPress={() => store.go(Route.Usage)}>
            <Text style={[body(15,'semibold'), {color:T.actionText}]}>{t('Limite mensal atingido. Ver uso')}</Text>
          </Pressable>}
          <AgentMonth store={store} a={a} />
          <AgentTools store={store} a={a} give={() => setEditing(true)} />
          {a.kind !== 'tuca' ? <AgentAutonomy store={store} a={a} open={() => setAutonomy(true)} /> : null}
          <AgentRoutines store={store} a={a} edit={(r) => { if (store.canEdit(r)) setRoutine(r); }} />
          {a.computer || store.browsers[a.id] != null ? (
            <View style={{ gap: 10 }}>
              <GroupLabel text={t('Computador e navegador')} />
              {a.computer ? <ComputerCard agent={a} /> : null}
              <BrowserCard agent={a} />
            </View>
          ) : null}
          <AgentDetails a={a} />
        </View>
      </ScrollView>
      <View style={{ position: 'absolute', left: 0, right: 0, top: 0 }} pointerEvents="box-none">
        <TopBar
          onBack={() => nav.back()}
          background="transparent"
          actions={
            a.kind !== 'tuca' && store.isAdmin ? (
              <Pressable
                onPress={() => setEditing(true)}
                accessibilityRole="button"
                accessibilityLabel={editLabel}
                android_ripple={{ color: alpha(T.text, 0.12) }}
                style={{ width: 44, height: 44, borderRadius: 22, overflow: 'hidden', backgroundColor: alpha(T.panel, 0.9), alignItems: 'center', justifyContent: 'center' }}
              >
                <Icon name={Icons.Edit} size={20} color={T.text} />
              </Pressable>
            ) : null
          }
        />
      </View>
      {editing ? <AgentEditor existing={a} onDismiss={() => setEditing(false)} /> : null}
      {routine != null ? <RoutineEditor existing={routine} onDismiss={() => setRoutine(null)} /> : null}
    </View>
  );
}

/** The agent, big, on a light of its color: alive (a drawn one follows your finger), what it's doing, and the conversation. */
function AgentHero({ store, a }: { store: Store; a: Agent }) {
  const T = useTheme();
  const insets = useSafeAreaInsets();
  const haptics = rememberHaptics();
  const opening = useRef(false);
  const presence = presenceOf(store, a.id);
  const working = Presence.isWorking(presence);
  const tint = T.agent(a.color, a.customColor);
  const status = presence.kind === 'free' ? a.role : [a.role, Presence.line(presence).toLowerCase()].filter((s) => s.length > 0).join(' · ');
  const shadow: ViewStyle = { shadowColor: alpha(tint, 0.3), shadowOpacity: 1, shadowRadius: 14, shadowOffset: { width: 0, height: 7 }, elevation: 14 };
  const label = t('Conversar com %@', a.name);
  return (
    <View
      style={{
        alignSelf: 'stretch', backgroundColor: T.agentSoft(a.color, a.customColor), borderBottomLeftRadius: 36, borderBottomRightRadius: 36,
        paddingTop: insets.top + 60, paddingBottom: 22, paddingHorizontal: 20, alignItems: 'center',
      }}
    >
      <View style={{ alignItems: 'center', justifyContent: 'center' }}>
        {(() => {
          const id = avatarIdOf(a.avatar);
          const inPlush = a.picture == null && a.kind !== 'tuca' && a.avatarFinish === 'felt' && hasPlush(id);
          const isDrawn = a.avatar != null && a.picture == null && a.kind !== 'tuca' && (a.avatarFinish != null || id !== 'tucano-face');
          const asks = store.pendingApprovals.some((p) => p.agentId === a.id) || store.asked.some((q) => q.agentId === a.id);
          if (inPlush) {
            return (
              <View style={{ width: 100, height: 100 }}>
                <DrawnAgent agent={a} live mood={working ? 'thinking' : 'idle'} asks={asks} follow style={{ position: 'absolute', left: -9, top: -9, right: -9, bottom: -9 }} />
              </View>
            );
          }
          if (isDrawn) {
            return (
              <View style={[{ width: 100, height: 100, borderRadius: 34, backgroundColor: T.panel }, shadow]}>
                <View style={{ flex: 1, borderRadius: 34, overflow: 'hidden', backgroundColor: T.panel }}>
                  <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, backgroundImage: `linear-gradient(to bottom right, ${alpha(tint, 0.3)}, ${alpha(tint, 0.12)})` }} />
                  <DrawnAgent agent={a} live mood={working ? 'thinking' : 'idle'} follow style={{ position: 'absolute', left: 9, top: 9, right: 9, bottom: 9 }} />
                </View>
              </View>
            );
          }
          return (
            <View style={[{ borderRadius: 34, backgroundColor: T.panel }, shadow]}>
              <AgentFace agent={a} size={100} />
            </View>
          );
        })()}
        {working ? <WorkingRing color={tint} corner={40} width={3} size={112} style={{ position: 'absolute', left: -6, top: -6 }} /> : null}
      </View>
      <Text style={[display(30, 'black'), { color: T.text, marginTop: 14 }]}>{a.name}</Text>
      {status.length > 0 ? (
        <Text style={[body(15, 'semibold'), { color: T.agentText(a.color, a.customColor), textAlign: 'center', marginTop: 2 }]}>{status}</Text>
      ) : null}
      <Pressable
        onPress={() => {
          haptics.impact();
          if (opening.current) return;
          opening.current = true;
          store.launch(async () => {
            const c = await store.dm(a);
            if (c != null) store.go(Route.Chat(c));
            opening.current = false;
          });
        }}
        accessibilityRole="button"
        accessibilityLabel={label}
        android_ripple={{ color: alpha(T.onInk, 0.12) }}
        style={{ marginTop: 16, minHeight: 50, borderRadius: 999, overflow: 'hidden', backgroundColor: T.ink, paddingHorizontal: 26, flexDirection: 'row', alignItems: 'center', gap: 8 }}
      >
        <Icon name={Icons.ChatBubble} size={18} color={T.onInk} />
        <Text style={[body(16, 'bold'), { color: T.onInk }]}>{t('Conversar')}</Text>
      </Pressable>
    </View>
  );
}

/** Este mês: the requests it took, and how much of its limit it used. */
function AgentMonth({ store, a }: { store: Store; a: Agent }) {
  const T = useTheme();
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  let replies = 0;
  for (const m of store.messages.values()) if (Author.agentId(m.author) === a.id && m.run != null && m.at >= start) replies++;
  const share = a.limit > 0 ? Math.min(a.used / a.limit, 1.0) : 0.0;
  const panel: ViewStyle = { flex: 1, backgroundColor: T.panel, borderRadius: 20, padding: 14 };
  return (
    <View style={{ gap: 10 }}>
      <GroupLabel text={t('Este mês')} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View accessible style={panel}>
          <Text style={[display(26, 'black'), { color: T.text }]}>{`${replies}`}</Text>
          <Text style={[body(13), { color: T.text2 }]}>{replies === 1 ? t('pedido feito') : t('pedidos feitos')}</Text>
        </View>
        <View accessible style={panel}>
          {a.limit > 0 ? (
            <>
              <Text style={[display(26, 'black'), { color: T.text }]}>{t('%lld%%', Math.round(share * 100))}</Text>
              <Text numberOfLines={1} ellipsizeMode="tail" style={[body(13), { color: T.text2 }]}>{t('do limite de %@', usageTokens(a.limit))}</Text>
              <View style={{ marginTop: 8, alignSelf: 'stretch', height: 6, backgroundColor: T.sunk, borderRadius: 999, overflow: 'hidden' }}>
                <View style={{ height: '100%', minHeight: 6, width: `${share * 100}%`, borderRadius: 999, backgroundColor: share > 0.85 ? T.danger : T.agent(a.color, a.customColor) }} />
              </View>
            </>
          ) : (
            <>
              <Text style={[display(26, 'black'), { color: T.text }]}>{usageTokens(a.used)}</Text>
              <Text style={[body(13), { color: T.text2 }]}>{t('tokens, sem limite')}</Text>
            </>
          )}
        </View>
      </View>
    </View>
  );
}

/** Kotlin's String.CASE_INSENSITIVE_ORDER. */
function caseInsensitive(x: string, y: string): number {
  const n = Math.min(x.length, y.length);
  for (let i = 0; i < n; i++) {
    let c1 = x[i];
    let c2 = y[i];
    if (c1 !== c2) {
      c1 = c1.toUpperCase();
      c2 = c2.toUpperCase();
      if (c1 !== c2) {
        c1 = c1.toLowerCase();
        c2 = c2.toLowerCase();
        if (c1 !== c2) return c1.charCodeAt(0) - c2.charCodeAt(0);
      }
    }
  }
  return x.length - y.length;
}

/** Pode usar: the web, its computer and browser, the connectors it was given and how. */
function AgentTools({ store, a, give }: { store: Store; a: Agent; give: () => void }) {
  const T = useTheme();
  const w = at(a.raw, 'web');
  const web = w === undefined ? true : w !== false;
  const grants: [Connector, string][] = [];
  for (const [id, level] of Object.entries(obj(at(a.raw, 'grants')) ?? {})) {
    const l = plain(level);
    if (l === undefined) continue;
    if (l === 'none') continue;
    const c = store.connectors.find((x) => x.id === id);
    if (c === undefined) continue;
    grants.push([c, l]);
  }
  grants.sort((p, q) => caseInsensitive(p[0].name, q[0].name));
  const teal = T.agentText('teal');
  const tealSoft = T.agentSoft('teal');
  const canGive = store.isAdmin && a.kind !== 'tuca';
  return (
    <View style={{ gap: 10 }}>
      <GroupLabel text={t('Pode usar')} />
      <View style={{ alignSelf: 'stretch', backgroundColor: T.panel, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 4 }}>
        {web ? <ToolRow icon={Icons.Language} tint={teal} fill={tealSoft} name={t('Web')} access={t('Liberado')} accessColor={teal} /> : null}
        {a.browser ? <ToolRow icon={Icons.Explore} tint={teal} fill={tealSoft} name={t('Navegador próprio')} access={t('Liberado')} accessColor={teal} /> : null}
        {a.computer ? (
          <ToolRow icon={Icons.DesktopWindows} tint={teal} fill={tealSoft} name={t('Computador')} access={a.computerKind === 'mac' ? t('Este computador') : t('Linux isolado')} accessColor={teal} />
        ) : null}
        {grants.map(([c, level]) => {
          const writes = level === 'read_write';
          return (
            <ToolRow
              key={c.id}
              icon={connectorIcon(c.name)}
              tint={T.actionText}
              fill={T.accentSoft}
              name={c.name}
              access={writes ? t('Lê e escreve') : t('Só lê')}
              accessColor={writes ? T.actionText : teal}
            />
          );
        })}
        {canGive ? (
          <Pressable
            onPress={give}
            accessibilityRole="button"
            android_ripple={{ color: alpha(T.text, 0.12) }}
            style={{ alignSelf: 'stretch', minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 12 }}
          >
            <IconTile icon={Icons.Add} tint={T.text2} fill={T.chip} size={32} />
            <Text style={[body(15, 'semibold'), { color: T.text2 }]}>{t('Dar acesso a outra ferramenta')}</Text>
          </Pressable>
        ) : null}
        {!web && !a.browser && !a.computer && grants.length === 0 && !canGive ? (
          <View style={{ alignSelf: 'stretch', minHeight: 54, justifyContent: 'center' }}>
            <Text style={[body(15), { color: T.text3 }]}>{t('Só conversa: não usa ferramentas.')}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

function ToolRow({ icon, tint, fill, name, access, accessColor }: { icon: IconName; tint: Color; fill: Color; name: string; access: string; accessColor: Color }) {
  const T = useTheme();
  return (
    <View accessible style={{ alignSelf: 'stretch', minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <IconTile icon={icon} tint={tint} fill={fill} size={32} />
      <Text numberOfLines={1} ellipsizeMode="tail" style={[body(15, 'semibold'), { color: T.text, flex: 1 }]}>{name}</Text>
      <Text numberOfLines={1} style={[body(14, 'semibold'), { color: accessColor }]}>{access}</Text>
    </View>
  );
}

/** A connector's picture, from its name: mail, calendar, files… */
export function connectorIcon(name: string): IconName {
  const n = name.toLowerCase();
  if (n.includes('mail')) return Icons.MailOutline;
  if (n.includes('calend') || n.includes('agenda')) return Icons.CalendarMonth;
  if (n.includes('drive') || n.includes('doc') || n.includes('notion')) return Icons.Description;
  if (n.includes('sheet') || n.includes('planilha')) return Icons.TableChart;
  if (n.includes('github') || n.includes('gitlab')) return Icons.Code;
  if (n.includes('slack') || n.includes('discord')) return Icons.Tag;
  if (n.includes('whatsapp') || n.includes('telegram')) return Icons.ChatBubbleOutline;
  return Icons.Extension;
}

/** How far it goes on its own (AutonomyScreen): its level, or Settings' when it follows them. */
function AgentAutonomy({ store, a, open }: { store: Store; a: Agent; open: () => void }) {
  const T = useTheme();
  const own = plain(at(a.raw, 'autonomy')) ?? null;
  const level = own ?? plain(at(store.settings.raw, 'autonomy')) ?? 'normal';
  const always = arr(at(a.raw, 'autoApprove'))?.length ?? 0;
  return (
    <View style={{ gap: 10 }}>
      <GroupLabel text={t('Autonomia')} />
      <Pressable
        onPress={open}
        accessibilityRole="button"
        android_ripple={{ color: alpha(T.text, 0.12) }}
        style={{ alignSelf: 'stretch', minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 12 }}
      >
        <IconTile icon={level === 'free' ? Icons.Bolt : level === 'careful' ? Icons.PanTool : Icons.Shield} tint={T.actionText} fill={T.accentSoft} size={32} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[body(15, 'semibold'), { color: T.text }]}>{own == null ? t('%@ (padrão)', Autonomy.label(level)) : Autonomy.label(level)}</Text>
          <Text style={[body(13), { color: T.text3 }]}>{always > 0 ? t('%@ · %lld sempre permitidas', Autonomy.short(level), always) : Autonomy.short(level)}</Text>
        </View>
        <Icon name={Icons.AutoMirrored.Rounded.KeyboardArrowRight} size={20} color={T.text3} />
      </Pressable>
    </View>
  );
}

/** Faz sozinha: its routines, and when each runs next. */
function AgentRoutines({ store, a, edit }: { store: Store; a: Agent; edit: (r: Routine) => void }) {
  const T = useTheme();
  const mine = store.routines.filter((r) => r.agentId === a.id).sort((x, y) => (x.nextAt ?? Infinity) - (y.nextAt ?? Infinity) || 0);
  if (mine.length === 0) return null;
  return (
    <View style={{ gap: 10 }}>
      <GroupLabel text={feminine(a) ? t('Faz sozinha') : t('Faz sozinho')} />
      <View style={{ gap: 8 }}>
        {mine.map((r) => {
          const whenText = !r.enabled ? t('Desligada') : r.nextAt != null ? When.ahead(r.nextAt) : t('Quando acontecer');
          const c = store.conversation(r.conversationId);
          const place = c != null ? (c.isChannel ? t('%@ · no #%@', whenText, c.name) : t('%@ · na conversa', whenText)) : whenText;
          return (
            <Pressable
              key={r.id}
              onPress={() => edit(r)}
              accessible
              android_ripple={{ color: alpha(T.text, 0.12) }}
              style={{ alignSelf: 'stretch', borderRadius: 22, overflow: 'hidden', backgroundColor: T.panel, paddingHorizontal: 16, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 12 }}
            >
              <IconTile icon={Icons.Schedule} tint={T.agentText(a.color, a.customColor)} fill={T.agentSoft(a.color, a.customColor)} size={32} />
              <View style={{ flex: 1, gap: 1 }}>
                <Text numberOfLines={1} ellipsizeMode="tail" style={[body(15, 'semibold'), { color: r.enabled ? T.text : T.text3 }]}>{r.name}</Text>
                <Text numberOfLines={1} ellipsizeMode="tail" style={[body(13), { color: T.text3 }]}>{place}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** The rest: how it's called, which model thinks for it. */
function AgentDetails({ a }: { a: Agent }) {
  const T = useTheme();
  return (
    <View style={{ gap: 10 }}>
      <GroupLabel text={t('Detalhes')} />
      <View style={{ alignSelf: 'stretch', backgroundColor: T.panel, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 4 }}>
        <InfoRow k={t('Nome pra chamar')} v={`@${a.handle}`} />
        <InfoRow k={t('Modelo')} v={a.modelId.length === 0 ? t('padrão') : Models.label(a.modelId)} />
      </View>
    </View>
  );
}

function InfoRow({ k, v }: { k: string; v: string }) {
  const T = useTheme();
  return (
    <View accessible style={{ alignSelf: 'stretch', minHeight: 48, flexDirection: 'row', alignItems: 'center' }}>
      <Text style={[body(15), { color: T.text2, flex: 1 }]}>{k}</Text>
      <Text numberOfLines={1} ellipsizeMode="tail" style={[body(15, 'semibold'), { color: T.text }]}>{v}</Text>
    </View>
  );
}

/** The routines: on and off, and running one now. (RoutinesScreen) */
export function RoutinesScreen() {
  const store = useStore();
  const T = useTheme();
  const nav = useNav();
  const [editing, setEditing] = useState<Routine | null>(null);
  const [adding, setAdding] = useState(false);
  const newLabel = t('Nova');
  const sorted = [...store.routines].sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0));
  return (
    <>
      <Screen
        title={t('Rotinas')}
        onBack={() => nav.back()}
        actions={
          <Pressable
            onPress={() => setAdding(true)}
            accessibilityRole="button"
            accessibilityLabel={newLabel}
            android_ripple={{ color: alpha(T.text, 0.12) }}
            style={{ width: 44, height: 44, borderRadius: 22, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}
          >
            <Icon name={Icons.Add} size={24} color={T.actionText} />
          </Pressable>
        }
      >
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 32, gap: 10 }}>
          {sorted.map((r) => (
            <RoutineCard key={r.id} store={store} r={r} tap={() => { if (store.canEdit(r)) setEditing(r); }} />
          ))}
          {store.routines.length === 0 ? (
            <Empty
              title={t('Nenhuma rotina')}
              icon={Icons.Update}
              detail={t('Uma rotina pede algo a um agente em horários certos, ou quando algo novo aparece num conector.')}
              style={{ marginTop: 40 }}
            />
          ) : null}
        </ScrollView>
      </Screen>
      {editing != null ? <RoutineEditor existing={editing} onDismiss={() => setEditing(null)} /> : null}
      {adding ? <RoutineEditor existing={null} onDismiss={() => setAdding(false)} /> : null}
    </>
  );
}

function RoutineCard({ store, r, tap }: { store: Store; r: Routine; tap: () => void }) {
  const T = useTheme();
  const you = store.you;
  const destination = store.conversation(r.conversationId);
  const whose = r.isTeams ? t('do canal') : r.owner == null || r.owner === store.you ? t('sua') : t('de %@', store.name(r.owner));
  return (
    <Pressable
      onPress={tap}
      android_ripple={{ color: alpha(T.text, 0.12) }}
      style={{ alignSelf: 'stretch', borderRadius: 22, overflow: 'hidden', backgroundColor: T.panel, paddingHorizontal: 16, paddingVertical: 12, gap: 8 }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <AgentFace agent={store.agent(r.agentId)} size={28} />
        <View style={{ flex: 1 }}>
          <Text style={[body(17, 'semibold'), { color: T.text }]}>{r.name}</Text>
          {store.isShared ? <Text style={[body(11), { color: T.text3 }]}>{whose}</Text> : null}
        </View>
        {store.canEdit(r) ? (
          <TucanoSwitch checked={r.enabled} onChange={(on: boolean) => store.launch(() => store.setEnabled(r, on))} />
        ) : null}
      </View>
      <Text numberOfLines={3} ellipsizeMode="tail" style={[body(15), { color: T.text2 }]}>{r.prompt}</Text>
      {destination && <Pressable accessibilityRole="button" style={{paddingVertical:6}} onPress={() => {
        const message = [...store.timeline(destination.id)].reverse().find(m=>m.author.kind === 'routine' && m.author.id === r.id);
        if (message) store.openResult(message);
        else store.go(Route.Chat(destination.id));
      }}>
        <Text style={[body(13,'semibold'),{color:T.actionText}]}>{store.title(destination)}{r.lastAt ? ' · ' + t('Última execução · %@', When.ago(r.lastAt)) : ''}</Text>
      </Pressable>}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={[body(12), { color: T.text3, flex: 1 }]}>
          {r.enabled ? (r.nextAt != null ? t('Próxima: %@', When.ahead(r.nextAt)) : t('Quando acontecer')) : t('Desligada')}
        </Text>
        {r.isTeams && you != null ? (
          (() => {
            const on = r.watchers.includes(you);
            return (
              <SmallButton
                title={on ? t('Avisando você') : t('Me avise')}
                icon={on ? Icons.Notifications : Icons.NotificationsNone}
                tint={on ? T.actionText : T.text2}
                onClick={() => store.launch(() => store.watch(r, !on))}
              />
            );
          })()
        ) : null}
        {store.canEdit(r) ? <SmallButton title={t('Rodar agora')} icon={Icons.PlayArrow} onClick={() => store.launch(() => store.run(r))} /> : null}
      </View>
    </Pressable>
  );
}
