# API interna — GCF Conecta

API REST/JSON servida pelo mesmo processo Node, em `/api`. Ela é usada pela interface web e foi organizada para servir também a integrações futuras.

## Convenções

| Item | Regra |
|---|---|
| Autenticação | Cookie de sessão `gcf_sid` (httpOnly, SameSite=Lax; `Secure` em produção). O login cria a sessão; o logout a remove. |
| CSRF | Todo `POST/PUT/PATCH/DELETE` exige o header `X-CSRF-Token`, obtido em `GET /api/auth/csrf` (o mesmo valor fica num cookie httpOnly). |
| Atividade passiva | Requisições de fundo devem enviar `X-Atividade-Passiva: 1` para **não** renovar a inatividade da sessão. |
| Formato | JSON UTF-8. Uploads em `multipart/form-data`, com o arquivo no campo `arquivo`. |
| Datas | Instantes em ISO 8601 UTC. Datas "somente dia" (prazos, vencimentos) vêm como `AAAA-MM-DDT00:00:00.000Z` e são enviadas como `AAAA-MM-DD`. |
| Competência | `AAAA-MM` (ex.: `2026-11`). |
| Valores | Monetários em **centavos** (`valorCentavos`). |
| CNPJ | 14 caracteres sem máscara, maiúsculos (aceita CNPJ alfanumérico). A entrada aceita máscara. |
| Paginação | Query `pagina` (padrão 1) e `porPagina` (padrão 25, máx. 200). Resposta: `{ itens, total, pagina, porPagina }`. |
| Erros | `{ "erro": "mensagem em português", "codigo": "CODIGO", "detalhes"?: [...] }`. |

**Códigos HTTP:** 400 dados inválidos · 401 sem sessão (`NAO_AUTENTICADO`, `SESSAO_EXPIRADA`, `MFA_REQUERIDO`, `LOGIN_INVALIDO`) · 403 sem permissão, CSRF inválido ou login pela tela errada (`CONTEXTO_INCORRETO`) · 404 não encontrado (**também** quando o recurso é de outra empresa) · 409 conflito · 413 arquivo grande demais · 422 regra de negócio (`TRANSICAO_INVALIDA`, `MFA_CONFIGURACAO_OBRIGATORIA`, `CNPJ_DE_OUTRA_EMPRESA`...) · 429 muitas tentativas.

**Permissões:** cada rota declara a *capability* exigida (ver `server/src/modules/acesso/capacidades.ts`).
- Rotas `/api/cliente/empresas/:empresaId/...` validam o `empresaId` contra os vínculos **aprovados** do usuário (middleware `requireEmpresaAccess`). Os recursos são sempre buscados com `empresaId` **e** `id` juntos.
- Rotas `/api/interno/...` exigem usuário interno e a capability do perfil.
- **Perfis da equipe** (D600–D605): `ADMIN` (tudo), `GESTOR` (só leitura), `SUPERVISOR` (o trabalho do Fiscal em todas as carteiras, `empresa.configurarRotinas`, `entrega.configurarTipos` e usuários novos do perfil Fiscal) e `FISCAL` (a própria carteira). `empresa.gerenciar`, `empresa.importar`, `grupo.gerenciar`, `carteira.redistribuir`, `usuario.gerenciar`, `usuario.redefinirSenha`, `vinculo.aprovar`, `vinculo.revogar` e as configurações são só do Administrador.
- **Perfil do Gestor** (D319–D325, D601): só leitura. **Toda escrita** de `/api/interno` responde **403** para ele, além das consultas das telas de operação: conferência, guias importadas, fila de documentos, lotes. `responsavelId` / `responsavelFiscalId` de um Gestor → **400** (D324). A lista por permissão está em `docs/PERFIL_GESTOR.md`.
- **Carteira do Fiscal** (D252–D255): o Fiscal vê e opera **só** a própria carteira. `carteira.visualizarTudo` é de Gestor, Supervisor e Administrador; a configuração `carteira.fiscalVisualizaTodas` deixou de existir.
  - **Empresa** da carteira: o Fiscal responde por ela ou por alguma rotina dela.
  - **Rotina** da carteira: o Fiscal responde por ela ou pela empresa dela.
  - Recurso de outra carteira → **404**, como no isolamento entre empresas. Vale para rotina, empresa e ficha, arquivo, guia e pagamento, pedido de documento, item da conferência, grupo e pedido do cliente.
  - Ações em lote respondem "não encontrada", sem título nem empresa.
  - Nas listas e contagens, `responsavelId` e `minhaCarteira=false` são ignorados para o Fiscal, e `GET /equipe` devolve só ele.
- **Isolamento entre empresas** (D164–D170): recurso de outra empresa → **404** (nunca 403, para não revelar que existe); 403 só quando a empresa é da pessoa e o perfil não tem a permissão. O perfil vale por empresa e o acesso é recalculado a cada pedido (vínculo removido perde o acesso no pedido seguinte). CNPJ em mensagens e auditoria vai **oculto** (`12.***.***/****-95`).

---

## Saúde
| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/saude` | Verificação de disponibilidade (sem autenticação). |
| POST | `/api/erros-tela` | Registro de erro de tela (Bloco 9). Sem login (o erro pode acontecer no login), com CSRF e limite de 10 registros a cada 30 min por IP. Corpo `{ mensagem (1–2000), detalhe? (≤8000), rota? (≤500) }` → **204**. A rota é limpa antes de gravar (token, e-mail e CNPJ mascarados). |

### Sistema (Bloco 9 — só Administrador, capability `sistema.saude`)
| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/interno/sistema/saude` | `{ geradoEm, ok, atencao[], banco { ok, latenciaMs, bytes, empresas, usuarios, erro }, disco { ok, totalBytes, livreBytes, percentualLivre, erro }, backup { ultimo, automatico, manter, ok }, email { modo, saem, smtpConfigurado, emailTeste, origem, descricao }, erros { horas, total, porOrigem, itens[] }, servidor { iniciadoEm, ambiente, node, memoriaMb, jobsAtivos } }` |
| GET | `/api/interno/sistema/envio-emails` | Estado da chave `ENVIO_EMAILS` (`desligado` \| `teste` \| `ligado`) para o aviso do topo |

Erros 500 respondem `{ erro: "Algo deu errado do nosso lado…", codigo: "ERRO_INTERNO" }` (nunca a mensagem técnica) e ficam no registro de erros (90 dias). Envio de arquivo que o servidor não consegue ler → 400 `ENVIO_INVALIDO`; corpo grande demais → 413. Clique duplo / duas pessoas: publicar o mesmo arquivo na mesma rotina em 2 min → 409; disponibilizar o que já foi disponibilizado → 422; enviar de novo o mesmo arquivo do cliente em 2 min → 409.

## Autenticação — `/api/auth`
| Método | Rota | Corpo / observações |
|---|---|---|
| GET | `/csrf` | `{ csrfToken }` |
| POST | `/cadastro` | `{ nome, email, telefone?, senha, aceiteTermos: true }`. Já cria a sessão. |
| POST | `/login` | `{ email, senha, contexto? }` → `{ mfaRequerido }`. `contexto`: `CLIENTE` (padrão, tela `/login`) ou `EQUIPE` (tela `/equipe/login`). Senha certa na tela errada → 403 `CONTEXTO_INCORRETO` com `detalhes: { contextoCerto, rota }`, sem sessão e sem contar como tentativa falha. |
| POST | `/mfa/verificar` | `{ codigo }`: segunda etapa do login |
| POST | `/logout` | — |
| GET | `/me` | Usuário, capabilities internas, empresas acessíveis (com perfis e capabilities por empresa), `mfaPendente`, `mfaConfiguracaoObrigatoria`, `termoAtualizado`. O portal do cliente chama a cada minuto com `X-Atividade-Passiva: 1`, que não renova a sessão (D407) |
| POST | `/termo/aceitar` | Aceita a versão vigente do termo |
| POST | `/senha/esqueci` | `{ email }`: resposta sempre neutra |
| POST | `/senha/redefinir` | `{ token, senha }` → `{ mensagem, rotaLogin }`: encerra todas as sessões; `rotaLogin` é a tela de login do usuário (`/login` ou `/equipe/login`) |
| POST | `/senha/alterar` | `{ senhaAtual, novaSenha }`: encerra as outras sessões |
| POST | `/email/enviar-confirmacao` | (logado) envia/reenvia o link de confirmação do e-mail (clientes) → `{ enviado, jaConfirmado, mensagem }`. O link anterior deixa de valer. |
| POST | `/email/confirmar` | `{ token }` (público) → `{ confirmado, jaConfirmado, mensagem }`; link inválido/expirado → 422 `TOKEN_INVALIDO`. Com `vinculo.aprovarAutomaticoPorEmail` ligada, reavalia os pedidos em análise do usuário. `/me` traz `usuario.emailConfirmado`. |
| POST | `/mfa/configurar` | → `{ segredo, url, qrCode }` |
| POST | `/mfa/ativar` | `{ codigo }` |
| POST | `/mfa/desativar` | `{ senha, codigo }` |

## Notificações — `/api/notificacoes` (próprio usuário)
Cliente (usuário externo): todas as rotas aceitam `?empresaId=` — a **empresa aberta**. Valem os avisos dessa empresa mais os gerais da conta (sem empresa); sem `empresaId`, só os gerais. Empresa sem vínculo ativo (outra empresa ou vínculo removido) → **404**. Equipe: todas as suas notificações, como antes (D166).

| Método | Rota | Descrição |
|---|---|---|
| GET | `/` | Lista paginada (`naoLidas=true` opcional) + `naoLidas`. Cada item traz `empresa` (`{ id, razaoSocial }`, ou `null` no aviso geral) |
| GET | `/contagem` | `{ naoLidas }` (cliente: só da empresa aberta + gerais) |
| POST | `/:id/lida` | Marca como lida. 404 se for de outra pessoa ou (cliente) de empresa sem acesso atual |
| POST | `/ler-todas` | Marca todas como lidas (cliente: as da empresa aberta + gerais) |

**Confirmação de leitura do cliente (D276–D278):** `POST /api/cliente/empresas/:empresaId/notificacoes/:id/confirmar-leitura` → `{ id, lidaEm, leituraConfirmadaEm }`. Marca como lida, grava `leituraConfirmadaEm` e audita `notificacao.leitura_confirmada`. Só vale para aviso do próprio usuário e da empresa `:empresaId`; outra pessoa, outra empresa ou aviso inexistente → **404**. É idempotente. Para a equipe, o JSON da rotina interna traz `leiturasCliente: [{ id, titulo, criadoEm, usuario: { id, nome }, lidaEm, leituraConfirmadaEm, itensIds }]`, com os avisos de cliente ligados à rotina (`rotinaIds`) e aos itens (`itensIds`, guias ou pedidos).

**Mensagem positiva ao cliente em dia (D615):** sem rota nova. Dois avisos do tipo `SISTEMA`, da empresa do evento (`empresaId` preenchido, `link` para `/empresas/:empresaId?competencia=AAAA-MM`), cada um no máximo uma vez por empresa e por mês: "Recebemos todos os documentos de MM/AAAA", criado em `POST /api/cliente/empresas/:empresaId/solicitacoes/:solicitacaoId/arquivos` quando era o último pedido que dependia do cliente; e "MM/AAAA concluído, sem pendências", criado quando o mês fecha, em `POST /api/interno/entregas/:id/pagamento/confirmar`, na confirmação de recebimento do cliente, ou no envio e no aceite de documento. As respostas dessas rotas não mudaram.

## Cliente — `/api/cliente` (somente usuários externos)
| Método | Rota | Capability | Descrição |
|---|---|---|---|
| POST | `/vinculos/solicitar` | — | `{ cnpj, codigo?, perfilSolicitado? }` → `APROVADO` (código válido) ou `SOLICITADO` (resposta neutra) |
| GET | `/vinculos` | — | Minhas solicitações e vínculos |
| GET | `/empresas` | — | Empresas autorizadas + resumo da competência mais recente |
| GET | `/empresas/:empresaId` | `empresa.visualizar` | Dados da empresa e perfis |
| GET | `/empresas/:empresaId/competencias` | `empresa.visualizar` | Competências com rotinas |
| GET | `/empresas/:empresaId/dashboard?competencia=` | `rotina.visualizar` | Cartões e rotinas (sem dados internos); `andamento` (D526) = `{ percentual, frase }` do mês, ou `null`; `resumo.pagamentosPendentes` e `resumo.guiasVencidas` e a lista `pagamentos` (guias sem pagamento informado de todas as competências). Bloco 7: `painel` (todas as competências) = `documentosRecentes` (6 últimas entregas disponibilizadas, com `visualizada` e `tipoNome`, D508; vazio sem `entrega.visualizar`), `prazos` (30 dias; desde D245 só o que veio da equipe: `PRAZO_DOCUMENTOS` = pedidos de documento criados pela equipe, pendentes, no prazo do pedido ou, sem ele, na data da rotina (D351), com `atrasado`, só com `documento.visualizar`; `GUIA_VENCE` = guias publicadas sem pagamento informado, só com `entrega.visualizar`; os prazos automáticos das rotinas não entram; desde a D400, até 100 itens, antes 8), `pendencias` (`documentosPendentes`, `complementosSolicitados` e, desde D295, `competencia` = a mais recente com pedido pendente, "AAAA-MM", ou `null`; o bloco é `null` sem `documento.visualizar`) e `solicitacoes` (`pedidos` de nova guia — só `entrega.visualizar`; `enviosAvulsos` — só `documento.visualizar`). Bloco 8.6: `resumo.documentosNovos` (todas as competências; 0 sem `entrega.visualizar`), `documentosNovos` em cada rotina, `novo` em cada entrega e em `documentosRecentes` (disponibilizado e ainda não visualizado nem baixado; substituído não conta). Ver o painel não registra visualização. Cada rotina traz `prazoEnvio` (D351: até quando enviar os documentos; o prazo do pedido obrigatório mais próximo ou, sem ele, a data da rotina) e `documentosEmAtraso`, calculado por esse prazo. `inicioPrevisto` não vai para o cliente. Os números do Início e as listas que eles abrem saem desta resposta, pelas funções de `shared/inicioCliente.ts` (D400): quem mudar o formato combina com o Dev 1. |
| GET | `/empresas/:empresaId/rotinas/:rotinaId` | `rotina.visualizar` | Detalhe, linha do tempo, solicitações e entregas **disponibilizadas**; `etapaReal` (EM_PREPARACAO, ENVIADO, VISUALIZADO, RECEBIDO, PAGAMENTO_PENDENTE, PAGO). Cada entrega traz `tipoNome` (D508: o nome que o cliente lê, como "Guia DAS"; nas antigas, "Guia"), `substituida`, `vencida`, `bloqueio` e, nas guias, `pagamento` (`status`, `data`, `recusaMotivo`, `podeInformar`, `podeAnexar`, `podePedirNovaGuia`, `pedidoNovaGuiaEm`, `comprovantes` e, desde a D356, `prazoComprovante` (vencimento + 5 dias; `null` quando não falta comprovante) e `comprovanteAtrasado`). Abrir o detalhe registra "visualizado" (perfis com `entrega.visualizar`); o `novo` de cada entrega vem com o estado de **antes** desta visita (o selo aparece nesta visita e some na próxima). Cada solicitação traz `prazoEnvio` (D351; `null` se não falta enviar). `documentosPrevistos` (D408) = `[{ tipo, nome, situacao, rotinaId }]`, o que o cliente recebe na apuração; `situacao`: `DISPONIVEL`, `A_ENVIAR`, `DEPOIS_DO_PAGAMENTO`, `DEBITO_EM_CONTA` ou `NAO_HA` (nunca o que está só preparado); vazio sem `entrega.visualizar`. |
| POST | `/empresas/:empresaId/rotinas/:rotinaId/confirmar` | `entrega.confirmar` | Confirma o recebimento (todas as entregas ativas). Ajustes do supervisor (D244): exige todas as entregas **abertas** pelo cliente (senão 422) |
| POST | `/empresas/:empresaId/entregas/:entregaId/confirmar` | `entrega.confirmar` | Confirma o recebimento de **uma** guia/documento (D244). Só entrega disponibilizada da empresa do acesso (de outra empresa → **404**); só depois de aberta (pré-visualizada ou baixada pelo cliente; senão **422**). Grava quem, data/hora e IP e audita `entrega.recebimento_confirmado`; repetir, mesmo ao mesmo tempo (D405), devolve `jaConfirmada: true` com os dados da primeira. Com todas as entregas válidas confirmadas, a rotina passa a `RECEBIMENTO_CONFIRMADO`. → `{ confirmadaEm, confirmadaPor, rotinaConcluida }` |
| GET | `/empresas/:empresaId/arquivos/:arquivoId?inline=1` | `entrega.visualizar` (guias) / `documento.visualizar` (documentos) | Download auditado; `inline` só para PDF e imagem. Arquivo de entrega **pronta para envio** → 404. Registra o rastreio: `inline` = visualizado; download = baixado (+ contador). **Download não confirma o recebimento.** Guia vencida sem pagamento informado → **422 `GUIA_VENCIDA`**; guia substituída sem pagamento → **422 `GUIA_SUBSTITUIDA`**; guia cancelada → **422 `ENTREGA_CANCELADA`**, sem o motivo (D404; antes, 403). Os três são bloqueio no servidor, auditado. Numa aba do navegador (`Accept: text/html`), o erro vem em texto simples; quem pede JSON recebe JSON. Comprovantes de pagamento: `entrega.visualizar`. |
| POST | `/empresas/:empresaId/entregas/:entregaId/pagamento` | `pagamento.informar` | Multipart: `dataPagamento` (AAAA-MM-DD, não futura) e `arquivo` (comprovante PDF/imagem, **obrigatório** desde a D348: sem ele, 400 `COMPROVANTE_OBRIGATORIO`) → `{ status: COMPROVANTE_ANEXADO }`; já informado → 422 `PAGAMENTO_JA_INFORMADO`; guia substituída → 422 `GUIA_SUBSTITUIDA` (D345); guia cancelada ou substituída no meio do envio → 409 |
| POST | `/empresas/:empresaId/entregas/:entregaId/comprovante` | `pagamento.informar` | Multipart `arquivo`: troca o comprovante ou anexa o que faltou num pagamento informado antes da D348 (não após conferido) |
| POST | `/empresas/:empresaId/entregas/:entregaId/nova-guia` | `entrega.visualizar` | `{ mensagem? }`: pedido de nova guia (só guia vencida sem pagamento; 422 `GUIA_VALIDA` caso contrário). 201 criado; 200 `{ jaExistia: true }` se já havia pedido aberto |
| GET | `/empresas/:empresaId/documentos?competencia=` | `documento.visualizar` | Central de Documentos. `pedirDocumentosPortal` (D295): `false` quando a empresa não recebe pedidos pelo portal (D263); o Início não mostra pedidos (D524). Cada solicitação traz `aceitoEm` (D344, só leitura): a data do aceite quando `status` é `ACEITO`, senão `null` ("Meus envios › Aceitos"). A opção "Todas" da aba "Meus envios" chama esta mesma rota uma vez por competência de `competencias` (não há parâmetro novo). `prazoEnvio` em cada solicitação e em cada rotina (D351): o prazo do pedido ou, sem ele, a data da rotina; `null` na solicitação que não falta enviar. `historico` não traz comprovante de pagamento (D406) |
| GET | `/empresas/:empresaId/documentos/disponibilizados?competencia=` | `entrega.visualizar` | Bloco 8.6 — "Disponibilizados pelo escritório": `{ competencia, competencias: [{ chave, rotulo }], novos, entregas: [entrega do cliente + disponibilizadaEm + rotina], novosEmOutrasCompetencias: [{ chave, rotulo, novos }], aReceber: [{ rotina: { id, nome }, vencimento, documentos }] }`. `aReceber` (D408): o que o escritório ainda vai enviar na competência, por rotina. Traz também `guiasVencidas` (D520): `[{ id, titulo, vencimento, recusaMotivo, podeInformar, rotina }]`, as que venceram sem pagamento; elas não vêm em `entregas`. O dashboard e a rotina do cliente trazem a mesma lista. Listar não registra visualização. `competencias` alimenta o seletor da Central para quem só tem esta seção (Financeiro, sem `documento.visualizar`; D155). |
| POST | `/empresas/:empresaId/solicitacoes/:solicitacaoId/arquivos` | `documento.enviar` | Multipart: `arquivo`, `substituiArquivoId?` (de outra solicitação/empresa → 404), `confirmarCnpjDivergente?`. PDF com CNPJ de **outra** empresa e sem `confirmarCnpjDivergente=true` → **422 `CNPJ_DE_OUTRA_EMPRESA`**, nada gravado, `detalhes: { cnpjsEncontrados: [oculto], empresa: { razaoSocial, cnpj: oculto } }`; reenviar com `confirmarCnpjDivergente=true` grava e audita a confirmação (D170) |
| POST | `/empresas/:empresaId/documentos/avulso` | `documento.enviar` | Multipart: `arquivo`, `rotinaCompetenciaId` (de outra empresa → 404), `descricao`, `confirmarCnpjDivergente?` (mesma regra do envio acima) |
| GET | `/empresas/:empresaId/calendario?de=&ate=` | `calendario.visualizar` | Vencimentos, prazos de envio (o do pedido ou, sem ele, a data da rotina: D351) e guias (máx. 120 dias), cada evento com a `etapa` na visão do cliente. Nunca traz prazo interno, data recomendada, preferência nem alerta de feriado |

## Equipe — `/api/interno`

### Usuários
| Método | Rota | Capability |
|---|---|---|
| GET | `/equipe` | (interno) lista simples para seleção de responsável: só quem responde por carteira e está ativo: Fiscais e Supervisores (D324, D602). O Administrador saiu na D607: pôr uma carteira no nome dele responde 400 |
| GET | `/usuarios?tipo=&status=&busca=` | `usuario.visualizar` |
| GET | `/usuarios/:id` | `usuario.visualizar` |
| POST | `/usuarios` | `usuario.gerenciar` ou `usuario.criarFiscal`: `{ nome, email, telefone?, perfilInterno }` → link de definição de senha. Com `usuario.criarFiscal` (Supervisor), `perfilInterno` diferente de `FISCAL` → **403** (D603) |
| PATCH | `/usuarios/:id` | `usuario.gerenciar`: `{ nome?, telefone?, status?, perfilInterno?, desbloquear? }`. Com `usuario.gerenciarFiscal` (o Supervisor, D613): só de usuário do perfil Fiscal, e só `status` `BLOQUEADO` ou `ATIVO` (nunca reativa um `REVOGADO`) e `desbloquear`; o resto, 403 |
| POST | `/usuarios/:id/senha-temporaria` | `usuario.redefinirSenha` (Administrador): `{ modo: "GERAR" }` ou `{ modo: "DIGITAR", senha }`, de qualquer pessoa menos a própria (422). Com `usuario.gerenciarFiscal` (o Supervisor, D613): só `GERAR`, e só de usuário do perfil Fiscal; cliente e outros perfis, 403. Resposta: `{ modo, sessoesEncerradas, senhaTemporaria? }` (a senha gerada volta uma vez) |
| POST | `/usuarios/:id/redefinir-senha` | `usuario.gerenciar` |
| POST | `/usuarios/:id/redefinir-mfa` | `usuario.gerenciar` |

### Vínculos e convites
| Método | Rota | Capability |
|---|---|---|
| GET | `/vinculos?status=&busca=&empresaId=` | `vinculo.visualizar`. Cada item traz `emailConfere` (e-mail do usuário está nos contatos da empresa do pedido) e `usuario.emailConfirmado`; origem `EMAIL_CONTATO` = aprovado sozinho pelo e-mail de contato (8.4). |
| POST | `/vinculos/:id/aprovar` | `vinculo.aprovar`: `{ perfil }` |
| POST | `/vinculos/:id/recusar` | `vinculo.aprovar`: `{ motivo }` |
| POST | `/vinculos/:id/revogar` | `vinculo.revogar`: `{ motivo }` |
| GET | `/empresas/:empresaId/convites` | `convite.gerar` |
| POST | `/convites` | `convite.gerar`: `{ empresaId, perfil, email?, validadeDias }` → `{ codigo }` (exibido uma vez) |
| POST | `/convites/:id/revogar` | `convite.gerar` |

### Empresas e grupos
| Método | Rota | Capability |
|---|---|---|
| GET | `/empresas?busca=&regime=&ativa=&grupoId=&semGrupo=&responsavelId=&minhaCarteira=&temParcelamento=&agrupar=&ordenar=numero\|empresa\|urgencia&comSituacao=` | `empresa.visualizar`. `temParcelamento=sim` ou `=nao` (D562): só as empresas com, ou sem, rotina de parcelamento ativa; outro valor → 400. `busca` procura também pelo **número** da empresa (D260; a de número exato vem primeiro) e pelo grupo: "G54" ou "grupo 54" (D314). `semGrupo=true` traz só as empresas sem grupo (D261). `responsavelId=sem` traz as sem responsável fiscal (D317). `agrupar=true` (D238): ordem por grupo (pelo número e, sem número, pelo nome; "Sem grupo" por último) e, dentro de cada um, a ordem pedida, e `grupos` = `{ id, nome, numero, total }` de cada grupo da página (total do filtro). `ordenar` (padrão `numero`, D550): `numero`, em ordem numérica, com as sem número no fim; `empresa`, a razão social; `urgencia` (D328), o mais urgente primeiro, dentro de cada grupo quando `agrupar=true`; a empresa do número exato da busca continua na frente. `comSituacao=true` (D328): cada empresa traz `situacao: { total, semMovimento, rotinas }`, com as rotinas em aberto no mesmo formato das linhas do `/painel`. Para o Fiscal, a ordem e a situação contam só as rotinas da carteira dele |
| GET | `/empresas/sugestoes?busca=` | `empresa.visualizar` (D313). A partir de 2 caracteres: `{ empresas: [{ id, numero, razaoSocial, nomeFantasia, cnpj, ativa, grupo }] (até 8), grupos: [{ id, numero, nome, empresas }] (até 4) }`. O Fiscal só recebe empresas da carteira dele e grupos com empresa dela, com a contagem também só dela |
| GET | `/empresas/responsaveis?ativa=` | `carteira.visualizarTudo` (D317; Fiscal → 403): `{ responsaveis: [{ id, nome, empresas }], semResponsavel }` |
| GET | `/empresas/:id` | `empresa.visualizar` (com `emailsContato[]`, `podeOperar` e `preferenciasNaoAtendidas[]` — histórico do calendário preventivo) |
| POST | `/empresas` | `empresa.gerenciar`. D567: `regime: "MEI"` responde 422 `TRIBUTACAO_NAO_ATENDIDA`. (`rotinasDaTributacao?` (D409): `{ icms?, iss?, estimativaMensal?, cbsIbsForaDoDas?, parcelamentos? }` cria as rotinas da tributação; sem o campo, nenhuma. `grupoId?` ou `novoGrupo?: { nome, numero? }`, que cria o grupo na mesma gravação; os dois juntos → 400; nome ou número que já existe → 409, D354. Se a mudança der a um cliente acesso a uma empresa pelo grupo → **409 `GRUPO_COM_ACESSO`** com `detalhes.acessos: [{ empresa, pessoas }]`; repetir com `confirmarAcessoGrupo: true` (D354). `telefone?` — D316: com DDD, fixo ou celular, gravado só com os dígitos; vazio = sem telefone, ausente = não altera, inválido → 400. `numero?` — D260: número interno, até 20 letras/números com `.`, `/` ou `-`, gravado em maiúsculas, vazio = sem número; já usado por outra empresa → **409** "O número N já é da empresa X"; formato inválido → 400. `emailsContato?: string[]` — 8.4, até 20, inválido → 400; + saída do conflito: `resolucaoConflito?`, `motivoResolucao?`, ou `confirmarDivisao?` + `motivoDivisao?`). O PATCH aceita o mesmo `numero` (ausente = não altera). `pedirDocumentosPortal?: boolean` (D263, padrão `true`): desligado, as rotinas novas não geram pedidos ao cliente (documentos "recebido fora do portal"). No PATCH, `aplicarRotinasAbertas?: boolean` (D265) aplica a mudança também às rotinas ainda não concluídas (só com `empresa.configurarRotinas`, do Administrador, D353: `true` vindo do Gestor → **403**, e nada do pedido é gravado); a resposta traz `rotinasAjustadas: { rotinas, documentos } \| null` |
| PATCH | `/empresas/:id` | `empresa.gerenciar`. D567: trocar o `regime` para `MEI` responde 422 `TRIBUTACAO_NAO_ATENDIDA`; a empresa que já é MEI pode ser salva como está. (+ saída do conflito: `resolucaoConflito?`, `motivoResolucao?`, ou `confirmarDivisao?` + `motivoDivisao?`). `novoGrupo?` e `confirmarAcessoGrupo?` como no POST (D354); reativar (`ativa: true`) uma empresa de grupo também pede a confirmação. Preferência de recebimento (Bloco 6): `preferenciaEntregaTipo` (`ATE_DIA` | `DIAS_ANTES` | `PRIMEIRO_DIA_UTIL` | null), `preferenciaEntregaValor` (dia 1–31 ou dias 1–60; vazio em `PRIMEIRO_DIA_UTIL`), `preferenciaEntregaObservacao`. `emailsContato?: string[]` (8.4) substitui a lista de e-mails de contato (ausente = não altera). Mudar a preferência, a UF ou o município recalcula a data recomendada das rotinas ainda não disponibilizadas. |
| GET | `/empresas/importacao/modelo?formato=xlsx\|csv` | `empresa.importar` |
| POST | `/empresas/importacao/previa` | `empresa.importar` (multipart `arquivo`): valida sem gravar. `acessos` = linhas que dão a um cliente acesso pelo grupo, com o texto em `linhas[].acessoGrupo` (D354). Coluna `regime`: Simples Nacional, Lucro Presumido ou Lucro Real; a linha com MEI vira `ERRO`, com o motivo em `linhas[].erros`, e as outras seguem (D560) |
| POST | `/empresas/importacao/confirmar` | `empresa.importar` (multipart `arquivo`). `confirmarAcessoGrupo=true` grava as linhas com `acessoGrupo`; sem ele, elas são ignoradas (D354). Coluna opcional `telefone` (D316): em branco não altera; fora do padrão = aviso, e o resto da linha segue. Coluna `grupo` (D314): nome, "G54" ou "G54 - Nome". Coluna opcional `numero` (D262, a primeira do modelo): em branco não altera; repetido na planilha ou já usado por outra empresa = erro na linha. Colunas opcionais de preferência: `receber_ate_dia`, `receber_dias_antes_vencimento`, `receber_primeiro_dia_util` (sim/não) — no máximo uma por linha; em branco não altera — e `preferencia_observacao`. Coluna opcional `emails_contato` (8.4): vários separados por vírgula, **acrescenta** à lista da empresa, em branco não altera, inválido = erro na linha. |
| GET | `/empresas/:id/historico-responsabilidade` | `empresa.visualizar` (carteira) |
| GET | `/grupos?divididos=true` | `empresa.visualizar`: resumo com `numero` (D314, null = sem número), `responsavelFiscal`, `responsaveis[]`, `dividido`, `excecoes` |
| GET | `/grupos/:id` | `empresa.visualizar`: empresas, responsáveis, `dividido` e `historico` |
| POST / PATCH | `/grupos`, `/grupos/:id` | `grupo.gerenciar`: `{ nome, numero? (D314: inteiro de 1 a 99999, único; null = sem número; ausente = não altera), empresaIds?, resolucaoConflito?, motivoResolucao?, confirmarDivisao?, motivoDivisao?, confirmarAcessoGrupo? }`. Se a mudança der a um cliente acesso a uma empresa pelo grupo → **409 `GRUPO_COM_ACESSO`** com `detalhes.acessos: [{ empresa, pessoas }]`; repetir com `confirmarAcessoGrupo: true` (D354) |
| PUT | `/grupos/:id/responsavel` | `carteira.redistribuir` (D533; antes `grupo.gerenciar`): `{ responsavelFiscalId, aplicarEmpresas?, resolucaoConflito?, motivoResolucao?, confirmarDivisao?, motivoDivisao? }` → `{ atualizado, mantido, reorganizado, empresasAtualizadas, divisaoAutorizada }` |
| GET | `/carteira/distribuicao` | `carteira.redistribuir` (Supervisor e Administrador, D533): `{ fiscais: [{ id, nome, empresas }], grupos: [{ id, numero, nome, responsavel }], empresas: [{ id, numero, razaoSocial, cnpj, grupoId, responsavel }] }`, só empresas ativas |
| POST | `/carteira/distribuir` | `carteira.redistribuir` (D533): `{ responsavelId, grupoIds?, empresaIds?, resolucaoConflito?, motivoResolucao? }` → `{ empresas, grupos, mantidas }`. O grupo vai inteiro, com o responsável dele; empresa avulsa de grupo de outro fiscal → 409 `CONFLITO_RESPONSABILIDADE`, sem gravar nada; empresa ou grupo inexistente → 404 |
| POST | `/carteira/redistribuir` | `carteira.redistribuir` (D606: as rotinas não terminadas que estavam com o fiscal anterior vão junto, menos as delegadas no cadastro): `{ empresaIds, responsavelId, resolucaoConflito?, motivoResolucao?, confirmarDivisao?, motivoDivisao? }` → `{ atualizadas, divisoesAutorizadas, mantidas, gruposReorganizados }` |

**Responsabilidade por grupo.** Quando a operação deixaria uma empresa de grupo com responsável diferente do responsável do grupo (ficha, cadastro, redistribuição, inclusão no grupo, definição do responsável do grupo ou importação), a API responde **409 `CONFLITO_RESPONSABILIDADE`** com `detalhes: { conflitos: [{ empresaId, razaoSocial, grupo, responsavelGrupo, novoResponsavel, mensagem }], grupos: [{ grupo, atual, proposto, empresas, excecoes, semReorganizar? }], podeConfirmar, podeReorganizar, motivoSemReorganizar? }`.

**As três saídas (8.5).** O cliente da API reenvia o mesmo pedido com `resolucaoConflito`:

| `resolucaoConflito` | Efeito | Quem | Erros |
|---|---|---|---|
| `MANTER` | A troca que dividiria o grupo não é gravada; o restante da operação segue (na redistribuição, só as empresas em conflito ficam como estão; no cadastro, a empresa nova recebe o fiscal do grupo; na composição do grupo, as empresas em conflito não entram). | quem pode fazer a operação | — |
| `REORGANIZAR` + `motivoResolucao` (mín. 10) | O grupo inteiro (responsável do grupo e todas as empresas) passa para o fiscal proposto; as exceções deixam de existir. | `grupo.gerenciar` (Administrador, D605) | 400 sem motivo; 403 sem a capability; 422 `REORGANIZACAO_NAO_PERMITIDA` quando não há fiscal único proposto (troca para "sem responsável" ou fiscais diferentes no mesmo grupo) |
| `EXCECAO` + `motivoResolucao` (mín. 10) | A empresa vira exceção autorizada (grupo dividido). Equivale a `confirmarDivisao: true` + `motivoDivisao`, que continuam aceitos. | `responsabilidade.dividir` (Supervisor e Administrador, D612) | 400 sem motivo; 403 `DIVISAO_NAO_AUTORIZADA` |

As três ficam no histórico de responsabilidade (`GET .../historico-responsabilidade` e `GET /grupos/:id` trazem `decisao`: `MANTIDO` \| `REORGANIZADO` \| `EXCECAO` \| null) e na auditoria (`responsabilidade.grupo_mantido`, `responsabilidade.grupo_reorganizado`, `responsabilidade.divisao_autorizada`). Na importação de empresas, os campos `confirmarDivisao`/`motivoDivisao` vão no multipart da confirmação, e a prévia devolve `conflitos` e `podeConfirmarDivisao` (fluxo próprio, sem as saídas 1 e 2).

### Visão geral (Bloco 7)
| Método | Rota | Capability |
|---|---|---|
| GET | `/visao-geral?competencia=&minhaCarteira=&responsavelId=` | `painel.visualizar`. D611: em `operacao`, as listas `pedidos`, `pagamentosAConferir` e `comprovantesAtrasados` trazem `empresa: { id, numero, razaoSocial }`. `responsavelId` (D317; todos menos o Fiscal) restringe todos os quadros a um responsável. `operacao` (carteira com `minhaCarteira=true` ou sem `carteira.visualizarTudo`; senão o escritório): `escopo`, `competencia`, `cartoes` { `empresas`, `apuracoesPendentes`, `documentoNaoLocalizado`, `prontosParaEnvio` (estes três na competência), `divergencias` {CRITICA, ATENCAO, INFORMATIVA}, `proximasDaRecomendada`, `solicitacoesClientes` {novasGuias, enviosAvulsos}, `pagamentos` {aConferir, vencidosSemPagamento, pendentesNoPrazo}, `conferencia`, `guiasParaConferir` (D322), `comprovantesAtrasados` (D356; em **rotinas** de todas as competências, o total da lista do `/painel?competencia=todas&comprovanteAtrasado=true`), `rotinasNoPainel` (D339 e D355; só na visão do escritório de quem tem `indicadores.visualizar`, senão `null`: `divergenciaCritica` e `paraConferir`, em **rotinas** de todas as competências, com a mesma regra dos filtros do `/painel?competencia=todas`: o número é o total da lista; e `documentosSemRotina`) }, `anteriores` (competências anteriores com pendências), `proximas`, `pedidos`, `pagamentosAConferir` e `comprovantesAtrasados` (`[{ id, empresa, rotina, guias, prazo }]`, a que atrasou primeiro no topo) (até 8 cada). `/minha-carteira` traz `comprovantesAtrasados` (`{ total, itens }`, com os mesmos campos), só da carteira, e `apuracoes` (D504: `{ total, itens: [{ id, empresa, rotina, status, etapasApuracao, prazoInterno }] }`, o mesmo total de `/painel?competencia=todas&etapaApuracao=EM_CURSO`). `gestao` (somente com `indicadores.visualizar`, sempre o escritório todo; senão `null`): `visaoGeral` (`concluidas` = guia disponível + recebimento confirmado; `confirmadas` = só as confirmadas, D357), `empresasPorSituacao`, `divergencias` {porGravidade, porTipo}, `entregasAtrasadas` {total, cliente, interno, lista}, `inadimplencia` {guias, empresas, valorCentavos, porEmpresa}, `cargaPorFiscal`, `gruposDivididos`. |
| GET | `/visao-geral/reconciliacao?competencia=&tipoRotinaId=&responsavelId=` | `indicadores.visualizar` (Bloco 8.3; o escritório todo ou, com `responsavelId`, só o que é dele — D317). Sem `tipoRotinaId`, Simples Nacional / DAS; sem `competencia`, a mais recente da rotina. `{ competencia, tipoRotina, esperadas, contagens: { DIVERGENCIA, AGUARDANDO_DOCUMENTO, IDENTIFICADO, SEM_EVIDENCIA, NAO_CLASSIFICADA }, classificadas, fecha, naoClassificadas: [{ empresa, rotinas: [{ id, nome, status, evidencia, responsavel, motivo }] }] }`. `esperadas` = empresas ativas com a rotina na competência (contadas à parte); `NAO_CLASSIFICADA` = `esperadas − classificadas` (D149–D151). Tipo inexistente → 404. |
| GET | `/visao-geral/documentos-por-tributacao?competencia=&responsavelId=` | `indicadores.visualizar` (D358; Gestor, Supervisor e Administrador). Só leitura. A mesma resposta e o mesmo cálculo de `/documentos/por-tributacao`, do escritório todo ou, com `responsavelId`, só das rotinas dele (D317). |
| GET | `/pendencias-menu` | `painel.visualizar` (D517). `{ atrasadas, guiasVencidas, comprovantes, conferencia, documentos, acessos }`: o que pede atenção em cada tela do menu; zero no que a pessoa não pode resolver. O Fiscal, só a carteira |
| GET | `/checklist-empresas?competencia=&todas=` | `apuracao.marcar` (D510). Checklist por empresa no mês (sem `competencia`, o mais recente), só da carteira; `todas=true` vale para quem tem `carteira.visualizarTudo`. `{ competencia, competencias, empresas, finalizadas, itens: [{ id, razaoSocial, regime, etapas: [{ etapa, rotulo, situacao: FEITA, A_FAZER ou NAO_SE_APLICA, motivo, feitoEm, feitoPor, apuradoEm }], feitas, total, finalizada, rotinas: [{ id, nome }] (D519: as do mês que quem pede pode abrir), documentos: { anexados, total, faltam, faltamDeOutroResponsavel } }] }` `responsavelId` (D516, só com `todas`): limita o `resumo` a um responsável. `resumo`: `{ total, entregues, comEquipe, comCliente, programadas, empresas, finalizadas, prazo: { noPrazo, total }, anterior }`. |
| GET | `/checklist-empresas/:empresaId?competencia=` | `painel.visualizar` (D544). A linha do tempo de uma empresa no mês: os campos de um item da lista acima, mais `esperaCliente` e `arquivos`, a conferência do passo `ENVIAR_ARQUIVOS`: `{ ok, justificavel, motivo, rotinas }`, com o CNPJ mascarado. Outra carteira ou empresa sem rotina no mês: 404 |
| PUT | `/checklist-empresas/:empresaId/:etapa` | `apuracao.marcar` (D510, D544). Marca o passo: `{ competencia: "AAAA-MM", apuradoEm?, justificativa? (5–500) }`. `apuradoEm` (D513): obrigatório em `APURAR` e `APURAR_LUCRO` (`DOMINIO`, `SITTAX`, `ECAC`, `PORTAL_SIMPLES`, `SEFAZ` ou `PREFEITURA`; sem ele, 422 `FALTA_ONDE_APUROU`); com o passo já marcado, troca só o lugar. Etapas conforme a tributação (D514, `ETAPAS_POR_REGIME`): `BAIXAR_NOTAS`, `IMPORTAR_NOTAS`, `CONFERIR_NOTAS`, `DIFAL`, `APURAR`, `APURAR_LUCRO`, `TRANSMITIR_PGDAS`, `GERAR_GUIAS`, `LIMITE_MEI`, `ENVIAR_ARQUIVOS`, `DECLARACOES`. Inicia a apuração das rotinas que ainda não começaram (D540); com documento do cliente pendente e sem justificativa: 422 `FALTA_JUSTIFICATIVA`. `ENVIAR_ARQUIVOS`: se o CNPJ ou o mês não conferem, 422 `ARQUIVOS_NAO_CONFEREM`, com o motivo; quando só faltou ler, quem tem `apuracao.justificar` conclui com a justificativa (D541). Leva a etapa às rotinas do mês (D512). Outra carteira ou empresa sem rotina no mês: 404; passo que não vale no mês: 422 `ETAPA_NAO_SE_APLICA`. "Finalizado" não se marca. Auditoria `checklist.passo_marcado`, `checklist.local_alterado`, `checklist.arquivos_nao_conferem` e `apuracao.etapa_concluida` |
| POST | `/checklist-empresas/:empresaId/:etapa/desfazer` | `apuracao.desfazer` (D544; Supervisor e Administrador): `{ competencia, motivo (5–500) }`. Só o último passo feito: outro → 409 `NAO_E_O_ULTIMO`; nenhum feito → 422 `NADA_A_DESFAZER`. As etapas das rotinas voltam junto; a situação delas não muda. Auditoria `checklist.passo_desmarcado` e `apuracao.etapa_desfeita` |
| GET | `/vencimentos?escopo=&faixa=&responsavelId=&pagina=&porPagina=` | `painel.visualizar` (D242). `responsavelId` (D317) só vale no escopo `escritorio`. Faixa de vencimento: `contadores: { ATRASADAS, HOJE, PROXIMOS_3 }` (prazo interno **e** vencimento fiscal, todas as competências; cada rotina só na faixa mais urgente; publicadas e concluídas não entram) e a lista (`faixa` escolhida ou as três), paginada **por empresa** (`totalEmpresas`, `total` de rotinas), na ordem do número da empresa no escopo `escritorio` (D550) e com a mais urgente primeiro no `carteira` (D328). `escopo` `escritorio` só vale com `indicadores.visualizar`; sem ela (Fiscal), sempre `carteira` |

### Rotinas, competências e painel
| Método | Rota | Capability |
|---|---|---|
| GET | `/tipos-rotina` | (interno) |
| POST / PATCH | `/tipos-rotina`, `/tipos-rotina/:id` | `rotina.configurar` |
| GET | `/empresas/:empresaId/rotinas` | `empresa.visualizar` |
| POST | `/empresas/:empresaId/rotinas` | `empresa.configurarRotinas` (Supervisor e Administrador, D602; copia os documentos padrão) |
| PATCH | `/rotinas-empresa/:id` | `empresa.configurarRotinas` (Supervisor e Administrador, D602). `modalidade` (D411; também no POST): só no parcelamento, `PGFN`, `RELP`, `SIMPLIFICADO`, `SIMPLES_NACIONAL`, `SEFAZ` ou `ISS` |
| POST | `/empresas/:empresaId/rotinas/tributacao` | `empresa.configurarRotinas` (D409): `{ icms?, iss?, estimativaMensal?, cbsIbsForaDoDas?, parcelamentos?, desativarOutras? }` → `{ criadas, reativadas, desativadas }`. Só cria o que falta; nada é apagado |
| POST | `/rotinas-empresa/lote` | `rotina.configurar` (só Administrador, D320): `{ tipoRotinaId, regime? \| empresaIds?, responsavelId?, usarResponsavelDaEmpresa? }` |
| GET | `/empresas/:empresaId/historico` | `empresa.visualizar` |
| GET | `/competencias` | (interno) Cada competência traz `total`, `concluidas`, `atrasadas` e `situacao`: `ABERTA`, `EM_ANDAMENTO`, `ATRASADA` ou `FECHADA`, calculada pelas rotinas (D315). Para o Fiscal, só com as rotinas da carteira dele |
| POST | `/competencias/abrir` | `competencia.abrir` (só Administrador, D320): `{ competencia, regime?, empresaIds? }` (idempotente) |
| GET | `/painel?competencia=&comUrgentes=&tipoRotinaId=&status=&responsavelId=&regime=&minhaCarteira=&novosArquivos=&prazoDias=&atrasadas=TODAS\|CLIENTE\|INTERNO&aguardandoCliente=&prontoParaEnvio=&documentoNaoLocalizado=&proximasDaRecomendada=&reconciliacao=&semMovimento=&naoLidasCliente=&paraConferir=&comprovanteAtrasado=&etapaApuracao=&faixa=ATRASADAS\|HOJE\|PROXIMOS_3\|TODAS&busca=&ordenar=&agrupar=` | `painel.visualizar`. `competencia` (D355): `AAAA-MM`, `todas` (todas as competências: `competencia` vem `null` e `todasCompetencias: true`) ou vazio (a mais recente); `todas` com `reconciliacao` dá 400. `ordenar` (D328, D550): `numero` (o padrão, em ordem numérica), `urgencia`, `empresa` (o nome), `prazo` ou `vencimento`; nas de data e de urgência, o número da empresa desempata. `faixa` (D355): a mesma regra dos contadores de `/vencimentos`; `TODAS` são as três juntas. `agrupar=true` (D239): paginação **por empresa** (as rotinas de uma empresa nunca ficam divididas entre páginas; `porPagina` conta empresas). `ordenar`: `empresa` (padrão), `urgencia` (D328: com atraso, em aberto, concluídas; em cada faixa, o vencimento mais próximo), `prazo` (prazo interno) ou `vencimento` (vencimento fiscal). Cada linha traz `empresa.responsavelFiscal` (`{ id, nome }` ou null), `documentosPendentes` e, destes, `documentosOpcionaisPendentes` (D554). `etapaApuracao` e os números dela consideram só as etapas que o tipo da rotina tem (D555). `reconciliacao` (Bloco 8.3): `ESPERADAS`, `DIVERGENCIA`, `AGUARDANDO_DOCUMENTO`, `IDENTIFICADO`, `SEM_EVIDENCIA` ou `NAO_CLASSIFICADA` — a mesma regra de `/visao-geral/reconciliacao`, para o `tipoRotinaId` informado (ou o Simples Nacional). Cada linha traz `etapa`, `evidencia`, `situacaoGestor`, `prontasParaEnvio` e, do calendário preventivo, `dataRecomendada`, `dataRecomendadaOrigem` (`REGRA_GERAL` | `PREFERENCIA`), `recomendadaNaoAtendida` e `alertaVencimento` (`{ tipo: FIM_DE_SEMANA | FERIADO, mensagem }` ou null); o resumo traz `prontosParaEnvio`, `documentoNaoLocalizado`, `comDivergencia` e `proximasDaRecomendada` (ainda não disponibilizadas com a data recomendada em até `alertas.diasAntecedencia` dias ou já passada). `naoLidasCliente=true` (D331): rotinas com aviso que ninguém da empresa confirmou ("Li e estou ciente") ou com documento publicado, não cancelado nem substituído, sem confirmação de recebimento; `resumo.naoLidasCliente` é a quantidade, no mesmo recorte (competência, carteira e busca). `divergenciaCritica=true` (D339): rotinas com divergência CRÍTICA aberta. `paraConferir=true` (D339): rotinas com guia importada aguardando conferência ou com documento PENDENTE na Conferência ligado a elas. Os dois respeitam a carteira do Fiscal (D252). `comprovanteAtrasado=true` (D356): rotinas com guia sem comprovante mais de 5 dias depois do vencimento; `resumo.comprovantesAtrasados` é a quantidade no mesmo recorte, e cada linha traz `comprovantesAtrasados` (guias). `etapaApuracao` (D504): `BAIXAR_NOTAS`, `IMPORTAR_NOTAS`, `APURACAO`, `DIFAL` ou `ARQUIVOS` (a etapa em que a rotina está, isto é, a próxima a marcar), `CONCLUIDA` (as 5 marcadas) ou `EM_CURSO` (em andamento ou com etapa marcada, e com etapa por marcar); `resumo.porEtapaApuracao` traz a quantidade de cada valor no mesmo recorte, e cada linha traz `etapasApuracao` (0 a 5). `comUrgentes=true` (D515, Minhas atividades): além da competência (empresas ativas), traz o que está atrasado ou vence em até 3 dias nas outras. `resumo.faixas: { ATRASADAS, HOJE, PROXIMOS_3 }` conta as três faixas no mesmo recorte. |
| GET | `/rotinas/:id` | `painel.visualizar` (com `transicoes`, `podeOperar`, `etapa`, `evidencia`, `situacaoGestor*`, `dataRecomendada`, `dataRecomendadaOrigem`, `recomendadaNaoAtendidaEm`, `prazoInternoManual`, `alertaVencimento`, `preferenciaEntrega` (texto) e, em cada entrega, `prontaParaEnvio` e o rastreio: `disponibilizadaEm/Por`, `notificadaEm`, `visualizadaEm/Por`, `baixadaEm/Por`, `downloads`, `confirmacoes`). `transicoes` só traz a volta de situação para quem tem `rotina.reabrir` (D545). A linha do tempo saiu daqui: é a da empresa (D544) |
| PATCH | `/rotinas/:id/documentos-previstos` | `entrega.publicar` (D412): `{ tipo, dispensado }`, o "Não há neste mês" e o desfazer; devolve o detalhe da rotina. Tipo fora da lista da rotina → 400. O detalhe (`GET /rotinas/:id`) traz `documentosDaApuracao`, com `PREPARADO` além das situações do cliente |
| POST | `/rotinas/:id/status` | `rotina.alterarStatus`: `{ para, justificativa? }`. Voltar a uma situação anterior pede também `rotina.reabrir` (Supervisor e Administrador; o Fiscal recebe 403), e nunca volta a `PROGRAMADO` (D545) |
| PATCH | `/rotinas/:id` | `rotina.observar`: observações e datas da competência. As datas pedem também `rotina.editarDatas` (Supervisor e Administrador; o Fiscal recebe 403, D545). Mudar o `prazoInterno` o marca como manual (o recálculo não o altera mais); mudar `vencimentoFiscal` ou `inicioPrevisto` recalcula a data recomendada. Só conta a data que mudou de fato. |
| PATCH | `/rotinas/:id/responsavel` | `carteira.redistribuir` |
| POST | `/rotinas/:id/entregas` | `entrega.publicar` (multipart: `arquivo` ×1–10, `tipoEntregaId` (D507: um tipo ativo da tributação da rotina e que vale no mês dela, D537; fora disso → **422 `TIPO_NAO_OFERECIDO`**) ou, no formato antigo, `tipo`, `titulo`, `valorCentavos?`, `vencimento?`, `observacao?`, `prontaParaEnvio?` (fica guardada; a que não é guia sai junto quando a guia da rotina for publicada, D542), `substituiEntregaId?` — guia válida da mesma rotina que esta nova guia substitui ao ficar visível; se a anterior venceu sem pagamento, a nova precisa de vencimento de hoje em diante (**422 `NOVO_VENCIMENTO`**, D520); sem `prontaParaEnvio`, guia com vencimento já passado também é recusada com esse código, porque o cliente não a veria (D527); guia com pagamento informado → **409 `GUIA_COM_PAGAMENTO`**, D345: publique sem substituir, como guia complementar). Sem `prontaParaEnvio`, nasce disponibilizada e inicia a apuração sozinha, em qualquer status anterior (D521); com `prontaParaEnvio=true`, fica invisível ao cliente em qualquer status. PDF com CNPJ completo e nenhum igual ao da empresa da rotina → **422 `CNPJ_DE_OUTRA_EMPRESA`** (bloqueado, auditado em `documento.cnpj_bloqueado`; D169). |
| POST | `/rotinas/:id/ler-documento` | `entrega.publicar` (multipart: `arquivo`). D521: lê o arquivo e responde `{ vencimento, valorCentavos, documento, avisos }`, com `null` no que não conseguiu ler; `documento` é `GUIA`, `RECIBO`, `EXTRATO` ou `DECLARACAO`. Não grava nada. Rotina de outra carteira → **404**. |
| PATCH | `/entregas/:id` | `entrega.publicar`: ajusta entrega **pronta** (`tipoEntregaId?` ou `tipo?`, com a mesma regra da publicação, D507; `titulo?`, `valorCentavos?`, `vencimento?`, `observacao?`, `confirmarSugestao?`, `substituiEntregaId?`). Disponibilizada → 422. Apontar para guia paga → 409 `GUIA_COM_PAGAMENTO` (D345). |
| POST | `/entregas/disponibilizar` | `entrega.publicar`: `{ entregaIds? , rotinaIds?, confirmarSugestoes? }` → `{ disponibilizadas, ignoradas: [{ entregaId, titulo, empresa, motivo }] }` |
| POST | `/entregas/:id/disponibilizar` | `entrega.publicar`: `{ confirmarSugestao? }` (422 `NAO_DISPONIBILIZADA` com o motivo, se não for possível; 422 `NOVO_VENCIMENTO` se a guia já venceu, D527, salvo com `justificativa?` de quem tem `entrega.publicarVencida`, D528; 409 `GUIA_COM_PAGAMENTO` se ela substituiria uma guia paga, D345) |
| POST | `/entregas/:id/cancelar` | `entrega.cancelar`: `{ motivo }`. Guia com pagamento informado → **409 `GUIA_COM_PAGAMENTO`** (D346). Cancelar a guia nova não reativa a que ela substituiu (D347). Cancelar de novo não grava nada |
| GET | `/arquivos/:id?inline=1` | `arquivo.baixar` (download auditado; a equipe baixa inclusive guias vencidas e substituídas) |

### Pagamento de guias
| Método | Rota | Capability |
|---|---|---|
| POST | `/entregas/:id/pagamento/conferir` | `pagamento.conferir` (Fiscal só na carteira): COMPROVANTE_ANEXADO → CONFERIDO |
| POST | `/entregas/:id/pagamento/confirmar` | `pagamento.conferir`: COMPROVANTE_ANEXADO/CONFERIDO → CONFIRMADO (a baixa exige o comprovante, D348; INFORMADO sem comprovante → 422 `TRANSICAO_PAGAMENTO_INVALIDA`) |
| POST | `/entregas/:id/pagamento/recusar` | `pagamento.conferir`: `{ motivo }` (≥ 5) → NAO_INFORMADO; notifica o cliente. Transição inválida → 422 `TRANSICAO_PAGAMENTO_INVALIDA` |
| GET | `/pedidos-cliente?status=ABERTO\|TODOS&minhaCarteira=` | `pagamento.conferir` (D321): pedidos de nova guia (o Fiscal sem "visualizar todas" vê só a carteira) |
| POST | `/pedidos-cliente/:id/encerrar` | `pagamento.conferir`: `{ resposta }` — encerra sem nova guia (publicar a guia substituindo a anterior atende o pedido automaticamente) |

O detalhe `GET /rotinas/:id` traz, em cada guia: `pagamentoStatus`, `pagamentoData`, `pagamentoInformado/Conferido/ConfirmadoEm/Por`, `pagamentoRecusaMotivo`, `controlePagamento`, `vencida`, `prazoComprovante` e `comprovanteAtrasado` (D356), `substituidaEm/PorId`, `substituiEntregaId`, `comprovantes`, `historicoPagamento` e `pedidos`.

### Gestor fiscal — demandas do gestor atual e conferência
| Método | Rota | Capability |
|---|---|---|
| GET | `/demandas/importacao/modelo?formato=xlsx\|csv` | `demanda.importar` |
| POST | `/demandas/importacao/previa` | `demanda.importar` (multipart `arquivo`): `{ resumo: { total, atualizar, semMudanca, conferencia, descartadas, erros }, linhas }` — nada é gravado |
| POST | `/demandas/importacao/confirmar` | `demanda.importar` (multipart `arquivo`): `{ resultado, erros }` |
| GET | `/conferencia?status=PENDENTE\|RESOLVIDO&origem=&motivo=&busca=&minhaCarteira=&responsavelId=` | `conferencia.operar`: itens + `resumo` por motivo. `responsavelId` (D317; só Administrador): os itens das rotinas dele e, sem rotina, os das empresas dele |
| GET | `/conferencia/opcoes-vinculo?empresaId=&competencia=` | `conferencia.operar`: rotinas da empresa para o vínculo manual; `tributacao` diz qual lista de tipos vale para cada uma (D507) |
| POST | `/conferencia/:id/vincular` | `conferencia.operar`: `{ rotinaCompetenciaId, tipoEntregaId?, titulo? }` (o tipo, só para documento; D507). Documento cujo PDF traz CNPJ de outra empresa → **422 `CNPJ_DE_OUTRA_EMPRESA`** (D169) |
| POST | `/conferencia/:id/descartar` | `conferencia.operar`: `{ motivo }` (mín. 5 caracteres) |
| POST | `/conferencia/:id/reprocessar` | `conferencia.operar` → `{ resolvido, mensagem }` |
| POST | `/conferencia/reprocessar` | `conferencia.operar`: `{ origem: 'DEMANDA' }` → reprocessa todos os pendentes da origem |

Colunas da planilha de demandas: `cnpj`, `competencia` (AAAA-MM), `rotina` (código, nome ou "Nome — Descrição"), `status_gestor` (pendente/concluído); opcionais `responsavel_email` (só aviso), `data_conclusao` (dd/mm/aaaa) e `id_externo`. **Fonte plugável:** `FonteDemandas { nome, ler() }` em `server/src/modules/demandas/demandas.service.ts` — uma API futura do gestor atual só precisa devolver as linhas e chamar `importarDemandasDeFonte()`.


### Importação de documentos em lote
| Método | Rota | Capability |
|---|---|---|
| GET | `/padroes-documento` | (interno) prefixo → rotina + tipo de documento (`tipoCadastrado`: o tipo de entrega do cadastro, D509) |
| POST / PATCH | `/padroes-documento`, `/padroes-documento/:id` | `config.gerenciar`: `{ prefixo, tipoRotinaId, tipoEntregaId, titulo?, ativo? }` (D509; o formato antigo, com `tipoEntrega`, continua aceito; título aceita `{rotina}` e `{competencia}`) |
| GET | `/lotes` | `lote.importar`: Administrador e Supervisor (D522); Fiscal e Gestor → **403** |
| POST | `/lotes` | `lote.importar`: `{ nome? }` → lote ABERTO |
| GET | `/lotes/:id` | `lote.importar`: contadores, entregas criadas e itens da conferência |
| POST | `/lotes/:id/arquivos` | `lote.importar` (multipart: `arquivo` ×1–20 + `caminhos` = JSON com o caminho relativo de cada arquivo) → `{ resultados: [{ caminho, nome, resultado, mensagem, entregaId?, itemId?, empresa?, rotina?, conferencia?, disponibilizada? }], lote }` |
| POST | `/lotes/:id/zip` | `lote.importar` (multipart `arquivo` .zip, até `LOTE_ZIP_TAMANHO_MAXIMO_MB`) → mesmo formato |
| POST | `/lotes/:id/concluir` | `lote.importar` → resumo na auditoria e evento `lote.concluido` |
| GET | `/conferencia/:id/arquivo?inline=1` | `conferencia.operar`: pré-visualização/download auditado do arquivo guardado de um item |
| GET | `/guias-importadas?rotina=&lote=&empresa=&responsavelId=` | `conferencia.operar` (D529) (8.8; `responsavelId` da D317, só Administrador): guias importadas **aguardando conferência** → `{ itens: [{ id, titulo, tipo, empresa: { id, razaoSocial, cnpj (mascarado) }, cnpjGuia (mascarado), situacaoCnpj: CONFERE \| OUTRO_CNPJ \| SEM_CNPJ, competencia, vencimento, valorCentavos, conferencia, rotina, arquivos (nome mascarado), lote, podeOperar }], total }` |
| GET | `/guias-importadas/contagem?responsavelId=` | `conferencia.operar` (D529): `{ total }` |
| POST | `/guias-importadas/conferir` | `conferencia.operar` (D529): `{ entregaIds: [1–200] }` → **Conferir e publicar** (carteira, ainda aguardando, CNPJ do PDF = CNPJ da empresa) → `{ publicadas[], bloqueadas[{ motivo }], ignoradas[{ motivo }] }`; grava `conferidaEm`/`conferidaPorId`, auditoria `entrega.conferida` e notifica o cliente uma vez |

`resultado` por arquivo: `IDENTIFICADO` (entrega **aguardando conferência** — não visível ao cliente até o `POST /guias-importadas/conferir`; `conferencia` = CONTEUDO, PARCIAL ou APENAS_NOME), `JA_IMPORTADO` (mesmo SHA-256 já importado para a mesma empresa/competência — não duplica), `SEM_EMPRESA` (CNPJ sem empresa no portal — relatório; nada é cadastrado), `CONFERENCIA` (não identificado), `INCOMPATIVEL` (conteúdo contradiz o nome), `DUPLICADO` (mesmo conteúdo com **outra** empresa/competência no nome — vai para a conferência), `INVALIDO`, `IGNORADO` (arquivo de sistema ou pasta `_relatorios` da automação). Contadores do lote: `identificados`, `jaImportados`, `semEmpresa`, `conferencia`, `duplicados`, `invalidos`, `ignorados`. Nome esperado: `PREFIXO_CNPJ_AAAA-MM.pdf` (a subpasta pode ter qualquer nome, ex.: `<RAZÃO SOCIAL> - MM.AAAA` da automação); a pasta `…/AAAA/MM/CNPJ/` também é conferida. `disponibilizada` vem sempre `false` (D178). O `POST /entregas/disponibilizar` recusa guias que aguardam conferência. **Agente local / Domínio (futuro):** usa os mesmos endpoints (`FonteDocumentos` em `server/src/modules/lotes/lotes.service.ts`); precisará de autenticação de máquina, ainda não implementada. Vincular um item de documento: `POST /conferencia/:id/vincular` aceita também `tipo` e `titulo` da entrega.

### Empresa sem movimento (8.11 — só interno)
| Método | Rota | Capability |
|---|---|---|
| GET | `/movimento/importacao/modelo` | `demanda.importar`: modelo `sem_movimento.csv` (UTF-8 com BOM, `;`) |
| POST | `/movimento/importacao/previa` | `demanda.importar` (multipart `arquivo` .csv) → `{ resumo: { total, marcar, jaImportadas, manuaisMantidas, semEmpresa, erros }, competencias[], linhas: [{ linha, cnpj (mascarado), razaoSocial, competencia, acao: MARCAR | JA_IMPORTADO | MANUAL_MANTIDA | SEM_EMPRESA | ERRO, erros[], observacao, empresa }] }` — nada é gravado |
| POST | `/movimento/importacao/confirmar` | `demanda.importar` → `{ resultado: { …resumo, marcadas }, competencias[], alertas: { emAlerta, notificadas }, linhas (só SEM_EMPRESA e ERRO) }`; idempotente; auditoria `movimento.importacao` |
| POST | `/rotinas/:id/movimento` | `rotina.alterarStatus` (carteira): `{ semMovimento: boolean, motivo (5–500) }` → situação da competência; auditoria `movimento.marcado_sem_movimento` / `movimento.desmarcado`; repetir o mesmo pedido não grava de novo |
| GET | `/empresas/:id/movimento` | `empresa.visualizar` → `{ mesesParaAlerta, sequencia: { meses, desde, ate, competencias[] } | null, alerta, marcacoes[] }` |

O detalhe da rotina (`GET /rotinas/:id`) traz `movimento` (situação da competência + `alerta`); o painel aceita `semMovimento=true` e devolve `semMovimento` em cada linha e `resumo.semMovimento`/`resumo.mesesSemMovimento`; a Visão geral traz `gestao.semMovimento`. Formato do arquivo: `docs/SEM_MOVIMENTO_CSV.md`. Nada disto existe na API do cliente.

### Documentos
| Método | Rota | Capability |
|---|---|---|
| GET | `/documentos/fila?competencia=&busca=&minhaCarteira=&responsavelId=&regime=&porEmpresa=` | `documento.analisar`. `porEmpresa=true` (D530): `pagina` e `porPagina` contam empresas, na ordem de quem espera há mais tempo; cada uma vem com todos os documentos dela, e a resposta ganha `totalEmpresas` (`total` segue sendo o de documentos). Cada item traz `tipoDocumento` e `empresa.grupo`. `regime` (D286): um dos valores de `REGIMES`, pela tributação da empresa da rotina; cada item traz `empresa.regime`. `responsavelId` e `minhaCarteira` são só do Administrador (o Fiscal fica sempre na carteira dele, D252). Ordem: `ultimoEnvioEm` crescente (quem espera há mais tempo primeiro). D340: cada item traz também `empresa.numero` (ou `null`) e `motivoComplemento`, o motivo do último pedido de complemento quando o cliente reenviou depois dele (senão `null`). São campos só de leitura, para a tela |
| GET | `/documentos/por-tributacao?competencia=` | `documento.analisar` (D287). Desde a D358 nenhuma tela usa esta rota: a visão foi para a Gestão (`/visao-geral/documentos-por-tributacao`). Sem `competencia`, a mais recente com rotinas. Resposta: `{ competencia: { chave, rotulo } \| null, tributacoes: [{ regime, rotulo, empresas, rotinas: [{ tipoRotinaId, nome, empresas }], documentos: [{ tipoDocumentoId, nome, empresas, pendentes, emAnalise, recebidos, recebidosForaPortal }], totais: { pendentes, emAnalise, recebidos } }] }`. Só entram tributações com empresa no recorte; o Fiscal conta só a carteira dele |
| POST | `/solicitacoes/:id/aceitar` | `documento.analisar`: `{ recebidoForaPortal? }`. Já analisado por outra pessoa, ou com complemento pedido → 409 `DOCUMENTO_JA_ANALISADO` com o nome de quem analisou (D352); a mesma pessoa repetindo o aceite → 200, sem gravar de novo |
| POST | `/solicitacoes/:id/complemento` | `documento.analisar`: `{ motivo, documentoAceito? }`. Documento já aceito só com `documentoAceito: true`; sem ele, ou com complemento já pedido por outra pessoa ou com outro motivo → 409 `DOCUMENTO_JA_ANALISADO` (D352) |
| POST | `/rotinas/:id/solicitacoes` | `documento.solicitar`: `{ tipoDocumentoId, titulo?, instrucoes?, obrigatorio, prazo? }` — `prazo` (AAAA-MM-DD, D246) no passado → 400; tipo inativo → 400; o mesmo documento (mesmo tipo e mesmo título) já pedido e em aberto para a empresa no mês, nesta rotina ou em outra → **409**, com a rotina e a situação na mensagem (D564) |
| GET | `/empresas/:empresaId/arquivos` | `empresa.visualizar` |
| GET / POST / PATCH | `/tipos-documento`, `/tipos-documento/:id` | leitura: interno · escrita: `rotina.configurar` (só Administrador, D320; tela Cadastros › Tipos de documento, D248). Id inexistente → 404; renomear ou inativar "Outro documento" → 422 |
| GET | `/tipos-entrega` | `painel.visualizar`: cadastro "Tipos de entrega" (D506), ativos e inativos: `{ id, nome, natureza, tributacoes, ordem, ativo, competenciaDe, competenciaAte }` (os dois últimos: "AAAA-MM" ou null, sem limite, D537). `natureza`: `GUIA`, `EXTRATO`, `RECIBO`, `DECLARACAO`, `TERMO`, `RELATORIO`, `CALCULO` ou `OUTRO`; `tributacoes`: os regimes e `PARCELAMENTO` |
| POST / PATCH | `/tipos-entrega`, `/tipos-entrega/:id` | `entrega.configurarTipos` (só o Administrador, D533): `{ nome, natureza, tributacoes, ativo?, competenciaDe?, competenciaAte? }`. Nome repetido → 409; última competência antes da primeira → 422 `PERIODO_INVALIDO`; tributação que ficaria sem nenhum tipo → 422 `TRIBUTACAO_SEM_TIPO`; id inexistente → 404 |
| GET / PUT | `/tipos-rotina/:id/documentos` | leitura: interno · escrita: `rotina.configurar` (documentos padrão) |
| GET / POST | `/rotinas-empresa/:id/documentos` | `empresa.visualizar` (o Gestor e o Fiscal consultam) / `empresa.configurarRotinas` (Supervisor e Administrador, D602) |
| PATCH | `/documentos-exigidos/:id` | `empresa.configurarRotinas` (Supervisor e Administrador, D602) |

### Calendário, indicadores, auditoria e configuração
| Método | Rota | Capability |
|---|---|---|
| GET | `/calendario?de=&ate=&responsavelId=&minhaCarteira=&somentePendentes=` | `calendario.visualizar`. Eventos `PRAZO_INTERNO`, `DATA_RECOMENDADA` (com `origem` e `naoAtendida`) e `VENCIMENTO` (com `alerta` de fim de semana/feriado); todos com a `etapa` real e, na `empresa`, o `grupo` com `numero` (D314; não existe no calendário do cliente). |
| GET | `/feriados?ano=` | `config.gerenciar` |
| POST | `/feriados` | `config.gerenciar`: `{ data, nome, abrangencia: NACIONAL|ESTADUAL|MUNICIPAL, uf?, municipio? }` (estadual exige `uf`; municipal exige `uf` e `municipio`; repetido → 409). Recalcula as datas recomendadas. |
| DELETE | `/feriados/:id` | `config.gerenciar` (recalcula as datas recomendadas) |
| GET | `/indicadores?competencia=&tipoRotinaId=&responsavelId=` | `indicadores.visualizar`. Bloco 7 (em `atual` e na `serie`): `taxaEvidenciaIdentificada`, `evidenciasIdentificadas`, `evidencias` (por situação, só em `atual`), `entregasDisponibilizadas`, `tempoMedioIdentificacaoDisponibilizacaoDias`, `entregasVisualizadas`, `percentualVisualizacao`, `guiasComPagamentoDevido`, `pagamentosNoPrazo`, `pagamentosAposVencimento`, `guiasVencidasSemPagamento`, `percentualPagamentosNoPrazo`, `rotinasComDataRecomendada`, `recomendadasNaoAtendidas`, `percentualRecomendadaAtendida`, `rotinasComPreferencia`, `preferenciasNaoAtendidas` (definições na D130). |
| GET | `/auditoria?usuario=&empresaId=&acao=&de=&ate=` | `auditoria.visualizar` (somente leitura) |
| GET | `/auditoria/exportar.csv` | `auditoria.visualizar` |
| GET | `/configuracoes` | `config.gerenciar` |
| PUT | `/configuracoes/:chave` | `config.gerenciar`: `{ valor }` |
| GET | `/tarefas` | `config.gerenciar`. As rotinas automáticas: `{ nome, descricao, expressao, quando, observacao, pausada }` (D608). A `observacao` dos alertas de prazos avisa que a rotina não roda em fim de semana nem em feriado cadastrado (D610, D614) |
| PUT | `/tarefas/:nome/situacao` | `config.gerenciar`: `{ pausada: true \| false }`. Pausa ou ativa a rotina, grava `tarefa.pausada` ou `tarefa.ativada` na auditoria e devolve a lista (D608). Rotina inexistente: 404 |
| POST | `/tarefas/:nome/executar` | `config.gerenciar`. Rotina pausada: **409** (D608) |

---

## Máquina de estados (resumo)

```
PROGRAMADO → AGUARDANDO_CLIENTE → DOCUMENTOS_EM_ANALISE → EM_ANDAMENTO → DISPONIVEL → RECEBIMENTO_CONFIRMADO
```

| De | Para | Quem |
|---|---|---|
| Programado | Aguardando cliente | Sistema (solicitação obrigatória) ou equipe |
| Aguardando cliente | Documentos em análise | **Sistema**: todas as obrigatórias recebidas |
| Documentos em análise / Em andamento / Programado | Aguardando cliente | **Sistema**: complemento ou nova solicitação obrigatória |
| Programado / Documentos em análise | Em andamento | Equipe |
| Aguardando cliente | Em andamento | Equipe, **com justificativa** |
| Em andamento / Recebimento confirmado | Guia disponível | **Sistema**: publicação de entrega |
| Guia disponível | Recebimento confirmado | **Cliente**: confirmação |
| Guia disponível / Recebimento confirmado | Em andamento | Sistema: todas as entregas canceladas |
| Qualquer status | Status anterior | Equipe, **com justificativa** (reabrir/retroceder) |

"Atrasada" não é status: é calculada pela data (prazo interno ou vencimento vencido antes de Guia disponível).

**Dimensões separadas do status** (Gestor Fiscal): `situacaoGestor` (NAO_INFORMADO | PENDENTE | CONCLUIDO_INFORMADO), `evidencia` (NAO_LOCALIZADA | EM_CONFERENCIA | IDENTIFICADA | DIVERGENTE) e a **etapa real** (`shared/etapa.ts`): APURACAO_NAO_IDENTIFICADA → DOCUMENTO_PRONTO → ENVIADO → VISUALIZADO → RECEBIDO → PAGAMENTO_PENDENTE → PAGO.

## Eventos de domínio (para integrações)

`server/src/lib/eventos.ts`. Os eventos são emitidos **depois** do commit. Uma integração assina sem alterar as regras de negócio:

| Evento | Dados |
|---|---|
| `competencia.aberta` | `competenciaId, ano, mes, criadas` |
| `rotina.statusAlterado` | `rotinaId, empresaId, de, para, ator, usuarioId` (mudanças manuais da equipe) |
| `documento.enviado` | `solicitacaoId, arquivoId, empresaId, rotinaId, avulso` |
| `documento.analisado` | `solicitacaoId, empresaId, rotinaId, resultado` |
| `entrega.publicada` | `entregaId, rotinaId, empresaId, tipo, valorCentavos` |
| `entrega.cancelada` | `entregaId, rotinaId, empresaId, motivo` |
| `entrega.preparada` | `entregaId, rotinaId, empresaId, tipo, origem` (pronta para envio, invisível ao cliente) |
| `entrega.disponibilizada` | `entregaId, rotinaId, empresaId, tipo, automatico` (pronta → visível ao cliente, sozinha ou junto com a guia, D542) |
| `demandas.importadas` | `atualizadas, conferencia, origem` |
| `lote.concluido` | `loteId, total, identificados, conferencia, duplicados` |
| `entrega.recebimentoConfirmado` | `rotinaId, empresaId, usuarioId` |
| `pagamento.informado` | `entregaId, rotinaId, empresaId, comprovante` |
| `pagamento.atualizado` | `entregaId, rotinaId, empresaId, de, para` (conferir, confirmar, recusar) |
| `pedido.novaGuia` | `pedidoId, entregaId, rotinaId, empresaId` |
| `empresa.importada` | `criadas, atualizadas, origem` |
