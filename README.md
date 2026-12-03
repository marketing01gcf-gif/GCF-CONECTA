# GCF Conecta — Grupo Conceito Fiscal

O **GCF Conecta** é o portal web do **Grupo Conceito Fiscal** para centralizar a comunicação operacional da área fiscal com os clientes.

- **O cliente** acompanha as rotinas fiscais de cada CNPJ, envia documentos, baixa guias e confirma o recebimento.
- **A equipe** controla prazos, analisa documentos, executa as apurações e publica as entregas.

O cliente **nunca** altera status internos. O portal **não** calcula impostos nem gera guias: ele acompanha as rotinas e publica os arquivos produzidos em outros sistemas.

**Atualização "Gestor Fiscal / Portal do Cliente"** (Blocos 1 a 7, sem refazer o que existia):
1. responsabilidade por grupo empresarial (com exceções e grupos "divididos");
2. evidência do documento no novo gestor, preparação e rastreio da entrega (etapa real);
3. demandas do gestor atual (planilha), divergências com gravidade e área de conferência;
4. importação de documentos em lote, com identificação pelo nome/conteúdo (inclusive leitura do DAS);
5. pagamento de guias, guia vencida (download bloqueado), substituição e pedido de nova guia;
6. calendário preventivo: data recomendada, preferência de recebimento da empresa e feriados;
7. painéis e indicadores: visão geral da equipe (Fiscal × Administrador/Gestor), indicadores do processo e painel do cliente.

Fora do escopo desta atualização: PWA, envio por WhatsApp, integração direta com o gestor/Domínio, parcelamentos detalhados (ver a recomendação no fim do `DECISOES.md`) e monitor de consistência fiscal (os dois aparecem no menu do Administrador e do Gestor como "Em breve", D144), ISS municipal com credenciais e rotinas de Lucro Presumido/Real.

Depois vieram o Bloco 8 (identidade visual, responsividade, isolamento entre empresas, grupo dividido, guias da automação com conferência, e-mails de contato e alerta de empresa sem movimento) e o Bloco 9 (garantia antes da entrega: chave de e-mails, Saúde do sistema, backup, testes de falha, volume e roteiro de verificação).

> Decisões de projeto: [`DECISOES.md`](DECISOES.md) · API: [`docs/API.md`](docs/API.md) · Arquitetura e integrações: [`docs/ARQUITETURA.md`](docs/ARQUITETURA.md) · **Piloto:** [`docs/PILOTO.md`](docs/PILOTO.md) · Roteiro de verificação da equipe: [`docs/ROTEIRO_VERIFICACAO.md`](docs/ROTEIRO_VERIFICACAO.md)

## Tecnologias

Node.js (≥ 20.19, recomendado 22 LTS) · Express 5 · TypeScript · Prisma 6 (SQLite no piloto, compatível com PostgreSQL) · React 19 · Vite · Tailwind CSS 4 · zod · argon2id · node-cron · nodemailer · Vitest + Supertest.

## Instalação (desenvolvimento)

```bash
npm install                 # instala as dependências e gera o Prisma Client
cp .env.example .env        # no Windows: copy .env.example .env
# edite o .env: gere CHAVE_CRIPTOGRAFIA com
#   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
# e, em desenvolvimento, use COOKIE_SECURE=false e TRUST_PROXY=0
npx prisma migrate deploy   # cria o banco SQLite (prisma/dev.db) com as migrations
npm run seed                # (opcional) dados de demonstração
npm run dev                 # API em http://localhost:3000 + interface em http://localhost:5173
```

Abra **http://localhost:5173**. O Vite encaminha `/api` para a porta 3000.

> O npm 11 pede aprovação para scripts de instalação. Os pacotes necessários (`prisma`, `@prisma/client`, `@prisma/engines` e `esbuild`) já estão liberados em `allowScripts` no `package.json`.

## Dados de demonstração (somente desenvolvimento)

`npm run seed` **apaga o banco configurado** e cria dados fictícios:
- o grupo **Grupo Exemplo Participações**, com as empresas Alfa, Beta, Gama e Delta;
- mais 20 empresas variadas;
- rotinas de Simples Nacional/DAS, Parcelamento, DIFAL, ICMS e ISS;
- competências 09/2026 e 10/2026 (encerradas, algumas atrasadas) e 11/2026 (em andamento);
- documentos em todos os status, entregas publicadas e confirmadas.

O que cada bloco da atualização deixa pronto para ver nas telas (todos os dados são fictícios — nenhum dado real de cliente, nem dos DAS de `amostras-das/`, entra no seed):

| Bloco | Onde ver | O que o seed monta |
|---|---|---|
| 1. Grupos | Empresas → Grupos | Grupo Exemplo "Dividido": responsável Ana; Gama e Delta com o Bruno como exceção autorizada |
| 2. Evidência e rastreio | Painel, rotina | Evidência identificada / não localizada; etapas reais (Documento pronto, Disponibilizado, Visualizado, Baixado...) |
| 3. Gestor atual e divergências | Importar demandas, Divergências, Conferência | Planilha simulada do gestor atual (10 e 11/2026), divergências críticas/atenção/informativas, linhas sem correspondência na conferência |
| 4. Lote de documentos | Importar documentos | Lote com DAS **sintético** lido pelo conteúdo, nomes fora do padrão e itens para conferência |
| 5. Pagamentos | Rotina (equipe) e painel do cliente | Pagamento informado, comprovante a conferir, guia vencida sem pagamento, substituição e pedido de nova guia |
| 6. Calendário preventivo | Configurações → Feriados, Painel, Calendário, ficha da empresa | Preferências (Alfa: até o dia 10; Beta: 7 dias antes; Padaria: primeiro dia útil), feriados nacionais 2026–2027, DAS 10/2026 da Alfa vencendo em 20/11 (Consciência Negra) e "preferência não atendida" |
| 7. Painéis e indicadores | Visão geral, Indicadores, painel do cliente | Tudo acima alimenta os cartões; um envio avulso da Alfa (extrato da maquininha) aparece no painel do cliente e na fila da equipe |
| 8.3 Reconciliação | Visão geral → Gestão do escritório (Administrador e Gestor) | Simples Nacional 11/2026: empresas esperadas divididas em divergências, aguardando documento, identificados e sem evidência; cada número abre o painel filtrado (D149–D152) |
| 8.6 Documentos novos | Painel do cliente, rotina, Central de documentos | A Parcelamento 11/2026 da Alfa disponibilizada e ainda não aberta: contador no cabeçalho, selo "Novo" e a seção "Disponibilizados pelo escritório" (D153–D154) |
| 8.8 Guias da automação | Conferir guias | As guias do lote de demonstração (carteira do Bruno) "Aguardando conferência", invisíveis ao cliente até a conferência (D177–D184) |
| 8.4 E-mails de contato | Acessos de clientes, ficha da Gama | Pedido do Nelson (`novo@cliente.local`) com "E-mail confere com o cadastro"; e-mails de contato da Alfa e da Gama (D185–D189) |
| 8.11 Sem movimento | Visão geral, Painel, ficha da empresa | Gráfica Ilha Bela sem movimento em 09, 10 e 11/2026 (em alerta) e Academia Corpo em Forma em 10 e 11/2026 (sem alerta) (D195) |
| 9. Garantia | Topo das telas e Saúde do sistema (só Administrador) | Aviso "Envio de e-mails: DESLIGADO", banco, disco, backup e erros (D196–D209) |

**Senha de todos os usuários: `Gcf@2026Teste`** · A equipe entra por **`/equipe/login`** ("GCF Conecta — Equipe GCF") e os clientes por **`/login`** (D145). A tela do cliente não tem link para o acesso da equipe: divulgue o endereço `/equipe/login` só internamente.

| Perfil | E-mail |
|---|---|
| Administrador do sistema | `admin@gcf.local` |
| Gestor/Supervisor | `gestor@gcf.local` |
| Fiscal — Ana (carteira Alfa, Beta...) | `fiscal1@gcf.local` |
| Fiscal — Bruno (carteira Gama, Delta...) | `fiscal2@gcf.local` |
| Cliente: Administrador do grupo (Alfa, Beta, Gama, Delta) | `grupo@cliente.local` |
| Cliente: Responsável (Alfa) | `responsavel@alfa.local` |
| Cliente: Financeiro (Alfa e Beta) | `financeiro@alfa.local` |
| Cliente: Administrativo (Alfa) | `administrativo@alfa.local` |
| Cliente: Responsável (Beta) | `responsavel@beta.local` |
| Cliente sem acesso (solicitação pendente) | `novo@cliente.local` |
| Clientes das demais empresas (Responsável) | `cliente1@cliente.local` … `cliente8@cliente.local` |

CNPJs do grupo, com dígitos verificadores corrigidos (ver D25 em `DECISOES.md`):

| Empresa | CNPJ |
|---|---|
| Alfa | 12.345.678/0001-95 |
| Beta | 23.456.789/0001-95 |
| Gama | 34.567.890/0001-30 |
| Delta | 45.678.901/0001-75 |

O seed imprime no final um **código de convite** válido para a Delta.

O caso da especificação já vem montado: a Empresa Alfa, na competência 11/2026, enviou o extrato bancário e o relatório de operações interestaduais segue pendente.

> ⚠️ Nunca use essas credenciais em produção. O seed se recusa a rodar com `NODE_ENV=production`.

## Roteiro de apresentação

Apresentação de **10 minutos** (11/12/2026), só com os dados fictícios do seed. Senha de todos: `Gcf@2026Teste`.

**Antes de começar (5 min de preparação)**
- Use um banco **de demonstração** recém-criado (`npm run seed` apaga o banco configurado — nunca rode no banco do piloto) e `ENVIO_EMAILS=desligado`.
- Suba o portal (`npm run dev:reiniciar -- -NovaJanela` no desenvolvimento, ou o build com `npm start`) e confira `http://localhost:5173/login`.
- Deixe abertas duas janelas: uma normal (equipe) e uma anônima (cliente). Opcional: o celular, ou o modo dispositivo do navegador em 390 px, para mostrar a versão móvel.

| Tempo | Quem (login) | Tela | O que mostrar |
|---|---|---|---|
| 0:00–1:00 | — | `/login` e `/equipe/login` | O portal "GCF Conecta": entrada separada para clientes e equipe, tema escuro, funciona no celular (☰). |
| 1:00–3:00 | Gestor — `gestor@gcf.local` | **Visão geral → Gestão do escritório** | Reconciliação do Simples Nacional 11/2026 (cada número abre o painel filtrado); empresas sem movimento há 3+ meses (Gráfica Ilha Bela). Depois o **Painel de apuração** com os filtros e a carteira de cada fiscal. |
| 3:00–5:00 | Fiscal Bruno — `fiscal2@gcf.local` | **Conferir guias** | Guias que vieram da automação ficam "Aguardando conferência" e o cliente ainda não vê: abrir uma, mostrar o PDF ao lado dos dados (CNPJ mascarado) e **Conferir e publicar**. Abrir a rotina e mostrar o rastreio (documento pronto → disponibilizado → visualizado → baixado). |
| 5:00–7:00 | Cliente Responsável — `responsavel@alfa.local` (janela anônima) | **Meu Acompanhamento Fiscal** e **Central de documentos** | Contador e selo "Novo" no que o escritório disponibilizou; documentos pedidos × enviados (o extrato já enviado e o relatório pendente); enviar um documento; calendário de vencimentos. |
| 7:00–8:00 | Cliente Financeiro — `financeiro@alfa.local` | Painel e Central de documentos | Vê só guias e documentos disponibilizados, baixa a guia e informa o pagamento. Comentar: o Administrativo vê só os documentos pedidos; nenhum cliente vê dados de outra empresa. |
| 8:00–9:30 | Administrador — `admin@gcf.local` | **Acessos de clientes** e **Saúde do sistema** | Pedido do Nelson (`novo@cliente.local`) com "E-mail confere com o cadastro" → **Aprovar como Responsável** (um clique). No topo, o aviso "Envio de e-mails: DESLIGADO". Saúde do sistema: banco, disco, último backup, chave de e-mail e erros das últimas 24 h. |
| 9:30–10:00 | — | — | Segurança e garantia: isolamento entre empresas, auditoria de tudo, backup com restauração testada, roteiro de verificação da equipe ([docs/ROTEIRO_VERIFICACAO.md](docs/ROTEIRO_VERIFICACAO.md)) e próximos passos do piloto ([docs/PILOTO.md](docs/PILOTO.md)). |

Se sobrar tempo: **Importar documentos** (o lote de demonstração do Bruno, com um resultado de cada tipo: identificado, "Já importado", incompatível, sem padrão, inválido), **Indicadores** e o grupo dividido (*Empresas → Grupos*). Nunca use guias reais na apresentação. Para repetir a apresentação, rode `npm run seed` de novo no banco de demonstração.

**Endereços de acesso** (troque `https://<seu-domínio>` pelo endereço publicado; no desenvolvimento, `http://localhost:5173`):

| Quem | Endereço | Tela |
|---|---|---|
| Clientes | `https://<seu-domínio>/login` | "GCF Conecta" — com "Cadastre-se" e "Esqueci minha senha" |
| Equipe GCF | `https://<seu-domínio>/equipe/login` | "GCF Conecta — Equipe GCF" — acesso restrito; a tela do cliente **não** tem link para ela |

Quem abrir a tela errada com a senha certa recebe o aviso com o link para a tela certa, com o e-mail já preenchido (D145). Ao abrir um endereço da área interna sem estar logado, o portal leva ao login da equipe.

**Central de documentos por perfil do cliente:** o Responsável vê os documentos pedidos à empresa e os "Disponibilizados pelo escritório"; o Administrativo, só os pedidos; o Financeiro, só os disponibilizados (guias, cálculos e recibos) (D155).

**No celular:** o portal funciona de 360 px em diante; o menu abre pelo botão ☰ no canto do cabeçalho.

## Scripts

| Script | O que faz |
|---|---|
| `npm run dev` | API (tsx watch) + interface (Vite) em modo desenvolvimento |
| `npm run dev:reiniciar` | Encerra só os processos Node **deste projeto**, limpa os temporários do Prisma, roda `prisma generate` e sobe o `npm run dev` (opções: `-- -NovaJanela`, `-- -SemIniciar`, `-- -Simular`) |
| `npm run build` | Gera `dist/web` (React) e `dist/server/index.js` (esbuild) |
| `npm start` | `prisma migrate deploy` + inicia o servidor de produção |
| `npm run seed` | Recria os dados de demonstração |
| `npm test` | Testes automatizados (banco SQLite próprio em `prisma/test.db`) |
| `npm run e2e` | Testes de ponta a ponta (Playwright): build + banco próprio `prisma/e2e.db` com o seed + servidor na porta 3100. Prints em `e2e/prints/` |
| `npm run typecheck` | Verificação de tipos do servidor e da interface |
| `npm run contraste` | Confere o contraste do tema (texto AA 4,5:1; bordas, foco, marcadores e séries 3:1) a partir dos tokens de `web/src/index.css`; falha se algum par ficar abaixo |
| `npm run favicon` | Gera `web/public/favicon.ico` (16 e 32 px) e `web/public/marca/favicon-32.png` a partir da logo apontada em `web/src/components/LogoGCF.tsx` (usa o Chromium do Playwright) |
| `npm run das:diagnostico` | Mostra (mascarados) os campos que a leitura do DAS extrai dos PDFs da pasta local `amostras-das/` (fora do git); não grava nada |
| `npm run pacote` | Build + ZIP de deploy em `pacote/` |
| `npm run backup` | Backup do banco e da pasta de arquivos em `BACKUP_DIR` (precisa do build); `backup:listar` lista; `backup:restaurar -- <pasta>` restaura num banco separado e confere — ver [Backup e restauração](#backup-e-restauração) |
| `npm run volume` | Cria um banco sintético grande (`prisma/volume.db`) e mede o tempo das telas principais (precisa do build); resultado em `docs/VOLUME.md` |
| `npm run db:migrate` | Cria uma nova migration (desenvolvimento) |

## Testes

```bash
npm test
```

São 33 arquivos e 292 testes (Vitest + Supertest, banco próprio). Cobrem:
- autenticação: cadastro, bloqueio por tentativas, CSRF, sessões, recuperação de senha e MFA;
- vínculos e convites;
- **isolamento multiempresa**: a Alfa não lista, baixa, envia nem confirma nada da Beta por nenhuma rota, mesmo trocando IDs na URL ou no corpo — com um teste que percorre **todas** as rotas `/api/cliente` (ver [Isolamento entre empresas](#isolamento-entre-empresas));
- permissões por perfil;
- máquina de estados;
- abertura de competência idempotente;
- documentos: o exemplo da Alfa, complemento e versionamento;
- importação, calendário, indicadores e eventos;
- Blocos 1–7: responsabilidade por grupo, evidência e rastreio, demandas/divergências/conferência, lote de documentos (DAS sintético), pagamentos e guia vencida, calendário preventivo e feriados, visão geral, indicadores do processo e painel do cliente por perfil;
- Bloco 8: contraste do tema escuro (todos os pares de cor usados nas telas), a lógica do fundo de partículas das telas públicas, o nome "GCF Conecta", o login separado da equipe e do cliente, os rótulos do documento do projeto, o alerta de preferência da empresa, a regra geral da data recomendada (20/04/2027 → 16/04/2027), a reconciliação da competência (precedência, soma que fecha, "Não classificadas" com a lista e o painel com a mesma regra) e o selo "Novo" dos documentos do cliente (antes/depois de abrir a rotina, ver ou baixar; permissão `entrega.visualizar`; isolamento), a Central de documentos por perfil (Responsável, Financeiro só com "Disponibilizados pelo escritório", Administrativo só com os pedidos), o contraste do selo da logo e as três saídas do grupo dividido (manter, reorganizar, continuar mesmo assim — ver [Grupo dividido](#grupo-dividido-as-três-saídas)), a importação das guias da automação com conferência (8.8), os e-mails de contato (8.4) e o alerta de empresa sem movimento (8.11);
- Bloco 9: a chave `ENVIO_EMAILS` nos três modos, a Saúde do sistema só para o Administrador, o registro de erros (servidor e tela, sem dados sensíveis), backup e **restauração real** num banco separado (inclusive backup corrompido e `--substituir` sem apagar nada) e os testes de falha — clique duplo e duas pessoas em publicar, disponibilizar, enviar, pagar, mudar status, cadastrar empresa e aprovar acesso; arquivo vazio, inválido, grande demais e com nome estranho; sessão encerrada no meio.

Testes de ponta a ponta (Playwright, `npm run e2e`): 18 roteiros e 93 cenários com os usuários do seed, um por bloco (o `17-jornadas-perfis` faz uma jornada completa por perfil, do login até sair, tentando o que o perfil não pode; o `18-falhas` cobre arquivo ruim, sessão expirada, clique duplo e duas pessoas na mesma guia), com prints de cada etapa em `e2e/prints/` (fora do git). O roteiro `11-responsividade` percorre as telas de cada perfil em 360 a 1920 px (e 683 px = zoom de 200%) e falha com rolagem lateral, elemento cortado na borda ou alvo de toque menor que 44x44 px (D163). O roteiro `07-visual` grava os prints da identidade visual em `e2e/prints/visual/` (`VISUAL_ETAPA=antes` ou `depois`, padrão "depois").

## Isolamento entre empresas

É a regra mais importante do portal: **uma empresa nunca vê, recebe ou altera nada de outra.** Decisões D164–D170 em `DECISOES.md`.

**Como funciona**
- **O acesso é da pessoa; o documento é da empresa.** Quem tem vínculo com a X e a Y entra com um login só e escolhe a empresa no seletor do topo: uma empresa aberta por vez, sem tela que junte empresas. Documento, guia, entrega, pendência, aviso, evento de calendário e contador pertencem a uma empresa e aparecem identificados como dela.
- **O perfil vale por empresa** (pode ser Responsável na X e Financeiro na Y). O servidor recalcula os acessos a cada pedido (`calcularAcessosExternos`): vínculo removido ou desativado perde o acesso **no pedido seguinte**, inclusive em sessão já aberta, e a pessoa para de receber avisos daquela empresa.
- **No servidor, não na tela.** Toda rota `/api/cliente/empresas/:empresaId/...` passa por `requireEmpresaAccess`, e todo id de recurso (arquivo, entrega, rotina, solicitação, notificação) é buscado junto com a empresa da rota. Recurso de outra empresa responde **404** (não revela que existe); 403 só quando a empresa é da pessoa e o perfil não tem a permissão.
- **Arquivos** ficam fora da pasta pública, com nome aleatório, e só saem pela rota de download, que confere vínculo e perfil e registra na auditoria.
- **Avisos e e-mails** só para quem tem, na hora do envio, vínculo ativo com a empresa do evento e a permissão do perfil; um aviso por empresa, com o nome dela; e-mail só com o aviso e o link (que exige login), sem anexo. A lista e o sino do cliente mostram a empresa aberta.
- **Trocar de empresa** limpa do cache da tela as consultas da anterior: nada dela reaparece na nova, nem enquanto carrega.
- **Entrada de documentos.** A equipe não consegue publicar para a X um PDF com o CNPJ de outra empresa (publicação bloqueada, com os dois CNPJs ocultos na mensagem). O cliente vê a empresa em destaque, confirma "Enviar para <empresa> – CNPJ <oculto>?" e, se o PDF trouxer o CNPJ de outra empresa (ex.: nota de fornecedor), confirma de novo; nada é bloqueado. Tudo vai para a auditoria.
- A equipe GCF continua vendo todas as empresas, com o filtro "Somente minha carteira".

**Como testar**
```bash
npx vitest run server/tests/isolamento.empresas.test.ts   # cenário X/Y completo (dados sintéticos)
npx vitest run server/tests/isolamento                    # + os testes de isolamento dos blocos anteriores
npm run build && npx playwright test e2e/12-isolamento.spec.ts   # telas: seletor, envio do cliente, publicação bloqueada
```
- O teste do Vitest monta as empresas X e Y e quatro usuários: um só da X, um só da Y, um da X (Responsável) e da Y (Financeiro) e um com vínculo removido. Ele **lê as rotas realmente montadas em `/api/cliente`** e ataca cada uma com ids da Y: tudo 404, nada da Y na resposta e nada da Y alterado. **Rota ou parâmetro novo sem caso de isolamento faz o teste falhar.** Para incluir uma rota nova, acrescente-a em `CASOS` (e o parâmetro novo em `idDaY`) no próprio arquivo.
- Também cobre: downloads, lista de empresas, painel, calendário, Central e notificações sem nada da outra empresa; perfil por empresa; avisos e "e-mails" (canal de teste) só para quem deve; alertas diários um por empresa; vínculo removido em sessão aberta; guia com CNPJ de outra empresa bloqueada (publicação e conferência); envio do cliente com confirmação.
- Prints do e2e: `e2e/prints/150` a `157-isolamento-*.png`.

## Grupo dividido: as três saídas

Quando uma troca de responsável deixaria um grupo empresarial com mais de um fiscal (ficha da empresa, cadastro, redistribuição ou responsável do grupo), o portal mostra o alerta **"Possível conflito de responsabilidade"** com três opções (D171–D176 em `DECISOES.md`):

| Opção | O que acontece | Quem pode |
|---|---|---|
| **1. Manter o grupo com o fiscal atual** | A troca é cancelada; o grupo e a empresa continuam com o fiscal atual. O restante da operação segue (outras alterações da ficha, outras empresas da redistribuição). | Quem pode fazer a operação (Gestor ou Administrador) |
| **2. Reorganizar o grupo** | O grupo inteiro passa para o novo fiscal — o responsável do grupo e todas as empresas — e as exceções deixam de existir. Exige motivo. | Gestor ou Administrador |
| **3. Continuar mesmo assim** | A empresa fica como exceção autorizada e o grupo fica dividido (como no Bloco 1). Exige motivo. | Só o Administrador |

As três ficam no **histórico de responsabilidade** (ficha da empresa e ficha do grupo, com os selos "Grupo mantido", "Grupo reorganizado" e "Divisão autorizada") e na **auditoria** (`responsabilidade.grupo_mantido`, `responsabilidade.grupo_reorganizado`, `responsabilidade.divisao_autorizada`). "Voltar" fecha o alerta sem registrar nada, para corrigir o formulário.

**Como testar**
```bash
npx vitest run server/tests/responsabilidade   # Bloco 1 + as três saídas (dados sintéticos)
npm run build && npx playwright test e2e/01-blocos-1-2.spec.ts e2e/13-grupo-dividido.spec.ts
```
Prints do e2e: `e2e/prints/160` a `166-grupo-dividido-*.png` (e `03`/`04`/`05` para a exceção do Administrador).

## Guias da automação: importar e conferir

A automação de coleta grava as guias assim (a subpasta pode ter qualquer nome; o portal identifica pelo **nome do arquivo**):

```
<pasta escolhida>/
  EMPRESA ALFA LTDA - 11.2026/SN_DAS_<CNPJ 14 dígitos>_2026-11.pdf
  EMPRESA BETA LTDA - 11.2026/SN_DAS_<CNPJ 14 dígitos>_2026-11.pdf
  _relatorios/...            (ignorada)
```

1. **Importar documentos** → "Pasta de documentos" → escolha a pasta → **Enviar e identificar**. Resultado por arquivo:
   **Identificado — aguardando conferência**, **Já importado** (a mesma guia de novo: não duplica), **Empresa não cadastrada** (vai para o relatório; nada é cadastrado sozinho), **Em conflito** (mesmo conteúdo com outra empresa/competência no nome → Conferência), Incompatível, Inválido, Ignorado.
2. **Conferir guias** (menu) → confira empresa, CNPJ (mascarado), competência, vencimento, valor e o PDF ao lado → **Conferir e publicar** (uma guia) ou marque várias → **Conferir e publicar marcadas**. Só então o cliente vê a guia e é avisado; quem conferiu e quando ficam na guia e na auditoria (`entrega.conferida`).
3. CNPJ do PDF diferente do da empresa: a publicação é **bloqueada** (mesma checagem do isolamento). Rotina "Aguardando cliente": inicie a apuração antes de publicar.

Regras e motivos: D177–D184 em `DECISOES.md`. Diagnóstico da leitura (somente leitura, valores mascarados): `npm run das:diagnostico -- <pasta>` (lê as subpastas).

**Como testar** (só guias sintéticas)
```bash
npx vitest run server/tests/automacao.guias.test.ts server/tests/lotes.test.ts
npm run build && npx playwright test e2e/03-bloco-4.spec.ts e2e/14-automacao-guias.spec.ts
```
Prints do e2e: `e2e/prints/42`–`44` (rotina → conferir → publicada) e `170` a `177-*.png` (importação da pasta da automação, "Já importado", cliente sem a guia, conferência lado a lado, guia retida por "Aguardando cliente", publicação e cliente com a guia).

## E-mails de contato e confirmação de e-mail (8.4)

- **Cadastro/ficha da empresa**: campo **E-mails de contato** (um por linha ou separados por vírgula). Na **planilha de empresas**, coluna opcional `emails_contato` (vários separados por vírgula; acrescenta à lista; em branco não altera).
- Os contatos **não recebem nada** do portal: servem só para reconhecer o pedido de acesso. O e-mail de contato de uma empresa nunca vale para outra.
- **Acessos de clientes**: pedido feito com um e-mail de contato da empresa aparece com **"E-mail confere com o cadastro"** (e se o e-mail já foi confirmado) e o botão **"Aprovar como Responsável"** (um clique).
- **Confirmação do e-mail**: ao criar a conta, o cliente recebe um link (vale 48 h). Até confirmar, vê o aviso "Confirme seu e-mail" com **Reenviar link**. A página `/confirmar-email` confirma no clique.
- **Configurações → "Aprovar automaticamente, como Responsável…"** (`vinculo.aprovarAutomaticoPorEmail`, **desligada** por padrão). Ligada, aprova sozinho o pedido de perfil Responsável feito com e-mail **confirmado** que está nos contatos **daquela** empresa (também ao confirmar o e-mail, se o pedido estava em análise). A resposta ao cliente continua neutra; ele é avisado por "Acesso aprovado" e a equipe por "Acesso aprovado automaticamente".

Regras e motivos: D185–D189 em `DECISOES.md`.

**Como testar** (dados sintéticos)
```bash
npx vitest run server/tests/emailsContato.test.ts
npm run build && npx playwright test e2e/15-emails-contato.spec.ts
```
Prints: `e2e/prints/180` a `190-*.png` (ficha e cadastro com contatos, configuração, selo + um clique, aviso "Confirme seu e-mail", confirmação, resposta neutra, acesso aprovado pelo e-mail de contato).

## Empresa sem movimento (8.11)

Alerta **só interno** quando a empresa fica **3 ou mais competências seguidas** sem movimento (o número é configurável).

1. **Importar sem movimento** (menu; Gestor e Administrador) → selecione o `sem_movimento.csv` da automação → **Validar e pré-visualizar** (CNPJ mascarado; empresa que não existe vai para o relatório) → **Confirmar importação**. Reimportar não duplica. Formato exato: [docs/SEM_MOVIMENTO_CSV.md](docs/SEM_MOVIMENTO_CSV.md).
2. Na **rotina da competência**, o cartão **Movimento na competência** permite **Marcar sem movimento** ou **Desmarcar (teve movimento)**, sempre com motivo (fica na auditoria e prevalece sobre o arquivo).
3. O alerta aparece na **Visão geral → Gestão do escritório**, no **painel** (filtro "Sem movimento há 3+ meses" e selo na linha), na **ficha da empresa** (cartão "Movimento (uso interno)") e o **responsável fiscal** recebe um aviso — uma vez por sequência.
4. **Configurações**: `alertas.semMovimento.meses` (padrão 3) e `alertas.semMovimento.notificarGestor` (padrão desligada: liga para avisar também os gestores).

O cliente não vê nada disto. Regras e motivos: D190–D195 em `DECISOES.md`.

**Como testar** (dados sintéticos)
```bash
npx vitest run server/tests/semMovimento.test.ts
npm run build && npx playwright test e2e/16-sem-movimento.spec.ts
```
Prints: `e2e/prints/200` a `209-*.png` (Visão geral, filtro do painel, prévia/resultado/"Já importado" da importação, aviso ao fiscal, ficha, rotina antes e depois de desmarcar, cliente sem nenhum aviso).

## Garantia antes da entrega (Bloco 9)

### Chave de envio de e-mails (`ENVIO_EMAILS`)

| Valor | O que acontece |
|---|---|
| `desligado` (**padrão**) | Nenhum e-mail sai. As telas mostram o link (convite, senha, confirmação) para a equipe repassar. |
| `teste` | **Todos** os e-mails vão para `EMAIL_TESTE` — nenhum cliente recebe. O texto do e-mail não muda; o destinatário original vai só no cabeçalho `X-GCF-Destinatario-Original`. As telas continuam mostrando os links. |
| `ligado` | Os e-mails saem para os destinatários reais. |

Precisa de `SMTP_HOST` (e `EMAIL_TESTE` no modo teste); sem isso nada sai, qualquer que seja a chave. Sem `ENVIO_EMAILS`, o antigo `EMAIL_ATIVO=true` vale como `ligado`. **Só o Administrador** vê, no topo de todas as telas da equipe, o aviso "Envio de e-mails: DESLIGADO | TESTE | LIGADO" com o que isso significa (D196–D197).

### Saúde do sistema (`/saude`, só Administrador)

Menu **Saúde do sistema**: banco (respondendo, tamanho, empresas/usuários), espaço livre em disco (alerta abaixo de 1 GB ou 10%), último backup (alerta se tiver mais de 26 h), estado da chave de e-mail e os **erros das últimas 24 h** (registrados pelo servidor, pelas telas e pelas rotinas automáticas; guardados por 90 dias, sem senhas, tokens nem conteúdo de arquivos). Outros perfis recebem 403 no servidor e a tela mostra "Esta página é só para o Administrador." (D200–D202).

### Nenhuma tela mostra erro técnico

Erro inesperado do servidor responde "Algo deu errado do nosso lado. Tente novamente em instantes; se continuar, avise o escritório." e fica registrado (com a rota, sem o corpo do pedido). Erros de tela (componente que quebrou, falha de rede, erro sem tratamento) mostram "Algo deu errado nesta tela. Tente novamente; se continuar, avise o escritório." e são enviados para o registro. Arquivo com nome que o servidor não consegue ler, conteúdo grande demais e sessão expirada no meio de um envio também têm mensagem própria (D201, D203, D204).

### Clique duplo e duas pessoas na mesma coisa

Publicar, disponibilizar, conferir e publicar, enviar documento (cliente), aprovar/recusar acesso, informar pagamento, mudar status e cadastrar empresa **não duplicam** com clique duplo nem com duas pessoas ao mesmo tempo: quem chega depois recebe uma mensagem clara ("Esta entrega já foi publicada agora há pouco com o mesmo arquivo…", "Entrega já disponibilizada (por outra pessoa ou por um clique duplo).", "Já conferida") e nada é notificado duas vezes (D198–D199).

### Volume

`npm run build && npm run volume` cria um banco **sintético** separado (`prisma/volume.db`: 60 empresas, 24 competências, 3 usuários por empresa, 4.320 rotinas, 30 mil registros de auditoria) e mede 16 telas principais no navegador. Resultado de 03/12/2026: **todas abaixo de 2 s** (a mais lenta, Visão geral, em ~0,6 s). Detalhes: [docs/VOLUME.md](docs/VOLUME.md) (D205).

### Roteiro de verificação da equipe

[docs/ROTEIRO_VERIFICACAO.md](docs/ROTEIRO_VERIFICACAO.md): checklist por perfil (Responsável, Financeiro, Administrativo, Fiscal, Gestor, Administrador) e de situações de falha, para executar no **celular** e no **computador**, com "OK / Problema / Observação" e espaço para assinatura e data.

**Como testar** (dados sintéticos)
```bash
npx vitest run server/tests/falhas.test.ts server/tests/sistema.test.ts
npm run build && npx playwright test e2e/17-jornadas-perfis.spec.ts e2e/18-falhas.spec.ts
```
Prints: `e2e/prints/210` a `218-*.png` (uma jornada por perfil, aviso do envio de e-mails e Saúde do sistema) e `220` a `227-*.png` (arquivo vazio, inválido, grande demais e com nome estranho; sessão expirada; clique duplo em salvar e em conferir; duas pessoas conferindo a mesma guia).

## Backup e restauração

O backup copia o **banco** (cópia consistente com `VACUUM INTO`, mesmo com o portal funcionando) e a **pasta de arquivos** (`STORAGE_DIR`) para `BACKUP_DIR/backup-AAAA-MM-DD_HHMMSS/`, com um `manifesto.json` (SHA-256 do banco e contagens de empresas, usuários, rotinas, entregas e arquivos). Mantém os `BACKUP_MANTER` mais recentes (padrão 14). `BACKUP_DIR` **não pode** ficar dentro de `STORAGE_DIR` e deve ficar fora da pasta da aplicação em produção (D206–D207).

**Passo a passo**

1. **Fazer um backup** (no servidor, na pasta da aplicação):
   ```bash
   npm run backup
   ```
   Mostra a pasta criada, o tamanho do banco, a quantidade de arquivos e as contagens.
2. **Listar** os backups:
   ```bash
   npm run backup:listar
   ```
3. **Testar a restauração** (recomendado uma vez por mês) — vai para um banco e uma pasta **separados**; nada do portal em uso é tocado:
   ```bash
   npm run backup:restaurar -- backups/backup-2026-12-03_013000 --banco ./restaurado.db --storage ./arquivos-restaurados
   ```
   O comando confere a integridade do banco restaurado e compara as contagens com as do backup; termina com **"Restauração CONFERIDA"** (código 0) ou lista as diferenças (código 1). Se o destino já existir, ele recusa.
4. **Restaurar de verdade** (perda do banco ou dos arquivos):
   1. pare o portal;
   2. rode, apontando **explicitamente** para o banco do `DATABASE_URL` e para o `STORAGE_DIR` do `.env`:
      ```bash
      npm run backup:restaurar -- <pasta-do-backup> --banco /home/<usuario>/dados-portal/portal.db --storage /home/<usuario>/dados-portal/arquivos --substituir
      ```
      O banco e a pasta atuais **não são apagados**: são renomeados para `*.antes-restauracao-<data>`. Sem `--banco`/`--storage` a restauração vai sempre para `prisma/restaurado.db` e `./storage-restaurado` (nunca para o banco em uso por acaso);
   3. inicie o portal (`npm start`) e confira em **Saúde do sistema**.
5. **Backup automático:** `BACKUP_AUTOMATICO=true` (com `JOBS_ATIVOS=true`) faz um backup todo dia às 01:30. O padrão é desligado até a hospedagem ser decidida; copie também a pasta de backups para fora do servidor (outro disco ou nuvem).

Em desenvolvimento, sem build: `npx tsx server/src/cli/backup.ts backup | listar | restaurar …`.

**Teste real feito em 03/12/2026** (banco sintético do e2e): backup de 26 empresas e 175 arquivos → restauração num banco separado **CONFERIDA** → segunda restauração no mesmo destino recusada → portal iniciado sobre o banco restaurado: login 200, 26 empresas listadas e download de um PDF restaurado 200.

## Deploy na Hostinger (Web App Node.js, upload de ZIP)

1. **Gere o pacote** no seu computador:
   ```bash
   npm install
   npm run pacote      # → pacote/gcf-conecta-<versão>-<data>.zip
   ```
   O ZIP traz `dist/` pronto (inclusive `dist/server/backup.js`), `prisma/` (schema e migrations), `package.json`, `package-lock.json`, `.env.example` e a documentação. Ele **não** traz `node_modules`, `.env`, bancos `.db`, `storage/`, backups, prints, PDFs nem nada de `amostras-das/`: o script confere a lista e **para com erro** se algum desses entrar. Verificado em 03/12/2026: o ZIP extraído subiu em produção com banco novo, tema novo, login e backup/restauração funcionando (D212–D213; prints `e2e/prints/230` e `231`).
2. No hPanel, crie (ou abra) o site do tipo **aplicação Node.js** e escolha o envio por **arquivo ZIP**. Os nomes dos campos podem variar conforme a versão do painel.
   - **Versão do Node:** 22.x (ou 20.x).
   - **Comando de instalação:** `npm install --omit=dev` (ou o padrão do painel).
   - **Comando de build:** deixe vazio, porque o pacote já vem compilado.
   - **Comando de início:** `npm start` (aplica as migrations e sobe o servidor). Se o painel pedir um arquivo de entrada, use `dist/server/index.js` e rode `npx prisma migrate deploy` uma vez pelo terminal/SSH a cada nova versão.
3. Em **Variáveis de ambiente**, configure as variáveis abaixo (veja `.env.example`):
   - `NODE_ENV=production`, `APP_URL=https://seu-dominio`, `COOKIE_SECURE=true`, `TRUST_PROXY=1`;
   - `CHAVE_CRIPTOGRAFIA` (32 bytes em base64; **guarde em local seguro**, porque sem ela os segredos de MFA não são lidos);
   - `DATABASE_URL="file:/home/<usuario>/dados-portal/portal.db"`: **caminho absoluto fora da pasta da aplicação**, para o banco não ser apagado num novo deploy;
   - `STORAGE_DIR=/home/<usuario>/dados-portal/arquivos`: também fora da pasta da aplicação;
   - `ADMIN_EMAIL`, `ADMIN_NOME` e `ADMIN_SENHA_INICIAL` para criar o primeiro administrador automaticamente. Depois do primeiro acesso, troque a senha e apague `ADMIN_SENHA_INICIAL`;
   - SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`) e a chave `ENVIO_EMAILS` (comece com `teste` + `EMAIL_TESTE`; só depois `ligado` — ver [Chave de envio de e-mails](#chave-de-envio-de-e-mails-envio_emails)). A Hostinger oferece SMTP para contas de e-mail do domínio.
   - `BACKUP_DIR` fora da pasta da aplicação (ex.: `/home/<usuario>/dados-portal/backups`) e, se quiser, `BACKUP_AUTOMATICO=true` — ver [Backup e restauração](#backup-e-restauração).
   - O `PORT` normalmente é definido pela própria plataforma.
4. Inicie a aplicação e acesse `https://seu-dominio`. Entre com o administrador inicial, ative o MFA em *Meu perfil* e cadastre a equipe em *Usuários*.
5. **Carga inicial:** em *Empresas → Importar planilha*, baixe o modelo, preencha a carteira (cerca de 350 empresas) e importe. Depois:
   - em *Configuração de rotinas → Atribuir em lote*, aplique o DAS às empresas do Simples Nacional;
   - em *Competências*, abra o mês.

**Atualizações:** gere um novo ZIP, envie e reinicie. As migrations são aplicadas pelo `npm start`. Como o banco e os arquivos ficam fora da pasta da aplicação, eles são preservados.

> Se o plano não permitir gravar fora da pasta da aplicação, use um banco gerenciado (a Hostinger oferece MySQL; troque o `provider` para `mysql` — ver `docs/ARQUITETURA.md`) e faça backup da pasta de arquivos antes de cada deploy.

## Deploy em VPS com PM2

```bash
git clone <repositório> portal && cd portal     # ou descompacte o ZIP do pacote
npm ci                                          # (do ZIP: npm install --omit=dev)
cp .env.example .env && nano .env               # mesmas variáveis da seção anterior
npm run build                                   # não é necessário se veio do ZIP
npx prisma migrate deploy
npm i -g pm2
pm2 start ecosystem.config.cjs && pm2 save && pm2 startup
```

Coloque um proxy reverso com HTTPS na frente (ex.: Nginx + Let's Encrypt). Mantenha **uma única instância** (`exec_mode: fork`), porque o rate limit é em memória e as rotinas automáticas devem rodar uma vez só.

```nginx
server {
  server_name portal.seudominio.com.br;
  client_max_body_size 30m;            # ≥ UPLOAD_TAMANHO_MAXIMO_MB
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

## Rotinas automáticas

Os horários seguem o fuso `TZ_APLICACAO`, padrão `America/Fortaleza`. Tudo é ligado por `JOBS_ATIVOS=true`.

| Tarefa | Quando | Configuração |
|---|---|---|
| Alertas de prazo, vencimento e atraso | diariamente às 07:00 | antecedência em *Configurações* (padrão de 3 dias) |
| Abertura da competência anterior | dia 1º às 02:00 | desligada por padrão (*Configurações*) |
| Limpeza de sessões expiradas | diariamente às 03:15 | — |
| Retenção de arquivos | dia 2 às 03:30 | prazo de guarda (6 anos) e exclusão automática (desligada) |
| Limpeza do registro de erros | diariamente às 03:20 | guarda 90 dias |
| Backup do banco e dos arquivos | diariamente às 01:30 | só com `BACKUP_AUTOMATICO=true` (manualmente roda sempre) |

Todas podem ser executadas manualmente em *Configurações → Rotinas automáticas*.

## Checklist de produção

- [ ] `NODE_ENV=production`, `COOKIE_SECURE=true` e site somente em HTTPS
- [ ] `CHAVE_CRIPTOGRAFIA` gerada e guardada em cofre de senhas
- [ ] Banco e `STORAGE_DIR` fora da pasta da aplicação, com **backup diário** de ambos (`BACKUP_AUTOMATICO=true` ou agendador da hospedagem com `npm run backup`) e **um teste de restauração** feito ([Backup e restauração](#backup-e-restauração))
- [ ] `ENVIO_EMAILS` conferido em **Saúde do sistema** (`teste` durante o piloto interno; `ligado` só quando o SMTP estiver validado)
- [ ] `ADMIN_SENHA_INICIAL` removida após o primeiro acesso; MFA ativo para os administradores (ou *MFA obrigatório para a equipe* ligado)
- [ ] Texto do **termo de uso e política de privacidade** revisado pelo jurídico/DPO (em `web/src/pages/auth/Termos.tsx`; ao alterar, atualize `TERMO_VERSAO_ATUAL`)
- [ ] **Logo original (pendência):** hoje o portal usa `web/public/marca/logo-gcf.jpg` (150x150, fundo cinza próprio), dentro de um selo claro. Quando chegar o arquivo original (**PNG com fundo transparente ou SVG**), coloque-o em `web/public/marca/`, mude só `ARQUIVO_LOGO` (e `TAMANHO_ORIGINAL_LOGO`) em `web/src/components/LogoGCF.tsx` e rode `npm run favicon` — todas as telas usam esse componente. Se a marca pedir, ajuste as cores nos tokens de `web/src/index.css` (rode `npm run contraste`)
- [ ] SMTP configurado e testado (recuperação de senha e convites)

## Identidade visual

- **Cores (tema escuro):** tokens semânticos no `@theme` de `web/src/index.css` — `fundo`, `superficie`, `superficie-elevada`, `borda`, `texto`, `texto-secundario`, `destaque`, `destaque-hover` e outros (D134). As cores de status (sucesso, atenção, perigo, informação, em andamento) mantêm o significado (D135). As cores dos gráficos e do calendário ficam em `web/src/lib/tema.ts` (D136). O fundo das telas públicas (login, cadastro, senha e MFA) é uma rede de partículas em canvas (D138), com a lógica em `web/src/lib/redeParticulas.ts`. Depois de mudar qualquer cor, rode `npm run contraste`.
- **Nome:** "GCF Conecta" (`NOME_SISTEMA` em `shared/dominio.ts`; em títulos e no logotipo aparece em maiúsculas). Ficaram com o nome antigo, de propósito, os modelos de e-mail e o remetente padrão (com outras pessoas da equipe), o nome do pacote npm e o do processo no PM2 (D140).
- **Logo:** um componente só, `<LogoGCF>` (`web/src/components/LogoGCF.tsx`), usado nas telas de login (cliente e equipe) e demais telas públicas, no menu lateral e no cabeçalho das áreas logadas, na tela de carregamento, nas páginas de erro e no termo de uso; `alt="Grupo Conceito Fiscal"`. A imagem vai num selo claro de cantos arredondados (token `selo-marca`), sem redesenhar, recolorir, distorcer, recortar nem ampliar além do tamanho original. O favicon (`web/public/favicon.ico` e `web/public/marca/favicon-32.png`) é gerado da mesma imagem por `npm run favicon`. Para trocar a logo, veja a pendência no checklist acima (D156–D157).
- **Telas em qualquer tamanho:** celular, tablet, notebook pequeno e desktop (360 a 1920 px, e zoom de 200%) sem rolagem lateral. Abaixo de 1024 px o menu vira gaveta; tabelas viram cartões no celular e rolam com a primeira coluna fixa no tablet; filtros e ações secundárias se agrupam em "Filtros" e "Mais ações"; modais ocupam a tela no celular; alvos de toque têm 44x44 px; explicações abrem por toque (D158–D163). O e2e `11-responsividade` confere tudo isso em cada perfil.
- **Nome nos e-mails:** `server/src/modules/notificacoes/templates.ts`.
