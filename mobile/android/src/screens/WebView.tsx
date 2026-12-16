import { useEffect, useRef, useState } from 'react';
import { BackHandler, Linking, Platform, TurboModuleRegistry, type StyleProp, type TurboModule, type ViewStyle } from 'react-native';
import WebView, { type WebViewNavigation } from 'react-native-webview';
import type { FileDownloadEvent, ShouldStartLoadRequest, WebViewErrorEvent, WebViewOpenWindowEvent, WebViewSource } from 'react-native-webview/lib/WebViewTypes';
import { randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import TucanoPin, { pinWebView, takeDownloads } from '../../modules/tucano-pin';
import { Http } from '../core/Http';
import { delay } from '../core/L';
import { Navigation } from '../core/Navigation';
import { parseURI } from '../core/URI';
import { Servers, type Server } from '../app/Servers';

/**
 * The server's own page, which brings its own bridge to its core over HTTP. This app gives it
 * nothing of its own (no JavaScript interface: no onMessage, so react-native-webview injects no
 * bridge): a server, even one taken over, reaches nothing on the phone through it. Signed in with
 * its `tucano` cookie, held to that server; the web and mail leave for the browser. A computer at
 * home is trusted by its pinned certificate only (modules/tucano-pin). (WebView.swift)
 *
 * `onDownloaded`: a file the page downloaded, fetched signed in, for the caller to share or keep.
 * (On Android the native module takes the WebView's downloads from react-native-webview, which
 * would put them in the phone's Downloads by itself: modules/tucano-pin takeDownloads.)
 */
export function ServerWebView({
  server,
  token,
  start = null,
  onOpenWindow = () => {},
  onDownloaded = () => {},
  style,
}: {
  server: Server;
  token: string;
  start?: string | null;
  onOpenWindow?: (url: string) => void;
  onDownloaded?: (file: File) => void;
  style?: StyleProp<ViewStyle>;
}) {
  const web = useRef<WebView<object>>(null);
  const latest = useRef({ onOpenWindow, onDownloaded });
  latest.current = { onOpenWindow, onDownloaded };
  const [canGoBack, setCanGoBack] = useState(false);
  // Nothing until it's held to its certificate (a computer at home), then the sign-in and the page.
  const [source, setSource] = useState<WebViewSource | null>(null);

  // Made once, as the Kotlin's factory: a new page is a new ServerWebView (a key on the caller's side).
  useEffect(() => {
    let live = true;
    let stopDownloads: (() => void) | null = null;
    void (async () => {
      // Downloads come here (Android), not to the phone's Downloads folder: fetched signed in, then shared.
      if (Platform.OS === 'android') {
        for (let i = 0; i < 10 && live && stopDownloads == null; i++) {
          stopDownloads = await takeDownloads(web.current, (url, disposition, mime) => {
            void (async () => {
              const file = await download(server, token, url, disposition, mime);
              if (file != null) latest.current.onDownloaded(file);
            })();
          });
          if (stopDownloads == null) await delay(32);
        }
        if (!live) stopDownloads?.();
      }
      if (server.pin != null) {
        // The native view may come a frame after the commit: a few tries.
        for (let i = 0; i < 10 && live; i++) {
          if (await pinWebView(web.current)) break;
          await delay(32);
        }
      }
      const signed = await signIn(server, token, start);
      if (live) setSource(signed);
    })();
    return () => {
      live = false;
      stopDownloads?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Back inside the page while it can go back; past its first page, back leaves it.
  useEffect(() => {
    if (!canGoBack) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      web.current?.goBack();
      return true;
    });
    return () => sub.remove();
  }, [canGoBack]);

  const shouldStart = (request: ShouldStartLoadRequest): boolean => {
    // Frames inside the page (an agent's page in the panel) follow the page's own policy.
    if (request.isTopFrame === false) return true;
    const url = request.url;
    // The empty page a WebView starts on (and the sign-in, made at the server's address).
    if (url === 'about:blank') return true;
    switch (Navigation.decide(url, server.origin)) {
      case 'stay':
        return true;
      case 'outside':
        openOutside(url);
        return false;
      default:
        return false;
    }
  };

  // window.open: the server's previews in a sheet of their own (same sign-in); the web, outside.
  const openWindow = (e: WebViewOpenWindowEvent) => {
    const url = e.nativeEvent.targetUrl;
    if (!url || url === 'about:blank') return;
    switch (Navigation.decide(url, server.origin)) {
      case 'stay':
        latest.current.onOpenWindow(url);
        break;
      case 'outside':
        openOutside(url);
        break;
      default:
        break;
    }
  };

  // Downloads: a file an agent made, fetched signed in, then offered to share or save.
  const fileDownload = (e: FileDownloadEvent) => {
    const url = e.nativeEvent.downloadUrl;
    void (async () => {
      const file = await download(server, token, url, null, null);
      if (file != null) latest.current.onDownloaded(file);
    })();
  };

  return (
    <WebView<object>
      ref={web}
      // The page's 100% is the view's height.
      style={[{ flex: 1 }, style]}
      source={source ?? undefined}
      originWhitelist={['*']}
      javaScriptEnabled
      domStorageEnabled
      mediaPlaybackRequiresUserAction={false}
      allowsInlineMediaPlayback
      setSupportMultipleWindows
      javaScriptCanOpenWindowsAutomatically
      allowFileAccess={false}
      allowFileAccessFromFileURLs={false}
      allowUniversalAccessFromFileURLs={false}
      thirdPartyCookiesEnabled={false}
      sharedCookiesEnabled={false}
      // The page's own errors, in a debug build's inspector (chrome://inspect, Safari's Develop).
      webviewDebuggingEnabled={__DEV__}
      // The microphone, for dictation: the system asks the person the first time (iOS asks per page).
      mediaCapturePermissionGrantType="prompt"
      onShouldStartLoadWithRequest={shouldStart}
      onOpenWindow={openWindow}
      onFileDownload={fileDownload}
      onNavigationStateChange={(n: WebViewNavigation) => setCanGoBack(n.canGoBack)}
      // The WebView's own error page stays, as the Kotlin's (no overlay of the library's).
      onError={(e: WebViewErrorEvent) => e.preventDefault()}
    />
  );
}

/** Out of the app, to the browser (or mail). (YouForms' youOpenOutside) */
function openOutside(url: string): void {
  void Linking.openURL(url).catch(() => {});
}

/**
 * Signed in the way the server's own link would: its cookie, so the token is in no address.
 *
 * On Android, as the Kotlin: the cookie set in the CookieManager (HttpOnly) before loading the page.
 * Where nothing native sets cookies (iOS), the WebView first opens a page of its own made at the
 * server's address (loadDataWithBaseURL / loadHTMLString) that writes the cookie and goes on to the
 * page in its place (location.replace: the sign-in is not in the history); that one can't be HttpOnly.
 * (The server's own `?token=` link only takes the owner's token: a phone's key there counts as a wrong guess.)
 */
async function signIn(server: Server, token: string, start: string | null): Promise<WebViewSource> {
  const base = server.origin.replace(/\/+$/, '') + '/';
  const https = parseURI(base)?.scheme?.toLowerCase() === 'https';
  if (TucanoPin.hasNativeCookies) {
    let cookie = `tucano=${token}; Path=/; Max-Age=${365 * 86400}; HttpOnly`;
    if (https) cookie += '; Secure';
    if (await TucanoPin.setCookie(base, cookie)) return { uri: start ?? base };
  }
  let cookie = `tucano=${token}; Path=/; Max-Age=${365 * 86400}`;
  if (https) cookie += '; Secure';
  const script = `document.cookie=${literal(cookie)};location.replace(${literal(start ?? base)});`;
  return { html: `<!doctype html><html><head><meta charset="utf-8"><script>${script}</script></head><body></body></html>`, baseUrl: base };
}

/** A string as a JavaScript literal that can't close the <script> it's in. */
function literal(s: string): string {
  return JSON.stringify(s).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

type NetworkingCookies = TurboModule & { readonly clearCookies: (callback: (result: boolean) => void) => void };

/**
 * Forgetting a server: its page's sign-in. (ServerWebView.forget)
 *
 * On Android that one cookie expires in the CookieManager, as the Kotlin did. Without a native
 * cookie API (iOS), RN's networking clears them all; a new sign-in overwrites it anyway.
 */
export function forgetServerPage(server: Server): void {
  const base = server.origin.replace(/\/+$/, '') + '/';
  if (TucanoPin.hasNativeCookies) {
    void TucanoPin.setCookie(base, 'tucano=; Path=/; Max-Age=0');
    return;
  }
  try {
    const networking = TurboModuleRegistry.get<NetworkingCookies>('Networking');
    networking?.clearCookies(() => {});
  } catch {}
}

// Servers.forget calls it (Kotlin's Servers.kt reaches into screens/WebView): set from here.
Servers.forgetPage = forgetServerPage;

/** What a file is, by its extension (Android's MimeTypeMap, for the files the app shares). */
const MIME: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', svg: 'image/svg+xml',
  bmp: 'image/bmp', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav',
  ogg: 'audio/ogg', pdf: 'application/pdf', zip: 'application/zip', json: 'application/json', csv: 'text/csv', txt: 'text/plain',
  md: 'text/markdown', html: 'text/html', htm: 'text/html', xml: 'text/xml', doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', js: 'text/javascript', css: 'text/css',
};

/** A file's type by its name's extension, or null when it isn't known. */
export function mimeTypeOf(name: string): string | null {
  const dot = name.lastIndexOf('.');
  if (dot < 0) return null;
  return MIME[name.slice(dot + 1).toLowerCase()] ?? null;
}

function extensionOf(mime: string): string | null {
  const m = mime.split(';')[0].trim().toLowerCase();
  for (const [ext, type] of Object.entries(MIME)) if (type === m) return ext;
  return null;
}

/** Android's Uri.decode: %XX as UTF-8, anything that isn't one kept as it is. */
function uriDecode(s: string): string {
  return s.replace(/(%[0-9A-Fa-f]{2})+/g, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run;
    }
  });
}

/** Android's URLUtil.guessFileName: the name the server gave, or the address's, with an extension for its type. */
function guessFileName(url: string, disposition: string | null, mime: string | null): string {
  let name: string | null = null;
  if (disposition != null) {
    const m = /attachment;\s*filename\s*=\s*("?)([^"]*)\1\s*$/i.exec(disposition);
    if (m) {
      const n = m[2];
      const slash = n.lastIndexOf('/') + 1;
      name = slash > 0 ? n.slice(slash) : n;
    }
  }
  if (name == null) {
    let decoded = uriDecode(url);
    const q = decoded.indexOf('?');
    if (q > 0) decoded = decoded.slice(0, q);
    if (!decoded.endsWith('/')) {
      const slash = decoded.lastIndexOf('/') + 1;
      if (slash > 0) name = decoded.slice(slash);
    }
  }
  if (name == null || name.length === 0) name = 'downloadfile';
  const dot = name.indexOf('.');
  if (dot < 0) {
    let ext: string | null = null;
    if (mime != null) {
      ext = extensionOf(mime);
      if (ext == null && mime.toLowerCase().startsWith('text/')) ext = mime.toLowerCase().startsWith('text/html') ? 'html' : 'txt';
    }
    name += '.' + (ext ?? 'bin');
  } else if (mime != null) {
    // The type says otherwise (a page served as a .php): the type's extension.
    const last = name.lastIndexOf('.');
    const byName = MIME[name.slice(last + 1).toLowerCase()];
    const typeExt = extensionOf(mime);
    if (byName != null && typeExt != null && byName !== mime.split(';')[0].trim().toLowerCase()) name = name.slice(0, last) + '.' + typeExt;
  }
  return name;
}

/** A folder of its own in the shared cache (cache/shared/<uuid>), made. */
function sharedFolder(): Directory {
  const dir = new Directory(Paths.cache, 'shared', randomUUID());
  dir.create({ intermediates: true, idempotent: true });
  return dir;
}

/** A file of the page's, fetched with the page's sign-in into the shared cache. Null when it couldn't be. */
async function download(server: Server, token: string, url: string, disposition: string | null, mime: string | null): Promise<File | null> {
  try {
    const name = guessFileName(url, disposition, mime) || 'file';
    const dir = sharedFolder();
    const file = new File(dir, name.replace(/\//g, '_'));
    file.create({ overwrite: true });
    if (url.startsWith('data:')) {
      const comma = url.indexOf(',');
      const meta = url.substring(5, Math.max(comma, 5));
      const payload = url.substring(comma + 1);
      if (meta.endsWith(';base64')) file.write(payload, { encoding: 'base64' });
      else file.write(uriDecode(payload));
      return file;
    }
    if (parseURI(url) == null) return null;
    // Only the server's own files get its sign-in (the system's networking holds a computer at home to its pin).
    const mine = Navigation.decide(url, server.origin) === 'stay';
    const r = await Http.default.request({ method: 'GET', url, headers: mine ? { Cookie: `tucano=${token}` } : {}, as: 'bytes', timeout: 3_600_000 });
    if (r.status < 200 || r.status > 299) return null;
    file.write(r.bytes);
    return file;
  } catch {
    return null;
  }
}

/**
 * Offering files to share or save (the iPhone's share sheet): the system's chooser. (ShareSheet)
 * expo-sharing offers one file at a time: several go one after another.
 */
export async function shareFiles(files: File[]): Promise<void> {
  if (files.length === 0) return;
  try {
    if (!(await Sharing.isAvailableAsync())) return;
  } catch {
    return;
  }
  const mime = files.length === 1 ? (mimeTypeOf(files[0].name) ?? '*/*') : '*/*';
  for (const f of files) {
    try {
      await Sharing.shareAsync(f.uri, { mimeType: files.length === 1 ? mime : (mimeTypeOf(f.name) ?? '*/*') });
    } catch {}
  }
}

/** The share sheet, as a view: it opens the chooser once, then says it's done. (ShareSheet.swift) */
export function ShareSheet({ items, onDismiss }: { items: File[]; onDismiss: () => void }) {
  const done = useRef(onDismiss);
  done.current = onDismiss;
  useEffect(() => {
    void shareFiles(items);
    done.current();
  }, [items]);
  return null;
}

/** Text to share or save as a file in the shared cache (an exported team). */
export function youSharedFile(name: string, text: string): File {
  const file = new File(sharedFolder(), name);
  file.create({ overwrite: true });
  file.write(text);
  return file;
}
