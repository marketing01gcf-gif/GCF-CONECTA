-- CreateTable
CREATE TABLE "TipoDocumento" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "nome" TEXT NOT NULL,
    "descricao" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "sistema" BOOLEAN NOT NULL DEFAULT false,
    "criadoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "DocumentoPadraoRotina" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "tipoRotinaId" TEXT NOT NULL,
    "tipoDocumentoId" TEXT NOT NULL,
    "obrigatorio" BOOLEAN NOT NULL DEFAULT true,
    "instrucoes" TEXT,
    CONSTRAINT "DocumentoPadraoRotina_tipoRotinaId_fkey" FOREIGN KEY ("tipoRotinaId") REFERENCES "TipoRotina" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DocumentoPadraoRotina_tipoDocumentoId_fkey" FOREIGN KEY ("tipoDocumentoId") REFERENCES "TipoDocumento" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "DocumentoExigido" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "rotinaEmpresaId" TEXT NOT NULL,
    "tipoDocumentoId" TEXT NOT NULL,
    "obrigatorio" BOOLEAN NOT NULL DEFAULT true,
    "instrucoes" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criadoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" DATETIME NOT NULL,
    CONSTRAINT "DocumentoExigido_rotinaEmpresaId_fkey" FOREIGN KEY ("rotinaEmpresaId") REFERENCES "RotinaEmpresa" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DocumentoExigido_tipoDocumentoId_fkey" FOREIGN KEY ("tipoDocumentoId") REFERENCES "TipoDocumento" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SolicitacaoDocumento" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "rotinaCompetenciaId" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "competenciaId" TEXT NOT NULL,
    "tipoDocumentoId" TEXT NOT NULL,
    "documentoExigidoId" TEXT,
    "titulo" TEXT NOT NULL,
    "instrucoes" TEXT,
    "obrigatorio" BOOLEAN NOT NULL DEFAULT true,
    "avulsa" BOOLEAN NOT NULL DEFAULT false,
    "origem" TEXT NOT NULL DEFAULT 'ESCRITORIO',
    "status" TEXT NOT NULL DEFAULT 'PENDENTE',
    "motivoRecusa" TEXT,
    "recebidoForaPortal" BOOLEAN NOT NULL DEFAULT false,
    "primeiroEnvioEm" DATETIME,
    "ultimoEnvioEm" DATETIME,
    "analisadoPorId" TEXT,
    "analisadoEm" DATETIME,
    "criadoPorId" TEXT,
    "criadoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" DATETIME NOT NULL,
    CONSTRAINT "SolicitacaoDocumento_rotinaCompetenciaId_fkey" FOREIGN KEY ("rotinaCompetenciaId") REFERENCES "RotinaCompetencia" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SolicitacaoDocumento_tipoDocumentoId_fkey" FOREIGN KEY ("tipoDocumentoId") REFERENCES "TipoDocumento" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "SolicitacaoDocumento_documentoExigidoId_fkey" FOREIGN KEY ("documentoExigidoId") REFERENCES "DocumentoExigido" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "SolicitacaoDocumento_analisadoPorId_fkey" FOREIGN KEY ("analisadoPorId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AlertaEnviado" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "chave" TEXT NOT NULL,
    "criadoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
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
    "removidoEm" DATETIME,
    "criadoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Arquivo_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Arquivo_rotinaCompetenciaId_fkey" FOREIGN KEY ("rotinaCompetenciaId") REFERENCES "RotinaCompetencia" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Arquivo_entregaId_fkey" FOREIGN KEY ("entregaId") REFERENCES "Entrega" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Arquivo_solicitacaoId_fkey" FOREIGN KEY ("solicitacaoId") REFERENCES "SolicitacaoDocumento" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Arquivo_tipoDocumentoId_fkey" FOREIGN KEY ("tipoDocumentoId") REFERENCES "TipoDocumento" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Arquivo_enviadoPorId_fkey" FOREIGN KEY ("enviadoPorId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Arquivo_substituiId_fkey" FOREIGN KEY ("substituiId") REFERENCES "Arquivo" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Arquivo" ("chaveArmazenamento", "competenciaId", "criadoEm", "empresaId", "entregaId", "enviadoPorId", "id", "mime", "nomeOriginal", "origem", "removidoEm", "rotinaCompetenciaId", "sha256", "substituiId", "tamanho") SELECT "chaveArmazenamento", "competenciaId", "criadoEm", "empresaId", "entregaId", "enviadoPorId", "id", "mime", "nomeOriginal", "origem", "removidoEm", "rotinaCompetenciaId", "sha256", "substituiId", "tamanho" FROM "Arquivo";
DROP TABLE "Arquivo";
ALTER TABLE "new_Arquivo" RENAME TO "Arquivo";
CREATE UNIQUE INDEX "Arquivo_chaveArmazenamento_key" ON "Arquivo"("chaveArmazenamento");
CREATE UNIQUE INDEX "Arquivo_substituiId_key" ON "Arquivo"("substituiId");
CREATE INDEX "Arquivo_empresaId_competenciaId_idx" ON "Arquivo"("empresaId", "competenciaId");
CREATE INDEX "Arquivo_rotinaCompetenciaId_idx" ON "Arquivo"("rotinaCompetenciaId");
CREATE INDEX "Arquivo_entregaId_idx" ON "Arquivo"("entregaId");
CREATE INDEX "Arquivo_solicitacaoId_idx" ON "Arquivo"("solicitacaoId");
CREATE INDEX "Arquivo_criadoEm_idx" ON "Arquivo"("criadoEm");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE UNIQUE INDEX "TipoDocumento_nome_key" ON "TipoDocumento"("nome");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentoPadraoRotina_tipoRotinaId_tipoDocumentoId_key" ON "DocumentoPadraoRotina"("tipoRotinaId", "tipoDocumentoId");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentoExigido_rotinaEmpresaId_tipoDocumentoId_key" ON "DocumentoExigido"("rotinaEmpresaId", "tipoDocumentoId");

-- CreateIndex
CREATE INDEX "SolicitacaoDocumento_empresaId_competenciaId_idx" ON "SolicitacaoDocumento"("empresaId", "competenciaId");

-- CreateIndex
CREATE INDEX "SolicitacaoDocumento_status_ultimoEnvioEm_idx" ON "SolicitacaoDocumento"("status", "ultimoEnvioEm");

-- CreateIndex
CREATE UNIQUE INDEX "SolicitacaoDocumento_rotinaCompetenciaId_documentoExigidoId_key" ON "SolicitacaoDocumento"("rotinaCompetenciaId", "documentoExigidoId");

-- CreateIndex
CREATE UNIQUE INDEX "AlertaEnviado_chave_key" ON "AlertaEnviado"("chave");
