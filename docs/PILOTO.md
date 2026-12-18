# Piloto do GCF Conecta — passo a passo de implantação

Para: supervisor do piloto, T.I. e a equipe fiscal que vai operar o portal com as primeiras **5 a 10 empresas reais**.

Este roteiro parte do sistema pronto (Blocos 1 a 9) e lista, na ordem, o que fazer para colocar as empresas do piloto no ar. O que depende de decisão ou de informação do supervisor está marcado como **PENDENTE**. Nenhum valor foi inventado: onde está PENDENTE, o portal ainda não tem o dado.

> **Dados reais só no ambiente do piloto.** As guias e os dados das empresas reais entram **somente** no servidor do piloto. Não use dados reais no computador de desenvolvimento, nos testes, em prints, no git nem em documentação. A pasta local `amostras-das/` fica fora do git e fora do pacote.

---

## 0. O que depende do supervisor (PENDENTE)

| # | Item | Situação | O que falta | Onde entra |
|---|---|---|---|---|
| P1 | **Hospedagem** | **DECIDIDO:** Hostinger + Cloudflare (a mesma infraestrutura do helpdesk). Endereço: `https://conecta.grupoconceitofiscal.app.br` | Confirmar o **tipo de plano** da Hostinger ("Aplicação Node.js" ou VPS) e preencher os dados da conta marcados como `PENDENTE` em `.env.producao.exemplo` (usuário da conta, que define as pastas de dados) | Passo 1; README → "Publicação em produção (Hostinger + Cloudflare)" |
| P2 | **SMTP e remetente** | **PENDENTE** (com a pessoa responsável pelos e-mails) | Servidor, porta, usuário e senha do SMTP; endereço e nome do remetente (`SMTP_FROM`); uma caixa para os testes (`EMAIL_TESTE`) | Passo 1.3 e passo 7 |
| P3 | **Empresas do piloto** | **PENDENTE** | Lista das 5 a 10 empresas: razão social, CNPJ, regime, UF/município, responsável fiscal (da equipe), rotinas de cada uma, e-mails de contato e as pessoas do cliente que vão acessar (nome, e-mail e perfil) | Passos 3 e 4 |
| P4 | **Logo original** | **PENDENTE** | Arquivo original da logo (PNG com fundo transparente ou SVG). Hoje o portal usa a imagem provisória 150x150 | README → "Checklist de produção" (troca em um arquivo só + `npm run favicon`) |

Também ficam com o supervisor: quem será o **Administrador** do portal (primeiro acesso) e a **data de início** do piloto.

---

## 1. Servidor (T.I.)

**Depende de:** P1 (e P2 para o passo 1.3).

1. **Gerar o pacote** no computador de desenvolvimento:
   ```bash
   npm install
   npm run pacote      # → pacote/gcf-conecta-<versão>-<data>.zip
   ```
   O script confere sozinho que o ZIP **não** leva `amostras-das/`, `.env`, bancos `.db`, `storage/`, prints, backups nem `node_modules`; se algo assim entrar, ele para com erro.
2. **Publicar** seguindo o README → "Publicação em produção (Hostinger + Cloudflare)": primeiro o Cloudflare (subdomínio `conecta` com proxy ligado, SSL "Full (strict)" e redirecionamento para HTTPS **só para este endereço**, sem mexer no helpdesk), depois o caminho do plano contratado ("Aplicação Node.js" ou VPS). Comando de início: `npm start` (aplica as migrations e sobe o portal). Uma instância só.
3. **Variáveis de ambiente** (modelo pronto em `.env.producao.exemplo`; troque todo `PENDENTE`):
   - `NODE_ENV=production`, `APP_URL=https://conecta.grupoconceitofiscal.app.br`, `COOKIE_SECURE=true`, `TRUST_PROXY=1`, `ATRAS_DO_CLOUDFLARE=true` (o IP do visitante vem do Cloudflare; sem isso o bloqueio de login e a auditoria veriam o IP do Cloudflare);
   - `CHAVE_CRIPTOGRAFIA` nova, gerada no servidor (guardar no cofre de senhas do escritório);
   - `DATABASE_URL`, `STORAGE_DIR` e `BACKUP_DIR` com caminhos **absolutos fora da pasta da aplicação** (ex.: `/home/<usuário>/dados-conecta/...`). Em produção, o portal **não inicia** se algum deles for relativo ou ficar dentro da pasta da aplicação;
   - `ADMIN_EMAIL`, `ADMIN_NOME`, `ADMIN_SENHA_INICIAL` do primeiro Administrador (apagar `ADMIN_SENHA_INICIAL` depois do primeiro acesso);
   - `ENVIO_EMAILS=desligado` no começo. SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`) e `EMAIL_TESTE`: **PENDENTE P2**;
   - `JOBS_ATIVOS=true` e `BACKUP_AUTOMATICO=true` (backup diário às 01:30), ou agendar `npm run backup` no painel da hospedagem.
4. **Conferir a configuração** no servidor, na pasta da aplicação: `npm run verificar-producao`. Ele lista OK / AVISO / PROBLEMA e nunca mostra segredos. Só siga sem nenhum **PROBLEMA**. O aviso de "ENVIO_EMAILS" só aparece se o e-mail não estiver desligado.
5. **Primeiro acesso:** entrar em `https://conecta.grupoconceitofiscal.app.br/equipe/login` com o Administrador inicial, trocar a senha e ativar o MFA em *Meu perfil*.
6. **Saúde do sistema** (menu do Administrador): banco "Respondendo", disco com espaço, chave de e-mail **DESLIGADO**.
7. **Backup e teste de restauração** antes de cadastrar qualquer empresa real:
   ```bash
   npm run backup
   npm run backup:restaurar -- <pasta-do-backup> --banco /home/<usuário>/dados-conecta/restaurado-teste.db --storage /home/<usuário>/dados-conecta/arquivos-restaurados-teste
   ```
   Tem que terminar com **"Restauração CONFERIDA"**. Depois apague `restaurado-teste.db` e `arquivos-restaurados-teste`. Passo a passo completo: README → "Backup e restauração".
8. **Cópia FORA do servidor (obrigatória antes do piloto):** baixar a pasta de backups (`BACKUP_DIR`) e guardá-la na pasta do Google Drive do escritório "GCF Conecta – Backups" (acesso restrito), **toda semana**, mantendo as 4 últimas semanas. Detalhes: README → "Publicação em produção" → seção 5.

**Pronto quando:**
- `npm run verificar-producao` não mostra nenhum PROBLEMA;
- a Saúde do sistema não mostra nenhum alerta além de "e-mail desligado";
- o teste de restauração deu "CONFERIDA";
- já existe uma cópia dos backups no Google Drive do escritório.

---

## 2. Equipe no portal (Administrador)

1. *Usuários* → criar o **Gestor** e os **Fiscais** do piloto (o portal mostra o link para cada um definir a senha; com e-mail desligado, repasse o link pessoalmente).
2. Pedir a cada um que entre por `/equipe/login`, defina a senha e ative o MFA (ou ligar, em *Configurações*, "Exigir autenticação em dois fatores (MFA) para a equipe interna").
3. *Configurações*: revisar antecedência dos alertas, prazo de guarda, abertura automática da competência (desligada por padrão) e `alertas.semMovimento.meses` (padrão 3).

---

## 3. Cadastro das empresas do piloto (Gestor ou Administrador; os passos 3 e 4, só o Administrador)

**Depende de:** P3.

1. **Empresas → Importar planilha**: baixar o modelo, preencher só as empresas do piloto (**PENDENTE P3**) e importar. A prévia mostra os erros antes de gravar. Para poucas empresas, também dá para usar **Nova empresa**.
   - Preencher o **responsável fiscal** de cada empresa (forma a carteira de cada fiscal).
   - Preencher os **e-mails de contato** (coluna `emails_contato`): servem só para reconhecer o pedido de acesso do cliente, não recebem nada.
   - Preferência de entrega (ex.: "até o dia 10"), quando a empresa tiver.
2. **Grupos** (*Empresas → Grupos*), se alguma empresa do piloto fizer parte de um grupo.
3. **Rotinas:** *Configuração de rotinas → Atribuir em lote* — por exemplo, o DAS para as empresas do Simples Nacional; conferir na ficha de cada empresa (aba de rotinas).
4. **Competência:** *Competências → Abrir competência* do mês do piloto. Isso cria as rotinas e as solicitações de documentos de todas as empresas ativas.

**Pronto quando:** o *Painel de apuração* do mês mostra as empresas do piloto, cada uma com o fiscal certo.

---

## 4. Usuários dos clientes (Administrador)

**Depende de:** P3 (pessoas do cliente) e, para envio por e-mail, P2.

Há dois caminhos — use um dos dois por empresa:

- **Convite:** na ficha da empresa → *Convites* → **Gerar convite** (escolhendo o perfil). Com e-mail desligado, o portal mostra o código/link para repassar ao cliente.
- **Cadastro pelo cliente:** o cliente entra em `https://conecta.grupoconceitofiscal.app.br/login` → *Cadastre-se* → informa o CNPJ e o perfil. O pedido aparece em *Acessos de clientes*; se o e-mail estiver nos contatos da empresa, aparece **"E-mail confere com o cadastro"** e o botão **"Aprovar como Responsável"**.

Perfis do cliente: **Responsável** (vê tudo da empresa), **Financeiro** (guias e documentos disponibilizados, informa pagamento) e **Administrativo** (envia os documentos pedidos). Hoje só o **Administrador** aprova acessos (o Gestor não) — ver D208.

---

## 5. Guias da automação — importar e conferir (Fiscal ou Administrador)

1. A automação de coleta gera as guias na pasta do mês (`<pasta>/<RAZÃO SOCIAL> - MM.AAAA/PREFIXO_<CNPJ>_AAAA-MM.pdf`).
2. **Importar documentos** → *Pasta de documentos* → escolher a pasta → **Enviar e identificar**.
   - **Identificado — aguardando conferência**: a guia entra, mas o cliente **ainda não vê**.
   - **Já importado**: a mesma guia de novo — não duplica.
   - **Empresa não cadastrada**: vai para o relatório (nada é cadastrado sozinho). Empresa fora do piloto pode ser ignorada.
   - **Em conflito / Incompatível / Inválido**: resolver em *Conferência*.
3. **Conferir guias** (menu) → abrir cada guia: o PDF fica ao lado de empresa, CNPJ (mascarado), competência, vencimento e valor → **Conferir e publicar**. Só então o cliente vê a guia e é avisado. Quem conferiu e quando ficam registrados.
4. Rotina em "Aguardando cliente": o fiscal inicia a apuração antes de publicar.
5. Empresas sem movimento (Administrador): **Importar sem movimento** com o `sem_movimento.csv` da automação (formato em `docs/SEM_MOVIMENTO_CSV.md`).

> Clique duplo e duas pessoas conferindo a mesma guia não publicam duas vezes: quem chega depois vê "Já conferida".

---

## 6. Treinamento da equipe

Use o **[Roteiro de verificação](ROTEIRO_VERIFICACAO.md)** como roteiro do treinamento e como aceite: cada pessoa executa a parte do seu perfil, **no celular e no computador**, marca OK / Problema, escreve a observação e assina.

| Sessão | Quem | Duração sugerida | Conteúdo |
|---|---|---|---|
| 1 | Fiscais | 1 h | Painel de apuração (filtros, minha carteira), rotina (status, evidência, sem movimento), publicar entrega, Conferir guias, Análise de documentos, Divergências |
| 2 | Gestor | 45 min | Gestão do escritório, Painel para consulta, Empresas e grupos (cadastro, planilha e distribuição das carteiras), Indicadores, Calendário |
| 3 | Administrador | 1 h | Importações (documentos, demandas, sem movimento), Conferência, competências e rotinas, Usuários, Acessos de clientes e convites, Configurações, **Saúde do sistema**, backup e restauração |
| 4 | Todos | 30 min | Visão do cliente com um usuário de teste (painel, Central de documentos, informar pagamento) e o que responder quando o cliente ligar |

Para treinar sem tocar no piloto, use o ambiente de desenvolvimento com o seed (dados fictícios; usuários e roteiro de 10 minutos no README → "Roteiro de apresentação").

---

## 7. Liberar para os clientes

1. **E-mail em teste:** `ENVIO_EMAILS=teste` com `EMAIL_TESTE` (**PENDENTE P2**). Fazer um convite, uma recuperação de senha e uma publicação de guia; conferir que tudo chegou **só** na caixa de teste.
2. **E-mail ligado:** só depois do teste, `ENVIO_EMAILS=ligado`. O Administrador vê o estado no topo das telas e na Saúde do sistema.
3. Enviar aos clientes do piloto o endereço `https://conecta.grupoconceitofiscal.app.br/login` e, quando for o caso, o convite.
4. **Primeiras semanas:** o Administrador abre a *Saúde do sistema* todo dia (backup das últimas 24 h, erros, disco); o Gestor acompanha a *Visão geral*; a equipe anota dúvidas e problemas (com data, tela e perfil) e repassa ao T.I.

---

## 8. Fora do piloto

Não fazem parte desta etapa: parcelamentos, DIFAL/ISS, monitor de consistência, integração com o Domínio/API, WhatsApp e Lucro Presumido/Real. O PWA e os e-mails (textos e remetente) estão com outras pessoas da equipe.

---

## Checklist final

| # | Item | Responsável | Feito |
|---|---|---|---|
| 1 | Hospedagem decidida (P1: Hostinger + Cloudflare, `conecta.grupoconceitofiscal.app.br`) — falta confirmar o tipo de plano | Supervisor | ☐ |
| 2 | SMTP, remetente e caixa de teste (P2) | Responsável pelos e-mails | ☐ |
| 3 | Lista das empresas do piloto e das pessoas do cliente (P3) | Supervisor | ☐ |
| 4 | Logo original (P4) | Supervisor | ☐ |
| 5 | Cloudflare e Hostinger configurados, `npm run verificar-producao` sem PROBLEMA, Administrador com MFA, Saúde do sistema sem alertas | T.I. | ☐ |
| 6 | Backup diário ligado, **cópia no Google Drive do escritório** e **teste de restauração CONFERIDA** | T.I. | ☐ |
| 7 | Equipe cadastrada e com MFA | Administrador | ☐ |
| 8 | Empresas cadastradas (Gestor); rotinas e competência abertas (Administrador) | Gestor e Administrador | ☐ |
| 9 | Usuários dos clientes com acesso | Administrador | ☐ |
| 10 | Guias importadas e conferidas | Fiscais | ☐ |
| 11 | Roteiro de verificação executado e assinado (celular e computador) | Equipe | ☐ |
| 12 | E-mail testado em `teste` e depois `ligado` | T.I. | ☐ |

Assinatura do supervisor: ______________________________  Data: ____/____/______
