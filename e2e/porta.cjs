/**
 * D561 — porta do servidor do e2e. O padrão é a 3100; quando ela estiver ocupada por outro sistema do computador,
 * a variável PORTA_E2E troca a porta sem mexer em mais nada (PowerShell: `$env:PORTA_E2E = '3110'; npm run e2e`).
 *
 * Quem usa: o Playwright (playwright.config.ts), o servidor do e2e (servidor.mjs, que herda a variável) e os roteiros
 * (URL_E2E, em apoio.ts). O sistema nunca carrega este arquivo.
 */
const PORTA_E2E = (process.env.PORTA_E2E || '3100').trim();
const numero = Number(PORTA_E2E);
if (!Number.isInteger(numero) || numero < 1024 || numero > 65535) {
  throw new Error(`PORTA_E2E inválida: "${PORTA_E2E}". Use um número de 1024 a 65535 (o padrão é 3100).`);
}
// 3000 e 5173 são do "npm run dev": o e2e apaga e recria o banco dele, e não pode subir no lugar do portal aberto
if (numero === 3000 || numero === 5173) {
  throw new Error(`PORTA_E2E não pode ser ${numero}: essa porta é do "npm run dev".`);
}

module.exports = { PORTA_E2E, URL_E2E: `http://localhost:${PORTA_E2E}` };
