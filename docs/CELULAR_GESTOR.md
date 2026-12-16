# Celular da gestora: levantamento e correções (16/12/2026)

Pedido: a área do gestor, e tudo o que ele abre a partir dela, deve funcionar no celular como um aplicativo.

O levantamento foi feito **antes** de corrigir, com o usuário `gestor@gcf.local` e os dados sintéticos do seed. Cada tela foi aberta em 360, 390 e 414 px (retrato) e em 740 px (celular deitado, com 360 px de altura). Os dois temas foram vistos a 390 px: a diferença entre eles é só de cor. Prints: `e2e/prints-ui/gestor-celular/antes/` (fora do git).

O Administrador usa estas mesmas telas (D296), então recebe as mesmas melhorias. O Fiscal e o cliente não mudam.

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
