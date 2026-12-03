-- 8.11 — Alerta de empresa sem movimento (somente aditiva)
CREATE TABLE "MovimentoCompetencia" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "empresaId" TEXT NOT NULL,
    "competencia" TEXT NOT NULL,
    "semMovimento" BOOLEAN NOT NULL,
    "origem" TEXT NOT NULL,
    "motivo" TEXT,
    "alteradoPorId" TEXT,
    "criadoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" DATETIME NOT NULL,
    CONSTRAINT "MovimentoCompetencia_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "CompetenciaMovimentoImportada" (
    "competencia" TEXT NOT NULL PRIMARY KEY,
    "importadaEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "importadaPorId" TEXT,
    "arquivo" TEXT
);

CREATE UNIQUE INDEX "MovimentoCompetencia_empresaId_competencia_key" ON "MovimentoCompetencia"("empresaId", "competencia");
CREATE INDEX "MovimentoCompetencia_competencia_idx" ON "MovimentoCompetencia"("competencia");
