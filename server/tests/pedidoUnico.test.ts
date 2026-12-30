import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirTiposDocumentoPadrao } from '../src/modules/documentos/catalogo';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar } from './helpers';

/**
 * D564 — pedido único: a equipe não pede ao cliente, no mesmo mês, um documento que já está pedido e em aberto, nem em outra
 * rotina da empresa (o DAS e o DIFAL pedindo o mesmo relatório). "Mesmo documento" é mesmo tipo e mesmo título.
 * Dados sintéticos.
 */
describe('Pedido único do mesmo documento (D564)', () => {
  let alfa: { id: string; cnpj: string };
  let beta: { id: string; cnpj: string };
  let admin: ClienteHttp;
  let ana: ClienteHttp;
  let bruno: ClienteHttp;
  let das: string;
  let difal: string;
  let dasDaBeta: string;
  const tipo: Record<string, string> = {};

  const pedir = (quem: ClienteHttp, rotinaId: string, nomeDoTipo: string, extra: object = {}) =>
    quem.post(`/api/interno/rotinas/${rotinaId}/solicitacoes`, { tipoDocumentoId: tipo[nomeDoTipo], obrigatorio: false, ...extra });
  const pedidosDaAlfa = (nomeDoTipo: string) => prisma.solicitacaoDocumento.count({ where: { empresaId: alfa.id, tipoDocumentoId: tipo[nomeDoTipo] } });

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirTiposDocumentoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    const a = await criarUsuario({ email: 'ana@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    const b = await criarUsuario({ email: 'bruno@gcf.test', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa', responsavelFiscalId: a.id });
    beta = await criarEmpresa({ razaoSocial: 'Empresa Beta', responsavelFiscalId: a.id });
    admin = await logar('admin@gcf.test');
    ana = await logar('ana@gcf.test');
    bruno = await logar('bruno@gcf.test');
    for (const t of await prisma.tipoDocumento.findMany()) tipo[t.nome] = t.id;

    const rotinaDe = async (codigo: string) => (await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo } })).id;
    await admin.post(`/api/interno/empresas/${alfa.id}/rotinas`, { tipoRotinaId: await rotinaDe('SIMPLES_DAS') });
    await admin.post(`/api/interno/empresas/${alfa.id}/rotinas`, { tipoRotinaId: await rotinaDe('DIFAL') });
    await admin.post(`/api/interno/empresas/${beta.id}/rotinas`, { tipoRotinaId: await rotinaDe('SIMPLES_DAS') });
    await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' });
    const rotina = async (empresaId: string, codigo: string) => (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId, tipoRotina: { codigo } } })).id;
    das = await rotina(alfa.id, 'SIMPLES_DAS');
    difal = await rotina(alfa.id, 'DIFAL');
    dasDaBeta = await rotina(beta.id, 'SIMPLES_DAS');
  });

  it('o mesmo documento, pedido de novo na mesma rotina ou em outra da empresa, é recusado (409) e não cria nada', async () => {
    expect((await pedir(ana, das, 'Notas fiscais de serviço')).status).toBe(201);

    const naOutra = await pedir(ana, difal, 'Notas fiscais de serviço');
    expect(naOutra.status).toBe(409);
    expect(naOutra.body.erro).toContain('"Notas fiscais de serviço" já foi pedido ao cliente neste mês, na rotina Simples Nacional / DAS');
    expect(naOutra.body.erro).toContain('o cliente ainda não enviou');
    expect((await pedir(ana, das, 'Notas fiscais de serviço')).status).toBe(409);
    expect((await pedir(admin, difal, 'Notas fiscais de serviço')).status).toBe(409);
    expect(await pedidosDaAlfa('Notas fiscais de serviço')).toBe(1);
  });

  it('o pedido padrão do DAS também conta: o DIFAL não pede o mesmo documento outra vez', async () => {
    // "Extratos bancários" nasceu com a rotina do DAS, na abertura do mês
    const r = await pedir(ana, difal, 'Extratos bancários');
    expect(r.status).toBe(409);
    expect(r.body.erro).toContain('Simples Nacional / DAS');
    expect(await pedidosDaAlfa('Extratos bancários')).toBe(1);
  });

  it('título diferente é outro documento; o mesmo título, com maiúsculas, acentos ou espaços a mais, é o mesmo', async () => {
    expect((await pedir(ana, das, 'Comprovantes de pagamento', { titulo: 'Comprovante do ICMS de outubro' })).status).toBe(201);
    expect((await pedir(ana, difal, 'Comprovantes de pagamento', { titulo: 'Comprovante do DIFAL de outubro' })).status).toBe(201);
    expect((await pedir(ana, difal, 'Comprovantes de pagamento', { titulo: '  COMPROVANTE do icms  de Outubro ' })).status).toBe(409);
    // "Outro documento" segue a mesma regra: o título diz qual é
    expect((await pedir(ana, das, 'Outro documento', { titulo: 'Contrato social' })).status).toBe(201);
    expect((await pedir(ana, difal, 'Outro documento', { titulo: 'Alteração contratual' })).status).toBe(201);
    expect((await pedir(ana, difal, 'Outro documento', { titulo: 'contrato social' })).status).toBe(409);
  });

  it('pedido já aceito não impede um novo; enquanto espera a análise, impede', async () => {
    const pedido = await prisma.solicitacaoDocumento.findFirstOrThrow({ where: { empresaId: alfa.id, tipoDocumentoId: tipo['Notas fiscais de serviço'] } });
    await prisma.solicitacaoDocumento.update({ where: { id: pedido.id }, data: { status: 'EM_ANALISE' } });
    const emAnalise = await pedir(ana, difal, 'Notas fiscais de serviço');
    expect(emAnalise.status).toBe(409);
    expect(emAnalise.body.erro).toContain('já chegou e espera a análise');

    await prisma.solicitacaoDocumento.update({ where: { id: pedido.id }, data: { status: 'ACEITO' } });
    expect((await pedir(ana, difal, 'Notas fiscais de serviço')).status).toBe(201);
  });

  it('cada empresa tem os pedidos dela: o da Alfa não impede o da Beta', async () => {
    expect((await pedir(ana, dasDaBeta, 'Notas fiscais de serviço')).status).toBe(201);
    expect(await prisma.solicitacaoDocumento.count({ where: { empresaId: beta.id, tipoDocumentoId: tipo['Notas fiscais de serviço'] } })).toBe(1);
  });

  it('o Fiscal só é barrado por pedido da carteira dele: o de outro Fiscal ele não vê', async () => {
    // O DIFAL da Alfa passa para o Bruno; o DAS continua com a Ana
    const b = await prisma.usuario.findUniqueOrThrow({ where: { email: 'bruno@gcf.test' } });
    await prisma.rotinaCompetencia.update({ where: { id: difal }, data: { responsavelId: b.id } });
    expect((await pedir(ana, das, 'Notas fiscais de entrada (XML)')).status).toBe(201);

    const doBruno = await pedir(bruno, difal, 'Notas fiscais de entrada (XML)');
    expect(doBruno.status).toBe(201);
    // Quem vê as duas carteiras continua barrado
    const doAdmin = await pedir(admin, difal, 'Notas fiscais de entrada (XML)', { titulo: 'notas fiscais de entrada (xml)' });
    expect(doAdmin.status).toBe(409);
  });
});
