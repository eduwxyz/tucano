# Tucano em React Native

O app Android (`../android/`, Kotlin + Compose) portado para React Native (Expo SDK 58, RN 0.88,
TypeScript): mesmas telas, mesmos textos, mesmo protocolo. Cada arquivo daqui tem o seu par no
Kotlin (`screens/Chat.kt` → `src/screens/Chat.tsx`); `PORTING.md` diz como um vira o outro.

## Rodar

```bash
npm install
npm run strings                 # textos (do catálogo do iPhone) e personagens, em src/generated/
npm test                        # o core, sem aparelho (vitest)
npx tsc --noEmit                # tipos
npx expo prebuild --platform android
npx expo run:android            # no emulador ou num Android conectado (com o Metro)
```

JDK 17 (`JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home`) e o SDK em
`ANDROID_HOME=/opt/homebrew/share/android-commandlinetools`.

Testes contra um servidor de verdade (como os do Kotlin): `TUCANO_TEST_LINK=<link> npm test`, mais
`TUCANO_TEST_SEND`, `TUCANO_TEST_MANAGE=1`, `TUCANO_TEST_MORE=1`.

Em desenvolvimento, `tucano://debug?pair=<link>&problem=…&notify=…` (ou `EXPO_PUBLIC_TUCANO_PAIR`)
faz o que os extras do `adb` faziam no Kotlin.

## Como é por dentro

| | |
|---|---|
| `src/core/` | O `core/` do Kotlin: `Link` (eventos em `/events` por SSE, chamadas em `/rpc`), modelos, pareamento, Markdown. Sem React Native: roda no Node |
| `src/app/` | `Store` (um servidor ao vivo, observável: `useStore()`), `Nav`/`Root` (quatro abas, cada uma com a sua pilha), servidores, segredos, notificações |
| `src/ui/` | Tema, peças do redesign, molduras (`Screen`, `Sheet`, `Confirm`), componentes, textos (`t`, `tp`) |
| `src/screens/` | As telas, um arquivo por arquivo do Kotlin |
| `modules/tucano-pin/` | Módulo nativo (Kotlin): o certificado fixado do computador de casa no OkHttp do RN, o cookie da página do servidor, o WebView que aceita o certificado fixado |
| `plugins/` | O que o manifesto do Kotlin tinha: rede, backup, permissões, consultas |

## Diferenças do Kotlin

- Para receber notificações com o app fechado no Android, coloque o [arquivo do Firebase](../android/README.md#notificações) em `../android/app/google-services.json` antes do prebuild. O app usa o token nativo do Firebase e o relay de tucano.sh.
- Ícones: a fonte Material Icons Round (`assets/fonts/`), os mesmos desenhos do `Icons.Rounded` do
  Compose. Um ícone novo entra em `rounded` (src/ui/Design.tsx) e em `src/generated/icons.ts`
  (o código dele está em `assets/fonts/MaterialIconsRound.codepoints`).
