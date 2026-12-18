import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirTiposDocumentoPadrao, NOME_OUTRO_DOCUMENTO } from '../src/modules/documentos/catalogo';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/**
 * Ajustes do supervisor, itens 5 e 6:
 * - tipos de documento numa lista cadastrável (só o Administrador, D320), sem voltar ao padrão ao reiniciar;
 * - pedidos da equipe com prazo; Central do cliente com pedidos pendentes de outras competências, só da própria empresa.
 */
describe('Tipos de documento cadastráveis e Central de documentos', () => {
  let alfa: { id: string; cnpj: string };
  let beta: { id: string; cnpj: string };
  let admin: ClienteHttp;
  let gestor: ClienteHttp;
  let fiscal: ClienteHttp;
  let cliAlfa: ClienteHttp;
  let rotinaAlfaOut: string;
  let rotinaAlfaNov: string;
  let rotinaBeta: string;
  const isoDias = (dias: number) => new Date(Date.now() + dias * 864e5).toISOString().slice(0, 10);

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirTiposDocumentoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    await criarUsuario({ email: 'gestor@gcf.test', tipo: 'INTERNO', perfilInterno: 'GESTOR' });
    const uAna = await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    alfa = await criarEmpresa({ razaoSocial: 'Empresa Alfa', responsavelFiscalId: uAna.id });
    beta = await criarEmpresa({ razaoSocial: 'Empresa Beta', responsavelFiscalId: uAna.id });
    await vincular((await criarUsuario({ email: 'resp@alfa.test' })).id, alfa, 'RESPONSAVEL');
    admin = await logar('admin@gcf.test');
    gestor = await logar('gestor@gcf.test');
    fiscal = await logar('ana@gcf.test');
    cliAlfa = await logar('resp@alfa.test');
    const tipo = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: tipo.id, empresaIds: [alfa.id, beta.id] });
    await admin.post('/api/interno/competencias/abrir', { competencia: '2026-10' });
    await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' });
    const rotina = (empresaId: string, mes: number) => prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId, competencia: { ano: 2026, mes } } });
    rotinaAlfaOut = (await rotina(alfa.id, 10)).id;
    rotinaAlfaNov = (await rotina(alfa.id, 11)).id;
    rotinaBeta = (await rotina(beta.id, 11)).id;
  });

  it('o Administrador cadastra e edita tipos; o Gestor e o Fiscal só consultam', async () => {
    const novo = await admin.post('/api/interno/tipos-documento', { nome: 'Folha de pagamento', descricao: 'Resumo da folha do mês.' });
    expect(novo.status).toBe(201);
    expect((await admin.patch(`/api/interno/tipos-documento/${novo.body.id}`, { nome: 'Resumo da folha de pagamento', descricao: null })).status).toBe(200);
    expect((await fiscal.post('/api/interno/tipos-documento', { nome: 'Tentativa do fiscal' })).status).toBe(403);
    expect((await gestor.post('/api/interno/tipos-documento', { nome: 'Tentativa do gestor' })).status).toBe(403);
    expect((await fiscal.get('/api/interno/tipos-documento')).body.map((t: { nome: string }) => t.nome)).toContain('Resumo da folha de pagamento');
  });

  it('a lista não é fixa no código: renomear ou inativar um tipo genérico não volta ao reiniciar', async () => {
    const extratos = await prisma.tipoDocumento.findUniqueOrThrow({ where: { nome: 'Extratos bancários' } });
    expect((await admin.patch(`/api/interno/tipos-documento/${extratos.id}`, { nome: 'Extratos de todas as contas', ativo: false })).status).toBe(200);
    await garantirTiposDocumentoPadrao(); // o que roda a cada início do servidor
    expect(await prisma.tipoDocumento.findUnique({ where: { nome: 'Extratos bancários' } })).toBeNull();
    expect((await prisma.tipoDocumento.findUniqueOrThrow({ where: { id: extratos.id } })).ativo).toBe(false);
  });

  it('"Outro documento" (envio avulso do cliente) não pode ser renomeado nem inativado', async () => {
    const outro = await prisma.tipoDocumento.findUniqueOrThrow({ where: { nome: NOME_OUTRO_DOCUMENTO } });
    expect((await admin.patch(`/api/interno/tipos-documento/${outro.id}`, { nome: 'Diversos' })).status).toBe(422);
    expect((await admin.patch(`/api/interno/tipos-documento/${outro.id}`, { nome: NOME_OUTRO_DOCUMENTO, ativo: false })).status).toBe(422);
    expect((await admin.patch(`/api/interno/tipos-documento/${outro.id}`, { nome: NOME_OUTRO_DOCUMENTO, descricao: 'Qualquer outro documento.' })).status).toBe(200);
  });

  it('pedido só com tipo ativo; o prazo não pode ser no passado', async () => {
    const inativo = await prisma.tipoDocumento.findFirstOrThrow({ where: { ativo: false } });
    expect((await fiscal.post(`/api/interno/rotinas/${rotinaAlfaNov}/solicitacoes`, { tipoDocumentoId: inativo.id })).status).toBe(400);
    const ativo = await prisma.tipoDocumento.findFirstOrThrow({ where: { ativo: true, nome: { not: NOME_OUTRO_DOCUMENTO } } });
    expect((await fiscal.post(`/api/interno/rotinas/${rotinaAlfaNov}/solicitacoes`, { tipoDocumentoId: ativo.id, prazo: isoDias(-3) })).status).toBe(400);
  });

  it('Central: pedidos da equipe com prazo, aviso de pendências em outra competência e nada da outra empresa', async () => {
    const tipo = await prisma.tipoDocumento.findFirstOrThrow({ where: { ativo: true, nome: { not: NOME_OUTRO_DOCUMENTO } } });
    const prazo = isoDias(7);
    expect((await fiscal.post(`/api/interno/rotinas/${rotinaAlfaNov}/solicitacoes`, { tipoDocumentoId: tipo.id, titulo: 'Contrato social', obrigatorio: false, prazo })).status).toBe(201);
    expect((await fiscal.post(`/api/interno/rotinas/${rotinaAlfaOut}/solicitacoes`, { tipoDocumentoId: tipo.id, titulo: 'Pedido de outubro', obrigatorio: false })).status).toBe(201);
    expect((await fiscal.post(`/api/interno/rotinas/${rotinaBeta}/solicitacoes`, { tipoDocumentoId: tipo.id, titulo: 'Pedido da Beta', obrigatorio: false, prazo })).status).toBe(201);

    const c = (await cliAlfa.get(`/api/cliente/empresas/${alfa.id}/documentos?competencia=2026-11`)).body;
    const contrato = c.solicitacoes.find((s: { titulo: string }) => s.titulo === 'Contrato social');
    expect(contrato).toMatchObject({ origem: 'ESCRITORIO', status: 'PENDENTE' });
    expect(contrato.prazoEnvio.slice(0, 10)).toBe(prazo);
    expect(c.pendentesEmOutrasCompetencias).toEqual([expect.objectContaining({ chave: '2026-10', pendentes: expect.any(Number) })]);
    expect(JSON.stringify(c)).not.toContain('Pedido da Beta');

    // Próximos prazos do cliente: o pedido com prazo, nunca o da outra empresa
    const painel = (await cliAlfa.get(`/api/cliente/empresas/${alfa.id}/dashboard`)).body.painel;
    expect(painel.prazos.map((p: { titulo: string }) => p.titulo).join('|')).toContain('Contrato social');
    expect(JSON.stringify(painel.prazos)).not.toContain('Pedido da Beta');
    // A rota da Beta não existe para o cliente da Alfa
    expect((await cliAlfa.get(`/api/cliente/empresas/${beta.id}/documentos`)).status).toBe(404);
  });
});
