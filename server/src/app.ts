import express, { type Express } from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import fs from 'node:fs';
import { env } from './config/env';
import { carregarSessao } from './middleware/autenticacao';
import { verificarCsrf } from './middleware/csrf';
import { tratadorErros } from './middleware/erros';
import { limiteGeralApi } from './middleware/limites';
import { montarRotas } from './rotas';
import { criarMiddlewareIpReal } from './lib/ipCliente';

export function criarApp(): Express {
  const app = express();
  app.set('trust proxy', env.TRUST_PROXY);
  app.disable('x-powered-by');
  // IP real do visitante atrás do Cloudflare (antes de tudo: rate limit, sessão e auditoria usam req.ip)
  app.use(criarMiddlewareIpReal(() => env.ATRAS_DO_CLOUDFLARE));

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          'default-src': ["'self'"],
          'script-src': ["'self'"],
          'style-src': ["'self'", "'unsafe-inline'"],
          'img-src': ["'self'", 'data:', 'blob:'],
          'font-src': ["'self'", 'data:'],
          'connect-src': ["'self'"],
          'frame-src': ["'self'", 'blob:'],
          'object-src': ["'none'"],
          'frame-ancestors': ["'self'"],
          'form-action': ["'self'"],
          'upgrade-insecure-requests': env.COOKIE_SECURE ? [] : null,
        },
      },
      crossOriginEmbedderPolicy: false,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    }),
  );

  // ─── API ───
  app.use(
    '/api',
    limiteGeralApi,
    express.json({ limit: '1mb' }),
    cookieParser(),
    (_req, res, next) => {
      res.setHeader('Cache-Control', 'no-store');
      next();
    },
    carregarSessao,
    verificarCsrf,
    montarRotas(),
  );
  app.use('/api', (_req, res) => {
    res.status(404).json({ erro: 'Rota não encontrada.', codigo: 'ROTA_INEXISTENTE' });
  });

  // ─── Front-end (build do React) ───
  const pastaWeb = path.resolve(process.cwd(), 'dist/web');
  if (fs.existsSync(path.join(pastaWeb, 'index.html'))) {
    app.use(
      express.static(pastaWeb, {
        index: false,
        setHeaders: (res, arquivo) => {
          if (arquivo.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        },
      }),
    );
    app.get(/^(?!\/api).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(pastaWeb, 'index.html'));
    });
  } else if (!env.teste) {
    app.get('/', (_req, res) => {
      res.type('text').send('API do GCF Conecta em execução. Rode "npm run build" para servir a interface, ou use "npm run dev".');
    });
  }

  app.use(tratadorErros);
  return app;
}
