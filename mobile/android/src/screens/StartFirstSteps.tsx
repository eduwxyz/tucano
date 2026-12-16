import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, AppState, LayoutAnimation, Linking, Platform, Pressable, Text, View } from 'react-native';
import * as Application from 'expo-application';
import * as N from 'expo-notifications';
import { bool, obj } from '../core/Models';
import { Route } from '../app/Nav';
import { Notifications } from '../app/Notifications';
import { type Store, useStore } from '../app/Store';
import { Icon, Icons } from '../ui/Design';
import { t } from '../ui/L10n';
import { Sheet } from '../ui/Scaffolds';
import { body, display, useTheme } from '../ui/Theme';
import { FirstAgentBack, FirstAgentFlow } from './StartFirstAgent';
import { AnimatedVisibility, animate, pullUp } from './StartPieces';

/**
 * An owner's first days: what's left to set the Tucano up, on Hoje until done or hidden. It decides
 * by itself whether to show: admins only, while a step is left, unless hidden. (FirstSteps.swift)
 */
export function FirstSteps() {
  const store = useStore();
  if (store.isAdmin && store.phase !== 'connecting') return <FirstStepsCard store={store} hiddenKey={`first-steps-hidden-${store.server.id}`} />;
  return null;
}

type FirstStep = 'ai' | 'agent' | 'task' | 'invite' | 'tool' | 'alerts';
const allSteps: readonly FirstStep[] = ['ai', 'agent', 'task', 'invite', 'tool', 'alerts'];

/** The app's preferences ("app"), as AsyncStorage keeps them here (Root's "app:" keys). */
const pref = (key: string) => `app:${key}`;

function FirstStepsCard({ store, hiddenKey }: { store: Store; hiddenKey: string }) {
  const T = useTheme();
  // Read from the storage: until both are in, nothing shows (the Kotlin reads them right away).
  const [hidden, setHidden] = useState<boolean | null>(null);
  const [alerts, setAlerts] = useState<boolean | null>(null);
  const [makingAgent, setMakingAgent] = useState(false);

  useEffect(() => {
    let alive = true;
    setHidden(null);
    AsyncStorage.getItem(pref(hiddenKey))
      .then((v) => {
        if (alive) setHidden(v === 'true');
      })
      .catch(() => {
        if (alive) setHidden(false);
      });
    return () => {
      alive = false;
    };
  }, [hiddenKey]);

  const recheck = useCallback(() => {
    void notificationsOn().then(setAlerts);
  }, []);
  // Back from the phone's settings, where the notifications may have been turned on.
  useEffect(() => {
    recheck();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') recheck();
    });
    return () => sub.remove();
  }, [recheck]);

  // The AI is the person's own (not one that comes with the Tucano), on a server that says which harnesses it has.
  const engines = obj(store.settings.raw.engines);
  const needsAi = bool(store.settings.raw.managedLlm) !== true && engines != null;
  // Some harness is signed in, so the agents have an AI to think with.
  const aiConnected = engines == null || Object.values(engines).some((it) => bool(obj(it)?.loggedIn) === true);
  // Something I wrote in a conversation with the team (the Tuca's, where agents get made, doesn't count).
  const askedSomething = (() => {
    const tuca = new Set(store.conversations.filter((it) => !it.isChannel && store.agent(it.name)?.kind === 'tuca').map((it) => it.id));
    for (const m of store.messages.values()) if (store.isMine(m.author) && !tuca.has(m.conversationId)) return true;
    return false;
  })();

  const isDone = (s: FirstStep): boolean => {
    switch (s) {
      case 'ai':
        return aiConnected;
      case 'agent':
        return store.team.length > 0;
      case 'task':
        return askedSomething;
      case 'invite':
        return store.people.length > 1;
      case 'tool':
        return store.connectors.some((it) => it.status === 'connected');
      case 'alerts':
        return alerts === true;
    }
  };

  const go = (s: FirstStep) => {
    switch (s) {
      case 'ai':
        store.go(Route.Advanced);
        return;
      case 'agent':
        setMakingAgent(true);
        return;
      case 'task':
        store.launch(async () => {
          const a = store.team[0];
          const c = a != null ? await store.dm(a) : null;
          if (c != null) store.go(Route.Chat(c));
          else setMakingAgent(true);
        });
        return;
      // The invite maker lives in Pessoas (People.kt).
      case 'invite':
        store.go(Route.People);
        return;
      case 'tool':
        store.go(Route.Connectors);
        return;
      case 'alerts':
        void (async () => {
          const asked = (await AsyncStorage.getItem(pref('asked-notifications')).catch(() => null)) === 'true';
          const status = await N.getPermissionsAsync().catch(() => null);
          const canAsk = Platform.OS === 'android' ? Number(Platform.Version) >= 33 : status?.status === 'undetermined';
          if (canAsk && !asked && !(await Notifications.allowed())) {
            void AsyncStorage.setItem(pref('asked-notifications'), 'true').catch(() => {});
            try {
              await Notifications.request();
              store.registerPush();
            } catch {}
            recheck();
          } else {
            // Said no before: only the phone's settings can change it now.
            openNotificationSettings();
          }
        })();
        return;
    }
  };

  // An older server has no one else to invite; a Tucano whose AI comes with it has nothing to connect.
  const steps = allSteps.filter((it) => (it !== 'invite' || store.you != null) && (it !== 'ai' || needsAi));
  const done = steps.filter(isDone).length;
  const next = steps.find((it) => !isDone(it)) ?? null;

  // The card's size follows its rows (animateContentSize(spring())).
  const shape = `${done}/${steps.length}/${next ?? ''}`;
  const lastShape = useRef(shape);
  if (lastShape.current !== shape) {
    lastShape.current = shape;
    LayoutAnimation.configureNext({ duration: 300, update: { type: LayoutAnimation.Types.spring, springDamping: 1 } });
  }

  const progress = useRef(new Animated.Value(done / Math.max(steps.length, 1))).current;
  useEffect(() => {
    const a = animate(progress, done / Math.max(steps.length, 1), { kind: 'spring' }, false);
    a.start();
    return () => a.stop();
  }, [done, steps.length, progress]);

  // A sheet is a Modal, which takes Android's back first: the agent being born hands its own back here.
  const birthBack = useRef<(() => void) | null>(null);
  const [inBirth, setInBirth] = useState(false);
  const handBack = useCallback((b: (() => void) | null) => {
    birthBack.current = b;
    setInBirth(b != null);
  }, []);

  if (hidden == null || alerts == null) return null;

  return (
    <>
      <AnimatedVisibility visible={!hidden && next != null} scale={0.98}>
        <View style={{ alignSelf: 'stretch', backgroundColor: T.panel, borderRadius: 28, padding: 18 }}>
          <View style={{ alignSelf: 'stretch', minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={[display(21, 'black'), { color: T.text, flex: 1 }]}>{t('Primeiros passos')}</Text>
            <Text style={[body(14, 'bold'), { color: T.actionText }]}>{t('%lld de %lld', done, steps.length)}</Text>
            <Pressable
              onPress={() => {
                setHidden(true);
                void AsyncStorage.setItem(pref(hiddenKey), 'true').catch(() => {});
              }}
              accessibilityRole="button"
              accessibilityLabel={t('Esconder')}
              style={{ transform: [{ translateX: 10 }], width: 44, height: 44, borderRadius: 22, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}
            >
              <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: T.chip, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={Icons.Close} size={14} color={T.text3} />
              </View>
            </Pressable>
          </View>
          <View
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
            style={{ marginTop: 4, alignSelf: 'stretch', height: 6, borderRadius: 3, backgroundColor: T.chip, overflow: 'hidden' }}
          >
            <Animated.View
              style={{ height: 6, borderRadius: 3, backgroundColor: T.action, width: progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'], extrapolate: 'clamp' }) }}
            />
          </View>
          <View style={{ marginTop: 10 }}>
            {steps.map((s) => (
              <StepRow key={s} title={title(s)} subtitle={subtitle(s)} done={isDone(s)} next={s === next} onClick={() => go(s)} />
            ))}
          </View>
        </View>
      </AnimatedVisibility>

      {makingAgent ? (
        <Sheet
          onDismiss={() => setMakingAgent(false)}
          cancel={null}
          dismissable={!inBirth}
          onCancel={() => {
            if (birthBack.current != null) birthBack.current();
            else setMakingAgent(false);
          }}
        >
          <View style={[{ flex: 1 }, pullUp(44)]}>
            <FirstAgentBack.Provider value={handBack}>
              <FirstAgentFlow
                done={() => {
                  handBack(null);
                  setMakingAgent(false);
                }}
              />
            </FirstAgentBack.Provider>
          </View>
        </Sheet>
      ) : null}
    </>
  );
}

function StepRow({ title, subtitle, done, next, onClick }: { title: string; subtitle: string; done: boolean; next: boolean; onClick: () => void }) {
  const T = useTheme();
  if (done) {
    const state = t('Feito');
    return (
      <View accessible accessibilityLabel={title} accessibilityValue={{ text: state }} style={{ alignSelf: 'stretch', minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: T.good, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={Icons.Check} size={15} color="#ffffff" />
        </View>
        <Text style={[body(15), { color: T.text3, textDecorationLine: 'line-through', flex: 1 }]}>{title}</Text>
      </View>
    );
  }
  return (
    <Pressable
      onPress={onClick}
      accessibilityRole="button"
      style={{
        alignSelf: 'stretch',
        marginVertical: next ? 2 : 0,
        borderRadius: 18,
        overflow: 'hidden',
        backgroundColor: next ? T.accentSoft : 'transparent',
        minHeight: next ? 58 : 50,
        paddingHorizontal: next ? 10 : 0,
        paddingVertical: next ? 8 : 0,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
      }}
    >
      <View style={{ width: 26, height: 26, borderRadius: 13, borderWidth: 2.5, borderColor: next ? T.action : T.track }} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={[body(15, next ? 'bold' : 'semibold'), { color: T.text }]}>{title}</Text>
        {next ? <Text style={[body(13), { color: T.text2 }]}>{subtitle}</Text> : null}
      </View>
      <Icon name={Icons.AutoMirrored.Rounded.KeyboardArrowRight} size={22} color={next ? T.actionText : T.text3} />
    </Pressable>
  );
}

function title(s: FirstStep): string {
  switch (s) {
    case 'ai':
      return t('Conectar a sua IA');
    case 'agent':
      return t('Montar o primeiro agente');
    case 'task':
      return t('Pedir a primeira tarefa');
    case 'invite':
      return t('Chamar alguém do time');
    case 'tool':
      return t('Ligar uma ferramenta: Gmail, Drive, Agenda');
    case 'alerts':
      return t('Saber quando um agente terminar');
  }
}

function subtitle(s: FirstStep): string {
  switch (s) {
    case 'ai':
      return t('Claude, ChatGPT, Gemini…: os agentes pensam com a assinatura que você já tem');
    case 'agent':
      return t('Você escolhe o que ele faz, a Tuca monta');
    case 'task':
      return t('Peça algo a um agente, ele começa na hora');
    case 'invite':
      return t('Cada pessoa ganha conversas próprias');
    case 'tool':
      return t('Os agentes passam a usar seus e-mails, arquivos e a agenda');
    case 'alerts':
      return t('Um aviso no celular quando a resposta chegar');
  }
}

/**
 * Notifications on for this app: the permission (Android 13+) and the app's switch in the settings
 * (on Android, expo-notifications' "granted" is NotificationManagerCompat's areNotificationsEnabled).
 */
async function notificationsOn(): Promise<boolean> {
  return Notifications.allowed();
}

/** The app's notification settings (Settings.ACTION_APP_NOTIFICATION_SETTINGS), or its page in the settings. */
function openNotificationSettings(): void {
  if (Platform.OS === 'android' && Application.applicationId != null) {
    Linking.sendIntent('android.settings.APP_NOTIFICATION_SETTINGS', [{ key: 'android.provider.extra.APP_PACKAGE', value: Application.applicationId }]).catch(() => {
      void Linking.openSettings().catch(() => {});
    });
    return;
  }
  void Linking.openSettings().catch(() => {});
}
