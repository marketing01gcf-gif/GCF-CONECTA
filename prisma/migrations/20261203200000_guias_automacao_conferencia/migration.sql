-- 8.8: guias importadas aguardam "Conferir e publicar"; contagens "já importado" e "sem empresa" no lote (aditiva)
ALTER TABLE "Entrega" ADD COLUMN "aguardandoConferencia" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Entrega" ADD COLUMN "conferidaEm" DATETIME;
ALTER TABLE "Entrega" ADD COLUMN "conferidaPorId" TEXT;
ALTER TABLE "LoteDocumentos" ADD COLUMN "jaImportados" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "LoteDocumentos" ADD COLUMN "semEmpresa" INTEGER NOT NULL DEFAULT 0;
