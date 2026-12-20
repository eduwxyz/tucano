import { useContext, useEffect, useRef, useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import {
  ActivityIndicator,
  Animated,
  BackHandler,
  Easing,
  Keyboard,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Agent, JSON, Person } from '../core/Models';
import { str } from '../core/Models';
import { parseURI } from '../core/URI';
import { Help } from '../app/Help';
import { Refusal, type Phase, type Store, useStore } from '../app/Store';
import { AgentFace, FaceStack, PersonFace } from '../ui/Components';
import { BigButton, Chip, Field, Flow, Headline, Icon, Icons, QuietButton, type Capitalization, type IconName, type ImeAction } from '../ui/Design';
import { t } from '../ui/L10n';
import { Suggestions } from '../ui/Presence';
import { alpha, body, display, useTheme, type Color } from '../ui/Theme';
import { LocalServers } from './Home';
import { ProblemLine } from './Join';
import { FirstAgentFlow } from './StartFirstAgent';
import {
  AnimatedContent,
  AnimatedVisibility,
  BlobShape,
  OnboardingBar,
  OnboardingMemo,
  ToucanOnBlob,
  animate,
  listAnd,
  reduceMotion,
  shadow,
  type ContentTransform,
  type Motion,
} from './StartPieces';
import { forgetServerPage } from './WebView';

/** The space has no name of its own yet: empty, or the person's name a new server gives it. (Kotlin's `Store.spaceIsDefault()`) */
export function spaceIsDefault(store: Store): boolean {
  const space = store.settings.workspaceName.trim();
  return space.length === 0 || space === store.me?.name?.trim() || space === store.me?.firstName;
}

type Step = 'found' | 'deal' | 'you' | 'firstAgent' | 'team';

/** The steps' slide: spring(dampingRatio = 0.88, stiffness = 300), with the fades' default. */
const slide: Motion = { kind: 'spring', dampingRatio: 0.88, stiffness: 300 };
const fade: Motion = { kind: 'spring', dampingRatio: 1, stiffness: 400 };

/** The keyboard is up: the window is resized above it (softwareKeyboardLayoutMode resize), so no bottom inset under it. */
function useKeyboardShown(): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const a = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setShown(true));
    const b = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setShown(false));
    return () => {
      a.remove();
      b.remove();
    };
  }, []);
  return shown;
}

/**
 * The first minutes on a Tucano, once per Tucano on this phone. RootView shows it in place of the
 * tabs until `done` (which is what records the agreement), and `leave` goes back to the servers.
 *
 * - Owner, admin, or anyone who connected by QR code or link: Achamos seu Tucano → O combinado →
 *   Primeiro, você (skipped when there's a name and the space has one) → the first agent (an admin
 *   with an empty team: FirstAgentFlow) → done.
 * - Someone who joined by an invite (InviteSheet was their step 1): O combinado → Conheça o time
 *   (when there is one) → done.
 *
 * The steps are decided once, when the first snapshot arrives; until then, a calm wait. (Onboarding.swift)
 */
export function OnboardingFlow({ done, leave }: { done: () => void; leave: () => void }) {
  const store = useStore();
  const servers = useContext(LocalServers);
  const T = useTheme();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardShown();
  const [steps, setSteps] = useState<Step[]>([]);
  const [at, setAt] = useState(0);
  const [forward, setForward] = useState(true);
  const [invited, setInvited] = useState(false);
  const planning = useRef(false);

  // The memo is in AsyncStorage: read, then the steps decided from the store as it is then.
  const plan = () => {
    if (steps.length > 0 || planning.current || store.phase !== 'live') return;
    planning.current = true;
    void (async () => {
      const wasInvited = await OnboardingMemo.invited(store.server);
      setInvited(wasInvited);
      const s: Step[] = [];
      if (wasInvited && !store.isAdmin) {
        s.push('deal');
        if (store.team.length > 0) s.push('team');
      } else {
        s.push('found', 'deal');
        const noName = store.you != null && (store.needsName || (store.me?.name ?? '').trim().length === 0);
        const noSpace = store.isAdmin && spaceIsDefault(store);
        if (noName || noSpace) s.push('you');
        if (store.isAdmin && store.team.length === 0) s.push('firstAgent');
      }
      setSteps(s);
    })();
  };
  useEffect(() => {
    plan();
  }, [store.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // The steps with dots: all but "Achamos"; for the invitee, the invite was the first.
  const extra = invited && !steps.includes('found') ? 1 : 0;
  const dotted: Step[] = steps.filter((it) => it !== 'found');
  const dots = dotted.length + extra;
  const dot = (of: Step) => Math.max(dotted.indexOf(of), 0) + 1 + extra;

  const go = (to: number) => {
    if (to < 0 || to >= steps.length) return;
    setForward(to > at);
    setAt(to);
  };
  const next = () => {
    if (at + 1 < steps.length) go(at + 1);
    else {
      OnboardingMemo.clear(store.server);
      done();
    }
  };
  const back = () => go(at - 1);
  const finish = () => {
    OnboardingMemo.clear(store.server);
    done();
  };
  // "Combinado, continuar". What an invitee said they do is saved now, as their "about".
  const agreed = () => {
    const server = store.server;
    void (async () => {
      const about = await OnboardingMemo.about(server);
      const me = store.me;
      if (about != null && me != null && me.about.length === 0) {
        store.launch(async () => {
          try {
            await store.setMyName(me.name, about);
          } catch {}
        });
      }
      OnboardingMemo.clearAbout(server);
    })();
    next();
  };
  // "Não é esse": this phone forgets that Tucano, and goes back.
  const notThis = () => {
    const s = store.server;
    servers?.forget(s);
    forgetServerPage(s);
    leave();
  };

  // Android's back: the step before, or out to the servers from the first (the iPhone's Voltar there).
  // Registered once (the latest state through a ref), so a back of a step's own, added later, comes first.
  const onBack = useRef(() => {});
  onBack.current = () => {
    if (steps.length > 0 && at > 0) back();
    else leave();
  };
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack.current();
      return true;
    });
    return () => sub.remove();
  }, []);

  const step: Step | null = steps[at] ?? null;
  const transition = (initial: Step | null, target: Step | null): ContentTransform => {
    if (initial == null || target == null) {
      return { enter: { fade: { kind: 'tween', duration: 300 } }, exit: { fade: { kind: 'tween', duration: 300 } } };
    }
    return forward
      ? { enter: { slide: { by: 1, motion: slide }, fade }, exit: { slide: { by: -1, motion: slide }, fade } }
      : { enter: { slide: { by: -1, motion: slide }, fade }, exit: { slide: { by: 1, motion: slide }, fade } };
  };

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: T.bg,
        paddingTop: insets.top,
        paddingBottom: keyboard ? 0 : insets.bottom,
        paddingLeft: insets.left,
        paddingRight: insets.right,
      }}
    >
      <AnimatedContent targetState={step} contentKey={(s) => s ?? 'wait'} transitionSpec={transition}>
        {(s) => {
          switch (s) {
            case null:
              return <OnboardingWait phase={store.phase} home={store.server.pin != null} leave={leave} />;
            case 'found':
              return <FoundStep next={next} notThis={notThis} back={leave} />;
            case 'deal':
              return <DealStep back={steps.indexOf('deal') > 0 ? () => back() : null} step={dot('deal')} of={dots} agree={agreed} decline={leave} />;
            case 'you':
              return <YouStep back={back} step={dot('you')} of={dots} next={next} />;
            case 'firstAgent':
              return <FirstAgentFlow done={finish} />;
            case 'team':
              return <TeamStep step={dot('team')} of={dots} done={finish} />;
          }
        }}
      </AnimatedContent>
    </View>
  );
}

/** A step's frame: its bar, what scrolls, and its buttons at the bottom on the paper. */
function StepFrame({ bar, bottom, children }: { bar: ReactNode; bottom: ReactNode; children?: ReactNode }) {
  const T = useTheme();
  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: 24, paddingTop: 8 }}>{bar}</View>
      <ScrollView style={{ flex: 1, alignSelf: 'stretch' }} contentContainerStyle={{ paddingBottom: 20 }} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
      <View style={{ alignSelf: 'stretch', backgroundColor: T.bg, paddingHorizontal: 24, paddingTop: 8, paddingBottom: 8, alignItems: 'center', gap: 4 }}>{bottom}</View>
    </View>
  );
}

// MARK: waiting for the first snapshot

/**
 * Until the first snapshot. Never a dead end: when the Tucano doesn't answer (it's off, the phone
 * is away from the home Wi-Fi, the address changed), it says so after a few seconds, with a way back.
 */
function OnboardingWait({ phase, home, leave }: { phase: Phase; home: boolean; leave: () => void }) {
  const T = useTheme();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 8000);
    return () => clearTimeout(timer);
  }, []);
  const still = reduceMotion();
  const b = useRef(new Animated.Value(0.97)).current;
  useEffect(() => {
    if (still) return;
    const ease = Easing.bezier(0.4, 0, 0.2, 1);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(b, { toValue: 1.04, duration: 1400, easing: ease, useNativeDriver: true }),
        Animated.timing(b, { toValue: 0.97, duration: 1400, easing: ease, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [b, still]);
  // Not there yet: it said it can't reach the Tucano, or it has been trying for a while.
  const stuck = phase === 'offline' || (phase === 'connecting' && slow);
  const title =
    phase === 'signedOut'
      ? t('O acesso a este Tucano não vale mais')
      : stuck
        ? home ? t('Não achei seu computador') : t('Seu Tucano não respondeu')
        : home ? t('Procurando seu computador…') : t('Abrindo seu Tucano…');
  const subtitle =
    phase === 'signedOut'
      ? t('Peça um novo convite, ou conecte de novo com o QR code.')
      : stuck
        ? home
          ? t('Deixe o celular no mesmo Wi-Fi do computador, com o computador ligado e o Tucano aberto. Se o computador mudou de rede, volte e leia o QR de novo.')
          : t('Veja se o celular está na internet. Continuo tentando enquanto isso.')
        : t('Só um instante.');
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <View style={{ flex: 1 }} />
      <ToucanOnBlob blob={150} toucan={110} shape={BlobShape.small} style={{ transform: [{ scale: still ? 1 : b }] }} />
      <View style={{ paddingHorizontal: 32, paddingTop: 22, alignItems: 'center', gap: 8 }}>
        <Text style={[display(24, 'black'), { color: T.text, textAlign: 'center' }]}>{title}</Text>
        <Text style={[body(15), { color: T.text2, textAlign: 'center' }]}>{subtitle}</Text>
      </View>
      {phase !== 'signedOut' ? (
        <View style={{ marginTop: 22, width: 22, height: 22, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={T.text3} size={Platform.OS === 'android' ? 22 : 'small'} />
        </View>
      ) : null}
      <View style={{ flex: 1 }} />
      <AnimatedVisibility visible={stuck || phase === 'signedOut'} style={{ alignSelf: 'stretch' }}>
        <QuietButton title={t('Voltar')} style={{ marginHorizontal: 24, marginBottom: 8 }} onClick={leave} />
      </AnimatedVisibility>
    </View>
  );
}

// MARK: Achamos seu Tucano

function FoundStep({ next, notThis, back }: { next: () => void; notThis: () => void; back: () => void }) {
  const store = useStore();
  const T = useTheme();
  const team = store.team;
  const home = store.server.pin != null;
  // On a computer at home it's the person's own Tucano, maybe with no team at all: no talk of one.
  const found = home
    ? team.length === 0 ? t('Ele está no seu computador e pronto pra ganhar agentes.') : t('Ele está no seu computador, com seus agentes.')
    : team.length === 0 ? t('Ele está no ar e pronto pra ganhar um time.') : t('Ele está no ar, com o time pronto pra trabalhar.');
  // Where it runs: Tucano Pro (hosted for you), a computer at home, or a server of one's own.
  const place =
    parseURI(store.server.origin)?.host?.endsWith('.pro.tucano.sh') === true
      ? t('Tucano Pro · no ar')
      : home ? t('No seu computador · no ar') : t('No seu servidor · no ar');
  const role = store.isOwner ? 'owner' : store.me?.role ?? 'member';
  const roleIcon: IconName = role === 'owner' ? Icons.WorkspacePremium : role === 'admin' ? Icons.AdminPanelSettings : Icons.Person;
  const roleTitle = role === 'owner' ? t('Você entra como dono') : role === 'admin' ? t('Você entra como admin') : t('Você entra como membro');
  const roleDetail =
    role === 'owner' && home
      ? t('Suas conversas e aprovações, aqui no celular')
      : role === 'owner'
        ? t('Quem cria agentes e chama o time é você')
        : role === 'admin'
          ? t('Você também cria agentes e chama o time')
          : t('Você conversa com os agentes e o time');
  const teamTitle = team.length === 0 ? t('Nenhum agente ainda') : team.length === 1 ? t('1 agente no time') : t('%lld agentes no time', team.length);
  const teamDetail =
    team.length === 0
      ? store.isAdmin ? t('A gente monta o primeiro junto, em 1 minuto') : t('Quem cuida do Tucano cria os agentes')
      : listAnd(team.slice(0, 4).map((it) => it.name));

  return (
    <StepFrame
      bar={<OnboardingBar back={back} />}
      bottom={
        <>
          <BigButton title={t('Conectar')} onClick={next} />
          <QuietButton title={t('Não é esse')} onClick={notThis} />
        </>
      }
    >
      <View style={{ alignSelf: 'stretch', paddingHorizontal: 24, alignItems: 'center' }}>
        <View style={{ marginTop: 30, width: 180, height: 180 }}>
          <ToucanOnBlob blob={180} toucan={132} shape={BlobShape.small} />
          <View
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
            style={{ position: 'absolute', right: 4, bottom: 6, width: 46, height: 46, borderRadius: 23, backgroundColor: T.good, borderWidth: 4, borderColor: T.bg, alignItems: 'center', justifyContent: 'center' }}
          >
            <Icon name={Icons.Check} size={24} color="#ffffff" />
          </View>
        </View>
        <Text style={[display(34, 'black'), { color: T.text, textAlign: 'center', marginTop: 30 }]}>{t('Achamos seu Tucano')}</Text>
        <Text style={[body(16), { color: T.text2, textAlign: 'center', marginTop: 10 }]}>{found}</Text>
        <View style={{ marginTop: 28, alignSelf: 'stretch', backgroundColor: T.panel, borderRadius: 26, paddingHorizontal: 18, paddingVertical: 6 }}>
          <FoundRow title={store.server.name} detail={place}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: T.good }} />
          </FoundRow>
          <View style={{ alignSelf: 'stretch', height: 1, backgroundColor: T.bg }} />
          <FoundRow title={roleTitle} detail={roleDetail}>
            <Icon name={roleIcon} size={20} color={T.actionText} />
          </FoundRow>
          <View style={{ alignSelf: 'stretch', height: 1, backgroundColor: T.bg }} />
          <FoundRow title={teamTitle} detail={teamDetail}>
            {team.length === 0 ? <Icon name={Icons.FilterNone} size={20} color={T.text2} /> : <FaceStack agents={team} size={30} max={3} ring={T.panel} />}
          </FoundRow>
        </View>
      </View>
    </StepFrame>
  );
}

function FoundRow({ title, detail, children }: { title: string; detail: string; children?: ReactNode }) {
  const T = useTheme();
  return (
    <View accessible style={{ alignSelf: 'stretch', minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      {/* Compose gives the icon 22 wide and no more: a face stack stays inside it, under nothing. */}
      <View style={{ width: 22, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>{children}</View>
      <View style={{ flex: 1, gap: 1 }}>
        <Text numberOfLines={1} ellipsizeMode="tail" style={[body(15, 'bold'), { color: T.text }]}>{title}</Text>
        <Text numberOfLines={2} ellipsizeMode="tail" style={[body(13), { color: T.text3 }]}>{detail}</Text>
      </View>
    </View>
  );
}

// MARK: O combinado

/** What goes to the AI providers, who decides, and the respect: the agreement before the tabs. */
function DealStep({ back, step, of, agree, decline }: { back: (() => void) | null; step: number; of: number; agree: () => void; decline: () => void }) {
  const T = useTheme();
  return (
    <StepFrame
      bar={<OnboardingBar back={back} step={step} of={of} />}
      bottom={
        <>
          <Pressable
            onPress={() => {
              void Linking.openURL(Help.privacy).catch(() => {});
            }}
            accessibilityRole="button"
            style={{ minHeight: 44, paddingHorizontal: 8, paddingBottom: 2, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={[body(14, 'semibold'), { color: T.actionText }]}>{t('Ler a política de privacidade')}</Text>
          </Pressable>
          <BigButton title={t('Combinado, continuar')} onClick={agree} />
          <QuietButton title={t('Agora não')} onClick={decline} />
        </>
      }
    >
      <View style={{ paddingHorizontal: 24 }}>
        <Headline title={t('O combinado')} subtitle={t('Quatro coisas antes de começar. Leva 20 segundos.')} style={{ marginTop: 26 }} />
        <View style={{ marginTop: 26, gap: 22 }}>
          <Point
            icon={Icons.AutoAwesome}
            tint={T.agentText('violet')}
            fill={T.agentSoft('violet')}
            title={t('Seus agentes são IA')}
            text={t('O que você manda vai pros provedores de IA deste Tucano, como Anthropic, OpenAI ou Google, pra gerar as respostas.')}
          />
          <Point
            icon={Icons.AdminPanelSettings}
            tint={T.actionText}
            fill={T.accentSoft}
            title={t('Quem cuida do Tucano decide')}
            text={t('Os provedores e o que os agentes acessam são escolha do dono do time.')}
          />
          <Point icon={Icons.Lock} tint={T.agentText('teal')} fill={T.agentSoft('teal')} title={t('Sem anúncio, sem rastreamento')} text={t('O app só fala com o seu Tucano.')} />
          <Point
            icon={Icons.Flag}
            tint={T.danger}
            fill={alpha(T.danger, 0.14)}
            title={t('Respeito, sem exceção')}
            text={t('Conteúdo ofensivo ou abusivo tira o acesso. Pra denunciar algo, toque e segure.')}
          />
        </View>
      </View>
    </StepFrame>
  );
}

function Point({ icon, tint, fill, title, text }: { icon: IconName; tint: Color; fill: Color; title: string; text: string }) {
  const T = useTheme();
  return (
    <View accessible style={{ alignSelf: 'stretch', flexDirection: 'row', gap: 14 }}>
      <View style={{ width: 44, height: 44, backgroundColor: fill, borderRadius: 15, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={22} color={tint} />
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={[body(17, 'bold'), { color: T.text }]}>{title}</Text>
        <Text style={[body(15, 'normal', 21), { color: T.text2 }]}>{text}</Text>
      </View>
    </View>
  );
}

// MARK: Primeiro, você

/** BigField, with a handle on its text field: the name moves the focus on to the space (FocusDirection.Down). */
function StepField({
  placeholder,
  value,
  onValueChange,
  style,
  capitalization = 'words',
  imeAction = 'done',
  onDone = () => {},
  inputRef,
}: {
  placeholder: string;
  value: string;
  onValueChange: (v: string) => void;
  style?: StyleProp<ViewStyle>;
  capitalization?: Capitalization;
  imeAction?: ImeAction;
  onDone?: () => void;
  inputRef?: Ref<ComponentRef<typeof TextInput>>;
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
        inputRef={inputRef}
        submitBehavior={imeAction === 'next' ? 'submit' : 'blurAndSubmit'}
      />
    </View>
  );
}

function YouStep({ back, step, of, next }: { back: () => void; step: number; of: number; next: () => void }) {
  const store = useStore();
  const T = useTheme();
  const uses: [string, string][] = [
    [t('Minha empresa'), t('Uso o Tucano pra minha empresa.')],
    [t('Meu trabalho'), t('Uso o Tucano pro meu trabalho.')],
    [t('Clientes'), t('Uso o Tucano pra atender meus clientes.')],
    [t('Vida pessoal'), t('Uso o Tucano na minha vida pessoal.')],
  ];
  const asksName = store.you != null;
  const [name, setName] = useState(() => store.me?.name ?? '');
  // A new server names its space after the person ("Eduardo"): that's no name yet.
  const [space, setSpace] = useState(() => (spaceIsDefault(store) ? '' : store.settings.workspaceName));
  const [use, setUse] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const ready = !asksName || name.trim().length > 0;
  const nameField = useRef<ComponentRef<typeof TextInput>>(null);
  const spaceField = useRef<ComponentRef<typeof TextInput>>(null);
  useEffect(() => {
    if (asksName && name.length === 0) {
      try {
        nameField.current?.focus();
      } catch {}
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const save = () => {
    if (!ready || busy) return;
    setBusy(true);
    setProblem(null);
    Keyboard.dismiss();
    const n = name.trim();
    const sp = space.trim();
    store.launch(async () => {
      try {
        if (asksName && (n !== store.me?.name || store.needsName)) await store.setMyName(n, store.me?.about ?? '');
        if (store.isAdmin) {
          const patch: Record<string, JSON> = {};
          if (sp.length > 0 && sp !== store.settings.workspaceName) patch.workspaceName = sp;
          // What it's for, as a line of the Tucano's context: only when that's still empty.
          const context = str(store.settings.raw.context)?.trim() ?? '';
          if (use != null && context.length === 0) patch.context = uses[use][1];
          // Here, not as the tabs' banner later: a refusal shows under the fields.
          if (Object.keys(patch).length > 0) {
            try {
              await store.request('updateSettings', { patch });
            } catch (e) {
              if (e instanceof Refusal) throw new Refusal(t('Não consegui salvar a configuração.') + ' ' + e.why);
              throw e;
            }
          }
        }
        setBusy(false);
        next();
      } catch (e) {
        setProblem(e instanceof Error ? e.message : null);
        setBusy(false);
      }
    });
  };

  return (
    <StepFrame
      bar={<OnboardingBar back={back} step={step} of={of} />}
      bottom={<BigButton title={t('Continuar')} style={{ opacity: ready ? 1 : 0.5 }} enabled={!busy && ready} busy={busy} onClick={save} />}
    >
      <View style={{ paddingHorizontal: 24 }}>
        <Headline title={t('Primeiro, você')} subtitle={t('Os agentes usam isso pra saber com quem falam e pra quem trabalham.')} style={{ marginTop: 26 }} />
        {asksName ? (
          <>
            <FieldLabel text={t('Como te chamam?')} style={{ marginTop: 26 }} />
            <StepField
              placeholder={t('Seu nome')}
              value={name}
              onValueChange={setName}
              style={{ marginTop: 8 }}
              inputRef={nameField}
              imeAction={store.isAdmin ? 'next' : 'go'}
              onDone={() => {
                if (store.isAdmin) spaceField.current?.focus();
                else save();
              }}
            />
          </>
        ) : null}
        {store.isAdmin ? (
          <>
            <FieldLabel text={t('Como se chama seu espaço?')} style={{ marginTop: asksName ? 18 : 26 }} />
            <StepField
              placeholder={t('Ex.: Agência Norte')}
              value={space}
              onValueChange={setSpace}
              style={{ marginTop: 8 }}
              inputRef={spaceField}
              capitalization="words"
              onDone={() => Keyboard.dismiss()}
            />
            <Text style={[body(13), { color: T.text3, marginTop: 6 }]}>{t('Aparece no topo do app e nos convites pro time.')}</Text>
            <FieldLabel text={t('Pra que você vai usar?')} style={{ marginTop: 20 }} />
            <Flow spacing={8} style={{ marginTop: 10 }}>
              {uses.map((u, i) => (
                <Chip key={i} title={u[0]} selected={use === i} onClick={() => setUse(use === i ? null : i)} />
              ))}
            </Flow>
          </>
        ) : null}
        {problem != null ? <ProblemLine text={problem} style={{ marginTop: 18 }} /> : null}
      </View>
    </StepFrame>
  );
}

function FieldLabel({ text, style }: { text: string; style?: StyleProp<ViewStyle> }) {
  const T = useTheme();
  return (
    <View style={style}>
      <Text style={[body(14, 'semibold'), { color: T.text2 }]}>{text}</Text>
    </View>
  );
}

// MARK: Conheça o time

const PAGE = 300;
const PAGE_SPACING = 14;

function TeamStep({ step, of, done }: { step: number; of: number; done: () => void }) {
  const store = useStore();
  const T = useTheme();
  const team = store.team;
  const first = store.me?.firstName ?? '';
  const hello = first.length === 0 ? t('Esse é o seu time.') : t('Oi, %@!\nEsse é o seu time.', first);
  const others = store.people.filter((it) => it.id !== store.you && it.name.length > 0);
  const [page, setPage] = useState(0);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const p = Math.round(e.nativeEvent.contentOffset.x / (PAGE + PAGE_SPACING));
    if (p !== page) setPage(p);
  };

  return (
    <StepFrame bar={<OnboardingBar step={step} of={of} skip={done} />} bottom={<BigButton title={t('Começar')} onClick={done} />}>
      <Text style={[display(32, 'black'), { color: T.text, paddingHorizontal: 24, paddingTop: 22 }]}>{hello}</Text>
      <Text style={[body(16), { color: T.text2, paddingHorizontal: 24, paddingTop: 10 }]}>
        {t('Cada agente faz uma coisa bem. Fale com eles como falaria com um colega.')}
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={PAGE + PAGE_SPACING}
        snapToAlignment="start"
        decelerationRate="fast"
        disableIntervalMomentum
        onScroll={onScroll}
        scrollEventThrottle={16}
        style={{ marginTop: 24 }}
        contentContainerStyle={{ paddingHorizontal: 24, gap: PAGE_SPACING, alignItems: 'flex-start' }}
      >
        {team.map((a) => (
          <AgentCard key={a.id} agent={a} style={{ width: PAGE }} />
        ))}
      </ScrollView>
      {team.length > 1 ? (
        <View
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
          style={{ alignSelf: 'stretch', paddingTop: 16, flexDirection: 'row', justifyContent: 'center', gap: 6 }}
        >
          {team.map((a, i) => (
            <PageDot key={a.id} on={i === Math.min(page, team.length - 1)} />
          ))}
        </View>
      ) : null}
      {others.length > 0 ? (
        <View style={{ paddingHorizontal: 24, paddingTop: 22, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ flexDirection: 'row' }}>
            {others.slice(0, 3).map((p, i) => (
              // The ring over the face's edge, as Compose's border (which takes no room).
              <View key={p.id} style={{ marginLeft: i === 0 ? 0 : -10 }}>
                <PersonFace person={p} size={34} />
                <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderWidth: 2, borderColor: T.bg, borderRadius: 17 }} />
              </View>
            ))}
          </View>
          <Text style={[body(14), { color: T.text2, flex: 1 }]}>{alsoHere(others)}</Text>
        </View>
      ) : null}
    </StepFrame>
  );
}

/** A page's dot: the current one a longer dash (animateDpAsState, spring()). */
function PageDot({ on }: { on: boolean }) {
  const T = useTheme();
  const w = useRef(new Animated.Value(on ? 18 : 6)).current;
  useEffect(() => {
    const a = animate(w, on ? 18 : 6, { kind: 'spring' }, false);
    a.start();
    return () => a.stop();
  }, [on, w]);
  return <Animated.View style={{ width: w, height: 6, borderRadius: 3, backgroundColor: on ? T.ink : T.track }} />;
}

/** "Eduardo, Ana e Rafa também estão aqui." */
function alsoHere(others: readonly Person[]): string {
  const names = others.map((it) => it.firstName);
  if (names.length === 1) return t('%@ também está aqui.', names[0]);
  if (names.length <= 3) return t('%@ também estão aqui.', listAnd(names));
  return t('%@ e mais %lld também estão aqui.', names.slice(0, 3).join(', '), names.length - 3);
}

/** An agent of the team, as the invitee meets it: its face, name, role, and what to ask it. */
function AgentCard({ agent, style }: { agent: Agent; style?: StyleProp<ViewStyle> }) {
  const T = useTheme();
  const tint = T.agentText(agent.color, agent.customColor);
  return (
    <View accessible style={[{ backgroundColor: T.agentSoft(agent.color, agent.customColor), borderRadius: 32, padding: 22 }, style]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <View style={[{ width: 76, height: 76, borderRadius: 76 * 0.3, backgroundColor: T.agent(agent.color, agent.customColor) }, shadow(10, T.agent(agent.color, agent.customColor))]}>
          <AgentFace agent={agent} size={76} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text numberOfLines={1} ellipsizeMode="tail" style={[display(26, 'black'), { color: T.text }]}>{agent.name}</Text>
          {agent.role.length > 0 ? (
            <Text numberOfLines={2} ellipsizeMode="tail" style={[body(14, 'semibold'), { color: tint }]}>{agent.role}</Text>
          ) : null}
        </View>
      </View>
      <Text style={[body(12, 'bold'), { letterSpacing: 0.6, color: tint, marginTop: 18 }]}>{t('Peça coisas como').toUpperCase()}</Text>
      <View style={{ marginTop: 10, gap: 8 }}>
        {Suggestions.examples(agent).map((e, i) => (
          <Text
            key={i}
            style={[
              body(14, 'normal', 19),
              {
                color: T.text,
                alignSelf: 'stretch',
                backgroundColor: T.raised,
                borderTopLeftRadius: 16,
                borderTopRightRadius: 16,
                borderBottomRightRadius: 16,
                borderBottomLeftRadius: 4,
                overflow: 'hidden',
                paddingHorizontal: 14,
                paddingVertical: 11,
              },
            ]}
          >
            {e}
          </Text>
        ))}
      </View>
    </View>
  );
}
