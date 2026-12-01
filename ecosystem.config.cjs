// Configuração do PM2 (deploy em VPS).
// Uso:  npx prisma migrate deploy && pm2 start ecosystem.config.cjs && pm2 save
//
// IMPORTANTE: mantenha UMA instância (exec_mode "fork"). O rate limit é em memória e
// as rotinas automáticas (JOBS_ATIVOS) devem rodar em um único processo.
module.exports = {
  apps: [
    {
      name: 'portal-fiscal-gcf',
      script: 'dist/server/index.js',
      cwd: __dirname,
      instances: 1,
      exec_mode: 'fork',
      env: { NODE_ENV: 'production' },
      max_memory_restart: '512M',
      time: true,
      kill_timeout: 10000,
    },
  ],
};
