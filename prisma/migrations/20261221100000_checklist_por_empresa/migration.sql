-- D510 — checklist da apuração por empresa e mês (Minhas atividades, só da equipe).
-- Migration só aditiva: uma tabela nova, sem mexer nos dados.

-- CreateTable
CREATE TABLE "ChecklistEmpresa" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "empresaId" TEXT NOT NULL,
    "competenciaId" TEXT NOT NULL,
    "etapa" TEXT NOT NULL,
    "feitoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "feitoPorId" TEXT,
    CONSTRAINT "ChecklistEmpresa_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ChecklistEmpresa_competenciaId_fkey" FOREIGN KEY ("competenciaId") REFERENCES "Competencia" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ChecklistEmpresa_feitoPorId_fkey" FOREIGN KEY ("feitoPorId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ChecklistEmpresa_competenciaId_idx" ON "ChecklistEmpresa"("competenciaId");

-- CreateIndex
CREATE UNIQUE INDEX "ChecklistEmpresa_empresaId_competenciaId_etapa_key" ON "ChecklistEmpresa"("empresaId", "competenciaId", "etapa");

