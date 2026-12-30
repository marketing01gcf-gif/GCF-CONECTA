import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar } from './helpers';

/**
 * D562 — filtro "Tem parcelamento" da lista de empresas (pedido do T.I. de 30/12/2026).
 * "Tem" é ter uma rotina de parcelamento ativa, de qualquer modalidade; a rotina desativada não conta.
 */
describe('D562 — filtro "Tem parcelamento" na lista de empresas', () => {
  let admin: ClienteHttp;
  let ana: ClienteHttp;

  const nomes = async (cliente: ClienteHttp, filtro: string) => {
    const r = await cliente.get(`/api/interno/empresas?porPagina=50${filtro}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return { total: r.body.total as number, nomes: (r.body.itens as { razaoSocial: string }[]).map((e) => e.razaoSocial).sort(), grupos: r.body.grupos as { nome: string; total: number }[] | undefined };
  };

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    const fiscalAna = await criarUsuario({ email: 'ana@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    const fiscalBruno = await criarUsuario({ email: 'bruno@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    const grupo = await prisma.grupoEmpresarial.create({ data: { nome: 'Grupo Sintético' } });
    const tipo = async (codigo: string) => (await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo } })).id;
    const parcelamento = await tipo('PARCELAMENTO');
    const das = await tipo('SIMPLES_DAS');
    const rotina = (empresaId: string, tipoRotinaId: string, extra: { ativa?: boolean; modalidade?: string } = {}) =>
      prisma.rotinaEmpresa.create({ data: { empresaId, tipoRotinaId, ativa: extra.ativa ?? true, modalidade: extra.modalidade ?? null } });

    // Com parcelamento ativo (duas modalidades: a empresa aparece uma vez só)
    const com = await criarEmpresa({ razaoSocial: 'Com Parcelamento Ltda', responsavelFiscalId: fiscalAna.id, grupoId: grupo.id });
    await rotina(com.id, das);
    await rotina(com.id, parcelamento, { modalidade: 'PGFN' });
    await rotina(com.id, parcelamento, { modalidade: 'SEFAZ' });
    // Parcelamento que já foi desativado: conta como "não tem"
    const encerrado = await criarEmpresa({ razaoSocial: 'Parcelamento Encerrado Ltda', responsavelFiscalId: fiscalAna.id });
    await rotina(encerrado.id, das);
    await rotina(encerrado.id, parcelamento, { ativa: false, modalidade: 'RELP' });
    // Só o DAS
    const sem = await criarEmpresa({ razaoSocial: 'Sem Parcelamento Ltda', responsavelFiscalId: fiscalAna.id, regime: 'LUCRO_PRESUMIDO' });
    await rotina(sem.id, das);
    // Sem rotina nenhuma
    await criarEmpresa({ razaoSocial: 'Sem Rotina Ltda', responsavelFiscalId: fiscalBruno.id });
    // Com parcelamento, na carteira de outro fiscal
    const doBruno = await criarEmpresa({ razaoSocial: 'Parcelamento Do Bruno Ltda', responsavelFiscalId: fiscalBruno.id, regime: 'LUCRO_PRESUMIDO' });
    await rotina(doBruno.id, parcelamento, { modalidade: 'ISS' });

    admin = await logar('admin@gcf.test');
    ana = await logar('ana@gcf.test');
  });

  it('sim: só as empresas com rotina de parcelamento ativa', async () => {
    const r = await nomes(admin, '&temParcelamento=sim');
    expect(r.nomes).toEqual(['Com Parcelamento Ltda', 'Parcelamento Do Bruno Ltda']);
    expect(r.total).toBe(2);
  });

  it('não: as demais, inclusive a que teve o parcelamento desativado e a que não tem rotina', async () => {
    const r = await nomes(admin, '&temParcelamento=nao');
    expect(r.nomes).toEqual(['Parcelamento Encerrado Ltda', 'Sem Parcelamento Ltda', 'Sem Rotina Ltda']);
    expect(r.total).toBe(3);
  });

  it('sem o filtro, todas; "sim" e "não" somados dão o total; valor estranho é recusado', async () => {
    expect((await nomes(admin, '')).total).toBe(5);
    expect((await admin.get('/api/interno/empresas?temParcelamento=talvez')).status).toBe(400);
  });

  it('vale junto com os outros filtros e com "Agrupar por grupo"', async () => {
    expect((await nomes(admin, '&temParcelamento=sim&regime=LUCRO_PRESUMIDO')).nomes).toEqual(['Parcelamento Do Bruno Ltda']);
    expect((await nomes(admin, '&temParcelamento=nao&regime=LUCRO_PRESUMIDO')).nomes).toEqual(['Sem Parcelamento Ltda']);
    expect((await nomes(admin, '&temParcelamento=sim&busca=bruno')).nomes).toEqual(['Parcelamento Do Bruno Ltda']);
    const agrupada = await nomes(admin, '&temParcelamento=sim&agrupar=true');
    expect(agrupada.nomes).toEqual(['Com Parcelamento Ltda', 'Parcelamento Do Bruno Ltda']);
    // O total de cada grupo segue o filtro
    expect(agrupada.grupos?.map((g) => [g.nome, g.total])).toEqual([
      ['Grupo Sintético', 1],
      ['Sem grupo', 1],
    ]);
  });

  it('o Fiscal continua só na própria carteira: o parcelamento de outra carteira não aparece', async () => {
    expect((await nomes(ana, '&temParcelamento=sim')).nomes).toEqual(['Com Parcelamento Ltda']);
    expect((await nomes(ana, '&temParcelamento=nao')).nomes).toEqual(['Parcelamento Encerrado Ltda', 'Sem Parcelamento Ltda']);
  });
});
