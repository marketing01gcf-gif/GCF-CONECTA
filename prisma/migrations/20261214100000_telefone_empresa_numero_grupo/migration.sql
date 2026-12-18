-- D314 — número do grupo ("G54") e D316 — telefone da empresa.
-- Migration só aditiva: duas colunas opcionais e um índice (sem recriar tabela e sem mexer nos dados).

-- AlterTable
ALTER TABLE "GrupoEmpresarial" ADD COLUMN "numero" INTEGER;
ALTER TABLE "Empresa" ADD COLUMN "telefone" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "GrupoEmpresarial_numero_key" ON "GrupoEmpresarial"("numero");
