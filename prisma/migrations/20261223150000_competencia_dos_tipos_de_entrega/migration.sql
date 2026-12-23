-- D537 — o tipo de entrega pode valer só em algumas competências ("AAAA-MM"; vazia = sem limite).
-- Migration só aditiva: duas colunas opcionais. Nenhuma entrega é alterada.

-- AlterTable
ALTER TABLE "TipoDocumentoEntrega" ADD COLUMN "competenciaDe" TEXT;
ALTER TABLE "TipoDocumentoEntrega" ADD COLUMN "competenciaAte" TEXT;

-- D538 — PIS e COFINS valem até 12/2026; CBS e IBS, a partir de 01/2027. Banco novo está vazio aqui: recebe os períodos na
-- lista de partida (tiposEntrega.service.ts).
UPDATE "TipoDocumentoEntrega" SET "competenciaAte" = '2026-12' WHERE lower("nome") IN ('guia pis', 'guia cofins') AND "competenciaAte" IS NULL;
UPDATE "TipoDocumentoEntrega" SET "competenciaDe" = '2027-01' WHERE lower("nome") IN ('guia cbs', 'guia ibs') AND "competenciaDe" IS NULL;
