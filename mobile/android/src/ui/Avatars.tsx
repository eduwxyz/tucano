import { useEffect, useMemo, useRef, useSyncExternalStore, type ComponentType, type RefAttributes } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { WebView as RNWebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';
import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import type { Agent, JSON as Json } from '../core/Models';
import { avatarScript } from '../generated/avatar';
import { agentHex } from './Components';

/** What the views here ask of a WebView. */
interface WebHandle { injectJavaScript(script: string): void }
// The library's class is typed `WebView<P = undefined>` (its props come out `never` under strict TS): typed here as it is.
const WebView = RNWebView as unknown as ComponentType<WebViewProps & RefAttributes<WebHandle>>;

/**
 * The drawn characters (open-bot-avatar, MIT), the same the desktop and the iPhone draw. The
 * library is JavaScript, so it runs in a WebView: a still one is drawn once, off screen, into a
 * picture kept on disk; a live one (blinking, thinking, happy) is a small transparent page. (Avatars.swift)
 *
 * The off-screen page is `<AvatarArtHost />`, mounted once by App.tsx: a WebView only runs inside
 * the tree, so the stills get drawn while it's there.
 */
export const AvatarArt = {
  SIDE: 240, // px: sharp up to the biggest still one

  /** The library, bundled (avatar.js): `window.OBA = { renderAvatarSvg, mountAvatar }`. */
  script(): string {
    return avatarScript;
  },

  /** The picture (its address: a file on disk, or a data: URL), if drawn; otherwise it gets drawn and the views that asked redraw. */
  image(definition: Json, color: string): string | null {
    const source = AvatarArt.source(definition);
    const known = keys.get(source + color);
    if (known != null) {
      const img = images.get(known);
      if (img != null) return img;
    }
    const want = source + color;
    if (!pending.has(want)) {
      pending.add(want);
      void (async () => {
        const key = known ?? (await keyOf(source, color));
        keys.set(want, key);
        const ok = await draw(source, color, key);
        if (!ok) pending.delete(want);
      })();
    }
    return null;
  },

  /** The definition as JSON text with sorted keys: the same character is the same text, the same picture on disk. */
  source(definition: Json): string {
    return JSON.stringify(sorted(definition));
  },

  /** Only #rgb / #rrggbb goes into a page. */
  safeColor(c: string): string {
    return /^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(c) ? c : '#5d6470';
  },
};

const images = new Map<string, string>();
const keys = new Map<string, string>(); // source + color → key
const pending = new Set<string>();
const waiting = new Map<string, (url: string | null) => void>();
let version = 0;
const listeners = new Set<() => void>();

function changed() {
  version++;
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

/** Redraws the caller when a picture comes in. */
function useArtVersion(): number {
  return useSyncExternalStore(subscribe, () => version, () => version);
}

function sorted(e: Json): Json {
  if (Array.isArray(e)) return e.map(sorted);
  if (e !== null && typeof e === 'object') {
    const out: { [k: string]: Json } = {};
    for (const k of Object.keys(e).sort()) out[k] = sorted(e[k]);
    return out;
  }
  return e;
}

async function keyOf(source: string, color: string): Promise<string> {
  const hex = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, source + color);
  return hex.slice(0, 24); // the first 12 bytes
}

// The off-screen page, once mounted (AvatarArtHost).
let host: WebHandle | null = null;
let loaded = false;
let readyWaiters: (() => void)[] = [];

function ready(): Promise<void> {
  if (loaded && host) return Promise.resolve();
  return new Promise((resolve) => readyWaiters.push(resolve));
}

function folder(): Directory | null {
  try {
    const d = new Directory(Paths.cache, 'avatars');
    if (!d.exists) d.create({ intermediates: true, idempotent: true });
    return d;
  } catch {
    return null;
  }
}

async function draw(source: string, color: string, key: string): Promise<boolean> {
  const dir = folder();
  const file = dir ? new File(dir, `${key}.png`) : null;
  try {
    if (file?.exists) { images.set(key, file.uri); changed(); return true; }
  } catch {
    // drawn again below
  }
  await ready();
  const w = host;
  if (!w) return false;
  const side = AvatarArt.SIDE;
  const js = `
    (async () => {
      const svg = OBA.renderAvatarSvg(JSON.parse(${JSON.stringify(source)}), { color: ${JSON.stringify(AvatarArt.safeColor(color))}, size: ${side} });
      const img = new Image();
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      await img.decode();
      const c = document.createElement('canvas');
      c.width = ${side}; c.height = ${side};
      c.getContext('2d').drawImage(img, 0, 0, ${side}, ${side});
      window.__done(${JSON.stringify(key)}, c.toDataURL('image/png'));
    })().catch(() => window.__done(${JSON.stringify(key)}, null));
    true;
  `;
  const url = await new Promise<string | null>((resolve) => {
    waiting.set(key, resolve);
    w.injectJavaScript(js);
  });
  if (url == null || !url.startsWith('data:image/png')) return false;
  try {
    file?.write(url.slice(url.indexOf(',') + 1), { encoding: 'base64' });
  } catch {
    // kept in memory only
  }
  images.set(key, file?.exists ? file.uri : url);
  changed();
  return true;
}

const hostPage = `<!doctype html><meta charset=utf-8><script>${avatarScript.replace(/<\/script/gi, '<\\/script')}</script><script>window.__done=(k,u)=>window.ReactNativeWebView.postMessage(JSON.stringify({k:k,u:u}))</script>`;

/** The off-screen page the stills are drawn in: mount it once, anywhere (App.tsx). */
export function AvatarArtHost() {
  const ref = useRef<WebHandle>(null);
  useEffect(() => () => { host = null; loaded = false; }, []);
  const onMessage = (e: WebViewMessageEvent) => {
    try {
      const { k, u } = JSON.parse(e.nativeEvent.data) as { k: string; u: string | null };
      const done = waiting.get(k);
      waiting.delete(k);
      done?.(u);
    } catch {
      // not ours
    }
  };
  return (
    <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', width: 10, height: 10, left: -100, top: -100, opacity: 0 }}>
      <WebView
        ref={ref}
        source={{ html: hostPage, baseUrl: 'https://avatar.local/' }}
        originWhitelist={['*']}
        javaScriptEnabled
        onMessage={onMessage}
        onLoadEnd={() => {
          host = ref.current;
          loaded = true;
          const w = readyWaiters;
          readyWaiters = [];
          w.forEach((r) => r());
        }}
        style={{ width: 10, height: 10, backgroundColor: 'transparent' }}
      />
    </View>
  );
}

const MOODS = ['idle', 'thinking', 'happy'];

/**
 * A character that's alive: it blinks, its eyes wander, it reads while thinking, it squints happy
 * when touched. `follow`: its eyes follow the finger.
 */
export function LiveAvatar({ definition, color, mood = 'idle', follow = false, style }: { definition: Json; color: string; mood?: string; follow?: boolean; style?: StyleProp<ViewStyle> }) {
  const ref = useRef<WebHandle>(null);
  const source = AvatarArt.source(definition);
  const firstMood = useRef(mood);
  const shown = useRef(mood);
  const page = useMemo(() => {
    const def = source.replace(/<\//g, '<\\/');
    const m = MOODS.includes(firstMood.current) ? firstMood.current : 'idle';
    shown.current = m;
    return `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1,user-scalable=no">
<style>html,body{margin:0;height:100%;background:transparent;overflow:hidden;-webkit-user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent}#a{position:absolute;inset:0}</style>
<div id=a></div><script>${avatarScript.replace(/<\/script/gi, '<\\/script')}</script>
<script>
let mood = '${m}', joy = 0, av = null;
// Mounted once the page has a size: a view made during a screen's slide starts at 0 wide,
// and the character, measured then, would never show.
function mount() {
  if (av) return;
  if (innerWidth < 8 || innerHeight < 8) { requestAnimationFrame(mount); return; }
  av = OBA.mountAvatar(document.getElementById('a'), { definition: ${def}, color: '${AvatarArt.safeColor(color)}', mood, followPointer: ${follow}, label: '' });
}
addEventListener('resize', mount);
mount();
window.setMood = m => { mood = m; if (av && !joy) av.update({ mood: m }) };
document.addEventListener('pointerdown', () => { if (!av) return; clearTimeout(joy); av.update({ mood: 'happy' }); joy = setTimeout(() => { joy = 0; av.update({ mood }) }, 1100) });
</script>`;
  }, [source, color, follow]);

  useEffect(() => {
    if (shown.current === mood || !MOODS.includes(mood)) return;
    shown.current = mood;
    ref.current?.injectJavaScript(`window.setMood && setMood('${mood}'); true;`);
  }, [mood]);

  return (
    <View style={style} pointerEvents={follow ? 'auto' : 'none'} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <WebView
        ref={ref}
        source={{ html: page, baseUrl: 'https://avatar.local/' }}
        originWhitelist={['*']}
        javaScriptEnabled
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        setSupportMultipleWindows={false}
        contentInsetAdjustmentBehavior="never"
        style={{ flex: 1, backgroundColor: 'transparent' }}
        containerStyle={{ backgroundColor: 'transparent' }}
      />
    </View>
  );
}

/** An agent's drawn character with nothing around it: still, or alive when `live`. */
export function DrawnAgent({ agent, live = false, mood = 'idle', follow = false, style }: { agent: Agent; live?: boolean; mood?: string; follow?: boolean; style?: StyleProp<ViewStyle> }) {
  useArtVersion();
  const def = agent.avatar;
  if (def == null) return null;
  if (live) return <LiveAvatar definition={def} color={agentHex(agent)} mood={mood} follow={follow} style={style} />;
  const img = AvatarArt.image(def, agentHex(agent));
  if (img != null) return <View style={style}><Image source={{ uri: img }} contentFit="contain" style={{ flex: 1 }} /></View>;
  return <View style={style} />;
}
