// The Android manifest and resources the Kotlin app declares (android/app/src/main/AndroidManifest.xml,
// res/xml/network_security.xml, backup_rules.xml, data_extraction_rules.xml), made at prebuild.
const fs = require('fs');
const path = require('path');
const { AndroidConfig, withAndroidManifest, withDangerousMod, createRunOncePlugin } = require('expo/config-plugins');

// Everything over https, but a server under test on this machine (as the iPhone's ATS exception).
const NETWORK_SECURITY = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <base-config cleartextTrafficPermitted="false" />
    <domain-config cleartextTrafficPermitted="true">
        <domain includeSubdomains="false">127.0.0.1</domain>
        <domain includeSubdomains="false">localhost</domain>
        <domain includeSubdomains="false">10.0.2.2</domain>
    </domain-config>
</network-security-config>
`;

// The servers' tokens stay on this phone: expo-secure-store's (sealed with a Keystore key a backup
// can't carry anyway) and the list of servers (AsyncStorage's database).
const EXCLUDES = [
  ['file', 'tucano-offline'],
  ['sharedpref', 'SecureStore.xml'],
  ['database', 'RKStorage'],
  ['database', 'RKStorage-journal'],
  ['database', 'RKStorage-wal'],
  ['database', 'RKStorage-shm'],
]
  .map(([domain, p]) => `        <exclude domain="${domain}" path="${p}" />`)
  .join('\n');

const BACKUP_RULES = `<?xml version="1.0" encoding="utf-8"?>
<!-- The servers' tokens stay on this phone: sealed with a key a backup can't carry anyway. -->
<full-backup-content>
${EXCLUDES.replace(/^ {4}/gm, '')}
</full-backup-content>
`;

const DATA_EXTRACTION_RULES = `<?xml version="1.0" encoding="utf-8"?>
<data-extraction-rules>
    <cloud-backup>
${EXCLUDES}
    </cloud-backup>
    <device-transfer>
${EXCLUDES}
    </device-transfer>
</data-extraction-rules>
`;

// Static Android App Shortcut that opens the voice preview (`tucano://speak?source=shortcut`).
// Human-in-the-loop: only launches the preview screen, never auto-sends.
const SHORTCUTS_XML = `<?xml version="1.0" encoding="utf-8"?>
<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">
    <shortcut
        android:shortcutId="speak"
        android:enabled="true"
        android:icon="@mipmap/ic_launcher"
        android:shortcutShortLabel="@string/tucano_shortcut_speak_short"
        android:shortcutLongLabel="@string/tucano_shortcut_speak_long">
        <intent
            android:action="android.intent.action.VIEW"
            android:data="tucano://speak?source=shortcut"
            android:targetPackage="sh.tucano.android"
            android:targetClass="sh.tucano.android.MainActivity" />
    </shortcut>
</shortcuts>
`;

const SHORTCUTS_STRINGS_XML = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="tucano_shortcut_speak_short">Falar</string>
    <string name="tucano_shortcut_speak_long">Falar com o Tucano</string>
</resources>
`;

function applyShortcutsMetaData(activity) {
  activity['meta-data'] = (activity['meta-data'] ?? []).filter(
    (m) => m.$?.['android:name'] !== 'android.app.shortcuts',
  );
  activity['meta-data'].push({
    $: {
      'android:name': 'android.app.shortcuts',
      'android:resource': '@xml/tucano_shortcuts',
    },
  });
}

function withResources(config) {
  return withDangerousMod(config, [
    'android',
    async (config) => {
      const res = path.join(config.modRequest.platformProjectRoot, 'app/src/main/res');
      const xml = path.join(res, 'xml');
      const values = path.join(res, 'values');
      fs.mkdirSync(xml, { recursive: true });
      fs.mkdirSync(values, { recursive: true });
      fs.writeFileSync(path.join(xml, 'network_security.xml'), NETWORK_SECURITY);
      fs.writeFileSync(path.join(xml, 'tucano_backup_rules.xml'), BACKUP_RULES);
      fs.writeFileSync(path.join(xml, 'tucano_data_extraction_rules.xml'), DATA_EXTRACTION_RULES);
      fs.writeFileSync(path.join(xml, 'tucano_shortcuts.xml'), SHORTCUTS_XML);
      fs.writeFileSync(path.join(values, 'tucano_shortcuts_strings.xml'), SHORTCUTS_STRINGS_XML);
      return config;
    },
  ]);
}

function withManifest(config) {
  return withAndroidManifest(config, (config) => {
    const manifest = config.modResults.manifest;
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(config.modResults);
    app.$['android:networkSecurityConfig'] = '@xml/network_security';
    app.$['android:allowBackup'] = 'true';
    app.$['android:fullBackupContent'] = '@xml/tucano_backup_rules';
    app.$['android:dataExtractionRules'] = '@xml/tucano_data_extraction_rules';

    AndroidConfig.Manifest.addMetaDataItemToMainApplication(app, 'firebase_messaging_auto_init_enabled', 'false');
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(config.modResults);
    activity.$['android:launchMode'] = 'singleTop';
    activity.$['android:windowSoftInputMode'] = 'adjustResize';
    applyShortcutsMetaData(activity);

    // The camera and the microphone help, but a phone without them still runs the app.
    manifest['uses-feature'] = (manifest['uses-feature'] ?? []).filter(
      (f) => !['android.hardware.camera', 'android.hardware.microphone'].includes(f.$['android:name']),
    );
    manifest['uses-feature'].push(
      { $: { 'android:name': 'android.hardware.camera', 'android:required': 'false' } },
      { $: { 'android:name': 'android.hardware.microphone', 'android:required': 'false' } },
    );

    // The speech recognizer the phone has, for dictation (Android 11+ asks apps to say so).
    const queries = (manifest.queries ??= [{}]);
    const q = queries[0];
    q.intent ??= [];
    const has = q.intent.some((i) => (i.action ?? []).some((a) => a.$['android:name'] === 'android.speech.RecognitionService'));
    if (!has) q.intent.push({ action: [{ $: { 'android:name': 'android.speech.RecognitionService' } }] });
    return config;
  });
}

const withTucanoAndroid = (config) => withManifest(withResources(config));
const plugin = createRunOncePlugin(withTucanoAndroid, 'withTucanoAndroid', '1.0.0');
plugin.SHORTCUTS_XML = SHORTCUTS_XML;
plugin.SHORTCUTS_STRINGS_XML = SHORTCUTS_STRINGS_XML;
plugin.applyShortcutsMetaData = applyShortcutsMetaData;

module.exports = plugin;
