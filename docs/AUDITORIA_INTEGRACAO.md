# Auditoria de integração — GCF Conecta

**Data:** 17/12/2026. Retoma a auditoria pausada em 10/12/2026. O material de 10/12 está em `backups-auditoria-pausada-10-12/` (fora do git) e na seção "Ajustes visuais (10/12, 16h)" do `docs/CONTINUAR.md`.

**Escopo:** só leitura. Nenhum código, tela, banco ou teste foi mudado. Este arquivo é a única mudança no projeto. Nada aqui foi corrigido: o relatório serve para decidir.

**Pergunta:** as partes conversam certo entre si? Seis frentes:
1. documentos;
2. guias;
3. avisos;
4. contadores;
5. permissões;
6. isolamento.

## Resumo

**99 problemas: 9 críticos, 43 médios e 47 baixos.** O isolamento entre empresas e a carteira do Fiscal resistiram a todas as tentativas ao vivo. Os críticos estão em guias pagas, em prazos mostrados ao cliente, numa permissão do Gestor e na inclusão de empresa em grupo.

### Críticos (9), do mais grave para o menos grave

Todos os nove foram reproduzidos ao vivo na API do servidor do e2e (porta 3100, `prisma/e2e.db`, seed sintético).

| # | Problema | Onde (principal) | O que a sondagem ao vivo mostrou |
|---|---|---|---|
| 1 | **D-25** — Pôr uma empresa num grupo dá acesso imediato ao Administrador do grupo do cliente, sem aviso nem confirmação | `server/src/modules/acesso/acesso.service.ts:43-56` | O Gestor pôs a Academia Corpo em Forma (sem grupo) no Grupo Exemplo. A resposta foi 200, sem aviso. grupo@cliente.local passou de 4 para 5 empresas e abriu o painel dela (200). |
| 2 | **B-1** — Uma guia nova substitui, sem aviso, uma guia já paga | `server/src/modules/pagamentos/pagamentos.service.ts:181-200` | A guia G4 tinha comprovante anexado. A G5 a substituiu (201). A G4 saiu de "Pagamentos a conferir" (4 → 3). O cliente vê só a G5, como "não paga", com "Baixe a guia… depois de pagar, informe o pagamento". |
| 3 | **GN2** — Cancelar uma guia paga: sem bloqueio, sem aviso, e o pagamento some | `server/src/modules/entregas/entregas.service.ts:351-377` | O cancelamento da guia paga respondeu 200. "A conferir" caiu de 4 para 3, e o sino do cliente não mudou. A rotina voltou sozinha para "Em andamento". O cliente deixou de ver a guia e o pagamento que informou. |
| 4 | **GN3** — Cancelar uma guia já substituída devolve a anterior como válida | `server/src/modules/entregas/entregas.service.ts:359` | Montamos a cadeia A → B → C e cancelamos a B. A guia A voltou a valer, e o cliente vê A e C como válidas. |
| 5 | **GN1** — O calendário do cliente esconde "Guia vence" depois do "Confirmar recebimento", mesmo sem pagamento | `server/src/modules/calendario/calendario.service.ts:116` | No Parcelamento da Alfa, o cliente abriu a guia e confirmou o recebimento sem pagar. O evento GUIA_VENCE veio com `concluido: true`, e a tela tira os concluídos (D274). O Início continua cobrando a mesma guia. |
| 6 | **E-21** — O lembrete diário "Vencimento próximo" lembra guia paga e esquece a recebida e não paga | `server/src/jobs/alertas.ts:71-74` | Ao rodar o job, a guia G2, já paga, entrou no lembrete. A outra metade está no código: só entram rotinas "Disponível". Uma guia com recebimento confirmado e sem pagamento não é lembrada. |
| 7 | **A-9** — O cliente vê "Prazo de envio vencido" pela data da rotina, não pelo prazo do pedido | `server/src/modules/rotinas/atraso.ts:40-42`; `web/src/pages/cliente/Dashboard.tsx:131-132` | Pedido à Beta com prazo em 20/12. O painel do cliente devolve `documentosEmAtraso: true` e a tela mostra "Envie até 07/12" (a data da rotina). |
| 8 | **A-1 / E-27 / D-23** — Aceitar e pedir complemento ao mesmo tempo: um desfaz o outro | `server/src/modules/documentos/documentos.service.ts:438-477` | Em 3 de 3 rodadas, Ana aceitou enquanto o Administrador pedia complemento. As duas respostas foram 200. O pedido terminou em "Complemento solicitado", e o aceite sumiu sem aviso. |
| 9 | **DN2** — O Gestor muda a etapa de rotinas e aceita documentos pela edição da empresa | `server/src/modules/empresas/empresas.rotas.ts:178-188` → `documentos.service.ts:113-151` | O Gestor ligou "Pedir documentos pelo portal" com "Aplicar nas rotinas abertas" na Construtora Lençóis (200). O ISS passou de "Documentos em análise" para "Aguardando cliente", e cliente4@cliente.local recebeu "Documentos pedidos pelo escritório". |

#### Situação da correção dos críticos (17/12/2026)

As decisões do T.I. estão em `DECISOES.md`, a partir da D345. Cada crítico corrigido tem um teste que falhava antes e passa agora.

| Crítico | Situação | Decisão | Teste |
|---|---|---|---|
| B-1 (e B-13) | **Corrigido.** Guia paga não é substituída: 409; a guia nova entra ao lado, como complementar. O cliente não informa pagamento em guia substituída | D345 | `guiasPagas` (vitest); roteiro e2e 58 |
| GN2 | **Corrigido.** Guia paga não é cancelada: 409, botão desabilitado com o motivo | D346 | `guiasPagas`; roteiro e2e 58 |
| GN3 | **Corrigido.** Cancelar a guia nova não reativa a antiga | D347 | `guiasPagas` e `pagamentos` |
| GN1 | **Corrigido.** "Guia vence" fica no calendário até o pagamento ser informado | D349 | `calendarioGuia` |
| E-21 | **Corrigido.** O lembrete vai só para guias publicadas e não pagas | D350 | `lembreteVencimento` |
| A-9 | **Corrigido.** O cliente vê um prazo só: o do pedido e, sem ele, a data da rotina, no Início, na rotina, em Documentos, no calendário e no lembrete | D351 | `prazoCliente` (vitest); roteiro e2e 59 |
| A-1 / E-27 / D-23 | **Corrigido.** Só a primeira análise vale; a segunda recebe 409 "Este documento já foi analisado por <nome>", e a tela recarrega. Clique duplo não repete auditoria nem aviso | D352 | `analiseConcorrente` (vitest); roteiro e2e 60 |
| DN2 | **Corrigido.** "Aplicar nas rotinas abertas" e as rotinas da empresa são só do Administrador: 403 para o Gestor, antes de gravar. Ele continua editando o cadastro | D353 | `perfilGestor` e `pedirDocumentosPortal`; roteiros e2e 24 e 42 |
| D-25 | **Corrigido.** Pôr (ou reativar) uma empresa num grupo mostra quem passará a ver os dados e só grava com a confirmação, com auditoria; vale também na ficha do grupo e na importação | D354 | `acessoGrupo` (vitest); roteiro e2e 61 |
| A-11 / C-9, C-10 / E-24, CN1, V1 e V2 (médios e baixo, decididos junto) | **Corrigido.** Os números de atalho contam todas as competências, e o link abre o Painel com "Todas as competências" e a mesma regra | D355 | `atalhosCompetencias` e `cartoesGestao` (vitest); roteiros e2e 51 e 62 |
| Complemento A do T.I. (prazo do comprovante; não era achado) | **Feito.** O cliente envia o comprovante até 5 dias depois do vencimento. Depois disso, "Comprovante atrasado" para o cliente, o Fiscal e a Gestora (só consulta), com filtro, contadores e lembrete diário | D356 | `prazoComprovante` (vitest); roteiro e2e 63 |
| GN7 (baixo, decidido junto) | **Corrigido.** "Concluída" saiu das telas. Cada situação tem um nome só: "Guia disponível", "Recebimento confirmado" e "Pago". O cartão da Gestão diz quantas já foram confirmadas, e o número bate com os dois cartões do Painel | D357 | `statusPrincipal`, `etapaCliente` e `visaoGeral` (vitest); roteiro e2e 64 |

**Achados menores da área do cliente, corrigidos pelo Dev 1 em 18/12/2026:**

| Achado | Situação | Decisão | Teste |
|---|---|---|---|
| A-15 | **Corrigido.** O aviso de documento abre Documentos na competência do pedido | D403 | `correcoesCliente` (vitest); roteiro e2e 71 |
| GN12 | **Corrigido.** Guia cancelada: a mensagem diz que foi cancelada, e a tela do cliente se atualiza | D404 | `correcoesCliente`; roteiro e2e 71 |
| B-5 / E-31 | **Corrigido.** Confirmar em dobro responde bem nas duas vezes e grava uma | D405 | `correcoesCliente` |
| DN3 | **Corrigido.** O comprovante de pagamento saiu da resposta de Documentos | D406 | `correcoesCliente` |
| E-32 | **Corrigido.** O acesso aprovado aparece em até um minuto, sem recarregar | D407 | roteiro e2e 71 |

Junto com o item 1 do T.I. entrou também a D348: o comprovante é obrigatório para informar o pagamento, e a baixa ("Verificar pagamento") só acontece com o comprovante.

### O que funciona de ponta a ponta (conferido ao vivo)

- **Isolamento entre empresas:** a Beta tentou 11 vezes chegar a dados da Alfa e recebeu 404 em todas:
  - ficha, painel e rotina;
  - arquivo e confirmação de entrega;
  - envio num pedido da Alfa;
  - lista e contagem de avisos (`?empresaId=`) e calendário;
  - marcar como lido e "Li e estou ciente".

  A varredura automática (`server/tests/isolamento.empresas.test.ts`) cobre as 19 rotas de `/api/cliente`.
- **Carteira do Fiscal:** o Bruno tentou 16 vezes chegar à Alfa, que é da Ana. Recebeu 404 ou a Alfa ficou fora da lista em todas:
  - ficha, rotina e mudança de etapa;
  - aceite, cancelamento e arquivo;
  - histórico de responsabilidade;
  - Painel, fila de documentos e calendário;
  - lista de Empresas e sugestões de busca;
  - Divergências, Conferência, guias importadas e Minhas atividades.
- **Perfis:**
  - o Gestor não opera: 15 tentativas de operação deram 403, e consulta, Indicadores e download continuam liberados;
  - o Fiscal não administra: 8 tentativas deram 403;
  - o Financeiro não abre documentos, e o Administrativo não vê guias nem pagamentos;
  - o cliente não usa a API da equipe, nem a equipe a do cliente (403).
- **Documentos:**
  - o pedido avisa as três pessoas da Alfa;
  - o envio entra na fila da Análise e avisa os responsáveis;
  - com todos os obrigatórios enviados, a rotina passa sozinha a "Documentos em análise", e o cliente vê "O escritório está conferindo".
- **Guias:**
  - publicar exige "Em andamento";
  - confirmar sem abrir é recusado ("Abra ou baixe o documento antes…");
  - pagamento com comprovante → Minhas atividades → verificar → confirmar, e o cliente vê "Concluído".
- **Avisos:**
  - "Li e estou ciente" aparece para a equipe com o nome de quem confirmou;
  - marcar pelo sino não conta (D277);
  - a rotina sai de "Não lidas pelo cliente" quando todos os avisos dela foram confirmados (D331).
- **Contadores que batem** (Ana, 11/2026):

  | Contador | Telas comparadas | Números |
  |---|---|---|
  | Rotinas e status | Painel × Indicadores | 18 = 18 |
  | Documento não localizado | Gestão × Painel | 9 = 9 |
  | Prontos para envio | Gestão × Painel | 3 = 3 |
  | Apurações pendentes | Gestão × Painel | 12 = 12 |
  | Empresas | Gestão × Painel | 24 = 24 |
  | Documentos para analisar | Minhas atividades × Análise | 4 = 4 |
  | Guias para conferir | Minhas atividades × Conferência | 0 = 0 |
  | Vencimentos de dezembro ainda abertos | Calendário × Painel | 10 = 10 |

### Decisões que este relatório pede

O T.I. decidiu as seis em 17/12/2026 (D345 em diante, em `DECISOES.md`); o quadro "Situação da correção dos críticos" acima diz o que já foi corrigido.

1. **Guia paga** (B-1, GN2, GN3, B-13, B-15): ela pode ser substituída ou cancelada?
   - Sugestão: bloquear, ou pedir confirmação mostrando o pagamento;
   - e avisar o cliente.
2. **Prazo que vale para o cliente** (A-9, E-23, A-10): o do pedido ou a data da rotina? Sugestão: o do pedido, quando houver, no painel, no atraso e no lembrete.
3. **Gestor e "Aplicar também nas rotinas abertas"** (DN2): manter só para o Administrador, ou exigir a capacidade de operar.
4. **Grupo com Administrador do grupo** (D-25):
   - confirmar ao incluir empresa, mostrando quem passa a vê-la;
   - ou separar o grupo da carteira do grupo do cliente.
5. **Números de atalho** (A-11/C-9, C-10/E-24, CN1, V1, V2): que recorte vale?
   - contar só a competência do link;
   - ou o Painel ganhar "todas as competências".

   Hoje o número e a lista não batem.
6. **"Concluída"** (GN7): ela tem três sentidos (equipe, selo do Painel e cliente). Definir um nome para cada um.

### Médios (43)

- **A-3** — Aceite de versão que ninguém viu e envio x "recebido fora do portal" (seção 1, Documentos)
- **A-4** — Minhas atividades mostra o tipo, não o título do pedido (seção 1, Documentos)
- **A-5** — Rotina fica "Documentos em análise" com tudo aceito (seção 1, Documentos)
- **A-12** — Pedido da equipe aparece ao cliente como "Envio avulso ... Enviado em" (seção 1, Documentos)
- **A-13 / E-29** — Dois pedidos iguais da equipe (seção 1, Documentos)
- **A-14** — Pedido obrigatório em rotina já com guia publicada (seção 1, Documentos)
- **A-16** — Desligar com complemento pendente mostra "Aceito · Recebido e conferido" (seção 1, Documentos)
- **A-17** — Religar não devolve o obrigatório dispensado depois de um envio (seção 1, Documentos)
- **E-30** — Complemento em dobro (seção 1, Documentos)
- **DN3** — Comprovantes de pagamento aparecem como "arquivos enviados" na Central de documentos (seção 1, Documentos)
- **B-2** — "Confirmar recebimento" da rotina com as checagens fora da transação (seção 2, Guias)
- **B-3** — Guia já vencida publicada sem alerta (seção 2, Guias)
- **B-7** — Corrida "Anexar comprovante" × "Verificar pagamento" desfaz a verificação (seção 2, Guias)
- **B-12** — "Solicitar nova guia" numa guia já substituída diz que ela "ainda pode ser usada" (seção 2, Guias)
- **B-13** — O servidor aceita pagamento informado numa guia substituída, e ele some das listas (seção 2, Guias)
- **B-14** — Pedido de nova guia continua aberto depois de o cliente informar o pagamento (seção 2, Guias)
- **B-15** — Cancelar a guia deixa o pedido de nova guia órfão (seção 2, Guias)
- **B-16 / E-22** — "Encerrar sem nova guia" não avisa o cliente (seção 2, Guias)
- **B-17** — Depois de pedir a nova guia, a rotina continua em "Depende de você" (seção 2, Guias)
- **E-28 / B-9** — Comprovante em dobro (e variante a confirmar) (seção 2, Guias)
- **GN4** — A sugestão de substituição fica congelada na importação: no "Conferir e publicar" a guia pode sair sem substituir (seção 2, Guias)
- **GN5** — "Revisar e disponibilizar" pode alterar valor ou vencimento de uma guia que outra pessoa acabou de publicar (seção 2, Guias)
- **GN6** — Recusa de pagamento depois do vencimento: a tela manda pedir guia nova e também informar de novo (seção 2, Guias)
- **A-6 / E-25** — Empresa sem responsável, ninguém é avisado e o Gestor não acha mais o documento (seção 3, Avisos)
- **E-18** — Aviso aberto pelo sino nunca mais pode ser confirmado (seção 3, Avisos)
- **E-23** — Pedido com prazo sem prazo no aviso e sem lembrete próprio (seção 3, Avisos)
- **E-32** — "Acesso aprovado" invisível até recarregar (seção 3, Avisos)
- **B-6 / DN1** — "Lido pelo cliente" no item ignora um aviso mais novo ainda não lido (seção 3, Avisos)
- **C-3** — Divergência crítica em empresa sem responsável não avisa ninguém (seção 3, Avisos)
- **C-15** — Responsável bloqueado: o alerta é dado como enviado, mas ninguém recebe (seção 3, Avisos)
- **D-19** — Os alertas da equipe vão para um destinatário só (seção 3, Avisos)
- **D-27** — Bloquear um Fiscal com carteira não pede redistribuição (seção 3, Avisos)
- **A-11 / C-9** — "Aguardando o cliente" conta todas as competências, o link abre uma só (seção 4, Contadores)
- **C-10 / E-24** — Avisos diários de atraso e de prazo próximo abrem o Painel numa competência só (seção 4, Contadores)
- **CN1** — Gestão: "Abrir todas no Painel" da faixa abre com outro recorte (seção 4, Contadores)
- **V1** — Gestão: "Perto da data recomendada (N)" conta todas as competências, e "Ver todos" abre uma só (seção 4, Contadores)
- **B-4** — Conferência corta em 500 e "Marcar todas" quebra acima de 200 (seção 4, Contadores)
- **B-8** — Pagamentos e pedidos além de 8 não têm lista (seção 4, Contadores)
- **C-16** — Quem responde pela rotina aberta opera a rotina, mas recebe 404 na ficha da empresa (seção 5, Permissões)
- **D-20** — Quem responde só pela rotina não abre os arquivos dela (seção 5, Permissões)
- **D-26** — "Reprocessar demandas pendentes" conta itens de outras carteiras (seção 6, Isolamento e carteira)
- **D-17** — Trocar o responsável da empresa não muda as rotinas já abertas (seção 6, Isolamento e carteira)
- **D-18** — "Atribuir em lote" grava uma cópia do fiscal em vez de "seguir a empresa" (seção 6, Isolamento e carteira)

### Baixos (47)

- **A-2** — Clique duplo em "Aceitar" na tela da rotina (seção 1, Documentos)
- **A-7** — "Aceito" numa tela, "Recebido" na outra (seção 1, Documentos)
- **A-10** — A equipe não acompanha o prazo que deu ao cliente (seção 1, Documentos)
- **E-26** — "Pedir complemento" em documento dispensado pela empresa (seção 1, Documentos)
- **B-10** — Clique duplo em "Informar pagamento" fala em "outra pessoa" (seção 2, Guias)
- **B-18** — Duas pessoas encerrando o mesmo pedido (seção 2, Guias)
- **B-20** — Com duas ou mais guias válidas, a substituição marcada pode ser a errada (seção 2, Guias)
- **B-5 / E-31** — "Confirmar recebimento" de uma guia em dobro responde 409 técnico (seção 2, Guias)
- **GN9** — Abrir o detalhe da rotina marca como "Visualizado" a guia bloqueada que o cliente não consegue abrir (seção 2, Guias)
- **GN10** — Corrida "Solicitar nova guia" × substituição deixa um pedido aberto numa guia já substituída (seção 2, Guias)
- **GN11** — "Cancelar entrega" em dobro grava duas auditorias e sobrescreve o motivo (seção 2, Guias)
- **GN12** — Tela desatualizada: baixar uma guia cancelada responde "Seu perfil nesta empresa não permite acessar este arquivo." (seção 2, Guias)
- **A-8** — Aceite não avisa o cliente (seção 3, Avisos)
- **A-15** — Avisos de documentos abrem a Central sem a competência (seção 3, Avisos)
- **E-19** — Avisos de vencimento, guia vencida e prazo de documentos sem rotina ligada (seção 3, Avisos)
- **E-20** — `emailEnviadoEm` nunca é gravado (seção 3, Avisos)
- **E-33** — Troca de perfil reenvia "Acesso aprovado" (seção 3, Avisos)
- **E-34** — Aprovação automática com tipo de "solicitação" (seção 3, Avisos)
- **B-19** — Alerta diário de guia vencida sem ligação com a rotina e a guia (seção 3, Avisos)
- **GN8** — Filtro "Não lidas pelo cliente" (D331) prende guia paga sem confirmação e guia vencida bloqueada (seção 3, Avisos)
- **DN5** — Resumo "X de Y lido(s)" da gestão conta pessoas e corta em 50 (seção 3, Avisos)
- **DN6** — Aviso de quem perdeu o acesso prende a rotina no filtro (seção 3, Avisos)
- **DN7** — Pedido ou complemento em empresa sem ninguém que envia documentos (seção 3, Avisos)
- **DN8** — "Li e estou ciente" em aviso geral grava a empresa aberta na auditoria (seção 3, Avisos)
- **DN9** — Religar a opção reavisa pedidos avulsos que já estavam pendentes (seção 3, Avisos)
- **V2** — Gestão: "Divergências críticas" conta divergências de todas as competências e não tem lista que bata (seção 4, Contadores)
- **C-1** — Gestão: "Empresas sem movimento (N)" conta mais que o "Ver no Painel" (seção 4, Contadores)
- **C-6** — Painel: "Com divergência (N)" conta divergências só Informativas (seção 4, Contadores)
- **C-7** — Divergências: com o filtro "Tipo", os cartões de gravidade continuam contando todos os tipos (seção 4, Contadores)
- **C-13** — Minhas atividades: "Ver o Painel" em pagamentos e pedidos (seção 4, Contadores)
- **C-14** — Painel do Fiscal: o cartão "Empresas" fica ativo com outros filtros ligados (seção 4, Contadores)
- **DN4** — "Envios avulsos para analisar" conta pedidos da equipe e o link ignora o responsável (seção 4, Contadores)
- **CN2** — Empresas inativas: a Gestão as tira das contas, o Painel e o resto não (seção 4, Contadores)
- **CN6** — Indicadores escolhem a competência padrão por outra regra (seção 4, Contadores)
- **CN7** — "Guias para conferir": Minhas atividades e Conferência usam fórmulas diferentes (a confirmar ao vivo) (seção 4, Contadores)
- **CN8** — Calendário interno e Divergências abertas cortam em 5.000 sem avisar (seção 4, Contadores)
- **GN7** — "Concluída" quer dizer três coisas diferentes (parcialmente decidido: D34, D36, D102 e D240) (seção 4, Contadores)
- **B-11** — Contadores de Minhas atividades ficam velhos depois de agir na rotina (seção 4, Contadores)
- **C-4** — Resolver divergência não atualiza as outras telas (seção 4, Contadores)
- **D-21** — Trocar o responsável na rotina não atualiza as outras telas (seção 4, Contadores)
- **C-2** — Marcar "sem movimento" duas vezes em paralelo gera duas auditorias (seção 4, Contadores)
- **C-5** — Vincular a mesma demanda em paralelo aplica a situação duas vezes (seção 4, Contadores)
- **CN5** — Painel: "Voltar à reconciliação" perde o filtro de responsável (seção 4, Contadores)
- **CN3** — O Fiscal abre pela URL telas de administração com botões que a API recusa (seção 5, Permissões)
- **D-22** — Ficha de grupo dividido vista pelo Fiscal diz "Responsável único" (seção 5, Permissões)
- **CN4** — A atribuição em lote e a abertura da competência copiam um responsável que não pode operar (seção 6, Isolamento e carteira)
- **D-24** — Duas trocas de responsável em paralelo registram o mesmo "anterior" (seção 6, Isolamento e carteira)

## Como foi feita

- **Leitura do código em três frentes:**
  - documentos e avisos;
  - guias e pagamentos;
  - contadores, carteira e permissões.

  Cada achado de 10/12 foi conferido contra o código de hoje.
- **Sondagens ao vivo na API do servidor do e2e:**
  - servidor: `node e2e/servidor.mjs`, porta 3100;
  - banco: `prisma/e2e.db`, com o seed sintético;
  - "hoje" fixo em 10/12/2026 (`e2e/relogio.cjs`);
  - usuários: os do seed, com a senha `Gcf@2026Teste`;
  - os scripts ficaram fora do projeto;
  - o `prisma/dev.db` não foi tocado.
- **As sondagens gravaram no `prisma/e2e.db`:**
  - pedidos, guias, pagamentos e avisos;
  - a Academia Corpo em Forma no Grupo Exemplo;
  - a Construtora Lençóis com "Pedir documentos" ligado.

  O próximo `npm run e2e` recria esse banco do zero. Os números "ao vivo" acima são desse banco. Os da seção 4 são do seed recém-criado, antes das outras sondagens.
- **Placar dos achados de 10/12:**
  - documentos e avisos: 31 continuam e 3 mudaram;
  - guias: 20 continuam;
  - contadores e carteira: 24 continuam, 2 foram corrigidos (C-11, pela D317, e C-12) e 1 foi decidido (C-8, D298).
- **Achados novos:** 9 em documentos e avisos, 12 em guias, 8 em contadores e carteira, e 2 só nas sondagens (V1 e V2).
- **Duplicados:** os achados repetidos entre as frentes foram juntados num só, com os dois números no título (por exemplo, "A-1 / E-27 / D-23").

## Como ler

- **Números de 10/12:**
  - A = documentos;
  - B = guias;
  - C e D = contadores, carteira e permissões;
  - E = avisos.
- **Números novos (17/12):**
  - DN = documentos e avisos;
  - GN = guias;
  - CN = contadores e carteira;
  - V = só nas sondagens.
- **Gravidade:**
  - **crítico:** dado de uma empresa para quem não deve, permissão indevida, dinheiro (guia paga, vencimento) ou informação errada de prazo ao cliente;
  - **médio:** números ou telas que não batem, aviso que não chega, decisão sobrescrita sem dano direto;
  - **baixo:** cosmético, raro, duplicidade só na auditoria, ou falta de funcionalidade.
- **Cada problema traz:**
  - **Onde** (arquivo:linha do código de hoje);
  - **Como reproduzir** (usuários do seed);
  - **Gravidade**;
  - **Sugestão**.
- **Ordem:** dentro de cada frente, os críticos vêm primeiro.

## 1. Documentos: pedido do fiscal → envio do cliente → aparece para o fiscal → aceito → etapa muda

### O que a sondagem ao vivo mostrou

Rotina "Simples Nacional / DAS" 11/2026 da Alfa, com fiscal1@gcf.local (Ana) e responsavel@alfa.local:

| Passo | Resultado |
|---|---|
| Ana pede um documento obrigatório com prazo | 201. A rotina continua "Aguardando cliente". |
| O cliente vê o pedido | Aparece na Central de documentos. O aviso "Novo documento solicitado" chega às 3 pessoas da Alfa (Adm. do grupo, Responsável e Administrativo). |
| O cliente envia o arquivo | 201. O pedido passa a "Em análise" e entra na fila da Análise da Ana. Pelo código (`documentos.service.ts:244-250`), o aviso "Novo documento" vai ao responsável da rotina e ao da empresa, com link para `/interno/documentos`. |
| Ana aceita um dos pedidos | 200. A rotina não muda, porque ainda faltam obrigatórios. |
| O cliente envia todos os obrigatórios | A rotina passa sozinha a "Documentos em análise". O cliente vê "Escritório trabalhando — Recebemos seus documentos". |
| Ana aceita todos | A rotina continua em "Documentos em análise" até a Ana iniciar a apuração (é o A-5). |
| Aceitar e pedir complemento ao mesmo tempo (Ana × Administrador), 3 rodadas | Nas 3, as duas respostas foram 200. O pedido terminou em "Complemento solicitado", e o aceite foi perdido sem aviso (A-1). |
| Pedido à Beta com prazo em 20/12, numa rotina que começa em 07/12 | O painel e o detalhe do cliente devolvem `documentosEmAtraso: true` com `inicioPrevisto` 07/12. O item da Central traz `prazo` 20/12 (A-9). |

### Problemas encontrados

#### A-1 / E-27 / D-23 — Aceitar e pedir complemento ao mesmo tempo, um desfaz o outro

- **Onde:** `server/src/modules/documentos/documentos.service.ts:438-454` (aceitarSolicitacao) e `:456-477` (solicitarComplemento). Rotas `POST /api/interno/solicitacoes/:id/aceitar` e `/complemento`. Telas: Análise de documentos e bloco "Documentos" da rotina.
- **Mudou só o par:** desde a D319 o Gestor não tem `documento.analisar`, então a corrida hoje é Fiscal x Administrador (ou dois abas do mesmo Fiscal).
- **Como reproduzir:** documento da Alfa em análise (responsavel@alfa.local envia um arquivo num pedido pendente). Com fiscal1@gcf.local numa aba e admin@gcf.local em outra, abrir o mesmo documento na Análise; disparar ao mesmo tempo `POST /api/interno/solicitacoes/:id/aceitar` (Ana) e `/complemento` com motivo (admin), repetindo algumas vezes. Resultado esperado do defeito: as duas respondem 200; em parte das rodadas o pedido fica ACEITO e o cliente recebeu "Complemento solicitado"; ao tentar reenviar, 422 "já foi recebido e aceito".
- **Gravidade:** crítico, porque uma decisão da equipe é sobrescrita em silêncio e o cliente recebe pedido de complemento que o portal não deixa cumprir.
- **Sugestão:** gravar com condição do status lido (mesmo padrão da D35 e de `pagamentos.acaoEquipe`), responder 409 a quem perder e só avisar o cliente se gravou; aceite repetido vira idempotente.

#### A-9 — Cliente vê "Prazo de envio vencido" pela data da rotina, não pelo prazo do pedido

- **Onde:** `server/src/modules/rotinas/atraso.ts:40-42`; `web/src/pages/cliente/Dashboard.tsx:131-132` e `:446-449`; `web/src/pages/cliente/RotinaDetalhe.tsx:122`; `CentralDocumentos.tsx:267` e `:324` (topo) x `:576-579` (item); `server/src/jobs/alertas.ts:85-96` (e-mail diário). A D246 só manteve a data da rotina no aviso do topo da Central.
- **Como reproduzir:** fiscal1@gcf.local abre uma rotina da Beta cujo início previsto já passou, "Pedir documento" obrigatório com "Prazo para o cliente" daqui a 10 dias. responsavel@beta.local vê no painel e no detalhe "Envie até <data da rotina>" e "Prazo de envio vencido" em vermelho, enquanto o item da Central diz "Enviar até <prazo do pedido>". O mesmo numa empresa com "Pedir documentos" desligado (cliente4@cliente.local), que não tinha prazo automático.
- **Gravidade:** crítico, porque o cliente recebe informação errada sobre prazo (dois prazos, um deles falso e marcado como vencido).
- **Sugestão:** quando os obrigatórios pendentes forem pedidos com prazo, usar esse prazo em "Envie até", no atraso e no lembrete; registrar a regra em DECISOES.

#### A-3 — Aceite de versão que ninguém viu e envio x "recebido fora do portal"

- **Onde:** `documentos.service.ts:180-185` e `:220-223` (envio grava EM_ANALISE sem condição e não limpa `recebidoForaPortal`), `:438-452`; `documentos.rotas.ts:65-69` (o aceite só leva `recebidoForaPortal`).
- **Como reproduzir:** fiscal1@gcf.local abre na Análise um pedido da Alfa com 1 versão; responsavel@alfa.local envia nova versão; Ana, sem recarregar, clica "Aceitar": a versão nova fica aceita. Variante: Ana marca "recebido fora do portal" enquanto responsavel@alfa.local envia; conferir no banco de teste se o pedido termina EM_ANALISE com `recebidoForaPortal=true`.
- **Gravidade:** médio, porque o estado fica incoerente entre o que a equipe viu e o que foi aceito.
- **Sugestão:** aceite leva a versão vista (data do último envio ou id do arquivo) e o servidor responde 409 se chegou outra; o envio grava só se o status ainda aceita envio e limpa a marca de "fora do portal".

#### A-4 — Minhas atividades mostra o tipo, não o título do pedido

- **Onde:** `server/src/modules/visaoGeral/minhaCarteira.service.ts:85, 100, 135, 148`; tela Minhas atividades.
- **Como reproduzir:** fiscal1@gcf.local pede à Alfa "Contrato de locação" (tipo "Outro documento"); responsavel@alfa.local envia; em Minhas atividades, "Documentos para analisar" mostra "Outro documento", e "Aguardando o cliente › Falta" lista nomes de tipo, opcionais incluídos.
- **Gravidade:** médio, porque quem liga para o cliente pode cobrar o documento errado.
- **Sugestão:** usar o título do pedido nas quatro linhas; decidir se "Falta" mostra só obrigatórios, como o cliente vê.

#### A-5 — Rotina fica "Documentos em análise" com tudo aceito

- **Onde:** `documentos.service.ts:51-66` (só AGUARDANDO_CLIENTE → DOCUMENTOS_EM_ANALISE; o aceite só marca `docsAceitosEm`); `shared/etapaCliente.ts:170-172`; `painel.service.ts:231-233` (Novos arquivos conta rotinas).
- **Como reproduzir:** responsavel@alfa.local envia os obrigatórios de uma rotina; fiscal1@gcf.local aceita todos. Painel › Ver mais situações › "Docs em análise" ainda conta a rotina, a Análise de documentos mostra 0, e o cliente lê "Recebemos seus documentos. O escritório está conferindo.".
- **Gravidade:** médio, porque o número do Painel não bate com a Análise e o cliente lê um estado que já passou.
- **Sugestão:** decidir entre avançar sozinho quando tudo estiver aceito ou mudar o rótulo do cartão e o texto do cliente quando `docsAceitosEm` existir.

#### A-12 — Pedido da equipe aparece ao cliente como "Envio avulso ... Enviado em"

- **Onde:** `cliente.service.ts:294-300` (`avulsa: true`, sem `origem: 'CLIENTE'`); `Dashboard.tsx:376-392`.
- **Como reproduzir:** fiscal1@gcf.local pede "Contrato de locação" à Alfa; responsavel@alfa.local, no Início, bloco "Pendências e solicitações", vê "Envios avulsos: Contrato de locação [Pendente] — Enviado em <hoje>" sem ter enviado nada.
- **Gravidade:** médio, porque o cliente vê como dele um envio que não fez.
- **Sugestão:** filtrar pela origem do cliente (já anotado como pendência em CONTINUAR §2).

#### A-13 / E-29 — Dois pedidos iguais da equipe

- **Onde:** `documentos.service.ts:479-521` (sem `comTrava` e sem janela de duplicidade, ao contrário da D199).
- **Como reproduzir:** fiscal1@gcf.local e admin@gcf.local, na mesma rotina da Alfa, enviam ao mesmo tempo `POST /api/interno/rotinas/:id/solicitacoes` com o mesmo corpo: 201/201, dois pedidos, dois avisos e duas linhas em Próximos prazos de responsavel@alfa.local.
- **Gravidade:** médio, duplicidade visível ao cliente.
- **Sugestão:** trava por rotina e 409 para pedido idêntico em menos de 2 minutos (estender a D199).

#### A-14 — Pedido obrigatório em rotina já com guia publicada

- **Onde:** `documentos.service.ts:41-42` e `:60-61`; `shared/etapaCliente.ts:109-147`; `SolicitacoesRotina.tsx:57`.
- **Como reproduzir:** fiscal1@gcf.local abre rotina DISPONIVEL da Alfa, "Pedir documento" obrigatório: 201, rotina segue DISPONIVEL, cliente vê "Guia disponível" no passo, mas o pedido em Próximos prazos e na Central; "Aguardando o cliente" da equipe ignora.
- **Gravidade:** médio, estado diferente entre telas.
- **Sugestão:** bloquear pedido obrigatório em rotina concluída ou avisar no modal que ele não reabre a rotina.

#### A-16 — Desligar com complemento pendente mostra "Aceito · Recebido e conferido"

- **Onde:** `documentos.service.ts:125-128` (desligar converte PENDENTE e COMPLEMENTO_SOLICITADO em ACEITO "fora do portal"); `:103` (a D264 só esconde quando não houve envio); `CentralDocumentos.tsx:49-53` e `:622`.
- **Como reproduzir:** fiscal1@gcf.local pede complemento num documento automático da Alfa já enviado; admin@gcf.local (ou gestor, ver DN2) edita a Alfa, desmarca "Pedir documentos ao cliente pelo portal", "Aplicar também nelas". responsavel@alfa.local passa a ver "Aceito · Recebido e conferido pela equipe" no documento recusado, sem aviso.
- **Gravidade:** médio, o cliente lê um estado que ninguém decidiu.
- **Sugestão:** não dispensar pedidos que já têm envio do cliente, ou mostrar "Dispensado pelo escritório" quando for "fora do portal" sem analista.

#### A-17 — Religar não devolve o obrigatório dispensado depois de um envio

- **Onde:** `documentos.service.ts:121-123` (só volta quem tem `primeiroEnvioEm: null`); `SolicitacoesRotina.tsx:83-87`.
- **Como reproduzir:** depois do passo de A-16, religar a opção na Alfa aplicando nas abertas: o documento segue ACEITO "fora do portal" e a rotina mostra "a empresa não recebe pedidos de documentos pelo portal" com a opção ligada.
- **Gravidade:** médio, a rotina segue sem o documento que tinha sido recusado e a tela explica errado.
- **Sugestão:** resolver junto com A-16.

#### E-30 — Complemento em dobro

- **Onde:** `documentos.service.ts:456-477`.
- **Como reproduzir:** fiscal1@gcf.local e admin@gcf.local pedem complemento do mesmo documento ao mesmo tempo: 200/200, dois avisos e dois e-mails ao cliente.
- **Gravidade:** médio, duplicidade visível ao cliente.
- **Sugestão:** a mesma condição de A-1.

#### DN3 — Comprovantes de pagamento aparecem como "arquivos enviados" na Central de documentos

- **Onde:** `documentos.service.ts:360-365` (histórico da Central: todos os arquivos `origem: 'CLIENTE'` da competência, comprovantes incluídos); `CentralDocumentos.tsx:377-411`; download barrado em `server/src/modules/arquivos/arquivos.rotas.ts:23-62` (exige `entrega.visualizar`).
- **Como reproduzir:** responsavel@beta.local → Documentos, competência da guia com comprovante do seed → "Todos os arquivos enviados" lista "comprovante-pagamento.pdf" com documento "—". Para o perfil Administrativo: financeiro@alfa.local informa pagamento com comprovante numa guia da Alfa; administrativo@alfa.local abre Documentos na mesma competência e vê nome, data e quem enviou o comprovante; ao baixar, 403.
- **Gravidade:** médio, mistura pagamento com documentos e mostra ao Administrativo dado da área de guias que a D155 tira dele (só o nome, não o conteúdo).
- **Sugestão:** filtrar o histórico da Central para arquivos de pedidos de documento (sem comprovante de entrega), ou mostrar comprovantes só a quem vê guias.

#### A-2 — Clique duplo em "Aceitar" na tela da rotina

- **Onde:** `web/src/pages/interno/documentos/SolicitacoesRotina.tsx:105` (botão sem `carregando`); `documentos.service.ts:440` (checagem fora da transação).
- **Como reproduzir:** fiscal1@gcf.local, rotina da Alfa com documento em análise, clicar duas vezes rápido em "Aceitar"; ver na auditoria duas linhas `documento.aceito`.
- **Gravidade:** baixo, porque o estado final fica certo e a duplicidade fica só na auditoria.
- **Sugestão:** a mesma condição de A-1 no servidor; `carregando` no botão.

#### A-7 — "Aceito" numa tela, "Recebido" na outra

- **Onde:** `CentralDocumentos.tsx:49-53` x `shared/dominio.ts:281-286` (Dashboard e detalhe da rotina).
- **Como reproduzir:** responsavel@alfa.local com um envio aceito: Documentos › Meus envios mostra "Aceito"; o detalhe da rotina mostra "Recebido".
- **Gravidade:** baixo, cosmético.
- **Sugestão:** um mapa único de rótulos para o cliente.

#### A-10 — A equipe não acompanha o prazo que deu ao cliente

- **Onde:** `calendario.service.ts:127-178`; `minhaCarteira.service.ts`; `alertas.ts` (nada pelo prazo do pedido).
- **Como reproduzir:** fiscal1@gcf.local pede documento à Alfa com prazo para amanhã e deixa o prazo passar: o calendário interno, Minhas atividades e os alertas não mostram nada; o calendário do cliente mostra o prazo.
- **Gravidade:** baixo, funcionalidade que falta.
- **Sugestão:** evento "Prazo do cliente" no calendário interno ou item em Minhas atividades quando vencer.

#### E-26 — "Pedir complemento" em documento dispensado pela empresa

- **Onde:** `SolicitacoesRotina.tsx:109-113`; `documentos.service.ts:458`.
- **Como reproduzir:** Construtora Lençóis (opção desligada, cliente cliente4@cliente.local): abrir uma rotina com documento dispensado como admin@gcf.local (ou o Fiscal responsável) e usar "Pedir complemento"; o cliente recebe "Complemento solicitado" de algo nunca pedido.
- **Gravidade:** baixo, ação explícita da equipe.
- **Sugestão:** esconder o botão no dispensado (a D263 prevê pedido avulso) ou registrar que é intencional.

## 2. Guias: publicação → cliente abre → confirma recebimento → anexa comprovante → fiscal confere → rotina concluída

### O que a sondagem ao vivo mostrou

Alfa (fiscal1@gcf.local, financeiro@alfa.local) e Delta (fiscal2@gcf.local, grupo@cliente.local):

| Passo | Resultado |
|---|---|
| Publicar com a rotina em "Documentos em análise" | 422: "Para publicar, a rotina precisa estar Em andamento". Depois de iniciar a apuração, 201. A rotina vai para "Disponível". |
| O cliente vê a guia | Ela aparece nos pagamentos do Início, e o aviso chega ao sino. |
| Confirmar sem abrir | 422: "Abra ou baixe o documento antes de confirmar o recebimento." |
| Abrir e confirmar (Parcelamento da Alfa) | 200 e 200. A rotina vai para "Recebimento confirmado". O calendário do cliente marca "Guia vence" como concluído, sem pagamento (GN1). |
| Informar pagamento com comprovante | 200, "Comprovante anexado". O item aparece em Minhas atividades da Ana. |
| Ana verifica e confirma o pagamento | 200 e 200. O pagamento fica "Confirmado". A rotina continua "Disponível" para a equipe, e o cliente vê "Concluído — Pagamento informado" (os sentidos de "concluída" estão em GN7). |
| Substituir uma guia com comprovante anexado | 201, sem aviso (B-1). Detalhes no resumo. |
| Cancelar uma guia com pagamento informado | 200, sem bloqueio nem aviso (GN2). |
| Cadeia A → B → C, cancelar a B | A guia A volta a valer, e o cliente vê A e C (GN3). |
| O job diário de alertas | Lembrou a guia já paga (E-21, na seção 3). |

Na API, a equipe ainda consegue verificar o pagamento de uma guia substituída (200), mas a tela esconde o botão (B-1).

### Problemas encontrados

#### B-1 — Guia nova substitui, sem aviso, uma guia com pagamento informado (ou até verificado)

- **Onde:**
  - **Servidor:**
    - `pagamentos.service.ts:181-185`: `validarGuiaSubstituivel` não olha o pagamento;
    - `pagamentos.service.ts:188-194`: `substituirGuia` grava só com `substituidaEm/canceladaEm` nulos;
    - `pagamentos.service.ts:197-200`: `guiaValidaUnica` sugere a substituição sempre que há uma guia válida;
    - `lotes.service.ts:316-317`: a importação grava essa sugestão.
  - **Conferência (`/interno/conferencia?aba=guias`):** a lista (`guiasImportadas.service.ts:86-105`) e o modal (`ConferirGuias.tsx:278-295`) não dizem que vão substituir uma guia nem que ela está paga.
  - **Rotina ("Publicar entrega" e "Revisar e disponibilizar"):** `OpcaoSubstituirGuia` (`entregas.tsx:107-127`) vem marcada (`RotinaExecucao.tsx:560`) e só mostra título e vencimento.
  - **"Publicar para o cliente" em lote do Painel** (`entregas.tsx:30-41` → `entregas.service.ts:307`): substitui sem mostrar nada.
- **Efeito no código atual:**
  - a guia paga sai de "Pagamentos a conferir" (`visaoGeral.service.ts:34`, `minhaCarteira.service.ts:53`);
  - os botões Verificar/Recusar somem para a guia substituída (`pagamentos.tsx:365`), então o pagamento fica preso em INFORMADO;
  - o cliente vê só "Esta guia foi substituída…" na antiga (`pagamentos.tsx:94-96`), sem o próprio pagamento;
  - a nova aparece como "Pagamento não informado", com "Baixe a guia, confirme o recebimento e, depois de pagar, informe o pagamento" (`etapaCliente.ts:131-132`).
- **Como reproduzir:**
  1. **Manual:** fiscal1@gcf.local (Ana) abre a rotina da Beta cuja guia está com "Comprovante anexado" (seed).
  2. Clica em "Publicar entrega", tipo Guia. "Substituir a guia anterior: <guia>" já vem marcado.
  3. Anexa um PDF e publica.
  4. Em Minhas atividades, "Pagamentos informados para conferir" perde o item.
  5. responsavel@beta.local vê a guia nova como "Pagamento não informado" e o passo "Guia disponível".
  6. **Pela importação:** importe um DAS sintético da mesma competência (como `pdfDasSintetico` do seed) e use "Publicar para o cliente" na Conferência.
- **Gravidade:** crítico. É guia paga substituída sem aviso, com risco de o cliente pagar de novo, e a equipe perde o pagamento de vista.
- **Situação:** corrigido na D345 (17/12/2026). A guia paga não é substituída (409 `GUIA_COM_PAGAMENTO`); a sugestão da importação nunca aponta para ela; as telas mostram o motivo e publicam a guia nova ao lado, como complementar. Teste: `server/tests/guiasPagas.test.ts` e o roteiro e2e 58.
- **Sugestão:** decidir a regra (muda a D105).
  - `guiaValidaUnica` não sugere a substituição quando a guia tem pagamento ≠ NAO_INFORMADO.
  - `validarGuiaSubstituivel`/`substituirGuia` recusam (ou exigem confirmação explícita) para guia paga.
  - Conferência, "Publicar entrega" e o lote mostram "Substituirá a guia X (pagamento informado em …)" e não marcam por padrão.
  - O bloco de pagamento da equipe continua mostrando os botões numa guia substituída com pagamento em aberto.

#### GN1 — O calendário do cliente esconde o vencimento da guia depois de "Confirmar recebimento", mesmo sem pagamento

- **Onde:**
  - **Cliente → Calendário:** `calendario.service.ts:116` marca o evento "Guia vence" como `concluido` quando a rotina está RECEBIMENTO_CONFIRMADO, sem olhar o pagamento. O componente comum tira todo evento concluído (`web/src/components/Calendario.tsx:376`, D274).
  - Ao mesmo tempo, o Início continua mostrando a guia em "Próximos prazos" e "Pagamentos pendentes", porque usa `pagamentoStatus = NAO_INFORMADO` (`cliente.service.ts:279-285` e `:367-387`).
  - O contrário também ocorre: guia paga sem recebimento confirmado continua no calendário como pendente.
- **Como reproduzir:**
  1. responsavel@alfa.local abre a rotina "Parcelamento" 11/2026 da Alfa (seed: guia disponível aguardando confirmação).
  2. Baixa a guia e clica em "Confirmar recebimento".
  3. No Calendário, no mês do vencimento da guia, o "Guia vence — …" sumiu.
  4. No Início, a mesma guia segue em "Próximos prazos" e "Pagamentos pendentes".
  - Conferir ao vivo em qual mês cai o vencimento (é o vencimento fiscal da rotina).
- **Gravidade:** crítico. O cliente perde no calendário um prazo de pagamento ainda em aberto (informação errada sobre o prazo; risco de multa). Atenuante: outras telas ainda mostram a guia. A D274 decidiu tirar do calendário "as guias com recebimento confirmado", mas não tratou da guia sem pagamento, e isso contraria a D102.
- **Situação:** corrigido na D349 (17/12/2026). "Guia vence" só fica concluído com o pagamento informado. Teste: `server/tests/calendarioGuia.test.ts`.
- **Sugestão:** em `calendarioCliente`, o evento GUIA_VENCE de guia com controle de pagamento só fica concluído com pagamento informado ou além (`pagamentoStatus ≠ NAO_INFORMADO`), e não pelo recebimento. ENTREGA_DISPONIVEL pode continuar usando o recebimento. Registrar como complemento da D274.

#### GN2 — Cancelar uma guia com pagamento informado ou verificado: sem aviso, sem bloqueio, e o pagamento some das telas

- **Onde:**
  - `entregas.service.ts:351-377`: o cancelamento não olha o pagamento nem os pedidos e não avisa o cliente. Se era a única entrega, a rotina volta para "Em andamento" em silêncio (`:360-371`).
  - O modal (`RotinaExecucao.tsx:665-683`) só diz "O cliente deixará de ver esta entrega".
  - **Equipe:** o bloco de pagamento some para guia cancelada (`pagamentos.tsx:318`), com o histórico e os comprovantes, e ela sai de "Pagamentos a conferir" (`visaoGeral.service.ts:34`).
  - **Cliente:** a guia some por inteiro, com o pagamento e o comprovante que ele enviou (`ENTREGA_VISIVEL_AO_CLIENTE`, `cliente.service.ts:108`).
  - **Corrida:** `informarPagamento` grava mesmo numa guia que acabou de ser cancelada (`pagamentos.service.ts:60-61` só olha `pagamentoStatus`).
- **Como reproduzir:**
  1. Ana abre a rotina da Beta com a guia "Comprovante anexado" (seed) e clica em "Cancelar" com um motivo.
  2. O bloco "Pagamento" e o comprovante somem da rotina, e a Minhas atividades perde o item.
  3. responsavel@beta.local não recebe aviso. A guia e o comprovante somem do Início e da rotina dela.
  4. Se a Ana publicar outra guia, o cliente a vê como "Pagamento não informado".
- **Gravidade:** crítico. O pagamento informado fica invisível para todos, sem aviso ao cliente, com risco de pagamento em dobro (mesmo efeito da B-1).
- **Situação:** corrigido na D346 (17/12/2026). Cancelar guia paga responde 409, com gravação condicional; na tela, o "Cancelar" fica desabilitado com o motivo. A corrida de `informarPagamento` também foi fechada (D345). Teste: `server/tests/guiasPagas.test.ts` e o roteiro e2e 58.
- **Sugestão:**
  - bloquear o cancelamento de guia com pagamento ≠ NAO_INFORMADO, ou exigir confirmação explícita mostrando o pagamento no modal;
  - continuar mostrando o bloco de pagamento (só leitura, com Recusar/Verificar) em guia cancelada com pagamento;
  - avisar o cliente do cancelamento (tipo de aviso novo; texto de e-mail é de outra pessoa);
  - em `informarPagamento`, incluir `canceladaEm: null, substituidaEm: null` no `where` da gravação.

#### GN3 — Cancelar uma guia já substituída devolve a guia anterior como válida

- **Onde:** `entregas.service.ts:359`. Ao cancelar a entrega X, toda guia com `substituidaPorId = X` volta a valer, mesmo quando X já tinha sido substituída por outra. A tela oferece "Cancelar" também em guia substituída (`RotinaExecucao.tsx:325`). A D105 prevê só "Cancelar a nova devolve a anterior", não esse caso.
- **Como reproduzir:**
  1. Na rotina da Delta (seed: guia A substituída pela B "(atualizada)"), fiscal2@gcf.local (Bruno) clica em "Publicar entrega".
  2. Escolhe uma guia C com "Substituir a guia anterior: B".
  3. Na B (agora "Substituída por guia atualizada"), clica em "Cancelar".
  4. A guia A volta a "Disponível ao cliente".
  5. grupo@cliente.local vê A (vencida, com "Solicitar nova guia") e C como válidas, e "Guias vencidas" volta a contar 1.
- **Gravidade:** crítico. O cliente volta a ver como válida uma guia antiga, de valor ou vencimento errados, ao lado da certa.
- **Situação:** corrigido na D347 (17/12/2026). Cancelar a guia nova nunca reativa a antiga. Teste: `server/tests/guiasPagas.test.ts` e `pagamentos.test.ts`.
- **Sugestão:** em `cancelarEntrega`, devolver a anterior só se a entrega cancelada ainda era a válida (`substituidaEm` nulo). Se ela já tinha sido substituída, passar a cadeia adiante (`substituidaPorId` da anterior aponta para a sucessora) ou não mexer. Tirar o botão "Cancelar" de guia substituída, ou explicar o efeito.

#### B-2 — "Confirmar recebimento" da rotina com as checagens fora da transação

- **Onde:** `entregas.service.ts:384-411`. Status e entregas são lidos em 385-388; o retorno "já confirmada" fica em 390 e as checagens em 391-393, todos fora da transação; o aviso à equipe sai em 409. `rotinaStatus.service.ts:104` volta sem erro para o mesmo status, e `:109` monta a mensagem com rótulos internos.
- **Como reproduzir:**
  - **(a) Clique duplo:** dois `POST /api/cliente/empresas/<Alfa>/rotinas/<Parcelamento 11/2026>/confirmar` em paralelo, como responsavel@alfa.local, com a guia já aberta. Resultado: 200 e 200, 2 auditorias e 2 avisos RECEBIMENTO_CONFIRMADO para a Ana.
  - **(b) Confirmação × cancelamento:** cliente confirma enquanto a Ana cancela a guia. O cliente recebe 422 com "Não é possível mudar de \"Em andamento\" para \"Recebimento confirmado\"."
  - **(c) Confirmação × guia nova:** cliente confirma enquanto a Ana publica a guia nova. A rotina fica "Recebimento confirmado" com a guia nova nunca aberta.
  - (b) e (c) precisam do gancho em `prisma.$transaction` da sondagem B6. A confirmar ao vivo, embora o código seja o mesmo de 10/12.
- **Gravidade:** médio. É uma corrida com resultado silencioso (aviso e auditoria em dobro, recebimento "confirmado" de guia não aberta) e mostra o status interno ao cliente.
- **Sugestão:**
  - reler o status e as entregas visíveis dentro da transação;
  - se já estiver RECEBIMENTO_CONFIRMADO, devolver `jaConfirmada` sem auditoria nem aviso;
  - sem entrega disponível, mensagem própria para o cliente;
  - avisar a equipe só quando a transição aconteceu de fato;
  - teste com `Promise.all`.

#### B-3 — Guia já vencida publicada sem alerta

- **Onde:**
  - Conferência: a lista não tem "vencida" (`guiasImportadas.service.ts:86-105`) e a tela mostra o vencimento sem destaque (`ConferirGuias.tsx:209-212` e `:286`).
  - O aviso ao cliente cita o vencimento passado e diz "Após baixar…" (`entregas.service.ts:196` e `:201`), mas o download responde 422 (`arquivos.rotas.ts:51-56`).
  - A publicação manual também aceita vencimento passado sem alerta (`RotinaExecucao.tsx:622`; `rotinas.rotas.ts:179`).
- **Como reproduzir:**
  1. Ana publica numa rotina "Em andamento" da Alfa uma guia com vencimento 01/12/2026 (o "hoje" do e2e é 10/12, D330).
  2. responsavel@alfa.local recebe "… Vencimento: 01/12/2026. Após baixar, confirme o recebimento".
  3. Ao baixar, recebe 422 GUIA_VENCIDA.
  4. Pela importação, faça o mesmo com um DAS sintético vencido.
- **Gravidade:** médio. O aviso promete um download que não funciona, e a rotina fica em "Depende de você".
- **Sugestão:** marcar "Vencida" na lista, no detalhe e no modal da Conferência e no "Publicar entrega", e pedir confirmação (ou bloquear e orientar a gerar a guia atualizada). É decisão de produto.

#### B-7 — Corrida "Anexar comprovante" × "Verificar pagamento" desfaz a verificação

- **Onde:** `pagamentos.service.ts:77-90`: o `update` em 84 não tem condição, e o histórico em 85 grava o `de` lido fora da transação.
- **Como reproduzir:** guia da Beta com pagamento INFORMADO. responsavel@beta.local anexa o comprovante no mesmo instante em que a Ana clica em "Verificar pagamento" (gancho da sondagem B2 4.4). A confirmar ao vivo; o código é o mesmo.
- **Gravidade:** médio. A decisão da equipe é sobrescrita em silêncio, ao contrário da D101.
- **Sugestão:** gravar com `updateMany` condicionado a INFORMADO/COMPROVANTE_ANEXADO antes de `gravarArquivo`. Se nada for gravado, responder 409 com mensagem ao cliente e registrar no histórico o status lido de fato.

#### B-12 — "Solicitar nova guia" numa guia já substituída diz que ela "ainda pode ser usada"

- **Onde:** `pagamentos.service.ts:105`. Para guia substituída, `bloqueioDownloadCliente` devolve GUIA_SUBSTITUIDA (`pagamentos.regras.ts:23`), o que cai na mensagem de GUIA_VALIDA. Além disso, `guiaDoCliente` (`:39-43`) não filtra a substituída e o `onError` do cliente só mostra um toast (`pagamentos.tsx:53`).
- **Como reproduzir:** grupo@cliente.local (Carlos) chama `POST /api/cliente/empresas/<Delta>/entregas/<guia substituída do seed>/nova-guia` e recebe 422 "Esta guia ainda pode ser usada…". Também acontece pela tela aberta antes da substituição.
- **Gravidade:** médio. O cliente recebe uma informação errada sobre a validade da guia.
- **Sugestão:** se `substituidaEm` estiver preenchido, responder 422 GUIA_SUBSTITUIDA com a mensagem do download, antes da checagem de vencida. No erro, recarregar a tela do cliente.

#### B-13 — O servidor aceita pagamento informado numa guia substituída, e ele some das listas

- **Onde:**
  - `pagamentos.service.ts:53-90`: informar e anexar não checam `substituidaEm`; a gravação em `:60-61` também não;
  - a tela barra (`cliente.service.ts:187`), mas a API não;
  - as listas da equipe só contam guia válida (`visaoGeral.service.ts:34`, `minhaCarteira.service.ts:53`).
  - Variante: o mesmo vale para guia com `controlePagamento=false`, que a tela também não oferece.
- **Como reproduzir:** Carlos chama `POST /api/cliente/empresas/<Delta>/entregas/<guia substituída>/pagamento` com `dataPagamento` e recebe 200 INFORMADO. Bruno não vê nada em "Pagamentos informados para conferir".
- **Gravidade:** médio. O pagamento informado fica invisível para a equipe.
- **Sugestão:** em informar e anexar, recusar guia substituída (422 GUIA_SUBSTITUIDA) e guia sem controle, e incluir `substituidaEm: null` no `where` da gravação condicional.

#### B-14 — Pedido de nova guia continua aberto depois de o cliente informar o pagamento

- **Onde:** `pagamentos.service.ts:53-75`: informar o pagamento não encerra os pedidos.
- **Como reproduzir:**
  1. responsavel@alfa.local, na guia vencida da Alfa (seed), clica em "Solicitar nova guia".
  2. Depois, em "Informar pagamento".
  3. Ana vê ao mesmo tempo "Pedido de nova guia" e "Pagamento a conferir".
  4. Se ela atender publicando a guia nova, cai na B-1.
- **Gravidade:** médio. A equipe recebe sinais conflitantes, e a saída natural leva à B-1.
- **Sugestão:** encerrar o pedido automaticamente ("Pagamento informado pelo cliente") ou destacar o conflito na rotina. É decisão de produto.

#### B-15 — Cancelar a guia deixa o pedido de nova guia órfão

- **Onde:**
  - `entregas.service.ts:351-377` não trata pedidos;
  - o bloco de pagamento some para guia cancelada (`pagamentos.tsx:318`), e com ele o "Encerrar sem nova guia";
  - os contadores contam o pedido ABERTO de qualquer guia (`minhaCarteira.service.ts:112-122`, `visaoGeral.service.ts:93-97`);
  - o cliente continua vendo "Aguardando o escritório" (`cliente.service.ts:286-292`).
- **Como reproduzir:**
  1. responsavel@alfa.local pede uma nova guia para a guia vencida.
  2. Ana cancela essa guia.
  3. O pedido continua em Minhas atividades ("Atender") e no Início do cliente, mas a rotina não mostra nem deixa encerrar.
- **Gravidade:** médio. O pedido fica pendente para sempre e não pode ser atendido.
- **Sugestão:** ao cancelar, encerrar os pedidos abertos da guia com uma resposta padrão, ou mostrar na rotina os pedidos de guias canceladas com "Encerrar".

#### B-16 / E-22 — "Encerrar sem nova guia" não avisa o cliente

- **Onde:** `pagamentos.service.ts:226-234` não chama `notificar`. O cartão da guia volta a "Solicitar nova guia" sem a resposta (`cliente.service.ts:98` e `:190`; `pagamentos.tsx:103-113`).
- **Como reproduzir:** fiscal2@gcf.local (Bruno) encerra o pedido aberto da Gama (seed) com uma resposta. grupo@cliente.local não recebe aviso, e o cartão não mostra a resposta.
- **Gravidade:** médio. O aviso não chega a quem deve.
- **Sugestão:** avisar o cliente. Isso exige um tipo de aviso novo, e o texto dos e-mails é de outra pessoa (regra 3 do CLAUDE.md). Mostrar a última resposta no cartão da guia.

#### B-17 — Depois de pedir a nova guia, a rotina continua em "Depende de você"

- **Onde:** `cliente.service.ts:57` e `:72` (`confirmacaoPendente` vira `dependeDeVoce`); `etapaCliente.ts:129-130` e `:145`. A guia vencida nunca aberta também não pode ser confirmada (`entregas.service.ts:393`).
- **Como reproduzir:** responsavel@alfa.local pede uma nova guia para a guia vencida da Alfa. O Início continua contando a rotina em "Depende de você", com "…se não, peça uma nova guia ao escritório".
- **Gravidade:** médio. O cliente vê uma pendência que não é dele.
- **Sugestão:** com pedido aberto (ou guia vencida bloqueada), não contar em "Depende de você" e trocar o texto por "Nova guia solicitada; o escritório vai enviar".

#### E-28 / B-9 — Comprovante em dobro (e variante a confirmar)

- **Onde:** `pagamentos.service.ts:77-91` (sem trava, sem checar arquivo repetido, `update` sem condição) x `:155-158` (`acaoEquipe` condicionado).
- **Como reproduzir:** financeiro@alfa.local com pagamento informado envia duas vezes ao mesmo tempo o mesmo arquivo para `/api/cliente/empresas/:e/entregas/:g/comprovante`: dois comprovantes, dois avisos. **A confirmar ao vivo:** o cliente anexa comprovante no mesmo instante em que fiscal1@gcf.local confirma o pagamento; ver se o status volta de CONFIRMADO/CONFERIDO para COMPROVANTE_ANEXADO.
- **Gravidade:** médio, duplicidade visível ao cliente (o comprovante aparece também na Central, ver DN3).
- **Sugestão:** trava por guia, 409 para o mesmo arquivo em 2 minutos e gravar o status com condição.

#### GN4 — A sugestão de substituição fica congelada na importação: no "Conferir e publicar" a guia pode sair sem substituir

- **Onde:**
  - a sugestão é calculada uma vez, na importação (`lotes.service.ts:317`);
  - ao publicar, `substituirGuia` ignora em silêncio um alvo que já não é válido (`pagamentos.service.ts:189-190`);
  - não há sugestão quando a guia válida apareceu depois da importação;
  - nada disso é revalidado em `disponibilizarDaRotina` (`entregas.service.ts:307`) nem mostrado na Conferência (`guiasImportadas.service.ts:86-105`);
  - o selo "Substituirá a guia anterior ao ser disponibilizada" (`RotinaExecucao.tsx:306`) pode prometer o que não vai acontecer.
- **Como reproduzir:**
  1. Numa rotina "Em andamento" da Alfa, sem guia, importe um DAS sintético. Ele fica "Aguardando conferência", sem sugestão.
  2. Ana publica uma guia manual na mesma rotina.
  3. Na Conferência, publica a importada.
  4. responsavel@alfa.local passa a ter 2 guias válidas na rotina ("Pagamentos pendentes" +2).
  - Variante: a importada sugere A, mas a Ana substitui A manualmente por M antes. Ao publicar a importada, M e a importada ficam válidas.
- **Gravidade:** médio. A duplicidade é visível ao cliente, com risco de pagar duas guias da mesma competência.
- **Sugestão:** recalcular a substituição no momento de publicar (a guia válida atual da rotina) e mostrar na Conferência "a rotina já tem a guia X válida; esta vai substituí-la / ficar ao lado". Se o alvo gravado não for mais válido, recusar e pedir a escolha, em vez de ignorar.

#### GN5 — "Revisar e disponibilizar" pode alterar valor ou vencimento de uma guia que outra pessoa acabou de publicar

- **Onde:** `entregas.service.ts:330-348` (`PATCH /interno/entregas/:id`). A checagem `disponibilizadaEm` (`:339`) fica fora da transação, o `update` (`:342-345`) não tem condição e não usa a trava `entrega:<rotina>` de `disponibilizarEntregas` (`:274`). A tela faz PATCH e depois POST (`entregas.tsx:143-151`).
- **Como reproduzir:** a confirmar ao vivo, com o gancho em `prisma` (como a sondagem B2 4.4).
  1. Numa entrega pronta da Alfa, a Ana abre "Revisar e disponibilizar" e muda o valor.
  2. No mesmo instante, admin@gcf.local disponibiliza a mesma entrega pelo lote do Painel.
  3. Se o PATCH da Ana ler antes e gravar depois, a guia já publicada (e avisada com os dados antigos) muda de valor e vencimento, e o POST da Ana responde 422 "já disponibilizada".
- **Gravidade:** médio. É uma corrida com resultado silencioso: o aviso ao cliente e a tela passam a divergir no valor e no prazo.
- **Sugestão:** gravar com `updateMany({ where: { id, disponibilizadaEm: null, canceladaEm: null } })` e responder 409 se nada for gravado, ou rodar o ajuste dentro de `comTrava('entrega:<rotina>')`.

#### GN6 — Recusa de pagamento depois do vencimento: a tela manda pedir guia nova e também informar de novo

- **Onde:**
  - a recusa volta para NAO_INFORMADO e limpa a data (`pagamentos.service.ts:154`);
  - com a guia vencida, o download fica bloqueado (`pagamentos.regras.ts:22-24`);
  - o cartão mostra ao mesmo tempo "Guia vencida — … não deve mais ser utilizada. Solicite … nova guia", o botão "Solicitar nova guia", o "Informar pagamento" e "O escritório não pôde confirmar o pagamento… informe o pagamento novamente" (`pagamentos.tsx:97-137`).
- **Como reproduzir:** a guia "Comprovante anexado" da Beta já venceu (seed). Ana clica em "Recusar" com um motivo. responsavel@beta.local vê as duas instruções e não consegue mais baixar a guia que pagou.
- **Gravidade:** médio. A tela leva a uma decisão errada: o cliente que pagou no prazo (com comprovante recusado, por exemplo, por estar ilegível) pode pedir e pagar outra guia.
- **Sugestão:** com `pagamentoRecusadoEm` preenchido, não mostrar o alerta de guia vencida nem "Solicitar nova guia" e destacar só "Informe o pagamento novamente". Avaliar liberar o download da guia recusada.

#### B-10 — Clique duplo em "Informar pagamento" fala em "outra pessoa"

- **Onde:** `pagamentos.service.ts:64`.
- **Como reproduzir:** dois `POST …/entregas/<guia>/pagamento` em paralelo, como responsavel@alfa.local.
- **Gravidade:** baixo. A mensagem está errada, mas não há duplicidade.
- **Sugestão:** "O pagamento desta guia já foi informado. Atualize a página.".

#### B-18 — Duas pessoas encerrando o mesmo pedido

- **Onde:** `pagamentos.service.ts:231-233`: a checagem fica fora do `update`.
- **Como reproduzir:** dois `POST /api/interno/pedidos-cliente/<pedido da Gama>/encerrar` em paralelo (Bruno e admin@gcf.local). Os dois recebem 204, ficam 2 auditorias e vale a resposta do último.
- **Gravidade:** baixo. A duplicidade aparece só na auditoria.
- **Sugestão:** `updateMany` com `status: 'ABERTO'`. Se nada for gravado, responder 422 "Este pedido já foi encerrado." e auditar só quando gravou.

#### B-20 — Com duas ou mais guias válidas, a substituição marcada pode ser a errada

- **Onde:**
  - `RotinaExecucao.tsx:560` e `entregas.tsx:115` usam `guias[0]`, a mais recente (`execucao.service.ts:82`);
  - a importação só sugere com exatamente 1 guia (`pagamentos.service.ts:197-200`);
  - a guia aguardando conferência não tem edição (`RotinaExecucao.tsx:313-319`), apesar do comentário "o fiscal pode desfazer" (`lotes.service.ts:316`).
- **Como reproduzir:** rotina com a guia A (vencida, com pedido) e a guia B mais nova. Em "Publicar entrega", vem marcada a B.
- **Gravidade:** baixo. A escolha pode ser corrigida no seletor, mas o pedido pode ficar sem atender.
- **Sugestão:** pré-marcar a guia com pedido aberto (ou a vencida) e permitir escolher ou desfazer a substituição na Conferência.

#### B-5 / E-31 — "Confirmar recebimento" de uma guia em dobro responde 409 técnico

- **Onde:** `entregas.service.ts:475-479`: a busca da confirmação existente fica fora da transação, e o `create` bate na chave única, que `middleware/erros.ts:29-30` traduz em 409 "Já existe um registro com estes dados.".
- **Como reproduzir:** dois `POST /api/cliente/empresas/<Alfa>/entregas/<guia aberta>/confirmar` em paralelo, como responsavel@alfa.local.
- **Gravidade:** baixo. A confirmação é gravada e só a segunda resposta confunde.
- **Sugestão:** tratar P2002 no `create` e devolver `{ jaConfirmada: true, … }` com os dados da confirmação existente.

#### GN9 — Abrir o detalhe da rotina marca como "Visualizado" a guia bloqueada que o cliente não consegue abrir

- **Onde:** `cliente.service.ts:397` chama `registrarVisualizacao` para todas as entregas visíveis, incluindo vencidas bloqueadas e substituídas (`entregas.service.ts:433-439`). A D104 diz que o bloqueio "não conta como visualização".
- **Como reproduzir:** responsavel@alfa.local abre a rotina da guia vencida da Alfa. Ana vê, na linha do tempo da guia, "Visualizado por Renata", e a etapa real vira "Visualizado".
- **Gravidade:** baixo. A informação da equipe sobre o rastreio fica imprecisa.
- **Sugestão:** não registrar visualização de guia com `bloqueioDownloadCliente` ≠ null.

#### GN10 — Corrida "Solicitar nova guia" × substituição deixa um pedido aberto numa guia já substituída

- **Onde:** `pagamentos.service.ts:104-110`. A checagem do bloqueio é lida antes, e o `create` vem depois. `substituirGuia` (`:192`) atende só os pedidos que já existiam.
- **Como reproduzir:** a confirmar ao vivo. grupo@cliente.local clica em "Solicitar nova guia" na guia vencida da Gama no mesmo instante em que Bruno publica a guia nova substituindo-a. Fica um pedido ABERTO na guia substituída; Bruno só consegue "Encerrar sem nova guia".
- **Gravidade:** baixo. É raro e tem saída manual.
- **Sugestão:** no pedido, criar dentro de uma transação que confirme `substituidaEm: null`, ou atender na hora o pedido criado para guia substituída.

#### GN11 — "Cancelar entrega" em dobro grava duas auditorias e sobrescreve o motivo

- **Onde:** `entregas.service.ts:355-357`: o `if (entrega.canceladaEm) return` fica fora da transação, e o `update` não tem condição.
- **Como reproduzir:** dois `POST /api/interno/entregas/<id>/cancelar` em paralelo (Ana). A confirmar ao vivo.
- **Gravidade:** baixo. A duplicidade aparece só na auditoria e no histórico.
- **Sugestão:** `updateMany({ where: { id, canceladaEm: null } })`. Se nada for gravado, encerrar sem auditar.

#### GN12 — Tela desatualizada: baixar uma guia cancelada responde "Seu perfil nesta empresa não permite acessar este arquivo."

- **Onde:** `arquivos.rotas.ts:40-48`: entrega cancelada cai em `permitido = false` → 403, com mensagem de permissão.
- **Como reproduzir:** responsavel@alfa.local deixa aberta a rotina "Parcelamento" 11/2026. Ana cancela a guia. A cliente clica em baixar e recebe 403 com a mensagem de perfil.
- **Gravidade:** baixo. A mensagem é confusa, sem vazamento: é a mesma empresa.
- **Sugestão:** para entrega cancelada, responder 404 "Este documento foi cancelado pelo escritório." (ou 422 com código próprio) e recarregar a tela do cliente.

## 3. Avisos: envio → sino → "Li e estou ciente" → filtro "Não lidas pelo cliente" (D331)

### O que a sondagem ao vivo mostrou

| Passo | Resultado |
|---|---|
| Pedido de documento à Alfa | O aviso `DOCUMENTO_SOLICITADO` chega ao sino das 3 pessoas da Alfa. A contagem do sino sobe. |
| Painel com "Não lidas pelo cliente" | A rotina aparece. |
| Marcar como lido pelo sino | 200. A rotina continua no filtro, como decidido na D277 (o problema que isso causa está em E-18). |
| "Li e estou ciente" (Responsável) | 200. A rotina mostra à equipe "Renata Responsável (Alfa): confirmou". Ela continua no filtro, porque tinha outros 7 avisos sem confirmação. |
| Confirmar os outros 7 avisos da rotina | A rotina sai do filtro. Basta uma pessoa da empresa confirmar (D331). |
| Job "alertas-diarios" (Administrador) | 200: 5 vencimentos, 4 prazos internos e 13 atrasadas. O lembrete "Vencimento próximo" incluiu uma guia já paga (E-21). |

### Problemas encontrados

#### E-21 — "Vencimento próximo" lembra guia paga ou substituída e esquece a não paga

- **Onde:** `server/src/jobs/alertas.ts:71-74` x `server/src/modules/rotinas/cliente.service.ts:280`.
- **Como reproduzir:** fiscal1@gcf.local publica duas guias para a Alfa vencendo em 2 dias. Em uma, financeiro@alfa.local confirma o recebimento sem informar pagamento (rotina vira RECEBIMENTO_CONFIRMADO); na outra, informa o pagamento sem confirmar recebimento. Rodar o job diário: o cliente é lembrado da guia paga e não da não paga; o painel do cliente mostra o contrário. Guia substituída também é lembrada.
- **Gravidade:** crítico, o cliente recebe informação errada sobre guia e pode deixar de pagar a que falta.
- **Situação:** corrigido na D350 (17/12/2026). O lembrete usa o critério de "Próximos prazos": guia publicada, válida e sem pagamento. Teste: `server/tests/lembreteVencimento.test.ts`.
- **Sugestão:** usar o mesmo critério de "Próximos prazos" (tipo guia, não substituída, publicada, pagamento não informado), sem exigir rotina "Disponível".

#### A-6 / E-25 — Empresa sem responsável, ninguém é avisado e o Gestor não acha mais o documento (mudou desde 10/12)

- **Onde:** `documentos.service.ts:244-250` e `:319-325` (destinatários = responsável da rotina e da empresa); `entregas.service.ts:414-428`; `pagamentos.service.ts:49`; `alertas.ts:107`. Desde a D319 o Gestor não tem `documento.analisar` (`capacidades.ts:109-126`; rota `web/src/App.tsx:193`).
- **Como reproduzir:** admin@gcf.local cadastra empresa sem responsável fiscal, cria rotina com pedido e vincula um cliente sintético; o cliente envia o arquivo; nenhum aviso interno é gravado; gestor@gcf.local não abre a Análise de documentos; só admin@gcf.local vê o item.
- **Gravidade:** médio, porque o aviso não chega a ninguém que deva agir.
- **Sugestão:** quando a lista de destinatários sair vazia (ou só com inativos), cair para quem distribui carteira ou para os Administradores, como a D193 faz no "sem movimento".

#### E-18 — Aviso aberto pelo sino nunca mais pode ser confirmado

- **Onde:** `web/src/pages/comum/Notificacoes.tsx:35-42`, `:89-92`, `:107-110` (marca lida sem confirmar); `web/src/components/avisosCliente.tsx:58` (a janela busca só não lidas); `notificacoes.service.ts:249-260` (D331 só olha confirmação).
- **Como reproduzir:** fiscal1@gcf.local pede documento à Beta. responsavel@beta.local, antes da janela aparecer (ou depois dos 5 primeiros), abre Notificações e toca no aviso. Sair e entrar: a janela não mostra mais o aviso. Ana: rotina mostra "Ainda não lido pelo cliente" e o Painel com "Não lidas pelo cliente" lista a rotina até o fim da competência.
- **Gravidade:** médio, a equipe toma decisão (cobrar leitura) sobre um estado que o cliente não consegue mudar.
- **Sugestão:** a janela buscar avisos não confirmados (em vez de não lidos) ou o aviso do sino oferecer "Li e estou ciente"; na equipe, mostrar "aberto em ..., sem confirmação".

#### E-23 — Pedido com prazo sem prazo no aviso e sem lembrete próprio

- **Onde:** `documentos.service.ts:513`; `alertas.ts:85-96`.
- **Como reproduzir:** fiscal1@gcf.local pede documento à Alfa com prazo daqui a 2 dias; o aviso não traz o prazo; rodar o job: nenhum lembrete do pedido (o único lembrete usa a data da rotina, ver A-9).
- **Gravidade:** médio, aviso que não chega quando importa.
- **Sugestão:** pôr o prazo na mensagem do aviso e criar lembrete por pedido com prazo.

#### E-32 — "Acesso aprovado" invisível até recarregar

- **Onde:** `vinculos.service.ts:305-329`; `web/src/main.tsx:26`; `web/src/auth/AuthContext.tsx:31-42`.
- **Como reproduzir:** um cliente sintético novo pede acesso e fica logado; admin@gcf.local aprova; o sino e o seletor de empresa do cliente não mudam até recarregar.
- **Gravidade:** médio, aviso que não chega.
- **Sugestão:** recarregar a sessão quando o sino mudar ou gravar o aviso como geral da conta.

#### B-6 / DN1 — "Lido pelo cliente" no item ignora um aviso mais novo ainda não lido

- **Onde:** `web/src/components/leituraCliente.tsx:69-72`. Por pessoa, a linha pega a primeira leitura **confirmada** e pula as não confirmadas.
- **Como reproduzir:**
  1. Ana publica uma guia na Alfa.
  2. responsavel@alfa.local clica em "Li e estou ciente" no aviso e depois informa o pagamento.
  3. Ana recusa.
  4. Na rotina, o item continua "Lido pelo cliente: Renata …", enquanto o bloco "Avisos ao cliente" mostra a recusa como não lida.
- **Gravidade:** médio. A equipe pode achar que o cliente leu a recusa.
- **Sugestão:** usar o aviso **mais recente** de cada pessoa ligado ao item (não lido → "Ainda não lido: <título>"), com a regra em `shared/` e um teste.

#### C-3 — Divergência crítica em empresa sem responsável não avisa ninguém

- **Onde:** `divergencias.service.ts:198` (destinatário = responsável da rotina ou da empresa) e `:259` (`if (!c.responsavelId) continue;`). No sem movimento, a empresa sem responsável avisa os gestores.
- **Como reproduzir:** como gestor@gcf.local, cadastrar uma empresa fora de grupo e sem responsável fiscal, e configurar DAS. Como admin@gcf.local, abrir a competência, importar a demanda da rotina como "concluído" (Importar → Demandas) e pôr o prazo interno para amanhã. A divergência vira Crítica, e nem o gestor nem o admin recebem notificação (sino vazio).
- **Gravidade:** médio. É aviso que não chega a ninguém.
- **Sugestão:** em `notificarCriticas`, sem responsável, avisar quem tem `carteira.redistribuir`, como o sem movimento já faz.

#### C-15 — Responsável bloqueado: o alerta é dado como enviado, mas ninguém recebe

- **Onde:** `semMovimento.service.ts:300-312` e `divergencias.service.ts:259-270` (gravam `AlertaEnviado` e só depois notificam) × `notificacoes.service.ts:55-58` (só usuário ATIVO recebe). Os gestores só são avisados quando a empresa não tem responsável.
- **Como reproduzir:** como admin@gcf.local, bloquear fiscal2@gcf.local (Bruno) em Usuários, sem redistribuir. Importar sem movimento da Gama (do Bruno) em 3 competências seguidas. A importação mostra "1 alerta novo", e nem o gestor@gcf.local nem o admin recebem nada. Depois de redistribuir a Gama para a Ana, o alerta não volta.
- **Gravidade:** médio. É aviso que não chega a quem deveria, e fica marcado como entregue.
- **Sugestão:** tratar responsável não ATIVO como "sem responsável" (o aviso vai para os gestores), ou não gravar `AlertaEnviado` quando ninguém ativo recebeu.

#### D-19 — Os alertas da equipe vão para um destinatário só

- **Onde:** `alertas.ts:107,120` e `divergencias.service.ts:198` (`r.responsavelId ?? r.empresa.responsavelFiscalId`) × os avisos de documento, comprovante e pedido, que vão para os dois.
- **Como reproduzir:** depois da troca do D-17 (Alfa: Ana → Bruno), rodar o alerta diário com uma rotina da Alfa atrasada. A notificação "rotina atrasada" vai para a Ana e para os gestores, não para o Bruno. Se o responsavel@alfa.local enviar um documento, o aviso vai para os dois.
- **Gravidade:** médio. O novo responsável não recebe o aviso das rotinas atrasadas da empresa.
- **Sugestão:** mandar também ao responsável da empresa quando ele for diferente do da rotina, como nos documentos; ou resolver pela raiz com o D-17.

#### D-27 — Bloquear um Fiscal com carteira não pede redistribuição

- **Onde:** `usuarios.service.ts:115-156` (o bloqueio não olha a carteira) × `notificacoes.service.ts:55-58` (avisos a usuário não ATIVO são descartados). `competencias.service.ts:86` continua copiando o fiscal bloqueado para as rotinas novas.
- **Como reproduzir:** como admin@gcf.local, bloquear fiscal1@gcf.local (Ana, responsável pela Alfa e pela Beta). Em Usuários, nenhuma mensagem diz que ela tinha empresas na carteira. Como responsavel@alfa.local, enviar um documento num pedido da Alfa: o aviso "documento recebido" vai para `[responsável da rotina, responsável da empresa]` = Ana, que está bloqueada. Gestor e admin não recebem nada (conferir o sino de gestor@gcf.local).
- **Gravidade:** médio. Os avisos da carteira se perdem sem que ninguém perceba.
- **Sugestão:** ao bloquear ou revogar, mostrar quantas empresas e rotinas ficam sem responsável ativo e oferecer a redistribuição; enquanto isso, mandar os avisos aos gestores.

#### A-8 — Aceite não avisa o cliente

- **Onde:** `documentos.service.ts:438-454`.
- **Como reproduzir:** fiscal1@gcf.local aceita um envio da Alfa; o sino de responsavel@alfa.local não muda.
- **Gravidade:** baixo, decisão de produto sem dano.
- **Sugestão:** decidir avisar (talvez agrupado por rotina) ou registrar que não avisa.

#### A-15 — Avisos de documentos abrem a Central sem a competência (mudou desde 10/12)

- **Onde:** `documentos.service.ts:143`, `:471`, `:514`; `competencias.service.ts:144`. As telas já usam `web/src/lib/linkDocumentos.ts` (D295).
- **Como reproduzir:** com 11/2026 aberta, fiscal1@gcf.local pede complemento num documento de 10/2026 da Alfa; responsavel@alfa.local toca no aviso: a Central abre em 11/2026.
- **Gravidade:** baixo, o cliente chega pela faixa "Também há pedidos pendentes em...".
- **Sugestão:** pôr `?competencia=AAAA-MM` no link dos avisos.

#### E-19 — Avisos de vencimento, guia vencida e prazo de documentos sem rotina ligada

- **Onde:** `alertas.ts:44-61`; `pagamentos.service.ts:244-285`.
- **Como reproduzir:** rodar o job diário com guia da Alfa vencida; Ana abre a rotina: o aviso não está em "Avisos ao cliente" nem entra no filtro D331.
- **Gravidade:** baixo, falta rastreio.
- **Sugestão:** passar rotinaIds/itensIds das linhas agrupadas.

#### E-20 — `emailEnviadoEm` nunca é gravado

- **Onde:** `prisma/schema.prisma:931`; `notificacoes.service.ts:52-99`.
- **Como reproduzir:** qualquer aviso com e-mail; a coluna fica nula.
- **Gravidade:** baixo, só auditoria.
- **Sugestão:** gravar depois do envio bem-sucedido.

#### E-33 — Troca de perfil reenvia "Acesso aprovado"

- **Onde:** `vinculos.service.ts:305-329`.
- **Como reproduzir:** admin@gcf.local muda o perfil de administrativo@alfa.local; ele recebe "Acesso aprovado" de novo.
- **Gravidade:** baixo, mensagem confusa.
- **Sugestão:** texto próprio ou nenhum aviso.

#### E-34 — Aprovação automática com tipo de "solicitação"

- **Onde:** `vinculos.service.ts:199-205`.
- **Como reproduzir:** cliente sintético com o e-mail de contato da empresa pede acesso; o e-mail abre com "Há uma nova solicitação de acesso" e o título diz "aprovado automaticamente".
- **Gravidade:** baixo, mensagem confusa.
- **Sugestão:** usar outro tipo existente, sem mexer em templates.ts.

#### B-19 — Alerta diário de guia vencida sem ligação com a rotina e a guia

- **Onde:** `pagamentos.service.ts:270-282`, sem `rotinaIds`/`itensIds`. Com a D331, esse alerta também fica fora do filtro "Não lidas pelo cliente" (`notificacoes.service.ts:249-260`).
- **Como reproduzir:** rodar `alertarGuiasVencidas()`. A rotina da guia vencida da Alfa não mostra o aviso em "Avisos ao cliente" nem entra no filtro D331 por causa dele.
- **Gravidade:** baixo. É uma lacuna da D277, sem dano direto.
- **Sugestão:** gravar `rotinaIds`/`itensIds` das guias de cada aviso (por pessoa e empresa).

#### GN8 — Filtro "Não lidas pelo cliente" (D331) prende guia paga sem confirmação e guia vencida bloqueada

- **Onde:** `painel.service.ts:236-238` com `ENTREGA_NAO_CONFIRMADA` (`entregas.service.ts:43`): conta toda guia válida sem confirmação de recebimento. Uma guia com pagamento informado (cliente "Concluído") ou vencida e bloqueada (não pode ser aberta, então não pode ser confirmada) nunca sai do filtro.
- **Como reproduzir:**
  1. responsavel@alfa.local informa o pagamento de uma guia sem confirmar o recebimento.
  2. Ana usa o filtro "Não lidas pelo cliente" no Painel e a rotina continua lá.
  3. O mesmo acontece com a guia vencida da Alfa.
- **Gravidade:** baixo. Leva a cobranças desnecessárias, sem dano fiscal.
- **Sugestão:** excluir do critério de documento a guia com pagamento informado ou além e a guia bloqueada para download (o aviso dela continua contando).

#### DN5 — Resumo "X de Y lido(s)" da gestão conta pessoas e corta em 50

- **Onde:** `RotinaExecucao.tsx:449-450`; `notificacoes.service.ts:232-240` (`take: 50`, uma linha por pessoa) x filtro D331 (por aviso, "basta uma", sem limite).
- **Como reproduzir:** rotina da Alfa com aviso a responsavel@alfa.local, financeiro@alfa.local e grupo@cliente.local; só um confirma. O resumo diz "1 de 3 lidos", e o Painel trata o aviso como lido.
- **Gravidade:** baixo, leituras diferentes do mesmo fato, sem dano direto.
- **Sugestão:** contar por aviso, como a D331, e não cortar em 50.

#### DN6 — Aviso de quem perdeu o acesso prende a rotina no filtro

- **Onde:** `notificacoes.service.ts:249-260` (não confere se o destinatário ainda tem vínculo ativo).
- **Como reproduzir:** fiscal1@gcf.local pede documento à Alfa; antes de alguém confirmar, admin@gcf.local revoga o acesso de todos os destinatários do aviso (ou só de quem o recebeu). A rotina fica no filtro "Não lidas pelo cliente" até o fim da competência sem ninguém poder confirmar.
- **Gravidade:** baixo, caso raro sem dano fiscal.
- **Sugestão:** ignorar avisos de usuários sem vínculo ativo na empresa.

#### DN7 — Pedido ou complemento em empresa sem ninguém que envia documentos

- **Onde:** `documentos.service.ts:466-476` e `:479-521` (`usuariosClienteComCapacidade(..., 'documento.enviar')` pode vir vazio); `SolicitacoesRotina.tsx:166` ("O cliente será notificado.").
- **Como reproduzir:** admin@gcf.local cadastra empresa sintética com cliente só de perfil sem `documento.enviar` (ou sem cliente); fiscal pede documento; nenhum aviso é gravado, o modal disse que o cliente seria avisado, e nem "Avisos ao cliente" nem o filtro D331 mostram a falta.
- **Gravidade:** baixo, caso raro; a equipe recebe a promessa de aviso que não sai.
- **Sugestão:** quando não houver destinatário, dizer isso na resposta e na tela da rotina.

#### DN8 — "Li e estou ciente" em aviso geral grava a empresa aberta na auditoria

- **Onde:** `notificacoes.service.ts:216-223` (audita com o `empresaId` da rota mesmo quando o aviso não é de empresa); rota em `notificacoes.rotas.ts:52-57`.
- **Como reproduzir:** grupo@cliente.local com a Alfa aberta confirma um aviso geral da conta; a auditoria registra a confirmação na Alfa.
- **Gravidade:** baixo, só auditoria.
- **Sugestão:** auditar com a empresa do aviso (nula quando geral).

#### DN9 — Religar a opção reavisa pedidos avulsos que já estavam pendentes

- **Onde:** `documentos.service.ts:136-148` (relista todos os PENDENTE das rotinas afetadas, avulsos incluídos).
- **Como reproduzir:** Construtora Lençóis (opção desligada): admin@gcf.local faz um pedido avulso (cliente4@cliente.local é avisado); depois liga a opção aplicando nas abertas; o aviso "Documentos pedidos pelo escritório" lista de novo o avulso.
- **Gravidade:** baixo, aviso repetido de algo já pedido.
- **Sugestão:** listar só os pedidos que voltaram a pendente nessa ação.

## 4. Contadores: Gestão, Painel, Indicadores, calendário e Minhas atividades para o mesmo filtro

### O que a sondagem ao vivo mostrou

Gestor com Responsável = Ana Fiscal, competência 11/2026, seed recém-criado:

| Contador | Telas | Números | Situação |
|---|---|---|---|
| Rotinas (18) e por status | Painel × Indicadores | 18 × 18; AGUARDANDO_CLIENTE 9, DISPONIVEL 6, EM_ANDAMENTO 3 nos dois | bate |
| Documento não localizado | Gestão × Painel | 9 × 9 | bate |
| Prontos para envio | Gestão × Painel | 3 × 3 | bate |
| Apurações pendentes | Gestão × Painel (sem "Disponível" e "Confirmado") | 12 × 12 | bate |
| Empresas (escritório) | Gestão × Painel | 24 × 24 | bate |
| Documentos para analisar | Minhas atividades × fila da Análise (Ana) | 4 × 4 | bate |
| Guias para conferir | Minhas atividades × Conferência (Ana) | 0 × 0 | bate (o seed não tem o caso do CN7) |
| Vencimentos de dezembro ainda abertos | Calendário × Painel | 10 × 10 | bate |
| Atrasadas | faixa da Gestão × soma do Painel em 09, 10 e 11/2026 | 6 × 6 | bate na soma; o link "Abrir todas no Painel" abre só 11/2026, com 2 (CN1) |
| Perto da data recomendada | Gestão × Painel | **10 × 6** | não bate (V1) |
| Aguardando o cliente | Minhas atividades × "Ver todos no Painel" (Ana) | **13 × 10** | não bate (A-11 / C-9) |
| Divergências críticas | cartão da Gestão × Painel | **8 divergências × 7 rotinas com qualquer divergência** | não há filtro igual (V2, C-6) |

### Problemas encontrados

#### A-11 / C-9 — "Aguardando o cliente" conta todas as competências, o link abre uma só

- **Onde:** `minhaCarteira.service.ts:48`; `MinhaCarteira.tsx:105`; `painel.service.ts:118-120`.
- **Como reproduzir:** com duas competências abertas e rotinas da Alfa aguardando o cliente nas duas, fiscal1@gcf.local vê em Minhas atividades o total das duas; "Ver todos no Painel" abre só a mais recente.
- **Gravidade:** médio, porque o número de uma tela não aparece na outra.
- **Sugestão:** levar a competência no link ou contar por competência.

#### C-10 / E-24 — Avisos diários de atraso e de prazo próximo abrem o Painel numa competência só

- **Onde:** `alertas.ts:110` (`/interno/painel?prazoDias=${dias}&minhaCarteira=true`) e `:123` (`/interno/painel?atrasadas=TODAS`) × `painel.service.ts:120`. A D335 diz que o aviso "continua abrindo o Painel já filtrado", mas não trata da competência.
- **Como reproduzir:** ter uma rotina da Ana atrasada em 10/2026 e outra em 11/2026. Rodar o alerta diário (Configurações → tarefas, como admin@gcf.local). Como fiscal1@gcf.local, o aviso diz "2 rotina(s) atrasada(s)"; clicar no link mostra 1.
- **Gravidade:** médio. O link abre com outro filtro e esconde atraso de competência anterior.
- **Sugestão:** a mesma do C-9: link com "todas as competências".

#### CN1 — Gestão: "Abrir todas no Painel" da faixa abre com outro recorte

- **Onde:** `VisaoGeral.tsx:86` (`FAIXA_NO_PAINEL`: ATRASADAS → `atrasadas=TODAS`, HOJE → `prazoDias=0`, PROXIMOS_3 → `prazoDias=3`) e `:179` (o link leva o `competencia` cru da URL). Na faixa, os contadores valem para todas as competências e são exclusivos entre si (`vencimentos.service.ts:38-40`: HOJE = nada antes de hoje e alguma data hoje; PRÓXIMOS 3 = nada antes de amanhã). No Painel, a busca é numa competência só (`painel.service.ts:120`), e `filtroPrazoProximo` (`atraso.ts:31-37`) inclui hoje e não exclui o que já está atrasado pela outra data. Tela: Gestão do escritório (D335).
- **Como reproduzir:**
  1. Como gestor@gcf.local, ter uma rotina atrasada em 10/2026 e outra em 11/2026. Na Gestão, clicar no contador "Atrasadas (2)" e depois em "Abrir todas no Painel": o Painel abre em 11/2026 e lista 1.
  2. Sem nenhuma faixa escolhida, o título da lista é "Atrasadas e vencendo em até 3 dias", mas o link não leva filtro de faixa, e o Painel lista a competência inteira.
  3. Faixa "Vencem hoje": uma rotina com prazo interno ontem e vencimento hoje conta em "Atrasadas", mas aparece também no Painel com `prazoDias=0`. Faixa "Próximos 3 dias": o Painel com `prazoDias=3` inclui também as de hoje.
- **Gravidade:** médio. O link abre com outro filtro: some atraso de competência anterior e entram itens de outra faixa.
- **Sugestão:** o Painel aceitar "todas as competências" e filtros de faixa iguais aos da faixa (reusar as expressões de `vencimentos.service.ts:38-40`); sem faixa escolhida, o link usar o filtro "atrasadas ou até 3 dias".

#### V1 — Gestão: "Perto da data recomendada (N)" conta todas as competências, e "Ver todos" abre uma só

- **Onde:** `server/src/modules/visaoGeral/visaoGeral.service.ts:77` (conta com `escopoRotina` e `proximas`, sem competência) × `web/src/pages/interno/VisaoGeral.tsx:358` e `:375` (o total da seção e o link "Mostrando n de N" levam `competencia: comp`) × `server/src/modules/rotinas/painel.service.ts:151` (o Painel filtra dentro de uma competência).
- **Como reproduzir:** como gestor@gcf.local, na Gestão do escritório, escolher Responsável = Ana Fiscal. A seção "Perto da data recomendada" diz **10**. Clicar em "Ver todos no Painel": o Painel abre em 11/2026 com "Perto da data recomendada" ligado e lista **6**. Ao vivo, com o seed: `GET /api/interno/visao-geral?competencia=2026-11&responsavelId=<Ana>` → `proximasDaRecomendada: 10`; `GET /api/interno/painel?competencia=2026-11&responsavelId=<Ana>` → `resumo.proximasDaRecomendada: 6`.
- **Gravidade:** médio. É o mesmo tipo de A-11/C-9, C-10/E-24 e CN1: o número da Gestão não aparece na lista que ele abre, e as rotinas de outra competência somem da lista.
- **Sugestão:** escolher uma regra só para todos esses atalhos: ou o número conta a competência do link, ou o Painel ganha "todas as competências" e o link a usa. Registrar em DECISOES.

#### B-4 — Conferência corta em 500 e "Marcar todas" quebra acima de 200

- **Onde:**
  - `guiasImportadas.service.ts:78` (take 500) × `:111-113` (contagem real);
  - o rótulo da aba usa o total da lista (`ConferenciaTela.tsx:29-33` e `:41`);
  - `lotes.rotas.ts:110` aceita no máximo 200;
  - `ConferirGuias.tsx:152` marca todas as publicáveis;
  - o toast mostra a mensagem do zod (`ConferirGuias.tsx:85`).
- **Como reproduzir:** com mais de 500 guias aguardando, a aba mostra (500) e a Gestão e Minhas atividades mostram o número real. Com mais de 200, "Marcar todas" seguido de "Publicar marcadas" dá 400 "entregaIds: …".
- **Gravidade:** médio. Os números das telas não batem, e a ação em lote falha com mensagem técnica.
- **Sugestão:** paginar e mostrar "exibindo 500 de N"; no front, publicar em blocos de 200 (ou limitar a marcação) com mensagem amigável.

#### B-8 — Pagamentos e pedidos além de 8 não têm lista

- **Onde:** `MinhaCarteira.tsx:120` e `:134` ("Ver o Painel" → `/interno/painel?minhaCarteira=true`). O Painel não filtra pagamento nem pedido (`painel.service.ts:26-57`), e o GET `/interno/pedidos-cliente` não tem tela.
- **Como reproduzir:** ter 9 ou mais pagamentos informados (ou pedidos) na carteira da Ana e clicar em "Ver o Painel".
- **Gravidade:** médio. Itens acima de 8 ficam fora de qualquer lista.
- **Sugestão:** filtros "Pagamento a conferir" e "Pedido de nova guia" no Painel (ou uma lista própria) e links apontando para eles.

#### V2 — Gestão: "Divergências críticas" conta divergências de todas as competências e não tem lista que bata

- **Onde:** `server/src/modules/visaoGeral/visaoGeral.service.ts:76` (agrupa divergências ABERTAS por gravidade, com `escopoRotina` e sem competência: conta **divergências**, não rotinas) × `web/src/pages/interno/VisaoGeral.tsx:184-191` (o cartão só tem link para quem tem `divergencia.resolver`; o Gestor fica sem link, D322) × `server/src/modules/rotinas/painel.service.ts:150` (o filtro "Com divergência" do Painel conta **rotinas** da competência com divergência aberta de **qualquer** gravidade, ver C-6).
- **Como reproduzir:** como gestor@gcf.local, Gestão com Responsável = Ana Fiscal: o cartão "Divergências críticas" mostra **8**. Ao vivo (no banco do e2e, depois das sondagens): as rotinas da Ana com divergência crítica aberta são **3** em 11/2026 e **4** em 10/2026 (7 rotinas, 8 divergências). O Painel de 11/2026 com "Com divergência" lista **9**, porque conta também Atenção e Informativa. Nenhum filtro do Painel devolve o 8 do cartão.
- **Gravidade:** baixo. Hoje o cartão do Gestor é só número, sem link. Mas qualquer link que se crie para ele (o pedido seguinte, nos cartões da Gestão) precisa de um filtro novo no Painel, com a mesma contagem e o mesmo recorte de competência.
- **Sugestão:** definir o que o cartão conta (rotinas ou divergências; competência do filtro ou todas) e criar no Painel um filtro "com divergência crítica aberta" com a mesma regra, para o número bater com a lista.

#### C-1 — Gestão: "Empresas sem movimento (N)" conta mais que o "Ver no Painel"

- **Onde:** `visaoGeral.service.ts:342-356` (`resumoSemMovimento`: todas as empresas em alerta, sem olhar a competência e filtrando pelo responsável da **empresa**) × `VisaoGeral.tsx:420` (link com `competencia`, `semMovimento=true` e `responsavelId`) × `painel.service.ts:137` (Painel: só empresas com rotina na competência, e o responsável é o da **rotina**, D317). Tela: Gestão do escritório → "Empresas sem movimento".
- **Como reproduzir:** como admin@gcf.local, ter em alerta de sem movimento uma empresa sem rotina na competência escolhida (por exemplo, uma empresa sem DAS configurado: Importar → Sem movimento, com 3 competências). Como gestor@gcf.local, abrir Gestão: o cartão mostra N. Clicar em "Ver no Painel": a lista tem N−1 empresas. Com o filtro "Responsável = Bruno", a diferença também aparece se a empresa for do Bruno e a rotina, da Ana.
- **Gravidade:** baixo. O número sobra, não falta: nenhuma pendência some.
- **Sugestão:** em `resumoSemMovimento`, contar com o mesmo recorte do Painel (competência e `filtroResponsavelRotina`), ou trocar o rótulo para "N em alerta · M com rotina nesta competência".

#### C-6 — Painel: "Com divergência (N)" conta divergências só Informativas

- **Onde:** `painel.service.ts:150` (filtro) e `:181` (contagem): qualquer divergência ABERTA.
- **Como reproduzir:** como fiscal1@gcf.local, ter uma rotina com documento identificado e o gestor ainda "pendente" (o que gera uma divergência Informativa). No Painel → Filtros → "Com divergência (1)", a linha mostra só o status (ex.: "Programada"), sem sinal de divergência.
- **Gravidade:** baixo. Confunde, mas nenhuma pendência some.
- **Sugestão:** contar só Crítica e Atenção, ou trocar o rótulo para "(inclui informativas)".

#### C-7 — Divergências: com o filtro "Tipo", os cartões de gravidade continuam contando todos os tipos

- **Onde:** `divergencias.consulta.ts:71` (`base` sem tipo) e `:75-76` (`groupBy` por gravidade e por tipo sobre `base`) × `Divergencias.tsx:70,115-117`.
- **Como reproduzir:** como fiscal1@gcf.local, em Divergências, escolher Tipo "Concluído sem evidência". O cartão "Críticas" mostra 2; ao clicar nele, a lista mostra 1.
- **Gravidade:** baixo. É uma diferença visível na própria tela.
- **Sugestão:** calcular `porGravidade` com o filtro de tipo e `porTipo` com o de gravidade.

#### C-13 — Minhas atividades: "Ver o Painel" em pagamentos e pedidos

- **Onde:** `MinhaCarteira.tsx:120` (Pagamentos informados para conferir) e `:134` (Pedidos de nova guia).
- **Como reproduzir:** como fiscal1@gcf.local, com mais de 8 pagamentos informados pela financeiro@alfa.local, clicar em "Ver o Painel": o Painel não tem filtro de pagamento nem de pedido.
- **Gravidade:** baixo. O Fiscal acha os itens pela rotina, mas o link não leva a eles.
- **Sugestão:** apontar para a Conferência (aba de pagamentos) e para uma lista de pedidos, ou mostrar todos na gaveta.

#### C-14 — Painel do Fiscal: o cartão "Empresas" fica ativo com outros filtros ligados

- **Onde:** `Painel.tsx:354` (o `ativo` só olha `status`, `atrasadas`, `aguardandoCliente`, `novosArquivos`, `prontoParaEnvio` e `reconciliacao`; ignora sem movimento, com divergência, documento não localizado, prazo e data recomendada).
- **Como reproduzir:** como fiscal1@gcf.local, no Painel → Filtros, marcar "Sem movimento": o cartão "Empresas" continua destacado, com o total de todas as empresas.
- **Gravidade:** baixo. É cosmético.
- **Sugestão:** incluir os demais filtros na condição `ativo`.

#### DN4 — "Envios avulsos para analisar" conta pedidos da equipe e o link ignora o responsável

- **Onde:** `server/src/modules/visaoGeral/visaoGeral.service.ts:98` (`avulsa: true, status: 'EM_ANALISE'`, sem origem); `web/src/pages/interno/VisaoGeral.tsx:252-258` (link `?responsavelId=`); `web/src/pages/interno/documentos/FilaDocumentos.tsx:73-74` (a fila não lê `responsavelId`).
- **Como reproduzir:** fiscal1@gcf.local pede documento avulso à Alfa; responsavel@alfa.local envia. admin@gcf.local, Gestão do escritório filtrada pela Ana: "Envios avulsos para analisar (1)" conta um pedido da equipe, e o link abre a fila com documentos de todos os responsáveis.
- **Gravidade:** baixo, número com rótulo impreciso e lista mais larga, sem dano.
- **Sugestão:** contar só envios do cliente (ou renomear) e fazer a fila respeitar o responsável.

#### CN2 — Empresas inativas: a Gestão as tira das contas, o Painel e o resto não

- **Onde:** `visaoGeral.service.ts:206` (as rotinas da competência na Gestão: `empresa: { ativa: true }`) e `reconciliacao.service.ts:33-35` × `painel.service.ts:130-139`, faixa (`vencimentos.service.ts:38-40`), Indicadores (`indicadores.service.ts:40-45`), Calendário (`calendario.service.ts:133-146`) e alertas, que não filtram.
- **Como reproduzir:** como admin@gcf.local, desativar a Delta (ficha → inativa). Como gestor@gcf.local, a Gestão "Concluídas em 11/2026: a de b" diminui em b; o total do Painel 11/2026 (minhaCarteira=false), os Indicadores de 11/2026 e o contador "Atrasadas" da faixa continuam contando as rotinas da Delta. O seed não tem empresa inativa, então é preciso desativar uma.
- **Gravidade:** baixo. É raro, e só aparece depois de desativar uma empresa com rotinas abertas.
- **Sugestão:** escolher uma regra (empresa inativa conta ou não) e aplicá-la num filtro comum de rotina, usado por todas essas consultas.

#### CN6 — Indicadores escolhem a competência padrão por outra regra

- **Onde:** `indicadores.service.ts:248-250` (a última `Competencia` cadastrada) × `competencias.service.ts:174-181` (o Painel e a Gestão usam a última competência **com rotinas**).
- **Como reproduzir:** como admin@gcf.local, abrir uma competência nova quando nenhuma empresa tem rotina para ela (ou antes de configurar rotinas). Como gestor@gcf.local, os Indicadores abrem nessa competência vazia, e o Painel e a Gestão abrem na anterior.
- **Gravidade:** baixo. É raro, e a competência aparece na tela.
- **Sugestão:** usar `competenciaMaisRecente()` também nos Indicadores.

#### CN7 — "Guias para conferir": Minhas atividades e Conferência usam fórmulas diferentes (a confirmar ao vivo)

- **Onde:** `minhaCarteira.service.ts:44` (`aguardandoConferencia: true, canceladaEm: null, substituidaEm: null`) × `guiasImportadas.service.ts:44-48` (`aguardandoConferencia: true, canceladaEm: null, disponibilizadaEm: null`, sem `substituidaEm`).
- **Teste exato:** como fiscal1@gcf.local, importar um lote com a guia DAS da Alfa (ela vai para conferência) e depois importar outra guia que a substitua. Comparar o número da gaveta "Guias para conferir" (`GET /api/interno/minha-carteira`) com a aba de guias da Conferência (`GET /api/interno/guias-importadas`). Esperado: o mesmo número. Se a substituída continuar com `aguardandoConferencia = true`, ela aparece só na Conferência; se uma guia publicada mantiver a marca, ela aparece só em Minhas atividades.
- **Gravidade:** baixo (se se confirmar, sobe para médio, porque é número diferente entre telas).
- **Sugestão:** um único `where` compartilhado (`ondeAguardando`) para as duas telas.

#### CN8 — Calendário interno e Divergências abertas cortam em 5.000 sem avisar

- **Onde:** `calendario.service.ts:153` (`take: 5000` sem `orderBy`, período de até 120 dias) e `divergencias.consulta.ts:83` (abertas: `take: 5000` sem `orderBy`, ordenadas e paginadas em memória, enquanto o `total` conta todas).
- **Como reproduzir:** precisa de volume (mais de 5.000 rotinas no período ou mais de 5.000 divergências abertas): como gestor@gcf.local, abrir o Calendário em 120 dias. Os eventos cortados são arbitrários, e não há aviso. Não dá para reproduzir com o seed.
- **Gravidade:** baixo. Hoje é improvável, mas, num escritório grande, esconderia prazos sem avisar.
- **Sugestão:** pôr `orderBy` (data / gravidade) antes do `take` e mostrar "mostrando os primeiros N" quando cortar.

#### GN7 — "Concluída" quer dizer três coisas diferentes (parcialmente decidido: D34, D36, D102 e D240)

- **Onde:**
  - Gestão e Indicadores contam DISPONIVEL + RECEBIMENTO_CONFIRMADO (`visaoGeral.service.ts:258` e `:301`; `indicadores.service.ts:135` e `:272`);
  - o selo do Painel diz "Disponível" para DISPONIVEL e "Concluída" só para RECEBIMENTO_CONFIRMADO (`statusPrincipal.ts:41-42`);
  - o cliente considera concluído o recebimento sem pagamento pendente ou o pagamento informado (`etapaCliente.ts:112`).
  - Nenhuma das três olha a verificação do pagamento pela equipe.
- **Como reproduzir:** com admin@gcf.local, compare "Concluídas na competência" na Gestão com o número de linhas "Concluída" do Painel na mesma competência. As rotinas "Disponível" entram no primeiro e não no segundo; para o cliente, elas aparecem como "Guia disponível".
- **Gravidade:** baixo. As definições estão decididas, mas os nomes iguais confundem a leitura entre telas.
- **Sugestão:** renomear o cartão da Gestão para "Publicadas" (ou "Entregues") ou alinhar o selo do Painel. Registrar numa decisão quando a rotina é "concluída" para cada público.

#### B-11 — Contadores de Minhas atividades ficam velhos depois de agir na rotina

- **Onde:**
  - `RotinaExecucao.tsx:341`, `:479` e `:481` só recarregam a rotina;
  - `pagamentos.tsx:308-315`;
  - `main.tsx:24-25` (staleTime 20 s, sem recarregar ao focar).
- **Como reproduzir:** Ana abre "Conferir pagamento" pela Minhas atividades, verifica e volta em menos de 20 s. O contador ainda mostra o número antigo.
- **Gravidade:** baixo. É um número desatualizado por alguns segundos.
- **Sugestão:** no sucesso dessas ações, invalidar `['interno']`, como já faz `ConferirGuias.tsx:81`.

#### C-4 — Resolver divergência não atualiza as outras telas

- **Onde:** `web/src/components/divergencias.tsx:42-48` (ModalResolverDivergencia, sem `invalidateQueries`) com `main.tsx:23-24` (cache de 20 s, sem recarregar ao focar).
- **Como reproduzir:** como fiscal1@gcf.local, abrir Minhas atividades → "Divergências abertas (N)" → Resolver uma → voltar em menos de 20 s: a gaveta ainda mostra N e o item resolvido.
- **Gravidade:** baixo. A diferença dura até 20 s ou até recarregar.
- **Sugestão:** no onSuccess, chamar `qc.invalidateQueries({ queryKey: ['interno'] })`, como em `movimento.tsx:95-96`.

#### D-21 — Trocar o responsável na rotina não atualiza as outras telas

- **Onde:** `RotinaExecucao.tsx:112-117` (só `refetch()`).
- **Como reproduzir:** como gestor@gcf.local, trocar o responsável de uma rotina e voltar ao Painel em menos de 20 s: a coluna "Responsável" ainda mostra o antigo.
- **Gravidade:** baixo. A diferença dura até 20 s.
- **Sugestão:** invalidar `['interno']` no onSuccess.

#### C-2 — Marcar "sem movimento" duas vezes em paralelo gera duas auditorias

- **Onde:** `semMovimento.service.ts:142-159`, `POST /api/interno/rotinas/:id/movimento`.
- **Como reproduzir:** como fiscal1@gcf.local, abrir a mesma rotina DAS da Alfa em duas abas, numa competência ainda sem marcação, e clicar em "Sem movimento" nas duas quase juntas (ou mandar duas requisições POST iguais em paralelo). As duas respondem 200 e a auditoria mostra `movimento.marcado_sem_movimento` duas vezes.
- **Gravidade:** baixo. A linha é gravada uma vez só; sobra apenas um registro de auditoria.
- **Sugestão:** gravar com condição (updateMany / create capturando P2002) e auditar só quando algo mudou.

#### C-5 — Vincular a mesma demanda em paralelo aplica a situação duas vezes

- **Onde:** `conferencia.service.ts:285-291` (`vincularItem` chama `tratador.vincular`, que aplica a situação, antes da conclusão atômica do item) × `demandas.service.ts:406-423`. Rota: `POST /api/interno/conferencia/:id/vincular`.
- **Como reproduzir:** com uma linha de demanda pendente na conferência de uma empresa da Ana, fiscal1@gcf.local e admin@gcf.local clicam em "Vincular" na mesma linha quase juntos (o Gestor já não tem `conferencia.operar`). Uma resposta é 200 e a outra 409, mas a auditoria mostra `rotina.situacao_gestor` duas vezes.
- **Gravidade:** baixo. O estado final é o mesmo; sobra uma aplicação e uma auditoria.
- **Sugestão:** reservar o item (concluir com condição PENDENTE) antes de aplicar a situação, ou fazer as duas coisas na mesma transação.

#### CN5 — Painel: "Voltar à reconciliação" perde o filtro de responsável

- **Onde:** `Painel.tsx:472` (o link leva só `competencia` e `rotinaReconciliacao`) × `VisaoGeral.tsx:536` (o link para o Painel leva `responsavelId`).
- **Como reproduzir:** como gestor@gcf.local, na Gestão com Responsável = Bruno, abrir a reconciliação e clicar num número (vai ao Painel com o Bruno). Depois clicar em "Voltar à reconciliação": a Gestão volta sem o filtro do Bruno, e os números mudam.
- **Gravidade:** baixo. É só um filtro perdido na navegação.
- **Sugestão:** incluir `responsavelId: f.responsavelId` no link de volta.

## 5. Permissões: cada perfil vê e faz só o que deve, pela tela, pela URL e pela API

### O que a sondagem ao vivo mostrou

| Perfil | Tentativa | Resultado |
|---|---|---|
| Gestor | mudar etapa, publicar guia, pedir documento, aceitar, pedir complemento, cancelar entrega, confirmar pagamento, resolver divergência | 403 em todas |
| Gestor | abrir Divergências, Conferência e fila de documentos; rodar tarefa agendada | 403 em todas |
| Gestor | Painel, Indicadores, baixar arquivo | 200 (consulta, como previsto) |
| Gestor | trocar o responsável da rotina | 200. Está previsto no `docs/PERFIL_GESTOR.md` ("Trocar o responsável continua"), não é problema. |
| Gestor | ligar "Pedir documentos" com "Aplicar nas rotinas abertas" | **200, e mudou a etapa de uma rotina** (DN2) |
| Fiscal | usuários, abrir competência, rodar tarefa, Indicadores, Auditoria, redistribuir carteira, editar empresa, atribuir rotinas em lote | 403 em todas |
| Financeiro (Alfa) | Central de documentos, envio avulso | 403 |
| Administrativo (Alfa) | informar pagamento, baixar guia | 403; o Início vem sem pagamentos |
| Cliente → `/api/interno` e equipe → `/api/cliente` | | 403 |

Pela URL, o Fiscal ainda abre telas de administração que a API recusa (CN3).

### Problemas encontrados

#### DN2 — Gestor opera rotinas pela edição da empresa ("Aplicar também nelas")

- **Onde:** `server/src/modules/empresas/empresas.rotas.ts:178-188` (`PATCH /api/interno/empresas/:id` só exige `empresa.gerenciar`) → `documentos.service.ts:113-151` (aceita pedidos como "fora do portal" sem analista, desfaz complemento, chama `reavaliarRotina` que muda o status, avisa o cliente); `capacidades.ts:109-126` (Gestor tem `empresa.gerenciar`; o Fiscal não); tela `web/src/pages/interno/Empresas.tsx:807-833`. `docs/PERFIL_GESTOR.md` mantém a edição da empresa, mas não trata esse efeito.
- **Como reproduzir:** fiscal1@gcf.local pede complemento num documento automático da Alfa (rotina volta a "Aguardando cliente"). gestor@gcf.local, Empresas › Alfa › editar, desmarca "Pedir documentos ao cliente pelo portal", escolhe "Aplicar também nelas", salva. Resultado: o pedido vira ACEITO "fora do portal" sem analista, a rotina passa a "Documentos em análise", a auditoria registra `empresa.pedir_documentos_aplicado` pelo Gestor e Ana não recebe aviso. No sentido inverso (Construtora Lençóis, opção desligada, rotina com documento exigido já "Em andamento" pelo Fiscal): o Gestor liga a opção e aplica; a rotina volta sozinha para "Aguardando cliente" (transição silenciosa, contra o comentário de `documentos.service.ts:45-49`) e cliente4@cliente.local recebe "Documentos pedidos pelo escritório".
- **Gravidade:** crítico, permissão indevida: quem não opera (D319) aceita documentos, desfaz decisão do Fiscal e muda a etapa da rotina, enquanto o Fiscal da carteira nem pode fazer isso.
- **Sugestão:** exigir capacidade de operação (por exemplo a de alterar status da rotina e analisar documento) para aplicar nas rotinas abertas, ou deixar a aplicação só para o Administrador; avisar o responsável das rotinas afetadas; registrar em DECISOES se o Gestor deve manter isso.

#### C-16 — Quem responde pela rotina aberta opera a rotina, mas recebe 404 na ficha da empresa

- **Onde:** `acesso.service.ts:174-188` (`podeOperarEmpresa` olha o responsável da empresa e o da rotina **configurada**) × `filtroCarteiraRotina` (olha a rotina **da competência**) × `competencias.service.ts:86` (a rotina nasce com uma cópia do responsável).
- **Como reproduzir:** como gestor@gcf.local, trocar o responsável da Alfa de Ana para Bruno pela ficha. Como fiscal1@gcf.local, a rotina aberta da Alfa continua no Painel e abre (200); clicar no nome da empresa na rotina leva a "Empresa não encontrada" (404).
- **Gravidade:** médio. As telas dão respostas diferentes sobre a mesma carteira.
- **Sugestão:** resolver junto com o D-17 (levar as rotinas abertas na troca), ou considerar a RotinaCompetencia em `podeOperarEmpresa`.

#### D-20 — Quem responde só pela rotina não abre os arquivos dela

- **Onde:** `acesso.service.ts:140-146` (a linha 145 exige `podeOperarEmpresa` mesmo para arquivo de rotina da carteira, contra o comentário e a D252); `arquivos.rotas.ts:66-73`.
- **Como reproduzir:** como gestor@gcf.local, na rotina DAS da Alfa, trocar "Responsável" para o Bruno (`PATCH /api/interno/rotinas/:id/responsavel`). Como fiscal2@gcf.local, a rotina abre (200), mas "Ver" no documento do cliente e a guia em Conferir guias dão 404 "Arquivo não encontrado." Mesmo assim, o Bruno aceita o documento e publica a guia.
- **Gravidade:** médio. O fiscal publica para o cliente uma guia que não conseguiu ver.
- **Sugestão:** em `arquivoNaCarteira`, exigir a empresa só para arquivo sem rotina, entrega, solicitação ou comprovante.

#### CN3 — O Fiscal abre pela URL telas de administração com botões que a API recusa

- **Onde:** `App.tsx:75-82`: `capGestor` só barra o Gestor, e o Fiscal passa. Telas: `/interno/rotinas` (ConfigRotinas, com "Outra rotina fiscal", editar e "Atribuir" sem `tem()`), `/interno/competencias` (abrir competência), `/interno/configuracoes`, `/interno/feriados` e `/saude`. As rotas `/interno/indicadores` e `/interno/auditoria` (`App.tsx:204,216`) não têm guarda nenhuma. O menu (`web/src/components/layout/Layout.tsx:170-192`) esconde essas entradas corretamente.
- **Como reproduzir:** como fiscal1@gcf.local, digitar `/interno/rotinas` na barra: a tela abre com os botões. "Atribuir" → `POST /api/interno/rotinas-empresa/lote` → 403. Em `/interno/indicadores` e `/interno/auditoria`, a tela mostra erro de permissão. O esperado: voltar a `/interno` (como faz `cap`) ou mostrar a página "sem acesso".
- **Gravidade:** baixo. A API bloqueia e não vaza dado (a lista de empresas da ConfigRotinas vem filtrada pela carteira), mas o Fiscal vê botões que não pode usar.
- **Sugestão:** nessas rotas, usar `cap` (ou fazer o `capGestor` valer também para quem não tem a capacidade) e pôr `cap` em `/interno/indicadores` (`indicadores.visualizar`) e `/interno/auditoria` (`auditoria.visualizar`).

#### D-22 — Ficha de grupo dividido vista pelo Fiscal diz "Responsável único"

- **Onde:** `empresas.rotas.ts:229` (`dividido: false` para quem não vê tudo) × `GrupoFicha.tsx:65`.
- **Como reproduzir:** como gestor@gcf.local, no Grupo Exemplo Participações (12, responsável Ana), deixar a Gama com o Bruno como exceção autorizada. Como fiscal2@gcf.local, a ficha do grupo mostra o selo verde "Responsável único" e, ao mesmo tempo, "Responsável do grupo: Ana".
- **Gravidade:** baixo. A mensagem é contraditória, mas não há vazamento.
- **Sugestão:** não mostrar o selo para quem não vê o escritório todo.

## 6. Isolamento: nenhuma empresa vê outra, e o Fiscal não vê empresa de fora da carteira

### O que a sondagem ao vivo mostrou

- **Beta → Alfa (11 tentativas):** 404 em todas. A lista está no resumo.
- **Bruno → Alfa, que é da Ana (16 tentativas):** 404, ou a Alfa ficou fora da lista, em todas.
- **"Reprocessar demandas pendentes" (Ana):**
  - com origem DEMANDA, a resposta foi `{"avaliados":3,"pendentes":2,"foraDaCarteira":1}`;
  - com origem DOCUMENTO, foi `{"avaliados":3,"foraDaCarteira":3}`.

  A resposta conta itens de outra carteira (D-26).
- **Grupo (D-25):**
  - o Gestor incluiu no Grupo Exemplo uma empresa sem grupo e sem vínculo com grupo@cliente.local;
  - na hora, o Administrador do grupo passou a vê-la e abriu o painel dela.

### Problemas encontrados

#### D-25 — Mudar a composição do grupo abre a empresa para o Administrador do grupo de outro cliente, sem aviso

- **Onde:** `acesso.service.ts:43-56` (o vínculo ADMIN_GRUPO dá, na hora, todas as empresas ativas do grupo, D11). Só a aprovação de vínculo avisa (`Vinculos.tsx:248-249`); a ficha da empresa, a ficha do grupo e a importação não avisam. O grupo serve também para dividir a carteira da equipe.
- **Como reproduzir:**
  1. Como gestor@gcf.local, abrir a ficha de uma empresa do seed que está fora de grupo e não tem vínculo com grupo@cliente.local.
  2. Colocá-la no "Grupo Exemplo Participações (12)" e salvar: não aparece nenhum aviso.
  3. Como grupo@cliente.local (Carlos, Administrador do grupo pela Alfa), recarregar "Minhas empresas": a empresa aparece, com rotinas, documentos, guias e avisos.
- **Gravidade:** crítico. Uma reorganização interna da carteira dá a um cliente acesso aos dados de uma empresa de outro cliente.
- **Sugestão:** ao incluir uma empresa (ficha, grupo, importação) num grupo com vínculo ADMIN_GRUPO aprovado, mostrar quem passará a ver a empresa e pedir confirmação, com auditoria. Uma alternativa é separar "grupo da carteira" de "grupo do cliente".

#### D-26 — "Reprocessar demandas pendentes" conta itens de outras carteiras

- **Onde:** `conferencia.service.ts:303-315` (a linha 315 devolve `avaliados: pendentes.length` de todas as carteiras e `foraDaCarteira: ignorados`).
- **Como reproduzir:** ter 1 item de demanda pendente na carteira da Ana e 4 na do Bruno. Como fiscal1@gcf.local, em Conferência → "Reprocessar demandas pendentes", a tela diz "0 de 5 item(ns)…", e a resposta traz `foraDaCarteira: 4`.
- **Gravidade:** médio. Vaza só uma contagem agregada de outra carteira, sem dado de empresa.
- **Sugestão:** devolver `avaliados: pendentes.length - ignorados` e tirar `foraDaCarteira` da resposta.

#### D-17 — Trocar o responsável da empresa não muda as rotinas já abertas

- **Onde:** `competencias.service.ts:86` (`responsavelId: re.responsavelId ?? re.empresa.responsavelFiscalId`); a troca pela ficha, por Redistribuir, pelo grupo ou pela importação (`empresas.service.ts`, `responsabilidade.service.ts`) não atualiza `rotinaCompetencia` (procurei `rotinaCompetencia.update` e só achei demandas, documentos, entregas, evidência, preventivo, execução e rotinaStatus). D64 e D97 reconhecem o efeito, mas não decidem as incoerências.
- **Como reproduzir:** como gestor@gcf.local, trocar o responsável da Alfa de Ana para Bruno. No Painel, com Responsável = Bruno, as rotinas abertas da Alfa não aparecem; com Responsável = Ana, aparecem. Como fiscal1@gcf.local, a Ana continua vendo, operando e recebendo os alertas dessas rotinas, e o Bruno também as vê pela empresa.
- **Gravidade:** médio. A carteira e o filtro "Responsável" mostram a fiscal antiga, e isso leva a trabalho em dobro e a decisões de distribuição erradas.
- **Sugestão:** decisão de regra. Ao trocar o responsável da empresa, perguntar "E nas rotinas ainda não concluídas?", no mesmo padrão da D265, e levar as rotinas herdadas ao novo fiscal, com auditoria.

#### D-18 — "Atribuir em lote" grava uma cópia do fiscal em vez de "seguir a empresa"

- **Onde:** `configuracao.service.ts:134`; `ConfigRotinas.tsx:147` (caixa marcada por padrão) e `:230`. A rota (`rotinas.rotas.ts:70`) pede `rotina.configurar`, que só o Administrador tem.
- **Como reproduzir:** como admin@gcf.local, em Cadastros → Rotinas → "Atribuir", atribuir um tipo novo às empresas da Ana com a caixa "Usar o responsável fiscal de cada empresa" marcada. Redistribuir essas empresas para o Bruno e abrir a competência seguinte. Como fiscal1@gcf.local, as empresas e as rotinas novas continuam com a Ana, e ela abre a ficha (200).
- **Gravidade:** médio. A carteira continua com quem já não responde pela empresa, e os alertas vão para ela.
- **Sugestão:** a caixa gravar `null` (segue a empresa), ou a troca do responsável perguntar se leva também as rotinas configuradas que estavam com o fiscal antigo.

#### CN4 — A atribuição em lote e a abertura da competência copiam um responsável que não pode operar

- **Onde:** `configuracao.service.ts:116` valida só o `responsavelId` informado (D324); a linha 134 copia `e.responsavelFiscalId` da empresa sem `exigirResponsavelValido`. O mesmo acontece em `competencias.service.ts:86`, que copia o fiscal bloqueado ou um responsável legado que hoje é Gestor.
- **Como reproduzir:** ter uma empresa cujo responsável fiscal está bloqueado (veja o D-27) ou é um usuário legado que virou Gestor. Como admin@gcf.local, usar "Atribuir" com "Usar o responsável fiscal de cada empresa": a rotina configurada nasce com essa pessoa. Ao abrir a competência seguinte, as rotinas nascem com ela, que não opera (Gestor: D319) ou não recebe avisos (bloqueado).
- **Gravidade:** baixo. Exige um dado legado ou um bloqueio prévio. É uma variação dos achados D-18 e D-27.
- **Sugestão:** na cópia, ignorar o responsável que não está em `PERFIS_QUE_OPERAM` ou não está ATIVO (gravar `null` = segue a empresa) e listar essas empresas para redistribuir.

#### D-24 — Duas trocas de responsável em paralelo registram o mesmo "anterior"

- **Onde:** `execucao.service.ts:147-153` (o `update` da linha 152 não tem condição); o mesmo vale para as trocas na empresa (`empresas.service.ts`).
- **Como reproduzir:** como gestor@gcf.local e admin@gcf.local, trocar ao mesmo tempo o responsável da mesma rotina (um para Bruno, outro para Ana). As duas respostas são 200, e a auditoria mostra as duas trocas a partir do mesmo anterior.
- **Gravidade:** baixo. O valor final é coerente; só o histórico fica enganoso.
- **Sugestão:** gravar com a condição "responsável = o anterior lido" e responder 409 se mudou.

## Rotas sem cobertura de teste

- **`/api/cliente`: nenhuma rota sem caso.**
  - O `server/tests/isolamento.empresas.test.ts` lê as rotas montadas de verdade e falha se alguma não estiver em `CASOS`.
  - As 19 rotas de hoje estão lá.
- **`/api/notificacoes/*`** (`GET /`, `GET /contagem`, `POST /:id/lida` e `POST /ler-todas`):
  - têm casos escritos à mão;
  - mas a varredura automática só pega `/api/cliente/`, então uma rota nova em `/api/notificacoes` não faria o teste falhar.
  - Sugestão: incluir o prefixo na varredura, com um caso de `?empresaId=` da outra empresa.
- **Carteira do Fiscal (`/api/interno`):** `server/tests/carteiraFiscal.test.ts` usa uma lista escrita à mão. Estas rotas não têm caso de 404 entre fiscais:
  - `GET /api/interno/lotes/:id`, `POST /lotes/:id/arquivos`, `POST /lotes/:id/zip` e `POST /lotes/:id/concluir`. O código protege (`lotes.service.ts:574-581` e `731-732`). Ao vivo não deu para testar: a Ana não tem lote no seed.
  - `POST /api/interno/conferencia/reprocessar`: nenhum teste confere que a resposta não conta outra carteira (D-26).
- **Avisos da equipe depois de trocar a carteira:** nenhum teste confere quem recebe os alertas diários depois da troca do responsável da empresa (D-17, D-19), nem com o responsável bloqueado (C-15, D-27).
- **Empresa incluída em grupo com Administrador do grupo** (D-25): nenhum teste exige aviso ou confirmação.
- **Corridas:** nenhum teste dispara em paralelo "aceitar × complemento" (A-1), "anexar comprovante × verificar" (B-7) ou "confirmar recebimento" em dobro (B-5). Os casos de dinheiro com guia paga (B-1, GN2, GN3) também não têm teste.

## Apêndice: usuários e dados usados

Só dados sintéticos do seed:
- **Equipe:** admin@gcf.local, gestor@gcf.local, fiscal1@gcf.local (Ana: Alfa e Beta) e fiscal2@gcf.local (Bruno: Delta, Gama…);
- **Clientes:** responsavel@alfa.local, financeiro@alfa.local, administrativo@alfa.local, responsavel@beta.local, grupo@cliente.local (Administrador do grupo) e cliente4@cliente.local (Construtora Lençóis).

A senha é `Gcf@2026Teste`. Nenhum CNPJ aparece neste relatório.
