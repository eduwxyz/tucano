import { FindResults } from './Find';
import { useRef, useState, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { FlatList, Keyboard, Pressable, ScrollView, Text, TextInput, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Author, type Agent, type Conversation, type Message } from '../core/Models';
import { Route, useNav } from '../app/Nav';
import { useStore, type Store } from '../app/Store';
import { AgentFace, GroupFace, PersonFace } from '../ui/Components';
import { Chip, Field, Icon, Icons } from '../ui/Design';
import { t } from '../ui/L10n';
import { Activity } from '../ui/Presence';
import { alpha, body, display, useTheme } from '../ui/Theme';
import { When } from '../ui/When';
import { AnimatedVisibility } from './Chat';
import { NewChannelSheet, NewConversationSheet } from './Channels';
import { DropdownMenu, MenuChoice, Refreshable, RoundInkButton, rememberHaptics } from './TeamKit';

/** Channels and direct messages, the latest first: who's working shows it, what's new is counted. (ChatsScreen) */
export function ChatsScreen() {
  const store = useStore();
  const nav = useNav();
  const T = useTheme();
  const insets = useSafeAreaInsets();
  const haptics = rememberHaptics();
  const searchInput = useRef<ComponentRef<typeof TextInput>>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<ChatFilter>('All');
  const [searching, setSearching] = useState(false);
  const [menu, setMenu] = useState(false);
  const [newChannel, setNewChannel] = useState(false);
  const [newConversation, setNewConversation] = useState(false);

  const people = filter === 'People' ? withPeople(store) : new Set<string>();
  const needle = search.toLowerCase();
  const shown = store.recentConversations.filter((c) => (search.length === 0 || store.title(c).toLowerCase().includes(needle)) && kept(store, filter, c, people));
  // Stable sort preserves recency in both groups without changing Today.
  if (store.chatPins.size) shown.sort((a, b) => Number(store.chatPins.has(b.id)) - Number(store.chatPins.has(a.id)));
  // People only on a Tucano with people.
  const filters: ChatFilter[] = store.isShared ? ChatFilters : ['All', 'Unread', 'Agents', 'Channels'];

  const head = (
    <View>
      <View style={{ paddingTop: 8, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center' }}>
        <Text accessibilityRole="header" style={[display(34, 'black'), { color: T.text, flex: 1 }]}>{t('Conversas')}</Text>
        <View>
          <RoundInkButton icon={Icons.Add} label={t('Nova conversa')} onClick={() => setMenu(true)} />
          <DropdownMenu expanded={menu} onDismissRequest={() => setMenu(false)} containerColor={T.panel}>
            <MenuChoice title={t('Nova conversa')} icon={Icons.ChatBubbleOutline} onClick={() => { setMenu(false); setNewConversation(true); }} />
            <MenuChoice title={t('Novo canal')} icon={Icons.Tag} onClick={() => { setMenu(false); setNewChannel(true); }} />
          </DropdownMenu>
        </View>
      </View>
      {/* Edge to edge: the chips scroll under the screen's sides. */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 16 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
        {filters.map((f) => (
          <Chip
            key={f}
            title={title(f)}
            selected={filter === f}
            onClick={() => {
              if (filter !== f) haptics.selection();
              setFilter(f);
            }}
          />
        ))}
      </ScrollView>
      <SearchField
        search={search}
        onSearch={setSearch}
        searching={searching}
        onFocus={setSearching}
        cancel={() => {
          setSearch('');
          searchInput.current?.blur();
          Keyboard.dismiss();
        }}
        inputRef={searchInput}
        style={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 14 }}
      />
    </View>
  );

  return (
    <>
      <Refreshable onRefresh={() => store.reload()} modifier={{ flex: 1, backgroundColor: T.bg, paddingTop: insets.top }}>
        <FlatList
          data={shown}
          keyExtractor={(c) => c.id}
          renderItem={({ item: c }) => (
            <View style={{ paddingHorizontal: 10, paddingBottom: 4 }}>
              <ChatRow store={store} c={c} open={() => nav.open(Route.Chat(c.id))} />
            </View>
          )}
          ListHeaderComponent={head}
          ListFooterComponent={search && filter === 'All' ? <FindResults query={search}/> : undefined}
          ListEmptyComponent={search && filter === 'All' ? undefined :
            <Text style={[body(15), { color: T.text3, textAlign: 'center', paddingHorizontal: 20, paddingTop: 40 }]}>
              {filter === 'Unread'
                ? (search ? t('Nenhuma conversa não lida com esse nome.') : t('Você está em dia.'))
                : (search ? t('Nenhuma conversa com esse nome.') : t('Nenhuma conversa aqui ainda.'))}
            </Text>
          }
          contentContainerStyle={{ paddingBottom: 16 }}
          keyboardShouldPersistTaps="handled"
          style={{ flex: 1 }}
        />
      </Refreshable>
      {newChannel ? <NewChannelSheet created={(id) => store.go(Route.Chat(id))} onDismiss={() => setNewChannel(false)} /> : null}
      {newConversation ? <NewConversationSheet opened={(id) => store.go(Route.Chat(id))} onDismiss={() => setNewConversation(false)} /> : null}
    </>
  );
}

type ChatFilter = 'All' | 'Unread' | 'Agents' | 'Channels' | 'People';

const ChatFilters: ChatFilter[] = ['All', 'Unread', 'Agents', 'Channels', 'People'];

function title(f: ChatFilter): string {
  switch (f) {
    case 'All':
      return t('Tudo');
    case 'Unread':
      return t('Não lidas');
    case 'Agents':
      return t('Agentes');
    case 'Channels':
      return t('Canais');
    case 'People':
      return t('Pessoas');
  }
}

function kept(store: Store, filter: ChatFilter, c: Conversation, withPeople: ReadonlySet<string>): boolean {
  switch (filter) {
    case 'All':
      return true;
    case 'Unread':
      return c.unread > 0;
    case 'Agents':
      return !c.isChannel && store.agent(c.name) != null;
    case 'Channels':
      return c.isChannel;
    case 'People':
      return (!c.isChannel && store.agent(c.name) == null && store.person(c.name) != null) || withPeople.has(c.id);
  }
}

/** The conversations someone else of the team wrote in. */
function withPeople(store: Store): Set<string> {
  const out = new Set<string>();
  for (const m of store.messages.values()) if (Author.personId(m.author) != null && !store.isMine(m.author)) out.add(m.conversationId);
  return out;
}

/** The search, on a sunk capsule; while typing, Cancelar gets out of it (the tab bar steps aside for the keyboard). */
function SearchField({
  search,
  onSearch,
  searching,
  onFocus,
  cancel,
  inputRef,
  style,
}: {
  search: string;
  onSearch: (v: string) => void;
  searching: boolean;
  onFocus: (focused: boolean) => void;
  cancel: () => void;
  inputRef: RefObject<ComponentRef<typeof TextInput> | null>;
  style?: StyleProp<ViewStyle>;
}) {
  const T = useTheme();
  const clear = t('Limpar a busca');
  return (
    <View style={[{ alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center' }, style]}>
      <View style={{ flex: 1, minHeight: 44, backgroundColor: T.sunk, borderRadius: 22, paddingLeft: 14, paddingRight: 6, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Icon name={Icons.Search} size={18} color={T.text3} />
        <Field
          inputRef={inputRef}
          value={search}
          onValueChange={onSearch}
          placeholder={t('Buscar conversas')}
          singleLine
          textStyle={body(16)}
          imeAction="search"
          onDone={() => {}}
          submitBehavior="submit"
          autoCorrect={false}
          onFocusChange={onFocus}
          style={{ flex: 1, minHeight: 40 }}
        />
        {search.length > 0 ? (
          <Pressable
            onPress={() => onSearch('')}
            accessibilityRole="button"
            accessibilityLabel={clear}
            style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' }}
          >
            <Icon name={Icons.Cancel} size={18} color={T.text3} />
          </Pressable>
        ) : null}
      </View>
      <AnimatedVisibility visible={searching} kind="slide">
        <Pressable onPress={cancel} accessibilityRole="button" style={{ marginLeft: 8, minHeight: 44, paddingHorizontal: 4, paddingVertical: 11, justifyContent: 'center' }}>
          <Text style={[body(16, 'medium'), { color: T.actionText }]}>{t('Cancelar')}</Text>
        </Pressable>
      </AnimatedVisibility>
    </View>
  );
}

/** Who's writing in a channel: "Lia", or "Lia e mais 2". */
function writer(store: Store, c: Conversation): string | null {
  if (!c.isChannel) return store.agent(c.name)?.name ?? null;
  const busy = c.members.filter((id) => store.isWorking(id)).map((id) => store.agent(id)?.name).filter((n): n is string => n != null);
  return busy.length > 1 ? t('%@ e mais %lld', busy[0], busy.length - 1) : (busy[0] ?? null);
}

function ChatRow({ store, c, open }: { store: Store; c: Conversation; open: () => void }) {
  const T = useTheme();
  const last = store.last(c.id);
  const author = last != null ? store.agent(Author.agentId(last.author)) : null;
  const busy = c.isChannel ? c.members.some((id) => store.isWorking(id)) : store.isWorking(c.name);
  const run = store.working.find((m) => m.conversationId === c.id)?.run ?? null;
  const unreadLabel = t('%lld novas', c.unread);
  let line: ReactNode;
  if (busy) {
    const word = Activity.word(run);
    const who = c.isChannel ? writer(store, c) : null;
    line = (
      <Text numberOfLines={1} ellipsizeMode="tail" style={[body(15, 'semibold'), { color: T.actionText, flex: 1 }]}>
        {c.isChannel ? (who != null ? `${who} · ${word}` : word) : word}
      </Text>
    );
  } else {
    line = (
      <Text numberOfLines={1} ellipsizeMode="tail" style={[body(15), { color: c.unread > 0 ? T.text : T.text2, flex: 1 }]}>
        {preview(store, last, author, T.text)}
      </Text>
    );
  }
  return (
    <Pressable
      onPress={open}
      android_ripple={{ color: alpha(T.text, 0.08) }}
      style={{ alignSelf: 'stretch', borderRadius: 22, overflow: 'hidden', backgroundColor: busy ? T.panel : 'transparent', paddingVertical: 12, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 14 }}
    >
      <ChatFace store={store} c={c} busy={busy} />
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text numberOfLines={1} ellipsizeMode="tail" style={[body(16, 'bold'), { color: T.text, flex: 1 }]}>{c.isChannel ? `# ${c.name}` : store.title(c)}</Text>
          {store.chatPins.has(c.id) && <Icon name={Icons.PushPin} size={16} color={T.text2} accessibilityLabel={t('Conversa fixada')} />}
          {last != null ? <Text style={[body(13), { color: c.unread > 0 ? T.actionText : T.text3 }]}>{When.ago(last.at)}</Text> : null}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {!busy && store.draft(c.id, null).trim() !== '' && (
            <Text numberOfLines={1} style={[body(14, 'semibold'), { color: T.actionText, maxWidth: '44%' }]}>{t('Rascunho')}</Text>
          )}
          {line}
          {store.muted.includes(c.id) && (
            <Icon name={Icons.NotificationsOff} size={16} color={T.text2} accessibilityLabel={t('Conversa silenciada')} />
          )}
          {c.unread > 0 ? (
            <View
              accessible
              accessibilityLabel={unreadLabel}
              style={{ minHeight: 22, minWidth: 22, backgroundColor: T.action, borderRadius: 11, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' }}
            >
              <Text style={[body(12, 'bold'), { color: '#ffffff' }]}>{`${c.unread}`}</Text>
            </View>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

function ChatFace({ store, c, busy }: { store: Store; c: Conversation; busy: boolean }) {
  const T = useTheme();
  if (c.isChannel) {
    const members = c.members.map((id) => store.agent(id)).filter((a): a is Agent => a != null);
    return <GroupFace agents={members} size={52} working={busy} ring={busy ? T.panel : T.bg} />;
  }
  const agent = store.agent(c.name);
  if (agent != null) return <AgentFace agent={agent} size={52} working={busy} />;
  const person = store.person(c.name);
  if (person != null) return <PersonFace person={person} size={52} />;
  return <AgentFace agent={null} size={52} />;
}

/** The last message, short: who wrote it (in bold, in a channel), then what. */
function preview(store: Store, m: Message | null, author: Agent | null, ink: string): ReactNode {
  if (m == null) return t('Nenhuma mensagem ainda');
  // In a DM the name is already the title.
  const inChannel = store.conversation(m.conversationId)?.isChannel === true;
  const personId = Author.personId(m.author);
  const who = store.isMine(m.author) ? t('Você') : personId != null ? store.name(personId) : inChannel ? (author?.name ?? null) : null;
  const text = m.text.replace(/[*_`#>]/g, '').replace(/\n/g, ' ').trim();
  const shown = text.length === 0 ? (m.run?.isWorking === true ? t('trabalhando…') : '…') : text;
  if (who == null) return shown;
  return (
    <>
      <Text style={[body(15, 'semibold'), { color: ink }]}>{`${who}: `}</Text>
      {shown}
    </>
  );
}
