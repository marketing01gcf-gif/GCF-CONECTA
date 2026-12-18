# Perfil do Gestor: o que fica e o que sai (15/12/2026)

O gestor **acompanha a equipe e o escritório e decide**. Quem trabalha nas rotinas é o Fiscal. O que era só do gestor e é operação passou para o Administrador.

O levantamento foi feito no código antes de tirar qualquer coisa: menu lateral, barra e folha do "Menu" no celular, atalhos da Gestão, links de cartões e avisos, notificações e permissões. As decisões estão em [`DECISOES.md`](../DECISOES.md), da D319 à D325, na D335 (16/12/2026: o Painel saiu do menu), na D353 (17/12/2026: as rotinas da empresa são só do Administrador) e na D358 (18/12/2026: "Documentos por tributação" na Gestão).

## 1. Telas

| Tela | Onde o gestor via | Fica ou sai | Motivo |
|---|---|---|---|
| Gestão do escritório | Menu, barra do celular, tela inicial | **FICA** | Visão do escritório. Os números operacionais viram só indicador |
| Painel de apuração | Menu, barra | **SAI do menu e da barra** (D335). A tela **FICA**, para consulta, por dentro da Gestão | Carteira de todos, com o filtro "Responsável". Abre por "Abrir todas no Painel", pelo nome do responsável e pelos números da Gestão, com os filtros em uso |
| Rotina (detalhe) | Painel, Gestão, Calendário, notificações | **FICA**, para consulta | Sem botões de operação. Trocar o responsável continua |
| Calendário | Menu | **FICA**, e entrou na barra do celular (D335) | |
| Empresas e ficha da empresa | Menu, barra | **FICA** | Consulta, cadastro e responsável. As rotinas e os documentos exigidos de cada empresa, só para consulta (D353) |
| Grupos e ficha do grupo | Empresas | **FICA** | Grupos e distribuição das carteiras |
| Indicadores | Menu | **FICA**, e entrou na barra do celular (D335) | |
| Usuários | Menu | **FICA** | Consulta e "Redefinir senha", como antes |
| Acessos de clientes | Menu | **FICA** | Consulta e revogação, como antes |
| Auditoria | Menu | **FICA** | Acompanhar quem fez o quê |
| Notificações | Sino, barra | **FICA** no sino, só as de gestão. Saiu da barra do celular (D335) | Ver a parte 4 |
| Conferência (todas as abas) | Menu, cartão "Para conferir" | **SAI** | Operação |
| Conferir guias importadas | Aba da Conferência | **SAI** | Operação |
| Análise de documentos | Menu, "Envios avulsos" | **SAI** | Operação |
| Documentos por tributação | Aba da Análise de documentos | Saiu com ela em 15/12 e **VOLTOU** em 18/12 (D358) como bloco recolhido da Gestão, em "Ver mais" | Acompanhamento: só consulta, com a competência e o responsável da Gestão |
| Divergências | Menu, cartão e links da Gestão, rotina, avisos | **SAI** | Operação. O número continua na Gestão |
| Importar: aba Documentos (lote e ZIP) | Menu | **SAI** | Operação |
| Importar: aba Demandas | Menu | **SAI** | Operação: muda a etapa das rotinas |
| Importar: aba Sem movimento | Menu | **SAI** | Operação: muda o movimento das rotinas |
| Importar: aba Empresas (planilha) | Menu | **FICA** | Cadastro. Saiu do menu e abre por Empresas › "Importar planilha" |
| Rotinas (catálogo e atribuição em lote) | Menu | **SAI** | Configuração do sistema |
| Tipos de documento | Menu | **SAI** | Configuração do sistema |
| Competências (abrir) | Menu | **SAI** | Operação do mês. A situação da competência continua nos seletores |
| Parcelamentos e Monitor de consistência | Menu, "Em breve (2)" | **SAI** | Ainda não existem |

## 2. Botões e ações

| Ação | Onde estava | Fica ou sai |
|---|---|---|
| Distribuir carteiras: responsável da empresa, do grupo e da rotina | Empresas, Grupos, Rotina | **FICA** |
| Cadastrar e editar empresa e grupo, importar planilha de empresas | Empresas, Grupos | **FICA** |
| Criar, remover e ajustar as rotinas e os documentos exigidos de uma empresa | Ficha da empresa › Rotinas | **SAI** (D353): muda a etapa e as datas das rotinas. A aba continua, com o aviso "Só consulta" |
| "Aplicar nas rotinas abertas", ao mudar "Pedir documentos ao cliente pelo portal" | Ficha da empresa › Editar | **SAI** (D353). O gestor ainda liga e desliga a opção, e ela vale para as próximas competências |
| Abrir e baixar arquivos | Rotina, ficha da empresa | **FICA**, para consulta |
| Redefinir senha e revogar acesso de cliente | Usuários, Acessos de clientes | **FICA** |
| Mudar a etapa e reabrir rotina | Rotina | **SAI** |
| Editar datas, observações e recado ao cliente | Rotina | **SAI** |
| Registrar "com movimento" ou "sem movimento" | Rotina | **SAI** |
| Publicar, corrigir, disponibilizar (também em lote) e cancelar entrega | Rotina, Painel | **SAI** |
| Pedir documento | Rotina | **SAI** |
| Aceitar documento ou pedir complemento | Rotina, Análise de documentos | **SAI** |
| Resolver divergência | Rotina, Divergências | **SAI** |
| Conferir ou recusar pagamento e encerrar pedido de nova guia | Rotina | **SAI** |
| Vincular, descartar e reprocessar item | Conferência | **SAI** |
| Abrir competência | Competências | **SAI** |
| "Somente minha carteira" | Painel, Empresas, Calendário | **SAI**: o gestor não tem carteira própria (D324) |

## 3. O que passou para o Administrador

O Administrador já podia fazer tudo isto. Agora é o único, ou o único fora da carteira do Fiscal:

| Tarefa | Antes | Agora |
|---|---|---|
| Descartar ou vincular na Conferência o item **sem empresa** de lote de outra pessoa (D254) | Gestor e Administrador | **Administrador** (o Fiscal continua com os itens dos lotes dele) |
| Importar demandas e "sem movimento" | Gestor e Administrador | **Administrador** |
| Abrir competência | Gestor e Administrador | **Administrador** (a abertura automática continua) |
| Catálogo de rotinas, documentos de cada rotina e atribuição em lote | Gestor e Administrador | **Administrador** |
| Tipos de documento | Gestor e Administrador | **Administrador** |
| Rotinas e documentos exigidos de **uma** empresa, e aplicar uma mudança nas rotinas abertas dela (D353) | Gestor e Administrador | **Administrador** |
| Operar rotina de empresa **sem responsável** ou no lugar de um Fiscal ausente | Gestor e Administrador | **Administrador**; ou o gestor passa a empresa a outro Fiscal |
| Continuar o lote de documentos que outra pessoa começou | Gestor e Administrador | **Administrador** |
| Ver "Em breve" (Parcelamentos e Monitor de consistência) | Gestor e Administrador | **Administrador** |

Nenhuma função deixou de existir.

## 4. Notificações

| Aviso | Fica ou sai |
|---|---|
| Rotinas atrasadas do escritório, num aviso só por dia | **FICA** |
| Empresa sem movimento há meses e **sem responsável** (ou todas, se o Administrador ligar a configuração `alertas.semMovimento.notificarGestor`) | **FICA** |
| Da própria conta (senha, acesso) | **FICA** |
| Divergência crítica, data recomendada, prazo interno, guia vencida | **SAI**: vão a quem responde pela rotina |
| Arquivo recebido, recebimento confirmado, comprovante, pedido de nova guia | **SAI**: vão a quem responde pela rotina |

O gestor não pode mais ser escolhido como responsável (D324), por isso os avisos operacionais deixam de chegar a ele. Se uma empresa antiga ainda estiver no nome de um gestor, ele recebe os avisos dela até alguém trocar o responsável.

Não existe no sistema um aviso próprio de "carteira sem responsável". O gestor vê isso na Gestão (Ver mais › Carteiras dos fiscais, linha "Sem responsável") e em Empresas (Responsável › "Sem responsável").

## 5. Permissões

As permissões ficam no código (`server/src/modules/acesso/capacidades.ts`), não no banco: **nenhuma migration**.

| | Permissões |
|---|---|
| Continuam com o gestor | `interno.acessar`, `painel.visualizar`, `empresa.visualizar`, `calendario.visualizar`, `arquivo.baixar`, `carteira.visualizarTudo`, `carteira.redistribuir`, `empresa.gerenciar`, `empresa.importar`, `grupo.gerenciar`, `vinculo.visualizar`, `vinculo.revogar`, `usuario.visualizar`, `usuario.redefinirSenha`, `indicadores.visualizar`, `auditoria.visualizar` |
| Nova, só do Administrador desde a D353 (da D319 até ela, também do gestor) | `empresa.configurarRotinas`: rotinas e documentos exigidos de **uma** empresa, e "Aplicar nas rotinas abertas". Antes fazia parte de `rotina.configurar` |
| Saíram do gestor | `rotina.alterarStatus`, `rotina.reabrir`, `rotina.observar`, `documento.analisar`, `documento.solicitar`, `entrega.publicar`, `entrega.cancelar`, `divergencia.resolver`, `conferencia.operar`, `lote.importar`, `pagamento.conferir`, `demanda.importar`, `rotina.configurar`, `competencia.abrir` |
