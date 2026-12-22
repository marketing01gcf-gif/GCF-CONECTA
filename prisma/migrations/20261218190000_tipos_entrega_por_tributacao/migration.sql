-- D506 a D509 — o que a equipe envia ao cliente, por tributação: cadastro "Tipos de entrega" e o tipo em cada entrega.
-- Migration só aditiva: uma tabela nova e colunas opcionais. Escrita à mão porque a versão automática do Prisma recriaria
-- as tabelas "Entrega" e "PadraoNomeDocumento". As entregas que já existem ficam com as colunas vazias: valem com o tipo antigo.

-- CreateTable
CREATE TABLE "TipoDocumentoEntrega" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "nome" TEXT NOT NULL,
    "natureza" TEXT NOT NULL,
    "tributacoes" TEXT NOT NULL,
    "ordem" INTEGER NOT NULL DEFAULT 0,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criadoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "TipoDocumentoEntrega_nome_key" ON "TipoDocumentoEntrega"("nome");

-- AlterTable
ALTER TABLE "Entrega" ADD COLUMN "tipoEntregaId" TEXT REFERENCES "TipoDocumentoEntrega" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Entrega" ADD COLUMN "tipoNome" TEXT;

-- AlterTable
ALTER TABLE "PadraoNomeDocumento" ADD COLUMN "tipoEntregaId" TEXT REFERENCES "TipoDocumentoEntrega" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
