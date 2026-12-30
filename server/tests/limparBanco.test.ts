import { describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirPadroesIniciais } from '../src/modules/lotes/padroes.service';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { limparBanco } from './helpers';

/**
 * A limpeza do banco de teste desliga as chaves estrangeiras, e esse comando do SQLite vale para UMA conexão. O cliente do
 * sistema tem várias: com consultas de fundo do teste anterior ainda em curso (avisos, auditoria), parte dos DELETE caía em
 * outra conexão, com as chaves ligadas, e a bateria falhava de vez em quando com "FOREIGN KEY constraint failed" (visto em
 * `tiposPorMes`, em 29 e 30/12/2026, com o computador carregado).
 */
describe('limparBanco', () => {
  /** O catálogo de rotinas e os padrões de nome: o padrão aponta para a rotina, e o banco não deixa apagar a rotina antes dele. */
  const catalogo = async () => {
    await garantirCatalogoPadrao();
    await garantirPadroesIniciais();
    expect(await prisma.padraoNomeDocumento.count()).toBeGreaterThan(0);
  };

  it('limpa tudo mesmo com consultas do sistema acontecendo ao mesmo tempo', async () => {
    await limparBanco();
    for (let vez = 1; vez <= 8; vez++) {
      await catalogo();
      // Trabalho de fundo: consultas curtas, uma atrás da outra, enquanto a limpeza roda
      let parar = false;
      const fundo = (async () => {
        while (!parar) await prisma.$queryRawUnsafe('SELECT 1');
      })();
      try {
        await limparBanco();
      } finally {
        parar = true;
        await fundo;
      }
      expect([await prisma.tipoRotina.count(), await prisma.padraoNomeDocumento.count()], `${vez}ª vez`).toEqual([0, 0]);
    }
  });

  it('depois da limpeza, as chaves estrangeiras continuam valendo para o sistema, em todas as conexões', async () => {
    await limparBanco();
    await catalogo();
    // Várias consultas ao mesmo tempo, cada uma numa conexão
    const ligadas = await Promise.all(Array.from({ length: 8 }, async () => Number(Object.values((await prisma.$queryRawUnsafe<Record<string, unknown>[]>('PRAGMA foreign_keys'))[0])[0])));
    expect(ligadas).toEqual(Array(8).fill(1));
    await expect(prisma.tipoRotina.deleteMany()).rejects.toThrow();
    await limparBanco();
  });
});
