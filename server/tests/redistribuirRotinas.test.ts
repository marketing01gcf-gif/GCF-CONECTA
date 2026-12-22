import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar } from './helpers';

/**
 * D606 — passar a empresa para outro fiscal leva junto as rotinas não terminadas que estavam com o anterior.
 * A delegada de propósito (responsável próprio no cadastro, D64) e a terminada (recebimento confirmado) ficam como estão. Dados sintéticos.
 */
describe('D606 — redistribuir a carteira leva as rotinas abertas', () => {
  const ids: Record<string, string> = {};
  let admin: ClienteHttp;
  const responsavel = async (id: string) => (await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id } })).responsavelId;

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    for (const nome of ['ana', 'bruno', 'caio']) ids[nome] = (await criarUsuario({ email: `${nome}@gcf.test`, nome, tipo: 'INTERNO', perfilInterno: 'FISCAL' })).id;
    const alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa', responsavelFiscalId: ids.ana });
    ids.alfa = alfa.id;
    admin = await logar('admin@gcf.test');
    const tipo = async (codigo: string) => (await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo } })).id;
    expect((await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: await tipo('SIMPLES_DAS'), empresaIds: [alfa.id] })).status).toBe(200);
    // Delegada de propósito ao Caio no cadastro
    expect((await admin.post(`/api/interno/empresas/${alfa.id}/rotinas`, { tipoRotinaId: await tipo('PARCELAMENTO'), responsavelId: ids.caio })).status).toBe(201);
    for (const competencia of ['2026-10', '2026-11']) expect((await admin.post('/api/interno/competencias/abrir', { competencia })).status).toBe(200);
    const rotina = async (mes: number, codigo: string) => (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: alfa.id, competencia: { mes }, tipoRotina: { codigo } } })).id;
    ids.dasOut = await rotina(10, 'SIMPLES_DAS');
    ids.dasNov = await rotina(11, 'SIMPLES_DAS');
    ids.parcNov = await rotina(11, 'PARCELAMENTO');
    await prisma.rotinaCompetencia.update({ where: { id: ids.dasOut }, data: { status: 'RECEBIMENTO_CONFIRMADO' } });
  });

  it('a aberta vai para o novo fiscal; a terminada e a delegada não mudam', async () => {
    expect([await responsavel(ids.dasNov), await responsavel(ids.parcNov)]).toEqual([ids.ana, ids.caio]);
    const r = await admin.post('/api/interno/carteira/redistribuir', { empresaIds: [ids.alfa], responsavelId: ids.bruno });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(await responsavel(ids.dasNov)).toBe(ids.bruno);
    expect(await responsavel(ids.dasOut)).toBe(ids.ana); // terminada: o histórico continua de quem fez
    expect(await responsavel(ids.parcNov)).toBe(ids.caio);
    // A Ana não vê mais a empresa no mês aberto
    const ana = await logar('ana@gcf.test');
    expect((await ana.get('/api/interno/checklist-empresas?competencia=2026-11')).body.itens).toHaveLength(0);
  });

  it('o mesmo vale pela ficha da empresa', async () => {
    const r = await admin.patch(`/api/interno/empresas/${ids.alfa}`, { responsavelFiscalId: ids.ana });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(await responsavel(ids.dasNov)).toBe(ids.ana);
    expect(await responsavel(ids.parcNov)).toBe(ids.caio);
  });
});
