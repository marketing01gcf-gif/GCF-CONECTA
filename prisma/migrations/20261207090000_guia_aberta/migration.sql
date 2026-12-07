-- Ajustes do supervisor (item 4): primeira vez que o cliente abriu o arquivo da entrega (pré-visualizar ou baixar).
-- Só aditiva: coluna nova, opcional.
ALTER TABLE "Entrega" ADD COLUMN "abertaEm" DATETIME;
