import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { dataDia, hoje, somarDias } from '../src/lib/datas';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { situacaoCompetencia } from '../../shared/competencia';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar } from './helpers';

/** D315 — aberta, em andamento, atrasada ou fechada, calculada pelas rotinas da competência. */
describe('D315 — situação da competência', () => {
  it('a regra: toda concluída = fechada; algo fora do prazo = atrasada; algo começado = em andamento; senão, aberta', () => {
    const s = (total: number, concluidas: number, atrasadas: number, iniciadas: number) => situacaoCompetencia({ total, concluidas, atrasadas, iniciadas });
    expect(s(0, 0, 0, 0)).toBe('ABERTA');
    expect(s(5, 0, 0, 0)).toBe('ABERTA');
    expect(s(5, 0, 0, 1)).toBe('EM_ANDAMENTO');
    expect(s(5, 2, 0, 0)).toBe('EM_ANDAMENTO');
    expect(s(5, 4, 1, 0)).toBe('ATRASADA');
    expect(s(5, 5, 0, 0)).toBe('FECHADA');
  });

  describe('na API', () => {
    let gestor: ClienteHttp;
    let ana: ClienteHttp;
    let bruno: ClienteHttp;
    const situacoes = async (quem: ClienteHttp) => Object.fromEntries((await quem.get('/api/interno/competencias')).body.map((c: { rotulo: string; situacao: string }) => [c.rotulo, c.situacao])) as Record<string, string>;

    beforeAll(async () => {
      await limparBanco();
      await garantirCatalogoPadrao();
      await criarUsuario({ email: 'gestor@gcf.test', tipo: 'INTERNO', perfilInterno: 'GESTOR' });
      const uAna = await criarUsuario({ email: 'ana@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
      const uBruno = await criarUsuario({ email: 'bruno@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
      const daAna = await criarEmpresa({ razaoSocial: 'Da Ana Ltda', responsavelFiscalId: uAna.id });
      const doBruno = await criarEmpresa({ razaoSocial: 'Do Bruno Ltda', responsavelFiscalId: uBruno.id });
      const das = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
      const criar = async (mes: number, rotinas: { empresaId: string; status: string; prazo: Date }[]) => {
        const c = await prisma.competencia.create({ data: { ano: 2026, mes } });
        for (const r of rotinas) {
          const re =
            (await prisma.rotinaEmpresa.findFirst({ where: { empresaId: r.empresaId, tipoRotinaId: das.id } })) ??
            (await prisma.rotinaEmpresa.create({ data: { empresaId: r.empresaId, tipoRotinaId: das.id } }));
          await prisma.rotinaCompetencia.create({ data: { competenciaId: c.id, empresaId: r.empresaId, tipoRotinaId: das.id, rotinaEmpresaId: re.id, status: r.status, prazoInterno: r.prazo, vencimentoFiscal: r.prazo } });
        }
      };
      const [passado, futuro] = [somarDias(hoje(), -5), somarDias(hoje(), 20)];
      await criar(8, [{ empresaId: daAna.id, status: 'RECEBIMENTO_CONFIRMADO', prazo: dataDia(2026, 9, 10) }, { empresaId: doBruno.id, status: 'DISPONIVEL', prazo: dataDia(2026, 9, 10) }]);
      // Atrasada só por causa da empresa do Bruno
      await criar(9, [{ empresaId: daAna.id, status: 'EM_ANDAMENTO', prazo: futuro }, { empresaId: doBruno.id, status: 'EM_ANDAMENTO', prazo: passado }]);
      await criar(10, [{ empresaId: daAna.id, status: 'AGUARDANDO_CLIENTE', prazo: futuro }, { empresaId: doBruno.id, status: 'PROGRAMADO', prazo: futuro }]);
      gestor = await logar('gestor@gcf.test');
      ana = await logar('ana@gcf.test');
      bruno = await logar('bruno@gcf.test');
    });

    it('o Gestor vê a situação do escritório todo', async () => {
      expect(await situacoes(gestor)).toEqual({ '08/2026': 'FECHADA', '09/2026': 'ATRASADA', '10/2026': 'ABERTA' });
    });

    it('o Fiscal vê a situação só da própria carteira: o atraso do colega não aparece para ele', async () => {
      expect((await situacoes(ana))['09/2026']).toBe('EM_ANDAMENTO');
      expect((await situacoes(bruno))['09/2026']).toBe('ATRASADA');
    });
  });
});
