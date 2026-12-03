import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirTiposDocumentoPadrao } from '../src/modules/documentos/catalogo';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar } from './helpers';
import {
  CATEGORIAS_RECONCILIACAO,
  classificarEmpresaReconciliacao,
  classificarRotinaReconciliacao,
  motivoNaoClassificada,
  type CategoriaReconciliacao,
  type RotinaReconciliacao,
} from '../../shared/dominio';

const rotina = (o: Partial<RotinaReconciliacao>): RotinaReconciliacao => ({ status: 'EM_ANDAMENTO', evidencia: 'NAO_LOCALIZADA', divergenciasAbertas: 0, documentosPendentes: 0, ...o });

describe('Bloco 8.3 — reconciliação: regras puras', () => {
  it('precedência exclusiva: divergência aberta > aguardando documento > identificado > sem evidência > não classificada', () => {
    // Tudo junto: vale a divergência
    expect(classificarRotinaReconciliacao(rotina({ divergenciasAbertas: 1, status: 'AGUARDANDO_CLIENTE', documentosPendentes: 2, evidencia: 'IDENTIFICADA' }))).toBe('DIVERGENCIA');
    // Aguardando o cliente (pelo status ou por documento obrigatório pendente) vence o documento identificado
    expect(classificarRotinaReconciliacao(rotina({ status: 'AGUARDANDO_CLIENTE', evidencia: 'IDENTIFICADA' }))).toBe('AGUARDANDO_DOCUMENTO');
    expect(classificarRotinaReconciliacao(rotina({ status: 'PROGRAMADO', documentosPendentes: 1 }))).toBe('AGUARDANDO_DOCUMENTO');
    expect(classificarRotinaReconciliacao(rotina({ status: 'DISPONIVEL', evidencia: 'IDENTIFICADA' }))).toBe('IDENTIFICADO');
    // Sem evidência = não localizado e sem documento do cliente pendente
    expect(classificarRotinaReconciliacao(rotina({ status: 'DOCUMENTOS_EM_ANALISE' }))).toBe('SEM_EVIDENCIA');
    expect(classificarRotinaReconciliacao(rotina({ status: 'RECEBIMENTO_CONFIRMADO' }))).toBe('SEM_EVIDENCIA');
    // Fora das regras
    expect(classificarRotinaReconciliacao(rotina({ evidencia: 'EM_CONFERENCIA' }))).toBe('NAO_CLASSIFICADA');
    expect(classificarRotinaReconciliacao(rotina({ evidencia: 'DIVERGENTE' }))).toBe('NAO_CLASSIFICADA');
  });

  it('empresa com mais de uma rotina do tipo: vale a de maior precedência; sem rotinas, não classificada', () => {
    expect(classificarEmpresaReconciliacao(['IDENTIFICADO', 'SEM_EVIDENCIA'])).toBe('IDENTIFICADO');
    expect(classificarEmpresaReconciliacao(['NAO_CLASSIFICADA', 'DIVERGENCIA', 'IDENTIFICADO'])).toBe('DIVERGENCIA');
    expect(classificarEmpresaReconciliacao(['NAO_CLASSIFICADA', 'SEM_EVIDENCIA'])).toBe('SEM_EVIDENCIA');
    expect(classificarEmpresaReconciliacao([])).toBe('NAO_CLASSIFICADA');
    expect(CATEGORIAS_RECONCILIACAO).toEqual(['DIVERGENCIA', 'AGUARDANDO_DOCUMENTO', 'IDENTIFICADO', 'SEM_EVIDENCIA', 'NAO_CLASSIFICADA']);
  });

  it('motivo das não classificadas', () => {
    expect(motivoNaoClassificada(rotina({ evidencia: 'EM_CONFERENCIA' }))).toMatch(/conferência/);
    expect(motivoNaoClassificada(rotina({ evidencia: 'DIVERGENTE' }))).toMatch(/sem divergência aberta/);
  });
});

describe('Bloco 8.3 — reconciliação da competência (Visão geral → Gestão) e o painel com a mesma regra', () => {
  const competencia = '2026-11';
  let admin: ClienteHttp;
  let gestor: ClienteHttp;
  let ana: ClienteHttp;
  const ids: Record<string, string> = {};
  let dasId = '';
  let issId = '';

  const reconciliar = async (c: ClienteHttp, q = '') => {
    const r = await c.get(`/api/interno/visao-geral/reconciliacao?competencia=${competencia}${q}`);
    expect(r.status).toBe(200);
    return r.body;
  };
  const painel = async (q: string) => {
    const r = await admin.get(`/api/interno/painel?competencia=${competencia}&porPagina=100${q}`);
    expect(r.status).toBe(200);
    return r.body as { total: number; itens: { id: string; empresa: { razaoSocial: string } }[] };
  };
  const rotinaDe = (nome: string) => prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: ids[nome], tipoRotinaId: dasId } });
  const ajustar = async (nome: string, dados: { status?: string; evidencia?: string }, pendentes: 'nenhum' | 'obrigatorio' | 'opcional' = 'nenhum') => {
    const r = await rotinaDe(nome);
    await prisma.rotinaCompetencia.update({ where: { id: r.id }, data: dados });
    await prisma.solicitacaoDocumento.updateMany({ where: { rotinaCompetenciaId: r.id }, data: { status: 'ACEITO' } });
    if (pendentes !== 'nenhum') await prisma.solicitacaoDocumento.updateMany({ where: { rotinaCompetenciaId: r.id, obrigatorio: pendentes === 'obrigatorio' }, data: { status: pendentes === 'obrigatorio' ? 'PENDENTE' : 'COMPLEMENTO_SOLICITADO' } });
    return r;
  };
  const divergencia = async (nome: string, status: 'ABERTA' | 'RESOLVIDA') => {
    const r = await rotinaDe(nome);
    await prisma.divergencia.create({
      data: { rotinaCompetenciaId: r.id, empresaId: r.empresaId, competenciaId: r.competenciaId, tipo: 'DOCUMENTO_INCOMPATIVEL', gravidade: 'ATENCAO', mensagem: 'Teste', status, chaveAberta: status === 'ABERTA' ? `teste:${r.id}` : null },
    });
  };

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirTiposDocumentoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    await criarUsuario({ email: 'gestor@gcf.test', tipo: 'INTERNO', perfilInterno: 'GESTOR' });
    const anaId = (await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana', tipo: 'INTERNO', perfilInterno: 'FISCAL' })).id;
    admin = await logar('admin@gcf.test');
    gestor = await logar('gestor@gcf.test');
    ana = await logar('ana@gcf.test');

    dasId = (await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } })).id;
    issId = (await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'ISS' } })).id;
    const nomes = ['Divergente', 'Aguardando', 'Pendente', 'Identificada', 'SemEvidencia', 'EmConferencia', 'DivergenteResolvida', 'Inativa'];
    for (const n of nomes) {
      ids[n] = (await criarEmpresa({ razaoSocial: `Empresa ${n}`, responsavelFiscalId: anaId })).id;
      expect((await admin.post(`/api/interno/empresas/${ids[n]}/rotinas`, { tipoRotinaId: dasId })).status).toBe(201);
    }
    // Empresa ativa sem a rotina do Simples (só ISS): não é esperada no Simples
    ids.SoIss = (await criarEmpresa({ razaoSocial: 'Empresa Só ISS', responsavelFiscalId: anaId })).id;
    for (const n of ['SoIss', 'Divergente']) expect((await admin.post(`/api/interno/empresas/${ids[n]}/rotinas`, { tipoRotinaId: issId })).status).toBe(201);
    expect((await admin.post('/api/interno/competencias/abrir', { competencia })).status).toBe(200);
    // Inativada depois de abrir a competência: a rotina existe, mas a empresa não é esperada
    await prisma.empresa.update({ where: { id: ids.Inativa }, data: { ativa: false } });

    await ajustar('Divergente', { status: 'AGUARDANDO_CLIENTE', evidencia: 'IDENTIFICADA' }, 'obrigatorio');
    await divergencia('Divergente', 'ABERTA');
    await ajustar('Aguardando', { status: 'AGUARDANDO_CLIENTE', evidencia: 'NAO_LOCALIZADA' });
    await ajustar('Pendente', { status: 'PROGRAMADO', evidencia: 'NAO_LOCALIZADA' }, 'obrigatorio');
    await ajustar('Identificada', { status: 'DISPONIVEL', evidencia: 'IDENTIFICADA' });
    // Só o opcional está pendente: não segura a rotina como "aguardando documento"
    await ajustar('SemEvidencia', { status: 'EM_ANDAMENTO', evidencia: 'NAO_LOCALIZADA' }, 'opcional');
    await ajustar('EmConferencia', { status: 'DOCUMENTOS_EM_ANALISE', evidencia: 'EM_CONFERENCIA' });
    await ajustar('DivergenteResolvida', { status: 'EM_ANDAMENTO', evidencia: 'DIVERGENTE' });
    await divergencia('DivergenteResolvida', 'RESOLVIDA');
    await ajustar('Inativa', { status: 'EM_ANDAMENTO', evidencia: 'EM_CONFERENCIA' });
  });

  it('conta as empresas esperadas, classifica cada uma uma vez e mostra a diferença como "Não classificadas", com a lista', async () => {
    const r = await reconciliar(gestor); // sem tipo: Simples Nacional / DAS
    expect(r.competencia).toEqual({ chave: competencia, rotulo: '11/2026' });
    expect(r.tipoRotina).toMatchObject({ id: dasId, codigo: 'SIMPLES_DAS' });
    expect(r.esperadas).toBe(7); // 8 com a rotina, menos a inativa; a "Só ISS" não entra
    expect(r.contagens).toEqual({ DIVERGENCIA: 1, AGUARDANDO_DOCUMENTO: 2, IDENTIFICADO: 1, SEM_EVIDENCIA: 1, NAO_CLASSIFICADA: 2 });
    expect(r.classificadas).toBe(5);
    expect(r.fecha).toBe(false);
    // A soma de todas as categorias fecha com o esperado
    expect(Object.values(r.contagens as Record<string, number>).reduce((a, b) => a + b, 0)).toBe(r.esperadas);
    expect(r.naoClassificadas).toHaveLength(r.contagens.NAO_CLASSIFICADA);
    expect(r.naoClassificadas.map((e: { empresa: { razaoSocial: string } }) => e.empresa.razaoSocial)).toEqual(['Empresa DivergenteResolvida', 'Empresa EmConferencia']);
    const [resolvida, conferencia] = r.naoClassificadas;
    expect(resolvida.rotinas[0]).toMatchObject({ evidencia: 'DIVERGENTE', status: 'EM_ANDAMENTO', responsavel: 'Ana' });
    expect(resolvida.rotinas[0].motivo).toMatch(/sem divergência aberta/);
    expect(conferencia.rotinas[0].motivo).toMatch(/conferência/);
    expect(conferencia.empresa.cnpj).toMatch(/^\d{14}$/);
    expect(JSON.stringify(r)).not.toContain('Empresa Inativa');

    // Mesmo resultado para o Administrador
    expect((await reconciliar(admin)).contagens).toEqual(r.contagens);
  });

  it('cada número abre o painel com a mesma regra (mesmas empresas)', async () => {
    const r = await reconciliar(gestor);
    for (const c of CATEGORIAS_RECONCILIACAO) {
      const p = await painel(`&tipoRotinaId=${dasId}&reconciliacao=${c}`);
      const empresas = new Set(p.itens.map((i) => i.empresa.razaoSocial));
      expect(empresas.size, c).toBe(r.contagens[c as CategoriaReconciliacao]);
      expect(p.total, c).toBe(r.contagens[c as CategoriaReconciliacao]); // uma rotina do tipo por empresa
    }
    const divergentes = await painel(`&tipoRotinaId=${dasId}&reconciliacao=DIVERGENCIA`);
    expect(divergentes.itens.map((i) => i.empresa.razaoSocial)).toEqual(['Empresa Divergente']);
    const aguardando = await painel(`&tipoRotinaId=${dasId}&reconciliacao=AGUARDANDO_DOCUMENTO`);
    expect(aguardando.itens.map((i) => i.empresa.razaoSocial)).toEqual(['Empresa Aguardando', 'Empresa Pendente']);
    // Empresas esperadas: todas as rotinas do tipo em empresas ativas
    expect((await painel(`&tipoRotinaId=${dasId}&reconciliacao=ESPERADAS`)).total).toBe(r.esperadas);
    // Sem tipo na URL vale o padrão (Simples Nacional)
    expect((await painel('&reconciliacao=NAO_CLASSIFICADA')).total).toBe(2);
    // Filtro inválido é recusado
    expect((await admin.get(`/api/interno/painel?competencia=${competencia}&reconciliacao=QUALQUER`)).status).toBe(400);
  });

  it('filtro por rotina: outra rotina, outras empresas esperadas', async () => {
    const r = await reconciliar(gestor, `&tipoRotinaId=${issId}`);
    expect(r.tipoRotina).toMatchObject({ codigo: 'ISS' });
    expect(r.esperadas).toBe(2);
    expect(Object.values(r.contagens as Record<string, number>).reduce((a, b) => a + b, 0)).toBe(2);
    expect((await gestor.get(`/api/interno/visao-geral/reconciliacao?tipoRotinaId=naoexiste123`)).status).toBe(404);
  });

  it('quando as pendências se resolvem, a soma fecha', async () => {
    await ajustar('EmConferencia', { evidencia: 'IDENTIFICADA' });
    await ajustar('DivergenteResolvida', { evidencia: 'NAO_LOCALIZADA' });
    const r = await reconciliar(gestor);
    expect(r.fecha).toBe(true);
    expect(r.naoClassificadas).toEqual([]);
    expect(r.contagens).toEqual({ DIVERGENCIA: 1, AGUARDANDO_DOCUMENTO: 2, IDENTIFICADO: 2, SEM_EVIDENCIA: 2, NAO_CLASSIFICADA: 0 });
    expect(r.classificadas).toBe(r.esperadas);
  });

  it('é da gestão: o Fiscal não vê a reconciliação', async () => {
    expect((await ana.get(`/api/interno/visao-geral/reconciliacao?competencia=${competencia}`)).status).toBe(403);
    expect((await new ClienteHttp().get(`/api/interno/visao-geral/reconciliacao`)).status).toBe(401);
  });
});
