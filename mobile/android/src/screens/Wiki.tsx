import { Fragment, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
  type LayoutRectangle,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { useNav, Route } from '../app/Nav';
import { Refusal, useStore } from '../app/Store';
import {
  obj,
  plain,
  WikiChange,
  WikiIndex,
  WikiReview,
  WikiSource,
  WikiVersion,
  type JSON,
  type WikiHit,
  type WikiOp,
  type WikiPage,
  type WikiPageInfo,
} from '../core/Models';
import { inline, MarkdownView } from '../ui/Components';
import { card, GroupLabel, Icon, IconTile, Icons, Pill, PillButton, type IconName } from '../ui/Design';
import { t, tp } from '../ui/L10n';
import { BarAction, Confirm, Screen, Sheet } from '../ui/Scaffolds';
import { alpha, body, useTheme } from '../ui/Theme';
import { When } from '../ui/When';
import { YouSearchField } from './Connectors';
import {
  rememberYouSuccess,
  YouAction,
  YouBarIcon,
  YouBarMenu,
  YouDiscardAsk,
  YouDivider,
  YouErrorLine,
  YouField,
  YouHalfButton,
  YouList,
  YouLoading,
  YouMenuItem,
  YouRow,
  YouRows,
  YouSection,
  YouSegmented,
  YouSmallButton,
  YouSpinner,
  YouSwipe,
  YouSwipeRow,
  YouText,
  YouUnavailable,
  youWords,
} from './YouForms';

// MARK: the wiki (WikiScreens.swift)

/**
 * The team's wiki: what it knows, searchable, by kind. On its own (a pushed screen with its bar), or
 * inside the Time tab (`embedded`: its own search field, and the add button lives by the tab's title,
 * as `WikiAddMenu`).
 */
export function WikiScreen({ embedded = false }: { embedded?: boolean }) {
  const store = useStore();
  const nav = useNav();
  const T = useTheme();
  const [index, setIndex] = useState<WikiIndex | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searched, setSearched] = useState('');
  const [attempt, retry] = useState(0);
  const [hits, setHits] = useState<WikiHit[]>([]);
  const [query, setQuery] = useState('');
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const indexNow = useRef(index);
  indexNow.current = index;

  const load = async (alive: () => boolean = () => true) => {
    try {
      const i = await store.wiki();
      if (!alive()) return;
      setIndex(i);
      setFailed(false);
    } catch {
      if (!alive()) return;
      setFailed(indexNow.current == null);
    }
  };
  useEffect(() => {
    setSearched('');
    if (query.length === 0) return;
    let alive = true;
    const wait = setTimeout(() => {
      void (async () => {
        try {
          const found = await store.wikiSearch(query);
          if (!alive) return;
          setHits(found);
          setSearchError(null);
        } catch (e) {
          if (!alive) return;
          setSearchError(t('Não consegui buscar na wiki.') + (e instanceof Refusal ? ' ' + e.why : ''));
        }
        setSearched(query);
      })();
    }, 250);
    return () => { alive = false; clearTimeout(wait); };
  }, [query, attempt, store.wikiRevision]);
  useEffect(() => {
    let alive = true;
    void load(() => alive);
    return () => { alive = false; };
  }, [store.wikiRevision]);

  const i = index;
  let shown: ReactNode;
  if (query.length > 0) {
    shown = searched !== query ? <ActivityIndicator /> : searchError ? (
      <View style={{ gap: 12 }}>
        <Text style={[body(15), { color: T.text2 }]}>{searchError}</Text>
        <Pressable accessibilityRole="button" onPress={() => retry(n => n + 1)}>
          <Text style={[body(16, 'semibold'), {color: T.actionText}]}>{t('Tentar novamente')}</Text>
        </Pressable>
      </View>
    ) : hits.length === 0 ? (
      <Text style={[body(15), { color: T.text3, alignSelf: 'stretch', paddingTop: 30, textAlign: 'center' }]}>{t('Nada na wiki com isso.')}</Text>
    ) : (
      <WikiRows pages={hits.map((h) => [h.title, h.snippet] as const)} markdown open={(title) => nav.open(Route.Wiki(title))} />
    );
  } else if (i != null) {
    shown = (
      <>
        {i.pending > 0 ? (
          <Pressable
            onPress={() => nav.open(Route.WikiChanges)}
            accessibilityRole="button"
            style={{ alignSelf: 'stretch', marginBottom: 22, backgroundColor: T.accentSoft, borderRadius: 22, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12 }}
          >
            <IconTile icon={Icons.Inbox} size={36} />
            <Text style={[body(15, 'semibold'), { color: T.actionText, flex: 1 }]}>{tp('%lld mudanças esperando sua aprovação', i.pending)}</Text>
            <Icon name={Icons.ChevronRight} size={18} color={T.actionText} />
          </Pressable>
        ) : null}
        {groups(i).map(([kind, pages]) => (
          <View key={`kind:${kind}`} style={{ paddingBottom: 22, gap: 10 }}>
            <GroupLabel text={kind.length > 0 ? kind : t('Páginas')} />
            <WikiRows pages={pages.map((p) => [p.title, p.summary] as const)} markdown={false} open={(title) => nav.open(Route.Wiki(title))} />
          </View>
        ))}
        {i.pages.length === 0 ? (
          <View style={{ paddingTop: 20 }}>
            <YouUnavailable title={t('A wiki está vazia')} icon={Icons.CollectionsBookmark} detail={t('Conforme você conversa com o time, o que vale guardar vira página aqui.')} />
          </View>
        ) : null}
      </>
    );
  } else if (failed) {
    shown = (
      <View style={{ paddingTop: 20 }}>
        <YouUnavailable title={t('Não consegui abrir a wiki')} icon={Icons.WifiOff} />
      </View>
    );
  } else {
    shown = (
      <View style={{ marginTop: 40, minHeight: 60 }}>
        <YouLoading />
      </View>
    );
  }

  const content = (
    <ScrollView
      style={{ flex: 1, backgroundColor: T.bg }}
      contentContainerStyle={{ paddingLeft: 20, paddingRight: 20, paddingTop: embedded ? 8 : 4, paddingBottom: 20 }}
      keyboardShouldPersistTaps="handled"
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
      <View style={{ paddingBottom: 16 }}>
        <YouSearchField placeholder={t('Buscar na wiki')} value={query} onChange={setQuery} />
      </View>
      {shown}
    </ScrollView>
  );
  if (embedded) return content;
  return (
    <Screen title={t('Wiki')} onBack={() => nav.back()} actions={<WikiAddMenu />}>
      {content}
    </Screen>
  );
}

/** Java's String.CASE_INSENSITIVE_ORDER: char by char, upper then lower case. */
function caseInsensitive(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  for (let k = 0; k < n; k++) {
    let c1 = a[k];
    let c2 = b[k];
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
  return a.length - b.length;
}

function groups(i: WikiIndex): [string, WikiPageInfo[]][] {
  const by = new Map<string, WikiPageInfo[]>();
  for (const p of i.pages) {
    const list = by.get(p.kind);
    if (list) list.push(p);
    else by.set(p.kind, [p]);
  }
  return [...by.entries()]
    .map(([k, v]): [string, WikiPageInfo[]] => [k, [...v].sort((x, y) => caseInsensitive(x.title, y.title))])
    .sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
}

/** Pages in a soft card, one under the other: the title, a line of what it says. */
function WikiRows({ pages, markdown, open }: { pages: readonly (readonly [string, string])[]; markdown: boolean; open: (title: string) => void }) {
  const T = useTheme();
  return (
    <View style={{ alignSelf: 'stretch', backgroundColor: T.panel, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 4 }}>
      {pages.map(([title, line], k) => (
        <Fragment key={`${k}:${title}`}>
          {k > 0 ? <View style={{ height: 0.5, backgroundColor: T.border }} /> : null}
          <Pressable
            onPress={() => open(title)}
            accessibilityRole="button"
            style={{ alignSelf: 'stretch', minHeight: 52, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }}
          >
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={[body(16, 'semibold'), { color: T.text }]}>{title}</Text>
              {line.length > 0 ? (
                <Text numberOfLines={2} style={[body(14), { color: T.text2 }]}>
                  {markdown ? inline(line, T.text2, () => {}) : line}
                </Text>
              ) : null}
            </View>
            <Icon name={Icons.ChevronRight} size={18} color={T.text3} />
          </Pressable>
        </Fragment>
      ))}
    </View>
  );
}

/** Where an anchor sits on the window, for a menu to drop from it. */
type Frame = { x: number; y: number; width: number; height: number };

/**
 * Material's DropdownMenu: a small raised panel under its anchor (over it when there's no room
 * below, slid in when it would leave the window), closed by a tap outside or back.
 */
function Dropdown({ open, onDismiss, anchor, children }: { open: boolean; onDismiss: () => void; anchor: Frame | null; children?: ReactNode }) {
  const T = useTheme();
  const window = useWindowDimensions();
  const [size, setSize] = useState<LayoutRectangle | null>(null);
  useEffect(() => { if (!open) setSize(null); }, [open]);
  if (!open || anchor == null) return null;
  const margin = 48; // MenuVerticalMargin
  let left = 0;
  let top = 0;
  if (size != null) {
    left = anchor.x;
    if (left + size.width > window.width) left = anchor.x + anchor.width - size.width;
    left = Math.max(0, Math.min(left, window.width - size.width));
    top = anchor.y + anchor.height;
    if (top + size.height > window.height - margin) top = anchor.y - size.height;
    top = Math.max(margin, Math.min(top, window.height - margin - size.height));
  }
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onDismiss}>
      <Pressable style={{ flex: 1 }} onPress={onDismiss} accessible={false} />
      <View
        onLayout={(e) => {
          const l = e.nativeEvent.layout;
          if (size == null || size.width !== l.width || size.height !== l.height) setSize(l);
        }}
        style={{
          position: 'absolute',
          left,
          top,
          opacity: size == null ? 0 : 1,
          minWidth: 112,
          maxWidth: 280,
          maxHeight: window.height - 2 * margin,
          paddingVertical: 8,
          borderRadius: 4,
          backgroundColor: T.raised,
          elevation: 3,
          shadowColor: '#000',
          shadowOpacity: 0.15,
          shadowRadius: 6,
          shadowOffset: { width: 0, height: 2 },
        }}
      >
        <ScrollView bounces={false}>{children}</ScrollView>
      </View>
    </Modal>
  );
}

/** Material's DropdownMenuItem with a leading icon. */
function MenuEntry({ title, icon, onClick }: { title: string; icon: IconName; onClick: () => void }) {
  const T = useTheme();
  return (
    <Pressable
      onPress={onClick}
      accessibilityRole="menuitem"
      android_ripple={{ color: alpha(T.text, 0.12) }}
      style={{ minHeight: 48, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 12 }}
    >
      <Icon name={icon} size={24} color={T.text} />
      <Text style={[body(16), { color: T.text, paddingRight: 12 }]}>{title}</Text>
    </Pressable>
  );
}

/** A file the person picked: its name and its bytes (as base64, the way the call sends them). */
async function readPicked(): Promise<[string, string] | null> {
  try {
    const result = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
    if (result.canceled) return null;
    const asset = result.assets[0];
    if (asset == null) return null;
    const name = asset.name || asset.uri.split('/').filter((s) => s.length > 0).pop() || 'file';
    const data = await new File(asset.uri).base64();
    return [name, data];
  } catch {
    return null;
  }
}

/**
 * What to add to the wiki, and its other places: a note, a link or a file for the curator, the
 * changes waiting, the review, the sources, the wiki's model. The "+" round button, or an anchor of
 * the caller's (`anchor` gets the way to open the menu).
 */
export function WikiAddMenu({ anchor }: { anchor?: ((open: () => void) => ReactNode) | null } = {}) {
  const store = useStore();
  const nav = useNav();
  const T = useTheme();
  const success = rememberYouSuccess();
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState<string | null>(null); // note, link
  const [frame, setFrame] = useState<Frame | null>(null);
  const box = useRef<ComponentRef<typeof View>>(null);

  const show = () => {
    const v = box.current;
    if (v == null) { setFrame(null); setOpen(true); return; }
    v.measureInWindow((x, y, width, height) => {
      setFrame({ x, y, width, height });
      setOpen(true);
    });
  };
  const file = () => {
    void (async () => {
      const picked = await readPicked();
      if (picked == null) return;
      const [name, data] = picked;
      store.launch(async () => {
        try {
          await store.request('wikiAddFile', { name, data });
          success();
        } catch (e) {
          store.problem = youWords(e);
        }
      });
    })();
  };
  const close = () => setOpen(false);

  return (
    <>
      <View ref={box} collapsable={false}>
        {anchor != null ? anchor(show) : <YouBarIcon icon={Icons.Add} label={t('Adicionar à wiki')} onClick={show} />}
      </View>
      <Dropdown open={open} onDismiss={close} anchor={frame}>
        <Text style={[body(12, 'semibold'), { color: T.text3, paddingHorizontal: 16, paddingVertical: 6 }]}>{t('Mandar pro curador')}</Text>
        <MenuEntry title={t('Nota')} icon={Icons.EditNote} onClick={() => { close(); setAdding('note'); }} />
        <MenuEntry title={t('Link')} icon={Icons.Link} onClick={() => { close(); setAdding('link'); }} />
        <MenuEntry title={t('Arquivo')} icon={Icons.Description} onClick={() => { close(); file(); }} />
        <View style={{ height: 1, backgroundColor: T.border }} />
        <MenuEntry title={t('Mudanças')} icon={Icons.Inbox} onClick={() => { close(); nav.open(Route.WikiChanges); }} />
        <MenuEntry title={t('Revisão')} icon={Icons.AutoMirrored.Rounded.ManageSearch} onClick={() => { close(); nav.open(Route.WikiReview); }} />
        <MenuEntry title={t('Fontes')} icon={Icons.FormatQuote} onClick={() => { close(); nav.open(Route.WikiSources); }} />
        <MenuEntry title={t('Modelo da wiki')} icon={Icons.AutoMirrored.Rounded.ListAlt} onClick={() => { close(); nav.open(Route.WikiSchema); }} />
      </Dropdown>
      {adding != null ? <WikiAddSheet kind={adding} onDismiss={() => setAdding(null)} /> : null}
    </>
  );
}

/** A page, to read: its links go to their pages, and who cites it is at the end. */
export function WikiPageScreen({ title }: { title: string }) {
  const store = useStore();
  const nav = useNav();
  const T = useTheme();
  const [page, setPage] = useState<WikiPage | null>(null);
  const [missing, setMissing] = useState(false);
  const [failed, setFailed] = useState<string | null>(null); // couldn't ask, or the server said no: not the same as a page that doesn't exist
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const pageNow = useRef(page);
  pageNow.current = page;
  const live = store.phase === 'live';

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const p = await store.wikiPage(title);
        if (!alive) return;
        setPage(p);
        setMissing(false);
        setFailed(null);
      } catch (e) {
        if (!alive || !(e instanceof Refusal)) return;
        const empty = e.why === t('Resposta vazia do servidor.') || e.why === t('Resposta inesperada do servidor.') || e.why === t('vazio');
        if (e.offline) {
          if (pageNow.current == null) setFailed(t('Sem conexão com o seu Tucano.'));
        } else if (empty) {
          setMissing(true); // the server answered null: no page by that title
        } else if (pageNow.current == null) {
          setFailed(e.why);
        }
      }
    })();
    return () => { alive = false; };
  }, [store.wikiRevision, live, attempt]);

  const p = page;
  let shown: ReactNode;
  if (p != null) {
    shown = (
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 20, gap: 16 }}>
        <View style={{ gap: 6 }}>
          {p.kind.length > 0 ? (
            <View style={{ alignSelf: 'flex-start' }}>
              <Pill text={p.kind} color={T.accent} />
            </View>
          ) : null}
          <Text selectable style={[body(32, 'bold'), { color: T.text }]}>{p.title}</Text>
          <Text style={[body(12), { color: T.text3 }]}>{t('Atualizada %@', When.ago(p.updatedAt))}</Text>
        </View>
        <MarkdownView text={p.body} size={17} />
        {p.backlinks.length > 0 ? (
          <View style={[card(T), { alignSelf: 'stretch', gap: 8 }]}>
            <Text style={[body(17, 'semibold'), { color: T.text }]}>{t('Citada em')}</Text>
            <FlowLinks titles={p.backlinks} />
          </View>
        ) : null}
      </ScrollView>
    );
  } else if (missing) {
    shown = (
      <View style={{ paddingTop: 40 }}>
        <YouUnavailable title={t('Essa página ainda não existe')} icon={Icons.QuestionMark} detail={t('Ela é citada, mas ninguém escreveu ainda.')} />
      </View>
    );
  } else if (failed != null) {
    shown = (
      <View style={{ paddingTop: 40 }}>
        <YouUnavailable title={t('Não consegui abrir')} icon={Icons.WifiOff} detail={failed} action={t('Tentar de novo')} onAction={() => setAttempt((a) => a + 1)} />
      </View>
    );
  } else {
    shown = (
      <View style={{ alignSelf: 'stretch', paddingTop: 80, alignItems: 'center' }}>
        <YouSpinner />
      </View>
    );
  }

  return (
    <>
      <Screen
        title=""
        onBack={() => nav.back()}
        actions={
          p != null ? (
            <YouBarMenu
              icon={Icons.MoreHoriz}
              label={t('Mais')}
              items={[
                new YouMenuItem(t('Editar'), Icons.Edit, false, () => setEditing(true)),
                new YouMenuItem(t('Histórico'), Icons.History, false, () => nav.open(Route.WikiHistory(p.title))),
                new YouMenuItem(t('Apagar página'), Icons.Delete, true, () => setRemoving(true)),
              ]}
            />
          ) : null
        }
      >
        {shown}
      </Screen>
      {removing ? (
        <Confirm
          title={t('Apagar %@?', title)}
          message={t('Fica no histórico; dá pra voltar.')}
          action={t('Apagar')}
          destructive
          onDismiss={() => setRemoving(false)}
          onConfirm={() => {
            store.launch(async () => {
              await store.perform('wikiRemove', { title }, t('Não consegui apagar.'));
              store.wikiRevision++;
            });
            nav.back();
          }}
        />
      ) : null}
      {editing && p != null ? <WikiEditor page={p} saved={(saved) => setPage(saved)} onDismiss={() => setEditing(false)} /> : null}
    </>
  );
}

/** Pages that cite this one, each a link to it. */
export function FlowLinks({ titles }: { titles: readonly string[] }) {
  const nav = useNav();
  const T = useTheme();
  return (
    <View style={{ gap: 8 }}>
      {titles.map((title, k) => (
        <Pressable
          key={`${k}:${title}`}
          onPress={() => nav.open(Route.Wiki(title))}
          accessibilityRole="link"
          style={{ alignSelf: 'flex-start', paddingVertical: 2, flexDirection: 'row', alignItems: 'center', gap: 6 }}
        >
          <Icon name={Icons.Link} size={16} color={T.accent} />
          <Text style={[body(15), { color: T.accent }]}>{title}</Text>
        </Pressable>
      ))}
    </View>
  );
}

// MARK: more of the wiki (WikiMore.swift)

/** Giving the curator something to read: a note or a link. It turns them into changes to approve. */
export function WikiAddSheet({ kind, onDismiss }: { kind: string; onDismiss: () => void }) {
  const store = useStore();
  const success = rememberYouSuccess();
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const note = kind === 'note';
  return (
    <Sheet
      onDismiss={onDismiss}
      title={note ? t('Nota pra wiki') : t('Link pra wiki')}
      confirm={t('Mandar')}
      confirmEnabled={!busy && text.trim().length > 0}
      busy={busy}
      onConfirm={() => {
        setBusy(true);
        store.launch(async () => {
          try {
            if (note) {
              const p: Record<string, JSON> = { text };
              if (title.length > 0) p.title = title;
              await store.request('wikiAddNote', p);
            } else {
              await store.request('wikiAddLink', { url: text.trim() });
            }
            success();
            store.problem = null;
            onDismiss();
          } catch (e) {
            setError(youWords(e));
          } finally {
            setBusy(false);
          }
        });
      }}
    >
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
        <YouSection>
          {note ? (
            <>
              <YouField placeholder={t('Título (opcional)')} value={title} onChange={setTitle} />
              <YouDivider />
              <YouField placeholder={t('O que vale guardar')} value={text} onChange={setText} singleLine={false} minLines={5} />
            </>
          ) : (
            <YouField placeholder="https://" value={text} onChange={setText} keyboard="uri" capitalization="none" autocorrect={false} />
          )}
        </YouSection>
        {error != null ? <YouErrorLine text={error} /> : null}
      </ScrollView>
    </Sheet>
  );
}

/** What the curator read: conversations, notes, links, files, and how many changes each became. */
export function WikiSourcesScreen() {
  const store = useStore();
  const nav = useNav();
  const T = useTheme();
  const [sources, setSources] = useState<WikiSource[] | null>(null);
  const [reading, setReading] = useState<[string, string] | null>(null);
  const live = store.phase === 'live';

  useEffect(() => {
    if (!live) return;
    let alive = true;
    void (async () => {
      let list: WikiSource[] = [];
      try { list = await store.request('wikiSources', {}, WikiSource.list); } catch { list = []; }
      if (alive) setSources([...list].sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0)));
    })();
    return () => { alive = false; };
  }, [store.wikiRevision, live]);

  const status = (s: WikiSource): string => {
    switch (s.status) {
      case 'reading': return t('Lendo…');
      case 'failed': return s.error ?? t('Falhou');
      default: {
        const parts: string[] = [];
        if (s.addedAt != null) parts.push(When.ago(s.addedAt));
        if (s.changes != null) parts.push(s.changes === 1 ? t('%lld mudança', s.changes) : t('%lld mudanças', s.changes));
        return parts.join(' · ');
      }
    }
  };

  const list = sources ?? [];
  return (
    <>
      <Screen title={t('Fontes')} onBack={() => nav.back()}>
        <View style={{ flex: 1 }}>
          <YouList>
            {list.length > 0 ? (
              <YouSection>
                <YouRows
                  items={list}
                  keyOf={(s: WikiSource) => s.id}
                  row={(s: WikiSource) => (
                    <YouSwipeRow
                      end={
                        new YouSwipe(t('Ler de novo'), Icons.Refresh, T.accent, () => {
                          store.launch(() => store.perform('wikiIngestAgain', { id: s.id }, t('Não consegui.')));
                        })
                      }
                    >
                      <YouRow
                        onClick={() => {
                          store.launch(async () => {
                            let o: Record<string, JSON> | undefined;
                            try { o = obj(await store.request('wikiSource', { id: s.id })); } catch { o = undefined; }
                            if (o == null) return;
                            setReading([s.title ?? '', plain(o['text']) ?? '']);
                          });
                        }}
                      >
                        <Icon name={sourceIcon(s.kind)} size={22} color={T.accent} />
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text numberOfLines={2} style={[body(15, 'medium'), { color: T.text }]}>{s.title ?? t('Fonte')}</Text>
                          <Text style={[body(12), { color: s.status === 'failed' ? T.danger : T.text3 }]}>{status(s)}</Text>
                        </View>
                      </YouRow>
                    </YouSwipeRow>
                  )}
                />
              </YouSection>
            ) : null}
            {sources != null && sources.length === 0 ? (
              <View style={{ paddingTop: 40 }}>
                <YouUnavailable title={t('Nenhuma fonte ainda')} icon={Icons.Inbox} />
              </View>
            ) : null}
          </YouList>
          {sources == null ? (
            <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}>
              <YouLoading />
            </View>
          ) : null}
        </View>
      </Screen>
      {reading != null ? (
        <Sheet onDismiss={() => setReading(null)} title={reading[0]} cancel={t('Fechar')}>
          <ScrollView contentContainerStyle={{ padding: 20 }}>
            <MarkdownView text={reading[1]} size={15} />
          </ScrollView>
        </Sheet>
      ) : null}
    </>
  );
}

function sourceIcon(kind: string | null): IconName {
  switch (kind) {
    case 'conversation': return Icons.Forum;
    case 'message': return Icons.ChatBubble;
    case 'note': return Icons.EditNote;
    case 'link': return Icons.Link;
    default: return Icons.Description;
  }
}

/** The wiki's review: what it found broken, missing or not adding up, each with a fix to approve. */
export function WikiReviewScreen() {
  const store = useStore();
  const nav = useNav();
  const T = useTheme();
  const [review, setReview] = useState<WikiReview | null>(null);
  const load = async () => {
    try { setReview(await store.request('wikiReview', {}, WikiReview)); } catch { /* keeps what it had */ }
  };
  const live = store.phase === 'live';
  useEffect(() => { if (live) void load(); }, [store.wikiRevision, live]);

  const word = (k: string | null): string => {
    switch (k) {
      case 'broken': return t('link quebrado');
      case 'missing': return t('página faltando');
      case 'orphan': return t('página solta');
      case 'contradiction': return t('contradição');
      case 'stale': return t('desatualizada');
      case 'duplicate': return t('repetida');
      case 'link': return t('falta um link');
      case 'log': return t('parece um registro');
      default: return k ?? '';
    }
  };

  const running = review?.running === true;
  const findings = review?.findings ?? null;
  return (
    <Screen title={t('Revisão da wiki')} onBack={() => nav.back()}>
      <YouList refresh={load}>
        <YouSection>
          <YouAction
            title={running ? t('Revisando…') : t('Revisar agora')}
            icon={Icons.AutoMirrored.Rounded.ManageSearch}
            enabled={!running}
            onClick={() => {
              store.launch(async () => {
                await store.perform('wikiRunReview', {}, t('Não consegui começar a revisão.'));
                await load();
              });
            }}
          />
          {review?.at != null ? <YouText text={t('Última revisão: %@', When.ago(review.at))} color={T.text3} size={12} /> : null}
          {review?.error != null ? <YouText text={review.error} color={T.danger} size={12} /> : null}
        </YouSection>
        {findings != null && findings.length > 0 ? (
          <YouSection header={t('O que achou')}>
            <YouRows
              items={findings}
              keyOf={(f) => f.id}
              row={(f) => (
                <View style={{ alignSelf: 'stretch', paddingHorizontal: 16, paddingVertical: 12, gap: 8 }}>
                  <View style={{ alignSelf: 'flex-start' }}>
                    <Pill text={word(f.kind)} color={T.warn} />
                  </View>
                  <MarkdownView text={f.text ?? ''} size={15} />
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <YouSmallButton
                      title={t('Ignorar')}
                      onClick={() => {
                        store.launch(async () => {
                          await store.perform('wikiDismissFinding', { id: f.id }, t('Não consegui.'));
                          await load();
                        });
                      }}
                    />
                    {f.change != null ? (
                      <PillButton title={t('Ver o conserto')} icon={null} fill={T.action} text="#ffffff" onClick={() => nav.open(Route.WikiChange(f.change!.id))} />
                    ) : null}
                  </View>
                </View>
              )}
            />
          </YouSection>
        ) : null}
        {findings != null && findings.length === 0 ? (
          <Text style={[body(16), { color: T.text3, paddingHorizontal: 24, paddingVertical: 12 }]}>{t('Nada pendente.')}</Text>
        ) : null}
      </YouList>
    </Screen>
  );
}

/** The wiki's model: the rules the curator follows (what each kind of page has, how it's named). */
export function WikiSchemaScreen() {
  const store = useStore();
  const nav = useNav();
  const T = useTheme();
  const [text, setText] = useState('');
  const [original, setOriginal] = useState<string | null>(null); // null until it loaded: an editor over nothing would save nothing over the model
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    setFailed(null);
    void (async () => {
      try {
        const v = plain(await store.request('wikiSchema')) ?? '';
        if (!alive) return;
        setOriginal(v);
        setText(v);
      } catch (e) {
        if (alive && e instanceof Refusal) setFailed(e.why);
      }
    })();
    return () => { alive = false; };
  }, [attempt]);

  const o = original;
  let shown: ReactNode;
  if (original != null) {
    shown = (
      <View style={{ flex: 1 }}>
        {error != null ? <Text style={[body(13), { color: T.danger, padding: 8 }]}>{error}</Text> : null}
        <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
          <YouField
            placeholder=""
            value={text}
            onChange={setText}
            enabled={!busy}
            singleLine={false}
            mono
            size={15}
            capitalization="none"
            autocorrect={false}
            padding={{ horizontal: 16, vertical: 8 }}
          />
        </ScrollView>
      </View>
    );
  } else if (failed != null) {
    shown = (
      <View style={{ paddingTop: 40 }}>
        <YouUnavailable title={t('Não consegui abrir')} icon={Icons.WifiOff} detail={failed} action={t('Tentar de novo')} onAction={() => setAttempt((a) => a + 1)} />
      </View>
    );
  } else {
    shown = (
      <View style={{ flex: 1 }}>
        <YouLoading />
      </View>
    );
  }

  return (
    <Screen
      title={t('Modelo da wiki')}
      onBack={() => nav.back()}
      actions={
        o != null ? (
          <BarAction
            title={t('Salvar')}
            enabled={text !== o}
            busy={busy}
            onClick={() => {
              const editor = nav.current.at(-1);
              if (editor?.route.kind !== 'wikiSchema') return;
              // Back to the wiki once the server kept it; a refusal or no connection shows here, with the text still there.
              setBusy(true);
              setError(null);
              store.launch(async () => {
                try {
                  await store.request('wikiSaveSchema', { text });
                  setOriginal(text);
                  nav.closeEntry(editor);
                } catch (e) {
                  setError(t('Não consegui salvar. %@', youWords(e)));
                } finally {
                  setBusy(false);
                }
              });
            }}
          />
        ) : null
      }
    >
      {shown}
    </Screen>
  );
}

/** A page's history: who changed it when, and going back to a version. */
export function WikiHistoryScreen({ title }: { title: string }) {
  const store = useStore();
  const nav = useNav();
  const T = useTheme();
  const [versions, setVersions] = useState<WikiVersion[]>([]);
  const [open, setOpen] = useState<WikiVersion | null>(null);
  useEffect(() => {
    let alive = true;
    void (async () => {
      let list: WikiVersion[] = [];
      try { list = await store.request('wikiHistory', { title }, WikiVersion.list); } catch { list = []; }
      if (alive) setVersions([...list].sort((a, b) => b.at - a.at));
    })();
    return () => { alive = false; };
  }, [title]);
  const by = (who: string | null): string => {
    switch (who) {
      case 'me': return t('Você');
      case 'outside': return t('Em outro app');
      case 'auto': return t('O curador');
      case null: return '';
      default: return store.agent(who)?.name ?? t('Um agente');
    }
  };
  return (
    <>
      <Screen title={t('Histórico')} onBack={() => nav.back()}>
        <YouList>
          {versions.length > 0 ? (
            <YouSection>
              <YouRows
                items={versions}
                keyOf={(v: WikiVersion) => v.id}
                row={(v: WikiVersion) => {
                  const action = v.action === 'create' ? t('Criada') : v.action === 'edit' ? t('Editada') : v.action === 'delete' ? t('Apagada') : t('Mudou');
                  return (
                    <YouRow onClick={() => setOpen(v)}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={[body(15, 'medium'), { color: T.text }]}>{`${action} ${When.ago(v.at)}`}</Text>
                        <Text numberOfLines={2} style={[body(12), { color: T.text3 }]}>{by(v.by) + (v.reason != null ? ` · ${v.reason}` : '')}</Text>
                      </View>
                    </YouRow>
                  );
                }}
              />
            </YouSection>
          ) : null}
        </YouList>
      </Screen>
      {open != null ? (
        <WikiVersionSheet
          version={open}
          onDismiss={() => setOpen(null)}
          restored={() => {
            store.wikiRevision++;
            setOpen(null);
            nav.back();
          }}
        />
      ) : null}
    </>
  );
}

/** One version of a page, to read and go back to. A refusal shows here, inside the sheet. */
export function WikiVersionSheet({ version, onDismiss, restored }: { version: WikiVersion; onDismiss: () => void; restored: () => void }) {
  const store = useStore();
  const T = useTheme();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Sheet
      onDismiss={onDismiss}
      title={When.ago(version.at)}
      cancel={null}
      confirm={version.after != null ? t('Voltar a esta') : null}
      busy={busy}
      dismissable={!busy}
      onCancel={() => { if (!busy) onDismiss(); }}
      onConfirm={() => {
        setBusy(true);
        setError(null);
        store.launch(async () => {
          try {
            await store.request('wikiRestore', { id: version.id });
            restored();
          } catch (e) {
            setError(t('Não consegui voltar a esta versão. %@', youWords(e)));
          } finally {
            setBusy(false);
          }
        });
      }}
    >
      {error != null ? <Text style={[body(13), { color: T.danger, alignSelf: 'stretch', padding: 8 }]}>{error}</Text> : null}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 20 }}>
        <MarkdownView text={version.after ?? t('(apagada)')} size={15} />
      </ScrollView>
    </Sheet>
  );
}

// MARK: the changes waiting (WikiReview.swift)

/** What the curator wants to put in the wiki, waiting for a yes: swipe right to apply, left to discard. */
export function WikiChangesScreen() {
  const store = useStore();
  const nav = useNav();
  const T = useTheme();
  const success = rememberYouSuccess();
  const [changes, setChanges] = useState<WikiChange[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [state, setState] = useState('pending');
  const stateNow = useRef(state);
  stateNow.current = state;

  /** A tab's list. A load that ends after its tab was left is dropped, so a tab never shows another tab's changes. */
  const load = async () => {
    const asked = stateNow.current;
    try {
      const list = [...(await store.wikiChanges(asked))].sort((a, b) => b.at - a.at);
      if (asked !== stateNow.current) return;
      setChanges(list);
      setFailed(null);
    } catch (e) {
      if (!(e instanceof Refusal)) return;
      if (asked !== stateNow.current) return;
      setFailed(e.why);
    }
  };
  useEffect(() => { void load(); }, [state, store.wikiRevision]);

  const without = (c: WikiChange) => setChanges((cs) => cs?.filter((x) => x.id !== c.id) ?? null);
  const apply = (c: WikiChange) => {
    store.launch(async () => {
      try {
        const done = await store.applyWikiChange(c.id);
        if (done.state === 'conflict') store.problem = t('A página mudou desde que o curador escreveu essa mudança. Abra pra ver.');
        else { success(); without(c); }
      } catch (e) {
        store.problem = youWords(e);
      }
    });
  };
  const refuse = (c: WikiChange) => {
    store.launch(async () => {
      try { await store.refuseWikiChange(c.id); without(c); } catch (e) { store.problem = youWords(e); }
    });
  };

  const list = changes;
  let shown: ReactNode;
  if (state !== 'pending' && list != null) {
    shown = list.length > 0 ? (
      <YouSection>
        <YouRows
          items={list}
          keyOf={(c: WikiChange) => c.id}
          row={(c: WikiChange) => {
            const swipe = state === 'applied'
              ? new YouSwipe(t('Desfazer'), Icons.AutoMirrored.Rounded.Undo, T.warn, () => {
                  store.launch(async () => {
                    await store.perform('wikiUndoChange', { id: c.id }, t('Não consegui desfazer.'));
                    await load();
                  });
                })
              : new YouSwipe(t('Refazer'), Icons.Refresh, T.accent, () => {
                  store.launch(async () => {
                    try { await store.request('wikiRedoChange', { id: c.id }); await load(); } catch (e) { store.problem = youWords(e); }
                  });
                });
            return (
              <YouSwipeRow end={swipe}>
                <WikiChangeRow change={c} onClick={() => nav.open(Route.WikiChange(c.id))} />
              </YouSwipeRow>
            );
          }}
        />
      </YouSection>
    ) : (
      <Text style={[body(16), { color: T.text3, paddingHorizontal: 24, paddingVertical: 12 }]}>{t('Nada aqui.')}</Text>
    );
  } else if (list != null) {
    shown = list.length === 0 ? (
      <View style={{ paddingTop: 30 }}>
        <YouUnavailable title={t('Nada esperando')} icon={Icons.Verified} detail={t('Quando o curador quiser guardar algo novo na wiki, aparece aqui pra você aprovar.')} />
      </View>
    ) : (
      <YouSection footer={t('Arraste pra direita pra aplicar, pra esquerda pra descartar. Toque pra ver o que muda.')}>
        <YouRows
          items={list}
          keyOf={(c: WikiChange) => c.id}
          row={(c: WikiChange) => (
            <YouSwipeRow
              start={new YouSwipe(t('Aplicar'), Icons.Check, T.good, () => apply(c))}
              end={new YouSwipe(t('Descartar'), Icons.Close, T.danger, () => refuse(c))}
            >
              <WikiChangeRow change={c} onClick={() => nav.open(Route.WikiChange(c.id))} />
            </YouSwipeRow>
          )}
        />
      </YouSection>
    );
  } else if (failed != null) {
    shown = (
      <View style={{ paddingTop: 30 }}>
        <YouUnavailable title={t('Não consegui abrir')} icon={Icons.WifiOff} detail={failed} />
      </View>
    );
  } else {
    shown = (
      <View style={{ alignSelf: 'stretch', paddingTop: 30, alignItems: 'center' }}>
        <YouSpinner />
      </View>
    );
  }

  return (
    <Screen title={t('Mudanças na wiki')} onBack={() => nav.back()}>
      <View style={{ flex: 1 }}>
        <YouList refresh={load}>
          <View style={{ paddingHorizontal: 16, paddingVertical: 8 }}>
            <YouSegmented
              options={[['pending', t('Esperando')], ['applied', t('Aplicadas')], ['conflict', t('Em conflito')]]}
              selected={state}
              onSelect={(it: string) => {
                setChanges(null);
                setFailed(null);
                stateNow.current = it;
                setState(it);
              }}
            />
          </View>
          {shown}
        </YouList>
      </View>
    </Screen>
  );
}

/** One change in a list: what it does, to which pages, why, from where. */
export function WikiChangeRow({ change, onClick }: { change: WikiChange; onClick: () => void }) {
  const T = useTheme();
  const ops = [...new Set(change.ops.map((o) => o.op))].sort();
  return (
    <Pressable
      onPress={onClick}
      accessibilityRole="button"
      style={{ alignSelf: 'stretch', backgroundColor: T.panel, paddingHorizontal: 16, paddingVertical: 12, gap: 6 }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        {ops.map((op) => <Pill key={op} text={opWord(op)} color={opColor(T, op)} />)}
        <View style={{ flex: 1 }} />
        <Text style={[body(12), { color: T.text3 }]}>{When.ago(change.at)}</Text>
      </View>
      <Text numberOfLines={2} style={[body(17, 'semibold'), { color: T.text }]}>{change.pages.join(', ')}</Text>
      {change.reason != null && change.reason.length > 0 ? (
        <Text numberOfLines={3} style={[body(15), { color: T.text2 }]}>{change.reason}</Text>
      ) : null}
      {change.sourceTitle != null ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Icon name={Icons.FormatQuote} size={14} color={T.text3} />
          <Text numberOfLines={1} style={[body(12), { color: T.text3, flexShrink: 1 }]}>{change.sourceTitle}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

function opWord(op: string): string {
  switch (op) {
    case 'create': return t('nova página');
    case 'append': return t('acrescenta');
    case 'replace': return t('troca');
    default: return op;
  }
}

function opColor(T: ReturnType<typeof useTheme>, op: string): string {
  return op === 'replace' ? T.warn : op === 'create' ? T.good : T.accent;
}

/** One change, in full: each page it writes, what it adds, what it swaps (before and after). */
export function WikiChangeScreen({ id }: { id: string }) {
  const store = useStore();
  const nav = useNav();
  const T = useTheme();
  const success = rememberYouSuccess();
  const [change, setChange] = useState<WikiChange | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const c = await store.request('wikiChange', { id }, WikiChange);
        if (alive) setChange(c);
      } catch (e) {
        if (alive && e instanceof Refusal) setError(e.why);
      }
    })();
    return () => { alive = false; };
  }, [id]);

  const decide = (apply: boolean) => {
    setBusy(true);
    store.launch(async () => {
      try {
        if (apply) {
          const done = await store.applyWikiChange(id);
          setChange(done);
          if (done.state === 'conflict') return;
          success();
        } else {
          await store.refuseWikiChange(id);
        }
        store.wikiRevision++;
        nav.back();
      } catch (e) {
        setError(youWords(e));
      } finally {
        setBusy(false);
      }
    });
  };

  const c = change;
  let shown: ReactNode;
  if (c != null) {
    shown = (
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 20, gap: 16 }}>
        <View style={{ gap: 6 }}>
          <Text style={[body(12, 'semibold'), { color: T.text3 }]}>{c.by === 'me' ? t('Você') : t('O curador')}</Text>
          {c.reason != null && c.reason.length > 0 ? <Text style={[body(17), { color: T.text }]}>{c.reason}</Text> : null}
          {c.sourceTitle != null ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Icon name={Icons.FormatQuote} size={16} color={T.text2} />
              <Text style={[body(13), { color: T.text2, flexShrink: 1 }]}>{t('De: %@', c.sourceTitle)}</Text>
            </View>
          ) : null}
        </View>
        {c.ops.map((op, k) => <OpView key={k} op={op} />)}
        {error != null ? <Text style={[body(15), { color: T.danger }]}>{error}</Text> : null}
        {c.state === 'conflict' ? (
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <Icon name={Icons.Warning} size={18} color={T.warn} />
            <Text style={[body(15), { color: T.warn, flexShrink: 1 }]}>{t('A página mudou desde que essa mudança foi escrita: ela não se aplica mais do jeito que está.')}</Text>
          </View>
        ) : null}
      </ScrollView>
    );
  } else if (error != null) {
    shown = (
      <View style={{ paddingTop: 40 }}>
        <YouUnavailable title={t('Não consegui abrir')} icon={Icons.QuestionMark} detail={error} />
      </View>
    );
  } else {
    shown = (
      <View style={{ alignSelf: 'stretch', paddingTop: 80, alignItems: 'center' }}>
        <YouSpinner />
      </View>
    );
  }

  return (
    <Screen title={c?.pages[0] ?? t('Mudança')} onBack={() => nav.back()}>
      <View style={{ flex: 1, alignSelf: 'stretch' }}>{shown}</View>
      {c?.state === 'pending' ? (
        <View style={{ alignSelf: 'stretch', flexDirection: 'row', backgroundColor: T.panel, paddingHorizontal: 20, paddingVertical: 12, gap: 12 }}>
          <View style={{ flex: 1 }}>
            <YouHalfButton title={t('Descartar')} prominent={false} enabled={!busy} onClick={() => decide(false)} />
          </View>
          <View style={{ flex: 1 }}>
            <YouHalfButton title={t('Aplicar')} prominent enabled={!busy} onClick={() => decide(true)} />
          </View>
        </View>
      ) : null}
    </Screen>
  );
}

function OpView({ op }: { op: WikiOp }) {
  const T = useTheme();
  let detail: ReactNode;
  switch (op.op) {
    case 'replace':
      detail = (
        <>
          <Text style={[body(12, 'semibold'), { color: T.danger }]}>{t('Sai')}</Text>
          <Text style={[body(15), { textDecorationLine: 'line-through', color: T.text, alignSelf: 'stretch', backgroundColor: alpha(T.danger, 0.08), borderRadius: 10, padding: 10, overflow: 'hidden' }]}>
            {op.old ?? ''}
          </Text>
          <Text style={[body(12, 'semibold'), { color: T.good }]}>{t('Entra')}</Text>
          <Added text={op.new ?? ''} />
        </>
      );
      break;
    case 'append':
      detail = (
        <>
          {op.section != null ? <Text style={[body(12, 'semibold'), { color: T.text2 }]}>{t('Em ## %@', op.section)}</Text> : null}
          <Added text={op.text ?? ''} />
        </>
      );
      break;
    default:
      detail = (
        <>
          {op.kind != null && op.kind.length > 0 ? <Text style={[body(12, 'semibold'), { color: T.text2 }]}>{t('Nova página · %@', op.kind)}</Text> : null}
          <Added text={op.text ?? ''} />
        </>
      );
  }
  return (
    <View style={[card(T), { alignSelf: 'stretch', gap: 10 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Pill text={opWord(op.op)} color={opColor(T, op.op)} />
        <Text style={[body(17, 'semibold'), { color: T.text, flexShrink: 1 }]}>{op.page}</Text>
      </View>
      {detail}
    </View>
  );
}

function Added({ text }: { text: string }) {
  const T = useTheme();
  return (
    <View style={{ alignSelf: 'stretch', backgroundColor: alpha(T.good, 0.08), borderRadius: 10, padding: 10 }}>
      <MarkdownView text={text} size={15} />
    </View>
  );
}

/** A page, to write: the whole Markdown. A save on an older copy is refused (someone changed it meanwhile). */
export function WikiEditor({ page, saved, onDismiss }: { page: WikiPage; saved: (page: WikiPage) => void; onDismiss: () => void }) {
  const store = useStore();
  const T = useTheme();
  const [text, setText] = useState(page.body);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const dirty = text !== page.body;
  return (
    <>
      <Sheet
        onDismiss={onDismiss}
        title={page.title}
        confirm={t('Salvar')}
        confirmEnabled={dirty}
        busy={busy}
        dismissable={!dirty && !busy}
        onCancel={() => { if (!busy) { if (dirty) setAsking(true); else onDismiss(); } }}
        onConfirm={() => {
          setBusy(true);
          store.launch(async () => {
            try {
              const p = await store.saveWikiPage(page.title, text, page.kind, page.hash);
              saved(p);
              onDismiss();
            } catch (e) {
              setError(youWords(e));
            } finally {
              setBusy(false);
            }
          });
        }}
      >
        {error != null ? <Text style={[body(13), { color: T.danger, padding: 8 }]}>{error}</Text> : null}
        <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
          <YouField placeholder="" value={text} onChange={setText} singleLine={false} mono size={16} padding={{ horizontal: 16, vertical: 8 }} />
        </ScrollView>
      </Sheet>
      {asking ? <YouDiscardAsk onDiscard={onDismiss} onDismiss={() => setAsking(false)} /> : null}
    </>
  );
}
