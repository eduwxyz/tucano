import { Fragment, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode, type RefObject } from 'react';
import {
  Animated,
  Easing,
  Keyboard,
  LayoutAnimation,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import * as ExpoHaptics from 'expo-haptics';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { delay } from '../core/L';
import { Agent, Ask, AskRef, Author, Message, Run } from '../core/Models';
import { Org } from '../core/Org';
import { Route, useNav } from '../app/Nav';
import { Refusal, Store, useStore } from '../app/Store';
import { AgentFace } from '../ui/Components';
import { BigButton, Field, Flow, Icon, Icons, SoftButton, type IconName } from '../ui/Design';
import { t } from '../ui/L10n';
import { activeRun } from '../ui/Presence';
import { Sheet, TopBar } from '../ui/Scaffolds';
import { alpha, body, display, useTheme, type Color, type Palette } from '../ui/Theme';
import { When } from '../ui/When';
import { ApprovalCard } from './Approvals';
import { TalkText } from './TalkText';
import { DropdownMenu, FormField, MenuChoice, TucanoSwitch, rememberHaptics } from './TeamKit';

// Who answers to whom (the core's Org), and what is under way: a board that zooms and moves, me at
// the top, each agent's face over those who answer to it, a line for each, lit while work travels it.
// Each tree is a sector, tinted behind its branch under its name: a tap on the name says what the
// sector solves, and a request between two sectors is a dashed line between their heads.
// A face held and carried onto another changes whom it answers to. A tap on an agent opens
// what there is to know and change about it; the field at the bottom asks whoever is at the top (or
// the agent picked) something without leaving. Around a conversation, the marks of handed work: what
// a reply asked of whom, where a request's answer goes, and the answer that came back, folded.
// (OrgScreen.swift)

const WHITE = '#ffffff'; // Kotlin's Color.White
const SHADOW = '#000000'; // Compose's shadow color

/** The way in, on top of the team's cards. */
export function OrgEntry() {
  const store = useStore();
  const nav = useNav();
  const T = useTheme();
  const open = store.openAsks.length;
  return (
    <Pressable
      onPress={() => nav.open(Route.Org)}
      accessibilityRole="button"
      android_ripple={{ color: alpha(T.text, 0.12) }}
      style={{ alignSelf: 'stretch', borderRadius: 24, overflow: 'hidden', backgroundColor: T.panel, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 14 }}
    >
      <View style={{ width: 46, height: 46, backgroundColor: T.ink, borderRadius: 15, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={Icons.AccountTree} size={22} color={T.onInk} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[display(18, 'black'), { color: T.text }]}>{t('Organograma')}</Text>
        <Text style={[body(13, open === 0 ? 'normal' : 'semibold'), { color: open === 0 ? T.text2 : T.actionText }]}>
          {open === 0 ? t('Quem responde a quem') : open === 1 ? t('1 pedido em andamento') : t('%lld pedidos em andamento', open)}
        </Text>
      </View>
      <Icon name={Icons.AutoMirrored.Rounded.KeyboardArrowRight} size={18} color={T.text3} />
    </Pressable>
  );
}

/** The last change to who answers to whom: what it was, in words, and how each one stood before. */
type Undo = { readonly text: string; readonly was: readonly UndoWas[]; readonly at: number };
type UndoWas = { readonly id: string; readonly boss: string | null };

/**
 * The keyboard over the bottom of a view (Compose's `windowInsetsPadding(WindowInsets.ime)`): how much
 * of it the keyboard covers, so a field at its bottom stays above the keys. Measured, so a window
 * that already shrank for the keyboard isn't padded twice.
 */
function useImePadding(): { ref: RefObject<ComponentRef<typeof View> | null>; onLayout: () => void; padding: number } {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const [padding, setPadding] = useState(0);
  const top = useRef<number | null>(null); // the keyboard's top on the screen, while it's up
  const measure = useRef(() => {
    const k = top.current;
    if (k === null) { setPadding(0); return; }
    ref.current?.measureInWindow((_x: number, y: number, _w: number, h: number) => setPadding(Math.max(0, y + h - k)));
  }).current;
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (e) => {
      top.current = e.endCoordinates.screenY;
      measure();
    });
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => {
      top.current = null;
      setPadding(0);
    });
    return () => { show.remove(); hide.remove(); };
  }, [measure]);
  return { ref, onLayout: measure, padding };
}

export function OrgScreen() {
  const store = useStore();
  const nav = useNav();
  const haptics = rememberHaptics();
  const T = useTheme();
  const ime = useImePadding();
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [sector, setSector] = useState<string | null>(null); // the head of the sector whose name was tapped
  const [target, setTarget] = useState<string | null>(null); // the agent the field at the bottom talks to; unset: whoever is at the top
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [undo, setUndo] = useState<Undo | null>(null);
  const [banner, setBanner] = useState<Undo | null>(null); // the last change's words, kept while its banner leaves
  const [typing, setTyping] = useState(false);

  const agents = store.agents;
  const b = useMemo(() => Org.board(agents), [agents]);
  // Whoever the field at the bottom asks: the agent picked, or the entry point, or whoever is at the top.
  const picked0 = store.agent(target);
  const asked: Agent | null =
    (picked0 !== null && picked0.isTeam ? picked0 : null) ??
    Org.entries(agents)[0] ??
    store.team.find((a) => b.lines.some((l) => l.from === Org.me && l.to === a.id)) ??
    null;
  const openAsks = store.openAsks;

  /** One change (several agents at once, from the start's pick), which can be taken back for a moment. */
  const move = (ids: readonly string[], boss: string | null, said: string | null = null) => {
    store.launch(async () => {
      const was: UndoWas[] = [];
      for (const id of ids) {
        const a = store.agent(id);
        if (a === null) continue;
        if (a.reportsTo === boss) continue;
        try {
          await store.setBoss(a, boss);
          was.push({ id, boss: a.reportsTo });
        } catch (e) {
          if (e instanceof Refusal) store.problem = e.why;
          else throw e;
        }
      }
      const first = was[0];
      const who = first !== undefined ? store.agent(first.id)?.name : undefined;
      if (who === undefined) return;
      haptics.success();
      const to = store.agent(boss);
      const line = said ?? (to !== null ? t('%@ agora responde a %@.', who, to.name) : t('%@ não responde mais a ninguém.', who));
      const u: Undo = { text: line, was, at: Date.now() };
      setBanner(u);
      setUndo(u);
    });
  };

  const takeBack = (u: Undo) => {
    setUndo(null);
    store.launch(async () => {
      // Latest first, so a line that depended on another is undone before it.
      for (const w of [...u.was].reverse()) {
        const a = store.agent(w.id);
        if (a === null) continue;
        try {
          await store.setBoss(a, w.boss);
        } catch (e) {
          if (e instanceof Refusal) store.problem = e.why;
          else throw e;
        }
      }
    });
  };

  const send = (a: Agent) => {
    const what = text.trim();
    if (what.length === 0 || sending) return;
    setSending(true);
    store.launch(async () => {
      try {
        const dm = await store.dm(a);
        if (dm === null) return;
        if (await store.send(what, dm)) {
          setText('');
          field.current?.blur();
          haptics.success();
          store.notice = t('Enviado a %@', a.name);
        }
      } finally {
        setSending(false);
      }
    });
  };

  // A change can be taken back for a moment, then its banner goes.
  useEffect(() => {
    if (undo === null) return;
    const timer = setTimeout(() => setUndo(null), 9000);
    return () => clearTimeout(timer);
  }, [undo]);

  return (
    <>
      <View ref={ime.ref} onLayout={ime.onLayout} style={{ flex: 1, backgroundColor: T.bg, paddingBottom: ime.padding }}>
        <TopBar title="" onBack={() => nav.back()} />
        <View style={{ flex: 1, alignSelf: 'stretch' }}>
          <View style={{ flex: 1 }}>
            <View style={{ paddingHorizontal: 20, paddingTop: 8, gap: 4 }}>
              <Text accessibilityRole="header" style={[display(34, 'black'), { color: T.text }]}>{t('Organograma')}</Text>
              <Text style={[body(15), { color: T.text2 }]}>{lede(b, agents)}</Text>
            </View>
            {openAsks.length > 0 ? <NowChips open={openAsks} style={{ marginTop: 14 }} /> : null}
            {b.lines.length === 0 ? (
              <StartCard
                style={{ marginHorizontal: 20, marginTop: 16 }}
                pick={(a) => move(store.team.filter((x) => x.id !== a.id && x.reportsTo === null).map((x) => x.id), a.id, t('Todos respondem a %@ agora.', a.name))}
              />
            ) : null}
            <OrgBoard
              b={b}
              target={target}
              style={{ flex: 1, alignSelf: 'stretch' }}
              pick={(id) => setPicked(id)}
              sector={(id) => setSector(id)}
              move={(id, boss) => move([id], boss)}
            />
          </View>
          <Slide shown={undo !== null}>{banner !== null ? <UndoBanner text={banner.text} takeBack={() => takeBack(banner)} /> : null}</Slide>
        </View>
        {asked !== null ? (
          <AskBar
            a={asked}
            text={text}
            onText={setText}
            typing={typing}
            onTyping={setTyping}
            field={field}
            canSend={!sending && text.trim().length > 0}
            send={() => send(asked)}
          />
        ) : null}
      </View>

      {picked !== null ? (
        <OrgSheet
          agentId={picked}
          change={(boss) => move([picked], boss)}
          ask={() => {
            const id = picked;
            setTarget(id);
            setPicked(null);
            store.launch(async () => {
              await delay(250); // the sheet is on its way out: the field takes the keyboard once it's gone
              try { field.current?.focus(); } catch {}
            });
          }}
          onDismiss={() => setPicked(null)}
        />
      ) : null}
      {sector !== null ? <SectorSheet headId={sector} onDismiss={() => setSector(null)} /> : null}
    </>
  );
}

/** AnimatedVisibility(slideInVertically { -it } + fadeIn, slideOutVertically { -it } + fadeOut), at the top. */
function Slide({ shown, children }: { shown: boolean; children?: ReactNode }) {
  const v = useRef(new Animated.Value(shown ? 1 : 0)).current;
  const [height, setHeight] = useState(60);
  const [gone, setGone] = useState(!shown);
  useEffect(() => {
    if (shown) setGone(false);
    const a = Animated.spring(v, { toValue: shown ? 1 : 0, stiffness: 400, damping: 40, mass: 1, useNativeDriver: true });
    a.start(({ finished }) => { if (finished && !shown) setGone(true); });
    return () => a.stop();
  }, [shown, v]);
  if (gone && !shown) return null;
  return (
    <Animated.View
      pointerEvents={shown ? 'box-none' : 'none'}
      onLayout={(e: LayoutChangeEvent) => setHeight(e.nativeEvent.layout.height)}
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        alignItems: 'center',
        opacity: v,
        transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [-height, 0] }) }],
      }}
    >
      {children}
    </Animated.View>
  );
}

function lede(b: Org.Board, all: Agent[]): string {
  if (b.lines.length === 0) return t('Quem responde a quem, e o que está andando agora.');
  const inTree = new Set(b.lines.map((l) => l.to)).size;
  const ys = b.lines.map((l) => b.spots.get(l.to)?.y).filter((y): y is number => y !== undefined);
  const levels = Math.trunc(ys.length > 0 ? Math.max(...ys) : 1.0);
  const agents = inTree === 1 ? t('1 agente') : t('%lld agentes', inTree);
  const deep = levels === 1 ? t('1 nível') : t('%lld níveis', levels);
  const heads = Org.heads(all).length;
  const sectors = heads === 1 ? t('1 setor') : t('%lld setores', heads);
  return `${agents} · ${deep} · ${sectors}`;
}

// MARK: the board

type P = { readonly x: number; readonly y: number };
type Box = { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number };

/** The board's measures (dp, as the phone's points are): a cell for each one, a face, a name and a line of what it's up to. */
class BoardMetrics {
  readonly cellW = 98;
  readonly cellH = 134;
  readonly face = 54;
  readonly pad = 30;
  readonly foot = 62;
  readonly nodeW = 94;
  readonly nodeH = 94;
  readonly reach = 46; // how near a carried face has to come to land on someone
  readonly tag = 20; // how far over its head's face a sector's box starts: its name sits on that edge
  readonly dp = 1;

  size(b: Org.Board): { width: number; height: number } {
    return { width: b.width * this.cellW + this.pad * 2, height: b.rows * this.cellH + this.pad * 2 - (this.cellH - this.nodeH) };
  }

  /** The middle of someone's face, in the board's own points. */
  center(s: Org.Spot): P {
    return { x: this.pad + s.x * this.cellW, y: this.pad + s.y * this.cellH + this.face / 2 };
  }

  /** Where a node's box starts, for a face whose middle is at `c`. */
  corner(c: P): P {
    return { x: Math.round(c.x - this.nodeW / 2), y: Math.round(c.y - this.face / 2) };
  }
}

const BOARD = new BoardMetrics();

const NodeWidth = 94;
const NodeHeight = 94;
const FaceSize = 54;

const lineKey = (from: string, to: string) => `${from}\u0000${to}`;

/** The lines an open request travels, and which way: down while it's being done, up while a question waits. */
function flows(open: readonly Ask[], agents: Agent[]): Map<string, boolean> {
  const out = new Map<string, boolean>();
  for (const ask of open) {
    // Passed up: every line between the two, upward (straight to the sector's head it skips whoever is between).
    if (Org.way(ask.from, ask.to, agents) === 'up') {
      const up = Org.path(ask.to, ask.from, agents);
      for (let i = 0; i + 1 < up.length; i++) out.set(lineKey(up[i], up[i + 1]), true);
      continue;
    }
    const way = Org.path(ask.from, ask.to, agents);
    for (let i = 0; i + 1 < way.length; i++) {
      const line = lineKey(way[i], way[i + 1]);
      out.set(line, ask.asking !== null || (out.get(line) ?? false));
    }
    // Between colleagues: up to the agent both answer to, and down the other side.
    const shared = way.length === 0 ? Org.shared(ask.from, ask.to, agents) : null;
    if (shared !== null) {
      const up = lineKey(shared, ask.asking === null ? ask.from : ask.to);
      const down = lineKey(shared, ask.asking === null ? ask.to : ask.from);
      out.set(up, true);
      out.set(down, out.get(down) ?? false);
    }
  }
  return out;
}

/** The box behind a sector's whole branch, in the board's own points; null while its head has no spot. */
function zone(head: Agent, b: Org.Board, agents: Agent[], m: BoardMetrics): Box | null {
  const top = b.spots.get(head.id);
  if (top === undefined) return null;
  const spots = [head, ...Org.below(head.id, agents)].map((a) => b.spots.get(a.id)).filter((s): s is Org.Spot => s !== undefined);
  const left = m.pad + (Math.min(...spots.map((s) => s.x)) - 0.5) * m.cellW + 3 * m.dp;
  const right = m.pad + (Math.max(...spots.map((s) => s.x)) + 0.5) * m.cellW - 3 * m.dp;
  const up = m.center(top).y - m.face / 2 - m.tag;
  const down = m.pad + Math.max(...spots.map((s) => s.y)) * m.cellH + m.nodeH + 4 * m.dp;
  return { left, top: up, right, bottom: down };
}

/** A sector on the board: its head, the box behind its branch, and its head's color as the box and the name take it. */
class Zone {
  constructor(
    readonly head: Agent,
    readonly box: Box,
    readonly soft: Color,
    readonly tint: Color,
    readonly text: Color,
  ) {}
}

/** The open requests between two sectors, each between two heads on the board. */
function crossings(open: readonly Ask[], b: Org.Board, agents: Agent[]): Ask[] {
  // From an entry point to a head right below it, the request travels the line already there, lit.
  return open.filter((ask) => {
    if (Org.way(ask.from, ask.to, agents) !== 'sector' || !b.spots.has(ask.from) || !b.spots.has(ask.to)) return false;
    const to = agents.find((a) => a.id === ask.to);
    const boss = to !== undefined ? Org.boss(to, agents) : null;
    return boss?.id !== ask.from;
  });
}

/** Whether `id`, let go over `target`, comes to answer to it (over me: to no one). */
function lands(id: string, target: string, agents: Agent[]): boolean {
  const a = agents.find((x) => x.id === id);
  if (a === undefined) return false;
  if (target === Org.me) return a.reportsTo !== null;
  return a.reportsTo !== target && Org.bosses(id, agents).some((x) => x.id === target);
}

/** A held face, as the phone says it: the long press that lifts it off the board. */
function longPressHaptic(): void {
  if (Platform.OS === 'android') void ExpoHaptics.performAndroidHapticsAsync(ExpoHaptics.AndroidHaptics.Long_Press).catch(() => {});
  else void ExpoHaptics.impactAsync(ExpoHaptics.ImpactFeedbackStyle.Medium).catch(() => {});
}

const standard = Easing.bezier(0.4, 0, 0.2, 1); // Compose's tween default (FastOutSlowIn)
const SLOP = 8; // Android's touch slop
const LONG_PRESS = 400; // Compose's long-press timeout
const DOUBLE_TAP = 300; // Compose's double-tap timeout

type Mode = 'idle' | 'pending' | 'transform' | 'carry';

function OrgBoard({
  b,
  target,
  style,
  pick,
  sector,
  move,
}: {
  b: Org.Board;
  target: string | null;
  style?: StyleProp<ViewStyle>;
  pick: (id: string) => void;
  sector: (id: string) => void;
  move: (id: string, boss: string | null) => void;
}) {
  const store = useStore();
  const haptics = rememberHaptics();
  const T = useTheme();
  const m = BOARD;
  // How the board is seen: zoomed and moved.
  const zoomV = useRef(new Animated.Value(1)).current;
  const panX = useRef(new Animated.Value(0)).current;
  const panY = useRef(new Animated.Value(0)).current;
  const view = useRef({ zoom: 1, pan: { x: 0, y: 0 } as P }).current;
  const [room, setRoom] = useState({ width: 0, height: 0 });
  const mine = useRef(false); // I zoomed or moved it: it stays as I left it
  const fitted = useRef(false);
  const gliding = useRef<Animated.CompositeAnimation | null>(null);
  // A face held and carried to whoever it will answer to.
  const [carried, setCarried] = useState<string | null>(null);
  const [carriedAt, setCarriedAt] = useState<P>({ x: 0, y: 0 });
  const [over, setOver] = useState<string | null>(null);
  const letGo = useRef(0); // when a carried face was last let go: that lift of the finger is no tap
  const viewport = useRef<ComponentRef<typeof View>>(null);
  const origin = useRef<P>({ x: 0, y: 0 }); // the viewport's corner on the page, for the fingers
  const pills = useRef(new Map<string, number>()).current; // each sector name's width, for a tap on it

  const agents = store.agents;
  const admin = store.isAdmin;
  const size = m.size(b);

  useEffect(() => {
    const z = zoomV.addListener(({ value }) => { view.zoom = value; });
    const x = panX.addListener(({ value }) => { view.pan = { x: value, y: view.pan.y }; });
    const y = panY.addListener(({ value }) => { view.pan = { x: view.pan.x, y: value }; });
    return () => { zoomV.removeListener(z); panX.removeListener(x); panY.removeListener(y); };
  }, [zoomV, panX, panY, view]);

  const set = (z: number, p: P) => {
    view.zoom = z;
    view.pan = p;
    zoomV.setValue(z);
    panX.setValue(p.x);
    panY.setValue(p.y);
  };

  const stopGlide = () => {
    gliding.current?.stop();
    gliding.current = null;
  };

  /** The zoom and the place it's seen from, taken there smoothly (or at once). */
  const glide = (toZoom: number, toPan: P = view.pan, animated = true) => {
    stopGlide();
    if (!animated) { set(toZoom, toPan); return; }
    const go = (v: Animated.Value, to: number) => Animated.timing(v, { toValue: to, duration: 320, easing: standard, useNativeDriver: false });
    const anim = Animated.parallel([go(zoomV, toZoom), go(panX, toPan.x), go(panY, toPan.y)]);
    gliding.current = anim;
    anim.start(() => { if (gliding.current === anim) gliding.current = null; });
  };

  /** Everything in sight, never larger than life. */
  const fit = (animated = true) => {
    if (room.width <= 0) return;
    // The bottom of the board holds the zoom and a word on how to rearrange: the faces stay clear of it.
    const z = Math.max(0.1, Math.min(1, room.width / size.width, (room.height - m.foot) / size.height));
    glide(z, { x: 0, y: -m.foot / 2 }, animated);
    mine.current = false;
  };

  useEffect(() => {
    if (room.width <= 0) return;
    if (!fitted.current || !mine.current) fit(fitted.current);
    fitted.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.width, room.height, b.width, b.rows]);

  const lit = flows(store.openAsks, agents);
  const zones = Org.heads(agents)
    .map((h) => {
      const box = zone(h, b, agents, m);
      return box === null ? null : new Zone(h, box, T.agentSoft(h.color, h.customColor), T.agent(h.color, h.customColor), T.agentText(h.color, h.customColor));
    })
    .filter((z): z is Zone => z !== null);
  const across = crossings(store.openAsks, b, agents);
  const running = lit.size > 0 || across.length > 0;
  // Where the carried one may land.
  const targets = useMemo(
    () => (carried !== null ? new Set([...b.spots.keys()].filter((id) => id !== carried && lands(carried, id, agents))) : new Set<string>()),
    [carried, agents, b],
  );

  // What the fingers read now (the responder is made once).
  const latest = useRef({ b, agents, admin, room, size, carried, pick, sector, move, fit, team: store.team, zones });
  latest.current = { b, agents, admin, room, size, carried, pick, sector, move, fit, team: store.team, zones };

  // The fingers on the board: a tap on a face or a sector's name, two taps on the board to see it
  // all, one finger moving it, two zooming it, and (an admin's) a face held, then carried.
  const responder = useRef<ReturnType<typeof PanResponder.create> | null>(null);
  if (responder.current === null) {
    const g = {
      mode: 'idle' as Mode,
      start: { x: 0, y: 0 } as P,
      point: { x: 0, y: 0 } as P,
      last: { x: 0, y: 0 } as P,
      spread: 0,
      count: 0,
      node: null as string | null,
      pill: null as string | null,
      timer: null as ReturnType<typeof setTimeout> | null,
      carry: null as string | null,
      over: null as string | null,
      tap: 0,
    };
    const clearTimer = () => {
      if (g.timer !== null) clearTimeout(g.timer);
      g.timer = null;
    };
    const pointsOf = (e: GestureResponderEvent): P[] => {
      const ts = e.nativeEvent.touches;
      const list = ts.length > 0 ? ts : [e.nativeEvent];
      return list.map((p) => ({ x: p.pageX - origin.current.x, y: p.pageY - origin.current.y }));
    };
    const centroid = (ps: P[]): P => ({ x: ps.reduce((s, p) => s + p.x, 0) / ps.length, y: ps.reduce((s, p) => s + p.y, 0) / ps.length });
    const spreadOf = (ps: P[]): number => {
      if (ps.length < 2) return 0;
      const c = centroid(ps);
      return ps.reduce((s, p) => s + Math.hypot(p.x - c.x, p.y - c.y), 0) / ps.length;
    };
    /** A point of the viewport, on the board (its own points, before the zoom and the move). */
    const toBoard = (p: P): P => {
      const { room: r, size: s } = latest.current;
      return { x: (p.x - r.width / 2 - view.pan.x) / view.zoom + s.width / 2, y: (p.y - r.height / 2 - view.pan.y) / view.zoom + s.height / 2 };
    };
    const nodeAt = (bp: P): string | null => {
      const { team, b: board } = latest.current;
      for (let i = team.length - 1; i >= 0; i--) {
        const s = board.spots.get(team[i].id);
        if (s === undefined) continue;
        const c = m.corner(m.center(s));
        if (bp.x >= c.x && bp.x <= c.x + m.nodeW && bp.y >= c.y && bp.y <= c.y + m.nodeH) return team[i].id;
      }
      return null;
    };
    const pillAt = (bp: P): string | null => {
      for (const z of latest.current.zones) {
        const w = pills.get(z.head.id) ?? 0;
        const cx = (z.box.left + z.box.right) / 2;
        const top = z.box.top - 10.5 * m.dp;
        if (Math.abs(bp.x - cx) <= w / 2 && bp.y >= top && bp.y <= top + 21) return z.head.id;
      }
      return null;
    };
    const transform = (c: P, by: P, zoomBy: number) => {
      stopGlide();
      // The point between the fingers stays under them.
      const r0 = latest.current.room;
      const z = Math.min(2.2, Math.max(0.35, view.zoom * zoomBy));
      const r = z / view.zoom;
      const d = { x: c.x - r0.width / 2, y: c.y - r0.height / 2 };
      set(z, { x: d.x * (1 - r) + view.pan.x * r + by.x, y: d.y * (1 - r) + view.pan.y * r + by.y });
      mine.current = true;
    };
    // Held for a moment, a face comes off the board and goes wherever the finger does.
    const startCarry = (id: string, p: P) => {
      stopGlide();
      longPressHaptic();
      g.mode = 'carry';
      g.carry = id;
      g.over = null;
      setCarriedAt(toBoard(p));
      setCarried(id);
    };
    const dragCarry = (p: P) => {
      const id = g.carry;
      if (id === null) return;
      const at = toBoard(p);
      setCarriedAt(at);
      const { b: board, agents: everyone } = latest.current;
      let near: string | null = null;
      let best = Infinity;
      for (const [k, s] of board.spots) {
        if (k === id) continue;
        const c = m.center(s);
        const d = Math.hypot(c.x - at.x, c.y - at.y);
        if (d < best) { best = d; near = k; }
      }
      const hit = near !== null && best < m.reach && lands(id, near, everyone) ? near : null;
      if (hit !== g.over) {
        if (hit !== null) haptics.selection();
        g.over = hit;
        setOver(hit);
      }
    };
    const dropCarry = (cancelled: boolean) => {
      const to = g.over;
      const id = g.carry;
      g.carry = null;
      g.over = null;
      setCarried(null);
      setOver(null);
      letGo.current = Date.now();
      if (!cancelled && to !== null && id !== null) latest.current.move(id, to === Org.me ? null : to);
    };
    const end = (cancelled: boolean) => {
      clearTimer();
      const mode = g.mode;
      g.mode = 'idle';
      if (mode === 'carry') { dropCarry(cancelled); return; }
      if (mode !== 'pending' || cancelled) return;
      const now = Date.now();
      if (g.node !== null) {
        g.tap = 0;
        if (latest.current.carried === null && now - letGo.current > 300) latest.current.pick(g.node);
        return;
      }
      if (g.pill !== null) {
        g.tap = 0;
        latest.current.sector(g.pill);
        return;
      }
      // Two taps on the board: everything in sight.
      if (g.tap > 0 && now - g.tap < DOUBLE_TAP) {
        g.tap = 0;
        latest.current.fit();
      } else {
        g.tap = now;
      }
    };
    responder.current = PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => g.mode !== 'carry' && g.mode !== 'transform',
      onPanResponderGrant: (e) => {
        viewport.current?.measure((_x: number, _y: number, _w: number, _h: number, px: number, py: number) => { origin.current = { x: px, y: py }; });
        const ps = pointsOf(e);
        const p = ps[0];
        g.mode = ps.length >= 2 ? 'transform' : 'pending';
        g.start = p;
        g.point = p;
        g.count = ps.length;
        g.last = centroid(ps);
        g.spread = spreadOf(ps);
        const bp = toBoard(p);
        g.node = nodeAt(bp);
        g.pill = g.node === null ? pillAt(bp) : null;
        clearTimer();
        if (latest.current.admin && g.node !== null && g.mode === 'pending') {
          const id = g.node;
          g.timer = setTimeout(() => {
            g.timer = null;
            if (g.mode === 'pending' && g.count === 1) startCarry(id, g.point);
          }, LONG_PRESS);
        }
      },
      onPanResponderMove: (e) => {
        const ps = pointsOf(e);
        const c = centroid(ps);
        g.point = ps[0];
        if (g.mode === 'carry') { dragCarry(ps[0]); return; }
        if (ps.length !== g.count) {
          // A finger more or fewer: go on from where they are now.
          g.count = ps.length;
          g.last = c;
          g.spread = spreadOf(ps);
          if (ps.length >= 2 && g.mode === 'pending') { clearTimer(); g.mode = 'transform'; }
          return;
        }
        if (g.mode === 'pending') {
          if (Math.hypot(ps[0].x - g.start.x, ps[0].y - g.start.y) <= SLOP) return;
          clearTimer();
          g.mode = 'transform';
          g.last = c;
          g.spread = spreadOf(ps);
          return;
        }
        if (g.mode === 'transform') {
          const s = spreadOf(ps);
          const zoomBy = ps.length >= 2 && g.spread > 0 ? s / g.spread : 1;
          transform(c, { x: c.x - g.last.x, y: c.y - g.last.y }, zoomBy);
          g.last = c;
          g.spread = s;
        }
      },
      onPanResponderRelease: () => end(false),
      onPanResponderTerminate: () => end(true),
    });
  }

  const onRoom = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width !== room.width || height !== room.height) setRoom({ width, height });
    viewport.current?.measure((_x: number, _y: number, _w: number, _h: number, px: number, py: number) => { origin.current = { x: px, y: py }; });
  };

  const me = b.spots.get(Org.me);
  return (
    <View style={style}>
      <View ref={viewport} collapsable={false} onLayout={onRoom} style={{ flex: 1, overflow: 'hidden' }} {...responder.current.panHandlers}>
        <Animated.View
          style={{
            position: 'absolute',
            left: (room.width - size.width) / 2,
            top: (room.height - size.height) / 2,
            width: size.width,
            height: size.height,
            transform: [{ translateX: panX }, { translateY: panY }, { scale: zoomV }],
          }}
        >
          <BoardCanvas b={b} m={m} size={size} zones={zones} crossings={across} flows={lit} running={running} track={T.track} warn={T.warn} action={T.action} />

          {/* A sector's name, on the edge of its box over its head: the line from above runs into it. */}
          {zones.map((z) => {
            const h = z.head;
            const name = Sector.name(h);
            const wide = Math.max(z.box.right - z.box.left - 8 * m.dp, 60 * m.dp);
            const cx = (z.box.left + z.box.right) / 2;
            return (
              <View
                key={h.id}
                style={{ position: 'absolute', left: Math.round(cx - wide / 2), top: Math.round(z.box.top - 10.5 * m.dp), width: wide, height: 21, opacity: carried === null ? 1 : 0.4, alignItems: 'center', justifyContent: 'center' }}
              >
                <View
                  onLayout={(e: LayoutChangeEvent) => { pills.set(h.id, e.nativeEvent.layout.width); }}
                  accessible
                  accessibilityRole="button"
                  accessibilityLabel={name}
                  accessibilityHint={t('Ver o setor')}
                  accessibilityActions={[{ name: 'activate' }]}
                  onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === 'activate') sector(h.id); }}
                  style={{ height: 21, maxWidth: wide, borderRadius: 10.5, backgroundColor: z.soft, borderWidth: 1, borderColor: alpha(z.tint, 0.45), paddingHorizontal: 8 /* 9 less the border */, alignItems: 'center', justifyContent: 'center' }}
                >
                  <Text numberOfLines={1} ellipsizeMode="tail" style={[body(11, 'extrabold'), { color: z.text }]}>{name}</Text>
                </View>
              </View>
            );
          })}
          {me !== undefined ? (() => {
            const goes = targets.has(Org.me);
            const c = m.corner(m.center(me));
            return (
              <View style={{ position: 'absolute', left: c.x, top: c.y, opacity: carried !== null && !goes ? 0.4 : 1 }}>
                <MeNode over={over === Org.me} goes={goes} />
              </View>
            );
          })() : null}
          {store.team.map((a) => {
            const s = b.spots.get(a.id);
            if (s === undefined) return null;
            const held = carried === a.id;
            const goes = targets.has(a.id);
            const c = m.corner(held ? carriedAt : m.center(s));
            return (
              <NodeSlot key={a.id} held={held} at={c} dim={carried !== null && !held && !goes} activate={() => pick(a.id)}>
                <AgentNode a={a} held={held} over={over === a.id} goes={goes} asked={target === a.id && carried === null} />
              </NodeSlot>
            );
          })}
        </Animated.View>
      </View>
      {admin && b.spots.size > 2 ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: 16, bottom: 14, maxWidth: 190 }}>
          <Text style={[body(11, carried === null ? 'normal' : 'semibold'), { color: carried === null ? T.text3 : T.actionText }]}>
            {carried === null ? t('Segure um agente e leve até outro pra mudar a quem ele responde') : t('Solte sobre quem ele vai responder (em você: ninguém)')}
          </Text>
        </View>
      ) : null}
      <BoardTools
        zoom={zoomV}
        initial={view.zoom}
        smaller={() => { glide(Math.max(view.zoom / 1.25, 0.35)); mine.current = true; }}
        larger={() => { glide(Math.min(view.zoom * 1.25, 2.2)); mine.current = true; }}
        all={() => fit()}
        style={{ position: 'absolute', right: 12, bottom: 12 }}
      />
    </View>
  );
}

/** The drawing under the faces: the sectors' boxes, the requests between sectors, the lines (lit while work travels them). */
function BoardCanvas({
  b,
  m,
  size,
  zones,
  crossings: across,
  flows: lit,
  running,
  track,
  warn,
  action,
}: {
  b: Org.Board;
  m: BoardMetrics;
  size: { width: number; height: number };
  zones: readonly Zone[];
  crossings: readonly Ask[];
  flows: Map<string, boolean>;
  running: boolean;
  track: Color;
  warn: Color;
  action: Color;
}) {
  // The seconds the lit lines run on; still while nothing travels.
  const [time, setTime] = useState(0);
  useEffect(() => {
    if (!running) return;
    let frame = 0;
    let t0: number | null = null;
    const step = (now: number) => {
      if (t0 === null) t0 = now;
      setTime((now - t0) / 1000);
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [running]);

  const t = time;
  const parts: ReactNode[] = [];
  // Each sector, tinted behind its branch in its head's color.
  for (const z of zones) {
    const r = z.box;
    parts.push(<Rect key={`zf${z.head.id}`} x={r.left} y={r.top} width={r.right - r.left} height={r.bottom - r.top} rx={22 * m.dp} ry={22 * m.dp} fill={alpha(z.soft, 0.6)} />);
    parts.push(<Rect key={`zs${z.head.id}`} x={r.left} y={r.top} width={r.right - r.left} height={r.bottom - r.top} rx={22 * m.dp} ry={22 * m.dp} fill="none" stroke={alpha(z.tint, 0.3)} strokeWidth={1 * m.dp} />);
  }
  // A request between sectors: a dashed arc from one head to the other, over their names.
  for (const ask of across) {
    const from = b.spots.get(ask.from);
    const to = b.spots.get(ask.to);
    if (from === undefined || to === undefined) continue;
    const a = m.center(from);
    const z = m.center(to);
    const right = z.x >= a.x ? 1 : -1;
    const start = { x: a.x + right * (m.face / 2 + 5 * m.dp), y: a.y - 6 * m.dp };
    const end = { x: z.x - right * (m.face / 2 + 5 * m.dp), y: z.y - 6 * m.dp };
    const c = { x: (start.x + end.x) / 2, y: Math.min(start.y, end.y) - 58 * m.dp };
    const up = ask.asking !== null;
    const tint = up ? warn : action;
    parts.push(
      <Path
        key={`x${ask.id}`}
        d={`M${start.x},${start.y}Q${c.x},${c.y} ${end.x},${end.y}`}
        fill="none"
        stroke={tint}
        strokeWidth={2.5 * m.dp}
        strokeLinecap="round"
        strokeDasharray={`${6 * m.dp} ${7 * m.dp}`}
        strokeDashoffset={t * (up ? 11 : -11) * m.dp}
      />,
    );
    let u = (t / 1.5) % 1;
    if (up) u = 1 - u;
    const v = 1 - u;
    parts.push(
      <Circle key={`xd${ask.id}`} r={5 * m.dp} fill={tint} cx={v * v * start.x + 2 * v * u * c.x + u * u * end.x} cy={v * v * start.y + 2 * v * u * c.y + u * u * end.y} />,
    );
  }
  for (const line of b.lines) {
    const from = b.spots.get(line.from);
    const to = b.spots.get(line.to);
    if (from === undefined || to === undefined) continue;
    const a = m.center(from);
    const z = m.center(to);
    const start = { x: a.x, y: a.y + m.nodeH - m.face / 2 - 2 * m.dp };
    const end = { x: z.x, y: z.y - m.face / 2 - 7 * m.dp };
    const bend = Math.max(14 * m.dp, (end.y - start.y) / 2);
    const c1 = { x: start.x, y: start.y + bend };
    const c2 = { x: end.x, y: end.y - bend };
    const d = `M${start.x},${start.y}C${c1.x},${c1.y} ${c2.x},${c2.y} ${end.x},${end.y}`;
    const key = `${line.from}>${line.to}`;
    const up = lit.get(lineKey(line.from, line.to));
    if (up !== undefined) {
      const tint = up ? warn : action;
      parts.push(
        <Path
          key={`l${key}`}
          d={d}
          fill="none"
          stroke={tint}
          strokeWidth={2.5 * m.dp}
          strokeLinecap="round"
          strokeDasharray={`${2 * m.dp} ${8 * m.dp}`}
          strokeDashoffset={t * (up ? 11 : -11) * m.dp}
        />,
      );
      // A dot running the way the work goes.
      let u = (t / 1.5) % 1;
      if (up) u = 1 - u;
      const v = 1 - u;
      const x = v * v * v * start.x + 3 * v * v * u * c1.x + 3 * v * u * u * c2.x + u * u * u * end.x;
      const y = v * v * v * start.y + 3 * v * v * u * c1.y + 3 * v * u * u * c2.y + u * u * u * end.y;
      parts.push(<Circle key={`ld${key}`} r={5 * m.dp} fill={tint} cx={x} cy={y} />);
    } else {
      parts.push(
        <Path
          key={`l${key}`}
          d={d}
          fill="none"
          stroke={track}
          strokeWidth={2 * m.dp}
          strokeLinecap="round"
          strokeDasharray={line.from === Org.me ? `${1 * m.dp} ${6 * m.dp}` : undefined}
        />,
      );
    }
  }
  return (
    <Svg pointerEvents="none" width={size.width} height={size.height} style={{ position: 'absolute', left: 0, top: 0 }}>
      {parts}
    </Svg>
  );
}

/** An agent's place on the board: where it sits (or where the finger carries it), grown while held. */
function NodeSlot({ held, at, dim, activate, children }: { held: boolean; at: P; dim: boolean; activate: () => void; children?: ReactNode }) {
  const grow = useRef(new Animated.Value(held ? 1.14 : 1)).current;
  useEffect(() => {
    const a = Animated.spring(grow, { toValue: held ? 1.14 : 1, stiffness: 1500, damping: 2 * Math.sqrt(1500), mass: 1, useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [held, grow]);
  return (
    <Animated.View
      accessible
      accessibilityRole="button"
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === 'activate') activate(); }}
      style={{ position: 'absolute', left: at.x, top: at.y, width: NodeWidth, height: NodeHeight, zIndex: held ? 2 : 1, opacity: dim ? 0.4 : 1, transform: [{ scale: grow }] }}
    >
      {children}
    </Animated.View>
  );
}

/** A dashed outline around a face: this is where the carried one may land. */
function Outlined({ color, corner, out, dashed, width = 2, size }: { color: Color; corner: number; out: number; dashed: boolean; width?: number; size: { width: number; height: number } }) {
  const w = size.width + out * 2;
  const h = size.height + out * 2;
  return (
    <Svg pointerEvents="none" width={w + width} height={h + width} style={{ position: 'absolute', left: -out - width / 2, top: -out - width / 2 }}>
      <Rect
        x={width / 2}
        y={width / 2}
        width={w}
        height={h}
        rx={Math.min(corner, w / 2, h / 2)}
        ry={Math.min(corner, w / 2, h / 2)}
        fill="none"
        stroke={color}
        strokeWidth={width}
        strokeDasharray={dashed ? '5 4' : undefined}
      />
    </Svg>
  );
}

const FACE = { width: FaceSize, height: FaceSize };

/** Me, on top of everyone: my initials, my name. Letting an agent go here: it answers to no one. */
function MeNode({ over, goes }: { over: boolean; goes: boolean }) {
  const store = useStore();
  const T = useTheme();
  const given = store.me?.name ?? store.settings.workspaceName;
  const name = given.trim().length === 0 ? t('Você') : given;
  const initials = name.split(' ').filter((w) => w.length > 0).slice(0, 2).map((w) => w[0] ?? '').join('').toUpperCase();
  return (
    <View accessible style={{ width: NodeWidth, height: NodeHeight, alignItems: 'center', gap: 5 }}>
      <View style={{ width: FaceSize, height: FaceSize }}>
        {goes ? <Outlined color={T.action} corner={FaceSize} out={6} dashed size={FACE} /> : null}
        <View style={{ width: FaceSize, height: FaceSize, borderRadius: FaceSize / 2, backgroundColor: over ? T.action : T.ink, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={[display(19, 'extrabold'), { color: over ? T.onAction : T.onInk }]}>{initials}</Text>
        </View>
      </View>
      <Text numberOfLines={1} ellipsizeMode="tail" style={[display(14, 'black'), { color: T.text }]}>{name}</Text>
    </View>
  );
}

/** An agent on the board: its face, its name, a word on what it's up to. */
function AgentNode({ a, held, over, goes, asked }: { a: Agent; held: boolean; over: boolean; goes: boolean; asked: boolean }) {
  const store = useStore();
  const T = useTheme();
  const state = orgState(a, store, T);
  const entry = Org.entries(store.agents).some((x) => x.id === a.id); // said under its name while it is idle
  const lift = useRef(new Animated.Value(held ? 12 : 0)).current;
  useEffect(() => {
    const s = Animated.spring(lift, { toValue: held ? 12 : 0, stiffness: 1500, damping: 2 * Math.sqrt(1500), mass: 1, useNativeDriver: false });
    s.start();
    return () => s.stop();
  }, [held, lift]);
  const soft = T.accentSoft;
  return (
    <View style={{ width: NodeWidth, height: NodeHeight, alignItems: 'center', gap: 5 }}>
      <View style={{ width: FaceSize, height: FaceSize }}>
        {over ? <View pointerEvents="none" style={{ position: 'absolute', left: -9, top: -9, width: FaceSize + 18, height: FaceSize + 18, borderRadius: 22, backgroundColor: soft }} /> : null}
        {goes ? <Outlined color={T.action} corner={22} out={7} dashed size={FACE} /> : null}
        {asked ? <Outlined color={T.ink} corner={20} out={5} dashed={false} size={FACE} /> : null}
        <Animated.View
          style={{
            width: FaceSize,
            height: FaceSize,
            borderRadius: FaceSize * 0.3,
            backgroundColor: held ? T.panel : 'transparent',
            elevation: lift,
            shadowColor: SHADOW,
            shadowOpacity: lift.interpolate({ inputRange: [0, 12], outputRange: [0, 0.3] }),
            shadowRadius: lift.interpolate({ inputRange: [0, 12], outputRange: [0, 6] }),
            shadowOffset: { width: 0, height: 4 },
          }}
        >
          <AgentFace agent={a} size={FaceSize} working={state.working && !held} />
        </Animated.View>
      </View>
      <Text numberOfLines={1} ellipsizeMode="tail" style={[display(14, 'black'), { color: T.text }]}>{a.name}</Text>
      <Text numberOfLines={1} ellipsizeMode="tail" style={[body(10, state.live ? 'semibold' : 'normal'), { color: state.live ? state.tint : T.text3 }]}>
        {entry && !state.live ? t('porta de entrada') : state.brief}
      </Text>
    </View>
  );
}

/** Closer, farther, everything in sight. */
function BoardTools({
  zoom,
  initial,
  smaller,
  larger,
  all,
  style,
}: {
  zoom: Animated.Value;
  initial: number;
  smaller: () => void;
  larger: () => void;
  all: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const T = useTheme();
  const [percent, setPercent] = useState(Math.round(initial * 100));
  useEffect(() => {
    const id = zoom.addListener(({ value }) => setPercent(Math.round(value * 100)));
    return () => zoom.removeListener(id);
  }, [zoom]);
  return (
    <View style={[{ backgroundColor: T.panel, borderRadius: 999, borderWidth: 1, borderColor: T.border, paddingHorizontal: 3 /* 4 less the border */, flexDirection: 'row', alignItems: 'center', gap: 2 }, style]}>
      <ToolButton icon={Icons.Remove} label={t('Diminuir o zoom')} onClick={smaller} />
      <Text style={[body(12, 'bold'), { color: T.text2, textAlign: 'center', minWidth: 40 }]}>{`${percent}%`}</Text>
      <ToolButton icon={Icons.Add} label={t('Aumentar o zoom')} onClick={larger} />
      <ToolButton icon={Icons.ZoomOutMap} label={t('Ver tudo')} onClick={all} />
    </View>
  );
}

function ToolButton({ icon, label, onClick }: { icon: IconName; label: string; onClick: () => void }) {
  const T = useTheme();
  return (
    <Pressable
      onPress={onClick}
      accessibilityRole="button"
      accessibilityLabel={label}
      android_ripple={{ color: alpha(T.text, 0.12) }}
      style={{ width: 34, height: 34, borderRadius: 17, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}
    >
      <Icon name={icon} size={17} color={T.text2} />
    </Pressable>
  );
}

// MARK: what is under way

function NowChips({ open, style }: { open: readonly Ask[]; style?: StyleProp<ViewStyle> }) {
  const store = useStore();
  const T = useTheme();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={[{ alignSelf: 'stretch', flexGrow: 0 }, style]}
      contentContainerStyle={{ paddingHorizontal: 20, alignItems: 'center', gap: 8 }}
    >
      <Text style={[body(13, 'bold'), { color: T.text3 }]}>{t('Agora')}</Text>
      {open.map((ask) => {
        const way = Org.way(ask.from, ask.to, store.agents);
        const to = store.agent(ask.to);
        return (
          <Pressable
            key={ask.id}
            onPress={() => store.open(ask)}
            accessibilityRole="button"
            android_ripple={{ color: alpha(T.text, 0.12) }}
            style={{ height: 38, borderRadius: 19, overflow: 'hidden', backgroundColor: T.panel, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', gap: 6 }}
          >
            <View style={{ width: 7, height: 7, borderRadius: 3.5, backgroundColor: ask.asking === null ? T.good : T.warn }} />
            <AgentFace agent={store.agent(ask.from)} size={20} />
            <Icon name={Icons.AutoMirrored.Rounded.ArrowForward} size={12} color={T.text3} />
            <AgentFace agent={to} size={20} />
            {way === 'sector' && to !== null ? (
              <Text numberOfLines={1} style={[body(12, 'extrabold'), { color: T.actionText }]}>{Sector.name(to)}</Text>
            ) : way === 'up' ? (
              <Text numberOfLines={1} style={[body(12), { color: T.text3 }]}>{t('(chefe)')}</Text>
            ) : null}
            <Text numberOfLines={1} style={[body(13, 'semibold'), { color: T.text }]}>{snip(ask.text, 34)}</Text>
            <Text numberOfLines={1} style={[body(12), { color: T.text3 }]}>{ask.asking === null ? When.ago(ask.createdAt) : t('pergunta esperando')}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

// MARK: no line yet

function StartCard({ style, pick }: { style?: StyleProp<ViewStyle>; pick: (a: Agent) => void }) {
  const store = useStore();
  const T = useTheme();
  const agents = store.team;
  return (
    <View style={[{ alignSelf: 'stretch', backgroundColor: T.panel, borderRadius: 26, padding: 18, gap: 10 }, style]}>
      <Text style={[display(21, 'black'), { color: T.text }]}>{t('Fale com um só. Ele divide o trabalho.')}</Text>
      <Text style={[body(14), { color: T.text2 }]}>
        {t('Escolha quem fica no topo. Você pede a ele, ele passa a parte de cada um, junta as respostas e te devolve pronto.')}
      </Text>
      {!store.isAdmin ? (
        <Text style={[body(13), { color: T.text3 }]}>{t('Só um admin monta o organograma.')}</Text>
      ) : agents.length > 1 ? (
        <>
          <Text style={[body(13, 'bold'), { color: T.text, paddingTop: 2 }]}>{t('Quem fica no topo?')}</Text>
          <Flow spacing={8}>
            {agents.map((a) => (
              <Pressable
                key={a.id}
                onPress={() => pick(a)}
                accessibilityRole="button"
                accessibilityHint={t('Os outros passam a responder a %@', a.name)}
                android_ripple={{ color: alpha(T.text, 0.12) }}
                style={{ height: 40, borderRadius: 20, overflow: 'hidden', backgroundColor: T.chip, paddingLeft: 7, paddingRight: 13, flexDirection: 'row', alignItems: 'center', gap: 8 }}
              >
                <AgentFace agent={a} size={24} />
                <Text style={[body(14, 'bold'), { color: T.text }]}>{a.name}</Text>
              </Pressable>
            ))}
          </Flow>
        </>
      ) : null}
    </View>
  );
}

// MARK: asking, changing, taking back

function AskBar({
  a,
  text,
  onText,
  typing,
  onTyping,
  field,
  canSend,
  send,
}: {
  a: Agent;
  text: string;
  onText: (v: string) => void;
  typing: boolean;
  onTyping: (v: boolean) => void;
  field: RefObject<ComponentRef<typeof TextInput> | null>;
  canSend: boolean;
  send: () => void;
}) {
  const store = useStore();
  const T = useTheme();
  const label = t('Enviar na conversa com %@', a.name);
  return (
    <View style={{ alignSelf: 'stretch', backgroundColor: T.bg, paddingHorizontal: 16, paddingVertical: 8 }}>
      <View
        style={{
          alignSelf: 'stretch',
          backgroundColor: T.panel,
          borderRadius: 24,
          borderWidth: typing ? 1.5 : 1,
          borderColor: typing ? T.ink : T.border,
          // Compose's border takes no room; an RN one does: the padding gives it back, so typing
          // (a thicker border) doesn't move what's inside.
          paddingLeft: 10 - (typing ? 1.5 : 1),
          paddingRight: 8 - (typing ? 1.5 : 1),
          paddingTop: 8 - (typing ? 1.5 : 1),
          paddingBottom: 8 - (typing ? 1.5 : 1),
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
        }}
      >
        <AgentFace agent={a} size={30} working={store.isWorking(a.id)} />
        <Field
          value={text}
          onValueChange={onText}
          maxLines={4}
          textStyle={body(16)}
          capitalization="sentences"
          inputRef={field}
          onFocusChange={onTyping}
          placeholder={t('Pedir algo a %@…', a.name)}
          style={{ flex: 1 }}
        />
        <Pressable
          onPress={send}
          disabled={!canSend}
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ disabled: !canSend }}
          android_ripple={{ color: alpha(WHITE, 0.2) }}
          style={{ width: 34, height: 34, borderRadius: 17, overflow: 'hidden', backgroundColor: canSend ? T.action : T.track, alignItems: 'center', justifyContent: 'center' }}
        >
          <Icon name={Icons.ArrowUpward} size={18} color={canSend ? T.onAction : WHITE} />
        </Pressable>
      </View>
    </View>
  );
}

function UndoBanner({ text, takeBack }: { text: string; takeBack: () => void }) {
  const T = useTheme();
  return (
    <View style={{ paddingTop: 6, paddingHorizontal: 20, maxWidth: '100%' }}>
      <View style={{ backgroundColor: T.ink, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Text numberOfLines={2} ellipsizeMode="tail" style={[body(13, 'semibold'), { color: T.onInk, flexShrink: 1 }]}>{text}</Text>
        <Pressable onPress={takeBack} accessibilityRole="button">
          <Text style={[body(13, 'extrabold'), { color: T.onInk, textDecorationLine: 'underline' }]}>{t('Desfazer')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

/**
 * One line of what an agent is up to: waiting on an answer, what it is doing this second, what it
 * has to do, what it asked for, or where its work arrives.
 */
export class OrgState {
  constructor(
    readonly line: string,
    readonly brief: string, // the same in a word or two, for under a face on the board
    readonly tint: Color,
    readonly live: boolean,
    readonly working: boolean,
  ) {}
}

/** Kotlin's `orgState(a, store)`; the colors come from the theme the caller draws with (`useTheme()`). */
export function orgState(a: Agent, store: Store, T: Palette): OrgState {
  const open = store.openAsks;
  const doing = open.filter((x) => x.to === a.id);
  const asked = open.filter((x) => x.from === a.id).length;
  const run = activeRun(store, a.id);
  const boss = Org.boss(a, store.agents)?.name ?? null;
  const working = run !== null;
  if (doing.some((x) => x.asking !== null)) {
    return new OrgState(boss !== null ? t('esperando %@', boss) : t('esperando resposta'), t('esperando'), T.warn, true, working);
  }
  if (run !== null) {
    let step = null as (typeof run.steps)[number] | null;
    for (let i = run.steps.length - 1; i >= 0; i--) if (run.steps[i].status === 'running') { step = run.steps[i]; break; }
    if (step === null) step = run.steps[run.steps.length - 1] ?? null;
    const said = step !== null ? [step.label, step.detail].filter((x): x is string => x !== null && x.length > 0).join(': ') : '';
    return new OrgState(said.length === 0 ? t('trabalhando agora') : snip(said, 44), step !== null ? snip(step.label, 14) : t('trabalhando'), T.actionText, true, true);
  }
  if (doing.length > 0) return new OrgState(snip(doing[0].text, 44), t('tem um pedido'), T.actionText, true, false);
  if (asked > 0) {
    return new OrgState(
      asked === 1 ? t('1 pedido com o time') : t('%lld pedidos com o time', asked),
      asked === 1 ? t('1 pedido') : t('%lld pedidos', asked),
      T.actionText,
      true,
      false,
    );
  }
  const channels = store.conversations.filter((c) => c.isChannel && c.members.includes(a.id));
  const first = channels[0];
  return new OrgState(
    first !== undefined ? `#${first.name}` + (channels.length > 1 ? ` +${channels.length - 1}` : '') : t('disponível'),
    first !== undefined ? snip(`#${first.name}`, 13) : t('disponível'),
    T.track,
    false,
    false,
  );
}

/** A text in one line, cut where it gets long. */
export function snip(text: string, max: number): string {
  const one = text.replace(/\s+/g, ' ').trim();
  return one.length > max ? one.slice(0, max - 1) + '…' : one;
}

function Divider() {
  const T = useTheme();
  return <View style={{ alignSelf: 'stretch', height: 1, backgroundColor: T.border }} />;
}

/** What there is to know and change about one agent of the tree. */
function OrgSheet({ agentId, change, ask, onDismiss }: { agentId: string; change: (boss: string | null) => void; ask: () => void; onDismiss: () => void }) {
  const store = useStore();
  const T = useTheme();
  const [menu, setMenu] = useState(false);
  const a = store.agent(agentId);
  const missing = a === null;
  useEffect(() => {
    if (missing) onDismiss();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missing]);
  if (a === null) return null;
  const state = orgState(a, store, T);
  const below = Org.direct(a.id, store.agents);
  const reach = Org.below(a.id, store.agents).length;
  const channels = store.conversations.filter((c) => c.isChannel && c.members.includes(a.id));
  const open = store.openAsks.filter((x) => x.to === a.id || x.from === a.id);
  const boss = store.agent(a.reportsTo)?.name ?? t('Ninguém');
  const set = (on: boolean) => {
    store.launch(async () => {
      try {
        await store.setEntry(a, on);
      } catch (e) {
        if (e instanceof Refusal) store.problem = e.why;
        else throw e;
      }
    });
  };
  return (
    <Sheet onDismiss={onDismiss} cancel={t('Fechar')}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 18 }} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <AgentFace agent={a} size={60} working={state.working} />
          <View style={{ gap: 2, flexShrink: 1 }}>
            <Text style={[display(26, 'black'), { color: T.text }]}>{a.name}</Text>
            <Text style={[body(14, 'semibold'), { color: T.agentText(a.color, a.customColor) }]}>{a.role.length === 0 ? `@${a.handle}` : a.role}</Text>
          </View>
        </View>
        {state.live ? (
          <View style={{ alignSelf: 'stretch', backgroundColor: T.accentSoft, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ width: 7, height: 7, borderRadius: 3.5, backgroundColor: state.tint }} />
            <Text numberOfLines={2} ellipsizeMode="tail" style={[body(14, 'semibold'), { color: state.tint, flexShrink: 1 }]}>{state.line}</Text>
          </View>
        ) : null}

        <View style={{ alignSelf: 'stretch', backgroundColor: T.panel, borderRadius: 20, paddingHorizontal: 16 }}>
          <View style={{ alignSelf: 'stretch', minHeight: 48, flexDirection: 'row', alignItems: 'center' }}>
            <Text style={[body(16), { color: T.text, flex: 1 }]}>{t('Responde a')}</Text>
            {store.isAdmin ? (
              <View style={{ flexShrink: 1 }}>
                <Pressable
                  onPress={() => setMenu(true)}
                  accessibilityRole="button"
                  accessibilityLabel={`${t('Responde a')}, ${boss}`}
                  android_ripple={{ color: alpha(T.actionText, 0.12) }}
                  style={{ minHeight: 44, borderRadius: 22, overflow: 'hidden', paddingLeft: 8, flexDirection: 'row', alignItems: 'center', gap: 4 }}
                >
                  <Text numberOfLines={1} ellipsizeMode="tail" style={[body(16), { color: T.actionText, flexShrink: 1 }]}>{boss}</Text>
                  <Icon name={Icons.UnfoldMore} size={18} color={T.actionText} />
                </Pressable>
                <DropdownMenu expanded={menu} onDismissRequest={() => setMenu(false)} containerColor={T.panel}>
                  <MenuChoice title={t('Ninguém')} icon={null} onClick={() => { setMenu(false); change(null); }} />
                  {Org.bosses(a.id, store.agents).map((x) => (
                    <MenuChoice key={x.id} title={x.role.length === 0 ? x.name : `${x.name} · ${x.role}`} icon={null} onClick={() => { setMenu(false); change(x.id); }} />
                  ))}
                </DropdownMenu>
              </View>
            ) : (
              <Text style={[body(16), { color: T.text2 }]}>{boss}</Text>
            )}
          </View>
          {/* Only for one that answers to no agent: an entry point is over the sectors, in none. */}
          {a.reportsTo === null && (store.isAdmin || a.entry) ? (
            <>
              <Divider />
              <Pressable
                onPress={() => set(!a.entry)}
                disabled={!store.isAdmin}
                accessibilityRole="switch"
                accessibilityState={{ checked: a.entry, disabled: !store.isAdmin }}
                style={{ alignSelf: 'stretch', paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 12 }}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[body(16), { color: T.text }]}>{t('Porta de entrada')}</Text>
                  <Text style={[body(13), { color: T.text3 }]}>{t('Você fala com ele, e ele passa cada parte ao setor certo. Os times abaixo dele são os setores.')}</Text>
                </View>
                {/* the row takes the tap */}
                <TucanoSwitch checked={a.entry} onChange={null} enabled={store.isAdmin} on={T.action} />
              </Pressable>
            </>
          ) : null}
          <Divider />
          <Fact
            label={t('Canais')}
            value={channels.length === 0 ? (a.reportsTo === null ? t('Nenhum') : t('Nenhum: os pedidos chegam na DM dele')) : channels.map((c) => `#${c.name}`).join(', ')}
          />
          {below.length > 0 ? (
            <>
              <Divider />
              <Fact label={t('Time')} value={below.map((x) => x.name).join(', ') + (reach > below.length ? t(' e mais %lld abaixo', reach - below.length) : '')} />
            </>
          ) : null}
        </View>

        {open.length > 0 ? (
          <View style={{ gap: 8 }}>
            {open.map((x) => (
              <Pressable
                key={x.id}
                onPress={() => { onDismiss(); store.open(x); }}
                accessibilityRole="button"
                android_ripple={{ color: alpha(T.text, 0.12) }}
                style={{ alignSelf: 'stretch', borderRadius: 16, overflow: 'hidden', backgroundColor: T.chip, paddingHorizontal: 14, paddingVertical: 11, gap: 3 }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: x.asking === null ? T.good : T.warn }} />
                  <Text numberOfLines={1} ellipsizeMode="tail" style={[body(12), { color: T.text3, flexShrink: 1 }]}>{head(x, a, store)}</Text>
                </View>
                <Text style={[body(15), { color: T.text }]}>{snip(x.text, 110)}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        <View style={{ gap: 10 }}>
          <BigButton title={t('Pedir algo a %@', a.name)} onClick={ask} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <SoftButton
              title={t('Abrir conversa')}
              style={{ flex: 1 }}
              onClick={() => {
                store.launch(async () => {
                  const dm = await store.dm(a);
                  if (dm === null) return;
                  onDismiss();
                  store.go(Route.Chat(dm));
                });
              }}
            />
            <SoftButton title={t('Página do agente')} style={{ flex: 1 }} onClick={() => { onDismiss(); store.go(Route.Agent(a.id)); }} />
          </View>
        </View>
      </ScrollView>
    </Sheet>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  const T = useTheme();
  return (
    <View style={{ alignSelf: 'stretch', paddingVertical: 13, flexDirection: 'row', gap: 16 }}>
      <Text style={[body(16), { color: T.text }]}>{label}</Text>
      <Text style={[body(16), { color: T.text2, textAlign: 'right', flex: 1 }]}>{value}</Text>
    </View>
  );
}

function head(ask: Ask, a: Agent, store: Store): string {
  const other = store.agent(ask.to === a.id ? ask.from : ask.to)?.name ?? t('um agente');
  const who = ask.to === a.id ? t('Pedido de %@', other) : t('Pediu a %@', other);
  const at = ask.asking === null ? When.ago(ask.createdAt) : t('pergunta esperando');
  return [who, store.place(ask.conversationId), at].filter((x): x is string => x !== null).join(' · ');
}

// MARK: sectors

export const Sector = {
  /** A sector's name as people read it: the one given on its head, or "Setor de" and the head's name. */
  name(head: Agent): string {
    return Org.sectorName(head, t('Setor de'));
  },
};

/**
 * One sector: its name and what it solves (an admin writes them; the other heads read the second to
 * know when to send something its way), who takes requests from outside, and those that came.
 */
function SectorSheet({ headId, onDismiss }: { headId: string; onDismiss: () => void }) {
  const store = useStore();
  const haptics = rememberHaptics();
  const T = useTheme();
  const h = store.agent(headId);
  const [name, setName] = useState(h?.sectorName ?? '');
  const [does, setDoes] = useState(h?.sectorDoes ?? '');
  const [saved, setSaved] = useState(false);

  const clean = (s: string): string => s.replace(/\s+/g, ' ').trim();
  const changed = (x: Agent): boolean => clean(name) !== clean(x.sectorName ?? '') || clean(does) !== clean(x.sectorDoes ?? '');
  const save = (x: Agent) => {
    if (!store.isAdmin || !changed(x)) return;
    const n = clean(name);
    const d = clean(does);
    store.launch(async () => {
      try {
        await store.setSector(x, n, d);
        setSaved(true);
        haptics.success();
      } catch (e) {
        if (e instanceof Refusal) store.problem = e.why;
        else throw e;
      }
    });
  };
  // Closing saves what is still unsaved, as leaving the field does on the computer.
  const close = useRef(() => {});
  close.current = () => {
    const x = store.agent(headId);
    if (x !== null) save(x);
  };
  useEffect(() => () => close.current(), []);

  const missing = h === null;
  useEffect(() => {
    if (missing) onDismiss();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missing]);
  if (h === null) return null;

  const members = Org.below(h.id, store.agents).length + 1;
  const asks = store.openAsks.filter((x) => x.to === h.id && Org.way(x.from, x.to, store.agents) === 'sector');
  // The head as it would be with the name being typed, for the title.
  const shown = Sector.name(store.isAdmin ? h.copy({ sectorName: name }) : h);
  const field = 16;
  return (
    <Sheet onDismiss={onDismiss} cancel={t('Fechar')}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 18 }} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <View style={{ width: 60, height: 60, backgroundColor: T.agentSoft(h.color, h.customColor), borderRadius: 20, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={Icons.Groups} size={28} color={T.agentText(h.color, h.customColor)} />
          </View>
          <View style={{ gap: 2, flexShrink: 1 }}>
            <Text numberOfLines={2} ellipsizeMode="tail" style={[display(26, 'black'), { color: T.text }]}>{shown}</Text>
            <Text style={[body(14, 'semibold'), { color: T.text2 }]}>{t('%lld agentes · chefe: %@', members, h.name)}</Text>
          </View>
        </View>

        {store.isAdmin ? (
          <View style={{ gap: 8 }}>
            <SectorLabel text={t('Nome do setor')} />
            <View style={{ alignSelf: 'stretch', minHeight: 46, backgroundColor: T.panel, borderRadius: field, paddingHorizontal: 14, justifyContent: 'center' }}>
              <FormField
                value={name}
                onValueChange={(v) => setName(v.slice(0, 40))}
                placeholder={Org.sectorName(new Agent({ id: h.id, name: h.name }), t('Setor de'))}
                onSubmit={() => save(h)}
              />
            </View>
            <SectorLabel text={t('O que este setor resolve')} style={{ paddingTop: 6 }} />
            <View style={{ alignSelf: 'stretch', backgroundColor: T.panel, borderRadius: field, paddingHorizontal: 14 }}>
              <FormField
                value={does}
                onValueChange={(v) => setDoes(v.slice(0, 200))}
                placeholder={t('Ex.: Bugs, erros no sistema e integrações')}
                singleLine={false}
                minLines={2}
                maxLines={5}
              />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={[body(13), { color: T.text3, flex: 1 }]}>{t('Os outros chefes leem isto pra saber quando mandar algo pra cá.')}</Text>
              {saved ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Icon name={Icons.Check} size={15} color={T.good} />
                  <Text numberOfLines={1} style={[body(13, 'semibold'), { color: T.good }]}>{t('Salvo')}</Text>
                </View>
              ) : null}
            </View>
            {changed(h) ? <BigButton title={t('Salvar')} style={{ marginTop: 4 }} onClick={() => save(h)} /> : null}
          </View>
        ) : (
          <View style={{ gap: 8 }}>
            <SectorLabel text={t('O que este setor resolve')} />
            <View style={{ alignSelf: 'stretch', backgroundColor: T.panel, borderRadius: field, padding: 14 }}>
              <Text style={[body(16), { color: T.text }]}>{h.sectorDoes !== null && h.sectorDoes.trim().length > 0 ? h.sectorDoes : t('Ainda não foi escrito.')}</Text>
            </View>
          </View>
        )}

        <View style={{ gap: 8 }}>
          <SectorLabel text={t('Quem recebe os pedidos de fora')} />
          <View style={{ alignSelf: 'stretch', backgroundColor: T.panel, borderRadius: field, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <AgentFace agent={h} size={34} />
            <View style={{ gap: 1, flexShrink: 1 }}>
              <Text style={[body(16, 'bold'), { color: T.text }]}>{h.name}</Text>
              {h.role.length > 0 ? <Text numberOfLines={1} ellipsizeMode="tail" style={[body(13), { color: T.text2 }]}>{h.role}</Text> : null}
            </View>
          </View>
          <Text style={[body(13), { color: T.text3 }]}>{t('É quem fica no topo do time. Ele decide quem do setor faz.')}</Text>
        </View>

        <View style={{ gap: 8 }}>
          <SectorLabel text={t('Pedidos de outros setores')} />
          {asks.length === 0 ? (
            <Text style={[body(15), { color: T.text3 }]}>{t('Nenhum agora.')}</Text>
          ) : (
            asks.map((x) => (
              <Pressable
                key={x.id}
                onPress={() => { onDismiss(); store.open(x); }}
                accessibilityRole="button"
                android_ripple={{ color: alpha(T.text, 0.12) }}
                style={{ alignSelf: 'stretch', borderRadius: 16, overflow: 'hidden', backgroundColor: T.chip, paddingHorizontal: 14, paddingVertical: 11, gap: 3 }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: x.asking === null ? T.good : T.warn }} />
                  <Text numberOfLines={1} ellipsizeMode="tail" style={[body(12), { color: T.text3, flexShrink: 1 }]}>{cameFrom(x, store)}</Text>
                </View>
                <Text style={[body(15), { color: T.text }]}>{snip(x.text, 110)}</Text>
              </Pressable>
            ))
          )}
        </View>
      </ScrollView>
    </Sheet>
  );
}

function SectorLabel({ text, style }: { text: string; style?: StyleProp<ViewStyle> }) {
  const T = useTheme();
  return (
    <View style={style}>
      <Text style={[body(13, 'bold'), { color: T.text2 }]}>{text}</Text>
    </View>
  );
}

/** A request from another sector, in a line: which one asked, where, and when. */
function cameFrom(ask: Ask, store: Store): string {
  const s = Org.sector(ask.from, store.agents);
  const who = (s !== null ? Sector.name(s) : null) ?? store.agent(ask.from)?.name ?? t('um agente');
  const at = ask.asking === null ? When.ago(ask.createdAt) : t('pergunta esperando');
  return [t('Pedido de %@', who), store.place(ask.conversationId), at].filter((x): x is string => x !== null).join(' · ');
}

// MARK: around a conversation

/**
 * Under a reply: what it asked of the agents below (each opens its thread), where a request's answer
 * goes and how it stands, and where an answer that came back was worked on.
 */
export function AskNotes({ message, run }: { message: Message; run: Run }) {
  const store = useStore();
  const ref = run.ask;
  return (
    <View style={{ gap: 6 }}>
      {run.asks.map((r) => {
        // The approval its work waits on, decided right here (Tucano 0.2.34 keeps it on the request).
        const id = store.asks.find((x) => x.id === r.id && x.isOpen)?.approval ?? null;
        const approval = id !== null ? store.approvals.find((x) => x.id === id && x.isPending) ?? null : null;
        return (
          <Fragment key={r.id}>
            <AskChip asked message={message} askRef={r} />
            {approval !== null ? <ApprovalCard approval={approval} /> : null}
          </Fragment>
        );
      })}
      {ref !== null ? (
        ref.rootId === message.id ? (
          <AskNote message={message} askRef={ref} />
        ) : ref.conversationId !== message.conversationId ? (
          <AskChip asked={false} message={message} askRef={ref} />
        ) : null
      ) : null}
    </View>
  );
}

/** What the chip says, by how the request went: to someone below or beside, up to a boss, or to another sector. */
function askWords(asked: boolean, message: Message, ref: AskRef, store: Store): [string, string] {
  const to = store.agent(ref.to);
  const name = to?.name ?? t('um agente');
  const from = Author.agentId(message.author);
  const way = from !== null ? Org.way(from, ref.to, store.agents) : null;
  if (way === 'up') return [asked ? t('Passou ao chefe') : t('Do pedido ao chefe'), name];
  if (way === 'sector' && to !== null) return [asked ? t('Pediu para') : t('Do pedido para'), Sector.name(to)];
  return [asked ? t('Pediu a') : t('Do pedido a'), name];
}

function AskChip({ asked, message, askRef: ref }: { asked: boolean; message: Message; askRef: AskRef }) {
  const store = useStore();
  const T = useTheme();
  const place = store.place(ref.conversationId);
  const [label, name] = askWords(asked, message, ref, store);
  // Under the reply that asked: how it stands now, as on the computer.
  const ask = asked ? store.asks.find((x) => x.id === ref.id) ?? null : null;
  const approvalId = ask?.approval ?? null;
  const waiting = ask !== null && approvalId !== null && ask.isOpen && store.approvals.some((x) => x.id === approvalId && x.isPending && store.canDecide(x));
  const stands = ask !== null ? askState(ask, T, waiting) : null;
  return (
    <Pressable
      onPress={() => store.open(ref)}
      disabled={place === null}
      accessibilityRole="button"
      android_ripple={{ color: alpha(T.text, 0.12) }}
      style={{ alignSelf: 'flex-start', maxWidth: '100%', minHeight: 34, borderRadius: 17, overflow: 'hidden', backgroundColor: T.panel, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 6 }}
    >
      <Icon name={Icons.Group} size={14} color={T.text3} />
      <Text numberOfLines={1} style={[body(12, 'semibold'), { color: T.text2 }]}>{label}</Text>
      <Text numberOfLines={1} ellipsizeMode="tail" style={[body(12, 'bold'), { color: T.text, flexShrink: 1 }]}>{name}</Text>
      {place !== null ? <Text numberOfLines={1} ellipsizeMode="tail" style={[body(12), { color: T.text3, flexShrink: 1 }]}>{place}</Text> : null}
      {stands !== null ? (
        <>
          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: stands[1] }} />
          <Text numberOfLines={1} style={[body(12, 'semibold'), { color: T.text2 }]}>{stands[0]}</Text>
        </>
      ) : null}
      {place !== null ? <Icon name={Icons.AutoMirrored.Rounded.KeyboardArrowRight} size={14} color={T.actionText} /> : null}
    </Pressable>
  );
}

/** The request itself, where it was delivered: how it stands, and where its answer goes. */
function AskNote({ message, askRef: ref }: { message: Message; askRef: AskRef }) {
  const store = useStore();
  const T = useTheme();
  const ask = store.asks.find((x) => x.id === ref.id) ?? null;
  const from = store.agent(Author.agentId(message.author))?.name ?? null;
  const stands = ask !== null ? askState(ask, T) : null;
  return (
    <Flow spacing={6} style={{ paddingLeft: 4 }}>
      <View style={{ height: 22, justifyContent: 'center', alignItems: 'center' }}>
        <Icon name={Icons.Group} size={14} color={T.text3} />
      </View>
      <View style={{ height: 22, justifyContent: 'center', alignItems: 'center' }}>
        <Text style={[body(12, 'bold'), { color: T.text2 }]}>{t('Pedido')}</Text>
      </View>
      {stands !== null ? (
        <View style={{ height: 22, backgroundColor: T.chip, borderRadius: 11, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: stands[1] }} />
          <Text numberOfLines={1} style={[body(12, 'semibold'), { color: T.text2 }]}>{stands[0]}</Text>
        </View>
      ) : null}
      <View style={{ minHeight: 22, justifyContent: 'center', alignItems: 'center' }}>
        <Text style={[body(12), { color: T.text3 }]}>{from !== null ? t('a resposta volta pra %@', from) : t('a resposta volta pra quem pediu')}</Text>
      </View>
    </Flow>
  );
}

/** How a request stands, in a word, and its color. */
function askState(ask: Ask, T: Palette, waiting = false): [string, Color] {
  switch (ask.state) {
    case 'open':
      return ask.asking !== null ? [t('com uma dúvida'), T.warn] : waiting ? [t('esperando sua aprovação'), T.warn] : [t('trabalhando'), T.action];
    case 'done':
      return [t('concluído'), T.good];
    case 'cancelled':
      return [t('cancelado'), T.text3];
    default:
      return [t('não terminou'), T.warn];
  }
}

/** A request written before what counts as finished left the conversation still carries that line: not shown. */
const legacyDone = /\n\n\*\*(Pronto quando|Done when):\*\* [^\n]*/g;

/** A message's words as a conversation shows them: a request's opening message, without the old "Pronto quando" line. */
export function shownText(message: Message, said: string): string {
  return message.run?.ask?.rootId === message.id ? said.replace(legacyDone, '') : said;
}

/**
 * What came back from handed work, where it was asked (an answer, a question): a line, not a voice.
 * Whoever did it speaks in its own channel; here only whoever was asked does.
 */
export function cameBack(message: Message): AskRef | null {
  const ref = message.run?.ask ?? null;
  if (ref === null) return null;
  const by = message.author.kind === 'agent' ? message.author.id : null;
  if (by === null) return null;
  return ref.to === by && ref.conversationId !== message.conversationId ? ref : null;
}

/**
 * The line itself: who answered (or asks), with the whole of it one tap away and a way to its thread.
 * Whoever was asked says what came of it right after.
 *
 * Kotlin's `ReturnedLine(ref, text)`: `ref` is a plain prop here (React 19); `askRef` says the same.
 */
export function ReturnedLine({ ref: given, askRef, text }: { ref?: AskRef; askRef?: AskRef; text: string }) {
  const store = useStore();
  const T = useTheme();
  const [open, setOpen] = useState(false);
  const ref = (askRef ?? given) as AskRef;
  // Without the line that says which request it is about ("Sobre o pedido em #canal:").
  const said = useMemo(() => {
    const i = text.indexOf(':\n\n');
    return i < 0 ? text : text.substring(i + 3);
  }, [text]);
  const agent = store.agent(ref.to);
  const name = agent?.name ?? t('um agente');
  const answer = ref.back === 'result';
  const toggle = () => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setOpen(!open);
  };
  return (
    <View style={{ alignSelf: 'stretch', paddingHorizontal: 18, paddingVertical: 8, gap: 8 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 10, rowGap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <AgentFace agent={agent} size={18} />
          <Text style={[body(13, 'semibold'), { color: T.text2 }]}>{answer ? t('%@ respondeu', name) : t('%@ tem uma pergunta', name)}</Text>
        </View>
        <Pressable onPress={toggle} accessibilityRole="button">
          <Text style={[body(13, 'semibold'), { color: T.actionText }]}>{open ? t('Recolher') : answer ? t('Ver resposta') : t('Ver pergunta')}</Text>
        </Pressable>
        {store.conversation(ref.conversationId) !== null ? (
          <Pressable onPress={() => store.open(ref)} accessibilityRole="button">
            <Text style={[body(13, 'semibold'), { color: T.actionText }]}>{t('Abrir a thread')}</Text>
          </Pressable>
        ) : null}
      </View>
      {open ? (
        <View style={{ alignSelf: 'stretch', backgroundColor: T.panel, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 12 }}>
          <TalkText text={said} size={16} />
        </View>
      ) : null}
    </View>
  );
}
