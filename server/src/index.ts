import { env } from './config/env';
import { criarApp } from './app';
import { prisma } from './lib/prisma';
import { bootstrap } from './bootstrap';
import { iniciarAgendador } from './jobs/agendador';

async function iniciar() {
  await prisma.$connect();
  await bootstrap();
  const app = criarApp();
  const servidor = app.listen(env.PORT, () => {
    console.info(`[portal] Servidor ouvindo na porta ${env.PORT} (${env.NODE_ENV})`);
  });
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
