import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Modal, PanResponder, PixelRatio, Pressable, ScrollView, Text, View, type ImageStyle, type StyleProp, type ViewStyle } from 'react-native';
import { Image, type ImageContentFit } from 'expo-image';
import { Directory, File, Paths } from 'expo-file-system';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Secrets } from '../app/Secrets';
import { useStore, useStoreRef, type Store } from '../app/Store';
import { type Artifact, type Message, obj, plain } from '../core/Models';
import { parseURI } from '../core/URI';
import { Icon, IconTile, Icons, type IconName } from '../ui/Design';
import { L10n, t } from '../ui/L10n';
import { Sheet } from '../ui/Scaffolds';
import { ThemeProvider, alpha, body, useTheme } from '../ui/Theme';
import { ServerWebView, shareFiles } from './WebView';

// What an agent showed with a reply: pictures inline, the rest as cards that open the file; a
// page of the server's in the app; the files a reply cites. (Artifacts.swift)

/** What an agent showed with a reply: pictures inline, the rest as cards that open the file. */
export function ArtifactStrip({ artifacts }: { artifacts: Artifact[] }) {
  const store = useStoreRef();
  const [viewing, setViewing] = useState<Artifact | null>(null);
  return (
    <>
      <View style={{ gap: 8 }}>
        {artifacts.map((a) =>
          a.kind === 'image' ? (
            <Pressable
              key={a.id}
              onPress={() => setViewing(a)}
              style={{ alignSelf: 'flex-start', maxWidth: 280, maxHeight: 280, borderRadius: 16, overflow: 'hidden' }}
            >
              <RemoteImage path={a.path} maxWidth={280} maxHeight={280} />
            </Pressable>
          ) : (
            <ArtifactCard key={a.id} a={a} open={() => (store.page = absolute(store, a.path))} />
          ),
        )}
      </View>
      {viewing != null ? <ImageViewer path={viewing.path} title={viewing.title ?? viewing.name} onDismiss={() => setViewing(null)} /> : null}
    </>
  );
}

function ArtifactCard({ a, open }: { a: Artifact; open: () => void }) {
  const T = useTheme();
  const size = a.size != null ? formatShortFileSize(a.size) : null;
  return (
    <Pressable
      onPress={open}
      accessibilityRole="button"
      android_ripple={{ color: alpha(T.text, 0.12) }}
      style={{ width: '100%', maxWidth: 300, borderRadius: 20, overflow: 'hidden', backgroundColor: T.panel, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 12 }}
    >
      <IconTile icon={ArtifactKinds.icon(a.kind)} size={40} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text numberOfLines={1} ellipsizeMode="tail" style={[body(15, 'semibold'), { color: T.text }]}>
          {a.title != null && a.title.length > 0 ? a.title : a.name}
        </Text>
        <Text style={[body(12), { color: T.text3 }]}>{[ArtifactKinds.word(a.kind), size].filter((s): s is string => s != null).join(' · ')}</Text>
      </View>
      <Icon name={Icons.AutoMirrored.Rounded.OpenInNew} size={20} color={T.text3} />
    </Pressable>
  );
}

/** An artifact's kind as an icon and a word. */
export const ArtifactKinds = {
  icon(kind: string | null | undefined): IconName {
    switch (kind) {
      case 'video':
        return Icons.SmartDisplay;
      case 'markdown':
        return Icons.AutoMirrored.Rounded.Article;
      case 'html':
        return Icons.Language;
      case 'pdf':
        return Icons.Description;
      case 'csv':
        return Icons.TableChart;
      case 'text':
        return Icons.AutoMirrored.Rounded.TextSnippet;
      default:
        return Icons.AutoMirrored.Rounded.InsertDriveFile;
    }
  },

  word(kind: string | null | undefined): string | null {
    switch (kind) {
      case 'video':
        return t('Vídeo');
      case 'markdown':
        return t('Documento');
      case 'html':
        return t('Página');
      case 'pdf':
        return 'PDF';
      case 'csv':
        return t('Planilha');
      case 'text':
        return t('Texto');
      default:
        return null;
    }
  },
};

/** Android's Formatter.formatShortFileSize: "820 B", "1,2 MB" (powers of 1000, short). */
function formatShortFileSize(bytes: number): string {
  const units = ['B', 'kB', 'MB', 'GB', 'TB', 'PB'];
  let result = bytes;
  let unit = 0;
  while (result > 900 && unit < units.length - 1) {
    result /= 1000;
    unit++;
  }
  let digits: number;
  if (unit === 0 || result >= 100) digits = 0;
  else if (result < 1) digits = 2;
  else if (result < 10) digits = 1;
  else digits = 0;
  const factor = Math.pow(10, digits);
  const rounded = Math.round(result * factor) / factor;
  let text = rounded.toFixed(digits);
  if (!L10n.isEnglish) text = text.replace('.', ',');
  return `${text} ${units[unit]}`;
}

/** A link of the server's (relative, like `artifact/…`), as a whole address. */
export function absolute(store: Store, link: string): string {
  // java.net.URI's resolve: what it refuses to read stays as it is.
  if (parseURI(link) == null) return link;
  try {
    return new URL(link, store.server.origin.replace(/\/+$/, '') + '/').toString();
  } catch {
    return link;
  }
}

/** A picture fetched: as a data URI for expo-image, and its size in pixels (null until known). */
type Picture = { readonly uri: string; readonly width: number | null; readonly height: number | null };

/** The pictures already drawn, while the app runs: scrolling back doesn't decode them again. */
const Pictures = {
  max: 48 * 1024 * 1024,
  used: 0,
  cache: new Map<string, Picture>(),

  get(key: string): Picture | null {
    const p = this.cache.get(key);
    if (p === undefined) return null;
    // The most recent last, as an LRU keeps it.
    this.cache.delete(key);
    this.cache.set(key, p);
    return p;
  },

  put(key: string, p: Picture): void {
    const old = this.cache.get(key);
    if (old !== undefined) {
      this.used -= sizeOf(old);
      this.cache.delete(key);
    }
    this.cache.set(key, p);
    this.used += sizeOf(p);
    for (const [k, v] of this.cache) {
      if (this.used <= this.max || k === key) break;
      this.cache.delete(k);
      this.used -= sizeOf(v);
    }
  },
};

/** What a picture weighs here: drawn, width × height × 4 (the Kotlin's ImageBitmap); its text until then. */
function sizeOf(p: Picture): number {
  return p.width != null && p.height != null ? p.width * p.height * 4 : p.uri.length;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function base64(bytes: Uint8Array): string {
  const out: string[] = [];
  let chunk = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const n = (a << 16) | (b << 8) | c;
    chunk += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < bytes.length ? B64[n & 63] : '=');
    if (chunk.length >= 8192) {
      out.push(chunk);
      chunk = '';
    }
  }
  out.push(chunk);
  return out.join('');
}

/** The picture's own type and size, read from its first bytes (PNG, JPEG, GIF, WebP, BMP). */
function readPicture(d: Uint8Array): { type: string; width: number | null; height: number | null } | null {
  const u16be = (i: number) => (d[i] << 8) | d[i + 1];
  const u16le = (i: number) => d[i] | (d[i + 1] << 8);
  const u32be = (i: number) => ((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3]) >>> 0;
  const u32le = (i: number) => (d[i] | (d[i + 1] << 8) | (d[i + 2] << 16) | (d[i + 3] << 24)) >>> 0;
  const ascii = (i: number, n: number) => String.fromCharCode(...d.subarray(i, i + n));
  if (d.length >= 24 && d[0] === 0x89 && ascii(1, 3) === 'PNG') return { type: 'png', width: u32be(16), height: u32be(20) };
  if (d.length >= 10 && ascii(0, 3) === 'GIF') return { type: 'gif', width: u16le(6), height: u16le(8) };
  if (d.length >= 26 && ascii(0, 2) === 'BM') return { type: 'bmp', width: u32le(18), height: Math.abs(u32le(22) | 0) };
  if (d.length >= 30 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') {
    const kind = ascii(12, 4);
    if (kind === 'VP8 ') return { type: 'webp', width: u16le(26) & 0x3fff, height: u16le(28) & 0x3fff };
    if (kind === 'VP8L') {
      const b = u32le(21);
      return { type: 'webp', width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
    }
    if (kind === 'VP8X') return { type: 'webp', width: 1 + (d[24] | (d[25] << 8) | (d[26] << 16)), height: 1 + (d[27] | (d[28] << 8) | (d[29] << 16)) };
    return { type: 'webp', width: null, height: null };
  }
  if (d.length >= 4 && d[0] === 0xff && d[1] === 0xd8) {
    let i = 2;
    while (i + 9 < d.length) {
      if (d[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = d[i + 1];
      if (marker === 0xff) {
        i++;
        continue;
      }
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
        i += 2;
        continue;
      }
      // A frame's header: its height, then its width.
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { type: 'jpeg', width: u16be(i + 7), height: u16be(i + 5) };
      }
      i += 2 + u16be(i + 2);
    }
    return { type: 'jpeg', width: null, height: null };
  }
  return null;
}

/** The bytes as a picture, or null when they aren't one (BitmapFactory's null). */
function picture(data: Uint8Array): Picture | null {
  const read = readPicture(data);
  if (read == null) return null;
  return { uri: `data:image/${read.type};base64,${base64(data)}`, width: read.width, height: read.height };
}

/**
 * A picture of the server's, fetched signed in (Store.fetch), and kept.
 *
 * Compose's Image takes the picture's own size, held by the box around it: here `maxWidth` /
 * `maxHeight` are that box (the picture fits in it, its proportions kept), and `fill` is a picture
 * that takes the whole place it's in (the viewer's fillMaxWidth).
 */
export function RemoteImage({
  path,
  style,
  contentScale = 'contain',
  maxWidth,
  maxHeight,
  fill = false,
}: {
  path: string;
  style?: StyleProp<ViewStyle>;
  contentScale?: ImageContentFit;
  maxWidth?: number;
  maxHeight?: number;
  fill?: boolean;
}) {
  const store = useStoreRef();
  const T = useTheme();
  const key = `${store.server.id}|${path}`;
  const [shown, setShown] = useState<{ key: string; image: Picture | null; failed: boolean }>(() => ({ key, image: Pictures.get(key), failed: false }));
  const current = shown.key === key ? shown : { key, image: Pictures.get(key), failed: false };

  useEffect(() => {
    const kept = Pictures.get(key);
    setShown({ key, image: kept, failed: false });
    if (kept != null) return;
    let live = true;
    void (async () => {
      let p: Picture | null = null;
      try {
        p = picture(await store.fetch(path));
      } catch {
        p = null;
      }
      if (!live) return;
      if (p != null) {
        Pictures.put(key, p);
        setShown({ key, image: p, failed: false });
      } else setShown({ key, image: null, failed: true });
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const image = current.image;
  if (image != null) {
    let size: ImageStyle;
    if (fill) {
      size = { width: '100%', height: '100%' };
    } else {
      const density = PixelRatio.get();
      const w = image.width != null && image.width > 0 ? image.width / density : 160;
      const h = image.height != null && image.height > 0 ? image.height / density : 120;
      const k = Math.min(1, (maxWidth ?? Infinity) / w, (maxHeight ?? Infinity) / h);
      size = { width: w * k, height: h * k };
    }
    return (
      <Image
        source={{ uri: image.uri }}
        contentFit={contentScale}
        style={[size, style as StyleProp<ImageStyle>]}
        onLoad={(e) => {
          // The size as drawn (a photo turned by its EXIF): kept with it.
          const { width, height } = e.source;
          if (width > 0 && height > 0 && (width !== image.width || height !== image.height)) {
            const next = { ...image, width, height };
            Pictures.put(key, next);
            setShown({ key, image: next, failed: false });
          }
        }}
        onError={() => setShown({ key, image: null, failed: true })}
      />
    );
  }
  if (current.failed) {
    return (
      <View style={[fill ? { alignSelf: 'stretch', height: 90 } : { width: 120, height: 90 }, { backgroundColor: T.panel, alignItems: 'center', justifyContent: 'center' }, style]}>
        <Icon name={Icons.Image} size={32} color={T.text3} />
      </View>
    );
  }
  return (
    <View style={[fill ? { alignSelf: 'stretch', height: 120 } : { width: 160, height: 120 }, { backgroundColor: T.panel, alignItems: 'center', justifyContent: 'center' }, style]}>
      <ActivityIndicator size="small" color={T.text3} style={{ width: 20, height: 20 }} />
    </View>
  );
}

/** java.net.URLDecoder.decode: "+" is a space, %XX as UTF-8; null when it isn't well written. */
function urlDecoderDecode(s: string): string | null {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' '));
  } catch {
    return null;
  }
}

/** A picture, full screen: pinch to zoom, share. Always dark, as the iPhone's. */
export function ImageViewer({ path, title, onDismiss }: { path: string; title: string; onDismiss: () => void }) {
  return (
    <Modal visible transparent={false} animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onDismiss}>
      <ThemeProvider appearance="dark">
        <ImageViewerContent path={path} title={title} onDismiss={onDismiss} />
      </ThemeProvider>
    </Modal>
  );
}

function ImageViewerContent({ path, title, onDismiss }: { path: string; title: string; onDismiss: () => void }) {
  const store = useStoreRef();
  const T = useTheme();
  const insets = useSafeAreaInsets();
  const share = t('Compartilhar');

  // rememberTransformableState: each move's zoom (two fingers apart) and pan (where they went).
  const scale = useRef(new Animated.Value(1)).current;
  const x = useRef(new Animated.Value(0)).current;
  const y = useRef(new Animated.Value(0)).current;
  const now = useRef({ scale: 1, x: 0, y: 0 });
  const last = useRef<{ count: number; cx: number; cy: number; distance: number } | null>(null);
  const zoom = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          last.current = null;
        },
        onPanResponderMove: (e) => {
          const touches = e.nativeEvent.touches;
          if (touches.length === 0) return;
          let cx = 0;
          let cy = 0;
          for (const t0 of touches) {
            cx += t0.pageX;
            cy += t0.pageY;
          }
          cx /= touches.length;
          cy /= touches.length;
          const distance = touches.length >= 2 ? Math.hypot(touches[0].pageX - touches[1].pageX, touches[0].pageY - touches[1].pageY) : 0;
          const before = last.current;
          last.current = { count: touches.length, cx, cy, distance };
          if (before == null || before.count !== touches.length) return;
          const change = touches.length >= 2 && before.distance > 0 ? distance / before.distance : 1;
          const s = Math.min(5, Math.max(1, now.current.scale * change));
          const next = s === 1 ? { scale: s, x: 0, y: 0 } : { scale: s, x: now.current.x + (cx - before.cx), y: now.current.y + (cy - before.cy) };
          now.current = next;
          scale.setValue(next.scale);
          x.setValue(next.x);
          y.setValue(next.y);
        },
        onPanResponderRelease: () => {
          last.current = null;
        },
        onPanResponderTerminate: () => {
          last.current = null;
        },
      }),
    [scale, x, y],
  );

  function shareIt() {
    store.launch(async () => {
      let data: Uint8Array;
      try {
        data = await store.fetch(path);
      } catch {
        return;
      }
      const segment = path.slice(path.lastIndexOf('/') + 1);
      const decoded = urlDecoderDecode(segment) ?? segment;
      const name = decoded.length > 0 ? decoded : 'imagem.jpg';
      await shareFile(
        sharedCopy(name, (f) => {
          f.create({ overwrite: true });
          f.write(data);
        }),
      );
    });
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#000000' }}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }} {...zoom.panHandlers}>
        <Animated.View style={{ alignSelf: 'stretch', flex: 1, alignItems: 'center', justifyContent: 'center', transform: [{ translateX: x }, { translateY: y }, { scale }] }}>
          <RemoteImage path={path} fill />
        </Animated.View>
      </View>
      <View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 0,
          backgroundColor: alpha(T.bg, 0.85),
          paddingTop: insets.top,
          paddingHorizontal: 4,
        }}
      >
        <View style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center' }}>
          <Pressable
            onPress={onDismiss}
            accessibilityRole="button"
            android_ripple={{ color: alpha(T.actionText, 0.12) }}
            style={{ minHeight: 40, minWidth: 58, paddingHorizontal: 12, borderRadius: 20, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={[body(16, 'semibold'), { color: T.actionText }]}>{t('Fechar')}</Text>
          </Pressable>
          <Text numberOfLines={1} ellipsizeMode="tail" style={[body(17, 'bold'), { color: T.text, flex: 1, textAlign: 'center' }]}>
            {title}
          </Text>
          <Pressable
            onPress={shareIt}
            accessibilityRole="button"
            accessibilityLabel={share}
            android_ripple={{ color: alpha(T.actionText, 0.12), borderless: true, radius: 24 }}
            style={{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' }}
          >
            <Icon name={Icons.Share} size={22} color={T.actionText} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

/** A file in the app's shared folder (cache/shared), for another app to take. */
function sharedCopy(name: string, write: (file: File) => void): File {
  const dir = new Directory(Paths.cache, 'shared');
  dir.create({ intermediates: true, idempotent: true });
  const file = new File(dir, name.replace(/\//g, '_'));
  write(file);
  return file;
}

/** The system's share sheet, with a file of ours. */
export async function shareFile(file: File): Promise<void> {
  try {
    await shareFiles([file]);
  } catch {}
}

/** A page of the server's in the app, signed in: a file an agent made, a site it's running. */
export function ServerPage({ url, title: named, onDismiss }: { url: string; /** What it is, when its address doesn't say. */ title?: string; onDismiss: () => void }) {
  const store = useStoreRef();
  const token = useMemo(() => Secrets.get(store.server.id), [store.server.id]);
  // A link the page opened in a new window: here, in its place (remember(url)).
  const [openedFor, setOpenedFor] = useState<{ url: string; opened: string } | null>(null);
  const opened = openedFor?.url === url ? openedFor.opened : null;
  const title = useMemo(() => named ?? pageTitle(url), [named, url]);
  const page = opened ?? url;
  return (
    <Sheet onDismiss={onDismiss} title={title} cancel={t('Fechar')}>
      {token != null ? (
        <ServerWebView
          key={page}
          server={store.server}
          token={token}
          start={page}
          onOpenWindow={(u) => setOpenedFor({ url, opened: u })}
          onDownloaded={(file) => {
            // What it downloaded, to keep or send on: the system's share sheet.
            store.launch(() =>
              shareFile(
                sharedCopy(file.name, (out) => {
                  file.copySync(out, { overwrite: true });
                }),
              ),
            );
          }}
          style={{ flex: 1 }}
        />
      ) : null}
    </Sheet>
  );
}

/** The sheet's title: "Prévia" for a page an agent serves, else the file's name. */
function pageTitle(url: string): string {
  const u = parseURI(url);
  if (u == null) return '';
  if (u.host?.startsWith(String(u.port < 0 ? 0 : u.port)) === true) return t('Prévia');
  // URI.getPath (its escapes decoded), then the last part, decoded as URLDecoder does.
  const path = pathDecode(u.rawPath ?? '').replace(/\/+$/, '');
  const last = path.slice(path.lastIndexOf('/') + 1);
  return urlDecoderDecode(last) ?? last;
}

/** java.net.URI's decoding of a path: each run of %XX as UTF-8. */
function pathDecode(s: string): string {
  return s.replace(/(%[0-9A-Fa-f]{2})+/g, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run;
    }
  });
}

/**
 * Files a message cites by path (`/home/…/relatorio.pdf`): the server says what each can do (show,
 * download), and a tap opens it.
 */
export function CitedFiles({ message }: { message: Message }) {
  const store = useStore();
  const T = useTheme();
  const [found, setFound] = useState<{ id: string; files: Cited[] }>({ id: message.id, files: [] });
  const files = found.id === message.id ? found.files : [];
  const working = message.run?.isWorking;
  useEffect(() => {
    if (found.id !== message.id) setFound({ id: message.id, files: [] });
    if (working === true) return;
    const paths = citedPaths(message.text);
    if (paths.length === 0) return;
    let live = true;
    void (async () => {
      const list: Cited[] = [];
      for (const p of paths.slice(0, 6)) {
        let o: ReturnType<typeof obj>;
        try {
          o = obj(await store.request('localPath', { messageId: message.id, path: p }));
        } catch {
          continue;
        }
        if (o == null) continue;
        const link = plain(o.url) ?? plain(o.download);
        if (link == null) continue;
        list.push(new Cited(p, absolute(store, link), plain(o.kind) ?? 'file'));
      }
      if (live) setFound({ id: message.id, files: list });
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message.id, message.text.length, working]);
  if (files.length === 0) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
      {files.map((f, i) => (
        <Pressable
          key={`${i}:${f.path}`}
          onPress={() => (store.page = f.url)}
          accessibilityRole="button"
          android_ripple={{ color: alpha(T.text, 0.12) }}
          style={{ minHeight: 30, borderRadius: 15, overflow: 'hidden', backgroundColor: T.panel, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 6 }}
        >
          <Icon name={ArtifactKinds.icon(f.kind === 'image' ? 'image' : f.kind === 'folder' ? 'file' : f.kind)} size={14} color={T.text2} />
          <Text numberOfLines={1} style={[body(12, 'semibold'), { color: T.text2 }]}>
            {f.path.slice(f.path.lastIndexOf('/') + 1)}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

export class Cited {
  constructor(
    readonly path: string,
    readonly url: string,
    readonly kind: string,
  ) {}
}

const citedPath = /`(\/[^`\n]+\.[A-Za-z0-9]{1,6})`/g;

/** Absolute paths in code spans: how agents cite a file. */
export function citedPaths(text: string): string[] {
  return [...new Set([...text.matchAll(citedPath)].map((m) => m[1]))];
}
