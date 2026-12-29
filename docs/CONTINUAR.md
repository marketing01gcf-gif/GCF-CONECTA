# Como continuar o projeto (passagem de máquina)

Para: quem for retomar o GCF Conecta em outro computador, sem a conversa anterior com o Claude Code. Leia junto com o [`CLAUDE.md`](../CLAUDE.md) da raiz, que tem as regras.

Atualizado em 18/12/2026 (críticos da auditoria corrigidos, D345–D357; "Documentos por tributação" na Gestão, D358; GitHub; lote do T.I. de 18/12 quase concluído, falta a rodada final do item 2: leia a seção 0 primeiro). Antes: "Meus envios" do cliente por situação, D344; celular do Fiscal, D341–D343; Análise de documentos redesenhada, D340; cartões da Gestão que abrem o Painel, D339; auditoria de integração concluída). Antes: celular da gestora (D336–D338); login em duas colunas, dia do calendário num cartão e menu da gestora sem o Painel (D333–D335); tema claro em azul clarinho (D332); filtro "Não lidas pelo cliente" (D331); testes com data fixa (D330); visual azul (D326–D329).

---

## 0. Ponto de parada (29/12/2026)

**Parada de 29/12, às 17h30. Em 30/12 o trabalho continua no PC do parceiro:** ler antes "Para continuar em outro PC", logo abaixo.

**Já na `main` (T.I., 29/12, pull requests 14 a 18):** a regra do git, a janela única (D549), a ordem das empresas (D550) e os oito ramos seguintes: "Sair" (D551), item 23 (D552), item 17 (D553), item 15 (D554), item 16 (D555), aviso ao Supervisor (D556), menu do Administrador (D607) e justificativas prontas (item 13, D557). As frases da D557, menos as do pedido do cliente em aberto, são sugestão: o T.I. revisa; mudar uma frase é mexer só em `shared/motivos.ts`. A D553 tem migration, só de dados (`npx prisma migrate deploy`). **Avisar o parceiro:** a `main` andou, a D553 tem migration e a D551 mexe no login.

**Ramo de 29/12, à tarde: `fiscal/botoes-de-publicar`**, a partir da `main`, sem migration. Só telas da equipe; servidor e telas do cliente não mudaram.
- **Itens 19 e 20 (D558): pronto.** Um botão só para publicar em cada rotina; a revisão de valor e vencimento abre por dentro dele.
- **Aba Documentos (D559): pronto.** "X de Y publicados", no lugar de "faltam N".
- **Testes:** tipos, contraste e 701 testes do servidor sem falha; no navegador, os 17 roteiros ligados aos botões de publicar, 86 cenários, todos passaram. Prints novos: 620 e 621. Numa rodada, com o PC carregado, `tiposPorMes.test.ts` falhou uma vez na limpeza do banco de teste ("FOREIGN KEY constraint failed", em `limparBanco`); não se repetiu em três rodadas do arquivo nem na bateria seguinte do servidor. Se voltar, olhar `server/tests/helpers.ts`.
- **Na `main`** (pull request 19). **Falta** o teste manual do T.I.

**Plano de 30/12, na ordem do T.I.**
1. **Bateria completa do navegador** (`npm run e2e`), com tudo o que está na `main`. Não rodou desde a D557. Falha conhecida: o 64, linha 51, que é do parceiro.
2. **Terminar o que faltou de 29/12:** nada ficou pela metade. Falta o teste manual da D558 e da D559, com a empresa 64 em 12/2026: (a) Fiscal, aba Documentos, em CSLL, "Anexar outro documento", tipo "Outro documento", "Guardar até a guia sair"; (b) Supervisor, na mesma aba, um botão só, "Publicar o documento pronto", que abre a revisão (cancelar); (c) guardar mais um: o botão vira "Publicar os 2 prontos" e abre a lista, com "Revisar" em cada um; (d) a aba diz "X de Y publicados", e guardar não aumenta o X.
3. **Item rápido: esconder o MEI** (T.I., 29/12: o GCF não atende MEI). Tirar a opção do cadastro de empresa, dos filtros de tributação e dos Tipos de entrega, e recusar na importação, sem apagar nada do banco.
   - **Onde aparece:** cadastro e filtros em `Empresas.tsx`; filtros em `FilaDocumentos.tsx`, `Painel.tsx`, `Competencias.tsx` e `ConfigRotinas.tsx` (todos em `web/src/pages/interno/`).
   - **Caminho sugerido:** uma lista só para as telas em `shared/dominio.ts`, sem o MEI (por exemplo, `REGIMES_ATENDIDOS`). **Não tirar o MEI de `REGIMES`:** o servidor, os nomes, a linha do tempo e os tipos "para todas as tributações" (`ehTipoGeral`) usam a lista inteira. Se um dia houver empresa MEI, a edição dela continua mostrando a tributação atual.
   - **Roteiros que citam o MEI:** 14, 23, 35, 65, 69 e 71.
   - **Tipos de entrega: sim** (T.I., 29/12). Esconder a "DAS-MEI" da lista e a caixa "MEI" (`TiposEntrega.tsx`: o filtro e a janela de editar). Cuidado: salvar um tipo não pode tirar dele o MEI que já está gravado, senão "Guia" e "Outro documento" deixam de valer para todas as tributações.
   - **Importação: sim** (T.I., 29/12). A planilha recusa MEI, com aviso na linha, e as outras linhas seguem. Em `server/src/modules/empresas/importacao.service.ts`: a conferência da linha, a mensagem "Regime inválido" e o texto do modelo, que hoje citam o MEI. Ajustar `server/tests/importacao.test.ts`. Precisa estar pronto antes da importação do dia 05.
4. **Os 7 pontos do Supervisor** (2 a 8 da lista abaixo). O T.I. decide item por item antes de programar.
5. **Se der tempo:** o **14** (pedido único do mesmo documento, só a parte da equipe) e as **duas datas** (0b da "Fila do Fiscal"). No 14 e nas duas datas, dizer ao T.I. o que mudaria na tela do cliente.
6. **À tarde:** preparar o sistema para **vários setores** e começar o **2º setor**. Precisa antes: o levantamento do setor (rotinas, prazos, documentos, quem trabalha). Hoje o sistema não separa por setor: as rotinas e as carteiras são só do Fiscal. Mostrar a proposta ao T.I. antes de mexer no banco; migration só aditiva, e uma pessoa por vez.

Do dia 30, pelo cronograma, também a demonstração interna com API. Seguem para depois: a revisão do Gestor, o teste completo de envio e download por perfil e, no fim do Fiscal, o 11 (calendário e "Agrupar por grupo").

**Para continuar em outro PC**
1. **Usar uma pasta nova**, com uma cópia nova do GitHub (`git clone`). Não trabalhar na pasta do parceiro nem trocar o banco dele: pode haver trabalho dele ainda não enviado. O portal de uma pasta e o da outra usam as mesmas portas (3000 e 5173): fechar um antes de abrir o outro.
2. **Levar do PC antigo, por pen drive**, com o portal fechado: `prisma/dev.db`, a pasta `storage/` (os arquivos enviados; sem ela os documentos aparecem na lista mas não abrem) e o `.env`. Têm dado real de cliente ou segredo: nunca por e-mail, nuvem ou GitHub. O arquivo com os acessos de teste fica em `backups-empresas-reais/`, também fora do git.
3. **Na pasta nova:** `npm ci`, `npx prisma generate`, `npx prisma migrate deploy` e `npm run dev`.
4. **Git:** nome "Equipe GCF" e o e-mail anônimo, só nesta pasta: `git config user.name "Equipe GCF"` e `git config user.email autor@gcf.local`. Conferir com `git log --format=%ae origin/main..HEAD` antes de enviar.
5. **O que não vai junto:** a conversa e a memória do Claude Code. O que vale está no `CLAUDE.md`, em `DECISOES.md` e aqui. Ao voltar, levar de volta o `dev.db` e a `storage/`, se mudaram.

**MEI (levantado em 29/12, só leitura):** nenhuma empresa importada está como MEI, e o GCF não atende MEI (T.I., 29/12). A regra fica no sistema, sem uso: a rotina é a do DAS do Simples, o cliente recebe só a "DAS-MEI", e a linha do tempo tem 3 passos. Se um dia for usado, rever os pedidos ao cliente: o MEI herdaria os do Simples (extratos bancários, obrigatório, e relatório de faturamento, opcional).

**Testes da D607 (29/12):** tipos, contraste e 699 testes do servidor sem falha. Na bateria completa do navegador, 480 de 482 cenários passaram. O 48 esperava a barra antiga do Administrador: corrigido. O 64 falha também na `main` e é do parceiro. Prints novos: 611 a 615.

**Testes da D557 (29/12):** tipos, contraste, 701 testes do servidor e pacote de publicação sem falha. No navegador rodaram os 21 roteiros que passam por uma janela com motivo ou pelo menu do Administrador, e todos passaram; três só na repetição (o 91 escrevia no campo antigo e foi corrigido; o 03 e o 13 dependem do 01, que tinha rodado em outra cópia). A bateria completa não foi repetida depois deste item. Prints novos: 616 a 619.

**No `dev.db` deste PC (29/12, backup em `backups-antes-parcelamento-29-12/`):** a migration do item 17 foi aplicada, e a empresa 34 ganhou o Parcelamento PGFN, com a rotina de 12/2026 aberta sem o DAS, para a linha do tempo mostrar um passo só. O DAS dela em 12/2026 é criado quando a competência for aberta de novo; aí voltam todos os passos.

**Testes de 29/12, com os oito ramos juntos:** tipos, contraste, 694 testes do servidor e pacote de publicação sem falha. Na bateria completa do navegador, 472 de 478 cenários passaram de primeira. Três roteiros esperavam os nomes antigos das guias ou a conta errada (14, 92 e 99): corrigidos, passaram na repetição. O 64 falha também na `main` e é do parceiro. Prints novos: 606 a 610.

**Para ver com o T.I. no teste do Parcelamento:** o passo dos arquivos confere o CNPJ e o mês da guia (D503), e guia de outro mês nunca passa (D541). A guia de uma parcela pode trazer o mês do pagamento, e não o da competência. Se acontecer com uma guia de verdade, a proposta é conferir só o CNPJ no parcelamento, como já é com o termo e o extrato (D411).

**Item 15, o que mudaria na tela do cliente (é do parceiro; não foi feito):** a rotina já conta só os obrigatórios. O aviso do Início ("Você tem 3 documentos para enviar") junta obrigatórios e opcionais; passaria a dizer "Você tem 2 documentos para enviar (e 1 opcional)".

**Para a demonstração com API do dia 30:** o `dev.db` deste PC é mais antigo que alguns padrões de nome de arquivo (extrato e termo do parcelamento, declaração do Simples, e guias de PIS/Cofins, IRPJ, CSLL, CBS e IBS): a importação automática pelo nome não os reconhece aqui. O banco novo, do dia 05, já nasce com todos.

**O que falta no Supervisor (levantado em 29/12, só leitura do código; o T.I. decide item por item):**

1. **Empresa sem fiscal:** feito (D556). Os lembretes diários de prazo e de atraso continuam só para o fiscal.
2. **Fiscal ausente** (férias, atestado): só trocando as empresas de fiscal na Distribuição, e depois voltando. Não há substituto por período.
3. **Conta do fiscal:** ele adiciona, mas não redefine a senha nem bloqueia (D603). Hoje é só o Administrador.
4. **Dividir um grupo entre fiscais:** só o Administrador (D533).
5. **Pedido de acesso de cliente:** aprovar e revogar continua só com o Administrador (T.I., 29/12).
6. **Gestão:** pedidos de nova guia, pagamentos a conferir e comprovantes atrasados não mostram o número da empresa.
7. **Teste manual completo** com a conta dele, como o do Fiscal.
8. **Mudar as etapas de cada tipo de rotina por uma tela** (ideia do T.I. de 21/12): hoje a regra é fixa (D555).

> **GitHub desde 18/12/2026**
> - O repositório oficial é `marketing01gcf-gif/GCF-CONECTA`, **público**. A equipe trabalha nele: veja `docs/DIVISAO.md` e a seção "GitHub" do `CLAUDE.md`.
> - Os códigos dos commits mudaram no envio, e os documentos já trazem os novos. Quem tem a cópia antiga deve baixar o projeto de novo do GitHub, sem juntar as duas.

**Lote do T.I. de 22/12/2026 (à tarde), um item por vez, cada um com o "ok" dele antes do próximo.** Item 0 (dado real no git): conferido, não há. **Item 1 (envio de documentos, D527 e D528): pronto no ramo `comum/envio-de-documentos`, com o "ok" do T.I. no teste manual; segue pelo pull request 1, e quem junta é o parceiro.** A D528 (guia vencida com justificativa e "Pedir documento ao cliente" na janela da empresa) entrou depois desse teste. **Item 2 (base de trabalho): feito só no `prisma/dev.db` do computador do T.I.**, sem nada no git: exemplos apagados, empresas do escritório importadas com todas as rotinas desligadas (`RotinaEmpresa.ativa = false`; "Trazer rotinas da tributação", na ficha, religa) e 7 contas de teste. As telas do `npm run dev` de lá mostram dado real: não tirar print. **Item 3 (Fiscal sem Conferência, D529; Análise por empresa, D530; `npm run dev:rede` para o celular, D531): pronto, com o "ok" do T.I. em 23/12, no ramo `fiscal/analise-por-empresa` do GitHub, em cima do ramo do item 1.** **Aba "Pedir ao cliente" (D532): ramo `fiscal/pedir-ao-cliente`, em cima do item 3. Item 4 (Supervisor distribui e perde Importar e Tipos de entrega, D533): ramo `gestao/supervisor-distribui`, em cima dela. Os dois com o "ok" do T.I. em 23/12 e no GitHub.** Os ramos se empilham: juntar na ordem 1, 3, D532, 4, D534. Item 5 (teste final guiado): `docs/TESTE_MANUAL.md`, no ramo `comum/roteiro-de-teste-manual`, no GitHub. A e2e completa fica para o fim do lote.

**Teste do T.I. no celular (23/12/2026): envio e recebimento de documentos ok nos dois sentidos.** Os 2 problemas que ele achou em Notificações estão corrigidos no ramo `cliente/notificacoes-no-celular` (D534), feito em cima do ramo do item 4, com o "ok" dele e no GitHub. Mexe em telas do Dev 1 (Notificações, rotina, Meus envios, aviso do Início), só na quebra do texto e na posição do botão: avisar.

**Ordem do T.I. de 23/12/2026: fechar um perfil por vez** (Fiscal, Supervisor do fiscal, Gestor, Administrador). Agora é o Fiscal: a tabela com as telas, as pendências e os botões repetidos foi aprovada pelo T.I. em 23/12 (lista abaixo). Um item por vez, com teste manual dele em cada um; no fim, um teste completo só do Fiscal, do pedido de documento até a guia confirmada pelo cliente. A linha do tempo da empresa e as telas do cliente são do Dev 1: só o necessário, e avisar.

**Fila do Fiscal, na ordem aprovada pelo T.I. em 23/12/2026.** (0a) Tirar "Guardar para publicar depois": **pronto, D542, na `main`.** **Entraram antes do resto (pedido de 23/12, à tarde):** (B) no cliente, "Informar pagamento" virou "Enviar comprovante", um botão só: **pronto, D543, ramo `cliente/enviar-comprovante`, na `main`; mexe em tela do Dev 1, avisar.** (A) aba "Rotina" na janela da empresa, enxuta para o Fiscal, e uma linha do tempo só, com a de 10 passos como base (resolve o 12, o 18, o 22, o 25 e o 26 desta lista): **aprovada pelo T.I. e pronta em 28/12, D544 a D546, na `main`; mexe na linha do tempo do Dev 1, avisar.** **A ordem do que falta mudou em 28/12: ver o cronograma, abaixo.** (0b) Duas datas: o cliente vê só "Vence em" com a data da guia; a equipe vê "guia vence 24/12 · prazo legal 21/12"; sem guia, o prazo da rotina. Depois: (19 e 20) um "Anexar" por documento, um "Anexar outro documento" e um botão só para publicar o que está pronto; (21) pagamento só com "Dar baixa" e "Recusar"; (16) etapas por tipo: ISS sem "Verificar DIFAL", Parcelamento só com a etapa 5; (17) "Guia ISS (DAM)", "Guia DIFAL (DARE)", "DAS-MEI" e o tipo no aviso do sino, sem mexer no e-mail; (13) justificativas prontas; (15) "Faltam N obrigatórios (e N opcionais)"; (23) "Pedir documento" vira "Pedir ao cliente"; (14) pedido único do mesmo documento. Nos itens 15 e 14, fazer só a parte da equipe e avisar o T.I. do que mudaria na tela do cliente. **No fim do Fiscal (11):** calendário e "Agrupar por grupo"; o T.I. explica o que quer quando chegar lá.

**Cronograma até o lançamento, em 08/01/2027 (definido pelo T.I. em 28/12/2026).** A prioridade é a data: detalhe visual pequeno vai para a lista de baixo e fica para o dia 07.

| Dia | Entrega | Precisa antes |
|---|---|---|
| 28/12 | Núcleo de tarefas por setor. Aba Rotina: teste do T.I.; depois do ok dele, os itens do Fiscal, um por vez, e a lista do que falta no Supervisor | Setor de hoje: só o Fiscal (T.I., 28/12). Os outros entram a partir do dia 30, depois do levantamento; hoje o sistema não separa por setor |
| 29/12 | Núcleo de arquivos (envio e download). Revisão do Gestor e do Administrador e teste completo de envio e download por perfil | — |
| 30/12 | Demonstração interna com API. Começam os outros setores | O levantamento dos outros setores, e o T.I. dizer qual API vai ser mostrada |
| 04/01 | Tela do cliente e aviso por e-mail e WhatsApp | WhatsApp não existe no sistema: conta e número aprovados no provedor, e textos aprovados. E-mail: conta de envio; o texto é de outra pessoa |
| 05/01 | Webapp no ar e importação dos clientes | Hospedagem, domínio e https; a lista dos clientes que vão entrar. **A planilha de importação precisa de uma coluna de parcelamentos** (os tipos que a empresa tem), para não marcar empresa por empresa (T.I., 29/12): hoje ela não traz. A instalação como aplicativo é do Dev 1 |
| 06/01 | Carga, isolamento e backup | Portal no ar |
| 07/01 | Ajustes dos testes e a lista de detalhes visuais | — |
| 08/01 | Lançamento e treinamento | — |

**Itens do Fiscal para 28/12, na ordem nova do T.I., depois do ok dele na aba Rotina:** 21, 16, 17, 13, 15, 23, 19 e 20, e 14 (o que é cada número está na "Fila do Fiscal", acima). As **duas datas** (0b) ficam para depois do 14 (T.I., 28/12). O calendário e o "Agrupar por grupo" (11) e o teste completo do Fiscal continuam para o fim. Em cada item, rodar só os testes ligados a ele; a bateria completa do navegador roda uma vez, no fim do dia.

**Item 21 (pagamento só com "Dar baixa" e "Recusar"): pronto, D548, com o ok do T.I. em 28/12.** Ele testou recusar com motivo, o reenvio do cliente e a baixa do Fiscal. Testes: 51 do servidor e 42 cenários do navegador ligados ao pagamento.

**Detalhes visuais para 07/01** (não atrapalham o uso; todos de telas da equipe, nenhum da área do cliente até 28/12; os dois da página completa saíram com ela, D549):
1. Celular do Fiscal: o botão "Publicar para o cliente" quebra em duas linhas na janela de anexar.
2. Aba Rotina no celular: "Recado ao cliente e observação interna" ocupa duas linhas; dá para encurtar.
3. Ficha da empresa no celular (360 px): o título "Preferência de recebimento" quebra em quatro linhas.

**Teste do T.I. em 28/12, na empresa 64 (11/2026):** ok nas 4 abas, na aba Rotina, na linha do tempo sem "Desfazer", no pedido obrigatório, no envio do cliente, no aceite pela Análise e no passo dos arquivos bloqueado com o motivo. **Um erro:** com pedido obrigatório em aberto e a guia já publicada, o "Feito" não pediu justificativa. **Corrigido, D547, ramo `fiscal/justificativa-pedido-aberto`, em cima do ramo 8, sem migration, só neste PC** (vitest 674; roteiros e2e 03, 70, 74, 75, 77, 79, 80, 87, 88, 89, 92 e 94 a 96, 50 cenários). Na ordem de juntar, é o ramo 9.

**Roteiro de 13 passos (empresas 40 e 64), 28/12, à tarde: 1 a 13 ok do T.I.** A guia e o "Outro documento" saíram juntos, e o cliente recebeu um aviso só. **D547 também ok:** ele repetiu o "Feito" com pedido em aberto na 64 (11/2026), e a justificativa foi pedida uma vez. **Os ramos 4 a 9 foram para o GitHub em 28/12, com o ok dele;** quem cria e junta os pull requests é ele, nesta ordem. Dúvida dele: "Documentos (faltam 2)" com a guia de PIS/Cofins publicada. São a Guia IRPJ e a Guia CSLL: o número é de todas as rotinas da empresa no mês.

**Histórico: situação em 28/12/2026, de manhã** (hoje já está tudo na `main`)**.** Os ramos 4 a 8 estavam gravados só neste PC, um em cima do outro, com **um teste prático só** do T.I. em andamento desde 28/12 (aba Rotina, linha do tempo única, passo dos arquivos com justificativa, justificativa para iniciar, "Guardar até a guia sair" e "Enviar comprovante"). Depois do ok dele: enviar cada ramo, mandar os links e a ordem de juntar: 4, 5, 6, 7 e 8. **Os ramos 5 e 8 têm migration** (`npx prisma migrate deploy` e `npx prisma generate`; no `dev.db` deste PC já foram aplicadas, com backup em `backups-antes-aba-rotina-23-12/`). **(8) `fiscal/aba-rotina`, D544 a D546:** uma linha do tempo só, a da empresa; o Fiscal trabalha na janela, com as abas Linha do tempo, Documentos, Pedir ao cliente e Rotina, e não tem "Desfazer"; a página completa fica com o Supervisor, o Administrador e a Gestora. Testes: 673 do servidor passaram; no navegador, 461 de 462 (o 64, linha 51, já falhava na `main`, D520); contraste e tipos ok; `npm run pacote` não foi rodado. No caminho, dois textos compridos passavam da tela no celular e foram corrigidos: o nome do arquivo em "Já pedidos" e o aviso de "enviado" (`ui.tsx`, usado também pelo cliente: avisar o Dev 1).

**Histórico: situação em 23/12/2026, à tarde.** O T.I. juntou na `main` os pull requests 1 a 5: está tudo até o CBS/IBS por mês (D534 a D538; a D538 tem migration: `npx prisma migrate deploy`), e o teste dele deu certo do fiscal até o cliente. Ramos empilhados que faltam, para enviar e juntar **nesta ordem**: (4) `fiscal/ajustes-de-23-12` (D539); (5) `fiscal/linha-do-tempo` (D540 e D541, com migration); os dois só neste PC, à espera do teste do T.I. (6) `fiscal/guardar-ate-a-guia` (D542, sem migration) e (7) `cliente/enviar-comprovante` (D543, sem migration), também só neste PC. **Teste manual do T.I. até aqui:** arquivo vazio ok; início da apuração pela 1ª etapa ok; guia publicada, baixada e confirmada pelo cliente ok. Faltam a etapa 5 com justificativa, a justificativa ao iniciar com documento pendente e o "Guardar até a guia sair". **Testes do ramo 7:** vitest 670; roteiros e2e 04, 12, 17, 58, 63, 81 e 86 (31 cenários). **Testes do ramo 6:** vitest 670; contraste ok; roteiros e2e 12, 55, 58, 70, 71, 74, 80, 82, 89 e 92 a 95. **Testes dos ramos 4 e 5:** vitest 667; contraste ok; e2e completo sem falha nova (os roteiros 18 e 93 foram ajustados e passaram depois; o 64, linha 80, já falhava na `main`: espera uma tela antiga do cliente, D520, e é do Dev 1). **Commits:** nome "Equipe GCF", e-mail `autor@gcf.local`.

**Pendências anteriores ao lote (levantadas em 23/12/2026; a ordem espera o T.I.).** (1) Barra de andamento do cliente: feita (D535). (2) CBS e IBS por mês: feito no ramo `fiscal/tipos-por-mes` (D537 e D538), refeito sobre o código atual; o ramo local antigo `fiscal/cbs-2027` não serve mais. (3) Respostas do T.I. de 21/12 sobre a linha do tempo, que em parte não combinam com o checklist da empresa (D510 a D521). Decidido em 23/12: fica o checklist, e entram só o início da apuração pela 1ª etapa e a justificativa do Supervisor e do Administrador na etapa 5; publicar **não** exige as etapas 1 a 4 (resposta do T.I. em 23/12): continua como na D521. Pronto no ramo `fiscal/linha-do-tempo` (D540 e D541), à espera do teste do T.I. (4) Tipos "Guia ISS (DAM)", "Guia DIFAL (DARE)" e "DAS-MEI", e o tipo no aviso do sino. (5) Tirar "Programado", retroceder só com Supervisor e Administrador, justificativas prontas; pedido único do mesmo documento.

**Aviso no celular com o portal fechado (push): não começado, só depois da hospedagem.** Precisa de: (1) https com domínio e certificado válidos; (2) o portal instalável, com manifest e service worker, do Dev 1; no iPhone, iOS 16.4 ou mais novo e o portal adicionado à Tela de Início; (3) um botão "Ativar avisos neste celular", porque a permissão só pode ser pedida num toque; (4) no servidor, o par de chaves VAPID no `.env`, uma tabela nova com os aparelhos de cada usuário (migration aditiva), o envio junto da criação do aviso e a retirada do aparelho ao sair ou quando o acesso é revogado; (5) texto genérico na tela bloqueada, sem empresa nem valor; (6) saída do servidor liberada para os serviços da Apple e do Google.

**Barra de andamento do cliente (D526, D535): o T.I. escolheu parar em 50% até a primeira guia sair.** Pronto no ramo `cliente/barra-de-andamento`; o T.I. avisa o Dev 1.

**22/12/2026.** O login do Supervisor não entrava no site aberto porque o `prisma/dev.db` foi criado antes de existir o perfil (D602): o usuário `supervisor@gcf.local` foi criado nele, com a senha de teste dos outros (backup em `backups-antes-supervisor-22-12/`). D606: trocar o fiscal da empresa leva as rotinas abertas. Roteiro e2e 88 (a configuração da gestão chega ao fiscal). **Tudo na `main` do GitHub em 22/12/2026** (commit cc210d7 e o merge 415d815, que juntou os tipos de entrega D506 a D509 ficando com a versão daqui, por decisão do T.I.). Vitest 637 e e2e 434 de 434. O site de testes roda nesta máquina com `npm run dev` (portas 5173 e 3000, na rede local).

**Parado em 21/12/2026, no fim do dia.** Os pedidos do dia (D510 a D526, seções 0.2c a 0.2k) estão no código do ramo `cliente/inicio`, **sem commit**. Typecheck sem erro; vitest: 634 passaram antes da D526, e os 34 dos três arquivos ligados a ela depois.

Para retomar, nesta ordem:

1. **Adaptar os roteiros que ainda esperam a tela antiga** (a rodada completa foi parada em 299 de 430, com 10 falhas, todas deste tipo; log em `e2e/logs/d525b.log`):
   - 06, linha 112: tirar `documentos` da lista de cartões (agora é o aviso `aviso-documentos-pendentes`);
   - 07, linha 188: o calendário do cliente não tem mais o botão "Mês"; usar `calendario-cliente`;
   - 22, linha 93, e 31, linha 99: o botão do aviso agora diz "Ver o que foi pedido";
   - 27, linha 69: a tela se chama "Documentos";
   - 47, linha 51: só clicar em "Mês" no calendário da equipe.
2. **Barra de andamento (D526):** `npm run build`, roteiro 87 (nunca rodou) e olhar os prints 555 e 556.
3. **Rodada final:** `npm test`, `npm run contraste` e `npm run e2e` completo (os roteiros de 55 em diante não rodaram depois da D525, fora 57 a 59, 63, 72, 73, 81, 85 e 86).
4. **Commit**, só com o pedido do T.I. Depois, `npm run pacote`.

Esperando o T.I. (da D522): tributação de 19 empresas, nomes e e-mails dos fiscais e do supervisor, troca das senhas de teste e se abre a competência 12/2026 para as empresas novas.

**Histórico: parado em 18/12/2026, no fim do dia, com o computador desligado até segunda (21/12).** Do lote do T.I. de 18/12, os itens 0, 1 e 3 estão na `main`. O **item 2** está com o código pronto, mas **só no ramo `fiscal/tipos-por-tributacao`**, num commit `WIP:`, porque a rodada completa do e2e foi interrompida. Para retomar, siga a seção 0.2a.

### 0.1 Concluído: críticos da auditoria

A situação de cada achado está na tabela "Situação da correção dos críticos" de [`AUDITORIA_INTEGRACAO.md`](AUDITORIA_INTEGRACAO.md). Sem migration em toda a lista.

| O quê | Commit | Testes |
|---|---|---|
| **D344 — "Meus envios" do cliente** e a caixa "Marcar" da Conferência com toque de 44 px | `2394880`, `d914042` | roteiros e2e 56 e 57; a caixa, no roteiro 55 da rodada completa |
| **D345–D350 — guia paga fica guardada** | `d90f19e`, `7276c40` | `guiasPagas`; roteiro e2e 58 |
| **D351 — A-9, um prazo só para o cliente** | `37527d6`, `2b99ea9` | `prazoCliente`; roteiro e2e 59 |
| **D352 — A-1, só a primeira análise do documento vale** | `c41677c` | `analiseConcorrente`; roteiro e2e 60 |
| **D353 — rotinas da empresa só do Administrador** | `05e79a5`, `0580e78` | roteiros e2e 24 e 42 |
| **D354 — D-25, empresa em grupo só com a confirmação de quem passa a ver** | `b0991b2` | `acessoGrupo`; roteiro e2e 61 |
| **D355 — números de atalho contam todas as competências** | `c5da952`, `db2290b` | `atalhosCompetencias`; roteiro e2e 62 |
| **D356 — prazo do comprovante** (até 5 dias depois do vencimento) | `8168233` | `prazoComprovante`; roteiro e2e 63 |
| **D357 — GN7, nomes de "concluída"** | `0e26ce5`, `660696b` | `statusPrincipal`, `etapaCliente`, `visaoGeral`; roteiro e2e 64 |
| **D358 — "Documentos por tributação" na Gestão; a Análise só com a fila** | `7bdfef6` | `documentosPorTributacao`; roteiro e2e 65 |

Em 18/12, depois da última mudança de código: typecheck sem erros; vitest com 66 arquivos e 511 testes; contraste com 351 pares, nenhum abaixo do mínimo; e2e completa com 344 de 345 cenários. A falha era do próprio roteiro 44 (texto antigo da D357): corrigido, passou 7 de 7.

### 0.2 Lote de 18/12, nesta ordem

| # | Item | Situação |
|---|---|---|
| 0 | GitHub: regras no `CLAUDE.md`, `.gitignore` e primeiro envio | **feito** |
| 3 | Perfis e permissões, com o perfil novo Supervisor (D600 a D605) | **feito** (`a3e2143`). Sem migration. Testes: `permissoesPerfis` e roteiros e2e 66 a 69 |
| 1 | Linha do tempo da apuração, 5 etapas (D500 a D505) | **feito** (`12184b5`). Migration só aditiva `20261218160000_linha_do_tempo_apuracao`, já aplicada ao `prisma/dev.db` (backup em `backups-antes-linha-do-tempo-18-12/`). Testes: `linhaDoTempoApuracao` e roteiro e2e 70 |
| 2 | Documentos que o fiscal envia, por tributação (D506 a D509) | **WIP no ramo `fiscal/tipos-por-tributacao`**: código, testes e documentos prontos; **falta a rodada final** (seção 0.2a). Migration só aditiva `20261218190000_tipos_entrega_por_tributacao`, já aplicada ao `prisma/dev.db` (backup em `backups-antes-tipos-entrega-18-12/`). Testes: `tiposEntrega` e roteiro e2e 71 |

O item 3 veio antes porque os itens 1 e 2 dependem do perfil Supervisor.

### 0.2a Para retomar o item 2

| Verificação, na versão do commit WIP | Resultado em 18/12 |
|---|---|
| Typecheck | 0 erros |
| Contraste | 351 pares, nenhum abaixo do mínimo |
| Vitest completo | 69 arquivos e 556 testes, todos passaram |
| E2e completa | **interrompida de propósito em 93 de 373**, sem falha até ali |
| Roteiro e2e 71 (tipos de entrega) | 6 de 6, antes do último ajuste (a lista de partida entra inteira ou nada); **repetir** |
| Pacote | não gerado |

Passos, com o `npm run dev` fechado:

1. `git switch fiscal/tipos-por-tributacao` e `git fetch origin`. Ver se a `main` andou: `git log --oneline HEAD..origin/main`.
2. `npx prisma generate`, `npm run typecheck`, `npm test` (pelo PowerShell), `npm run contraste` e `npm run e2e` (cerca de 30 minutos; já faz o build). Não rodar `dev:reiniciar`, `build` nem `pacote` durante o e2e.
3. Se algo falhar, corrigir no ramo e repetir o que foi afetado.
4. Tudo passando: atualizar esta seção com os números e rodar `npm run pacote`.
5. Levar para a `main` num commit só, sem o `WIP:`: `git switch main`, `git pull --rebase origin main`, `git merge --squash fiscal/tipos-por-tributacao` e o commit "Documentos que o fiscal envia, por tributação (D506 a D509)", com o mesmo autor e e-mail anônimo do commit `7bdfef6`. Se a `main` tiver andado, repetir os testes afetados antes do `git push origin main`.
6. Mandar ao T.I. o resumo do lote: o que mudou para o cliente, o fiscal, o supervisor, a gestora e o administrador.

### 0.2b Avisos e perguntas do lote

**Quem baixar esta versão** precisa rodar `npx prisma migrate deploy` e `npx prisma generate` (com o `npm run dev` fechado) antes de abrir o sistema: são duas migrations novas.

**Para o Dev 1 (app do cliente):** as entregas em `/api/cliente` ganharam o campo `tipoNome`, o nome que o cliente lê ("Guia DAS"). Nada saiu das respostas.

**Perguntas para o T.I.** (nada foi feito sem a resposta):

1. Marcar a primeira etapa da linha do tempo deve iniciar a apuração sozinho (passar a rotina para "Em andamento")?
2. Publicar a entrega deve exigir as 5 etapas?
3. As 5 etapas valem para todas as rotinas? Em Parcelamento e ISS, "Verificar DIFAL" não se aplica. **Respondida: não valem (D555).**
4. Guia escaneada, que o sistema não consegue ler: o Supervisor poderá concluir a etapa 5 com uma justificativa?
5. "Guia" e "Outro documento" ficam na lista de todas as tributações, ou ISS, DIFAL e MEI terão tipos próprios?
6. O aviso e o e-mail ao cliente devem dizer o tipo ("Guia DAS disponível")? Muda um texto que é de outra pessoa.

### 0.2c Checklist por empresa (21/12/2026, D510 a D514)

Pronto no código, **sem commit**, junto com as mudanças que já estavam nesta pasta. Migration só aditiva `20261221100000_checklist_por_empresa`, já aplicada ao `prisma/dev.db` (backup em `backups-antes-checklist-empresa-21-12/`). Integrado à lista de empresas de Minhas atividades e ligado à linha do tempo das rotinas (D512); lugar da apuração em "Apurado em:" (D513, migration `20261221140000_checklist_apurado_em`). Passos por tributação aprovados pelo T.I. em 21/12 (D514). Testes: `checklistEmpresas` e roteiro e2e 75.

### 0.2d Minhas atividades e Painel numa tela só (21/12/2026, D515 a D519)

Pronto no código, **sem commit**. Fiscal e Supervisor usam só Minhas atividades; Gestora e Administrador continuam com o Painel. Sem migration. Testes: `checklistEmpresas` (vitest) e `e2e/76-atividades-e-painel-juntos.spec.ts` (prints 499 a 503). No alto, o resumo do mês e das entregas no prazo (D516; `e2e/77-resumo-atividades.spec.ts`, prints 504 a 506). Bolinha vermelha no menu da equipe (D517; `e2e/78-avisos-no-menu.spec.ts`, prints 507 e 508). CBS e IBS a partir de 01/2027 (D518; `e2e/79-cbs-ibs-2027.spec.ts`, print 509): o ato só trata dos meses de janeiro a outubro de 2027; conferir a regra de novembro em diante. Janela da empresa, com a linha do tempo e os documentos (D519; `e2e/80-janela-da-empresa.spec.ts`, prints 510 a 513).

### 0.2e Guia vencida (21/12/2026, D520)

Pronto no código, **sem commit**, sem migration. A guia que vence sem pagamento sai da página do cliente e volta para o fiscal reenviar com juros; o comprovante cai em "Comprovantes para dar baixa". Muda a área do cliente: **avisar o Dev 1** (`guiasVencidas` nas respostas; saíram `podePedirNovaGuia` e `pedidoNovaGuiaEm`). O T.I. confirmou em 21/12: some no dia seguinte ao vencimento.

### 0.2f Anexar automático e telas sem repetição (21/12/2026, D521)

Pronto no código, **sem commit**, sem migration. O fiscal só anexa; tipo, título, valor e vencimento saem do arquivo, e a publicação já inicia a apuração. PDF escaneado não tem texto: a tela pede só o que faltou. Saíram informações repetidas das telas da equipe e do cliente: **avisar o Dev 1** (Início, Documentos, rotina e cabeçalho da empresa). Testes: `anexarDocumento` (vitest) e `e2e/82-anexar-automatico.spec.ts` (prints 520 a 522).

### 0.2g Sem divergências, importar por perfil e empresas do escritório (21/12/2026, D522)

Pronto no código, **sem commit**, sem migration. Divergências saíram do sistema (a tabela ficou no banco, sem uso); importar é do Administrador e do Supervisor; o menu não tem o título "Cadastros". As empresas do escritório estão **só no banco local** (`prisma/dev.db`), divididas por igual entre os dois fiscais: não tirar print das telas do `npm run dev`, porque agora mostram dado real. Backup de antes: `backups-antes-importar-empresas-21-12/`. Faltam: a tributação de 19 empresas, a UF e o município conferidos, as contas dos fiscais de verdade e a do Supervisor, e abrir a competência. Testes: `semDivergencias` (vitest) e `e2e/83-sem-divergencias.spec.ts` (prints 523 a 528).

### 0.2h Visual do sistema de ponto (21/12/2026, D523)

Pronto no código, **sem commit**, sem migration. Todas as telas com o layout do sistema de ponto: cores, letras, menu que recolhe, topo e barra do celular, indicadores, abas, janelas e entrada. As imagens da marca vieram do próprio sistema de ponto (`web/public/marca/logo-gcf-*.png`). Roteiro e2e 84.

### 0.2i Início e Documentos do cliente mais simples (21/12/2026, D524)

Pronto no código, **sem commit**, sem migration. Pedidos da equipe no Início, com "Anexar" (`web/src/components/cliente/documentosPedidos.tsx`); Documentos só com as guias e os enviados pela equipe (`CentralDocumentos.tsx`); Meus envios em tela própria (`web/src/pages/cliente/MeusEnvios.tsx`). Roteiro e2e 85.

### 0.2j Calendário, comprovante e pedidos do cliente (21/12/2026, D525)

Pronto no código, **sem commit**, sem migration. Calendário próprio do cliente (`CalendarioDoCliente.tsx`), botão do comprovante (`SeletorComprovante` em `pagamentos.tsx`) e aviso dos pedidos (`documentosPedidos.tsx`). Roteiros e2e 85 e 86.

### 0.2k Barra de andamento no Início do cliente (21/12/2026, D526)

Pronto no código, **sem commit**, sem migration. `andamentoParaCliente` (`shared/checklistEmpresa.ts`) e `andamentoDaEmpresa` (`checklistEmpresas.service.ts`). Roteiro e2e 87.

### 0.3 Fora do lote

- **Os 43 achados médios e 47 baixos da auditoria** não entraram, menos os que foram decididos junto com os críticos (estão na tabela da auditoria). Corrigir qualquer outro depende de decisão do T.I.
- **Barra de baixo do celular, em 360 px:** "Notificações" aparece cortado ("Notificaçõ…") na barra do Supervisor. O Fiscal e o Administrador usam a mesma barra de 5 itens, de antes deste lote. Ela também é do app do cliente: combinar com o Dev 1 antes de mexer.
- O que já estava pendente de outras pessoas continua na seção 3.

---

## 0A. Dev 1: área do cliente

Cada pessoa mexe só na própria seção. Ordem combinada com o responsável: **(1)** nova tela Início, **(2)** portal instalável como aplicativo (PWA: manifest, ícones e tela sem internet), **(3)** aplicativo nativo na Play Store e na App Store.

O Dev 1 cuida das **funcionalidades** da área do cliente. O acabamento visual (design e layout) fica com outro desenvolvedor, por decisão de 18/12/2026.

| Item | Situação | Ramo |
|---|---|---|
| 1. Início novo do cliente (D400 a D402) | Pronto e testado no ramo; falta entrar na `main` | `cliente/inicio` |
| 2. Correções da auditoria: A-15, E-32, GN12, B-5 e DN3 (D403 a D407) | Pronto e testado no ramo; falta entrar na `main` | `cliente/inicio` |
| 3. Documentos da apuração por tributação (D408 a D412) | Pronto e testado; usa o cadastro "Tipos de entrega" do Dev 2 (D506 a D509). Detalhe abaixo | `cliente/inicio` |
| 4. PWA | Não começou | — |

**Item 3, para quem for retomar:**

- **Por que o ramo tem código do Dev 2:** o cadastro dele diz o *nome* de cada documento; a lista do Dev 1 diz *quais* documentos a empresa recebe e o que falta. O trabalho dele, ainda `WIP:` no ramo `fiscal/tipos-por-tributacao` (`33cc8fb`), foi juntado aqui. O ramo dele não foi alterado.
- **O que mudou no trabalho dele (combinar com o Dev 2):** "Extrato" e "Comprovante de declaração" ganharam natureza própria; entraram "Extrato do parcelamento" e "Termo do parcelamento" (a lista de partida foi de 17 para 19 tipos); nove conferências dos testes dele (seis no vitest, três no roteiro 71) acompanham isso; e "Substituir a guia anterior" não vem mais marcado para uma guia de nome diferente.
- **Banco que já tinha a lista de 17 tipos** (o do Dev 2) não ganha os dois novos sozinho: cadastrar em Cadastros › Tipos de entrega. Os antigos continuam reconhecidos pelo nome.
- **Migrations novas, só aditivas:** `20261218180000_documentos_da_apuracao` e `20261218190000_tipos_entrega_por_tributacao`. Quem baixar roda `npx prisma migrate deploy` e `npx prisma generate`, com o `npm run dev` fechado.
- **Roteiros e prints:** para não repetir números, os do Dev 1 viraram 72 (Início, 483 a 485), 73 (correções, 486 a 488) e 74 (documentos da apuração, 489 a 495).
- **Testes (18/12/2026, com o trabalho do Dev 2 junto):** typecheck sem erros; vitest com 74 arquivos e 617 testes; contraste com 351 pares, nenhum abaixo do mínimo; e2e completa com 388 de 388 cenários (30 min); pacote gerado. Três roteiros foram acertados: o 48 (com o ISS no dia 12, o dia mais cheio do calendário mudou), o 71 (do Dev 2; olhava "a primeira entrega", e só falhava na rodada completa) e o 74.
- **Linha do tempo da apuração (D500 a D505):** já está no ramo, vinda da `main`. O cliente não vê as 5 etapas, como a regra dela manda.
- **Perguntas para o T.I.:** no fim da seção D408 a D412 do `DECISOES.md`. As da equipe fiscal: `docs/DOCUMENTOS_POR_TRIBUTACAO.md`, seção 5.

As peças do ramo `wip-cliente-10-12` (seção 2, item 3) já foram aproveitadas aqui, adaptadas ao visual e às regras de hoje. O ramo antigo não precisa mais ser usado.

**Achados da auditoria que o cliente ainda sente** (conferidos no código em 18/12/2026):

| Achado | O que acontece hoje |
|---|---|
| B-17 | Depois de pedir uma nova guia, a rotina continua em "Depende de você" |
| GN6 | Pagamento recusado com a guia já vencida: a tela pede para informar de novo e também para solicitar outra guia |
| B-12 | Pedir nova guia para uma guia já substituída responde que ela "ainda pode ser usada" |
| E-18 | Aviso aberto pelo sino não pode mais ser confirmado (espera decisão) |
| B-16 | "Encerrar sem nova guia" não avisa o cliente; a resposta aparece em Documentos › Guias |

B-17, GN6 e B-12 mexem em regra de guia: combinar com o Dev 2.

---

## 1. Estado atual

- **O sistema está completo até a entrega de 11/12:** Blocos 1 a 9, a Simplificação (D219–D236), os 9 ajustes depois da apresentação (D237–D251), os ajustes de 10/12 (D252–D283) e, em 11/12, o **item 4, tributação (D284–D287)**, e o **item 2, navegação do cliente (D288–D293)**, e o **tema claro em azul (D294)**. Está tudo no git, na branch `main`, com um commit por item. O remoto é o GitHub (desde 18/12/2026).
- **Ajuste de 14/12 (D295):** a barra do cliente perdeu o "Enviar" (Início · Documentos · Calendário · Menu), e "Enviar documento" virou o botão principal de Documentos. Os links de envio abrem na competência certa. O botão não aparece para empresa com os pedidos pelo portal desligados. Sem migration.
- **Área do Gestor mais simples (14/12, D296–D307):** vale para o Gestor e o Administrador; o Fiscal e o cliente não mudaram (HTML comparado antes e depois, idêntico). Cada tela tem uma mensagem principal no topo e o resto em "Ver mais", no detalhe da linha ou em "Mais filtros". Só apresentação: sem migration e sem mudança de API. O antes e depois por tela está em `docs/SIMPLIFICAR_GESTOR.md`; os prints, em `e2e/prints-ui/gestor/`. Roteiros e2e novos: 38 (prints) e 39 (comportamento, prints 341 a 348).
  - Backup de antes: `backups-antes-simplificar-gestor-14-12/dev.db`. Branch de segurança: `seguranca-antes-gestor-14-12` (commit `97d52be`).
- **Visual do GCF Processos e 8 ajustes (14 e 15/12, D308–D318):** completo. A sessão de 14/12 caiu no meio (o computador desligou) e foi retomada em 15/12 sem refazer nada. Veja a seção 1a.
  - Migration nova, só aditiva: `20261214100000_telefone_empresa_numero_grupo` (já aplicada ao `prisma/dev.db`).
  - Backup de antes: `backups-antes-layout-processos-14-12/dev.db`. Branch de segurança: `seguranca-antes-layout-14-12` (commit `db63232`).
  - As imagens de referência do GCF Processos estão em `referencia-layout/` (fora do git).
- **Perfil do Gestor (15/12, D319–D325):** completo. O Gestor acompanha e decide; a operação é do Fiscal e do Administrador. Veja a seção 1b e `docs/PERFIL_GESTOR.md`.
  - Nenhuma migration: as permissões ficam em `server/src/modules/acesso/capacidades.ts`.
  - Backup de antes: `backups-antes-perfil-gestor-15-12/dev.db`. Branch de segurança: `seguranca-antes-perfil-gestor-15-12` (commit `f1d739b`).
- **Visual azul (15 e 16/12, D326–D329):** completo. A sessão de 15/12 caiu no meio (o VS Code foi fechado) e foi retomada em 16/12 sem refazer nada. Veja a seção 1c.
  - Nenhuma migration e nenhuma regra de negócio mudou.
  - Backup de antes: `backups-antes-visual-azul-15-12/dev.db`. Branch de segurança: `seguranca-antes-visual-azul-15-12` (commit `5f385f6`).
- **Filtro "Não lidas pelo cliente" no Painel (16/12, D331):** completo, em "Filtros" (Fiscal) e "Mais filtros" (Gestor e Administrador). Sem migration. Testes: `naoLidasCliente` (vitest) e o roteiro e2e 45 (prints 380 a 383). **Há 5 dúvidas de regra para confirmar:** veja a seção 3.
- **Tema claro em azul bem clarinho (16/12, D332):** completo, em todas as áreas. Só cor, sem migration; o escuro não mudou. Roteiro e2e 46, com os prints em `e2e/prints-ui/azul-clarinho/` (fora do git). **Para saber:** a borda dos campos (`#A4BAD2`, como pedido) dá 2:1 no branco, abaixo dos 3:1 recomendados para contorno. Se alguém tiver dificuldade para ver os campos, basta igualar `--color-borda-campo` a `--color-borda-controle` no bloco do tema claro em `web/src/index.css`.
- **Login em duas colunas, dia do calendário num cartão e menu da gestora sem o Painel (16/12, D333–D335):** completos. Roteiros e2e 47 (prints antes e depois) e 48 (prints 384 a 390).
- **Celular da gestora (16 e 17/12, D336–D338):** completo. A sessão de 16/12 parou depois da etapa 1 e foi retomada em 17/12 sem refazer nada. Todas as telas do Gestor (e do Administrador, que usa as mesmas) funcionam no celular como um aplicativo, em 360, 390, 414 e 740 px (deitado): topo fixo com o título, barra de baixo, tabelas em cartões, filtros numa folha de baixo, toques de 44 px, campos com letra de 16 px e esqueleto ao carregar. Do tablet em diante, e para o cliente, nada mudou (o Fiscal ganhou o mesmo depois, na D341–D343). Um commit por etapa: levantamento (`e6d75e1`), base (D336), filtros (D337) e cartões com os ajustes de cada tela (D338).
  - Só apresentação: nenhuma migration, rota ou permissão mudou, e o banco não foi tocado.
  - Antes e depois por tela: `docs/CELULAR_GESTOR.md`. Prints: `e2e/prints-ui/gestor-celular/antes/` e `.../depois/` (fora do git), do roteiro 49. O roteiro 50 confere as regras (prints 391 a 400).
- **Auditoria de integração (17/12):** concluída, só leitura. O relatório está em [`docs/AUDITORIA_INTEGRACAO.md`](AUDITORIA_INTEGRACAO.md): 99 problemas (9 críticos, 43 médios, 47 baixos), com as decisões que ele pede. Os 9 críticos foram corrigidos em 17 e 18/12 (seção 0).
- **Cartões da Gestão que abrem o Painel (17/12, D339):** completo. Na Gestão da Gestora, "Divergências críticas" e "Para conferir" abrem o Painel só para consulta (`?divergenciaCritica=true`, `?paraConferir=true`), com o número igual ao total da lista. Sem migration. Testes: `cartoesGestao` (vitest) e o roteiro e2e 51 (prints 401 a 404).
- **Análise de documentos redesenhada (17/12, D340):** completo. Fiscal e Administrador. A fila virou cartões compactos (documento, "número · empresa", "enviado há N dias"), com quem espera há mais tempo primeiro. As ações ficam sempre à vista, e no celular o documento abre em tela cheia. "Por tributação" tem uma linha por tributação, com barra empilhada e blocos que abrem e fecham. Só apresentação: sem migration, rotas e números iguais; a fila manda dois campos a mais, só de leitura (`empresa.numero`, `motivoComplemento`). Testes: `analiseDocumentos` (vitest) e os roteiros e2e 52 (prints antes e depois em `e2e/prints-ui/analise-documentos/`) e 53 (prints 405 a 408).
- **Celular do Fiscal (17/12, D341–D343):** completo. As telas do Fiscal (Minhas atividades, Painel, Rotina, Análise de documentos e "Por tributação", Conferência, Divergências, Empresas, ficha da empresa, Calendário, Notificações e Meu perfil) ganharam o que a gestora tem no celular: topo fixo com voltar, título, sino e iniciais; barra de baixo; filtros numa folha que só vale no "Aplicar", com etiquetas removíveis; tabelas em cartões; abas em "Seção" ou botões; toques de 44 px; campos de 16 px; esqueleto do tamanho do conteúdo; deitado, topo e barra de 48 px. Na Rotina, as ações ficam numa barra presa embaixo (a principal e "Ações", em botões de 48 px), e as janelas abrem em tela cheia. O contexto passou a se chamar `CelularDaEquipe` (`web/src/lib/celularDaEquipe.ts`), e as regras de celular do `index.css` usam `[data-equipe]`. Do tablet em diante e para o cliente, nada mudou; a carteira do Fiscal também não. Um commit por etapa: levantamento (`15d4c3f`), base (D341), filtros (D342), Rotina e ajustes tela a tela (D343).
  - Só apresentação: nenhuma migration, rota ou permissão mudou, e o banco não foi tocado.
  - Antes e depois por tela: `docs/CELULAR_GESTOR.md`, seção 4. Prints e medidas: `e2e/prints-ui/fiscal-celular/antes/` e `.../depois/` (fora do git), do roteiro 54. O roteiro 55 confere as regras (prints 409 a 415).
- **"Meus envios" do cliente por situação (17/12, D344):** completo. Em Documentos → Meus envios, três grupos com a quantidade no título: "Precisa de atenção" (complemento pedido, com o motivo e "Enviar novamente"; só quando há algum), "Em análise" e "Aceitos" (com a data do aceite). Cada envio é um cartão com os arquivos e as versões anteriores recolhidas; o seletor de competência ganhou "Todas" nesta aba. As situações têm os mesmos nomes no Início, em Documentos e na rotina: "Pendente", "Em análise", "Aceito" e "Complemento pedido" (achado A-7 da auditoria). Só apresentação: sem migration e sem rota nova; a Central manda um campo a mais, só de leitura (`aceitoEm`). Testes: `documentos` (vitest) e os roteiros e2e 56 (prints antes e depois em `e2e/prints-ui/meus-envios/`, 1366 e 390 px) e 57 (prints 416 a 421).
- **O item 3 (Início novo do cliente) NÃO entrou.** As peças estão guardadas no branch `wip-cliente-10-12`, sem ligar nem testar. Veja a seção 2.
- **Testes na última rodada (17/12/2026, com "Meus envios", D344):**

  | Verificação | Resultado |
  |---|---|
  | `npm run typecheck` | sem erros |
  | `npm test` (vitest) | 58 arquivos, **457 testes passam** |
  | `npm run e2e` (Playwright) | 57 roteiros, rodada completa (33,3 min): **312 cenários passam**, inclusive os novos 56 e 57. Falharam 4 do roteiro 55 (celular do Fiscal), todos pelo mesmo motivo, que não vem da D344: na Conferência, a caixa "Marcar" de cada guia tinha 20 × 20 px no celular. O defeito é da D343: na rodada anterior o 55 parava antes desta tela, e sozinho a fila de conferência está vazia. A caixa ganhou uma área de toque de 44 px no commit seguinte |
  | `npm run contraste` | 351 pares, 0 abaixo do mínimo (176 no tema escuro, 175 no claro, AA) |

- **Pacote de deploy:** gerado por `npm run pacote` em `pacote/` (fora do git). O mais recente é `pacote/gcf-conecta-0.1.0-2026-12-17.zip` (96 arquivos, 931 KB), conferido sem `.env`, bancos, `storage`, backups, prints e `amostras-das/`.
- **Banco de demonstração:** `prisma/dev.db` **não foi recriado** em 11/12, 14/12, 15/12 nem 16/12. A migration de 14/12 (`20261214100000_telefone_empresa_numero_grupo`, só aditiva) foi aplicada com `migrate deploy`. Backups: `backups-antes-layout-processos-14-12/` (antes dela) e `backups-antes-retomada-11-12/`.
  - Backup de antes da área do Gestor (14/12): `backups-antes-simplificar-gestor-14-12/`.
  - Backups anteriores: `backups-antes-ajustes-10-12/`, `backups-antes-recriar-10-12/` e `backups-antes-confirmacao-leitura-10-12/`.
  - Bancos e backups não vão para o git.
- **Prints antes e depois do item 7:** `e2e/prints-ui/antes` e `e2e/prints-ui/depois`, comparação em `e2e/prints-ui/comparacao.html` (fora do git).
- **Prints da área do cliente (11/12):** `e2e/prints-ui/cliente/antes` (do levantamento, antes das mudanças) e `e2e/prints-ui/cliente/depois` (com os itens 4 e 2), a 390 px e a 1366 px, gerados pelo `e2e/33-cliente-telas-visual.spec.ts` (fora do git).
- **Hospedagem decidida, ainda não publicada:** Hostinger + Cloudflare em `https://conecta.grupoconceitofiscal.app.br`. O passo a passo está no README, em "Publicação em produção".

## 1a. Entrega de 14 e 15/12: visual do GCF Processos e 8 ajustes

O texto original do pedido não está guardado no projeto. A situação abaixo saiu do código, dos comentários (D308–D318) e dos roteiros e2e 40 e 41.

| Item | Pedido | Como ficou | Decisão |
|---|---|---|---|
| A | Visual do GCF Processos | Paleta azul-aço e verde-água, cantos de 3 a 8 px, sombra mínima, menu lateral azul-aço, tabelas sem listras e um cartão de indicador só. O tema claro virou o padrão de quem nunca escolheu. | D308–D311 |
| B1 | Busca com sugestões | Empresas e grupos enquanto a pessoa digita. O Fiscal só recebe a carteira dele; o cliente, só as empresas vinculadas, sem rota nova. | D313 |
| B2 | ⚠ do calendário | Explica o motivo ao passar o mouse, ao tocar e pelo teclado. | D312 |
| B3 | Dia do calendário | O clique abre um painel embaixo da semana com todos os eventos. | D312 |
| B4 | Grupo pelo número | "G54" nas telas da equipe; o nome ao passar o mouse e na ficha. O cliente vê só o nome. | D314 |
| B5 | Situação das competências | Aberta, em andamento, atrasada e fechada, com cor, ícone, texto e legenda. | D315 |
| B6 | Telefone da empresa | Cadastro, ficha e planilha, com máscara e validação. | D316 |
| B7 | Filtro "Responsável" | Com a quantidade de empresas, na URL, só para Gestor e Administrador. | D317 |
| B8 | Indicadores enxutos | 4 números e 2 gráficos; o resto em "Ver mais". | D318 |

**Corrigido na retomada (15/12):**
- fechar o dia aberto no calendário derrubava a tela ("Algo deu errado") no Chrome atual;
- a empresa do número exato podia ficar fora das sugestões quando o número era curto;
- quem digitava na busca e abria um link da lista em menos de 300 ms era levado de volta para a lista (já existia desde a D302; vale para Empresas, Painel, Divergências e Análise de documentos);
- os roteiros e2e antigos foram ajustados ao comportamento novo (caixa de busca, "G54", tema padrão, dia do calendário, Indicadores).

**Para completar com dados de verdade (na tela, nunca no código):** o número de cada grupo (Empresas → Grupos) e o telefone das empresas. Os dois são opcionais.

Testes novos: `buscaSugestoes`, `grupoNumero`, `competenciaSituacao`, `telefoneEmpresa` e `filtroResponsavel` (vitest); roteiros e2e 40 (prints antes e depois) e 41 (comportamento, prints 349 a 363, e nenhuma rolagem lateral a 390 px em cada perfil). Prints: `e2e/prints-ui/layout-processos/antes` e `.../depois`, a 1366 e 390 px, nos dois temas.

## 1b. Entrega de 15/12: o perfil do Gestor

O pedido: a área do gestor tinha telas de operação (Conferência, Análise de documentos, Divergências), que são trabalho do Fiscal. A tabela FICA / SAI, o que passou para o Administrador e as permissões estão em [`PERFIL_GESTOR.md`](PERFIL_GESTOR.md).

| Parte | Como ficou | Decisão |
|---|---|---|
| Permissões | O Gestor perdeu as 14 permissões de operação e ganhou `empresa.configurarRotinas` (rotinas e documentos de uma empresa). As rotas de operação respondem 403. | D319, D320 |
| Endereço direto | "Você não tem acesso a esta tela" e o botão "Ir para a Gestão" (`SemAcesso.tsx`). | D321 |
| Gestão | Divergências e pendências só como quantidade, também por responsável; o nome abre o Painel. | D322 |
| Menu e telas | Menu curto; rotina para consulta; planilha de empresas em Empresas › "Importar planilha". | D323 |
| Responsável | O Gestor não pode ser responsável por carteira. Nenhuma empresa do banco de demonstração estava no nome dele. | D324 |
| Notificações | Só as de gestão. Nenhum texto mudou. | D325 |

- **No código:** `usePerfilGestor()` (só o Gestor) ao lado de `useGestao()` (Gestor e Administrador), em `web/src/components/verMais.tsx`. Rota nova de operação: use no servidor uma permissão que o Gestor não tem, e no `App.tsx` a mesma permissão em `<SomenteInterno cap="…">`.
- **Testes novos:** `perfilGestor` (vitest) e o roteiro e2e 42 (prints 364 a 372). Nos roteiros antigos, o que era operação feita com o Gestor passou ao Administrador; consulta e gestão continuam com o Gestor.
- **As telas do Fiscal e do cliente não mudaram:** 236 telas comparadas antes e depois (o HTML, no computador e no celular), nenhuma diferente, e o CSS não foi tocado.

## 1c. Entrega de 15 e 16/12: visual azul

O pedido: trocar a paleta do GCF Processos por um visual azul, limpo e profissional, com outra fonte e outra lista de empresas. Um commit por etapa.

| Etapa | Como ficou | Decisão | Commit |
|---|---|---|---|
| 1. Paleta | 4 azuis (`#0D2A4A`, `#43627F`, `#A4BAD2`, `#DCE3ED`) nos dois temas, menu marinho e o dourado `#FCA311` só em detalhes. | D326 | `912c925` |
| 2. Fonte | Plus Jakarta Sans embutida no projeto e uma hierarquia só de títulos e textos. | D327 | `7516b82` |
| 3. Lista de empresas | Um componente só (`web/src/components/listaEmpresas.tsx`) para Painel, Gestão, Minhas atividades e Empresas, com etiquetas de situação e o mais urgente primeiro. | D328 | `b8b4560` |
| 4. Acabamento | Espaços na escala de 4 e 8 px, cantos de 8 a 12 px, botões e campos com a mesma altura. | D329 | `6f02ea4` |

- **Cor nova:** só como token em `web/src/index.css`, misturada dos 4 azuis. No tema claro, cartão ou bloco novo usa `bg-bloco`, e o que fica branco dentro dele, `bg-superficie` (D332). O dourado não passa em texto; o texto de atenção usa o token `atencao`.
- **Ordem por urgência:** a regra está em `shared/urgencia.ts`, e quem ordena e pagina é o servidor (`ordenar=urgencia`). Sem o parâmetro, a API responde na ordem de antes.
- **Testes novos:** `urgencia` e casos em `painelVencimentos` e `statusPrincipal` (vitest); roteiros e2e 43 (prints antes e depois) e 44 (lista de empresas, prints 373 a 379, e nenhuma rolagem lateral a 390 px em todos os perfis e nos dois temas).
- **Corrigido na retomada (16/12):** em Empresas, sem agrupar, a ordem por nome punha "Ótica" depois de "Transportes"; e a busca pelo número exato só trazia a empresa para a frente dentro da página. Agora a lista toda é ordenada antes de paginar.
- **Prints:** `e2e/prints-ui/visual-azul/antes` e `.../depois`, a 1366 e 390 px, nos dois temas (fora do git). Os "antes" são de 15/12 e os "depois", de 16/12: por isso há mais atrasadas nos "depois" (o prazo do DAS venceu entre os dois dias).

## 2. Entrega de 11/12: tributação e navegação do cliente

O trabalho de 10/12 parou no meio, sem commit. Em 11/12 foi retomado assim:
1. backup do `prisma/dev.db` em `backups-antes-retomada-11-12/`;
2. tudo o que estava sem commit guardado no branch **`wip-cliente-10-12`** (commit `264d410`, só para segurança, sem testar);
3. cada item terminado, testado e commitado, um por vez. O levantamento que deu origem aos três itens está em `docs/LEVANTAMENTO_CLIENTE.md`.

| # | Pedido | Como ficou | Decisão |
|---|---|---|---|
| 4 | Filtro "Tributação" e documentos por tributação | **Entrou.** "Tributação" no Painel, em Empresas e na Análise de documentos; o parâmetro continua `regime`, e os links antigos valem. Empresas e a fila ganharam "Filtros (N)" e "Filtros em uso", com os filtros na URL. A Análise de documentos ganhou a aba **"Por tributação"**, que mostra o que está configurado nas empresas (o cadastro ainda não liga documento à tributação). Rota nova `GET /api/interno/documentos/por-tributacao`, na varredura de carteira. Prints 330 a 335. | D284–D287 |
| 2 | Barra do cliente e Documentos em abas | **Entrou.** A barra ficou Início · Documentos · Enviar · Calendário · Menu, um destino por item. Documentos tem as abas Pedidos / Meus envios / Guias (`?aba=`), e as âncoras antigas abrem a aba certa. O menu diz "Início" e "Documentos"; "Solicitar acesso" foi para o bloco da conta; a folha do celular não repete a barra. "Enviar agora" da rotina e o prazo do Calendário abrem na competência certa. O cabeçalho do calendário deixou de criar rolagem lateral enquanto carrega. Prints 324 a 329. | D288–D293 |
| 3 | Início novo do cliente (4 cartões, `/empresas/:id/rotinas?filtro=`) | **Entrou em 18/12** (seção 0A). O texto abaixo é o histórico. | D400–D402 |

**O item 3 está no branch `wip-cliente-10-12`.** São as peças `web/src/pages/cliente/InicioCliente.tsx`, `RotinasCliente.tsx`, `web/src/components/cliente/*` e `web/src/lib/filtrosInicioCliente.ts`. Para terminar:
- ligar a rota no `App.tsx` e trocar o `Dashboard.tsx`;
- escrever o vitest das contagens e o e2e "cartão = lista";
- ajustar os e2e 01, 04, 06, 08, 10, 11, 17, 19, 20 e 27, que leem os blocos do Início atual.

Para trazer as peças: `git checkout wip-cliente-10-12 -- web/src/pages/cliente/InicioCliente.tsx web/src/pages/cliente/RotinasCliente.tsx web/src/components/cliente web/src/lib/filtrosInicioCliente.ts`.

**Também ficou para depois (do levantamento):**
- (Feito na D402.) **"Confirmar recebimento" no "Depende de você" do Início** (gravidade alta): aparece antes de a guia ser aberta, porque não olha `r.podeConfirmar` (`Dashboard.tsx`, bloco "Depende de você"). O servidor recusa com uma mensagem clara, então nada errado é gravado. A correção é de uma linha, mas entra junto com o item 3.
- ~~Os "Enviar agora" e o "Enviar" de Pendências do Início ainda abrem Documentos sem a competência.~~ Feito em 14/12 (D295).
- O "Enviar documento" olha só os pedidos da competência do seletor, de propósito (D295): se o único pendente for de outra competência, abre "Enviar outro documento". A aba Pedidos avisa "Também há pedidos pendentes em…".
- (O bloco saiu do Início na D400; a lista está em Meus envios.) "Envios avulsos" do Início mistura pedidos avulsos da equipe com os envios do cliente (filtrar `origem = CLIENTE` em `cliente.service.ts`).
- A regra "documentos por tributação" de verdade depende da lista do responsável do fiscal (pendente).

## 2a. O que foi feito em 10/12: os 7 ajustes do supervisor

Os itens foram feitos na ordem, com os testes de cada item, um commit por item. Os detalhes estão em `DECISOES.md` → "Ajustes de 10/12/2026".

| # | Pedido | Como ficou | Decisão |
|---|---|---|---|
| 1 | Fiscal vê só o que é dele | **O Fiscal vê e opera só a própria carteira**, em todas as telas e na API. "Ver tudo" ficou só para Gestor e Administrador, e a configuração `carteira.fiscalVisualizaTodas` saiu. Recurso de outra carteira → 404. Rotina segue a regra das listas: responder por outra rotina da empresa não abre a do colega. Na tela do Fiscal saíram os filtros de responsável, "Minha carteira" e o selo "Fora da sua carteira". | D252–D256 |
| 2 | Notificações do cliente ao entrar | A janela do cliente **não fecha**: sem X, Esc, clique fora e "Marcar como lidas". Cada aviso tem "Abrir"; ela volta na próxima tela até todos serem abertos; "Sair" fica dentro dela. A janela da equipe não mudou. | D257–D259 |
| 3 | Empresas: grupo e número | Filtro **"Grupo"** (cada grupo ou "Sem grupo"). Campo opcional **"Número"** (único quando preenchido): cadastro, coluna "Nº", busca, importação (`numero`), seed (Alfa 474, Beta 514...), Painel e seletores ("474 · Razão social"). | D260–D262 |
| 4 | Pedir documentos pelo portal | Opção na empresa (padrão ligada). Desligada: a rotina começa programada, os documentos nascem "recebido fora do portal" e o cliente vai direto para "Escritório trabalhando". A tela pergunta se a mudança vale para as rotinas em aberto. Seed: Construtora Lençóis (`cliente4`) desligada. | D263–D265 |
| 5 | Painel: filtros escondíveis | Botão **"Filtros (N)"**: começa escondido e guarda a escolha. Saíram as repetições (filtro "Status", três caixas e "Todas" em atrasadas). "Filtros em uso" com ✕; links antigos funcionam. Tabela antes → depois em `DECISOES.md`. | D266–D268 |
| 6 | Calendário: expandir | Passar o mouse, focar ou tocar no dia abre um cartão com **todos** os eventos, sem cortar; a grade não se mexe. Vale para equipe e cliente. (Virou painel no clique em 14/12, D312.) | D269 |
| 7 | UI/UX | Acabamento geral nos componentes: hierarquia, cartões, botões, selos menores, tabelas com listras e cabeçalho fixo, esqueleto, estados vazios com orientação, transições que respeitam "reduzir movimento". | D270 |

Arquivos novos: as duas migrations, `web/src/components/avisosCliente.tsx`, os testes `carteiraFiscal`, `empresasNumero` e `pedirDocumentosPortal`, e os roteiros e2e 21 a 27 (prints 287 a 311; os do item 7 ficam em `e2e/prints-ui/`).

**Autoria dos commits de 10/12:** esta máquina não tinha nome e e-mail do git configurados. Os commits usaram a mesma identidade dos commits anteriores do repositório, passada só no comando, sem gravar na configuração. Se a autoria for de outra pessoa, ajuste com `git config user.name/user.email` e refaça a autoria dos commits de 10/12.

### Ajustes rápidos depois da revisão das telas (10/12, à tarde)

Só apresentação: nenhuma regra ou permissão mudou. Um commit só, com os testes rodados. Roteiros e2e novos: 28 (gavetas), 29 (divergências e CNPJ) e 30 (calendário sem concluídos), com os prints 312 a 319.

| # | Pedido | Como ficou | Decisão |
|---|---|---|---|
| 1 | "Minha carteira" → "Minhas atividades" | O título é só "Minhas atividades", sem subtítulo, e o menu tem o mesmo nome. O endereço não mudou. As seções de baixo viraram gavetas, que começam fechadas e mostram a quantidade e uma seta. Gaveta com "(0)" não abre. As abertas ficam guardadas no navegador. | D271 |
| 2 | CNPJ e regime mais visíveis | Cor secundária, o mesmo tamanho do resto da linha e o CNPJ em fonte normal, no Painel, em Minhas atividades, em Divergências e na Conferência. | D272 |
| 3 | Divergências resumidas | Uma linha por divergência: gravidade, empresa, rotina e competência, título e Resolver. A descrição e os detalhes abrem ao clicar na linha. | D273 |
| 4 | Calendário sem os concluídos | Os eventos concluídos não aparecem mais, na equipe e no cliente. Saiu a caixa "Só pendentes". | D274 |

### Antes da apresentação (10/12, fim da tarde)

| # | Pedido | Como ficou | Decisão |
|---|---|---|---|
| 1 | Lista de Minhas atividades sem título | Saiu o título "Atrasadas, vencendo hoje e nos próximos 3 dias (N)"; "Abrir todas" fica no topo. A Gestão manteve o título. | D275 |
| 2 | Confirmação de leitura do cliente | O aviso abre numa janela por cima, com o texto completo e "Li e estou ciente". A confirmação é gravada e auditada, e a rota nova está na varredura de isolamento. A equipe vê "Lido pelo cliente" ou "Ainda não lido pelo cliente" na rotina e no item. O filtro do Painel ficou para depois. | D276–D278 |

A migration nova (`20261210150000_notificacao_confirmacao_leitura`, só aditiva) foi aplicada ao `prisma/dev.db` com `migrate deploy`, sem recriar o banco. O backup de antes está em `backups-antes-confirmacao-leitura-10-12/`.

### Ajustes visuais (10/12, 16h) e auditoria de integração PAUSADA

- **Ajustes visuais (D279–D283):**
  - notificações da equipe em cartões, agrupadas por empresa, na janela ao entrar e em "Ver todas";
  - sub-linhas das empresas abertas com fundo próprio e borda de destaque;
  - tema claro menos branco;
  - CNPJ e regime legíveis em todas as tabelas de empresa (classe `.dado-empresa`);
  - divisor fino entre nome, CNPJ · regime e resumo na linha da empresa, que some no começo de linha.
  - Prints antes e depois em `e2e/prints-ui/ajustes-visuais/` (fora do git), gerados pelo `e2e/32-visual-ajustes-claro.spec.ts`.
- **Auditoria de integração ("as partes conversam bem?"): PAUSADA a pedido, sem descartar nada.**
  - **O que já tinha terminado:** os auditores A (documentos), B (guias), C (sem movimento, divergências e contadores) e D (carteira e isolamento). Faltavam o auditor E (notificações) e os quatro revisores.
  - **Onde está o material:** `backups-auditoria-pausada-10-12/` (fora do git). A pasta tem o `journal.jsonl` com os achados, os testes de sondagem (`server-tests-auditoria/`) e o `vitest.auditoria.config.ts`. Cada sondagem roda com banco próprio, fora do projeto: `AUDITORIA_ID=<letra> npx vitest run -c vitest.auditoria.config.ts`.
  - **Para retomar:**
    1. copie `server-tests-auditoria/` para `server/tests/auditoria/` e `vitest.auditoria.config.ts` para a raiz;
    2. no Claude Code, retome o fluxo `wf_6f71ad02-825` (script `auditoria-integracao`); os auditores que terminaram vêm do cache.
  - **Ao fechar:** apague as duas cópias antes do typecheck e do commit.

## 2b. Sessão anterior (07/12): os 9 ajustes do supervisor

Os itens foram feitos na ordem, com os testes de cada bloco. Os detalhes de cada decisão estão em `DECISOES.md` → "Ajustes do supervisor depois da apresentação".

| # | Pedido | Como ficou | Decisão |
|---|---|---|---|
| 1a | IE e IM na lista de empresas | Colunas "Insc. estadual" e "Insc. municipal" ao lado do Regime, com "—" quando vazias. No celular, aparecem numa linha embaixo da razão social, sem rolagem lateral. | D237 |
| 1b | Agrupar por grupo | Ligado por padrão. Cada grupo tem um cabeçalho com o nome e a quantidade de empresas, e "Sem grupo" fica no fim. Busca e filtros funcionam antes de agrupar, e a escolha fica salva no navegador. | D238 |
| 2a | Painel e Minha carteira por empresa | Uma linha por empresa, que abre as rotinas dela, com um alerta resumido ("2 rotinas · 1 pendente do cliente · vence 10/12"). A paginação é por empresa. | D239 |
| 2b | Um status por rotina | Prioridade: Atrasada > Divergência crítica > Depende do cliente > Em andamento > Guia disponível > Recebimento confirmado > Pago (nomes da D357). O resto vai para o ícone "Detalhes" e a tela da rotina; nada foi apagado. A regra está em `shared/statusPrincipal.ts`. | D240 |
| 2c | Fiscal sem a coluna "Responsável" | Gestor e Administrador continuam vendo a coluna. | D241 |
| 3 | Faixa de vencimento | Três contadores clicáveis: Atrasadas, Vencem hoje e Próximos 3 dias. Contam o prazo interno e o vencimento, e o clique filtra a lista.<br>O Fiscal vê a faixa da carteira dele na Minha carteira; Gestor e Admin veem o escritório todo na Gestão.<br>Rota: `GET /api/interno/vencimentos`. | D242 |
| 4 | Confirmar recebimento | **Como era antes:** abrir ou baixar não confirmava; o botão aparecia logo que a guia era publicada.<br>**Agora:** o botão só aparece depois que a guia foi aberta. O clique grava quem confirmou, a data e a hora, e fica na auditoria. A equipe vê "Recebimento confirmado por (nome) · (data)".<br>Guia de outra empresa → 404. A rota nova entrou na varredura de isolamento de `/api/cliente`. | D243, D244 |
| 5 | "Próximos prazos" do cliente | Só os pedidos de documento da equipe (com o prazo que ela definiu) e as guias publicadas. O mesmo filtro vale para o Calendário do cliente. A equipe ganhou o campo "Prazo para o cliente" no pedido.<br>Sem nada: "Nenhum prazo pendente com o escritório". | D245, D246 |
| 6 | Central de documentos dividida | Três seções na mesma página, com atalhos no topo:<br>• "Pedidos do escritório";<br>• "Meus envios" (Em análise / Aceito / Recusado);<br>• "Guias e documentos do escritório".<br>Os tipos de documento agora são cadastrados em **Cadastros → Tipos de documento** (Gestor e Admin), com 8 genéricos no seed. | D247, D248 |
| 7 | Notificações ao entrar | Uma janela com até 5 não lidas, "Ver todas" e "Marcar como lidas". Abre uma vez por sessão da aba. O cliente vê só as da empresa aberta. | D249 |
| 8 | Barra inferior no celular | Até 767 px. Itens por perfil, ação principal no meio e "Menu" numa folha que sobe de baixo. A barra respeita a área segura do iPhone. Tablet e computador ficaram iguais. | D250 |
| 9 | Tema claro/escuro | Claro, Escuro e Automático, no cabeçalho e no Menu do celular. A escolha fica no navegador (o padrão, que era o escuro, passou a ser o claro em 14/12, D309). Os mesmos componentes usam variáveis CSS diferentes. O `npm run contraste` confere os dois temas, e o `theme-color` não mudou. | D251 |

Repetições retiradas, como pedido na revisão:
- a seção "Prazos" da Minha carteira (a faixa substitui);
- a lista "Entregas atrasadas" da Gestão (os números continuam);
- o botão de confirmar duplicado quando a rotina tem um documento só.

**Arquivos novos desta sessão:**
- Migrations aditivas `20261207090000_guia_aberta` e `20261207100000_prazo_pedido_documento`.
- `shared/statusPrincipal.ts`.
- `server/src/modules/visaoGeral/vencimentos.service.ts`.
- Componentes `avisosAoEntrar`, `layout/barraInferior`, `listaPorEmpresa` (hoje `listaEmpresas`, D328), `seletorTema` e `vencimentos`.
- `web/src/lib/preferenciaTema.ts` e `web/public/tema-inicial.js`.
- A tela `TiposDocumento`.
- O e2e `20-ajustes-supervisor` (prints 260 a 286).
- Testes vitest:
  - `confirmarRecebimento`;
  - `empresasAgrupadas`;
  - `painelVencimentos`;
  - `tiposDocumentoCentral`;
  - `statusPrincipal`.

## 3. O que ficou pendente

**Depende do supervisor ou de outras pessoas** (detalhes em `docs/PILOTO.md`, seção 0):
- **P1:** tipo de plano da Hostinger ("Aplicação Node.js" ou VPS) e os dados da conta em `.env.producao.exemplo`.
- **P2:** dados do SMTP e do remetente (`SMTP_*`, `SMTP_FROM`, `EMAIL_TESTE`).
- **P3:** lista das 5 a 10 empresas do piloto e dos usuários de cada cliente.
- **P4:** arquivo original da logo (PNG transparente ou SVG). Hoje a imagem é provisória.
- Quem será o Administrador do portal e a data de início do piloto.
- **Lista real dos tipos de documento:** vem do responsável do fiscal. Cadastre pela tela **Cadastros → Tipos de documento**, não no código nem no seed.

**Técnico (conhecido, sem urgência):**
- O e2e `13-grupo-dividido` depende dos roteiros anteriores (o 01 monta as exceções do grupo). Ele passa na suíte completa e falha se rodar sozinho. Isso já era assim antes desta sessão.
- O e2e `10-bloco-8-3-8-6` (cenário do selo "Novo") também depende dos anteriores. Rodando só ele, a rotina escolhida ainda tem a guia "Novo" do seed; abrir a rotina marca essa guia como vista, e o contador fica 1 abaixo do esperado. Na suíte completa, os roteiros anteriores já abriram essa guia. Conferido em 11/12: falha igual com e sem as mudanças do dia.
- **As falhas de teste que dependiam do dia acabaram em 16/12 (D330).** O "hoje" dos testes é sempre 10/12/2026 (`e2e/relogio.cjs`). Conferido também com o computador simulado 31 dias à frente: o vitest passa inteiro. As datas que o próprio banco grava (`@default(now())`) continuam com o dia real: não compare uma delas com o "hoje" num teste.
- **Roteiro e2e 12 (isolamento), corrigido em 16/12.** Ao trocar de empresa no seletor, ele às vezes lia a tela no instante entre a troca do endereço e o redesenho, e acusava a empresa anterior. Medido, com a empresa nova sem responder: a anterior sai em 12 a 26 ms (cerca de 200 ms com o processador 6 vezes mais lento) e não volta, igual antes e depois da D332. Não é vazamento entre empresas. O teste agora dá até 2 s para ela sair, com a resposta da nova ainda presa.
- **Filtro "Não lidas pelo cliente" (D331): dúvidas de regra para quem responde pelo projeto.** O filtro está pronto, e em cada ponto foi adotada a opção que não esconde pendência ou que segue uma regra já decidida:
  1. **Várias pessoas na mesma empresa.** Basta **uma** confirmar, como na confirmação de recebimento (D244). A tela da rotina continua mostrando quem falta. Exigir todas deixaria a rotina na lista por causa de quem nunca entra no portal.
  2. **Aviso marcado como lido pelo sino, sem "Li e estou ciente".** Continua na lista (D277). Só que a janela de entrada mostra apenas as não lidas, e depois disso o cliente **não tem mais onde confirmar** aquele aviso: a rotina só sai se outra pessoa da empresa confirmar. Decidir se a leitura pelo sino passa a valer ou se a tela Notificações ganha o "Li e estou ciente".
  3. **Guia com recebimento confirmado, mas com o aviso dela sem "Li e estou ciente".** Continua na lista.
  4. **Aviso de algo que já se resolveu** (guia cancelada ou substituída, documento já enviado). Continua na lista até alguém confirmar o aviso.
  5. **Empresa sem usuário no portal.** A guia publicada fica na lista, porque ninguém a confirmou.
- **Dois defeitos visuais antigos foram corrigidos só na área da gestão (D300)**, porque a do Fiscal não podia mudar. Nas telas dele, sobram cerca de 1.200 px vazios no fim de Divergências, e as duas abas da Conferência se encostam em 390 px. Para corrigir lá também, tire o `[data-area='gestao']` das regras `.cabecalho-fixo` e `[role='tab']` em `web/src/index.css`.
- Fora do escopo, a pedido: PWA (é de outra pessoa), WhatsApp, integração direta com o gestor/Domínio, parcelamentos detalhados e monitor de consistência fiscal. Os dois últimos aparecem como "Em breve" no menu.

- **Item 3 e os pontos do levantamento que ficaram para depois:** veja a seção 2.
- **Auditoria de integração:** a pausada em 10/12 foi retomada e concluída em 17/12. Veja [`docs/AUDITORIA_INTEGRACAO.md`](AUDITORIA_INTEGRACAO.md). O material de 10/12 continua em `backups-auditoria-pausada-10-12/`.

**Próximo passo sugerido:** conferir as telas novas no navegador (roteiro em `docs/ROTEIRO_VERIFICACAO.md`: 1.2a, 1.5 a 1.5e, 1.7a a 1.7d, 2.4, 3.2, 4.2e a 4.2l, 4.7a, 5.2 a 5.2e, 5.3, 5.3a, 5.3c, 5.3g, 5.3i a 5.3l, 5.3n, 5.4, 5.5, 5.7a a 5.7g, no celular, e 6.6b a 6.6h, com o 6.6d1). Depois, terminar o item 3 a partir do branch `wip-cliente-10-12` e, com os PENDENTES respondidos, seguir `docs/PILOTO.md`.

## 4. Decisões que mais pesam no dia a dia

A lista completa, numerada, está em `DECISOES.md`. Para número novo, use a faixa da sua área em `docs/DIVISAO.md`. O último print usado é o **468**.

- **Isolamento:** recurso de outra empresa responde **404**, nunca 403, para não revelar que existe. Toda rota nova de `/api/cliente` entra em `server/tests/isolamento.empresas.test.ts`.
- **Carteira do Fiscal (D252):** o Fiscal vê e opera só a própria carteira, e o que é de outra carteira responde **404**. Rota interna nova precisa usar `restritoACarteira`, `exigirEmpresaVisivel` e `podeOperarRotina` (em `acesso.service.ts`) e entrar na varredura de `server/tests/carteiraFiscal.test.ts`.
- **O cliente nunca vê status internos.** Ele vê só as etapas na linguagem dele: Enviar documentos, Escritório trabalhando, Guia disponível, e Pago ou Recebimento confirmado (D357).
- **Tema:** quem nunca escolheu fica no claro (D309). Cor nova só como token em `web/src/index.css`, nos dois temas, e precisa passar no `npm run contraste`.
- **Grupo pelo número (D314):** "G54" só nas telas da equipe. O número do grupo, o telefone da empresa e a situação da competência são internos: nenhuma rota de `/api/cliente` os devolve.
- **Celular:** a barra inferior vai até 767 px; o tablet (768 a 1023 px) usa a gaveta; o computador, o menu lateral. Alvos de toque têm no mínimo 44x44 px, e nada pode ter rolagem lateral de 360 a 1920 px (o e2e `11-responsividade` confere).
- **Gestor não opera (D319):** acompanha, distribui as carteiras e cuida do cadastro. Permissão nova de operação não entra no perfil dele; `server/tests/perfilGestor.test.ts` confere a lista.
- **Telas da equipe com duas versões (D296):** o Painel, Empresas, Rotina, Divergências e outras servem ao Fiscal e à gestão. Mudança só da gestão passa por `useGestao()` ou por `[data-area='gestao']` no CSS. O e2e 39 confere que o Fiscal continua com as telas dele.
- **Na Central do cliente, "Recusado"** é o "complemento solicitado" pela equipe.
- **"Outro documento"** (o envio avulso do cliente) não pode ser renomeado nem desativado.

## 5. Montar a outra máquina

Versões usadas aqui: **Node v26.14.0** e **npm 11.21.3**. O mínimo do projeto é Node 20.19. Use a mesma versão ou uma recente.

Copiando a pasta inteira:
1. **Não leve `node_modules/` nem `dist/`.** Eles têm binários desta máquina (Prisma, argon2, esbuild). Rode `npm install` na nova máquina; ele também gera o Prisma Client.
2. **O `.env` vai junto com a pasta** (fica fora do git). Sem ele, copie `.env.example` para `.env` e gere uma `CHAVE_CRIPTOGRAFIA` nova. Nesse caso recrie o banco de demonstração (passo 4), porque os segredos de MFA do banco antigo foram cifrados com a chave antiga.
3. **`amostras-das/` tem guias REAIS de clientes.** Só leve se precisar do `npm run das:diagnostico`; o resto do sistema não usa essa pasta. As pastas `backups-*`, `storage*` e `pacote/` também são opcionais.
4. Banco de demonstração novo: `npx prisma migrate deploy` e depois `npm run seed`. O seed apaga o banco configurado, então faça antes uma cópia do `prisma/dev.db` que existir.
5. Suba com `npm run dev` (ou `npm run dev:reiniciar`) e abra http://localhost:5173.
   - Equipe: `/equipe/login`. Clientes: `/login`.
   - Senha de todos os usuários do seed: `Gcf@2026Teste`. A tabela de e-mails está no README.
6. Para conferir, rode `npm run typecheck`, `npm test` e `npm run contraste`. Se quiser, rode também o `npm run e2e`; na primeira vez, instale o navegador com `npx playwright install chromium`.

Clonando pelo git em vez de copiar: o clone vem sem `.env`, bancos e arquivos. Siga os passos 2, 4 e 5.

## 6. Comandos do dia a dia

| Comando | Para quê |
|---|---|
| `npm run dev` | API (porta 3000) + interface (porta 5173) |
| `npm run dev:reiniciar` | Encerra **só** os Node deste projeto, regenera o Prisma Client e sobe o dev. Opções: `-- -NovaJanela`, `-- -SemIniciar`, `-- -Simular`. |
| `npm run typecheck` | Tipos do servidor e da interface |
| `npm test` | Vitest (banco próprio `prisma/test.db`) |
| `npm run e2e` | Build + Playwright (banco próprio `prisma/e2e.db`, porta 3100). Prints em `e2e/prints/`, logs em `e2e/logs/`. |
| `npx playwright test e2e/20-ajustes-supervisor.spec.ts` | Um roteiro só (rode antes `npm run build`) |
| `npm run contraste` | Contraste dos dois temas (`-- --markdown` gera a tabela) |
| `npx prisma migrate dev --name <nome>` | Migration nova, **só aditiva** |
| `npx prisma migrate deploy` + `npm run seed` | Recriar o banco de demonstração (com backup antes) |
| `npm run pacote` | Build + ZIP de deploy em `pacote/` |
| `npm run backup` / `backup:listar` / `backup:restaurar -- <pasta>` | Backup e restauração (precisa do build) |
| `npm run verificar-producao` | Confere a configuração de produção sem mostrar segredos |

Ao terminar cada bloco de trabalho:
1. Rode o vitest e os e2e do bloco.
2. Atualize `DECISOES.md`, `README.md`, `docs/API.md` e `docs/ROTEIRO_VERIFICACAO.md`, se aplicável.
3. Ao fim de tudo, rode `typecheck`, `test`, `e2e`, `contraste` e `pacote`.

## 7. Regras de segurança do projeto

As regras completas, com as pegadinhas do Windows, estão no [`CLAUDE.md`](../CLAUDE.md). O essencial:

1. **Isolamento por empresa:** uma empresa nunca vê, recebe nem altera dados de outra. Isso vale para rotas, notificações (`?empresaId=`), downloads e e-mails.
2. **Nenhum dado real** em código, testes, seed, prints, documentação ou git. Use só dados sintéticos. Nada de `amostras-das/` sai da pasta, e o CNPJ vai mascarado em qualquer saída.
3. **Não mexer no PWA/manifest** (nem no `theme-color`) **nem no TEXTO dos e-mails** (`server/src/modules/notificacoes/templates.ts`). São de outras pessoas.
4. **Evoluir, não reconstruir.** As migrations são só aditivas.
5. **Reiniciar com `npm run dev:reiniciar`.** Nunca encerre todos os `node.exe`.
6. **Nunca** use `prisma migrate reset` / `npm run db:reset` sem autorização explícita. Faça backup do `dev.db` antes de recriar.
7. **Commit só quando pedido.** Nunca versione `.env`, bancos, `storage*`, backups, pacotes ou `amostras-das/` (o `.gitignore` já cobre).
8. As credenciais do seed **nunca** vão para produção; o seed se recusa a rodar com `NODE_ENV=production`.
