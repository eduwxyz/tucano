import { createContext, useContext, useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { Animated, BackHandler, Keyboard, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type StyleProp, type ViewStyle } from 'react-native';
import * as Haptics from 'expo-haptics';
import { randomUUID } from 'expo-crypto';
import Svg, { Rect } from 'react-native-svg';
import { delay } from '../core/L';
import type { Agent, JSON } from '../core/Models';
import { Route } from '../app/Nav';
import { Refusal, useStore } from '../app/Store';
import { BigButton, Field, Icon, Icons, QuietButton, type IconName } from '../ui/Design';
import { L10n, t } from '../ui/L10n';
import { alpha, body, display, lerp, useTheme, type Color, type Palette } from '../ui/Theme';
import { AgentEditor } from './AgentEditor';
import { AnimatedContent, ToucanTile, animate, shadow, type ContentTransform, type Motion } from './StartPieces';
import { rememberDictation, type Dictation } from './TalkDictation';

/** Kotlin's LocalHapticFeedback: SegmentTick, Confirm, Reject (the iPhone's selection and notification ones). */
function haptic(kind: 'tick' | 'confirm' | 'reject'): void {
  if (Platform.OS === 'android') {
    const type = kind === 'tick' ? Haptics.AndroidHaptics.Segment_Tick : kind === 'confirm' ? Haptics.AndroidHaptics.Confirm : Haptics.AndroidHaptics.Reject;
    void Haptics.performAndroidHapticsAsync(type).catch(() => {});
  } else if (kind === 'tick') {
    void Haptics.selectionAsync().catch(() => {});
  } else {
    void Haptics.notificationAsync(kind === 'confirm' ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error).catch(() => {});
  }
}

/** Compose's animateColorAsState(target, spring()): from where it is now to the new color. */
function useColorMotion(target: Color): { progress: Animated.Value; from: Color; to: Color } {
  const progress = useRef(new Animated.Value(1)).current;
  const now = useRef(1);
  const [ends, setEnds] = useState({ from: target, to: target });
  if (ends.to !== target) setEnds({ from: lerp(ends.from, ends.to, now.current), to: target });
  useEffect(() => {
    const id = progress.addListener(({ value }) => {
      now.current = value;
    });
    return () => progress.removeListener(id);
  }, [progress]);
  useEffect(() => {
    if (ends.from === ends.to) return;
    progress.setValue(0);
    now.current = 0;
    const a = animate(progress, 1, { kind: 'spring' }, false);
    a.start();
    return () => a.stop();
  }, [ends, progress]);
  return { progress, from: ends.from, to: ends.to };
}

/** The moving color, with something done to both ends (an alpha). */
function colorOf(m: { progress: Animated.Value; from: Color; to: Color }, f: (c: Color) => Color = (c) => c) {
  return m.progress.interpolate({ inputRange: [0, 1], outputRange: [f(m.from), f(m.to)], extrapolate: 'clamp' });
}

/**
 * Where FirstAgentFlow hands its Android back (the agent being born → the choices) when it's inside
 * a sheet or a Modal: a Modal takes the back before any BackHandler, so its owner asks this one
 * first. Null when it's not on the agent being born.
 */
export const FirstAgentBack = createContext<((back: (() => void) | null) => void) | null>(null);

/**
 * An owner with an empty team (or anyone making one more agent): the first agent, chosen with the
 * Tuca by picking what it should take off their hands, not by filling a form. Calls `done` once the
 * agent exists (or the owner chose to do it later). (FirstAgent.swift)
 */
export function FirstAgentFlow({ done }: { done: () => void }) {
  const store = useStore();
  const T = useTheme();
  const [born, setBorn] = useState<AgentPlan | null>(null); // a template, ready: the agent being born
  const [picked, setPicked] = useState<AgentTemplateKind | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [fromScratch, setFromScratch] = useState(false);
  const [scratchFrom, setScratchFrom] = useState<ReadonlySet<string> | null>(null); // the agents before the editor, while it may still have made one
  const before = useRef<ReadonlySet<string>>(new Set());
  const dictation: Dictation = rememberDictation();
  const doneRef = useRef(done);
  doneRef.current = done;

  useEffect(() => {
    const p = dictation.problem;
    if (p != null) {
      setProblem(p);
      dictation.problem = null;
    }
  }, [dictation.problem]); // eslint-disable-line react-hooks/exhaustive-deps
  // The editor closed: an agent it made counts as done (it may reach here a moment after).
  useEffect(() => {
    const was = scratchFrom;
    if (was == null) return;
    if (store.agents.some((it) => it.isTeam && !was.has(it.id))) {
      setScratchFrom(null);
      doneRef.current();
      return;
    }
    const timer = setTimeout(() => setScratchFrom(null), 3000);
    return () => clearTimeout(timer);
  }, [scratchFrom, store.agents]);

  /** What doesn't fit a template goes to the Tuca: it asks what it needs and proposes the agent there. */
  const tellTuca = (said: string) => {
    if (busy) return;
    setBusy(true);
    dictation.stop();
    // On the store's scope: the rest runs after this flow is gone (a sheet closing, or the tabs taking its place).
    store.launch(async () => {
      try {
        const c = await store.tuca();
        if (c == null) throw new Refusal(t('Não consegui falar com a Tuca.'));
        await store.send(said, c);
        setText('');
        setBusy(false);
        doneRef.current();
        await delay(450);
        store.go(Route.Chat(c));
      } catch (e) {
        setProblem(e instanceof Error ? e.message : null);
        setBusy(false);
      }
    });
  };

  // Android's back on the agent being born: back to the choices ("Ajustar com a Tuca"). Inside a
  // Modal, through its owner (FirstAgentBack); elsewhere, the phone's back, ahead of the screen's.
  const hand = useContext(FirstAgentBack);
  const birth = born != null;
  useEffect(() => {
    if (!birth) return;
    hand?.(() => setBorn(null));
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setBorn(null);
      return true;
    });
    return () => {
      sub.remove();
      hand?.(null);
    };
  }, [birth, hand]);

  const birthSpring: Motion = { kind: 'spring', dampingRatio: 0.85, stiffness: 300 };
  const fade: Motion = { kind: 'spring', dampingRatio: 1, stiffness: 400 };
  const transition = (_initial: AgentPlan | null, target: AgentPlan | null): ContentTransform =>
    target != null ? { enter: { slide: { by: 1, motion: birthSpring }, fade }, exit: { fade } } : { enter: { fade }, exit: { fade } };

  return (
    <>
      <AnimatedContent targetState={born} contentKey={(b) => (b != null ? 'birth' : 'choosing')} transitionSpec={transition} style={{ backgroundColor: T.bg }}>
        {(plan) =>
          plan != null ? (
            <AgentBirth plan={plan} change={setBorn} back={() => setBorn(null)} done={() => doneRef.current()} />
          ) : (
            <Choosing
              picked={picked}
              text={text}
              onText={setText}
              busy={busy}
              problem={problem}
              dictation={dictation}
              pick={(tpl) => {
                setPicked(tpl.kind);
                setBorn(AgentPlan.make(tpl, store.agents));
              }}
              tell={tellTuca}
              later={() => {
                dictation.stop();
                doneRef.current();
              }}
              scratch={() => {
                dictation.stop();
                before.current = new Set(store.agents.map((it) => it.id));
                setFromScratch(true);
              }}
            />
          )
        }
      </AnimatedContent>
      {fromScratch ? (
        <AgentEditor
          existing={null}
          onDismiss={() => {
            setFromScratch(false);
            setScratchFrom(before.current);
          }}
        />
      ) : null}
    </>
  );
}

// MARK: what should it do

function Choosing({
  picked,
  text,
  onText,
  busy,
  problem,
  dictation,
  pick,
  tell,
  later,
  scratch,
}: {
  picked: AgentTemplateKind | null;
  text: string;
  onText: (s: string) => void;
  busy: boolean;
  problem: string | null;
  dictation: Dictation;
  pick: (t: AgentTemplate) => void;
  tell: (s: string) => void;
  later: () => void;
  scratch: () => void;
}) {
  const store = useStore();
  const T = useTheme();
  const first = store.me?.firstName ?? '';
  const greeting =
    store.team.length === 0
      ? first.length === 0 ? t('Oi! Seu Tucano está no ar, mas o time ainda está vazio.') : t('Oi, %@! Seu Tucano está no ar, mas o time ainda está vazio.', first)
      : first.length === 0 ? t('Quem mais entra no time?') : t('Oi, %@! Quem mais entra no time?', first);
  const question = store.team.length === 0 ? t('Qual é a primeira coisa que você queria tirar das suas costas?') : t('O que mais você queria tirar das suas costas?');
  const templates = AgentTemplate.all;

  // Two by two: the templates, then "Outra coisa".
  const tiles: (AgentTemplate | null)[] = [...templates, null];
  const rows: (AgentTemplate | null)[][] = [];
  for (let i = 0; i < tiles.length; i += 2) rows.push(tiles.slice(i, i + 2));

  return (
    <View style={{ flex: 1 }}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 14, paddingBottom: 16 }} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <ToucanTile size={40} corner={13} />
          <View style={{ flex: 1, gap: 1 }}>
            <Text style={[body(16, 'bold'), { color: T.text }]}>{t('Tuca')}</Text>
            <Text style={[body(13), { color: T.text2 }]}>{t('monta agentes pra você')}</Text>
          </View>
          <Pressable
            onPress={later}
            accessibilityRole="button"
            android_ripple={{ color: alpha(T.text, 0.12) }}
            style={{ minHeight: 44, minWidth: 44, borderRadius: 12, overflow: 'hidden', paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={[body(15, 'semibold'), { color: T.text2 }]}>{t('Depois')}</Text>
          </Pressable>
        </View>
        <View style={{ paddingTop: 22, gap: 8 }}>
          <TucaBubble text={greeting} />
          <TucaBubble text={question} />
        </View>
        <View style={{ paddingTop: 20, gap: 10 }}>
          {rows.map((row, r) => (
            <View key={r} style={{ alignSelf: 'stretch', flexDirection: 'row', alignItems: 'stretch', gap: 10 }}>
              {row.map((tpl) => {
                if (tpl != null) {
                  const on = picked === tpl.kind;
                  return (
                    <Tile
                      key={tpl.kind}
                      icon={tpl.icon}
                      tint={tpl.iconTint(T)}
                      title={tpl.choice}
                      fill={on ? T.agentSoft(tpl.color) : T.panel}
                      ring={on ? T.agent(tpl.color) : null}
                      selected={on}
                      style={{ flex: 1 }}
                      onClick={() => {
                        haptic('tick');
                        Keyboard.dismiss();
                        pick(tpl);
                      }}
                    />
                  );
                }
                return (
                  <Tile
                    key="other"
                    icon={Icons.MoreHoriz}
                    tint={T.text2}
                    title={t('Outra coisa')}
                    fill={T.panel}
                    ring={null}
                    selected={false}
                    style={{ flex: 1 }}
                    enabled={!busy}
                    onClick={() => tell(t('Quero montar um agente pra outra coisa.'))}
                  />
                );
              })}
              {row.length === 1 ? <View style={{ flex: 1 }} /> : null}
            </View>
          ))}
        </View>
        {problem != null ? <Text style={[body(13), { color: T.danger, marginTop: 12 }]}>{problem}</Text> : null}
      </ScrollView>
      <Composer text={text} onText={onText} busy={busy} dictation={dictation} tell={tell} scratch={scratch} />
    </View>
  );
}

/** A choice: an icon, what it takes off the owner's hands. It gives a little when pressed. */
function Tile({
  icon,
  tint,
  title,
  fill,
  ring,
  selected,
  style,
  enabled = true,
  onClick,
}: {
  icon: IconName;
  tint: Color;
  title: string;
  fill: Color;
  ring: Color | null;
  selected: boolean;
  style?: StyleProp<ViewStyle>;
  enabled?: boolean;
  onClick: () => void;
}) {
  const T = useTheme();
  const [pressed, setPressed] = useState(false);
  const scale = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const a = animate(scale, pressed ? 0.97 : 1, { kind: 'spring' });
    a.start();
    return () => a.stop();
  }, [pressed, scale]);
  return (
    <Pressable
      onPress={onClick}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      disabled={!enabled}
      accessibilityRole="button"
      accessibilityState={{ selected, disabled: !enabled }}
      style={style}
    >
      <Animated.View
        style={{
          flexGrow: 1,
          transform: [{ scale }],
          opacity: pressed ? 0.85 : 1,
          minHeight: 96,
          borderRadius: 24,
          overflow: 'hidden',
          backgroundColor: fill,
          borderWidth: ring != null ? 2 : 0,
          borderColor: ring ?? 'transparent',
          padding: ring != null ? 14 : 16,
          gap: 12,
        }}
      >
        <Icon name={icon} size={24} color={tint} />
        <Text style={[body(15, 'bold', 19), { color: T.text }]}>{title}</Text>
      </Animated.View>
    </Pressable>
  );
}

/** Or say it: a field (typed or dictated) that goes to the Tuca, and the form for who'd rather. */
function Composer({
  text,
  onText,
  busy,
  dictation,
  tell,
  scratch,
}: {
  text: string;
  onText: (s: string) => void;
  busy: boolean;
  dictation: Dictation;
  tell: (s: string) => void;
  scratch: () => void;
}) {
  const T = useTheme();
  const said = text.trim();
  const send = () => {
    if (said.length > 0) tell(said);
  };
  const label = t('Conte pra Tuca');
  const listening = dictation.listening;
  return (
    <View style={{ alignSelf: 'stretch', backgroundColor: T.bg, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 6, alignItems: 'center' }}>
      <View
        style={[
          {
            alignSelf: 'stretch',
            minHeight: 56,
            borderRadius: 28,
            backgroundColor: T.panel,
            paddingLeft: 18,
            paddingRight: 6,
            paddingVertical: 6,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
          },
          shadow(8),
        ]}
      >
        <Field
          value={text}
          onValueChange={onText}
          placeholder={t('Ou conte do seu jeito…')}
          maxLines={4}
          textStyle={body(16)}
          capitalization="sentences"
          imeAction="send"
          onDone={send}
          submitBehavior="submit"
          accessibilityLabel={label}
          style={{ flex: 1 }}
        />
        {said.length === 0 || listening ? (
          <Pressable
            onPress={() => dictation.toggle(onText)}
            accessibilityRole="button"
            accessibilityLabel={listening ? t('Parar de ditar') : t('Ditar')}
            style={{ width: 44, height: 44, borderRadius: 22, overflow: 'hidden', backgroundColor: listening ? T.action : T.bg, alignItems: 'center', justifyContent: 'center' }}
          >
            <Icon name={listening ? Icons.Stop : Icons.Mic} size={22} color={listening ? T.onAction : T.text} />
          </Pressable>
        ) : (
          <Pressable
            onPress={send}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={t('Mandar pra Tuca')}
            accessibilityState={{ disabled: busy }}
            style={{ width: 44, height: 44, borderRadius: 22, overflow: 'hidden', backgroundColor: T.action, alignItems: 'center', justifyContent: 'center' }}
          >
            <Icon name={Icons.ArrowUpward} size={22} color={T.onAction} />
          </Pressable>
        )}
      </View>
      <Pressable
        onPress={scratch}
        accessibilityRole="button"
        android_ripple={{ color: alpha(T.actionText, 0.12) }}
        style={{ minHeight: 44, marginTop: 4, borderRadius: 12, overflow: 'hidden', paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' }}
      >
        <Text style={[body(14, 'semibold'), { color: T.actionText }]}>{t('Prefiro configurar do zero')}</Text>
      </Pressable>
    </View>
  );
}

/** One of the Tuca's lines: a bubble on the paper, its tail at the bottom left. */
function TucaBubble({ text, size = 16, style }: { text: string; size?: number; style?: StyleProp<ViewStyle> }) {
  const T = useTheme();
  return (
    <View
      style={[
        {
          alignSelf: 'flex-start',
          flexShrink: 1,
          maxWidth: 300,
          backgroundColor: T.panel,
          borderTopLeftRadius: 22,
          borderTopRightRadius: 22,
          borderBottomRightRadius: 22,
          borderBottomLeftRadius: 6,
          paddingHorizontal: 16,
          paddingVertical: 13,
        },
        style,
      ]}
    >
      <Text style={[body(size, 'normal', size + 6), { color: T.text }]}>{text}</Text>
    </View>
  );
}

// MARK: the agent is born

/** The agent the owner is about to call into the team: a template, with the changes made here. */
export class AgentPlan {
  constructor(
    readonly template: AgentTemplate,
    readonly name: string,
    readonly color: string,
  ) {}

  copy(f: { name?: string; color?: string }): AgentPlan {
    return new AgentPlan(this.template, f.name ?? this.name, f.color ?? this.color);
  }

  static make(t: AgentTemplate, taken: readonly Agent[]): AgentPlan {
    const used = new Set(taken.flatMap((it) => [it.name.toLowerCase(), it.handle.toLowerCase()]));
    let name = t.names.find((it) => !used.has(it.toLowerCase()) && !used.has(slug(it))) ?? null;
    if (name == null) {
      for (let n = 2; n <= 99; n++) {
        const candidate = `${t.names[0]} ${n}`;
        if (!used.has(candidate.toLowerCase())) {
          name = candidate;
          break;
        }
      }
    }
    return new AgentPlan(t, name ?? t.names[0], t.color);
  }
}

// Kotlin's Char.isLetterOrDigit (a letter of any script, a decimal digit), one UTF-16 unit at a time.
let letterOrDigit: (c: string) => boolean;
try {
  const re = new RegExp('^[\\p{L}\\p{Nd}]$', 'u');
  letterOrDigit = (c) => re.test(c);
} catch {
  letterOrDigit = (c) => (c >= '0' && c <= '9') || c.toLowerCase() !== c.toUpperCase();
}
let marks: RegExp;
try {
  marks = new RegExp('\\p{M}', 'gu');
} catch {
  marks = /[̀-ͯ᪰-᫿᷀-᷿⃐-⃿︠-︯]/g;
}

/** A handle from a name: plain letters and numbers, dashes between (AgentEditor.slug). */
export function slug(s: string): string {
  const plain = s.normalize('NFD').replace(marks, '').toLowerCase();
  let kept = '';
  for (let i = 0; i < plain.length; i++) {
    const c = plain[i];
    kept += letterOrDigit(c) ? c : '-';
  }
  return kept.replace(/-+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
}

function AgentBirth({ plan, change, back, done }: { plan: AgentPlan; change: (p: AgentPlan) => void; back: () => void; done: () => void }) {
  const store = useStore();
  const T = useTheme();
  const [naming, setNaming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const nameFocus = useRef<ComponentRef<typeof TextInput>>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const tpl = plan.template;
  const name = plan.name.trim();

  // The handle from the name, free among the agents (lia, lia-2…).
  const handle = (() => {
    const base = slug(name);
    if (base.length < 2) return base.length === 0 ? '' : `${base}-1`;
    const used = new Set(store.agents.map((it) => it.handle));
    if (!used.has(base)) return base;
    for (let n = 2; n <= 99; n++) {
      const h = `${base.slice(0, 29)}-${n}`;
      if (!used.has(h)) return h;
    }
    return base;
  })();

  /** The agent, as AgentEditor makes a new one, with the template's job and the server's monthly limit. */
  const call = () => {
    setBusy(true);
    void (async () => {
      try {
        const model = await store.everydayModel();
        if (!alive.current) return;
        const r: Record<string, JSON> = {
          id: randomUUID().toLowerCase(),
          used: 0,
          grants: {},
          memory: 'auto',
          maxRoutines: 10,
          archived: false,
          name,
          handle,
          role: tpl.role,
          color: plan.color,
          instructions: tpl.instructions,
          modelId: model,
          effort: 'medium',
          limit: Math.round(store.settings.defaultLimit),
          computer: false,
          web: true,
          browser: false,
        };
        await store.saveAgent(r, []);
        if (!alive.current) return;
        haptic('confirm');
        done();
      } catch (e) {
        if (!alive.current) return;
        setProblem(e instanceof Error ? e.message : null);
        haptic('reject');
      }
      setBusy(false);
    })();
  };

  useEffect(() => {
    if (naming) {
      try {
        nameFocus.current?.focus();
      } catch {}
    }
  }, [naming]);

  const shown = name.length === 0 ? '…' : name;
  return (
    <View style={{ flex: 1 }}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 14, paddingBottom: 16 }} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <ToucanTile size={40} corner={13} />
          <TucaBubble
            text={tpl.feminine ? t('Pronto! Essa é a %@. Quer mudar alguma coisa antes?', shown) : t('Pronto! Esse é o %@. Quer mudar alguma coisa antes?', shown)}
            size={15}
          />
        </View>
        <BirthCard plan={plan} change={change} naming={naming} setNaming={setNaming} nameFocus={nameFocus} style={{ marginTop: 20 }} />
        <Limit feminine={tpl.feminine} style={{ marginTop: 14 }} />
        {problem != null ? <Text style={[body(13), { color: T.danger, marginTop: 12, alignSelf: 'stretch' }]}>{problem}</Text> : null}
      </ScrollView>
      <View style={{ alignSelf: 'stretch', backgroundColor: T.bg, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 6, gap: 4 }}>
        <BigButton
          title={tpl.feminine ? t('Chamar a %@ pro time', name) : t('Chamar o %@ pro time', name)}
          enabled={!busy && name.length > 0 && handle.length > 0}
          busy={busy}
          onClick={call}
        />
        <QuietButton title={t('Ajustar com a Tuca')} enabled={!busy} onClick={back} />
      </View>
    </View>
  );
}

function BirthCard({
  plan,
  change,
  naming,
  setNaming,
  nameFocus,
  style,
}: {
  plan: AgentPlan;
  change: (p: AgentPlan) => void;
  naming: boolean;
  setNaming: (on: boolean) => void;
  nameFocus: RefObject<ComponentRef<typeof TextInput> | null>;
  style?: StyleProp<ViewStyle>;
}) {
  const T = useTheme();
  const tpl = plan.template;
  const swatches: [string, string][] = [
    ['violet', t('Violeta')],
    ['sky', t('Azul')],
    ['teal', t('Verde-água')],
    ['amber', t('Âmbar')],
    ['rose', t('Rosa')],
  ];
  const soft = useColorMotion(T.agentSoft(plan.color));
  const agentText = T.agentText(plan.color);
  const label = naming ? t('Pronto') : t('Mudar o nome');
  return (
    <Animated.View style={[{ alignSelf: 'stretch', backgroundColor: colorOf(soft), borderRadius: 34, paddingHorizontal: 22, paddingTop: 26, paddingBottom: 22, alignItems: 'center' }, style]}>
      <BigFace color={plan.color} />
      <View style={{ marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {naming ? (
          <Field
            value={plan.name}
            onValueChange={(it) => change(plan.copy({ name: it }))}
            singleLine
            textStyle={[display(32, 'black'), { textAlign: 'center' }]}
            capitalization="words"
            autoCorrect={false}
            imeAction="done"
            onDone={() => setNaming(false)}
            inputRef={nameFocus}
            style={{ minWidth: 80, maxWidth: 220 }}
          />
        ) : (
          <Text numberOfLines={1} ellipsizeMode="tail" style={[display(32, 'black'), { color: T.text, maxWidth: 220 }]}>{plan.name}</Text>
        )}
        <Pressable
          onPress={() => setNaming(!naming)}
          accessibilityRole="button"
          accessibilityLabel={label}
          style={{ width: 44, height: 44, borderRadius: 22, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}
        >
          <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: alpha(T.panel, 0.7), alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={naming ? Icons.Check : Icons.Edit} size={16} color={agentText} />
          </View>
        </Pressable>
      </View>
      <Text style={[body(15, 'semibold'), { color: agentText }]}>{tpl.role}</Text>

      <View accessibilityRole="radiogroup" accessibilityLabel={t('Cor')} style={{ marginTop: 10, flexDirection: 'row' }}>
        {swatches.map(([id, name]) => {
          const on = id === plan.color;
          return (
            <Pressable
              key={id}
              onPress={() => {
                haptic('tick');
                change(plan.copy({ color: id }));
              }}
              accessibilityRole="radio"
              accessibilityLabel={name}
              accessibilityState={{ selected: on, checked: on }}
              style={{ width: 40, height: 44, alignItems: 'center', justifyContent: 'center' }}
            >
              {on ? <View style={{ position: 'absolute', width: 40, height: 40, borderRadius: 20, borderWidth: 2, borderColor: T.text }} /> : null}
              <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: T.agent(id) }} />
            </Pressable>
          );
        })}
      </View>

      <View style={{ alignSelf: 'stretch', marginTop: 18, gap: 10 }}>
        {tpl.does.map((line, i) => (
          <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View
              importantForAccessibility="no-hide-descendants"
              accessibilityElementsHidden
              style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: T.agent(plan.color), alignItems: 'center', justifyContent: 'center' }}
            >
              <Icon name={Icons.Check} size={14} color="#ffffff" />
            </View>
            <Text style={[body(15), { color: T.text, flex: 1 }]}>{line}</Text>
          </View>
        ))}
      </View>
    </Animated.View>
  );
}

/** Java's NumberFormat with at most one decimal, in the app's language ("1,5" / "1.5"). */
function oneDecimal(n: number): string {
  const tag = L10n.isEnglish ? 'en' : 'pt-BR';
  try {
    return new Intl.NumberFormat(tag, { maximumFractionDigits: 1, minimumFractionDigits: 0 }).format(n);
  } catch {
    const r = Math.round(n * 10) / 10;
    const [whole, frac] = String(r).split('.');
    const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, L10n.isEnglish ? ',' : '.');
    return frac != null ? `${grouped}${L10n.isEnglish ? '.' : ','}${frac}` : grouped;
  }
}

/** The monthly limit the agent gets, the server's default. */
function Limit({ feminine, style }: { feminine: boolean; style?: StyleProp<ViewStyle> }) {
  const store = useStore();
  const T = useTheme();
  const mi = oneDecimal(store.settings.defaultLimit / 1_000_000);
  return (
    <View
      accessible
      style={[{ alignSelf: 'stretch', backgroundColor: T.panel, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 12 }, style]}
    >
      <Icon name={Icons.MonitorHeart} size={22} color={T.text2} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[body(15, 'semibold'), { color: T.text }]}>{t('Até %@ mi de tokens por mês', mi)}</Text>
        <Text style={[body(13), { color: T.text2 }]}>{feminine ? t('Dá pra mudar depois, no perfil dela') : t('Dá pra mudar depois, no perfil dele')}</Text>
      </View>
    </View>
  );
}

const AnimatedRect = Animated.createAnimatedComponent(Rect);

/** The agent's face, big, before the agent exists: Tucano's two eyes on its color, in a dashed ring. */
function BigFace({ color }: { color: string }) {
  const T = useTheme();
  const target = T.agent(color);
  const tint = useColorMotion(target);
  const w = 3;
  // The fill's fade to 85% at the far corner: the card's paper, a touch, over the tint.
  const under = T.agentSoft(color);
  return (
    <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ width: 132, height: 132, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={132} height={132} style={StyleSheet.absoluteFill}>
        <AnimatedRect
          x={w / 2}
          y={w / 2}
          width={132 - w}
          height={132 - w}
          rx={46 - w / 2}
          ry={46 - w / 2}
          fill="none"
          stroke={colorOf(tint, (c) => alpha(c, 0.5)) as unknown as string}
          strokeWidth={w}
          strokeDasharray="7,6"
        />
      </Svg>
      <Animated.View style={[{ width: 108, height: 108, borderRadius: 36, backgroundColor: colorOf(tint), alignItems: 'center', justifyContent: 'center' }, shadow(14, target)]}>
        <View
          pointerEvents="none"
          style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderRadius: 36, backgroundImage: `linear-gradient(to bottom right, ${alpha(under, 0)}, ${alpha(under, 0.15)})` }}
        />
        <View style={{ flexDirection: 'row', gap: 14, transform: [{ translateY: -3 }] }}>
          <View style={{ width: 15, height: 28, borderRadius: 8, backgroundColor: '#ffffff' }} />
          <View style={{ width: 15, height: 28, borderRadius: 8, backgroundColor: '#ffffff' }} />
        </View>
      </Animated.View>
    </View>
  );
}

// MARK: the templates

/** Kotlin's AgentTemplate.Kind, lower-camel. */
export type AgentTemplateKind = 'research' | 'writing' | 'planning' | 'customers' | 'sheets';

/** A ready agent for one of the jobs on the first screen: who it is, what it does, how it works. */
export class AgentTemplate {
  static readonly Kind = { Research: 'research', Writing: 'writing', Planning: 'planning', Customers: 'customers', Sheets: 'sheets' } as const;

  constructor(
    readonly kind: AgentTemplateKind,
    readonly choice: string, // the tile: what the owner wants off their hands
    readonly icon: IconName,
    private readonly tint: string | null, // an agent color for the icon, or null for the toucan's orange
    readonly names: readonly string[], // the first one free is taken
    readonly feminine: boolean, // "a Lia", "o Theo"
    readonly role: string,
    readonly color: string,
    readonly does: readonly string[],
    readonly instructions: string,
  ) {}

  iconTint(T: Palette): Color {
    return this.tint == null ? T.actionText : T.agentText(this.tint);
  }

  equals(other: unknown): boolean {
    return other instanceof AgentTemplate && other.kind === this.kind;
  }

  static get all(): AgentTemplate[] {
    return [
      new AgentTemplate(
        'research', t('Pesquisar e resumir'), Icons.Search, 'violet',
        ['Lia', 'Ana', 'Clara', 'Iris'], true, t('Pesquisadora'), 'violet',
        [t('Pesquisa na web, em sites confiáveis'), t('Responde em tópicos, com as fontes'), t('Te pergunta quando tiver dúvida')],
        t('Você pesquisa na web, em sites confiáveis, e responde com um resumo curto, em tópicos, sempre com as fontes. Quando o pedido não estiver claro, pergunte antes de começar. Diga quando não encontrar algo, em vez de inventar. Em português.'),
      ),
      new AgentTemplate(
        'writing', t('Escrever e-mails e posts'), Icons.Edit, 'amber',
        ['Theo', 'Davi', 'Leo', 'Gael'], false, t('Redator'), 'amber',
        [t('Escreve e-mails, posts e anúncios'), t('Pergunta o tom quando não estiver claro'), t('Te mostra o texto antes de mandar')],
        t('Você escreve textos claros e curtos: e-mails, posts, anúncios e respostas a clientes. Pergunte o tom e o público quando não estiverem claros. Mostre o texto antes; nunca envie nem publique nada sem a pessoa aprovar. Em português.'),
      ),
      new AgentTemplate(
        'planning', t('Organizar minha semana'), Icons.CalendarMonth, 'teal',
        ['Nina', 'Malu', 'Lara', 'Bela'], true, t('Organização e planejamento'), 'teal',
        [t('Monta planos e checklists práticos'), t('Põe prazos e responsáveis em tudo'), t('Quebra o que é grande em passos pequenos')],
        t('Você organiza tarefas, monta planos e checklists práticos, com prazos e responsáveis. Quebre o que é grande em passos pequenos e diga o que vem primeiro. Pergunte as datas e as prioridades quando faltarem. Em português.'),
      ),
      new AgentTemplate(
        'customers', t('Responder clientes'), Icons.ChatBubbleOutline, null,
        ['Bia', 'Duda', 'Sofia', 'Lua'], true, t('Atendimento'), 'rose',
        [t('Escreve respostas gentis e diretas'), t('Segue o jeito de falar da sua empresa'), t('Te pergunta antes de prometer algo')],
        t('Você ajuda a responder clientes: mensagens gentis, diretas e que resolvem, no tom da empresa. Quando faltar uma informação (prazo, preço, política), pergunte antes de responder. Nunca prometa nada que não foi combinado e não envie nada sem a pessoa aprovar. Em português.'),
      ),
      new AgentTemplate(
        'sheets', t('Cuidar de planilhas'), Icons.TableChart, 'sky',
        ['Caio', 'Rafa', 'Enzo', 'Igor'], false, t('Planilhas e dados'), 'sky',
        [t('Organiza e limpa planilhas'), t('Faz contas, tabelas e resumos'), t('Explica os números em palavras simples')],
        t('Você cuida de planilhas e dados: organiza, limpa, confere, faz contas, tabelas e resumos. Explique os números em palavras simples e diga de onde cada um saiu. Quando faltar um dado, pergunte em vez de supor. Em português.'),
      ),
    ];
  }
}
