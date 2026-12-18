-- Ajustes de 10/12 — item 4 (D263): pedir documentos ao cliente pelo portal (liga/desliga por empresa; padrão ligado).
-- Migration só aditiva: coluna nova com valor padrão (sem recriar a tabela).

-- AlterTable
ALTER TABLE "Empresa" ADD COLUMN "pedirDocumentosPortal" BOOLEAN NOT NULL DEFAULT true;
