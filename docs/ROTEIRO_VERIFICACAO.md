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
| 1.2 | Ver o painel | Cabeçalho com razão social, CNPJ e **regime**; cartões por etapa (Enviar documentos, Escritório trabalhando, Guia disponível, Concluídas, Atrasadas); cada rotina mostra a etapa e o **próximo passo**. Não aparece "Aguardando cliente" nem outro status interno; nada cortado na tela | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 1.2a | Abrir uma rotina que ainda espera documento | "Etapa 1 de 4 — **Enviar documentos**", o que falta ("Faltam N documentos: …") e o botão **Enviar agora**; sem linha do tempo vazia | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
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
| 4.1 | Entrar por `/equipe/login` | Abre **"Minha carteira — o que fazer hoje"**, só com a carteira da Ana; o cabeçalho mostra **"Ana · Fiscal"** | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.1a | Em "Minha carteira", tocar no botão de um item (ex.: **Resolver**, **Conferir**, **Abrir rotina**) | Abre a tela certa, já no item | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.1b | Ver o menu | Seções **Dia a dia** (Minha carteira, Painel de apuração, Conferência, Análise de documentos, Divergências, Calendário), **Cadastros** (Empresas) e **Importar**. **Não** aparecem Usuários, Acessos de clientes nem Administração | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.2 | **Painel de apuração** → filtrar (status, competência, "Sem movimento há 3+ meses") | A lista muda; o número de filtros ativos aparece | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.3 | Abrir uma rotina da Alfa e mudar o status | Status muda e aparece no histórico | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.4 | Na rotina, marcar "sem movimento" com motivo e depois desmarcar | Os dois ficam registrados com o motivo | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.5 | **Conferência** → aba **Guias para publicar**: abrir uma guia "Aguardando conferência" | PDF ao lado dos dados; CNPJ mascarado | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.6 | Na mesma lista, ver uma guia da carteira do Bruno (as guias de demonstração são dele) | Aparece o selo "Fora da sua carteira" e a Ana não consegue publicar | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.7 | Abrir uma rotina da carteira do Bruno (ex.: Gama) | Pode ver, mas não consegue alterar (mensagem clara) | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.8 | Tentar abrir Configurações, Saúde do sistema (`/saude`), Usuários (`/interno/usuarios`) ou Acessos de clientes (`/interno/vinculos`) | Não aparecem no menu; pelo endereço, Usuários e Acessos de clientes voltam para "Minha carteira" e as outras mostram que não há permissão. Em **Importar** só existe a aba **Documentos** | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.8a | Abrir a ficha de uma empresa da carteira → aba de usuários | Vê quem acessa a empresa, **sem** botões de aprovar, revogar ou redefinir senha | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 4.9 | Sair | Volta para o login da equipe | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |

## 5. Equipe — Gestor (`gestor@gcf.local`)

| # | Passo | Resultado esperado | Celular | Computador | Observação |
|---|---|---|---|---|---|
| 5.1 | Entrar por `/equipe/login` | Abre a **Gestão do escritório** (todo o escritório); o cabeçalho mostra **"Gabriela · Gestor(a)"** | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.2 | Na Gestão do escritório: reconciliação, **Carteiras dos fiscais** e "Empresas sem movimento há 3+ meses" | Carregam em até 2 segundos; tocar no nome de um fiscal abre o Painel de apuração com a carteira dele | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.2a | Ver o menu | Seções **Dia a dia**, **Cadastros** (Empresas, Rotinas, Competências), **Importar**, **Acompanhamento** e **Administração** (Usuários, Acessos de clientes, Auditoria) | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.3 | **Empresas** → ver as colunas **Regime** e **Inscrições** (IE e IM; "—" quando vazias) → abrir uma ficha | No topo da ficha: CNPJ, regime, inscrição estadual, inscrição municipal, município/UF e responsável fiscal; **Editar** → mudar a IE ou a IM → salva com mensagem de sucesso | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.4 | **Importar** → aba **Documentos** (lote) com uma guia de teste | Prévia mostra o resultado; reimportar a mesma guia mostra "Já importado" | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.5 | **Importar** → aba **Sem movimento** com o modelo `sem_movimento.csv` | Prévia com CNPJ mascarado; confirmar funciona | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.6 | Acessos de clientes → ver os pedidos pendentes | Vê os pedidos; **não** aparece o botão de aprovar (aprovar é só do Administrador) | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.6a | **Usuários** → **Redefinir senha** de um Fiscal (ou, em Acessos de clientes, de um cliente) → **Gerar senha temporária** | A senha aparece **uma vez**, com **Copiar**; entrando com ela, a pessoa é obrigada a criar uma senha nova. Nas linhas de Administrador, de outro Gestor e na sua própria **não** aparece o botão | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
| 5.7 | Tentar abrir Configurações ou Saúde do sistema (`/saude`); em Usuários, procurar "Novo usuário interno" | Configurações e Saúde não aparecem no menu (pelo endereço, sem permissão); Usuários abre sem o botão de criar | ☐ OK ☐ Problema | ☐ OK ☐ Problema | | ☐ OK ☐ Problema | ☐ OK ☐ Problema | |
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
