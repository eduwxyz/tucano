# Tucano on the phone

The phone apps talk straight to a Tucano running as a server (`docs/server.md`, a hosted Tucano
Pro, or the computer's own Tucano over home Wi-Fi), over the same protocol as its web page.

| Folder | What it is | Store |
|---|---|---|
| [`ios/`](ios/README.md) | The iPhone app, native (SwiftUI, Swift 6), with `Core/`, the part tested on the Mac | App Store |
| [`android/`](android/README.md) | The Android app, native (Kotlin, Compose), a file-for-file pair of the iPhone's | Google Play |
| [`rn/`](rn/README.md) | The Android app ported to React Native (Expo), one file per Kotlin file; Android only for now | none yet |

The iPhone's string catalog (`ios/Tucano/Localizable.xcstrings`) is the source of the texts for all
three: `android/scripts/strings.py` and `rn/scripts/generate.mjs` read it from there.

Each app has its own tooling and builds on its own; nothing here is part of the desktop build or
of the root `npm` scripts. The `Mobile` workflow (`.github/workflows/mobile.yml`) runs their tests.

## Third-party

- Agent avatars: [Open Bot Avatar](https://github.com/DominikScholz/open-bot-avatar) by Dominik
  Scholz (MIT).
- [Nunito](https://github.com/googlefonts/nunito) (SIL Open Font License 1.1,
  [`licenses/Nunito-OFL.txt`](licenses/Nunito-OFL.txt)).
- [Material Icons Round](https://github.com/google/material-design-icons) (Apache 2.0), in `rn/`.
