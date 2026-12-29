# Para o parceiro: o que mudou e como continuar

Escrito em 28/12/2026 e atualizado em 29/12. Seu último envio foi em 22/12, com as decisões até a **D526**. Este arquivo conta o que entrou depois, da **D527 à D559**, e a **D607**. O texto completo de cada decisão está em [`DECISOES.md`](../DECISOES.md).

## Aviso para 29/12: evite mexer nestes arquivos

Amanhã, 29/12, o T.I. mexe na janela da empresa da equipe (abas Linha do tempo, Documentos, Pedir ao cliente e Rotina) e acaba com a página completa da rotina. Para não dar conflito, não mexa nestes arquivos nesse dia:

- **Em `web/src/components/`:** `janelaDaEmpresa.tsx`, `checklistEmpresas.tsx`, `dadosDaRotina.tsx`, `documentosDaApuracao.tsx`, `janelasDaRotina.tsx`, `entregas.tsx`, `guiasVencidas.tsx` e `pagamentos.tsx`.
- **Em `web/src/pages/interno/`:** `RotinaExecucao.tsx` (a página completa, que foi apagada na D549), `RotinaNaJanela.tsx`, `MinhaCarteira.tsx` e `documentos/SolicitacoesRotina.tsx`.
- **Também:** `web/src/App.tsx` (os endereços das telas) e `shared/checklistEmpresa.ts`.

O `documentosDaApuracao.tsx` e o `pagamentos.tsx` também aparecem nas telas do cliente. Se precisar mexer num deles amanhã, combine antes com o T.I.

## 1. Atualizar o seu computador

O banco mudou: são 4 migrations novas. Três só acrescentam colunas; a última só acrescenta nomes ao cadastro "Tipos de entrega". Nenhum pacote novo para instalar.

1. Feche o `npm run dev`. Aberto, ele trava o `prisma generate`.
2. Guarde uma cópia do `prisma/dev.db` numa pasta `backups-*` (ela não vai para o git).
3. Se tiver algo sem commit, faça o commit no seu ramo antes de continuar.
4. Rode, um de cada vez:

```powershell
git switch main
```

```powershell
git pull --rebase origin main
```

```powershell
npx prisma migrate deploy
```

```powershell
npx prisma generate
```

```powershell
npm run dev
```

Nunca use `prisma migrate reset` nem `npm run db:reset`: eles apagam o banco.

| Migration | O que acrescenta |
|---|---|
| `20261223150000_competencia_dos_tipos_de_entrega` | Os meses em que cada tipo de entrega vale (D537 e D538) |
| `20261223170000_etapa_com_justificativa` | A justificativa na etapa dos arquivos (D541) |
| `20261223190000_passo_dos_arquivos_conferido` | O que o sistema conferiu no passo dos arquivos (D544) |
| `20261229200000_nomes_das_guias` | Os tipos "Guia ISS (DAM)", "Guia DIFAL (DARE)" e "DAS-MEI", e o extrato e o termo do parcelamento nos bancos que não os tinham (D553) |

Depois de atualizar, o passo "Enviar arquivos do cliente para a plataforma" que já estava marcado volta a "a fazer", porque agora ele confere o CNPJ e o mês.

## 2. Divisão do trabalho

| Quem | Parte |
|---|---|
| T.I. | Telas da equipe, também no celular, e servidor |
| Você | Telas do cliente, também no celular, e aplicativo |

Esta é a divisão que vale. O [`DIVISAO.md`](DIVISAO.md) ainda fala em três pessoas.

- **Telas da equipe:** você também pode mexer quando precisar. Antes de começar, avise o T.I. qual tela é.
- **Rotas `/api/cliente`:** ficam no servidor, com o T.I. Precisou de um campo novo, peça. Se o formato de uma resposta mudar, ele avisa você.
- **Peças usadas pelos dois lados** (`shared/`, `web/src/components/ui.tsx`, `arquivos.tsx`, `pagamentos.tsx`, cores): combinem antes de mudar.
- **Banco:** uma pessoa por vez cria migration, e sempre só acrescentando.
- **Git:** tudo por ramo e pull request, um ramo por item. Quem juntar na `main` avisa o outro. Nunca envie direto para a `main`: o `CLAUDE.md` dizia o contrário e foi corrigido em 29/12.
- **E-mail:** o repositório é público. Use o e-mail anônimo nos commits e deixe marcada, no GitHub, a opção "Keep my email addresses private" (Settings → Emails). Ela também vale para o pull request juntado pelo site.

**Números livres para você:** decisões a partir da **D413**. O último roteiro e2e é o 101, e o último print, o 621.

## 3. O que mudou nas suas telas

Mexemos só no necessário. Vale abrir cada uma e conferir.

| Tela | O que mudou | Decisão |
|---|---|---|
| Documentos, rotina e aviso de guia vencida | Um botão só, "Enviar comprovante", no lugar de "Informar pagamento", "Anexar comprovante" e "Já paguei, enviar comprovante". Depois do envio, ele some; volta se a equipe recusar, com o motivo | D543 |
| Rotina e "Guias para pagar" | Os textos dizem "envie o comprovante", e não mais "informe o pagamento" | D543 |
| Início | A barra de andamento para em 50% enquanto nenhuma guia do mês foi publicada | D535 |
| Notificações e sino | Procuram novidade a cada 30 segundos, e na hora em que o portal volta a ficar à vista. Aviso comprido para em 3 linhas, com "Ler o texto completo". No celular, "Marcar como lida" fica em linha própria | D534 |
| Início, rotina e Meus envios | Texto e nome de arquivo compridos quebram dentro da tela do celular | D534 |
| Meus envios | Arquivo vazio (0 B) é avisado na escolha, com o nome dele | D539 |
| Todas | O aviso que aparece depois de uma ação (por exemplo, "enviado") também quebra nome comprido. É o `ui.tsx`, usado pelos dois lados | D546 |

**O que o cliente percebe sem a tela dele ter mudado:**

- o extrato, o recibo e a declaração prontos antes da guia saem junto com ela, com um aviso só (D542);
- guia já vencida não chega mais "publicada" sem ele conseguir ver (D527);
- de 01/2027 em diante, os nomes são "Guia CBS" e "Guia IBS", no lugar de PIS e COFINS (D538);
- o aviso no sino e em Notificações diz o tipo ("Guia DAS disponível", "Guia DAS e Extrato disponíveis"); o e-mail continua igual (D553);
- as guias de ISS, de DIFAL e do MEI têm nome próprio: "Guia ISS (DAM)", "Guia DIFAL (DARE)" e "DAS-MEI" (D553).

**Login e saída, que são dos dois lados (D551):** quem clicava em "Sair" com a tela ainda carregando podia cair no login do cliente, com o aviso "Sua sessão expirou". Agora o aviso só aparece quando havia uma sessão aberta. A correção está em `web/src/lib/api.ts` e `web/src/auth/AuthContext.tsx`. Se você mexe nesses dois arquivos, avise antes.

**Rotas `/api/cliente`:** nenhum campo saiu nem mudou de nome desde o seu último envio.

## 4. Decisões, da D527 à D559, e a D607

| Decisão | Resumo |
|---|---|
| D527 | Guia com vencimento que já passou não é publicada |
| D528 | O Supervisor e o Administrador publicam a vencida com justificativa; o cliente não é avisado, porque não a vê |
| D529 | A Conferência saiu do Fiscal: fica com o Supervisor e o Administrador |
| D530 | A Análise de documentos vem agrupada por empresa |
| D531 | `npm run dev:rede` abre o portal para testar no celular, só na rede do escritório |
| D532 | "Pedir ao cliente" é uma aba da janela da empresa |
| D533 | O Supervisor distribui as empresas entre os fiscais; importar e tipos de entrega ficam só com o Administrador |
| D534 | Avisos se atualizam sozinhos, e texto comprido cabe no celular |
| D535 | Barra do cliente para em 50% até a primeira guia sair |
| D536 | Fora de produção, o servidor só atende o próprio computador; para o celular, use o da D531 |
| D537 | Cada tipo de entrega pode ter a primeira e a última competência |
| D538 | PIS e COFINS até 12/2026; CBS e IBS a partir de 01/2027 |
| D539 | Arquivo vazio é avisado na hora de anexar |
| D540 | Marcar o primeiro passo inicia a apuração; o botão "Iniciar apuração" saiu |
| D541 | Quando o sistema não lê o arquivo, o Supervisor e o Administrador concluem com justificativa. Arquivo de outra empresa ou de outro mês nunca passa |
| D542 | Saiu "Guardar para publicar depois": o que chega antes da guia fica guardado e sai junto com ela |
| D543 | Cliente: um botão só, "Enviar comprovante" |
| D544 | Uma linha do tempo só, a da empresa. Desfazer é só do Supervisor e do Administrador, só o último passo, com motivo |
| D545 | Voltar a situação da rotina e mudar as datas: só o Supervisor e o Administrador |
| D546 | O Fiscal faz tudo na janela da empresa, em quatro abas: Linha do tempo, Documentos, Pedir ao cliente e Rotina |
| D547 | Pedido obrigatório em aberto pede justificativa para marcar o passo, uma vez por pedido |
| D548 | Pagamento, para a equipe: só "Dar baixa" e "Recusar" |
| D549 | Uma janela só para a rotina, para a equipe toda; a página completa acabou. O endereço `/interno/rotinas/:id` continua, e abre a janela por cima da tela de trás |
| D550 | Empresas e grupos sempre na ordem do número (2 antes de 10, G2 antes de G10) para quem vê todas as empresas. A regra é uma só, em `shared/ordem.ts`: use-a em lista nova. O Fiscal e as telas do cliente não mudam |
| D551 | "Sair" com a tela carregando não mostra mais "Sua sessão expirou". Login: parte comum |
| D552 | "Pedir documento" vira "Pedir ao cliente" em todas as telas da equipe |
| D553 | "Guia ISS (DAM)", "Guia DIFAL (DARE)" e "DAS-MEI"; o aviso do portal diz o tipo, e o e-mail não muda |
| D554 | A equipe lê "Faltam N obrigatórios (e N opcionais)" |
| D555 | As etapas seguem o tipo da rotina: ISS sem "Verificar DIFAL"; Parcelamento só com o envio dos arquivos |
| D556 | Empresa sem fiscal: o que o cliente envia avisa o Supervisor, só no sino |
| D557 | Justificativas prontas em toda janela da equipe que pede motivo; "Outro motivo" abre o texto. Janela nova usa o `CampoMotivo` e as frases de `shared/motivos.ts`. O cliente continua lendo só o texto escolhido |
| D558 | Janela da empresa: um botão só para publicar em cada rotina; a revisão abre por dentro dele. Só a parte da equipe |
| D559 | Aba Documentos da janela da empresa: "X de Y publicados". Só a parte da equipe |
| D607 | O menu do Administrador só tem o cadastro e o que é técnico; ele entra por Empresas. Em emergência, abre a janela do mês pela ficha da empresa. Nenhuma tela do cliente mudou |

A linha do tempo da empresa, que você fez, é a base da D544. As etapas de dentro da rotina continuam no banco e andam sozinhas.

## 5. Área do cliente até o lançamento, em 08/01/2027

**Lista de detalhes visuais do dia 07:** até hoje ela tem 6 itens, e todos são de telas da equipe. Nenhum é da área do cliente. Achou um detalhe nas suas telas? Acrescente à lista, no [`CONTINUAR.md`](CONTINUAR.md), para ele entrar no dia 07.

**O que é da sua parte e está em aberto:**

1. **Roteiro e2e 64, cenário "a mesma rotina tem o mesmo nome no selo da equipe e no passo do cliente":** falha na `main`, porque ainda espera a tela do cliente de antes da D520 (guia vencida). Precisa acompanhar a tela de hoje.
2. **04/01, tela do cliente.** No mesmo dia entram os avisos por e-mail e WhatsApp.
3. **05/01, portal no ar.** O aplicativo instalável (manifest, ícones e tela sem internet) é seu e, pelo que está anotado, ainda não começou. O aviso no celular com o portal fechado depende dele e do https.

**O que vem da equipe e vai encostar nas suas telas.** A parte da equipe do item 15 está pronta; o resto não começou. O T.I. combina com você antes:

| Item | O que mudaria para o cliente |
|---|---|
| 15 | O aviso do Início junta obrigatórios e opcionais ("Você tem 3 documentos para enviar"). Passaria a dizer "Você tem 2 documentos para enviar (e 1 opcional)". A função pronta é `textoFaltamPedidos`, em `shared/etapaCliente.ts` |
| 14 | Um pedido só quando duas rotinas pedem o mesmo documento |
| Duas datas | O cliente vê só "Vence em", com a data que está na guia |

## 6. Antes de cada envio

- `npm run typecheck`, `npm test` (pelo PowerShell), `npm run contraste` e os roteiros e2e das telas que mudaram.
- Rota nova em `/api/cliente` entra na varredura de `server/tests/isolamento.empresas.test.ts`.
- Nada de dado real, senha, `.env`, banco, backup ou print no git.
