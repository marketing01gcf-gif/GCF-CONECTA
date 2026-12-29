import { beforeAll, describe, expect, it } from 'vitest';
import type { RespostaDistribuicao } from '../../shared/distribuicao';
import { compararEmpresas, compararGrupos } from '../../shared/ordem';
import { prisma } from '../src/lib/prisma';
import { hoje, somarDias, somarMeses } from '../src/lib/datas';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { type ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar } from './helpers';

/**
 * D550 — a ordem das empresas é sempre crescente pelo número, em ordem numérica (2 antes de 10, G2 antes de G10).
 * Os nomes vão ao contrário dos números, para a ordem por nome nunca passar por acaso.
 */
describe('Ordem das empresas pelo número (D550)', () => {
  const agora = hoje();
  const comp = somarMeses(agora.getUTCFullYear(), agora.getUTCMonth() + 1, 0);
  const competencia = `${comp.ano}-${String(comp.mes).padStart(2, '0')}`;
  const quem = {} as Record<'ADMIN' | 'SUPERVISOR' | 'GESTOR' | 'FISCAL', ClienteHttp>;
  const CRESCENTE = ['2', '3', '9', '10', '20', '100', null];

  const corpo = async (q: ClienteHttp, url: string) => (await q.get(`/api/interno/${url}`)).body;
  const numeros = (itens: { numero: string | null }[]) => itens.map((e) => e.numero);
  /** Uma vez cada empresa, na ordem em que aparece na lista de rotinas */
  const numerosDasRotinas = (itens: { empresa: { numero: string | null } }[]) => [...new Set(itens.map((l) => l.empresa.numero))];

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    for (const perfil of ['ADMIN', 'SUPERVISOR', 'GESTOR', 'FISCAL'] as const) await criarUsuario({ email: `${perfil.toLowerCase()}@gcf.test`, tipo: 'INTERNO', perfilInterno: perfil });
    const fiscal = await prisma.usuario.findUniqueOrThrow({ where: { email: 'fiscal@gcf.test' } });
    const grupo = async (numero: number, nome: string) => (await prisma.grupoEmpresarial.create({ data: { nome, numero } })).id;
    const g10 = await grupo(10, 'Grupo Abacate');
    const g2 = await grupo(2, 'Grupo Zimbro');
    // [número, nome, grupo, dias até o vencimento]: a mais urgente é a 100
    const empresas = [
      ['100', 'Amora Ltda', null, -5],
      ['20', 'Banana Ltda', g10, 1],
      ['10', 'Caju Ltda', g2, 2],
      ['9', 'Damasco Ltda', g2, 3],
      ['3', 'Embaúba Ltda', g10, 3],
      ['2', 'Figo Ltda', null, 3],
      [null, 'Abiu Ltda', null, 3],
    ] as const;
    for (const [numero, razaoSocial, grupoId] of empresas) {
      const e = await criarEmpresa({ razaoSocial, grupoId, responsavelFiscalId: fiscal.id });
      await prisma.empresa.update({ where: { id: e.id }, data: { numero } });
    }
    for (const perfil of ['ADMIN', 'SUPERVISOR', 'GESTOR', 'FISCAL'] as const) quem[perfil] = await logar(`${perfil.toLowerCase()}@gcf.test`);
    const das = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    await quem.ADMIN.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: das.id, regime: 'SIMPLES_NACIONAL' });
    expect((await quem.ADMIN.post('/api/interno/competencias/abrir', { competencia })).status).toBe(200);
    for (const [, razaoSocial, , dias] of empresas) {
      const data = somarDias(agora, dias);
      await prisma.rotinaCompetencia.updateMany({ where: { empresa: { razaoSocial } }, data: { status: 'EM_ANDAMENTO', prazoInterno: data, vencimentoFiscal: data } });
    }
  });

  it('compara como número, e quem não tem número fica no fim, pelo nome', () => {
    const e = (numero: string | null, razaoSocial = 'X') => ({ numero, razaoSocial });
    expect(numeros([e('10'), e('2'), e('12-B'), e('12-A'), e(null), e('1')].sort(compararEmpresas))).toEqual(['1', '2', '10', '12-A', '12-B', null]);
    expect([e(null, 'Zeta'), e(null, 'Ótica')].sort(compararEmpresas).map((x) => x.razaoSocial)).toEqual(['Ótica', 'Zeta']);
    const g = (numero: number | null, nome = 'X') => ({ numero, nome });
    expect([g(null, 'B'), g(10), g(null, 'A'), g(2)].sort(compararGrupos).map((x) => x.numero ?? x.nome)).toEqual([2, 10, 'A', 'B']);
  });

  it('Distribuição: os grupos e as empresas chegam na ordem do número', async () => {
    const d = (await corpo(quem.SUPERVISOR, 'carteira/distribuicao')) as RespostaDistribuicao;
    expect(d.grupos.map((g) => g.numero)).toEqual([2, 10]);
    expect(numeros(d.empresas)).toEqual(CRESCENTE);
  });

  it('Empresas: agrupada, G2 antes de G10 e as sem grupo no fim, cada parte pelo número; a página segue a mesma ordem', async () => {
    const l = await corpo(quem.GESTOR, 'empresas?agrupar=true');
    expect(l.grupos.map((g: { numero: number | null }) => g.numero)).toEqual([2, 10, null]);
    expect(numeros(l.itens)).toEqual(['9', '10', '3', '20', '2', '100', null]);
    expect(numeros((await corpo(quem.GESTOR, 'empresas?agrupar=true&porPagina=2&pagina=2')).itens)).toEqual(['3', '20']);
  });

  it('Empresas sem agrupar e os seletores que buscam nela: pelo número', async () => {
    expect(numeros((await corpo(quem.ADMIN, 'empresas')).itens)).toEqual(CRESCENTE);
    expect(numeros((await corpo(quem.ADMIN, 'empresas?busca=ltda&porPagina=3')).itens)).toEqual(['2', '3', '9']);
    expect(numeros((await corpo(quem.ADMIN, 'empresas/sugestoes?busca=ltda')).empresas)).toEqual(CRESCENTE);
  });

  it('Grupos (filtro, cadastro e lista) e as empresas na ficha do grupo: pelo número', async () => {
    const grupos = (await corpo(quem.ADMIN, 'grupos')) as { id: string; numero: number | null }[];
    expect(grupos.map((g) => g.numero)).toEqual([2, 10]);
    expect(numeros((await corpo(quem.ADMIN, `grupos/${grupos[0].id}`)).empresas)).toEqual(['9', '10']);
  });

  it('Painel e Minhas atividades: pelo número, com e sem agrupar; a data igual desempata pelo número', async () => {
    for (const perfil of ['ADMIN', 'SUPERVISOR', 'GESTOR'] as const) {
      expect(numerosDasRotinas((await corpo(quem[perfil], `painel?competencia=${competencia}&ordenar=numero&agrupar=true`)).itens), perfil).toEqual(CRESCENTE);
    }
    expect(numerosDasRotinas((await corpo(quem.ADMIN, `painel?competencia=${competencia}&ordenar=numero`)).itens)).toEqual(CRESCENTE);
    expect(numerosDasRotinas((await corpo(quem.ADMIN, `painel?competencia=${competencia}&ordenar=numero&porPagina=2&pagina=2`)).itens)).toEqual(['9', '10']);
    for (const ordem of ['urgencia', 'prazo', 'vencimento']) {
      for (const agrupar of ['true', '']) expect(numerosDasRotinas((await corpo(quem.ADMIN, `painel?competencia=${competencia}&ordenar=${ordem}&agrupar=${agrupar}`)).itens), `${ordem} ${agrupar}`).toEqual(['100', '20', '10', '2', '3', '9', null]);
    }
  });

  it('Gestão: a lista de vencimentos segue o número; a do Fiscal, na carteira dele, continua pela urgência', async () => {
    expect(numerosDasRotinas((await corpo(quem.GESTOR, 'vencimentos')).itens)).toEqual(CRESCENTE);
    expect(numerosDasRotinas((await corpo(quem.FISCAL, 'vencimentos')).itens)[0]).toBe('100');
  });
});
