import { requireOptionalNativeModule } from 'expo';
import { findNodeHandle, Platform } from 'react-native';
import type { Component } from 'react';

/**
 * Certificate pinning for a Tucano on a computer at home (android/core Pin.kt), done natively: the
 * app's one OkHttp client (fetch, XMLHttpRequest, WebSocket) holds each place that has a pin to the
 * certificate whose fingerprint the QR code carried, and leaves every other place to the system.
 * On iOS and the web there is nothing native here: these do nothing.
 */
type Native = {
  setPins(pins: Record<string, string>): void;
  pinWebView(tag: number): Promise<boolean>;
  takeDownloads(tag: number): Promise<boolean>;
  setCookie(url: string, cookie: string): Promise<boolean>;
  addListener(event: 'onDownload', listener: (e: DownloadEvent) => void): { remove(): void };
};

/** A download a WebView handed over: the address, and what the server said it is. */
export type DownloadEvent = { tag: number; url: string; disposition: string | null; mime: string | null };

const native: Native | null = Platform.OS === 'android' ? requireOptionalNativeModule<Native>('TucanoPin') : null;

/**
 * Every place with a pin: "host:port" (a host alone means 443) → its certificate's fingerprint,
 * base64url(sha256(DER)) without padding (the QR code's `fp`). Replaces the ones before.
 */
export function setPins(pins: Record<string, string>): void {
  native?.setPins(pins);
}

/**
 * A react-native-webview (its ref, or its native tag) told to take the pinned certificate of the
 * place it loads, as the Kotlin WebView's onReceivedSslError did (Pin.answer). Call it once the
 * WebView is mounted and before it loads a pinned server's page (a page that already failed has to
 * be loaded again). Resolves whether it was done.
 */
export async function pinWebView(view: number | Component | null | undefined): Promise<boolean> {
  if (!native || view == null) return false;
  const tag = typeof view === 'number' ? view : findNodeHandle(view);
  if (tag == null) return false;
  try {
    return await native.pinWebView(tag);
  } catch {
    return false;
  }
}

/**
 * A react-native-webview (its ref) whose downloads come to `onDownload` instead of going to the
 * phone's Downloads folder by themselves (Android), as the Kotlin's WebView's download listener.
 * Call it once the WebView is mounted. Returns what stops listening, or null where it wasn't done
 * (iOS, or no WebView there yet): there react-native-webview's onFileDownload stays.
 */
export async function takeDownloads(
  view: number | Component | null | undefined,
  onDownload: (url: string, disposition: string | null, mime: string | null) => void,
): Promise<(() => void) | null> {
  if (!native || view == null) return null;
  const tag = typeof view === 'number' ? view : findNodeHandle(view);
  if (tag == null) return null;
  const sub = native.addListener('onDownload', (e) => {
    if (e.tag === tag) onDownload(e.url, e.disposition ?? null, e.mime ?? null);
  });
  try {
    if (await native.takeDownloads(tag)) return () => sub.remove();
  } catch {}
  sub.remove();
  return null;
}

/**
 * A cookie for an address in the CookieManager the WebView reads (Android): the server page's
 * sign-in, HttpOnly, as the Kotlin set it. False where there's nothing native (iOS, web) or it failed.
 */
export async function setCookie(url: string, cookie: string): Promise<boolean> {
  if (!native) return false;
  try {
    return await native.setCookie(url, cookie);
  } catch {
    return false;
  }
}

/** Whether cookies can be set natively here (Android). */
export const hasNativeCookies = native != null;

export default { setPins, pinWebView, takeDownloads, setCookie, hasNativeCookies };
