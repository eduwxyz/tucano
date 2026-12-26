import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Linking from 'expo-linking';
import { useSyncExternalStore } from 'react';

export type Appearance = 'system' | 'light' | 'dark' | 'oled';

const listeners = new Set<() => void>();
let widgetTab: number | null = null;
let arrived: string | null = null;
let appearance: Appearance = 'system';

function changed(): void {
  for (const l of [...listeners]) l();
}

/** What came from outside: a tucano://connect link (Home asks before pairing), and this phone's look. */
export const Links = {
  /** A link opened from outside the app (a message, the camera, a page): Home reads it and clears it. */
  get arrived(): string | null {
    return arrived;
  },
  set arrived(url: string | null) {
    if (url === arrived) return;
    arrived = url;
    changed();
  },

  /** Development only: a pairing link given at launch, paired without asking (Home). */
  debugPair: null as string | null,
  /** Development only: a problem to show, and a conversation (by title) whose notification is tapped. */
  debugProblem: null as string | null,
  debugNotify: null as string | null,

  /** This phone's look: "system", "light" or "dark" (Você › Aparência). */
  get appearance(): Appearance {
    return appearance;
  },
  setAppearance(value: Appearance): void {
    if (value === appearance) return;
    appearance = value;
    changed();
    void AsyncStorage.setItem(APPEARANCE, value).catch(() => {});
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  /**
   * At start (MainActivity's onCreate and onNewIntent): the look kept from before, the link the app
   * was opened with and every one after. Returns the way to stop listening.
   */
  async start(): Promise<() => void> {
    try {
      const saved = await AsyncStorage.getItem(APPEARANCE);
      if (saved === 'light' || saved === 'dark' || saved === 'oled' || saved === 'system') {
        appearance = saved;
        changed();
      }
    } catch {}
    const sub = Linking.addEventListener('url', ({ url }) => take(url));
    try {
      const first = await Linking.getInitialURL();
      if (first) take(first);
    } catch {}
    if (__DEV__) debugFromEnv();
    return () => sub.remove();
  },
};

const APPEARANCE = 'appearance';

function take(url: string): void {
  if (__DEV__ && debugFromLink(url)) return;
  const target = ['today', 'chats', 'team'].findIndex(key => url === 'tucano://widget/' + key);
  if (target >= 0) {
    widgetTab = target;
    changed();
    return;
  }
  Links.arrived = url;
}

/**
 * Development only (never in a release build): pairs, shows a problem or taps a notification from
 * a link given at launch, so the emulator can be tested without the camera
 * (adb shell am start -a android.intent.action.VIEW -d 'tucano://debug?pair=<link>&problem=…&notify=…').
 */
function debugFromLink(url: string): boolean {
  if (!/^tucano:\/\/debug\b/i.test(url)) return false;
  const { queryParams } = Linking.parse(url);
  const one = (v: unknown): string | null => (typeof v === 'string' ? v : Array.isArray(v) && typeof v[0] === 'string' ? v[0] : null);
  Links.debugPair = one(queryParams?.pair) ?? Links.debugPair;
  Links.debugProblem = one(queryParams?.problem) ?? Links.debugProblem;
  Links.debugNotify = one(queryParams?.notify) ?? Links.debugNotify;
  changed();
  return true;
}

/** The same, from the environment the dev server was started with (EXPO_PUBLIC_TUCANO_PAIR, _PROBLEM, _NOTIFY). */
function debugFromEnv(): void {
  const pair = process.env.EXPO_PUBLIC_TUCANO_PAIR;
  const problem = process.env.EXPO_PUBLIC_TUCANO_PROBLEM;
  const notify = process.env.EXPO_PUBLIC_TUCANO_NOTIFY;
  if (pair) Links.debugPair = pair;
  if (problem) Links.debugProblem = problem;
  if (notify) Links.debugNotify = notify;
  if (pair || problem || notify) changed();
}

/** The link that arrived, re-rendering when another does (Compose's read of Links.arrived). */
export function useArrived(): string | null {
  return useSyncExternalStore(Links.subscribe, () => arrived);
}

/** This phone's look, re-rendering when it changes (Compose's read of Links.appearance). */
export function useAppearance(): Appearance {
  return useSyncExternalStore(Links.subscribe, () => appearance);
}

export function useWidgetTab() {
  return useSyncExternalStore(Links.subscribe, () => widgetTab);
}

export function consumeWidgetTab() {
  widgetTab = null;
  changed();
}
