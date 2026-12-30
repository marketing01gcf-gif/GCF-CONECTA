# GCF Conecta — Grupo Conceito Fiscal

O **GCF Conecta** é o portal web do **Grupo Conceito Fiscal** para centralizar a comunicação operacional da área fiscal com os clientes.

- **O cliente** acompanha as rotinas fiscais de cada CNPJ, envia documentos, baixa guias e confirma o recebimento.
- **A equipe** controla prazos, analisa documentos, executa as apurações e publica as entregas.

O cliente **nunca** altera status internos. O portal **não** calcula impostos nem gera guias: ele acompanha as rotinas e publica os arquivos produzidos em outros sistemas.

**Atualização "Gestor Fiscal / Portal do Cliente"** (Blocos 1 a 7, sem refazer o que existia):
1. responsabilidade por grupo empresarial (com exceções e grupos "divididos");
2. evidência do documento no novo gestor, preparação e rastreio da entrega (etapa real);
3. demandas do gestor atual (planilha) e área de conferência;
4. importação de documentos em lote, com identificação pelo nome/conteúdo (inclusive leitura do DAS);
5. pagamento de guias, guia vencida (sai da página do cliente e volta para o fiscal reenviar, D520) e substituição;
6. calendário preventivo: data recomendada, preferência de recebimento da empresa e feriados;
7. painéis e indicadores: visão geral da equipe (Fiscal × Administrador/Gestor), indicadores do processo e painel do cliente.

Fora do escopo desta atualização: PWA, envio por WhatsApp, integração direta com o gestor/Domínio, parcelamentos detalhados (ver a recomendação no fim do `DECISOES.md`) e monitor de consistência fiscal (os dois têm uma tela "Em breve", só pelo endereço e só para o Administrador, D144 e D607), ISS municipal com credenciais e rotinas de Lucro Presumido/Real.

Depois vieram o Bloco 8 (identidade visual, responsividade, isolamento entre empresas, grupo dividido, guias da automação com conferência, e-mails de contato e alerta de empresa sem movimento) e o Bloco 9 (garantia antes da entrega: chave de e-mails, Saúde do sistema, backup, testes de falha, volume e roteiro de verificação).

> Decisões de projeto: [`DECISOES.md`](DECISOES.md) · API: [`docs/API.md`](docs/API.md) · Arquitetura e integrações: [`docs/ARQUITETURA.md`](docs/ARQUITETURA.md) · **Piloto:** [`docs/PILOTO.md`](docs/PILOTO.md) · Roteiro de verificação da equipe: [`docs/ROTEIRO_VERIFICACAO.md`](docs/ROTEIRO_VERIFICACAO.md) · Retomar o projeto em outra máquina: [`docs/CONTINUAR.md`](docs/CONTINUAR.md) e [`CLAUDE.md`](CLAUDE.md)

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
| 3. Gestor atual | Importar › Demandas, Conferência › Documentos não identificados | Planilha simulada do gestor atual (10 e 11/2026), linhas sem correspondência na conferência |
| 4. Lote de documentos | Importar › Documentos | Lote com DAS **sintético** lido pelo conteúdo, nomes fora do padrão e itens para conferência |
| 5. Pagamentos | Rotina (equipe) e painel do cliente | Pagamento informado, comprovante a conferir, guia vencida sem pagamento, reenvio com juros |
| 6. Calendário preventivo | Configurações → Feriados, Painel, Calendário, ficha da empresa | Preferências (Alfa: até o dia 10; Beta: 7 dias antes; Padaria: primeiro dia útil), feriados nacionais 2026–2027, DAS 10/2026 da Alfa vencendo em 20/11 (Consciência Negra) e "preferência não atendida" |
| 7. Painéis e indicadores | Gestão do escritório, Minhas atividades (Fiscal), Indicadores, painel do cliente | Tudo acima alimenta os cartões; um envio avulso da Alfa (extrato da maquininha) aparece no painel do cliente e na fila da equipe |
| 8.3 Reconciliação | Gestão do escritório › Ver mais (Gestor e Supervisor) | Simples Nacional 11/2026: empresas esperadas divididas em aguardando documento, identificados e sem evidência; cada número abre o painel filtrado (D149–D152) |
| 8.6 Documentos novos | Painel do cliente, rotina, Central de documentos | A Parcelamento 11/2026 da Alfa disponibilizada e ainda não aberta: contador no cabeçalho, selo "Novo" e a seção "Disponibilizados pelo escritório" (D153–D154) |
| 8.8 Guias da automação | Conferência › Guias para publicar | As guias do lote de demonstração (carteira do Bruno) "Aguardando conferência", invisíveis ao cliente até a conferência (D177–D184) |
| 8.4 E-mails de contato | Acessos de clientes, ficha da Gama | Pedido do Nelson (`novo@cliente.local`) com "E-mail confere com o cadastro"; e-mails de contato da Alfa e da Gama (D185–D189) |
| 8.11 Sem movimento | Gestão do escritório › Ver mais, Painel, ficha da empresa | Gráfica Ilha Bela sem movimento em 09, 10 e 11/2026 (em alerta) e Academia Corpo em Forma em 10 e 11/2026 (sem alerta) (D195) |
| 9. Garantia | Topo das telas e Saúde do sistema (só Administrador) | Aviso "Envio de e-mails: DESLIGADO", banco, disco, backup e erros (D196–D209) |
| Ajustes do supervisor | Empresas, Painel, Minha carteira, painel e Central do cliente, Cadastros › Tipos de documento | Dois grupos ("Grupo Exemplo Participações" e "Grupo Saúde Integrada") para o "Agrupar por grupo"; inscrições municipais **sintéticas**; um pedido da equipe com prazo (daqui a 5 dias) na DAS 11/2026 da Alfa — "Notas de compra de mercadorias (novembro)" —, que aparece em "Próximos prazos" do cliente; os 8 tipos de documento genéricos (D237–D251) |

**Senha de todos os usuários: `Gcf@2026Teste`** · A equipe entra por **`/equipe/login`** ("GCF Conecta — Equipe GCF") e os clientes por **`/login`** (D145). A tela do cliente não tem link para o acesso da equipe: divulgue o endereço `/equipe/login` só internamente.

| Perfil | E-mail |
|---|---|
| Administrador do sistema | `admin@gcf.local` |
| Gestor (só consulta) | `gestor@gcf.local` |
| Supervisor do fiscal | `supervisor@gcf.local` |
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
| 0:00–1:00 | — | `/login` e `/equipe/login` | O portal "GCF Conecta": entrada separada para clientes e equipe, tema escuro ou claro (ícone de sol/lua), funciona no celular (barra de navegação embaixo). |
| 1:00–3:00 | Gestora — `gestor@gcf.local` | **Gestão do escritório** (tela inicial) | O cabeçalho mostra "Gabriela · Gestor(a)" e o menu é curto: só o que serve para acompanhar e decidir. No topo, os **6 indicadores** (tocar em "Atrasadas" filtra a lista) e as **Pendências da equipe**. Em **Ver mais**, abrir a **Reconciliação** do Simples Nacional 11/2026 (cada número abre o painel filtrado), as **Carteiras dos fiscais** e as empresas sem movimento há 3+ meses (Gráfica Ilha Bela). Depois, **Abrir todas no Painel**, para ver o Painel de apuração com os filtros. |
| 3:00–5:00 | Fiscal Bruno — `fiscal2@gcf.local` | **Minhas atividades** (tela inicial) e **Conferência** | "Minhas atividades": só a carteira do Bruno, com as seções em gavetas fechadas (guias para conferir, documentos, empresas aguardando o cliente), cada uma com a quantidade; abrir uma gaveta mostra os itens, cada um com o botão que resolve. Abrir "Guias para conferir" → **Conferir**: a aba **Guias para publicar** mostra o PDF ao lado dos dados (CNPJ mascarado) → **Publicar para o cliente**. Abrir a rotina e mostrar o rastreio (documento pronto → disponibilizado → visualizado → baixado). |
| 5:00–7:00 | Cliente Responsável — `responsavel@alfa.local` (janela anônima) | **Meu Acompanhamento Fiscal** e **Documentos** | O Início com o aviso dos documentos para enviar, que abre a lista para anexar (D525), e 3 cartões (Guias para pagar, Próximos prazos e Em dia): tocar num cartão abre a lista completa, com o mesmo número. Em **Rotinas**, as etapas na linguagem do cliente: cada rotina mostra o passo — **Enviar documentos → Escritório trabalhando → Guia disponível → Pago** (ou **Recebimento confirmado**, sem guia a pagar) — e o próximo passo; abrir uma rotina em "Enviar documentos" ("Faltam N documentos: …" e **Enviar agora**) e uma em "Guia disponível" (**Baixar a guia**). Nada de "Aguardando cliente" nem status interno. Contador e selo "Novo" no que o escritório disponibilizou; documentos pedidos × enviados (o extrato já enviado e o relatório pendente); enviar um documento; calendário de vencimentos. |
| 7:00–8:00 | Cliente Financeiro — `financeiro@alfa.local` | Início e Documentos | Vê só guias e documentos disponibilizados, baixa a guia e informa o pagamento. Comentar: o Administrativo vê só os documentos pedidos; nenhum cliente vê dados de outra empresa. |
| 8:00–9:30 | Administrador — `admin@gcf.local` | **Acessos de clientes**, **Redefinir senha** e **Saúde do sistema** | Pedido do Nelson (`novo@cliente.local`) com "E-mail confere com o cadastro" → **Aprovar como Responsável** (um clique). Na mesma lista, **Redefinir senha** de um cliente: a senha temporária aparece uma vez (botão Copiar) e a pessoa troca no próximo acesso — útil enquanto o e-mail está desligado. No topo, o aviso "Envio de e-mails: DESLIGADO". Saúde do sistema: banco, disco, último backup, chave de e-mail e erros das últimas 24 h. |
| 9:30–10:00 | — | — | Segurança e garantia: isolamento entre empresas, auditoria de tudo, backup com restauração testada, roteiro de verificação da equipe ([docs/ROTEIRO_VERIFICACAO.md](docs/ROTEIRO_VERIFICACAO.md)) e próximos passos do piloto ([docs/PILOTO.md](docs/PILOTO.md)). |

Se sobrar tempo: **Importar** (aba Documentos: o lote de demonstração do Bruno, com um resultado de cada tipo: identificado, "Já importado", incompatível, sem padrão, inválido), **Indicadores** e o grupo dividido (*Empresas → Grupos*). Nunca use guias reais na apresentação. Para repetir a apresentação, rode `npm run seed` de novo no banco de demonstração.

**Endereços de acesso** (produção: `https://conecta.grupoconceitofiscal.app.br`; no desenvolvimento, `http://localhost:5173`):

| Quem | Endereço | Tela |
|---|---|---|
| Clientes | `https://conecta.grupoconceitofiscal.app.br/login` | "GCF Conecta" — com "Cadastre-se" e "Esqueci minha senha" |
| Equipe GCF | `https://conecta.grupoconceitofiscal.app.br/equipe/login` | "GCF Conecta — Equipe GCF" — acesso restrito; a tela do cliente **não** tem link para ela |

Quem abrir a tela errada com a senha certa recebe o aviso com o link para a tela certa, com o e-mail já preenchido (D145). Ao abrir um endereço da área interna sem estar logado, o portal leva ao login da equipe.

**Início e Documentos do cliente, por perfil** (D524): o **Início** tem o resumo em cartões e os documentos pedidos pela equipe, de todas as competências; com 3 ou mais, só um aviso, que abre a lista (D525). Tocar na linha anexa o arquivo. A barra **Andamento** sobe conforme a equipe marca os passos da empresa em Minhas atividades (D526). **Documentos** tem só "Pagar guias" e "Enviados pela equipe". O que o cliente já mandou fica em **Meus envios** (`/empresas/:id/envios`, aberta pelo Início), com "Enviar outro documento". O Responsável vê tudo; o Financeiro, sem os pedidos; o Administrativo, sem Documentos. Os endereços antigos (`?aba=pedidos`, `?aba=envios`, `?enviar=1` e as âncoras) levam à tela nova.

**No celular:** o portal funciona de 360 px em diante; até 767 px a navegação fica numa barra fixa embaixo. A barra da equipe segue a D250. A do cliente é **Início · Documentos · Calendário · Menu**, um destino por item, e o "Menu" abre só o que não está na barra: perfil, solicitar acesso, tema e sair (D291, D295). No tablet, o menu abre pelo botão ☰ do cabeçalho.

**Tema:** claro, escuro ou automático (segue o aparelho), pelo ícone de sol/lua do cabeçalho ou pelo "Menu" do celular; fica salvo no navegador e começa no **claro** para quem nunca escolheu (D251, D309).

## Scripts

| Script | O que faz |
|---|---|
| `npm run dev` | API (tsx watch) + interface (Vite) em modo desenvolvimento |
| `npm run dev:rede` | O mesmo, aberto também para a rede do escritório: no celular, `http://IP-DO-PC:5173` (D531). Fora dele, nada abre pela rede (D536) |
| `npm run dev:reiniciar` | Encerra só os processos Node **deste projeto**, limpa os temporários do Prisma, roda `prisma generate` e sobe o `npm run dev` (opções: `-- -NovaJanela`, `-- -SemIniciar`, `-- -Simular`) |
| `npm run build` | Gera `dist/web` (React) e `dist/server/index.js` (esbuild) |
| `npm start` | `prisma migrate deploy` + inicia o servidor de produção |
| `npm run seed` | Recria os dados de demonstração |
| `npm test` | Testes automatizados (banco SQLite próprio em `prisma/test.db`) |
| `npm run e2e` | Testes de ponta a ponta (Playwright): build + banco próprio `prisma/e2e.db` com o seed + servidor na porta 3100. Se a 3100 estiver ocupada neste computador, a variável `PORTA_E2E` troca a porta (D561; no PowerShell, `$env:PORTA_E2E = '3110'; npm run e2e`). Prints em `e2e/prints/` |
| `npm run typecheck` | Verificação de tipos do servidor e da interface |
| `npm run contraste` | Confere o contraste dos **dois temas**, escuro e claro (texto AA 4,5:1; bordas, foco, marcadores e séries 3:1), a partir dos tokens de `web/src/index.css`; falha se algum par ficar abaixo |
| `npm run favicon` | Gera `web/public/favicon.ico` (16 e 32 px) e `web/public/marca/favicon-32.png` a partir da logo apontada em `web/src/components/LogoGCF.tsx` (usa o Chromium do Playwright) |
| `npm run das:diagnostico` | Mostra (mascarados) os campos que a leitura do DAS extrai dos PDFs da pasta local `amostras-das/` (fora do git); não grava nada |
| `npm run pacote` | Build + ZIP de deploy em `pacote/` |
| `npm run backup` | Backup do banco e da pasta de arquivos em `BACKUP_DIR` (precisa do build); `backup:listar` lista; `backup:restaurar -- <pasta>` restaura num banco separado e confere — ver [Backup e restauração](#backup-e-restauração) |
| `npm run verificar-producao` | Confere a configuração de produção (`.env` + variáveis do ambiente) e lista OK / AVISO / PROBLEMA, sem mostrar segredos (precisa do build; está no ZIP) |
| `npm run cloudflare:ips` | Atualiza a lista oficial de faixas de IP do Cloudflare (`-- --conferir` só compara) |
| `npm run volume` | Cria um banco sintético grande (`prisma/volume.db`) e mede o tempo das telas principais (precisa do build); resultado em `docs/VOLUME.md` |
| `npm run db:migrate` | Cria uma nova migration (desenvolvimento) |

## Testes

```bash
npm test
```

O "hoje" dos testes é sempre **10/12/2026**, no vitest e no e2e (`e2e/relogio.cjs`, D330): o resultado não muda com o dia em que eles rodam. O sistema não usa esse arquivo.

São 56 arquivos e 450 testes (Vitest + Supertest, banco próprio). Cobrem:
- autenticação: cadastro, bloqueio por tentativas, CSRF, sessões, recuperação de senha e MFA;
- vínculos e convites;
- **isolamento multiempresa**: a Alfa não lista, baixa, envia nem confirma nada da Beta por nenhuma rota, mesmo trocando IDs na URL ou no corpo — com um teste que percorre **todas** as rotas `/api/cliente` (ver [Isolamento entre empresas](#isolamento-entre-empresas));
- permissões por perfil;
- máquina de estados;
- abertura de competência idempotente;
- documentos: o exemplo da Alfa, complemento e versionamento;
- importação, calendário, indicadores e eventos;
- Blocos 1–7: responsabilidade por grupo, evidência e rastreio, demandas/conferência, lote de documentos (DAS sintético), pagamentos e guia vencida, calendário preventivo e feriados, visão geral, indicadores do processo e painel do cliente por perfil;
- Bloco 8: contraste do tema escuro (todos os pares de cor usados nas telas), a lógica do fundo de partículas das telas públicas, o nome "GCF Conecta", o login separado da equipe e do cliente, os rótulos do documento do projeto, o alerta de preferência da empresa, a regra geral da data recomendada (20/04/2027 → 16/04/2027), a reconciliação da competência (precedência, soma que fecha, "Não classificadas" com a lista e o painel com a mesma regra) e o selo "Novo" dos documentos do cliente (antes/depois de abrir a rotina, ver ou baixar; permissão `entrega.visualizar`; isolamento), a Central de documentos por perfil (Responsável, Financeiro só com "Disponibilizados pelo escritório", Administrativo só com os pedidos), o contraste do selo da logo e as três saídas do grupo dividido (manter, reorganizar, continuar mesmo assim — ver [Grupo dividido](#grupo-dividido-as-três-saídas)), a importação das guias da automação com conferência (8.8), os e-mails de contato (8.4) e o alerta de empresa sem movimento (8.11);
- Bloco 9: a chave `ENVIO_EMAILS` nos três modos, a Saúde do sistema só para o Administrador, o registro de erros (servidor e tela, sem dados sensíveis), backup e **restauração real** num banco separado (inclusive backup corrompido e `--substituir` sem apagar nada) e os testes de falha — clique duplo e duas pessoas em publicar, disponibilizar, enviar, pagar, mudar status, cadastrar empresa e aprovar acesso; arquivo vazio, inválido, grande demais e com nome estranho; sessão encerrada no meio;
- Simplificação (D219–D236): o Fiscal sem "Acessos de clientes" e "Usuários" no servidor (403); **Redefinir senha** (desde a D601, só o Administrador; ninguém a própria), sessões encerradas, troca obrigatória no próximo acesso e a senha fora da auditoria; a **Minha carteira** só com a carteira de quem pede; as **etapas do cliente** (os 4 passos, por perfil, sem nenhum rótulo de status interno no que o cliente recebe) e IE/IM/regime na lista, na ficha, no painel e no cliente;
- Ajustes do supervisor (D237–D251): status principal e alerta resumido da empresa (`shared/statusPrincipal.test.ts`), empresas agrupadas por grupo, as três faixas de vencimento (carteira e escritório), **confirmar recebimento só depois de abrir** (422 antes; guia de outra empresa → 404; quem confirmou visível à equipe; a rota nova na varredura de isolamento de `/api/cliente`), "Próximos prazos" e calendário do cliente só com pedidos da equipe e guias publicadas, prazo no pedido de documento, tipos de documento cadastráveis (sem voltar ao padrão ao reiniciar; "Outro documento" protegido) e a Central do cliente sem nada de outra empresa; o contraste dos dois temas;
- Hospedagem (Hostinger + Cloudflare): IP real atrás do Cloudflare. Os testes cobrem a chave ligada e desligada, o cabeçalho forjado vindo de IP que não é do Cloudflare, e o limite de login, a sessão e a auditoria com o IP certo. O servidor de produção se recusa a iniciar com banco, arquivos ou backups em caminho relativo ou dentro da pasta da aplicação. O `verificar-producao` mostra OK e PROBLEMA sem nunca imprimir segredo.

Testes de ponta a ponta (Playwright, `npm run e2e`): 20 roteiros e 111 cenários com os usuários do seed, um por bloco (o `17-jornadas-perfis` faz uma jornada completa por perfil, do login até sair, tentando o que o perfil não pode; o `18-falhas` cobre arquivo ruim, sessão expirada, clique duplo e duas pessoas na mesma guia), com prints de cada etapa em `e2e/prints/` (fora do git). O roteiro `11-responsividade` percorre as telas de cada perfil em 360 a 1920 px (e 683 px = zoom de 200%) e falha com rolagem lateral, elemento cortado na borda, alvo de toque menor que 44x44 px (D163) ou contêiner com barra de rolagem sem necessidade; e confere que, com o mouse sobre o menu lateral, ele rola até o último item sem arrastar a página (D232). O `19-simplificacao` cobre menus por perfil, Minha carteira, as telas únicas Importar e Conferência, Redefinir senha, IE/IM e as etapas do cliente (prints `e2e/prints/240` a `253-*.png`). O `20-ajustes-supervisor` cobre os ajustes do supervisor: agrupar por grupo, painel agrupado por empresa, faixa de vencimento, confirmar recebimento (inclusive guia de outra empresa → 404), próximos prazos filtrados, tipos de documento e Central em três seções, notificações ao entrar, barra inferior no celular (390x844) e troca de tema (prints `e2e/prints/260` a `286-*.png`). O roteiro `07-visual` grava os prints da identidade visual em `e2e/prints/visual/` (`VISUAL_ETAPA=antes` ou `depois`, padrão "depois").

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
- Gestor e Administrador veem todas as empresas, com o filtro "Responsável". O Supervisor tem também "Somente minha carteira".

## Carteira do Fiscal (D252–D256)

O **Fiscal vê e opera somente a própria carteira**, em todas as telas e na API (o servidor garante; a tela só esconde os filtros).
- **Empresa** da carteira: o Fiscal responde por ela ou por alguma rotina dela. **Rotina** da carteira: ele responde por ela ou pela empresa dela. Responder por outra rotina da mesma empresa não abre a rotina do colega.
- **Recurso de outra carteira → 404**, como no isolamento entre empresas: rotina, empresa e ficha, arquivo, guia e pagamento, pedido de documento, item da conferência, grupo e pedido do cliente. As ações em lote respondem "não encontrada", sem título nem empresa.
- **Listas**: Painel, Minha carteira, Calendário, Análise de documentos, Empresas, Grupos, Visão geral, vencimentos, contagens e buscas só trazem a carteira. Pedir `responsavelId` ou `minhaCarteira=false` não muda nada para o Fiscal.
- **Telas do Fiscal** sem "Todos os responsáveis"/"Responsável", sem "Minha carteira" e sem o selo "Fora da sua carteira". O Supervisor continua com esses filtros; o Gestor, com o "Responsável" (D324). O Administrador não responde por carteira (D607).
- **Conferência**: não é do Fiscal (D529). Quem publica as guias da automação e resolve os documentos não identificados é o Supervisor ou o Administrador.
- A configuração "carteira.fiscalVisualizaTodas" saiu das Configurações (o registro antigo no banco é ignorado).

## Número da empresa e filtro por grupo (D260–D262)

- **Número da empresa** é o número interno do escritório (ex.: 474). É opcional e único quando preenchido. Aparece numa etiqueta ao lado do nome, nas listas de empresas (D328), no cadastro ("Número da empresa") e nos seletores de empresa da equipe ("474 · Razão social"). A busca de empresas encontra pelo número.
- **Importação**: coluna opcional `numero`. Em branco não altera; repetido ou de outra empresa vira erro na linha.
- **Filtro "Grupo"** na lista de Empresas: cada grupo (pelo número, "G54", desde a D314) ou "Sem grupo".
- No seed, números sintéticos: Alfa 474, Beta 514, Gama 521, Delta 533, as demais a partir de 601, e duas microempresas sem número (eram as MEI de exemplo até a D567).

## Pedir documentos ao cliente pelo portal (D263–D265)

No cadastro e na edição da empresa, em "Documentos do cliente", vem **ligado** por padrão.
- **Desligado:** as rotinas não geram pedidos ao cliente. Os documentos exigidos ficam como "recebido fora do portal" (a equipe vê; a ficha mostra o selo "Documentos fora do portal"). O cliente não vê "Enviar documentos" nem pedidos e vai direto para "Escritório trabalhando". A equipe ainda pode fazer um pedido avulso.
- **Mudar a opção** vale para as próximas competências. Para as rotinas ainda não concluídas, a tela pergunta se aplica também nelas.
- No seed, a **Construtora Lençóis** (`cliente4@cliente.local`) vem desligada: as rotinas em aberto dela já mostram os documentos como "recebido fora do portal".

## Painel de apuração: filtros escondíveis e sem repetição (D266–D268)

- O botão **"Filtros (N)"** mostra e esconde o painel de filtros. Ele começa escondido, a escolha fica salva no navegador e a busca fica sempre à mostra.
- **Cada função tem um caminho só.** Os cartões são os atalhos de situação, um por status, incluindo "Recebimento confirmado" (antes "Confirmadas"; D357). Saíram o filtro "Status" e as caixas "Aguardando cliente", "Novos arquivos" e "Pronto para envio". "Atrasadas por" ficou só com os recortes cliente e interno, porque "todas" é o cartão. A tabela "antes e depois" está em `DECISOES.md`.
- **"Filtros em uso"** mostra o que está filtrando (cada filtro sai no ✕), inclusive nos links antigos, que continuam funcionando.
- **"Não lidas pelo cliente"** (D331), em "Filtros" ou "Mais filtros": as rotinas com aviso que ninguém da empresa confirmou ("Li e estou ciente") ou com guia publicada que o cliente ainda não abriu ou não confirmou. O Fiscal vê só a carteira dele. Link direto: `/interno/painel?naoLidasCliente=true`.

## Tributação: filtro e documentos por tributação (D284–D287, D358)

- **Filtro "Tributação"** no Painel, em Empresas e na Análise de documentos. Na URL e na API o parâmetro continua `regime`, então os links antigos valem. Na lista de empresas, a tributação fica embaixo do nome, ao lado do CNPJ (D328). O filtro não oferece o MEI, que o GCF não atende (D560); um link antigo com `?regime=MEI` ainda filtra.
- **Filtro "Tem parcelamento"** em Empresas, dentro de "Mais filtros" (D562): "sim" mostra as empresas com rotina de parcelamento ativa, de qualquer modalidade; "não", as outras. Fica no endereço (`?parcelamento=sim`) e vale junto com os outros filtros.
- **Empresas e Análise de documentos** ganharam o mesmo botão "Filtros (N)" e os "Filtros em uso" do Painel. Os filtros ficam na URL, e um link abre a tela já filtrada. Na fila, cada item mostra "CNPJ · Tributação".
- **"Documentos por tributação"**, bloco recolhido em "Ver mais" da Gestão do escritório (D358; antes, uma aba da Análise de documentos), só para consulta: para cada tributação, as empresas com rotina na competência, as rotinas configuradas e os documentos pedidos (pendentes, em análise e recebidos). O cadastro ainda não liga documentos à tributação, por isso a tela mostra o que está **configurado nas empresas**, e um aviso diz isso. Vale a competência e o responsável escolhidos na Gestão, e "Ver no Painel" abre o mesmo recorte. O link antigo `/interno/documentos?aba=tributacao` abre a fila. Testes: `documentosPorTributacao` (vitest) e `e2e/65-documentos-por-tributacao-na-gestao.spec.ts` (prints 451 a 456).

## Perfis da equipe: quem pode o quê (D600–D605)

| | Administrador | Gestor | Supervisor do fiscal | Fiscal |
|---|---|---|---|---|
| Ver o escritório todo e a Gestão | sim, pelo endereço (D607) | sim | sim | só a própria carteira |
| Trabalhar nas rotinas (documentos, guias, conferência) | só em emergência, pela ficha da empresa (D607) | não | sim, em todas as carteiras | sim, na própria carteira |
| Marcar as etapas da apuração (D501) | sim | não (vê) | sim, em todas as carteiras | sim, na própria carteira |
| Desfazer a última etapa da apuração, com motivo (D502) | sim | não | sim | não |
| Configurar as rotinas e os documentos exigidos de uma empresa | sim | não | sim | não |
| Cadastrar os tipos de entrega, por tributação (D506, D533) | **só ele** | não | não | não |
| Cadastrar, editar e importar empresas e grupos | **só ele** | não | não | não |
| Distribuir as empresas entre os fiscais (D533); com só uma parte de um grupo marcada, a tela diz quantas (D617) | sim, pelo endereço | não | **sim, na tela Distribuição** | não |
| Dividir um grupo entre fiscais ("continuar mesmo assim"), com motivo (D612) | sim | não | **sim, na tela Distribuição** | não |
| Adicionar usuários da equipe | qualquer perfil | não | só Fiscal | não |
| Gerar senha temporária, bloquear e desbloquear usuário da equipe | qualquer perfil | não | **só do perfil Fiscal (D613)** | não |
| Redefinir senha de cliente, aprovar e revogar acesso de cliente | **só ele** | não (vê a lista) | não | não |
| Catálogos, competências, configurações, importação de planilhas | **só ele** | não | não | não |
| Auditoria | sim | sim | não | não |

- **A regra vale na tela (o botão some) e na API (403).** O teste `permissoesPerfis` lê todas as rotas do código e chama cada uma com cada perfil: rota nova entra sozinha na conferência.
- **Pela URL**, uma tela de outro perfil mostra "Você não tem acesso a esta tela", com o caminho de volta.
- **Menu do Administrador (D607):** só o cadastro e o que é técnico. Ele entra por Empresas: Empresas (com Grupos), Rotinas, Tipos de documento, Tipos de entrega, Competências, Importar, Usuários, Acessos de clientes, Auditoria, Configurações e Saúde do sistema. O dia a dia é do Fiscal e do Supervisor. Em emergência, a ficha da empresa tem "Abrir a janela do mês", só para ele, e as telas que saíram do menu abrem pelo endereço. Ele não aparece na lista de responsáveis nem recebe os avisos do escritório.
- **As permissões** ficam em `server/src/modules/acesso/capacidades.ts`. O perfil novo não precisou de migration: o perfil é um texto validado no código.
- Testes: `permissoesPerfis` (vitest) e um roteiro e2e por perfil, `66` a `69` (prints 457 a 468); do menu do Administrador, `perfilAdministrador` (vitest) e o roteiro `100` (prints 611 a 615).

## Perfil do Gestor: só acompanhar (D319–D325, D335, D601)

O **Gestor** acompanha a equipe e o escritório, **só para leitura**. Quem trabalha nas rotinas é o **Fiscal** e o **Supervisor**; o **Administrador** cuida do cadastro e do que é técnico (D607).

| | Gestor |
|---|---|
| **Tem, para consulta** | Gestão do escritório, Painel, rotina, Calendário, Empresas, Grupos, Indicadores, Usuários, Acessos de clientes e Auditoria |
| **Não tem** | Conferência, Análise de documentos, Importar, Rotinas, Tipos de documento, Competências, "Em breve" e qualquer botão de adicionar, editar, excluir, importar, distribuir ou configurar |

- **Na Gestão**, as pendências aparecem como quantidade, também por responsável, sem link para a tela de operação. O nome do responsável abre o Painel filtrado.
- **O Painel não está no menu nem na barra do celular (D335).** Abre por dentro da Gestão, para consulta: "Abrir todas no Painel", o nome do responsável e os números, sempre com os filtros em uso.
- **Pela URL**, uma tela que saiu mostra "Você não tem acesso a esta tela" e o botão "Ir para a Gestão". A API responde 403.
- **O Gestor não responde por carteira:** não aparece entre os responsáveis. Empresa antiga no nome de um Gestor continua assim até alguém trocar.
- **A própria conta continua com ele:** senha, MFA e marcar avisos como lidos.

A tabela completa do que fica, do que sai e do que passou para o Administrador: [docs/PERFIL_GESTOR.md](docs/PERFIL_GESTOR.md). Testes: `server/tests/perfilGestor.test.ts`, `e2e/42-perfil-gestor.spec.ts` e `e2e/67-perfil-gestora-so-leitura.spec.ts`.

## Telas enxutas da gestão (D296–D307)

Vale para o **Gestor e o Supervisor**; o Administrador abre estas telas só pelo endereço (D607). O Fiscal e o cliente continuam com as telas deles.
- **Gestão do escritório:** 6 indicadores no topo, a lista do que está atrasado ou vence em até 3 dias, "Para resolver" ("Pendências da equipe", para o Gestor) e, em **"Ver mais"**, os quadros de acompanhamento.
- **"Ver mais"** começa fechado e guarda no navegador o que ficou aberto. Também está na Rotina, na ficha da empresa, em Importar e em Indicadores.
- **Filtros:** os principais ficam à vista e o resto em **"Mais filtros"**. Todos ficam na URL, inclusive a busca de Empresas e da Análise de documentos.
- **Tabelas:** só as colunas essenciais. Em Empresas, a seta da linha abre IE, IM, local, usuários e as rotinas em aberto. No celular, a tabela vira lista de cartões.
- **No código:** `useGestao()` e os componentes em `web/src/components/verMais.tsx`; os ajustes visuais ficam em `index.css`, presos a `data-area="gestao"`.

O que saiu, foi agrupado ou recolhido, tela por tela: `docs/SIMPLIFICAR_GESTOR.md`. Prints antes e depois (1366 e 390 px, dois temas): `e2e/prints-ui/gestor/`, gerados pelo `e2e/38-gestor-telas-visual.spec.ts` (fora do git).

## Busca, grupo, competências, telefone e responsável (D313–D318)

- **Busca com sugestões** no Painel, em Empresas, na Análise de documentos, e em Acessos de clientes: a partir de 2 letras, sugere empresas (nome, CNPJ ou número) e grupos ("G54"). Setas, Enter e Esc funcionam. O Fiscal só vê sugestões da carteira dele; no seletor do cliente, a busca olha só as empresas vinculadas a ele.
- **Grupo pelo número:** nas telas da equipe, "G54" no lugar do nome, que aparece ao passar o mouse e na ficha. O número é opcional e único, e fica em Empresas → Grupos. Grupo sem número continua pelo nome. O cliente vê só o nome.
- **Competências:** aberta (azul), em andamento (âmbar), atrasada (vermelho) e fechada (verde), sempre com ícone e texto. A situação é calculada pelas rotinas.
- **Telefone da empresa:** opcional, com máscara e validação, no cadastro, na ficha e na coluna `telefone` da planilha. Só a equipe vê.
- **Filtro "Responsável"** com a quantidade de empresas de cada um, na URL (`?responsavelId=`). Só para Gestor e Administrador.
- **Indicadores:** 4 números e 2 gráficos; o resto em "Ver mais".
- No seed, números de grupo sintéticos: G12 (Grupo Exemplo Participações) e G54 (Grupo Saúde Integrada).

## Calendário: o dia aberto e o ⚠ explicado (D312, D334)

No calendário do cliente há só o mês: o dia com algo fica preenchido e abre uma janela no centro da tela (D525). No da equipe, na visão "Mês", clicar num dia (ou tocar, ou Enter no teclado) abre um **cartão preso ao dia**, por cima do calendário, com todos os eventos (inclusive os do "+N eventos") agrupados por tipo e sem cortar o nome; no celular, a mesma lista vem numa folha que sobe de baixo. O X, Esc ou um clique fora fecham. O **⚠** de vencimento em fim de semana ou feriado explica o motivo ao passar o mouse, ao tocar ou pelo foco do teclado; no celular, a explicação está no dia aberto. Os eventos já concluídos não aparecem no calendário (D274). O clique no evento abre a rotina. Não há rolagem lateral.

## Lista de empresas: uma só em todas as telas (D328)

Painel, Gestão, Minhas atividades e Empresas usam o mesmo componente (`web/src/components/listaEmpresas.tsx`).
- **Colunas:** Empresa (número, nome, CNPJ · regime e grupo), Situação, Responsável e Próximo vencimento. O Fiscal não vê a coluna Responsável no Painel nem em Minhas atividades.
- **Situação** em etiquetas com ícone e número: "2 atrasadas", "1 do cliente", "N no prazo" ou "Tudo concluído".
- **Ordem (D550):** para quem vê todas as empresas, a do número (2 antes de 10); com "Agrupar por grupo", os grupos também seguem o número (G2 antes de G10), e "Sem grupo" fica no fim. Para o Fiscal, a mais urgente primeiro. Em "Ordenar por" dá para trocar entre número, urgência e nome.
- **A seta**, ou um toque na linha, abre as rotinas: Rotina, Prazo interno, Vencimento e Status.
- **No celular**, cada empresa é um cartão empilhado.
- **No código:** a ordem do número está em `shared/ordem.ts`, e a da urgência, em `shared/urgencia.ts`; a ordenação e a paginação são do servidor (`ordenar=numero|urgencia|empresa`). Testes: `server/tests/ordemEmpresas.test.ts`, `server/tests/painelVencimentos.test.ts`, `e2e/44-lista-empresas.spec.ts` e `e2e/98-ordem-das-empresas.spec.ts`.

## Celular da gestora, como um aplicativo (D336–D338)

Vale para o Gestor e o Administrador, até 767 px de largura (também com o celular deitado), e desde a D341 também para o Fiscal (veja abaixo). Do tablet em diante, e para o cliente, nada muda. Antes e depois, tela por tela: [`docs/CELULAR_GESTOR.md`](docs/CELULAR_GESTOR.md).
- **Topo fixo:** a seta de voltar, o título da tela, o sino e as iniciais de quem usa. A barra de baixo continua: Gestão, Empresas, Calendário, Indicadores e Menu.
- **Filtros numa folha de baixo:** cada tela deixa à mostra só o que se usa toda hora e o botão "Filtros (n)". A escolha só vale no "Aplicar", e o que está em uso aparece como etiquetas que saem com um toque.
- **Tabelas viram cartões:** título, "campo | valor", sem as linhas vazias. Quando há um destino, o cartão inteiro o abre. Mais de três abas viram o campo "Seção".
- **Toques de 44 px, campos com letra de 16 px e esqueleto do tamanho da tela ao carregar.**
- **No código:** `web/src/lib/celularDaEquipe.ts` (quem está no celular da equipe; até a D341 se chamava `celularDaGestao.ts`), `web/src/components/filtros.tsx` (a folha e as etiquetas), a `TabelaResponsiva` de `web/src/components/ui.tsx` (marca os cartões) e os blocos D336 e D338 de `web/src/index.css`. Testes: `e2e/50-gestor-celular.spec.ts` (as regras em 14 telas, de 360 a 740 px) e os prints de antes e depois do `e2e/49-gestor-celular-prints.spec.ts`, em `e2e/prints-ui/gestor-celular/`.

## O visual do sistema de ponto (D523)

- **Um visual só** nas áreas do cliente e da equipe, nos temas claro e escuro: menu em tinta, cartões brancos de borda fina, títulos em DM Sans e um azul só para o que se clica.
- **Menu do computador:** o botão ao lado da logo recolhe o menu e deixa só os ícones; a escolha fica guardada no aparelho. No pé ficam o nome, o perfil e o Sair.
- **Celular da equipe:** barra de baixo com cinco itens e o do meio em destaque; as janelas sobem de baixo.
- **No código:** cores, cantos e classes em `web/src/index.css` (blocos D523), componentes em `web/src/components/ui.tsx` e `indicador.tsx`, menu e topo em `web/src/components/layout/`.

## Sem divergências, e quem importa (D522)

- **Divergências saíram do sistema:** menu, tela, filtros, cartões, etiquetas, indicadores, avisos e o cálculo automático. O atraso continua como atraso, e o documento que não confere com a rotina fica na **Conferência**. A tabela antiga do banco ficou parada, porque nenhuma migration apaga dados.
- **Importar** é só do Administrador (D533). O Fiscal anexa os documentos pela janela da empresa, em Minhas atividades.
- O menu não tem mais o título "Cadastros"; os itens continuam no mesmo lugar.

## Gestão da gestora: "Para conferir" abre o Painel (D339)

Os dois cartões eram só número. Agora abrem o Painel já filtrado, **só para consulta**, como os outros cartões, com o mesmo efeito de passar o mouse, o mesmo foco e o mesmo cursor, também no celular.
- **O número é o total da lista:** para a Gestora, ele conta as **rotinas** de todas as competências (D355), com o "Responsável" em uso. O filtro do Painel fica na URL: `?paraConferir=true`.
- **Nada some:** o que a lista não mostra fica escrito embaixo do número ("+5 documentos sem rotina").
- **A Gestora continua sem a tela Conferência.** Para o Fiscal e o Administrador nada muda: os cartões abrem a tela que resolve.
- **No código:** `filtroParaConferir` em `server/src/modules/rotinas/painel.service.ts` (uma regra para o número e para a lista). Testes: `server/tests/cartoesGestao.test.ts` e `e2e/51-cartoes-gestao.spec.ts`.

## Análise de documentos por empresa (D530)

A fila vem em blocos, um por empresa, com número, grupo ("G54"), CNPJ e quantidade. O primeiro já vem aberto, e a empresa que espera há mais tempo fica no alto. O documento abre ali mesmo, com os dados, **Abrir documento**, **Baixar**, **Aceitar** e **Pedir complemento**; no celular é igual, com os blocos empilhados. Substitui os três primeiros itens da D340, abaixo.

## Análise de documentos redesenhada (D340)

A tela do Fiscal e do Administrador ficou limpa, com a paleta e os cartões da Gestão e da lista de empresas. **Só apresentação:** rotas, regras, permissões e números são os mesmos.
- **Aguardando análise:** um cartão compacto por documento: o nome em negrito (com "avulso", "opcional", "nova versão" ou "complemento" só quando há), "número · empresa" e "rotina · enviado há 2 dias". Quem espera há mais tempo vem primeiro. CNPJ e tributação ficam no detalhe.
- **Detalhe:** a situação do documento ("Em análise" ou "Nova versão") e as ações sempre à vista: "Aceitar", "Pedir complemento" e "Baixar". Rotina, responsável, prazo e instruções ficam em "Detalhes"; as versões anteriores, em "Versões anteriores (n)". O PDF aparece numa moldura clara, na largura do painel.
- **Celular e tablet (até 1023 px):** a lista é a tela principal. O documento abre em tela cheia, com as ações embaixo, e o "voltar" do aparelho fecha (`?doc=` na URL).
- **Por tributação** (desde a D358, na Gestão do escritório): uma linha por tributação, com as empresas, uma barra empilhada (recebidos, em análise, pendentes) e os três números. Cada bloco abre e fecha (aberto só o primeiro com pendência). Aberto, mostra as rotinas em etiquetas e os documentos em linhas com "5 de 9 empresas pendentes"; os completos vão para o fim.
- **API:** a fila passa a mandar `empresa.numero` e `motivoComplemento` (só leitura).
- **Testes:** `server/tests/analiseDocumentos.test.ts`, `e2e/53-analise-documentos.spec.ts` (regras) e `e2e/52-analise-documentos-prints.spec.ts`. O 52 grava os prints antes e depois, a 1366 e 390 px, nos dois temas, em `e2e/prints-ui/analise-documentos/`; `PRINTS_UI=antes` grava em "antes".

## Celular do Fiscal (D341–D343)

As telas do Fiscal ganharam o que a gestora tem no celular (até 767 px): Minhas atividades, Painel, Rotina, Análise de documentos e "Por tributação", Conferência, Empresas, ficha da empresa, Calendário, Notificações e Meu perfil. Do tablet em diante e para o cliente, nada muda; a carteira do Fiscal também não. Antes e depois: [`docs/CELULAR_GESTOR.md`](docs/CELULAR_GESTOR.md), seção 4.
- **Celular da equipe:** o contexto virou `CelularDaEquipe` (`web/src/lib/celularDaEquipe.ts`) e vale para Gestor, Administrador e Fiscal. O `Layout` marca a equipe com `data-equipe`, e as regras de celular do `index.css` usam esse atributo; as de tela da gestão (D300) continuam com `data-area="gestao"`. A classe dos cartões é `.cartoes-celular`.
- **Com isso, sem mudar as telas:** topo fixo com voltar, título, sino e iniciais; tabelas em cartões; abas em "Seção" ou botões; janelas em tela cheia; campos de 16 px; toques de 44 px; deitado, topo e barra de 48 px; o "Menu" sem o que está na barra e com o tema antes do "Sair".
- **Filtros numa folha:** também em Análise de documentos, e Conferência (documentos não identificados), além de Painel e Empresas.
- **Rotina:** desde a D546, é a janela da empresa, na tela toda; as quatro abas viram uma lista de escolha, e "Aceitar" e "Pedir complemento" ficam grandes. A barra de ações presa embaixo (D343 e D505) saiu.
- **Painel e Minhas atividades:** as situações do Painel como na gestão (6 e "Ver mais situações"); em Minhas atividades, os três números em duas linhas e um esqueleto do tamanho do conteúdo.
- **Testes:** `e2e/55-fiscal-celular.spec.ts` (as regras em 13 telas, de 360 a 740 px, os filtros, a rotina na janela da empresa, o esqueleto, a carteira e o tablet e o computador sem mudança) e `e2e/54-fiscal-celular-prints.spec.ts`, que grava os prints e as medidas de antes e depois em `e2e/prints-ui/fiscal-celular/` (`PRINTS_UI=antes` grava em "antes").

## "Meus envios" do cliente por situação (D344)

Em Meus envios (desde a D524, uma tela aberta pelo Início), o cliente vê na hora o que está com o escritório e o que já foi aceito. **Só apresentação e organização:** o que é aceito ou pedido, as rotas e o banco não mudaram.
- **Três grupos, sempre nesta ordem, com a quantidade no título:** "Precisa de atenção" (complemento pedido, com o motivo e "Enviar novamente"; só aparece quando há algum), "Em análise" e "Aceitos" (com a data do aceite).
- **Um cartão por envio:** o nome do documento, "rotina · competência", "Enviado em", "Enviado por" (quando há envio de outra pessoa da empresa), "Aceito em", os arquivos com "Ver" e "Baixar" e as versões trocadas em "Versões anteriores". "Enviar novamente", "Enviar mais arquivos" e "Substituir" abrem a área de envio no próprio cartão. A tabela "Todos os arquivos enviados" saiu: cada arquivo está no cartão do seu envio.
- **Competência:** o seletor do topo ganha "Todas" nesta aba (`?competencia=todas`); por padrão, abre na competência atual. "Todas" chama a mesma rota uma vez por competência.
- **Os mesmos nomes de situação em todas as telas do cliente** (Início, Documentos e rotina): "Pendente", "Em análise", "Aceito" e "Complemento pedido" (`ROTULO_SITUACAO_DOCUMENTO_CLIENTE` em `shared/dominio.ts` e `BadgeSituacaoDocumento`). As telas da equipe mantêm os nomes delas.
- **API:** cada solicitação da Central traz `aceitoEm` (só leitura).
- **Testes:** `server/tests/documentos.test.ts` (`aceitoEm`), `e2e/57-meus-envios.spec.ts` (o envio passa de "Em análise" a "Aceitos" e a "Precisa de atenção"; "Enviar novamente" e versões anteriores; "Todas"; os nomes; quem envia; isolamento; 360 e 390 px) e `e2e/56-meus-envios-prints.spec.ts`, que grava os prints de antes e depois em `e2e/prints-ui/meus-envios/` (`PRINTS_UI=antes` grava em "antes").

## Guia paga fica guardada (D345–D350)

Correção dos críticos B-1, GN2, GN3, GN1 e E-21 da auditoria (`docs/AUDITORIA_INTEGRACAO.md`). As regras e as mensagens ficam em `shared/guias.ts`, usado pelo servidor e pelas telas.
- **Guia paga não é substituída nem cancelada (D345, D346):** "paga" = pagamento em qualquer situação diferente de "não informado". A API responde 409 `GUIA_COM_PAGAMENTO` ("Esta guia já tem pagamento informado…"), com gravação condicional, então nem um pagamento que chega no mesmo instante se perde. Para cobrar a mais, o fiscal publica a guia nova **ao lado** da paga (guia complementar). Nas telas, a guia paga não é oferecida para substituir, o "Cancelar" fica desabilitado com o motivo, e a Conferência mostra "Rotina com guia paga" com "Não substituir: publicar ao lado da paga".
- **Cancelar a guia nova não reativa a antiga (D347):** a antiga continua substituída (muda a D105).
- **Comprovante obrigatório (D348):** sem comprovante, o cliente não informa o pagamento (400 `COMPROVANTE_OBRIGATORIO`; na tela, o botão fica desabilitado). A baixa ("Dar baixa", D548) só acontece com o comprovante; até lá a guia fica em "Pagamentos a conferir".
- **Calendário e lembrete (D349, D350):** "Guia vence" fica no calendário do cliente até o pagamento ser informado; o lembrete "Vencimento próximo" vai só para guias publicadas e não pagas.
- **Testes:** `guiasPagas`, `calendarioGuia`, `lembreteVencimento` e `pagamentos` (vitest); `e2e/58-guias-pagas.spec.ts` (prints 422 a 424).

## Um prazo só para o cliente (D351)

- O prazo de envio que o cliente vê é o do **pedido** ("Prazo para o cliente", em "Pedir ao cliente"); pedido sem prazo segue a data da rotina. Com vários documentos obrigatórios faltando, a rotina mostra o prazo mais próximo.
- A regra fica só em `server/src/modules/rotinas/prazoCliente.ts` e vale no Início, na rotina, em Documentos, em Meus envios, no calendário e no lembrete diário. Na API do cliente o campo é `prazoEnvio`.
- **Testes:** `prazoCliente` (vitest); `e2e/59-prazo-cliente.spec.ts` (prints 427 a 429).

## Uma análise só por documento (D352)

- Se duas pessoas analisam o mesmo documento, vale a primeira. A segunda lê "Este documento já foi analisado por <nome>", nada é gravado nem avisado ao cliente, e a tela recarrega com a situação atual. Clique duplo não repete nada.
- Pedir complemento de um documento já aceito continua possível na janela da empresa, em "Pedir ao cliente" (`documentoAceito: true` na API).
- **Pedido único (D564):** em "Pedir ao cliente", a equipe não pede de novo um documento que já está pedido e em aberto para a empresa naquele mês, nem em outra rotina (o DAS e o DIFAL pedindo o mesmo relatório): a tela avisa em qual rotina ele está e em que situação. "Mesmo documento" é mesmo tipo e mesmo título; para outro documento do mesmo tipo, muda-se o título. Os pedidos padrão, que nascem com a rotina, continuam um por rotina.
- **Testes:** `analiseConcorrente` (vitest); `e2e/60-analise-concorrente.spec.ts` (prints 430 e 431).

## Empresa e grupo: quem passa a ver (D354)

- O Administrador do grupo (cliente) vê todas as empresas ativas do grupo. Por isso, pôr uma empresa num grupo, ou reativá-la dentro dele, mostra "Estas pessoas passarão a ver esta empresa: <lista>" e só grava com a confirmação. Vale na ficha da empresa, na ficha do grupo e na importação, nos dois sentidos, e fica na auditoria (`grupo.acesso_liberado`).
- O campo "Grupo" da ficha tem três opções: grupo existente ("G12 · Nome"), novo grupo e empresa solitária.
- **Testes:** `acessoGrupo` (vitest); `e2e/61-empresa-e-grupo.spec.ts` (prints 432 a 434).

## Números de atalho e o Painel com todas as competências (D355)

- Os números que servem de atalho contam **todas as competências**, e o link abre o Painel com "Todas as competências": o número da tela é o total da lista. Vale para Minhas atividades, para a Gestão e para os avisos diários de atraso, prazo e data recomendada.
- O seletor "Competência" do Painel ganhou "Todas as competências" (`?competencia=todas`); cada rotina mostra de qual é. Sem escolha, o Painel continua abrindo na competência mais recente.
- "Abrir todas no Painel" leva também a faixa da Gestão (`?faixa=`), com a regra dos contadores, em `server/src/modules/rotinas/atraso.ts`.
- **Testes:** `atalhosCompetencias` e `cartoesGestao` (vitest); `e2e/62-atalhos-competencias.spec.ts` (prints 435 a 438) e `e2e/51-cartoes-gestao.spec.ts`.

## Prazo do comprovante (D356)

- O cliente envia o comprovante até **5 dias corridos depois do vencimento** da guia. O número fica só em `DIAS_PRAZO_COMPROVANTE` (`shared/guias.ts`): mudar ali muda as telas, os contadores e o lembrete.
- **Cliente:** "Envie o comprovante até DD/MM" em cada guia; depois do prazo, "Comprovante atrasado". Ele continua podendo enviar.
- **Fiscal:** gaveta "Comprovantes atrasados" em Minhas atividades e filtro "Comprovante atrasado" no Painel (`?comprovanteAtrasado=true`), só da carteira dele. **Gestora:** a mesma lista na Gestão, só consulta. Os números contam rotinas de todas as competências.
- **Lembrete diário:** quando faltam até 2 dias, um aviso por empresa a quem informa o pagamento, uma vez por guia.
- **Testes:** `prazoComprovante` (vitest); `e2e/63-prazo-comprovante.spec.ts` (prints 439 a 443).

## Nomes da situação da rotina (D357)

- **"Guia disponível"**: publicada para o cliente. **"Recebimento confirmado"**: o cliente confirmou. **"Pago"**: o pagamento de todas as guias foi informado. "Concluída" não é mais usada para a situação da rotina.
- Os nomes ficam em `shared/dominio.ts`, `shared/etapa.ts` e `shared/etapaCliente.ts`; o selo da equipe, em `shared/statusPrincipal.ts`.
- O cartão "Guia disponível em MM/AAAA" da Gestão soma os cartões "Guia disponível" e "Recebimento confirmado" do Painel, e diz quantas já foram confirmadas.
- **Testes:** `statusPrincipal`, `etapaCliente` e `visaoGeral` (vitest); `e2e/64-nomes-da-situacao.spec.ts` (prints 444 a 450).

## As duas datas da rotina (D563)

Na janela da empresa, a equipe lê **"guia vence 24/12 · prazo legal 21/12"**: a data da guia que o cliente vê e o vencimento da rotina (a data da lei). Sem guia publicada, só "prazo legal 21/12". Aparece no cabeçalho de cada rotina, na aba Documentos, e na linha da aba Rotina, antes do prazo interno.

- **Qual guia conta:** a publicada, não cancelada nem substituída. Com mais de uma, a mais próxima ainda sem pagamento informado.
- **O que não mudou:** a ordem das listas, "Atrasadas", "Vencem hoje", o calendário e os lembretes.
- A regra fica em `shared/datasDaRotina.ts`. **Testes:** `shared/datasDaRotina.test.ts` e os roteiros e2e 96 e 97 (prints 626 e 627).
- **Para o cliente (D565):** uma data só, "Vence em", em destaque, no cartão e no detalhe da rotina: a da guia publicada; sem guia, o prazo da rotina. "Prazo legal" ele não vê. Print 629.

## Linha do tempo da empresa no mês (D510 a D514, D540, D541 e D544)

Uma só (D544), na janela da empresa. Os passos mudam conforme a tributação e o tipo das rotinas do mês (D555): só com ISS, sem "Verificar DIFAL"; só com parcelamento, apenas o envio dos arquivos. O cliente não vê.

- **"Feito"** marca o passo, com a data, a hora e quem fez. O primeiro também inicia a apuração (D540); com pedido obrigatório do cliente em aberto, mesmo depois da guia publicada, pede justificativa, uma vez por pedido (D547). Na apuração, escolhe-se onde foi feita (D513).
- **Quem marca:** Fiscal da carteira, Supervisor e Administrador. **Quem desfaz:** Supervisor e Administrador, só o último passo feito e com motivo. A Gestora só vê.
- **"Enviar arquivos do cliente para a plataforma"** confere o CNPJ e o mês dos PDFs de todas as rotinas da empresa no mês. Se não bate, a tela diz o motivo de cada arquivo. Quando o sistema não consegue ler, o Supervisor e o Administrador concluem com justificativa (D541).
- **Justificativas prontas (D557):** toda janela da equipe que pede motivo tem uma lista curta, e "Outro motivo" abre o texto. As frases ficam em `shared/motivos.ts`; janela nova usa o campo `CampoMotivo` (`web/src/components/motivo.tsx`).
- **"Finalizado"** aparece sozinho: todos os passos que se aplicam feitos e as guias publicadas. Volta se um passo for desfeito.
- **Progresso por rotina ("3 de 5"; no ISS, de 4; no Parcelamento, de 1)** no Painel e em Minhas atividades (gaveta "Apurações em andamento"): anda sozinho com os passos da empresa. No Painel, o filtro "Etapa da apuração" (`?etapaApuracao=`).
- **No código:** `shared/checklistEmpresa.ts` (passos e regras), `server/src/modules/visaoGeral/checklistEmpresas.service.ts` (marcar e desfazer), `server/src/modules/rotinas/apuracao.service.ts` (início e conferência), `server/src/modules/lotes/leituraDocumento.ts` (leitura do PDF) e `web/src/components/checklistEmpresas.tsx`.
- **Testes:** `linhaDoTempoApuracao` e `checklistEmpresas` (vitest); `e2e/70`, `e2e/75`, `e2e/94` e `e2e/99`.

## Janela da empresa: o trabalho da equipe (D519, D532, D546 e D549)

A equipe toda faz tudo numa janela, com quatro abas: **Linha do tempo**, **Documentos**, **Pedir ao cliente** e **Rotina** (datas, responsável, "Sem movimento neste mês", recado, observação, histórico e avisos ao cliente). A permissão decide os botões: só o Supervisor e o Administrador editam datas, trocam o responsável, voltam etapa e conferem a guia guardada antes de publicar; o Gestor vê tudo, sem nenhum botão de ação. Todo atalho de rotina (`/interno/rotinas/:id?aba=etapas|documentos|pedir|rotina`) abre a janela por cima da tela de onde a pessoa veio, e fechar volta para ela.

- **No código:** `web/src/components/janelaDaEmpresa.tsx`, `web/src/components/dadosDaRotina.tsx`, `web/src/components/janelasDaRotina.tsx`, `web/src/pages/interno/RotinaNaJanela.tsx` e `useJanelaDaRotina`, em `web/src/App.tsx`.
- **Testes:** `e2e/80-janela-da-empresa.spec.ts`, `e2e/96-aba-rotina.spec.ts` (prints 588 a 593) e `e2e/97-janela-unica.spec.ts` (prints 595 a 601).

## Documentos que a equipe envia, por tributação (D506–D509)

Ao publicar uma entrega, o campo "Tipo" oferece só o que vale para a tributação da empresa, e o cliente lê esse nome ("Guia DAS", "Extrato") na guia.

- **Cadastro:** Cadastros › Tipos de entrega, só do Administrador (D533). Cada tipo diz em quais tributações aparece se é guia de pagamento e, quando preciso, em que meses vale (D537: PIS e COFINS até 12/2026; CBS e IBS de 01/2027 em diante). O ISS, o DIFAL e o DAS do MEI têm nome próprio (D553): "Guia ISS (DAM)", "Guia DIFAL (DARE)" e "DAS-MEI". Nada é apagado, só inativado. A tela não mostra o MEI nem a "DAS-MEI" (D560); salvar um tipo guarda o MEI que já estava gravado nele.
- **Rotina de Parcelamento:** usa a lista própria (SEFAZ, PGFN, Simplificado, Simples Nacional, ISS e RELP, mais o extrato e o termo), em qualquer tributação.
- **O tipo já vem marcado** quando o nome da rotina diz qual é. No parcelamento sem essa pista, o fiscal escolhe antes de enviar.
- **Entregas já feitas não mudam:** cada uma guarda o nome que o tipo tinha no dia, e as anteriores continuam com o tipo antigo ("Guia", "Recibo").
- **Importação:** o padrão de nome do arquivo aponta para o tipo (`SN_DAS` é "Guia DAS").
- **No código:** `shared/tiposEntrega.ts` (regras), `server/src/modules/entregas/tiposEntrega.service.ts` (cadastro e lista de partida) e `web/src/components/tiposEntrega.tsx`.
- **Testes:** `tiposEntrega` (vitest); `e2e/71-tipos-de-entrega.spec.ts` (prints 476 a 482).

## Documentos da apuração: o que cada empresa recebe (D408–D412)

Conforme a tributação, a empresa já nasce com as rotinas dela, e cada apuração diz ao cliente o que ele vai receber.

| Tributação | Rotinas | O que o cliente recebe |
|---|---|---|
| Simples Nacional | DAS | Guia DAS, Extrato, Recibo e Comprovante de declaração |
| MEI | DAS | Guia DAS |
| Lucro Presumido e Real | PIS/Cofins (até 12/2026), CBS e IBS (de 01/2027 em diante), IRPJ, CSLL; ICMS e ISS se a empresa paga | a guia de cada imposto |
| Com parcelamento | uma rotina por modalidade | guia da parcela, extrato e termo |

**O GCF não atende MEI (D560).** A tributação não é oferecida no cadastro de empresa, nos filtros, em Competências, em Rotinas nem em Tipos de entrega, e a planilha de importação recusa a linha com MEI, com o motivo. A regra da tabela continua no sistema, sem uso, e nada é apagado: a empresa que já for MEI continua mostrando a tributação dela. Desde a D567 a API de cadastro também recusa o MEI (422), e o seed de demonstração não tem mais empresa MEI. No código: `REGIMES_ATENDIDOS` e `regimesParaEscolher`, em `shared/dominio.ts`. Testes: `tributacoesAtendidas` e `importacao` (vitest); `e2e/102-sem-mei.spec.ts` (prints 622 e 623) e os roteiros 35 e 71.

- **Cliente:** "Documentos desta apuração" dentro da rotina e "O que ainda vai chegar" em Documentos › Guias. Sem palavras internas: "Disponível" ou "O escritório ainda vai enviar".
- **Fiscal:** na rotina, o que falta enviar, com "Enviar" e "Não há neste mês". O que chega antes da guia fica guardado e sai junto quando ela é publicada, com um aviso só (D542). O que já está pronto sai por um botão só, na rotina; o Supervisor e o Administrador revisam o valor e o vencimento por dentro dele (D558).
- **Administrador e Supervisor:** "Rotinas da tributação", na ficha da empresa; no cadastro e na importação, entram sozinhas.
- **Datas** conferidas nas fontes oficiais: `docs/DOCUMENTOS_POR_TRIBUTACAO.md`. Num banco que já existe, a migration acerta só o que ainda estava no padrão antigo; o que o Administrador mudou e as rotinas já abertas não mudam.
- **No código:** `shared/documentosApuracao.ts` (regras), `server/src/modules/rotinas/documentosPrevistos.service.ts`, `server/src/modules/rotinas/tributacao.service.ts` e `web/src/components/documentosDaApuracao.tsx`.
- **Testes:** `documentosApuracao` (vitest, em `shared` e `server/tests`); `e2e/74-documentos-da-apuracao.spec.ts` (prints 489 a 495).

## Minhas atividades com o Painel dentro (D515)

O Fiscal e o Supervisor têm uma tela só: os contadores de prazo, uma linha de filtros (a situação leva os totais), a lista de empresas com o checklist e a publicação de várias guias. O Painel separado continua para a Gestora, por dentro da Gestão, e para o Administrador, pelo endereço (D607); para os outros dois perfis, o endereço dele abre Minhas atividades com os mesmos filtros.

- **Código:** `web/src/pages/interno/Painel.tsx` (com `atividades`), usado em `MinhaCarteira.tsx`; `comUrgentes` em `painel.service.ts`.
- **Testes:** `checklistEmpresas` (vitest); `e2e/76-atividades-e-painel-juntos.spec.ts` (prints 499 a 503). Resumo do alto (D516): `resumoAtividades.tsx`, `e2e/77-resumo-atividades.spec.ts` (prints 504 a 506).
- **Avisos no menu (D517):** `pendenciasMenu.service.ts`; testes em `atalhosCompetencias` (vitest) e `e2e/78-avisos-no-menu.spec.ts` (prints 507 e 508).
- **CBS e IBS em 2027 (D518):** `completarCbsIbs` na abertura da competência e `etapasDoMes` em `shared/checklistEmpresa.ts`; testes em `documentosApuracao`, `checklistEmpresas` e `e2e/79-cbs-ibs-2027.spec.ts` (print 509).
- **Janela da empresa (D519):** `janelaDaEmpresa.tsx` (linha do tempo em `checklistEmpresas.tsx`; as janelas de publicar e de mudar a situação, usadas também na rotina, em `janelasDaRotina.tsx`); teste em `e2e/80-janela-da-empresa.spec.ts` (prints 510 a 513).
- **Ciclo da guia vencida (D520):** a regra é `guiaRecolhida`, em `pagamentos.regras.ts`; telas da equipe em `guiasVencidas.tsx`, aviso do cliente em `pagamentos.tsx`; teste em `e2e/81-guia-vencida-ciclo.spec.ts` (prints 514 a 519).
- **Anexar com leitura automática (D521):** `lerParaAnexar`, em `apuracao.service.ts`, usa `leituraDocumento.ts`; a janela é `ModalPublicar`, em `janelasDaRotina.tsx`; testes em `anexarDocumento` (vitest) e `e2e/82-anexar-automatico.spec.ts` (prints 520 a 522).

## Interface mais moderna (D270)

Acabamento geral nos componentes compartilhados, sem mudar regras, permissões, fluxos, layout, textos nem as cores dos dois temas:
- títulos mais claros;
- cartões com cantos e sombras suaves;
- botões com os mesmos estados;
- selos menores;
- tabelas com cabeçalho fixo nas listas longas (as listras saíram na D311);
- esqueleto no carregamento;
- estados vazios com orientação ("Nada por aqui — …");
- transições curtas, que respeitam "reduzir movimento".

Prints antes e depois das 6 telas principais nos dois temas: `PRINTS_UI=antes npx playwright test e2e/27-visual-antes-depois.spec.ts` (o `npm run e2e` gera os "depois"). Ficam em `e2e/prints-ui/`, fora do git; abra `e2e/prints-ui/comparacao.html` para ver lado a lado.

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
| **1. Manter o grupo com o fiscal atual** | A troca é cancelada; o grupo e a empresa continuam com o fiscal atual. O restante da operação segue (outras alterações da ficha, outras empresas da redistribuição). | Supervisor e Administrador (D533) |
| **2. Reorganizar o grupo** | O grupo inteiro passa para o novo fiscal — o responsável do grupo e todas as empresas — e as exceções deixam de existir. Exige motivo. | Supervisor e Administrador (D533) |
| **3. Continuar mesmo assim** | A empresa fica como exceção autorizada e o grupo fica dividido (como no Bloco 1). Exige motivo. | Supervisor (na Distribuição) ou Administrador (D612) |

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

1. **Importar** → aba **Documentos** → "Pasta de documentos" → escolha a pasta → **Enviar e identificar**. Resultado por arquivo:
   **Identificado — aguardando conferência**, **Já importado** (a mesma guia de novo: não duplica), **Empresa não cadastrada** (vai para o relatório; nada é cadastrado sozinho), **Em conflito** (mesmo conteúdo com outra empresa/competência no nome → Conferência), Incompatível, Inválido, Ignorado.
2. **Conferência** (menu) → aba **Guias para publicar** → confira empresa, CNPJ (mascarado), competência, vencimento, valor e o PDF ao lado → **Publicar para o cliente** (uma guia) ou marque várias → **Publicar marcadas para o cliente**. Só então o cliente vê a guia e é avisado; quem conferiu e quando ficam na guia e na auditoria (`entrega.conferida`).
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

1. **Importar** → aba **Sem movimento** (Administrador) → selecione o `sem_movimento.csv` da automação → **Validar e pré-visualizar** (CNPJ mascarado; empresa que não existe vai para o relatório) → **Confirmar importação**. Reimportar não duplica. Formato exato: [docs/SEM_MOVIMENTO_CSV.md](docs/SEM_MOVIMENTO_CSV.md).
2. Na **rotina da competência**, o cartão **Movimento na competência** permite **Marcar sem movimento** ou **Desmarcar (teve movimento)**, sempre com motivo (fica na auditoria e prevalece sobre o arquivo).
3. O alerta aparece na **Gestão do escritório**, no **painel** (filtro "Sem movimento há 3+ meses" e selo na linha), na **ficha da empresa** (cartão "Movimento (uso interno)") e o **responsável fiscal** recebe um aviso — uma vez por sequência.
4. **Configurações**: `alertas.semMovimento.meses` (padrão 3) e `alertas.semMovimento.notificarGestor` (padrão desligada: liga para avisar também os gestores).

O cliente não vê nada disto. Regras e motivos: D190–D195 em `DECISOES.md`.

**Como testar** (dados sintéticos)
```bash
npx vitest run server/tests/semMovimento.test.ts
npm run build && npx playwright test e2e/16-sem-movimento.spec.ts
```
Prints: `e2e/prints/200` a `209-*.png` (Gestão do escritório, filtro do painel, prévia/resultado/"Já importado" da importação, aviso ao fiscal, ficha, rotina antes e depois de desmarcar, cliente sem nenhum aviso).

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

`npm run build && npm run volume` cria um banco **sintético** separado (`prisma/volume.db`: 60 empresas, 24 competências, 3 usuários por empresa, 4.320 rotinas, 30 mil registros de auditoria) e mede 16 telas principais no navegador. Resultado de 03/12/2026: **todas abaixo de 2 s** (a mais lenta, a Visão geral — hoje Gestão do escritório —, em ~0,6 s). Detalhes: [docs/VOLUME.md](docs/VOLUME.md) (D205).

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
      npm run backup:restaurar -- <pasta-do-backup> --banco /home/<usuario>/dados-conecta/portal.db --storage /home/<usuario>/dados-conecta/arquivos --substituir
      ```
      O banco e a pasta atuais **não são apagados**: são renomeados para `*.antes-restauracao-<data>`. Sem `--banco`/`--storage` a restauração vai sempre para `prisma/restaurado.db` e `./storage-restaurado` (nunca para o banco em uso por acaso);
   3. inicie o portal (`npm start`) e confira em **Saúde do sistema**.
5. **Backup automático:** `BACKUP_AUTOMATICO=true` (com `JOBS_ATIVOS=true`) faz um backup todo dia às 01:30 — ligado no `.env.producao.exemplo`. A **cópia semanal fora do servidor** (Google Drive do escritório) é obrigatória antes do piloto: ver [Backup: diário no servidor + cópia FORA do servidor](#5-backup-diário-no-servidor--cópia-fora-do-servidor-obrigatório-antes-do-piloto).

Em desenvolvimento, sem build: `npx tsx server/src/cli/backup.ts backup | listar | restaurar …`.

**Teste real feito em 03/12/2026** (banco sintético do e2e): backup de 26 empresas e 175 arquivos → restauração num banco separado **CONFERIDA** → segunda restauração no mesmo destino recusada → portal iniciado sobre o banco restaurado: login 200, 26 empresas listadas e download de um PDF restaurado 200.

## Publicação em produção (Hostinger + Cloudflare)

**Endereço:** `https://conecta.grupoconceitofiscal.app.br` — mesmo domínio do helpdesk, com o DNS no **Cloudflare** (proxy ligado) e o servidor na **Hostinger**. Ainda não se sabe se o plano é **"Aplicação Node.js"** (hospedagem gerenciada) ou **VPS**: os dois caminhos estão abaixo. **Nada do helpdesk é alterado**: só se cria o registro `conecta` e regras que valem **só** para esse endereço.

Visão geral: `visitante → Cloudflare (HTTPS, proxy) → Hostinger (proxy da hospedagem ou Nginx) → Node (GCF Conecta)`. Por isso, em produção: `TRUST_PROXY=1` (o proxy da hospedagem) e `ATRAS_DO_CLOUDFLARE=true` (D214).

### 1. Preparar o pacote e a configuração (no computador do escritório)

1. `npm install` e `npm run pacote` → `pacote/gcf-conecta-<versão>-<data>.zip`. O ZIP traz o build pronto, as migrations, os scripts de backup e de conferência, `.env.example`, **`.env.producao.exemplo`** e a documentação; o script **para com erro** se entrar `amostras-das/`, `.env`, banco, `storage/`, backups, prints ou PDF (D212).
2. Use o **`.env.producao.exemplo`** como modelo: troque todo valor `PENDENTE` (caminhos com o usuário da conta, e-mail do administrador, SMTP). Segredos (`CHAVE_CRIPTOGRAFIA`, `SMTP_PASS`, `ADMIN_SENHA_INICIAL`) são definidos **só no servidor**.
3. Regras que o próprio portal impõe em produção:
   - **banco, arquivos e backups fora da pasta da aplicação**, com caminho **absoluto** — senão o servidor **não inicia** e explica o que corrigir (D215);
   - **uma única instância** do Node (D198: travas e rate limit em memória; rotinas automáticas uma vez só).

### 2. Cloudflare (vale para os dois planos)

1. **DNS → Adicionar registro**, na zona `grupoconceitofiscal.app.br`:
   - Tipo **A**, nome **`conecta`**, conteúdo = **IP do servidor na Hostinger** (aparece no painel da Hostinger: no site da aplicação Node.js ou na VPS). Se o painel da aplicação indicar um **nome** em vez de IP, use tipo **CNAME** com esse nome.
   - **Status do proxy: Com proxy** (nuvem laranja). Não altere nenhum outro registro (o helpdesk continua como está).
2. **SSL/TLS em "Full (strict)" só para o `conecta`**: em *Rules → Configuration Rules*, crie uma regra "Hostname é igual a `conecta.grupoconceitofiscal.app.br`" → **SSL: Full (strict)**. Não mude o modo da zona inteira (ele vale também para o helpdesk). "Full (strict)" exige um certificado **válido no servidor de origem** — veja o item de SSL de cada plano abaixo.
3. **"Always Use HTTPS" só para o `conecta`**: em *Rules → Redirect Rules*, crie um redirecionamento de `http://conecta.grupoconceitofiscal.app.br/*` para `https://conecta.grupoconceitofiscal.app.br/${1}` (301, mantendo o caminho e a consulta). Se o helpdesk **já** usa "Always Use HTTPS" na zona (*SSL/TLS → Edge Certificates*), o `conecta` já está coberto e a regra é dispensável.
4. **Limite de envio:** o Cloudflare aceita até **100 MB por pedido** nos planos Free e Pro (200 MB no Business). No portal: cada arquivo vai até **25 MB** (`UPLOAD_TAMANHO_MAXIMO_MB`) — cabe; a importação em lote por **ZIP** usa `LOTE_ZIP_TAMANHO_MAXIMO_MB` (padrão 200), por isso em produção ela fica em **90** (`.env.producao.exemplo`). A importação por **pasta** envia de 10 em 10 arquivos e não esbarra no limite.
5. **Tempo de resposta:** o Cloudflare desiste de um pedido depois de **100 s** (erro 524). Para importar muitas guias, prefira a opção **Pasta** (vários pedidos curtos) ao ZIP grande.
6. Não crie regra de cache "Cache Everything" para o `conecta` e não ligue o Rocket Loader nele (a API já responde `no-store`; o resto do cache padrão é seguro).
7. Faixas de IP do Cloudflare: o portal guarda a lista oficial em `server/src/config/faixasCloudflare.ts`; confira a cada poucos meses com `npm run cloudflare:ips -- --conferir` (e atualize com `npm run cloudflare:ips`).

### 3a. Hostinger — "Aplicação Node.js" (hospedagem gerenciada)

Os nomes dos campos podem variar conforme a versão do hPanel.

1. **Pastas de dados fora da aplicação** (antes do primeiro início): no *Gerenciador de Arquivos* (ou SSH), na pasta inicial da conta — `/home/<usuário da conta>/`, **fora** de `domains/` e da pasta da aplicação — crie `dados-conecta/`, `dados-conecta/arquivos/` e `dados-conecta/backups/`. O caminho completo aparece no topo do Gerenciador de Arquivos (ou com `echo $HOME` no SSH).
2. **Criar a aplicação:** *Sites → Adicionar site → Aplicação Node.js*, domínio **`conecta.grupoconceitofiscal.app.br`**, envio por **arquivo ZIP** (o `gcf-conecta-…zip`).
   - **Versão do Node:** **22.x** (mínimo 20.19).
   - **Instalação:** `npm install --omit=dev` (ou o padrão do painel). **Build:** vazio (o pacote já vem compilado).
   - **Início:** `npm start` (aplica as migrations e sobe o servidor). Se o painel pedir um *arquivo de entrada*, use `dist/server/index.js` — e aí as migrations precisam ser aplicadas à mão (`npx prisma migrate deploy`, pelo SSH) a cada versão nova.
   - **Instâncias:** **1** (se o painel tiver essa opção).
3. **Variáveis de ambiente** no painel: as do `.env.producao.exemplo`, já sem `PENDENTE`, com os caminhos do passo 1 (ex.: `DATABASE_URL="file:/home/<usuário>/dados-conecta/portal.db"`). Se o painel definir `PORT`, não repita.
4. **SSL de origem** (para o "Full (strict)"): ative o **SSL gratuito da Hostinger** para o `conecta` com o proxy do Cloudflare **desligado** (nuvem cinza) e só depois ligue o proxy. Se o painel permitir SSL personalizado, o **Certificado de Origem do Cloudflare** (*SSL/TLS → Origin Server*) também serve.
5. **Conferir:** pelo SSH/terminal do painel, na pasta da aplicação, `npm run verificar-producao` (seção 4).
6. **Se a Hostinger não permitir gravar fora da pasta da aplicação** (o `verificar-producao` mostra PROBLEMA em "Escrita", ou o portal não consegue criar o banco): confira no painel (a) se o plano tem **SSH**, (b) se o Gerenciador de Arquivos mostra a pasta inicial **acima** de `domains/`, (c) se a aplicação roda com o **mesmo usuário** da conta e (d) se um **novo envio de ZIP apaga a pasta** da aplicação — e pergunte ao suporte da Hostinger se a aplicação Node.js pode gravar em `/home/<usuário>/dados-conecta`. Se não puder, o caminho é a **VPS**: o portal **não** aceita os dados dentro da pasta da aplicação em produção.

### 3b. Hostinger — VPS

Exemplo com Ubuntu 24.04. Se o **helpdesk estiver na mesma VPS**, não mexa nos arquivos dele: o portal usa um bloco próprio do Nginx e um processo próprio no PM2; confira antes se a porta escolhida está livre (`ss -ltnp | grep :3000`; se estiver ocupada, use outra, ex.: `PORT=3010`, no `.env` e no Nginx).

1. **Node 22 e PM2:**
   ```bash
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs
   sudo npm install -g pm2
   ```
2. **Pastas** (aplicação e dados separados; um usuário comum, não o root):
   ```bash
   sudo mkdir -p /srv/gcf-conecta/app /srv/gcf-conecta-dados/{arquivos,backups,config}
   sudo chown -R $USER: /srv/gcf-conecta /srv/gcf-conecta-dados
   ```
3. **Aplicação:** envie o ZIP (SFTP/WinSCP) e descompacte em `/srv/gcf-conecta/app`. Grave a configuração **fora** da aplicação e ligue por um atalho (assim um ZIP novo não apaga o `.env`):
   ```bash
   cd /srv/gcf-conecta/app
   cp .env.producao.exemplo /srv/gcf-conecta-dados/config/.env   # edite: caminhos /srv/gcf-conecta-dados/..., chave, SMTP
   chmod 600 /srv/gcf-conecta-dados/config/.env
   ln -sf /srv/gcf-conecta-dados/config/.env .env
   npm install --omit=dev && npm run verificar-producao
   npx prisma migrate deploy && pm2 start ecosystem.config.cjs && pm2 save && pm2 startup
   ```
   O `ecosystem.config.cjs` já roda **uma instância** (`fork`), com o nome `portal-fiscal-gcf`.
4. **Nginx** (arquivo novo, ex.: `/etc/nginx/sites-available/conecta`, depois `ln -s` em `sites-enabled`, `sudo nginx -t` e `sudo systemctl reload nginx`). Certificado: **Certificado de Origem do Cloudflare** (*SSL/TLS → Origin Server → Criar certificado* para `conecta.grupoconceitofiscal.app.br`; salve o certificado e a chave em `/etc/ssl/cloudflare/`).
   ```nginx
   server {
     listen 80;
     server_name conecta.grupoconceitofiscal.app.br;
     return 301 https://$host$request_uri;
   }
   server {
     listen 443 ssl http2;
     server_name conecta.grupoconceitofiscal.app.br;
     ssl_certificate     /etc/ssl/cloudflare/conecta.pem;
     ssl_certificate_key /etc/ssl/cloudflare/conecta.key;
     client_max_body_size 100m;          # ≥ LOTE_ZIP_TAMANHO_MAXIMO_MB (90) e UPLOAD_TAMANHO_MAXIMO_MB (25)
     proxy_read_timeout 120s;
     location / {
       proxy_pass http://127.0.0.1:3000;  # a PORT do .env
       proxy_set_header Host $host;
       proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
       proxy_set_header X-Forwarded-Proto https;
     }
   }
   ```
   Com o Nginx na frente, `TRUST_PROXY=1`; o portal lê o IP real do `CF-Connecting-IP` sozinho (não precisa do módulo `real_ip` do Nginx).
5. **Firewall:** libere só SSH, 80 e 443; a porta do Node fica fechada para fora.
   ```bash
   sudo ufw allow OpenSSH && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw enable
   ```
   Opcional (mais fechado): aceitar 80/443 **só** das faixas do Cloudflare (as mesmas de `server/src/config/faixasCloudflare.ts`). Se o helpdesk está na mesma VPS e também atrás do Cloudflare, isso vale para ele também — combine com o T.I. antes.
6. **Ligar no Cloudflare:** registro A `conecta` → IP da VPS, com proxy (seção 2).

### 4. Conferir antes de abrir para a equipe

1. `npm run verificar-producao` (na pasta da aplicação, no servidor) lista **OK / AVISO / PROBLEMA** para: `NODE_ENV`, `APP_URL` (https + `conecta.grupoconceitofiscal.app.br`), `COOKIE_SECURE`, `CHAVE_CRIPTOGRAFIA` (definida e forte — o valor nunca aparece), caminhos de banco/arquivos/backups (absolutos e fora da aplicação), `ENVIO_EMAILS` (aviso se não for `desligado` no primeiro deploy), `ATRAS_DO_CLOUDFLARE`, `TRUST_PROXY`, `JOBS_ATIVOS`, `BACKUP_AUTOMATICO`, permissão de escrita nas pastas, espaço em disco e valores ainda `PENDENTE`. Sai com código 1 se houver PROBLEMA. Lê o `.env` da pasta (ou `-- --arquivo <caminho>`) e as variáveis do ambiente; se as variáveis estão só no painel da Hostinger, rode pelo terminal da própria aplicação ou confira item a item.
2. Abra `https://conecta.grupoconceitofiscal.app.br/equipe/login`, entre com o administrador inicial, ative o MFA e abra **Saúde do sistema** (banco, disco, último backup, e-mail **DESLIGADO**).
3. Rode o primeiro backup (`npm run backup`) e o **teste de restauração** num banco separado ([Backup e restauração](#backup-e-restauração)).

### 5. Backup: diário no servidor + cópia FORA do servidor (obrigatório antes do piloto)

- **No servidor (automático):** `BACKUP_AUTOMATICO=true` e `JOBS_ATIVOS=true` → backup do banco e dos arquivos todo dia às 01:30 em `BACKUP_DIR`, guardando os 14 mais recentes. Confira na **Saúde do sistema** (alerta se o último tiver mais de 26 h).
- **Fora do servidor (semanal):** um backup que só existe no mesmo servidor não protege contra perda do servidor ou da conta. Toda semana (ex.: segunda-feira de manhã), a pessoa responsável:
  1. abre a pasta de backups (*Gerenciador de Arquivos* da Hostinger, ou SFTP/WinSCP na VPS) e **compacta a pasta `backup-…` mais recente**;
  2. **baixa** o arquivo e o envia para a pasta **"GCF Conecta – Backups"** no **Google Drive do escritório** (compartilhada só com quem cuida do portal — o backup tem documentos fiscais dos clientes; nunca numa conta pessoal);
  3. mantém as **4 últimas** semanas no Drive e anota a data na planilha/agenda de controle.
  Na VPS dá para automatizar com `rclone` (cópia agendada para o Drive), se o T.I. preferir.
- **Teste de restauração:** uma vez por mês, `npm run backup:restaurar -- <pasta> --banco <outro-lugar> --storage <outro-lugar>` até aparecer "Restauração CONFERIDA".
- **Antes do piloto, é obrigatório:** backup diário ligado, **uma cópia já no Google Drive** e **um teste de restauração CONFERIDA**.

### 6. Atualizar para uma versão nova (sem perder dados)

1. Combine um horário fora do expediente e avise a equipe.
2. **Backup na hora:** `npm run backup` (e, se possível, baixe essa pasta para o Drive).
3. Gere o ZIP novo no computador do escritório (`npm run pacote`).
4. **Aplicação Node.js:** envie o ZIP novo no painel (as pastas de dados ficam fora e não são tocadas) e reinicie; o `npm start` aplica as migrations. **VPS:** `pm2 stop portal-fiscal-gcf`, descompacte o ZIP numa pasta nova (ex.: `/srv/gcf-conecta/app-<versão>`), refaça o atalho do `.env`, `npm install --omit=dev`, `npx prisma migrate deploy`, troque a pasta `app` pela nova e `pm2 restart portal-fiscal-gcf`.
5. Confira: `npm run verificar-producao`, **Saúde do sistema** e um login de cada tipo.
6. **Se der errado:** volte o ZIP anterior. As migrations do portal só **acrescentam** (nunca apagam colunas), então a versão anterior costuma funcionar com o banco novo; se não funcionar, restaure o backup do passo 2 com o portal parado (`npm run backup:restaurar -- <pasta> --banco <caminho do DATABASE_URL> --storage <STORAGE_DIR> --substituir` — o atual é renomeado, não apagado).

Depois da publicação, a carga inicial (empresas, rotinas, competência, usuários dos clientes, guias da automação) segue o [docs/PILOTO.md](docs/PILOTO.md).

## Rotinas automáticas

Os horários seguem o fuso `TZ_APLICACAO`, padrão `America/Fortaleza`. Tudo é ligado por `JOBS_ATIVOS=true`.

| Tarefa | Quando | Configuração |
|---|---|---|
| Alertas de prazo, vencimento e atraso | de segunda a sexta, às 09:15 (D610) | antecedência em *Configurações* (padrão de 3 dias); a rodada de sexta já traz o que seria avisado no sábado e no domingo. Em feriado cadastrado em *Feriados* (qualquer abrangência) a rotina também não roda: a rodada anterior adianta os avisos e a seguinte envia o que faltar (D614) |
| Abertura da competência anterior | dia 1º às 02:00 | desligada por padrão (*Configurações*) |
| Limpeza de sessões expiradas | diariamente às 03:15 | — |
| Retenção de arquivos | dia 2 às 03:30 | **nasce pausada** e, mesmo ativa, só conta os arquivos com mais de 6 anos: não apaga nada (D609) |
| Limpeza do registro de erros | diariamente às 03:20 | guarda 90 dias |
| Backup do banco e dos arquivos | diariamente às 01:30 | só com `BACKUP_AUTOMATICO=true` (manualmente roda sempre) |

Todas podem ser executadas manualmente em *Configurações → Rotinas automáticas*.

**Ativa ou Pausada (D608).** Na mesma tela, cada rotina tem um interruptor, só para o Administrador. Pausada, a rotina não roda no horário nem pelo "Executar agora" (o servidor responde 409). Pausar e ativar ficam na auditoria (`tarefa.pausada` e `tarefa.ativada`). A situação fica na tabela de configurações (`rotina.pausada:<nome>`), sem migration. **Testes:** `server/tests/rotinasAutomaticas.test.ts` e o roteiro e2e 104 (prints 630 e 631).

**Retenção de arquivos (D609).** Regra do T.I.: nada é apagado sem estar guardado em outro lugar. O portal ainda não tem esse outro lugar (o backup é rotativo), então a rotina só conta os arquivos que passaram do prazo de guarda e grava o número na auditoria (`retencao.verificada`). A opção "Excluir automaticamente arquivos após o prazo de guarda" está sem efeito. Para voltar a apagar, faltam o prazo definido pelo T.I. e um arquivo permanente, com a cópia conferida antes de cada exclusão. **Testes:** `server/tests/retencaoArquivos.test.ts`. **D616:** o T.I. confirmou o prazo de 6 anos; a cópia permanente ficará no Dropbox, depois do lançamento, e até lá a rotina continua pausada.

**Mensagem positiva ao cliente em dia (D615).** Não é rotina automática: sai na hora em que o fato acontece, no máximo uma vez por empresa e por mês. "Recebemos todos os documentos de MM/AAAA", quando o cliente envia o último documento pedido do mês; "MM/AAAA concluído, sem pendências", quando todas as rotinas do mês têm o recebimento confirmado e todas as guias têm a baixa da equipe. Vai para o sino e, com o envio de e-mails ligado, por e-mail (tipo `SISTEMA`; o `templates.ts` não mudou). Pedido opcional que o cliente não mandou não segura a mensagem; obrigatório em aberto e complemento pedido seguram. Código em `server/src/modules/notificacoes/clienteEmDia.service.ts`. **Testes:** `server/tests/clienteEmDia.test.ts`.

## Checklist de produção

- [ ] `npm run verificar-producao` sem nenhum PROBLEMA ([Publicação em produção](#publicação-em-produção-hostinger--cloudflare))
- [ ] `NODE_ENV=production`, `COOKIE_SECURE=true`, `ATRAS_DO_CLOUDFLARE=true` e site somente em HTTPS (Cloudflare "Full (strict)" e HTTP → HTTPS só para o `conecta`)
- [ ] `CHAVE_CRIPTOGRAFIA` gerada e guardada em cofre de senhas
- [ ] Banco, `STORAGE_DIR` e `BACKUP_DIR` com caminhos absolutos fora da pasta da aplicação, **backup diário** ligado, **cópia semanal no Google Drive do escritório** e **um teste de restauração** feito ([Backup e restauração](#backup-e-restauração))
- [ ] `ENVIO_EMAILS` conferido em **Saúde do sistema** (`teste` durante o piloto interno; `ligado` só quando o SMTP estiver validado)
- [ ] `ADMIN_SENHA_INICIAL` removida após o primeiro acesso; MFA ativo para os administradores (ou *MFA obrigatório para a equipe* ligado)
- [ ] Texto do **termo de uso e política de privacidade** revisado pelo jurídico/DPO (em `web/src/pages/auth/Termos.tsx`; ao alterar, atualize `TERMO_VERSAO_ATUAL`)
- [ ] **Logo original (pendência):** hoje o portal usa `web/public/marca/logo-gcf.jpg` (150x150, fundo cinza próprio), dentro de um selo claro. Quando chegar o arquivo original (**PNG com fundo transparente ou SVG**), coloque-o em `web/public/marca/`, mude só `ARQUIVO_LOGO` (e `TAMANHO_ORIGINAL_LOGO`) em `web/src/components/LogoGCF.tsx` e rode `npm run favicon` — todas as telas usam esse componente. Se a marca pedir, ajuste as cores nos tokens de `web/src/index.css` (rode `npm run contraste`)
- [ ] SMTP configurado e testado (recuperação de senha e convites)

## Identidade visual

- **Visual do sistema de ponto (D523):** fundo `#F5F6F8`, cartões brancos de borda `#E4E7EC`, menu em tinta `#0B1118`, um azul de ação `#0077B6`; verde, amarelo e vermelho só nos estados. Botões e campos com cantos de 12 px, cartões com 16 px, bandejas e janelas com 24 px. O cartão de indicador é o mesmo em todas as áreas (`web/src/components/indicador.tsx`). Substitui o visual azul (D326 a D332).
- **Fontes:** Inter (textos) e DM Sans (títulos e números), embutidas no projeto pelos pacotes `@fontsource-variable/inter` e `@fontsource-variable/dm-sans`, sem CDN (D523).
- **Cores (temas escuro e claro):** tokens semânticos no `@theme` de `web/src/index.css` — `fundo`, `superficie`, `superficie-elevada`, `borda`, `texto`, `texto-secundario`, `destaque`, `destaque-hover` e outros (D134); o tema claro é o bloco `html[data-tema='claro']`, com os mesmos tokens e outros valores (D251; tons atuais na D326, com os tokens `menu`, `menu-hover`, `menu-ativo` e `linha-empresa`; na D332, `barra`, `bloco` e `borda-controle`). As cores de status (sucesso, atenção, perigo, informação, em andamento) mantêm o significado (D135). Gráficos e calendário usam as variáveis do tema (`web/src/lib/tema.ts`, D136). A escolha Claro/Escuro/Automático fica em `web/src/lib/preferenciaTema.ts` e é aplicada antes da primeira pintura por `web/public/tema-inicial.js`. As telas públicas (login, cadastro, senha e MFA) têm duas colunas no computador: o formulário e o painel em tinta, com a rede de partículas em canvas (lógica em `web/src/lib/redeParticulas.ts`). No celular, só o formulário (D523). Depois de mudar qualquer cor, rode `npm run contraste`.
- **Nome:** "GCF Conecta" (`NOME_SISTEMA` em `shared/dominio.ts`; em títulos e no logotipo aparece em maiúsculas). Ficaram com o nome antigo, de propósito, os modelos de e-mail e o remetente padrão (com outras pessoas da equipe), o nome do pacote npm e o do processo no PM2 (D140).
- **Logo:** um componente só, `<LogoGCF>` (`web/src/components/LogoGCF.tsx`), usado nas telas de login (cliente e equipe) e demais telas públicas, no menu lateral e no cabeçalho das áreas logadas, na tela de carregamento, nas páginas de erro e no termo de uso; `alt="Grupo Conceito Fiscal"`. A imagem vai num selo claro de cantos arredondados (token `selo-marca`), sem redesenhar, recolorir, distorcer, recortar nem ampliar além do tamanho original. O favicon (`web/public/favicon.ico` e `web/public/marca/favicon-32.png`) é gerado da mesma imagem por `npm run favicon`. Para trocar a logo, veja a pendência no checklist acima (D156–D157).
- **Telas em qualquer tamanho:** celular, tablet, notebook pequeno e desktop (360 a 1920 px, e zoom de 200%) sem rolagem lateral. Até 767 px a navegação é uma barra fixa embaixo, com "Menu" numa folha que sobe de baixo (D250); de 768 a 1023 px o menu vira gaveta; tabelas viram cartões no celular e rolam com a primeira coluna fixa no tablet; filtros e ações secundárias se agrupam em "Filtros" e "Mais ações"; modais ocupam a tela no celular; alvos de toque têm 44x44 px; explicações abrem por toque (D158–D163). O e2e `11-responsividade` confere tudo isso em cada perfil.
- **Nome nos e-mails:** `server/src/modules/notificacoes/templates.ts`.
