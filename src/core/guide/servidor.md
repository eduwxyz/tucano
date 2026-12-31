# Tucano num servidor
> Rodar o Tucano num servidor seu (VPS ou máquina em casa) e usar pelo navegador: instalar, acessar, manter rodando e o que muda.

No servidor, as rotinas continuam rodando quando o seu computador dorme, e você usa o Tucano pelo navegador, em qualquer computador ou celular. Nada passa por um serviço do Tucano: o servidor é seu. É o mesmo que roda nos servidores do Tucano Pro.

## O que precisa
- Linux (x64 ou ARM64), com 2 GB de RAM ou mais, e Node.js 24 ou mais novo.
- Pelo menos um harness instalado e com login feito **no servidor**, com o usuário que roda o Tucano (por SSH).
- Opcional: Docker Engine (computadores Linux dos agentes) e Chromium ou Chrome (navegador dos agentes).

## Instalar
Com Docker: a imagem `ghcr.io/eduwxyz/tucano` já vem com os harnesses e o Chromium. `docker run -d --name tucano -p 127.0.0.1:7337:7337 -v tucano:/home/tucano ghcr.io/eduwxyz/tucano:latest`, e o link pra entrar sai de `docker exec tucano node out/main/server.js link`. Tudo fica no volume `tucano`. O passo a passo está em `docs/server.md`.

Sem Docker, como o usuário que vai rodar o Tucano (não root): clonar o repositório, `npm ci`, `npm run build` e `npm run server`. Ele mostra o endereço com um token (`http://127.0.0.1:7337/?token=…`). Abra esse link uma vez: o token entra no navegador e um cookie mantém. Pra deslogar todos os navegadores, apague o arquivo `server-token` na pasta de dados e reinicie.

## Acessar
Por padrão só escuta no próprio servidor, porque o token dá controle dos agentes. Jeitos de chegar:
- Túnel SSH (`ssh -L 7337:127.0.0.1:7337 …`), o mais simples.
- Tailscale ou outra rede privada, com `TUCANO_HOST` no endereço dela.
- Um proxy reverso com HTTPS (Caddy, nginx) num domínio seu.

Nunca exponha a porta 7337 num endereço público sem HTTPS.

Para rodar vários workspaces no mesmo servidor, suba um container por workspace atrás do proxy, com um subdomínio para cada um (prefixos de caminho como `/a/` não funcionam). Veja *Several workspaces on one server* em `docs/server.md`.

## Manter rodando
Como serviço do systemd com seu usuário. Pra atualizar: `git pull && npm ci && npm run build` e reiniciar. Não há atualização automática.

Variáveis: `TUCANO_DATA` (pasta de dados, padrão `~/.tucano-server`), `TUCANO_HOST`, `TUCANO_PORT` (7337) e `TUCANO_TOKEN`. Com proxy de saída, use `HTTPS_PROXY` (e `NO_PROXY`). O Tucano confia nos certificados raiz do sistema além dos do Node.

## O que muda em relação ao app
- Notificações: no **app do computador** conectado (**Configurações › Servidores**), enquanto estiver aberto, e no iPhone. No navegador, só por HTTPS (proxy ou `tailscale serve`): em `http://` no Tailscale ou rede local não aparecem. O Telegram (**Configurações › Celular**) avisa sempre. **Configurações › Geral › Notificações** › **Mandar uma** testa.
- Conector com OAuth: a autorização abre no seu navegador; ao terminar, você cola o endereço em que a página parou.
- Pastas e **Linux isolado** usam o servidor (o do Pro não tem Docker).
- A wiki pode usar o seu cofre do Obsidian guardado num repositório git: **Ajustes da wiki** › **Sincronizar com git**. Veja **wiki-git**.
- Apps do computador não existem no servidor (sem tela). Para os agentes usarem o seu computador (terminal, pastas, navegador e apps), ligue no app **Configurações › Servidores** › **Deixar este servidor usar este computador**. Vale só quando trabalham pra você, com as aprovações do servidor.
- Um Tucano por pasta de dados: não rode o app e o servidor na mesma pasta ao mesmo tempo.
- Um servidor é um workspace só (o da pasta de dados).
