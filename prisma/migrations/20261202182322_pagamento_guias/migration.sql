-- CreateTable
CREATE TABLE "HistoricoPagamento" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "entregaId" TEXT NOT NULL,
    "de" TEXT,
    "para" TEXT NOT NULL,
    "ator" TEXT NOT NULL,
    "usuarioId" TEXT,
    "dataPagamento" DATETIME,
    "motivo" TEXT,
    "arquivoId" TEXT,
    "criadoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HistoricoPagamento_entregaId_fkey" FOREIGN KEY ("entregaId") REFERENCES "Entrega" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "HistoricoPagamento_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PedidoCliente" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "tipo" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "rotinaCompetenciaId" TEXT NOT NULL,
    "entregaId" TEXT,
    "solicitadoPorId" TEXT,
    "mensagem" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ABERTO',
    "chaveAberta" TEXT,
    "atendidoEm" DATETIME,
    "atendidoPorId" TEXT,
    "resposta" TEXT,
    "criadoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PedidoCliente_entregaId_fkey" FOREIGN KEY ("entregaId") REFERENCES "Entrega" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "PedidoCliente_solicitadoPorId_fkey" FOREIGN KEY ("solicitadoPorId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Arquivo" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "empresaId" TEXT NOT NULL,
    "competenciaId" TEXT NOT NULL,
    "rotinaCompetenciaId" TEXT,
    "entregaId" TEXT,
    "solicitacaoId" TEXT,
    "tipoDocumentoId" TEXT,
    "origem" TEXT NOT NULL,
    "enviadoPorId" TEXT,
    "nomeOriginal" TEXT NOT NULL,
    "chaveArmazenamento" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "tamanho" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "substituiId" TEXT,
    "comprovanteEntregaId" TEXT,
    "removidoEm" DATETIME,
    "criadoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Arquivo_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Arquivo_rotinaCompetenciaId_fkey" FOREIGN KEY ("rotinaCompetenciaId") REFERENCES "RotinaCompetencia" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Arquivo_entregaId_fkey" FOREIGN KEY ("entregaId") REFERENCES "Entrega" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Arquivo_solicitacaoId_fkey" FOREIGN KEY ("solicitacaoId") REFERENCES "SolicitacaoDocumento" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Arquivo_tipoDocumentoId_fkey" FOREIGN KEY ("tipoDocumentoId") REFERENCES "TipoDocumento" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Arquivo_enviadoPorId_fkey" FOREIGN KEY ("enviadoPorId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Arquivo_substituiId_fkey" FOREIGN KEY ("substituiId") REFERENCES "Arquivo" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Arquivo_comprovanteEntregaId_fkey" FOREIGN KEY ("comprovanteEntregaId") REFERENCES "Entrega" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Arquivo" ("chaveArmazenamento", "competenciaId", "criadoEm", "empresaId", "entregaId", "enviadoPorId", "id", "mime", "nomeOriginal", "origem", "removidoEm", "rotinaCompetenciaId", "sha256", "solicitacaoId", "substituiId", "tamanho", "tipoDocumentoId") SELECT "chaveArmazenamento", "competenciaId", "criadoEm", "empresaId", "entregaId", "enviadoPorId", "id", "mime", "nomeOriginal", "origem", "removidoEm", "rotinaCompetenciaId", "sha256", "solicitacaoId", "substituiId", "tamanho", "tipoDocumentoId" FROM "Arquivo";
DROP TABLE "Arquivo";
ALTER TABLE "new_Arquivo" RENAME TO "Arquivo";
CREATE UNIQUE INDEX "Arquivo_chaveArmazenamento_key" ON "Arquivo"("chaveArmazenamento");
CREATE UNIQUE INDEX "Arquivo_substituiId_key" ON "Arquivo"("substituiId");
CREATE INDEX "Arquivo_empresaId_competenciaId_idx" ON "Arquivo"("empresaId", "competenciaId");
CREATE INDEX "Arquivo_rotinaCompetenciaId_idx" ON "Arquivo"("rotinaCompetenciaId");
CREATE INDEX "Arquivo_entregaId_idx" ON "Arquivo"("entregaId");
CREATE INDEX "Arquivo_solicitacaoId_idx" ON "Arquivo"("solicitacaoId");
CREATE INDEX "Arquivo_criadoEm_idx" ON "Arquivo"("criadoEm");
CREATE INDEX "Arquivo_sha256_idx" ON "Arquivo"("sha256");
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
    "pagamentoStatus" TEXT NOT NULL DEFAULT 'NAO_INFORMADO',
    "controlePagamento" BOOLEAN NOT NULL DEFAULT true,
    "pagamentoData" DATETIME,
    "pagamentoInformadoEm" DATETIME,
    "pagamentoInformadoPorId" TEXT,
    "pagamentoConferidoEm" DATETIME,
    "pagamentoConferidoPorId" TEXT,
    "pagamentoConfirmadoEm" DATETIME,
    "pagamentoConfirmadoPorId" TEXT,
    "pagamentoRecusadoEm" DATETIME,
    "pagamentoRecusaMotivo" TEXT,
    "substituiEntregaId" TEXT,
    "substituidaEm" DATETIME,
    "substituidaPorId" TEXT,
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
    CONSTRAINT "Entrega_pagamentoInformadoPorId_fkey" FOREIGN KEY ("pagamentoInformadoPorId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Entrega_pagamentoConferidoPorId_fkey" FOREIGN KEY ("pagamentoConferidoPorId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Entrega_pagamentoConfirmadoPorId_fkey" FOREIGN KEY ("pagamentoConfirmadoPorId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Entrega_disponibilizadaPorId_fkey" FOREIGN KEY ("disponibilizadaPorId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Entrega_visualizadaPorId_fkey" FOREIGN KEY ("visualizadaPorId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Entrega_baixadaPorId_fkey" FOREIGN KEY ("baixadaPorId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Entrega" ("baixadaEm", "baixadaPorId", "canceladaEm", "canceladaPorId", "competenciaId", "conferencia", "disponibilizadaEm", "disponibilizadaPorId", "downloads", "empresaId", "id", "leituraDocumento", "loteId", "motivoCancelamento", "notificadaEm", "observacao", "origem", "publicadoEm", "publicadoPorId", "rotinaCompetenciaId", "sugestaoPendente", "tipo", "titulo", "valorCentavos", "vencimento", "visualizadaEm", "visualizadaPorId") SELECT "baixadaEm", "baixadaPorId", "canceladaEm", "canceladaPorId", "competenciaId", "conferencia", "disponibilizadaEm", "disponibilizadaPorId", "downloads", "empresaId", "id", "leituraDocumento", "loteId", "motivoCancelamento", "notificadaEm", "observacao", "origem", "publicadoEm", "publicadoPorId", "rotinaCompetenciaId", "sugestaoPendente", "tipo", "titulo", "valorCentavos", "vencimento", "visualizadaEm", "visualizadaPorId" FROM "Entrega";
DROP TABLE "Entrega";
ALTER TABLE "new_Entrega" RENAME TO "Entrega";
CREATE INDEX "Entrega_rotinaCompetenciaId_idx" ON "Entrega"("rotinaCompetenciaId");
CREATE INDEX "Entrega_empresaId_competenciaId_idx" ON "Entrega"("empresaId", "competenciaId");
CREATE INDEX "Entrega_vencimento_idx" ON "Entrega"("vencimento");
CREATE INDEX "Entrega_disponibilizadaEm_idx" ON "Entrega"("disponibilizadaEm");
CREATE INDEX "Entrega_tipo_pagamentoStatus_idx" ON "Entrega"("tipo", "pagamentoStatus");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "HistoricoPagamento_entregaId_criadoEm_idx" ON "HistoricoPagamento"("entregaId", "criadoEm");

-- CreateIndex
CREATE UNIQUE INDEX "PedidoCliente_chaveAberta_key" ON "PedidoCliente"("chaveAberta");

-- CreateIndex
CREATE INDEX "PedidoCliente_status_criadoEm_idx" ON "PedidoCliente"("status", "criadoEm");

-- CreateIndex
CREATE INDEX "PedidoCliente_empresaId_idx" ON "PedidoCliente"("empresaId");

-- ─────────────────────────────────────────────────────────────────────────────
-- Backfill (Bloco 5): guias publicadas ANTES do controle de pagamento e já vencidas
-- não tinham como receber a informação de pagamento. Ficam fora do controle
-- (sem bloqueio de download, sem alerta e sem divergência); o cliente ainda pode informar.
-- ─────────────────────────────────────────────────────────────────────────────
UPDATE "Entrega" SET "controlePagamento" = false
WHERE "tipo" = 'GUIA' AND "vencimento" IS NOT NULL AND "vencimento" < (CAST(strftime('%s', 'now') AS INTEGER) * 1000);
