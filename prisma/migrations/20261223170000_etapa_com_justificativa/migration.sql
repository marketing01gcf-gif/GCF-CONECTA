-- D541 — verificação dos arquivos concluída com justificativa (Supervisor ou Administrador).
-- Migration só aditiva: uma coluna opcional.
ALTER TABLE "EtapaApuracao" ADD COLUMN "justificativa" TEXT;
