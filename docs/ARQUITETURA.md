# Arquitetura e pontos de extensão

## Visão geral

```
Navegador (React + Vite + Tailwind)
        │  HTTPS, cookie de sessão httpOnly + header X-CSRF-Token
        ▼
Node.js (Express 5) ─ um único processo
  ├─ /api/*   → middlewares → rotas finas → services (regras) → Prisma
  ├─ /*       → build estático do React (dist/web), com fallback de SPA
  └─ node-cron → alertas diários, abertura de competência, limpeza, retenção
        │
        ├─ Banco: SQLite (piloto) │ PostgreSQL/MySQL (produção), via Prisma
        └─ Arquivos: StorageService → disco (STORAGE_DIR, fora da pasta pública) │ S3 no futuro
```

### Caminho de uma requisição da API

1. `helmet` (cabeçalhos de segurança e CSP) → rate limit geral → JSON (1 MB) → `cookie-parser`.
2. `carregarSessao`: valida o cookie (hash SHA-256), a expiração absoluta, a inatividade e o status do usuário. Calcula as capabilities internas.
3. `verificarCsrf`: em métodos de escrita, compara o header com o cookie.
4. `requireAuth` (MFA pendente ou obrigatório) → `requireInterno`/`requireExterno` → `requireCap` ou `requireEmpresaAccess(cap)`.
5. A rota valida a entrada com **zod** e chama o **service**. Toda regra de negócio, auditoria e notificação fica no service.
6. `tratadorErros` converte `AppError`, erros do Prisma e do Multer em JSON com mensagem em português.

## Estrutura de pastas

```
prisma/               schema.prisma, migrations versionadas, seed (demonstração)
shared/               domínio compartilhado servidor/front (status, rótulos, CNPJ)
server/src/
  app.ts, index.ts, rotas.ts, bootstrap.ts
  config/env.ts       variáveis de ambiente validadas (zod)
  lib/                prisma, erros, validação, datas, cripto, texto, eventos
  middleware/         sessão/autenticação, CSRF, isolamento por empresa, limites, erros
  modules/
    acesso/           mapa de capabilities + resolução de acesso (isolamento)
    auth/             login, cadastro, senha, sessão, MFA/TOTP
    usuarios/ vinculos/ empresas/ (inclui importação)
    rotinas/          catálogo, configuração, competências, máquina de estados, painel, cliente
    documentos/       tipos, exigidos, solicitações, envio, análise
    entregas/ arquivos/ (StorageService, upload, download)
    notificacoes/     in-app + canais plugáveis (e-mail) + templates
    calendario/ indicadores/ auditoria/ config/
  jobs/               agendador, alertas, retenção
server/tests/         vitest + supertest (auth, permissões, isolamento, máquina de estados...)
web/src/              React: pages/cliente, pages/interno, components, lib
scripts/              build do servidor, empacotamento para deploy
```

## Modelo de segurança

- **Isolamento multiempresa:** `calcularAcessosExternos()` é a fonte única de verdade. Considera só vínculos `APROVADO`, usuário ativo e empresa ativa; o *Administrador do grupo* se estende ao grupo. É recalculado a cada requisição, por isso a revogação vale na hora. Todas as consultas de cliente filtram por `empresaId` **e** pelo id do recurso.
- **Sessões** em tabela: a revogação, o bloqueio ou a troca de senha apagam as sessões na hora.
- **Arquivos** nunca são servidos como estáticos. O nome no disco é aleatório (48 hex), há verificação de magic bytes e SHA-256, e todo download é auditado.
- **Auditoria** só por inserção; não existe rota de alteração ou exclusão.

## Pontos de extensão (integrações futuras)

### 1. Armazenamento de arquivos (`StorageService`)
`server/src/modules/arquivos/storage.service.ts` define a interface `salvar / abrir / remover / existe`. Para usar S3 (ou compatível: R2, MinIO, Wasabi):

```ts
export class StorageS3 implements StorageService {
  async salvar(conteudo: Buffer) { /* PutObject com chave aleatória */ return chave; }
  async abrir(chave: string) { /* GetObject → Readable */ }
  async remover(chave: string) { /* DeleteObject */ }
  async existe(chave: string) { /* HeadObject */ }
}
export const storage: StorageService = new StorageS3(...);
```
Nenhum outro arquivo muda. A coluna `Arquivo.chaveArmazenamento` guarda a chave.

### 2. Canais de notificação
`server/src/modules/notificacoes/canais.ts` define a interface `CanalNotificacao { nome, ativo(), enviar(destinatario, mensagem) }`. O canal **in-app** é sempre gravado; o **e-mail** liga quando o SMTP está configurado. Para o WhatsApp, implemente `canalWhatsApp.enviar` com o provedor escolhido (o destinatário já traz o `telefone`) e faça `ativo()` retornar verdadeiro. Os textos ficam em `templates.ts`.

### 3. Fontes de empresas (importação)
`FonteEmpresas { nome, ler(): Promise<LinhaBruta[]> }` em `server/src/modules/empresas/importacao.service.ts`. Hoje existe a fonte de planilha. Uma fonte "API do sistema contábil" só precisa devolver as linhas; `importarDeFonte()` reaproveita validação de CNPJ, criação/atualização por CNPJ, vínculo de solicitações pendentes e auditoria.

### 4. Eventos de domínio
`server/src/lib/eventos.ts` (`assinar` / `emitir`) e a lista de eventos em `docs/API.md`. Exemplos de uso futuro: webhooks para o ERP, mensagens de WhatsApp em "entrega publicada" e sincronização de status com sistemas de tarefas. Os ouvintes são isolados: uma falha não afeta o usuário.

### 5. Rotinas automáticas
`server/src/jobs/agendador.ts`: basta acrescentar `{ nome, descricao, expressao, executar }` ao vetor `tarefas`. A tarefa aparece automaticamente em *Configurações → Rotinas automáticas*, com o botão "Executar agora".

### 6. Novos tipos de rotina e documentos
Tudo vem do catálogo (`TipoRotina`, `TipoDocumento`, `DocumentoPadraoRotina`), editável pela interface. Não é preciso mudar código para criar rotinas customizadas.

### 7. Fonte de demandas do gestor atual (`FonteDemandas`)
`server/src/modules/demandas/demandas.service.ts`: `FonteDemandas { nome, ler(): Promise<LinhaDemandaBruta[]> }`. Hoje existe a fonte de planilha. Uma API do gestor atual só precisa devolver as linhas e chamar `importarDemandasDeFonte()`, que reaproveita validação, correspondência, conferência, divergências e auditoria.

### 8. Fonte de documentos (`FonteDocumentos`)
`server/src/modules/lotes/lotes.service.ts`: `FonteDocumentos { nome, origem, listar(): AsyncIterable<{ caminho, conteudo }> }` e `importarDeFonteDocumentos()`. Hoje: envio pela tela (pasta/arquivos) e ZIP (`fonteZip`). Futuro: agente local que sincroniza as pastas do escritório, ou integração com o Domínio. O agente pode usar os endpoints REST do lote (`docs/API.md`), mas precisará de autenticação de máquina (token de API), que ainda não existe.

### 9. Regras de evidência e de divergência
`registrarVerificadorEvidencia()` (`evidencia.service.ts`) e `registrarFonteDivergencias()` (`divergencias.service.ts`) permitem que novos módulos acrescentem regras sem alterar o motor (ex.: o lote de documentos registra "documento incompatível"). A regra "pagamento não informado" (guia vencida sem pagamento, Bloco 5) faz parte do próprio motor (`avaliarRotina`).

### 10. Pagamento de guias e pedidos do cliente
`server/src/modules/pagamentos/`: `pagamentos.regras.ts` (regras puras: guia vencida, bloqueio do download do cliente, etapa) e `pagamentos.service.ts` (informar, anexar, conferir/confirmar/recusar, substituição de guia, pedidos e alerta diário). O `PedidoCliente` tem `tipo` (hoje só `NOVA_GUIA`), pronto para outros pedidos do cliente.

### 11. Calendário preventivo e feriados
`server/src/modules/preventivo/`: `regras.ts` (puro: Páscoa e feriados nacionais móveis, `CalendarioUtil` com dias úteis por localidade, data recomendada e alerta de conferência do vencimento), `preventivo.service.ts` (feriados, recálculo das datas recomendadas, alerta diário) e `registro.ts` ("preferência não atendida", chamado pela máquina de estados ao disponibilizar). O recálculo (`recalcularDatasRecomendadas`) é o único lugar que grava `dataRecomendada` e o prazo interno derivado; outras regras de antecipação (ex.: um calendário de feriados de uma API pública) entram carregando mais `Feriado` — nenhum vencimento é ajustado automaticamente por feriado.

### 12. Visão geral e indicadores do processo
`server/src/modules/visaoGeral/visaoGeral.service.ts` monta a visão geral só com **leituras** e reaproveita os filtros já existentes (`filtroCarteiraRotina`, `filtroProntoParaEnvio`, `filtroAtrasadas`, `filtroProximasDaRecomendada`, `resumoGrupos`, `etapaReal`), para os números baterem com o painel, as divergências e a conferência. Os indicadores do processo ficam em `indicadoresDoProcesso()` (`indicadores.service.ts`, função pura testada sem banco). O painel do cliente é calculado em `painelCliente()` (`cliente.service.ts`), filtrado pelas capabilities do perfil antes de consultar o banco.

## Migração para PostgreSQL

1. Crie o banco e o usuário no PostgreSQL.
2. Em `prisma/schema.prisma`, troque `provider = "sqlite"` por `provider = "postgresql"`.
3. Gere uma migração inicial limpa para o PostgreSQL (as migrations SQLite não são reaproveitáveis entre provedores): mova `prisma/migrations` para backup e rode `npx prisma migrate dev --name inicial` apontando para um PostgreSQL de desenvolvimento.
4. Ajuste `DATABASE_URL="postgresql://usuario:senha@host:5432/portal?schema=public"`.
5. Para migrar os dados do piloto, exporte as tabelas do SQLite (ex.: `sqlite3 .dump` → ajuste → `psql`) ou use uma ferramenta como `pgloader`.
6. Rode a suíte de testes contra o PostgreSQL.

O schema já evita recursos exclusivos do SQLite: sem enums nativos, sem `Json`, buscas por coluna normalizada e valores em centavos.

## Escala e operação

- **Uma instância** do Node atende o porte atual (≈25 usuários internos e 350 empresas). Para escalar horizontalmente: troque o *store* do `express-rate-limit` por Redis e deixe `JOBS_ATIVOS=true` em uma única instância.
- **Backup:** copie o arquivo do banco (com o processo parado, ou use `sqlite3 .backup`) e a pasta `STORAGE_DIR`. No PostgreSQL, use `pg_dump`.
- **Logs:** a saída padrão (`console`) é capturada pelo PM2 ou pelo painel da Hostinger.
