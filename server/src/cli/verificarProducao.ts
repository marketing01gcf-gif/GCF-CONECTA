/**
 * npm run verificar-producao [-- --arquivo <caminho-do-.env>]
 *
 * Confere a configuração de produção (D216) e lista OK / AVISO / PROBLEMA. Lê o .env da pasta atual (ou o
 * informado) e as variáveis do ambiente (que valem mais, como no servidor — ex.: as do painel da hospedagem).
 * Nunca mostra valores secretos. Sai com código 1 se houver algum PROBLEMA.
 * Em desenvolvimento (sem build): npx tsx server/src/cli/verificarProducao.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { pastasDaAplicacao } from '../lib/pastasDados';
import { formatarRelatorio, verificarConfiguracao } from '../modules/sistema/verificacaoProducao';

// Variáveis do portal que podem vir só do ambiente (painel da hospedagem), sem estar no .env
const CHAVES_CONHECIDAS = new Set([
  'NODE_ENV', 'PORT', 'APP_URL', 'DATABASE_URL', 'CHAVE_CRIPTOGRAFIA', 'COOKIE_SECURE', 'TRUST_PROXY', 'ATRAS_DO_CLOUDFLARE',
  'STORAGE_DIR', 'BACKUP_DIR', 'BACKUP_MANTER', 'BACKUP_AUTOMATICO', 'JOBS_ATIVOS', 'ENVIO_EMAILS', 'EMAIL_TESTE', 'EMAIL_ATIVO',
  'SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM', 'ADMIN_EMAIL', 'ADMIN_NOME', 'ADMIN_SENHA_INICIAL',
]);

const args = process.argv.slice(2);
const i = args.indexOf('--arquivo');
const arquivo = path.resolve(i >= 0 && args[i + 1] ? args[i + 1] : '.env');

const doArquivo = fs.existsSync(arquivo) ? dotenv.parse(fs.readFileSync(arquivo)) : {};
const valores: Record<string, string | undefined> = { ...doArquivo };
let doAmbiente = 0;
for (const [k, val] of Object.entries(process.env)) {
  if (/^[A-Z][A-Z0-9_]*$/.test(k) && val !== undefined && (k in doArquivo || CHAVES_CONHECIDAS.has(k))) {
    if (doArquivo[k] !== val) doAmbiente++;
    valores[k] = val;
  }
}

console.log('Conferência da configuração de produção — GCF Conecta');
console.log(`Arquivo .env: ${fs.existsSync(arquivo) ? arquivo : `${arquivo} (não encontrado)`}${doAmbiente ? ` · ${doAmbiente} valor(es) vindo(s) das variáveis do ambiente` : ''}`);
console.log('Valores secretos nunca são mostrados.\n');

verificarConfiguracao(valores, { aplicacao: pastasDaAplicacao() })
  .then((itens) => {
    console.log(formatarRelatorio(itens));
    const problemas = itens.filter((x) => x.situacao === 'PROBLEMA').length;
    console.log(problemas ? '\nCorrija os PROBLEMAS antes de publicar.' : '\nNenhum problema. Confira os avisos, se houver.');
    process.exit(problemas ? 1 : 0);
  })
  .catch((e) => {
    console.error(`Falhou: ${(e as Error).message}`);
    process.exit(2);
  });
