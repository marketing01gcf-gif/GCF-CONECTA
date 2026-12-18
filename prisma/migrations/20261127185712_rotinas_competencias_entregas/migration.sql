-- CreateTable
CREATE TABLE "TipoRotina" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "codigo" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "descricao" TEXT,
    "periodicidade" TEXT NOT NULL DEFAULT 'MENSAL',
    "mesesDefasagem" INTEGER NOT NULL DEFAULT 1,
    "diaInicio" INTEGER NOT NULL DEFAULT 5,
    "diaPrazoInterno" INTEGER NOT NULL DEFAULT 15,
    "diaVencimento" INTEGER NOT NULL DEFAULT 20,
    "ajusteDiaUtil" TEXT NOT NULL DEFAULT 'NENHUM',
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "sistema" BOOLEAN NOT NULL DEFAULT false,
    "ordem" INTEGER NOT NULL DEFAULT 100,
    "criadoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "RotinaEmpresa" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "empresaId" TEXT NOT NULL,
    "tipoRotinaId" TEXT NOT NULL,
    "descricao" TEXT,
    "responsavelId" TEXT,
    "diaInicio" INTEGER,
    "diaPrazoInterno" INTEGER,
    "diaVencimento" INTEGER,
    "ativa" BOOLEAN NOT NULL DEFAULT true,
    "criadoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" DATETIME NOT NULL,
    CONSTRAINT "RotinaEmpresa_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "RotinaEmpresa_tipoRotinaId_fkey" FOREIGN KEY ("tipoRotinaId") REFERENCES "TipoRotina" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "RotinaEmpresa_responsavelId_fkey" FOREIGN KEY ("responsavelId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Competencia" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ano" INTEGER NOT NULL,
    "mes" INTEGER NOT NULL,
    "abertaEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "abertaPorId" TEXT
);

-- CreateTable
CREATE TABLE "RotinaCompetencia" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "rotinaEmpresaId" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "tipoRotinaId" TEXT NOT NULL,
    "competenciaId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "responsavelId" TEXT,
    "inicioPrevisto" DATETIME,
    "prazoInterno" DATETIME,
    "vencimentoFiscal" DATETIME,
    "docsRecebidosEm" DATETIME,
    "docsAceitosEm" DATETIME,
    "emAndamentoEm" DATETIME,
    "disponibilizadoEm" DATETIME,
    "confirmadoEm" DATETIME,
    "observacoesInternas" TEXT,
    "observacoesCliente" TEXT,
    "criadoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" DATETIME NOT NULL,
    CONSTRAINT "RotinaCompetencia_rotinaEmpresaId_fkey" FOREIGN KEY ("rotinaEmpresaId") REFERENCES "RotinaEmpresa" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "RotinaCompetencia_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "RotinaCompetencia_tipoRotinaId_fkey" FOREIGN KEY ("tipoRotinaId") REFERENCES "TipoRotina" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "RotinaCompetencia_competenciaId_fkey" FOREIGN KEY ("competenciaId") REFERENCES "Competencia" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "RotinaCompetencia_responsavelId_fkey" FOREIGN KEY ("responsavelId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "HistoricoStatus" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "rotinaCompetenciaId" TEXT NOT NULL,
    "de" TEXT,
    "para" TEXT NOT NULL,
    "ator" TEXT NOT NULL,
    "usuarioId" TEXT,
    "justificativa" TEXT,
    "criadoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HistoricoStatus_rotinaCompetenciaId_fkey" FOREIGN KEY ("rotinaCompetenciaId") REFERENCES "RotinaCompetencia" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "HistoricoStatus_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Arquivo" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "empresaId" TEXT NOT NULL,
    "competenciaId" TEXT NOT NULL,
    "rotinaCompetenciaId" TEXT,
    "entregaId" TEXT,
    "origem" TEXT NOT NULL,
    "enviadoPorId" TEXT,
    "nomeOriginal" TEXT NOT NULL,
    "chaveArmazenamento" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "tamanho" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "substituiId" TEXT,
    "removidoEm" DATETIME,
    "criadoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Arquivo_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Arquivo_rotinaCompetenciaId_fkey" FOREIGN KEY ("rotinaCompetenciaId") REFERENCES "RotinaCompetencia" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Arquivo_entregaId_fkey" FOREIGN KEY ("entregaId") REFERENCES "Entrega" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Arquivo_enviadoPorId_fkey" FOREIGN KEY ("enviadoPorId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Arquivo_substituiId_fkey" FOREIGN KEY ("substituiId") REFERENCES "Arquivo" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Entrega" (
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
    CONSTRAINT "Entrega_rotinaCompetenciaId_fkey" FOREIGN KEY ("rotinaCompetenciaId") REFERENCES "RotinaCompetencia" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Entrega_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Entrega_publicadoPorId_fkey" FOREIGN KEY ("publicadoPorId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ConfirmacaoRecebimento" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "entregaId" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "ip" TEXT,
    "userAgent" TEXT,
    "criadoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ConfirmacaoRecebimento_entregaId_fkey" FOREIGN KEY ("entregaId") REFERENCES "Entrega" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ConfirmacaoRecebimento_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "TipoRotina_codigo_key" ON "TipoRotina"("codigo");

-- CreateIndex
CREATE INDEX "RotinaEmpresa_empresaId_ativa_idx" ON "RotinaEmpresa"("empresaId", "ativa");

-- CreateIndex
CREATE INDEX "RotinaEmpresa_tipoRotinaId_idx" ON "RotinaEmpresa"("tipoRotinaId");

-- CreateIndex
CREATE INDEX "RotinaEmpresa_responsavelId_idx" ON "RotinaEmpresa"("responsavelId");

-- CreateIndex
CREATE UNIQUE INDEX "Competencia_ano_mes_key" ON "Competencia"("ano", "mes");

-- CreateIndex
CREATE INDEX "RotinaCompetencia_empresaId_competenciaId_idx" ON "RotinaCompetencia"("empresaId", "competenciaId");

-- CreateIndex
CREATE INDEX "RotinaCompetencia_competenciaId_status_idx" ON "RotinaCompetencia"("competenciaId", "status");

-- CreateIndex
CREATE INDEX "RotinaCompetencia_responsavelId_idx" ON "RotinaCompetencia"("responsavelId");

-- CreateIndex
CREATE INDEX "RotinaCompetencia_prazoInterno_idx" ON "RotinaCompetencia"("prazoInterno");

-- CreateIndex
CREATE INDEX "RotinaCompetencia_vencimentoFiscal_idx" ON "RotinaCompetencia"("vencimentoFiscal");

-- CreateIndex
CREATE UNIQUE INDEX "RotinaCompetencia_rotinaEmpresaId_competenciaId_key" ON "RotinaCompetencia"("rotinaEmpresaId", "competenciaId");

-- CreateIndex
CREATE INDEX "HistoricoStatus_rotinaCompetenciaId_criadoEm_idx" ON "HistoricoStatus"("rotinaCompetenciaId", "criadoEm");

-- CreateIndex
CREATE UNIQUE INDEX "Arquivo_chaveArmazenamento_key" ON "Arquivo"("chaveArmazenamento");

-- CreateIndex
CREATE UNIQUE INDEX "Arquivo_substituiId_key" ON "Arquivo"("substituiId");

-- CreateIndex
CREATE INDEX "Arquivo_empresaId_competenciaId_idx" ON "Arquivo"("empresaId", "competenciaId");

-- CreateIndex
CREATE INDEX "Arquivo_rotinaCompetenciaId_idx" ON "Arquivo"("rotinaCompetenciaId");

-- CreateIndex
CREATE INDEX "Arquivo_entregaId_idx" ON "Arquivo"("entregaId");

-- CreateIndex
CREATE INDEX "Arquivo_criadoEm_idx" ON "Arquivo"("criadoEm");

-- CreateIndex
CREATE INDEX "Entrega_rotinaCompetenciaId_idx" ON "Entrega"("rotinaCompetenciaId");

-- CreateIndex
CREATE INDEX "Entrega_empresaId_competenciaId_idx" ON "Entrega"("empresaId", "competenciaId");

-- CreateIndex
CREATE INDEX "Entrega_vencimento_idx" ON "Entrega"("vencimento");

-- CreateIndex
CREATE UNIQUE INDEX "ConfirmacaoRecebimento_entregaId_usuarioId_key" ON "ConfirmacaoRecebimento"("entregaId", "usuarioId");
