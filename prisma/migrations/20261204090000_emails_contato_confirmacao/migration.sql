-- 8.4: e-mails de contato da empresa e confirmação de e-mail do usuário (migration só aditiva)
ALTER TABLE "Usuario" ADD COLUMN "emailConfirmadoEm" DATETIME;

CREATE TABLE "EmailContatoEmpresa" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "empresaId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "criadoPorId" TEXT,
    "criadoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EmailContatoEmpresa_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "EmailContatoEmpresa_empresaId_email_key" ON "EmailContatoEmpresa"("empresaId", "email");
CREATE INDEX "EmailContatoEmpresa_email_idx" ON "EmailContatoEmpresa"("email");

CREATE TABLE "TokenConfirmacaoEmail" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "usuarioId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiraEm" DATETIME NOT NULL,
    "usadoEm" DATETIME,
    "criadoEm" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TokenConfirmacaoEmail_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "TokenConfirmacaoEmail_tokenHash_key" ON "TokenConfirmacaoEmail"("tokenHash");
CREATE INDEX "TokenConfirmacaoEmail_usuarioId_idx" ON "TokenConfirmacaoEmail"("usuarioId");
