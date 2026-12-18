import fs from 'node:fs';
import path from 'node:path';

/**
 * Dados FORA da pasta da aplicação (D215).
 *
 * Ao subir um ZIP novo, a pasta da aplicação pode ser apagada e substituída. Por isso, em produção, o banco
 * (DATABASE_URL), os arquivos enviados (STORAGE_DIR) e os backups (BACKUP_DIR) precisam de caminhos ABSOLUTOS fora
 * dela — senão o servidor não inicia. Este módulo não lê o .env sozinho (é usado também por `npm run verificar-producao`).
 */

export interface PastasConfiguradas {
  DATABASE_URL: string;
  STORAGE_DIR: string;
  BACKUP_DIR: string;
}

export interface ProblemaPasta {
  variavel: keyof PastasConfiguradas;
  mensagem: string;
}

/** Caminho do arquivo SQLite de um DATABASE_URL "file:..." (null para outros bancos, ex.: PostgreSQL). */
export function arquivoDoBanco(url: string): string | null {
  const t = url.trim().replace(/^["']|["']$/g, '');
  if (!t.startsWith('file:')) return null;
  let p = t.slice('file:'.length).split('?')[0];
  if (p.startsWith('//')) p = p.slice(2); // file:///home/... → /home/...
  if (/^\/[A-Za-z]:[\\/]/.test(p)) p = p.slice(1); // file:///C:/... → C:/...
  return p;
}

export const dentroDe = (filho: string, pai: string) => {
  const rel = path.relative(path.resolve(pai), path.resolve(filho));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};

/** Pasta da aplicação: a do package.json do script em execução (dist/server/index.js → raiz) e a pasta atual. */
export function pastasDaAplicacao(script = process.argv[1], cwd = process.cwd()): string[] {
  const pastas = new Set<string>([path.resolve(cwd)]);
  if (script) {
    let d = path.dirname(path.resolve(script));
    for (let i = 0; i < 8; i++) {
      if (fs.existsSync(path.join(d, 'package.json'))) {
        pastas.add(d);
        break;
      }
      const acima = path.dirname(d);
      if (acima === d) break;
      d = acima;
    }
  }
  return [...pastas];
}

const EXEMPLO: Record<keyof PastasConfiguradas, string> = {
  DATABASE_URL: 'DATABASE_URL="file:/home/<usuario>/dados-conecta/portal.db"',
  STORAGE_DIR: 'STORAGE_DIR=/home/<usuario>/dados-conecta/arquivos',
  BACKUP_DIR: 'BACKUP_DIR=/home/<usuario>/dados-conecta/backups',
};

/** Lista os problemas (vazia = tudo certo). Bancos que não são arquivo (PostgreSQL/MySQL) não entram na checagem. */
export function problemasPastasDeDados(c: PastasConfiguradas, aplicacao: string[]): ProblemaPasta[] {
  const problemas: ProblemaPasta[] = [];
  const itens: [keyof PastasConfiguradas, string | null][] = [
    ['DATABASE_URL', arquivoDoBanco(c.DATABASE_URL)],
    ['STORAGE_DIR', c.STORAGE_DIR],
    ['BACKUP_DIR', c.BACKUP_DIR],
  ];
  for (const [variavel, valor] of itens) {
    if (valor === null) continue;
    if (!valor.trim()) {
      problemas.push({ variavel, mensagem: `${variavel} não está definida. Use um caminho absoluto fora da pasta da aplicação (ex.: ${EXEMPLO[variavel]}).` });
      continue;
    }
    if (!path.isAbsolute(valor)) {
      problemas.push({ variavel, mensagem: `${variavel} usa um caminho relativo ("${valor}"). Use um caminho absoluto fora da pasta da aplicação (ex.: ${EXEMPLO[variavel]}).` });
      continue;
    }
    const pasta = aplicacao.find((a) => dentroDe(valor, a));
    if (pasta) {
      problemas.push({ variavel, mensagem: `${variavel} ("${valor}") fica dentro da pasta da aplicação (${pasta}), que pode ser substituída ao subir um ZIP novo. Use uma pasta fora dela (ex.: ${EXEMPLO[variavel]}).` });
    }
  }
  return problemas;
}

/** Texto que o servidor mostra ao se recusar a iniciar. */
export function mensagemRecusaInicio(problemas: ProblemaPasta[]): string {
  return [
    '[portal] O servidor NÃO foi iniciado.',
    'Em produção, o banco de dados, os arquivos enviados e os backups precisam ficar em caminhos ABSOLUTOS fora da pasta da aplicação',
    '(ao subir um ZIP novo, essa pasta pode ser substituída e os dados seriam perdidos). Corrija no .env ou nas variáveis do painel:',
    ...problemas.map((p) => ` - ${p.mensagem}`),
    'Depois, confira tudo com: npm run verificar-producao',
  ].join('\n');
}
