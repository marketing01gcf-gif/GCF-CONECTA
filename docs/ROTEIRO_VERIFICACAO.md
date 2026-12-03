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
| 1.1 | Abrir `/login` e entrar | Abre o painel da **Empresa Alfa** | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 1.2 | Ver os cartões do painel | Números de pendências, guias e documentos aparecem; nada cortado na tela | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 1.3 | Abrir uma guia disponibilizada e baixar o PDF | O PDF abre ou baixa; a guia mostra vencimento e valor | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 1.4 | Informar o pagamento de uma guia e anexar um comprovante (PDF ou foto) | Mensagem de sucesso; a guia passa a "Pagamento informado" | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 1.5 | Central de documentos → enviar um documento pedido | Barra de envio chega a 100%; o documento aparece como enviado | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 1.6 | Tentar enviar um arquivo vazio ou um arquivo que não é PDF/imagem | Mensagem clara em português (sem código técnico); nada é enviado | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 1.7 | Calendário | Mostra os vencimentos da Alfa | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 1.8 | Notificações (sino) | Lista abre; marcar como lida funciona | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 1.9 | Tentar abrir `/interno` pelo endereço | Não entra na área da equipe | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 1.10 | Sair | Volta para a tela de login | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |

## 2. Cliente — Financeiro (`financeiro@alfa.local`)

| # | Passo | Resultado esperado | Celular | Computador | Observação |
|---|---|---|---|---|---|
| 2.1 | Entrar por `/login` | Vê as empresas **Alfa e Beta** | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 2.2 | Abrir uma guia e baixar o PDF | Funciona | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 2.3 | Informar o pagamento com comprovante | Funciona; a guia muda de situação | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 2.4 | Central de documentos | Mostra **só** os "Disponibilizados pelo escritório" (não há botão de enviar documento pedido) | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 2.5 | Sair | Volta para o login | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |

## 3. Cliente — Administrativo (`administrativo@alfa.local`)

| # | Passo | Resultado esperado | Celular | Computador | Observação |
|---|---|---|---|---|---|
| 3.1 | Entrar por `/login` | Abre a Empresa Alfa | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 3.2 | Central de documentos → enviar um documento pedido | Funciona | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 3.3 | Procurar guias para pagar | **Não** aparecem guias nem botão de informar pagamento | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 3.4 | Sair | Volta para o login | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |

## 4. Equipe — Fiscal (`fiscal1@gcf.local`, Ana)

| # | Passo | Resultado esperado | Celular | Computador | Observação |
|---|---|---|---|---|---|
| 4.1 | Entrar por `/equipe/login` | Abre o **Painel** com a carteira da Ana | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.2 | Filtrar o painel (status, competência, "Sem movimento há 3+ meses") | A lista muda; o número de filtros ativos aparece | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.3 | Abrir uma rotina da Alfa e mudar o status | Status muda e aparece no histórico | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.4 | Na rotina, marcar "sem movimento" com motivo e depois desmarcar | Os dois ficam registrados com o motivo | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.5 | Conferir guias: abrir uma guia "Aguardando conferência" | PDF ao lado dos dados; CNPJ mascarado | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.6 | Na mesma lista, ver uma guia da carteira do Bruno (as guias de demonstração são dele) | Aparece o selo "Fora da sua carteira" e a Ana não consegue publicar | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.7 | Abrir uma rotina da carteira do Bruno (ex.: Gama) | Pode ver, mas não consegue alterar (mensagem clara) | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.8 | Tentar abrir Configurações, Importar empresas ou Saúde do sistema (`/saude`) | Não aparece no menu; pelo endereço, mensagem de sem permissão (a lista de Usuários aparece só para consulta) | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.9 | Sair | Volta para o login da equipe | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |

## 5. Equipe — Gestor (`gestor@gcf.local`)

| # | Passo | Resultado esperado | Celular | Computador | Observação |
|---|---|---|---|---|---|
| 5.1 | Entrar por `/equipe/login` | Abre o Painel com todas as carteiras | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.2 | Visão geral → Gestão do escritório | Cartões carregam em até 2 segundos; aparece "Empresas sem movimento há 3+ meses" | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.3 | Empresas → abrir uma ficha e editar um dado (ex.: telefone) | Salva; aparece mensagem de sucesso | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.4 | Importar documentos (lote) com uma guia de teste | Prévia mostra o resultado; reimportar a mesma guia mostra "Já importado" | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.5 | Importar sem movimento com o modelo `sem_movimento.csv` | Prévia com CNPJ mascarado; confirmar funciona | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.6 | Acessos de clientes → ver os pedidos pendentes | Vê os pedidos; **não** aparece o botão de aprovar (aprovar é só do Administrador) | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.7 | Tentar abrir Configurações ou Saúde do sistema (`/saude`); em Usuários, procurar "Novo usuário interno" | Configurações e Saúde não aparecem no menu (pelo endereço, sem permissão); Usuários abre só para consulta, sem o botão de criar | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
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
| 6.7 | Conferir guias → clicar **duas vezes seguidas** em "Conferir e publicar" | Publica **uma vez só** (nada duplicado) | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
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
