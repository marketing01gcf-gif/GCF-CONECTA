# Registro de decisões

> Escopo implementado: as 5 etapas da especificação. Arquitetura e integrações: [`docs/ARQUITETURA.md`](docs/ARQUITETURA.md). API: [`docs/API.md`](docs/API.md).

Pontos em que a especificação estava ambígua, ou em que foi preciso escolher. Sempre foi adotada a opção **mais segura e mais simples**.

## Infraestrutura

| # | Decisão | Motivo |
|---|---------|--------|
| D01 | **Prisma 6** (e não o 7) com SQLite embutido no engine do Prisma. | O Prisma 7 exige *driver adapters* nativos (ex.: `better-sqlite3`), que precisam ser compilados para cada versão do Node. Isso é arriscado no deploy por ZIP da Hostinger. Com o Prisma 6 não há módulo nativo de banco. |
| D02 | Valores de domínio (status, perfis, regimes) gravados como `String`, sem `enum` nativo. Dados de auditoria em `String` (JSON serializado), não `Json`. Busca por colunas normalizadas (`busca`, em minúsculas e sem acento). Valores monetários em centavos (`Int`). | Mantém o schema portável entre SQLite, PostgreSQL e MySQL: troca-se apenas o `provider`. A validação dos valores fica no código (`shared/dominio.ts` + zod). |
| D03 | Um único `package.json`. O servidor é empacotado com **esbuild** em `dist/server/index.js` e o front com **Vite** em `dist/web`. | Deploy simples: um único processo Node serve a API e o front. |
| D04 | Senhas com **argon2id** (`@node-rs/argon2`, parâmetros OWASP: m=19 MiB, t=2, p=1). | Biblioteca com binários pré-compilados (N-API) para Windows e Linux, sem compilação no servidor. |
| D05 | Sessão própria em tabela (`Sessao`). O cookie `httpOnly` leva um token aleatório; o banco guarda só o SHA-256. Inatividade padrão de 30 min; duração máxima de 12 h. | Permite invalidar sessões na hora (revogação, bloqueio, troca de senha), o que JWT não permite. |
| D06 | CSRF por *double submit*: cookie `httpOnly` com `SameSite=Strict` + header `X-CSRF-Token`, obtido em `GET /api/auth/csrf`. | Funciona sem estado no servidor e protege também o login e o cadastro. |
| D07 | Requisições de segundo plano (contador de notificações) enviam `X-Atividade-Passiva: 1` e **não renovam** a inatividade. | Sem isso, deixar a aba aberta manteria a sessão viva para sempre. |
| D08 | Rate limit em memória, por IP. | Basta para uma instância única (Hostinger/PM2 em modo *fork*). Para várias instâncias, trocar o *store* (documentado no README). |
| D09 | MFA por TOTP implementado sem biblioteca externa (RFC 6238), com segredo cifrado em **AES-256-GCM** (`CHAVE_CRIPTOGRAFIA`) e bloqueio de reutilização do mesmo código (`mfaUltimoPasso`). | Menos dependências; o segredo não fica legível no banco. |
| D10 | Datas "somente dia" (vencimento, prazos) gravadas como 00:00 UTC e exibidas em UTC. "Hoje" é calculado no fuso `America/Fortaleza` (UTC-3, o mesmo de São Luís). | Evita que um vencimento "mude de dia" por causa de fuso horário. |

## Acesso e permissões

| # | Decisão | Motivo |
|---|---------|--------|
| D11 | O **Administrador do grupo** é um *perfil de vínculo*: aprovado numa empresa que pertence a um grupo, dá acesso a **todas as empresas ativas desse grupo**, calculado dinamicamente. Só a equipe GCF concede esse perfil (por aprovação ou convite). | Atende "vê todas as empresas do grupo" sem criar outra entidade. Os demais perfis continuam valendo por CNPJ. |
| D12 | **Aprovar vínculos e gerar convites:** somente o Administrador. **Revogar acesso:** Administrador e Gestor. | A especificação atribui a aprovação ao Admin. Revogar é uma ação de segurança, por isso mais pessoas podem fazê-la. O mapa fica em `server/src/modules/acesso/capacidades.ts`. |
| D13 | **Auditoria:** Administrador e Gestor. **Indicadores:** Administrador e Gestor. **Configurações:** só Administrador. | A especificação cita auditoria e configurações para o Admin, e indicadores para o Gestor. |
| D14 | O **Fiscal** vê toda a carteira (configuração `carteira.fiscalVisualizaTodas`, padrão *sim*), mas só **opera** nas empresas em que é responsável fiscal ou responsável pela rotina. | Atende "visualiza as demais, conforme configuração". |
| D15 | Perfil **Financeiro**: vê o dashboard e as rotinas, baixa guias e confirma recebimento; não vê nem envia documentos. Perfil **Administrativo**: vê o dashboard e envia/consulta documentos; não baixa guias nem confirma. | Leitura literal da seção 3 da especificação. |
| D16 | Recurso de outra empresa responde **404** (e não 403), e a tentativa é registrada na auditoria como `acesso.negado`. | Não revela a existência de dados de terceiros. |
| D17 | Usuário interno não usa as rotas `/api/cliente/*` (403), e cliente não usa `/api/interno/*` (403). | Separação simples e auditável. |

## Cadastro, vínculos e convites

| # | Decisão | Motivo |
|---|---------|--------|
| D18 | Solicitação de acesso a um CNPJ que **não está na base** também é registrada: vínculo `SOLICITADO` com `empresaId` nulo, e o cliente recebe exatamente a mesma resposta. Na lista "Minhas solicitações", o nome da empresa só aparece depois da aprovação. Quando a empresa é cadastrada (manualmente ou por importação), a solicitação é ligada a ela. | Evita enumeração de CNPJs e avisa o escritório de clientes que tentaram acessar empresas ainda não carregadas. |
| D19 | Código de convite: `GCF-XXXX-XXXX`, de **uso único**, com validade (padrão de 7 dias) e, opcionalmente, restrito a um e-mail. O banco guarda só o hash, e o código aparece **uma única vez** ao ser gerado. | Segurança: um vazamento do banco não expõe convites válidos. |
| D20 | Cadastro com e-mail já existente retorna 409 ("use Esqueci minha senha"), protegido por rate limit. | Simplicidade de uso. A neutralidade exigida pela especificação é para CNPJ. A recuperação de senha, essa sim, é neutra. |
| D21 | Senha forte: no mínimo 10 caracteres, com maiúscula, minúscula e número, e sem conter o e-mail. Bloqueio temporário de 15 min após 5 tentativas inválidas. | Configurável no `.env`. |
| D22 | Usuário interno é criado **sem senha conhecida**: recebe um link para definir a senha (72 h). Se o SMTP estiver desligado, o link aparece uma vez para o admin. | Ninguém além do próprio usuário conhece a senha. |
| D23 | O termo de uso tem versão (`TERMO_VERSAO_ATUAL`). Ao mudar a versão, todos precisam aceitar de novo no próximo acesso, e o aceite é auditado com IP. O texto atual é **provisório** e deve ser revisado pelo jurídico/DPO. | Requisito de LGPD. |
| D24 | O cadastro aceita **CNPJ alfanumérico** (IN RFB 2.229/2024, emitido desde julho/2026), com o cálculo oficial de DV (ASCII − 48). | Os novos CNPJs já podem ter letras. |
| D25 | Os CNPJs do documento (`12.345.678/0001-01` etc.) **não passam** na validação do dígito verificador. O seed usa as mesmas bases com os DVs corretos: Alfa `12.345.678/0001-95`, Beta `23.456.789/0001-95`, Gama `34.567.890/0001-30`, Delta `45.678.901/0001-75`. | Autorizado pela especificação. |

## Rotinas, competências e entregas (Etapa 2)

| # | Decisão | Motivo |
|---|---------|--------|
| D26 | **Início previsto** = data em que a equipe prevê iniciar a apuração = **prazo para o cliente enviar documentos**. Se cair em fim de semana: o início vai para o próximo dia útil, o prazo interno vai para o dia útil anterior e o vencimento segue o ajuste do tipo de rotina. **Feriados não são considerados**; a equipe pode editar as datas de uma competência específica. | Simples e previsível. A tabela de feriados (nacionais, estaduais e municipais) fica como evolução futura. |
| D27 | Só se publica com a rotina **Em andamento**, ou já Disponível/Confirmada, para entregas adicionais. Publicar de novo depois da confirmação volta a rotina para Disponível. Cancelar a última entrega ativa a devolve para Em andamento (automático e auditado). | Mantém a máquina de estados coerente: "Disponível" sempre tem algo para baixar. |
| D28 | "Confirmar recebimento" confirma **todas as entregas ativas** da rotina com um clique. Grava uma `ConfirmacaoRecebimento` por entrega e por usuário, com data/hora, IP e navegador. | Atende o botão único da lista e preserva a rastreabilidade por entrega. |
| D29 | O cliente **não vê** prazo interno, responsáveis internos, observações internas nem justificativas de mudança de status. A linha do tempo mostra só a etapa e a data. | Privacidade da operação interna. |
| D30 | Uma empresa pode ter mais de uma rotina do mesmo tipo, diferenciadas pelo campo **descrição** (ex.: Parcelamento "PGFN" e "Estadual"). | Caso comum de parcelamentos. |
| D31 | A abertura de competência é **idempotente**: a chave única `(rotinaEmpresa, competência)` impede duplicação, mesmo com execução simultânea. Não roda numa transação única; se falhar no meio, basta executar de novo. | Simples e seguro para cerca de 1.000 rotinas por mês. |
| D32 | A importação de planilha **não guarda estado**: a prévia valida sem gravar, e a confirmação reenvia o mesmo arquivo. Na atualização, uma coluna vazia não apaga o responsável já cadastrado. Grupos são criados pelo nome. | Sem arquivos temporários no servidor. |
| D33 | Pré-visualização *inline* só para PDF e imagens. Os demais tipos são sempre *download* com `Content-Security-Policy: sandbox`. SVG e HTML não são aceitos no upload. | Evita XSS por arquivo enviado. |
| D34 | No dashboard do cliente, **Concluídas** = Disponível + Recebimento confirmado e **Em andamento** = Programado + Documentos em análise + Em andamento. "Depende de você" reúne as rotinas Aguardando cliente e as Disponíveis ainda não confirmadas. | Responde em segundos "o que depende de mim". |
| D35 | Toda transição usa **controle otimista** (`UPDATE ... WHERE status = <de>`): duas pessoas agindo ao mesmo tempo não corrompem o fluxo. | Concorrência segura sem lock. |
| D36 | **Concluídas**/**Atrasadas** são indicadores. "Atrasada" = prazo interno ou vencimento vencido e status anterior a Disponível. "Por documentação do cliente" = status Aguardando cliente; os demais casos são "internamente". | Seção 5 da especificação. |

## Documentos, notificações e alertas (Etapa 3)

| # | Decisão | Motivo |
|---|---------|--------|
| D37 | A rotina só "espera o cliente" por documentos **obrigatórios**. Na abertura, ela começa em **Aguardando cliente** apenas se houver documento obrigatório exigido; com documentos só opcionais (ou nenhum), começa em **Programado**. | Sem isso, uma rotina só com documentos opcionais ficaria parada sem motivo. |
| D38 | A volta automática para Aguardando cliente acontece **só em eventos explícitos**: complemento pedido em documento obrigatório, ou nova solicitação obrigatória criada pela equipe. Envios e aceites posteriores nunca desfazem a decisão do fiscal de iniciar a apuração com pendências. | Respeita a decisão do fiscal, que fica justificada e auditada. |
| D39 | Uma solicitação aceita **vários arquivos** (ex.: extratos de vários bancos) e permite **substituir** uma versão: o arquivo antigo fica marcado como substituído e é mantido no histórico. Depois de **Aceito**, novos envios só por "Enviar outro documento". | Versionamento sem perder histórico. |
| D40 | O envio avulso do cliente cria uma solicitação avulsa **opcional** (origem cliente) que entra na fila de análise, sem bloquear a rotina. | Atende o "outro documento" vinculado a competência e rotina. |
| D41 | A equipe pode aceitar uma solicitação pendente como **"recebido fora do portal"**, sem arquivo. | Registra a realidade da transição (WhatsApp, e-mail) e alimenta o indicador "% de documentos recebidos pelo portal". |
| D42 | Os alertas diários vêm **agrupados num resumo por destinatário**. Cada evento é registrado em `AlertaEnviado` (chave única) e nunca é repetido. Os gestores recebem o consolidado de atrasos. | Evita inundar a caixa de notificações. |
| D43 | Os documentos padrão de um tipo de rotina são **copiados** para a empresa ao atribuir a rotina, e podem ser ajustados por empresa. Mudanças na configuração valem para as **próximas** competências; na competência atual, usa-se "Solicitar documento". | A competência já aberta não muda sem querer. |
| D44 | **Retenção:** padrão de 6 anos, com exclusão automática **desligada** (o job só relata quantos venceram). Quando ligada, remove o conteúdo do armazenamento e mantém registro, hash e auditoria. | Prazo de guarda fiscal; a exclusão deve ser uma decisão consciente do escritório. |
| D45 | A abertura de competência envia **um aviso por empresa** listando os documentos e o prazo, em vez de um aviso por documento. | Menos ruído para o cliente. |

## Expansão: calendário e indicadores (Etapa 4)

| # | Decisão | Motivo |
|---|---------|--------|
| D46 | Parcelamentos, DIFAL, ICMS, ISS e rotinas customizadas são **dados do catálogo** (tipo de rotina + documentos padrão), sem código específico por tipo. Cada tipo define periodicidade (mensal, trimestral ou anual), dias padrão e ajuste de fim de semana. | Novas rotinas sem precisar de desenvolvedor. |
| D47 | Calendário do cliente: vencimentos fiscais; prazos de envio de documentos (só para quem vê documentos e só para rotinas com solicitações); guias (disponibilização e vencimento, só para quem vê guias). **Prazo interno nunca aparece.** Consulta limitada a 120 dias. | Privacidade e desempenho. |
| D48 | Indicadores: **"tempo entre conclusão e publicação"** foi interpretado como **documentação completa** (todas as obrigatórias aceitas) **→ publicação**. Sem documentos, conta a partir do início da apuração. "Apurações atrasadas por documentação" = documentação obrigatória concluída depois do prazo de envio (ou ainda pendente com o prazo vencido), além do retrato atual de atrasadas por documentação × internas. | A especificação não define "conclusão"; esta leitura mede a parte que depende do escritório. |
| D49 | Os indicadores de solicitação desconsideram os envios avulsos espontâneos do cliente; contam só o que o escritório pediu. | Senão o percentual "via portal" ficaria inflado. |
| D50 | Gráficos com paleta categórica de 3 cores validada para daltonismo, eixo único, legenda e rótulo direto, além de **tabela de dados** sob os gráficos. No calendário: 3 cores (vencimento, prazo, guia), sempre com texto. | Acessibilidade: a cor nunca carrega o significado sozinha. |
| D51 | A interface é só em **modo claro** nesta versão. | Escopo do piloto; os tokens de cor permitem acrescentar o modo escuro depois. |

## Preparação para integrações (Etapa 5)

| # | Decisão | Motivo |
|---|---------|--------|
| D52 | **Eventos de domínio** (`server/src/lib/eventos.ts`) são emitidos pelos services **depois do commit**, e os ouvintes são isolados (uma falha não afeta o usuário). As transições automáticas internas não geram `rotina.statusAlterado` separado: elas vêm nos eventos de negócio (`documento.enviado`, `entrega.publicada`...). | Ponto único para webhooks e WhatsApp, sem risco de emitir algo que sofreu rollback. |
| D53 | Pontos de extensão como **interfaces**: `StorageService` (disco → S3), `CanalNotificacao` (e-mail → WhatsApp), `FonteEmpresas` (planilha → API do sistema contábil) e o vetor de tarefas agendadas. Nenhuma integração externa foi implementada. | Exigência da especificação (seção 1 e Etapa 5). |
| D54 | API documentada em Markdown (`docs/API.md`), sem OpenAPI nesta versão. | Simples de manter; o OpenAPI pode ser gerado depois a partir dos schemas zod. |
| D55 | O pacote de deploy (`npm run pacote`) é um ZIP gerado **sem dependências externas** (`zlib` nativo). Leva o build pronto e as migrations, e o `npm start` aplica as migrations antes de subir. | O deploy por upload de ZIP na Hostinger não depende de build no servidor. |
| D56 | Vulnerabilidades conhecidas em dependências, verificadas com `npm audit`: `deepmerge-ts`/`effect` (CLI do Prisma, usada só em build/migração com configuração local) e `uuid` (via `exceljs`, que não usa as funções afetadas). Nenhuma é explorável pelo uso do portal. A correção exige Prisma 7 (ver D01). | Risco avaliado; reavaliar a cada atualização. |

---

# Atualização "Gestor Fiscal / Portal do Cliente"

> O sistema passa a ser um gestor de **controle e evidência**: não confia cegamente no "concluído" do gestor atual, procura a evidência (documento), controla entrega, pagamento, prazos e exceções. Quem decide é sempre o fiscal.

## Ajustes manuais registrados

| # | Decisão | Motivo |
|---|---------|--------|
| D57 | **Rate limit de login por conta + IP** (10 a cada 15 min), com teto folgado só por IP (200). MFA limitado por sessão; recuperação de senha por e-mail + IP. Complementa a D08. | Alteração feita pelo escritório depois da Etapa 5: a equipe inteira sai pelo mesmo IP público. Coberto por `server/tests/limites.test.ts`. |

## Bloco 1 — Responsabilidade por grupo empresarial

| # | Decisão | Motivo |
|---|---------|--------|
| D58 | O grupo tem `responsavelFiscalId`. Empresa com responsável diferente do responsável do grupo é uma **exceção autorizada**, marcada na própria empresa (`responsavelExcecao`, motivo, quem autorizou e quando). Uma operação que não muda responsável nem grupo nunca gera conflito (editar dados de uma exceção já autorizada não pede nova confirmação). | Exceção explícita e rastreável, sem travar a edição do dia a dia. |
| D59 | Conflito responde **409 `CONFLITO_RESPONSABILIDADE`**, com a mensagem forte, a lista de empresas e `podeConfirmar`. Somente a capability `responsabilidade.dividir` (**só Administrador**) confirma, com motivo de pelo menos 10 caracteres; o Gestor recebe o bloqueio (e 403 se tentar confirmar). Deixar uma empresa de grupo com responsável **sem responsável** também é conflito. | Leitura literal da especificação, na opção mais segura. |
| D60 | Empresa nova (cadastro ou importação) num grupo com responsável, **sem responsável informado, herda o responsável do grupo**. Na ficha, ao escolher o grupo, a interface sugere o responsável do grupo. | Evita conflitos artificiais ao incluir empresas. |
| D61 | Ao definir o responsável do grupo: "aplicar a todas as empresas" (padrão na tela) ou manter as divergentes como exceções (exige Administrador). **Redefinir** o responsável do grupo reavalia todas as exceções: as que continuam diferentes precisam de nova autorização. Remover o responsável do grupo remove as marcações de exceção. | A autorização vale para a configuração do grupo em que foi dada. |
| D62 | Importação de empresas: a linha com conflito vira erro para quem não é Administrador. Para o Administrador, ela aparece na prévia e só é gravada se ele marcar "confirmar a divisão" com motivo (o mesmo motivo vale para todas as linhas daquela importação). A contagem de conflitos fica fora de `resumo`, para preservar o contrato da prévia. | Nada é aplicado sem confirmação explícita. |
| D63 | **Grupo dividido** = mais de um responsável distinto entre o responsável do grupo e as empresas **ativas** do grupo (`GET /grupos?divididos=true`). | Base do painel do administrador (Bloco 7). |
| D64 | O responsável **por rotina** (`RotinaEmpresa`/`RotinaCompetencia`) não entra na regra de grupo: continua sendo a forma de delegar uma rotina específica (ex.: ISS da Beta) sem mudar o responsável da empresa. | A especificação trata do responsável da empresa (ficha, redistribuição, importação). |
| D65 | Histórico de responsabilidade em tabela própria (`HistoricoResponsabilidade`), só por inserção, além do AuditLog. O histórico do grupo mostra as alterações do grupo e das empresas enquanto estavam nele. Fiscal sem "visualizar todas" só vê o grupo se responde pelo grupo ou por alguma empresa dele. | Rastreabilidade e isolamento de carteira (D14). |

## Bloco 2 — Evidência, preparação e rastreio da entrega

| # | Decisão | Motivo |
|---|---------|--------|
| D66 | A máquina de estados da rotina **não mudou**. As novas dimensões são campos separados: `situacaoGestor` (+ data, origem e id externo), `evidencia` e, na entrega, preparação e rastreio. A **evidência** é gravada por um único serviço (`evidencia.service.ts`): IDENTIFICADA quando existe entrega ativa (pronta ou disponibilizada); DIVERGENTE e EM_CONFERENCIA entram com os Blocos 3 e 4; senão, NAO_LOCALIZADA. | Mesma separação usada para "atrasada" (D36): status é fluxo, o resto é indicador. |
| D67 | **"Pronta para envio"** = entrega com `disponibilizadaEm` nulo. Ela **não existe para o cliente**: dashboard, detalhe, calendário, alertas e confirmação filtram só entregas disponibilizadas, e o download de arquivo de entrega pronta responde **404** (não revela a existência), com auditoria `acesso.negado`. | Isolamento entre preparação interna e visão do cliente. |
| D68 | **Disponibilizar** (individual ou em lote) leva a rotina até Disponível pela máquina de estados, sempre com o ator SISTEMA: Programado/Documentos em análise → Em andamento → Disponível. Em **Aguardando cliente, bloqueia** ("inicie a apuração com justificativa"), como na D38. Cada rotina tem transação própria: uma falha não impede as demais, e o resultado lista as entregas ignoradas com o motivo. A publicação manual continua exigindo "Em andamento" e já nasce disponibilizada; salvar como **pronta** é possível em qualquer status. | A decisão de seguir sem os documentos do cliente continua sendo do fiscal. |
| D69 | Entrega com **valor/vencimento sugeridos** pela leitura do documento (`sugestaoPendente`) só é disponibilizada com confirmação explícita: no modal individual (revisão dos campos) ou, no lote, marcando "confirmo os valores e vencimentos sugeridos". Sem isso, fica de fora e aparece no resultado. Depois de disponibilizada, a entrega não pode mais ser editada (cancele e publique outra). | O cliente nunca vê um valor que ninguém conferiu. |
| D70 | Configuração `entrega.disponibilizarAutomaticamente` (**desligada**). Quando ligada (Bloco 4), vale só para documentos **conferidos pelo conteúdo** e sem divergência; "conferido apenas pelo nome" fica sempre para o fiscal. | Decisão 4 do plano aprovado. |
| D71 | **Rastreio** em campos da própria entrega (primeira ocorrência + usuário) e contador de downloads. Regras: **visualizado** = o cliente com acesso a guias abre o detalhe da rotina ou pré-visualiza o arquivo; **baixado** = download (não inline); downloads da equipe não contam; **notificado** = a notificação foi criada para ao menos um usuário do cliente. **Download não é confirmação**: a confirmação continua sendo a ação explícita "Confirmar recebimento". O registro é feito antes do envio do conteúdo, já com a permissão verificada. | Estados distintos, sem misturar ciência com acesso. |
| D72 | **Backfill da migração**: entregas existentes ficam disponibilizadas na data da publicação. "Notificado" vem da primeira notificação ENTREGA_DISPONIVEL da rotina; "visualizado"/"baixado" vêm da auditoria de arquivos de usuários externos. Rotinas com entrega ativa ficam com evidência IDENTIFICADA. Testado numa cópia do banco antes de aplicar. | Migração não destrutiva e com histórico preservado. |
| D73 | **Etapa real** = função pura única (`shared/etapa.ts`), usada pelo servidor e pela interface: apuração não identificada → documento pronto → enviado → visualizado (download também conta) → recebido → pagamento pendente → pago. Canceladas e guias substituídas não contam. "Pago" = todas as guias válidas com pagamento informado ou além (decisão 5); a parte de pagamento passa a valer com o Bloco 5. Para o cliente, "não identificada" e "pronto" aparecem como **"Em preparação"**. | Um único cálculo para painel, calendário e dashboards. |
| D74 | A coluna `dataRecomendada` foi criada já no Bloco 2 (vazia até o Bloco 6), para não recriar a tabela de rotinas mais uma vez. | Menos migrações de redefinição no SQLite. |
| D75 | **Cancelar** uma entrega volta a rotina para Em andamento quando não sobra nenhuma entrega **visível ao cliente** (prontas não contam) e recalcula a evidência. | Coerência com D27 e D67. |

## Ferramentas de desenvolvimento

| # | Decisão | Motivo |
|---|---------|--------|
| D76 | `npm run dev:reiniciar` (`scripts/reiniciar-dev.ps1`) encerra **somente** os `node.exe` que executam arquivos do projeto (`<projeto>\node_modules\` ou `<projeto>\dist\` na linha de comando) e os `npm run ...` que os iniciaram (atravessando o `cmd.exe`). Nunca encerra o próprio script nem quem o chamou, e só aceita como "pai" um processo criado antes do filho (o Windows reutiliza PIDs). Depois limpa os `*.tmp*` do engine do Prisma, roda `prisma generate` (até 3 tentativas) e sobe o `npm run dev`. O arquivo é gravado em UTF-8 com BOM para o PowerShell 5.1 ler os acentos. | O dev server aberto trava o engine do Prisma (EPERM). Outros programas em Node, como o Claude Code, não podem ser afetados. |
| D77 | **Testes de ponta a ponta com Playwright** (`npm run e2e`): build de produção, banco próprio `prisma/e2e.db` recriado a cada execução (migrations + seed), armazenamento `storage-e2e/` e servidor na porta **3100**, para não conflitar com o `npm run dev` (3000/5173) nem tocar no `dev.db`. Os cenários seguem o roteiro de revisão de cada bloco, rodam em série (um depende do outro) e salvam prints em `e2e/prints/` (fora do git). `@playwright/test` fixado na 1.65.1. | Cobertura do fluxo real nas telas, com os mesmos dados que a equipe usa para revisar. |

## Bloco 3 — Demandas do gestor atual, divergências e conferência

| # | Decisão | Motivo |
|---|---------|--------|
| D78 | **Importação de demandas** no padrão da de empresas (D32): modelo, prévia sem gravar e confirmação com reenvio do arquivo. Cada linha é classificada como **Atualizar**, **Sem mudança**, **Conferência**, **Descartada antes** ou **Erro**. "Erro" é linha malformada (CNPJ inválido, competência, status ou data inválidos, linha repetida) e vai para o relatório de erros. "Conferência" é linha bem formada **sem correspondência** (empresa inexistente ou inativa; competência não aberta; rotina fora do catálogo, não configurada, não gerada na competência ou ambígua) e vira item na área de conferência. | "Nunca ignoradas em silêncio", separando erro de digitação de falta de cadastro. |
| D79 | **Idempotência**: a chave da linha é o `id_externo` (quando houver) ou CNPJ + competência + rotina. Reimportar não toca rotinas sem mudança e só incrementa as ocorrências do item de conferência. Uma linha descartada antes aparece como "Descartada antes"; uma vinculada ou reprocessada antes é aplicada à rotina escolhida naquela ocasião. Duas linhas que apontam para a **mesma rotina** (mesmo com textos diferentes): a segunda é erro. | Reimportação segura e previsível. |
| D80 | Rotina na planilha: código ou nome do catálogo, sinônimos comuns (DAS, Simples Nacional, PGDAS) e "Nome — Descrição" para empresas com mais de uma rotina do mesmo tipo (ex.: "Parcelamento — PGFN"). Ambiguidade vai para a conferência. | Planilhas reais do gestor atual usam nomes variados. |
| D81 | `responsavel_email` da planilha só gera **aviso** quando difere do responsável no portal; a importação não altera responsabilidade (Bloco 1). | Decisão 2 do plano aprovado. |
| D82 | **Regras de divergência** (função pura `avaliarRotina`): concluído sem evidência (**Crítica** se a meta de entrega está a até `alertas.diasAntecedencia` dias ou vencida, senão **Atenção**); evidência sem conclusão no gestor (**Informativa**); entrega atrasada (**Crítica**). A **meta** é a data recomendada (Bloco 6) ou, enquanto ela não existir, o prazo interno. "Documento incompatível" e "pagamento não informado" entram nos Blocos 4 e 5 pelo ponto de extensão `registrarFonteDivergencias`. | Leitura literal da tabela da especificação. |
| D83 | **Sincronização**: chave única enquanto aberta (`chaveAberta`), então execuções simultâneas não duplicam; a gravidade é atualizada (ex.: Atenção → Crítica); o que deixou de existir é fechado como "resolvida automaticamente"; o que o fiscal resolveu manualmente **não é reaberto** para a mesma rotina/tipo/referência (decisão 3). Reavalia após importação, publicação, disponibilização, cancelamento e mudança de prazos, e diariamente no job de alertas (competências dos últimos 6 meses + rotinas com divergência aberta). Abertura e fechamento automáticos não geram linha de auditoria, porque o registro da divergência, com suas datas, já é o histórico; resolução manual e todas as ações da conferência vão para a auditoria. | Sem ruído e sem perder rastreabilidade. |
| D84 | **Aviso de divergência crítica**: uma notificação agrupada por fiscal responsável (o da rotina ou, sem ele, o da empresa), uma única vez por divergência (`AlertaEnviado`), seja ela criada crítica ou promovida a crítica. | "Agrupadas, sem repetir". |
| D85 | Permissões: `demanda.importar` (Administrador e Gestor); `divergencia.resolver` e `conferencia.operar` (Administrador, Gestor e Fiscal; o Fiscal só na própria carteira). Itens de conferência sem empresa reconhecida (ex.: CNPJ não cadastrado) são do escritório todo. As telas Divergências e Conferência abrem com "Somente minha carteira" marcado para o Fiscal. | Coerência com a carteira (D14) e com o painel (D86). |
| D86 | O **painel abre em "Somente minha carteira" para o perfil Fiscal**; Administrador e Gestor veem tudo. Desmarcar fica explícito na URL (`minhaCarteira=false`). | Pedido do escritório na revisão dos Blocos 1 e 2. |
| D87 | **Vínculo manual** na conferência com CNPJ diferente do da linha original é permitido, com aviso na tela e registro na descrição da resolução. | Corrige erros de digitação do gestor atual sem bloquear o fiscal. |
| D88 | A leitura de planilhas (CSV/XLSX) foi extraída para `server/src/lib/planilha.ts`, comum às importações; células de data do Excel viram `AAAA-MM-DD`. | Reaproveitamento sem mudar o comportamento da importação de empresas. |
