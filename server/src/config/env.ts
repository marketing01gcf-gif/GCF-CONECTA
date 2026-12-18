import dotenv from 'dotenv';
import path from 'node:path';
import { z } from 'zod';

dotenv.config({ quiet: true });

const booleano = (padrao: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? padrao : ['1', 'true', 'sim', 'yes'].includes(v.toLowerCase())));

const inteiro = (padrao: number) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? padrao : Number.parseInt(v, 10)))
    .pipe(z.number().int().nonnegative());

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: inteiro(3000),
  APP_URL: z.string().default('http://localhost:5173'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL é obrigatória'),
  CHAVE_CRIPTOGRAFIA: z.string().optional(),
  COOKIE_SECURE: booleano(true),
  TRUST_PROXY: inteiro(1),
  /** Portal atrás do proxy do Cloudflare: IP do visitante vem de CF-Connecting-IP, só de IPs do Cloudflare (D214). */
  ATRAS_DO_CLOUDFLARE: booleano(false),
  SESSAO_INATIVIDADE_MINUTOS: inteiro(30),
  SESSAO_DURACAO_MAXIMA_HORAS: inteiro(12),
  LOGIN_MAX_TENTATIVAS: inteiro(5),
  LOGIN_BLOQUEIO_MINUTOS: inteiro(15),
  ADMIN_EMAIL: z.string().optional(),
  ADMIN_NOME: z.string().optional(),
  ADMIN_SENHA_INICIAL: z.string().optional(),
  STORAGE_DIR: z.string().default('./storage'),
  UPLOAD_TAMANHO_MAXIMO_MB: inteiro(25),
  /** Tamanho máximo do ZIP na importação de documentos em lote */
  LOTE_ZIP_TAMANHO_MAXIMO_MB: inteiro(200),
  /**
   * Chave geral do envio de e-mails (Bloco 9): desligado | teste | ligado. Padrão: desligado.
   * "teste" redireciona TODOS os e-mails para EMAIL_TESTE. Sem ENVIO_EMAILS, vale o antigo
   * EMAIL_ATIVO (true = ligado), para não quebrar instalações já configuradas.
   */
  ENVIO_EMAILS: z.preprocess((v) => (typeof v === 'string' && v.trim() ? v.trim().toLowerCase() : undefined), z.enum(['desligado', 'teste', 'ligado']).optional()),
  EMAIL_TESTE: z.string().trim().optional(),
  EMAIL_ATIVO: booleano(false),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: inteiro(587),
  SMTP_SECURE: booleano(false),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().default('Portal Fiscal GCF <nao-responda@localhost>'),
  JOBS_ATIVOS: booleano(true),
  TZ_APLICACAO: z.string().default('America/Fortaleza'),
  RATE_LIMIT_DESATIVADO: booleano(false),
  /** Backups (Bloco 9): pasta, quantos manter e backup diário automático (01:30). */
  BACKUP_DIR: z.string().default('./backups'),
  BACKUP_MANTER: inteiro(14),
  BACKUP_AUTOMATICO: booleano(false),
});

const resultado = schema.safeParse(process.env);
if (!resultado.success) {
  console.error('Configuração inválida no .env:');
  for (const issue of resultado.error.issues) console.error(` - ${issue.path.join('.')}: ${issue.message}`);
  process.exit(1);
}

const bruto = resultado.data;

export const env = {
  ...bruto,
  producao: bruto.NODE_ENV === 'production',
  teste: bruto.NODE_ENV === 'test',
  STORAGE_DIR: path.resolve(process.cwd(), bruto.STORAGE_DIR),
  BACKUP_DIR: path.resolve(process.cwd(), bruto.BACKUP_DIR),
  APP_URL: bruto.APP_URL.replace(/\/$/, ''),
  /** Modo efetivo do envio de e-mails (ENVIO_EMAILS; sem ela, o legado EMAIL_ATIVO). */
  modoEnvioEmails: (bruto.ENVIO_EMAILS ?? (bruto.EMAIL_ATIVO ? 'ligado' : 'desligado')) as 'desligado' | 'teste' | 'ligado',
  /** Valores como vieram da configuração (antes de virar caminho absoluto) — conferidos ao iniciar em produção (D215). */
  pastasConfiguradas: { DATABASE_URL: bruto.DATABASE_URL, STORAGE_DIR: bruto.STORAGE_DIR, BACKUP_DIR: bruto.BACKUP_DIR },
};

if (env.producao && !env.CHAVE_CRIPTOGRAFIA) {
  console.error('CHAVE_CRIPTOGRAFIA é obrigatória em produção.');
  process.exit(1);
}
