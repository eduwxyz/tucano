import { useEffect, useMemo, useRef, useState } from 'react';
import { useKeyboardHeight } from '../ui/Scaffolds';
import { Keyboard, Platform, Pressable, Text, View, type GestureResponderEvent } from 'react-native';
import { Image } from 'expo-image';
import { Route, useNav, useTabShown } from '../app/Nav';
import { Refusal, useStore } from '../app/Store';
import type { Agent, JSON, Message } from '../core/Models';
import { Card, Icon, Icons, Pill } from '../ui/Design';
import { t } from '../ui/L10n';
import { BarAction, Confirm, Empty, Screen } from '../ui/Scaffolds';
import { body, useTheme } from '../ui/Theme';
import {
  FormButton,
  FormColumn,
  FormError,
  FormField,
  FormSection,
  FormSheet,
  DropdownMenu,
  MenuChoice,
  SmallButton,
  rememberHaptics,
} from './TeamKit';


/** An agent's computer: on or off, starting again, erasing it; the sites and apps it runs, to open or stop. (ComputerCard) */
export function ComputerCard({ agent }: { agent: Agent }) {
  const store = useStore();
  const T = useTheme();
  const [erasing, setErasing] = useState(false);
  const info = store.computers[agent.id] ?? null;
  const action = (id: string) => store.launch(() => store.perform('computerAction', { agentId: agent.id, action: id }, t('Não consegui.')));
  const services = info?.services ?? [];
  const detail = info?.detail;
  return (
    <>
      <Card style={{ alignSelf: 'stretch', gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Icon name={Icons.DesktopWindows} size={20} color={T.accent} />
          <Text style={[body(17, 'semibold'), { color: T.text, paddingLeft: 8, flex: 1 }]}>{t('Computador')}</Text>
          <Pill text={computerWord(info?.state ?? null)} color={info?.state === 'running' ? T.good : info?.state === 'error' ? T.danger : T.text3} />
        </View>
        {detail != null && detail.length > 0 ? <Text style={[body(12), { color: T.text3 }]}>{detail}</Text> : null}
        {services.length > 0 ? (
          <View style={{ gap: 8 }}>
            {services.map((s) => (
              <View key={s.name} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: s.running === false ? T.text3 : T.good }} />
                <View style={{ flex: 1, gap: 1 }}>
                  <Text style={[body(15, 'medium'), { color: T.text }]}>{s.name}</Text>
                  <Text style={[body(12), { color: T.text3 }]}>{t('porta %lld', s.port)}</Text>
                </View>
                {s.running !== false ? (
                  <>
                    <SmallButton title={t('Abrir')} prominent onClick={() => { store.page = store.reachable(s.url ?? `http://127.0.0.1:${s.port}/`); }} />
                    <SmallButton
                      title={t('Parar')}
                      onClick={() => store.launch(() => store.perform('stopService', { agentId: agent.id, name: s.name }, t('Não consegui parar.')))}
                    />
                  </>
                ) : null}
              </View>
            ))}
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {info?.state !== 'running' ? <SmallButton title={t('Ligar')} icon={Icons.PowerSettingsNew} onClick={() => action('start')} /> : null}
          <SmallButton title={t('Reiniciar')} icon={Icons.Refresh} onClick={() => action('restart')} />
          {agent.computerKind !== 'mac' ? <SmallButton title={t('Apagar')} icon={Icons.Delete} destructive onClick={() => setErasing(true)} /> : null}
        </View>
      </Card>
      {erasing ? (
        <Confirm
          title={t('Apagar o computador de %@?', agent.name)}
          message={t('Tudo o que está nele some; ele começa do zero na próxima vez.')}
          action={t('Apagar')}
          destructive
          onDismiss={() => setErasing(false)}
          onConfirm={() => action('erase')}
        />
      ) : null}
    </>
  );
}

function computerWord(s: string | null): string {
  switch (s) {
    case 'running': return t('ligado');
    case 'starting': return t('ligando');
    case 'stopped':
    case 'off': return t('desligado');
    case 'error': return t('com erro');
    case 'no_docker': return t('sem Docker');
    case null: return t('desligado');
    default: return s;
  }
}

/**
 * A data: URL's picture, once per frame: the address to draw, and its size once drawn (null when
 * it isn't a picture, or didn't decode).
 */
function useFrame(dataUrl: string | null | undefined) {
  const uri = useMemo(() => {
    const s = dataUrl ?? null;
    if (s == null) return null;
    return s.indexOf(',') < 0 ? null : s;
  }, [dataUrl]);
  const [failed, setFailed] = useState<string | null>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const img = uri != null && failed !== uri ? uri : null;
  return {
    img,
    size,
    onLoad: (e: { source: { width: number; height: number } }) => setSize({ width: e.source.width, height: e.source.height }),
    onError: () => setFailed(uri),
  };
}

/** An agent's browser: what it's looking at now, live; taking it over. (BrowserCard) */
export function BrowserCard({ agent }: { agent: Agent }) {
  const store = useStore();
  const T = useTheme();
  const nav = useNav();
  const b = store.browsers[agent.id] ?? null;
  const frame = useFrame(b?.frame);
  if (b == null) return null;
  const drive = () => nav.open(Route.Browser(agent.id));
  const doing = b.doing;
  const line = doing != null ? [doing.label, doing.detail].filter((x): x is string => x != null).join(' ') : b.title ?? b.url ?? '';
  return (
    <Card style={{ alignSelf: 'stretch', gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Icon name={Icons.Explore} size={20} color={T.accent} />
        <Text style={[body(17, 'semibold'), { color: T.text, paddingLeft: 8, flex: 1 }]}>{t('Navegador')}</Text>
        {b.shown === true ? <Pill text={t('com você')} color={T.accent} /> : null}
      </View>
      {frame.img != null ? (
        <Pressable
          onPress={drive}
          style={{
            alignSelf: 'stretch', borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: T.border,
            aspectRatio: frame.size != null && frame.size.height > 0 ? frame.size.width / frame.size.height : 16 / 10,
          }}
        >
          <Image source={{ uri: frame.img }} contentFit="fill" onLoad={frame.onLoad} onError={frame.onError} style={{ flex: 1 }} />
        </Pressable>
      ) : null}
      <Text numberOfLines={2} ellipsizeMode="tail" style={[body(12), { color: T.text2 }]}>{line}</Text>
      <View style={{ flexDirection: 'row' }}>
        <SmallButton title={t('Assumir o navegador')} icon={Icons.TouchApp} onClick={drive} />
      </View>
    </Card>
  );
}

/** Driving the agent's browser from its picture: tap where to click, type, scroll; give it back. (BrowserScreen) */
export function BrowserScreen({ agentId }: { agentId: string }) {
  const store = useStore();
  const T = useTheme();
  const nav = useNav();
  const shown = useTabShown();
  const haptics = rememberHaptics();
  const keyboard = useKeyboardHeight();
  const agent = store.agent(agentId);
  const b = store.browsers[agentId] ?? null;
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null); // shown here, by the page
  const [clearing, setClearing] = useState(false);
  const [menu, setMenu] = useState(false);
  const [box, setBox] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const frame = useFrame(b?.frame);

  const input = (i: Record<string, JSON>) =>
    store.launch(async () => {
      try {
        await store.request('browserInput', { agentId, input: i });
        setError(null);
      } catch (e) {
        if (e instanceof Refusal) setError(t('O navegador não recebeu. %@', e.why));
        else throw e;
      }
    });
  const act = (action: string, failed: string) =>
    store.launch(async () => {
      try {
        await store.request('browserAction', { agentId, action });
        setError(null);
      } catch (e) {
        if (e instanceof Refusal) setError(`${failed} ${e.why}`);
        else throw e;
      }
    });
  const send = () => {
    if (text.length === 0) { input({ kind: 'key', key: 'Enter' }); return; }
    input({ kind: 'text', text });
    setText('');
  };

  // Taken over while on screen; given back when it goes.
  const latest = useRef({ act, store });
  latest.current = { act, store };
  useEffect(() => {
    if (!shown) return;
    latest.current.act('show', t('Não consegui assumir o navegador.'));
    return () => {
      const s = latest.current.store;
      s.launch(() => s.perform('browserAction', { agentId, action: 'hide' }, t('Não consegui devolver o navegador.')));
    };
  }, [agentId, shown]);

  // Where in the page a touch is, by where the picture lands when fit in the box.
  const spot = (tx: number, ty: number): { x: number; y: number } | null => {
    const size = frame.size;
    if (size == null) return null;
    const k = Math.min(box.width / Math.max(size.width, 1), box.height / Math.max(size.height, 1));
    const w = size.width * k;
    const h = size.height * k;
    return { x: (tx - (box.width - w) / 2) / w, y: (ty - (box.height - h) / 2) / h };
  };
  const inside = (p: { x: number; y: number }) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
  const edge = (v: number) => Math.min(1, Math.max(0, v));

  // A finger that stays is a tap; one that travels presses where it landed and drags. Its moves go at most every
  // 40 ms, the latest one each time. pageX, not locationX: over the picture the latter jumps between views.
  const finger = useRef<{ x: number; y: number; px: number; py: number; dragging: boolean; sent: number } | null>(null);
  const at = (f: { x: number; y: number; px: number; py: number }, n: GestureResponderEvent['nativeEvent']) => spot(f.x + n.pageX - f.px, f.y + n.pageY - f.py);
  const touch = {
    onStartShouldSetResponder: () => true,
    onResponderTerminationRequest: () => false,
    onResponderGrant: (e: GestureResponderEvent) => {
      const n = e.nativeEvent;
      finger.current = { x: n.locationX, y: n.locationY, px: n.pageX, py: n.pageY, dragging: false, sent: 0 };
    },
    onResponderMove: (e: GestureResponderEvent) => {
      const f = finger.current;
      const n = e.nativeEvent;
      if (f == null) return;
      const from = spot(f.x, f.y);
      if (from == null || !inside(from)) return;
      if (!f.dragging) {
        if (Math.hypot(n.pageX - f.px, n.pageY - f.py) <= 8) return;
        f.dragging = true;
        input({ kind: 'down', ...from, at: n.timestamp });
      }
      const to = at(f, n);
      if (to == null || n.timestamp - f.sent < 40) return;
      f.sent = n.timestamp;
      input({ kind: 'move', x: edge(to.x), y: edge(to.y), at: n.timestamp });
    },
    onResponderRelease: (e: GestureResponderEvent) => {
      const f = finger.current;
      finger.current = null;
      const to = f && at(f, e.nativeEvent);
      if (f == null || to == null) return;
      if (f.dragging) input({ kind: 'up', x: edge(to.x), y: edge(to.y), at: e.nativeEvent.timestamp });
      else if (inside(to)) {
        haptics.impact();
        input({ kind: 'click', ...to });
      }
    },
    onResponderTerminate: () => {
      const f = finger.current;
      finger.current = null;
      const p = f?.dragging ? spot(f.x, f.y) : null;
      if (p != null) input({ kind: 'up', x: edge(p.x), y: edge(p.y) });
    },
  };

  const sendLabel = t('Enviar');
  const more = t('Mais');
  return (
    <>
      <Screen title={t('Navegador de %@', agent?.name ?? '')} onBack={() => nav.back()} actions={<BarAction title={t('Devolver')} onClick={() => nav.back()} />}>
        <View style={{ flex: 1, padding: 16, paddingBottom: 16 + keyboard, gap: 12 }}>
          {frame.img != null ? (
            <View
              onLayout={(e) => setBox({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
              {...touch}
              style={{ flex: 1, alignSelf: 'stretch' }}
            >
              <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}>
                <Image source={{ uri: frame.img }} contentFit="contain" onLoad={frame.onLoad} onError={frame.onError} style={{ flex: 1 }} />
              </View>
            </View>
          ) : (
            <View style={{ flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' }}>
              <Empty title={t('Sem imagem da página ainda')} icon={Icons.Explore} />
            </View>
          )}
          <Text numberOfLines={1} ellipsizeMode="tail" style={[body(12), { color: T.text3 }]}>{b?.title ?? b?.url ?? ''}</Text>
          {error != null ? (
            <View style={{ alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Icon name={Icons.Warning} size={14} color={T.danger} />
              <Text style={[body(12), { color: T.danger, flexShrink: 1 }]}>{error}</Text>
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ flex: 1, minHeight: 40, backgroundColor: T.panel, borderRadius: 10, borderWidth: 1, borderColor: T.border, paddingHorizontal: 9 /* 10 less the border */, justifyContent: 'center' }}>
              <FormField
                value={text}
                onValueChange={setText}
                placeholder={t('Digitar na página')}
                capitalization="none"
                autoCorrect={false}
                imeAction="send"
                onSubmit={send}
              />
            </View>
            <Pressable
              onPress={send}
              accessibilityRole="button"
              accessibilityLabel={sendLabel}
              style={{ width: 40, height: 40, borderRadius: 20, overflow: 'hidden', backgroundColor: T.action, alignItems: 'center', justifyContent: 'center' }}
            >
              <Icon name={Icons.AutoMirrored.Rounded.KeyboardReturn} size={20} color="#ffffff" />
            </Pressable>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <SmallButton title={t('Subir')} icon={Icons.ArrowUpward} onClick={() => input({ kind: 'scroll', dy: -500 })} />
            <SmallButton title={t('Descer')} icon={Icons.ArrowDownward} onClick={() => input({ kind: 'scroll', dy: 500 })} />
            <SmallButton title={t('Tab')} icon={Icons.AutoMirrored.Rounded.KeyboardTab} onClick={() => input({ kind: 'key', key: 'Tab' })} />
            <View style={{ flex: 1 }} />
            <View>
              <Pressable
                onPress={() => setMenu(true)}
                accessibilityRole="button"
                accessibilityLabel={more}
                style={{ width: 36, height: 36, borderRadius: 18, overflow: 'hidden', backgroundColor: T.chip, alignItems: 'center', justifyContent: 'center' }}
              >
                <Icon name={Icons.MoreHoriz} size={20} color={T.actionText} />
              </Pressable>
              <DropdownMenu expanded={menu} onDismissRequest={() => setMenu(false)} containerColor={T.panel}>
                <MenuChoice title={t('Apagar logins e histórico')} icon={Icons.Delete} destructive onClick={() => { setMenu(false); setClearing(true); }} />
              </DropdownMenu>
            </View>
          </View>
        </View>
      </Screen>
      {clearing ? (
        <Confirm
          title={t('Apagar os logins e o histórico do navegador de %@?', agent?.name ?? '')}
          message={t('Ele sai de todos os sites em que entrou e vai precisar entrar de novo.')}
          action={t('Apagar')}
          destructive
          onDismiss={() => setClearing(false)}
          onConfirm={() => act('clear', t('Não consegui apagar.'))}
        />
      ) : null}
    </>
  );
}

/**
 * A conversation's (or a thread's) summary: what the agents remember of the older part. Edit it, or
 * have it redone now. (SummarySheet)
 */
export function SummarySheet({ conversationId, threadRoot, onDismiss }: { conversationId: string; threadRoot: Message | null; onDismiss: () => void }) {
  const store = useStore();
  const [original] = useState(() =>
    threadRoot != null ? store.messageById(threadRoot.id)?.threadSummary ?? threadRoot.threadSummary ?? '' : store.conversation(conversationId)?.summary ?? '',
  );
  const [text, setText] = useState(original);
  const [busy, setBusy] = useState(false);
  const [summarizing, setSummarizing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Closes once the server kept it; a refusal or no connection shows here, with the text still typed.
  const save = () => {
    setBusy(true);
    setError(null);
    store.launch(async () => {
      try {
        if (threadRoot != null) await store.request('editThreadSummary', { rootId: threadRoot.id, text });
        else await store.request('editSummary', { conversationId, text });
        setBusy(false);
        onDismiss();
      } catch (e) {
        if (!(e instanceof Refusal)) throw e;
        setBusy(false);
        setError(t('Não consegui salvar. %@', e.why));
      }
    });
  };

  const summarize = () => {
    setSummarizing(true);
    setError(null);
    store.launch(async () => {
      try {
        if (threadRoot != null) await store.request('summarizeThreadNow', { rootId: threadRoot.id });
        else await store.request('summarizeNow', { conversationId });
        setSummarizing(false);
        store.notice = t('Resumindo… o novo resumo aparece aqui');
        onDismiss();
      } catch (e) {
        if (!(e instanceof Refusal)) throw e;
        setSummarizing(false);
        setError(t('Não consegui resumir. %@', e.why));
      }
    });
  };

  return (
    <FormSheet
      onDismiss={onDismiss}
      title={threadRoot == null ? t('Resumo da conversa') : t('Resumo da thread')}
      dirty={text !== original}
      busy={busy || summarizing}
      confirm={t('Salvar')}
      confirmEnabled={!summarizing}
      onConfirm={save}
    >
      <FormColumn>
        <FormSection footer={t('É o que os agentes lembram da parte mais antiga da conversa. Corrigir aqui muda o que eles sabem.')}>
          <FormField value={text} onValueChange={setText} placeholder={t('Ainda não tem resumo')} singleLine={false} minLines={6} maxLines={20} />
        </FormSection>
        <FormSection>
          <FormButton title={t('Resumir agora')} icon={Icons.AutoAwesome} enabled={!busy && !summarizing} busy={summarizing} onClick={summarize} />
        </FormSection>
        {error != null ? <FormError text={error} /> : null}
      </FormColumn>
    </FormSheet>
  );
}
