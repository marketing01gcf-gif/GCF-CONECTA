# GCF Conecta — Memória do projeto

> Contexto completo para o Claude Code. Atualizado em 18/12/2026.
> Fonte: conversas de acompanhamento com o T.I. (14 a 18/12/2026) + logs do Claude Code.
> Em caso de conflito, **o código, o git log, `DECISOES.md` e `docs/CONTINUAR.md` mandam**. Este arquivo explica o "porquê" e as preferências do dono do projeto.

---

## 1. Forma de trabalho

- Quem decide as regras do sistema é o **T.I.** do Grupo Conceito Fiscal (GCF). Na dúvida de regra de negócio, perguntar antes.
- Idioma: **português do Brasil**, sempre. Textos simples, curtos, sem jargão.
- Resumo final de cada entrega: **o que mudou para o cliente, para o fiscal e para a gestora**.
- Commit por item, assim que fica pronto e testado. Pela metade: `WIP:` no início da mensagem.
- `docs/CONTINUAR.md` sempre com o ponto de parada (pronto, pela metade com arquivo e passo exato, fila, testes que faltam).
- `npm run dev` usa as portas 5173 e 3000 e não conflita com o e2e (porta 3100).
- Cada pessoa usa o próprio nome e e-mail no git.

---

## 2. O que é o sistema

**GCF Conecta** (antes chamado Portal de Acompanhamento Fiscal / Gestor Fiscal): portal em que o cliente do GCF acompanha as **rotinas fiscais** de cada empresa, mês a mês, envia os documentos pedidos e recebe as guias. A equipe do GCF usa o mesmo sistema para analisar documentos, publicar guias e conferir pagamentos. A gestão acompanha o escritório todo.

- **Rotina** = uma tarefa fiscal de uma empresa numa competência (ex.: DAS da Alfa em 11/2026).
  Etapas: `AGUARDANDO_CLIENTE` → `DOCUMENTOS_EM_ANALISE` / `EM_ANDAMENTO` → `DISPONIVEL` → `RECEBIMENTO_CONFIRMADO`.
- Ainda não publicado.
- Logo do GCF em todas as áreas; funcionar em qualquer tela (celular, tablet, desktop pequeno).
- Talvez não haja teste com clientes reais antes de publicar: o foco é **não ter erro**.
- Divisão do trabalho: ver `docs/DIVISAO.md` (definida em 18/12/2026).
- App da área do cliente (PWA): com o Dev 1, em paralelo à parte interna.
- Pedido do supervisor: avisar quando a empresa estiver **3 meses sem movimento** (já existe no sistema).

---

## 3. Regras que nunca podem ser quebradas

### Isolamento (regra inegociável)
- Documentos e guias da empresa X só vão para a X. Cada empresa só vê, recebe ou altera dados dela mesma.
- Cliente com duas empresas acessa as duas, uma por vez (seletor), e cada documento pertence a uma empresa específica.
- Recurso de outra empresa → **404** (como se não existisse).
- **Toda rota nova de `/api/cliente` entra na varredura de isolamento.**
- O Fiscal só vê a **própria carteira**; outra carteira → 404.
- A equipe do GCF (Admin/Gestor) vê todas as empresas.

### Dados
- **Nenhum dado real de cliente** no código, testes, seed, prints, docs ou git. Só dados sintéticos.
- `amostras-das/` tem guias reais: nunca versionar, nunca copiar dela, mascarar CNPJ em qualquer saída.
- Não copiar `db/dados-iniciais` do zip do parceiro (pode ter dados reais). `referencia-layout/` fica fora do git.
- Nunca commitar: `.env`, `*.db`, `storage*`, `backups-*`, `pacote/`, prints, `.vscode/`, `referencia-layout/`.
- A automação **nunca grava na pasta de rede do escritório**. Não compartilhar chaves de API.

### Banco
- Migrations **só aditivas**.
- Sem `prisma migrate reset` / `db:reset` sem autorização explícita.
- Backup do `dev.db` antes de mudança arriscada.

### Ambiente
- Reiniciar só com `npm run dev:reiniciar` — **mas nunca enquanto um teste estiver rodando** (ele mata todos os node do projeto, inclusive o e2e; já aconteceu em 17/12 e o `prisma generate` deu EPERM).
- Nunca matar todos os `node.exe`. Encerrar só os processos que você abriu, pelo PID.
- Não procurar arquivos fora da pasta do projeto.
- Não rodar `npm audit fix --force`. Não atualizar Prisma nem npm.

### Não mexer
- PWA, manifest e `theme-color #0b1220`: só o Dev 1 mexe.
- O **texto** dos modelos de e-mail (`templates.ts`). Tipos de aviso novos: reusar os existentes.

### Qualidade
- Para cada correção: um teste que falhava antes e passa depois.
- Antes de dar por pronto: `npm run typecheck`, `npm test`, `npm run contraste`, e2e dos roteiros afetados; no fim de um lote, `npm run e2e` completo.
- Contraste AA nos dois temas. Celular: sem rolagem lateral, toques de 44 px, campos com letra de 16 px.
- Prints antes/depois em `e2e/prints-ui/<assunto>/antes|depois` (fora do git), em 1366 e 390 px.

---

## 4. Tecnologia e comandos

- Node, Express 5, TypeScript; Prisma 6.19.3 + SQLite; React 19, Vite, Tailwind 4, React Query; Vitest; Playwright.
- Dev: telas na 5173, API na 3000. e2e: porta 3100, banco próprio `prisma/e2e.db`, recriado a cada rodada.
- "Hoje" dos testes fixo em **10/12/2026** (D330, `e2e/relogio.cjs`).
- Comandos: `npm run dev`, `npm run dev:reiniciar`, `npm run typecheck`, `npm test`, `npm run contraste`, `npm run e2e` (~30 min), `npm run pacote`.
- Usuários de teste: os do seed. Senha e lista de acessos com o T.I.

---

## 5. Perfis

| Perfil | Pode | Não pode |
|---|---|---|
| Administrador | Cadastro e o que é técnico: empresas, grupos, catálogos, importar, usuários, acessos, configurações (D607). Em emergência, abre a janela da empresa pela ficha | Responder por carteira; o dia a dia não está no menu dele |
| Gestor (gestora) | Consultar o escritório todo, **só leitura** (D601) | Gravar qualquer coisa: cadastro, carteiras, senhas, rotinas, documentos, guias |
| Supervisor do fiscal (novo, 18/12) | O trabalho do Fiscal em todas as carteiras; configurar as rotinas das empresas; distribuir as empresas entre os fiscais (D533) e, com motivo, dividir um grupo entre eles (D612); ver a Gestão; adicionar usuário do perfil Fiscal (D602, D603) e cuidar do acesso dele: senha temporária, bloquear e desbloquear (D613) | Cadastrar empresas e grupos, importar, tipos de entrega (D533), criar outros perfis, configurações |
| Fiscal | Trabalhar as rotinas da própria carteira, tudo na janela da empresa (D546), que desde a D549 é a mesma para a equipe toda | Outra carteira (404), cadastros, configurações, importar (D522) e a Conferência (D529) |
| Cliente: Admin do grupo | Tudo do cliente em todas as empresas do grupo | Empresa fora do grupo |
| Cliente: Responsável | Tudo do cliente na empresa | — |
| Cliente: Financeiro | Guias, confirmar recebimento, informar pagamento | Documentos |
| Cliente: Administrativo | Ver e enviar documentos, rotinas, calendário | Guias e pagamentos |

Decisões do T.I. sobre a gestora (15/12): ela **não** tem Conferência e Análise de documentos como tela de trabalho — "não faz sentido a gestora ter isso". Painel saiu do menu dela (D335), mas os cartões da Gestão abrem o Painel só para consulta (D339).

Decisões do T.I. de 21/12/2026 (D522): divergências não fazem sentido e saíram do sistema; importar é só do Administrador e do Supervisor (desde a D533, só do Administrador); as empresas são divididas por igual entre os fiscais.

---

## 6. Documentos e guias

- **O que o fiscal envia** depende da tributação (D506 a D509), no cadastro "Tipos de entrega" (só o Administrador, D533). Lucro Real e Presumido: Guia ICMS, PIS, COFINS, IRPJ e CSLL (de 01/2027 em diante, CBS e IBS no lugar de PIS e COFINS, D538). Simples: Guia DAS, Recibo, Comprovante de declaração e Extrato. Parcelamento: SEFAZ, PGFN, Simplificado, Simples Nacional, ISS e RELP. Para o sistema, cada tipo continua sendo GUIA, RECIBO, RELATORIO, CALCULO ou OUTRO, e só GUIA tem pagamento.
- **O que o cliente envia** (tipos padrão): Extratos bancários, NF entrada XML, NF saída XML, NFS-e, Relatório de faturamento, Relatório de operações interestaduais, Comprovantes de pagamento, "Outro documento" (protegido).
- Documento do cliente → fila "Análise de documentos" do fiscal → aceitar ou pedir complemento (com motivo).
- Guias da automação → Conferência ("Guias para publicar"); importações não reconhecidas → "Documentos não identificados".
- Onde fica, para o cliente (T.I., 21/12/2026, D524): o que ele precisa **anexar** fica no **Início**, junto do resumo; **Documentos** é só para pagar guias e ver o que a equipe enviou. Com muitos pedidos, só um aviso; o calendário dele é só do mês, com janela no centro (D525).
- Nomes das situações **para o cliente** (D344, iguais em todas as telas dele): Pendente, Em análise, Aceito, Complemento pedido. A equipe mantém os nomes dela ("Recebido", "Complemento solicitado").
- **Parcelamento** (informado pelo T.I.): modalidades SEFAZ, PGFN, Simplificado, ISS, Simples Nacional e RELP. Uma rotina por modalidade; o cliente recebe a guia da parcela, o extrato e o termo (D411). Em aberto: acompanhar parcelas?

---

## 7. Visual

- Layout de referência: o **sistema de ponto do GCF** (pedido do T.I. de 21/12/2026, D523). Antes era o GCF Processos.
- Cores: fundo `#F5F6F8`, cartões brancos, menu em tinta `#0B1118`, azul de ação `#0077B6`; cor forte só para a situação.
- Fontes: Inter nos textos e DM Sans nos títulos e números. Tema claro (padrão) e escuro.
- Lista de empresas em cartões (`web/src/components/listaEmpresas.tsx`); grupo mostrado como **"G" + número**.
- Celular "como aplicativo" para gestora (D336–D338) e fiscal (D341–D343); contexto `web/src/lib/celularDaEquipe.ts`; relatório em `docs/CELULAR_GESTOR.md`.
- Gostos do T.I.: telas enxutas, sem informação repetida, sem "tudo branco"; calendário que **expande ao clicar** no dia (não lista); exclamação do calendário abre ao passar o mouse; indicadores com pouca informação.

---

## 8. Histórico recente (decisões e commits)

| Data | Decisões | O que | Commit |
|---|---|---|---|
| 14/12 | D295 | Barra do cliente sem "Enviar" duplicado | 97d52be |
| 14/12 | D296–D307 | Área do gestor simplificada | db63232 |
| 15/12 | D308–D318 | Layout GCF Processos + 8 ajustes (busca com sugestões, exclamação no hover, calendário expande, "G"+número, cores das competências, telefone da empresa, filtro por responsável, indicadores enxutos); migration `20261214100000_telefone_empresa_numero_grupo` | f1d739b |
| 15/12 | D319–D325 | Perfil da gestora só gestão | 5f385f6 |
| 15–16/12 | D326–D329 | Visual azul, fonte, lista de empresas | e6499b7 |
| 16/12 | D330 | Relógio fixo dos testes | 3c38d95 |
| 16/12 | D331 | Filtro "Não lidas pelo cliente" | a7aec78 |
| 16/12 | D332 | Tema claro azul clarinho | 1c43890 |
| 16/12 | D333–D335 | Login 2 colunas; dia do calendário em cartão; Painel fora do menu da gestora | 0225063, 1d65cc4, 1772e53 |
| 16–17/12 | D336–D338 | Gestora no celular | e6d75e1, 944f6a6, 88c481c, 9c12f55 |
| 17/12 | — | Auditoria de integração (99 achados, 9 críticos) | 3a11215 |
| 17/12 | D339 | Cartões da gestora abrem o Painel | 1928b6b |
| 17/12 | D340 | Análise de documentos redesenhada | — |
| 17/12 | D341–D343 | Fiscal no celular | — |
| 17/12 | D344 | "Meus envios" em 3 grupos + nomes iguais | 2394880 |
| 17/12 | — (WIP) | Caixa "Marcar" da Conferência 44 px | d914042 |
| 17/12 | D345–D350 (WIP) | Guia paga fica guardada | d90f19e |
| 17/12 | D353 (WIP) | Só o Admin mexe nas rotinas da empresa | 05e79a5 |
| 17/12 | — | Ponto de parada em CONTINUAR | ad8f6a5 |

Até a D358, todos os números já foram usados. Para assunto novo, ver as faixas em `docs/DIVISAO.md`. O último print está no `CLAUDE.md`.

---

## 9. Decisões do T.I. para os 9 críticos da auditoria

> Situação em 18/12/2026: todos já têm commit na `main` (D345 a D358). Onde abaixo estiver "WIP" ou "na fila", vale esta linha.

1. **Guia paga fica guardada (B-1, GN2, GN3)** — *em código, WIP*
   - Guia com pagamento informado não é substituída nem cancelada (409, botões desabilitados com o motivo).
   - Precisando cobrar a mais, publica-se uma guia nova **ao lado** (complementar).
   - Para informar pagamento, o comprovante é **obrigatório**. A baixa só acontece quando o fiscal confere o comprovante.
   - Cancelar a guia nova nunca reativa a antiga.
   - GN1: "Guia vence" fica no calendário do cliente até o pagamento ser informado.
   - E-21: "Vencimento próximo" só para guias recebidas e não pagas.
2. **Prazo do comprovante (complemento A)** — *na fila, D356*
   - **5 dias corridos após o vencimento**, numa constante única (`DIAS_PRAZO_COMPROVANTE` em `shared/guias.ts`, já existe).
   - Cliente vê "Envie o comprovante até DD/MM"; depois do prazo, "Comprovante atrasado" para cliente e fiscal; filtros/contadores do fiscal e da gestora (só consulta); lembrete perto do fim do prazo.
3. **Prazo do pedido de documento (A-9)** — *na fila, D351*: vale o prazo do pedido; sem prazo, a data da rotina; mesma regra em todas as telas e avisos.
4. **Só o Administrador mexe nas rotinas da empresa (DN2 + complemento B)** — *em código, D353; desde 18/12 o Supervisor também pode (D602)*: criar/remover/alterar rotinas, datas e "Aplicar nas rotinas abertas" só o Admin (gestor: 403 e controles escondidos). O T.I. é o administrador.
5. **Aceitar × pedir complemento ao mesmo tempo (A-1)** — *na fila, D352*: só a primeira vale; a segunda recebe 409 "Este documento já foi analisado por <nome>"; atualização condicional; clique duplo = uma linha na auditoria.
6. **Empresa e grupo (D-25)** — *na fila, D354*: no cadastro, campo "Grupo" com 3 opções — "Adicionar a um grupo existente" (G + número), "Criar novo grupo", "Empresa solitária". Ao pôr num grupo com usuários do cliente, confirmar "Estas pessoas passarão a ver esta empresa: <lista>". Regra no serviço (a importação futura vai usar). O T.I. vai **importar todas as empresas com o grupo e os tipos de documento de cada uma**.
7. **Números de atalho** — *na fila, D355*: contam todas as competências; o link abre o Painel com "Todas" (inclui o V2).
8. **Nomes de "concluída"** — *na fila, D357*: "Guia disponível", "Recebimento confirmado", "Pago".

**Depois dos críticos — D358:** tirar "Por tributação" da Análise de documentos (fica só a fila, sem abas; `?aba=tributacao` abre a fila sem erro). A visão vai para a Gestão da gestora, só consulta, bloco recolhido "Documentos por tributação", mesmos números. Motivo do T.I.: para o fiscal, a Análise serve para responder "qual documento eu analiso agora?".

---

## 10. Dúvidas em aberto (não decidir sozinho — perguntar ao T.I.)

- Aviso aberto pelo sino nunca mais pode ser confirmado (E-18): opção A "Li e estou ciente" na tela Notificações (sugerida) ou B.
- Construtora Lençóis (documentos pelo portal desligados) pode "Enviar outro documento"?
- O cliente recebe aviso quando o documento é aceito (A-8)?
- Ordem da análise: hoje "quem espera há mais tempo primeiro"; alternativa: por empresa.
- Parcelamento: acompanhar parcelas?
- Documentos da apuração (D408 a D412): publicar um documento sem a guia já passa a rotina para "Guia disponível"? PIS e COFINS em uma guia ou em duas?
- Linha do tempo da apuração: respondido em 23/12/2026. A primeira etapa inicia a apuração (D540), publicar não exige as etapas, e guia que o sistema não lê é concluída com justificativa pelo Supervisor ou Administrador (D541). Desde a D544 há uma linha do tempo só, a da empresa, e só o Supervisor e o Administrador desfazem.
- Tipos de entrega (D506 a D509): "Guia" e "Outro documento" ficam em todas as tributações, ou ISS, DIFAL e MEI terão tipos próprios? O aviso e o e-mail ao cliente devem dizer o tipo ("Guia DAS disponível")?
- Questionário curto de 10 perguntas foi entregue para a equipe fiscal; respostas pendentes.
- 43 achados médios e 47 baixos da auditoria: decidir quais entram antes da publicação.

---

## 11. Depois de tudo

- Nova tela Início do cliente (item 3, ramo `wip-cliente-10-12`).
- Preencher números reais dos grupos e telefones das empresas; importar todas as empresas.
- Publicar.
- App da área do cliente: ver `docs/DIVISAO.md`.
