-- CreateTable
CREATE TABLE "HistoricoResponsabilidade" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "alvo" TEXT NOT NULL,
    "empresaId" TEXT,
    "grupoId" TEXT,
    "anteriorId" TEXT,
    "novoId" TEXT,
    "alteradoPorId" TEXT,
    "origem" TEXT NOT NULL,
    "motivo" TEXT,
    "divisaoAutorizada" BOOLEAN NOT NULL DEFAULT false,
    "criadoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HistoricoResponsabilidade_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "HistoricoResponsabilidade_grupoId_fkey" FOREIGN KEY ("grupoId") REFERENCES "GrupoEmpresarial" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "HistoricoResponsabilidade_anteriorId_fkey" FOREIGN KEY ("anteriorId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "HistoricoResponsabilidade_novoId_fkey" FOREIGN KEY ("novoId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "HistoricoResponsabilidade_alteradoPorId_fkey" FOREIGN KEY ("alteradoPorId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Empresa" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "razaoSocial" TEXT NOT NULL,
    "nomeFantasia" TEXT,
    "cnpj" TEXT NOT NULL,
    "regime" TEXT NOT NULL,
    "uf" TEXT NOT NULL,
    "municipio" TEXT NOT NULL,
    "inscricaoEstadual" TEXT,
    "inscricaoMunicipal" TEXT,
    "ativa" BOOLEAN NOT NULL DEFAULT true,
    "busca" TEXT NOT NULL,
    "responsavelFiscalId" TEXT,
    "grupoId" TEXT,
    "responsavelExcecao" BOOLEAN NOT NULL DEFAULT false,
    "responsavelExcecaoMotivo" TEXT,
    "responsavelExcecaoPorId" TEXT,
    "responsavelExcecaoEm" DATETIME,
    "criadoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" DATETIME NOT NULL,
    CONSTRAINT "Empresa_responsavelFiscalId_fkey" FOREIGN KEY ("responsavelFiscalId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Empresa_grupoId_fkey" FOREIGN KEY ("grupoId") REFERENCES "GrupoEmpresarial" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Empresa" ("ativa", "atualizadoEm", "busca", "cnpj", "criadoEm", "grupoId", "id", "inscricaoEstadual", "inscricaoMunicipal", "municipio", "nomeFantasia", "razaoSocial", "regime", "responsavelFiscalId", "uf") SELECT "ativa", "atualizadoEm", "busca", "cnpj", "criadoEm", "grupoId", "id", "inscricaoEstadual", "inscricaoMunicipal", "municipio", "nomeFantasia", "razaoSocial", "regime", "responsavelFiscalId", "uf" FROM "Empresa";
DROP TABLE "Empresa";
ALTER TABLE "new_Empresa" RENAME TO "Empresa";
CREATE UNIQUE INDEX "Empresa_cnpj_key" ON "Empresa"("cnpj");
CREATE INDEX "Empresa_grupoId_idx" ON "Empresa"("grupoId");
CREATE INDEX "Empresa_responsavelFiscalId_idx" ON "Empresa"("responsavelFiscalId");
CREATE INDEX "Empresa_regime_idx" ON "Empresa"("regime");
CREATE TABLE "new_GrupoEmpresarial" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "nome" TEXT NOT NULL,
    "responsavelFiscalId" TEXT,
    "criadoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" DATETIME NOT NULL,
    CONSTRAINT "GrupoEmpresarial_responsavelFiscalId_fkey" FOREIGN KEY ("responsavelFiscalId") REFERENCES "Usuario" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_GrupoEmpresarial" ("atualizadoEm", "criadoEm", "id", "nome") SELECT "atualizadoEm", "criadoEm", "id", "nome" FROM "GrupoEmpresarial";
DROP TABLE "GrupoEmpresarial";
ALTER TABLE "new_GrupoEmpresarial" RENAME TO "GrupoEmpresarial";
CREATE INDEX "GrupoEmpresarial_responsavelFiscalId_idx" ON "GrupoEmpresarial"("responsavelFiscalId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "HistoricoResponsabilidade_empresaId_criadoEm_idx" ON "HistoricoResponsabilidade"("empresaId", "criadoEm");

-- CreateIndex
CREATE INDEX "HistoricoResponsabilidade_grupoId_criadoEm_idx" ON "HistoricoResponsabilidade"("grupoId", "criadoEm");
