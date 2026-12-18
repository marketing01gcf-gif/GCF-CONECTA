# Simplificar a área do Gestor (levantamento de 14/12)

Feito com `gestor@gcf.local` em todas as telas, em 1366 e 390 px, nos temas escuro e claro.
Prints de antes: `e2e/prints-ui/gestor/antes` (fora do git). As decisões estão em `DECISOES.md`, a partir da D296.

> **Atualização de 15/12 (D319–D325):** as telas de operação saíram do Gestor. O que este documento diz sobre Conferência, Análise de documentos, Divergências, Importar, Rotinas e Competências vale agora só para o Administrador. Veja [PERFIL_GESTOR.md](PERFIL_GESTOR.md).

## 1. Informações repetidas

| Tela | O que se repete |
|---|---|
| **Gestão** | "Atrasadas" aparece em 5 lugares: contador do topo, cartão "Entregas atrasadas", "Entrega atrasada" nas divergências por tipo, "Com atraso" e coluna da carteira. |
| **Gestão** | A lista do topo e "Entregas próximas da data recomendada" mostram quase as mesmas rotinas. |
| **Gestão** | Divergências em 4 lugares: reconciliação, carteiras, situação das empresas e por tipo. |
| **Gestão** | Guias vencidas sem informação em dois cartões; pedidos e pagamentos em número e em lista; competência em dois seletores. |
| **Painel** | Competência no subtítulo e no seletor; total de empresas no cartão e no texto; "Novos arquivos" e "Docs em análise" falam do mesmo trabalho; "Abrir competência" repete o menu. |
| **Empresas** | "Importar planilha" repete o menu Importar. |
| **Análise de documentos** | Empresa e CNPJ na lista e de novo no detalhe; na aba por tributação, os selos repetem os números da tabela. |
| **Importar** | "Nada aparece ao cliente antes da conferência" escrito 3 vezes. |
| **Notificações** | "0 não lida(s)" repete o número do sino. |
| **Rotina** | Etapa no cabeçalho e em "Evidência e entrega"; botão "Publicar entrega" duas vezes; responsável duas vezes. |
| **Conferência** | Título e explicação duas vezes (da tela e da aba); total de guias na aba e na lista. |
| **Menu (celular)** | Gestão, Painel e Empresas já estão na barra de baixo. |

## 2. Blocos pouco usados (vão para "Ver mais")

- **Gestão:** reconciliação, carteiras dos fiscais, situação das empresas, guias vencidas sem informação, empresas sem movimento, divergências por tipo, grupos divididos.
- **Painel:** 4 dos 10 cartões (situações de acompanhamento, não de ação).
- **Por tributação:** explicação de como a tributação é definida.
- **Importar:** regra do nome do arquivo e últimos lotes.
- **Rotina:** movimento, observações internas, histórico.
- **Empresa:** movimento, preferência de recebimento, histórico de responsabilidade.
- **Indicadores:** gráficos de evolução, processo e quebras por responsável e por rotina.
- **Menu:** itens "Em breve".

## 3. Texto, selos e colunas demais

- **Colunas:** Empresas tem 10; lotes da importação, 7; evolução dos indicadores, 7 (cortada no celular).
- **Altura no celular (390 px):** Empresas 10.188 px, Divergências 10.066, Calendário 8.321, Indicadores 8.006, Gestão 7.982, Por tributação 5.501.
- **Filtros:** Divergências mostra 5 de uma vez; a busca de Empresas não ficava na URL.
- **Textos longos:** subtítulos de Gestão, Importar, Conferência, Calendário e Divergências; ajudas da Rotina e da Empresa.
- **Divergências:** sobram cerca de 1.200 px vazios abaixo da lista.

## 4. Branco no tema claro

Nenhuma tela tem o fundo da página branco: todas já usam o `#eef4fb` do D294.
O que passa a sensação de branco são cartões altos e quase vazios. Parte da tela em branco puro, medida nos prints:

| Tela | Branco |
|---|---|
| Calendário (390) | 74% |
| Menu (390) | 71%; a folha não usa a cor do menu |
| Rotina (390) | 67% |
| Empresa (390) | 64% |
| Indicadores (390) | 61% |
| Por tributação (390) | 56% |
| Empresa e Conferência (1366) | 54% |
| Gestão | 47 a 52% |

## 5. Como ficou

Vale para o Gestor e o Administrador. As telas do Fiscal e do cliente não mudaram. Prints de depois: `e2e/prints-ui/gestor/depois` (fora do git).

| Tela | Saiu (repetido) | Agrupado | Foi para "Ver mais" | Altura em 390 px |
|---|---|---|---|---|
| **Gestão** | Cartões de atrasadas, divergências, pedidos e pagamentos que repetiam outros; o segundo seletor de competência | 6 indicadores no topo e "Para resolver" | Reconciliação, carteiras, situação, data recomendada, guias vencidas, sem movimento, divergências por tipo, grupos divididos, competências anteriores | 7.982 → 2.375 |
| **Painel** | Cartão "Empresas", competência no subtítulo, botão "Abrir competência" | Total no topo da lista; Responsável e Rotina ao lado da busca | 3 situações e os demais filtros ("Mais filtros") | 3.681 → 3.551 |
| **Empresas** | "Importar planilha" (está em Importar) | CNPJ embaixo do nome; 10 colunas viraram 5 | Nome fantasia, IE, IM, local e usuários, no detalhe da linha; Situação e carteira em "Mais filtros" | 10.188 → 3.865 |
| **Análise de documentos** | CNPJ repetido no detalhe | Tributação e Competência ao lado da busca | "Somente minha carteira" | 2.072 → 2.104 |
| **Por tributação** | Números repetidos no link da fila | Aviso em uma frase, com a explicação no "i" | Rotinas e documentos de cada tributação | 5.501 → 1.080 |
| **Importar** | A mesma explicação nas 4 abas; contadores zerados do resultado | Uma frase no topo da tela | Lotes recentes, nome dos arquivos, colunas e regras das planilhas | 1.510 → 877 |
| **Notificações** | "N não lida(s)" | — | — | 844 → 844 |
| **Menu** | Gestão, Painel e Empresas na folha do celular | — | Itens "Em breve" | 844 → 844 |
| **Rotina** | Segundo "Publicar entrega", etapa e responsável repetidos | — | Observações, avisos, movimento, voltar etapa, histórico e dados de apoio | 3.737 → 2.523 |
| **Empresa (ficha)** | Ajudas longas | Dados em 2 colunas no celular | Movimento, preferência e histórico de responsabilidade | 1.826 → 1.052 |
| **Divergências** | Espaço vazio no fim da página | Busca, Tipo e Responsável à vista; 15 por página | Competência e carteira em "Mais filtros" | 10.066 → 4.355 |
| **Conferência** | Título e explicação em dobro; total em dobro | Ocorrências embaixo do item | "Somente minha carteira" | 1.087 → 973 |
| **Calendário** | Texto longo | Lista com 5 dias a partir de hoje | Resto do mês | 8.321 → 4.473 |
| **Indicadores** | — | 6 números | Evolução, processo, por responsável e por rotina | 8.006 → 1.066 |
