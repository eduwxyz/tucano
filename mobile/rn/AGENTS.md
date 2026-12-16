# Tucano — React Native

This is the React Native port of the Android app in `../android/`. **Read `PORTING.md` first**: it
maps every Kotlin construct to its counterpart here and is the contract all files follow.

Not Expo Router: the navigation is the Kotlin app's own (`src/app/Nav.ts`, four tabs with a stack
each), so the screens port one to one.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. Before writing code that touches an Expo or React
Native API, read the major version of `expo` in `package.json` and check the matching versioned docs:
`https://docs.expo.dev/versions/v58.0.0/` (index: https://docs.expo.dev/llms.txt).

## Commands

```bash
npx expo install <package>  # ALWAYS instead of npm add for native packages
npm run strings             # regenerate src/generated/* from ../ios/Tucano and ../android assets
npx tsc --noEmit            # typecheck
npm test                    # the core's tests (vitest)
npx expo run:android        # build and run on the emulator / a phone
```

`android/` and `ios/` here are generated (`npx expo prebuild`): never edit them by hand; native code
lives in `modules/` and config plugins.
