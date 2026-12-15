import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { hoje, somarDias } from '../src/lib/datas';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar } from './helpers';

/**
 * D317 — filtro "Responsável" (Gestor e Administrador): cada rotina conta para uma pessoa só — quem responde por ela ou,
 * sem responsável próprio, quem responde pela empresa. A regra é a mesma em todas as telas.
 *
 * Cenário: "Da Ana" (DAS sem responsável próprio → Ana), "Do Bruno" (DAS sem responsável → Bruno; Parcelamento da Ana),
 * "De Ninguém" (empresa e rotina sem responsável).
 */
describe('D317 — filtro por responsável', () => {
  let admin: ClienteHttp;
  let gestor: ClienteHttp;
  let ana: ClienteHttp;
  const ids: Record<string, string> = {};
  const dia = (n: number) => somarDias(hoje(), n).toISOString().slice(0, 10);
  const total = async (url: string, quem = gestor) => {
    const r = await quem.get(url);
    expect(r.status, `${url} ${JSON.stringify(r.body).slice(0, 200)}`).toBe(200);
    return r.body;
  };

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', nome: 'Administrador', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    await criarUsuario({ email: 'gestor@gcf.test', nome: 'Gestora', tipo: 'INTERNO', perfilInterno: 'GESTOR' });
    const uAna = await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana Fiscal', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    const uBruno = await criarUsuario({ email: 'bruno@gcf.test', nome: 'Bruno Fiscal', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    const uCaio = await criarUsuario({ email: 'caio@gcf.test', nome: 'Caio Sem Empresa', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    Object.assign(ids, { ana: uAna.id, bruno: uBruno.id, caio: uCaio.id });
    const daAna = await criarEmpresa({ razaoSocial: 'Da Ana Ltda', responsavelFiscalId: uAna.id });
    const doBruno = await criarEmpresa({ razaoSocial: 'Do Bruno Ltda', responsavelFiscalId: uBruno.id });
    const deNinguem = await criarEmpresa({ razaoSocial: 'De Ninguém Ltda' });
    await criarEmpresa({ razaoSocial: 'Inativa da Ana Ltda', responsavelFiscalId: uAna.id, ativa: false });
    const das = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    const parc = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'PARCELAMENTO' } });
    const comp = await prisma.competencia.create({ data: { ano: 2026, mes: 11 } });
    const ontem = somarDias(hoje(), -1);
    const rotina = async (chave: string, empresaId: string, tipoRotinaId: string, responsavelId: string | null) => {
      const re = await prisma.rotinaEmpresa.create({ data: { empresaId, tipoRotinaId, responsavelId } });
      const r = await prisma.rotinaCompetencia.create({ data: { competenciaId: comp.id, empresaId, tipoRotinaId, rotinaEmpresaId: re.id, responsavelId, status: 'EM_ANDAMENTO', prazoInterno: ontem, vencimentoFiscal: ontem } });
      await prisma.divergencia.create({ data: { rotinaCompetenciaId: r.id, empresaId, competenciaId: comp.id, tipo: 'ENTREGA_ATRASADA', gravidade: 'CRITICA', mensagem: `Divergência ${chave}` } });
      await prisma.itemConferencia.create({ data: { origem: 'DEMANDA', motivo: 'NAO_IDENTIFICADO', titulo: `Item ${chave}`, mensagem: 'Teste', empresaId, rotinaCompetenciaId: r.id } });
      ids[chave] = r.id;
    };
    await rotina('rAna', daAna.id, das.id, null);
    await rotina('rBruno', doBruno.id, das.id, null);
    await rotina('rAnaNoBruno', doBruno.id, parc.id, uAna.id);
    await rotina('rNinguem', deNinguem.id, das.id, null);
    admin = await logar('admin@gcf.test');
    gestor = await logar('gestor@gcf.test');
    ana = await logar('ana@gcf.test');
  });

  it('a contagem de empresas por responsável: fiscais ativos (mesmo com zero) e "sem responsável"; segue a Situação', async () => {
    const ativas = await total('/api/interno/empresas/responsaveis?ativa=true');
    expect(ativas).toEqual({ responsaveis: [{ id: ids.ana, nome: 'Ana Fiscal', empresas: 1 }, { id: ids.bruno, nome: 'Bruno Fiscal', empresas: 1 }, { id: ids.caio, nome: 'Caio Sem Empresa', empresas: 0 }], semResponsavel: 1 });
    expect((await total('/api/interno/empresas/responsaveis')).responsaveis[0].empresas).toBe(2);
    // O número do filtro é o da lista que ele abre
    for (const r of ativas.responsaveis) expect((await total(`/api/interno/empresas?ativa=true&responsavelId=${r.id}`)).total, r.nome).toBe(r.empresas);
    expect((await total('/api/interno/empresas?ativa=true&responsavelId=sem')).itens.map((e: { razaoSocial: string }) => e.razaoSocial)).toEqual(['De Ninguém Ltda']);
  });

  it('Painel, vencimentos, divergências, conferência, calendário e indicadores usam a mesma regra, e os números somam sem repetir', async () => {
    const esperado: Record<string, string[]> = { [ids.ana]: [ids.rAna, ids.rAnaNoBruno].sort(), [ids.bruno]: [ids.rBruno] };
    for (const [quem, rotinas] of Object.entries(esperado)) {
      const painel = await total(`/api/interno/painel?competencia=2026-11&responsavelId=${quem}`);
      expect(painel.itens.map((i: { id: string }) => i.id).sort()).toEqual(rotinas);
      expect((await total(`/api/interno/vencimentos?escopo=escritorio&responsavelId=${quem}`)).contadores.ATRASADAS).toBe(rotinas.length);
      // D319 — as listas da operação são do Administrador (e do Fiscal, na carteira dele)
      expect((await total(`/api/interno/divergencias?responsavelId=${quem}`, admin)).total).toBe(rotinas.length);
      expect((await total(`/api/interno/conferencia?responsavelId=${quem}`, admin)).total).toBe(rotinas.length);
      const eventos = await total(`/api/interno/calendario?de=${dia(-30)}&ate=${dia(30)}&responsavelId=${quem}`);
      expect([...new Set(eventos.map((e: { rotinaId: string }) => e.rotinaId))].sort()).toEqual(rotinas);
      const ind = await total(`/api/interno/indicadores?competencia=2026-11&responsavelId=${quem}`);
      expect(ind.atual.rotinas).toBe(rotinas.length);
      const gestao = await total(`/api/interno/visao-geral?competencia=2026-11&responsavelId=${quem}`);
      expect(gestao.operacao.cartoes.divergencias.CRITICA).toBe(rotinas.length);
    }
    // Ana (2) + Bruno (1) + sem responsável (1) = as 4 do escritório
    expect((await total('/api/interno/painel?competencia=2026-11')).total).toBe(4);
    const porResp = (await total('/api/interno/indicadores?competencia=2026-11')).porResponsavel as { total: number }[];
    expect(porResp.reduce((s, r) => s + r.total, 0)).toBe(4);
  });

  it('o Fiscal não usa o filtro: 403 na contagem e, nas listas, continua só com a carteira dele', async () => {
    expect((await ana.get('/api/interno/empresas/responsaveis')).status).toBe(403);
    for (const url of [
      `/api/interno/vencimentos?escopo=escritorio&responsavelId=${ids.bruno}`,
      `/api/interno/visao-geral?competencia=2026-11&responsavelId=${ids.bruno}`,
      `/api/interno/conferencia?responsavelId=${ids.bruno}`,
      `/api/interno/guias-importadas?responsavelId=${ids.bruno}`,
      `/api/interno/painel?competencia=2026-11&responsavelId=${ids.bruno}`,
      `/api/interno/empresas?responsavelId=${ids.bruno}`,
    ]) {
      const texto = JSON.stringify(await total(url, ana));
      expect(texto, url).not.toContain(ids.rBruno);
      expect(texto, url).not.toContain('Item rBruno');
    }
    expect((await total(`/api/interno/guias-importadas/contagem?responsavelId=${ids.bruno}`, ana)).total).toBe(0);
  });
});
