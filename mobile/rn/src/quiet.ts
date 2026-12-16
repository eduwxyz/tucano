import { LogBox } from 'react-native'

// The screens import each other as the Kotlin files do (Chat ↔ Composer, Home ↔ Root): cycles
// between modules that only use each other at render time, so harmless. Imported before the app,
// so it's in place when the modules load.
LogBox.ignoreLogs(['Require cycle:'])
