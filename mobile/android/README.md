# Tucano para Android

O app do Android, em React Native (Expo SDK 58, RN 0.88, TypeScript). Tem as mesmas telas, textos
e protocolo do app do iPhone (`../ios/`): quando uma coisa muda lá, muda aqui também.

Nasceu como tradução, arquivo por arquivo, de um app em Kotlin que não existe mais. Por isso muitos
comentários ainda falam "do Kotlin" ou "do Compose": descrevem como o app se comportava lá, e
continuam valendo.

## Rodar

```bash
npm install
npm run strings                 # textos (do catálogo do iPhone e de strings/) e personagens, em src/generated/
npm test                        # o core, sem aparelho (vitest)
npx tsc --noEmit                # tipos
npx expo prebuild --platform android
npx expo run:android            # no emulador ou num Android conectado (com o Metro)
```

JDK 17 (`JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home`) e o SDK em
`ANDROID_HOME=/opt/homebrew/share/android-commandlinetools`.

Testes contra um servidor de verdade: `TUCANO_TEST_LINK=<link> npm test`, mais `TUCANO_TEST_SEND`,
`TUCANO_TEST_MANAGE=1`, `TUCANO_TEST_MORE=1`.

Em desenvolvimento, `tucano://debug?pair=<link>&problem=…&notify=…` (ou `EXPO_PUBLIC_TUCANO_PAIR`)
pareia, mostra um erro ou toca numa notificação.

## Como é por dentro

| | |
|---|---|
| `src/core/` | `Link` (eventos em `/events` por SSE, chamadas em `/rpc`), modelos, pareamento, Markdown. Sem React Native: roda no Node |
| `src/app/` | `Store` (um servidor ao vivo, observável: `useStore()`), `Nav`/`Root` (quatro abas, cada uma com a sua pilha), servidores, segredos, notificações |
| `src/ui/` | Tema, peças do redesign, molduras (`Screen`, `Sheet`, `Confirm`), componentes, textos (`t`, `tp`) |
| `src/screens/` | As telas |
| `strings/` | Os textos que só o Android tem (`android-strings.json` e um arquivo por parte do app em `parts/`); o resto vem do catálogo do iPhone |
| `modules/tucano-pin/` | Módulo nativo (Kotlin): o certificado fixado do computador de casa no OkHttp do RN, o cookie da página do servidor, o WebView que aceita o certificado fixado |
| `plugins/` | O manifesto: rede, backup, permissões, consultas |

`android/` e `ios/` aqui dentro são gerados pelo `npx expo prebuild` e ficam fora do Git.

## Notificações

Para receber notificações com o app fechado, coloque em `google-services.json` (nesta pasta, fora
do Git) a configuração do cliente Firebase de `sh.tucano.android`, antes do prebuild. Ela precisa
estar também na máquina de build. A chave da conta de serviço fica só no Worker de tucano.sh. Sem
o arquivo, os avisos são apenas locais.

O app usa o token nativo do Firebase e o relay de tucano.sh. Para testar: autorize as notificações,
pareie um servidor, deixe o app em segundo plano, mande uma mensagem e toque no aviso.

## Ícones

A fonte Material Icons Round (`assets/fonts/`). Um ícone novo entra em `rounded`
(`src/ui/Design.tsx`) e em `src/generated/icons.ts` (o código dele está em
`assets/fonts/MaterialIconsRound.codepoints`).

### Launcher artwork

Expo prebuild generates 729 launcher variants from 81 foreground vectors and nine backgrounds. The three digits after `Tuca` are stable style, background and beak indices. Keep their order consistent with the iPhone catalog. Regenerate the native project after changing these resources. A change to the list of aliases requires a native rebuild.

In the studio, the holiday switch only takes effect after tapping Apply. On resume, Android substitutes the style during December and January 1–6 (party on New Year's Eve and New Year's Day, crown on January 6), June 12 (heart) and October 31 (wizard). The original colors remain. The chosen style returns outside these dates. Applying a preset or the original turns off seasonal changes. No scheduler or background service is required.
