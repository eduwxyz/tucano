# Tucano on the phone

The phone apps talk straight to a Tucano running as a server (`docs/server.md`, a hosted Tucano
Pro, or the computer's own Tucano over home Wi-Fi), over the same protocol as its web page.

| Folder | What it is |
|---|---|
| [`ios/`](ios/README.md) | The iPhone app, native (SwiftUI, Swift 6), with `Core/`, the part with no screen, tested on the Mac |
| [`android/`](android/README.md) | The Android app, in React Native (Expo, TypeScript) |

Both have the same screens, texts and behavior: a feature lands on both. The iPhone's string
catalog (`ios/Tucano/Localizable.xcstrings`) is the source of the texts for both;
`android/scripts/generate.mjs` reads it from there, plus the few texts only Android has
(`android/strings/`).

Each app has its own tooling and builds on its own; nothing here is part of the desktop build or
of the root `npm` scripts. The `Mobile` (`.github/workflows/mobile.yml`, the iPhone's Core) and `Android` (`.github/workflows/android.yml`) workflows run their tests.

## Third-party

- Agent avatars: [Open Bot Avatar](https://github.com/DominikScholz/open-bot-avatar) by Dominik
  Scholz (MIT).
- [Nunito](https://github.com/googlefonts/nunito) (SIL Open Font License 1.1), in the Android app,
  from `@expo-google-fonts/nunito`.
- [Material Icons Round](https://github.com/google/material-design-icons) (Apache 2.0), in the
  Android app.
