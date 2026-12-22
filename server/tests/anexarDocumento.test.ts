import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { garantirCatalogoPadrao } from '../src/modules/rotinas/catalogo';
import { garantirTiposEntregaIniciais } from '../src/modules/entregas/tiposEntrega.service';
import { documentoPeloTexto, lerCampos, valorDoCodigoDeBarras } from '../src/modules/lotes/leituraDocumento';
import { pdfDasSintetico, pdfDemo, pdfSemTexto } from '../../prisma/seed-util';
import { ClienteHttp, criarEmpresa, criarUsuario, limparBanco, logar, vincular } from './helpers';

/** D521 — anexar o documento: o tipo, o valor e o vencimento saem do arquivo, e publicar inicia a apuração. Tudo sintético. */
describe('Ler o documento', () => {
  it('diz que documento é pelo título dele, não pelos outros que o corpo cita', () => {
    expect(documentoPeloTexto('Documento de Arrecadação do Simples Nacional')).toBe('GUIA');
    expect(documentoPeloTexto('Documento de Arrecadação de Receitas Federais - DARF')).toBe('GUIA');
    expect(documentoPeloTexto('Recibo de Entrega da Apuração no PGDAS-D\nDeclaração original')).toBe('RECIBO');
    expect(documentoPeloTexto('Extrato do Simples Nacional\nNúmero da Declaração')).toBe('EXTRATO');
    expect(documentoPeloTexto('Programa Gerador do DAS\nDeclaração Original')).toBe('DECLARACAO');
    expect(documentoPeloTexto('Relatório interno')).toBeNull();
  });

  it('acha o valor com outros nomes e, em último caso, no código de barras', () => {
    expect(lerCampos('Total a Recolher: 1.234,56').valorCentavos).toBe(123456);
    // 858: valor em reais, dígito de cada bloco pelo módulo 11
    const bloco = (n: string) => {
      const resto = [...n].reverse().reduce((s, c, i) => s + Number(c) * (2 + (i % 8)), 0) % 11;
      return n + (resto < 2 ? 0 : 11 - resto);
    };
    const linha = ['85800000001', '23450000001', '11111111111', '22222222222'].map(bloco).join(' ');
    expect(valorDoCodigoDeBarras(linha)).toBe(12345);
    expect(lerCampos(`Autenticação mecânica ${linha}`).valorCentavos).toBe(12345);
    // Um dígito trocado: não é confiável, então não vale
    expect(valorDoCodigoDeBarras(linha.replace(/^8580/, '8581'))).toBeNull();
  });
});

describe('Anexar o documento na rotina', () => {
  const ids: Record<string, string> = {};
  let empresa: { id: string; cnpj: string };
  let outra: { id: string; cnpj: string };
  let admin: ClienteHttp, ana: ClienteHttp, bruno: ClienteHttp, supervisora: ClienteHttp, gestora: ClienteHttp, cliente: ClienteHttp;
  const das = (d: Partial<Parameters<typeof pdfDasSintetico>[0]> = {}) =>
    pdfDasSintetico({ cnpj: empresa.cnpj, razaoSocial: 'Empresa Simples', ano: 2026, mes: 11, vencimento: new Date(Date.UTC(2099, 11, 21)), valorCentavos: 98765, numeroDocumento: '07.20.26314.1111111-1', ...d });
  const ler = (quem: ClienteHttp, conteudo: Buffer, rotina = ids.das) => quem.upload(`/api/interno/rotinas/${rotina}/ler-documento`, { nome: 'guia.pdf', conteudo }, {});

  beforeAll(async () => {
    await limparBanco();
    await garantirCatalogoPadrao();
    await garantirTiposEntregaIniciais();
    for (const [chave, perfilInterno] of [['admin', 'ADMIN'], ['gestora', 'GESTOR'], ['ana', 'FISCAL'], ['bruno', 'FISCAL'], ['supervisora', 'SUPERVISOR']]) ids[chave] = (await criarUsuario({ email: `${chave}@gcf.test`, nome: chave, tipo: 'INTERNO', perfilInterno })).id;
    empresa = await criarEmpresa({ razaoSocial: 'Empresa Simples', responsavelFiscalId: ids.ana });
    outra = await criarEmpresa({ razaoSocial: 'Outra Empresa', responsavelFiscalId: ids.ana });
    const resp = await criarUsuario({ email: 'resp@simples.test', nome: 'Renata' });
    await vincular(resp.id, empresa, 'RESPONSAVEL');
    [admin, ana, bruno, supervisora, gestora, cliente] = await Promise.all(['admin@gcf.test', 'ana@gcf.test', 'bruno@gcf.test', 'supervisora@gcf.test', 'gestora@gcf.test', 'resp@simples.test'].map((e) => logar(e)));
    const tipo = await prisma.tipoRotina.findFirstOrThrow({ where: { codigo: 'SIMPLES_DAS' } });
    await admin.post('/api/interno/rotinas-empresa/lote', { tipoRotinaId: tipo.id, empresaIds: [empresa.id] });
    await admin.post('/api/interno/competencias/abrir', { competencia: '2026-11' });
    ids.das = (await prisma.rotinaCompetencia.findFirstOrThrow({ where: { empresaId: empresa.id } })).id;
  });

  it('devolve tipo, valor e vencimento, sem gravar nada', async () => {
    const r = await ler(ana, das());
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ documento: 'GUIA', valorCentavos: 98765, vencimento: '2099-12-21', avisos: [] });
    expect(await prisma.entrega.count()).toBe(0);
    expect(await prisma.arquivo.count()).toBe(0);
  });

  it('avisa quando o arquivo é de outro mês ou de outra empresa, sem mostrar o CNPJ inteiro', async () => {
    expect((await ler(ana, das({ mes: 10 }))).body.avisos.join()).toContain('10/2026');
    const deOutra = (await ler(ana, das({ cnpj: outra.cnpj }))).body;
    expect(deOutra.avisos.join()).toContain('traz o CNPJ');
    expect(JSON.stringify(deOutra)).not.toContain(outra.cnpj);
    expect(JSON.stringify(deOutra).replace(/\D/g, '')).not.toContain(outra.cnpj);
  });

  it('PDF escaneado: nada lido, e a tela pede o que falta', async () => {
    expect((await ler(ana, pdfSemTexto())).body).toEqual({ documento: null, valorCentavos: null, vencimento: null, avisos: [] });
  });

  it('só quem trabalha na rotina lê: outra carteira 404, gestora e cliente não entram, sem arquivo 400', async () => {
    expect((await ler(bruno, das())).status).toBe(404);
    expect((await ler(gestora, das())).status).toBe(403);
    expect([403, 404]).toContain((await ler(cliente, das())).status);
    expect((await ana.post(`/api/interno/rotinas/${ids.das}/ler-documento`, {})).status).toBe(400);
  });

  it.each(['PROGRAMADO', 'AGUARDANDO_CLIENTE', 'DOCUMENTOS_EM_ANALISE'])('publicar com a rotina em %s inicia a apuração sozinho e fica no histórico', async (status) => {
    await prisma.historicoStatus.deleteMany();
    await prisma.rotinaCompetencia.update({ where: { id: ids.das }, data: { status } });
    const tipo = await prisma.tipoDocumentoEntrega.findUniqueOrThrow({ where: { nome: 'Guia DAS' } });
    const r = await ana.upload(`/api/interno/rotinas/${ids.das}/entregas`, { nome: 'guia.pdf', conteudo: das() }, { tipoEntregaId: tipo.id, titulo: `DAS ${status}`, vencimento: '2099-12-21' });
    expect(r.status).toBe(201);
    expect((await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: ids.das } })).status).toBe('DISPONIVEL');
    const passos = await prisma.historicoStatus.findMany({ where: { rotinaCompetenciaId: ids.das } });
    expect(passos.map((h) => h.para).sort()).toEqual(['DISPONIVEL', 'EM_ANDAMENTO']);
    if (status === 'AGUARDANDO_CLIENTE') expect(passos.find((h) => h.para === 'EM_ANDAMENTO')!.justificativa).toContain('antes de o cliente enviar tudo');
  });

  // D527 — o "hoje" dos testes é 10/12/2026
  it('guia já vencida não é publicada, e nada muda nem avisa o cliente; a que vence hoje chega e baixa', async () => {
    await prisma.rotinaCompetencia.update({ where: { id: ids.das }, data: { status: 'EM_ANDAMENTO' } });
    const tipo = await prisma.tipoDocumentoEntrega.findUniqueOrThrow({ where: { nome: 'Guia DAS' } });
    const publicar = (vencimento: string, extra: Record<string, string> = {}) =>
      ana.upload(`/api/interno/rotinas/${ids.das}/entregas`, { nome: 'guia.pdf', conteudo: das({ numeroDocumento: vencimento }) }, { tipoEntregaId: tipo.id, titulo: `DAS que vence em ${vencimento}`, vencimento, ...extra });
    const antes = [await prisma.entrega.count(), await prisma.arquivo.count(), await prisma.notificacao.count()];
    const vencida = await publicar('2026-12-09');
    expect(vencida.status).toBe(422);
    expect(vencida.body).toMatchObject({ codigo: 'NOVO_VENCIMENTO', erro: expect.stringContaining('venceu em 09/12/2026') });
    expect([await prisma.entrega.count(), await prisma.arquivo.count(), await prisma.notificacao.count()]).toEqual(antes);
    expect((await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: ids.das } })).status).toBe('EM_ANDAMENTO');

    // Guardar para depois pode; publicar a guardada, sozinha ou em lote, só com a data nova
    const guardada = await publicar('2026-12-09', { prontaParaEnvio: 'true' });
    expect(guardada.status).toBe(201);
    const sozinha = await ana.post(`/api/interno/entregas/${guardada.body.id}/disponibilizar`, { confirmarSugestao: true });
    expect([sozinha.status, sozinha.body.codigo]).toEqual([422, 'NOVO_VENCIMENTO']);
    const lote = await ana.post('/api/interno/entregas/disponibilizar', { entregaIds: [guardada.body.id] });
    expect(lote.body.disponibilizadas).toBe(0);
    expect(lote.body.ignoradas[0].motivo).toContain('venceu em 09/12/2026');
    expect((await ana.patch(`/api/interno/entregas/${guardada.body.id}`, { vencimento: '2026-12-10' })).status).toBe(200);
    expect((await ana.post(`/api/interno/entregas/${guardada.body.id}/disponibilizar`, {})).status).toBe(200);

    const arquivo = await prisma.arquivo.findFirstOrThrow({ where: { entregaId: guardada.body.id } });
    expect((await cliente.get(`/api/cliente/empresas/${empresa.id}/arquivos/${arquivo.id}`)).status).toBe(200);
    expect((await cliente.post(`/api/cliente/empresas/${empresa.id}/entregas/${guardada.body.id}/confirmar`, {})).status).toBe(200);
    expect(await prisma.confirmacaoRecebimento.count({ where: { entregaId: guardada.body.id } })).toBe(1);
  });

  it('D528 — guia vencida com justificativa: o Fiscal continua sem publicar; o Supervisor e o Administrador publicam, fica na auditoria e o cliente não é avisado', async () => {
    await prisma.rotinaCompetencia.update({ where: { id: ids.das }, data: { status: 'EM_ANDAMENTO' } });
    const tipo = await prisma.tipoDocumentoEntrega.findUniqueOrThrow({ where: { nome: 'Guia DAS' } });
    const publicar = (quem: ClienteHttp, titulo: string, extra: Record<string, string>) =>
      quem.upload(`/api/interno/rotinas/${ids.das}/entregas`, { nome: 'guia.pdf', conteudo: das({ numeroDocumento: titulo }) }, { tipoEntregaId: tipo.id, titulo, vencimento: '2026-12-09', ...extra });
    const justificativa = 'Registro da guia paga no balcão';
    const avisos = await prisma.notificacao.count();

    const doFiscal = await publicar(ana, 'Vencida da Ana', { justificativa });
    expect([doFiscal.status, doFiscal.body.codigo]).toEqual([422, 'NOVO_VENCIMENTO']);
    const semMotivo = await publicar(supervisora, 'Vencida sem motivo', {});
    expect([semMotivo.status, semMotivo.body.codigo]).toEqual([422, 'NOVO_VENCIMENTO']);
    expect((await publicar(supervisora, 'Motivo curto', { justificativa: ' ok ' })).status).toBe(400);

    const daSupervisora = await publicar(supervisora, 'Vencida da Supervisora', { justificativa });
    expect(daSupervisora.status).toBe(201);
    const guardada = await publicar(ana, 'Vencida guardada', { prontaParaEnvio: 'true' });
    expect((await ana.post(`/api/interno/entregas/${guardada.body.id}/disponibilizar`, { justificativa })).status).toBe(422);
    expect((await admin.post(`/api/interno/entregas/${guardada.body.id}/disponibilizar`, { justificativa })).status).toBe(200);

    for (const [id, acao, quem] of [[daSupervisora.body.id, 'entrega.publicada', ids.supervisora], [guardada.body.id, 'entrega.disponibilizada', ids.admin]]) {
      const registro = await prisma.auditLog.findFirstOrThrow({ where: { entidadeId: id, acao } });
      expect(registro.usuarioId).toBe(quem);
      expect(JSON.parse(String(registro.depois))).toMatchObject({ guiaVencida: true, justificativa });
      expect((await prisma.entrega.findUniqueOrThrow({ where: { id } })).notificadaEm).toBeNull();
      const arquivo = await prisma.arquivo.findFirstOrThrow({ where: { entregaId: id } });
      expect((await cliente.get(`/api/cliente/empresas/${empresa.id}/arquivos/${arquivo.id}`)).status).not.toBe(200);
    }
    expect(await prisma.notificacao.count()).toBe(avisos);
  });

  it('publicar o que estava guardado não passa por cima da espera do cliente', async () => {
    await prisma.rotinaCompetencia.update({ where: { id: ids.das }, data: { status: 'AGUARDANDO_CLIENTE' } });
    const tipo = await prisma.tipoDocumentoEntrega.findUniqueOrThrow({ where: { nome: 'Recibo' } });
    const guardado = await ana.upload(`/api/interno/rotinas/${ids.das}/entregas`, { nome: 'recibo.pdf', conteudo: pdfDemo('Recibo de entrega', ['Documento sintético']) }, { tipoEntregaId: tipo.id, titulo: 'Recibo', prontaParaEnvio: 'true' });
    expect(guardado.status).toBe(201);
    await ana.post('/api/interno/entregas/disponibilizar', { rotinaIds: [ids.das] });
    expect((await prisma.rotinaCompetencia.findUniqueOrThrow({ where: { id: ids.das } })).status).toBe('AGUARDANDO_CLIENTE');
  });
});
