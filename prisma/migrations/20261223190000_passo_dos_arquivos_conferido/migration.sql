-- D544: linha do tempo única. O passo "Enviar arquivos" guarda o que o sistema conferiu e, quando não deu para ler, a justificativa.
-- Só acrescenta duas colunas opcionais.
ALTER TABLE "ChecklistEmpresa" ADD COLUMN "conferencia" TEXT;
ALTER TABLE "ChecklistEmpresa" ADD COLUMN "justificativa" TEXT;
