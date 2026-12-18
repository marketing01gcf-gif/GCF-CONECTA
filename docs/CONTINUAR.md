# Como continuar o projeto (passagem de máquina)

Para: quem for retomar o GCF Conecta em outro computador, sem a conversa anterior com o Claude Code. Leia junto com o [`CLAUDE.md`](../CLAUDE.md) da raiz, que tem as regras.

Atualizado em 17/12/2026, no fim do dia (ponto de parada no meio da correção dos críticos da auditoria: leia a seção 0 primeiro). Antes: "Meus envios" do cliente por situação, D344; celular do Fiscal, D341–D343; Análise de documentos redesenhada, D340; cartões da Gestão que abrem o Painel, D339; auditoria de integração concluída). Antes: celular da gestora (D336–D338); login em duas colunas, dia do calendário num cartão e menu da gestora sem o Painel (D333–D335); tema claro em azul clarinho (D332); filtro "Não lidas pelo cliente" (D331); testes com data fixa (D330); visual azul (D326–D329).

---

## 0. Ponto de parada (18/12/2026)

> **Atualização de 18/12/2026, no envio para o GitHub**
> - O projeto agora tem remoto: `marketing01gcf-gif/GCF-CONECTA`, público. Três pessoas trabalham nele: veja `docs/DIVISAO.md`.
> - Os críticos que a seção 0.3 lista como fila já têm commit: D351 (`37527d6`), D352 (`c41677c`), D354 (`b0991b2`), D355 (`c5da952`), D356 (`8168233`), D357 (`0e26ce5`) e D358 (`7bdfef6`).
> - Não há registro aqui de que os testes da seção 0.4 tenham rodado depois disso.
> - Os códigos dos commits mudaram no envio, e os documentos já trazem os novos. Quem tem a cópia antiga deve baixar o projeto de novo do GitHub, sem juntar as duas.

Em andamento: a **correção dos 9 críticos da auditoria** (`docs/AUDITORIA_INTEGRACAO.md`), um commit por item. A fila do que falta está na seção 0.3.

### 0.1 Concluído

| O quê | Commit | Testes |
|---|---|---|
| **D344 — "Meus envios" do cliente** (pedido F) | `2394880` | vitest, contraste e e2e completa em 17/12 (4 falhas do roteiro 55, pelo defeito da linha de baixo) |
| Conferência: caixa "Marcar" com toque de 44 px no celular | `d914042` | **falta** confirmar no roteiro 55, na e2e completa do fim |
| **Item 1 do T.I., guia paga fica guardada (D345–D350)** | `d90f19e` | roteiro e2e 58 passou em 18/12 sem ajuste (prints 422 a 424) |
| **Item 3 e complemento B, rotinas da empresa só do Administrador (D353)** | `05e79a5` e o commit dos docs | roteiros e2e 24 e 42 passaram em 18/12 (prints 425 e 426) |

Em 18/12: typecheck sem erros; vitest completo, 61 arquivos e 470 testes; roteiros 24, 42 e 58, 15 cenários.

### 0.3 Na fila, nesta ordem

Os pedidos estão por extenso na conversa de 17/12; o resumo:

1. **Fim da D344:** só falta confirmar a caixa da Conferência no roteiro 55. Ele só pega o defeito se houver guia **aguardando conferência na carteira da Ana**, o que acontece na e2e completa (algum roteiro anterior importa a guia da Farmácia São Francisco). Rodar a e2e completa no fim resolve.
2. **Críticos que faltam** (números de decisão já combinados):
   - **D351 — A-9, prazo do cliente:** vale o prazo do pedido; sem prazo, a data da rotina. A mesma regra no Início, Documentos, Meus envios, rotina, calendário e avisos (`atraso.ts`, `cliente.service.ts`, `documentos.service.ts` `prazoEnvio`, `calendario.service.ts`, `jobs/alertas.ts` "prazo-docs", `Dashboard.tsx`, `RotinaDetalhe.tsx`, `CentralDocumentos.tsx`).
   - **D352 — A-1, aceitar × pedir complemento:** só a primeira ação vale; a segunda recebe 409 "Este documento já foi analisado por <nome>" e a tela recarrega. Atualização condicional (só muda se ainda estiver EM_ANALISE); clique duplo em "Aceitar" é uma linha só na auditoria. Pedir complemento num documento já aceito precisa de um campo explícito na API (hoje é permitido; `e2e/apoioEnvios.ts` usa isso).
   - **D354 — D-25, empresa e grupo:** campo "Grupo" com 3 opções (grupo existente "G + número", novo grupo, empresa solitária); ao pôr a empresa num grupo com usuários do cliente com acesso ao grupo, confirmar com "Estas pessoas passarão a ver esta empresa: <lista>"; auditar; a regra fica no serviço, para a importação usar.
   - **D355 — números de atalho:** contam todas as competências, e o link abre o Painel com "Todas" (o Painel precisa aceitar `competencia=todas`); inclui o V2 de "Divergências críticas".
   - **D356 — complemento A, prazo do comprovante:** 5 dias corridos depois do vencimento, numa constante única (já existe: `DIAS_PRAZO_COMPROVANTE` em `shared/guias.ts`, com `prazoDoComprovante`, `esperaComprovante` e `comprovanteAtrasado`). Falta: "Envie o comprovante até DD/MM" na guia do cliente; "Comprovante atrasado" para o cliente e o fiscal; filtro e contadores do fiscal e da gestora (só consulta); lembrete diário perto do fim do prazo (reusar o tipo de aviso GUIA_VENCIDA, porque os tipos ficam em `templates.ts`, que não se mexe).
   - **D357 — GN7, nomes de "concluída":** "Guia disponível", "Recebimento confirmado" e "Pago" em todas as telas.
   - Para cada um: teste que falha antes e passa depois, commit por item (autor Jhonatta Evaristo), marcar na tabela "Situação da correção dos críticos" da AUDITORIA e no fim um resumo curto em português simples para cliente, fiscal e gestora.
3. **Depois dos críticos — tirar "Por tributação" da Análise de documentos (D358):** a tela fica só com a fila "Aguardando análise", sem faixa de abas, para o Fiscal e o Administrador; `?aba=tributacao` abre a fila sem erro e sem criar histórico; o cálculo do servidor fica, e a visão vai para a Gestão do escritório, só consulta, num bloco recolhido "Documentos por tributação", com os mesmos números; ajustar os e2e 35, 53, 55 e a varredura do celular e os docs; celular sem rolagem lateral, toques de 44 px, contraste AA.

### 0.4 Testes que faltam rodar

- no fim de tudo: `npm run e2e` completo, `npm run contraste` e `npm run pacote`.

---

## 0A. Dev 1: área do cliente

Cada pessoa mexe só na própria seção. Ordem combinada com o responsável: **(1)** nova tela Início, **(2)** portal instalável como aplicativo (PWA: manifest, ícones e tela sem internet), **(3)** aplicativo nativo na Play Store e na App Store.

O Dev 1 cuida das **funcionalidades** da área do cliente. O acabamento visual (design e layout) fica com outro desenvolvedor, por decisão de 18/12/2026.

| Item | Situação | Ramo |
|---|---|---|
| 1. Início novo do cliente (D400 a D402) | Pronto, esperando pull request | `cliente/inicio` |
| 2. PWA | Não começou | — |

As peças do ramo `wip-cliente-10-12` (seção 2, item 3) já foram aproveitadas aqui, adaptadas ao visual e às regras de hoje. O ramo antigo não precisa mais ser usado.

**Achados da auditoria que o cliente ainda sente** (conferidos no código em 18/12/2026; o responsável escolhe quais entram):

| Achado | O que acontece hoje |
|---|---|
| B-17 | Depois de pedir uma nova guia, a rotina continua em "Depende de você" |
| GN6 | Pagamento recusado com a guia já vencida: a tela pede para informar de novo e também para solicitar outra guia |
| B-12 | Pedir nova guia para uma guia já substituída responde que ela "ainda pode ser usada" |
| A-15 | O aviso de documento abre Documentos na competência mais recente, não na do pedido |
| E-32 | O acesso aprovado só aparece depois de recarregar a página |
| GN12 | Baixar uma guia cancelada fala em falta de permissão, e não em cancelamento |
| B-5 | Confirmar o recebimento em dobro responde com uma mensagem técnica |
| DN3 | A resposta de Documentos ainda traz o nome dos comprovantes de pagamento para o perfil Administrativo (a tela não mostra mais) |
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
- **Auditoria de integração (17/12):** concluída, só leitura. O relatório está em [`docs/AUDITORIA_INTEGRACAO.md`](AUDITORIA_INTEGRACAO.md): 99 problemas (9 críticos, 43 médios, 47 baixos), com as decisões que ele pede. Nada foi corrigido.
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

A lista completa, numerada, está em `DECISOES.md`. A próxima decisão é a **D345**, e o último print usado é o **421**.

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
