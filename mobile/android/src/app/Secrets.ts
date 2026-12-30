import * as SecureStore from 'expo-secure-store';

/**
 * The servers' tokens, as the iPhone's Keychain keeps them: sealed with a key that lives in this
 * device's Android Keystore and never leaves it, so a backup or another phone can't open them.
 * (expo-secure-store: on Android, a Keystore key; on iOS, the Keychain, this device only. Its
 * preferences are left out of backups by the app's rules, plugins/withTucanoAndroid.js.)
 */
export const Secrets = {
  set(id: string, token: string): void {
    SecureStore.setItem(key(id), token, OPTIONS);
  },

  get(id: string): string | null {
    try {
      return SecureStore.getItem(key(id), OPTIONS);
    } catch {
      return null;
    }
  },

  delete(id: string): void {
    void SecureStore.deleteItemAsync(key(id), OPTIONS).catch(() => {});
  },
};

const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainService: 'sh.tucano.android.server-token',
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

/** SecureStore's keys are [A-Za-z0-9._-]: a server's id (a UUID) already is. */
function key(id: string): string {
  return 'server-token.' + id.replace(/[^A-Za-z0-9._-]/g, '_');
}
