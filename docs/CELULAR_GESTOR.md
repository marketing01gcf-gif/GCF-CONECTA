# Celular da gestora e do fiscal: levantamento e correções (16 e 17/12/2026)

Pedido: a área do gestor, e tudo o que ele abre a partir dela, deve funcionar no celular como um aplicativo.

O levantamento foi feito **antes** de corrigir, com o usuário `gestor@gcf.local` e os dados sintéticos do seed. Cada tela foi aberta em 360, 390 e 414 px (retrato) e em 740 px (celular deitado, com 360 px de altura). Os dois temas foram vistos a 390 px: a diferença entre eles é só de cor. Prints: `e2e/prints-ui/gestor-celular/antes/` (fora do git).

O Administrador usa estas mesmas telas (D296), então recebe as mesmas melhorias. O cliente não muda. O Fiscal recebeu as mesmas melhorias depois, a partir da D341: veja a seção 4.

## 1. Como estava

### Em todas as telas

| Ponto | Medida | Situação |
|---|---|---|
| Rolagem lateral da página | 0 px em todas as larguras | Boa |
| Rolagem lateral **dentro** da página | Abas da ficha da empresa (807 px em 336), abas de Acessos de clientes; deitado, as tabelas de Acessos e da ficha do grupo | Ruim |
| Campos de texto e listas de escolha | Letra de 14 px | Ruim: abaixo de 16 px o iPhone dá zoom ao tocar no campo |
| Topo | Logo e "Gabriela · Gestor(a)"; o título some ao rolar | Ruim: gasta o topo sem dizer em que tela a pessoa está |
| Link "Termo de uso", no rodapé | 31 px de altura | Pequeno para o toque |
| Celular deitado | Topo de 56 px e barra de 64 px, em 360 px de altura | Ruim: sobram 240 px para o conteúdo |
| Salto ao carregar (CLS; bom é até 0,1) | Painel 0,74, Gestão 0,50, Calendário 0,36, Empresas 0,14, Indicadores 0,11 | Ruim: o esqueleto é menor que o conteúdo, e a tela pula |
| Menu | A folha abre de baixo, com Administração, Meu perfil, Sair e tema | Boa. O tema fica melhor antes do "Sair" |

### Tela por tela

| Tela | Altura a 390 px | O que está ruim |
|---|---|---|
| **Gestão** | 2.735 px | O filtro ocupa uma linha própria, antes dos números. "guias e documentos, com a equipe" quebra em duas linhas e desalinha os cartões. Os botões da lista ficam soltos à direita, com um vão embaixo |
| **Painel** (aberto pela Gestão) | 4.393 px | A lista só começa depois de quase duas telas: título, competência, 6 números, busca, 2 filtros, "Mais filtros" e "Agrupar". "Todos os respons…" aparece cortado. "Mais filtros" abre embaixo, atrás da barra |
| **Empresas** | 5.438 px | Quatro filtros e "Mais filtros" ocupam a primeira tela. Caixas de marcar de 20 px em todos os cartões, que também apertam o nome e quebram "Simples / Nacional". O nome, que abre a ficha, tem 18 px de altura |
| **Ficha da empresa** | 1.154 px | As 7 abas rolam para o lado e a terceira aparece cortada. A etiqueta do grupo (G12) tem 28 x 18 px |
| **Grupos** | 862 px | Cada campo da tabela vira uma linha com o nome na frente: "Grupo: G12", "Empresas: 4". O nome do grupo não aparece. A etiqueta tem 28 x 18 px |
| **Ficha do grupo** | 1.889 px | As empresas e o histórico são listas de campos com nome e valor. O nome da empresa tem 18 px de altura |
| **Calendário** | 5.157 px | A lista mostra cada evento em 4 ou 5 linhas (tipo, grupo, nome, situação, origem). A legenda ocupa 3 linhas. Filtro, setas e visão ocupam 3 linhas |
| **Indicadores** | 1.496 px | Três filtros antes dos números. "Documentos até a publicação" quebra em duas linhas. O gráfico deixa uma margem larga dos dois lados |
| **Usuários** | 1.379 px | Campos com nome e valor ("Situação:", "MFA: —", "Último acesso: —"), até quando não há nada a dizer. Deitado, vira uma tabela de 6 colunas espremida |
| **Acessos de clientes** | 863 px | O mesmo. Deitado, a tabela de 7 colunas rola para o lado |
| **Auditoria** | 1.231 px | Os 4 campos de filtro ocupam a tela inteira antes do primeiro registro. O cartão mostra "—" solto quando não há empresa |
| **Notificações** | 844 px | Só os pontos gerais |
| **Meu perfil** | 1.345 px | O link "ler" do termo tem 17 x 18 px. Campos de senha com 14 px |
| **Rotina** (aberta pela Gestão) | 2.128 px | O CNPJ e a competência ficam soltos em linhas diferentes |

## 2. O que mudou (D336 a D338)

Três etapas, um commit cada: a base (D336), os filtros numa folha de baixo (D337) e as tabelas em cartões com os ajustes de cada tela (D338). Só apresentação: nenhuma migration, nenhuma rota e nenhuma permissão mudou. Prints de depois: `e2e/prints-ui/gestor-celular/depois/` (fora do git), com os mesmos nomes dos de antes.

### Em todas as telas

| Ponto | Agora |
|---|---|
| Topo | Fixo, com 56 px: a seta de voltar (44 x 44 px; só a seta à vista, e o nome da tela de trás continua para o leitor de tela), o título da tela em até duas linhas, o sino e as iniciais de quem usa ("GG"), que abrem o Meu perfil. A logo só aparece na tela sem título |
| Barra de baixo | A mesma de antes (Gestão, Empresas, Calendário, Indicadores, Menu), sempre à mostra |
| Rolagem lateral | Nenhuma, nem dentro da página, de 360 a 740 px |
| Campos | Letra de 16 px, também nas telas de entrada (o iPhone não aproxima mais a página ao tocar) |
| Alvos de toque | Todos com 44 x 44 px ou mais, contando a área estendida (a etiqueta de filtro, o nome da empresa, a linha do evento, o cartão inteiro) |
| Filtros | Fica à mostra só o que se usa toda hora e um botão "Filtros (n)". O resto abre numa folha que sobe de baixo, com o nome de cada campo em cima. A escolha só vale no "Aplicar"; fechar desiste, e "Limpar" volta a folha ao padrão. O que está em uso aparece logo abaixo, como etiquetas que saem com um toque |
| Tabelas | Viram cartões: o primeiro texto é o título, o resto em "nome do campo \| valor", sem as linhas vazias ("—"), com as ações embaixo. Quando há um destino principal, o cartão inteiro o abre e mostra uma seta à direita |
| Abas | Mais de três viram o campo "Seção"; até três, botões que dividem a largura |
| Carregando | O esqueleto tem o tamanho do conteúdo, e o título já está no topo. Salto ao carregar (CLS), com as respostas atrasadas em 0,8 s: 0 em todas as telas de pé, menos o Calendário, com 0,006 (antes: até 0,74; bom é até 0,1) |
| Celular deitado | Topo e barra de 48 px: sobram 264 px de conteúdo em 360 px de altura (antes, 240) |
| Janelas | Ocupam a tela inteira, e os botões do rodapé dividem a largura |
| Menu | O tema passou para antes do "Sair" |

### Tela por tela

| Tela | Altura a 390 px (antes → agora) | O que mudou |
|---|---|---|
| **Gestão** | 2.735 → 2.661 px | O filtro de responsável foi para a folha; à mostra ficam o subtítulo e o botão "Filtros". "Para conferir" diz só "guias e documentos", numa linha. Os botões da lista ficam numa linha só, de ponta a ponta |
| **Painel** | 4.393 → 4.198 px | À mostra: a competência, os cartões de situação (o filtro rápido) e a busca "Nome, CNPJ ou nº". Responsável, rotina, tributação, atraso, prazo, ordem, "Mostrar só" e "Agrupar por empresa" vão para a folha |
| **Empresas** | 5.438 → 4.682 px | À mostra, a busca; grupo, tributação, responsável, situação, ordem, "Somente minha carteira" e "Agrupar por grupo" na folha. As caixas de marcar só aparecem depois de "Selecionar" (com "Todas desta página" e "Cancelar"), e a barra "N empresa(s) selecionada(s)" acompanha a rolagem logo abaixo do topo. O nome da empresa tem 44 px de toque |
| **Ficha da empresa** | 1.154 → 1.134 px | As 7 abas viraram o campo "Seção" |
| **Grupos** | 862 → 976 px | Cada grupo é um cartão com "G12 · nome" no título, que abre a ficha do grupo. Os responsáveis nas empresas ficam juntos, na coluna do valor. "Criar grupo" desce para uma linha própria, na largura toda (o campo do nome ficava estreito e cortava o texto). A página ficou mais alta porque agora tem sempre a altura da tela |
| **Ficha do grupo** | 1.889 → 1.789 px | Cada empresa é um cartão que abre a ficha da empresa; o histórico também em cartões, com o motivo inteiro na coluna do valor |
| **Calendário** | 5.157 → 2.919 px | Responsável e "Minha carteira" na folha. A legenda fica recolhida ("Legenda", abre ao toque). A lista usa a linha compacta do dia aberto: cada evento em uma a três linhas, e a linha inteira abre a rotina |
| **Indicadores** | 1.496 → 1.404 px | À mostra, a competência; rotina e responsável na folha. "Docs até a publicação" cabe numa linha. O gráfico tem menos margem à direita. Esqueleto de 4 cartões ao carregar |
| **Usuários** | 1.379 → 1.070 px | Cartões com o nome e o e-mail no título, sem as linhas vazias ("MFA: —"); as duas abas em botões que dividem a largura |
| **Acessos de clientes** | 863 → 976 px | O mesmo; as três abas em botões. Deitado, não rola mais para o lado. Mais alta só pela altura mínima da página |
| **Auditoria** | 1.231 px → (não comparável) | Usuário, ação e período foram para a folha; à mostra fica "Exportar CSV". Cada registro é um cartão com a data no título, sem o "—" solto. A altura não dá para comparar: cada entrada nos testes grava novos registros |
| **Notificações** | 844 → 976 px | Só os pontos gerais (a página tem a altura da tela) |
| **Meu perfil** | 1.345 → 1.349 px | O link "ler" do termo e os campos de senha seguem os pontos gerais (44 px e 16 px) |
| **Rotina** | 2.128 → 2.066 px | O CNPJ e a competência ficam juntos, numa linha abaixo do nome da empresa |

Do tablet (768 px) em diante nada muda, e o Fiscal e o cliente também não: o roteiro e2e 50 confere os dois.

## 3. Como foi conferido

- **Roteiro e2e 50 (`e2e/50-gestor-celular.spec.ts`, prints 391 a 400):** em 360, 390, 414 e 740 px (deitado), abre as 14 telas e mede em cada uma: nenhuma rolagem lateral (nem dentro da página), o título no topo, a barra de baixo à mostra, todos os alvos com 44 px, todos os campos com 16 px e nenhuma tabela fora do desenho de cartões. Depois confere o topo fixo e a seta de voltar, a folha de filtros (rascunho, "Limpar", "Aplicar", etiquetas) em seis telas, os cartões que abrem a ficha, o campo "Seção", o modo de seleção de Empresas, o Calendário, o esqueleto sem salto e que o Fiscal e o tablet não mudaram.
- **Roteiro e2e 49:** os prints de antes (`PRINTS_UI=antes`, tirados antes de qualquer mudança) e de depois, a 390 px, nos dois temas.
- Typecheck, vitest, contraste (AA nos dois temas) e a e2e completa: veja o `docs/CONTINUAR.md`.

### Para saber

- A Auditoria guarda os filtros na própria tela, e não no endereço, como já era antes: ao sair dela, os filtros se perdem.
- "Criar grupo" na linha de baixo vale para qualquer tela abaixo de 640 px, mas só quem pode gerenciar grupos (Gestor e Administrador) vê o formulário.

## 4. Fiscal

Pedido (17/12/2026): levar para o Fiscal, no celular, as mesmas melhorias da gestora (D336 a D338), e deixar as ações da rotina fáceis de alcançar com o polegar. No computador e no tablet nada muda, e o cliente também não.

O levantamento foi feito **antes** de corrigir, com o usuário `fiscal1@gcf.local` (Ana Fiscal, que vê só a própria carteira) e os dados sintéticos do seed. Cada tela foi aberta em 360, 390 e 414 px (retrato) e em 740 px (deitado, com 360 px de altura); os dois temas a 390 px. O salto ao carregar (CLS) foi medido a 390 px, com as respostas da API atrasadas em 0,8 s. Prints e medidas: `e2e/prints-ui/fiscal-celular/antes/` (fora do git), tirados pelo roteiro `e2e/54-fiscal-celular-prints.spec.ts` com `PRINTS_UI=antes`.

### 4.1 Como estava

#### Em todas as telas

| Ponto | Medida | Situação |
|---|---|---|
| Rolagem lateral da página | 0 px em todas as larguras | Boa |
| Rolagem lateral **dentro** da página | As abas da Conferência e da ficha da empresa, em 360, 390 e 414 px. Na ficha, os nomes das 5 abas ficam um por cima do outro | Ruim |
| Campos de texto e listas de escolha | Letra de 14 px no Painel, na Análise, em Por tributação, nas Divergências, em Empresas, na Rotina (observações) e no Meu perfil | Ruim: abaixo de 16 px o iPhone dá zoom ao tocar no campo |
| Topo | Logo e "Ana · Fiscal"; o título fica na página e some ao rolar | Ruim: gasta o topo sem dizer em que tela a pessoa está |
| Link "Termo de uso", no rodapé | 31 px de altura (15 px deitado) | Pequeno para o toque |
| Celular deitado | Topo de 56 px e barra de 64 px, em 360 px de altura | Ruim: sobram 240 px para o conteúdo |
| Salto ao carregar (CLS; bom é até 0,1) | Empresas 0,80, Painel 0,64, Minhas atividades 0,57, Calendário 0,20 | Ruim: o esqueleto é menor que o conteúdo, e a tela pula |
| Filtros | Painel, Análise e Empresas já têm um botão "Filtros", mas ele abre um painel no meio da página, que empurra a lista para baixo e vale a cada toque | Ruim |
| Barra de baixo | Hoje, Carteira, Importar (no centro), Notificações e Menu | Boa |

#### Tela por tela

| Tela | Altura a 390 px | O que está ruim |
|---|---|---|
| **Minhas atividades** | 2.163 px | Os três números ocupam a primeira tela inteira, um embaixo do outro. "Abrir todas" fica sozinho numa linha. A tela pula ao carregar (0,57) |
| **Painel** (Carteira) | 3.235 px | A competência e a busca com letra de 14 px. Os 10 cartões de situação ocupam quase duas telas antes da lista. "Filtros" abre no meio da página. A tela pula ao carregar (0,64) |
| **Rotina** | 3.779 px | O CNPJ e a competência ficam soltos em linhas diferentes. As ações estão espalhadas pela página: "Publicar entrega" no alto, "Reabrir / retroceder" com três botões, "Pedir documento" e "Pedir complemento" no meio, "Publicar para o cliente" na entrega, "Salvar" das observações longe dos campos. "Ver todas as divergências" tem 15 px de altura. As observações com letra de 14 px |
| **Análise de documentos** | 941 px | A busca com letra de 14 px; "Filtros" abre no meio da página |
| **Por tributação** | 1.606 px | A lista de competência com letra de 14 px |
| **Conferência** | 844 px | As duas abas não cabem e rolam para o lado ("Documentos não identificados" aparece cortado) |
| **Divergências** | 5.290 px | Cada divergência é uma lista de campos com nome e valor, fora do desenho de cartões. O nome da empresa tem 18 px de altura. Busca, tipo e competência com letra de 14 px e sempre à mostra |
| **Empresas** | 2.807 px | O nome da empresa tem 18 px de altura. A busca com letra de 14 px. A tela pula ao carregar (0,80) |
| **Ficha da empresa** | 1.753 px | As 5 abas rolam para o lado e os nomes ficam um por cima do outro |
| **Calendário** | 5.288 px | Cada evento ocupa 3 ou 4 linhas (tipo, grupo, nome, situação, origem). A legenda ocupa 3 linhas. A tela pula ao carregar (0,20) |
| **Notificações** | 2.274 px | Só os pontos gerais |
| **Meu perfil** | 1.345 px | O link "ler" do termo tem 17 x 18 px. Os campos de senha com letra de 14 px |

### 4.2 O que mudou (D341 a D343)

Três etapas, um commit cada: a base (D341), os filtros numa folha de baixo (D342) e as ações da rotina com os ajustes de cada tela (D343). Só apresentação: nenhuma migration, rota, permissão ou texto de e-mail mudou, e o banco não foi tocado. Prints e medidas de depois: `e2e/prints-ui/fiscal-celular/depois/` (fora do git), com os mesmos nomes dos de antes.

**Como:** o que era o "celular da gestão" passou a ser o "celular da equipe" (`web/src/lib/celularDaEquipe.ts`), que vale para Gestor, Administrador e Fiscal até 767 px. O `Layout` marca a equipe com `data-equipe`, e as regras de celular do `index.css` passaram a usar esse atributo. As regras de tela da gestão que valem também no computador (D300) continuam só dela. Para a gestora, nada mudou.

#### Em todas as telas

| Ponto | Agora |
|---|---|
| Topo | Fixo, com 56 px: a seta de voltar (44 x 44 px), o título da tela, o sino e as iniciais ("AF"), que abrem o Meu perfil |
| Barra de baixo | A mesma de antes (Hoje, Carteira, Importar, Notificações, Menu). A folha do "Menu" não repete o que está na barra e tem o tema antes do "Sair" |
| Rolagem lateral | Nenhuma, nem dentro da página, de 360 a 740 px |
| Campos | Letra de 16 px em todas as telas |
| Alvos de toque | Todos com 44 x 44 px ou mais (o "Termo de uso", o "ler", o nome da empresa, o "Ver todas as divergências") |
| Filtros | Painel, Empresas, Análise de documentos, Divergências e Conferência (documentos não identificados): à mostra, a busca e o botão "Filtros (n)"; o resto na folha que sobe de baixo, que só vale no "Aplicar". O que está em uso aparece como etiqueta que sai com um toque |
| Tabelas | Viram cartões (Divergências) |
| Abas | Mais de três viram o campo "Seção" (ficha da empresa); até três, botões que dividem a largura (Conferência, Análise de documentos, Divergências) |
| Janelas | Em tela cheia, com os botões do rodapé dividindo a largura |
| Carregando | Salto ao carregar (CLS), com as respostas atrasadas em 0,8 s: no máximo 0,03, em Empresas (antes: até 0,80) |
| Celular deitado | Topo e barra de 48 px: sobram 264 px de conteúdo em 360 px de altura (antes, 240) |

#### Tela por tela

| Tela | Altura a 390 px (antes → agora) | Salto ao carregar (antes → agora) | O que mudou |
|---|---|---|---|
| **Minhas atividades** | 2.163 → 2.043 px | 0,57 → 0 | "Atrasadas" na largura toda e "Vencem hoje" e "Próximos 3 dias" lado a lado. Enquanto carrega, o título já está no topo, e os números, a lista e as seções aparecem como esqueleto do mesmo tamanho |
| **Painel** | 3.235 → 2.970 px | 0,64 → 0,02 | As situações como na gestão: 6 cartões à vista e "Ver mais situações (3)"; tocar de novo num cartão tira o filtro. O total ("12 empresa(s) · 19 rotina(s)") vai para o topo da lista. Rotina, tributação, atraso, prazo, ordem, "Mostrar só" e "Agrupar por empresa" na folha |
| **Rotina** | 3.779 → 3.577 px | 0,08 → 0 | Uma barra presa embaixo, logo acima da navegação, com a ação principal ("Iniciar apuração" quando a rotina ainda pode avançar; senão "Publicar entrega") e "Ações", em botões de 48 px. "Ações" abre a folha com avançar, publicar, pedir documento, editar datas e, separado, reabrir ou retroceder. O cartão "Andamento" saiu da página (o que ele tinha está na folha). "Aceitar", "Pedir complemento" e os botões de cada entrega ficam com 44 px, na largura do cartão. O CNPJ e a competência ficam juntos, abaixo da empresa. Deitado, a barra vai para o fim da página. **Desde a D546 (28/12), o Fiscal usa a janela da empresa no lugar desta página, e a barra saiu** |
| **Análise de documentos** | 941 → 1.020 px | 0,05 → 0 | Tributação, competência (e, para o Administrador, "Somente minha carteira") na folha. As duas abas em botões. Mais alta só pela altura mínima da página |
| **Por tributação** | 1.606 → 1.596 px | 0,09 → 0 | A competência com letra de 16 px. Desde a D358 (18/12) não é mais tela do Fiscal: virou um bloco da Gestão, e a Análise ficou sem as abas |
| **Conferência** | 844 → 1.020 px | 0 → 0 | As duas abas em botões que dividem a largura (antes rolavam para o lado). Em "Documentos não identificados", origem e motivo na folha |
| **Divergências** | 5.290 → 4.466 px | 0 → 0 | Cada divergência é um cartão, com a gravidade em cima e o "Resolver" embaixo; o nome da empresa com 44 px de toque. Os números de gravidade em duas colunas. Tipo e competência na folha |
| **Empresas** | 2.807 → 2.749 px | 0,80 → 0,03 | Grupo, tributação, situação, ordem e "Agrupar por grupo" na folha. O nome da empresa com 44 px de toque |
| **Ficha da empresa** | 1.753 → 1.705 px | 0,08 → 0 | As 5 abas viraram o campo "Seção" (antes os nomes ficavam um por cima do outro) |
| **Calendário** | 5.288 → 2.942 px | 0,20 → 0 | Legenda recolhida e a lista em linhas compactas, cada uma abrindo a rotina (como na gestão) |
| **Notificações** | 2.274 → 2.264 px | 0,02 → 0,02 | Só os pontos gerais |
| **Meu perfil** | 1.345 → 1.349 px | 0 → 0 | O link "ler" do termo e os campos de senha seguem os pontos gerais (44 px e 16 px) |

### 4.3 Como foi conferido

- **Roteiro e2e 55 (`e2e/55-fiscal-celular.spec.ts`, prints 409 a 415):** em 360, 390, 414 e 740 px (deitado), abre 13 telas do Fiscal e mede em cada uma: nenhuma rolagem lateral (nem dentro da página), o título no topo, a barra de baixo à mostra, todos os alvos com 44 px, todos os campos com 16 px e nenhuma tabela fora do desenho de cartões. Depois confere o topo, o campo "Seção", os botões das abas, os cartões das Divergências e o "Menu"; a folha de filtros em cinco telas (rascunho, "Aplicar", etiqueta, "Limpar"); a barra de ações da rotina presa embaixo, a folha "Ações", as janelas em tela cheia e os botões de "Aceitar"; o esqueleto sem salto; que a carteira continua só do Fiscal; e que o tablet (768 px) e o computador (1366 px) não mudaram.
- **Roteiro e2e 54:** os prints de antes (`PRINTS_UI=antes`, tirados antes de qualquer mudança) e de depois, a 390 px, nos dois temas, e as medidas em `medidas.json`.
- **Roteiro e2e 50:** a gestora continua igual; o teste que conferia "o Fiscal não muda" passou a conferir o cliente.
- Typecheck, vitest, contraste (AA nos dois temas) e a e2e completa: veja o `docs/CONTINUAR.md`.

### Para saber

- O Administrador também trabalha nas rotinas: no celular, ele vê a mesma barra de ações (a Gestora não, porque só consulta).
- Na folha de filtros de Análise de documentos, Divergências e Conferência, o Administrador vê também "Somente minha carteira" (e, nas Divergências, o Responsável). Antes ele via esses campos em "Mais filtros".
