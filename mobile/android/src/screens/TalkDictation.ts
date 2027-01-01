import { useEffect, useRef, useSyncExternalStore } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import { L10n, t } from '../ui/L10n';

/** Where a problem gets fixed: the app's page in Settings (a permission), or the voice input's. */
const APPLICATION_DETAILS_SETTINGS = 'android.settings.APPLICATION_DETAILS_SETTINGS';
const VOICE_INPUT_SETTINGS = 'android.settings.VOICE_INPUT_SETTINGS';

/** The one dictation listening now: the recognizer is the phone's, one at a time. */
let active: Dictation | null = null;

type Subscription = { remove(): void };

/**
 * Speaking instead of typing, turned into text by the phone's own speech recognizer, as the
 * iPhone's Dictation.swift does with Apple's. Partial results fill the field while the person talks;
 * the recognizer is asked to stay on the phone when it can.
 *
 * Android's recognizer ends by itself after a pause (Apple's keeps going until stopped): what was
 * said is kept, and it listens again, until the person stops it, sends, or leaves the screen.
 *
 * Make one with [rememberDictation]: it brings the microphone permission's request with it.
 *
 * Observable: the component that made it (`rememberDictation`) redraws when it changes.
 */
export class Dictation {
  private _listening = false;
  get listening(): boolean {
    return this._listening;
  }

  private _problem: string | null = null;
  /** Why the last try didn't start, for the screen to show; null when there's nothing to say. */
  get problem(): string | null {
    return this._problem;
  }
  set problem(v: string | null) {
    if (this._problem === v) return;
    this._problem = v;
    this.changed();
  }

  private _settings: string | null = null;
  /** Where the problem gets fixed: the app's page in Settings (a permission), or the voice input's. */
  get settings(): string | null {
    return this._settings;
  }

  /** The problem is something only Settings changes. */
  get needsSettings(): boolean {
    return this._settings != null;
  }

  private subscriptions: Subscription[] = []; // the recognizer's events, while it runs
  private onText: ((text: string) => void) | null = null;
  private contextualStrings: string[] = [];
  private waiting: { text: (text: string) => void; contextualStrings: string[] } | null = null; // a start waiting for the permission's answer

  /** What was said before the recognizer paused: the next round adds to it. */
  private said = '';

  /** A final result came in this round: when it ends, it listens again. */
  private heard = false;

  /** Bumped on every start and stop: a result for an older session is dropped, so text already sent never comes back. */
  private session = 0;

  // MARK: observation
  private listeners = new Set<() => void>();
  private version = 0;
  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  getVersion = (): number => this.version;
  private changed(): void {
    this.version++;
    for (const l of [...this.listeners]) l();
  }

  toggle(text: (said: string) => void, options?: { contextualStrings?: string[] }): void {
    if (this._listening) { this.stop(); return; }
    this._problem = null;
    this._settings = null;
    this.changed();
    // The microphone's permission first: asked when it isn't there yet; its answer starts it.
    this.waiting = { text, contextualStrings: options?.contextualStrings ?? [] };
    void (async () => {
      let granted = false;
      try {
        const now = await ExpoSpeechRecognitionModule.getPermissionsAsync();
        granted = now.granted || (await ExpoSpeechRecognitionModule.requestPermissionsAsync()).granted;
      } catch {
        granted = false;
      }
      this.permitted(granted);
    })();
  }

  /** The permission's answer: start, or say how to allow it. */
  permitted(granted: boolean): void {
    const waiting = this.waiting;
    if (waiting == null) return;
    this.waiting = null;
    if (granted) { this.start(waiting.text, waiting.contextualStrings); return; }
    this._problem = t('Pra ditar, libere o Microfone pro Tucano nas Configurações do Android.');
    this._settings = APPLICATION_DETAILS_SETTINGS;
    this.changed();
  }

  private start(text: (said: string) => void, contextualStrings: string[] = []): void {
    if (this._listening) return;
    let available = false;
    try {
      available = ExpoSpeechRecognitionModule.isRecognitionAvailable();
    } catch {
      available = false;
    }
    if (!available) {
      this._problem = t('Este aparelho não tem um reconhecedor de fala. Instale o app Google ou ligue a digitação por voz nas Configurações.');
      this._settings = VOICE_INPUT_SETTINGS;
      this.changed();
      return;
    }
    // Another screen's dictation stops: the recognizer is one.
    if (active != null && active !== this) active.stop();
    active = this;
    this.session++;
    this.said = '';
    this.onText = text;
    this.contextualStrings = contextualStrings;
    this._listening = true;
    this.changed();
    this.listen(this.session);
  }

  private listen(s: number): void {
    this.unsubscribe();
    this.heard = false;
    const current = () => s === this.session && this._listening;
    const best = (results: { transcript: string }[] | undefined): string | null => results?.[0]?.transcript ?? null;
    try {
      this.subscriptions = [
        ExpoSpeechRecognitionModule.addListener('result', (e) => {
          if (!current()) return;
          const now = best(e.results);
          if (!e.isFinal) {
            if (now != null && now.length > 0) this.onText?.(this.joined(now));
            return;
          }
          this.said = this.joined(now ?? '');
          this.onText?.(this.said);
          // It paused: listening on (when this round ends) until the person stops it.
          this.heard = true;
        }),
        ExpoSpeechRecognitionModule.addListener('end', () => {
          if (!current()) return;
          if (this.heard) this.listen(s);
          // Ended without anything it understood: the end of this dictation, nothing to say.
          else this.stop();
        }),
        // Silence, or nothing it understood: the end of this dictation, nothing to say.
        ExpoSpeechRecognitionModule.addListener('nomatch', () => {
          if (!current()) return;
          this.stop();
        }),
        ExpoSpeechRecognitionModule.addListener('error', (e) => {
          if (!current()) return;
          switch (e.error) {
            // Silence, or nothing it understood: the end of this dictation, nothing to say.
            case 'no-speech':
            case 'speech-timeout':
              this.stop();
              break;
            case 'not-allowed':
              this.fail(t('Pra ditar, libere o Microfone pro Tucano nas Configurações do Android.'));
              this._settings = APPLICATION_DETAILS_SETTINGS;
              this.changed();
              break;
            case 'audio-capture':
            case 'interrupted':
              this.fail(t('Não consegui usar o microfone agora. Ele pode estar em uso numa ligação.'));
              break;
            default:
              this.fail(t('O ditado não está disponível agora. Tente de novo em instantes.'));
          }
        }),
      ];
    } catch {
      this.fail(t('O ditado não está disponível agora. Tente de novo em instantes.'));
      return;
    }
    try {
      ExpoSpeechRecognitionModule.start({
        // In the language the app is in: English or Portuguese, as the person set it.
        lang: L10n.isEnglish ? 'en-US' : 'pt-BR',
        interimResults: true,
        continuous: false,
        ...(this.contextualStrings.length > 0 ? { contextualStrings: this.contextualStrings } : {}),
        androidIntentOptions: { EXTRA_LANGUAGE_MODEL: 'free_form', EXTRA_PREFER_OFFLINE: true },
      });
    } catch {
      this.fail(t('Não consegui usar o microfone agora. Ele pode estar em uso numa ligação.'));
    }
  }

  private joined(now: string): string {
    return [this.said, now].filter((x) => x.trim().length > 0).join(' ');
  }

  private fail(why: string): void {
    this.stop();
    this._problem = why;
    this.changed();
  }

  private unsubscribe(): void {
    for (const sub of this.subscriptions) {
      try { sub.remove(); } catch {}
    }
    this.subscriptions = [];
  }

  stop(): void {
    this.session++;
    this.waiting = null;
    if (!this._listening && this.subscriptions.length === 0) return;
    this.unsubscribe();
    try { ExpoSpeechRecognitionModule.abort(); } catch {}
    if (active === this) active = null;
    this.onText = null;
    this.contextualStrings = [];
    this._listening = false;
    this.changed();
  }

  /** Opens where the problem gets fixed. */
  openSettings(): void {
    const action = this._settings;
    if (action == null) return;
    if (action === APPLICATION_DETAILS_SETTINGS || Platform.OS !== 'android') {
      void Linking.openSettings().catch(() => {});
      return;
    }
    void Linking.sendIntent(action).catch(() => {});
  }
}

/** A dictation for this screen: it asks for the microphone when needed, and stops when the screen goes or the app is put away. */
export function rememberDictation(): Dictation {
  const ref = useRef<Dictation | null>(null);
  if (ref.current == null) ref.current = new Dictation();
  const dictation = ref.current;
  useSyncExternalStore(dictation.subscribe, dictation.getVersion);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'background') dictation.stop();
    });
    return () => {
      sub.remove();
      dictation.stop();
    };
  }, [dictation]);
  return dictation;
}
