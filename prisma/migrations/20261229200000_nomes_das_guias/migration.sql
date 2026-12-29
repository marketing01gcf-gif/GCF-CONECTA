-- D553 — nomes próprios para as guias que saíam como "Guia": "Guia ISS (DAM)", "Guia DIFAL (DARE)" e "DAS-MEI".
-- Migration só de dados e só aditiva: nenhuma tabela muda e nenhuma entrega é alterada. Banco novo está vazio aqui: recebe tudo
-- na lista de partida (tiposEntrega.service.ts). O tipo que já existir com o nome fica como está.
INSERT INTO "TipoDocumentoEntrega" ("id", "nome", "natureza", "tributacoes", "ordem", "ativo", "criadoEm", "atualizadoEm")
SELECT 'tipo-guia-iss', 'Guia ISS (DAM)', 'GUIA', '["SIMPLES_NACIONAL","LUCRO_PRESUMIDO","LUCRO_REAL"]', COALESCE((SELECT "ordem" FROM "TipoDocumentoEntrega" WHERE lower("nome") = 'extrato'), 90) + 1, true, CAST(strftime('%s', 'now') AS INTEGER) * 1000, CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE EXISTS (SELECT 1 FROM "TipoDocumentoEntrega") AND NOT EXISTS (SELECT 1 FROM "TipoDocumentoEntrega" WHERE lower("nome") = 'guia iss (dam)');

INSERT INTO "TipoDocumentoEntrega" ("id", "nome", "natureza", "tributacoes", "ordem", "ativo", "criadoEm", "atualizadoEm")
SELECT 'tipo-guia-difal', 'Guia DIFAL (DARE)', 'GUIA', '["SIMPLES_NACIONAL","LUCRO_PRESUMIDO","LUCRO_REAL"]', COALESCE((SELECT "ordem" FROM "TipoDocumentoEntrega" WHERE lower("nome") = 'extrato'), 90) + 2, true, CAST(strftime('%s', 'now') AS INTEGER) * 1000, CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE EXISTS (SELECT 1 FROM "TipoDocumentoEntrega") AND NOT EXISTS (SELECT 1 FROM "TipoDocumentoEntrega" WHERE lower("nome") = 'guia difal (dare)');

INSERT INTO "TipoDocumentoEntrega" ("id", "nome", "natureza", "tributacoes", "ordem", "ativo", "criadoEm", "atualizadoEm")
SELECT 'tipo-das-mei', 'DAS-MEI', 'GUIA', '["MEI"]', COALESCE((SELECT "ordem" FROM "TipoDocumentoEntrega" WHERE lower("nome") = 'extrato'), 90) + 3, true, CAST(strftime('%s', 'now') AS INTEGER) * 1000, CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE EXISTS (SELECT 1 FROM "TipoDocumentoEntrega") AND NOT EXISTS (SELECT 1 FROM "TipoDocumentoEntrega" WHERE lower("nome") = 'das-mei');

-- D411 — o extrato e o termo do parcelamento só existiam na lista de partida: o banco que já tinha o cadastro ficou sem eles
INSERT INTO "TipoDocumentoEntrega" ("id", "nome", "natureza", "tributacoes", "ordem", "ativo", "criadoEm", "atualizadoEm")
SELECT 'tipo-extrato-parcelamento', 'Extrato do parcelamento', 'EXTRATO', '["PARCELAMENTO"]', COALESCE((SELECT "ordem" FROM "TipoDocumentoEntrega" WHERE lower("nome") = 'parcelamento relp'), 150) + 1, true, CAST(strftime('%s', 'now') AS INTEGER) * 1000, CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE EXISTS (SELECT 1 FROM "TipoDocumentoEntrega") AND NOT EXISTS (SELECT 1 FROM "TipoDocumentoEntrega" WHERE lower("nome") = 'extrato do parcelamento');

INSERT INTO "TipoDocumentoEntrega" ("id", "nome", "natureza", "tributacoes", "ordem", "ativo", "criadoEm", "atualizadoEm")
SELECT 'tipo-termo-parcelamento', 'Termo do parcelamento', 'TERMO', '["PARCELAMENTO"]', COALESCE((SELECT "ordem" FROM "TipoDocumentoEntrega" WHERE lower("nome") = 'parcelamento relp'), 150) + 2, true, CAST(strftime('%s', 'now') AS INTEGER) * 1000, CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE EXISTS (SELECT 1 FROM "TipoDocumentoEntrega") AND NOT EXISTS (SELECT 1 FROM "TipoDocumentoEntrega" WHERE lower("nome") = 'termo do parcelamento');

-- A importação de ISS_GUIA_... e DIFAL_GUIA_... passa a gravar o nome novo; o padrão que alguém já ligou a um tipo fica como está
UPDATE "PadraoNomeDocumento" SET "tipoEntregaId" = (SELECT "id" FROM "TipoDocumentoEntrega" WHERE lower("nome") = 'guia iss (dam)')
WHERE "prefixo" = 'ISS_GUIA' AND "tipoEntrega" = 'GUIA' AND "tipoEntregaId" IS NULL;

UPDATE "PadraoNomeDocumento" SET "tipoEntregaId" = (SELECT "id" FROM "TipoDocumentoEntrega" WHERE lower("nome") = 'guia difal (dare)')
WHERE "prefixo" = 'DIFAL_GUIA' AND "tipoEntrega" = 'GUIA' AND "tipoEntregaId" IS NULL;
