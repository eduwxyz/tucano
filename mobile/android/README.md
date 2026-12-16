# Tucano para Android

O mesmo app do iPhone, nativo no Android (Kotlin + Jetpack Compose): fala direto com um Tucano
rodando num servidor ou no computador de casa, pelo mesmo protocolo. Mesmas telas, mesmos textos,
mesmo jeito de usar; cada arquivo daqui tem o seu par em `../ios/Tucano/` ou `../ios/Core/`.

## Rodar

```bash
export JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home
./gradlew :core:test              # o core, no Mac, sem emulador
./gradlew :app:installDebug       # no emulador ou num Android conectado
./gradlew :app:connectedDebugAndroidTest   # os testes que tocam pelo app (precisa de um Tucano de teste pareado)
python3 scripts/strings.py        # o que ainda não tem inglês
```

O SDK fica em `/opt/homebrew/share/android-commandlinetools` (`local.properties`). Um emulador:
`$ANDROID_HOME/emulator/emulator -avd tucano -no-window`.

## Como é por dentro

| | |
|---|---|
| `core/` (`sh.tucano.core`) | O `Core/` do iPhone em Kotlin: o `Link` (eventos em `/events`, chamadas em `/rpc`), os modelos, o pareamento, o `Pin` do computador de casa, o Markdown em blocos |
| `app/.../app/Store.kt` | Um servidor ao vivo (o `Store.swift`): o snapshot, os eventos, todas as ações. Estado do Compose (`mutableStateOf`): a tela que lê, redesenha sozinha |
| `app/.../app/Root.kt` | As quatro abas (Hoje, Conversas, Time, Você), cada uma com a sua pilha de telas, a barra de abas, os avisos |
| `app/.../ui/` | O tema (`Theme`, as cores do iPhone), as peças do redesign (`Design.kt`), as molduras (`Scaffolds.kt`: `Screen`, `Sheet`, `Confirm`), os componentes (`AgentFace`, `MarkdownView`…) |
| `app/.../screens/` | As telas, um arquivo por arquivo do iPhone (`Chat.swift` → `screens/Chat.kt`) |

## Do iPhone pro Android

- **Textos:** o texto no código é o português e é a chave do catálogo do iPhone
  (`../ios/Tucano/Localizable.xcstrings`, ligado aos assets): `t("Conversas")`, com os marcadores do
  Swift (`t("há %lld min", n)`, `t("Conversar com %@", nome)`), `tp("%lld respostas", n)` pro plural.
  O que só o Android diz vai em `app/src/main/assets/android-strings.json`. `scripts/strings.py`
  diz o que falta.
- **Cores e letras:** sempre `Theme.*` (nunca uma cor solta) e `display(…)`/`body(…)`.
- **Ícones:** os SF Symbols viram os ícones arredondados do Material (`Icons.Chat`, `Icons.Add`…, o
  `Icons` de `ui/Design.kt`).
- **Telas:** uma tela empurrada é um `Screen(title, onBack)`; um `.sheet` é um `Sheet(...)`; um
  `.alert`/`.confirmationDialog` é um `Confirm(...)`/`Notice(...)`. Abrir outra tela de qualquer
  lugar: `store.go(Route.Chat(id))`, como no iPhone. Voltar: `LocalNav.current.back()`.
- **Erros:** `store.problem = "…"` mostra o aviso vermelho por cima de tudo.

## Notificações

Antes de compilar para distribuição, coloque em `app/google-services.json` a configuração
do cliente Firebase de `sh.tucano.android`. O arquivo fica fora do Git e precisa estar presente
também na máquina de build. A chave da conta de serviço fica só no Worker de tucano.sh.

Autorize as notificações no app e pareie um servidor. Com o app em segundo plano, envie uma
mensagem de teste para o aparelho e toque no aviso para conferir a conversa. O relay usa o
Firebase Cloud Messaging. Sem o arquivo de configuração ou na variante `probe`, os avisos
são apenas locais.
