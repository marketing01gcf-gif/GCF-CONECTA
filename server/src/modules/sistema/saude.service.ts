import fs from 'node:fs';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { estadoEnvioEmails } from '../notificacoes/canais';
import { caminhoBancoSqlite, ultimoBackup } from './backup.service';
import { errosRecentes } from './erros.service';

/** Bloco 9 — Página /saude (só Administrador): banco, disco, último backup, e-mails e erros das últimas 24 h. */

const iniciadoEm = new Date();
/** Backup mais velho que isto aparece como atrasado. */
export const HORAS_BACKUP_ATRASADO = 26;
/** Abaixo disto (percentual livre ou bytes) o disco aparece como atenção. */
const DISCO_MINIMO_PERCENTUAL = 10;
const DISCO_MINIMO_BYTES = 1024 ** 3;

async function banco() {
  const inicio = performance.now();
  try {
    await prisma.$queryRawUnsafe('SELECT 1');
    const latenciaMs = Math.round(performance.now() - inicio);
    const arquivo = caminhoBancoSqlite();
    const bytes = arquivo && fs.existsSync(arquivo) ? fs.statSync(arquivo).size : null;
    const [empresas, usuarios] = await Promise.all([prisma.empresa.count(), prisma.usuario.count()]);
    return { ok: true, latenciaMs, bytes, empresas, usuarios, erro: null as string | null };
  } catch (e) {
    console.error('[saude] banco indisponível', e);
    return { ok: false, latenciaMs: null, bytes: null, empresas: null, usuarios: null, erro: 'O banco de dados não respondeu.' };
  }
}

async function disco() {
  try {
    const pasta = fs.existsSync(env.STORAGE_DIR) ? env.STORAGE_DIR : process.cwd();
    const s = await fs.promises.statfs(pasta);
    const totalBytes = s.blocks * s.bsize;
    const livreBytes = s.bavail * s.bsize;
    const percentualLivre = totalBytes ? Math.round((livreBytes / totalBytes) * 1000) / 10 : null;
    const ok = livreBytes >= DISCO_MINIMO_BYTES && (percentualLivre ?? 100) >= DISCO_MINIMO_PERCENTUAL;
    return { ok, totalBytes, livreBytes, percentualLivre, erro: null as string | null };
  } catch (e) {
    console.error('[saude] espaço em disco indisponível', e);
    return { ok: false, totalBytes: null, livreBytes: null, percentualLivre: null, erro: 'Não foi possível ler o espaço em disco.' };
  }
}

export async function estadoSistema() {
  const [b, d, erros] = await Promise.all([banco(), disco(), errosRecentes(24, 30)]);
  const ultimo = ultimoBackup();
  const backup = { ultimo, automatico: env.BACKUP_AUTOMATICO, manter: env.BACKUP_MANTER, ok: !!ultimo && ultimo.horasAtras <= HORAS_BACKUP_ATRASADO };
  const email = estadoEnvioEmails();

  const atencao: string[] = [];
  if (!b.ok) atencao.push('Banco de dados sem resposta.');
  if (!d.ok) atencao.push(d.erro ?? 'Pouco espaço livre em disco.');
  if (!ultimo) atencao.push('Nenhum backup encontrado. Rode "npm run backup" (passo a passo no README).');
  else if (!backup.ok) atencao.push(`Último backup há ${Math.round(ultimo.horasAtras)} h.`);
  if (email.modo !== 'desligado' && !email.saem) atencao.push(email.descricao);
  if (erros.total > 0) atencao.push(`${erros.total} erro(s) registrado(s) nas últimas 24 h.`);

  return {
    geradoEm: new Date().toISOString(),
    ok: atencao.length === 0,
    atencao,
    banco: b,
    disco: d,
    backup,
    email,
    erros,
    servidor: { iniciadoEm: iniciadoEm.toISOString(), ambiente: env.NODE_ENV, node: process.version, memoriaMb: Math.round(process.memoryUsage().rss / 1024 / 1024), jobsAtivos: env.JOBS_ATIVOS },
  };
}
