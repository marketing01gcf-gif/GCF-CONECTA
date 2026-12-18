import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { limparCacheConfig } from '../src/modules/config/config.service';
import { ClienteHttp, cnpjTeste, criarEmpresa, criarUsuario, limparBanco, logar } from './helpers';
import { formatarCnpj } from '../../shared/cnpj';

/**
 * Bloco 1 — Responsabilidade por grupo empresarial.
 * Grupo "Grupo Teste" com Alfa e Beta. Responsável do grupo: Ana.
 */
describe('Responsabilidade por grupo empresarial', () => {
  let admin: ClienteHttp;
  let gestor: ClienteHttp;
  const ids = {} as Record<'ana' | 'bruno' | 'carla' | 'grupo' | 'alfa' | 'beta' | 'fora', string>;
  let cnpjBeta = '';

  beforeAll(async () => {
    await limparBanco();
    await criarUsuario({ email: 'admin@gcf.test', nome: 'Admin', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    await criarUsuario({ email: 'gestor@gcf.test', nome: 'Gestora', tipo: 'INTERNO', perfilInterno: 'GESTOR' });
    ids.ana = (await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana', tipo: 'INTERNO', perfilInterno: 'FISCAL' })).id;
    ids.bruno = (await criarUsuario({ email: 'bruno@gcf.test', nome: 'Bruno', tipo: 'INTERNO', perfilInterno: 'FISCAL' })).id;
    ids.carla = (await criarUsuario({ email: 'carla@gcf.test', nome: 'Carla', tipo: 'INTERNO', perfilInterno: 'FISCAL' })).id;
    ids.grupo = (await prisma.grupoEmpresarial.create({ data: { nome: 'Grupo Teste' } })).id;
    ids.alfa = (await criarEmpresa({ razaoSocial: 'Alfa Ltda', grupoId: ids.grupo, responsavelFiscalId: ids.ana })).id;
    const beta = await criarEmpresa({ razaoSocial: 'Beta Ltda', grupoId: ids.grupo, responsavelFiscalId: ids.bruno });
    ids.beta = beta.id;
    cnpjBeta = beta.cnpj;
    ids.fora = (await criarEmpresa({ razaoSocial: 'Fora do Grupo Ltda', responsavelFiscalId: ids.carla })).id;
    admin = await logar('admin@gcf.test');
    gestor = await logar('gestor@gcf.test');
  });

  it('definir o responsável do grupo sem aplicar às empresas divide o grupo: gestor é bloqueado', async () => {
    const r = await gestor.put(`/api/interno/grupos/${ids.grupo}/responsavel`, { responsavelFiscalId: ids.ana });
    expect(r.status).toBe(409);
    expect(r.body.codigo).toBe('CONFLITO_RESPONSABILIDADE');
    expect(r.body.detalhes.podeConfirmar).toBe(false);
    expect(r.body.erro).toContain('Somente o Administrador');
    expect((await prisma.grupoEmpresarial.findUniqueOrThrow({ where: { id: ids.grupo } })).responsavelFiscalId).toBeNull();
  });

  it('aplicar a todas as empresas não gera conflito e registra o histórico', async () => {
    const r = await gestor.put(`/api/interno/grupos/${ids.grupo}/responsavel`, { responsavelFiscalId: ids.ana, aplicarEmpresas: true });
    expect(r.status).toBe(200);
    const beta = await prisma.empresa.findUniqueOrThrow({ where: { id: ids.beta } });
    expect(beta.responsavelFiscalId).toBe(ids.ana);
    const hist = await prisma.historicoResponsabilidade.findMany({ where: { grupoId: ids.grupo } });
    expect(hist.some((h) => h.alvo === 'GRUPO' && h.novoId === ids.ana)).toBe(true);
    expect(hist.some((h) => h.alvo === 'EMPRESA' && h.empresaId === ids.beta && h.anteriorId === ids.bruno && h.novoId === ids.ana)).toBe(true);
  });

  it('ficha: atribuir outro fiscal mostra o alerta forte e bloqueia quem não é Administrador', async () => {
    const r = await gestor.patch(`/api/interno/empresas/${ids.alfa}`, { responsavelFiscalId: ids.bruno });
    expect(r.status).toBe(409);
    expect(r.body.erro).toBe(
      'Possível conflito de responsabilidade: esta empresa pertence ao Grupo Teste, atualmente atribuído ao fiscal Ana. A atribuição a Bruno fará com que o grupo seja dividido entre dois responsáveis. Somente o Administrador pode confirmar a divisão.',
    );
    // Mesmo "confirmando", o gestor não pode dividir
    const r2 = await gestor.patch(`/api/interno/empresas/${ids.alfa}`, { responsavelFiscalId: ids.bruno, confirmarDivisao: true, motivoDivisao: 'Tentativa do gestor' });
    expect(r2.status).toBe(403);
    expect((await prisma.empresa.findUniqueOrThrow({ where: { id: ids.alfa } })).responsavelFiscalId).toBe(ids.ana);
  });

  it('Administrador confirma a divisão com motivo obrigatório; vira exceção autorizada com histórico', async () => {
    const semConfirmar = await admin.patch(`/api/interno/empresas/${ids.alfa}`, { responsavelFiscalId: ids.bruno });
    expect(semConfirmar.status).toBe(409);
    expect(semConfirmar.body.detalhes.podeConfirmar).toBe(true);
    const semMotivo = await admin.patch(`/api/interno/empresas/${ids.alfa}`, { responsavelFiscalId: ids.bruno, confirmarDivisao: true });
    expect(semMotivo.status).toBe(400);

    const ok = await admin.patch(`/api/interno/empresas/${ids.alfa}`, { responsavelFiscalId: ids.bruno, confirmarDivisao: true, motivoDivisao: 'Bruno conhece o ramo da Alfa' });
    expect(ok.status).toBe(200);
    const alfa = await prisma.empresa.findUniqueOrThrow({ where: { id: ids.alfa } });
    expect(alfa).toMatchObject({ responsavelFiscalId: ids.bruno, responsavelExcecao: true, responsavelExcecaoMotivo: 'Bruno conhece o ramo da Alfa' });
    const h = await admin.get(`/api/interno/empresas/${ids.alfa}/historico-responsabilidade`);
    expect(h.body[0]).toMatchObject({ origem: 'FICHA', divisaoAutorizada: true, motivo: 'Bruno conhece o ramo da Alfa', anterior: { nome: 'Ana' }, novo: { nome: 'Bruno' } });
    expect(await prisma.auditLog.count({ where: { acao: 'responsabilidade.divisao_autorizada', empresaId: ids.alfa } })).toBe(1);
  });

  it('editar outros dados de uma exceção já autorizada não pede nova confirmação', async () => {
    const r = await gestor.patch(`/api/interno/empresas/${ids.alfa}`, { nomeFantasia: 'Alfa', responsavelFiscalId: ids.bruno });
    expect(r.status).toBe(200);
  });

  it('lista os grupos divididos', async () => {
    const r = await admin.get('/api/interno/grupos?divididos=true');
    expect(r.status).toBe(200);
    expect(r.body).toHaveLength(1);
    expect(r.body[0]).toMatchObject({ id: ids.grupo, dividido: true, excecoes: 1 });
    expect(r.body[0].responsaveis.map((x: { nome: string }) => x.nome).sort()).toEqual(['Ana', 'Bruno']);
    const g = await admin.get(`/api/interno/grupos/${ids.grupo}`);
    expect(g.body.dividido).toBe(true);
    expect(g.body.historico.length).toBeGreaterThanOrEqual(3);
  });

  it('redistribuição em massa: conflito bloqueia o gestor; voltar ao responsável do grupo remove a exceção', async () => {
    const r = await gestor.post('/api/interno/carteira/redistribuir', { empresaIds: [ids.alfa, ids.beta, ids.fora], responsavelId: ids.carla });
    expect(r.status).toBe(409);
    expect(r.body.detalhes.conflitos).toHaveLength(2);
    expect((await prisma.empresa.findUniqueOrThrow({ where: { id: ids.fora } })).responsavelFiscalId).toBe(ids.carla);

    const ok = await gestor.post('/api/interno/carteira/redistribuir', { empresaIds: [ids.alfa], responsavelId: ids.ana });
    expect(ok.status).toBe(200);
    const alfa = await prisma.empresa.findUniqueOrThrow({ where: { id: ids.alfa } });
    expect(alfa).toMatchObject({ responsavelFiscalId: ids.ana, responsavelExcecao: false, responsavelExcecaoMotivo: null });
    expect(await prisma.historicoResponsabilidade.count({ where: { empresaId: ids.alfa, origem: 'REDISTRIBUICAO' } })).toBe(1);
    expect((await admin.get('/api/interno/grupos?divididos=true')).body).toHaveLength(0);
  });

  it('empresa nova no grupo, sem responsável informado, herda o responsável do grupo', async () => {
    const cnpj = cnpjTeste();
    const r = await gestor.post('/api/interno/empresas', { razaoSocial: 'Gama Ltda', cnpj, regime: 'SIMPLES_NACIONAL', uf: 'MA', municipio: 'São Luís', grupoId: ids.grupo, responsavelFiscalId: null });
    expect(r.status).toBe(201);
    expect(r.body.responsavelFiscalId).toBe(ids.ana);
  });

  describe('importação de empresas', () => {
    const csv = () =>
      Buffer.from(['cnpj;razao_social;regime;uf;municipio;responsavel_email;grupo', `${formatarCnpj(cnpjBeta)};Beta Ltda;Simples Nacional;MA;São Luís;carla@gcf.test;Grupo Teste`].join('\r\n'), 'utf8');

    it('gestor: a linha com conflito vira erro na prévia', async () => {
      const r = await gestor.upload('/api/interno/empresas/importacao/previa', { nome: 'c.csv', conteudo: csv() });
      expect(r.status).toBe(200);
      expect(r.body.resumo.erros).toBe(1);
      expect(r.body.conflitos).toBe(1);
      expect(r.body.linhas[0].erros[0]).toContain('Possível conflito de responsabilidade');
    });

    it('administrador: sem confirmar, a linha é ignorada; confirmando com motivo, é gravada como exceção', async () => {
      const previa = await admin.upload('/api/interno/empresas/importacao/previa', { nome: 'c.csv', conteudo: csv() });
      expect(previa.body.resumo.erros).toBe(0);
      expect(previa.body.linhas[0].conflito).toContain('Grupo Teste');

      const sem = await admin.upload('/api/interno/empresas/importacao/confirmar', { nome: 'c.csv', conteudo: csv() });
      expect(sem.body.resultado).toMatchObject({ atualizadas: 0, ignoradas: 1 });
      expect((await prisma.empresa.findUniqueOrThrow({ where: { id: ids.beta } })).responsavelFiscalId).toBe(ids.ana);

      const semMotivo = await admin.upload('/api/interno/empresas/importacao/confirmar', { nome: 'c.csv', conteudo: csv() }, { confirmarDivisao: 'true' });
      expect(semMotivo.status).toBe(400);

      const com = await admin.upload('/api/interno/empresas/importacao/confirmar', { nome: 'c.csv', conteudo: csv() }, { confirmarDivisao: 'true', motivoDivisao: 'Carla assume a Beta temporariamente' });
      expect(com.body.resultado).toMatchObject({ atualizadas: 1, divisoesAutorizadas: 1 });
      const beta = await prisma.empresa.findUniqueOrThrow({ where: { id: ids.beta } });
      expect(beta).toMatchObject({ responsavelFiscalId: ids.carla, responsavelExcecao: true });
      expect(await prisma.historicoResponsabilidade.count({ where: { empresaId: ids.beta, origem: 'IMPORTACAO', divisaoAutorizada: true } })).toBe(1);
    });
  });

  it('administrador redefine o responsável do grupo mantendo empresas divergentes (exceções com motivo)', async () => {
    const r = await admin.put(`/api/interno/grupos/${ids.grupo}/responsavel`, { responsavelFiscalId: ids.bruno });
    expect(r.status).toBe(409);
    expect(r.body.detalhes.podeConfirmar).toBe(true);
    const ok = await admin.put(`/api/interno/grupos/${ids.grupo}/responsavel`, { responsavelFiscalId: ids.bruno, confirmarDivisao: true, motivoDivisao: 'Bruno assume o grupo; Ana e Carla seguem em transição' });
    expect(ok.status).toBe(200);
    const empresas = await prisma.empresa.findMany({ where: { grupoId: ids.grupo } });
    expect(empresas.every((e) => e.responsavelExcecao === (e.responsavelFiscalId !== ids.bruno))).toBe(true);
  });

  it('fiscal sem "visualizar todas" não vê histórico nem grupo fora da carteira', async () => {
    await prisma.configuracao.upsert({ where: { chave: 'carteira.fiscalVisualizaTodas' }, create: { chave: 'carteira.fiscalVisualizaTodas', valor: 'false' }, update: { valor: 'false' } });
    limparCacheConfig();
    const fiscalForaDoGrupo = await (async () => {
      await criarUsuario({ email: 'dora@gcf.test', nome: 'Dora', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
      return logar('dora@gcf.test');
    })();
    expect((await fiscalForaDoGrupo.get(`/api/interno/empresas/${ids.alfa}/historico-responsabilidade`)).status).toBe(404);
    expect((await fiscalForaDoGrupo.get(`/api/interno/grupos/${ids.grupo}`)).status).toBe(404);
    const ana = await logar('ana@gcf.test');
    expect((await ana.get(`/api/interno/grupos/${ids.grupo}`)).status).toBe(200);
    // Fiscal não redistribui nem define responsável de grupo
    expect((await ana.put(`/api/interno/grupos/${ids.grupo}/responsavel`, { responsavelFiscalId: ids.ana, aplicarEmpresas: true })).status).toBe(403);
    await prisma.configuracao.delete({ where: { chave: 'carteira.fiscalVisualizaTodas' } });
    limparCacheConfig();
  });
});
