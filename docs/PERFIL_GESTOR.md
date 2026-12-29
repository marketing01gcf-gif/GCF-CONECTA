# Perfis da equipe: quem vê, quem faz (18/12/2026)

Este documento nasceu em 15/12/2026 só com o perfil do Gestor (D319–D325) e, desde 18/12/2026, traz os quatro perfis da equipe (D600–D605, pedido do T.I.). As decisões estão em [`DECISOES.md`](../DECISOES.md).

- **Administrador:** o cadastro e o que é técnico (D607). Só ele cadastra, edita e importa empresas e grupos. O dia a dia não aparece no menu dele; em emergência, ele abre a janela da empresa pela ficha ou a tela pelo endereço.
- **Gestor:** **só leitura em tudo.** Acompanha o escritório inteiro e não grava nada.
- **Supervisor do fiscal** (novo): faz o trabalho do Fiscal em **todas** as carteiras, configura as rotinas das empresas, distribui as empresas entre os fiscais (D533), vê a Gestão do escritório e adiciona usuários do perfil Fiscal.
- **Fiscal:** o trabalho dele, só na **própria carteira**. Não mexe em cadastros nem em configurações.

A regra vale na tela (o botão some) **e** na API (403). Recurso de outra carteira, para o Fiscal, é 404.

## 1. Telas

"Consulta" = a tela abre, sem botão que grave. "Pelo endereço" = a tela abre, mas não está no menu.

| Tela | Administrador | Gestor | Supervisor | Fiscal |
|---|---|---|---|---|
| Gestão do escritório | pelo endereço (D607) | consulta | sim | não (volta para Minhas atividades) |
| Minhas atividades | sim, pelo endereço | não | de todas as carteiras | da própria carteira |
| Painel de apuração | pelo endereço (D607) | consulta, por dentro da Gestão (D335) | sim | própria carteira |
| Janela da empresa no mês | pela ficha, em "Abrir a janela do mês" (D607) | consulta | sim | própria carteira |
| Conferência, Análise de documentos | pelo endereço (D607) | não | sim | própria carteira |
| Calendário | pelo endereço (D607) | consulta | sim | própria carteira |
| Empresas e ficha | cadastra e edita | consulta | consulta | consulta, própria carteira |
| Ficha › Rotinas e documentos exigidos | configura | consulta | **configura** (D602) | consulta |
| Grupos | cadastra e edita | consulta | consulta | consulta, com empresa dele |
| Importar › Documentos | sim | não | não (D533) | não (D522) |
| Distribuição (D533) | sim, pelo endereço | não | **distribui** | não |
| Importar › Demandas, Sem movimento e Empresas | sim | não | não | não |
| Indicadores | pelo endereço (D607) | consulta | sim | não |
| Documentos por tributação (na Gestão, D358) | pelo endereço | consulta | consulta | não |
| Usuários | qualquer perfil | consulta | vê, e adiciona só Fiscal (D603) | não |
| Acessos de clientes | aprova e revoga | consulta | não | não (vê quem acessa na ficha) |
| Auditoria | sim | consulta | não | não |
| Tipos de entrega, por tributação (D506) | cadastra | não | não (D533) | não |
| Rotinas (catálogo), Tipos de documento, Competências, Configurações, Feriados, Saúde (e "Em breve", só pelo endereço) | sim | não | não | não |

Pela URL, uma tela que não é do perfil mostra **"Você não tem acesso a esta tela"**, com o caminho de volta: a Gestão ou, para o Fiscal, Minhas atividades (D604).

**Por onde cada um entra:** Administrador, Empresas (D607); Gestor e Supervisor, Gestão do escritório; Fiscal, Minhas atividades.

## 2. Ações

| Ação | Administrador | Gestor | Supervisor | Fiscal |
|---|---|---|---|---|
| Mudar a etapa, reabrir, editar datas, observações e recado ao cliente | sim | não | sim | própria carteira |
| Registrar "com movimento" ou "sem movimento" na rotina | sim | não | sim | própria carteira |
| Marcar as etapas da linha do tempo da apuração (D501) | sim | não (vê) | sim | própria carteira |
| Desfazer a última etapa marcada, com motivo (D502) | sim | não | sim | não |
| Publicar, corrigir, disponibilizar e cancelar entrega | sim | não | sim | própria carteira |
| Pedir documento, aceitar, pedir complemento | sim | não | sim | própria carteira |
| Vincular, descartar e reprocessar na Conferência | sim | não | sim | própria carteira |
| Conferir ou recusar pagamento | sim | não | sim | própria carteira |
| Continuar o lote de documentos de outra pessoa | sim | não | não (D533) | não |
| Abrir e baixar arquivos | sim | sim | sim | própria carteira |
| Criar, alterar e desativar as rotinas e os documentos exigidos de uma empresa | sim | não | sim | não |
| Criar, renomear e inativar os tipos de entrega (D506) | sim | não | não (D533) | não |
| Cadastrar, editar, inativar e importar empresa; "Aplicar nas rotinas abertas" | sim | não | não | não |
| Cadastrar e editar grupo; campo "Grupo" da empresa (D354) | sim | não | não | não |
| Distribuir carteiras: responsável da empresa, do grupo e da rotina aberta | sim | não | sim (D533); só o Administrador divide um grupo | não |
| Abrir competência; importar demandas e "sem movimento" | sim | não | não | não |
| Adicionar usuário da equipe | qualquer perfil | não | só Fiscal | não |
| Mudar perfil, bloquear, revogar, remover MFA e redefinir senha de outra pessoa | sim | não | não | não |
| Aprovar e revogar acesso de cliente; gerar convite | sim | não | não | não |
| A própria conta: senha, MFA, avisos lidos | sim | sim | sim | sim |

O sistema não tem um botão de **excluir** empresa ou grupo: a empresa é inativada, para guardar o histórico. Só o Administrador faz isso.

## 3. O que mudou em 18/12/2026

| Tarefa | Antes | Agora |
|---|---|---|
| Editar os dados cadastrais da empresa e do grupo | Administrador e Gestor | **Administrador** |
| Importar a planilha de empresas | Administrador e Gestor | **Administrador** |
| Distribuir carteiras e trocar o responsável | Administrador e Gestor | **Administrador** |
| Redefinir senha de Fiscal e de cliente | Administrador e Gestor | **Administrador** |
| Revogar acesso de cliente | Administrador e Gestor | **Administrador** |
| Configurar as rotinas de uma empresa (D353) | só o Administrador | **Administrador e Supervisor** |
| Trabalhar em qualquer carteira | só o Administrador | **Administrador e Supervisor** |

Nenhuma função deixou de existir.

## 4. Notificações

| Aviso | Quem recebe |
|---|---|
| Rotinas atrasadas do escritório, num aviso só por dia | Gestor e Supervisor (D607) |
| Empresa sem movimento há meses e **sem responsável** (ou todas, com a configuração `alertas.semMovimento.notificarGestor` ligada) | Gestor e Supervisor (D607) |
| Da própria conta (senha, acesso) | a própria pessoa |
| Data recomendada, prazo interno, guia vencida, arquivo recebido, recebimento confirmado, comprovante, pedido de nova guia | quem responde pela rotina |

O Gestor (D324) e o Administrador (D607) não podem ser escolhidos como responsáveis; o Supervisor pode. Se uma empresa antiga ainda estiver no nome de um deles, ele recebe os avisos dela até o Administrador trocar o responsável.

Não existe no sistema um aviso próprio de "carteira sem responsável". Isso aparece na Gestão (Ver mais › Carteiras dos fiscais, linha "Sem responsável") e em Empresas (Responsável › "Sem responsável").

## 5. Permissões

As permissões ficam no código (`server/src/modules/acesso/capacidades.ts`), não no banco: **nenhuma migration**. O perfil é um texto validado no código, por isso o Supervisor também não precisou de migration.

| Perfil | Permissões |
|---|---|
| Administrador | todas, menos `aviso.escritorio` (D607) |
| Gestor | `interno.acessar`, `painel.visualizar`, `empresa.visualizar`, `calendario.visualizar`, `arquivo.baixar`, `carteira.visualizarTudo`, `vinculo.visualizar`, `usuario.visualizar`, `indicadores.visualizar`, `aviso.escritorio`, `auditoria.visualizar` |
| Supervisor | as do Fiscal, mais `rotina.reabrir` e `rotina.editarDatas` (D545), `carteira.redistribuir` (D533), `carteira.visualizarTudo`, `empresa.configurarRotinas`, `usuario.visualizar`, `usuario.criarFiscal`, `indicadores.visualizar`, `aviso.escritorio`, `apuracao.desfazer`, `apuracao.justificar` (D541) |
| Fiscal | `interno.acessar`, `painel.visualizar`, `empresa.visualizar`, `calendario.visualizar`, `arquivo.baixar`, `rotina.alterarStatus`, `rotina.observar`, `documento.analisar`, `documento.solicitar`, `entrega.publicar`, `entrega.cancelar`, `conferencia.operar`, `pagamento.conferir`, `apuracao.marcar` |

Permissões novas: `usuario.criarFiscal` (adicionar usuário, só do perfil Fiscal) e `aviso.escritorio` (receber os avisos consolidados; antes eles seguiam a permissão de distribuir carteiras, que a Gestora perdeu).

**Testes:** `server/tests/permissoesPerfis.test.ts` lê todas as rotas do código e chama cada uma com cada perfil; `e2e/66` a `e2e/69`, um roteiro por perfil; `e2e/42-perfil-gestor.spec.ts`, o menu e os números do Gestor.
