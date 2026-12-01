-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Entrega" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "rotinaCompetenciaId" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "competenciaId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "titulo" TEXT NOT NULL,
    "valorCentavos" INTEGER,
    "vencimento" DATETIME,
    "observacao" TEXT,
    "publicadoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publicadoPorId" TEXT,
    "canceladaEm" DATETIME,
    "canceladaPorId" TEXT,
    "motivoCancelamento" TEXT,
    "origem" TEXT NOT NULL DEFAULT 'MANUAL',
    "conferencia" TEXT,
    "sugestaoPendente" BOOLEAN NOT NULL DEFAULT false,
    "disponibilizadaEm" DATETIME,
    "disponibilizadaPorId" TEXT,
    "notificadaEm" DATETIME,
    "visualizadaEm" DATETIME,
    "visualizadaPorId" TEXT,
    "baixadaEm" DATETIME,
    "baixadaPorId" TEXT,
    "downloads" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "Entrega_rotinaCompetenciaId_fkey" FOREIGN KEY ("rotinaCompetenciaId") REFERENCES "RotinaCompetencia" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Entrega_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Entrega_publicadoPorId_fkey" FOREIGN KEY ("publicadoPorId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Entrega_disponibilizadaPorId_fkey" FOREIGN KEY ("disponibilizadaPorId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Entrega_visualizadaPorId_fkey" FOREIGN KEY ("visualizadaPorId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Entrega_baixadaPorId_fkey" FOREIGN KEY ("baixadaPorId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Entrega" ("canceladaEm", "canceladaPorId", "competenciaId", "empresaId", "id", "motivoCancelamento", "observacao", "publicadoEm", "publicadoPorId", "rotinaCompetenciaId", "tipo", "titulo", "valorCentavos", "vencimento") SELECT "canceladaEm", "canceladaPorId", "competenciaId", "empresaId", "id", "motivoCancelamento", "observacao", "publicadoEm", "publicadoPorId", "rotinaCompetenciaId", "tipo", "titulo", "valorCentavos", "vencimento" FROM "Entrega";
DROP TABLE "Entrega";
ALTER TABLE "new_Entrega" RENAME TO "Entrega";
CREATE INDEX "Entrega_rotinaCompetenciaId_idx" ON "Entrega"("rotinaCompetenciaId");
CREATE INDEX "Entrega_empresaId_competenciaId_idx" ON "Entrega"("empresaId", "competenciaId");
CREATE INDEX "Entrega_vencimento_idx" ON "Entrega"("vencimento");
CREATE INDEX "Entrega_disponibilizadaEm_idx" ON "Entrega"("disponibilizadaEm");
CREATE TABLE "new_RotinaCompetencia" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "rotinaEmpresaId" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "tipoRotinaId" TEXT NOT NULL,
    "competenciaId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "responsavelId" TEXT,
    "inicioPrevisto" DATETIME,
    "prazoInterno" DATETIME,
    "vencimentoFiscal" DATETIME,
    "docsRecebidosEm" DATETIME,
    "docsAceitosEm" DATETIME,
    "emAndamentoEm" DATETIME,
    "disponibilizadoEm" DATETIME,
    "confirmadoEm" DATETIME,
    "observacoesInternas" TEXT,
    "observacoesCliente" TEXT,
    "situacaoGestor" TEXT NOT NULL DEFAULT 'NAO_INFORMADO',
    "situacaoGestorData" DATETIME,
    "situacaoGestorOrigem" TEXT,
    "situacaoGestorAtualizadaEm" DATETIME,
    "idExternoGestor" TEXT,
    "evidencia" TEXT NOT NULL DEFAULT 'NAO_LOCALIZADA',
    "evidenciaAtualizadaEm" DATETIME,
    "dataRecomendada" DATETIME,
    "criadoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" DATETIME NOT NULL,
    CONSTRAINT "RotinaCompetencia_rotinaEmpresaId_fkey" FOREIGN KEY ("rotinaEmpresaId") REFERENCES "RotinaEmpresa" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "RotinaCompetencia_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "RotinaCompetencia_tipoRotinaId_fkey" FOREIGN KEY ("tipoRotinaId") REFERENCES "TipoRotina" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "RotinaCompetencia_competenciaId_fkey" FOREIGN KEY ("competenciaId") REFERENCES "Competencia" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "RotinaCompetencia_responsavelId_fkey" FOREIGN KEY ("responsavelId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_RotinaCompetencia" ("atualizadoEm", "competenciaId", "confirmadoEm", "criadoEm", "disponibilizadoEm", "docsAceitosEm", "docsRecebidosEm", "emAndamentoEm", "empresaId", "id", "inicioPrevisto", "observacoesCliente", "observacoesInternas", "prazoInterno", "responsavelId", "rotinaEmpresaId", "status", "tipoRotinaId", "vencimentoFiscal") SELECT "atualizadoEm", "competenciaId", "confirmadoEm", "criadoEm", "disponibilizadoEm", "docsAceitosEm", "docsRecebidosEm", "emAndamentoEm", "empresaId", "id", "inicioPrevisto", "observacoesCliente", "observacoesInternas", "prazoInterno", "responsavelId", "rotinaEmpresaId", "status", "tipoRotinaId", "vencimentoFiscal" FROM "RotinaCompetencia";
DROP TABLE "RotinaCompetencia";
ALTER TABLE "new_RotinaCompetencia" RENAME TO "RotinaCompetencia";
CREATE INDEX "RotinaCompetencia_empresaId_competenciaId_idx" ON "RotinaCompetencia"("empresaId", "competenciaId");
CREATE INDEX "RotinaCompetencia_competenciaId_status_idx" ON "RotinaCompetencia"("competenciaId", "status");
CREATE INDEX "RotinaCompetencia_competenciaId_evidencia_idx" ON "RotinaCompetencia"("competenciaId", "evidencia");
CREATE INDEX "RotinaCompetencia_responsavelId_idx" ON "RotinaCompetencia"("responsavelId");
CREATE INDEX "RotinaCompetencia_prazoInterno_idx" ON "RotinaCompetencia"("prazoInterno");
CREATE INDEX "RotinaCompetencia_vencimentoFiscal_idx" ON "RotinaCompetencia"("vencimentoFiscal");
CREATE INDEX "RotinaCompetencia_dataRecomendada_idx" ON "RotinaCompetencia"("dataRecomendada");
CREATE UNIQUE INDEX "RotinaCompetencia_rotinaEmpresaId_competenciaId_key" ON "RotinaCompetencia"("rotinaEmpresaId", "competenciaId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- ─────────────────────────────────────────────────────────────────────────────
-- Backfill (Bloco 2): os dados existentes continuam válidos.
-- ─────────────────────────────────────────────────────────────────────────────

-- 1) Entregas já publicadas nasceram disponibilizadas (visíveis ao cliente).
UPDATE "Entrega" SET "disponibilizadaEm" = "publicadoEm", "disponibilizadaPorId" = "publicadoPorId" WHERE "disponibilizadaEm" IS NULL;

-- 2) Notificado: primeira notificação "entrega disponível" da rotina.
UPDATE "Entrega" SET "notificadaEm" = (
  SELECT MIN(n."criadoEm") FROM "Notificacao" n
  WHERE n."tipo" = 'ENTREGA_DISPONIVEL' AND n."link" LIKE ('%/rotinas/' || "Entrega"."rotinaCompetenciaId")
) WHERE "notificadaEm" IS NULL;

-- 3) Visualizado / baixado pelo cliente: reconstruído a partir da auditoria de arquivos (somente usuários externos).
UPDATE "Entrega" SET
  "visualizadaEm" = (
    SELECT MIN(a."criadoEm") FROM "AuditLog" a JOIN "Arquivo" f ON f."id" = a."entidadeId" JOIN "Usuario" u ON u."id" = a."usuarioId"
    WHERE a."acao" = 'arquivo.visualizacao' AND f."entregaId" = "Entrega"."id" AND u."tipo" = 'EXTERNO'),
  "visualizadaPorId" = (
    SELECT a."usuarioId" FROM "AuditLog" a JOIN "Arquivo" f ON f."id" = a."entidadeId" JOIN "Usuario" u ON u."id" = a."usuarioId"
    WHERE a."acao" = 'arquivo.visualizacao' AND f."entregaId" = "Entrega"."id" AND u."tipo" = 'EXTERNO' ORDER BY a."criadoEm" ASC LIMIT 1),
  "baixadaEm" = (
    SELECT MIN(a."criadoEm") FROM "AuditLog" a JOIN "Arquivo" f ON f."id" = a."entidadeId" JOIN "Usuario" u ON u."id" = a."usuarioId"
    WHERE a."acao" = 'arquivo.download' AND f."entregaId" = "Entrega"."id" AND u."tipo" = 'EXTERNO'),
  "baixadaPorId" = (
    SELECT a."usuarioId" FROM "AuditLog" a JOIN "Arquivo" f ON f."id" = a."entidadeId" JOIN "Usuario" u ON u."id" = a."usuarioId"
    WHERE a."acao" = 'arquivo.download' AND f."entregaId" = "Entrega"."id" AND u."tipo" = 'EXTERNO' ORDER BY a."criadoEm" ASC LIMIT 1),
  "downloads" = (
    SELECT COUNT(*) FROM "AuditLog" a JOIN "Arquivo" f ON f."id" = a."entidadeId" JOIN "Usuario" u ON u."id" = a."usuarioId"
    WHERE a."acao" = 'arquivo.download' AND f."entregaId" = "Entrega"."id" AND u."tipo" = 'EXTERNO');

-- 4) Evidência: rotina com entrega ativa tem documento identificado.
UPDATE "RotinaCompetencia" SET
  "evidencia" = 'IDENTIFICADA',
  "evidenciaAtualizadaEm" = (SELECT MIN(e."publicadoEm") FROM "Entrega" e WHERE e."rotinaCompetenciaId" = "RotinaCompetencia"."id" AND e."canceladaEm" IS NULL)
WHERE EXISTS (SELECT 1 FROM "Entrega" e WHERE e."rotinaCompetenciaId" = "RotinaCompetencia"."id" AND e."canceladaEm" IS NULL);
