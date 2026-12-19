# Tucano para iOS

O Tucano no iPhone, nativo: fala direto com um Tucano rodando num servidor (o modo servidor,
`../../docs/server.md`, ou um Tucano Pro), pelo mesmo protocolo da tela dele.

## Rodar

```bash
xcodegen generate
open Tucano.xcodeproj        # ou, no simulador:
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcodebuild -project Tucano.xcodeproj \
  -scheme Tucano -destination 'platform=iOS Simulator,name=iPhone 17 Pro' build
```

Pareamento: o link `tucano://connect?url=…&token=…` (`deploy/tucano-ctl pair <nome>`), por QR code,
colado, ou aberto pelo sistema. O link de acesso do navegador (`https://…/?token=…`) também serve.

## Como é por dentro

| | |
|---|---|
| `Core/` (`TucanoCore`) | O que não depende de tela, testado no Mac com `swift test`: o pareamento, por onde a página do servidor pode navegar, os modelos, o fluxo `/events` e as chamadas `/rpc` (`Link`), o Markdown em blocos |
| `Tucano/Store.swift` | Um servidor ao vivo: o `snapshot` quando a linha abre, mantido pelos eventos; todas as ações |
| `Tucano/Today.swift`, `Chat.swift`, `Screens.swift`, `WikiScreens.swift`, `Root.swift` | As quatro abas Hoje, Conversas, Time e Você, além das telas da wiki |
| `Tucano/AgentEditor.swift`, `RoutineEditor.swift`, `Channels.swift`, `ConnectorScreens.swift`, `SkillScreens.swift`, `SettingsScreen.swift`, `WikiReview.swift` | Criar e mudar: agentes (do zero ou pelo cartão da Tuca), rotinas, canais, conectores, skills, configurações, as mudanças pendentes da wiki e editar páginas |
| `Tucano/Avatars.swift`, `Resources/avatar.js`, `Resources/avatars.json` | Os personagens desenhados (open-bot-avatar, MIT): parados viram imagem em cache, vivos são uma página WebKit transparente |
| `Tucano/WebView.swift` | "Tucano completo": a tela do servidor, sem nenhuma ponte do app, presa no servidor |
| `Tucano/Servers.swift` | Os servidores pareados; cada token no Keychain, só deste aparelho |

Testes contra um servidor de verdade: `TUCANO_TEST_LINK=<link de pareamento> swift test` (lê);
com `TUCANO_TEST_SEND=<nome de um agente>` também manda uma mensagem e acompanha a resposta;
com `TUCANO_TEST_MANAGE=1` cria e apaga um canal, uma rotina e uma skill de teste;
com `TUCANO_TEST_MORE=1` lê uso, wiki (revisão, fontes, modelo, histórico), arquivos dos agentes e envia um arquivo pequeno.
Com `TUCANO_TEST_INVITE=<link de convite>`, o teste consome o convite e cria uma pessoa no servidor.
Use um servidor de teste separado para essas operações.

## Só em desenvolvimento

Builds Debug leem, ao abrir, `TUCANO_PAIR` (pareia sem confirmar), `TUCANO_TAB`, `TUCANO_CHAT`,
`TUCANO_AGENT`, `TUCANO_WIKI`, `TUCANO_ROUTE`, `TUCANO_EDIT` e `TUCANO_THEME` (abrem uma tela),
`TUCANO_PROBLEM` (mostra um erro) e `TUCANO_NOTIFY` (toca numa notificação de uma conversa), pra
olhar cada tela no simulador. Nada disso existe num build de Release.

`scripts/uitest.sh` toca pelo app no simulador (`UITests/`): abrir e voltar de conversas, threads,
as abas, rascunhos, o editor, links, inglês, erros sobre as folhas, notificações. Precisa do
simulador já pareado com um Tucano de teste que tenha os canais #tucano e #conteudo e as agentes
Vera e Lia; não envia nem muda nada nele. O teste do microfone precisa do microfone do Mac
(`TUCANO_TEST_MIC=1`).

## Mensagens e notificações

- Cada conversa e thread guarda seu texto no aparelho. Fotos e arquivos ficam na memória enquanto o app mantém a conexão com aquele Tucano aberta. Fechar o app pode descartar esses anexos.
- Durante o envio, o campo fica bloqueado até a confirmação ou o aviso de erro. Em caso de erro, dá para tentar de novo.
- No iPhone, as notificações com o app fechado usam o relay de tucano.sh e o serviço da Apple. Em **Você → Este iPhone → Notificações**, confira a permissão e use **Renovar registro**. Para testar a entrega de ponta a ponta, use um iPhone físico.
- No Android, o relay envia pelo Firebase Cloud Messaging. Veja [Android](../android/README.md#notificações).

## Ainda não

- O grafo da wiki.
- O login do Claude e do Codex em si: o app mostra o comando, que roda no terminal do servidor.
- Coisas só do Mac (pastas emprestadas, apps do Mac, abrir no Finder) e a voz do desktop (o app usa o ditado do iPhone).

## Idiomas

O app fala português e inglês e segue o idioma do iPhone; a pessoa troca em Ajustes › Tucano ›
Idioma (o app leva até lá por Você › Idioma do app). Num iPhone em outra língua, vale o inglês.
O texto no código é o português e é a chave do `Tucano/Localizable.xcstrings`; o inglês é a
tradução. Os textos das permissões ficam em `Tucano/InfoPlist.xcstrings`.

- Literais dados direto a `Text`, `Button`, `Label`, `TextField`, `.navigationTitle` etc. já
  entram no catálogo. Um texto que passa como `String` (o que uma função devolve, um `??`
  dentro de uma interpolação, um parâmetro `String` de uma view nossa) vai em
  `String(localized: "…")`.
- Depois de mudar textos, `scripts/strings/sync.sh` atualiza o catálogo e lista o que ainda não
  tem inglês (abrir o catálogo no Xcode também serve).

## Na App Store

Pra subir um build pro TestFlight (o app já criado na App Store Connect, e `CFBundleVersion` em
`project.yml` um a mais que o último):

```bash
scripts/store/upload.sh
```


### Ícones personalizados

O XcodeGen executa `scripts/launcher-icons.swift` no macOS antes de gerar o projeto. Ele compõe os SVGs locais em 729 conjuntos de ícones opacos de 1024 × 1024. Os PNGs gerados ficam fora do Git. Rode `xcodegen generate` ao alterar os desenhos ou as cores. O identificador estável `TucaXYZ` usa, nessa ordem, os índices de estilo, fundo e bico (0 a 8). Preserve a ordem ao atualizar o catálogo para manter os ícones já escolhidos.

No iPhone a troca depende de uma ação explícita e de `supportsAlternateIcons`. Para testar, selecione uma combinação no estúdio, aplique, confira na tela inicial, reabra e restaure o original. Confira também se exportar o PNG deixa o ícone instalado intacto.
