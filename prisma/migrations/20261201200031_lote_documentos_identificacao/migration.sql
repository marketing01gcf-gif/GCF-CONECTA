-- CreateTable
CREATE TABLE "PadraoNomeDocumento" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "prefixo" TEXT NOT NULL,
    "tipoRotinaId" TEXT NOT NULL,
    "tipoEntrega" TEXT NOT NULL,
    "titulo" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criadoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" DATETIME NOT NULL,
    CONSTRAINT "PadraoNomeDocumento_tipoRotinaId_fkey" FOREIGN KEY ("tipoRotinaId") REFERENCES "TipoRotina" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "LoteDocumentos" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "enviadoPorId" TEXT,
    "origem" TEXT NOT NULL DEFAULT 'WEB',
    "nome" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ABERTO',
    "totalArquivos" INTEGER NOT NULL DEFAULT 0,
    "identificados" INTEGER NOT NULL DEFAULT 0,
    "conferencia" INTEGER NOT NULL DEFAULT 0,
    "duplicados" INTEGER NOT NULL DEFAULT 0,
    "invalidos" INTEGER NOT NULL DEFAULT 0,
    "ignorados" INTEGER NOT NULL DEFAULT 0,
    "criadoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "concluidoEm" DATETIME,
    CONSTRAINT "LoteDocumentos_enviadoPorId_fkey" FOREIGN KEY ("enviadoPorId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Entrega" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "rotinaCompetenciaId" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "competenciaId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "titulo" TEXT NOT NULL,
    "valorCentavos" INTEGER,
    "vencimento" DATETIME,
    "observacao" TEXT,
    "publicadoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publicadoPorId" TEXT,
    "canceladaEm" DATETIME,
    "canceladaPorId" TEXT,
    "motivoCancelamento" TEXT,
    "origem" TEXT NOT NULL DEFAULT 'MANUAL',
    "conferencia" TEXT,
    "sugestaoPendente" BOOLEAN NOT NULL DEFAULT false,
    "loteId" TEXT,
    "leituraDocumento" TEXT,
    "disponibilizadaEm" DATETIME,
    "disponibilizadaPorId" TEXT,
    "notificadaEm" DATETIME,
    "visualizadaEm" DATETIME,
    "visualizadaPorId" TEXT,
    "baixadaEm" DATETIME,
    "baixadaPorId" TEXT,
    "downloads" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "Entrega_rotinaCompetenciaId_fkey" FOREIGN KEY ("rotinaCompetenciaId") REFERENCES "RotinaCompetencia" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Entrega_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Entrega_publicadoPorId_fkey" FOREIGN KEY ("publicadoPorId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Entrega_loteId_fkey" FOREIGN KEY ("loteId") REFERENCES "LoteDocumentos" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Entrega_disponibilizadaPorId_fkey" FOREIGN KEY ("disponibilizadaPorId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Entrega_visualizadaPorId_fkey" FOREIGN KEY ("visualizadaPorId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Entrega_baixadaPorId_fkey" FOREIGN KEY ("baixadaPorId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Entrega" ("baixadaEm", "baixadaPorId", "canceladaEm", "canceladaPorId", "competenciaId", "conferencia", "disponibilizadaEm", "disponibilizadaPorId", "downloads", "empresaId", "id", "motivoCancelamento", "notificadaEm", "observacao", "origem", "publicadoEm", "publicadoPorId", "rotinaCompetenciaId", "sugestaoPendente", "tipo", "titulo", "valorCentavos", "vencimento", "visualizadaEm", "visualizadaPorId") SELECT "baixadaEm", "baixadaPorId", "canceladaEm", "canceladaPorId", "competenciaId", "conferencia", "disponibilizadaEm", "disponibilizadaPorId", "downloads", "empresaId", "id", "motivoCancelamento", "notificadaEm", "observacao", "origem", "publicadoEm", "publicadoPorId", "rotinaCompetenciaId", "sugestaoPendente", "tipo", "titulo", "valorCentavos", "vencimento", "visualizadaEm", "visualizadaPorId" FROM "Entrega";
DROP TABLE "Entrega";
ALTER TABLE "new_Entrega" RENAME TO "Entrega";
CREATE INDEX "Entrega_rotinaCompetenciaId_idx" ON "Entrega"("rotinaCompetenciaId");
CREATE INDEX "Entrega_empresaId_competenciaId_idx" ON "Entrega"("empresaId", "competenciaId");
CREATE INDEX "Entrega_vencimento_idx" ON "Entrega"("vencimento");
CREATE INDEX "Entrega_disponibilizadaEm_idx" ON "Entrega"("disponibilizadaEm");
CREATE TABLE "new_ItemConferencia" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "origem" TEXT NOT NULL,
    "motivo" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDENTE',
    "chave" TEXT,
    "empresaId" TEXT,
    "competencia" TEXT,
    "rotinaCompetenciaId" TEXT,
    "titulo" TEXT NOT NULL,
    "mensagem" TEXT NOT NULL,
    "dados" TEXT,
    "loteId" TEXT,
    "caminho" TEXT,
    "nomeArquivo" TEXT,
    "chaveArmazenamento" TEXT,
    "mime" TEXT,
    "tamanho" INTEGER,
    "sha256" TEXT,
    "ocorrencias" INTEGER NOT NULL DEFAULT 1,
    "ultimaOcorrenciaEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvidoEm" DATETIME,
    "resolvidoPorId" TEXT,
    "resolucao" TEXT,
    "criadoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ItemConferencia_rotinaCompetenciaId_fkey" FOREIGN KEY ("rotinaCompetenciaId") REFERENCES "RotinaCompetencia" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ItemConferencia_loteId_fkey" FOREIGN KEY ("loteId") REFERENCES "LoteDocumentos" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ItemConferencia_resolvidoPorId_fkey" FOREIGN KEY ("resolvidoPorId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_ItemConferencia" ("chave", "competencia", "criadoEm", "dados", "empresaId", "id", "mensagem", "motivo", "ocorrencias", "origem", "resolucao", "resolvidoEm", "resolvidoPorId", "rotinaCompetenciaId", "status", "titulo", "ultimaOcorrenciaEm") SELECT "chave", "competencia", "criadoEm", "dados", "empresaId", "id", "mensagem", "motivo", "ocorrencias", "origem", "resolucao", "resolvidoEm", "resolvidoPorId", "rotinaCompetenciaId", "status", "titulo", "ultimaOcorrenciaEm" FROM "ItemConferencia";
DROP TABLE "ItemConferencia";
ALTER TABLE "new_ItemConferencia" RENAME TO "ItemConferencia";
CREATE UNIQUE INDEX "ItemConferencia_chave_key" ON "ItemConferencia"("chave");
CREATE UNIQUE INDEX "ItemConferencia_chaveArmazenamento_key" ON "ItemConferencia"("chaveArmazenamento");
CREATE INDEX "ItemConferencia_status_origem_idx" ON "ItemConferencia"("status", "origem");
CREATE INDEX "ItemConferencia_empresaId_idx" ON "ItemConferencia"("empresaId");
CREATE INDEX "ItemConferencia_sha256_idx" ON "ItemConferencia"("sha256");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE UNIQUE INDEX "PadraoNomeDocumento_prefixo_key" ON "PadraoNomeDocumento"("prefixo");

-- CreateIndex
CREATE INDEX "LoteDocumentos_criadoEm_idx" ON "LoteDocumentos"("criadoEm");

-- CreateIndex
CREATE INDEX "Arquivo_sha256_idx" ON "Arquivo"("sha256");
