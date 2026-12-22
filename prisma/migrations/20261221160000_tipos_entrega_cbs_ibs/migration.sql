-- D518 — "Guia CBS" e "Guia IBS" no cadastro "Tipos de entrega" dos bancos que já existem. Só dados, nada é apagado.
-- Banco novo: a tabela ainda está vazia aqui, e a lista de partida (tiposEntrega.service.ts) já traz os dois.
INSERT INTO "TipoDocumentoEntrega" ("id", "nome", "natureza", "tributacoes", "ordem", "ativo", "criadoEm", "atualizadoEm")
SELECT 'tipo-guia-cbs', 'Guia CBS', 'GUIA', '["LUCRO_PRESUMIDO","LUCRO_REAL"]', 32, true, CAST(strftime('%s', 'now') AS INTEGER) * 1000, CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE EXISTS (SELECT 1 FROM "TipoDocumentoEntrega") AND NOT EXISTS (SELECT 1 FROM "TipoDocumentoEntrega" WHERE lower("nome") = 'guia cbs');

UPDATE "PadraoNomeDocumento" SET "tipoEntregaId" = (SELECT "id" FROM "TipoDocumentoEntrega" WHERE lower("nome") = 'guia cbs')
WHERE "prefixo" = 'CBS_GUIA' AND "tipoEntrega" = 'GUIA' AND "tipoEntregaId" IS NULL;

INSERT INTO "TipoDocumentoEntrega" ("id", "nome", "natureza", "tributacoes", "ordem", "ativo", "criadoEm", "atualizadoEm")
SELECT 'tipo-guia-ibs', 'Guia IBS', 'GUIA', '["LUCRO_PRESUMIDO","LUCRO_REAL"]', 34, true, CAST(strftime('%s', 'now') AS INTEGER) * 1000, CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE EXISTS (SELECT 1 FROM "TipoDocumentoEntrega") AND NOT EXISTS (SELECT 1 FROM "TipoDocumentoEntrega" WHERE lower("nome") = 'guia ibs');

UPDATE "PadraoNomeDocumento" SET "tipoEntregaId" = (SELECT "id" FROM "TipoDocumentoEntrega" WHERE lower("nome") = 'guia ibs')
WHERE "prefixo" = 'IBS_GUIA' AND "tipoEntrega" = 'GUIA' AND "tipoEntregaId" IS NULL;

-- A importação reconhece o arquivo CBS_GUIA_... (banco que já tem a lista de padrões)
INSERT INTO "PadraoNomeDocumento" ("id", "prefixo", "tipoRotinaId", "tipoEntrega", "tipoEntregaId", "titulo", "ativo", "criadoEm", "atualizadoEm")
SELECT 'padrao-guia-cbs', 'CBS_GUIA', r."id", 'GUIA', (SELECT "id" FROM "TipoDocumentoEntrega" WHERE lower("nome") = 'guia cbs'), 'Guia da CBS {competencia}', true, CAST(strftime('%s', 'now') AS INTEGER) * 1000, CAST(strftime('%s', 'now') AS INTEGER) * 1000
FROM "TipoRotina" r WHERE r."codigo" = 'CBS' AND EXISTS (SELECT 1 FROM "PadraoNomeDocumento") AND NOT EXISTS (SELECT 1 FROM "PadraoNomeDocumento" WHERE "prefixo" = 'CBS_GUIA');

-- A importação reconhece o arquivo IBS_GUIA_... (banco que já tem a lista de padrões)
INSERT INTO "PadraoNomeDocumento" ("id", "prefixo", "tipoRotinaId", "tipoEntrega", "tipoEntregaId", "titulo", "ativo", "criadoEm", "atualizadoEm")
SELECT 'padrao-guia-ibs', 'IBS_GUIA', r."id", 'GUIA', (SELECT "id" FROM "TipoDocumentoEntrega" WHERE lower("nome") = 'guia ibs'), 'Guia do IBS {competencia}', true, CAST(strftime('%s', 'now') AS INTEGER) * 1000, CAST(strftime('%s', 'now') AS INTEGER) * 1000
FROM "TipoRotina" r WHERE r."codigo" = 'IBS' AND EXISTS (SELECT 1 FROM "PadraoNomeDocumento") AND NOT EXISTS (SELECT 1 FROM "PadraoNomeDocumento" WHERE "prefixo" = 'IBS_GUIA');
