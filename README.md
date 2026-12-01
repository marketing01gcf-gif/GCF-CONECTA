# Portal de Acompanhamento Fiscal — GCF

Portal web do **Grupo Conceito Fiscal** para centralizar a comunicação operacional da área fiscal com os clientes.

- **O cliente** acompanha as rotinas fiscais de cada CNPJ, envia documentos, baixa guias e confirma o recebimento.
- **A equipe** controla prazos, analisa documentos, executa as apurações e publica as entregas.

O cliente **nunca** altera status internos. O portal **não** calcula impostos nem gera guias: ele acompanha as rotinas e publica os arquivos produzidos em outros sistemas.

> Decisões de projeto: [`DECISOES.md`](DECISOES.md) · API: [`docs/API.md`](docs/API.md) · Arquitetura e integrações: [`docs/ARQUITETURA.md`](docs/ARQUITETURA.md)

## Tecnologias

Node.js (≥ 20.19, recomendado 22 LTS) · Express 5 · TypeScript · Prisma 6 (SQLite no piloto, compatível com PostgreSQL) · React 19 · Vite · Tailwind CSS 4 · zod · argon2id · node-cron · nodemailer · Vitest + Supertest.

## Instalação (desenvolvimento)

```bash
npm install                 # instala as dependências e gera o Prisma Client
cp .env.example .env        # no Windows: copy .env.example .env
# edite o .env: gere CHAVE_CRIPTOGRAFIA com
#   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
# e, em desenvolvimento, use COOKIE_SECURE=false e TRUST_PROXY=0
npx prisma migrate deploy   # cria o banco SQLite (prisma/dev.db) com as migrations
npm run seed                # (opcional) dados de demonstração
npm run dev                 # API em http://localhost:3000 + interface em http://localhost:5173
```

Abra **http://localhost:5173**. O Vite encaminha `/api` para a porta 3000.

> O npm 11 pede aprovação para scripts de instalação. Os pacotes necessários (`prisma`, `@prisma/client`, `@prisma/engines` e `esbuild`) já estão liberados em `allowScripts` no `package.json`.

## Dados de demonstração (somente desenvolvimento)

`npm run seed` **apaga o banco configurado** e cria dados fictícios:
- o grupo **Grupo Exemplo Participações**, com as empresas Alfa, Beta, Gama e Delta;
- mais 20 empresas variadas;
- rotinas de Simples Nacional/DAS, Parcelamento, DIFAL, ICMS e ISS;
- competências 09/2026 e 10/2026 (encerradas, algumas atrasadas) e 11/2026 (em andamento);
- documentos em todos os status, entregas publicadas e confirmadas.

**Senha de todos os usuários: `Gcf@2026Teste`**

| Perfil | E-mail |
|---|---|
| Administrador do sistema | `admin@gcf.local` |
| Gestor/Supervisor | `gestor@gcf.local` |
| Fiscal (carteira Alfa, Beta...) | `fiscal1@gcf.local` |
| Fiscal (carteira Gama, Delta...) | `fiscal2@gcf.local` |
| Cliente: Administrador do grupo (Alfa, Beta, Gama, Delta) | `grupo@cliente.local` |
| Cliente: Responsável (Alfa) | `responsavel@alfa.local` |
| Cliente: Financeiro (Alfa e Beta) | `financeiro@alfa.local` |
| Cliente: Administrativo (Alfa) | `administrativo@alfa.local` |
| Cliente: Responsável (Beta) | `responsavel@beta.local` |
| Cliente sem acesso (solicitação pendente) | `novo@cliente.local` |

CNPJs do grupo, com dígitos verificadores corrigidos (ver D25 em `DECISOES.md`):

| Empresa | CNPJ |
|---|---|
| Alfa | 12.345.678/0001-95 |
| Beta | 23.456.789/0001-95 |
| Gama | 34.567.890/0001-30 |
| Delta | 45.678.901/0001-75 |

O seed imprime no final um **código de convite** válido para a Delta.

O caso da especificação já vem montado: a Empresa Alfa, na competência 11/2026, enviou o extrato bancário e o relatório de operações interestaduais segue pendente.

> ⚠️ Nunca use essas credenciais em produção. O seed se recusa a rodar com `NODE_ENV=production`.

## Scripts

| Script | O que faz |
|---|---|
| `npm run dev` | API (tsx watch) + interface (Vite) em modo desenvolvimento |
| `npm run dev:reiniciar` | Encerra só os processos Node **deste projeto**, limpa os temporários do Prisma, roda `prisma generate` e sobe o `npm run dev` (opções: `-- -NovaJanela`, `-- -SemIniciar`, `-- -Simular`) |
| `npm run build` | Gera `dist/web` (React) e `dist/server/index.js` (esbuild) |
| `npm start` | `prisma migrate deploy` + inicia o servidor de produção |
| `npm run seed` | Recria os dados de demonstração |
| `npm test` | Testes automatizados (banco SQLite próprio em `prisma/test.db`) |
| `npm run e2e` | Testes de ponta a ponta (Playwright): build + banco próprio `prisma/e2e.db` com o seed + servidor na porta 3100. Prints em `e2e/prints/` |
| `npm run typecheck` | Verificação de tipos do servidor e da interface |
| `npm run pacote` | Build + ZIP de deploy em `pacote/` |
| `npm run db:migrate` | Cria uma nova migration (desenvolvimento) |

## Testes

```bash
npm test
```

São 10 arquivos e mais de 80 testes. Cobrem:
- autenticação: cadastro, bloqueio por tentativas, CSRF, sessões, recuperação de senha e MFA;
- vínculos e convites;
- **isolamento multiempresa**: a Alfa não lista, baixa, envia nem confirma nada da Beta por nenhuma rota, mesmo trocando IDs na URL ou no corpo;
- permissões por perfil;
- máquina de estados;
- abertura de competência idempotente;
- documentos: o exemplo da Alfa, complemento e versionamento;
- importação, calendário, indicadores e eventos.

## Deploy na Hostinger (Web App Node.js, upload de ZIP)

1. **Gere o pacote** no seu computador:
   ```bash
   npm install
   npm run pacote      # → pacote/portal-fiscal-gcf-<versão>-<data>.zip
   ```
   O ZIP traz `dist/` pronto, `prisma/` (schema e migrations), `package.json`, `package-lock.json`, `.env.example` e a documentação. Ele **não** traz `node_modules`, `.env`, banco de dados nem arquivos enviados.
2. No hPanel, crie (ou abra) o site do tipo **aplicação Node.js** e escolha o envio por **arquivo ZIP**. Os nomes dos campos podem variar conforme a versão do painel.
   - **Versão do Node:** 22.x (ou 20.x).
   - **Comando de instalação:** `npm install --omit=dev` (ou o padrão do painel).
   - **Comando de build:** deixe vazio, porque o pacote já vem compilado.
   - **Comando de início:** `npm start` (aplica as migrations e sobe o servidor). Se o painel pedir um arquivo de entrada, use `dist/server/index.js` e rode `npx prisma migrate deploy` uma vez pelo terminal/SSH a cada nova versão.
3. Em **Variáveis de ambiente**, configure as variáveis abaixo (veja `.env.example`):
   - `NODE_ENV=production`, `APP_URL=https://seu-dominio`, `COOKIE_SECURE=true`, `TRUST_PROXY=1`;
   - `CHAVE_CRIPTOGRAFIA` (32 bytes em base64; **guarde em local seguro**, porque sem ela os segredos de MFA não são lidos);
   - `DATABASE_URL="file:/home/<usuario>/dados-portal/portal.db"`: **caminho absoluto fora da pasta da aplicação**, para o banco não ser apagado num novo deploy;
   - `STORAGE_DIR=/home/<usuario>/dados-portal/arquivos`: também fora da pasta da aplicação;
   - `ADMIN_EMAIL`, `ADMIN_NOME` e `ADMIN_SENHA_INICIAL` para criar o primeiro administrador automaticamente. Depois do primeiro acesso, troque a senha e apague `ADMIN_SENHA_INICIAL`;
   - SMTP (`EMAIL_ATIVO=true`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`), se quiser e-mails. A Hostinger oferece SMTP para contas de e-mail do domínio.
   - O `PORT` normalmente é definido pela própria plataforma.
4. Inicie a aplicação e acesse `https://seu-dominio`. Entre com o administrador inicial, ative o MFA em *Meu perfil* e cadastre a equipe em *Usuários*.
5. **Carga inicial:** em *Empresas → Importar planilha*, baixe o modelo, preencha a carteira (cerca de 350 empresas) e importe. Depois:
   - em *Configuração de rotinas → Atribuir em lote*, aplique o DAS às empresas do Simples Nacional;
   - em *Competências*, abra o mês.

**Atualizações:** gere um novo ZIP, envie e reinicie. As migrations são aplicadas pelo `npm start`. Como o banco e os arquivos ficam fora da pasta da aplicação, eles são preservados.

> Se o plano não permitir gravar fora da pasta da aplicação, use um banco gerenciado (a Hostinger oferece MySQL; troque o `provider` para `mysql` — ver `docs/ARQUITETURA.md`) e faça backup da pasta de arquivos antes de cada deploy.

## Deploy em VPS com PM2

```bash
git clone <repositório> portal && cd portal     # ou descompacte o ZIP do pacote
npm ci                                          # (do ZIP: npm install --omit=dev)
cp .env.example .env && nano .env               # mesmas variáveis da seção anterior
npm run build                                   # não é necessário se veio do ZIP
npx prisma migrate deploy
npm i -g pm2
pm2 start ecosystem.config.cjs && pm2 save && pm2 startup
```

Coloque um proxy reverso com HTTPS na frente (ex.: Nginx + Let's Encrypt). Mantenha **uma única instância** (`exec_mode: fork`), porque o rate limit é em memória e as rotinas automáticas devem rodar uma vez só.

```nginx
server {
  server_name portal.seudominio.com.br;
  client_max_body_size 30m;            # ≥ UPLOAD_TAMANHO_MAXIMO_MB
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

## Rotinas automáticas

Os horários seguem o fuso `TZ_APLICACAO`, padrão `America/Fortaleza`. Tudo é ligado por `JOBS_ATIVOS=true`.

| Tarefa | Quando | Configuração |
|---|---|---|
| Alertas de prazo, vencimento e atraso | diariamente às 07:00 | antecedência em *Configurações* (padrão de 3 dias) |
| Abertura da competência anterior | dia 1º às 02:00 | desligada por padrão (*Configurações*) |
| Limpeza de sessões expiradas | diariamente às 03:15 | — |
| Retenção de arquivos | dia 2 às 03:30 | prazo de guarda (6 anos) e exclusão automática (desligada) |

Todas podem ser executadas manualmente em *Configurações → Rotinas automáticas*.

## Checklist de produção

- [ ] `NODE_ENV=production`, `COOKIE_SECURE=true` e site somente em HTTPS
- [ ] `CHAVE_CRIPTOGRAFIA` gerada e guardada em cofre de senhas
- [ ] Banco e `STORAGE_DIR` fora da pasta da aplicação, com **backup diário** de ambos
- [ ] `ADMIN_SENHA_INICIAL` removida após o primeiro acesso; MFA ativo para os administradores (ou *MFA obrigatório para a equipe* ligado)
- [ ] Texto do **termo de uso e política de privacidade** revisado pelo jurídico/DPO (em `web/src/pages/auth/Termos.tsx`; ao alterar, atualize `TERMO_VERSAO_ATUAL`)
- [ ] Logo oficial em `web/public/logo.svg` e cores em `web/src/index.css` (variáveis `--color-marca-*`)
- [ ] SMTP configurado e testado (recuperação de senha e convites)

## Identidade visual

- **Cores:** variáveis `--color-marca-50…900` em `web/src/index.css`. As cores de status são fixas, para manter o significado.
- **Logo:** substitua `web/public/logo.svg`.
- **Nome nos e-mails:** `server/src/modules/notificacoes/templates.ts`.
