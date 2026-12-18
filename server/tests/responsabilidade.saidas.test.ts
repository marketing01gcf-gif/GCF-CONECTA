import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { ClienteHttp, cnpjTeste, criarEmpresa, criarUsuario, limparBanco, logar } from './helpers';

/**
 * 8.5 — Grupo dividido: as três saídas do alerta de conflito.
 * "Grupo Saídas" (responsável: Ana) com Alfa (Ana), Beta (Ana) e Gama (Carla, exceção autorizada).
 * "Fora Ltda" (Carla) não tem grupo.
 */
describe('Conflito de responsabilidade: manter, reorganizar ou continuar mesmo assim (8.5)', () => {
  let admin: ClienteHttp;
  let gestor: ClienteHttp;
  const ids = {} as Record<'ana' | 'bruno' | 'carla' | 'grupo' | 'alfa' | 'beta' | 'gama' | 'fora', string>;

  const empresa = (id: string) => prisma.empresa.findUniqueOrThrow({ where: { id } });
  const grupo = () => prisma.grupoEmpresarial.findUniqueOrThrow({ where: { id: ids.grupo } });

  beforeAll(async () => {
    await limparBanco();
    await criarUsuario({ email: 'admin@gcf.test', nome: 'Admin', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    await criarUsuario({ email: 'gestor@gcf.test', nome: 'Gestora', tipo: 'INTERNO', perfilInterno: 'GESTOR' });
    ids.ana = (await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana', tipo: 'INTERNO', perfilInterno: 'FISCAL' })).id;
    ids.bruno = (await criarUsuario({ email: 'bruno@gcf.test', nome: 'Bruno', tipo: 'INTERNO', perfilInterno: 'FISCAL' })).id;
    ids.carla = (await criarUsuario({ email: 'carla@gcf.test', nome: 'Carla', tipo: 'INTERNO', perfilInterno: 'FISCAL' })).id;
    ids.grupo = (await prisma.grupoEmpresarial.create({ data: { nome: 'Grupo Saídas', responsavelFiscalId: ids.ana } })).id;
    ids.alfa = (await criarEmpresa({ razaoSocial: 'Alfa Ltda', grupoId: ids.grupo, responsavelFiscalId: ids.ana })).id;
    ids.beta = (await criarEmpresa({ razaoSocial: 'Beta Ltda', grupoId: ids.grupo, responsavelFiscalId: ids.ana })).id;
    ids.gama = (await criarEmpresa({ razaoSocial: 'Gama Ltda', grupoId: ids.grupo, responsavelFiscalId: ids.carla })).id;
    await prisma.empresa.update({ where: { id: ids.gama }, data: { responsavelExcecao: true, responsavelExcecaoMotivo: 'Carla atende a Gama desde 2024', responsavelExcecaoEm: new Date() } });
    ids.fora = (await criarEmpresa({ razaoSocial: 'Fora Ltda', responsavelFiscalId: ids.carla })).id;
    admin = await logar('admin@gcf.test');
    gestor = await logar('gestor@gcf.test');
  });

  it('o alerta traz os grupos atingidos e o que cada perfil pode escolher', async () => {
    const r = await gestor.patch(`/api/interno/empresas/${ids.alfa}`, { responsavelFiscalId: ids.bruno });
    expect(r.status).toBe(409);
    expect(r.body.codigo).toBe('CONFLITO_RESPONSABILIDADE');
    expect(r.body.detalhes).toMatchObject({ podeConfirmar: false, podeReorganizar: true });
    expect(r.body.detalhes.grupos).toEqual([
      { grupo: { id: ids.grupo, nome: 'Grupo Saídas' }, atual: { id: ids.ana, nome: 'Ana' }, proposto: { id: ids.bruno, nome: 'Bruno' }, empresas: 3, excecoes: 1 },
    ]);
    const a = await admin.patch(`/api/interno/empresas/${ids.alfa}`, { responsavelFiscalId: ids.bruno });
    expect(a.body.detalhes).toMatchObject({ podeConfirmar: true, podeReorganizar: true });
  });

  it('1. manter o grupo com o fiscal atual: a troca é cancelada, o resto da ficha é salvo e tudo fica registrado', async () => {
    const r = await gestor.patch(`/api/interno/empresas/${ids.alfa}`, { responsavelFiscalId: ids.bruno, nomeFantasia: 'Alfa Nova', resolucaoConflito: 'MANTER' });
    expect(r.status).toBe(200);
    expect(await empresa(ids.alfa)).toMatchObject({ responsavelFiscalId: ids.ana, nomeFantasia: 'Alfa Nova', responsavelExcecao: false });
    expect((await grupo()).responsavelFiscalId).toBe(ids.ana);

    const h = await gestor.get(`/api/interno/empresas/${ids.alfa}/historico-responsabilidade`);
    expect(h.body[0]).toMatchObject({
      decisao: 'MANTIDO',
      origem: 'FICHA',
      divisaoAutorizada: false,
      anterior: { nome: 'Ana' },
      novo: { nome: 'Ana' },
      motivo: 'Troca para Bruno cancelada: o Grupo Saídas continua com Ana.',
    });
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { acao: 'responsabilidade.grupo_mantido', empresaId: ids.alfa } });
    expect(JSON.parse(audit.depois!)).toMatchObject({ origem: 'FICHA', responsavelGrupoId: ids.ana, propostoId: ids.bruno });
  });

  it('3. continuar mesmo assim continua exclusivo do Administrador, com motivo; reorganizar exige motivo', async () => {
    const r = await gestor.patch(`/api/interno/empresas/${ids.alfa}`, { responsavelFiscalId: ids.bruno, resolucaoConflito: 'EXCECAO', motivoResolucao: 'Tentativa da gestora' });
    expect(r.status).toBe(403);
    expect(r.body.codigo).toBe('DIVISAO_NAO_AUTORIZADA');
    const semMotivo = await gestor.patch(`/api/interno/empresas/${ids.alfa}`, { responsavelFiscalId: ids.bruno, resolucaoConflito: 'REORGANIZAR' });
    expect(semMotivo.status).toBe(400);
    expect(semMotivo.body.erro).toContain('motivo da reorganização');
    expect((await empresa(ids.alfa)).responsavelFiscalId).toBe(ids.ana);
  });

  it('redistribuição + manter: só as empresas em conflito ficam como estão', async () => {
    const r = await gestor.post('/api/interno/carteira/redistribuir', { empresaIds: [ids.beta, ids.fora], responsavelId: ids.bruno, resolucaoConflito: 'MANTER' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ atualizadas: 1, mantidas: 1, divisoesAutorizadas: 0, gruposReorganizados: 0 });
    expect((await empresa(ids.beta)).responsavelFiscalId).toBe(ids.ana);
    expect((await empresa(ids.fora)).responsavelFiscalId).toBe(ids.bruno);
    expect(await prisma.historicoResponsabilidade.count({ where: { empresaId: ids.beta, decisao: 'MANTIDO', origem: 'REDISTRIBUICAO' } })).toBe(1);
  });

  it('2. reorganizar o grupo: o grupo inteiro passa para o novo fiscal, com motivo, e as exceções deixam de existir', async () => {
    const motivo = 'Bruno assume a carteira do grupo inteiro';
    const r = await gestor.patch(`/api/interno/empresas/${ids.alfa}`, { responsavelFiscalId: ids.bruno, resolucaoConflito: 'REORGANIZAR', motivoResolucao: motivo });
    expect(r.status).toBe(200);
    expect((await grupo()).responsavelFiscalId).toBe(ids.bruno);
    for (const id of [ids.alfa, ids.beta, ids.gama]) {
      expect(await empresa(id)).toMatchObject({ responsavelFiscalId: ids.bruno, responsavelExcecao: false, responsavelExcecaoMotivo: null });
    }
    // Histórico: o grupo e cada empresa atingida (inclusive a exceção desfeita), uma linha por empresa
    const hist = await prisma.historicoResponsabilidade.findMany({ where: { grupoId: ids.grupo, decisao: 'REORGANIZADO' } });
    expect(hist.find((h) => h.alvo === 'GRUPO')).toMatchObject({ anteriorId: ids.ana, novoId: ids.bruno, motivo, origem: 'FICHA' });
    for (const [id, anterior] of [[ids.alfa, ids.ana], [ids.beta, ids.ana], [ids.gama, ids.carla]]) {
      const linhas = hist.filter((h) => h.empresaId === id);
      expect(linhas, `histórico de ${id}`).toHaveLength(1);
      expect(linhas[0]).toMatchObject({ anteriorId: anterior, novoId: ids.bruno, motivo });
    }
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { acao: 'responsabilidade.grupo_reorganizado', entidadeId: ids.grupo } });
    expect(JSON.parse(audit.depois!)).toMatchObject({ responsavelFiscalId: ids.bruno, motivo, empresasNoGrupo: 3, empresasTransferidas: 3, excecoesDesfeitas: 1 });
    expect((await admin.get('/api/interno/grupos?divididos=true')).body).toHaveLength(0);
  });

  it('3. continuar mesmo assim (Administrador): exceção autorizada marcada como EXCECAO no histórico', async () => {
    const r = await admin.patch(`/api/interno/empresas/${ids.beta}`, { responsavelFiscalId: ids.carla, resolucaoConflito: 'EXCECAO', motivoResolucao: 'Carla cobre a Beta no fechamento' });
    expect(r.status).toBe(200);
    expect(await empresa(ids.beta)).toMatchObject({ responsavelFiscalId: ids.carla, responsavelExcecao: true, responsavelExcecaoMotivo: 'Carla cobre a Beta no fechamento' });
    const h = await admin.get(`/api/interno/empresas/${ids.beta}/historico-responsabilidade`);
    expect(h.body[0]).toMatchObject({ decisao: 'EXCECAO', divisaoAutorizada: true });
    expect(await prisma.auditLog.count({ where: { acao: 'responsabilidade.divisao_autorizada', empresaId: ids.beta } })).toBe(1);
  });

  it('responsável do grupo: manter cancela a troca; reorganizar aplica a todas e desfaz a exceção', async () => {
    const conflito = await gestor.put(`/api/interno/grupos/${ids.grupo}/responsavel`, { responsavelFiscalId: ids.ana });
    expect(conflito.status).toBe(409);
    expect(conflito.body.detalhes.grupos[0]).toMatchObject({ atual: { nome: 'Bruno' }, proposto: { nome: 'Ana' }, excecoes: 1 });

    const manter = await gestor.put(`/api/interno/grupos/${ids.grupo}/responsavel`, { responsavelFiscalId: ids.ana, resolucaoConflito: 'MANTER' });
    expect(manter.status).toBe(200);
    expect(manter.body).toMatchObject({ mantido: true, atualizado: false });
    expect((await grupo()).responsavelFiscalId).toBe(ids.bruno);
    const linhaGrupo = await prisma.historicoResponsabilidade.findFirstOrThrow({ where: { grupoId: ids.grupo, alvo: 'GRUPO', decisao: 'MANTIDO' } });
    expect(linhaGrupo).toMatchObject({ anteriorId: ids.bruno, novoId: ids.bruno, motivo: 'Troca do responsável do grupo para Ana cancelada: o Grupo Saídas continua com Bruno.' });

    const reorg = await gestor.put(`/api/interno/grupos/${ids.grupo}/responsavel`, { responsavelFiscalId: ids.ana, resolucaoConflito: 'REORGANIZAR', motivoResolucao: 'Ana volta a cuidar do grupo todo' });
    expect(reorg.status).toBe(200);
    expect(reorg.body).toMatchObject({ reorganizado: true, empresasAtualizadas: 3 });
    expect((await grupo()).responsavelFiscalId).toBe(ids.ana);
    const empresas = await prisma.empresa.findMany({ where: { grupoId: ids.grupo } });
    expect(empresas.every((e) => e.responsavelFiscalId === ids.ana && !e.responsavelExcecao)).toBe(true);
  });

  it('reorganizar fica indisponível quando não há para quem transferir o grupo', async () => {
    const r = await gestor.post('/api/interno/carteira/redistribuir', { empresaIds: [ids.alfa], responsavelId: null });
    expect(r.status).toBe(409);
    expect(r.body.detalhes.podeReorganizar).toBe(false);
    expect(r.body.detalhes.motivoSemReorganizar).toContain('sem responsável');
    const tentar = await gestor.post('/api/interno/carteira/redistribuir', { empresaIds: [ids.alfa], responsavelId: null, resolucaoConflito: 'REORGANIZAR', motivoResolucao: 'Sem responsável por enquanto' });
    expect(tentar.status).toBe(422);
    expect(tentar.body.codigo).toBe('REORGANIZACAO_NAO_PERMITIDA');
    expect((await empresa(ids.alfa)).responsavelFiscalId).toBe(ids.ana);
  });

  it('cadastro + manter: a empresa nova segue o fiscal atual do grupo', async () => {
    const r = await gestor.post('/api/interno/empresas', {
      razaoSocial: 'Delta Ltda',
      cnpj: cnpjTeste(),
      regime: 'SIMPLES_NACIONAL',
      uf: 'MA',
      municipio: 'São Luís',
      grupoId: ids.grupo,
      responsavelFiscalId: ids.carla,
      resolucaoConflito: 'MANTER',
    });
    expect(r.status).toBe(201);
    expect(r.body.responsavelFiscalId).toBe(ids.ana);
    const hist = await prisma.historicoResponsabilidade.findMany({ where: { empresaId: r.body.id }, orderBy: { criadoEm: 'asc' } });
    expect(hist.map((h) => [h.origem, h.decisao])).toEqual([
      ['CADASTRO', null],
      ['CADASTRO', 'MANTIDO'],
    ]);
    expect(hist[1].motivo).toBe('Troca para Carla cancelada: o Grupo Saídas continua com Ana.');
  });

  it('grupo (API): manter deixa a empresa em conflito fora; reorganizar leva o grupo para o fiscal dela', async () => {
    const manter = await gestor.patch(`/api/interno/grupos/${ids.grupo}`, {
      nome: 'Grupo Saídas',
      empresaIds: [ids.alfa, ids.beta, ids.gama, ids.fora],
      resolucaoConflito: 'MANTER',
    });
    expect(manter.status).toBe(200);
    expect((await empresa(ids.fora)).grupoId).toBeNull();
    expect(await prisma.historicoResponsabilidade.count({ where: { empresaId: ids.fora, grupoId: ids.grupo, decisao: 'MANTIDO' } })).toBe(1);

    // Épsilon entra junto, já com o fiscal atual do grupo (sem conflito): também acompanha a reorganização
    const epsilon = (await criarEmpresa({ razaoSocial: 'Épsilon Ltda', responsavelFiscalId: ids.ana })).id;
    const delta = (await prisma.empresa.findFirstOrThrow({ where: { razaoSocial: 'Delta Ltda' } })).id;
    const reorg = await gestor.patch(`/api/interno/grupos/${ids.grupo}`, {
      nome: 'Grupo Saídas',
      empresaIds: [ids.alfa, ids.beta, ids.gama, delta, ids.fora, epsilon],
      resolucaoConflito: 'REORGANIZAR',
      motivoResolucao: 'Fora entra no grupo e o grupo passa para o fiscal dela',
    });
    expect(reorg.status).toBe(200);
    expect((await grupo()).responsavelFiscalId).toBe(ids.bruno);
    const membros = await prisma.empresa.findMany({ where: { grupoId: ids.grupo } });
    expect(membros.map((e) => e.id).sort()).toEqual([ids.alfa, ids.beta, ids.gama, delta, ids.fora, epsilon].sort());
    expect(membros.every((e) => e.responsavelFiscalId === ids.bruno && !e.responsavelExcecao)).toBe(true);
    // uma linha "reorganizado" por empresa (sem duplicar quem entrou)
    for (const id of [epsilon, ids.fora]) {
      expect(await prisma.historicoResponsabilidade.count({ where: { empresaId: id, decisao: 'REORGANIZADO' } }), `histórico de ${id}`).toBe(1);
    }
  });
});
