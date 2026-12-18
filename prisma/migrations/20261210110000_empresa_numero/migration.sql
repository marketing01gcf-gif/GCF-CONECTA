-- Ajustes de 10/12 — item 3 (D260): número interno da empresa no escritório (opcional; único quando preenchido).
-- Migration só aditiva: coluna nova anulável + índice único (no SQLite, vários NULL não conflitam).

-- AlterTable
ALTER TABLE "Empresa" ADD COLUMN "numero" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Empresa_numero_key" ON "Empresa"("numero");
