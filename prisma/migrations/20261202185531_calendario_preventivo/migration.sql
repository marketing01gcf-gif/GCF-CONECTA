-- AlterTable
ALTER TABLE "Empresa" ADD COLUMN "preferenciaAtualizadaEm" DATETIME;
ALTER TABLE "Empresa" ADD COLUMN "preferenciaEntregaObservacao" TEXT;
ALTER TABLE "Empresa" ADD COLUMN "preferenciaEntregaTipo" TEXT;
ALTER TABLE "Empresa" ADD COLUMN "preferenciaEntregaValor" INTEGER;

-- CreateTable
CREATE TABLE "Feriado" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "data" DATETIME NOT NULL,
    "nome" TEXT NOT NULL,
    "abrangencia" TEXT NOT NULL,
    "uf" TEXT,
    "municipio" TEXT,
    "chave" TEXT NOT NULL,
    "criadoPorId" TEXT,
    "criadoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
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
    "dataRecomendadaOrigem" TEXT,
    "recomendadaNaoAtendidaEm" DATETIME,
    "prazoInternoManual" BOOLEAN NOT NULL DEFAULT false,
    "criadoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" DATETIME NOT NULL,
    CONSTRAINT "RotinaCompetencia_rotinaEmpresaId_fkey" FOREIGN KEY ("rotinaEmpresaId") REFERENCES "RotinaEmpresa" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "RotinaCompetencia_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "RotinaCompetencia_tipoRotinaId_fkey" FOREIGN KEY ("tipoRotinaId") REFERENCES "TipoRotina" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "RotinaCompetencia_competenciaId_fkey" FOREIGN KEY ("competenciaId") REFERENCES "Competencia" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "RotinaCompetencia_responsavelId_fkey" FOREIGN KEY ("responsavelId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_RotinaCompetencia" ("atualizadoEm", "competenciaId", "confirmadoEm", "criadoEm", "dataRecomendada", "disponibilizadoEm", "docsAceitosEm", "docsRecebidosEm", "emAndamentoEm", "empresaId", "evidencia", "evidenciaAtualizadaEm", "id", "idExternoGestor", "inicioPrevisto", "observacoesCliente", "observacoesInternas", "prazoInterno", "responsavelId", "rotinaEmpresaId", "situacaoGestor", "situacaoGestorAtualizadaEm", "situacaoGestorData", "situacaoGestorOrigem", "status", "tipoRotinaId", "vencimentoFiscal") SELECT "atualizadoEm", "competenciaId", "confirmadoEm", "criadoEm", "dataRecomendada", "disponibilizadoEm", "docsAceitosEm", "docsRecebidosEm", "emAndamentoEm", "empresaId", "evidencia", "evidenciaAtualizadaEm", "id", "idExternoGestor", "inicioPrevisto", "observacoesCliente", "observacoesInternas", "prazoInterno", "responsavelId", "rotinaEmpresaId", "situacaoGestor", "situacaoGestorAtualizadaEm", "situacaoGestorData", "situacaoGestorOrigem", "status", "tipoRotinaId", "vencimentoFiscal" FROM "RotinaCompetencia";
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

-- CreateIndex
CREATE UNIQUE INDEX "Feriado_chave_key" ON "Feriado"("chave");

-- CreateIndex
CREATE INDEX "Feriado_data_idx" ON "Feriado"("data");
