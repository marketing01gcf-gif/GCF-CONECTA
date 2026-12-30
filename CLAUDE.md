# CLAUDE.md — GCF Conecta (Portal de Acompanhamento Fiscal)

Portal do Grupo Conceito Fiscal. O cliente acompanha as rotinas fiscais de cada CNPJ, envia documentos e recebe guias; a equipe controla prazos e publica as entregas. Quem trabalha nas rotinas é o Fiscal (só a própria carteira), o Supervisor (todas as carteiras) e, só em emergência, o Administrador (D607); o Gestor só consulta, e empresas e grupos são só do Administrador (D600–D605, `docs/PERFIL_GESTOR.md`).

Stack: Express 5 + TypeScript, Prisma 6 (SQLite), React 19 + Vite + Tailwind 4, Vitest + Supertest e Playwright.

Antes de começar, leia:
- @docs/DIVISAO.md: quem faz o quê, o que é parte comum e como usar os ramos;
- @docs/MEMORIA.md: contexto, perfis e o porquê das decisões;
- [`docs/CONTINUAR.md`](docs/CONTINUAR.md): estado atual, pendências e comandos;
- [`DECISOES.md`](DECISOES.md): decisões numeradas: todas até a **D358** e, por área, **D400 a D412**, **D500 a D568**, **D600 a D614** e **D617**; para número novo, use a faixa da sua área em `docs/DIVISAO.md`;
- [`README.md`](README.md).

## Regras invioláveis

1. **Isolamento por empresa.** Uma empresa nunca vê, recebe ou altera dados de outra.
   - Toda rota do cliente filtra pela empresa do vínculo de quem pede.
   - Recurso de outra empresa → **404**, não 403, para não revelar que existe.
   - Toda rota nova em `/api/cliente` entra na varredura de `server/tests/isolamento.empresas.test.ts`.
   - Notificações do cliente respeitam o escopo `?empresaId=`.
2. **Nenhum dado real** em código, testes, seed, fixtures, prints, documentação ou git. Só dados sintéticos.
   - A pasta `amostras-das/` tem guias reais de clientes: nunca versionar, nunca copiar dados dela para lugar nenhum.
   - Mascarar o CNPJ em qualquer saída.
3. **Só o Dev 1 (app do cliente) mexe no PWA/manifest** (nem no `theme-color` `#0b1220` do `web/index.html`). **Ninguém mexe no TEXTO dos e-mails** (`server/src/modules/notificacoes/templates.ts`), que é de outra pessoa.
4. **Evoluir, não reconstruir.** Migrations só aditivas: nada de apagar ou renomear coluna ou tabela.
5. **Reiniciar o ambiente só com `npm run dev:reiniciar`.** Nunca encerrar todos os `node.exe`: o Claude Code também roda em Node.
   - O `npm run dev` aberto trava o engine do Prisma (EPERM no `prisma generate`); o script resolve isso.
6. **Banco:** não rodar `prisma migrate reset` / `npm run db:reset` sem autorização explícita e atual de quem responde pelo projeto.
   - Para recriar o banco de demonstração: backup do `prisma/dev.db` (pasta `backups-*`), depois `npx prisma migrate deploy` e `npm run seed`.
7. **Commit só quando pedido.** Nunca versionar `.env`, bancos (`*.db`), `storage*`, `backups-*`, `pacote/`, `e2e/prints` ou `amostras-das/`.
   - Terminar a mensagem de commit com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
8. **Não procurar arquivos fora da pasta do projeto.**
9. **Na dúvida, escolher a opção mais segura** e registrar em `DECISOES.md`.
10. E-mails e dados pessoais de quem trabalha no projeto são privados: não vão para serviços externos.
11. **Este repositório é público.** Commit, pull request, issue e print ficam visíveis para qualquer pessoa, e o histórico guarda mesmo depois de apagar. Conferir o `git diff` antes de cada envio e usar no git o e-mail anônimo do GitHub.
12. **Um ramo por item, com pull request; nunca direto na `main`** (seção "GitHub"). Nunca usar `git push --force`.

## GitHub (regra do T.I., corrigida em 29/12/2026)

O repositório oficial é `https://github.com/marketing01gcf-gif/GCF-CONECTA`, usado pelo T.I. e pela equipe.

- **Conferir o endereço:** `git remote -v` tem de mostrar esse `origin`.
- **Antes de começar cada item:** `git fetch origin` e um ramo novo a partir da `main` atualizada, com a área no nome: `git switch --no-track -c fiscal/assunto origin/main`.
- **Item pronto e testado:** `git push origin <ramo>` e um pull request para a `main`, com um resumo em português simples.
- **A `main` só muda por pull request.** Nunca `git push origin main`. Quem juntar avisa o outro.
- **Se a `main` andou enquanto o ramo estava aberto:** `git merge origin/main` no ramo e rodar de novo os testes afetados.
- **Nunca** `git push --force`.
- **Nunca subir** `.env`, `*.db`, `storage*`, `backups-*`, `pacote/`, prints, `.vscode/`, `amostras-das/` nem `referencia-layout/`. Na dúvida, conferir o `.gitignore`.
- **Conflito com o código de outra pessoa:** não escolher sozinho. Parar e explicar em português simples.
- **E-mail dos commits:** o anônimo do GitHub ou o `@gcf.local` do histórico, nunca o pessoal. Conferir com `git log --format=%ae origin/main..HEAD` antes do push.
- **Ramos antigos** (`seguranca-*`) são cópias locais, com o histórico de antes do GitHub: nunca enviar.

## Pegadinhas deste Windows

- **PowerShell 5.1 corrompe UTF-8.** `Get-Content`/`Set-Content` trocam "ã/ç/—" por "Ã£/Ã§/â€”".
  - Editar arquivos só com as ferramentas Edit/Write (ou um script Node em arquivo).
- **Barra invertida some em heredoc / `node -e` no Git Bash.** Texto com `\` (regex, `\|` em Markdown) só via Edit.
- **Vitest só pelo PowerShell** (ou `cmd`). No Git Bash a pasta vira `c:` minúsculo, o vitest se carrega duas vezes e todas as suítes caem com `Cannot read properties of undefined (reading 'config')`, sem rodar nenhum teste.
- **No e2e,** o `tsconfig` da raiz não tem a lib DOM: em `page.evaluate`, usar expressão em string.

## Como trabalhar

- **Tudo em português:** código, telas, mensagens, docs e commits. Para o cliente, linguagem simples; ele nunca vê status internos, só as etapas dele.
- **Por bloco:**
  1. implementar;
  2. vitest do bloco;
  3. cenários e2e novos em `e2e/NN-*.spec.ts`, com prints numerados (o último usado é o 643);
  4. atualizar `DECISOES.md`, `README.md`, `docs/API.md` e `docs/ROTEIRO_VERIFICACAO.md`.
- **Ao fim:** `npm run typecheck`, `npm test`, `npm run e2e`, `npm run contraste` e `npm run pacote`.
- **Bancos e logs de teste:**
  - O vitest usa `prisma/test.db`.
  - O e2e usa `prisma/e2e.db` na porta 3100; o `globalSetup` refaz o seed e apaga `e2e/prints/`.
  - Porta 3100 ocupada por outro sistema do computador: não fechar o que não é seu; usar `PORTA_E2E` (D561), por exemplo `$env:PORTA_E2E = '3110'; npm run e2e`. Roteiro novo usa `URL_E2E` (`e2e/apoio.ts`), nunca o endereço escrito.
  - Logs vão em `e2e/logs/`.
- **Interface:**
  - Cores só por tokens em `web/src/index.css`, nos dois temas (escuro e `html[data-tema='claro']`, que é o padrão desde a D309), e precisam passar no `npm run contraste` (AA).
  - Alvos de toque com no mínimo 44x44 px e sem rolagem lateral de 360 a 1920 px.
  - Celular (até 767 px) usa a barra inferior; tablet, a gaveta; computador, o menu lateral.
- **Segurança da página:** a CSP só aceita scripts do próprio site. Nada de script inline; use arquivo em `web/public/`.
