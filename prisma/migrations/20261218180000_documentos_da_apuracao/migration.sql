-- D408 a D412 — documentos da apuração por tributação.
-- Migration só aditiva: duas colunas opcionais. Nada é apagado nem renomeado.

-- AlterTable
ALTER TABLE "RotinaEmpresa" ADD COLUMN "modalidade" TEXT;
ALTER TABLE "RotinaCompetencia" ADD COLUMN "documentosDispensados" TEXT;

-- Vencimentos do catálogo conforme a lei (D410). Só muda quem ainda está com o padrão antigo: o que o Administrador
-- já alterou fica como está. As rotinas já abertas não mudam.
UPDATE "TipoRotina" SET "diaVencimento" = 20, "ajusteDiaUtil" = 'POSTERGAR' WHERE "codigo" = 'ICMS' AND "diaVencimento" = 15 AND "ajusteDiaUtil" = 'ANTECIPAR';
UPDATE "TipoRotina" SET "diaVencimento" = 12 WHERE "codigo" = 'ISS' AND "diaVencimento" = 10 AND "ajusteDiaUtil" = 'POSTERGAR';
UPDATE "TipoRotina" SET "diaVencimento" = 31 WHERE "codigo" = 'PARCELAMENTO' AND "diaVencimento" = 28 AND "ajusteDiaUtil" = 'ANTECIPAR';

-- Parcelamentos já cadastrados com o nome exato da modalidade
UPDATE "RotinaEmpresa" SET "modalidade" = CASE UPPER(TRIM("descricao"))
    WHEN 'PGFN' THEN 'PGFN' WHEN 'RELP' THEN 'RELP' WHEN 'SIMPLIFICADO' THEN 'SIMPLIFICADO'
    WHEN 'SIMPLES NACIONAL' THEN 'SIMPLES_NACIONAL' WHEN 'SEFAZ' THEN 'SEFAZ' WHEN 'ISS' THEN 'ISS' END
  WHERE "descricao" IS NOT NULL AND "tipoRotinaId" IN (SELECT "id" FROM "TipoRotina" WHERE "codigo" = 'PARCELAMENTO');

-- O extrato do Simples importado pela pasta passa a ser do tipo "Extrato"
UPDATE "PadraoNomeDocumento" SET "tipoEntrega" = 'EXTRATO' WHERE "prefixo" = 'SN_EXTRATO' AND "tipoEntrega" = 'RELATORIO';
