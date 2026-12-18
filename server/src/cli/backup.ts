/**
 * Backup e restauração pela linha de comando (Bloco 9). Usa o .env da pasta atual.
 *
 *   npm run backup                                   → cria <BACKUP_DIR>/backup-AAAA-MM-DD_HHMMSS
 *   npm run backup:listar                            → lista os backups
 *   npm run backup:restaurar -- <pasta-do-backup> [--banco prisma/restaurado.db] [--storage ./storage-restaurado] [--substituir]
 *
 * Sem --substituir a restauração vai para um banco e uma pasta SEPARADOS e nunca sobrescreve nada.
 * Em desenvolvimento (sem build): npx tsx server/src/cli/backup.ts <comando>
 */
import path from 'node:path';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { fazerBackup, listarBackups, restaurarBackup } from '../modules/sistema/backup.service';

const mb = (b: number) => `${(b / 1024 / 1024).toFixed(2)} MB`;

function opcao(args: string[], nome: string) {
  const i = args.indexOf(nome);
  return i >= 0 ? args[i + 1] : undefined;
}

async function principal() {
  const [comando = 'backup', ...args] = process.argv.slice(2);

  if (comando === 'backup') {
    const r = await fazerBackup({ destino: opcao(args, '--destino') });
    console.log(`Backup concluído em ${r.duracaoMs} ms: ${r.caminho}`);
    console.log(`  banco:    ${mb(r.banco.bytes)} (SHA-256 ${r.banco.sha256.slice(0, 16)}…)`);
    console.log(`  arquivos: ${r.storage.incluido ? `${r.storage.arquivos} (${mb(r.storage.bytes)})` : 'pasta de arquivos não encontrada'}`);
    console.log(`  contagens: ${Object.entries(r.contagens).map(([k, v]) => `${k}=${v}`).join(', ')}`);
    if (r.removidos.length) console.log(`  removidos pela retenção (${env.BACKUP_MANTER}): ${r.removidos.join(', ')}`);
    return 0;
  }

  if (comando === 'listar') {
    const lista = listarBackups(path.resolve(opcao(args, '--destino') ?? env.BACKUP_DIR));
    if (!lista.length) console.log(`Nenhum backup em ${env.BACKUP_DIR}`);
    for (const b of lista) console.log(`${b.pasta}  ${b.criadoEm}  banco ${mb(b.banco.bytes)}  arquivos ${b.storage.arquivos}`);
    return 0;
  }

  if (comando === 'restaurar') {
    const origem = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--banco' && args[args.indexOf(a) - 1] !== '--storage');
    if (!origem) {
      console.error('Informe a pasta do backup. Ex.: npm run backup:restaurar -- backups/backup-2026-12-03_013000');
      return 2;
    }
    const r = await restaurarBackup({ origem, banco: opcao(args, '--banco'), storage: opcao(args, '--storage'), substituir: args.includes('--substituir') });
    console.log(`Banco restaurado:    ${r.banco}`);
    console.log(`Arquivos restaurados: ${r.storage ?? '(o backup não tinha pasta de arquivos)'} (${r.arquivosStorage})`);
    console.log(`Integridade do banco: ${r.integridade}`);
    console.log(`Contagens: ${Object.entries(r.contagens).map(([k, v]) => `${k}=${v}`).join(', ')}`);
    if (r.guardados.length) console.log(`Guardados (não apagados): ${r.guardados.join(', ')}`);
    if (!r.conferido) {
      console.error(`ATENÇÃO — diferenças encontradas:\n - ${r.diferencas.join('\n - ')}`);
      return 1;
    }
    console.log('Restauração CONFERIDA: integridade ok e contagens iguais às do backup.');
    return 0;
  }

  console.error(`Comando desconhecido: ${comando}. Use backup, listar ou restaurar.`);
  return 2;
}

principal()
  .then(async (codigo) => {
    await prisma.$disconnect();
    process.exit(codigo);
  })
  .catch(async (e) => {
    console.error(`Falhou: ${(e as Error).message}`);
    await prisma.$disconnect().catch(() => undefined);
    process.exit(1);
  });
