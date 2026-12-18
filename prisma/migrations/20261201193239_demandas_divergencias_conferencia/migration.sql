-- CreateTable
CREATE TABLE "Divergencia" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "rotinaCompetenciaId" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "competenciaId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "referencia" TEXT,
    "gravidade" TEXT NOT NULL,
    "mensagem" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ABERTA',
    "chaveAberta" TEXT,
    "abertaEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadaEm" DATETIME NOT NULL,
    "resolvidaEm" DATETIME,
    "resolvidaPorId" TEXT,
    "resolucao" TEXT,
    "conclusao" TEXT,
    CONSTRAINT "Divergencia_rotinaCompetenciaId_fkey" FOREIGN KEY ("rotinaCompetenciaId") REFERENCES "RotinaCompetencia" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Divergencia_resolvidaPorId_fkey" FOREIGN KEY ("resolvidaPorId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ItemConferencia" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "origem" TEXT NOT NULL,
    "motivo" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDENTE',
    "chave" TEXT,
    "empresaId" TEXT,
    "competencia" TEXT,
    "rotinaCompetenciaId" TEXT,
    "titulo" TEXT NOT NULL,
    "mensagem" TEXT NOT NULL,
    "dados" TEXT,
    "ocorrencias" INTEGER NOT NULL DEFAULT 1,
    "ultimaOcorrenciaEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvidoEm" DATETIME,
    "resolvidoPorId" TEXT,
    "resolucao" TEXT,
    "criadoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ItemConferencia_rotinaCompetenciaId_fkey" FOREIGN KEY ("rotinaCompetenciaId") REFERENCES "RotinaCompetencia" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ItemConferencia_resolvidoPorId_fkey" FOREIGN KEY ("resolvidoPorId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "Divergencia_chaveAberta_key" ON "Divergencia"("chaveAberta");

-- CreateIndex
CREATE INDEX "Divergencia_status_gravidade_idx" ON "Divergencia"("status", "gravidade");

-- CreateIndex
CREATE INDEX "Divergencia_empresaId_competenciaId_idx" ON "Divergencia"("empresaId", "competenciaId");

-- CreateIndex
CREATE INDEX "Divergencia_rotinaCompetenciaId_tipo_idx" ON "Divergencia"("rotinaCompetenciaId", "tipo");

-- CreateIndex
CREATE UNIQUE INDEX "ItemConferencia_chave_key" ON "ItemConferencia"("chave");

-- CreateIndex
CREATE INDEX "ItemConferencia_status_origem_idx" ON "ItemConferencia"("status", "origem");

-- CreateIndex
CREATE INDEX "ItemConferencia_empresaId_idx" ON "ItemConferencia"("empresaId");
