-- Ajustes do supervisor (item 5): prazo definido pela equipe nos pedidos de documento
ALTER TABLE "SolicitacaoDocumento" ADD COLUMN "prazo" DATETIME;
