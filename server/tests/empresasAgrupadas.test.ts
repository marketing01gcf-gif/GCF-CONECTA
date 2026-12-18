import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar } from './helpers';

type Lista = {
  itens: { id: string; razaoSocial: string; grupoId: string | null; inscricaoEstadual: string | null; inscricaoMunicipal: string | null }[];
  total: number;
  grupos?: { id: string | null; nome: string; total: number }[];
};

describe('Empresas — "Agrupar por grupo" (ajustes do supervisor, item 1)', () => {
  let gestor: ClienteHttp;
  let fiscal: ClienteHttp;
  let ids: Record<string, string>;
  let grupos: Record<string, string>;

  beforeAll(async () => {
    await limparBanco();
    await criarUsuario({ email: 'gestor@t.local', tipo: 'INTERNO', perfilInterno: 'GESTOR' });
    const ana = await criarUsuario({ email: 'ana@t.local', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    const bruno = await criarUsuario({ email: 'bruno@t.local', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    const zeta = await prisma.grupoEmpresarial.create({ data: { nome: 'Zeta Holding' } });
    const acai = await prisma.grupoEmpresarial.create({ data: { nome: 'Açaí Participações' } });
    grupos = { zeta: zeta.id, acai: acai.id };
    ids = {};
    const criar = async (nome: string, grupoId: string | null, responsavelFiscalId: string) => {
      const e = await criarEmpresa({ razaoSocial: nome, grupoId, responsavelFiscalId });
      ids[nome] = e.id;
    };
    await criar('Bravo Ltda', zeta.id, ana.id);
    await criar('Alfa Ltda', zeta.id, bruno.id);
    await criar('Charlie Ltda', acai.id, ana.id);
    await criar('Avulsa Um Ltda', null, ana.id);
    await criar('Avulsa Dois Ltda', null, bruno.id);
    await prisma.empresa.update({ where: { id: ids['Bravo Ltda'] }, data: { inscricaoEstadual: '123456789', inscricaoMunicipal: null } });
    gestor = await logar('gestor@t.local');
    fiscal = await logar('ana@t.local');
  });

  it('grupos sem número em ordem alfabética (acento não atrapalha), empresas por razão social dentro do grupo e "Sem grupo" por último', async () => {
    const r = await gestor.get('/api/interno/empresas?agrupar=true&porPagina=25');
    expect(r.status).toBe(200);
    const l = r.body as Lista;
    expect(l.itens.map((e) => e.razaoSocial)).toEqual(['Charlie Ltda', 'Alfa Ltda', 'Bravo Ltda', 'Avulsa Dois Ltda', 'Avulsa Um Ltda']);
    expect(l.grupos).toEqual([
      { id: grupos.acai, nome: 'Açaí Participações', numero: null, total: 1 },
      { id: grupos.zeta, nome: 'Zeta Holding', numero: null, total: 2 },
      { id: null, nome: 'Sem grupo', numero: null, total: 2 },
    ]);
    expect(l.total).toBe(5);
    // IE e IM vêm na lista (null quando não informadas; a tela mostra "—")
    const bravo = l.itens.find((e) => e.razaoSocial === 'Bravo Ltda')!;
    expect(bravo.inscricaoEstadual).toBe('123456789');
    expect(bravo.inscricaoMunicipal).toBeNull();
  });

  it('paginação: o grupo que continua na página seguinte mantém o total do grupo inteiro', async () => {
    const p1 = (await gestor.get('/api/interno/empresas?agrupar=true&porPagina=2&pagina=1')).body as Lista;
    const p2 = (await gestor.get('/api/interno/empresas?agrupar=true&porPagina=2&pagina=2')).body as Lista;
    expect(p1.itens.map((e) => e.razaoSocial)).toEqual(['Charlie Ltda', 'Alfa Ltda']);
    expect(p2.itens.map((e) => e.razaoSocial)).toEqual(['Bravo Ltda', 'Avulsa Dois Ltda']);
    expect(p2.grupos).toEqual([
      { id: grupos.zeta, nome: 'Zeta Holding', numero: null, total: 2 },
      { id: null, nome: 'Sem grupo', numero: null, total: 2 },
    ]);
    expect(p2.total).toBe(5);
  });

  it('busca e filtros continuam valendo (e os totais dos grupos seguem o filtro)', async () => {
    const busca = (await gestor.get('/api/interno/empresas?agrupar=true&busca=Avulsa')).body as Lista;
    expect(busca.itens.map((e) => e.razaoSocial)).toEqual(['Avulsa Dois Ltda', 'Avulsa Um Ltda']);
    expect(busca.grupos).toEqual([{ id: null, nome: 'Sem grupo', numero: null, total: 2 }]);
    const doGrupo = (await gestor.get(`/api/interno/empresas?agrupar=true&grupoId=${grupos.zeta}`)).body as Lista;
    expect(doGrupo.itens.map((e) => e.razaoSocial)).toEqual(['Alfa Ltda', 'Bravo Ltda']);
  });

  it('o Fiscal agrupa só a própria carteira (o agrupamento não amplia o que ele vê)', async () => {
    const l = (await fiscal.get('/api/interno/empresas?agrupar=true&minhaCarteira=true')).body as Lista;
    expect(l.itens.map((e) => e.razaoSocial)).toEqual(['Charlie Ltda', 'Bravo Ltda', 'Avulsa Um Ltda']);
    expect(l.grupos?.find((g) => g.id === grupos.zeta)?.total).toBe(1);
  });

  it('sem agrupar: ordem por razão social e sem "grupos" na resposta (como antes)', async () => {
    const l = (await gestor.get('/api/interno/empresas')).body as Lista;
    expect(l.itens.map((e) => e.razaoSocial)).toEqual(['Alfa Ltda', 'Avulsa Dois Ltda', 'Avulsa Um Ltda', 'Bravo Ltda', 'Charlie Ltda']);
    expect(l.grupos).toBeUndefined();
  });
});
