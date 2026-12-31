import { useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { readAloud, stopReading, useReading } from '../app/ReadAloud';
import { useKeyboardHeight } from '../ui/Scaffolds';
import {
  ActivityIndicator,
  Animated,
  AppState,
  Easing,
  FlatList,
  Keyboard,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  Text,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { Author, deepEqual, plain, type Agent, type Conversation, type Message, type Routine, type Run } from '../core/Models';
import { dayOf, dayStarts } from '../core/DayStarts';
import { Help } from '../app/Help';
import { Route, useNav, useTabShown } from '../app/Nav';
import { Refusal, useLive, useStore, type Store } from '../app/Store';
import { AgentFace, GroupFace, PersonFace, inline, useOpenUrl } from '../ui/Components';
import { BubbleShape, Flow, Icon, Icons, PillButton, TypingBubble, WorkingDots, type IconName } from '../ui/Design';
import { t, tp } from '../ui/L10n';
import { Activity, Greeting, Sources, Suggestions, activeRun } from '../ui/Presence';
import { Sheet, TopBar } from '../ui/Scaffolds';
import { alpha, body, useTheme, type Color } from '../ui/Theme';
import { When } from '../ui/When';
import { ChannelSettings } from './Channels';
import { Composer } from './TalkComposer';
import { TalkText } from './TalkText';
import { ReplyQuestionCard } from './Decisions';
import { MessageApprovals } from './Approvals';
import { ProposalGroup } from './Proposals';
import { ArtifactStrip, CitedFiles } from './Artifacts';
import { AskNotes, ReturnedLine, cameBack, shownText } from './OrgScreen';
import { SummarySheet } from './AgentPanels';
import { DraftCard } from './AgentEditor';
import { ThingsCard, backstageOf, thingsAsked } from './Things';

// A conversation (Chat.swift): its messages, live as the agents write, and the field to talk to
// them. The field is in TalkComposer.tsx, the dictation in TalkDictation.ts.

// MARK: the small pieces Compose has and React Native doesn't (shared with the chat group's screens)

/** Compose's HapticFeedbackType, the ones the conversation uses. */
export type HapticFeedbackType = 'confirm' | 'contextClick' | 'longPress' | 'segmentTick';

/** Compose's HapticFeedback (`LocalHapticFeedback.current`). */
export type HapticFeedback = { performHapticFeedback(type: HapticFeedbackType): void };

const hapticFeedback: HapticFeedback = {
  performHapticFeedback(type) {
    if (Platform.OS === 'android') {
      const kind =
        type === 'confirm' ? Haptics.AndroidHaptics.Confirm
        : type === 'contextClick' ? Haptics.AndroidHaptics.Context_Click
        : type === 'longPress' ? Haptics.AndroidHaptics.Long_Press
        : Haptics.AndroidHaptics.Segment_Tick;
      void Haptics.performAndroidHapticsAsync(kind).catch(() => {});
      return;
    }
    const done =
      type === 'confirm' ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      : type === 'contextClick' ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
      : type === 'longPress' ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
      : Haptics.selectionAsync();
    void done.catch(() => {});
  },
};

/** Kotlin's `LocalHapticFeedback.current`. */
export function useHapticFeedback(): HapticFeedback {
  return hapticFeedback;
}

const standard = Easing.bezier(0.4, 0, 0.2, 1); // Compose's FastOutSlowIn

/** Compose's CircularProgressIndicator at a size: the platform's spinner. */
export function Spinner({ size, color }: { size: number; color: Color }) {
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <ActivityIndicator size="small" color={color} style={{ transform: [{ scale: size / 20 }] }} />
    </View>
  );
}

/**
 * Compose's AnimatedVisibility, the three ways the conversation uses it: `scale` (scaleIn + fadeIn),
 * `slide` (slideInHorizontally { it } + fadeIn) and `expand` (fadeIn + expandVertically), and back.
 */
export function AnimatedVisibility({ visible, kind, style, children }: { visible: boolean; kind: 'scale' | 'slide' | 'expand'; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const p = useRef(new Animated.Value(visible ? 1 : 0)).current;
  const [mounted, setMounted] = useState(visible);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    if (visible) setMounted(true);
    const anim = Animated.timing(p, { toValue: visible ? 1 : 0, duration: 220, easing: standard, useNativeDriver: kind !== 'expand' });
    anim.start(({ finished }) => {
      if (finished && !visible) setMounted(false);
    });
    return () => anim.stop();
  }, [visible, kind, p]);
  if (!mounted) return null;
  const measure = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (size == null || size.w !== width || size.h !== height) setSize({ w: width, h: height });
  };
  if (kind === 'expand') {
    return (
      <Animated.View style={[{ overflow: 'hidden', opacity: p, height: size == null ? undefined : p.interpolate({ inputRange: [0, 1], outputRange: [0, size.h] }) }, style]}>
        <View onLayout={measure}>{children}</View>
      </Animated.View>
    );
  }
  const transform =
    kind === 'scale'
      ? [{ scale: p }]
      : [{ translateX: p.interpolate({ inputRange: [0, 1], outputRange: [size?.w ?? 80, 0] }) }];
  return (
    <Animated.View onLayout={measure} style={[{ opacity: p, transform }, style]}>
      {children}
    </Animated.View>
  );
}

/** Compose's Crossfade over a line of text: the new one fades in. */
function FadeIn({ children }: { children?: ReactNode }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const anim = Animated.timing(a, { toValue: 1, duration: 300, easing: standard, useNativeDriver: true });
    anim.start();
    return () => anim.stop();
  }, [a]);
  return <Animated.View style={{ opacity: a, flexShrink: 1 }}>{children}</Animated.View>;
}

/** Where a menu opens from: a view (its corner), or a point on the screen (a long press). */
type Rect = { x: number; y: number; w: number; h: number };

const MENU_MARGIN = 48; // Compose keeps a menu this far from the top and bottom of the screen

/**
 * Material's DropdownMenu: a panel of choices that opens under its anchor (or over it when there's
 * no room below), or at a point (`at`, the place of a long press). A tap outside or back closes it.
 */
export function DropdownMenu({
  expanded,
  onDismissRequest,
  anchor,
  at,
  corner = 4,
  children,
}: {
  expanded: boolean;
  onDismissRequest: () => void;
  anchor?: RefObject<ComponentRef<typeof View> | null>;
  at?: { x: number; y: number } | null;
  corner?: number;
  children?: ReactNode;
}) {
  const T = useTheme();
  const { width: W, height: H } = useWindowDimensions();
  const [rect, setRect] = useState<Rect | null>(null);
  const [menu, setMenu] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    if (!expanded) { setRect(null); setMenu(null); return; }
    if (at != null) { setRect({ x: at.x, y: at.y, w: 0, h: 0 }); return; }
    const view = anchor?.current;
    if (view == null) { setRect({ x: 0, y: 0, w: 0, h: 0 }); return; }
    view.measureInWindow((x, y, w, h) => setRect({ x, y, w, h }));
  }, [expanded, at, anchor]);
  if (!expanded) return null;
  let left = 0;
  let top = 0;
  if (rect != null && menu != null) {
    left = rect.x;
    if (left + menu.w > W) left = rect.x + rect.w - menu.w;
    left = Math.max(0, Math.min(left, W - menu.w));
    top = rect.y + rect.h;
    if (top + menu.h > H - MENU_MARGIN) top = rect.y - menu.h;
    top = Math.max(MENU_MARGIN, Math.min(top, H - MENU_MARGIN - menu.h));
  }
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onDismissRequest}>
      <Pressable style={{ flex: 1 }} onPress={onDismissRequest} accessible={false} />
      <View
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          if (menu == null || menu.w !== width || menu.h !== height) setMenu({ w: width, h: height });
        }}
        style={{
          position: 'absolute',
          left,
          top,
          opacity: rect != null && menu != null ? 1 : 0,
          minWidth: 112,
          maxWidth: 280,
          maxHeight: H - 2 * MENU_MARGIN,
          paddingVertical: 8,
          backgroundColor: T.panel,
          borderRadius: corner,
          elevation: 3,
          shadowColor: '#000000',
          shadowOpacity: 0.15,
          shadowRadius: 8,
          shadowOffset: { width: 0, height: 2 },
        }}
      >
        {children}
      </View>
    </Modal>
  );
}

/** One choice of a menu: its icon and its words. */
export function MenuItem({ title, icon, color, onClick }: { title: string; icon: IconName; color?: Color; onClick: () => void }) {
  const T = useTheme();
  const c = color ?? T.text;
  return (
    <Pressable
      onPress={onClick}
      accessibilityRole="menuitem"
      android_ripple={{ color: alpha(T.text, 0.12) }}
      style={{ minHeight: 48, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 12 }}
    >
      <Icon name={icon} size={20} color={c} />
      <Text numberOfLines={1} style={[body(16), { color: c, flexShrink: 1 }]}>{title}</Text>
    </Pressable>
  );
}


// MARK: the conversation

/** A conversation: its messages, live as the agents write, and the field to talk to them. A thread: its first message on top, its replies below. */
export function ChatScreen({ conversationId, threadRootId }: { conversationId: string; threadRootId: string | null }) {
  const store = useStore();
  const nav = useNav();
  const T = useTheme();
  const shownNow = useTabShown();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const reading = useReading();
  const [channelSettings, setChannelSettings] = useState(false);
  const quote = useRef<((text: string) => void) | null>(null);
  const [gallery, showGallery] = useState(false);
  const [favorites, showFavorites] = useState(false);
  const [summary, setSummary] = useState(false);

  // The thread's first message as it is now (its run goes on while the thread is open).
  const threadRoot = threadRootId != null ? store.messageById(threadRootId) : null;
  const everything = threadRoot != null ? [threadRoot, ...store.thread(threadRoot.id)] : store.timeline(conversationId);
  // The work a card of things follows (Things.tsx) doesn't show again message by message, unless asked.
  const [showBackstage, setShowBackstage] = useState(false);
  const behind = backstageOf(store, everything);
  const jumped = shownNow && store.focusMessage != null && behind.has(store.focusMessage);
  useEffect(() => { if (jumped) setShowBackstage(true); }, [jumped]);
  const open = showBackstage || jumped;
  const all = shown(open || behind.size === 0 ? everything : everything.filter((m) => !behind.has(m.id)));
  const conversation = store.conversation(conversationId);

  // On screen: its notifications quiet, read on the server. (Every screen stays alive here: only
  // the one shown counts as on screen.)
  useEffect(() => {
    if (!shownNow) return;
    store.opened(conversationId);
    return () => { stopReading(); store.closedConversation(conversationId); };
  }, [store, conversationId, shownNow]);
  useEffect(() => {
    if (store.openConversation === conversationId) store.markRead(conversationId);
  }, [all.length]); // eslint-disable-line react-hooks/exhaustive-deps
  // Deleted (here or elsewhere): back out of it (once it's the screen shown, so another isn't the one going).
  const existed = useRef(conversation != null);
  useEffect(() => {
    if (!shownNow) return;
    if (existed.current && conversation == null) nav.back();
    existed.current = conversation != null;
  }, [conversation == null, shownNow]); // eslint-disable-line react-hooks/exhaustive-deps

  // A soft tap when a message arrives, a success one when a reply is done (only on screen).
  const haptic = useHapticFeedback();
  const lastStatus = all[all.length - 1]?.run?.status ?? null;
  const seenStatus = useRef(lastStatus);
  useEffect(() => {
    if (shownNow && seenStatus.current != null && seenStatus.current !== 'done' && lastStatus === 'done') haptic.performHapticFeedback('confirm');
    seenStatus.current = lastStatus;
  }, [lastStatus]); // eslint-disable-line react-hooks/exhaustive-deps
  const seenCount = useRef(all.length);
  useEffect(() => {
    if (shownNow && all.length > seenCount.current) haptic.performHapticFeedback('contextClick');
    seenCount.current = all.length;
  }, [all.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // The bar's color: a DM's agent's, soft; a channel's, the panel.
  const dmAgent = conversation != null && !conversation.isChannel ? store.agent(conversation.name) : null;
  const headerTint = threadRootId != null || conversation == null ? T.bg : dmAgent != null ? T.agentSoft(dmAgent.color, dmAgent.customColor) : T.panel;
  const summaryLabel = t('Resumo');

  return (
    <View style={{ flex: 1, backgroundColor: T.bg, paddingBottom: Math.max(insets.bottom, keyboard) }}>
      <TopBar
        title={threadRootId == null ? (conversation != null ? store.title(conversation) : '') : t('Thread')}
        onBack={() => nav.back()}
        background={headerTint}
        center={threadRootId == null && conversation != null ? <ChatHeader c={conversation} openChannel={() => setChannelSettings(true)} /> : null}
        actions={
          <>
            {threadRootId == null && conversation != null ? (
              <MoreMenu openGallery={() => showGallery(true)} openFavorites={() => showFavorites(true)} c={conversation} agent={dmAgent} openChannel={() => setChannelSettings(true)} openSummary={() => setSummary(true)} />
            ) : null}
            {threadRootId != null ? (
              <Pressable
                onPress={() => setSummary(true)}
                accessibilityRole="button"
                accessibilityLabel={summaryLabel}
                android_ripple={{ color: alpha(T.text, 0.12), borderless: true }}
                style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }}
              >
                <Icon name={Icons.AutoMirrored.Rounded.Notes} size={22} color={T.actionText} />
              </Pressable>
            ) : null}
          </>
        }
      />
      <View style={{ flex: 1, alignSelf: 'stretch' }}>
        <MessageList onQuote={(text) => quote.current?.(text)} key={`${conversationId}|${threadRootId ?? ''}`} conversationId={conversationId} threadRootId={threadRootId} all={all} backstage={behind.size > 0 ? { open, toggle: () => setShowBackstage(!open) } : null} />
      </View>
      {reading && <Pressable accessibilityRole="button" onPress={stopReading} style={{alignSelf:'center', padding:12}}>
        <Text style={[body(15,'semibold'),{color:T.actionText}]}>{t('Parar leitura')}</Text>
      </Pressable>}
      <Composer quoteRef={quote} key={conversationId + '|' + threadRootId} conversationId={conversationId} thread={threadRootId} />
      {channelSettings ? <ChannelSettings id={conversationId} onDismiss={() => setChannelSettings(false)} /> : null}
      {gallery && <GalleryPanel chat={conversationId} close={() => showGallery(false)} />}
      {favorites && <FavoritesPanel chat={conversationId} close={() => showFavorites(false)} />}
      {summary ? <SummarySheet conversationId={conversationId} threadRoot={threadRoot} onDismiss={() => setSummary(false)} /> : null}
    </View>
  );
}

/**
 * The message that sent a question card's answers says nothing the card doesn't: it's left out
 * here, unless something was written in the field beyond them (then it stays, whole). Found by the
 * link the card keeps (run.answerMessage), never by the text. Everywhere else it stays.
 */
function shown(messages: Message[]): Message[] {
  const bare = new Set<string>();
  for (const m of messages) {
    const run = m.run;
    if (run != null && (run.answerTyped == null || run.answerTyped.trim().length === 0) && run.answerMessage != null) bare.add(run.answerMessage);
  }
  return bare.size === 0 ? messages : messages.filter((m) => !bare.has(m.id) || !Author.isHuman(m.author));
}

/**
 * The messages: a list, the latest 50 (more on demand), opened at the end and following it while
 * the person is there. A FlatList (the window it draws stays light), its rows all drawn at first, so
 * it opens exactly at the end; earlier ones come in above without moving what's on screen.
 */
function MessageList({ conversationId, threadRootId, all, backstage, onQuote }: { onQuote: (text: string) => void; conversationId: string; threadRootId: string | null; all: Message[]; backstage: { open: boolean; toggle: () => void } | null }) {
  const store = useStore();
  const T = useTheme();
  const list = useRef<FlatList<Message>>(null);
  const shown = useTabShown()
  const focus = shown ? store.focusMessage : null
  const scrollRetries = useRef(0)
  const [highlight,setHighlight] = useState<string | null>(null)
  const [shownCount, setShownCount] = useState(50); // the latest ones; earlier ones on demand
  const atBottom = useRef(true); // the end of the conversation is on screen
  const [placed, setPlaced] = useState(false); // opened at the end: shown only once it's there
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const metrics = useRef({ content: 0, viewport: 0, offset: 0 });
  const dragging = useRef(false);
  const lastY = useRef(0);

  // What's shown is a window (the latest 50), so this stays light.
  const messages = shownCount >= all.length ? all : all.slice(all.length - shownCount);
  const today = useToday();
  const days = useMemo(() => dayStarts(messages, threadRootId != null ? all[0] : null), [all, shownCount, threadRootId, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const more = all.length > messages.length || (threadRootId == null && !store.wholeHistory.has(conversationId) && all.length >= 50);

  const toEnd = (animated: boolean) => list.current?.scrollToEnd({ animated });
  useEffect(() => {
    if (!focus || !placed) return
    const index = all.findIndex(m => m.id === focus)
    if (index < 0) return
    if (all.length - index > shownCount) { setShownCount(all.length - index); return }
    atBottom.current = false
    scrollRetries.current = 0
    setHighlight(focus)
    const timer = setTimeout(() => {
      list.current?.scrollToIndex({index: index - (all.length - messages.length), viewPosition: 0.5, animated:false})
      store.focusMessage = null
    }, 240)
    return () => clearTimeout(timer)
  },[focus,placed,shownCount,all.length,store])
  const threshold = 60;
  const maxOffset = () => Math.max(0, metrics.current.content - metrics.current.viewport);

  // A new last message: down to it when the person is at the end, or when they sent it.
  const last = all.length > 0 ? all[all.length - 1] : null;
  const seenLast = useRef(last?.id ?? null);
  useEffect(() => {
    if (last == null || last.id === seenLast.current) return;
    seenLast.current = last.id;
    if (atBottom.current || store.isMine(last.author)) requestAnimationFrame(() => toEnd(true));
  }, [last?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Takes the view along while the reply being written grows, only when the person is at the end. Only this follows the words.
  const tail = [...all].reverse().find((m) => m.run?.isWorking === true) ?? last;
  useEffect(() => {
    if (tail == null) return;
    return store.live(tail).subscribe(() => {
      if (atBottom.current) requestAnimationFrame(() => toEnd(false));
    });
  }, [tail?.id, store]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Fifty more from what's here, or from the server once what's here is all shown; the view keeps its place. */
  const earlier = () => {
    const grow = () => {
      atBottom.current = false;
      setShownCount((n) => n + 50);
    };
    if (all.length > messages.length) { grow(); return; }
    setLoadingOlder(true);
    store.launch(async () => {
      try {
        if (await store.loadOlder(conversationId)) grow();
      } finally {
        setLoadingOlder(false);
      }
    });
  };

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    const y = contentOffset.y;
    metrics.current = { content: contentSize.height, viewport: layoutMeasurement.height, offset: y };
    // Whether the end of the conversation is on screen, from where the scroll is.
    atBottom.current = y >= contentSize.height - layoutMeasurement.height - threshold;
    // Dragging the list down puts the keyboard away, as the iPhone's does.
    if (dragging.current && lastY.current - y > 6) Keyboard.dismiss();
    lastY.current = y;
  };

  const conversation = store.conversation(conversationId);
  const agent = all.length === 0 && threadRootId == null && conversation != null && !conversation.isChannel ? store.agent(conversation.name) : null;
  const header = (
    <View>
      {more ? (
        <View style={{ alignSelf: 'stretch', paddingVertical: 12, alignItems: 'center' }}>
          <Pressable
            onPress={earlier}
            disabled={loadingOlder}
            accessibilityRole="button"
            android_ripple={{ color: alpha(T.accent, 0.2) }}
            style={{ minHeight: 34, borderRadius: 17, overflow: 'hidden', backgroundColor: alpha(T.accent, 0.14), paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 6 }}
          >
            {loadingOlder ? (
              <Spinner size={16} color={T.accent} />
            ) : (
              <>
                <Icon name={Icons.ArrowCircleUp} size={16} color={T.accent} />
                <Text style={[body(13, 'semibold'), { color: T.accent }]}>{t('Mostrar anteriores')}</Text>
              </>
            )}
          </Pressable>
        </View>
      ) : threadRootId == null && conversation?.topic != null && conversation.topic.length > 0 ? (
        <Text style={[body(13), { color: T.text2, paddingHorizontal: 20, paddingVertical: 12 }]}>{conversation.topic}</Text>
      ) : null}
      {agent != null ? <Hello agent={agent} conversationId={conversationId} /> : null}
    </View>
  );

  return (
    <FlatList
      ref={list}
      data={messages}
      onScrollToIndexFailed={({index,averageItemLength}) => {
        if (scrollRetries.current++ >= 3) return
        list.current?.scrollToOffset({offset:averageItemLength*index,animated:false})
        setTimeout(()=>list.current?.scrollToIndex({index,viewPosition:0.5,animated:false}),250)
      }}
      keyExtractor={(m) => m.id}
      renderItem={({ item: m, index: i }) => {
        const day = days.get(m.id);
        // Under a day's line, who it is again.
        const grouped = i > 0 && day == null && together(messages[i - 1], m);
        const tailOf = i + 1 >= messages.length || days.has(messages[i + 1].id) || !together(m, messages[i + 1]);
        return (
          <View style={{backgroundColor:highlight===m.id?T.accentSoft:undefined}}>
            {day != null ? <DayDivider day={day} /> : null}
            <MessageRow
              onQuote={onQuote}
              message={m}
              grouped={grouped}
              tail={tailOf}
              inThread={threadRootId != null}
              openThread={() => store.go(Route.Thread(conversationId, m.id))}
            />
            {threadRootId != null && i === 0 && all.length > 1 ? (
              <View style={{ alignSelf: 'stretch', paddingHorizontal: 20, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ flex: 1, height: 1, backgroundColor: T.border }} />
                <Text style={[body(12), { color: T.text3 }]}>{all.length === 2 ? t('1 resposta') : tp('%lld respostas', all.length - 1)}</Text>
                {backstage != null ? (
                  <Pressable onPress={backstage.toggle} accessibilityRole="button" hitSlop={10}>
                    <Text style={[body(12, 'semibold'), { color: T.actionText }]}>{backstage.open ? t('Esconder os bastidores') : t('Ver os bastidores')}</Text>
                  </Pressable>
                ) : null}
                <View style={{ flex: 1, height: 1, backgroundColor: T.border }} />
              </View>
            ) : null}
          </View>
        );
      }}
      ListHeaderComponent={header}
      ListFooterComponent={<View style={{ height: 8 }} />}
      contentContainerStyle={{ paddingVertical: 8 }}
      style={{ flex: 1, opacity: placed ? 1 : 0 }}
      initialNumToRender={Math.max(messages.length, 10)}
      maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
      keyboardShouldPersistTaps="handled"
      scrollEventThrottle={16}
      onScroll={onScroll}
      onScrollBeginDrag={(e) => { dragging.current = true; lastY.current = e.nativeEvent.contentOffset.y; }}
      onScrollEndDrag={() => { dragging.current = false; }}
      onLayout={(e) => {
        metrics.current.viewport = e.nativeEvent.layout.height;
        // Less room (the keyboard came up): the end stays on screen.
        if (atBottom.current) requestAnimationFrame(() => toEnd(false));
      }}
      // The view kept at the end while what's below grows (a reply, a picture that loads). The first time, it goes to the end.
      onContentSizeChange={(_w, h) => {
        metrics.current.content = h;
        if (atBottom.current && metrics.current.offset < maxOffset()) toEnd(false);
        if (!placed) requestAnimationFrame(() => setPlaced(true));
      }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            store.launch(async () => {
              try {
                await store.reload();
              } finally {
                setRefreshing(false);
              }
            });
          }}
          colors={[T.accent]}
          tintColor={T.accent}
          progressBackgroundColor={T.panel}
        />
      }
    />
  );
}

/** Today, as midnight on the phone's clock; past it, or back in the app on another day, it changes by itself. */
function useToday(): number {
  const [today, setToday] = useState(() => dayOf(Date.now()));
  useEffect(() => {
    const look = () => setToday(dayOf(Date.now()));
    const midnight = new Date(today);
    midnight.setDate(midnight.getDate() + 1);
    const timer = setTimeout(look, Math.max(1000, midnight.getTime() - Date.now()));
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') look(); });
    return () => { clearTimeout(timer); sub.remove(); };
  }, [today]);
  return today;
}

/** Over the first message of a day: "Hoje", "Ontem", "17 de dezembro". The list draws it again when the day turns (useToday). */
function DayDivider({ day }: { day: number }) {
  const T = useTheme();
  return (
    <View accessibilityRole="header" style={{ alignSelf: 'stretch', paddingHorizontal: 20, paddingTop: 16, paddingBottom: 4, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <View style={{ flex: 1, height: 1, backgroundColor: T.border }} />
      <Text style={[body(12), { color: T.text3 }]}>{When.day(day)}</Text>
      <View style={{ flex: 1, height: 1, backgroundColor: T.border }} />
    </View>
  );
}

/** One after the other from the same author, close in time: one group, one name over it. */
function together(a: Message, b: Message): boolean {
  return deepEqual(a.author, b.author) && b.at - a.at < 5 * 60_000 && a.run?.isWorking !== true;
}

/** Who you're talking to, in the bar: a channel's faces and who's working, or the agent and what it's doing. */
function ChatHeader({ c, openChannel }: { c: Conversation; openChannel: () => void }) {
  const store = useStore();
  const nav = useNav();
  const T = useTheme();
  if (c.isChannel) {
    const members = c.members.map((id) => store.agent(id)).filter((a): a is Agent => a != null);
    const busy = members.filter((a) => store.isWorking(a.id));
    const hint = t('Abre o canal');
    return (
      <Pressable
        onPress={openChannel}
        accessibilityRole="button"
        accessibilityHint={hint}
        style={{ alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 10 }}
      >
        <GroupFace agents={members} size={40} working={busy.length > 0} ring={T.panel} />
        <View style={{ flexShrink: 1 }}>
          <Text numberOfLines={1} ellipsizeMode="tail" style={[body(17, 'bold'), { color: T.text }]}>{`# ${c.name}`}</Text>
          <Text numberOfLines={1} ellipsizeMode="tail" style={[body(13), { color: busy.length === 0 ? T.text3 : T.actionText }]}>
            {busy.length === 0 ? tp('%lld agentes', c.members.length) : busy.length === 1 ? t('%@ está trabalhando…', busy[0].name) : t('%lld trabalhando…', busy.length)}
          </Text>
        </View>
      </Pressable>
    );
  }
  const a = store.agent(c.name);
  if (a == null) return null;
  const working = store.isWorking(a.id);
  const hint = t('Abre a página de %@', a.name);
  return (
    <Pressable
      onPress={() => nav.open(Route.Agent(a.id))}
      accessibilityRole="button"
      accessibilityHint={hint}
      style={{ alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 10 }}
    >
      <AgentFace agent={a} size={40} working={working} />
      <View style={{ flexShrink: 1 }}>
        <Text numberOfLines={1} ellipsizeMode="tail" style={[body(17, 'bold'), { color: T.text }]}>{a.name}</Text>
        <Text
          numberOfLines={1}
          ellipsizeMode="tail"
          style={[body(13, working ? 'semibold' : 'normal'), { color: working ? T.actionText : T.agentText(a.color, a.customColor) }]}
        >
          {working ? Activity.word(activeRun(store, a.id)) : a.role}
        </Text>
      </View>
    </Pressable>
  );
}

/** The "⋯" menu: the channel, the agent's page, the summary. */
function MoreMenu({ openGallery, openFavorites, c, agent, openChannel, openSummary }: { openGallery: () => void; openFavorites: () => void; c: Conversation; agent: Agent | null; openChannel: () => void; openSummary: () => void }) {
  const nav = useNav();
  const T = useTheme();
  const [open, setOpen] = useState(false);
  const anchor = useRef<ComponentRef<typeof View>>(null);
  const label = t('Mais opções');
  const current = useStore();
  return (
    <View ref={anchor} collapsable={false}>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={label}
        android_ripple={{ color: alpha(T.text, 0.12), borderless: true }}
        style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }}
      >
        <Icon name={Icons.MoreHoriz} size={24} color={T.text} />
      </Pressable>
      <DropdownMenu expanded={open} onDismissRequest={() => setOpen(false)} anchor={anchor} corner={16}>
        {c.isChannel ? <MenuItem title={t('Canal')} icon={Icons.Info} onClick={() => { setOpen(false); openChannel(); }} /> : null}
        {!c.isChannel && agent != null ? (
          <MenuItem title={t('Ver %@', agent.name)} icon={Icons.AccountCircle} onClick={() => { setOpen(false); nav.open(Route.Agent(agent.id)); }} />
        ) : null}
        <MenuItem title={current.chatPins.has(c.id) ? t('Desafixar conversa') : t('Fixar conversa')} icon={Icons.PushPin} onClick={() => { setOpen(false); current.toggleChatPin(c.id); }} />
        <MenuItem title={t('Mídias e arquivos')} icon={Icons.PhotoLibrary} onClick={() => { setOpen(false); openGallery(); }} />
        <MenuItem title={t('Mensagens favoritas')} icon={Icons.CollectionsBookmark} onClick={() => { setOpen(false); openFavorites(); }} />
        <MenuItem title={current.muted.includes(c.id) ? t('Ativar avisos da conversa') : t('Silenciar conversa')} icon={Icons.NotificationsNone} onClick={() => { setOpen(false); current.toggleMute(c.id); }} />
        <MenuItem title={t('Resumo da conversa')} icon={Icons.AutoMirrored.Rounded.Notes} onClick={() => { setOpen(false); openSummary(); }} />
      </DropdownMenu>
    </View>
  );
}

/** A conversation with an agent that hasn't started: its hello, and a few things to ask it, a tap away. */
function Hello({ agent, conversationId }: { agent: Agent; conversationId: string }) {
  const store = useStore();
  const T = useTheme();
  const haptic = useHapticFeedback();
  const [sending, setSending] = useState<string | null>(null); // the example on its way: one tap, one message
  const sendingNow = useRef<string | null>(null);
  const examples = agent.kind === 'tuca' ? [] : Suggestions.examples(agent);
  const hint = t('Envia esta mensagem');
  return (
    <View style={{ alignSelf: 'stretch', paddingHorizontal: 16, paddingTop: 10, gap: 10 }}>
      {/* Like the agent's replies: no bubble, its words on the page. */}
      <Text style={[body(16, 'normal', 22), { color: T.text, alignSelf: 'stretch' }]}>{Greeting.line(agent, store.me?.firstName)}</Text>
      {examples.length > 0 ? (
        <Flow spacing={8}>
          {examples.map((e) => (
            <Pressable
              key={e}
              accessibilityRole="button"
              accessibilityHint={hint}
              disabled={sending != null}
              onPress={() => {
                if (sendingNow.current != null) return;
                haptic.performHapticFeedback('contextClick');
                sendingNow.current = e;
                setSending(e);
                store.launch(async () => {
                  await store.send(e, conversationId);
                  sendingNow.current = null;
                  setSending(null);
                });
              }}
              style={{ minHeight: 36, borderRadius: 18, overflow: 'hidden', backgroundColor: T.agentSoft(agent.color, agent.customColor), paddingHorizontal: 14, paddingVertical: 9, justifyContent: 'center' }}
            >
              <Text style={[body(14, 'semibold'), { color: T.agentText(agent.color, agent.customColor) }]}>{e}</Text>
            </Pressable>
          ))}
        </Flow>
      ) : null}
    </View>
  );
}

/** One message: who, when, what, and for an agent's reply, how it's going. A long press: copy it, keep it in the wiki, report it. */
function MessageRow({ message, grouped, tail, inThread, openThread, onQuote }: { onQuote: (text: string) => void; message: Message; grouped: boolean; tail: boolean; inThread: boolean; openThread: () => void }) {
  const store = useStore();
  const T = useTheme();
  const haptic = useHapticFeedback();
  // The text as it streams in (Store.live): only this row redraws while an agent writes. A request
  // written before what counts as finished left the conversation still carries that line: not shown.
  const said = useLive(store.live(message));
  const text = shownText(message, said);
  const mine = store.isMine(message.author);
  // Who said it, when it's someone else's words: an agent's reply or a teammate's message.
  const agentId = Author.agentId(message.author);
  const personId = Author.personId(message.author);
  const reportable: string | null = mine ? null : agentId != null ? (store.agent(agentId)?.name ?? t('Agente')) : personId != null ? store.name(personId) : null;
  const hasMenu = message.id.length > 0;
  const [menu, setMenu] = useState(false);
  const [at, setAt] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const copy = t('Copiar');

  let content: ReactNode;
  const author = message.author;
  switch (author.kind) {
    case 'person':
      content = mine ? (
        <Mine message={message} text={text} grouped={grouped} tail={tail} inThread={inThread} openThread={openThread} />
      ) : (
        <Someone message={message} id={author.id} text={text} grouped={grouped} tail={tail} inThread={inThread} openThread={openThread} />
      );
      break;
    case 'me':
      content = <Mine message={message} text={text} grouped={grouped} tail={tail} inThread={inThread} openThread={openThread} />;
      break;
    case 'system':
      content = <SystemLine text={text} />;
      break;
    default: {
      const ref = cameBack(message);
      content = ref != null ? <ReturnedLine askRef={ref} text={text} /> : <Theirs message={message} text={text} grouped={grouped} tail={tail} inThread={inThread} openThread={openThread} />;
    }
  }

  return (
    <Pressable
      disabled={!hasMenu}
      accessible={false}
      onLongPress={(e) => {
        haptic.performHapticFeedback('longPress');
        setAt({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY });
        setMenu(true);
      }}
      style={{ alignSelf: 'stretch' }}
    >
      {content}
      <DropdownMenu expanded={menu} onDismissRequest={() => setMenu(false)} at={at} corner={16}>
        <MenuItem title={store.isFavorite(message.conversationId, message.id) ? t('Remover dos favoritos') : t('Salvar nos favoritos')}
          icon={Icons.CollectionsBookmark} onClick={() => { setMenu(false); store.toggleFavorite(message.conversationId, message.id); }} />
        {text.length > 0 ? (
          <>
            <MenuItem title={t('Responder com citação')} icon={Icons.FormatQuote} onClick={() => {
              setMenu(false);
              onQuote(text);
            }} />
            <MenuItem
              title={copy}
              icon={Icons.ContentCopy}
              onClick={() => {
                setMenu(false);
                void Clipboard.setStringAsync(text).catch(() => {});
              }}
            />
            <MenuItem title={t('Ouvir mensagem')} icon={Icons.PlayArrow} onClick={() => {
              setMenu(false);
              void readAloud(text, () => { store.problem = t('Não consegui ler a mensagem em voz alta.'); });
            }} />
            <MenuItem title={t('Guardar na wiki')} icon={Icons.AutoMirrored.Rounded.LibraryBooks} onClick={() => { setMenu(false); keepInWiki(message, store, haptic); }} />
          </>
        ) : null}
        {/* Something an agent or someone else said that shouldn't be there: an e-mail to us. */}
        {reportable != null ? (
          <MenuItem
            title={t('Denunciar')}
            icon={Icons.Flag}
            color={T.danger}
            onClick={() => {
              setMenu(false);
              void Linking.openURL(Help.report(message, reportable, store.server.name)).catch(() => {});
            }}
          />
        ) : null}
      </DropdownMenu>
    </Pressable>
  );
}

/** Hands a message to the wiki's curator, and says what came of it. */
export function keepInWiki(message: Message, store: Store, haptic: HapticFeedback): void {
  store.launch(async () => {
    try {
      const said = plain(await store.request('wikiKeepMessage', { messageId: message.id }));
      const d = said != null && said.length > 0 ? Number(said) : NaN;
      const n = Number.isFinite(d) ? Math.trunc(d) : 0;
      haptic.performHapticFeedback('confirm');
      store.notice = n === 0 ? t('O curador não achou nada novo pra guardar') : n === 1 ? t('1 mudança na wiki esperando você') : tp('%lld mudanças na wiki esperando você', n);
    } catch (e) {
      if (e instanceof Refusal) store.problem = e.why;
      else throw e;
    }
  });
}

type RowProps = { message: Message; text: string; grouped: boolean; tail: boolean; inThread: boolean; openThread: () => void };

function Mine({ message, text, grouped, tail, inThread, openThread }: RowProps) {
  const store = useStore();
  const T = useTheme();
  const made = store.artifactsOf(message.id);
  const things = thingsAsked(store, message.id);
  const inChannel = store.conversation(message.conversationId)?.isChannel === true;
  const said = (
    <View style={{ alignSelf: 'stretch', paddingLeft: 16 + 56, paddingRight: 16, paddingTop: grouped ? 3 : 12, flexDirection: 'row', justifyContent: 'flex-end' }}>
      <View style={{ alignItems: 'flex-end', gap: 4, flexShrink: 1 }}>
        {made.length > 0 ? <ArtifactStrip artifacts={made} /> : null}
        {text.length > 0 || made.length === 0 ? (
          <TalkText
            text={text}
            size={16}
            color="#ffffff"
            links="#ffffff"
            quote={alpha('#ffffff', 0.85)}
            style={[{ backgroundColor: T.action, paddingHorizontal: 16, paddingVertical: 12 }, BubbleShape(true, tail)]}
          />
        ) : null}
        {things.length === 0 ? <ThreadChip message={message} inThread={inThread} openThread={openThread} /> : null}
      </View>
    </View>
  );
  if (things.length === 0) return said;
  return (
    <View style={{ alignSelf: 'stretch', gap: 10 }}>
      {said}
      <ThingsCard message={message} things={things} openThread={inThread || !inChannel ? undefined : openThread} />
    </View>
  );
}

/** Someone else of the team: their initials, their name, their words on the left. */
function Someone({ message, id, text, grouped, tail, inThread, openThread }: RowProps & { id: string }) {
  const store = useStore();
  const T = useTheme();
  const p = store.person(id);
  const made = store.artifactsOf(message.id);
  return (
    <View style={{ alignSelf: 'stretch', paddingLeft: 14, paddingRight: 14 + 28, paddingTop: grouped ? 3 : 14, flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
      {!tail ? <View style={{ width: 34 }} /> : <PersonFace person={p} size={34} />}
      <View style={{ gap: 6, flexShrink: 1, alignItems: 'flex-start' }}>
        {!grouped ? (
          <View style={{ paddingLeft: 4, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text style={[body(15, 'bold'), { color: T.text }]}>{p?.name ?? t('Alguém que saiu')}</Text>
            <Text style={[body(12), { color: T.text3 }]}>{When.ago(message.at)}</Text>
          </View>
        ) : null}
        {text.length > 0 ? (
          <TalkText text={text} style={[{ backgroundColor: T.accentSoft, paddingHorizontal: 16, paddingVertical: 12 }, BubbleShape(false, tail)]} />
        ) : null}
        {made.length > 0 ? <ArtifactStrip artifacts={made} /> : null}
        <ThreadChip message={message} inThread={inThread} openThread={openThread} />
      </View>
    </View>
  );
}

function SystemLine({ text }: { text: string }) {
  const T = useTheme();
  const open = useOpenUrl();
  return (
    <View style={{ alignSelf: 'stretch', paddingHorizontal: 24, paddingVertical: 8, alignItems: 'center' }}>
      <View style={{ backgroundColor: alpha(T.sunk, 0.7), borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }}>
        <Text style={[body(13), { color: T.text3, textAlign: 'center' }]}>{inline(text, T.accent, open)}</Text>
      </View>
    </View>
  );
}

/**
 * An agent's reply: no bubble, its words straight on the page, the screen's whole width (a table or a
 * long answer isn't squeezed into a column). In a channel, a small face and its name over it; in a DM
 * the header already says who. Your own messages stay bubbles on the right.
 */
function Theirs({ message, text, grouped, tail, inThread, openThread }: RowProps) {
  const store = useStore();
  const T = useTheme();
  const agent = store.agent(Author.agentId(message.author));
  // The routine that posted it, when one did.
  const author = message.author;
  const routine: Routine | null = author.kind === 'routine' ? (store.routines.find((r) => r.id === author.id) ?? null) : null;
  const working = message.run?.isWorking === true;
  const color = routine == null ? T.agentText(agent?.color ?? 'graphite', agent?.customColor ?? null) : T.actionText;
  const inChannel = store.conversation(message.conversationId)?.isChannel === true;
  const named = inChannel || routine != null;
  // A reply that only handed work on (Tucano 0.2.34): the chip under it says what's going on, and
  // whatever it wrote anyway waits behind a link; the agent speaks when the work comes back.
  const run = message.run;
  const quiet = run != null && run.asks.length > 0 && run.status === 'done' && run.question == null && run.questions.length === 0;
  const [showSaid, setShowSaid] = useState(false);
  const made = store.artifactsOf(message.id);
  return (
    // Without a bubble, one more of a group needs a little air to read as its own message.
    <View style={{ alignSelf: 'stretch', alignItems: 'flex-start', paddingHorizontal: 16, paddingTop: grouped ? 10 : 14, gap: 8 }}>
      {named && !grouped ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {routine != null ? (
            <View style={{ width: 24, height: 24, backgroundColor: T.accentSoft, borderRadius: 7, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name={Icons.History} size={14} color={T.actionText} />
            </View>
          ) : (
            <AgentFace agent={agent} size={24} working={working} />
          )}
          <Text style={[body(15, 'bold'), { color }]}>{routine != null ? t('Rotina · %@', routine.name) : (agent?.name ?? t('Agente'))}</Text>
          <Text style={[body(12), { color: T.text3 }]}>{When.ago(message.at)}</Text>
        </View>
      ) : null}
      {text.length === 0 && working ? (
        <TypingBubble label={currentStep(message.run)} />
      ) : (
        <>
          {run != null && (run.isWorking || run.steps.length > 0) ? <RunHeader run={run} /> : null}
          {text.length > 0 && quiet && !showSaid ? (
            <Pressable onPress={() => setShowSaid(true)} accessibilityRole="button">
              <Text style={[body(12, 'semibold'), { color: T.actionText }]}>{t('Ver o que escreveu')}</Text>
            </Pressable>
          ) : text.length > 0 ? (
            <View style={{ alignSelf: 'stretch', gap: 12 }}>
              {/* Tables and code sit on the panel: the page itself is the chat's background. */}
              <TalkText text={text} size={16} boxes={T.panel} />
              {!working ? <SourceChips text={text} /> : null}
            </View>
          ) : null}
        </>
      )}
      {made.length > 0 ? <ArtifactStrip artifacts={made} /> : null}
      {text.includes('`/') ? <CitedFiles message={message} /> : null}
      {run != null ? <RunFooter message={message} run={run} /> : null}
      {run != null && (run.ask != null || run.asks.length > 0) ? <AskNotes message={message} run={run} /> : null}
      <MessageApprovals message={message} />
      {run?.agentDraft != null ? <DraftCard message={message} /> : null}
      {run?.proposals.length ? <ProposalGroup message={message} /> : null}
      <ThreadChip message={message} inThread={inThread} openThread={openThread} />
    </View>
  );
}

/** What it's doing now, for the typing bubble: "Leu · relatorio.md". */
function currentStep(run: Run | null | undefined): string {
  const steps = run?.steps ?? [];
  const s = [...steps].reverse().find((x) => x.status === 'running') ?? steps[steps.length - 1];
  if (s == null) return t('pensando…');
  return [s.label, s.detail].filter((x): x is string => x != null && x.length > 0).join(' · ');
}

/** The sites the reply cites, as small chips: two, and how many more (a tap shows them all). */
function SourceChips({ text }: { text: string }) {
  const T = useTheme();
  const links = useMemo(() => Sources.links(text), [text]);
  const open = useOpenUrl();
  const [all, setAll] = useState(false);
  if (links.length === 0) return null;
  const shownLinks = all || links.length <= 3 ? links : links.slice(0, 2);
  const moreLabel = t('Mostrar mais %lld fontes', links.length - shownLinks.length);
  return (
    <Flow spacing={6}>
      {shownLinks.map((u) => (
        <Pressable
          key={u}
          onPress={() => open(u)}
          accessibilityRole="button"
          accessibilityLabel={t('Abrir %@', Sources.site(u))}
          style={{ minHeight: 28, borderRadius: 14, overflow: 'hidden', backgroundColor: T.panel, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 6 }}
        >
          <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: Sources.color(u) }} />
          <Text numberOfLines={1} style={[body(12, 'semibold'), { color: T.text2 }]}>{Sources.site(u)}</Text>
        </Pressable>
      ))}
      {shownLinks.length < links.length ? (
        <Pressable
          onPress={() => setAll(true)}
          accessibilityRole="button"
          accessibilityLabel={moreLabel}
          style={{ minHeight: 28, borderRadius: 14, overflow: 'hidden', backgroundColor: T.panel, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center' }}
        >
          <Text style={[body(12, 'semibold'), { color: T.text2 }]}>{`+${links.length - shownLinks.length}`}</Text>
        </Pressable>
      ) : null}
    </Flow>
  );
}

/** A channel message's replies: how many, the latest, a tap into the thread. Or a way to start one. */
function ThreadChip({ message, inThread, openThread }: { message: Message; inThread: boolean; openThread: () => void }) {
  const store = useStore();
  const T = useTheme();
  // Threads are a channel's thing: in a direct conversation the replies are already in line.
  const inChannel = store.conversation(message.conversationId)?.isChannel === true;
  const n = inThread || !inChannel ? 0 : store.replies(message.id);
  const last = n > 0 ? store.lastReply(message.id) : null;
  if (last != null) {
    const who = store.agent(Author.agentId(last.author));
    const personId = Author.personId(last.author);
    const lastWorking = last.run?.isWorking === true;
    let line: string;
    if (lastWorking) {
      line = t('%@ está respondendo…', who?.name ?? t('Agente'));
    } else {
      const name = Author.isHuman(last.author) ? store.name(personId ?? store.you) : (who?.name ?? t('Agente'));
      line = `${name}: ` + last.text.replace(/[*_`#>]/g, '');
    }
    return (
      <Pressable
        onPress={openThread}
        accessibilityRole="button"
        style={{ maxWidth: 300, borderRadius: 16, overflow: 'hidden', backgroundColor: T.panel, paddingHorizontal: 12, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 8 }}
      >
        {personId != null && !store.isMine(last.author) ? (
          <PersonFace person={store.person(personId)} size={18} />
        ) : Author.isHuman(last.author) ? (
          <Icon name={Icons.Person} size={14} color={T.text2} />
        ) : (
          <AgentFace agent={who} size={18} working={lastWorking} />
        )}
        <View style={{ flexShrink: 1, gap: 1 }}>
          <Text style={[body(11, 'semibold'), { color: T.actionText }]}>
            {n === 1 ? t('1 resposta · %@', When.ago(last.at)) : t('%lld respostas · %@', n, When.ago(last.at))}
          </Text>
          <Text numberOfLines={1} ellipsizeMode="tail" style={[body(12), { color: T.text2 }]}>{line}</Text>
        </View>
        <Icon name={Icons.AutoMirrored.Rounded.KeyboardArrowRight} size={14} color={T.text3} />
      </Pressable>
    );
  }
  const agentId = Author.agentId(message.author);
  const personId = Author.personId(message.author);
  if (!inThread && inChannel && (agentId != null || (personId != null && !store.isMine(message.author))) && message.run?.isWorking !== true) {
    return (
      <Pressable onPress={openThread} accessibilityRole="button" style={{ minHeight: 28, justifyContent: 'center' }}>
        <Text style={[body(12), { color: T.text3 }]}>{t('Responder em thread')}</Text>
      </Pressable>
    );
  }
  return null;
}

/** While it works: what it's doing now. After: what it did, in a pill ("Leu 12 sites em 48 s"); a tap opens the steps it took. */
function RunHeader({ run }: { run: Run }) {
  const T = useTheme();
  const haptic = useHapticFeedback();
  const [open, setOpen] = useState(false);
  const turn = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const anim = Animated.timing(turn, { toValue: open ? 1 : 0, duration: 200, easing: standard, useNativeDriver: true });
    anim.start();
    return () => anim.stop();
  }, [open, turn]);
  let current: string | null = null;
  if (run.isWorking) {
    const s = [...run.steps].reverse().find((x) => x.status === 'running') ?? run.steps[run.steps.length - 1];
    current = s != null ? [s.label, s.detail].filter((x): x is string => x != null && x.length > 0).join(' · ') : t('Pensando…');
  }
  const hint = open ? t('Esconde os passos') : t('Mostra os passos');
  const icon = run.isWorking ? Icons.MoreHoriz : run.steps.some((s) => s.status === 'error') ? Icons.PriorityHigh : Icons.Check;
  return (
    <View style={{ gap: 8, alignItems: 'flex-start' }}>
      {current != null ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <WorkingDots />
          <FadeIn key={current}>
            <Text numberOfLines={1} ellipsizeMode="tail" style={[body(15), { color: T.text2 }]}>{current}</Text>
          </FadeIn>
        </View>
      ) : null}
      {run.steps.length > 0 ? (
        <>
          <Pressable
            onPress={() => { haptic.performHapticFeedback('segmentTick'); setOpen(!open); }}
            accessibilityRole="button"
            accessibilityHint={hint}
            style={{ minHeight: 34, borderRadius: 17, overflow: 'hidden', backgroundColor: T.sunk, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8 }}
          >
            <Icon name={icon} size={14} color={T.text2} />
            <Text numberOfLines={1} style={[body(13, 'semibold'), { color: T.text2 }]}>
              {run.isWorking ? (run.steps.length === 1 ? t('1 passo') : t('%lld passos', run.steps.length)) : Activity.summary(run)}
            </Text>
            <Animated.View style={{ transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '90deg'] }) }] }}>
              <Icon name={Icons.AutoMirrored.Rounded.KeyboardArrowRight} size={14} color={T.text2} />
            </Animated.View>
          </Pressable>
          <AnimatedVisibility visible={open} kind="expand">
            <View style={{ maxWidth: 330, backgroundColor: alpha(T.panel, 0.7), borderRadius: 18, padding: 14, gap: 10 }}>
              {run.steps.map((s, i) => {
                const [stepIcon, tint] = s.status === 'error' ? [Icons.Cancel, T.danger] : s.status === 'running' ? [Icons.TripOrigin, T.actionText] : [Icons.CheckCircle, T.good];
                return (
                  <View key={i} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
                    <View style={{ paddingTop: 1 }}>
                      <Icon name={stepIcon} size={15} color={tint} />
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[body(13, 'medium'), { color: T.text }]}>{s.label}</Text>
                      {s.detail != null && s.detail.length > 0 ? (
                        <Text numberOfLines={2} ellipsizeMode="tail" style={[body(12), { color: T.text3 }]}>{s.detail}</Text>
                      ) : null}
                    </View>
                    {s.ms != null ? <Text style={[body(11), { color: T.text3, fontVariant: ['tabular-nums'] }]}>{When.duration(s.ms)}</Text> : null}
                  </View>
                );
              })}
            </View>
          </AnimatedVisibility>
        </>
      ) : null}
    </View>
  );
}

/** How it ended, when it needs something: a question (and what was answered), a failure, a stop. */
function RunFooter({ message, run }: { message: Message; run: Run }) {
  const store = useStore();
  const T = useTheme();
  return (
    <View style={{ gap: 8, alignItems: 'flex-start' }}>
      {run.isWorking ? <PillButton title={t('Parar')} icon={Icons.Stop} fill={T.chip} text={T.text} onClick={() => store.launch(() => store.stopRun(message))} /> : null}
      {/* The question it asked (ask_user), as a card: answered there, or what was answered. */}
      <ReplyQuestionCard message={message} run={run} />
      {['failed', 'interrupted', 'stopped', 'limit_reached'].includes(run.status) ? (
        <View style={{ gap: 6, alignItems: 'flex-start' }}>
          {run.error != null ? <Text style={[body(16), { color: T.danger }]}>{run.error}</Text> : null}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {/* A cut reply that got work done goes on from there first; Try again starts over. */}
            {run.canContinue ? (
              <PillButton title={t('Continuar')} icon={Icons.PlayArrow} fill={T.action} text="#ffffff" onClick={() => store.launch(() => store.continueRun(message))} />
            ) : null}
            <PillButton title={t('Tentar de novo')} icon={Icons.Refresh} fill={T.accentSoft} text={T.actionText} onClick={() => store.launch(() => store.retry(message))} />
          </View>
        </View>
      ) : null}
      {run.status === 'paused' ? (
        <PillButton title={t('Continuar')} icon={Icons.PlayArrow} fill={T.action} text="#ffffff" onClick={() => store.launch(() => store.continueRun(message))} />
      ) : null}
    </View>
  );
}

function GalleryPanel({ chat, close }: { chat: string; close: () => void }) {
  const store = useStore();
  const T = useTheme();
  const files = store.artifacts.filter(a => a.conversationId === chat ||
    (a.conversationId == null && a.messageId != null && store.messageById(a.messageId)?.conversationId === chat))
    .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  useEffect(() => { if (store.page) close(); }, [store.page, close]);
  return (
    <Sheet title={t('Mídias e arquivos')} cancel={t('Fechar')} onDismiss={close}>
      <FlatList data={files} keyExtractor={a => a.id} contentContainerStyle={{ padding: 16, gap: 16 }}
        ListEmptyComponent={<Text style={[body(16), { color: T.text2 }]}>{t('Nenhum arquivo nesta conversa.')}</Text>}
        renderItem={({ item }) => <ArtifactStrip artifacts={[item]} />} />
    </Sheet>
  );
}

function FavoritesPanel({ chat, close }: { chat: string; close: () => void }) {
  const store = useStore();
  const T = useTheme();
  return (
    <Sheet title={t('Mensagens favoritas')} cancel={t('Fechar')} onDismiss={close}>
      <FlatList data={store.favorites.filter(([id]) => id === chat)} keyExtractor={row => row[1]}
        contentContainerStyle={{ padding: 16, gap: 16 }}
        ListEmptyComponent={<Text style={[body(16), { color: T.text2 }]}>{t('Nenhuma mensagem favorita.')}</Text>}
        renderItem={({ item: [, id] }) => {
          const message = store.messageById(id);
          return (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Pressable accessibilityRole="button" style={{ flex: 1, paddingVertical: 12 }}
                onPress={() => { close(); store.launch(() => store.openHit(chat, id)); }}>
                <Text numberOfLines={3} style={[body(16), { color: T.text }]}>
                  {message?.conversationId === chat && message.text.trim() ? message.text : t('Abrir mensagem')}
                </Text>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={t('Remover dos favoritos')}
                style={{ padding: 14 }} onPress={() => store.toggleFavorite(chat, id)}>
                <Icon name={Icons.Close} size={20} color={T.text2} />
              </Pressable>
            </View>
          );
        }} />
    </Sheet>
  );
}
