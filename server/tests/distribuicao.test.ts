import { beforeAll, describe, expect, it } from 'vitest';
import type { RespostaDistribuicao } from '../../shared/distribuicao';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { type ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar } from './helpers';

/**
 * D533 — o Supervisor do fiscal distribui as empresas e os grupos entre os fiscais.
 * Grupo 7: Alfa e Beta (sem fiscal). Grupo 8: Gama e Delta (da Ana, que responde pelo grupo). Solta não tem grupo.
 */
describe('Distribuição de empresas pelo Supervisor (D533)', () => {
  const quem = {} as Record<'ADMIN' | 'SUPERVISOR' | 'GESTOR' | 'FISCAL' | 'BRUNO', ClienteHttp>;
  const ids = {} as Record<'ana' | 'bruno' | 'gestor' | 'g7' | 'g8' | 'alfa' | 'beta' | 'gama' | 'delta' | 'solta' | 'inativa' | 'rotina', string>;
  const distribuir = (corpo: object, q: ClienteHttp = quem.SUPERVISOR) => q.post('/api/interno/carteira/distribuir', corpo);
  const lista = async () => (await quem.SUPERVISOR.get('/api/interno/carteira/distribuicao')).body as RespostaDistribuicao;
  const dono = async (id: string) => (await prisma.empresa.findUniqueOrThrow({ where: { id } })).responsavelFiscalId;

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    for (const [chave, email, nome, perfilInterno] of [['admin', 'admin@gcf.test', 'Admin', 'ADMIN'], ['supervisor', 'supervisora@gcf.test', 'Supervisora', 'SUPERVISOR'], ['gestor', 'gestor@gcf.test', 'Gestora', 'GESTOR'], ['ana', 'ana@gcf.test', 'Ana', 'FISCAL'], ['bruno', 'bruno@gcf.test', 'Bruno', 'FISCAL']] as const)
      (ids as Record<string, string>)[chave] = (await criarUsuario({ email, nome, tipo: 'INTERNO', perfilInterno })).id;
    ids.g7 = (await prisma.grupoEmpresarial.create({ data: { nome: 'Grupo Sete', numero: 7 } })).id;
    ids.g8 = (await prisma.grupoEmpresarial.create({ data: { nome: 'Grupo Oito', numero: 8, responsavelFiscalId: ids.ana } })).id;
    ids.alfa = (await criarEmpresa({ razaoSocial: 'Alfa Ltda', grupoId: ids.g7 })).id;
    ids.beta = (await criarEmpresa({ razaoSocial: 'Beta Ltda', grupoId: ids.g7 })).id;
    ids.gama = (await criarEmpresa({ razaoSocial: 'Gama Ltda', grupoId: ids.g8, responsavelFiscalId: ids.ana })).id;
    ids.delta = (await criarEmpresa({ razaoSocial: 'Delta Ltda', grupoId: ids.g8, responsavelFiscalId: ids.ana })).id;
    ids.solta = (await criarEmpresa({ razaoSocial: 'Solta Ltda' })).id;
    ids.inativa = (await criarEmpresa({ razaoSocial: 'Inativa Ltda' })).id;
    await prisma.empresa.update({ where: { id: ids.inativa }, data: { ativa: false } });
    quem.ADMIN = await logar('admin@gcf.test');
    quem.SUPERVISOR = await logar('supervisora@gcf.test');
    quem.GESTOR = await logar('gestor@gcf.test');
    quem.FISCAL = await logar('ana@gcf.test');
    quem.BRUNO = await logar('bruno@gcf.test');
    const das = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    await quem.ADMIN.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: das.id, empresaIds: [ids.gama] });
    await quem.ADMIN.post('/api/interno/competencias/abrir', { competencia: '2026-11' });
    ids.rotina = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: ids.gama } })).id;
  });

  it('o Supervisor e o Administrador veem todas as empresas ativas; o Fiscal e a Gestora, 403', async () => {
    const d = await lista();
    expect(d.empresas.map((e) => e.razaoSocial)).toEqual(['Alfa Ltda', 'Beta Ltda', 'Delta Ltda', 'Gama Ltda', 'Solta Ltda']);
    expect(d.fiscais).toEqual([{ id: ids.ana, nome: 'Ana', empresas: 2 }, { id: ids.bruno, nome: 'Bruno', empresas: 0 }]); // só o perfil Fiscal
    expect(d.grupos.map((g) => [g.numero, g.responsavel?.nome ?? null])).toEqual([[7, null], [8, 'Ana']]);
    expect((await quem.ADMIN.get('/api/interno/carteira/distribuicao')).status).toBe(200);
    for (const q of [quem.FISCAL, quem.GESTOR]) {
      expect((await q.get('/api/interno/carteira/distribuicao')).status).toBe(403);
      expect((await distribuir({ responsavelId: ids.bruno, empresaIds: [ids.solta] }, q)).status).toBe(403);
    }
    expect(await dono(ids.solta)).toBeNull();
  });

  it('grupo inteiro e empresa solta de uma vez: o fiscal passa a ver, e o responsável do grupo acompanha', async () => {
    expect((await quem.BRUNO.get(`/api/interno/empresas/${ids.alfa}`)).status).toBe(404);
    const r = await distribuir({ responsavelId: ids.bruno, grupoIds: [ids.g7], empresaIds: [ids.solta] });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toEqual({ empresas: 3, grupos: 1, mantidas: 0 });
    for (const id of [ids.alfa, ids.beta, ids.solta]) expect(await dono(id)).toBe(ids.bruno);
    expect((await prisma.grupoEmpresarial.findUniqueOrThrow({ where: { id: ids.g7 } })).responsavelFiscalId).toBe(ids.bruno);
    expect((await quem.BRUNO.get(`/api/interno/empresas/${ids.alfa}`)).status).toBe(200);
    expect((await quem.FISCAL.get(`/api/interno/empresas/${ids.alfa}`)).status).toBe(404);
  });

  it('uma empresa de grupo de outro fiscal: avisa antes de gravar qualquer coisa; o Supervisor mantém ou reorganiza', async () => {
    const corpo = { responsavelId: ids.bruno, grupoIds: [], empresaIds: [ids.gama] };
    const aviso = await distribuir({ responsavelId: ids.ana, grupoIds: [ids.g7], empresaIds: [ids.gama] });
    expect(aviso.status).toBe(200); // Gama já é da Ana: não há conflito, e o grupo 7 vai para ela
    const conflito = await distribuir({ ...corpo, grupoIds: [ids.g7] });
    expect(conflito.status).toBe(409);
    expect(conflito.body).toMatchObject({ codigo: 'CONFLITO_RESPONSABILIDADE', detalhes: { podeReorganizar: true, podeConfirmar: true } }); // D612: o Supervisor também pode dividir
    expect(await dono(ids.alfa)).toBe(ids.ana); // nem o grupo 7 mudou

    expect((await distribuir({ ...corpo, resolucaoConflito: 'MANTER' })).body).toEqual({ empresas: 0, grupos: 0, mantidas: 1 });
    expect(await dono(ids.gama)).toBe(ids.ana);

    const r = await distribuir({ ...corpo, resolucaoConflito: 'REORGANIZAR', motivoResolucao: 'Bruno assume o grupo todo' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    for (const id of [ids.gama, ids.delta]) expect(await dono(id)).toBe(ids.bruno);
    // D606 — a rotina em aberto foi junto
    expect((await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: ids.rotina } })).responsavelId).toBe(ids.bruno);
    expect((await quem.FISCAL.get(`/api/interno/rotinas/${ids.rotina}`)).status).toBe(404);
    expect((await quem.BRUNO.get(`/api/interno/rotinas/${ids.rotina}`)).status).toBe(200);
  });

  it('recusa o que não faz sentido: Gestor como responsável, nada marcado, empresa ou grupo que não existe', async () => {
    expect((await distribuir({ responsavelId: ids.gestor, empresaIds: [ids.solta] })).status).toBe(400);
    expect((await distribuir({ responsavelId: ids.ana })).status).toBe(400);
    expect((await distribuir({ responsavelId: ids.ana, empresaIds: ['nao-existe'] })).status).toBe(404);
    expect((await distribuir({ responsavelId: ids.ana, grupoIds: ['nao-existe'], empresaIds: [ids.solta] })).status).toBe(404);
    expect(await dono(ids.solta)).toBe(ids.bruno);
  });

  it('D612: o Supervisor divide o grupo ("continuar mesmo assim"), com motivo; fica na auditoria e no histórico', async () => {
    // O grupo 8 (Gama e Delta) agora é do Bruno. A Delta vai para a Ana e o grupo fica dividido.
    const corpo = { responsavelId: ids.ana, grupoIds: [], empresaIds: [ids.delta] };
    expect((await distribuir(corpo)).status).toBe(409);
    expect((await distribuir({ ...corpo, resolucaoConflito: 'EXCECAO' })).status).toBe(400); // sem motivo
    expect(await dono(ids.delta)).toBe(ids.bruno);

    const r = await distribuir({ ...corpo, resolucaoConflito: 'EXCECAO', motivoResolucao: 'A Ana já atende esta empresa' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(await dono(ids.delta)).toBe(ids.ana);
    expect(await dono(ids.gama)).toBe(ids.bruno); // o resto do grupo não muda
    expect((await prisma.grupoEmpresarial.findUniqueOrThrow({ where: { id: ids.g8 } })).responsavelFiscalId).toBe(ids.bruno);
    const historico = await prisma.historicoResponsabilidade.findFirstOrThrow({ where: { empresaId: ids.delta }, orderBy: { criadoEm: 'desc' } });
    expect(historico).toMatchObject({ decisao: 'EXCECAO', novoId: ids.ana });
    const auditoria = await prisma.auditLog.findFirstOrThrow({ where: { acao: 'carteira.redistribuida' }, orderBy: { criadoEm: 'desc' } });
    expect(auditoria.usuarioEmail).toBe('supervisora@gcf.test');
    expect(JSON.parse(auditoria.depois!)).toMatchObject({ decisao: 'EXCECAO' });
    expect((await quem.FISCAL.get(`/api/interno/empresas/${ids.delta}`)).status).toBe(200);
    expect((await quem.BRUNO.get(`/api/interno/empresas/${ids.delta}`)).status).toBe(404);

    // O Fiscal e a Gestora continuam sem distribuir nem dividir
    for (const q of [quem.FISCAL, quem.GESTOR]) expect((await distribuir({ ...corpo, responsavelId: ids.bruno, resolucaoConflito: 'EXCECAO', motivoResolucao: 'Quero dividir o grupo mesmo' }, q)).status).toBe(403);
  });

  it('importar e os tipos de entrega são só do Administrador', async () => {
    const tipo = { nome: 'Guia de teste', natureza: 'GUIA', tributacoes: ['MEI'] };
    for (const [q, lote, entrega] of [[quem.SUPERVISOR, 403, 403], [quem.ADMIN, 201, 201]] as const) {
      expect((await q.post('/api/interno/lotes', { nome: 'Teste' })).status).toBe(lote);
      expect((await q.post('/api/interno/tipos-entrega', tipo)).status).toBe(entrega);
    }
  });
});
