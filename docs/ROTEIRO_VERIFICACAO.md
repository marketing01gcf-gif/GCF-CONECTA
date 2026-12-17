# Roteiro de verificação — GCF Conecta

Checklist para a **equipe fiscal** conferir o portal antes do piloto, **no celular e no computador**.
Use o ambiente de **teste** (dados fictícios do seed). Senha de todos os usuários de teste: `Gcf@2026Teste`.

**Como preencher:** em cada passo, marque **OK** ou **Problema** na coluna do aparelho. Em "Observação", anote
o que aconteceu (tela, mensagem, horário) e, se puder, tire um print. Um passo com "Problema" não impede os
seguintes: siga até o fim do perfil.

- Endereço do cliente: `https://<endereço-de-teste>/login`
- Endereço da equipe: `https://<endereço-de-teste>/equipe/login`
- Celular: use o navegador do aparelho (Chrome ou Safari), na vertical.
- Ao terminar cada perfil, toque em **Sair**.

Legenda: ☐ OK · ☐ Problema — risque o que **não** se aplica.

---

## 1. Cliente — Responsável (`responsavel@alfa.local`)

| # | Passo | Resultado esperado | Celular | Computador | Observação |
|---|---|---|---|---|---|
| 1.1 | Abrir `/login` e entrar | Abre o painel da **Empresa Alfa**. Se houver notificações não lidas, abre a janela "Você tem N notificações não lidas" (até 5, só da Alfa). Ela **não fecha**: não tem X, e Esc e clique fora não fazem nada; também não tem "Marcar como lidas". Tocar numa notificação abre uma **janela por cima** com o título, a data e o **texto completo**, sem trocar de tela. Embaixo fica **"Li e estou ciente"**: tocar marca como lida, grava a confirmação de leitura e volta para a lista com a próxima. Se o aviso tiver link, depois de confirmar aparecem **"Ir para …"** (opcional) e "Voltar à lista". Confirmadas todas, a janela some. **Sair** fica na janela da lista | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 1.2 | Ver o painel | Cabeçalho com razão social, CNPJ e **regime**; cartões por etapa (Enviar documentos, Escritório trabalhando, Guia disponível, Concluídas, Atrasadas); cada rotina mostra a etapa e o **próximo passo**. Não aparece "Aguardando cliente" nem outro status interno; nada cortado na tela | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 1.2a | Abrir uma rotina que ainda espera documento e tocar em **Enviar agora** | "Etapa 1 de 4 — **Enviar documentos**", o que falta ("Faltam N documentos: …") e o botão **Enviar agora**; sem linha do tempo vazia. O botão abre **Documentos na aba Pedidos, na competência da rotina** (mesmo que seja uma competência anterior). No Início, trocar a competência e tocar em "Enviar agora" também abre naquela competência | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 1.2b | Ver o cartão **Próximos prazos (30 dias)** | Só o que o escritório pediu (ex.: "Notas de compra de mercadorias (novembro)", com o prazo) e guias publicadas com o vencimento. **Não** aparecem prazos automáticos como "Enviar documentos — Simples Nacional" ou "Vencimento — DIFAL" | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 1.3 | Abrir uma guia disponibilizada (Ver ou Baixar) | O PDF abre ou baixa; a guia mostra vencimento e valor. **Antes** de abrir não há botão de confirmar; **depois** de abrir aparece **Confirmar recebimento**. Confirmar mostra "Recebimento confirmado por (seu nome) · (data)" | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 1.4 | Informar o pagamento de uma guia e anexar um comprovante (PDF ou foto) | Mensagem de sucesso; a guia passa a "Pagamento informado" | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 1.5 | **Documentos** (menu ou barra) | Três **abas**, uma por vez: **Pedidos (N)** (abre nela: o que falta enviar, com o prazo), **Meus envios (N)** (situação Em análise / Aceito / Recusado, e "Enviar outro documento") e **Guias do escritório** (no celular, só "Guias"; com "(N novos)" quando há documento novo). Trocar de aba ou de competência mantém a outra escolha. O botão **Enviar documento** fica no topo: no celular, na largura toda, entre a competência e as abas; no computador, ao lado da competência. Enviar um documento pedido: a barra chega a 100% e ele passa para "Meus envios" | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 1.5a | Em **Documentos**, tocar em **Enviar documento** na competência mais recente; depois escolher 09/2026 no seletor e tocar de novo | Com pedido pendente, a tela vai até o **primeiro pedido**, que fica contornado por alguns segundos, com "Selecionar arquivos" à vista. Em 09/2026, sem pedido pendente, abre a janela **Enviar outro documento** com "Competência 09/2026" | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 1.5b | Entrar como `cliente4@cliente.local` (Construtora Lençóis, que não recebe pedidos pelo portal) e abrir **Documentos** | **Não** aparece o botão "Enviar documento"; as três abas continuam | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 1.6 | Tentar enviar um arquivo vazio ou um arquivo que não é PDF/imagem | Mensagem clara em português (sem código técnico); nada é enviado | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 1.7 | Calendário | Mostra os pedidos do escritório com prazo e as guias da Alfa (sem os prazos automáticos das rotinas). Os eventos já concluídos **não aparecem** (antes ficavam riscados). No celular, trocar de mês com as setas não cria rolagem lateral, nem enquanto aparece "carregando..." | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 1.7c | No **Calendário** (visão "Mês"), clicar num dia com eventos (no celular, tocar; no teclado, Tab até o dia e Enter); depois clicar fora, usar **Fechar** (X) ou Esc | Abre um cartão preso ao dia (no celular, uma folha que sobe de baixo) com **todos** os eventos, agrupados por tipo, com o nome inteiro e as mesmas cores; tocar num evento abre a rotina; a tela não rola para o lado. O clique fora, o X e Esc fecham, sem erro. O mesmo vale no calendário da equipe | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 1.7a | **Só no celular:** barra embaixo | **Início · Documentos · Calendário · Menu**, quatro itens da mesma largura, sem "Enviar" (agora é o botão de Documentos) e sem "Guias". O item da tela atual fica destacado: "Documentos" em qualquer aba, "Calendário" no calendário. **Menu** abre de baixo para cima só o que não está na barra: Meu perfil, Solicitar acesso, Tema e Sair (e Minhas empresas, para quem tem mais de uma). Em Meu perfil, o "Menu" fica destacado. Nada da página fica escondido atrás da barra | ☐ OK ☐ Problema | — | |
| 1.7d | Endereços antigos: abrir `/empresas/<id da Alfa>/documentos#guias-escritorio` e `/empresas/<id da Alfa>/documentos?competencia=2026-10#pedidos-escritorio`. **No computador:** ver o menu lateral e abrir o sino | Cada endereço abre a **aba certa** (Guias; Pedidos em 10/2026), e o endereço passa a ter `?aba=`. O menu lateral mostra **Início, Documentos e Calendário**, e "Solicitar acesso" fica embaixo, junto de Meu perfil e Sair. Na rotina, "Início" fica marcado. Com Notificações aberta, o sino fica destacado. Com uma empresa só, o seletor do cabeçalho mostra só o nome e o CNPJ, sem seta | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 1.7b | Trocar o tema (computador: ícone de sol/lua no topo; celular: **Menu** → Tema) | Num navegador que nunca escolheu, o portal abre no **claro**. Claro, Escuro e Automático; a tela muda na hora, tudo legível (inclusive a logo); ao recarregar, a escolha continua | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 1.8 | Notificações (sino) | Lista abre; marcar como lida funciona | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 1.9 | Tentar abrir `/interno` pelo endereço | Não entra na área da equipe | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 1.10 | Sair | Volta para a tela de login | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |

## 2. Cliente — Financeiro (`financeiro@alfa.local`)

| # | Passo | Resultado esperado | Celular | Computador | Observação |
|---|---|---|---|---|---|
| 2.1 | Entrar por `/login` | Vê as empresas **Alfa e Beta** | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 2.2 | Abrir uma guia e baixar o PDF | Funciona | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 2.3 | Informar o pagamento com comprovante | Funciona; a guia muda de situação | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 2.4 | **Documentos** (menu ou barra) | Mostra **só** "Guias e documentos do escritório", sem a faixa de abas e sem o botão "Enviar documento". Um link de Pedidos repassado por outra pessoa também abre nas guias | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 2.5 | Sair | Volta para o login | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |

## 3. Cliente — Administrativo (`administrativo@alfa.local`)

| # | Passo | Resultado esperado | Celular | Computador | Observação |
|---|---|---|---|---|---|
| 3.1 | Entrar por `/login` | Abre a Empresa Alfa | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 3.2 | **Documentos** → aba **Pedidos** → enviar um documento pedido | Funciona. As abas são só **Pedidos** e **Meus envios** (sem Guias) | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 3.3 | Procurar guias para pagar | **Não** aparecem guias nem botão de informar pagamento | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 3.4 | Sair | Volta para o login | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |

## 4. Equipe — Fiscal (`fiscal1@gcf.local`, Ana)

| # | Passo | Resultado esperado | Celular | Computador | Observação |
|---|---|---|---|---|---|
| 4.1 | Entrar por `/equipe/login` | Abre **"Minhas atividades"** (sem subtítulo), só com a carteira da Ana; o cabeçalho mostra **"Ana · Fiscal"**. No topo, a faixa **Atrasadas · Vencem hoje · Vencem nos próximos 3 dias** (ou "Nada vencendo nos próximos dias"); tocar num número filtra a lista, agrupada por empresa. A lista não tem mais o título "Atrasadas, vencendo hoje e nos próximos 3 dias (N)"; "Abrir todas" fica no topo dela | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.1a | Em "Minhas atividades", abrir uma gaveta (ex.: **"Divergências abertas (N) ▸"**) e tocar no botão de um item (ex.: **Resolver**, **Conferir**, **Abrir rotina**) | As gavetas começam **fechadas**. A gaveta abre e mostra os itens e o link "Ver todas em …"; tocar de novo fecha. O botão do item abre a tela certa, já no item | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.1c | Ainda em "Minhas atividades": tocar numa gaveta com "(0)"; no computador, usar Tab até uma gaveta e apertar Enter e depois Espaço; abrir uma gaveta e recarregar a página | A gaveta com "(0)" não abre. No teclado, o foco aparece na gaveta, o Enter abre e o Espaço fecha. Depois de recarregar, a gaveta que estava aberta continua aberta | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.1d | Entrar com notificações não lidas (ex.: "N divergências críticas novas"); depois abrir uma empresa na lista de Minhas atividades; trocar para o tema claro | Na janela, cada aviso aparece em **cartões agrupados por empresa** ("474 · Empresa…"), um por rotina, com: "ISS · 10/2026" em destaque, o selo do tipo, uma frase curta, a data em linha própria ("Entrega recomendada: …") e "Abrir rotina". A lista rola e o rodapé (Fechar / Marcar como lidas) fica fixo; "Ver todas" mostra os cartões do mesmo jeito. As rotinas da empresa aberta têm fundo azul-acinzentado mais escuro e uma barra azul à esquerda. No tema claro (D294), o fundo da página é azul bem claro; cartões, tabelas e o topo são brancos, com borda azul clara e sombra suave; o menu lateral é azul claro, com o item ativo um tom acima e em azul; a linha da empresa tem fundo azul bem claro e as rotinas abertas, um tom acima; os contadores e os cartões de resumo têm uma faixa fina no topo, na cor do ícone | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.1b | Ver o menu | Seções **Dia a dia** (Minhas atividades, Painel de apuração, Conferência, Análise de documentos, Divergências, Calendário), **Cadastros** (Empresas) e **Importar**. **Não** aparecem Usuários, Acessos de clientes nem Administração | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.2 | **Painel de apuração** → tocar num cartão (ex.: "Docs pendentes"); depois abrir **Filtros** e marcar "Sem movimento há 3+ meses" | O painel de filtros começa **escondido** e abre pelo botão "Filtros", que mostra quantos filtros estão em uso; ao recarregar, ele continua aberto ou fechado como você deixou. Os filtros aparecem em "Filtros em uso", cada um com ✕. Não há mais o filtro "Status" nem as caixas "Aguardando cliente", "Novos arquivos" e "Pronto para envio", que repetiam os cartões. A lista muda; Uma linha por empresa com o resumo (ex.: "2 rotinas · 1 pendente do cliente · vence 10/12"), que abre as rotinas; cada rotina com **um** status (o resto em "Detalhes"); **sem** a coluna "Responsável" | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.2a | Na rotina da Alfa (DAS 11/2026) → **Pedir documento** com um prazo | O pedido mostra "Prazo para o cliente: dd/mm"; o cliente vê o pedido na Central e em "Próximos prazos". Prazo no passado não é aceito | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.2b | **Só no celular:** barra embaixo | Hoje · Carteira · **Importar** (no meio) · Notificações · Menu | ☐ OK ☐ Problema | — | |
| 4.2c | **Painel de apuração**: olhar a linha de uma empresa, no tema claro e no escuro | A empresa mais urgente vem primeiro. Cada linha tem o número, o nome em negrito e, embaixo, o CNPJ · regime; a situação em etiquetas com ícone e número ("2 atrasadas", "1 divergência"); e o próximo vencimento com "hoje", "em 2 dias" ou "há 3 dias". A seta, ou um toque na linha, abre as rotinas. O mesmo vale em Minhas atividades | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.2d | **Divergências**: olhar a lista, clicar numa linha e clicar de novo; depois clicar em **Resolver** de outra linha | Cada divergência aparece numa linha resumida: gravidade, empresa, rotina e competência, título (ex.: "Entrega atrasada") e Resolver. Clicar na linha mostra a descrição e os detalhes, e a seta muda; clicar de novo recolhe. O **Resolver** abre a janela de resolver sem abrir a linha. No celular, o mesmo dentro do cartão | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.2e | **Calendário**: passar o mouse (ou tocar, ou Tab) no **⚠** de um vencimento | Aparece o motivo: fim de semana ou feriado. No celular, abra o dia primeiro: o ⚠ de cada evento explica. A caixa "Só pendentes" não existe mais, e os eventos já concluídos não aparecem | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.2f | **Painel de apuração** → **Filtros** → **Tributação** → "Simples Nacional". Depois **Análise de documentos** → aba **Por tributação** | No Painel, o filtro se chama **"Tributação"** ("Todas as tributações"), e em "Filtros em uso" aparece "Tributação: Simples Nacional" com ✕. Na aba "Por tributação" aparecem **só as empresas da carteira da Ana**: a Gama (do Bruno) não entra em nenhuma contagem. Em Empresas, escolher "Lucro Real" em Filtros → Tributação mostra "Nenhuma empresa com estes filtros" (a Ana não tem empresa no Lucro Real) | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.2g | **Painel de apuração** → **Filtros** → marcar **"Não lidas pelo cliente (N)"**; recarregar a página; abrir uma rotina da lista | Ficam só as rotinas da sua carteira com aviso sem "Li e estou ciente" ou com guia publicada que o cliente ainda não abriu ou não confirmou. O número da caixa é o total de rotinas da lista. O filtro continua depois de recarregar e sai no ✕. Na rotina, "Avisos ao cliente" mostra "Ainda não lido pelo cliente" ou a guia está sem "Recebimento confirmado" | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.3 | Abrir uma rotina da Alfa e mudar o status | Status muda e aparece no histórico | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.3a | Na rotina da Alfa, **Pedir documento**. Olhar o bloco **"Avisos ao cliente"** e a linha do pedido. Depois, entrar como `responsavel@alfa.local`, abrir o aviso, tocar em "Li e estou ciente" e voltar à rotina como Ana | Antes da confirmação, o bloco e o pedido mostram **"Ainda não lido pelo cliente"**. Depois, mostram **"Lido pelo cliente: <nome> · <data e hora>"**. Uma rotina de outra carteira continua sem abrir para a Ana | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.4 | Na rotina, marcar "sem movimento" com motivo e depois desmarcar | Os dois ficam registrados com o motivo | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.5 | **Conferência** → aba **Guias para publicar**: abrir uma guia "Aguardando conferência" | PDF ao lado dos dados; CNPJ mascarado | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.6 | Na mesma lista, procurar guias da carteira do Bruno (as guias de demonstração são dele) | **Não aparecem**: a Ana só vê as guias da carteira dela, e não existe mais o selo "Fora da sua carteira" | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.7 | Procurar uma empresa do Bruno (ex.: Gama) em Empresas, no Painel e no Calendário. Depois, abrir uma rotina dela pelo endereço (peça o link ao Gestor) | A Gama não aparece em nenhuma lista. No **Painel** e no **Calendário** não existem os filtros "Todos os responsáveis"/"Responsável" nem "Minha carteira". A rotina aberta pelo endereço mostra "Rotina não encontrada." | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.7a | Ver o grupo **G12** (Grupo Exemplo Participações) em Empresas; depois digitar "Gama" na busca | O grupo mostra só as 2 empresas da Ana (Alfa e Beta), e o nome aparece ao passar o mouse. A busca diz "Nenhuma sugestão": a Gama é da carteira do Bruno | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.8 | Tentar abrir Configurações, Saúde do sistema (`/saude`), Usuários (`/interno/usuarios`) ou Acessos de clientes (`/interno/vinculos`) | Não aparecem no menu; pelo endereço, Usuários e Acessos de clientes voltam para "Minhas atividades" e as outras mostram que não há permissão. Em **Importar** só existe a aba **Documentos** | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.8a | Abrir a ficha de uma empresa da carteira → aba de usuários | Vê quem acessa a empresa, **sem** botões de aprovar, revogar ou redefinir senha | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.9 | Sair | Volta para o login da equipe | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |

## 5. Equipe — Gestor (`gestor@gcf.local`)

| # | Passo | Resultado esperado | Celular | Computador | Observação |
|---|---|---|---|---|---|
| 5.1 | Entrar por `/equipe/login` | Abre a **Gestão do escritório** (todo o escritório); o cabeçalho mostra **"Gabriela · Gestor(a)"**; no topo, a faixa de vencimento do escritório todo. **Celular:** barra embaixo com Gestão · Empresas · Calendário · Indicadores · Menu; as notificações ficam no sino do topo | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.2 | Na Gestão do escritório, ver os indicadores do topo e tocar em **Atrasadas**; depois em **Divergências críticas** e **Para conferir** | São **6 indicadores**. "Atrasadas" filtra a lista logo abaixo (o endereço ganha `?faixa=ATRASADAS`). "Divergências críticas" e "Para conferir" mostram só a quantidade: tocar não abre nada | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.2b | Em **Ver mais**, abrir "Reconciliação da competência", **Carteiras dos fiscais** e "Empresas sem movimento há 3+ meses"; recarregar a página | Começam **fechadas**; carregam em até 2 segundos; o que ficou aberto continua aberto ao recarregar; tocar no nome de um fiscal abre o Painel de apuração com a carteira dele | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.2a | Ver o menu | Nesta ordem: Gestão do escritório, Empresas, Calendário, Indicadores e, em **Administração**, Usuários, Acessos de clientes e Auditoria. **Não** aparecem Painel de apuração, Conferência, Análise de documentos, Divergências, Importar, Rotinas, Tipos de documento, Competências nem "Em breve". **Celular:** a folha do "Menu" não repete o que está na barra de baixo | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.2c | Abrir pelo endereço uma tela que saiu: `/interno/conferencia`, `/interno/documentos`, `/interno/divergencias` ou `/interno/importar` | Aparece **"Você não tem acesso a esta tela"**, com o botão **Ir para a Gestão**, que volta para a Gestão do escritório | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.2d | Na Gestão, escolher um **Responsável**, tocar em **Atrasadas** e em **Abrir todas no Painel**; no Painel, abrir uma rotina | O Painel abre com os mesmos filtros, e "Gestão do escritório" continua marcada no menu. Na rotina, um aviso diz **"Para consulta"** e quem trabalha na rotina. Não há botão de publicar, pedir documento, mudar a etapa nem resolver divergência. **Responsável** continua editável, e a lista de nomes não tem o Gestor | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.2e | Gestão → **Abrir todas no Painel** → **Mais filtros** → marcar **"Não lidas pelo cliente (N)"** | O mesmo filtro do 4.2g, com as rotinas do escritório todo. Não há caixa para selecionar rotinas nem botão de publicar | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.3 | **Empresas** → ver as colunas Empresa, **Situação**, Responsável e **Próximo vencimento** → tocar na **seta** da linha → abrir uma ficha pelo nome | A lista é igual à do Painel e à da Gestão. A seta mostra nome fantasia, **inscrição estadual e municipal** ("—" quando vazias), local, usuários e as rotinas em aberto; tocar de novo fecha. No celular, cada empresa é um cartão, sem rolagem para o lado. No topo da ficha: CNPJ, regime, inscrição estadual, inscrição municipal, município/UF e responsável fiscal; **Editar** → mudar a IE ou a IM → salva com mensagem de sucesso | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.3a | **Empresas** com **Agrupar por grupo** (já vem ligado) | Empresas do mesmo grupo juntas, sob o número do grupo ("G12"; o nome aparece ao passar o mouse) e a quantidade; "Sem grupo" no fim; dentro de cada grupo, a empresa mais urgente vem primeiro; a busca continua funcionando; desligar mostra a lista toda, com a mais urgente no topo. Em "Mais filtros" → "Ordenar por", dá para escolher a ordem por nome | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.3c | **Empresas** → o **número** ao lado do nome; buscar **474**; em **Grupo** (ao lado da busca), escolher "G54" (Grupo Saúde Integrada) e depois "Sem grupo" | A Alfa tem o número 474 (os MEI aparecem com "—"); a busca por 474 traz a Alfa em primeiro; o filtro mostra só as empresas do grupo escolhido ou só as sem grupo | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.3g | **Empresas** → **Tributação** → "Lucro Presumido". Copiar o endereço do navegador e abrir numa aba nova | Busca, Grupo, Tributação e "Agrupar por grupo" ficam à mostra; Situação fica em **"Mais filtros"**, que mostra quantos de dentro dele estão em uso. A lista mostra só o Lucro Presumido, e "Filtros em uso" mostra "Tributação: Lucro Presumido" com ✕. O endereço tem `?regime=LUCRO_PRESUMIDO`, e a aba nova abre **já filtrada**. O ✕ tira o filtro | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.3f | Olhar as telas principais nos dois temas (Gestão, Painel, Empresas) e uma lista longa | Tudo em azul, sem bloco de cor forte: menu marinho e indicadores em cartão neutro com uma faixa fina no topo. **No claro:** página azul bem clarinha, barra do topo e blocos um tom mais claros, e brancos só os indicadores, as linhas das listas e os campos; a linha fica levemente azulada com o mouse em cima. **No escuro:** fundo marinho, sem nenhuma mudança. Títulos e cartões com cantos e sombras suaves; tabelas com divisória fina, sem listras, e, nas listas longas, o cabeçalho continua à vista ao rolar a lista; ao carregar aparece um esqueleto (não o texto "Carregando..."); lista vazia diz o que fazer ("Nada por aqui — …") | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.3e | Abrir a ficha da **Farmácia São Francisco** → **Editar** → desmarcar "Pedir documentos ao cliente pelo portal" | Aparece a pergunta "A mudança vale para as próximas competências. E nas rotinas desta empresa que ainda não foram concluídas?", e o **Salvar** só libera depois de responder. Com "Aplicar também nelas", salva e a ficha mostra o selo "Documentos fora do portal". Entrando como `cliente5@cliente.local`, o cliente não vê "Enviar documentos" nem pedidos pendentes | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.3d | **Nova empresa** com o "Número da empresa" 474; depois trocar para um número livre | Com 474: "O número 474 já é da empresa Empresa Alfa Comércio Ltda."; com um número livre, salva e ele aparece na lista, numa etiqueta ao lado do nome, como no **Painel** | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.3i | Na busca de **Empresas**, digitar "empresa al", descer com a seta e apertar Enter; depois digitar **G54** e escolher o grupo | As sugestões aparecem enquanto você digita; a escolhida preenche a busca. O grupo vira o filtro "Grupo" | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.3j | **Empresas** → **Responsável** → "Ana Fiscal (N empresas)"; recarregar a página. Repetir na **Gestão** e, em "Carteiras dos fiscais", tocar no nome dela | A lista mostra as N empresas dela, e o filtro continua ao recarregar. Na Gestão, os números passam a ser só dela, e o nome abre o Painel com o mesmo filtro | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.3k | **Empresas → Grupos** → abrir um grupo → **Editar** → trocar o número por um que já é de outro grupo | Recusa com a explicação. Com um número livre, salva, e o grupo aparece com ele nas listas | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.3l | Ficha de uma empresa → **Editar** → **Telefone**: digitar um número sem DDD e depois um completo | O incompleto mostra o erro no campo. O completo ganha a máscara, salva e, no celular, tocar nele liga | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.3n | **Indicadores**: trocar a medida do gráfico de evolução; abrir "Ver mais" | 4 números e 2 gráficos à vista. A medida escolhida vai para o endereço; o resto abre em "Ver mais" | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.4 | **Empresas → Importar planilha** | Abre só a importação de empresas, sem as abas Documentos, Demandas e Sem movimento | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.5 | Ficha de uma empresa → **Rotinas** → **Editar** uma rotina | Dá para ajustar a rotina e os documentos desta empresa e trocar o responsável | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.6 | Acessos de clientes → ver os pedidos pendentes | Vê os pedidos; **não** aparece o botão de aprovar (aprovar é só do Administrador) | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.6a | **Usuários** → **Redefinir senha** de um Fiscal (ou, em Acessos de clientes, de um cliente) → **Gerar senha temporária** | A senha aparece **uma vez**, com **Copiar**; entrando com ela, a pessoa é obrigada a criar uma senha nova. Nas linhas de Administrador, de outro Gestor e na sua própria **não** aparece o botão | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.7 | Tentar abrir Configurações ou Saúde do sistema (`/saude`); em Usuários, procurar "Novo usuário interno" | Configurações e Saúde não aparecem no menu (pelo endereço, sem permissão); Usuários abre sem o botão de criar | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.7a | **No celular** (de pé, de 360 a 414 px, e deitado): percorrer Gestão, Empresas, Grupos, Calendário, Indicadores, Usuários, Acessos de clientes, Auditoria, Meu perfil e a ficha de uma empresa | Em todas: topo fixo com o título da tela (e só a seta de voltar, nas fichas), o sino e as iniciais "GG", que abrem o Meu perfil; a barra de baixo sempre à mostra; nada rola para o lado; tocar num campo não aproxima a página. Ao abrir, aparece o desenho da tela (esqueleto), e nada pula quando os dados chegam. Deitado, o topo e a barra ficam mais finos. No "Menu", o tema vem antes do "Sair" | ☐ OK ☐ Problema | não se aplica | |
| 5.7b | **No celular**, no Painel (Gestão → Abrir todas no Painel) → **Filtros** → escolher um Responsável → fechar no X; abrir de novo → escolher → **Aplicar**; tocar na etiqueta | A folha sobe de baixo, com o nome de cada campo em cima. Fechar sem aplicar desiste da escolha, e "Limpar" volta a folha ao padrão. Com "Aplicar", o botão vira "Filtros (1)", aparece a etiqueta "Responsável: …" e o endereço ganha o filtro. Tocar na etiqueta tira o filtro. O mesmo em Gestão, Empresas, Calendário, Indicadores e Auditoria: o que no computador fica em "Mais filtros" está dentro da folha | ☐ OK ☐ Problema | não se aplica | |
| 5.7c | **No celular**, Grupos → tocar num cartão fora do nome; na ficha do grupo, tocar no cartão de uma empresa; na ficha da empresa, trocar a **Seção** | Cada grupo é um cartão "G12 · nome", com uma seta à direita, e um toque em qualquer ponto dele abre a ficha do grupo; o mesmo com as empresas da ficha do grupo. Na ficha da empresa, as abas são o campo "Seção". Em Usuários e Acessos de clientes, as abas são botões que dividem a largura. Linhas sem informação ("—") não aparecem nos cartões | ☐ OK ☐ Problema | não se aplica | |
| 5.7d | **No celular**, Empresas → **Selecionar** → marcar duas → rolar a lista → **Cancelar** | As caixas só aparecem depois de "Selecionar". A barra "2 empresa(s) selecionada(s)", com "Redistribuir responsável", acompanha a rolagem logo abaixo do topo. "Cancelar" tira as caixas e a seleção | ☐ OK ☐ Problema | não se aplica | |
| 5.7e | **No celular**, Calendário → **Legenda**; tocar num evento | A legenda começa recolhida e abre ao toque. A lista mostra cada evento numa linha compacta; tocar em qualquer ponto da linha abre a rotina | ☐ OK ☐ Problema | não se aplica | |
| 5.7f | No **tablet** (768 px) e no **computador**, repetir 5.7b e 5.7c | Nada mudou: filtros no painel da própria tela, tabelas com colunas e abas lado a lado | não se aplica | ☐ OK ☐ Problema | |
| 5.7g | Como **gestor@gcf.local**, na Gestão do escritório, passar o mouse e clicar em **"Divergências críticas"** e depois em **"Para conferir"**; repetir com o filtro "Responsável" = Ana e no celular (390 px) | Os dois cartões têm o mesmo efeito de passar o mouse e o mesmo foco dos outros. Abrem o Painel já filtrado ("Com divergência crítica" ou "Guia ou documento para conferir" em "Filtros em uso"), com o mesmo responsável. O total "N rotina(s)" é o número do cartão. Embaixo do número aparece o que a lista não mostra ("+N em outras competências", "+N documentos sem rotina"). Nada leva às telas Divergências ou Conferência. Como **admin@gcf.local**, os cartões continuam abrindo Divergências e Conferência (D339) | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.8 | Sair | Volta para o login da equipe | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |

## 6. Equipe — Administrador (`admin@gcf.local`)

| # | Passo | Resultado esperado | Celular | Computador | Observação |
|---|---|---|---|---|---|
| 6.1 | Entrar por `/equipe/login` | Aparece o aviso **"Envio de e-mails: …"** no topo (só o Administrador vê) | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 6.2 | Abrir **Saúde do sistema** (`/saude`) | Banco, espaço em disco, último backup, chave de e-mail e erros das últimas 24 h | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 6.3 | Usuários → criar um usuário da equipe | Usuário criado; aparece o link para definir a senha | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 6.4 | Configurações → mudar e voltar uma configuração | Salva e mostra a mudança | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 6.5 | Auditoria → procurar a ação do passo 6.3 | Aparece quem fez e quando | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 6.6 | Acessos de clientes → aprovar o pedido do Nelson (`novo@cliente.local`, Gama) | Aparece "E-mail confere com o cadastro"; o pedido muda para aprovado | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 6.6a | **Usuários** → **Redefinir senha** de qualquer pessoa (menos a sua) | Mesma janela do passo 5.6a; fica na **Auditoria** (quem, de quem, quando — nunca a senha) | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 6.6b | **Cadastros → Tipos de documento** → criar um tipo e depois editar o nome | Salva; o tipo novo aparece em "Pedir documento" da rotina. "Outro documento" não pode ser renomeado nem inativado | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 6.6c | **Cadastros → Competências** e o seletor de competência do Painel | Cada competência tem cor, ícone e texto (Aberta, Em andamento, Atrasada, Fechada), com legenda. No seletor, a situação vai escrita ao lado do mês | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 6.6d | **Análise de documentos** → **Tributação** e **Competência**. Depois a aba **Por tributação**: "Ver detalhes", "Ver no Painel" e "Ver na fila" | Na fila, cada item mostra "CNPJ · Tributação". Em "Por tributação", um cartão por tributação, com as empresas com rotina e os totais. "Ver no Painel" abre o Painel com o **mesmo número de empresas**; "Ver na fila", a fila com o **mesmo N** de documentos em análise | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 6.6e | **Importar** → aba **Documentos** (lote) com uma guia de teste | Prévia mostra o resultado; reimportar a mesma guia mostra "Já importado" | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 6.6f | **Importar** → aba **Sem movimento** com o modelo `sem_movimento.csv` | Prévia com CNPJ mascarado; confirmar funciona | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 6.6g | **Gestão do escritório** → **Divergências críticas**; voltar e tocar em **Para conferir** | Abrem Divergências (já filtrada) e a Conferência | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 6.6h | **Conferência** → **Documentos não identificados** → **Descartar** um item sem empresa, com o motivo | O item vai para "Resolvidos". Esta tarefa era do Gestor e passou para o Administrador | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 6.7 | **Conferência** → **Guias para publicar** → clicar **duas vezes seguidas** em "Publicar para o cliente" | Publica **uma vez só** (nada duplicado) | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 6.8 | Sair | Volta para o login da equipe | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |

## 7. Situações de falha (qualquer perfil)

| # | Passo | Resultado esperado | Celular | Computador | Observação |
|---|---|---|---|---|---|
| 7.1 | Enviar arquivo maior que 25 MB | Mensagem "Arquivo maior que o limite de 25 MB." | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 7.2 | Enviar arquivo com nome estranho (acentos, espaços, `#`, `%`) | Envia normalmente; o nome aparece legível | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 7.3 | Deixar o portal parado por mais de 30 minutos e tentar salvar | Volta ao login com o aviso "Sua sessão expirou por inatividade. Entre novamente." (nada de erro técnico) | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 7.4 | Desligar a internet (modo avião) e tentar salvar | Mensagem "Não foi possível conectar ao servidor…" | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 7.5 | Duas pessoas conferindo a mesma guia ao mesmo tempo (ex.: Administrador e Bruno, `fiscal2@gcf.local`, na mesma guia da carteira do Bruno) | Só uma publica; a outra recebe aviso claro de que já foi conferida | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 7.6 | Em qualquer tela, ver se aparece texto em inglês ou código de erro | Nenhuma tela mostra erro técnico | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |

---

## Resultado

| Perfil | Celular | Computador | Problemas encontrados (nº dos passos) |
|---|---|---|---|
| Responsável | | | |
| Financeiro | | | |
| Administrativo | | | |
| Fiscal | | | |
| Gestor | | | |
| Administrador | | | |
| Situações de falha | | | |

Aparelho celular usado (modelo e navegador): ______________________________________

Computador usado (sistema e navegador): ______________________________________

**Verificado por:** ______________________________________ **Data:** ____/____/________

**Assinatura:** ______________________________________

**Conferido pelo supervisor:** ______________________________________ **Data:** ____/____/________
