# Tucano for Android (React Native)

The Android app. It has the same screens, texts and behavior as the iPhone app in `../ios/` (SwiftUI):
a feature that lands there lands here too, and the other way round. It was ported file by file from
a Kotlin app that no longer exists; comments that mention "the Kotlin" or "Compose" describe the
behavior it had, which still holds.

Not Expo Router: the navigation is its own (`src/app/Nav.ts`, four tabs with a stack each).

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. Before writing code that touches an Expo or React
Native API, read the major version of `expo` in `package.json` and check the matching versioned docs:
`https://docs.expo.dev/versions/v58.0.0/` (index: https://docs.expo.dev/llms.txt).

## Commands

```bash
npx expo install <package>  # ALWAYS instead of npm add for native packages
npm run strings             # regenerate src/generated/* from ../ios/Tucano and strings/
npx tsc --noEmit            # typecheck
npm test                    # the core's tests (vitest)
npx expo run:android        # build and run on the emulator / a phone
```

`android/` and `ios/` here are generated (`npx expo prebuild`): never edit them by hand; native code
lives in `modules/` and config plugins.
