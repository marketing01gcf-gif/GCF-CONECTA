-- D500 — linha do tempo da apuração (só da equipe): 5 etapas confirmadas uma por vez dentro da rotina.
-- Migration só aditiva: uma coluna com valor padrão e uma tabela nova (sem recriar tabela e sem mexer nos dados).

-- AlterTable
ALTER TABLE "RotinaCompetencia" ADD COLUMN "etapasApuracao" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "EtapaApuracao" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "rotinaCompetenciaId" TEXT NOT NULL,
    "etapa" TEXT NOT NULL,
    "concluidaEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "concluidaPorId" TEXT,
    "conferencia" TEXT,
    "desfeitaEm" DATETIME,
    "desfeitaPorId" TEXT,
    "motivoDesfazer" TEXT,
    CONSTRAINT "EtapaApuracao_rotinaCompetenciaId_fkey" FOREIGN KEY ("rotinaCompetenciaId") REFERENCES "RotinaCompetencia" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "EtapaApuracao_concluidaPorId_fkey" FOREIGN KEY ("concluidaPorId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "EtapaApuracao_rotinaCompetenciaId_desfeitaEm_idx" ON "EtapaApuracao"("rotinaCompetenciaId", "desfeitaEm");
