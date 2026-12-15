import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirTiposDocumentoPadrao } from '../src/modules/documentos/catalogo';
import { limparCacheConfig } from '../src/modules/config/config.service';
import { ClienteHttp, PDF, criarEmpresa, criarUsuario, limparBanco, logar } from './helpers';

/**
 * D252 — o Fiscal vê e opera SOMENTE a própria carteira, em todas as rotas internas.
 * Recurso de outra carteira responde 404 (como no isolamento entre empresas), e nenhuma lista traz dados dele.
 *
 * Cenário: Ana e Bruno são Fiscais.
 * - "Alfa da Ana": empresa da Ana.
 * - "Beta do Bruno": empresa do Bruno (no grupo só do Bruno).
 * - "Mista do Bruno": empresa do Bruno, mas a Ana responde por UMA rotina dela (Parcelamento).
 *   A Ana vê a empresa e a rotina dela; a rotina do Bruno na mesma empresa continua fora (404).
 */
describe('D252 — o Fiscal vê e opera só a própria carteira', () => {
  let ana: ClienteHttp;
  let gestor: ClienteHttp;
  let admin: ClienteHttp;
  const ids: Record<string, string> = {};

  /** IDs que nunca podem aparecer para a Ana (dados de outra carteira). */
  const proibidos = () => [ids.beta, ids.rotinaBeta, ids.entregaBeta, ids.arquivoBeta, ids.solBeta, ids.divBeta, ids.grupoBruno, ids.rotinaMistaBruno, ids.arquivoMistaBruno, ids.itemSemEmpresaBruno];

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirTiposDocumentoPadrao();
    await criarUsuario({ email: 'admin@gcf.test', tipo: 'INTERNO', perfilInterno: 'ADMIN' });
    await criarUsuario({ email: 'gestor@gcf.test', tipo: 'INTERNO', perfilInterno: 'GESTOR' });
    const uAna = await criarUsuario({ email: 'ana@gcf.test', nome: 'Ana Fiscal', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    const uBruno = await criarUsuario({ email: 'bruno@gcf.test', nome: 'Bruno Fiscal', tipo: 'INTERNO', perfilInterno: 'FISCAL' });
    ids.ana = uAna.id;
    ids.bruno = uBruno.id;
    // A configuração antiga ("Fiscal pode visualizar empresas fora da carteira") ligada no banco não abre mais nada
    await prisma.configuracao.create({ data: { chave: 'carteira.fiscalVisualizaTodas', valor: 'true' } });
    limparCacheConfig();

    const grupoBruno = await prisma.grupoEmpresarial.create({ data: { nome: 'Grupo Só do Bruno', responsavelFiscalId: uBruno.id } });
    ids.grupoBruno = grupoBruno.id;
    const alfa = await criarEmpresa({ razaoSocial: 'Alfa da Ana', responsavelFiscalId: uAna.id });
    const beta = await criarEmpresa({ razaoSocial: 'Beta do Bruno', responsavelFiscalId: uBruno.id, grupoId: grupoBruno.id });
    const mista = await criarEmpresa({ razaoSocial: 'Mista do Bruno', responsavelFiscalId: uBruno.id });
    Object.assign(ids, { alfa: alfa.id, beta: beta.id, mista: mista.id });

    admin = await logar('admin@gcf.test');
    gestor = await logar('gestor@gcf.test');
    const das = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    const parc = await prisma.tipoRotina.findUniqueOrThrow({ where: { codigo: 'PARCELAMENTO' } });
    expect((await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: das.id, empresaIds: [alfa.id, beta.id, mista.id] })).status).toBe(200);
    expect((await admin.post(`/api/interno/empresas/${mista.id}/rotinas`, { tipoRotinaId: parc.id, responsavelId: uAna.id })).status).toBe(201);
    expect((await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' })).status).toBe(200);

    const rotina = (empresaId: string, tipoRotinaId: string) => prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId, tipoRotinaId } });
    ids.rotinaAlfa = (await rotina(alfa.id, das.id)).id;
    ids.rotinaBeta = (await rotina(beta.id, das.id)).id;
    ids.rotinaMistaBruno = (await rotina(mista.id, das.id)).id;
    ids.rotinaMistaAna = (await rotina(mista.id, parc.id)).id;
    ids.reBeta = (await prisma.rotinaEmpresa.findFirstOrThrow({ where: { empresaId: beta.id } })).id;

    for (const id of [ids.rotinaBeta, ids.rotinaMistaBruno, ids.rotinaMistaAna]) {
      const st = await admin.post(`/api/interno/rotinas/${id}/status`, { para: 'EM_ANDAMENTO', justificativa: 'Documentos recebidos fora do portal' });
      expect(st.status, JSON.stringify(st.body)).toBe(200);
      // Pronta para envio (ainda não visível ao cliente): dá para testar o ajuste e a disponibilização
      expect((await admin.upload(`/api/interno/rotinas/${id}/entregas`, { nome: 'guia.pdf', conteudo: PDF }, { tipo: 'GUIA', titulo: 'DAS', prontaParaEnvio: 'true' })).status).toBe(201);
    }
    ids.entregaBeta = (await prisma.entrega.findFirstOrThrow({ where: { rotinaCompetenciaId: ids.rotinaBeta } })).id;
    ids.arquivoBeta = (await prisma.arquivo.findFirstOrThrow({ where: { entregaId: ids.entregaBeta } })).id;
    ids.arquivoMistaBruno = (await prisma.arquivo.findFirstOrThrow({ where: { entrega: { rotinaCompetenciaId: ids.rotinaMistaBruno } } })).id;
    ids.arquivoMistaAna = (await prisma.arquivo.findFirstOrThrow({ where: { entrega: { rotinaCompetenciaId: ids.rotinaMistaAna } } })).id;

    const tipoDoc = await prisma.tipoDocumento.findFirstOrThrow({ where: { ativo: true } });
    ids.tipoDoc = tipoDoc.id;
    const sol = await admin.post(`/api/interno/rotinas/${ids.rotinaBeta}/solicitacoes`, { tipoDocumentoId: tipoDoc.id, titulo: 'Extrato do Bruno' });
    expect(sol.status).toBe(201);
    ids.solBeta = sol.body.id;
    const div = await prisma.divergencia.create({
      data: { rotinaCompetenciaId: ids.rotinaBeta, empresaId: beta.id, competenciaId: (await rotina(beta.id, das.id)).competenciaId, tipo: 'ENTREGA_ATRASADA', gravidade: 'CRITICA', mensagem: 'Divergência do Bruno' },
    });
    ids.divBeta = div.id;

    // Conferência: itens sem empresa reconhecida vindos de lotes de cada Fiscal
    const loteAna = await prisma.loteDocumentos.create({ data: { enviadoPorId: uAna.id, nome: 'lote da Ana' } });
    const loteBruno = await prisma.loteDocumentos.create({ data: { enviadoPorId: uBruno.id, nome: 'lote do Bruno' } });
    ids.itemSemEmpresaAna = (await prisma.itemConferencia.create({ data: { origem: 'DOCUMENTO', motivo: 'NAO_IDENTIFICADO', titulo: 'arquivo-da-ana.pdf', mensagem: 'CNPJ não identificado', loteId: loteAna.id } })).id;
    ids.itemSemEmpresaBruno = (await prisma.itemConferencia.create({ data: { origem: 'DOCUMENTO', motivo: 'NAO_IDENTIFICADO', titulo: 'arquivo-do-bruno.pdf', mensagem: 'CNPJ não identificado', loteId: loteBruno.id } })).id;

    ana = await logar('ana@gcf.test');
  });

  it('a configuração "carteira.fiscalVisualizaTodas" saiu das Configurações', async () => {
    const lista = await admin.get('/api/interno/configuracoes');
    expect(lista.status).toBe(200);
    expect(lista.body.map((c: { chave: string }) => c.chave)).not.toContain('carteira.fiscalVisualizaTodas');
    expect((await admin.put('/api/interno/configuracoes/carteira.fiscalVisualizaTodas', { valor: true })).status).toBe(404);
    const me = await ana.get('/api/auth/me');
    expect(JSON.stringify(me.body)).not.toContain('carteira.visualizarTudo');
  });

  it('rotina, empresa, guia, documento, divergência e grupo de outra carteira: 404 em todas as rotas', async () => {
    const statusAntes = (await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: ids.rotinaBeta } })).status;
    const tentativas: [string, () => Promise<{ status: number }>][] = [
      ['GET rotina', () => ana.get(`/api/interno/rotinas/${ids.rotinaBeta}`)],
      ['POST status da rotina', () => ana.post(`/api/interno/rotinas/${ids.rotinaBeta}/status`, { para: 'PROGRAMADO', justificativa: 'tentativa indevida' })],
      ['PATCH rotina', () => ana.patch(`/api/interno/rotinas/${ids.rotinaBeta}`, { observacoesInternas: 'tentativa' })],
      ['POST entrega (guia)', () => ana.upload(`/api/interno/rotinas/${ids.rotinaBeta}/entregas`, { nome: 'g.pdf', conteudo: PDF }, { tipo: 'GUIA', titulo: 'DAS' })],
      ['POST pedido de documento', () => ana.post(`/api/interno/rotinas/${ids.rotinaBeta}/solicitacoes`, { tipoDocumentoId: ids.tipoDoc })],
      ['POST sem movimento', () => ana.post(`/api/interno/rotinas/${ids.rotinaBeta}/movimento`, { semMovimento: true, motivo: 'tentativa indevida' })],
      ['GET empresa', () => ana.get(`/api/interno/empresas/${ids.beta}`)],
      ['GET empresa/movimento', () => ana.get(`/api/interno/empresas/${ids.beta}/movimento`)],
      ['GET empresa/historico-responsabilidade', () => ana.get(`/api/interno/empresas/${ids.beta}/historico-responsabilidade`)],
      ['GET empresa/rotinas', () => ana.get(`/api/interno/empresas/${ids.beta}/rotinas`)],
      ['GET empresa/historico', () => ana.get(`/api/interno/empresas/${ids.beta}/historico`)],
      ['GET empresa/arquivos', () => ana.get(`/api/interno/empresas/${ids.beta}/arquivos`)],
      ['GET documentos exigidos da rotina', () => ana.get(`/api/interno/rotinas-empresa/${ids.reBeta}/documentos`)],
      ['GET arquivo (guia)', () => ana.get(`/api/interno/arquivos/${ids.arquivoBeta}`)],
      ['PATCH guia', () => ana.patch(`/api/interno/entregas/${ids.entregaBeta}`, { titulo: 'Outro título' })],
      ['POST disponibilizar guia', () => ana.post(`/api/interno/entregas/${ids.entregaBeta}/disponibilizar`)],
      ['POST cancelar guia', () => ana.post(`/api/interno/entregas/${ids.entregaBeta}/cancelar`, { motivo: 'tentativa indevida' })],
      ['POST conferir pagamento da guia', () => ana.post(`/api/interno/entregas/${ids.entregaBeta}/pagamento/conferir`)],
      ['POST confirmar pagamento da guia', () => ana.post(`/api/interno/entregas/${ids.entregaBeta}/pagamento/confirmar`)],
      ['POST recusar pagamento da guia', () => ana.post(`/api/interno/entregas/${ids.entregaBeta}/pagamento/recusar`, { motivo: 'tentativa indevida' })],
      ['POST aceitar documento', () => ana.post(`/api/interno/solicitacoes/${ids.solBeta}/aceitar`)],
      ['POST pedir complemento', () => ana.post(`/api/interno/solicitacoes/${ids.solBeta}/complemento`, { motivo: 'tentativa indevida' })],
      ['POST resolver divergência', () => ana.post(`/api/interno/divergencias/${ids.divBeta}/resolver`, { conclusao: 'tentativa indevida de resolver' })],
      ['GET opções de vínculo (conferência)', () => ana.get(`/api/interno/conferencia/opcoes-vinculo?empresaId=${ids.beta}`)],
      ['GET arquivo de item da conferência de outro Fiscal', () => ana.get(`/api/interno/conferencia/${ids.itemSemEmpresaBruno}/arquivo`)],
      ['POST descartar item de outro Fiscal', () => ana.post(`/api/interno/conferencia/${ids.itemSemEmpresaBruno}/descartar`, { motivo: 'tentativa indevida' })],
      ['GET grupo', () => ana.get(`/api/interno/grupos/${ids.grupoBruno}`)],
      // Mesma empresa, rotina de outro Fiscal: responder por OUTRA rotina da empresa não abre esta
      ['GET rotina do Bruno na empresa mista', () => ana.get(`/api/interno/rotinas/${ids.rotinaMistaBruno}`)],
      ['POST status da rotina do Bruno na empresa mista', () => ana.post(`/api/interno/rotinas/${ids.rotinaMistaBruno}/status`, { para: 'PROGRAMADO', justificativa: 'tentativa indevida' })],
      ['GET arquivo da rotina do Bruno na empresa mista', () => ana.get(`/api/interno/arquivos/${ids.arquivoMistaBruno}`)],
    ];
    for (const [nome, chamar] of tentativas) expect((await chamar()).status, nome).toBe(404);

    // Nada mudou no banco
    expect((await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: ids.rotinaBeta } })).status).toBe(statusAntes);
    expect((await prisma.entrega.findUniqueOrThrow({ where: { id: ids.entregaBeta } })).canceladaEm).toBeNull();
    expect((await prisma.divergencia.findUniqueOrThrow({ where: { id: ids.divBeta } })).status).toBe('ABERTA');
    expect((await prisma.itemConferencia.findUniqueOrThrow({ where: { id: ids.itemSemEmpresaBruno } })).status).toBe('PENDENTE');
  });

  it('as ações em lote não revelam título nem empresa de outra carteira', async () => {
    const conferir = await ana.post('/api/interno/guias-importadas/conferir', { entregaIds: [ids.entregaBeta] });
    expect(conferir.status).toBe(200);
    expect(conferir.body.ignoradas).toEqual([{ entregaId: ids.entregaBeta, titulo: '—', empresa: '—', motivo: 'Guia não encontrada.' }]);
    const lote = await ana.post('/api/interno/entregas/disponibilizar', { entregaIds: [ids.entregaBeta] });
    expect(lote.status).toBe(200);
    expect(lote.body.disponibilizadas).toBe(0);
    expect(JSON.stringify(lote.body)).not.toContain('Beta do Bruno');
  });

  it('nenhuma lista, contagem ou busca traz dados de outra carteira (nem pedindo outro responsável)', async () => {
    const listas = [
      '/api/interno/painel?competencia=2026-11&porPagina=100',
      `/api/interno/painel?competencia=2026-11&porPagina=100&responsavelId=${ids.bruno}`,
      '/api/interno/painel?competencia=2026-11&porPagina=100&agrupar=true&minhaCarteira=false',
      '/api/interno/painel?competencia=2026-11&busca=Beta',
      '/api/interno/calendario?de=2026-11-01&ate=2027-01-31&somentePendentes=false',
      `/api/interno/calendario?de=2026-11-01&ate=2027-01-31&responsavelId=${ids.bruno}`,
      '/api/interno/divergencias',
      `/api/interno/divergencias?responsavelId=${ids.bruno}&minhaCarteira=false`,
      '/api/interno/documentos/fila',
      '/api/interno/documentos/por-tributacao',
      '/api/interno/documentos/por-tributacao?competencia=2026-11',
      '/api/interno/empresas?porPagina=100',
      '/api/interno/empresas?porPagina=100&agrupar=true',
      `/api/interno/empresas?porPagina=100&responsavelId=${ids.bruno}`,
      '/api/interno/empresas?busca=Beta',
      // D313 — sugestões da busca: por nome da empresa e pelo nome do grupo de outra carteira
      '/api/interno/empresas/sugestoes?busca=Beta',
      '/api/interno/empresas/sugestoes?busca=Grupo',
      '/api/interno/grupos',
      '/api/interno/guias-importadas',
      '/api/interno/conferencia',
      '/api/interno/conferencia?minhaCarteira=false',
      // D317 — o filtro "Responsável" não abre a carteira do colega
      `/api/interno/conferencia?responsavelId=${ids.bruno}`,
      `/api/interno/guias-importadas?responsavelId=${ids.bruno}`,
      `/api/interno/visao-geral?competencia=2026-11&responsavelId=${ids.bruno}`,
      `/api/interno/vencimentos?escopo=escritorio&responsavelId=${ids.bruno}`,
      '/api/interno/pedidos-cliente',
      '/api/interno/visao-geral?competencia=2026-11',
      '/api/interno/minha-carteira',
      '/api/interno/vencimentos?escopo=escritorio',
      `/api/interno/empresas/${ids.mista}/rotinas`,
      `/api/interno/empresas/${ids.mista}/historico`,
      `/api/interno/empresas/${ids.mista}/arquivos`,
      `/api/interno/conferencia/opcoes-vinculo?empresaId=${ids.mista}`,
    ];
    for (const url of listas) {
      const r = await ana.get(url);
      expect(r.status, url).toBe(200);
      const texto = JSON.stringify(r.body);
      for (const id of proibidos()) expect(texto.includes(id), `${url} trouxe ${id}`).toBe(false);
      expect(texto, url).not.toContain('Beta do Bruno');
      expect(texto, url).not.toContain('Grupo Só do Bruno');
    }

    // O que é dela aparece
    const painel = await ana.get('/api/interno/painel?competencia=2026-11&porPagina=100');
    expect(painel.body.itens.map((i: { id: string }) => i.id).sort()).toEqual([ids.rotinaAlfa, ids.rotinaMistaAna].sort());
    const empresas = await ana.get('/api/interno/empresas?porPagina=100');
    expect(empresas.body.itens.map((e: { id: string }) => e.id).sort()).toEqual([ids.alfa, ids.mista].sort());
    const rotinasMista = await ana.get(`/api/interno/empresas/${ids.mista}/rotinas`);
    expect(rotinasMista.body.map((r: { responsavelId: string | null }) => r.responsavelId)).toEqual([ids.ana]);
    const arquivosMista = await ana.get(`/api/interno/empresas/${ids.mista}/arquivos`);
    expect(arquivosMista.body.map((a: { id: string }) => a.id)).toEqual([ids.arquivoMistaAna]);
    expect((await ana.get(`/api/interno/arquivos/${ids.arquivoMistaAna}`)).status).toBe(200);
    expect((await ana.get(`/api/interno/rotinas/${ids.rotinaMistaAna}`)).status).toBe(200);
    const conferencia = await ana.get('/api/interno/conferencia');
    expect(conferencia.body.itens.map((i: { id: string }) => i.id)).toEqual([ids.itemSemEmpresaAna]);
    const competencias = await ana.get('/api/interno/competencias');
    expect(competencias.body.find((c: { rotulo: string; total: number }) => c.total > 0)?.total).toBe(2);
    const equipe = await ana.get('/api/interno/equipe');
    expect(equipe.body.map((u: { id: string }) => u.id)).toEqual([ids.ana]);
  });

  it('Gestor e Administrador continuam vendo tudo, com o filtro de responsável', async () => {
    for (const quem of [gestor, admin]) {
      expect((await quem.get(`/api/interno/rotinas/${ids.rotinaBeta}`)).status).toBe(200);
      expect((await quem.get(`/api/interno/empresas/${ids.beta}`)).status).toBe(200);
      expect((await quem.get(`/api/interno/grupos/${ids.grupoBruno}`)).status).toBe(200);
      expect((await quem.get(`/api/interno/arquivos/${ids.arquivoBeta}`)).status).toBe(200);
      const doBruno = await quem.get(`/api/interno/painel?competencia=2026-11&porPagina=100&responsavelId=${ids.bruno}`);
      expect(doBruno.body.itens.map((i: { id: string }) => i.id).sort()).toEqual([ids.rotinaBeta, ids.rotinaMistaBruno].sort());
      const todos = await quem.get('/api/interno/painel?competencia=2026-11&porPagina=100');
      expect(todos.body.total).toBe(4);
      // D324 — a lista de responsáveis traz quem trabalha nas rotinas (Administrador, Ana e Bruno), sem o Gestor
      const equipe = await quem.get('/api/interno/equipe');
      expect(equipe.body.map((u: { perfilInterno: string }) => u.perfilInterno).sort()).toEqual(['ADMIN', 'FISCAL', 'FISCAL']);
    }
    // D320 — os itens sem empresa da Conferência são do Administrador; o Gestor não entra na Conferência
    expect((await admin.get('/api/interno/conferencia')).body.itens).toHaveLength(2);
    expect((await gestor.get('/api/interno/conferencia')).status).toBe(403);
  });
});
