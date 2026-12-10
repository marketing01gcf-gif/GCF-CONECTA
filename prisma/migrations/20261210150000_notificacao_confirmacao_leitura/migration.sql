-- Confirmação de leitura das notificações do cliente ("Li e estou ciente").
-- Migration só aditiva: três colunas opcionais (sem recriar a tabela).

-- AlterTable
ALTER TABLE "Notificacao" ADD COLUMN "rotinaIds" TEXT;
ALTER TABLE "Notificacao" ADD COLUMN "itensIds" TEXT;
ALTER TABLE "Notificacao" ADD COLUMN "leituraConfirmadaEm" DATETIME;
