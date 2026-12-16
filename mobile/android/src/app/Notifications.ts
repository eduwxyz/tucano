import * as N from 'expo-notifications';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { t } from '../ui/L10n';
import type { Server } from './Servers';

/** A tapped notification: the Tucano it came from (its id here) and the conversation. */
export type Opening = { readonly server: string; readonly conversation: string | null; readonly thread?: string };

const CHANNEL = 'agents';
const listeners = new Set<() => void>();
let opening: Opening | null = null;
let channelMade = false;

/**
 * The notifications a Tucano's line brings while the app is open or just put away: what an agent
 * finished, what it asks. A tap opens its conversation, on its Tucano. Android also gets FCM alerts in the background.
 */
export const Notifications = {
  liveServer: null as string | null,

  async token(refreshed?: string): Promise<string | null> {
    if (Platform.OS !== 'android' || !(await N.getPermissionsAsync()).granted) return null;
    await channel();
    if (refreshed) return refreshed;
    const device = await N.getDevicePushTokenAsync();
    if (device.type !== 'android' || typeof device.data !== 'string') return null;
    return device.data;
  },

  watchToken(changed: (token: string) => void): () => void {
    if (Platform.OS !== 'android') return () => {};
    const sub = N.addPushTokenListener((device) => {
      if (device.type === 'android' && typeof device.data === 'string') changed(device.data);
    });
    return () => sub.remove();
  },

  async request(): Promise<void> {
    await channel();
    await N.requestPermissionsAsync();
  },

  get opening(): Opening | null {
    return opening;
  },
  set opening(o: Opening | null) {
    if (o === opening) return;
    opening = o;
    for (const l of [...listeners]) l();
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  /** Whether the person said yes to notifications (Android 13+ asks; before it they're on). */
  async testLocal(): Promise<void> {
    await channel();
    await N.scheduleNotificationAsync({
      content: {title:'Tucano', body:t('Teste local recebido. Este aviso foi criado no aparelho.')},
      trigger: Platform.OS === 'android' ? {channelId:CHANNEL} : null,
    });
  },

  async allowed(): Promise<boolean> {
    try {
      if (!(await N.getPermissionsAsync()).granted) return false;
      if (Platform.OS !== 'android') return true;
      return (await N.getNotificationChannelAsync(CHANNEL))?.importance !== N.AndroidImportance.NONE;
    } catch {
      return false;
    }
  },

  /** Posts one, unless it's about the conversation on screen with the app open. */
  async post(server: Server, title: string, body: string, conversationId: string | null, open: string | null, foreground: boolean): Promise<void> {
    if (foreground && conversationId != null && conversationId === open) return;
    // Only once the person said yes (from the card on Hoje): asking out of nowhere is worse.
    if (!(await Notifications.allowed())) return;
    await channel();
    const data: Record<string, string> = { server: server.id };
    if (conversationId != null) data.conversation = conversationId;
    try {
      await N.scheduleNotificationAsync({
        // One per conversation: a newer one takes the place of the one before.
        identifier: 'tucano-' + hash(conversationId ?? title),
        content: { title, body, data, autoDismiss: true },
        trigger: Platform.OS === 'android' ? { channelId: CHANNEL } : null,
      });
    } catch {}
  },

  /** From the response a tap brought: which Tucano, which conversation. */
  take(response: N.NotificationResponse | null | undefined): void {
    const data = response?.notification.request.content.data as Record<string, unknown> | null | undefined;
    const server = typeof data?.server === 'string' ? data.server : null;
    if (server == null) return;
    const conversation = typeof data?.conversation === 'string' ? data.conversation : null;
    const thread = typeof data?.threadId === 'string' ? data.threadId : undefined;
    Notifications.opening = { server, conversation, thread };
    try {
      N.clearLastNotificationResponse();
    } catch {}
  },

  /**
   * At start (MainActivity's take(intent), onNewIntent): shown with the app open too, and every tap
   * taken, the one that opened the app first. Returns the way to stop listening.
   */
  start(): () => void {
    N.setNotificationHandler({
      handleNotification: async ({ request }) => {
        const duplicate = request.trigger != null && 'type' in request.trigger && request.trigger.type === 'push' && Notifications.liveServer !== null &&
          request.content.data?.server === Notifications.liveServer;
        return { shouldShowBanner: !duplicate, shouldShowList: !duplicate, shouldPlaySound: !duplicate, shouldSetBadge: false };
      },
    });
    const sub = N.addNotificationResponseReceivedListener((r) => Notifications.take(r));
    try {
      Notifications.take(N.getLastNotificationResponse());
    } catch {}
    return () => sub.remove();
  },
};

/** The tapped notification's Tucano and conversation, re-rendering when another is tapped. */
export function useOpening(): Opening | null {
  return useSyncExternalStore(Notifications.subscribe, () => opening);
}

async function channel(): Promise<void> {
  if (Platform.OS !== 'android' || channelMade) return;
  try {
    await N.setNotificationChannelAsync(CHANNEL, { name: t('Agentes'), importance: N.AndroidImportance.HIGH });
    channelMade = true;
  } catch {}
}

/** Java's String.hashCode, as the Kotlin's notification id. */
function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return h;
}
