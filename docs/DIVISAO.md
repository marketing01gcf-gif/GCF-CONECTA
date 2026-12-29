# Divisão do desenvolvimento

Definido pelo T.I. em 18/12/2026: uma pessoa faz o app da área do cliente e duas fazem a parte interna do sistema.

| Quem | Parte | Nome |
|---|---|---|
| Dev 1 | App da área do cliente | a preencher |
| Dev 2 | Parte interna: trabalho do fiscal | a preencher |
| Dev 3 | Parte interna: gestão e administração | a preencher |

Continuam como antes, até o T.I. dizer o contrário: a automação que coloca as guias DAS na pasta padronizada é do T.I., e os e-mails ficam com quem já cuidava deles.

## Dev 1: app da área do cliente

- Telas do cliente: Início, documentos e envios, guias, pagamentos, calendário, notificações e troca de empresa.
- Instalação como aplicativo (PWA, manifest, `theme-color`).
- Nova tela Início do cliente (ramo `wip-cliente-10-12`).

## Dev 2 e Dev 3: parte interna

Separação confirmada pelo T.I. em 18/12/2026:

| | Dev 2: trabalho do fiscal | Dev 3: gestão e administração |
|---|---|---|
| Telas | Análise de documentos, Conferência, guias, documentos não identificados, carteira, celular do fiscal | Gestão, Painel, cadastro de empresas e grupos, usuários e acessos, importação, celular da gestora |
| Assuntos já feitos | Guia paga guardada (D345 a D350), D351, D352, D356, D357 | Rotinas só com o Admin (D353), D354, D355, D358 |

Os críticos da auditoria (D345 a D358) já têm commit na `main` desde 18/12/2026. O próximo lote sai de `docs/AUDITORIA_INTEGRACAO.md` (43 médios e 47 baixos), e quem escolhe é o T.I.

Regra que também aparece na tela do cliente: o Dev 2 faz a regra e combina a tela com o Dev 1.

## Parte comum: combinar antes de mudar

- Banco: `prisma/` (tabelas e migrations). Uma pessoa por vez cria migration.
- Regras usadas pelos dois lados: `shared/`.
- Rotas `/api/cliente`: o app depende delas. Mudou o formato da resposta, avise o Dev 1.
- Componentes visuais usados nas duas áreas, cores e fonte.
- Login, sessão e permissões.

## Como trabalhar no git

Regra do T.I., corrigida em 29/12/2026 e por extenso na seção "GitHub" do `CLAUDE.md`: **um ramo por item, com pull request; nunca direto na `main`.**

1. Antes de começar: `git fetch origin` e um ramo novo a partir da `main` atualizada, com a área no nome (`cliente/inicio`, `fiscal/linha-do-tempo`).
2. Commit por item; pela metade, `WIP:` no início da mensagem.
3. Para entrar na `main`: envie o ramo e abra um pull request, com os testes passando. Nunca `--force`.
4. Quem juntar um pull request avisa o outro. Se a `main` andou, traga-a para o ramo (`git merge origin/main`) e rode de novo os testes afetados.
5. Conflito com o código de outra pessoa: parar e combinar antes de escolher um lado.
6. Mudança na parte comum vai em pull request separado e pequeno.

## Número das decisões

Para duas pessoas não usarem o mesmo número em `DECISOES.md` (sugestão):

| Quem | Faixa |
|---|---|
| Dev 1 | D400 a D499 |
| Dev 2 | D500 a D599 |
| Dev 3 | D600 a D699 |

Até a D358, todos os números já foram usados.

## Ponto de parada

Em `docs/CONTINUAR.md`, cada pessoa tem a própria seção e mexe só nela.
