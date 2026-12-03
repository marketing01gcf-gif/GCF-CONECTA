-- CreateTable
CREATE TABLE "RegistroErro" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "criadoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "origem" TEXT NOT NULL,
    "rota" TEXT,
    "metodo" TEXT,
    "status" INTEGER,
    "mensagem" TEXT NOT NULL,
    "detalhe" TEXT,
    "usuarioId" TEXT
);

-- CreateIndex
CREATE INDEX "RegistroErro_criadoEm_idx" ON "RegistroErro"("criadoEm");

