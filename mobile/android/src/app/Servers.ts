import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Device from 'expo-device';
import { randomUUID } from 'expo-crypto';
import { useSyncExternalStore } from 'react';
import { delay } from '../core/L';
import { Pairing } from '../core/Pairing';
import { sameURI } from '../core/URI';
import { t } from '../ui/L10n';
import { Help } from './Help';
import { eraseOffline } from './Offline';
import { Secrets } from './Secrets';

/** A Tucano this phone is paired with. Its token is sealed in the Keystore (Secrets), never here. */
export class Server {
  constructor(
    readonly id: string,
    readonly originText: string,
    readonly pin: string | null = null,
  ) {}

  get origin(): string {
    return this.originText;
  }

  get name(): string {
    return Pairing.nameOf(this.origin);
  }

  toJSON(): { id: string; originText: string; pin: string | null } {
    return { id: this.id, originText: this.originText, pin: this.pin };
  }

  static decode(json: unknown): Server | null {
    if (json == null || typeof json !== 'object') return null;
    const o = json as Record<string, unknown>;
    if (typeof o.id !== 'string' || typeof o.originText !== 'string') return null;
    return new Server(o.id, o.originText, typeof o.pin === 'string' ? o.pin : null);
  }
}

/** A computer at home that didn't answer the pairing, even after waiting. */
export class HomeUnreachable extends Error {
  constructor() {
    super(t('Não achei seu computador. Deixe o celular no mesmo Wi-Fi, com o Tucano aberto no computador, e leia o QR de novo.'));
    this.name = 'HomeUnreachable';
  }
}

const LIST = 'servers.list';

/**
 * The servers, kept on this phone: the list in AsyncStorage (left out of backups), each token sealed
 * in the Keystore (this device only, never in a backup). (Servers.swift)
 *
 * Made with `await Servers.load()` (the list is read from storage); `useServers(servers)` re-renders
 * a component when the list changes.
 */
export class Servers {
  private _list: readonly Server[] = [];
  private readonly listeners = new Set<() => void>();

  /** Forgetting a server's page sign-in (screens/WebView's forgetServerPage), set by that screen. */
  static forgetPage: (server: Server) => void = () => {};

  private constructor() {}

  static async load(): Promise<Servers> {
    const servers = new Servers();
    let saved: Server[] = [];
    try {
      const text = await AsyncStorage.getItem(LIST);
      const parsed: unknown = text ? JSON.parse(text) : [];
      if (Array.isArray(parsed)) saved = parsed.map(Server.decode).filter((s): s is Server => s != null);
    } catch {}
    servers._list = saved.filter((s) => Secrets.get(s.id) != null);
    return servers;
  }

  get list(): readonly Server[] {
    return this._list;
  }
  private set list(next: readonly Server[]) {
    this._list = next;
    for (const l of [...this.listeners]) l();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** This phone's name, for the server's list of devices ("Pixel 8"). */
  get deviceName(): string {
    const named = Device.deviceName;
    if (named) return named;
    const maker = Device.manufacturer ?? '';
    const model = Device.modelName ?? '';
    return `${maker.charAt(0).toUpperCase()}${maker.slice(1)} ${model}`.trim() || 'Android';
  }

  /**
   * A pairing: a new server, or a new key for one already here. A one-time code is traded at the
   * server first for this phone's own key. Returns the server.
   */
  async add(pairing: Pairing): Promise<Server> {
    if (pairing.invite != null) throw new Pairing.RedeemError.Said(t('Esse é um convite: entre com o seu nome.'));
    const code = pairing.code;
    const key = code != null ? await this.redeem(code, pairing) : (pairing.token ?? '');
    return this.keep(pairing.origin, key, pairing.pin);
  }

  /** The code traded. A computer at home is tried again for a while: the first request may wait on the network. */
  private async redeem(code: string, pairing: Pairing): Promise<string> {
    const until = Date.now() + (pairing.pin == null ? 0 : 20_000);
    for (;;) {
      try {
        return await Pairing.redeem(pairing.origin, code, this.deviceName, { pin: pairing.pin });
      } catch (e) {
        if (!(e instanceof Pairing.RedeemError.Unreachable)) throw e;
        if (pairing.pin == null) throw e;
        if (Date.now() > until) throw new HomeUnreachable();
        await delay(1500);
      }
    }
  }

  /**
   * A key for a server, kept. A computer at home is known by its certificate too: when its address
   * changed, the QR read again updates the one here instead of adding a second.
   */
  keep(origin: string, key: string, pin: string | null = null): Server {
    const originText = String(origin);
    const known = this.list.find((s) => sameURI(s.origin, originText)) ?? (pin != null ? this.list.find((s) => s.pin === pin) : undefined);
    const server = new Server(known?.id ?? randomUUID(), originText, pin);
    if (known && this.token(known) !== key) eraseOffline(known.id);
    Secrets.set(server.id, key);
    this.list = [...this.list.filter((s) => s.id !== server.id), server];
    this.save();
    return server;
  }

  token(server: Server): string | null {
    return Secrets.get(server.id);
  }

  /** Forgetting one: its token, and its page's cookies (WebView). */
  forget(server: Server): void {
    eraseOffline(server.id);
    Secrets.delete(server.id);
    try {
      Servers.forgetPage(server);
    } catch {}
    this.list = this.list.filter((s) => s.id !== server.id);
    this.save();
  }

  private save(): void {
    void AsyncStorage.setItem(LIST, JSON.stringify(this.list)).catch(() => {});
  }
}

/** The servers' list, re-rendering the component when it changes (Compose's read of servers.list). */
export function useServers(servers: Servers): readonly Server[] {
  return useSyncExternalStore(servers.subscribe, () => servers.list);
}

/** What the person reads when the code didn't work (Kotlin's Pairing.RedeemError.words). */
export function redeemErrorWords(e: Error): string {
  if (e instanceof Pairing.RedeemError.Refused) {
    return t('Esse código já foi usado ou passou do prazo. Gere outro no seu Tucano e tente de novo.') + '\n\n' + Help.whereToConnect;
  }
  if (e instanceof Pairing.RedeemError.Unreachable) return t('Não consegui falar com o seu Tucano. Confira a internet e tente de novo.');
  if (e instanceof Pairing.RedeemError.Said) return e.why;
  return e.message ?? '';
}
