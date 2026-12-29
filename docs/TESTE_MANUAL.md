# Teste manual por perfil — GCF Conecta

Para o T.I. e a equipe testarem o portal no navegador, no computador e no celular. É a versão curta; o passo a passo detalhado, com os dados de demonstração, está em [`ROTEIRO_VERIFICACAO.md`](ROTEIRO_VERIFICACAO.md).

**Antes de começar**

- Tenha uma conta de teste de cada perfil: Administrador, Supervisor, Gestor, Fiscal e Cliente (Responsável). **As senhas não ficam neste arquivo:** peça ao T.I.
- Equipe entra por `/equipe/login`; cliente, por `/login`. No computador, o endereço é `http://localhost:5173`. No celular, use o que o `npm run dev:rede` mostra, no mesmo Wi-Fi.
- Escolha uma **empresa de teste**: ativa, com rotina ligada e o mês aberto, e com a conta do Cliente ligada a ela.
- Tenha dois arquivos PDF de teste, sem dado de cliente: um para ser o "documento do cliente" e outro para ser a "guia".
- Use uma janela anônima para o Cliente. Assim ele e a equipe ficam abertos ao mesmo tempo.
- **Este arquivo é público.** Ao anotar um problema, não escreva nome de empresa, CNPJ nem senha, e não anexe print com dado real.

Marque **OK** ou **Problema**. Achou um problema? Anote o número do passo, o que apareceu e a hora, e siga em frente.

---

## 1. O caminho completo (faça primeiro)

É o teste mais importante: a equipe e o cliente conversando nos dois sentidos.

| # | Quem | O que fazer | O que deve acontecer | Resultado |
|---|---|---|---|---|
| 1.1 | Supervisor | **Distribuição** → buscar a empresa → marcar → escolher o **Fiscal** → **Atribuir** | A empresa passa a mostrar o nome do fiscal | ☐ OK ☐ Problema |
| 1.2 | Fiscal | **Minhas atividades** → tocar na empresa → aba **Pedir ao cliente** → escolher o tipo e pedir | Avisa que o pedido foi enviado, e ele aparece em "Já pedidos nesta rotina" | ☐ OK ☐ Problema |
| 1.3 | Cliente | Deixar o portal aberto, sem tocar | O número do sino aumenta em até 30 segundos | ☐ OK ☐ Problema |
| 1.4 | Cliente | **Início** → tocar no documento pedido → escolher o PDF → confirmar a empresa → **Enviar** | Avisa que enviou. O documento sai da lista e aparece em **Ver o que já enviei**, "Em análise" | ☐ OK ☐ Problema |
| 1.5 | Fiscal | **Análise de documentos** → abrir a empresa → tocar no documento → **Abrir documento** e **Baixar** | É o mesmo arquivo que o cliente enviou | ☐ OK ☐ Problema |
| 1.6 | Fiscal | **Aceitar** | O documento sai da fila. Para o cliente, fica "Aceito" | ☐ OK ☐ Problema |
| 1.7 | Fiscal | **Minhas atividades** → a empresa → **Documentos** → **Anexar** na guia → escolher o PDF → **Publicar para o cliente**, com vencimento de hoje em diante | A guia fica "Disponível ao cliente" | ☐ OK ☐ Problema |
| 1.8 | Cliente | **Documentos** → **Pagar guias** → abrir ou baixar a guia | É o mesmo arquivo. Só depois de abrir aparece **Confirmar recebimento** | ☐ OK ☐ Problema |
| 1.9 | Cliente | **Confirmar recebimento** | Mostra quem confirmou e quando | ☐ OK ☐ Problema |
| 1.10 | Cliente | **Enviar comprovante** na guia | Sem o arquivo, o botão não funciona; com ele, "Comprovante anexado", e o botão some | ☐ OK ☐ Problema |
| 1.11 | Fiscal | **Minhas atividades** → "Comprovantes para dar baixa" → **Dar baixa** | Sai da lista. O cliente vê "Pagamento verificado" | ☐ OK ☐ Problema |

**Quando o documento vem errado:** repita 1.2 e 1.4. No 1.5, use **Pedir complemento** e escolha o motivo na lista (ou "Outro motivo", para escrever). O cliente vê o motivo no Início e envia de novo.

---

## 2. Administrador

| # | O que fazer | O que deve acontecer | Resultado |
|---|---|---|---|
| 2.1 | Entrar e ver o menu | Entra em **Empresas**. O menu só tem o cadastro e o que é técnico, com **Importar**, **Tipos de entrega** e **Configurações**. Não tem Gestão, Conferência, Análise de documentos, Calendário nem "Distribuição" (D607) | ☐ OK ☐ Problema |
| 2.2 | Abrir `/interno/distribuicao` pelo endereço | A tela abre: ele continua com acesso | ☐ OK ☐ Problema |
| 2.3 | **Empresas** → abrir uma ficha → **Editar** → mudar o telefone e salvar; depois voltar ao que era | Salva e mostra a mudança | ☐ OK ☐ Problema |
| 2.4 | **Tipos de entrega** → escolher uma tributação | A lista mostra só os tipos dela | ☐ OK ☐ Problema |
| 2.5 | **Usuários** → criar uma pessoa de teste, com e-mail de teste; depois, bloquear | Aparece o link para definir a senha. Bloqueada, a pessoa não entra | ☐ OK ☐ Problema |
| 2.6 | **Empresas** → abrir uma ficha → **Abrir a janela do mês** | A janela da equipe abre por cima da ficha, para agir numa emergência; fechar volta à ficha (D607) | ☐ OK ☐ Problema |
| 2.7 | **Auditoria** | Mostra quem fez cada ação do caminho completo, com data e hora | ☐ OK ☐ Problema |

## 3. Supervisor

| # | O que fazer | O que deve acontecer | Resultado |
|---|---|---|---|
| 3.1 | Entrar e ver o menu | Tem **Distribuição** e **Conferência**. Não tem Importar nem Tipos de entrega | ☐ OK ☐ Problema |
| 3.2 | Abrir `/interno/importar` e `/interno/tipos-entrega` pelo endereço | "Você não tem acesso a esta tela" | ☐ OK ☐ Problema |
| 3.3 | **Distribuição** → buscar um grupo (ex.: `G10`) → marcar → atribuir | Todas as empresas do grupo vão para o fiscal escolhido | ☐ OK ☐ Problema |
| 3.4 | Marcar só uma empresa de um grupo que é de outro fiscal → atribuir | Aparece o alerta de conflito, e nada muda antes da escolha. Só o Administrador divide um grupo | ☐ OK ☐ Problema |
| 3.5 | **Minhas atividades** → trocar o **Responsável** | Mostra as empresas de todos os fiscais ou só as do escolhido | ☐ OK ☐ Problema |
| 3.6 | Ficha de uma empresa → **Rotinas** → **Editar** uma rotina e salvar; depois voltar ao que era | Salva. Não há botão para editar o cadastro da empresa | ☐ OK ☐ Problema |
| 3.7 | Publicar uma guia com vencimento de ontem | Pede a justificativa. Publica e avisa que o cliente não vê a guia nem foi avisado | ☐ OK ☐ Problema |
| 3.8 | **Usuários** → **Novo fiscal** | Só cria o perfil Fiscal | ☐ OK ☐ Problema |
| 3.9 | **Minhas atividades** → uma empresa com passos feitos → **Linha do tempo** → **Desfazer** | Só o último passo feito tem o botão, e ele pede o motivo | ☐ OK ☐ Problema |

## 4. Gestor

O Gestor só consulta: **nenhuma tela dele pode ter botão que grave.**

| # | O que fazer | O que deve acontecer | Resultado |
|---|---|---|---|
| 4.1 | Entrar e ver o menu | Gestão do escritório, Empresas, Calendário, Indicadores, Usuários, Acessos de clientes e Auditoria | ☐ OK ☐ Problema |
| 4.2 | **Gestão do escritório** → tocar em **Atrasadas** | A lista mostra só as atrasadas, com o mesmo número do cartão | ☐ OK ☐ Problema |
| 4.3 | **Empresas** → abrir uma ficha → **Rotinas** | Mostra tudo com o aviso "Só consulta", sem Editar nem Adicionar | ☐ OK ☐ Problema |
| 4.4 | **Usuários** e **Acessos de clientes** | Vê as listas, sem criar, bloquear, aprovar nem redefinir senha | ☐ OK ☐ Problema |
| 4.5 | Abrir `/interno/documentos`, `/interno/conferencia` e `/interno/distribuicao` pelo endereço | "Você não tem acesso a esta tela" | ☐ OK ☐ Problema |

## 5. Fiscal

| # | O que fazer | O que deve acontecer | Resultado |
|---|---|---|---|
| 5.1 | Entrar e ver o menu | Minhas atividades, Análise de documentos, Calendário e Empresas. Não tem Conferência, Importar nem Usuários | ☐ OK ☐ Problema |
| 5.2 | **Empresas** | Aparecem **só** as empresas da carteira dele | ☐ OK ☐ Problema |
| 5.3 | Copiar o endereço da ficha de uma empresa de outro fiscal (entrando como Supervisor) e abrir como Fiscal | Não encontra a empresa e não mostra nenhum dado dela | ☐ OK ☐ Problema |
| 5.4 | **Minhas atividades** → uma empresa → **Linha do tempo** → **Feito** num passo | O passo mostra quem marcou e quando. Não há "Desfazer" | ☐ OK ☐ Problema |
| 5.4a | Na mesma janela, aba **Rotina** | Vencimento, prazo interno e responsável numa linha. Não há "Editar datas" | ☐ OK ☐ Problema |
| 5.5 | **Análise de documentos**, com documentos de mais de uma empresa | Um bloco por empresa, com número, grupo e CNPJ, que abre e fecha | ☐ OK ☐ Problema |
| 5.6 | Publicar uma guia com vencimento de ontem | O botão fica desabilitado, com a explicação | ☐ OK ☐ Problema |
| 5.7 | Abrir `/interno/conferencia` pelo endereço | "Você não tem acesso a esta tela" | ☐ OK ☐ Problema |

## 6. Cliente (Responsável)

| # | O que fazer | O que deve acontecer | Resultado |
|---|---|---|---|
| 6.1 | Entrar com notificação não lida | A janela pede para ler cada uma: "Li e estou ciente" | ☐ OK ☐ Problema |
| 6.2 | **Início** | O nome da **própria** empresa, os documentos pedidos, o andamento do mês e os cartões. O número de cada cartão é igual ao da lista que ele abre | ☐ OK ☐ Problema |
| 6.3 | **Calendário** → tocar num dia preenchido | Abre uma janela com os itens daquele dia | ☐ OK ☐ Problema |
| 6.4 | Sino → **Marcar como lida**; depois **Marcar todas como lidas** | O número do sino diminui e some | ☐ OK ☐ Problema |
| 6.5 | Copiar o endereço da página de **outra** empresa de teste (entrando como o cliente dela) e abrir com esta conta | Não abre e não mostra nenhum dado da outra empresa | ☐ OK ☐ Problema |
| 6.6 | Abrir `/interno` pelo endereço | Não entra na área da equipe | ☐ OK ☐ Problema |
| 6.7 | Tentar enviar um arquivo que não é PDF nem imagem (ex.: `.exe`) | Mensagem clara em português; nada é enviado | ☐ OK ☐ Problema |

O 6.5 é **o mais importante desta parte**: se aparecer qualquer dado de outra empresa, pare o teste e avise o T.I. na hora.

---

## 7. No celular

Repita com o Cliente e com o Fiscal, no iPhone e, se der, num Android.

| # | O que fazer | O que deve acontecer | Resultado |
|---|---|---|---|
| 7.1 | Percorrer todos os itens da barra de baixo e do **Menu** | Nada cortado, nada por cima do texto, e a tela não anda para o lado | ☐ OK ☐ Problema |
| 7.2 | Pedir um documento com um título comprido sem espaços (ex.: 60 letras "h") e ver no Início, em Notificações e na Análise | O texto quebra dentro da tela. Em Notificações, "Marcar como lida" fica embaixo, em linha própria | ☐ OK ☐ Problema |
| 7.3 | Bloquear o celular, fazer um pedido pelo computador e desbloquear | O sino mostra o pedido logo que a tela volta | ☐ OK ☐ Problema |
| 7.4 | Enviar um documento tirando uma foto | Chega na Análise e abre | ☐ OK ☐ Problema |
| 7.5 | Baixar e abrir uma guia | O PDF abre | ☐ OK ☐ Problema |

## 8. Ao terminar

- **Sair** em todas as contas.
- Desfazer o que foi mudado só para testar: a pessoa criada em 2.5 fica bloqueada, e a empresa volta para o fiscal certo.
- Encerrar o `npm run dev:rede`, para o portal deixar de abrir na rede do escritório.
- Passar ao T.I. a lista dos passos com "Problema".

| Data | Quem testou | Perfis | Aparelhos | Problemas (números dos passos) |
|---|---|---|---|---|
| | | | | |
