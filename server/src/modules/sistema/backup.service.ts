import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';

/**
 * Bloco 9 — Backup do banco (SQLite) e da pasta de arquivos (STORAGE_DIR), com restauração conferida.
 *
 * Backup:   <BACKUP_DIR>/backup-AAAA-MM-DD_HHMMSS/{banco.db, storage/, manifesto.json}
 *           - banco copiado com `VACUUM INTO` (cópia consistente mesmo com o portal no ar);
 *           - a pasta é gravada como ".parcial" e só ganha o nome final quando termina (backup pela metade nunca vale);
 *           - mantém os BACKUP_MANTER mais recentes (só apaga pastas "backup-*" que tenham manifesto).
 * Restaurar: copia para um banco/pasta SEPARADOS (padrão) e confere SHA-256, integridade e contagens do manifesto.
 */

export const NOME_MANIFESTO = 'manifesto.json';

/** Tabelas contadas no manifesto e conferidas na restauração. */
const CONTAGENS = {
  empresas: (db: PrismaClient) => db.empresa.count(),
  usuarios: (db: PrismaClient) => db.usuario.count(),
  vinculos: (db: PrismaClient) => db.vinculoUsuarioEmpresa.count(),
  rotinas: (db: PrismaClient) => db.rotinaCompetencia.count(),
  entregas: (db: PrismaClient) => db.entrega.count(),
  arquivos: (db: PrismaClient) => db.arquivo.count(),
  notificacoes: (db: PrismaClient) => db.notificacao.count(),
  auditoria: (db: PrismaClient) => db.auditLog.count(),
} as const;

export type Contagens = Record<keyof typeof CONTAGENS, number>;

export interface Manifesto {
  versao: 1;
  criadoEm: string;
  pasta: string;
  banco: { arquivo: 'banco.db'; bytes: number; sha256: string };
  storage: { incluido: boolean; arquivos: number; bytes: number };
  contagens: Contagens;
  duracaoMs: number;
}

/** Caminho do arquivo SQLite do DATABASE_URL (relativo à pasta do schema, como o Prisma faz). */
export function caminhoBancoSqlite(url = env.DATABASE_URL): string | null {
  if (!url.startsWith('file:')) return null;
  const bruto = url.slice('file:'.length).split('?')[0];
  return path.isAbsolute(bruto) ? bruto : path.resolve(process.cwd(), 'prisma', bruto);
}

async function contar(db: PrismaClient): Promise<Contagens> {
  const r = {} as Contagens;
  for (const [k, f] of Object.entries(CONTAGENS)) r[k as keyof Contagens] = await f(db);
  return r;
}

async function sha256Arquivo(arquivo: string) {
  const h = crypto.createHash('sha256');
  for await (const parte of fs.createReadStream(arquivo)) h.update(parte as Buffer);
  return h.digest('hex');
}

function resumoPasta(pasta: string): { arquivos: number; bytes: number } {
  if (!fs.existsSync(pasta)) return { arquivos: 0, bytes: 0 };
  let arquivos = 0;
  let bytes = 0;
  for (const item of fs.readdirSync(pasta, { withFileTypes: true, recursive: true })) {
    if (!item.isFile()) continue;
    arquivos++;
    bytes += fs.statSync(path.join(item.parentPath, item.name)).size;
  }
  return { arquivos, bytes };
}

const dentroDe = (filho: string, pai: string) => {
  const rel = path.relative(pai, filho);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};

/**
 * No Windows, uma pasta com arquivos recém-gravados pode ficar presa por alguns instantes (antivírus, indexação):
 * `rename` falha com EPERM/EACCES/EBUSY. Tenta de novo por até ~3 s antes de desistir.
 */
async function renomearComNovasTentativas(de: string, para: string) {
  const esperas = [50, 100, 200, 400, 800, 1500];
  for (let i = 0; ; i++) {
    try {
      fs.renameSync(de, para);
      return;
    } catch (e) {
      const codigo = (e as NodeJS.ErrnoException).code;
      if (i >= esperas.length || !['EPERM', 'EACCES', 'EBUSY'].includes(codigo ?? '')) throw e;
      await new Promise((r) => setTimeout(r, esperas[i]));
    }
  }
}

function carimbo(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export interface OpcoesBackup {
  /** Pasta onde os backups ficam (padrão BACKUP_DIR). */
  destino?: string;
  /** Pasta de arquivos a copiar (padrão STORAGE_DIR). */
  storage?: string;
  /** Quantos backups manter (padrão BACKUP_MANTER; 0 = não apagar nenhum). */
  manter?: number;
}

export async function fazerBackup(op: OpcoesBackup = {}): Promise<Manifesto & { caminho: string; removidos: string[] }> {
  const inicio = Date.now();
  const base = path.resolve(op.destino ?? env.BACKUP_DIR);
  const storage = path.resolve(op.storage ?? env.STORAGE_DIR);
  if (dentroDe(base, storage)) throw new Error('A pasta de backups não pode ficar dentro da pasta de arquivos (STORAGE_DIR).');
  fs.mkdirSync(base, { recursive: true });

  let nome = `backup-${carimbo()}`;
  for (let i = 2; fs.existsSync(path.join(base, nome)); i++) nome = `backup-${carimbo()}-${i}`;
  const parcial = path.join(base, `${nome}.parcial`);
  fs.rmSync(parcial, { recursive: true, force: true });
  fs.mkdirSync(parcial, { recursive: true });

  try {
    const arquivoBanco = path.join(parcial, 'banco.db');
    await prisma.$executeRawUnsafe(`VACUUM INTO '${arquivoBanco.replace(/'/g, "''")}'`);
    const contagens = await contar(prisma);

    const incluido = fs.existsSync(storage);
    if (incluido) fs.cpSync(storage, path.join(parcial, 'storage'), { recursive: true });
    const resumo = resumoPasta(path.join(parcial, 'storage'));

    const manifesto: Manifesto = {
      versao: 1,
      criadoEm: new Date().toISOString(),
      pasta: nome,
      banco: { arquivo: 'banco.db', bytes: fs.statSync(arquivoBanco).size, sha256: await sha256Arquivo(arquivoBanco) },
      storage: { incluido, ...resumo },
      contagens,
      duracaoMs: Date.now() - inicio,
    };
    fs.writeFileSync(path.join(parcial, NOME_MANIFESTO), JSON.stringify(manifesto, null, 2));
    const final = path.join(base, nome);
    await renomearComNovasTentativas(parcial, final);

    const removidos = aplicarRetencao(base, op.manter ?? env.BACKUP_MANTER);
    return { ...manifesto, caminho: final, removidos };
  } catch (e) {
    fs.rmSync(parcial, { recursive: true, force: true });
    throw e;
  }
}

/** Backups completos (com manifesto), do mais recente para o mais antigo. */
export function listarBackups(base = env.BACKUP_DIR): (Manifesto & { caminho: string })[] {
  if (!fs.existsSync(base)) return [];
  const r: (Manifesto & { caminho: string })[] = [];
  for (const d of fs.readdirSync(base, { withFileTypes: true })) {
    if (!d.isDirectory() || !d.name.startsWith('backup-') || d.name.endsWith('.parcial')) continue;
    const arq = path.join(base, d.name, NOME_MANIFESTO);
    try {
      r.push({ ...(JSON.parse(fs.readFileSync(arq, 'utf8')) as Manifesto), caminho: path.join(base, d.name) });
    } catch {
      /* pasta sem manifesto válido: ignorada */
    }
  }
  return r.sort((a, b) => b.criadoEm.localeCompare(a.criadoEm));
}

function aplicarRetencao(base: string, manter: number) {
  if (!manter || manter < 1) return [];
  const sobra = listarBackups(base).slice(manter);
  for (const b of sobra) fs.rmSync(b.caminho, { recursive: true, force: true });
  return sobra.map((b) => b.pasta);
}

export function ultimoBackup(base = env.BACKUP_DIR) {
  const b = listarBackups(base)[0];
  if (!b) return null;
  const horas = (Date.now() - new Date(b.criadoEm).getTime()) / 3_600_000;
  return { pasta: b.pasta, criadoEm: b.criadoEm, horasAtras: Math.round(horas * 10) / 10, bytesBanco: b.banco.bytes, storage: b.storage, contagens: b.contagens };
}

export interface OpcoesRestauracao {
  /** Pasta do backup (com manifesto.json). */
  origem: string;
  /** Arquivo do banco restaurado (padrão prisma/restaurado.db — SEPARADO do banco em uso). */
  banco?: string;
  /** Pasta de arquivos restaurada (padrão ./storage-restaurado). */
  storage?: string;
  /** Permite substituir destino existente (o atual é renomeado para "*.antes-restauracao-<data>", nunca apagado). */
  substituir?: boolean;
}

export interface ResultadoRestauracao {
  banco: string;
  storage: string | null;
  integridade: string;
  contagens: Contagens;
  esperado: Contagens;
  arquivosStorage: number;
  conferido: boolean;
  diferencas: string[];
  guardados: string[];
}

export async function restaurarBackup(op: OpcoesRestauracao): Promise<ResultadoRestauracao> {
  const origem = path.resolve(op.origem);
  const arqManifesto = path.join(origem, NOME_MANIFESTO);
  if (!fs.existsSync(arqManifesto)) throw new Error(`Backup não encontrado ou incompleto (sem ${NOME_MANIFESTO}): ${origem}`);
  const manifesto = JSON.parse(fs.readFileSync(arqManifesto, 'utf8')) as Manifesto;
  const bancoOrigem = path.join(origem, manifesto.banco.arquivo);
  if ((await sha256Arquivo(bancoOrigem)) !== manifesto.banco.sha256) throw new Error('O arquivo do banco no backup está corrompido (SHA-256 diferente do manifesto). Use outro backup.');

  const destinoBanco = path.resolve(op.banco ?? path.join(process.cwd(), 'prisma', 'restaurado.db'));
  const destinoStorage = path.resolve(op.storage ?? path.join(process.cwd(), 'storage-restaurado'));
  const emUso = caminhoBancoSqlite();
  if (!op.substituir && emUso && path.resolve(emUso) === destinoBanco) throw new Error('O destino é o banco em uso. Para substituí-lo, pare o portal e use --substituir.');

  const guardados: string[] = [];
  const sufixo = `.antes-restauracao-${carimbo()}`;
  const liberar = (alvo: string, ehPasta: boolean) => {
    const existe = fs.existsSync(alvo) && (!ehPasta || fs.readdirSync(alvo).length > 0);
    if (!existe) return;
    if (!op.substituir) throw new Error(`O destino já existe: ${alvo}. Escolha outro destino ou use --substituir (o atual é guardado, não apagado).`);
    fs.renameSync(alvo, alvo + sufixo);
    guardados.push(alvo + sufixo);
  };
  liberar(destinoBanco, false);
  for (const extra of ['-journal', '-wal', '-shm']) if (fs.existsSync(destinoBanco + extra)) fs.renameSync(destinoBanco + extra, destinoBanco + extra + sufixo);
  if (manifesto.storage.incluido) liberar(destinoStorage, true);

  fs.mkdirSync(path.dirname(destinoBanco), { recursive: true });
  fs.copyFileSync(bancoOrigem, destinoBanco);
  if (manifesto.storage.incluido) fs.cpSync(path.join(origem, 'storage'), destinoStorage, { recursive: true });

  // Conferência: abre o banco restaurado (conexão própria) e compara com o manifesto
  const db = new PrismaClient({ datasources: { db: { url: `file:${destinoBanco.split(path.sep).join('/')}` } } });
  try {
    const integ = (await db.$queryRawUnsafe<{ integrity_check: string }[]>('PRAGMA integrity_check'))[0]?.integrity_check ?? 'desconhecido';
    const contagens = await contar(db);
    const arquivosStorage = manifesto.storage.incluido ? resumoPasta(destinoStorage).arquivos : 0;
    const diferencas: string[] = [];
    if (integ !== 'ok') diferencas.push(`integridade do banco: ${integ}`);
    for (const k of Object.keys(manifesto.contagens) as (keyof Contagens)[]) {
      if (contagens[k] !== manifesto.contagens[k]) diferencas.push(`${k}: backup ${manifesto.contagens[k]}, restaurado ${contagens[k]}`);
    }
    if (arquivosStorage !== manifesto.storage.arquivos) diferencas.push(`arquivos: backup ${manifesto.storage.arquivos}, restaurados ${arquivosStorage}`);
    return {
      banco: destinoBanco,
      storage: manifesto.storage.incluido ? destinoStorage : null,
      integridade: integ,
      contagens,
      esperado: manifesto.contagens,
      arquivosStorage,
      conferido: diferencas.length === 0,
      diferencas,
      guardados,
    };
  } finally {
    await db.$disconnect();
  }
}
