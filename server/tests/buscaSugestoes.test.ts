import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { montarBusca } from '../src/modules/empresas/empresas.service';
import { formatarCnpj } from '../../shared/cnpj';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

type Sugestoes = { empresas: { id: string; razaoSocial: string; numero: string | null }[]; grupos: { id: string; numero: number | null; nome: string; empresas: number }[] };

/**
 * D313 — busca com sugestões. O ponto mais importante é o isolamento: a sugestão nunca mostra mais do que a lista
 * mostraria (o Fiscal só a carteira dele) e o cliente não chega à rota da equipe.
 */
describe('D313 — sugestões da busca de empresas', () => {
  let gestor: ClienteHttp;
  let ana: ClienteHttp;
  let cliente: ClienteHttp;
  const ids: Record<string, string> = {};
  const cnpjs: Record<string, string> = {};
  const sugerir = async (quem: ClienteHttp, busca: string) => {
    const r = await quem.get(`/api/interno/empresas/sugestoes?busca=${encodeURIComponent(busca)}`);
    expect(r.status, busca).toBe(200);
    return r.body as Sugestoes;
  };

  beforeAll(async () => {
    await limparBanco();
    await criarUsuario({ email: 'gestor@gcf.test', tipo: 'INTERNO', perfilInterno: 'GESTOR' });
    const uAna = await criarUsuario({ email: 'ana@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    const uBruno = await criarUsuario({ email: 'bruno@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    const uCliente = await criarUsuario({ email: 'cliente@x.test' });
    const g54 = await prisma.grupoEmpresarial.create({ data: { nome: 'Grupo Horizonte', numero: 54 } });
    const g7 = await prisma.grupoEmpresarial.create({ data: { nome: 'Grupo Só do Bruno', numero: 7 } });
    const semNumero = await prisma.grupoEmpresarial.create({ data: { nome: 'Família Andrade' } });
    Object.assign(ids, { g54: g54.id, g7: g7.id, semNumero: semNumero.id });
    const criar = async (chave: string, razaoSocial: string, grupoId: string | null, responsavelFiscalId: string, numero: string | null = null, ativa = true) => {
      const e = await criarEmpresa({ razaoSocial, grupoId, responsavelFiscalId, ativa });
      await prisma.empresa.update({ where: { id: e.id }, data: { numero, busca: montarBusca({ numero, razaoSocial, cnpj: e.cnpj }) } });
      ids[chave] = e.id;
      cnpjs[chave] = e.cnpj;
      return e;
    };
    const padaria = await criar('padaria', 'Padaria São José Ltda', g54.id, uAna.id, '10');
    await criar('casa', 'Casa da Padaria Ltda', semNumero.id, uAna.id);
    await criar('doBruno', 'Padaria do Bruno Ltda', g54.id, uBruno.id, '20');
    await criar('soBruno', 'Oficina Horizonte Ltda', g7.id, uBruno.id);
    await criar('inativa', 'Padaria Antiga Ltda', null, uAna.id, null, false);
    await vincular(uCliente.id, padaria);
    gestor = await logar('gestor@gcf.test');
    ana = await logar('ana@gcf.test');
    cliente = await logar('cliente@x.test');
  });

  it('sugere por nome (sem acento), CNPJ com pontuação e número; quem começa com o texto vem antes, na ordem do número (D550), e a inativa por último', async () => {
    expect((await sugerir(gestor, 'padaria')).empresas.map((e) => e.id)).toEqual([ids.padaria, ids.doBruno, ids.casa, ids.inativa]);
    expect((await sugerir(gestor, 'sao jose')).empresas.map((e) => e.id)).toEqual([ids.padaria]);
    expect((await sugerir(gestor, formatarCnpj(cnpjs.casa))).empresas.map((e) => e.id)).toEqual([ids.casa]);
    expect((await sugerir(gestor, '10')).empresas[0].id).toBe(ids.padaria);
  });

  it('só a partir de 2 caracteres, com no máximo 8 empresas e 4 grupos', async () => {
    for (const curto of ['', ' ', 'p', ' p ']) expect(await sugerir(gestor, curto)).toEqual({ empresas: [], grupos: [] });
    for (let i = 0; i < 10; i++) await criarEmpresa({ razaoSocial: `Muitas Iguais ${i} Ltda` });
    expect((await sugerir(gestor, 'muitas iguais')).empresas).toHaveLength(8);
  });

  it('grupo pelo número ("G54", "g 54", "grupo 54", pela metade) e pelo nome', async () => {
    for (const texto of ['G54', 'g 54', 'grupo 54', 'G5']) expect((await sugerir(gestor, texto)).grupos.map((g) => g.id), texto).toEqual([ids.g54]);
    expect((await sugerir(gestor, 'andrade')).grupos).toEqual([{ id: ids.semNumero, numero: null, nome: 'Família Andrade', empresas: 1 }]);
    // "G54" também filtra a lista de empresas
    const lista = await gestor.get('/api/interno/empresas?busca=G54');
    expect(lista.body.itens.map((e: { id: string }) => e.id).sort()).toEqual([ids.padaria, ids.doBruno].sort());
  });

  it('o número exato aparece mesmo quando centenas de CNPJs contêm os mesmos dígitos', async () => {
    await prisma.empresa.createMany({
      data: Array.from({ length: 230 }, (_, i) => ({ razaoSocial: `AAA Filial ${i}`, cnpj: `10${String(i).padStart(12, '0')}`, regime: 'MEI', uf: 'MA', municipio: 'São Luís', ativa: true, busca: `aaa filial ${i} 10${String(i).padStart(12, '0')}` })),
    });
    expect((await sugerir(gestor, '10')).empresas[0].id).toBe(ids.padaria);
    await prisma.empresa.deleteMany({ where: { razaoSocial: { startsWith: 'AAA Filial' } } });
  });

  it('isolamento: o Fiscal só recebe empresas da carteira dele e grupos com empresa dela (a contagem também)', async () => {
    const r = await sugerir(ana, 'padaria');
    expect(r.empresas.map((e) => e.id)).toEqual([ids.padaria, ids.casa, ids.inativa]);
    for (const texto of ['Padaria do Bruno', 'Oficina Horizonte', '20', formatarCnpj(cnpjs.doBruno), formatarCnpj(cnpjs.soBruno)]) {
      const texto2 = JSON.stringify(await sugerir(ana, texto));
      expect(texto2, texto).not.toContain(ids.doBruno);
      expect(texto2, texto).not.toContain(ids.soBruno);
      expect(texto2, texto).not.toContain('Bruno');
    }
    // O grupo 54 tem uma empresa dela e uma do Bruno: a contagem mostra só a dela. O grupo 7 não aparece
    expect((await sugerir(ana, 'G54')).grupos).toEqual([{ id: ids.g54, numero: 54, nome: 'Grupo Horizonte', empresas: 1 }]);
    expect(await sugerir(ana, 'G7')).toEqual({ empresas: [], grupos: [] });
    // Nem pedindo outro responsável ou tudo pela URL
    const forcado = await ana.get('/api/interno/empresas/sugestoes?busca=bruno&responsavelId=x&visualizaTudo=true');
    expect(forcado.body).toEqual({ empresas: [], grupos: [] });
  });

  it('isolamento: o cliente não consulta as sugestões da equipe, e a lista dele só tem as empresas vinculadas, sem o número do grupo', async () => {
    const r = await cliente.get('/api/interno/empresas/sugestoes?busca=padaria');
    expect(r.status).toBe(403);
    expect(JSON.stringify(r.body)).not.toContain('Padaria');
    expect((await cliente.get('/api/interno/empresas/responsaveis')).status).toBe(403);
    // A busca do cliente filtra, na tela, só esta lista
    const minhas = await cliente.get('/api/cliente/empresas');
    expect(minhas.body.empresas.map((e: { id: string }) => e.id)).toEqual([ids.padaria]);
    expect(minhas.body.grupo).toBe('Grupo Horizonte');
    expect(JSON.stringify(minhas.body)).not.toMatch(/"numero"/);
  });

  it('sem entrar no portal: 401', async () => {
    expect((await new ClienteHttp().get('/api/interno/empresas/sugestoes?busca=padaria')).status).toBe(401);
  });
});
