import { env } from './config/env';
import { criarApp } from './app';
import { prisma } from './lib/prisma';
import { bootstrap } from './bootstrap';
import { iniciarAgendador } from './jobs/agendador';
import { mensagemRecusaInicio, pastasDaAplicacao, problemasPastasDeDados } from './lib/pastasDados';

async function iniciar() {
  // D215 — em produção, banco, arquivos e backups só fora da pasta da aplicação (um ZIP novo pode substituí-la)
  if (env.producao) {
    const problemas = problemasPastasDeDados(env.pastasConfiguradas, pastasDaAplicacao());
    if (problemas.length) {
      console.error(mensagemRecusaInicio(problemas));
      process.exit(1);
    }
  }
  await prisma.$connect();
  await bootstrap();
  const app = criarApp();
  const aoAbrir = () => console.info(`[portal] Servidor ouvindo na porta ${env.PORT} (${env.NODE_ENV})`);
  // D536 — fora de produção, só este computador: esta porta também entrega as telas prontas. No `dev:rede`, a rede entra pela 5173
  const servidor = env.producao ? app.listen(env.PORT, aoAbrir) : app.listen(env.PORT, '127.0.0.1', aoAbrir);
  iniciarAgendador();

  const encerrar = async (sinal: string) => {
    console.info(`[portal] ${sinal} recebido, encerrando...`);
    servidor.close();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on('SIGINT', () => void encerrar('SIGINT'));
  process.on('SIGTERM', () => void encerrar('SIGTERM'));
}

iniciar().catch((err) => {
  console.error('[portal] Falha ao iniciar', err);
  process.exit(1);
});
