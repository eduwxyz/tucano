# Agentes
> Criar um agente, instruções, modelo, limites, ferramentas e acesso, memória, aparência e arquivar.

## Criar
- Com o Tuca: o **+** ao lado de **Agentes** na barra lateral abre o Tuca. Conte a tarefa e ele monta o agente.
- À mão: **Novo agente (formulário)** no ⌘K (Ctrl+K). Preencha e **Criar agente**.

## O que o Tuca faz na hora
O que o Tuca cria ou muda no app (agentes, times, canais, rotinas, skills, o @, arquivar) entra quando ele termina de responder. O card vira um recibo com **Desfazer** (por 24 horas): apaga o que foi criado e volta o que mudou. Se o agente já trabalhou, alguém mexeu depois ou o canal tem conversa, ele diz por que não desfaz.
- Conectores e limite do mês ficam num card à parte: só valem quando você clica **Aplicar**.
- Membro de um time: agentes esperam um admin.
- Desligar: **Configurações › Regras do time** › **Aplicar na hora o que ele propõe**. Desligado, tudo espera **Aplicar** (ou **Criar**).

## A página do agente
Clique no agente na barra lateral (ou **Ver perfil** na conversa). Abre uma janela com uma linha pra cada coisa; muda na hora, sem salvar. No topo: nome, **Papel** (ajuda a decidir quem responde nos canais) e @handle (2 a 32 letras minúsculas, números, - ou _). Clicar no rosto muda a cor, o rosto ou põe uma imagem.

**Como trabalha.** Em **Modelo**, **Até onde vai sozinho** e **Limite mensal**, a linha diz se ele **Segue o time** ou se a escolha é só dele. **Seguir o time** volta à regra geral, que fica em **Configurações › Regras do time** e, o modelo, em **Modelos de IA**.
- **O que pede antes**: o cuidado depois de ler algo de fora, o que já está liberado e as regras por ação (veja **autonomia**).
- **Esforço, conta e reserva**: **Esforço de raciocínio**, **Conta**, **Modelo reserva**, **Máx. rotinas ligadas** (10 por padrão) e **Uma resposta por vez**.

**O que usa**
- **Computador**: onde ele roda comandos, as pastas emprestadas e os apps do Mac (veja **computadores**).
- **Conectores**: um nível por conector, **Sem acesso**, **Ler** ou **Ler e escrever**. O que fica de fora nem aparece pro modelo.
- **Web e navegador**: a pesquisa na web e um Chrome só dele, com logins separados dos seus. Num time, um perfil por pessoa e o do time (veja **time**).

**O que sabe**
- **Instruções**: escreva como pra um colega novo: o que fazer, o que evitar, quando perguntar. O **Contexto** já entra em toda conversa; aqui vai só o que é deste agente.
- **Skills** e **Memórias**: como ele guarda memórias sobre você e o acesso à wiki.

**Onde participa**: **Canais** (e **Entra sozinho quando algo é da área dele**) e **Rotinas**. Fora desses canais, responde quando chamado com @handle.

## Arquivar
No fim da página dele, **Arquivar** (ou no menu dele na barra lateral). Ele sai da barra lateral, para de responder e as rotinas desligam. Histórico e recibos ficam. Pra voltar: **Arquivados**, no fim da lista de agentes, **Reativar** (as rotinas você liga de novo em Rotinas).

## Quando dá errado
- Não responde: veja se o motor dele está **Pronto** em **Configurações › Modelos de IA** e se não bateu o limite do mês.
- Num canal, não é escolhido: confira se ele está no canal (**Adicionar ou remover agentes…**) e se o **Papel** descreve o que faz; ou chame com @.
